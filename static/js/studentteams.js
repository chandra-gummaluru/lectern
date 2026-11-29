/* Student Teams: students in teams, for an evaluation or for every evaluation in a gradebook group.

   (Not the teaching team, team.js; not the gradebook's groups of evaluations; not sections, groups.js.)

     The offering's page: the Student Teams card (studentTeamsCard), each team set opening its page:
     #/<course>/<term>/student-teams/<id>   one team set: what it's for, who makes the teams, their sizes,
                                            and the teams (studentTeamsPage)

   A team set is for one evaluation ("e:<id>") or a group ("g:<id>": each evaluation in it, e.g. the same lab
   partners for every lab). Its teams are made by the teaching team (by hand, or Place Students Without a Team),
   or by students on the course page until a date, then finished by the teaching team.
   Kept on the server, in its database (server/studentteams.py): students write to it too. Coordinators change
   it; the rest of the teaching team sees it. The Gradebook's By Team view enters a team's mark for each member. */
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

// The evaluations and groups a set can be for, from the gradebook.
function choices(book) {
  const E = (book && book.evals) || [], G = (book && book.groups) || [];
  const inGroup = new Set(G.flatMap(g => (g.members || []).map(String)));
  return [...G.map(g => ({ v: `g:${g.id}`, label: `${g.name || "Group"} (every evaluation in it)` })),
    ...E.filter(e => !e.makeupFor).map(e => ({ v: `e:${e.id}`, label: `${e.name || "Evaluation"}${inGroup.has(String(e.id)) ? " (only this one)" : ""}` }))];
}

// ── The card on the offering's page ──────────────────────────────────
export async function studentTeamsCard(ctx, c, t) {
  const { box, esc, toast, modal, go, lead, ICON, here, book } = ctx;
  let d, B;
  try { [d, B] = await Promise.all([api(ctx, c, t), book().catch(() => null)]); }
  catch (e) { if (here()) box.innerHTML = `<p class="lt-note err">Couldn't read the student teams. ${esc(e.message)}</p>`; return; }
  if (!here()) return;
  const enrolled = ((B && B.students) || []).filter(s => !s.dropped).map(s => String(s.num));
  box.innerHTML = `<div class="lt-st-head"><p class="lt-part-text">Students in teams for an assignment or a project, or for every evaluation in a group (the same partners for every lab). You make the teams, or students make their own on the course page. The Gradebook enters a team's mark for each of its students.</p>
      ${lead ? `<div class="lt-st-acts"><button type="button" class="lt-btn add" id="lt-steam-new">${ICON.plus}Add a Team Set</button></div>` : ""}</div>
    ${d.sets.length ? `<div class="lt-olist lt-groups">${d.sets.map(s => {
      const placed = new Set(s.teams.flatMap(x => x.members)), loose = enrolled.filter(n => !placed.has(n)).length;
      return `<div class="lt-orow lt-user lt-sec-row"><button type="button" class="lt-user-who lt-user-open" data-steam="${s.id}"><span class="lt-sec-ic" aria-hidden="true">${TEAMS_ICON}</span><span class="lt-sec-t"><small>For ${esc(forText(s))}</small><b>${esc(s.name)}</b><span>${esc(modeText(s))} · ${esc(sizeText(s))}</span></span></button>
        <span class="lt-orow-r lt-group-n">${s.teams.length} team${s.teams.length === 1 ? "" : "s"}${loose ? ` · <span class="stm-loose">${loose} without one</span>` : ""}</span></div>`; }).join("")}</div>` : `<p class="lt-hint">No team sets yet.</p>`}`;
  box.querySelectorAll("[data-steam]").forEach(b => { b.onclick = () => go({ page: "steams", c, t, s: b.dataset.steam }); });
  const add = box.querySelector("#lt-steam-new");
  if (add) add.onclick = () => {
    const C = choices(B);
    modal(`<h2>Add a Team Set</h2>
      <div class="lt-form"><label>Name<input type="text" id="stm-name" placeholder="e.g. Project Teams" autocomplete="off" maxlength="60"></label>
        <label>For<select id="stm-for">${C.length ? C.map(x => `<option value="${esc(x.v)}">${esc(x.label)}</option>`).join("") : `<option value="">No evaluations yet</option>`}</select><small>A group's team set is for each evaluation in it.</small></label>
        <label>Who Makes the Teams<select id="stm-mode"><option value="students">Students, on the course page (then you finish them)</option><option value="staff">The teaching team</option></select></label></div>
      <p class="lt-err" id="stm-err"></p>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok>Add</button></div>`, (m, close) => {
      const inp = m.querySelector("#stm-name"), err = m.querySelector("#stm-err");
      m.querySelector("[data-no]").onclick = close;
      const ok = async () => {
        const name = inp.value.trim(); if (!name) { err.textContent = "Give it a name, e.g. Project Teams."; return inp.focus(); }
        try { const r = await api(ctx, c, t, "/sets", { name, applies: m.querySelector("#stm-for").value, mode: m.querySelector("#stm-mode").value, min: 2, max: 4 }); close(); go({ page: "steams", c, t, s: String(r.id) }); }
        catch (e) { err.textContent = e.message; }
      };
      m.querySelector("[data-ok]").onclick = ok;
      inp.addEventListener("keydown", e => { if (e.key === "Enter") ok(); });
      inp.focus();
    });
  };
}

// ── A team set's page ────────────────────────────────────────────────
export function studentTeamsPage(ctx, r) {
  const { $, esc, pageHTML, toast, confirmBox, modal, go, canEdit, ICON, renderPath, steps, book, openStudent } = ctx;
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
  let timer = 0;
  function saveSettings(now) {
    status("Saving…"); clearTimeout(timer);
    timer = setTimeout(async () => {
      try { await api(ctx, c, t, `/sets/${sid}`, { name: S.name, applies: S.applies, mode: S.mode, min: S.min, max: S.max, section: S.section, lockDate: S.lockDate, lockTime: S.lockTime }); status("Saved");
        const mt = $(".lx-editor .lt-req-meta"); if (mt) mt.textContent = `For ${forText(S)} · ${modeText(S)} · ${sizeText(S)}`;
        renderPath([...steps, { label: S.name }]); }
      catch (e) { status("Not saved", true); toast(e.message); }
    }, now ? 0 : 500);
  }
  function status(text, bad) { const el = $("#stm-status"); if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } }

  function draw() {
    if (!S) { renderPath([...steps, { label: "Student Teams" }]); pageHTML(`<div class="lt-in"><p class="lt-note">This team set isn't there any more.</p></div>`); return; }
    renderPath([...steps, { label: S.name }]);
    const dis = edit ? "" : " disabled";
    const students = ((B && B.students) || []).filter(s => !s.dropped).slice().sort(sortName);
    const byNum = new Map(((B && B.students) || []).map(s => [String(s.num), s]));
    const secName = new Map(); ((B && B.groupsList) || []).forEach(g => secName.set(String(g.id), g.name));
    const secOf = n => { const s = byNum.get(n); if (!s || !S.section) return ""; return (s.groups || []).map(String).find(id => (B.sectionKinds || {})[id] === S.section) || ""; };
    const placed = new Set(S.teams.flatMap(x => x.members)), loose = students.filter(s => !placed.has(String(s.num)));
    const C = choices(B);
    if (S.applies && !C.some(x => x.v === S.applies)) C.unshift({ v: S.applies, label: S.for || "Not in the gradebook any more" });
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
        <div class="lx-ed-head"><span class="lx-kicon big" aria-hidden="true">${TEAMS_ICON}</span><div class="gr-tt"><p class="gr-kind">Team Set</p><h2 id="stm-h">${esc(S.name)}</h2></div>
          <span class="lx-acts">${edit ? `<span class="lx-status" id="stm-status"></span><button type="button" class="lx-ic" id="stm-del" title="Delete this team set" aria-label="Delete this team set">${ICON.trash}</button>` : ""}</span></div>
        <p class="lt-req-meta">For ${esc(forText(S))} · ${esc(modeText(S))} · ${esc(sizeText(S))}</p>
        <h3 class="lx-sec lx-first">General</h3>
        <div class="lx-grid stm-grid">
          <label class="lx-f">Name<input type="text" id="stm-name" value="${esc(S.name)}" maxlength="60"${dis}></label>
          <label class="lx-f">For<select id="stm-for"${dis}>${S.applies ? "" : `<option value="">Choose</option>`}${C.map(x => `<option value="${esc(x.v)}"${x.v === S.applies ? " selected" : ""}>${esc(x.label)}</option>`).join("")}</select></label>
        </div>
        <div class="lx-f">Who Makes the Teams<div class="lx-seg" role="group" aria-label="Who makes the teams">${[["students", "Students, Then the Team"], ["staff", "The Teaching Team"]].map(([v, l]) => `<button type="button" data-mode="${v}" aria-pressed="${S.mode === v}"${dis}>${esc(l)}</button>`).join("")}</div></div>
        <p class="lx-help">${S.mode === "students" ? "On the course page, a student makes a team and gets its code; teammates join with the code. After the date below, only the teaching team changes teams, and places whoever has none." : "Students see their team on the course page, but can't change it."}</p>
        <div class="lx-grid stm-grid4">
          <label class="lx-f">Smallest Team<input type="number" id="stm-min" min="1" max="50" value="${S.min}"${dis}></label>
          <label class="lx-f">Largest Team<input type="number" id="stm-max" min="1" max="50" value="${S.max}"${dis}></label>
          <label class="lx-f">Teammates<select id="stm-sec"${dis}><option value="">From any section</option>${Object.entries(SEC_NAME).map(([k, n]) => `<option value="${k}"${S.section === k ? " selected" : ""}>In the same ${n} section</option>`).join("")}</select></label>
          ${S.mode === "students" ? `<div class="lx-f" id="stm-lock"></div>` : ""}
        </div>
        <h3 class="lx-sec">Teams <span class="stm-n">${S.teams.length}</span></h3>
        ${edit ? `<div class="lx-adds stm-acts"><button type="button" class="lx-btn add" id="stm-add">${ICON.plus}Add a Team</button>${loose.length ? `<button type="button" class="lx-btn" id="stm-fill">${SHUFFLE}Place ${loose.length} Student${loose.length === 1 ? "" : "s"} Without a Team</button>` : ""}${S.teams.length ? `<span class="spacer"></span><button type="button" class="lx-btn" id="stm-clear">Clear Every Team</button>` : ""}</div>` : ""}
        ${S.teams.length ? `<div class="stm-teams">${S.teams.map(card).join("")}</div>` : `<p class="lx-none">No teams yet.${S.mode === "students" && S.open ? " Students make them on the course page, on its evaluation's page." : ""}</p>`}
        <h3 class="lx-sec">Without a Team <span class="stm-n">${loose.length}</span></h3>
        ${loose.length ? `<ul class="stm-ms stm-loose-l">${loose.map(s => member(String(s.num))).join("")}</ul>` : `<p class="lx-none">Every enrolled student is in a team.</p>`}
      </div>
    </div></div>`);
    document.querySelectorAll("[data-student]").forEach(b => { b.onclick = () => openStudent(b.dataset.student); });
    if (S.mode === "students") whenField($("#stm-lock"), { date: S.lockDate, time: S.lockTime, id: "stm-lockb", label: "Students Can Change Teams Until", empty: "No end", timeLabel: "At", disabled: !edit,
      onChange: ({ date, time }) => { S.lockDate = date || ""; S.lockTime = date ? (time || "") : ""; saveSettings(true); setTimeout(() => load(true), 300); } });
    if (!edit) return;
    $("#stm-name").oninput = e => { S.name = e.target.value.trim(); $("#stm-h").textContent = S.name; if (S.name) saveSettings(); };
    $("#stm-for").onchange = async e => { const was = S.applies; S.applies = e.target.value;
      try { await api(ctx, c, t, `/sets/${sid}`, { ...S, lockDate: S.lockDate, lockTime: S.lockTime }); } catch (x) { S.applies = was; toast(x.message); } load(true); };
    document.querySelectorAll("[data-mode]").forEach(b => { b.onclick = () => { if (S.mode === b.dataset.mode) return; S.mode = b.dataset.mode; saveSettings(true); setTimeout(() => load(true), 300); }; });
    const size = () => { const lo = Math.max(1, Number($("#stm-min").value) || 1), hi = Math.max(1, Number($("#stm-max").value) || 1); if (lo > hi) { status("The smallest is more than the largest", true); return; } S.min = lo; S.max = hi; saveSettings(); };
    $("#stm-min").oninput = size; $("#stm-max").oninput = size;
    $("#stm-sec").onchange = e => { S.section = e.target.value; saveSettings(true); setTimeout(() => load(true), 300); };
    $("#stm-del").onclick = async () => {
      if (!await confirmBox(`Delete ${S.name}?`, `Its ${S.teams.length} team${S.teams.length === 1 ? "" : "s"} go too. Marks already entered stay each student's.`, "Delete")) return;
      try { await api(ctx, c, t, `/sets/${sid}/delete`, {}); go({ page: "offering", c, t }); } catch (e) { toast(e.message); }
    };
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
