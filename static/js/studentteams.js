/* Student teams: students in teams, for an evaluation or for every evaluation in a gradebook group.

   (Not the teaching team, team.js; not the gradebook's groups of evaluations; not sections, groups.js.)

   It's set where the evaluation is: its page in Evaluations (or its group's) has a Teams section
   (mountTeamsSection, drawn into the Gradebook by Lectern.teamsEl): whether it's done in teams, who makes them
   (you, or students on the course page: None, Always or until a date), their sizes and sections, and the teams
   themselves, edited right there (who isn't in one, Place Them Randomly, each team's members).
   The older page of one set's teams is still at #/<course>/<term>/student-teams/<id> (studentTeamsPage), with
   nothing linking to it.

   A group's teams are each of its evaluations' (the same lab partners for every lab).
   Kept on the server, in its database (server/studentteams.py, where each is a "team set"): students write to it
   too. Coordinators change it; the rest of the teaching team sees it. The Gradebook's By Team view enters a
   team's mark for each member. */
import { whenField } from "./when.js";

const ic = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const TEAMS_ICON = ic('<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2.5 19c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5"/><path d="M14 14.2c.8-.4 1.6-.6 2.5-.6 2.6 0 5 2 5 5.4"/>');
const SHUFFLE = ic('<path d="M3 7h3.5c3 0 4.5 10 8 10H21M3 17h3.5c1.2 0 2.1-1.4 2.9-3.2M14.5 7H21M18 4l3 3-3 3M18 14l3 3-3 3"/>');
const MOVE = ic('<path d="M5 12h14M13 6l6 6-6 6"/>');
const SEC_NAME = { lecture: "lecture", tutorial: "tutorial", lab: "lab" };

const api = (ctx, c, t, path = "", body) => ctx.api(`/api/student-teams/${encodeURIComponent(ctx.owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}${path}`, body);
const nameOf = s => [s.first, s.last].filter(Boolean).join(" ") || s.name || s.num;
const sortName = (a, b) => String(a.last || "").localeCompare(String(b.last || "")) || String(a.first || "").localeCompare(String(b.first || ""));

// What a set is for, in words: "Assignment 1", "Labs (8 evaluations)".
export function forText(s) {
  if (!s.applies) return "Not for an evaluation yet";
  return s.applies.startsWith("g:") ? `${s.for || "A group"} (${s.evals.length} evaluation${s.evals.length === 1 ? "" : "s"})` : (s.for || "An evaluation that isn't in the gradebook");
}
const lockText = s => {
  if (!s.lockDate) return "";
  const d = new Date(`${s.lockDate}T00:00`);
  return `${d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" })}, ${s.lockTime || "23:59"}`;
};
export function modeText(s) {
  if (s.mode !== "students") return "Made by the teaching team";
  return s.open ? (s.lockDate ? `Students make them until ${lockText(s)}` : "Students make them") : `Students made them (closed ${lockText(s)})`;
}
const sizeText = s => (s.min === s.max ? `Teams of ${s.max}` : `Teams of ${s.min} to ${s.max}`);

// ── The Teams section of an evaluation's (or a group's) page in Evaluations ──
// ctx: { esc, toast, confirmBox, api, owner, lead, applies: "e:<id>" | "g:<id>", name, group: { id, name } | null
//        (an evaluation's group), openTeams(set id), openGroup(group id) }. Draws into el; again on each change.
export function mountTeamsSection(el, ctx, c, t) {
  const { esc, toast, confirmBox, lead } = ctx;
  let S = null, inherited = null, B = null, timer = 0;
  const call = (path, body) => api(ctx, c, t, path, body);
  el.classList.add("stm-sec");
  async function load() {
    try {
      const [d, b] = await Promise.all([call(""), ctx.book().catch(() => null)]);
      B = b || {};
      S = d.sets.find(x => x.applies === ctx.applies) || null;
      const id = ctx.applies.slice(2);
      inherited = !S && ctx.applies.startsWith("e:") ? d.sets.find(x => x.applies.startsWith("g:") && (x.evals || []).includes(id)) || null : null;
      draw();
    } catch (e) { el.innerHTML = `<p class="ed-help stm-err">Couldn't read its teams. ${esc(e.message)}</p>`; }
  }
  const enrolled = () => ((B && B.students) || []).filter(s => !s.dropped).map(s => String(s.num));
  const counts = s => { const placed = new Set(s.teams.flatMap(x => x.members)); return { n: s.teams.length, loose: enrolled().filter(n => !placed.has(n)).length }; };
  function draw() {
    if (inherited) {
      el.innerHTML = `<p class="ed-help">Decided by its evaluation group, <b>${esc(inherited.for || "its group")}</b>.</p>`;
      return;
    }
    const dis = lead ? "" : " disabled";
    const isG = ctx.applies.startsWith("g:");
    const tick = `<label class="acm-tick"><input type="checkbox" data-tm="on"${S ? " checked" : ""}${dis}><b>Done in teams</b><span>${isG ? "Students work in teams, the same teams for every evaluation in the group." : "Students work in teams."} In the Gradebook, a team's mark goes to each of its students.</span></label>`;
    if (!S) { el.innerHTML = tick; wireOn(); return; }
    // Who makes them, their size, until when students can change them; then the teams themselves, right here.
    el.innerHTML = `${tick}
      <div class="stm-opts">
        <div class="pf"><span>Who Makes Them</span><div class="seg ed-seg stm-seg" role="group" aria-label="Who makes the teams">${[["students", "Students"], ["staff", "You"]].map(([v, l]) => `<button type="button" data-mode="${v}" aria-pressed="${S.mode === v}"${dis}>${esc(l)}</button>`).join("")}</div></div>
        <div class="pf"><span>Size</span><div class="stm-size"><input type="number" data-tm="min" min="1" max="50" value="${S.min}" aria-label="Smallest team"${dis}><i>to</i><input type="number" data-tm="max" min="1" max="50" value="${S.max}" aria-label="Largest team"${dis}></div></div>
        <label class="pf"><span>Teammates</span><select data-tm="sec"${dis}><option value="">From any section</option>${Object.entries(SEC_NAME).map(([k, n]) => `<option value="${k}"${S.section === k ? " selected" : ""}>In the same ${n} section</option>`).join("")}</select></label>
        <div class="pf stm-lock"><span>Students Can Change Teams</span><div data-tm="lock"></div></div>
        <span class="stm-st" aria-live="polite"></span>
      </div>
      <div class="stm-box"></div>`;
    wireOn();
    whenField(el.querySelector('[data-tm="lock"]'), { date: S.mode === "students" ? S.lockDate : "", time: S.lockTime, label: "Students Can Change Teams", empty: "Always", timeLabel: "Until", disabled: !lead,
      choices: [["none", "None"], ["always", "Always"]], choice: S.mode === "students" ? "always" : "none",
      onChoice: k => { if (k === "none") S.mode = "staff"; else { S.mode = "students"; S.lockDate = ""; S.lockTime = ""; } save(true, true); },
      onChange: ({ date, time }) => { if (!date) return; const was = S.mode; S.mode = "students"; S.lockDate = date; S.lockTime = time || ""; save(true, was !== "students"); } });
    drawTeams();
    if (!lead) return;
    el.querySelectorAll("[data-mode]").forEach(b => { b.onclick = () => { if (S.mode === b.dataset.mode) return; S.mode = b.dataset.mode; save(true, true); }; });
    const size = () => { const lo = Math.max(1, Number(el.querySelector('[data-tm="min"]').value) || 1), hi = Math.max(1, Number(el.querySelector('[data-tm="max"]').value) || 1);
      if (lo > hi) return status("The smallest is more than the largest", true); S.min = lo; S.max = hi; save(); };
    el.querySelector('[data-tm="min"]').oninput = size; el.querySelector('[data-tm="max"]').oninput = size;
    el.querySelector('[data-tm="sec"]').onchange = e => { S.section = e.target.value; save(true); };
  }
  function wireOn() {
    const on = el.querySelector('[data-tm="on"]');
    on.onchange = async () => {
      if (on.checked) {
        try { await call("/sets", { name: ctx.name(), applies: ctx.applies, mode: "students", min: 2, max: 4 }); }
        catch (e) { on.checked = false; toast(/gradebook/.test(e.message) ? "Save the gradebook first, then turn on teams." : e.message); return; }
        return load();
      }
      const k = counts(S);
      if (k.n && !await confirmBox("Not done in teams?", `Its ${k.n} team${k.n === 1 ? "" : "s"} go. Marks already entered stay each student's.`, "Delete the Teams")) { on.checked = true; return; }
      try { await call(`/sets/${S.id}/delete`, {}); } catch (e) { toast(e.message); }
      load();
    };
  }
  // The teams: a list (the Kit's). Its count row: find, All / Not Full, Add a Team. Then Without a Team (each loose
  // student with Add to a team, and Place Them Randomly), then each team: its members' faces, opened (clicked) its
  // members as chips to take out. Ten at first; And N more opens the rest.
  const ui = { q: "", notFull: false, open: 0, all: false, out: new Set() };   // out: students just taken out of a team (shown, to put in another)
  const PEOPLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>';
  const BIN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>';
  const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  async function act(path, body, done) {
    try { const res = await call(`/sets/${S.id}${path}`, body || {}); if (done) done(res); }
    catch (e) { toast(e.message); }
    const d = await call("").catch(() => null); if (d) { S = d.sets.find(x => x.id === S.id) || null; }
    S ? drawTeams() : draw();
  }
  function drawTeams() {
    const box = el.querySelector(".stm-box"); if (!box || !S) return;
    const ini = n => String(n || "").replace(/,/g, "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
    const byNum = new Map(((B && B.students) || []).map(s => [String(s.num), s]));
    const secName = new Map(); ((B && B.groupsList) || []).forEach(g => secName.set(String(g.id), g.name));
    const kindOf = id => (B.sectionKinds || {})[id];
    const secOf = n => { const st = byNum.get(n); if (!st) return ""; const G = (st.groups || []).map(String);
      const id = (S.section && G.find(x => kindOf(x) === S.section)) || ["tutorial", "lab", "lecture"].map(k => G.find(x => kindOf(x) === k)).find(Boolean) || ""; return secName.get(id) || ""; };
    const full = n => { const st = byNum.get(n); return st ? [st.last, st.first].filter(Boolean).join(", ") || nameOf(st) : n; };
    const placed = new Set(S.teams.flatMap(x => x.members));
    const q = ui.q.trim().toLowerCase(), hit = n => !q || `${full(n)} ${n}`.toLowerCase().includes(q);
    // Students without a team: a count (and Place Them Randomly); one shows, to put in a team, only when it's searched for.
    const allLoose = ((B && B.students) || []).filter(st => !st.dropped && !placed.has(String(st.num))).slice().sort(sortName).map(st => String(st.num));
    const loose = q ? allLoose.filter(hit) : allLoose.filter(n => ui.out.has(n));
    // Teams: none listed until a search (a team by its name) or Not Full (the teams with room). A student searched
    // for who's in a team: their own row, to move them to another team or take them out.
    const teamOf = n => S.teams.find(x => x.members.includes(n));
    const teams = S.teams.filter(x => (!ui.notFull || x.members.length < S.max) && (q ? x.name.toLowerCase().includes(q) : ui.notFull));
    const inTeam = q ? S.teams.flatMap(x => x.members).filter(hit).sort((a, b) => full(a).localeCompare(full(b))) : [];
    const stack = ms => `<span class="stm-stack" aria-hidden="true">${ms.slice(0, 4).map(n => `<span class="kit-av">${esc(ini(full(n)).split("").reverse().join(""))}</span>`).join("")}${ms.length > 4 ? `<span class="kit-av more">+${ms.length - 4}</span>` : ""}${ms.length ? "" : `<span class="kit-av none"></span>`}</span>`;
    const pickFor = (n, cur) => `<select class="stm-put" data-put="${esc(n)}" aria-label="${cur ? `Move ${esc(full(n))}` : `Add ${esc(full(n))} to a team`}"><option value="">${cur ? "Move to a team" : "Add to a team"}</option>${S.teams.filter(x => x !== cur).map(x => `<option value="${x.id}">${esc(x.name)} (${x.members.length} of ${S.max}${x.members.length >= S.max ? ", full" : ""})</option>`).join("")}<option value="new">A New Team</option>${cur ? `<option value="out">Take Out of ${esc(cur.name)}</option>` : ""}</select>`;
    const memberRow = n => { const x = teamOf(n);
      return `<div class="kit-row stm-lrow stm-mrow"><span class="kit-av" aria-hidden="true">${esc(ini(full(n)).split("").reverse().join(""))}</span><div class="kit-row-main"><div class="kit-row-t">${esc(full(n))}</div><div class="kit-row-m">${esc([n, secOf(n), `In ${x.name}`].filter(Boolean).join(" · "))}</div></div>${lead ? `<div class="kit-row-r">${pickFor(n, x)}</div>` : ""}</div>`; };
    const looseRow = n => `<div class="kit-row stm-lrow"><span class="kit-av" aria-hidden="true">${esc(ini(full(n)).split("").reverse().join(""))}</span><div class="kit-row-main"><div class="kit-row-t">${esc(full(n))}</div><div class="kit-row-m">${esc([n, secOf(n)].filter(Boolean).join(" · "))}</div></div>${lead ? `<div class="kit-row-r">${pickFor(n)}</div>` : ""}</div>`;
    const teamRow = x => { const n = x.members.length, open = ui.open === x.id, secs = [...new Set(x.members.map(secOf).filter(Boolean))];
      const meta = [`${n} student${n === 1 ? "" : "s"}`, secs.length === 1 ? secs[0] : "", S.mode === "students" ? `Code ${x.code}` : "", n && n < S.min ? `Fewer than ${S.min}` : "", n > S.max ? `More than ${S.max}` : ""].filter(Boolean).join(" · ");
      return `<div class="kit-row stm-trow${open ? " open" : ""}" data-team="${x.id}" tabindex="0" role="button" aria-expanded="${open}">${stack(x.members)}<div class="kit-row-main"><div class="kit-row-t">${esc(x.name)}</div>
        ${open ? `<div class="stm-chips">${x.members.map(m => `<span class="stm-chip">${esc(full(m))}${lead ? `<button type="button" data-out="${esc(m)}" title="Take ${esc(full(m))} out of the team" aria-label="Take ${esc(full(m))} out of the team">${X}</button>` : ""}</span>`).join("") || `<span class="kit-row-m">No one yet. Add students from Without a Team.</span>`}</div>` : `<div class="kit-row-m">${esc(meta)}</div>`}</div>
        ${lead ? `<div class="kit-row-r"><button type="button" class="kit-ic stm-del" data-del-team="${x.id}" title="Delete this team" aria-label="Delete ${esc(x.name)}">${BIN}</button></div>` : ""}</div>`; };
    // Ten rows at first (the students without a team, then the teams); And N more opens the rest.
    const LIM = 10, looseShown = ui.all ? loose : loose.slice(0, LIM), shown = ui.all ? teams : teams.slice(0, Math.max(0, LIM - looseShown.length)), hiddenN = loose.length - looseShown.length + teams.length - shown.length;
    const tools = `<label class="kit-find">${PEOPLE}<input type="search" data-tm="find" placeholder="Find a team or student" value="${esc(ui.q)}"></label>
      <div class="seg stm-filter" role="group" aria-label="Which teams">${[["", "All"], ["1", "Not Full"]].map(([v, l]) => `<button type="button" data-nf="${v}" aria-pressed="${ui.notFull === !!v}">${l}</button>`).join("")}</div>
      ${lead ? `<button type="button" class="lt-btn add" data-tm="add">${PLUS}Add a Team</button>` : ""}`;
    box.innerHTML = `<div class="kit-list stm-list${ui.all ? " open" : ""}">
      <div class="kit-count"><span>${S.teams.length} team${S.teams.length === 1 ? "" : "s"}</span><div class="kit-tools">${tools}</div></div>
      ${allLoose.length ? `<div class="kit-row kit-ghead"><div class="kit-row-main"><div class="kit-row-t">${allLoose.length} Student${allLoose.length === 1 ? "" : "s"} Without a Team</div><div class="kit-row-m">${q ? (loose.length ? `${loose.length} found` : "None found") : lead ? "Find one to put in a team, or place them all at random." : ""}</div></div>${lead ? `<div class="kit-row-r"><button type="button" class="lt-btn" data-tm="fill">Place Them Randomly</button></div>` : ""}</div>${looseShown.map(looseRow).join("")}` : ""}
      ${S.teams.length ? `<div class="kit-row kit-ghead stm-thead"><div class="kit-row-main"><div class="kit-row-t">${S.teams.length} Team${S.teams.length === 1 ? "" : "s"}</div><div class="kit-row-m">${q ? (teams.length + inTeam.length ? [teams.length ? `${teams.length} team${teams.length === 1 ? "" : "s"}` : "", inTeam.length ? `${inTeam.length} student${inTeam.length === 1 ? "" : "s"} in one` : ""].filter(Boolean).join(" and ") + " found" : "None found")
          : ui.notFull ? `${teams.length} with room` : "Find a team, or a student to move or take out."}</div></div></div>` : ""}
      ${inTeam.map(memberRow).join("")}${shown.map(teamRow).join("")}
      ${!S.teams.length && !allLoose.length ? `<div class="kit-empty">No teams yet.</div>` : ""}
      ${hiddenN ? `<button type="button" class="kit-more" data-kit-more>And ${hiddenN} more</button>` : ""}
    </div>`;
    const f = box.querySelector('[data-tm="find"]');
    f.oninput = () => { ui.q = f.value; const at = f.selectionStart; drawTeams(); const g = el.querySelector('[data-tm="find"]'); g.focus(); g.setSelectionRange(at, at); };
    box.querySelectorAll("[data-nf]").forEach(b => { b.onclick = () => { ui.notFull = !!b.dataset.nf; drawTeams(); }; });
    const more = box.querySelector("[data-kit-more]"); if (more) more.onclick = () => { ui.all = true; drawTeams(); };
    box.querySelectorAll(".stm-trow").forEach(r => { const t = () => { ui.open = ui.open === Number(r.dataset.team) ? 0 : Number(r.dataset.team); drawTeams(); };
      r.onclick = e => { if (!e.target.closest("button, select, input")) t(); }; r.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target === r) { e.preventDefault(); t(); } }; });
    if (!lead) return;
    box.querySelector('[data-tm="add"]').onclick = () => act("/teams", {}, res => { if (res && res.id) ui.open = res.id; });
    const fill = box.querySelector('[data-tm="fill"]');
    if (fill) fill.onclick = () => act("/fill", {}, res => toast(res.placed ? `Placed ${res.placed} student${res.placed === 1 ? "" : "s"}${res.made ? ` (${res.made} new team${res.made === 1 ? "" : "s"})` : ""}.` : "Nobody to place."));
    box.querySelectorAll("[data-put]").forEach(sel => { sel.onchange = () => { if (sel.value) { if (sel.value === "out") ui.out.add(sel.dataset.put); act("/move", { num: sel.dataset.put, team: sel.value === "new" ? "new" : sel.value === "out" ? 0 : Number(sel.value) }); } }; });
    box.querySelectorAll("[data-out]").forEach(b => { b.onclick = () => { ui.out.add(b.dataset.out); act("/move", { num: b.dataset.out, team: 0 }); }; });
    box.querySelectorAll("[data-del-team]").forEach(b => { b.onclick = async () => {
      const x = S.teams.find(y => String(y.id) === b.dataset.delTeam);
      if (x.members.length && !await confirmBox(`Delete ${x.name}?`, `Its ${x.members.length} student${x.members.length === 1 ? " is" : "s are"} left without a team.`, "Delete")) return;
      act(`/teams/${x.id}/delete`, {}); }; });
  }
  function status(text, bad) { const s = el.querySelector(".stm-st"); if (s) { s.textContent = text; s.classList.toggle("bad", !!bad); } }
  function save(now, redraw) {
    status("Saving…"); clearTimeout(timer);
    timer = setTimeout(async () => {
      try { await call(`/sets/${S.id}`, { name: S.name, applies: S.applies, mode: S.mode, min: S.min, max: S.max, section: S.section, lockDate: S.lockDate, lockTime: S.lockTime }); status(""); if (redraw) load(); }
      catch (e) { status("Not saved", true); toast(e.message); }
    }, now ? 0 : 500);
  }
  el._back = load;   // shown again (the evaluation reopened): read it afresh
  el.innerHTML = `<p class="ed-help">Loading…</p>`;
  load();
  return el;
}

// ── A team set's page ────────────────────────────────────────────────
export function studentTeamsPage(ctx, r) {
  const { $, esc, pageHTML, toast, confirmBox, modal, go, canEdit, ICON, renderPath, steps, book, openStudent, openFor } = ctx;
  const { c, t } = r, sid = Number(r.s);
  const here = () => { const x = ctx.route(); return x.page === "steams" && x.c === c && x.t === t && String(x.s) === String(r.s); };
  let S = null, B = null, edit = false;

  async function load(quiet) {
    if (!quiet) pageHTML(`<div class="lt-in"><div class="lt-loading" style="min-height:200px">Reading the teams…</div></div>`);
    try {
      const [d, b] = await Promise.all([api(ctx, c, t), B && quiet ? B : book()]);
      B = b || {}; edit = d.canEdit && canEdit(c, t);
      S = d.sets.find(x => x.id === sid) || null;
    } catch (e) { if (here()) pageHTML(`<div class="lt-in"><p class="lt-note err">Couldn't read the teams. ${esc(e.message)}</p></div>`); return; }
    if (here()) draw();
  }
  // Every change goes to the server, then the page is drawn again from what it says.
  async function act(path, body, done) {
    try { const res = await api(ctx, c, t, `/sets/${sid}${path}`, body || {}); if (done) done(res); await load(true); return res; }
    catch (e) { toast(e.message); await load(true); return null; }
  }

  // Laid out like Evaluations: each team a group card (its name, its size as squares like a group's), its
  // students as cards inside it; drag a student to another team (or use Move, for the keyboard). The students
  // without a team are loose cards under the teams, as an evaluation outside any group is.
  const WARN = ic('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>');
  const PERSON = ic('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.6 3.1-6 7-6s7 2.4 7 6"/>');
  function draw() {
    if (!S) { renderPath([...steps, { label: "Teams" }]); pageHTML(`<div class="lt-in"><p class="lt-note">These teams aren't there any more: the evaluation isn't done in teams now.</p></div>`); return; }
    renderPath([...steps, { label: S.for || "Evaluation", go: () => openFor(S.applies) }, { label: "Teams" }]);
    const students = ((B && B.students) || []).filter(s => !s.dropped).slice().sort(sortName);
    const byNum = new Map(((B && B.students) || []).map(s => [String(s.num), s]));
    const secName = new Map(); ((B && B.groupsList) || []).forEach(g => secName.set(String(g.id), g.name));
    const kindOf = id => (B.sectionKinds || {})[id];
    const secOf = n => { const s = byNum.get(n); if (!s || !S.section) return ""; return (s.groups || []).map(String).find(id => kindOf(id) === S.section) || ""; };
    // A student's section to show: the set's kind if it has one, else their tutorial, lab or lecture section.
    const shownSec = n => { const s = byNum.get(n); if (!s) return ""; const G = (s.groups || []).map(String);
      const id = secOf(n) || ["tutorial", "lab", "lecture"].map(k => G.find(x => kindOf(x) === k)).find(Boolean) || ""; return secName.get(id) || ""; };
    const emailOf = s => String(((s && s.f) || {}).email || (s && s.email) || "");
    const placed = new Set(S.teams.flatMap(x => x.members)), loose = students.filter(s => !placed.has(String(s.num)));
    const person = (n, inTeam) => {
      const s = byNum.get(n), gone = !s || s.dropped;
      const meta = [n, emailOf(s), shownSec(n), gone ? "Not enrolled" : ""].filter(Boolean).join(" · ");
      return `<div class="stm-card${gone ? " gone" : ""}${inTeam ? "" : " loose"}" data-num="${esc(n)}"${edit ? ' draggable="true"' : ""}>
        <span class="stm-pic" aria-hidden="true">${PERSON}</span>
        <button type="button" class="stm-name" data-student="${esc(n)}"${s ? "" : " disabled"}>${esc(s ? nameOf(s) : n)}</button>
        <span class="stm-meta">${esc(meta)}</span>
        ${edit ? `<button type="button" class="stm-mv" data-move="${esc(n)}">${inTeam ? "Move" : "Put in a Team"} ▾</button>` : ""}
      </div>`;
    };
    const group = x => {
      const n = x.members.length, small = n > 0 && n < S.min, big = n > S.max;
      const secs = [...new Set(x.members.map(secOf).filter(Boolean))], mixed = S.section && secs.length > 1;
      const sec = S.section ? (secs.length === 1 ? secName.get(secs[0]) || "" : "") : (() => { const all = [...new Set(x.members.map(shownSec).filter(Boolean))]; return all.length === 1 ? all[0] : ""; })();
      const warn = [small ? `Fewer than ${S.min}` : "", big ? `More than ${S.max}` : "", mixed ? `Mixed ${SEC_NAME[S.section]} sections` : ""].filter(Boolean);
      const dots = Array.from({ length: Math.max(S.max, n) }, (_, i) => `<span class="${i < n ? (i >= S.max ? "over" : "on") : "off"}"></span>`).join("");
      return `<section class="stm-g" data-team="${x.id}" aria-label="${esc(x.name)}">
        <div class="stm-gh">
          <span class="stm-gic" aria-hidden="true">${TEAMS_ICON}</span>
          <div class="stm-gt">
            <p class="stm-kick">Team${sec ? ` · ${esc(sec)}` : ""}</p>
            ${edit ? `<input type="text" class="stm-tname" data-tname="${x.id}" value="${esc(x.name)}" maxlength="40" aria-label="The team's name">` : `<h2 class="stm-tname">${esc(x.name)}</h2>`}
            <p class="stm-gl">${n} of ${S.max}${n >= S.max && !big ? ", full" : ""}${S.mode === "students" ? ` · Code <code>${esc(x.code)}</code>` : ""}${warn.map(w => ` · <span class="stm-warn">${WARN}${esc(w)}</span>`).join("")}</p>
          </div>
          <span class="stm-dots" role="img" aria-label="${n} of ${S.max} places taken">${dots}</span>
          ${edit ? `<button type="button" class="stm-del" data-del-team="${x.id}" title="Delete this team" aria-label="Delete ${esc(x.name)}">${ICON.trash}</button>` : ""}
        </div>
        <div class="stm-subs" data-drop="${x.id}">${n ? x.members.map(m => person(m, true)).join("") : `<p class="stm-empty">No one yet.${edit ? " Drag a student here." : ""}</p>`}</div>
      </section>`;
    };
    const problems = [loose.length ? `<b>${loose.length} student${loose.length === 1 ? " isn't" : "s aren't"} in a team.</b>` : "",
      ...S.teams.filter(x => x.members.length && x.members.length < S.min).map(x => `${esc(x.name)} has fewer than ${S.min}.`),
      ...S.teams.filter(x => x.members.length > S.max).map(x => `${esc(x.name)} has more than ${S.max}.`)].filter(Boolean);
    pageHTML(`<div class="lt-in stm-page">
      <div class="stm-top"><h1>Teams</h1>
        ${edit && loose.length ? `<button type="button" class="lt-btn add" id="stm-fill">${SHUFFLE}Place Students Without a Team</button>` : ""}
        ${edit ? `<button type="button" class="lt-btn add" id="stm-add">${ICON.plus}Add a Team</button>` : ""}</div>
      <p class="stm-lede">For ${S.applies.startsWith("g:") ? `every evaluation in <button type="button" class="lt-link" id="stm-for">${esc(S.for || "its group")}</button> (${S.evals.length})` : `<button type="button" class="lt-link" id="stm-for">${esc(S.for || "its evaluation")}</button>`}. ${esc(modeText(S))}; ${esc(sizeText(S).toLowerCase())}${S.section ? `, teammates in the same ${esc(SEC_NAME[S.section])} section` : ""}.${edit ? " Drag a student to move them." : " The coordinators change them."}</p>
      ${problems.length ? `<p class="lt-note stm-note">${WARN}<span>${problems.join(" ")}</span></p>` : ""}
      ${S.teams.length ? `<div class="stm-list">${S.teams.map(group).join("")}</div>` : `<p class="lt-hint stm-none">No teams yet.${S.mode === "students" && S.open ? " Students make them on the course page, on its evaluation's page." : ""}</p>`}
      ${loose.length ? `<p class="stm-loose-h">Without a team · ${loose.length}</p><div class="stm-subs stm-loosebox" data-drop="0">${loose.map(s => person(String(s.num), false)).join("")}</div>` : ""}
      ${edit && S.teams.length ? `<p class="stm-foot"><button type="button" class="lt-link" id="stm-clear">Clear every team</button></p>` : ""}
    </div>`);
    document.querySelectorAll("[data-student]").forEach(b => { b.onclick = () => openStudent(b.dataset.student); });
    $("#stm-for").onclick = () => openFor(S.applies);
    if (!edit) return;
    $("#stm-add").onclick = () => act("/teams", {});
    const fill = $("#stm-fill");
    if (fill) fill.onclick = () => act("/fill", {}, res => toast(res.placed ? `Placed ${res.placed} student${res.placed === 1 ? "" : "s"}${res.made ? ` (${res.made} new team${res.made === 1 ? "" : "s"})` : ""}.` : "Nobody to place."));
    const clear = $("#stm-clear");
    if (clear) clear.onclick = async () => { if (await confirmBox("Clear every team?", "Every student is without a team again. Marks already entered stay each student's.", "Delete the Teams")) act("/clear", {}); };
    document.querySelectorAll("[data-del-team]").forEach(b => { b.onclick = async () => {
      const x = S.teams.find(y => String(y.id) === b.dataset.delTeam);
      if (x.members.length && !await confirmBox(`Delete ${x.name}?`, `Its ${x.members.length} student${x.members.length === 1 ? " is" : "s are"} left without a team.`, "Delete")) return;
      act(`/teams/${x.id}/delete`, {}); }; });
    document.querySelectorAll("[data-tname]").forEach(inp => {
      inp.onkeydown = e => { if (e.key === "Enter") inp.blur(); };
      inp.onchange = () => { const v = inp.value.trim(); if (v) act(`/teams/${inp.dataset.tname}`, { name: v }); else inp.value = S.teams.find(y => String(y.id) === inp.dataset.tname).name; }; });
    document.querySelectorAll("[data-move]").forEach(b => { b.onclick = () => moveTo(b.dataset.move); });
    // Dragging a student onto a team (or onto Without a team).
    let dragging = "";
    document.querySelectorAll(".stm-card[draggable]").forEach(el => {
      el.addEventListener("dragstart", e => { dragging = el.dataset.num; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragging); el.classList.add("dragging"); document.body.classList.add("stm-dragging"); });
      el.addEventListener("dragend", () => { el.classList.remove("dragging"); document.body.classList.remove("stm-dragging"); document.querySelectorAll(".stm-drop").forEach(x => x.classList.remove("stm-drop")); dragging = ""; });
    });
    document.querySelectorAll("[data-drop]").forEach(zone => {
      const box = zone.closest(".stm-g") || zone;
      zone.parentElement.addEventListener("dragover", e => { if (!dragging) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; box.classList.add("stm-drop"); });
      zone.parentElement.addEventListener("dragleave", e => { if (!box.contains(e.relatedTarget)) box.classList.remove("stm-drop"); });
      zone.parentElement.addEventListener("drop", e => {
        e.preventDefault(); box.classList.remove("stm-drop");
        const n = dragging || e.dataTransfer.getData("text/plain"); if (!n) return;
        const to = Number(zone.dataset.drop), cur = S.teams.find(x => x.members.includes(n));
        if ((cur ? cur.id : 0) === to) return;
        act("/move", { num: n, team: to });
      });
    });
    function moveTo(n) {
      const s = byNum.get(n), cur = S.teams.find(x => x.members.includes(n)), sec = secOf(n);
      const opts = S.teams.filter(x => x !== cur).map(x => { const full = x.members.length >= S.max, other = S.section && x.members.some(m => secOf(m) && secOf(m) !== sec);
        return `<button type="button" class="stm-pick" data-to="${x.id}"><b>${esc(x.name)}</b><small>${x.members.length} of ${S.max}${full ? " · Full" : ""}${other ? ` · Another ${SEC_NAME[S.section]} section` : ""}</small></button>`; }).join("");
      modal(`<h2>${cur ? "Move" : "Put"} ${esc(s ? nameOf(s) : n)}${cur ? "" : " in a Team"}</h2><p>${cur ? `Now in ${esc(cur.name)}.` : "Not in a team yet."} Their marks stay theirs.</p>
        <div class="stm-picks">${opts}<button type="button" class="stm-pick" data-to="new"><b>A New Team</b><small>Just them, for now</small></button>${cur ? `<button type="button" class="stm-pick" data-to="0"><b>No Team</b><small>Without a team</small></button>` : ""}</div>
        <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button></div>`, (m, close) => {
        m.querySelector("[data-no]").onclick = close;
        m.querySelectorAll("[data-to]").forEach(b => { b.onclick = () => { close(); act("/move", { num: n, team: b.dataset.to === "new" ? "new" : Number(b.dataset.to) }); }; });
      });
    }
  }

  load();
}
