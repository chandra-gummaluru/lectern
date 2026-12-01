/* Announcements: written here, and the course page shows each one in the week its date falls in
   (Announcements, and This week). It looks and works like the Gradebook's Evaluations: a list of long
   cards, newest first, and each one's page.

     #/<course>/<term>/announcements          every announcement, newest first
     #/<course>/<term>/announcements/<id>     one: its title, date and time, and message

   Kept in the offering's private files, <course>/<term>/announcements.json:

     { "format": "lectern-announcements/1",
       "items": [ { "id", "title", "date": "Oct 24, 2026, 13:48", "at": 1792860000000, "body": "Markdown" } ] }

   An offering without one starts from its course page's announcements (course.json), and becomes an
   announcements.json with the first change. A new announcement, and changes to one, are kept only when
   they're saved (Save); saving can email it to the students it's for (server/classmail.py).

   One dated later than now is scheduled: the course page shows it only from its date and time (server/hub.py),
   and, if Email is ticked, it's emailed then (classmail.py's send_due), not when it's saved. */

import { readStamp, writeStamp, whenText, COPY } from "./lectures.js";
import { whenField } from "./when.js";
import { richText } from "./richtext.js";
import { pickMany, pickOne } from "./pick.js";
import { SECTION_ICON, SECTION_NAME, sectionKind, sortSections, runsSection } from "./groups.js";
import { KIND_ICON, EV_ICON, EV_TYPES } from "./lectures.js";
// Its sections (only their students see it; none: everyone). (Older ones had one, "group".)
const groupsOf = x => (Array.isArray(x.groups) ? x.groups.map(String) : x.group ? [String(x.group)] : []);

const COLOR = "#c99a06";
export const MEGAPHONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>';
const uid = () => Math.random().toString(36).slice(2, 10);
const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = n => String(n).padStart(2, "0");
const stampOf = d => `${MON3[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
const timeOf = a => { const t = Date.parse(String(a.date || "")); return isNaN(t) ? a.at || 0 : t; };
// When it's posted (its date and time; no date: when it was written), and whether that's still to come (scheduled).
const postsAt = a => { const { date, time } = readStamp(a.date); if (!date) return null; const t = new Date(`${date}T${time || "00:00"}`).getTime(); return isNaN(t) ? null : t; };
const later = a => { const t = postsAt(a); return t !== null && t > Date.now(); };
// A line of the message, for the list: without its Markdown.
const plain = s => String(s || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>]+/g, "").replace(/^\s*[-+]\s+/gm, "").replace(/\s+/g, " ").trim();

function fromCoursePage(page) {
  const items = [];
  ((page && page.sections) || []).filter(s => s && s.type === "schedule").forEach(s => (s.weeks || []).forEach(w => (w && w.announcements || []).forEach(a => {
    if (a && ((a.title || "").trim() || (a.body || "").trim())) items.push({ id: uid(), title: a.title || "", date: a.date || "", at: a.at || 0, body: a.body || "" });
  })));
  return { format: "lectern-announcements/1", items };
}

// A new announcement, posted now (the calendar's Announce It): added to the offering's announcements, then
// emailed to the students it's for. Its id.
export async function addAnnouncement({ Store, repo, pub, api, owner, c, t, title, body, groups }) {
  const path = `${c}/${t}/announcements.json`, now = new Date(), x = { id: uid(), title, date: stampOf(now), at: now.getTime(), body, ...(groups && groups.length ? { groups } : {}) };
  for (let k = 0; ; k++) {
    const f = await Store.readFile(repo, path);
    let d;
    if (f) d = JSON.parse(f.text);
    else { const pg = pub ? await Store.readText(pub, `${c}/${t}/course.json`).catch(() => null) : null; let page = null; try { page = pg ? JSON.parse(pg).page : null; } catch (_) {} d = fromCoursePage(page); }
    if (!Array.isArray(d.items)) d.items = [];
    d.items.push(x);
    try { await Store.writeText(repo, path, JSON.stringify(d, null, 1) + "\n", "Announcements", f ? f.sha : null); break; }
    catch (e) { if (!e.conflict || k) throw e; }
  }
  const mail = `/api/mail/${encodeURIComponent(owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/announcement`;
  await api(mail, { id: x.id, title, body, groups: groups || [] }).catch(() => null);
  return x.id;
}

export function announcementsPage(ctx, r) {
  const { $, esc, pageHTML, toast, confirmBox, go, Store, area, canEdit, ICON, renderPath, steps, markdown, api, owner } = ctx;
  const { c, t } = r, path = `${c}/${t}/announcements.json`, repo = area(Store.PRIV), edit = canEdit(c, t);
  // An instructor writes only for their sections (the ones they run): one for one of
  // those groups, or about one of those groups' activities. Everyone's, and other groups', are the coordinators'.
  const lim = () => { const L = new Set(); if (!edit) (st.groups || []).forEach(g => { if (runsSection(g, ctx.me)) L.add(g.id); }); return L; };
  const forOf = x => { const on = String(x.on || ""); if (on.startsWith("act:")) { const a = (st.acts || []).find(y => `act:${y.id}` === on); return a ? a.groups || [] : []; } return groupsOf(x); };
  const mayAnn = x => { if (edit) return true; const L = lim(), G = forOf(x); return G.length > 0 && G.every(g => L.has(g)); };
  // (Instructors write theirs into the course's announcements, once a coordinator has started them.)
  const mayAdd = () => edit || (lim().size > 0 && st.sha !== null);
  const key = `${r.o || ""}/${c}/${t}`;
  const here = () => { const x = ctx.route(); return x.page === "announcements" && x.c === c && x.t === t; };
  const st = (announcementsPage.state = announcementsPage.state && announcementsPage.state.key === key ? announcementsPage.state : { key, data: null, sha: undefined, mail: {} });
  const mailAPI = `/api/mail/${encodeURIComponent(owner())}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/announcement`;

  async function load() {
    pageHTML(`<div class="lt-in"><div class="lt-loading" style="min-height:200px">Reading the announcements…</div></div>`);
    try {
      // What one can be about, and who it's for, first: the page may be drawn again as soon as there's data.
      const [G, A, E] = await Promise.all([ctx.groups ? ctx.groups().catch(() => []) : [], ctx.activities ? ctx.activities().catch(() => []) : [], ctx.evaluations ? ctx.evaluations().catch(() => []) : []]);
      st.groups = G; st.acts = A; st.evals = E;
      // The scheduled ones waiting to be emailed when they're posted.
      st.mail = await fetch(`${mailAPI}/scheduled`, { credentials: "same-origin" }).then(r => (r.ok ? r.json() : null)).then(d => (d && d.scheduled) || {}).catch(() => ({}));
      const f = await Store.readFile(repo, path);
      if (f) { st.data = JSON.parse(f.text); st.sha = f.sha; }
      else {
        const pg = await Store.readText(area(Store.PUB), `${c}/${t}/course.json`).catch(() => null);
        let page = null; try { page = pg ? JSON.parse(pg).page : null; } catch (_) {}
        st.data = fromCoursePage(page); st.sha = null;
      }
      if (!Array.isArray(st.data.items)) st.data.items = [];
    } catch (e) { if (here()) pageHTML(`<div class="lt-in"><p class="lt-note err">Couldn't read the announcements. ${esc(e.message)}</p></div>`); return; }
    if (here()) draw();
  }

  // Saving: a moment after each change, one save at a time, kept with the offering's announcements (not this
  // drawing of the page: opening another announcement mustn't start a second save beside the first).
  function changed() { status("Saving…"); clearTimeout(st.timer); st.timer = setTimeout(save, 500); }
  async function save() {
    if (st.saving) { st.again = true; return; }
    st.saving = (async () => {
      try { st.sha = await Store.writeText(repo, path, JSON.stringify(st.data, null, 1) + "\n", "Announcements", st.sha); status(""); }
      catch (e) { status("Not saved", true); toast(e.conflict ? "The announcements were changed somewhere else. Reload this page to see them; your last change wasn't saved." : `Couldn't save. ${e.message}`); }
      finally { st.saving = null; if (st.again) { st.again = false; save(); } }
    })();
  }
  function status(text, bad) { const el = $("#an-status"); if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } }
  const status$ = () => (mayAdd() ? `<span class="lx-status" id="an-status"></span>` : "");
  const taNote = (x = null) => (!edit && !x && lim().size && st.sha === null ? `<p class="lt-note lx-note">You can write announcements for your sections once a coordinator has written the course's first one here.</p>` : (edit || (x ? mayAnn(x) : mayAdd()) ? (edit || x ? "" : `<p class="lt-note lx-note">You can write announcements for your activity groups; the coordinators write everyone's.</p>`) : `<p class="lt-note lx-note">You can read ${x ? "this announcement" : "the announcements"}; ${x ? "it's someone else's" : "the coordinators and instructors write them"}.</p>`));
  const whenOf = x => (later(x) ? `Scheduled for ${whenText(x.date, true)}${st.mail[x.id] ? " · emailed then" : ""}` : whenText(x.date, true) || "No date yet");

  function draw() {
    const a = r.a && (st.data.items.find(x => x.id === r.a) || (st.draft && st.draft.id === r.a ? st.draft : null));
    return a ? drawOne(a) : drawList();
  }

  function drawList() {
    renderPath([...steps, { label: "Announcements" }]);
    const list = st.data.items.slice().sort((x, y) => timeOf(y) - timeOf(x));
    // One list (the Kit's): its count row holds the search and Add an Announcement. Each row: when, who it's for,
    // whether it's scheduled; then the start of what it says.
    const gname = id => (((st.groups || []).find(g => String(g.id) === id) || {}).name || "");
    const who = x => { const G = groupsOf(x).map(gname).filter(Boolean); return G.length ? G.join(", ") : "Everyone"; };
    const q = (st.q || "").trim().toLowerCase(), shown = list.filter(x => !q || `${x.title} ${plain(x.body)}`.toLowerCase().includes(q));
    pageHTML(`<div class="lt-in"><div class="lx">
      <div class="lx-head"><h1>Announcements</h1><span class="spacer"></span>${status$()}</div>
      <p class="lx-lede">News for the class. Each one goes in the week of its date on the course page, and is emailed to the students it's for.</p>
      ${taNote()}
      <div class="kit-list lx-klist"><div class="kit-count"><span>${list.length} announcement${list.length === 1 ? "" : "s"}</span><div class="kit-tools">
        ${list.length > 3 ? `<label class="kit-find"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg><input type="search" id="an-find" placeholder="Search announcements" value="${esc(st.q || "")}"></label>` : ""}
        ${mayAdd() ? `<button type="button" class="lt-btn add" id="an-new">${ICON.plus}Add an Announcement</button>` : ""}</div></div>
      ${shown.map(x => `<div class="kit-row lx-ann" data-an="${esc(x.id)}" role="button" tabindex="0">
          <span class="kit-row-ic">${MEGAPHONE}</span>
          <div class="kit-row-main"><div class="kit-row-t">${esc(x.title || "Untitled")}</div>
            <div class="kit-row-m">${esc([whenOf(x), who(x)].join(" · "))}</div>${plain(x.body) ? `<div class="kit-row-m lx-clip">${esc(plain(x.body))}</div>` : ""}</div>
          ${later(x) ? `<div class="kit-row-r"><span class="kit-pill grey">Scheduled</span></div>` : ""}</div>`).join("")}
      ${list.length ? (shown.length ? "" : `<div class="kit-empty">No announcement matches.</div>`) : `<div class="kit-empty">No announcements yet.${edit ? " Write the first one: the course page shows it in the week of its date." : ""}</div>`}</div>
    </div></div>`);
    const f = $("#an-find");
    if (f) f.oninput = () => { st.q = f.value; const at = f.selectionStart; drawList(); const g = $("#an-find"); g.focus(); g.setSelectionRange(at, at); };
    document.querySelectorAll("[data-an]").forEach(b => {
      const open = () => go({ page: "announcements", c, t, a: b.dataset.an });
      b.onclick = e => { if (e.target.closest("a, button")) return; open(); };
      b.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target === b) { e.preventDefault(); open(); } };
    });
    if (!mayAdd()) return;
    document.querySelectorAll("[data-dup]").forEach(b => { b.onclick = e => {
      e.stopPropagation();
      const x = st.data.items.find(y => y.id === b.dataset.dup); if (!x) return;
      st.draft = { ...JSON.parse(JSON.stringify(x)), id: uid(), title: x.title ? `${x.title} (copy)` : "", date: stampOf(new Date()), at: Date.now() };
      go({ page: "announcements", c, t, a: st.draft.id });
    }; });
    $("#an-new").onclick = () => {
      st.draft = { id: uid(), title: "", date: stampOf(new Date()), at: Date.now(), body: "", ...(edit ? {} : { groups: [...lim()].slice(0, 1) }) };
      go({ page: "announcements", c, t, a: st.draft.id });
    };
  }

  // Scheduled (dated later than now): what the page says about it, and what Email does.
  const schedNote = x => (later(x) ? `Scheduled: students see it on the course page from ${whenText(x.date, true)}. Until then, only the teaching team does.` : "");
  const mailLabel = x => (later(x) ? "Email it to the students it's for when it's posted" : "Email it to the students it's for");

  // One announcement, worked on as a copy: kept (and emailed, if ticked) only when it's saved.
  function drawOne(orig) {
    const isNew = orig === st.draft;
    if (!isNew && (!st.work || st.work.id !== orig.id)) st.work = { id: orig.id, x: JSON.parse(JSON.stringify(orig)), dirty: false };
    const x = isNew ? orig : st.work.x;
    const changed = () => { if (!isNew) st.work.dirty = true; mark(); };
    const mark = () => { const b = $("#an-save"); if (b) b.disabled = !(isNew || st.work.dirty); status(isNew ? "Not saved yet" : st.work.dirty ? "Unsaved changes" : ""); };
    const crumbs = () => renderPath([...steps, { label: "Announcements", go: () => go({ page: "announcements", c, t }) }, { label: x.title || "New announcement" }]);
    crumbs();
    const edit = mayAnn(x), L = lim();   // (here: may this one be changed)
    const when = readStamp(x.date), dis = edit ? "" : " disabled";
    pageHTML(`<div class="lt-in"><div class="lx ed">
      ${taNote(x)}
      <p class="lt-note lx-note" id="an-sched"${later(x) ? "" : " hidden"}>${schedNote(x)}</p>
      <div class="lx-editor" style="--c:${COLOR}">
        <div class="lx-ed-head"><span class="lx-kicon big" aria-hidden="true">${MEGAPHONE}</span><div class="gr-tt"><p class="gr-kind">Announcement</p><h2 id="an-h">${esc(x.title || "New announcement")}</h2></div>
          <span class="lx-acts">${status$()}${edit && !isNew ? `<button type="button" class="lx-ic" id="an-del" title="Delete this announcement" aria-label="Delete this announcement">${ICON.trash}</button>` : ""}</span></div>
        <h3 class="lx-sec lx-first">General</h3>
        <div class="lx-grid ann">
          <label class="lx-f">Title<input type="text" id="an-title" value="${esc(x.title)}" placeholder="e.g. Midterm rooms posted"${dis}></label>
          <div class="lx-f">When<div id="an-when-f"></div></div>
        </div>
        <div class="lx-grid two an-row">
          <div class="lx-f">About<div id="an-on-f"></div></div>
          <div class="lx-f">For<div id="an-groups"></div></div>
        </div>

        <h3 class="lx-sec">Message</h3>
        <div id="an-body"></div>
        <h3 class="lx-sec">Discussion</h3>
        <label class="lx-tick"><input type="checkbox" id="an-disc"${x.discussion === false ? "" : " checked"}${dis}><b>Allow discussion</b><span>Students can post about it on the course page, and comment on each other's posts.</span></label>
        ${isNew || x.discussion === false ? "" : `<div data-dc-slot="ann:${esc(x.id)}"></div>`}
        ${edit ? `<div class="an-foot"><label class="lt-check"><input type="checkbox" id="an-mail"${isNew || st.mail[x.id] ? " checked" : ""}> <span id="an-mail-l">${mailLabel(x)}</span></label><span class="spacer"></span>
          <button type="button" class="lx-btn" id="an-cancel">${isNew ? "Discard" : "Undo Changes"}</button><button type="button" class="lx-btn main" id="an-save">${isNew ? "Save" : "Save Changes"}</button></div>` : ""}
      </div>
    </div></div>`);
    whenField($("#an-when-f"), { date: when.date, time: when.time, id: "an-when", label: "When", empty: "Choose a date", timeLabel: "At", disabled: !edit,
      onChange: ({ date, time }) => {
        x.date = date ? writeStamp(date, time) : ""; changed();
        const n = $("#an-sched"), l = $("#an-mail-l");
        if (n) { n.hidden = !later(x); n.textContent = schedNote(x); }
        if (l) l.textContent = mailLabel(x);
      } });
    richText($("#an-body"), { value: x.body, placeholder: "Write it here.", label: "Message", disabled: !edit, onChange: v => { x.body = v; changed(); } });
    // Who it's for: everyone, or sections (several, if need be); about an activity, the activity's own students.
    const forSel = () => {
      const act = String(x.on || "").startsWith("act:") ? (st.acts || []).find(a => `act:${a.id}` === x.on) : null;
      const G = (st.groups || []).slice().sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })), gname = id => ((G.find(g => g.id === id) || {}).name || "");
      const host = $("#an-groups");
      if (act) {
        pickMany(host, { options: [], value: [], empty: (act.groups || []).length ? `${act.groups.map(gname).filter(Boolean).join(", ")}, as its activity is` : "Everyone, as its activity is", id: "an-group", disabled: true });
      } else {
        pickMany(host, { options: G.filter(g => canEdit(c, t) || !edit || L.has(g.id)).map(g => ({ value: g.id, label: g.name || "Untitled section", kick: SECTION_NAME[sectionKind(g)], icon: SECTION_ICON[sectionKind(g)] })), value: groupsOf(x), id: "an-group", label: "For", allowEmpty: canEdit(c, t), emptyHint: "Every student sees it",
          empty: canEdit(c, t) || !edit ? "Everyone in the course" : "Pick your sections", disabled: !edit,
          onChange: v => { delete x.group; if (v.length) x.groups = v; else delete x.groups; changed(); } });
      }
    };
    forSel();
    // What it's about: an activity (under its week) or an evaluation, each with its icon, or nothing in particular.
    const KN = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab", other: "Other" };
    const aboutOpts = [
      ...(st.acts || []).filter(a => canEdit(c, t) || !edit || ((a.groups || []).length && a.groups.every(g => L.has(g))) || x.on === `act:${a.id}`)
        .map(a => ({ value: `act:${a.id}`, label: a.name, kick: KN[a.kind] || "Activity", icon: KIND_ICON[a.kind] || KIND_ICON.other, group: a.week })),
      ...(st.evals || []).map(e => ({ value: `eval:${e.id}`, label: e.title || e.name, kick: e.title ? e.name : EV_TYPES[e.type] || "Evaluation", icon: EV_ICON[e.type] || EV_ICON.assignment, group: "Evaluations" })),
    ];
    pickOne($("#an-on-f"), { options: aboutOpts, value: x.on || "", empty: "Nothing in particular", emptyHint: "A general announcement", search: "Search activities and evaluations", id: "an-on", label: "About",
      disabled: !edit, onChange: v => onChange(v) });
    if (!edit) return;
    // A new one is emailed by default unless the offering's email settings say otherwise.
    if (isNew) fetch(`/api/mail/${encodeURIComponent(owner())}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/prefs`, { credentials: "same-origin" })
      .then(r => (r.ok ? r.json() : null)).then(d => { const b = $("#an-mail"); if (d && b && st.draft === orig) b.checked = d.prefs.send.announcements !== false; }).catch(() => {});
    $("#an-disc").onchange = e => { if (e.target.checked) delete x.discussion; else x.discussion = false; changed(); };
    mark();
    $("#an-cancel").onclick = () => {
      if (isNew) { st.draft = null; go({ page: "announcements", c, t }); return; }
      st.work = null; drawOne(orig);
    };
    $("#an-save").onclick = async () => {
      const b = $("#an-save"); b.disabled = true;
      if (isNew) { st.data.items.push(x); st.draft = null; }
      else { Object.keys(orig).forEach(k => delete orig[k]); Object.assign(orig, JSON.parse(JSON.stringify(x))); st.work.dirty = false; }
      status("Saving…");
      clearTimeout(st.timer); await save(); if (st.saving) await st.saving;
      if ($("#an-status") && $("#an-status").classList.contains("bad")) return;
      const n = r => `${r.total} student${r.total === 1 ? "" : "s"}`, on = whenText(x.date, true);
      if ($("#an-mail") && $("#an-mail").checked) {
        try {
          const res = await api(mailAPI, { id: x.id, title: x.title, body: x.body, groups: forOf(x) });
          if (res.scheduled) st.mail[x.id] = res.at; else delete st.mail[x.id];
          toast(res.scheduled ? `Saved. It'll be posted on ${on}, and emailed to ${n(res)} then.` : res.emailed ? `Saved, and emailed to ${n(res)}.` : `Saved. ${res.why}`);
        } catch (e) { toast(`Saved, but not emailed: ${e.message}`); }
      } else {
        // Unticked: not emailed when its time comes, either.
        if (st.mail[x.id]) { await api(`${mailAPI}/cancel`, { id: x.id }).then(() => delete st.mail[x.id]).catch(e => toast(`Couldn't stop its email: ${e.message}`)); }
        toast(later(x) ? `Saved. It'll be posted on ${on}.` : "Saved.");
      }
      if (isNew) go({ page: "announcements", c, t, a: x.id }, { replace: true }); else drawOne(orig);
    };
    const onChange = val => { if (val) x.on = val; else delete x.on; if (String(x.on || "").startsWith("act:")) { delete x.group; delete x.groups; } else if (!canEdit(c, t) && !groupsOf(x).length) x.groups = [...L].slice(0, 1); forSel(); changed(); };
    let shown = x.title || "New announcement";
    const head = () => { const now = x.title || "New announcement"; if (now === shown) return; shown = now; $("#an-h").textContent = now; crumbs(); };
    $("#an-title").oninput = $("#an-title").onchange = e => { x.title = e.target.value.trim(); head(); changed(); };
    if ($("#an-del")) $("#an-del").onclick = async () => {
      if (!await confirmBox("Delete this announcement?", "It goes from the course page.", "Delete")) return;
      st.data.items = st.data.items.filter(y => y !== orig); st.work = null; status("Saving…"); save();
      if (st.mail[orig.id]) { const id = orig.id; api(`${mailAPI}/cancel`, { id }).then(() => delete st.mail[id]).catch(() => {}); }
      go({ page: "announcements", c, t });
    };
  }

  if (st.data) draw(); else load();
}
