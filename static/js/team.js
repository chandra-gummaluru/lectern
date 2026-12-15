/* A teaching team member's page (#/<course>/<term>/team/<user id>): what students see about them on the
   course page's About tab. Their contact email and office, the sections they run (a dropdown of the
   offering's sections, kept with the sections: groups.js), and their office hours.

   Kept in the offering's private files, <course>/<term>/team.json (the hub reads it, with the team itself):

     { "format": "lectern-team/1",
       "people": { "<user id>": { "email": "", "office": "BA 4010", "show": true,
                                  "times": [ { "id", "kind": "office", "day": 2, "start": "14:00", "end": "15:00",
                                               "where": "BA 4010" } ] } } }

   (Older offerings kept everyone's lectures, tutorials and labs in "times" too, by section: the sections
   start from those.) Their name and role come from their account and the team; email is their
   account's unless set here. Changes save by themselves. Instructors change anyone's; TAs see theirs.

   Someone added who hasn't accepted yet has a page too, by their placeholder id ("i…": teams.py), so they can be
   set up before they join: their role, name, sections, office hours and DDAH, and their invitation (Send Invite).
   When they accept, the server moves all of it to their account's id. */

export const KINDS = [["lecture", "Lecture"], ["tutorial", "Tutorial"], ["lab", "Lab"], ["office", "Available to chat"], ["other", "Other"]];
import { parseTime } from "./when.js";
import { pickMany } from "./pick.js";
import { placeField, placeOf } from "./place.js";
import { SECTION_ICON, SECTION_NAME, sectionKind, sectionLabel, groupSummary, timesHTML, sectionLine, runsSection, runnersOf, changeGroups, sortSections } from "./groups.js";
const KIND_LABEL = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab", other: "Other" };
const DAY3 = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const itemLine = x => [[DAY3[x.day] || "", x.start ? (x.end ? `${x.start}–${x.end}` : x.start) : ""].filter(Boolean).join(" "), x.where].filter(Boolean).join(" · ") || "No time yet";
export const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const uid = () => Math.random().toString(36).slice(2, 10);
const ROLE_HELP = { coordinator: "Does everything here, the team too.", instructor: "Adds and changes the activities and announcements for the sections they run.", ta: "Enters marks for every student, and decides remark requests.", staff: "Decides accommodation requests from any section; changes nothing else." };
const CLOCK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const SECTION_HINT = { lecture: "e.g. LEC0101", tutorial: "e.g. TUT0102", lab: "e.g. PRA0101", office: "Optional", other: "e.g. Review sessions" };

export function teamMemberPage(ctx, r) {
  const { $, esc, pageHTML, toast, go, Store, area, canEdit, ICON, renderPath, steps, api, owner, ROLE_NAME, A_ROLE, confirmBox, left, groups } = ctx;
  const base = () => `/api/teams/${encodeURIComponent(owner())}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;
  let team = null;
  const { c, t } = r, id = String(r.p || "");
  const path = `${c}/${t}/team.json`, repo = area(Store.PRIV);
  const edit = canEdit(c, t);
  const here = () => { const x = ctx.route(); return x.page === "team" && x.c === c && x.t === t && String(x.p) === id; };
  const st = (teamMemberPage.state = teamMemberPage.state && teamMemberPage.state.key === `${r.o || ""}/${c}/${t}` ? teamMemberPage.state : { key: `${r.o || ""}/${c}/${t}`, data: null, sha: undefined });

  async function load() {
    pageHTML(`<div class="lt-in"><div class="lt-loading" style="min-height:200px">Reading…</div></div>`);
    try {
      const [f, tm] = await Promise.all([st.data ? null : Store.readFile(repo, path), api(base())]);
      if (!st.data) { st.data = f ? JSON.parse(f.text) : { format: "lectern-team/1", people: {} }; st.sha = f ? f.sha : null; }
      if (!st.data.people || typeof st.data.people !== "object") st.data.people = {};
      team = tm;
      st.groups = groups ? await groups().catch(() => []) : [];
    } catch (e) { if (here()) pageHTML(`<div class="lt-in"><p class="lt-note err">Couldn't read the teaching team. ${esc(e.message)}</p></div>`); return; }
    const who = team.people.find(p => String(p.id) === id) || (team.invites || []).find(p => String(p.id) === id);
    if (!here()) return;
    if (!who) { renderPath([...steps, { label: "Teaching team" }]); pageHTML(`<div class="lt-in"><p class="lt-note">They're not on this offering's teaching team any more.</p></div>`); return; }
    draw(who, edit || false);
  }

  let timer = 0, saving = null, again = false;
  function changed() { status("Saving…"); clearTimeout(timer); timer = setTimeout(save, 500); }
  async function save() {
    if (saving) { again = true; return; }
    saving = (async () => {
      try { st.sha = await Store.writeText(repo, path, JSON.stringify(st.data, null, 1) + "\n", "Teaching team", st.sha); status(""); }
      catch (e) { status("Not saved", true); toast(e.conflict ? "The teaching team's details were changed somewhere else. Reload this page to see them; your last change wasn't saved." : `Couldn't save. ${e.message}`); }
      finally { saving = null; if (again) { again = false; save(); } }
    })();
  }
  function status(text, bad) { const el = $("#tm-status"); if (el) { el.textContent = text; el.classList.toggle("bad", !!bad); } }

  function draw(who, canChange) {
    renderPath([...steps, { label: who.name || who.email }]);
    const me = st.data.people[id] || {}, times = me.times || [], dis = canChange ? "" : " disabled";
    // Their role, and taking them off the team: for coordinators (not the owner's, nor their own); leaving, for themselves.
    const lead = team && (team.you === "owner" || team.you === "coordinator"), mine = team && String(team.me) === id;
    const mayRole = lead && who.role !== "owner" && !mine, self = mine && who.role !== "owner", waiting = !!who.pending;
    const invState = !waiting ? "" : !who.sent ? "Not invited yet. Set them up here; they see none of it until they accept." : who.expired ? "Their invitation expired. Send it again: they join once they accept it." : `Invited on ${new Date(who.sent * 1000).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}: waiting for them to accept.`;
    // The sections they run (picked here, kept with the sections). Their office hours: their own, here.
    const G = sortSections(st.groups || []), run = G.filter(g => runsSection(g, id));
    const office = times.map((x, i) => [x, i]).filter(([x]) => x.kind === "office");
    const opt = (list, v) => list.map(([k, n]) => `<option value="${k}"${String(v) === String(k) ? " selected" : ""}>${esc(n)}</option>`).join("");
    const days = DAYS.slice(1).map((d, k) => [String(k + 1), d]);
    const ini = String(who.name || who.email || "").split(/[\s,]+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
    // The sections they run: rows of one list (the Kit's), under its count row (which holds the picker).
    const runsHTML = list => list.map(g => `<div class="kit-row lt-sec-row" data-group="${esc(g.id)}" role="button" tabindex="0"><span class="kit-row-ic">${SECTION_ICON[sectionKind(g)]}</span><div class="kit-row-main"><div class="kit-row-t">${esc(sectionLabel(g))}</div><div class="kit-row-m">${esc([SECTION_NAME[sectionKind(g)], sectionLine(g)].filter(Boolean).join(" · "))}</div></div>${canChange ? `<div class="kit-row-r"><button type="button" class="kit-ic" data-unrun="${esc(g.id)}" title="They don't run ${esc(sectionLabel(g))}" aria-label="Take ${esc(sectionLabel(g))} off">${ICON.trash}</button></div>` : ""}</div>`).join("") || `<div class="kit-empty">None yet.</div>`;
    const runsN = n => `${n} section${n === 1 ? "" : "s"}`;
    teamMemberPage.runsHTML = runsHTML;
    pageHTML(`<div class="lt-in tm-page"><div class="lx ed">
      ${canChange ? "" : `<p class="lt-note lx-note">An instructor sets these.</p>`}
      <div class="lx-editor tm-ed" style="--c:#c99a06">
        <div class="lx-ed-head tm-head"><span class="tm-av" aria-hidden="true">${esc(ini)}</span><div class="gr-tt"><h2>${esc(who.name || who.email)}</h2><p class="tm-sub">${esc(ROLE_NAME[who.role] || who.role)}${who.name && who.email ? ` · ${esc(who.email)}` : ""}${waiting ? " · Not joined yet" : ""}</p></div>
          <span class="lx-acts">${canChange ? `<span class="lx-status" id="tm-status"></span>` : ""}${mayRole ? `<button type="button" class="lx-ic" id="tm-remove" title="Remove them from the team" aria-label="Remove them from the team">${ICON.trash}</button>` : self ? `<button type="button" class="lx-btn" id="tm-leave">Leave the Team</button>` : ""}</span></div>
        ${waiting && lead ? `<h3 class="lx-sec lx-first">Invitation</h3>
        <p class="lx-help">${esc(invState)}</p>
        <div class="lx-grid two tm-two"><label class="lx-f">Name<input type="text" id="tm-name" value="${esc(who.name || "")}" placeholder="${esc(who.email)}" autocomplete="off"></label>
          <div class="lx-f"><span>&nbsp;</span><button type="button" class="lt-btn primary" id="tm-send">${who.sent ? "Send the Invitation Again" : "Send the Invitation"}</button></div></div>
        <p class="lx-help">Their name until they join (then their account's).</p>` : ""}
        ${mayRole ? `<h3 class="lx-sec${waiting && lead ? "" : " lx-first"}">Role</h3>
        <span class="lt-seg" role="radiogroup" aria-label="Role">${[["coordinator", "Coordinator"], ["instructor", "Instructor"], ["ta", "TA"], ["staff", "Staff"]].map(([v, n]) => `<button type="button" role="radio" data-role="${v}" aria-checked="${who.role === v}" aria-pressed="${who.role === v}">${n}</button>`).join("")}</span>
        <p class="lx-help" id="tm-role-help">${esc(ROLE_HELP[who.role] || "")}</p>` : ""}
        <h3 class="lx-sec${mayRole ? "" : " lx-first"}">General</h3>
        <label class="lt-check tm-show"><input type="checkbox" id="tm-show"${me.show === false ? "" : " checked"}${dis}> Show them on the course page</label>
        <div class="lx-grid two tm-two"><label class="lx-f">Email<input type="email" id="tm-email" value="${esc(me.email || "")}" placeholder="${who.role === "owner" ? esc(who.email) : ""}"${dis}></label>
          <label class="lx-f">Office<input type="text" id="tm-office" value="${esc(me.office || "")}" placeholder="e.g. BA 4010"${dis}></label></div>
        <p class="lx-help">The email students see. Blank: ${who.role === "owner" ? esc(who.email) : "no email shown"}.</p>
        <h3 class="lx-sec">Sections They Run</h3>
        ${G.length ? `<p class="lx-help">The lecture, tutorial and lab sections they teach. Instructors and TAs see and change things for their sections' students.</p>
          <div class="kit-list tm-runlist"><div class="kit-count"><span id="tm-runs-n">${runsN(run.length)}</span>${canChange ? `<div class="kit-tools tm-run-pick" id="tm-runs-pick"><button type="button" class="lt-btn add" id="tm-runs">${ICON.plus}Add a Section</button></div>` : ""}</div><div id="tm-runs-box">${runsHTML(run)}</div></div>`
          : `<p class="lx-help">The offering has no sections yet: add them in Sections, on the offering's page.</p>`}
        <h3 class="lx-sec">Available to Chat</h3>
        <p class="lx-help">When students can come by to talk, about anything. Every week of the term: the course page shows them with their details, and on their days.</p>
        <div class="kit-list tm-ohlist"><div class="kit-count"><span>${office.length} time${office.length === 1 ? "" : "s"}</span>${canChange ? `<div class="kit-tools"><button type="button" class="lt-btn add" data-add="office">${ICON.plus}Add a Time</button></div>` : ""}</div><div class="gr-items tm-times">${office.map(([x, i]) => `<div class="gr-item tm-oh-row" data-i="${i}">
          <span class="lx-kicon" aria-hidden="true">${CLOCK}</span>
          <div class="gr-item-b"><div class="gr-grid gr-grid4">
            <label class="lx-f">Day<select data-k="day"${dis}>${opt(days, x.day)}</select></label>
            <label class="lx-f">Starts<input type="text" data-k="start" value="${esc(x.start || "")}" placeholder="e.g. 2 pm" autocomplete="off"${dis}></label>
            <label class="lx-f">Ends<input type="text" data-k="end" value="${esc(x.end || "")}" placeholder="e.g. 3 pm" autocomplete="off"${dis}></label>
            <div class="lx-f gr-where">Where<div class="tm-where" data-plc-i="${i}"></div></div>
          </div></div>
          ${canChange ? `<button type="button" class="lx-ic quiet" data-del="${i}" title="Remove this time" aria-label="Remove this time">${ICON.trash}</button>` : ""}</div>`).join("") || `<div class="kit-empty">No times yet.</div>`}</div></div>
        ${who.role === "ta" && (lead || mine) ? `<h3 class="lx-sec">Duties and Hours</h3>
        <p class="lx-help">${lead ? "Their DDAH: the duties of the position and the hours for each." : "Your DDAH: the duties of your position and the hours for each."}</p>
        <div class="kit-list"><div class="kit-row" id="tm-ddah" role="button" tabindex="0"><span class="kit-row-ic">${ICON.evals}</span><div class="kit-row-main"><div class="kit-row-t">${lead ? "Their DDAH" : "Your DDAH"}</div><div class="kit-row-m">Description of Duties and Allocation of Hours</div></div></div></div>` : ""}

      </div>
    </div></div>`);
    document.querySelectorAll(".tm-page [data-group]").forEach(b => { b.onclick = () => go({ page: "groups", c, t, g: b.dataset.group }); });
    const dd = $("#tm-ddah"); if (dd) { const open = () => go({ page: "ddah", c, t, p: lead ? id : "me" }); dd.onclick = open; dd.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } }; }
    document.querySelectorAll(".tm-page [data-role]").forEach(b => { b.onclick = async () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      try {
        await (waiting ? api(`${base()}/invitee`, { id, role: b.dataset.role }) : api(`${base()}/role`, { user: Number(id), role: b.dataset.role }));
        who.role = b.dataset.role; toast(`${who.name || who.email} is now ${A_ROLE[who.role]}.`); draw(who, canChange);
      } catch (e) { toast(e.message); }
    }; });
    const rm = $("#tm-remove");
    if (rm) rm.onclick = async () => {
      if (!await confirmBox("Remove them from the team?", waiting ? `${esc(who.name || who.email)} hasn't joined yet.${who.sent ? " Their invitation stops working." : ""} What's set up for them here goes too: you can add them again, but start over.` : `${esc(who.name || who.email)} won't see this offering any more. You can add them again.`, "Remove")) return;
      try { await (waiting ? api(`${base()}/uninvite`, { id }) : api(`${base()}/remove`, { user: Number(id) })); toast(`${who.name || who.email} is off the team.`); go({ page: "offering", c, t }); } catch (e) { toast(e.message); }
    };
    // Someone who hasn't joined: their name until they do, and their invitation.
    const nmEl = $("#tm-name");
    if (nmEl) nmEl.onchange = async () => {
      const v = nmEl.value.trim();
      try { await api(`${base()}/invitee`, { id, name: v }); who.name = v; renderPath([...steps, { label: v || who.email }]); const h = document.querySelector(".tm-head h2"); if (h) h.textContent = v || who.email; } catch (e) { toast(e.message); }
    };
    const sendEl = $("#tm-send");
    if (sendEl) sendEl.onclick = async () => {
      sendEl.disabled = true;
      try {
        const r = (await api(`${base()}/send`, { id })).sent[0] || {};
        if (r.emailed) toast(`Invitation emailed to ${who.email}. They join once they accept it.`);
        else if (r.link) { try { await navigator.clipboard.writeText(r.link); toast("The server can't send email: their link is copied. Send it to them (only them: it works for whoever has it)."); } catch (_) { window.prompt("The server can't send email. Send them this link (only them):", r.link); } }
        load();
      } catch (e) { toast(e.message); sendEl.disabled = false; }
    };
    const lv = $("#tm-leave");
    if (lv) lv.onclick = async () => {
      if (!await confirmBox("Leave this team?", `You won't see ${esc(c)}/${esc(t)} any more, unless someone adds you again.`, "Leave")) return;
      try { await api(`${base()}/remove`, { user: Number(id) }); left(); } catch (e) { toast(e.message); }
    };
    // Office hours' Where: a place (picked on the map, or typed) and a room.
    document.querySelectorAll(".tm-times [data-plc-i]").forEach(h => {
      const x = times[+h.dataset.plcI]; if (!x) return;
      placeField(h, { ...placeOf(x), disabled: !canChange, onChange: v => { const y = st.data.people[id].times[+h.dataset.plcI]; if (v.place) y.place = v.place; else delete y.place; y.room = v.room; y.where = v.where; changed(); } });
    });
    // Add a Section: a menu of the sections they don't run yet; each of theirs has a bin to take it off.
    let runsQ = Promise.resolve(), cur = run.map(g => g.id);
    const queue = v => { cur = v; runsQ = runsQ.then(() => saveRuns(v)); };
    const wireRuns = () => document.querySelectorAll("#tm-runs-box [data-unrun]").forEach(b => { b.onclick = e => { e.stopPropagation(); queue(cur.filter(x => x !== b.dataset.unrun)); }; });
    wireRuns();
    const addBtn = $("#tm-runs");
    if (addBtn) addBtn.onclick = e => {
      e.stopPropagation();
      const old = document.querySelector(".tm-run-menu"); if (old) { old.remove(); return; }
      const left = sortSections(G).filter(g => !cur.includes(g.id));
      const menu = document.createElement("div"); menu.className = "tm-run-menu"; menu.setAttribute("role", "menu");
      menu.innerHTML = left.map(g => `<button type="button" role="menuitem" data-run="${esc(g.id)}"><span class="kit-row-ic">${SECTION_ICON[sectionKind(g)]}</span><span><b>${esc(sectionLabel(g))}</b><small>${esc(SECTION_NAME[sectionKind(g)])}</small></span></button>`).join("") || `<p>They run every section.</p>`;
      addBtn.parentElement.appendChild(menu);
      menu.querySelectorAll("[data-run]").forEach(x => { x.onclick = () => { menu.remove(); queue([...cur, x.dataset.run]); }; });
      setTimeout(() => document.addEventListener("click", function off(ev) { if (!menu.contains(ev.target)) { menu.remove(); document.removeEventListener("click", off); } }), 0);
    };
    async function saveRuns(v) {
        if (!$("#tm-runs-pick")) return;
        status("Saving…");
        try {
          const { data } = await changeGroups(Store, repo, c, t, d => { d.groups.forEach(g => { const on = v.includes(g.id), was = runnersOf(g); g.people = on ? [...new Set([...was, id])] : was.filter(p => p !== id); }); }, "Sections: who runs them");
          st.groups = data.groups; status("");
          const mine = sortSections(data.groups).filter(g => runsSection(g, id));
          const box2 = $("#tm-runs-box"); if (box2) box2.innerHTML = teamMemberPage.runsHTML(mine);
          const n2 = $("#tm-runs-n"); if (n2) n2.textContent = runsN(mine.length);
          wireRuns();
          document.querySelectorAll(".tm-page [data-group]").forEach(b => { b.onclick = () => go({ page: "groups", c, t, g: b.dataset.group }); });
        } catch (e) { status("Not saved", true); toast(`Couldn't save who runs the sections. ${e.message}`); }
    }
    if (!canChange) return;
    const P = () => (st.data.people[id] = st.data.people[id] || {});
    const bind = (sel, k) => { const el = $(sel); el.oninput = el.onchange = () => { const v = el.value.trim(); if (v) P()[k] = v; else delete P()[k]; changed(); }; };
    bind("#tm-email", "email"); bind("#tm-office", "office");
    $("#tm-show").onchange = e => { if (e.target.checked) delete P().show; else P().show = false; changed(); };
    const box = $(".tm-times");
    box.oninput = box.onchange = e => {
      const row = e.target.closest(".tm-oh-row[data-i]"); if (!row || !e.target.dataset.k) return;
      const x = P().times[+row.dataset.i], k = e.target.dataset.k;
      if ((k === "start" || k === "end") && e.type === "change") { const v = parseTime(e.target.value); if (v == null) { e.target.classList.add("bad"); toast("Type a time like 14:00 or 2 pm."); return; } e.target.classList.remove("bad"); e.target.value = v; x[k] = v; changed(); return; }
      if (k === "start" || k === "end") return;
      x[k] = k === "day" ? Number(e.target.value) : e.target.value.trim();
      if (k === "kind" && e.type === "change") { row.querySelector('[data-k="section"]').placeholder = SECTION_HINT[x.kind] || ""; }
      changed();
    };
    box.querySelectorAll("[data-del]").forEach(b => { b.onclick = () => { P().times.splice(+b.dataset.del, 1); changed(); draw(who, true); }; });
    $(".tm-page").querySelectorAll("[data-add]").forEach(b => { b.onclick = () => {
      const list = (P().times = P().times || []), last = list[list.length - 1];
      list.push({ id: uid(), kind: b.dataset.add, section: "", day: last ? last.day : 1, start: "", end: "", where: b.dataset.add === "office" ? P().office || "" : last ? last.where : "" });
      changed(); draw(who, true);
      const rows = document.querySelectorAll(".tm-oh-row[data-i]"); const s = rows[rows.length - 1] && rows[rows.length - 1].querySelector('[data-k="section"]'); if (s) s.focus();
    }; });
  }

  load();
}
