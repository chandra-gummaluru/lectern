/* Students: the offering's class list, in the Students card on its page (Lectern → the offering).

   It's the gradebook's students: <course>/<term>/grades.json in the offering's private files, the file the
   Gradebook opens (it shows them for marks, but doesn't add or change them). Each student is
     { num, first, last, name: "Last, First", f: { email, <field id>: … }, dropped? }
   and what every student has is the gradebook's fields:
     fields: { idLabel, emailDomain, custom: [{ id: "email", label: "Email" }, { id, label }…] }
   The fields are set before the first student is added, and fixed from then on.

   Each enrolled student (not dropped) with an email can sign in to the course page with it and a code it
   emails them (server/students.py, which also says who has signed in and been sent the link).
   Instructors add students here (one at a time, or from a class list), and can send the course page's link
   to anyone who hasn't joined yet. Clicking one opens their page in the gradebook (where one is dropped or
   deleted). Select puts a tick box on each row, and then the count row does one thing to all those ticked:
   Sections, Drop, Re-enrol, Send the Link, Delete (with their marks, and Undo on the toast after). The team
   sees the list. Each change saves straight away. */
import { SECTION_KINDS, SECTION_NAME, SECTION_ICON, sectionKind, sortSections, oneOfEach } from "./groups.js";

const uid = () => Math.random().toString(36).slice(2, 10);
const EMAIL = /^[^\s@,;<>]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i;
const BLANK_FIELDS = () => ({ idLabel: "Student Identifier", emailDomain: "", custom: [{ id: "email", label: "Email" }] });
const cleanDomain = d => String(d || "").trim().toLowerCase().replace(/^.*@/, "").replace(/[^a-z0-9.-]/g, "");
const cleanNum = v => String(v ?? "").trim().replace(/\.0+$/, "");
const withName = s => { s.name = [s.last, s.first].filter(Boolean).join(", "); return s; };
const emailOf = s => String(((s.f || {}).email ?? s.email) || "").trim();
const fieldOf = (s, id) => String(((s.f || {})[id] ?? s[id]) || "");

// What every student has. (An older gradebook without fields: what normalizeBook in the Gradebook makes of it.)
function fieldsOf(b) {
  const x = b && b.fields, list = (b && b.students) || [];
  const F = Object.assign(BLANK_FIELDS(), x || {});
  F.custom = ((x && x.custom) || []).filter(f => f && f.id).map(f => ({ id: String(f.id), label: String(f.label || "Field") }));
  if (!x) {
    if (list.length) F.idLabel = "Student number";
    [["utorid", "UTORid"], ["section", "Section"]].forEach(([k, label]) => { if (list.some(s => s && s[k])) F.custom.push({ id: k, label }); });
  }
  F.custom = [{ id: "email", label: "Email" }, ...F.custom.filter(f => f.id !== "email")];
  F.emailDomain = cleanDomain(F.emailDomain);
  return F;
}
function emailProblem(email, domain) {
  const v = String(email || "").trim().toLowerCase();
  if (!v) return "No email";
  if (!EMAIL.test(v)) return "Email isn't an address";
  return domain && !v.endsWith("@" + domain) ? `Email isn't @${domain}` : "";
}
// ── CSV (as the Gradebook reads class lists) ─────────────────────────
function parseCSV(text) {
  const rows = []; let row = [], cell = "", q = false;
  text = String(text).replace(/^﻿/, "");
  const first = text.split("\n")[0], tabs = (first.match(/\t/g) || []).length, commas = (first.match(/,/g) || []).length;
  if (!tabs && !commas) return text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).map(l => l.split(/\s+/));
  const sep = tabs > commas ? "\t" : ",";
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; continue; }
    if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ""));
}
function guess(headers, tests) {
  const h = headers.map(x => String(x).toLowerCase().trim());
  for (const t of tests) { const k = h.findIndex(x => (t instanceof RegExp ? t.test(x) : x === t)); if (k >= 0) return k; }
  return -1;
}
const NUM_COL = [/student\s*(id\s*)?(number|#|no\.?)/, "sis user id", "id number", "student id", "student_number", "studentnumber", /^id$/, /\bid\b/];

const ui = {};   // per offering: what's typed in Find a student

export async function studentsCard(ctx, c, t) {
  const { box, esc, toast, modal, confirmBox, Store, area, api, owner, lead, ICON, here, gradebook, changedBook, termName, openStudent, groups, groupIds } = ctx;
  const path = `${c}/${t}/grades.json`, repo = area(Store.PRIV), key = `${owner}/${c}/${t}`;
  const base = `/api/students/${encodeURIComponent(owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;
  const st = (ui[key] = ui[key] || { find: "" });
  let book = null, info = null, G = [];   // G: the sections (a student is in one of each type)

  async function load() {
    try {
      const [f, d, g] = await Promise.all([Store.readFile(repo, path), api(base), groups ? groups().catch(() => []) : []]);
      book = f ? JSON.parse(f.text) : null; info = d; G = g || [];
      // The gradebook open with changes not saved yet (a student dropped or deleted there): its copy.
      const gb = gradebook(); if (gb && gb.api && gb.api.state().path === path && gb.api.state().unsaved) book = gb.api.book();
    } catch (e) { if (here()) box.innerHTML = `<p class="lt-note err">Couldn't read the class list. ${esc(e.message)}</p>`; return; }
    if (here()) draw();
  }
  const refreshInfo = async () => { try { info = await api(base); } catch (_) {} if (here()) draw(); };
  const blankBook = () => ({ format: "grade-builder/1", course: { code: c.toUpperCase(), term: termName(t) }, fields: BLANK_FIELDS(), evals: [], groups: [], students: [], marks: {}, overrides: {}, finals: {} });
  const UNSAVED = "The gradebook has changes that aren't saved yet. Save them (Save, in your account menu) before changing the students.";
  const busy = () => { const g = gradebook(); return !!(g && g.api.state().unsaved); };

  // Change the list: read the file as it is now, change it, write it back (once more if it changed meanwhile).
  async function write(fn, msg) {
    if (busy()) { toast(UNSAVED); return false; }
    for (let k = 0; ; k++) {
      const f = await Store.readFile(repo, path);
      const b = f ? JSON.parse(f.text) : blankBook();
      if (!Array.isArray(b.students)) b.students = [];
      const r = fn(b);
      if (r === false) return false;
      try { await Store.writeText(repo, path, JSON.stringify(b, null, 2) + "\n", msg, f ? f.sha : null); book = b; changedBook(!f); return r === undefined ? true : r; }
      catch (e) { if (!e.conflict || k) throw e; }
    }
  }
  const run = async (fn, msg) => { try { const r = await write(fn, msg); if (here()) draw(); return r; } catch (e) { toast(`Couldn't save the class list. ${e.message}`); return false; } };

  const list = () => ((book && book.students) || []).filter(s => s && s.num);
  const stateOf = (s, F) => {
    if (s.dropped) return "Dropped: can't sign in";
    const p = emailProblem(emailOf(s), F.emailDomain); if (p) return `${p}: can't sign in`;
    const x = (info.state || {})[emailOf(s).toLowerCase()] || {}, when = v => new Date(v * 1000).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
    return x.last_in ? `Signed in ${when(x.last_in)}` : x.invited ? `Sent the link ${when(x.invited)}` : "Not signed in yet";
  };

  function draw() {
    const F = fieldsOf(book), all = list().slice().sort((a, b) => (!!a.dropped - !!b.dropped) || String(a.name || a.last || "").localeCompare(String(b.name || b.last || "")) || a.num.localeCompare(b.num));
    const locked = all.length > 0, held = lead && busy(), dis = held ? " disabled" : "";
    const enrolled = all.filter(s => !s.dropped), waiting = enrolled.filter(s => !emailProblem(emailOf(s), F.emailDomain) && !joined(s)), canMail = info.email && waiting.length;
    const custom = F.custom.filter(f => f.id !== "email");
    // What each student has, right here: each field a row (the identifier's name and the email domain typed
    // in theirs), until there are students; then it's fixed, and shown as a line.
    const fieldNames = [F.idLabel, "First Name", "Last Name", `Email${F.emailDomain ? ` (@${F.emailDomain})` : ""}`, ...custom.map(f => f.label)];
    const open = lead && !locked;
    const fixedRow = (n, note) => `<div class="lt-orow lt-sf-row fixed"><span class="lt-sf-n">${esc(n)}</span><span class="lt-sf-note">${esc(note)}</span></div>`;
    const fields = "";   // (what each student has is set when the offering is made)

    // Selecting: Select puts a tick box on each row, and the count row becomes the bar of what to do with them.
    const picking = !!(lead && st.picking && all.length);
    st.picking = picking;
    const nums = new Set(all.map(s => s.num)); st.sel = new Set([...(st.sel || [])].filter(n => nums.has(n)));
    const findBox = all.length > 8 ? `<label class="kit-find">${FIND}<input type="search" id="st-find" placeholder="Find a student" value="${esc(st.find)}" aria-label="Find a student"></label>` : "";
    const countRow = picking
      ? `<div class="kit-count lt-st-bar"><label class="lt-st-pickall"><input type="checkbox" id="st-pickall"><span id="st-selcount"></span></label><div class="kit-tools">
          ${findBox}
          ${G.length ? `<button type="button" class="lt-btn" data-bulk="sections"${dis}>${ICON.team}Sections</button>` : ""}
          <button type="button" class="lt-btn" data-bulk="drop"${dis}>${USER_MINUS}Drop</button>
          <button type="button" class="lt-btn" data-bulk="enrol"${dis}>${USER_PLUS}Re-enrol</button>
          ${info.email ? `<button type="button" class="lt-btn" data-bulk="mail"${dis}>${ICON.mail}Send the Link</button>` : ""}
          <button type="button" class="lt-btn lt-st-del" data-bulk="delete"${dis}>${ICON.trash}Delete</button>
          <button type="button" class="lt-btn primary" id="st-done">Done</button></div></div>`
      : `<div class="kit-count"><span class="lt-st-count">${all.length ? `${enrolled.length} student${enrolled.length === 1 ? "" : "s"}${all.length > enrolled.length ? ` · ${all.length - enrolled.length} dropped` : ""}` : "No students yet."}</span><div class="kit-tools">
        ${findBox}
        ${lead && canMail ? `<button type="button" class="lt-btn" id="st-all"${dis} title="Email the course page's link to the ${waiting.length} who haven't signed in yet">${ICON.mail}Send the Link to ${waiting.length}</button>` : ""}
        ${lead && all.length ? `<button type="button" class="lt-btn" id="st-pick"${dis}>${TICK}Select</button>` : ""}
        ${lead ? `<button type="button" class="lt-btn" id="st-import"${dis}>${ICON.upload || ""}Import a Class List</button><button type="button" class="lt-btn add" id="st-add"${dis}>${ICON.plus}Add a Student</button>` : ""}</div></div>`;

    box.innerHTML = `<div class="lt-st-head"><p class="lt-part-text">The class list: each student here can sign in to the course page, with their email and a code it emails them, and the gradebook has them for marks.</p></div>
      ${held ? `<p class="lt-note lt-st-note">${UNSAVED}</p>` : ""}
      ${lead && !info.email ? `<p class="lt-note lt-st-note">Email isn't set up on this server, so Lectern can't email students their link or a sign-in code.</p>` : ""}
      ${fields}
      <div class="lt-olist lt-st-list kit-list${st.all ? " open" : ""}${picking ? " lt-st-picking" : ""}">${countRow}
      ${all.length ? `${all.map(s => {
        const mail = emailOf(s), ok = !s.dropped && !emailProblem(mail, F.emailDomain), q = [s.name, s.first, s.last, s.num, mail, ...custom.map(f => fieldOf(s, f.id))].join(" ").toLowerCase();
        const gs = groupNames(s);
        const who = `<b>${esc(s.name || [s.last, s.first].filter(Boolean).join(", ") || s.num)}</b><span>${esc(s.num)}${mail ? ` · ${esc(mail)}` : ""} · <em>${esc(stateOf(s, F))}</em>${G.length ? ` · ${gs.length ? esc(gs.join(", ")) : `<em class="lt-st-nogroup">No section</em>`}` : ""}</span>`;
        const sent = ((info.state || {})[mail.toLowerCase()] || {}).invited;
        return `<div class="lt-orow lt-user${s.dropped ? " lt-st-dropped" : ""}" data-q="${esc(q)}" data-num="${esc(s.num)}">
          ${picking ? `<input type="checkbox" class="lt-st-pick" data-st-pick="${esc(s.num)}" aria-label="${esc(`Select ${s.name || s.num}`)}">` : ""}<span class="kit-av" aria-hidden="true">${esc(initials(s))}</span><button type="button" class="lt-user-who lt-user-open" data-st-open="${esc(s.num)}" title="${picking ? "Select" : "Their page in the gradebook"}">${who}</button>
          ${!picking && lead && ok && info.email && !joined(s) ? `<span class="lt-orow-r"><button type="button" class="lt-btn lt-st-send" data-st-invite="${esc(mail)}">${ICON.mail}${sent ? "Resend the Link" : "Send the Link"}</button></span>` : ""}</div>`;
      }).join("")}<button type="button" class="kit-more" data-kit-more hidden></button>` : `<div class="kit-empty">No students yet.</div>`}</div>`;
    wire(F);
    filter();
  }
  const USER_MINUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M16 11h6"/></svg>';
  const USER_PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="4"/><path d="M2 21a7 7 0 0 1 14 0M19 8v6M16 11h6"/></svg>';
  const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 12 2.5 2.5 4.5-5"/></svg>';
  const FIND = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  // A student's face, as in Teams and Attendance (.kit-av): their initials, first name first.
  const initials = s => { const f = s.first || (s.name || "").split(",")[1] || "", l = s.last || (s.name || "").split(",")[0] || "";
    return ((f.trim()[0] || "") + (l.trim()[0] || "")).toUpperCase() || "?"; };
  const groupNames = s => (s.groups || []).map(id => (G.find(g => g.id === id) || {}).name).filter(Boolean);
  const joined = s => !!((info.state || {})[emailOf(s).toLowerCase()] || {}).last_in;
  function filter() {
    const q = st.find.trim().toLowerCase();
    // Eight at first (unless finding one); And N more opens the rest, and the list scrolls in its box.
    let k = 0, rest = 0;
    box.querySelectorAll(".lt-st-list [data-q]").forEach(r => { const hit = !q || r.dataset.q.includes(q); if (hit) k++; r.hidden = !hit || (!q && !st.all && k > 8); if (hit && r.hidden) rest++; });
    const more = box.querySelector(".lt-st-list [data-kit-more]");
    if (more) { more.hidden = !rest; more.textContent = `And ${rest} more`; more.onclick = () => { st.all = true; box.querySelector(".lt-st-list").classList.add("open"); filter(); }; }
    selUI();
  }
  // ── Selecting students, and doing one thing to all of them ──
  const sel = () => list().filter(s => st.sel.has(s.num));
  const many = n => `${n} student${n === 1 ? "" : "s"}`;
  const secsChanged = () => { if (ctx.groupsChanged) ctx.groupsChanged(); };   // the Sections card counts its students
  const found = () => { const q = st.find.trim().toLowerCase(); return [...box.querySelectorAll(".lt-st-list [data-q]")].filter(r => !q || r.dataset.q.includes(q)); };
  function selUI() {
    if (!st.picking) return;
    const rows = [...box.querySelectorAll(".lt-st-list [data-q]")], hit = found(), S = sel(), n = S.length, on = hit.filter(r => st.sel.has(r.dataset.num)).length;
    rows.forEach(r => { const x = st.sel.has(r.dataset.num), c = r.querySelector("[data-st-pick]"); r.classList.toggle("picked", x); if (c) c.checked = x; });
    const pa = box.querySelector("#st-pickall"), q = st.find.trim();
    if (pa) { pa.checked = !!hit.length && on === hit.length; pa.indeterminate = on > 0 && on < hit.length; pa.setAttribute("aria-label", q ? `Select the ${hit.length} found` : "Select everyone"); }
    const cnt = box.querySelector("#st-selcount");
    if (cnt) cnt.textContent = n ? `${n} selected${n > on ? ` (${n - on} not shown)` : ""}` : q ? `Select the ${hit.length} found` : `Select all ${rows.length}`;
    const held = busy();
    box.querySelectorAll("[data-bulk]").forEach(b => { const k = b.dataset.bulk; b.disabled = held || !n || (k === "drop" && !S.some(s => !s.dropped)) || (k === "enrol" && !S.some(s => s.dropped)); });
  }
  function pickWire() {
    if (!st.picking) return;
    const $ = s => box.querySelector(s);
    let last = null;   // shift-click ticks (or unticks) everything from the last one clicked
    const toggle = (num, e) => {
      const to = !st.sel.has(num), hit = found().filter(r => !r.hidden).map(r => r.dataset.num);
      const a = hit.indexOf(last), z = hit.indexOf(num);
      const span = e && e.shiftKey && a >= 0 && z >= 0 ? hit.slice(Math.min(a, z), Math.max(a, z) + 1) : [num];
      span.forEach(n => (to ? st.sel.add(n) : st.sel.delete(n)));
      last = num; selUI();
    };
    box.querySelectorAll("[data-st-pick]").forEach(c => { c.onclick = e => { e.preventDefault(); toggle(c.dataset.stPick, e); }; });
    box.querySelectorAll("[data-st-open]").forEach(x => { x.onclick = e => toggle(x.dataset.stOpen, e); });
    $("#st-pickall").onchange = () => { const hit = found().map(r => r.dataset.num), every = hit.every(n => st.sel.has(n)); hit.forEach(n => (every ? st.sel.delete(n) : st.sel.add(n))); selUI(); };
    $("#st-done").onclick = () => { st.picking = false; st.sel = new Set(); draw(); };
    box.querySelectorAll("[data-bulk]").forEach(b => { b.onclick = () => bulk(b.dataset.bulk); });
  }
  async function bulk(kind) {
    const S = sel(), n = S.length, F = fieldsOf(book); if (!n) return;
    const set = new Set(S.map(s => s.num));
    if (kind === "sections") return sectionsDialog(S);
    if (kind === "drop") {
      const k = S.filter(s => !s.dropped).length;
      if (await run(b => { b.students.forEach(s => { if (set.has(s.num)) s.dropped = true; }); }, "Drop students")) { secsChanged(); toast(`Dropped ${many(k)}. Their marks are kept, and they can't sign in.`); }
      return;
    }
    if (kind === "enrol") {
      const k = S.filter(s => s.dropped).length;
      if (await run(b => { b.students.forEach(s => { if (set.has(s.num)) delete s.dropped; }); }, "Re-enrol students")) { secsChanged(); toast(`${many(k)} enrolled again.`); }
      return;
    }
    if (kind === "mail") {
      const to = S.filter(s => !s.dropped && !emailProblem(emailOf(s), F.emailDomain) && !joined(s)).map(emailOf), skip = n - to.length;
      if (!to.length) { toast(`None of them can be sent the link: they've joined already, are dropped, or have no ${F.emailDomain ? `@${F.emailDomain} ` : ""}email.`); return; }
      if (!await confirmBox(`Send ${many(to.length)} the link?`, `Each gets an email with the course page's link.${skip ? ` The other ${skip} ${skip === 1 ? "isn't" : "aren't"} sent it: joined already, dropped, or no ${F.emailDomain ? `@${esc(F.emailDomain)} ` : ""}email.` : ""}`, "Send It")) return;
      try { const r = await api(`${base}/invite`, { emails: to }); toast(`Emailed ${many(r.invited)} the link.`); refreshInfo(); } catch (e) { toast(e.message); }
      return;
    }
    if (kind === "delete") {
      const has = (o, k) => o && o[k] != null && !(typeof o[k] === "object" && !Object.keys(o[k]).length);
      const wm = S.filter(s => ["marks", "overrides", "finals"].some(k => has(book[k], s.num))).length, everyone = n === list().length;
      if (!await confirmBox(everyone ? `Delete all ${many(n)}?` : `Delete ${many(n)}?`, `They come off the class list and out of the gradebook${wm ? `, and the marks of the ${wm} with marks are deleted with them` : ""}. To keep a student's marks, drop them instead.`, "Delete Them")) return;
      const kept = { students: [], marks: {}, overrides: {}, finals: {} };
      const ok = await run(b => {
        kept.students = b.students.filter(s => set.has(s.num));
        ["marks", "overrides", "finals"].forEach(k => { if (b[k]) set.forEach(nm => { if (nm in b[k]) { kept[k][nm] = b[k][nm]; delete b[k][nm]; } }); });
        b.students = b.students.filter(s => !set.has(s.num));
      }, everyone ? "Delete all students" : "Delete students");
      if (!ok) return;
      st.sel = new Set(); if (here()) draw(); secsChanged();
      toast(`Deleted ${many(kept.students.length)}${wm ? ", with their marks" : ""}.`, { label: "Undo", run: async () => {
        const back = await run(b => {
          const have = new Set(b.students.map(s => s.num)), put = kept.students.filter(s => !have.has(s.num));
          if (!put.length) return false;
          b.students.push(...put);
          ["marks", "overrides", "finals"].forEach(k => put.forEach(s => { if (s.num in kept[k]) { b[k] = b[k] || {}; if (!(s.num in b[k])) b[k][s.num] = kept[k][s.num]; } }));
          return put.length;
        }, "Undo: delete students");
        if (back) secsChanged();
        if (back) toast(`Put back ${many(back)}${wm ? ", with their marks" : ""}.`);
      } });
    }
  }
  // Sections for the students selected: for each kind, keep what each has, put them all in one, or none.
  function sectionsDialog(S) {
    const kinds = SECTION_KINDS.filter(([k]) => G.some(g => sectionKind(g) === k));
    modal(`<h2>Sections for ${many(S.length)}</h2><p>For each kind, keep what each student has, or put them all in one section.</p>
      <div class="lt-form">${kinds.map(([k]) => `<label>${esc(SECTION_NAME[k])}<select data-bs="${k}"><option value="keep" data-icon="${esc(SECTION_ICON[k])}">Keep as it is</option>${sortSections(G.filter(g => sectionKind(g) === k)).map(g => `<option value="${esc(g.id)}" data-icon="${esc(SECTION_ICON[k])}">${esc(g.name || "Untitled section")}</option>`).join("")}<option value="none" data-icon="${esc(SECTION_ICON[k])}">None</option></select></label>`).join("")}</div>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok>Save</button></div>`, (m, close) => {
      m.querySelector("[data-no]").onclick = close;
      m.querySelector("[data-ok]").onclick = async () => {
        const want = [...m.querySelectorAll("[data-bs]")].map(x => [x.dataset.bs, x.value]).filter(([, v]) => v !== "keep");
        if (!want.length) { close(); return; }
        const set = new Set(S.map(s => s.num));
        m.querySelector("[data-ok]").disabled = true;
        const ok = await run(b => { b.students.forEach(s => {
          if (!set.has(s.num)) return;
          const gs = (s.groups || []).filter(id => { const g = G.find(x => x.id === id); return !g || !want.some(([k]) => sectionKind(g) === k); });
          want.forEach(([, v]) => { if (v !== "none") gs.push(v); });
          if (gs.length) s.groups = gs; else delete s.groups;
        }); }, "Students' sections");
        if (!ok) { m.querySelector("[data-ok]").disabled = false; return; }
        close(); toast(`Changed the sections of ${many(S.length)}.`); secsChanged();
      };
    });
  }

  function wire(F) {
    const $ = s => box.querySelector(s);
    const find = $("#st-find"); if (find) find.oninput = () => { st.find = find.value; filter(); };
    box.querySelectorAll("[data-st-open]").forEach(x => { x.onclick = () => openStudent(x.dataset.stOpen); });
    if (!lead) return;
    const pk = $("#st-pick"); if (pk) pk.onclick = () => { st.picking = true; st.sel = new Set(); draw(); };
    if (st.picking) return pickWire();
    // What each student has: each change saves.
    const saveF = fn => run(b => { b.fields = fieldsOf(b); return fn(b.fields); }, "Student fields");
    const taken = (label, not) => /^\s*e-?mail( address)?\s*$/i.test(label) || /^(first|last) ?name$/i.test(label) || fieldsOf(book).custom.some(f => f.id !== not && f.label.toLowerCase() === label.toLowerCase());
    const idIn = $("#sf-id"), domIn = $("#sf-dom");
    if (idIn) idIn.onchange = () => saveF(F2 => { F2.idLabel = idIn.value.trim() || "Student Identifier"; });
    if (domIn) domIn.onchange = () => saveF(F2 => { F2.emailDomain = cleanDomain(domIn.value); });
    box.querySelectorAll("[data-sf-name]").forEach(i => { i.onchange = () => { const v = i.value.trim(); if (!v || taken(v, i.dataset.sfName)) { toast(v ? `There's a field called ${v} already.` : "Give the field a name, or remove it."); return; } saveF(F2 => { const f = F2.custom.find(x => x.id === i.dataset.sfName); if (f) f.label = v; }); }; });
    box.querySelectorAll("[data-sf-del]").forEach(x => { x.onclick = () => saveF(F2 => { F2.custom = F2.custom.filter(f => f.id !== x.dataset.sfDel); }); });
    const addB = $("#sf-add"); if (addB) addB.onclick = () => { st.newField = true; draw(); const n = $("#sf-new"); if (n) n.focus(); };
    const nf = $("#sf-new");
    if (nf) {
      let done = false;
      const commit = () => { const v = nf.value.trim(); if (!v || done) return; done = true; if (taken(v)) { done = false; toast(`Every student has ${v} already.`); return; } st.newField = false; saveF(F2 => { F2.custom.push({ id: uid(), label: v }); }).then(() => { const b2 = $("#sf-add"); if (b2) b2.focus(); }); };
      nf.onchange = commit; nf.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); commit(); } if (e.key === "Escape") { st.newField = false; draw(); } };
      $("#sf-new-x").onclick = () => { st.newField = false; draw(); };
    }
    $("#st-add").onclick = () => studentDialog(null);
    $("#st-import").onclick = importDialog;
    box.querySelectorAll("[data-st-invite]").forEach(x => { x.onclick = async e => { e.stopPropagation(); try { await api(`${base}/invite`, { email: x.dataset.stInvite }); toast(`Emailed ${x.dataset.stInvite} the link.`); refreshInfo(); } catch (er) { toast(er.message); } }; });
    const all = $("#st-all");
    if (all) all.onclick = async () => {
      const to = list().filter(s => !s.dropped && !emailProblem(emailOf(s), F.emailDomain) && !joined(s)).map(emailOf), n = to.length;
      if (!await confirmBox("Send them the link?", `Each of the ${n} student${n === 1 ? "" : "s"} who ${n === 1 ? "hasn't" : "haven't"} signed in to the course page yet gets an email with its link.`, "Send It")) return;
      try { const r = await api(`${base}/invite`, { emails: to }); toast(`Emailed ${r.invited} student${r.invited === 1 ? "" : "s"} the link.`); refreshInfo(); } catch (e) { toast(e.message); }
    };
  }

  // Adding one student. (Once added, nothing about them changes here.)
  function studentDialog(s) {
    const F = fieldsOf(book), custom = F.custom.filter(f => f.id !== "email");
    const v = (id, k) => esc(s ? (k ? fieldOf(s, k) : s[id] || "") : "");
    modal(`<h2>${s ? esc(s.name || s.num) : "Add a Student"}</h2>
      <div class="lt-form">
        <label>${esc(F.idLabel)}<input type="text" id="sd-num" value="${v("num")}" spellcheck="false" autocomplete="off"${s ? " readonly" : ""}>${s ? `<small>Their marks are kept by it, so it doesn't change.</small>` : ""}</label>
        <div class="two"><label>First Name<input type="text" id="sd-first" value="${v("first")}" autocomplete="off"></label><label>Last Name<input type="text" id="sd-last" value="${v("last")}" autocomplete="off"></label></div>
        <label>Email<input type="email" id="sd-email" value="${s ? esc(emailOf(s)) : ""}" placeholder="name@${esc(F.emailDomain || "example.com")}" spellcheck="false" autocomplete="off"><small>They sign in to the course page with it.</small></label>
        ${custom.map(f => `<label>${esc(f.label)}<input type="text" data-sd="${esc(f.id)}" value="${v("", f.id)}" spellcheck="false" autocomplete="off"></label>`).join("")}
        ${G.length ? `<div class="two lt-st-secs">${SECTION_KINDS.filter(([k]) => G.some(g => sectionKind(g) === k)).map(([k]) => `<label>${esc(SECTION_NAME[k])}<select data-sd-k="${k}"><option value="" data-icon="${esc(SECTION_ICON[k])}">None</option>${sortSections(G.filter(g => sectionKind(g) === k)).map(g => `<option value="${esc(g.id)}" data-icon="${esc(SECTION_ICON[k])}"${s && (s.groups || []).includes(g.id) ? " selected" : ""}>${esc(g.name || "Untitled section")}</option>`).join("")}</select></label>`).join("")}</div><small class="lt-st-secs-h">One of each type, e.g. their lecture section and their tutorial section. At least one.</small>` : ""}
        ${!s && info.email ? `<label class="lt-check"><input type="checkbox" id="sd-invite" checked> Email them the course page's link</label>` : ""}
      </div>
      <p class="lt-err" id="sd-err"></p>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok>${s ? "Save" : "Add"}</button></div>`, (m, close) => {
      const val = id => m.querySelector(id).value.trim(), err = m.querySelector("#sd-err");
      m.querySelector("[data-no]").onclick = close;
      const ok = async () => {
        const num = s ? s.num : cleanNum(val("#sd-num")), email = val("#sd-email").toLowerCase();
        if (!num) { err.textContent = `Enter their ${F.idLabel.toLowerCase()}.`; return m.querySelector("#sd-num").focus(); }
        if (!s && list().some(x => x.num.toLowerCase() === num.toLowerCase())) { err.textContent = `${num} is on the list already: each ${F.idLabel.toLowerCase()} is one student's.`; return; }
        const p = emailProblem(email, F.emailDomain);
        if (p) { err.textContent = `${p}. Every student needs ${F.emailDomain ? `an @${F.emailDomain}` : "an"} email: they sign in with it.`; return m.querySelector("#sd-email").focus(); }
        if (list().some(x => x.num !== num && emailOf(x).toLowerCase() === email)) { err.textContent = `${email} is another student's email.`; return; }
        const gs = [...m.querySelectorAll("[data-sd-k]")].map(i => i.value).filter(Boolean);
        if (G.length && !gs.length) { err.textContent = "Pick their sections: every student is in at least one."; return; }
        const f = { email };
        m.querySelectorAll("[data-sd]").forEach(i => { if (i.value.trim()) f[i.dataset.sd] = i.value.trim(); });
        const invite = !s && m.querySelector("#sd-invite") && m.querySelector("#sd-invite").checked;
        m.querySelector("[data-ok]").disabled = true;
        const done = await run(b => {
          const was = b.students.find(x => x.num === num);
          if (s && was) { if (G.length) was.groups = gs; was.first = val("#sd-first"); was.last = val("#sd-last"); was.f = Object.assign({}, was.f || {}, f); custom.forEach(x => { if (!f[x.id] && was.f) delete was.f[x.id]; }); withName(was); delete was.email; return; }
          if (was) return false;
          b.students.push(withName({ num, first: val("#sd-first"), last: val("#sd-last"), f, ...(gs.length ? { groups: gs } : {}) }));
        }, s ? "A student's details" : "Add a student");
        if (!done) { m.querySelector("[data-ok]").disabled = false; return; }
        close();
        if (invite) { try { await api(`${base}/invite`, { email }); toast(`Added ${val("#sd-first") || num}, and emailed them the link.`); } catch (e) { toast(`Added them, but the link didn't go out. ${e.message}`); } refreshInfo(); }
        else toast(s ? "Saved." : `Added ${[val("#sd-first"), val("#sd-last")].filter(Boolean).join(" ") || num}.`);
      };
      m.querySelector("[data-ok]").onclick = ok;
      m.querySelectorAll("input[type=text], input[type=email]").forEach(i => i.addEventListener("keydown", e => { if (e.key === "Enter") ok(); }));
    });
  }

  // A class list from Quercus (its gradebook export) or ACORN: students already on the list (by identifier) are updated.
  function importDialog() {
    const F = fieldsOf(book), custom = F.custom.filter(f => f.id !== "email");
    modal(`<h2>Import a Class List</h2><p>Any CSV (from Quercus, ACORN or a spreadsheet): pick which column is which, then what its sections are in Lectern. Students already on the list (by ${esc(F.idLabel.toLowerCase())}) are updated, not added twice.</p>
      <div id="im-src"><label class="lt-st-drop"><input type="file" accept=".csv,.tsv,.txt,text/csv" hidden><b>Choose a CSV file</b><span>or drop it here</span></label></div>
      <div id="im-map"></div>
      <p class="lt-err" id="im-err"></p>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok disabled>Import</button></div>`, (m, close) => {
      m.querySelector("[data-no]").onclick = close;
      const src = m.querySelector("#im-src"), inp = src.querySelector("input");
      const read = f => { const r = new FileReader(); r.onload = () => show(String(r.result), f.name); r.onerror = () => toast(`Couldn't read ${f.name}.`); r.readAsText(f); };
      inp.onchange = () => inp.files[0] && read(inp.files[0]);
      src.addEventListener("dragover", e => e.preventDefault());
      src.addEventListener("drop", e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) read(f); });
      function show(text, name) {
        const rows = parseCSV(text), H = (rows[0] || []).map(h => String(h).trim()), body = rows.slice(1).filter(r => !/points possible/i.test(r.join(" ")));
        if (!H.length) { m.querySelector("#im-err").textContent = `${name} looks empty.`; return; }
        const cell = (r, i) => (i >= 0 ? String(r[i] ?? "").trim() : "");
        const eg = i => { const r = body.find(r => cell(r, i)); return r ? cell(r, i) : ""; };
        // Fields: one column each. The identifier prefers a student number (SIS ID) to Quercus's own "Student ID".
        const fields = [
          { k: "num", label: `${F.idLabel} (required)`, g: guess(H, [F.idLabel.toLowerCase(), "student sis id", "sis user id", "sis id", ...NUM_COL, "utorid", "sis login id"]), need: true },
          { k: "email", label: "Email", g: guess(H, ["email", "e-mail", /e-?mail/]) },
          ...custom.map(f => ({ k: `f:${f.id}`, label: f.label, g: guess(H, [f.label.toLowerCase(), ...(/utorid/i.test(f.label) ? ["sis login id", "login id"] : /section/i.test(f.label) ? [/section/] : [])]) })),
        ];
        // Names: one column ("Last, First" or "First Last") or two.
        const names = {
          first: guess(H, ["first name", "given name", "preferred first name", /first/]),
          last: guess(H, ["last name", "surname", "family name", /last/]),
          one: guess(H, ["student name", "student", "name", "full name", /^student name/, /^name/]),
        };
        let mode = names.first >= 0 && names.last >= 0 ? "two" : names.one >= 0 ? "one" : "two";
        // Sections: a column for each kind, then what each value in it is in Lectern (a section, a new one, or nothing).
        const PRE = { lecture: ["LEC"], tutorial: ["TUT"], lab: ["PRA", "LAB"] };
        const codesIn = v => [...String(v).matchAll(/\b(LEC|TUT|PRA|LAB)\s*-?\s*(\d{4})\b/gi)].map(x => ({ code: x[1].toUpperCase() + x[2], kind: Object.keys(PRE).find(k => PRE[k].includes(x[1].toUpperCase())) }));
        const valuesIn = v => { if (!v) return []; const c = codesIn(v); return c.length > 1 ? c.map(x => x.code) : [v]; };   // "LEC0101, TUT0102" is two
        const secCol = {};
        const NAME_G = { lecture: ["lecture", "lecture section", /^lec/, /lecture/], tutorial: ["tutorial", "tutorial section", /^tut/, /tutorial/], lab: ["lab", "lab section", "practical", /^pra/, /practical/, /\blab/] };
        SECTION_KINDS.forEach(([k]) => {
          let i = guess(H, NAME_G[k]);
          if (i < 0) i = H.findIndex((_, j) => body.some(r => codesIn(cell(r, j)).some(x => x.kind === k)));   // e.g. Quercus's "Section Name": LEC0101 on one row, TUT0102 on the next
          if (i < 0 && k === "lecture") i = guess(H, ["section", "section name", /section/]);
          secCol[k] = i;
        });
        const ofKind = k => sortSections(G.filter(g => sectionKind(g) === k));
        const suggest = (k, v) => {
          const c = codesIn(v), code = c.length === 1 ? c[0] : null, lv = v.toLowerCase();
          const g = ofKind(k).find(g => { const n = String(g.name || "").trim(), ln = n.toLowerCase(); return ln === lv || (code && (ln === code.code.toLowerCase() || n.toUpperCase().split(/[^A-Z0-9]+/).includes(code.code))); });
          if (g) return `g:${g.id}`;
          if (code && code.kind !== k) return "skip";
          return groupIds ? `new:${code ? code.code : v}` : "skip";
        };
        const pick = Object.fromEntries(SECTION_KINDS.map(([k]) => [k, new Map()]));
        const choice = (k, v) => pick[k].get(v) ?? suggest(k, v);

        const short = v => (v.length > 28 ? v.slice(0, 27) + "…" : v);
        const sel = (id, i, need) => `<select id="${id}">${need ? "" : `<option value="-1"${i < 0 ? " selected" : ""}>(none)</option>`}${H.map((h, k) => { const e = eg(k); return `<option value="${k}"${k === i ? " selected" : ""}>${esc(h || `Column ${k + 1}`)}${e ? ` (e.g. ${esc(short(e))})` : ""}</option>`; }).join("")}</select>`;
        m.classList.add("lt-modal-wide");
        src.innerHTML = `<p class="lt-st-file"><b>${esc(name)}</b> · ${body.length} row${body.length === 1 ? "" : "s"}</p>`;
        const map = m.querySelector("#im-map");
        map.innerHTML = `<h3 class="lt-st-h">Columns</h3>
          <div class="lt-form lt-st-map">${fields.map((c, i) => `<label>${esc(c.label)}${sel(`im-f${i}`, c.g, c.need)}</label>`).join("")}</div>
          <h3 class="lt-st-h">Names</h3>
          <span class="lt-seg lt-seg-sm" role="radiogroup" aria-label="Names are in">${[["one", "One column"], ["two", "First and last apart"]].map(([v, n]) => `<button type="button" role="radio" data-nm="${v}">${n}</button>`).join("")}</span>
          <div class="lt-form lt-st-map lt-st-names" id="im-names"></div>
          <h3 class="lt-st-h">Sections</h3>
          <p class="lt-st-hint">The column with each kind of section, then which of the course's sections each value is.${groupIds ? " New ones are added to the course's sections." : ""}</p>
          <div id="im-secs" class="lt-form lt-st-secmap"></div>
          <p class="lt-part-text lt-st-sum" id="im-sum"></p><div id="im-more"></div>`;
        const drawNames = () => {
          map.querySelectorAll("[data-nm]").forEach(b => { const on = b.dataset.nm === mode; b.setAttribute("aria-pressed", on); b.setAttribute("aria-checked", on); });
          map.querySelector("#im-names").innerHTML = mode === "one"
            ? `<label>Name ("Last, First" or "First Last")${sel("im-n-one", names.one)}</label>`
            : `<label>First Name${sel("im-n-first", names.first)}</label><label>Last Name${sel("im-n-last", names.last)}</label>`;
        };
        const drawSecs = () => {
          const numCol = +map.querySelector("#im-f0").value;
          map.querySelector("#im-secs").innerHTML = SECTION_KINDS.map(([k, kn]) => {
            const count = new Map();
            if (secCol[k] >= 0) body.forEach(r => valuesIn(cell(r, secCol[k])).forEach(v => { if (!count.has(v)) count.set(v, new Set()); count.get(v).add(cleanNum(cell(r, numCol)) || r.join()); }));
            const other = v => { const c = codesIn(v); return c.length === 1 && c[0].kind !== k ? 1 : 0; };   // the other kinds' codes (left out) last
            const vals = [...count].sort((a, b) => other(a[0]) - other(b[0]) || a[0].localeCompare(b[0], undefined, { numeric: true }));
            const opts = (v, cur) => {
              const have = ofKind(k), nn = (codesIn(v).length === 1 ? codesIn(v)[0].code : v);
              return `${have.map(g => `<option value="g:${esc(g.id)}"${cur === `g:${g.id}` ? " selected" : ""}>${esc(g.name || "Untitled section")}</option>`).join("")}${groupIds && !have.some(g => String(g.name || "").toLowerCase() === nn.toLowerCase()) ? `<option value="new:${esc(nn)}"${cur === `new:${nn}` ? " selected" : ""}>New: ${esc(nn)}</option>` : ""}<option value="skip"${cur === "skip" ? " selected" : ""}>Leave out</option>`;
            };
            return `<div class="lt-st-sec"><label>${esc(SECTION_NAME[k])} column${sel(`im-s-${k}`, secCol[k])}</label>
              ${vals.length ? `<div class="lt-st-vals">${vals.map(([v, who]) => `<span class="lt-st-v"><b title="${esc(v)}">${esc(short(v))}</b><small>${who.size} student${who.size === 1 ? "" : "s"}</small></span><span class="lt-st-to" aria-hidden="true">→</span><select data-sk="${k}" data-sv="${esc(v)}" aria-label="${esc(`${kn} section for ${v}`)}">${opts(v, choice(k, v))}</select>`).join("")}</div>` : ""}</div>`;
          }).join("");
        };
        const people = () => {
          const ix = fields.map((c, i) => +map.querySelector(`#im-f${i}`).value);
          const seen = new Map();   // a student on several rows (one per section) is one student with all of them
          body.forEach(r => {
            const num = cleanNum(cell(r, ix[0])); if (!num) return;
            const p = seen.get(num) || { num, first: "", last: "", f: {}, secs: [] };
            if (!p.first && !p.last) {
              if (mode === "two") { p.first = cell(r, names.first); p.last = cell(r, names.last); }
              else {
                const n = cell(r, names.one), c0 = n.indexOf(",");
                if (c0 >= 0) { p.last = n.slice(0, c0).trim(); p.first = n.slice(c0 + 1).trim(); }
                else if (n) { const w = n.split(/\s+/); p.last = w.length > 1 ? w.pop() : w[0]; p.first = w.length ? w.join(" ") : ""; if (p.first === p.last) p.first = ""; }
              }
            }
            fields.slice(1).forEach((c, j) => { const v = cell(r, ix[j + 1]); if (!v) return; const id = c.k === "email" ? "email" : c.k.slice(2); if (!p.f[id]) p.f[id] = c.k === "email" ? v.toLowerCase() : v; });
            SECTION_KINDS.forEach(([k]) => valuesIn(cell(r, secCol[k])).forEach(v => { const ch = choice(k, v); if (ch !== "skip" && !p.secs.some(s => s.k === k && s.ch === ch)) p.secs.push({ k, ch }); }));
            seen.set(num, p);
          });
          return [...seen.values()];
        };
        const have = () => new Map(list().map(s => [s.num, s]));
        const sum = () => {
          const P = people(), H2 = have(), upd = P.filter(p => H2.has(p.num)).length, bad = P.filter(p => emailProblem(p.f.email || emailOf(H2.get(p.num) || {}), F.emailDomain));
          const gone = list().filter(s => !s.dropped && !P.some(p => p.num === s.num));
          const news = new Set(P.flatMap(p => p.secs.filter(s => s.ch.startsWith("new:")).map(s => s.ch.toLowerCase())));
          const two = P.filter(p => SECTION_KINDS.some(([k]) => p.secs.filter(s => s.k === k).length > 1)).length;
          const noName = P.length && P.every(p => !p.first && !p.last);
          m.querySelector("#im-sum").innerHTML = `${P.length - upd} new student${P.length - upd === 1 ? "" : "s"}, ${upd} already on the list.`
            + (news.size ? ` Adds ${news.size} section${news.size === 1 ? "" : "s"}.` : "")
            + (bad.length ? ` <b>${bad.length} ${bad.length === 1 ? "has" : "have"} no ${F.emailDomain ? `@${esc(F.emailDomain)} ` : ""}email</b>, so they can't sign in until it's set.` : "")
            + (two ? ` <b>${two} ${two === 1 ? "is" : "are"} in two sections of one kind</b>; each keeps the last.` : "")
            + (noName ? ` <b>No names</b>: pick the name column${mode === "two" ? "s" : ""}.` : "");
          m.querySelector("#im-more").innerHTML = `${gone.length && P.length ? `<label class="lt-check"><input type="checkbox" id="im-drop"> Drop the ${gone.length} student${gone.length === 1 ? "" : "s"} not in this file</label>` : ""}
            ${info.email && P.length > upd ? `<label class="lt-check"><input type="checkbox" id="im-invite"> Email the new students the course page's link</label>` : ""}`;
          m.querySelector("[data-ok]").disabled = !P.length;
        };
        map.querySelectorAll("[data-nm]").forEach(b => { b.onclick = () => { mode = b.dataset.nm; drawNames(); sum(); }; });
        map.addEventListener("change", e => {
          const t = e.target; if (t.tagName !== "SELECT") return;
          if (t.id === "im-n-one") names.one = +t.value;
          else if (t.id === "im-n-first") names.first = +t.value;
          else if (t.id === "im-n-last") names.last = +t.value;
          else if (t.id.startsWith("im-s-")) { secCol[t.id.slice(5)] = +t.value; drawSecs(); }
          else if (t.dataset.sk) pick[t.dataset.sk].set(t.dataset.sv, t.value);
          else if (t.id === "im-f0") drawSecs();
          sum();
        });
        drawNames(); drawSecs(); sum();
        m.querySelector("[data-ok]").onclick = async () => {
          const P = people(), drop = m.querySelector("#im-drop") && m.querySelector("#im-drop").checked, invite = m.querySelector("#im-invite") && m.querySelector("#im-invite").checked;
          m.querySelector("[data-ok]").disabled = true;
          let ids = new Map();
          const news = P.flatMap(p => p.secs.filter(s => s.ch.startsWith("new:")).map(s => ({ name: s.ch.slice(4), kind: s.k })));
          if (groupIds && news.length) { try { ids = await groupIds(news); } catch (e) { m.querySelector("#im-err").textContent = `Couldn't make the sections. ${e.message}`; m.querySelector("[data-ok]").disabled = false; return; } }
          if (ids.size) G = await groups().catch(() => G);
          P.forEach(p => { p.groups = oneOfEach(p.secs.map(s => (s.ch.startsWith("g:") ? s.ch.slice(2) : ids.get(s.ch.slice(4).toLowerCase()))).filter(Boolean), G); });
          const r = await run(b => {
            const fresh = [], dropped = [];
            P.forEach(p => {
              const s = b.students.find(x => x.num === p.num);
              if (s) { if (p.first) s.first = p.first; if (p.last) s.last = p.last; s.f = Object.assign({}, s.f || {}, p.f); if (p.groups.length) s.groups = p.groups; withName(s); delete s.dropped; }
              else { b.students.push(withName({ num: p.num, first: p.first, last: p.last, f: p.f, ...(p.groups.length ? { groups: p.groups } : {}) })); fresh.push(p); }
            });
            if (drop) b.students.forEach(s => { if (!s.dropped && !P.some(p => p.num === s.num)) { s.dropped = true; dropped.push(s); } });
            return { fresh, dropped };
          }, "Import a class list");
          if (!r) { m.querySelector("[data-ok]").disabled = false; return; }
          close();
          if (ids.size) { G = await groups().catch(() => G); if (ctx.groupsChanged) ctx.groupsChanged(); if (here()) draw(); }
          let sent = "";
          const mails = r.fresh.map(p => p.f.email).filter(e => !emailProblem(e, F.emailDomain));
          if (invite && mails.length) { try { const x = await api(`${base}/invite`, { emails: mails }); sent = `; emailed ${x.invited} the link`; } catch (e) { sent = `; the links didn't go out (${e.message})`; } refreshInfo(); }
          toast(`Imported ${P.length} student${P.length === 1 ? "" : "s"} (${r.fresh.length} new)${r.dropped.length ? `; dropped ${r.dropped.length}` : ""}${sent}.`);
        };
      }
    });
  }

  load();
}
