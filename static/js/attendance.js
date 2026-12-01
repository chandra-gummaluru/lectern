/* Attendance: who was there for a test, a lab or another session, taken by the teaching team scanning students'
   ID cards with a phone's camera (server/attendance.py).

   It's taken per Session (the evaluation editor's Sessions, in grade-builder.html): each row has Take Attendance
   and, once anyone has scanned for it, "98 of 106 in · Ana 52 · Sam 46" (attendRows). Take Attendance starts
   your scanning for that row and opens the scanner page (mountAttendance): each card held up shows who it is (by
   its printed name and number, read with OCR), and Correct marks them present. Not Them (or Enter by Hand) finds the
   student by name or number. A student is marked present once, whoever scans them: the second time says who entered them.
   Leaving the page ends your scanning, with its count. */

const SVG = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ATTEND_ICON = SVG('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="m9 13 2 2 4-4.5"/>');
const SCAN = SVG('<path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/><path d="M7 12h10"/>');
const SEARCH = SVG('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>');
const TRASH = SVG('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>');
const PLUS = SVG('<path d="M12 5v14M5 12h14"/>');
const CHECK = SVG('<path d="m5 12.5 4.5 4.5L19 7"/>');
const ini = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
const hm = s => { const d = new Date(s * 1000); return isNaN(d) ? "" : d.toLocaleTimeString("en-CA", { hour: "2-digit", minute: "2-digit", hour12: false }); };

// ── Reading what's printed on the card (OCR: Tesseract, as WebAssembly in a worker, static/vendor/tesseract/):
// its name and student number, matched against the class list (server: identify) ──
const TS = "/static/vendor/tesseract/";
let ocrP = null;
function ocr() {
  return ocrP || (ocrP = new Promise((ok, no) => {
    const go = () => window.Tesseract.createWorker("eng", 1, { workerPath: `${TS}worker.min.js`, corePath: TS, langPath: TS.replace(/\/$/, ""), workerBlobURL: false, gzip: true })
      .then(w => w.setParameters({ tessedit_pageseg_mode: "11" }).then(() => ok(w))).catch(no);
    if (window.Tesseract) return go();
    const s = document.createElement("script"); s.src = `${TS}tesseract.min.js`; s.onload = go; s.onerror = () => { ocrP = null; no(new Error("The card reader couldn't load.")); };
    document.head.appendChild(s);
  }));
}
// The card, as framed (the guide on the camera): cropped, grey and sharpened a little, for OCR.
function cardFrame(v, cv) {
  const w = v.videoWidth, h = v.videoHeight; if (!w || !h) return null;
  // The guide is 84% of the view's width, at a card's shape, centred; the view shows the video "cover".
  const box = v.getBoundingClientRect(), k = Math.max(box.width / w, box.height / h);
  const vw = box.width / k, vh = box.height / k, gw = vw * 0.84, gh = gw / 1.586;
  const sx = (w - vw) / 2 + (vw - gw) / 2, sy = (h - vh) / 2 + (vh - Math.min(gh, vh * 0.94)) / 2;
  cv.width = 1200; cv.height = Math.round(1200 / 1.586);
  const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.filter = "grayscale(1) contrast(1.35)";
  cx.drawImage(v, sx, sy, gw, Math.min(gh, vh * 0.94), 0, 0, cv.width, cv.height);
  return cv;
}

// ── The attendance page (Lectern's #/…/attendance/<e>): a workspace, like the Exam Builder's. On the left, the
// evaluation, how many are present, its Sessions (each with present / students) and who's taking attendance for
// the chosen one; on the right, that Session's students, absent first, each Present (when, who) or Absent with
// Mark as Present. Scan Cards starts your scanning for it: the scanner (the camera, made for a phone) until Done
// Scanning (or leaving the page), which ends it, with its count. Kept up to date every few seconds. ──
const WHEN_FMT = new Intl.DateTimeFormat("en-CA", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
const whenOf = x => { if (!x.date) return ""; const d = new Date(`${x.date}T00:00`); return isNaN(d) ? x.date : `${WHEN_FMT.format(d)}${x.time ? ` · ${x.time}` : ""}`; };
const whereOf = x => [x.where, x.room && !(x.where || "").includes(x.room) ? x.room : ""].filter(Boolean).join(", ");
const PIN = SVG('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>');
const CAL = SVG('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>');
const PEOPLE = SVG('<circle cx="9" cy="8" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle cx="17" cy="9" r="2.3"/><path d="M15.5 14.2c3 0 5 1.8 5 4.8"/>');
const XS = SVG('<path d="M6 6l12 12M18 6 6 18"/>');
const DL = SVG('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>');
const KEYS = SVG('<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10h.01M11 10h.01M15 10h.01M7 14h10"/>');

export function mountAttendance(host, { esc, toast, api, confirmBox, owner, c, t, e, slot: slot0 = "", groups = () => Promise.resolve([]), onDone: done = () => {}, path = () => {} }) {
  const Q = `owner=${encodeURIComponent(owner)}&offering=${encodeURIComponent(`${c}/${t}`)}&e=${encodeURIComponent(e)}`;
  const B = x => ({ owner: owner || undefined, offering: `${c}/${t}`, e, ...x });
  let O = null, R = null, G = {}, S = null, timer = 0, cam = null, busy = false, sel = slot0 || "e", view = "all", q = "", recent = [];
  const $ = s => host.querySelector(s);
  const here = () => host.isConnected;
  ["input", "change", "keydown"].forEach(k => host.addEventListener(k, ev => ev.stopPropagation()));   // (its typing is its own, not the editor's)
  host.innerHTML = `<p class="ed-help">Reading attendance…</p>`;

  const load = () => Promise.all([api(`/api/attendance?${Q}`), api(`/api/attendance/roster?${Q}`)]).then(([o, r]) => { O = o; R = r; return o; });
  function poll() { clearTimeout(timer); timer = setTimeout(() => { if (!here()) return; load().then(() => { S ? drawScanCounts() : drawWork(); poll(); }, () => poll()); }, 5000); }
  const mine = () => O.sessions.find(s => s.mine && !s.stopped);

  // The Sessions, numbered as on the evaluation's page; who's in each, and its students.
  const sessions = () => R.sessions.map((x, i) => ({ ...x, n: i + 1,
    who: x.kind === "s" ? "Accommodations" : x.kind === "d" ? (x.groups.map(id => G[id] || id).join(", ") || "Some sections") : R.sessions.length > 1 ? "Everyone else" : "Everyone" }));
  const studentsOf = slot => R.students.filter(s => s.slot === slot);
  const present = list => list.filter(s => s.present).length;
  const name = s => [s.last, s.first].filter(Boolean).join(", ") || s.num;
  const bar = (a, b) => `<span class="at-bar2"><span style="width:${b ? Math.round(100 * a / b) : 0}%"></span></span>`;

  function workspace() {
    path(O.eval);
    const ev = R.eval, tt = `${esc(ev.name)}${ev.title && ev.title !== ev.name ? `<span class="of"> / ${esc(ev.title)}</span>` : ""}`;
    host.innerHTML = `<div class="at-ws">
      <aside class="at-side">
        <div class="at-side-h"><p class="gr-kind">${ATTEND_ICON}Attendance</p><h2>${tt}</h2><p class="at-side-m" id="at-side-m"></p>
          <p class="at-big"><b id="at-tot"></b> <span id="at-of"></span></p><div id="at-totbar"></div></div>
        <p class="at-side-k">Sessions</p><div id="at-sess"></div>
        <p class="at-side-k at-takers-k"><span>Taking attendance</span><span id="at-takers-of"></span></p><div id="at-takers"></div>
      </aside>
      <section class="at-main">
        <div class="at-main-h"><div><h2 id="at-sn"></h2><p class="at-main-m" id="at-sm"></p></div>
          <div class="at-main-acts"><button type="button" class="lt-btn" id="at-dl">${DL}Download List</button><button type="button" class="lt-btn at-scanbtn" id="at-go">${SCAN}Scan Cards</button></div></div>
        <div class="kit-list at-list"><div class="kit-count"><span id="at-cnt"></span><div class="kit-tools">
          <label class="kit-find">${SEARCH}<input type="search" id="at-find" placeholder="Find a student" aria-label="Find a student" value="${esc(q)}"></label>
          <div class="kit-seg" role="group" aria-label="Show" id="at-seg"></div></div></div>
          <div class="kit-rows" id="at-rows"></div></div>
        <p class="at-foot">Absent comes first. A student is marked present once, whoever scans them${R.canDelete ? "; the × beside someone taking attendance takes out their scanning" : ""}.</p>
      </section></div>`;
    $("#at-find").oninput = ev => { q = ev.target.value; drawRows(); };
    $("#at-go").onclick = ev => { const b = ev.currentTarget, s = sessions().find(x => x.slot === sel); b.disabled = true;
      api("/api/attendance/start", B({ slot: sel, note: s ? `Session ${s.n}` : "" })).then(() => load()).then(() => { S = mine(); S ? scanner() : drawWork(); }, x => { b.disabled = false; toast(x.message); }); };
    $("#at-dl").onclick = () => {
      const s = sessions().find(x => x.slot === sel), rows = [["Student number", "Last name", "First name", "Email", "Present", "When", "Entered by"]]
        .concat(studentsOf(sel).sort((a, b) => name(a).localeCompare(name(b))).map(x => [x.num, x.last, x.first, x.email, x.present ? "Yes" : "No", x.present ? new Date(x.present.at * 1000).toLocaleString("en-CA") : "", x.present ? x.present.by : ""]));
      const csv = rows.map(r => r.map(v => /[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v)).join(",")).join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" })); a.download = `${e}-session-${s ? s.n : 1}-attendance.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
    drawWork();
  }
  function drawWork() {
    if (!$("#at-sess")) return;
    const ss = sessions(); if (!ss.some(x => x.slot === sel)) sel = "e";
    const all = R.students.length, tot = present(R.students), cur = ss.find(x => x.slot === sel);
    $("#at-side-m").textContent = [whenOf(ss[0]) ? whenOf(ss[0]).split(" · ")[0] : "", `${ss.length} session${ss.length === 1 ? "" : "s"}`, `${all} student${all === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
    $("#at-tot").textContent = tot; $("#at-of").textContent = `of ${all} present`; $("#at-totbar").innerHTML = bar(tot, all);
    $("#at-sess").innerHTML = ss.map(x => { const L = studentsOf(x.slot), p = present(L);
      return `<button type="button" class="at-srow${x.slot === sel ? " on" : ""}" data-slot="${esc(x.slot)}" aria-pressed="${x.slot === sel}"><span class="at-srow-t"><span>Session ${x.n}</span><b>${p} / ${L.length}</b></span>
        <span class="at-srow-m">${esc([x.who, whereOf(x)].filter(Boolean).join(" · "))}</span>${bar(p, L.length)}</button>`; }).join("");
    $("#at-sess").querySelectorAll("[data-slot]").forEach(b => { b.onclick = () => { sel = b.dataset.slot; drawWork(); }; });
    // Who's taking attendance for it: each person's count (scanning now: a dot); an instructor's × takes theirs out.
    const by = new Map();
    O.sessions.filter(x => x.slot === sel).forEach(x => { const k = x.mine ? "me" : x.uid; const p = by.get(k) || { name: x.mine ? "You" : x.by, real: x.by, uid: x.uid, n: 0, live: false, last: 0 };
      p.n += x.count; p.live = p.live || !x.stopped; p.last = Math.max(p.last, x.stopped || 0); by.set(k, p); });
    if (!by.has("me")) by.set("me", { name: "You", n: 0, live: false, none: true });
    $("#at-takers-of").textContent = `Session ${cur.n}`;
    $("#at-takers").innerHTML = [...by.values()].map(p => `<div class="at-taker"><span class="kit-av team">${esc(p.real ? ini(p.real) : "You")}</span>
      <div class="at-taker-b"><b>${esc(p.name)}${p.live ? '<span class="at-live" title="Scanning now"></span>' : ""}</b><span>${p.none ? "Not scanning" : `${p.n} marked present${p.live ? " · scanning now" : p.last ? ` · done at ${hm(p.last)}` : ""}`}</span></div>
      ${R.canDelete && !p.none && p.uid != null ? `<button type="button" class="kit-ic" data-out="${p.uid}" title="Take out ${esc(p.name === "You" ? "your" : `${p.name}'s`)} scanning (who they marked present)" aria-label="Take out ${esc(p.name === "You" ? "your" : `${p.name}'s`)} scanning">${XS}</button>` : ""}</div>`).join("");
    $("#at-takers").querySelectorAll("[data-out]").forEach(b => { b.onclick = async () => {
      const p = [...by.values()].find(x => String(x.uid) === b.dataset.out); if (!p) return;
      if (confirmBox && !await confirmBox("Remove this scanning?", `${esc(p.name === "You" ? "Your" : `${p.name}'s`)} ${p.n} student${p.n === 1 ? "" : "s"} for this session will be marked absent.`, "Remove It")) return;
      api("/api/attendance/delete", B({ slot: sel, by: p.uid })).then(x => { toast(`Taken out: ${x.removed} student${x.removed === 1 ? "" : "s"}.`); return load(); }).then(drawWork, x => toast(x.message));
    }; });
    $("#at-sn").textContent = `Session ${cur.n}`;
    $("#at-sm").innerHTML = [whenOf(cur) && `<span>${CAL}${esc(whenOf(cur))}</span>`, whereOf(cur) && `<span>${PIN}${esc(whereOf(cur))}</span>`, `<span>${PEOPLE}${esc(cur.who)}</span>`].filter(Boolean).join("");
    const go = $("#at-go"); go.disabled = false;
    drawRows();
  }
  function drawRows() {
    const L = studentsOf(sel), p = present(L), words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    $("#at-cnt").textContent = `${L.length} student${L.length === 1 ? "" : "s"} in this session`;
    $("#at-seg").innerHTML = [["all", `All ${L.length}`], ["in", `Present ${p}`], ["out", `Absent ${L.length - p}`]].map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${view === v}">${l}</button>`).join("");
    $("#at-seg").querySelectorAll("[data-v]").forEach(b => { b.onclick = () => { view = b.dataset.v; drawRows(); }; });
    const shown = L.filter(s => view === "all" || (view === "in") === !!s.present)
      .filter(s => !words.length || words.every(w => `${s.num} ${s.first} ${s.last} ${s.email}`.toLowerCase().includes(w)))
      .sort((a, b) => (!!a.present - !!b.present) || name(a).localeCompare(name(b)));
    $("#at-rows").innerHTML = shown.map(s => { const a = s.present;
      const right = a ? `<span class="at-by">${esc([hm(a.at), a.by, a.how === "hand" ? "by hand" : ""].filter(Boolean).join(" · "))}</span><span class="kit-pill at-yes">${CHECK}Present</span>${R.canDelete ? `<button type="button" class="kit-ic" data-absent="${esc(s.num)}" title="Mark as absent" aria-label="Mark ${esc(name(s))} as absent">${XS}</button>` : ""}`
        : `<span class="kit-pill yes">Absent</span><button type="button" class="lt-btn sc-sm" data-present="${esc(s.num)}">${CHECK}Mark as Present</button>`;
      return `<div class="kit-row${a ? "" : " at-out"}"><span class="kit-av">${esc(ini(`${s.first} ${s.last}`))}</span><div class="kit-row-main"><div class="kit-row-t">${esc(name(s))}</div><div class="kit-row-m">${esc([s.num, s.email].filter(Boolean).join(" · "))}</div></div><div class="kit-row-r">${right}</div></div>`; }).join("")
      || `<div class="kit-empty">${L.length ? "No one matches." : "No students in this session."}</div>`;
    $("#at-rows").querySelectorAll("[data-present]").forEach(b => { b.onclick = () => { b.disabled = true;
      api("/api/attendance/mark", B({ slot: sel, student: b.dataset.present })).then(() => load(), x => { toast(x.message); return load(); }).then(drawWork); }; });
    $("#at-rows").querySelectorAll("[data-absent]").forEach(b => { b.onclick = () => { b.disabled = true;
      api("/api/attendance/absent", B({ student: b.dataset.absent })).then(() => load(), x => { toast(x.message); return load(); }).then(drawWork); }; });
  }

  // ── Scanning (made for a phone): this Session and its count; the camera, with who it read over it; who you've just
  // marked present; Enter by Hand and Done Scanning. ──
  function scanner() {
    path(O.eval);
    sel = S.slot || sel;
    const s = sessions().find(x => x.slot === sel) || { n: 1 };
    host.innerHTML = `<div class="at-scan2">
      <div class="at-sh"><div class="at-sh-t"><p class="gr-kind">${esc(R.eval.name)} · Attendance</p><h2>Session ${s.n}</h2></div><p class="at-sh-n"><b id="at-n"></b><span id="at-nof"></span></p></div>
      <div id="at-nbar"></div>
      <div class="at-cam" id="at-cam"><video id="at-video" playsinline muted disablepictureinpicture></video><div class="at-aim"></div><p class="at-cam-tip">Hold the card inside the frame</p><p class="at-cam-msg" id="at-cam-msg"></p><div id="at-res" class="at-res"></div></div>
      <div class="kit-list at-recent"><div class="kit-count"><span>Just marked present · <span id="at-mine">${S.count || 0}</span> by you</span><span id="at-left"></span></div><div class="kit-rows" id="at-rec"></div></div>
      <div class="at-sacts"><button type="button" class="lt-btn" id="at-hand">${KEYS}Enter by Hand</button><button type="button" class="lt-btn" id="at-done">Done Scanning</button></div></div>`;
    $("#at-hand").onclick = () => findStudent();
    $("#at-done").onclick = () => { stopping(true); };
    drawScanCounts(); drawRecent();
    startCam();
  }
  function drawScanCounts() {
    const L = studentsOf(sel), p = present(L), n = $("#at-n"); if (!n) return;
    n.textContent = p; $("#at-nof").textContent = ` / ${L.length} present`; $("#at-nbar").innerHTML = bar(p, L.length);
    $("#at-left").textContent = `${L.length - p} absent`;
  }
  function drawRecent() {
    const r = $("#at-rec"); if (!r) return;
    r.innerHTML = recent.slice(0, 4).map(x => `<div class="at-rrow"><span class="kit-av">${esc(ini(`${x.first} ${x.last}`))}</span><span class="at-rrow-n">${esc(name(x))}</span><span class="at-rrow-t">${esc(hm(x.at))}</span>${CHECK}</div>`).join("")
      || `<div class="kit-empty">No one yet: hold up a student card.</div>`;
  }
  // Taken out of the page for a moment (the page redrawing) is fine; gone for longer, the camera stops.
  let goneAt = 0;
  const away = () => { if (here()) { goneAt = 0; return false; } if (!goneAt) goneAt = Date.now(); return Date.now() - goneAt > 1500; };
  async function startCam() {
    const v = $("#at-video"), msg = $("#at-cam-msg");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      if (!S || !v.isConnected) { stream.getTracks().forEach(x => x.stop()); return; }
      cam = stream; v.srcObject = stream; await v.play(); msg.textContent = "";
      const tick = () => { if (!cam) return; if (away()) return stopCam(); if (here() && v.paused) v.play().catch(() => {}); setTimeout(tick, 250); };
      tick();
      const cv = document.createElement("canvas");
      let reading = false, lastWho = "", lastWhoAt = 0;
      ocr().then(w => {
        const look = async () => {
          if (!cam) return;
          if (!busy && !reading && here() && v.readyState >= 2) {
            reading = true;
            try {
              const f = cardFrame(v, cv);
              const text = f ? (await w.recognize(f)).data.text : "";
              if (!busy && cam && text.replace(/\W/g, "").length >= 6) {
                const d = await api("/api/attendance/identify", B({ text }));
                const s0 = d.students && d.students[0];
                if (s0 && !busy && !(s0.num === lastWho && Date.now() - lastWhoAt < 4000)) { lastWho = s0.num; lastWhoAt = Date.now(); recognised(d); }
              }
            } catch (_) { /* try again */ }
            reading = false;
          }
          setTimeout(look, 350);
        };
        look();
      }, () => {});
    } catch (x) {
      if (msg) msg.textContent = x && x.name === "NotAllowedError" ? "Lectern can't use the camera: allow it in your browser's settings, or enter students by hand." : `The camera didn't start${x && x.message ? ` (${x.message})` : ""}. You can enter students by hand.`;
      const cm = $("#at-cam"); if (cm) cm.classList.add("off");
    }
  }
  function stopCam() { if (cam) { cam.getTracks().forEach(x => x.stop()); cam = null; } }
  // Done Scanning, or leaving the page (anywhere: the path, Back), ends your scanning, with its count.
  function stopping(stay) {
    if (!S) return; const se = S; S = null; busy = false; stopCam(); recent = [];
    if (!stay) { clearTimeout(timer); host.innerHTML = ""; }
    api("/api/attendance/stop", B({ session: se.id })).then(d => { toast(`Stopped: ${d.count} student${d.count === 1 ? "" : "s"} marked present this session.`); }, x => toast(x.message))
      .finally(() => { window.dispatchEvent(new CustomEvent("lt-attendance", { detail: e })); if (stay && here()) load().then(() => { workspace(); poll(); }); });
  }
  { const off = () => { window.removeEventListener("hashchange", off); stopping(false); }; window.addEventListener("hashchange", off); }
  // Who it is (or what's wrong) covers the camera, until it's dealt with.
  const res = html => { const r = $("#at-res"); if (r) { r.innerHTML = html; const c2 = $("#at-cam"); if (c2) c2.scrollIntoView({ block: "nearest" }); } return r; };
  const resume = (after = 0) => setTimeout(() => { busy = false; const r = $("#at-res"); if (r && !r.querySelector("input")) r.innerHTML = ""; }, after);
  const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (_) { /* no */ } };
  const whoHTML = (s, kick) => `<p class="gr-kind">${esc(kick)}</p><h3>${esc(name(s))}</h3><p class="at-meta">${esc([s.num, s.email].filter(Boolean).join(" · "))}</p>`;
  function already(s, a) {
    buzz([80, 60, 80]);
    const r = res(`<div class="at-panel bad">${whoHTML(s, "Already present")}<p class="at-why">This student was already marked present${a && a.by ? ` by ${esc(a.by)}` : ""}${a && a.at ? ` at ${hm(a.at)}` : ""}.</p>
      <div class="at-pacts"><button type="button" class="lt-btn primary" data-next>Next</button></div></div>`);
    r.querySelector("[data-next]").onclick = () => resume();
  }
  // The card, read by its text: its best match; Correct marks them present.
  function recognised(d) {
    busy = true; buzz(40);
    const s = d.students[0];
    if (s.already) return already(s, s.already);
    const r = res(`<div class="at-panel ask">${whoHTML(s, "Is this them?")}
      <div class="at-pacts"><button type="button" class="lt-btn" data-no>Not Them</button><button type="button" class="lt-btn primary at-ok-btn" data-yes>${CHECK}Correct</button></div></div>`);
    r.querySelector("[data-yes]").onclick = () => markIn(s);
    r.querySelector("[data-no]").onclick = () => findStudent();
  }
  // By hand: a name or number, and the best match as you type; Correct (or Enter) marks them present.
  function findStudent() {
    busy = true;
    const r = res(`<div class="at-panel find"><p class="gr-kind">Enter by Hand</p>
      <label class="at-q">${SEARCH}<input type="search" id="at-q" placeholder="Last name, first name or number" autocomplete="off" autocapitalize="words"></label>
      <div class="at-best" id="at-best"></div>
      <div class="at-pacts"><button type="button" class="lt-btn" data-cancel>Cancel</button><button type="button" class="lt-btn primary at-ok-btn" data-yes disabled>${CHECK}Correct</button></div></div>`);
    const inp = r.querySelector("#at-q"), box = r.querySelector("#at-best"), yes = r.querySelector("[data-yes]");
    let best = null, n = 0;
    r.querySelector("[data-cancel]").onclick = () => { r.innerHTML = ""; resume(); };
    yes.onclick = () => { if (best) best.already ? already(best, best.already) : markIn(best, true); };
    inp.onkeydown = ev => { if (ev.key === "Enter" && !yes.disabled) { ev.preventDefault(); yes.click(); } };
    inp.oninput = () => {
      const qq = inp.value.trim(), k = ++n;
      if (qq.length < 2) { best = null; yes.disabled = true; box.innerHTML = ""; return; }
      api(`/api/attendance/search?${Q}&q=${encodeURIComponent(qq)}`).then(d => {
        if (k !== n) return;
        best = d.students[0] || null;
        const a = best && best.already; yes.disabled = !best || !!a;   // (already present: it says so, and there's nothing to do)
        box.innerHTML = best ? `<h3>${esc(name(best))}</h3><p class="at-meta">${esc([best.num, best.email].filter(Boolean).join(" · "))}</p>${a ? `<p class="at-why at-bad-t">Already marked present${a.by ? ` by ${esc(a.by)}` : ""}${a.at ? ` at ${hm(a.at)}` : ""}.</p>` : ""}`
          : `<p class="at-why">No one on the class list matches.</p>`;
      }, x => { best = null; yes.disabled = true; box.innerHTML = `<p class="at-why">${esc(x.message)}</p>`; });
    };
    setTimeout(() => inp.focus(), 0);
  }
  function markIn(s, hand = false) {
    res(`<div class="at-panel"><p class="at-why">Marking ${esc(s.first || name(s))} as present…</p></div>`);
    api("/api/attendance/mark", B({ session: S.id, student: s.num, hand: hand || undefined })).then(d => {
      buzz(120);
      S.count = d.count;
      const st = R.students.find(x => x.num === s.num); if (st) st.present = { by: "You", at: Date.now() / 1000, how: hand ? "hand" : "scan", slot: sel };
      recent.unshift({ ...s, at: Date.now() / 1000 });
      const m = $("#at-mine"); if (m) m.textContent = d.count; drawScanCounts(); drawRecent();
      res(`<div class="at-panel ok"><span class="at-ok">${CHECK}</span><div><h3>${esc(`${s.first} ${s.last}`)} is present.</h3></div></div>`);
      resume(1300);
    }, x => {
      if (x.code === "already") return api(`/api/attendance/search?${Q}&q=${encodeURIComponent(s.num)}`).then(d => already(s, (d.students.find(y => y.num === s.num) || {}).already), () => already(s, null));
      if (x.code === "stopped" || x.code === "no-session") { toast(x.message); S = null; stopCam(); load().then(workspace); return; }
      res(`<div class="at-panel bad"><p class="at-why">${esc(x.message)}</p><div class="at-pacts"><button type="button" class="lt-btn primary" data-next>Next</button></div></div>`).querySelector("[data-next]").onclick = () => resume();
    });
  }

  // The page: your scanning (still going: the scanner), or the workspace.
  Promise.all([load(), Promise.resolve(groups()).catch(() => [])]).then(([, gs]) => {
    (gs || []).forEach(x => { if (x && x.id) G[x.id] = x.name || x.id; });
    S = mine(); S ? scanner() : workspace(); poll();
  }, x => { host.innerHTML = `<p class="ed-help err">Couldn't read the attendance. ${esc(x.message)}</p>`; });
  host._stop = () => { stopCam(); clearTimeout(timer); };
  host._done = done;
  return host;
}

// ── An evaluation's Sessions rows (grade-builder's sessionsHTML): on each row ([data-at-slot], its key: e, or its
// dates or sittings row id), Take Attendance (or Continue, yours going) in its .ss-at, and its count (.ss-count, data-n: how many
// write it) as "106 students · 98 present · Ana 52 · Sam 46" (· 0 present before anyone has); an instructor's × takes one
// person's scanning (and who it put in) out. Scanning from before Sessions (no slot) counts in session 1.
// A removed session's scanning counts in session 1 too. Kept up to date every few seconds while the rows are on the page. ──
const LIVE = new Map();   // eval key → its last overview, and a timer
export function attendRows(root, { esc, toast, api, confirmBox, owner, c, t, e, onScan, onOpen }) {
  const rows = [...root.querySelectorAll("[data-at-slot]")]; if (!rows.length) return;
  const key = `${owner}/${c}/${t}/${e}`, Q = `owner=${encodeURIComponent(owner)}&offering=${encodeURIComponent(`${c}/${t}`)}&e=${encodeURIComponent(e)}`;
  const B = x => ({ owner: owner || undefined, offering: `${c}/${t}`, e, ...x });
  const st = LIVE.get(key) || { d: null, timer: 0 }; LIVE.set(key, st);
  const X = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>';
  { const all = root.querySelector("[data-at-all]"); if (all) all.onclick = () => (onOpen ? onOpen("e") : onScan()); }   // Take Attendance: the attendance page
  const draw = () => { const d = st.d; if (!d) return;
    const known = new Set(rows.map(r => r.dataset.atSlot));   // (a removed session's scanning: under session 1)
    d.sessions.forEach(x => { if (!known.has(x.slot)) x.slot = "e"; });
    rows.forEach(r => {
      if (!r.isConnected) return;
      const slot = r.dataset.atSlot, cnt = r.querySelector(".ss-count"), btn = r.querySelector(".ss-at");
      const mineHere = d.sessions.find(x => x.mine && !x.stopped && x.slot === slot);
      const by = new Map();
      d.sessions.filter(x => x.slot === slot).forEach(x => { const k = x.mine ? "me" : x.uid; const p = by.get(k) || { name: x.mine ? "You" : x.by, uid: x.uid, n: 0, live: false }; p.n += x.count; p.live = p.live || (!x.stopped && x.mine); by.set(k, p); });
      const tot = [...by.values()].reduce((n, p) => n + p.n, 0);
      if (cnt && false) {   // (who's present, and who scanned them, is on the attendance page: the row just says how many students)
        if (!cnt.dataset.base) cnt.dataset.base = cnt.innerHTML;
        cnt.innerHTML = `${cnt.dataset.base} · ${onOpen ? `<button type="button" class="link at-open" data-open title="Who's present, and who's absent">${tot} present</button>` : `<b>${tot} present</b>`}` + (by.size ? `${[...by.values()].map(p => ` · ${esc(p.name)} ${p.n}${p.live ? ", scanning now" : d.canDelete ? `<button type="button" class="ss-at-x" data-at-by="${p.uid}" title="Take out ${esc(p.name === "You" ? "your" : `${p.name}'s`)} scanning for this session" aria-label="Take out ${esc(p.name === "You" ? "your" : `${p.name}'s`)} scanning">${X}</button>` : ""}`).join("")}` : "");   // "N students · K present", then who scanned how many
        { const o = cnt.querySelector("[data-open]"); if (o) o.onclick = () => onOpen(slot); }
        cnt.querySelectorAll("[data-at-by]").forEach(b => { b.onclick = async () => {
          const p = [...by.values()].find(x => String(x.uid) === b.dataset.atBy); if (!p) return;
          if (confirmBox && !await confirmBox("Remove this scanning?", `${esc(p.name === "You" ? "Your" : `${p.name}'s`)} ${p.n} student${p.n === 1 ? "" : "s"} for this session will be marked absent.`, "Remove It")) return;
          api("/api/attendance/delete", B({ slot, by: p.uid })).then(x => { toast(`Taken out: ${x.removed} student${x.removed === 1 ? "" : "s"}.`); refresh(); }, x => toast(x.message));
        }; });
      }
      if (btn) {
        const was = btn.dataset.mode, now = mineHere ? "go" : "take";
        if (was !== now) {
          btn.dataset.mode = now;
          btn.innerHTML = `<button type="button" class="lt-btn sc-sm ss-atb${mineHere ? " on" : ""}">${ATTEND_ICON}${mineHere ? "Continue" : "Take Attendance"}</button>`;
        }
        btn.firstElementChild.onclick = ev => { const b = ev.currentTarget;
          if (mineHere) return onScan();
          b.disabled = true;
          api("/api/attendance/start", B({ slot, note: r.dataset.atLabel || "" })).then(() => onScan(), x => { b.disabled = false; toast(x.message); });
        };
      }
    });
  };
  const refresh = () => api(`/api/attendance?${Q}`).then(d => { st.d = d; draw(); }, () => {});
  const tick = () => { clearTimeout(st.timer); st.timer = setTimeout(() => { if (!rows.some(r => r.isConnected)) return; refresh().then(tick); }, 5000); };
  st.refresh = refresh;
  if (!st.heard) { st.heard = true; window.addEventListener("lt-attendance", ev => { if (ev.detail === e && st.refresh) st.refresh(); }); }   // your scanning stopped
  draw(); refresh().then(tick);
}
