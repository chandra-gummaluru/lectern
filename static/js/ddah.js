/* DDAHs: each TA's Description of Duties and Allocation of Hours (server/ddah.py says what's kept and who sees it).

     #/<course>/<term>/ddahs        the list: the course's details for every form, then every TA with their hours;
                                    Export for TAPP (a spreadsheet for TAPP's DDAH import) and Download PDFs (every form)
     #/<course>/<term>/ddahs/<id>   one TA's: the appointment, then their duties by kind, as the form lists them;
                                    Fill In From Lectern, and Download PDF

   The owner and coordinators change them (the file, <course>/<term>/ddah.json, saved as they type, like the teaching
   team's details); a TA sees their own, read only (GET /api/ddah/…/mine). */
import * as Kit from "./kit.js";

const PATH = (c, t) => `${c}/${t}/ddah.json`;
// The form's kinds of duty, in its order. Training is apart from the position's hours.
export const CATS = [
  ["meeting", "Meetings", "The initial DDAH meeting (1 hour at least) and the midterm review (half an hour at least), and any others."],
  ["prep", "Preparation", "Getting ready for tutorials, labs and office hours: reading, problems, slides."],
  ["contact", "Contact Time", "Tutorials, labs and office hours: time with students."],
  ["marking", "Marking", "The form's marking worksheet: how many papers, minutes for each, when they're ready to mark and how soon they're due back."],
  ["invigilation", "Invigilation", "Tests and exams: each session they help run."],
  ["other", "Other Duties", "Anything else: discussion board, emails, remark requests."],
  ["training", "Training", "In addition to the position's hours. A first TA appointment has 4 hours of mandatory training."],
];
const CAT_NAME = Object.fromEntries(CATS.map(([k, n]) => [k, n]));
const TUTORIAL = [["", "Not set"], ["discussion", "Discussion-based"], ["skills", "Skill development"], ["review", "Exam, test or assignment review"], ["lab", "Laboratories or practicals"], ["none", "None"]];
const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const DDAH_ICON = ic('<rect x="5" y="3.5" width="14" height="17.5" rx="2"/><path d="M9 3.5V2.5h6v1M8.5 10h7M8.5 14h7M8.5 18h4"/>');
const FILL_ICON = ic('<path d="m4 20 9-9"/><path d="M15 4v3M15 13v3M11 8H8M22 8h-3M18.5 5.5l-1.5 1.5M18.5 10.5 17 9"/>');
const PDF_ICON = ic('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M12 11v6M9.5 14.5 12 17l2.5-2.5"/>');
const SHEET_ICON = ic('<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M3.5 15h17M9.5 4v16"/>');
const uid = () => Math.random().toString(36).slice(2, 10);
const num = v => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? x : 0; };
const fmtH = h => { const x = Math.round(num(h) * 100) / 100; return String(x); };
const hoursText = h => `${fmtH(h)} h`;

// A duty's hours: a marking duty's from its papers and minutes, any other's as typed (server: duty_hours).
export function dutyHours(x) {
  if (x.cat === "marking" && (x.n !== undefined && x.n !== "" || x.mins !== undefined && x.mins !== "")) return Math.round(num(x.n) * num(x.mins) / 60 * 100) / 100;
  return Math.round(num(x.hours) * 100) / 100;
}
const duties = p => (Array.isArray(p && p.duties) ? p.duties : []).filter(x => x && CAT_NAME[x.cat]);
// { work: hours on duties, training: training hours, of: the position's hours }
export function totals(p) {
  const ds = duties(p), sum = l => Math.round(l.reduce((a, x) => a + dutyHours(x), 0) * 100) / 100;
  return { work: sum(ds.filter(x => x.cat !== "training")), training: sum(ds.filter(x => x.cat === "training")), of: num(p && p.hours) };
}
// "58 of 60 h": yellow when it adds up, white while there's some left, grey with a warning when it's over.
function hoursPill(p) {
  const { work, of } = totals(p || {});
  if (!p || (!of && !work)) return Kit.pill("Not started");
  if (!of) return Kit.pill(`${fmtH(work)} h, of ?`);
  return Kit.pill(`${fmtH(work)} of ${fmtH(of)} h`, work === of ? "yes" : work > of ? "grey" : "");
}
const nameOf = p => p.name || p.email;
const sortName = n => { const w = String(n || "").trim().split(/\s+/); return `${w[w.length - 1]} ${w.slice(0, -1).join(" ")}`.toLowerCase(); };

// Fill In's duties into someone's: its own duties (made or changed by hand) stay; the ones it made before are
// made again; one it made that was changed by hand (now "from" it) or taken off (in "skip") isn't put back.
export function fillIn(p, made) {
  const list = duties(p), mine = list.filter(x => !x.src), had = new Map(list.filter(x => x.src).map(x => [x.src, x]));
  const changed = new Set(list.map(x => x.from).filter(Boolean)), skip = new Set(p.skip || []);
  const fresh = made.filter(x => !changed.has(x.src) && !skip.has(x.src)).map(x => ({ ...x, id: (had.get(x.src) || {}).id || x.id || uid() }));
  const before = new Set(had.keys());
  p.duties = [...mine, ...fresh];
  return { added: fresh.filter(x => !before.has(x.src)).length, again: fresh.filter(x => before.has(x.src)).length, gone: [...before].filter(s => !fresh.some(x => x.src === s)).length };
}

// ── Reading and saving ───────────────────────────────────────────────
function keeper(ctx, c, t, onStatus) {
  const { Store, area, toast } = ctx, repo = area(Store.PRIV), path = PATH(c, t);
  const st = { data: null, sha: undefined };
  let timer = 0, saving = null, again = false;
  st.load = async () => {
    const f = await Store.readFile(repo, path);
    let d = null; try { d = f ? JSON.parse(f.text) : null; } catch (_) { d = null; }
    st.data = d && typeof d === "object" ? d : { format: "lectern-ddah/1", course: {}, people: {} };
    if (!st.data.course || typeof st.data.course !== "object") st.data.course = {};
    if (!st.data.people || typeof st.data.people !== "object") st.data.people = {};
    st.sha = f ? f.sha : null;
    st.fresh = !f;
    return st.data;
  };
  st.changed = () => { onStatus("Saving…"); clearTimeout(timer); timer = setTimeout(save, 500); };
  st.flush = async () => { if (timer) { clearTimeout(timer); timer = 0; await save(); } if (saving) await saving; };
  async function save() {
    timer = 0;
    if (saving) { again = true; return saving; }
    saving = (async () => {
      try { st.sha = await Store.writeText(repo, path, JSON.stringify(st.data, null, 1) + "\n", "DDAHs", st.sha); onStatus(""); }
      catch (e) { onStatus("Not saved", true); toast(e.conflict ? "The DDAHs were changed somewhere else. Reload this page to see them; your last change wasn't saved." : `Couldn't save. ${e.message}`); }
      finally { saving = null; if (again) { again = false; save(); } }
    })();
    return saving;
  }
  return st;
}

// A download from Lectern's server (a PDF or the spreadsheet), with its error said in a toast.
async function download(ctx, url, name, btn) {
  const was = btn && btn.innerHTML;
  if (btn) { btn.disabled = true; btn.textContent = "Making it…"; }
  try {
    const r = await fetch(url, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) { let m = ""; try { m = (await r.json()).error; } catch (_) {} throw new Error(m || `Something went wrong (${r.status}).`); }
    const href = URL.createObjectURL(await r.blob()), a = document.createElement("a");
    a.href = href; a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(href), 60000);
    return true;
  } catch (e) { ctx.toast(`Couldn't download it. ${e.message}`); return false; }
  finally { if (btn) { btn.disabled = false; btn.innerHTML = was; } }
}

const apiBase = (ctx, c, t) => `/api/ddah/${encodeURIComponent(ctx.owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;
const teamBase = (ctx, c, t) => `/api/teams/${encodeURIComponent(ctx.owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;

// ── The list: the course's details, and every TA ─────────────────────
export function ddahListPage(ctx, r) {
  const { $, esc, pageHTML, go, renderPath, steps, api, canEdit, ICON } = ctx, { c, t } = r;
  const here = () => { const x = ctx.route(); return x.page === "ddah" && x.c === c && x.t === t && !x.p; };
  renderPath([...steps, { label: "DDAHs" }]);
  if (!canEdit(c, t)) return ddahPage(ctx, { ...r, p: "me" });   // a TA: their own
  const st = keeper(ctx, c, t, (text, bad) => { const el = $("#dd-status"); if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } });
  pageHTML(`<div class="lt-in"><div class="lx dd-page">
    <div class="lx-head"><h1>DDAHs</h1><span class="spacer"></span><span class="lx-status" id="dd-status"></span>
      <button type="button" class="lt-btn" id="dd-tapp" title="A spreadsheet of every DDAH, in the columns TAPP's DDAH import reads">${SHEET_ICON}Export for TAPP</button>
      <button type="button" class="lt-btn" id="dd-pdfs" title="Every TA's DDAH form, one PDF, to print and sign">${PDF_ICON}Download PDFs</button></div>
    <p class="lx-lede">Each TA's Description of Duties and Allocation of Hours. Fill one in from what Lectern knows about the course, change it as you like, then export them all for TAPP or print the forms to sign. Each TA sees their own.</p>
    <div id="dd-body"><div class="lt-loading" style="min-height:160px">Reading the DDAHs…</div></div>
  </div></div>`);
  (async () => {
    let team, book, about;
    try { [team, book, about] = await Promise.all([api(teamBase(ctx, c, t)), ctx.book().catch(() => null), ctx.about().catch(() => null), st.load()]); }
    catch (e) { if (here()) $("#dd-body").innerHTML = `<p class="lt-note err">Couldn't read the DDAHs. ${esc(e.message)}</p>`; return; }
    if (!here()) return;
    const C = st.data.course, owner = team.people.find(p => p.role === "owner") || {};
    const enrolled = ((book && book.students) || []).filter(s => !s.dropped).length;
    // A new file starts with what Lectern knows: the course's code and title, its owner, its class.
    if (st.fresh && !C.position) Object.assign(C, { position: c.toUpperCase(), title: (about && about.title) || "", supervisor: nameOf(owner) || "", ...(enrolled ? { enrolment: enrolled } : {}) });
    // (With TAs added who haven't joined yet: their DDAH can be made first, and becomes theirs when they accept.)
    const people = [...team.people, ...(team.invites || [])].filter(p => p.role === "ta" || st.data.people[p.id]).sort((a, b) => sortName(nameOf(a)).localeCompare(sortName(nameOf(b))));
    const row = p => {
      const d = st.data.people[p.id], { training } = totals(d || {});
      const meta = [p.role === "ta" ? "" : `${ctx.ROLE_NAME[p.role] || p.role} now`, p.pending ? "Not joined yet" : "", d && d.utorid ? d.utorid : p.email, d && d.hours ? `${fmtH(d.hours)} hour position` : "No hours yet", training ? `${fmtH(training)} h training` : ""].filter(Boolean).join(" · ");
      return Kit.row({ lead: Kit.avatar(nameOf(p), p.role), title: esc(nameOf(p)), meta: esc(meta), right: hoursPill(d), attrs: `data-open="${esc(p.id)}" role="button" tabindex="0"`, cls: "dd-row" });
    };
    const f = (k, label, ph, type = "text", extra = "") => `<label class="lx-f">${label}<input type="${type}" data-c="${k}" value="${esc(C[k] ?? "")}" placeholder="${esc(ph)}" autocomplete="off"${extra}></label>`;
    $("#dd-body").innerHTML = `
      <h3 class="lx-sec lx-first">Course</h3>
      <p class="lx-help">On every TA's form.</p>
      <div class="lx-grid dd-grid3">${f("position", "Course code", "e.g. CSC258H1F")}${f("title", "Course title", "e.g. Computer Organization")}${f("department", "Department", "e.g. Computer Science")}</div>
      <div class="lx-grid dd-grid3">${f("supervisor", "Course supervisor", "Who prepares the DDAHs")}${f("enrolment", "Estimated enrolment", enrolled ? String(enrolled) : "e.g. 300", "number", ' min="0" step="1"')}<span></span></div>
      <h3 class="lx-sec">Teaching Assistants</h3>
      <p class="lx-help">Everyone who's a TA on the teaching team. Open one to fill in their duties.</p>
      <div class="kit-list">${Kit.countRow(`${people.length} TA${people.length === 1 ? "" : "s"}`)}
        ${people.map(row).join("") || Kit.emptyRow("No TAs yet. Add them to the Teaching Team, on the offering's page, as TAs.")}</div>`;
    $("#dd-body").querySelectorAll("[data-c]").forEach(el => { el.oninput = () => { const k = el.dataset.c, v = el.value.trim(); if (v === "") delete C[k]; else C[k] = k === "enrolment" ? Math.max(0, Math.round(num(v))) : v; st.changed(); }; });
    $("#dd-body").querySelectorAll("[data-open]").forEach(el => {
      const open = async () => { await st.flush(); go({ page: "ddah", c, t, p: el.dataset.open }); };
      el.onclick = open; el.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    });
    $("#dd-tapp").onclick = async e => {
      await st.flush();
      if (!Object.keys(st.data.people).length) return ctx.toast("There are no DDAHs to export yet. Open a TA's to fill it in.");
      if (await download(ctx, `${apiBase(ctx, c, t)}/tapp.csv`, `${c}-${t}-ddahs-tapp.csv`, e.currentTarget))
        ctx.toast("In TAPP, open your position's DDAHs and Import this file. TAs are matched by UTORid, or by name.");
    };
    $("#dd-pdfs").onclick = async e => { await st.flush(); await download(ctx, `${apiBase(ctx, c, t)}/pdf?user=all&download=1`, `${c}-${t}-ddahs.pdf`, e.currentTarget); };
  })();
}

// ── One TA's DDAH ────────────────────────────────────────────────────
export function ddahPage(ctx, r) {
  const { $, esc, pageHTML, go, renderPath, steps, api, canEdit, ICON, toast, confirmBox } = ctx, { c, t } = r;
  const lead = canEdit(c, t);
  const listStep = { label: "DDAHs", go: () => go({ page: "ddah", c, t }) };
  const here = () => { const x = ctx.route(); return x.page === "ddah" && x.c === c && x.t === t && String(x.p || "me") === String(r.p); };
  const st = keeper(ctx, c, t, (text, bad) => { const el = $("#dd-status"); if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } });
  pageHTML(`<div class="lt-in"><div class="lx ed dd-page"><div id="dd-one"><div class="lt-loading" style="min-height:200px">Reading the DDAH…</div></div></div></div>`);
  let who, P, C, id;
  (async () => {
    try {
      const team = await api(teamBase(ctx, c, t));
      id = r.p === "me" ? String(team.me) : String(r.p);
      who = team.people.find(p => String(p.id) === id) || (team.invites || []).find(p => String(p.id) === id);
      if (lead) { await st.load(); C = st.data.course; P = st.data.people[id] || null; }
      else {
        if (id !== String(team.me)) throw new Error("You can see only your own DDAH.");
        const m = await api(`${apiBase(ctx, c, t)}/mine`); C = m.course || {}; P = m.ddah || null;
      }
    } catch (e) { if (here()) { renderPath([...steps, ...(lead ? [listStep] : []), { label: "DDAH" }]); $("#dd-one").innerHTML = `<p class="lt-note err">Couldn't read the DDAH. ${esc(e.message)}</p>`; } return; }
    if (!here()) return;
    if (!who) { renderPath([...steps, listStep, { label: "DDAH" }]); $("#dd-one").innerHTML = `<p class="lt-note">They're not on this offering's teaching team any more.</p>`; return; }
    renderPath([...steps, ...(lead ? [listStep] : []), { label: lead ? nameOf(who) : "My DDAH" }]);
    if (!lead && !P) { $("#dd-one").innerHTML = `<div class="lx-editor"><p class="lx-empty">Your DDAH isn't here yet: the course's coordinators make it.</p></div>`; return; }
    draw();
  })();
  const me = () => (P || (P = st.data.people[id] = { hours: "", duties: [] }));
  const touch = () => { me().updated = new Date().toISOString(); st.changed(); summary(); };

  function dutyRow(x, i) {
    const dis = lead ? "" : " disabled", h = dutyHours(x);
    const tag = x.src && lead ? `<span class="dd-auto" title="Filled in from Lectern. Change it and it's yours: Fill In leaves it alone.">From Lectern</span>` : "";
    const bin = lead ? `<button type="button" class="lx-ic quiet" data-del="${esc(x.id)}" title="Remove this duty" aria-label="Remove this duty">${ICON.trash}</button>` : "";
    if (x.cat === "marking") return `<div class="dd-duty dd-mark" data-id="${esc(x.id)}">
        <label class="lx-f dd-what">What${tag}<input type="text" data-k="text" value="${esc(x.text || "")}" placeholder="e.g. Assignment 1"${dis}></label>
        <label class="lx-f">Papers<input type="number" data-k="n" value="${esc(x.n ?? "")}" min="0" step="1"${dis}></label>
        <label class="lx-f">Min. each<input type="number" data-k="mins" value="${esc(x.mins ?? "")}" min="0" step="1"${dis}></label>
        <label class="lx-f">Ready to mark<input type="date" data-k="avail" value="${esc(x.avail || "")}"${dis}></label>
        <label class="lx-f">Due back in<input type="text" data-k="back" value="${esc(x.back || "")}" placeholder="e.g. 7 days"${dis}></label>
        <div class="lx-f dd-h">Hours<span class="dd-calc" data-calc>${esc(fmtH(h))}</span></div>${bin}</div>`;
    return `<div class="dd-duty" data-id="${esc(x.id)}">
        <label class="lx-f dd-what">What${tag}<input type="text" data-k="text" value="${esc(x.text || "")}" placeholder="${esc(CAT_NAME[x.cat])}"${dis}></label>
        <label class="lx-f dd-h">Hours<input type="number" data-k="hours" value="${esc(x.hours ?? "")}" min="0" step="0.25"${dis}></label>${bin}</div>`;
  }
  function section([k, name, help]) {
    const list = duties(P).filter(x => x.cat === k), sum = list.reduce((a, x) => a + dutyHours(x), 0);
    return `<h3 class="lx-sec">${esc(name)}</h3><p class="lx-help">${esc(help)}</p>
      <div class="kit-list dd-list" data-cat="${k}">${Kit.countRow(`${list.length} dut${list.length === 1 ? "y" : "ies"} · ${hoursText(Math.round(sum * 100) / 100)}`, ...(lead ? [`<button type="button" class="lt-btn add" data-add="${k}">${ICON.plus}Add a Duty</button>`] : []))}
        ${list.map(dutyRow).join("") || Kit.emptyRow("None.")}</div>`;
  }
  function summaryHTML() {
    const { work, training, of } = totals(P || {}), left = Math.round((of - work) * 100) / 100;
    const say = !of ? "Set the position's hours, at the top." : left === 0 ? "Every hour of the position is allocated." : left > 0 ? `${fmtH(left)} h left to allocate.` : `${fmtH(-left)} h more than the position has.`;
    return `<div class="dd-total${of && left === 0 ? " ok" : left < 0 ? " over" : ""}"><div><b>${hoursText(work)}</b> of ${of ? hoursText(of) : "? h"}</div><span>${esc(say)}${training ? ` Plus ${hoursText(training)} of training.` : ""}</span></div>`;
  }
  function summary() {
    const el = $("#dd-total"); if (el) el.innerHTML = summaryHTML();
    const pill = $("#dd-pill"); if (pill) pill.innerHTML = hoursPill(P);
    document.querySelectorAll(".dd-list[data-cat]").forEach(box => {
      const list = duties(P).filter(x => x.cat === box.dataset.cat), sum = list.reduce((a, x) => a + dutyHours(x), 0), n = box.querySelector(".kit-count > span");
      if (n) n.textContent = `${list.length} dut${list.length === 1 ? "y" : "ies"} · ${hoursText(Math.round(sum * 100) / 100)}`;
    });
  }

  function draw() {
    const p = P || {}, dis = lead ? "" : " disabled";
    const seg = (k, opts) => `<span class="lt-seg lt-seg-sm" role="radiogroup">${opts.map(([v, n]) => `<button type="button" role="radio" data-seg="${k}" data-v="${v}" aria-checked="${p[k] === v}" aria-pressed="${p[k] === v}"${dis}>${esc(n)}</button>`).join("")}</span>`;
    const meta = [who.email, ctx.ROLE_NAME[who.role] || who.role, p.updated ? `Changed ${new Date(p.updated).toLocaleString(undefined, { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}` : ""].filter(Boolean).join(" · ");
    $("#dd-one").innerHTML = `<div class="lx-editor dd-ed">
      <div class="lt-req-top"><div><p class="gr-kind">${DDAH_ICON}DDAH</p>
        <h2>${esc(nameOf(who))}<span class="lt-req-of"> / ${esc(C.position || c.toUpperCase())}</span></h2>
        <p class="lt-req-meta">${esc(meta)}</p></div><span id="dd-pill">${hoursPill(P)}</span></div>
      <div class="dd-tools">${lead ? `<button type="button" class="lt-btn" id="dd-fill" title="Add their sections and office hours, the marking, the tests' sessions, and the usual meetings and training">${FILL_ICON}Fill In From Lectern</button>` : ""}
        <button type="button" class="lt-btn" id="dd-pdf">${PDF_ICON}Download PDF</button><span class="spacer"></span><span class="lx-status" id="dd-status"></span></div>
      ${lead ? "" : `<p class="lt-note">Your course's coordinators make your DDAH. Ask them about any change.</p>`}
      <h3 class="lx-sec">Appointment</h3>
      <div class="lx-grid dd-grid3">
        <label class="lx-f">Hours for the position<input type="number" data-p="hours" value="${esc(p.hours ?? "")}" min="0" step="0.5" placeholder="As in the letter of offer"${dis}></label>
        <label class="lx-f">UTORid<input type="text" data-p="utorid" value="${esc(p.utorid || "")}" placeholder="For TAPP to find them" autocomplete="off" spellcheck="false"${dis}></label>
        <label class="lx-f">Enrolment per TA section<input type="number" data-p="perSection" value="${esc(p.perSection ?? "")}" min="0" step="1" placeholder="e.g. 30"${dis}></label></div>
      <div class="lx-grid dd-grid3 dd-grid-b">
        <label class="lx-f">Tutorial category<select data-p="tutorial"${dis}>${TUTORIAL.map(([v, n]) => `<option value="${v}"${(p.tutorial || "") === v ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
        <div class="lx-f">Tutorial size${seg("size", [["small", "30 or less"], ["large", "31 or more"]])}</div><span></span></div>
      <label class="lt-check"><input type="checkbox" data-p="first"${p.first ? " checked" : ""}${dis}> <span><b>First TA appointment</b> <small>4 hours of mandatory training, added by Fill In.</small></span></label>
      <label class="lt-check"><input type="checkbox" data-p="otherCampus"${p.otherCampus ? " checked" : ""}${dis}> <span><b>Teaching on a campus other than their own</b></span></label>
      <div id="dd-cats">${CATS.map(section).join("")}</div>
      <h3 class="lx-sec">Total</h3>
      <div id="dd-total">${summaryHTML()}</div>
    </div>`;
    wire();
  }

  function wire() {
    $("#dd-pdf").onclick = async e => {
      if (lead) await st.flush();
      if (lead && !st.data.people[id]) return toast("There's nothing in their DDAH yet.");
      await download(ctx, `${apiBase(ctx, c, t)}/pdf?user=${encodeURIComponent(id)}&download=1`, `${c}-${t}-${String(nameOf(who)).toLowerCase().replace(/[^\w]+/g, "-")}-ddah.pdf`, e.currentTarget);
    };
    if (!lead) return;
    const one = $("#dd-one");
    one.querySelectorAll("[data-p]").forEach(el => {
      const k = el.dataset.p;
      el.oninput = el.onchange = () => {
        const v = el.type === "checkbox" ? el.checked : el.value.trim();
        if (v === "" || v === false) delete me()[k]; else me()[k] = el.type === "number" ? num(v) : v;
        touch();
      };
    });
    one.querySelectorAll("[data-seg]").forEach(b => { b.onclick = () => {
      const on = b.getAttribute("aria-pressed") !== "true";
      if (on) me()[b.dataset.seg] = b.dataset.v; else delete me()[b.dataset.seg];
      b.parentElement.querySelectorAll("button").forEach(x => { const y = on && x === b; x.setAttribute("aria-pressed", y); x.setAttribute("aria-checked", y); });
      touch();
    }; });
    const cats = $("#dd-cats");
    cats.oninput = e => {
      const rowEl = e.target.closest("[data-id]"), k = e.target.dataset.k; if (!rowEl || !k) return;
      const x = duties(P).find(y => y.id === rowEl.dataset.id); if (!x) return;
      const v = e.target.value;
      if (["n", "mins", "hours"].includes(k)) { if (v === "") delete x[k]; else x[k] = num(v); } else if (v.trim() === "") delete x[k]; else x[k] = v.trim();
      if (x.src) { x.from = x.src; delete x.src; const tg = rowEl.querySelector(".dd-auto"); if (tg) tg.remove(); }   // changed by hand: Fill In leaves it alone
      if (x.cat === "marking") { x.hours = dutyHours(x); const out = rowEl.querySelector("[data-calc]"); if (out) out.textContent = fmtH(x.hours); }
      touch();
    };
    cats.onclick = e => {
      const add = e.target.closest("[data-add]"), del = e.target.closest("[data-del]");
      if (add) {
        const k = add.dataset.add, x = { id: uid(), cat: k, text: "", ...(k === "marking" ? { n: "", mins: "", back: "7 days", hours: 0 } : { hours: "" }) };
        me().duties = [...duties(me()), x]; touch(); redrawCats();
        const el = document.querySelector(`.dd-duty[data-id="${x.id}"] input[data-k="text"]`); if (el) el.focus();
      }
      if (del) {
        const x = duties(P).find(y => y.id === del.dataset.del); if (!x) return;
        const s = x.src || x.from; if (s) me().skip = [...new Set([...(me().skip || []), s])];   // Fill In won't put it back
        me().duties = duties(me()).filter(y => y !== x); touch(); redrawCats();
      }
    };
    const fill = $("#dd-fill");
    fill.onclick = async () => {
      fill.disabled = true;
      try {
        me(); await st.flush();
        const { duties: made } = await api(`${apiBase(ctx, c, t)}/suggest?user=${encodeURIComponent(id)}`);
        const n = fillIn(me(), made); touch(); redrawCats();
        toast(n.added || n.again || n.gone ? `Filled in from Lectern: ${n.added} new duties${n.again ? `, ${n.again} brought up to date` : ""}${n.gone ? `, ${n.gone} no longer there` : ""}. Duties you changed or added are kept.` : "Nothing to fill in: Lectern has no sections, office hours or evaluations for them yet.");
      } catch (e) { toast(`Couldn't fill it in. ${e.message}`); }
      finally { fill.disabled = false; }
    };
  }
  function redrawCats() { const box = $("#dd-cats"); if (box) box.innerHTML = CATS.map(section).join(""); summary(); }
}
