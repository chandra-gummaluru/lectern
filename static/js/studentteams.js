/* Student teams: students in teams, for an evaluation or for every evaluation in a gradebook group.

   (Not the teaching team, team.js; not the gradebook's groups of evaluations; not sections, groups.js.)

   It's set where the evaluation is: its page in Evaluations (or its group's) has a Teams section
   (mountTeamsSection, drawn into the Gradebook by Lectern.teamsEl): whether it's done in teams, who makes them
   (the teaching team, or students on the course page until a date), their sizes and sections. Its Open Teams
   button opens the teams themselves:

     #/<course>/<term>/student-teams/<id>   the teams of one evaluation or group: who's in each, who isn't in one
                                            yet, Place Students Without a Team (studentTeamsPage)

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
  const summary = s => { const k = counts(s); return `${k.n} team${k.n === 1 ? "" : "s"}${k.loose ? ` · <b class="stm-loose">${k.loose} student${k.loose === 1 ? "" : "s"} without one</b>` : k.n ? " · every student is in one" : ""}`; };
  function draw() {
    if (inherited) {
      el.innerHTML = `<p class="ed-help">Done in the teams of <b>${esc(inherited.for || "its group")}</b>: the same teams for every evaluation in the group. ${summary(inherited)}.</p>
        <div class="stm-row"><button type="button" class="btn" data-tm="group">Open ${esc(inherited.for || "the Group")}</button><button type="button" class="btn main" data-tm="teams">Open Teams</button></div>`;
      el.querySelector('[data-tm="group"]').onclick = () => ctx.openGroup(inherited.applies.slice(2));
      el.querySelector('[data-tm="teams"]').onclick = () => ctx.openTeams(inherited.id);
      return;
    }
    const dis = lead ? "" : " disabled";
    const isG = ctx.applies.startsWith("g:");
    el.innerHTML = `<label class="acm-tick"><input type="checkbox" data-tm="on"${S ? " checked" : ""}${dis}><b>Done in teams</b><span>${isG ? "Students work in teams, the same teams for every evaluation in the group." : "Students work in teams."} In the Gradebook, a team's mark goes to each of its students.</span></label>
      ${S ? `<div class="stm-set">
        <div class="pf"><span>Who Makes the Teams</span><div class="seg ed-seg stm-seg" role="group" aria-label="Who makes the teams">${[["students", "Students, Then You"], ["staff", "The Teaching Team"]].map(([v, l]) => `<button type="button" data-mode="${v}" aria-pressed="${S.mode === v}"${dis}>${esc(l)}</button>`).join("")}</div></div>
        <p class="ed-help">${S.mode === "students" ? "On the course page, a student makes a team and gets its code; teammates join with the code. After the date below, only the teaching team changes teams, and places whoever has none." : "Students see their team on the course page, but can't change it."}</p>
        <div class="ed-grid stm-grid4">
          <label class="pf"><span>Smallest Team</span><input type="number" data-tm="min" min="1" max="50" value="${S.min}"${dis}></label>
          <label class="pf"><span>Largest Team</span><input type="number" data-tm="max" min="1" max="50" value="${S.max}"${dis}></label>
          <label class="pf"><span>Teammates</span><select data-tm="sec"${dis}><option value="">From any section</option>${Object.entries(SEC_NAME).map(([k, n]) => `<option value="${k}"${S.section === k ? " selected" : ""}>In the same ${n} section</option>`).join("")}</select></label>
          ${S.mode === "students" ? `<div class="pf stm-lock"><span>Students Can Change Teams Until</span><div data-tm="lock"></div></div>` : ""}
        </div>
        <div class="stm-row"><span class="stm-sum">${summary(S)}</span><span class="stm-st" aria-live="polite"></span><button type="button" class="btn main" data-tm="teams">Open Teams</button></div>
      </div>` : ""}`;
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
    if (!S) return;
    el.querySelector('[data-tm="teams"]').onclick = () => ctx.openTeams(S.id);
    if (S.mode === "students") whenField(el.querySelector('[data-tm="lock"]'), { date: S.lockDate, time: S.lockTime, label: "Students Can Change Teams Until", empty: "No end", timeLabel: "At", disabled: !lead,
      onChange: ({ date, time }) => { S.lockDate = date || ""; S.lockTime = date ? (time || "") : ""; save(true); } });
    if (!lead) return;
    el.querySelectorAll("[data-mode]").forEach(b => { b.onclick = () => { if (S.mode === b.dataset.mode) return; S.mode = b.dataset.mode; save(true, true); }; });
    const size = () => { const lo = Math.max(1, Number(el.querySelector('[data-tm="min"]').value) || 1), hi = Math.max(1, Number(el.querySelector('[data-tm="max"]').value) || 1);
      if (lo > hi) return status("The smallest is more than the largest", true); S.min = lo; S.max = hi; save(); };
    el.querySelector('[data-tm="min"]').oninput = size; el.querySelector('[data-tm="max"]').oninput = size;
    el.querySelector('[data-tm="sec"]').onchange = e => { S.section = e.target.value; save(true); };
  }
  function status(text, bad) { const s = el.querySelector(".stm-st"); if (s) { s.textContent = text; s.classList.toggle("bad", !!bad); } }
  function save(now, redraw) {
    status("Saving…"); clearTimeout(timer);
    timer = setTimeout(async () => {
      try { await call(`/sets/${S.id}`, { name: S.name, applies: S.applies, mode: S.mode, min: S.min, max: S.max, section: S.section, lockDate: S.lockDate, lockTime: S.lockTime }); status("Saved"); if (redraw) load(); }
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

  function draw() {
    if (!S) { renderPath([...steps, { label: "Teams" }]); pageHTML(`<div class="lt-in"><p class="lt-note">These teams aren't there any more: the evaluation isn't done in teams now.</p></div>`); return; }
    renderPath([...steps, { label: S.for || "Evaluation", go: () => openFor(S.applies) }, { label: "Teams" }]);
    const students = ((B && B.students) || []).filter(s => !s.dropped).slice().sort(sortName);
    const byNum = new Map(((B && B.students) || []).map(s => [String(s.num), s]));
    const secName = new Map(); ((B && B.groupsList) || []).forEach(g => secName.set(String(g.id), g.name));
    const secOf = n => { const s = byNum.get(n); if (!s || !S.section) return ""; return (s.groups || []).map(String).find(id => (B.sectionKinds || {})[id] === S.section) || ""; };
    const placed = new Set(S.teams.flatMap(x => x.members)), loose = students.filter(s => !placed.has(String(s.num)));
    const member = n => {
      const s = byNum.get(n), gone = !s || s.dropped, sec = secOf(n);
      return `<li class="stm-m${gone ? " gone" : ""}"><button type="button" class="stm-who" data-student="${esc(n)}"${s ? "" : " disabled"}><b>${esc(s ? nameOf(s) : n)}</b><small>${esc(n)}${sec ? ` · ${esc(secName.get(sec) || "")}` : ""}${gone ? " · Not enrolled" : ""}</small></button>
        ${edit ? `<button type="button" class="lx-ic quiet" data-move="${esc(n)}" title="Move to another team" aria-label="Move ${esc(s ? nameOf(s) : n)} to another team">${MOVE}</button>` : ""}</li>`;
    };
    const card = x => {
      const n = x.members.length, small = n < S.min, big = n > S.max;
      const secs = new Set(x.members.map(secOf).filter(Boolean)), mixed = S.section && secs.size > 1;
      const warn = [small && n ? `Under ${S.min}` : "", big ? `Over ${S.max}` : "", mixed ? `Mixed ${SEC_NAME[S.section]}s` : ""].filter(Boolean);
      return `<div class="stm-team" data-team="${x.id}">
        <div class="stm-th">${edit ? `<input type="text" class="stm-tname" data-tname="${x.id}" value="${esc(x.name)}" maxlength="40" aria-label="The team's name">` : `<b class="stm-tname">${esc(x.name)}</b>`}
          ${edit ? `<button type="button" class="lx-ic quiet" data-del-team="${x.id}" title="Delete this team" aria-label="Delete ${esc(x.name)}">${ICON.trash}</button>` : ""}</div>
        <p class="stm-tmeta"><span class="${small || big ? "stm-bad" : ""}">${n} of ${S.max}</span>${S.mode === "students" ? ` · Code <code>${esc(x.code)}</code>` : ""}${warn.length ? ` · <span class="stm-bad">${esc(warn.join(" · "))}</span>` : ""}</p>
        ${n ? `<ul class="stm-ms">${x.members.map(member).join("")}</ul>` : `<p class="stm-empty">No one yet.</p>`}
      </div>`;
    };
    pageHTML(`<div class="lt-in"><div class="lx ed">
      ${edit ? "" : `<p class="lt-note lx-note">You can look at the teams; the coordinators change them.</p>`}
      <div class="lx-editor" style="--c:#c99a06">
        <div class="lx-ed-head"><span class="lx-kicon big" aria-hidden="true">${TEAMS_ICON}</span><div class="gr-tt"><p class="gr-kind">Teams</p><h2>${esc(S.for || "An evaluation")}</h2></div></div>
        <p class="lt-req-meta">${esc(S.applies.startsWith("g:") ? `Every evaluation in it (${S.evals.length})` : "This evaluation")} · ${esc(modeText(S))} · ${esc(sizeText(S))}${S.section ? ` · Teammates in the same ${esc(SEC_NAME[S.section])} section` : ""} · <button type="button" class="lt-link" id="stm-settings">${edit ? "Change these on its page" : "On its page"}</button></p>
        <h3 class="lx-sec lx-first">Teams <span class="stm-n">${S.teams.length}</span></h3>
        ${edit ? `<div class="lx-adds stm-acts"><button type="button" class="lx-btn add" id="stm-add">${ICON.plus}Add a Team</button>${loose.length ? `<button type="button" class="lx-btn" id="stm-fill">${SHUFFLE}Place ${loose.length} Student${loose.length === 1 ? "" : "s"} Without a Team</button>` : ""}${S.teams.length ? `<span class="spacer"></span><button type="button" class="lx-btn" id="stm-clear">Clear Every Team</button>` : ""}</div>` : ""}
        ${S.teams.length ? `<div class="stm-teams">${S.teams.map(card).join("")}</div>` : `<p class="lx-none">No teams yet.${S.mode === "students" && S.open ? " Students make them on the course page, on its evaluation's page." : ""}</p>`}
        <h3 class="lx-sec">Without a Team <span class="stm-n">${loose.length}</span></h3>
        ${loose.length ? `<ul class="stm-ms stm-loose-l">${loose.map(s => member(String(s.num))).join("")}</ul>` : `<p class="lx-none">Every enrolled student is in a team.</p>`}
      </div>
    </div></div>`);
    document.querySelectorAll("[data-student]").forEach(b => { b.onclick = () => openStudent(b.dataset.student); });
    $("#stm-settings").onclick = () => openFor(S.applies);
    if (!edit) return;
    $("#stm-add").onclick = () => act("/teams", {});
    const fill = $("#stm-fill");
    if (fill) fill.onclick = () => act("/fill", {}, res => toast(res.placed ? `Placed ${res.placed} student${res.placed === 1 ? "" : "s"}${res.made ? ` (${res.made} new team${res.made === 1 ? "" : "s"})` : ""}.` : "Nobody to place."));
    const clear = $("#stm-clear");
    if (clear) clear.onclick = async () => { if (await confirmBox(`Clear every team in ${S.name}?`, "Every student is without a team again. Marks already entered stay each student's.", "Delete the Teams")) act("/clear", {}); };
    document.querySelectorAll("[data-del-team]").forEach(b => { b.onclick = async () => {
      const x = S.teams.find(y => String(y.id) === b.dataset.delTeam);
      if (x.members.length && !await confirmBox(`Delete ${x.name}?`, `Its ${x.members.length} student${x.members.length === 1 ? " is" : "s are"} left without a team.`, "Delete")) return;
      act(`/teams/${x.id}/delete`, {}); }; });
    document.querySelectorAll("[data-tname]").forEach(inp => { inp.onchange = () => { const v = inp.value.trim(); if (v) act(`/teams/${inp.dataset.tname}`, { name: v }); else inp.value = S.teams.find(y => String(y.id) === inp.dataset.tname).name; }; });
    document.querySelectorAll("[data-move]").forEach(b => { b.onclick = () => moveTo(b.dataset.move); });
    function moveTo(n) {
      const s = byNum.get(n), cur = S.teams.find(x => x.members.includes(n)), sec = secOf(n);
      const opts = S.teams.filter(x => x !== cur).map(x => { const full = x.members.length >= S.max, other = S.section && x.members.some(m => secOf(m) && secOf(m) !== sec);
        return `<button type="button" class="stm-pick" data-to="${x.id}"><b>${esc(x.name)}</b><small>${x.members.length} of ${S.max}${full ? " · Full" : ""}${other ? ` · Another ${SEC_NAME[S.section]} section` : ""}</small></button>`; }).join("");
      modal(`<h2>Move ${esc(s ? nameOf(s) : n)}</h2><p>${cur ? `Now in ${esc(cur.name)}.` : "Not in a team yet."} Their marks stay theirs.</p>
        <div class="stm-picks">${opts}<button type="button" class="stm-pick" data-to="new"><b>A New Team</b><small>Just them, for now</small></button>${cur ? `<button type="button" class="stm-pick" data-to="0"><b>No Team</b><small>Without a team</small></button>` : ""}</div>
        <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button></div>`, (m, close) => {
        m.querySelector("[data-no]").onclick = close;
        m.querySelectorAll("[data-to]").forEach(b => { b.onclick = () => { close(); act("/move", { num: n, team: b.dataset.to === "new" ? "new" : Number(b.dataset.to) }); }; });
      });
    }
  }

  load();
}
