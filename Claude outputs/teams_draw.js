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
      ...S.teams.filter(x => x.members.length && x.members.length < S.min).map(x => `${esc(x.name)} has fewer than ${S.min}.`)].filter(Boolean);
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
