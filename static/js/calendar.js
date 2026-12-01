/* The calendar: a week of the offering's meetings. Each section's weekly times (groups.json) and when the
   teaching team is available to chat (team.json's "office" times), with this week's changes (calendar.json):
   one week's meeting cancelled or moved, and one-off events. Lectern's offering page shows it with the
   changes made there (mountOfferingCalendar); the course page shows it read-only (weekHTML), the
   student's own sections in yellow.

   <course>/<term>/calendar.json, in the offering's private files:
     { "format": "lectern-calendar/1",
       "changes": [ { "id", "ref": "g:<section id>:<time id>" | "p:<user id>:<time id>", "date": "2026-11-03",
                      "kind": "cancel" | "move", "to": { "date", "start", "end", "where", "room" }, "announced": "<announcement id>" } ],
       "events":  [ { "id", "kind": "lecture|tutorial|lab|office|other", "title", "date", "start", "end", "where", "room",
                      "groups": [section ids: only for their students; none: everyone], "announced" } ] }

   The course page gets these as about.calendar (server/hub.py, calendar_of). */

const SV = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const CAL_IC = {
  lecture: SV('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  tutorial: SV('<path d="M4 6h11v8H8l-4 3z"/><path d="M15 9h5v8l-3-2h-5v-1"/>'),
  lab: SV('<path d="M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L14 9V3"/><path d="M7.5 15h9"/>'),
  office: SV('<path d="M4 5h16v11H9l-5 4z"/>'),
  other: SV('<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
};
export const CAL_WORD = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab", office: "Available to chat", other: "Event" };
const CAL = CAL_IC.other;
const BACK = SV('<path d="m15 6-6 6 6 6"/>'), FWD = SV('<path d="m9 6 6 6-6 6"/>'), PLUS = SV('<path d="M12 5v14M5 12h14"/>');
const MEGA = SV('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>'), XS = SV('<path d="M6 6l12 12M18 6 6 18"/>'), USER = SV('<circle cx="12" cy="8" r="3.5"/><path d="M5 20c0-3.5 3-6 7-6s7 2.5 7 6"/>');
const PIN = SV('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2.2"/>');
const escH = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// ── Dates ──
export const isoOf = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const dateOf = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
export const addDays = (s, n) => { const d = dateOf(s); d.setDate(d.getDate() + n); return isoOf(d); };
export const mondayOf = s => { const d = dateOf(s) || new Date(); d.setDate(d.getDate() - (d.getDay() + 6) % 7); return isoOf(d); };
const dayName = (s, long) => (dateOf(s) || new Date()).toLocaleDateString("en-CA", { weekday: long ? "long" : "short", month: long ? "long" : "short", day: "numeric" });
const weekdayOf = s => (dateOf(s) || new Date()).toLocaleDateString("en-CA", { weekday: "long" });
const mins = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "")); return m ? +m[1] * 60 + +m[2] : null; };
const whereOf = x => [x.where, x.room && !String(x.where || "").includes(x.room) ? x.room : ""].filter(Boolean).join(", ");

// The weekly meetings, one list: { ref, kind, title, who, day (1 Monday … 7 Sunday), start, end, where, room, mine, gid, pid }.
// groups: [{ id, name, kind, items: [{ id, day, start, end, where, room }], who|people, mine }]; team: [{ pid, name, times: [{ id, kind, day, … }] }].
export function weekly(groups, team, { mineG = () => false, mineP = () => false, names = {} } = {}) {
  const out = [];
  (groups || []).forEach(g => (g.items || []).forEach(x => { if (!x || !x.day || mins(x.start) == null) return;
    const who = Array.isArray(g.who) ? g.who.join(", ") : (g.people || []).map(p => names[p]).filter(Boolean).join(", ");
    out.push({ ref: `g:${g.id}:${x.id}`, kind: ["lecture", "tutorial", "lab"].includes(g.kind) ? g.kind : "other", title: g.name || "Section", who, day: +x.day, start: x.start, end: x.end || "",
      where: x.where || "", room: x.room || "", mine: !!(g.mine || mineG(g)), gid: g.id }); }));
  (team || []).forEach(p => (p.times || []).forEach(x => { if (!x || x.kind !== "office" || !x.day || mins(x.start) == null) return;
    out.push({ ref: `p:${p.pid}:${x.id}`, kind: "office", title: CAL_WORD.office, who: p.name || "", day: +x.day, start: x.start, end: x.end || "",
      where: x.where || p.office || "", room: x.room || "", mine: !!(x.mine || mineP(p)), pid: p.pid }); }));
  return out;
}
// One week (from its Monday), with its changes: [{ ...meeting, date, state: "" | "cancel" | "moved" | "ghost" | "new", change }].
export function weekEvents(base, cal, monday) {
  const C = (cal && cal.changes) || [], E = (cal && cal.events) || [], end = addDays(monday, 6), inWeek = d => d >= monday && d <= end, out = [];
  base.forEach(b => {
    const date = addDays(monday, b.day - 1), ch = C.find(x => x.ref === b.ref && x.date === date);
    if (!ch) return out.push({ ...b, date, state: "" });
    if (ch.kind === "cancel") return out.push({ ...b, date, state: "cancel", change: ch });
    out.push({ ...b, date, state: "ghost", change: ch });
    if (ch.to && inWeek(ch.to.date)) out.push({ ...b, ...ch.to, date: ch.to.date, state: "moved", change: ch });
  });
  C.filter(x => x.kind === "move" && x.to && inWeek(x.to.date) && !inWeek(x.date)).forEach(ch => {   // moved here from another week
    const b = base.find(y => y.ref === ch.ref); if (b) out.push({ ...b, ...ch.to, date: ch.to.date, state: "moved", change: ch }); });
  E.filter(x => inWeek(x.date)).forEach(x => out.push({ ref: `e:${x.id}`, kind: x.kind || "other", title: x.title || CAL_WORD[x.kind] || "Event", who: "", date: x.date, start: x.start, end: x.end, where: x.where || "", room: x.room || "",
    mine: true, state: "new", event: x }));
  return out.filter(x => mins(x.start) != null);
}

// ── Drawing a week ──
let styled = false;
function style() {
  if (styled || typeof document === "undefined") return; styled = true;
  const s = document.createElement("style");
  s.textContent = `
.cw,.cw-f{--cw-line:#e6e5e1;--cw-ink:#1f2329;--cw-ink2:#4a4f57;--cw-ink3:#7a7f87;}
.cw{font:14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--cw-ink)}
.cw-in{padding:4px 16px 18px 58px;overflow-x:auto}
.cw-head,.cw-cols{display:grid;min-width:560px}
.cw-dh{text-align:center;font-size:12.5px;font-weight:600;color:var(--cw-ink2);padding:8px 0;display:flex;gap:6px;align-items:center;justify-content:center}
.cw-dh.today{color:var(--cw-ink);font-weight:700}
.cw-body{position:relative;min-width:560px}
.cw-hr{position:absolute;left:0;right:0;border-top:1px solid var(--cw-line)}
.cw-hr span{position:absolute;left:-44px;top:-8px;width:36px;text-align:right;font-size:11.5px;color:var(--cw-ink3)}
.cw-col{position:relative;border-left:1px solid var(--cw-line)} .cw-col.today{background:#fffdf6}
.cw-b{position:absolute;left:4px;right:4px;border-radius:7px;border:1px solid #dcdbd6;background:#f3f2ee;padding:4px 7px;box-sizing:border-box;overflow:hidden;text-align:left;font:inherit;color:inherit;display:block;width:auto}
button.cw-b{cursor:pointer} button.cw-b:hover{box-shadow:0 0 0 2px rgba(31,35,41,.35)}
.cw-b.mine,.cw-b.moved,.cw-b.new{background:#fbf0d2;border-color:#e8cf7c}
.cw-b.moved,.cw-b.new{border-color:#d9b544}
.cw-b.cancel{background:#fff repeating-linear-gradient(135deg,transparent 0 6px,#f1f1ef 6px 8px);border-color:#d4d5d8}
.cw-b.ghost{background:transparent;border-style:dashed;border-color:#c9cace}
.cw-t{display:flex;align-items:center;gap:5px;font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#4a4f57}
.cw-b.mine .cw-t,.cw-b.moved .cw-t,.cw-b.new .cw-t{color:#7d5c00}
.cw-b.cancel .cw-t span{text-decoration:line-through;color:var(--cw-ink3)} .cw-b.ghost .cw-t,.cw-b.ghost .cw-s{color:#9a9da3}
.cw-t svg{width:12px;height:12px;flex:none;stroke-width:2.2} .cw-t span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cw-s{font-size:11.5px;color:var(--cw-ink2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cw-tag{font-size:10.5px;font-weight:600;color:#7d5c00;margin-top:1px} .cw-b.cancel .cw-tag{color:var(--cw-ink3)}
.cw-none{padding:22px;text-align:center;font-size:13.5px;color:var(--cw-ink3)}
.cw-changes{border-top:1px solid var(--cw-line);padding:12px 18px;display:grid;gap:8px;background:#fcfbf9}
.cw-changes > p{margin:0;font-size:10.5px;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--cw-ink3)}
.cw-ch{display:flex;align-items:center;gap:10px;font-size:13.5px} .cw-ch > svg{width:15px;height:15px;color:var(--cw-ink2);flex:none} .cw-ch > span:not(.cw-pill){flex:1;min-width:0}
.cw-pill{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:999px;background:#fbf0d2;border:1px solid #e8cf7c;color:#7d5c00;font-size:11.5px;font-weight:600;white-space:nowrap}
.cw-nav{display:inline-flex;align-items:center;gap:8px} .cw-nav b{font-size:13.5px;font-weight:600;min-width:150px;text-align:center}
.cw-nav button{width:32px;height:32px;border:1px solid #d4d5d8;border-radius:8px;background:#fff;display:grid;place-items:center;color:var(--cw-ink2);cursor:pointer;padding:0}
.cw-nav button svg{width:14px;height:14px}
.cw-key{display:inline-flex;gap:14px;align-items:center;font-size:12.5px;color:var(--cw-ink3)} .cw-key i{display:inline-block;width:11px;height:11px;border-radius:3px;margin-right:6px;vertical-align:-1px;background:#fbf0d2;border:1px solid #e8cf7c}
.cw-key i.x{background:#fff repeating-linear-gradient(135deg,#fff 0 3px,#dcdbd6 3px 4px);border-color:#d4d5d8}
.cw-f{display:grid;gap:0;width:100%}
.cw-hd{display:flex;gap:12px;align-items:flex-start;padding-bottom:14px;border-bottom:1px solid var(--cw-line)}
.cw-hd > svg{width:22px;height:22px;flex:none;margin-top:3px;color:var(--cw-ink2)}
.cw-f .cw-hd p.cw-k{margin:0;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--cw-ink3)}
.cw-f .cw-hd h2{margin:1px 0 0;font:500 26px/1.15 "EB Garamond",Georgia,serif}
.cw-f .cw-hd p.cw-m{margin:4px 0 0;font-size:13.5px;line-height:1.45;color:var(--cw-ink3)}
.cw-sec{display:grid;gap:10px;padding:18px 0 0}
.cw-f p.cw-sh{margin:0;font:700 11px/1.3 system-ui,sans-serif;letter-spacing:.08em;text-transform:uppercase;color:var(--cw-ink3)}
.cw-f .row{display:grid;gap:10px} .cw-f label{display:grid;gap:5px;font-size:13px;font-weight:600;min-width:0;color:var(--cw-ink)}
.cw-f input[type=text],.cw-f input[type=date],.cw-f input[type=time],.cw-f select,.cw-f textarea{width:100%;min-width:0;height:36px;box-sizing:border-box;border:1px solid #d4d5d8;border-radius:8px;padding:0 10px;font:14px system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:var(--cw-ink)}
.cw-f input:focus,.cw-f select:focus,.cw-f textarea:focus{outline:none;border-color:#c99a06;box-shadow:0 0 0 3px rgb(201 154 6/.14)}
.cw-f textarea{height:84px;padding:8px 10px;resize:vertical;line-height:1.5}
.cw-f .kit-seg{justify-self:start}
.cw-f p.cw-note,.cw-note{margin:0;font-size:13.5px;line-height:1.5;color:var(--cw-ink2)} .cw-note[hidden],.cw-sec[hidden]{display:none}
.cw-tick{display:flex !important;gap:10px;align-items:flex-start;cursor:pointer;font-weight:400 !important}
.cw-tick input{margin:2px 0 0;width:16px;height:16px;flex:none;accent-color:#1f2329} .cw-tick b{display:block;font-size:14px;font-weight:600} .cw-tick small{display:block;font-size:12.5px;color:var(--cw-ink3);margin-top:1px}
.cw-annf{display:grid;gap:10px;padding-left:26px} .cw-annf[hidden]{display:none}
.cw-acts{display:flex;align-items:center;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--cw-line)} .cw-acts .grow{flex:1} .cw-acts .cw-del{color:#b42318} .cw-every{font-size:13px}
@media (max-width:700px){.cw-in{padding-left:46px}}`;
  document.head.appendChild(s);
}
// The week: Monday to Friday (and the weekend, if anything's on), from the first hour anything starts to the last it ends.
export function weekHTML(evs, { monday, today = "", clickable = false, empty = "Nothing on the calendar this week." } = {}) {
  style();
  const days = evs.some(e => e.date >= addDays(monday, 5)) ? 7 : 5;
  if (!evs.length) return `<div class="cw"><div class="cw-none">${escH(empty)}</div></div>`;
  let lo = Math.min(...evs.map(e => mins(e.start))), hi = Math.max(...evs.map(e => mins(e.end) ?? mins(e.start) + 60));
  const T0 = Math.min(9, Math.floor(lo / 60)), T1 = Math.max(17, Math.ceil(hi / 60)), PX = 46;
  const y = m => (m - T0 * 60) / 60 * PX;
  const hrs = Array.from({ length: T1 - T0 + 1 }, (_, k) => `<div class="cw-hr" style="top:${k * PX}px"><span>${T0 + k}:00</span></div>`).join("");
  const TAG = { cancel: "Cancelled this week", moved: "Moved this week", new: "This week only", ghost: "" };
  const cols = Array.from({ length: days }, (_, k) => { const d = addDays(monday, k);
    return `<div class="cw-col${d === today ? " today" : ""}" style="height:${(T1 - T0) * PX}px">${evs.map((e, i) => [e, i]).filter(([e]) => e.date === d).map(([e, i]) => {
      const a = mins(e.start), b = mins(e.end) ?? a + 60, h = Math.max(24, y(b) - y(a) - 4), cls = ["cw-b", e.state || (e.mine ? "mine" : "")].filter(Boolean).join(" ");
      const tag = e.state === "ghost" ? (e.change && e.change.to ? `Moved to ${dayName(e.change.to.date).split(",")[0]} ${e.change.to.start}` : "") : TAG[e.state] || "";
      const inner = `<div class="cw-t">${CAL_IC[e.kind] || CAL}<span>${escH(e.title)}</span></div><div class="cw-s">${escH([e.who && e.kind === "office" ? e.who.split(" ")[0] : "", whereOf(e)].filter(Boolean).join(" · ") || `${e.start}${e.end ? `–${e.end}` : ""}`)}</div>${tag && h > 50 ? `<div class="cw-tag">${escH(tag)}</div>` : ""}`;
      const st = `top:${y(a) + 2}px;height:${h}px`, title = `${e.title}${e.who ? ` · ${e.who}` : ""} · ${dayName(e.date)} ${e.start}${e.end ? `–${e.end}` : ""}${whereOf(e) ? ` · ${whereOf(e)}` : ""}${tag ? ` · ${tag}` : ""}`;
      return clickable ? `<button type="button" class="${cls}" style="${st}" data-cw="${i}" title="${escH(title)}">${inner}</button>` : `<div class="${cls}" style="${st}" title="${escH(title)}">${inner}</div>`; }).join("")}</div>`; }).join("");
  const head = Array.from({ length: days }, (_, k) => { const d = addDays(monday, k); return `<div class="cw-dh${d === today ? " today" : ""}">${escH(dayName(d))}</div>`; }).join("");
  return `<div class="cw"><div class="cw-in"><div class="cw-head" style="grid-template-columns:repeat(${days},1fr)">${head}</div>
    <div class="cw-body"><div style="position:absolute;inset:0;pointer-events:none">${hrs}</div><div class="cw-cols" style="grid-template-columns:repeat(${days},1fr);position:relative">${cols}</div></div></div></div>`;
}

// ── The offering's calendar, in Lectern (its page): pick a week; click a meeting to cancel or move it that week
// (or put it back, announce it, or open where it's set every week); Add an Event for a one-off. ──
export function mountOfferingCalendar(box, ctx) {
  const { esc, toast, modal, confirmBox, Store, repo, c, t, edit, me } = ctx;
  const path = `${c}/${t}/calendar.json`, uid = () => Math.random().toString(36).slice(2, 10);
  const st = { monday: mondayOf(isoOf(new Date())), cal: { format: "lectern-calendar/1", changes: [], events: [] }, sha: null, base: [], groups: [] };
  style();
  box.innerHTML = `<p class="lt-part-text">Reading the calendar…</p>`;
  async function load() {
    const [G, T, N, f] = await Promise.all([ctx.groups().catch(() => []), ctx.team().catch(() => ({})), ctx.names().catch(() => []), Store.readFile(repo, path).catch(() => null)]);
    const names = Object.fromEntries((N || []).map(p => [String(p.id), p.name]));
    st.groups = G || [];
    const team = Object.entries((T && T.people) || {}).map(([pid, p]) => ({ pid, name: names[pid] || "", office: p.office || "", times: p.times || [] })).filter(p => p.name);
    st.base = weekly(st.groups, team, { names, mineG: g => (g.people || []).map(String).includes(String(me)), mineP: p => String(p.pid) === String(me) });
    if (f) { try { st.cal = JSON.parse(f.text); } catch (_) {} st.sha = f.sha; }
    st.cal.changes = st.cal.changes || []; st.cal.events = st.cal.events || [];
  }
  // Saving: read it as it is now, change it, write it back (once more if someone changed it meanwhile).
  async function change(fn, msg) {
    for (let k = 0; ; k++) {
      const f = await Store.readFile(repo, path).catch(() => null);
      let d = { format: "lectern-calendar/1", changes: [], events: [] }; if (f) { try { d = JSON.parse(f.text); } catch (_) {} }
      d.changes = d.changes || []; d.events = d.events || [];
      const r = fn(d);
      try { st.sha = await Store.writeText(repo, path, JSON.stringify(d, null, 1) + "\n", msg, f ? f.sha : null); st.cal = d; return r; }
      catch (e) { if (!e.conflict || k) throw e; }
    }
  }
  const evs = () => weekEvents(st.base, st.cal, st.monday);
  const label = e => `${e.kind === "office" ? `${CAL_WORD.office}${e.who ? ` (${e.who})` : ""}` : e.title}`;
  function draw() {
    const E = evs(), end = addDays(st.monday, 4);
    const range = `${dateOf(st.monday).toLocaleDateString("en-CA", { month: "short", day: "numeric" })} – ${dateOf(end).toLocaleDateString("en-CA", dateOf(end).getMonth() === dateOf(st.monday).getMonth() ? { day: "numeric" } : { month: "short", day: "numeric" })}`;
    const ch = st.cal.changes.filter(x => (x.date >= st.monday && x.date <= addDays(st.monday, 6)) || (x.to && x.to.date >= st.monday && x.to.date <= addDays(st.monday, 6)));
    const ev = st.cal.events.filter(x => x.date >= st.monday && x.date <= addDays(st.monday, 6));
    const baseOf = ref => st.base.find(b => b.ref === ref);
    const rows = [...ch.map(x => { const b = baseOf(x.ref); if (!b) return "";
        const txt = x.kind === "cancel" ? `<b>${esc(label(b))}</b> on ${esc(dayName(x.date))} at ${esc(b.start)} cancelled`
          : `<b>${esc(label(b))}</b> moved from ${esc(dayName(x.date))} ${esc(b.start)} to <b>${esc(dayName(x.to.date))} ${esc(x.to.start)}</b>`;
        return `<div class="cw-ch">${x.kind === "cancel" ? XS : CAL}<span>${txt}</span>${x.announced ? '<span class="cw-pill">Announced</span>' : edit ? `<button type="button" class="lt-btn sc-sm" data-ann-ch="${esc(x.id)}">${MEGA}Announce It</button>` : ""}</div>`; }),
      ...ev.map(x => `<div class="cw-ch">${PLUS}<span><b>${esc(x.title || "Event")}</b> added, ${esc(dayName(x.date))} ${esc(x.start)}${x.end ? ` to ${esc(x.end)}` : ""}${whereOf(x) ? `, ${esc(whereOf(x))}` : ""}</span>${x.announced ? '<span class="cw-pill">Announced</span>' : edit ? `<button type="button" class="lt-btn sc-sm" data-ann-ev="${esc(x.id)}">${MEGA}Announce It</button>` : ""}</div>`)].filter(Boolean);
    box.innerHTML = `<div class="kit-list cw-list" style="position:relative;overflow:visible"><div class="kit-count"><span class="cw-nav"><button type="button" data-wk="-7" aria-label="Last week">${BACK}</button><b>${esc(range)}</b><button type="button" data-wk="7" aria-label="Next week">${FWD}</button></span>
      <div class="kit-tools"><span class="cw-key"><span><i></i>Yours</span><span><i class="x"></i>Cancelled</span></span>${st.monday !== mondayOf(isoOf(new Date())) ? `<button type="button" class="lt-btn sc-sm" data-wk="0">This Week</button>` : ""}${edit ? `<button type="button" class="lt-btn add" data-cw-add>${PLUS}Add an Event</button>` : ""}</div></div>
      ${weekHTML(E, { monday: st.monday, today: isoOf(new Date()), clickable: edit, empty: st.base.length ? "Nothing on the calendar this week." : "No times yet: add them to the sections (below), and when the team is available to chat (on each person's page)." })}
      ${rows.length ? `<div class="cw-changes"><p>Changes this week · ${rows.length}</p>${rows.join("")}</div>` : ""}</div>`;
    box.querySelectorAll("[data-wk]").forEach(b => { b.onclick = () => { st.monday = +b.dataset.wk ? addDays(st.monday, +b.dataset.wk) : mondayOf(isoOf(new Date())); draw(); }; });
    const add = box.querySelector("[data-cw-add]"); if (add) add.onclick = () => eventDialog(null);
    box.querySelectorAll("[data-cw]").forEach(b => { b.onclick = ev => { ev.stopPropagation(); const e = E[+b.dataset.cw]; if (e.state === "new") eventDialog(e.event); else meetingDialog(e); }; });
    box.querySelectorAll("[data-ann-ch]").forEach(b => { b.onclick = () => { const x = st.cal.changes.find(y => y.id === b.dataset.annCh), bb = x && baseOf(x.ref); if (bb) announceDialog(bb, x); }; });
    box.querySelectorAll("[data-ann-ev]").forEach(b => { b.onclick = () => { const x = st.cal.events.find(y => y.id === b.dataset.annEv); if (x) announceDialog(null, null, x); }; });
  }
  // What an announcement about a change says (and who it's for: a section's students, or everyone).
  function words(b, ch, ev) {
    if (ev) { const when = `${dayName(ev.date, true)}, ${ev.start}${ev.end ? ` to ${ev.end}` : ""}`;
      return { title: `${ev.title || "An extra session"}: ${dayName(ev.date)}, ${ev.start}`, body: `${ev.title || "An extra session"} is on ${when}${whereOf(ev) ? `, in ${whereOf(ev)}` : ""}.`, groups: ev.groups || [] }; }
    const what = b.kind === "office" ? `${b.who ? `${b.who.split(" ")[0]}'s` : "The"} time to chat` : `${b.title} (${CAL_WORD[b.kind] || "Section"})`;
    const groups = b.gid ? [b.gid] : [];
    if (ch.kind === "cancel") return { title: b.kind === "office" ? `No time to chat on ${weekdayOf(ch.date)} this week` : `No ${b.title} on ${weekdayOf(ch.date)} this week`,
      body: `${what} on ${dayName(ch.date, true)} at ${b.start} is cancelled this week. Back to the usual time next week.`, groups };
    const t2 = ch.to;
    return { title: `${b.kind === "office" ? "Time to chat" : b.title} moves to ${weekdayOf(t2.date)} this week`,
      body: `This week only, ${b.kind === "office" ? what.charAt(0).toLowerCase() + what.slice(1) : what} is on ${dayName(t2.date, true)}, ${t2.start}${t2.end ? ` to ${t2.end}` : ""}${whereOf(t2) ? `, in ${whereOf(t2)}` : ""}, instead of ${weekdayOf(ch.date)} at ${b.start}. Back to the usual time next week.`, groups };
  }
  const annBox = (w, on = true, was = false) => `<label class="cw-tick"><input type="checkbox" id="cw-ann"${on ? " checked" : ""}><span><b>Make an announcement about it</b><small>${was ? "Announced already: tick it to announce the change again." : "Posted now on the course page, and emailed to the students it's for."}</small></span></label>
    <div class="cw-annf" id="cw-annf"${on ? "" : " hidden"}><label>Title<input type="text" id="cw-at" value="${esc(w.title)}"></label><label>Message<textarea id="cw-ab">${esc(w.body)}</textarea></label></div>`;
  const annWire = m => { const cb = m.querySelector("#cw-ann"); if (cb) cb.onchange = () => { m.querySelector("#cw-annf").hidden = !cb.checked; }; };
  async function announce(m, groups) {
    const cb = m.querySelector("#cw-ann"); if (!cb || !cb.checked) return null;
    const title = m.querySelector("#cw-at").value.trim(), body = m.querySelector("#cw-ab").value.trim(); if (!title) return null;
    return ctx.announce({ title, body, groups });
  }
  // A dialog's head, as an item's (docs/ui-patterns.md, Item Head): its kind's icon by the kicker, the serif title, a grey line.
  const head = (kick, title, sub, ic = CAL) => `<div class="cw-hd">${ic}<div><p class="cw-k">${esc(kick)}</p><h2>${title}</h2>${sub ? `<p class="cw-m">${esc(sub)}</p>` : ""}</div></div>`;
  const sec = (h, inner, attrs = "") => `<div class="cw-sec"${attrs}>${h ? `<p class="cw-sh">${esc(h)}</p>` : ""}${inner}</div>`;
  const timeRow = (x = {}) => `<div class="row" style="grid-template-columns:1.5fr 1fr 1fr"><label>Day<input type="date" id="cw-d" value="${esc(x.date || "")}"></label><label>Starts<input type="time" id="cw-s" value="${esc(x.start || "")}"></label><label>Ends<input type="time" id="cw-e" value="${esc(x.end || "")}"></label></div>
    <div class="row" style="grid-template-columns:2fr 1fr"><label>Where<input type="text" id="cw-w" value="${esc(x.where || "")}" placeholder="Building or address"></label><label>Room<input type="text" id="cw-r" value="${esc(x.room || "")}" placeholder="e.g. 1170"></label></div>`;
  const readTime = m => { const v = id => m.querySelector(id).value.trim(), norm = s => { const k = mins(s.replace(/\s/g, "")); return k == null ? "" : `${String(Math.floor(k / 60)).padStart(2, "0")}:${String(k % 60).padStart(2, "0")}`; };
    return { date: v("#cw-d"), start: norm(v("#cw-s")), end: norm(v("#cw-e")), where: v("#cw-w"), room: v("#cw-r") }; };
  // A meeting, this week: one panel. This Week: As Usual, Moved (its day, time and room this week) or Cancelled;
  // an announcement about it; and the way to where it's set every week.
  function meetingDialog(e) {
    const b = st.base.find(y => y.ref === e.ref) || e, date0 = e.change ? e.change.date : e.date;
    const usual = { date: date0, start: b.start, end: b.end, where: b.where, room: b.room };
    let state = e.state === "cancel" ? "cancel" : e.state === "moved" || e.state === "ghost" ? "move" : "usual";
    const cur = state === "move" ? { ...usual, ...e.change.to } : usual, was = e.change && e.change.announced;
    const every = e.kind === "office" ? `on ${e.who ? e.who.split(" ")[0] + "'s" : "their"} page` : `in Sections`;
    modal(`<form class="cw-f">${head(`${CAL_WORD[b.kind] || "Section"}${b.kind === "office" && b.who ? ` · ${b.who}` : ""}`, esc(b.kind === "office" ? CAL_WORD.office : b.title), `Every ${weekdayOf(date0)}, ${b.start}${b.end ? ` to ${b.end}` : ""}${whereOf(b) ? ` · ${whereOf(b)}` : ""}`, CAL_IC[b.kind] || CAL)}
      ${sec(`This Week · ${dayName(date0)}`, `<span class="kit-seg" role="group" aria-label="This week">${[["usual", "As Usual"], ["move", "Moved"], ["cancel", "Cancelled"]].map(([k, l]) => `<button type="button" data-st="${k}" aria-pressed="${state === k}">${l}</button>`).join("")}</span>
        <p class="cw-note" id="cw-unote">On as every week. Only ${esc(dayName(date0, true))} changes here.</p><p class="cw-note" id="cw-cnote">No ${esc(b.kind === "office" ? "time to chat" : b.title)} on ${esc(dayName(date0, true))}. It's back as usual the week after.</p>`)}
      ${sec("Moved To", timeRow(cur), ' id="cw-movef"')}
      ${sec("Announcement", '<div id="cw-annw" style="display:grid;gap:10px"></div>', ' id="cw-annsec"')}<p class="lt-err" id="cw-err"></p>
      <div class="cw-acts"><button type="button" class="lt-link cw-every" data-every>Change it for every week (${esc(every)})</button><span class="grow"></span><button type="button" class="lt-btn" data-no>Close</button><button type="submit" class="lt-btn primary" id="cw-go">Save</button></div></form>`, (m, close) => {
      const words2 = () => state === "cancel" ? words(b, { kind: "cancel", date: date0 }) : words(b, { kind: "move", date: date0, to: { ...readTime(m), date: readTime(m).date || date0 } });
      const paint = () => {
        m.querySelectorAll("[data-st]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.st === state)));
        m.querySelector("#cw-movef").hidden = state !== "move"; m.querySelector("#cw-cnote").hidden = state !== "cancel"; m.querySelector("#cw-unote").hidden = state !== "usual";
        m.querySelector("#cw-annsec").hidden = state === "usual";
        const box2 = m.querySelector("#cw-annw"), cb = box2.querySelector("#cw-ann");
        box2.innerHTML = state === "usual" ? "" : annBox(words2(), cb ? cb.checked : !was, !!was);
        annWire(m); sync();
      };
      const sync = () => { const cb = m.querySelector("#cw-ann"); m.querySelector("#cw-go").textContent = cb && cb.checked ? "Save and Announce" : "Save"; };
      m.querySelectorAll("[data-st]").forEach(x => { x.onclick = () => { state = x.dataset.st; paint(); }; });
      m.querySelectorAll("#cw-d, #cw-s, #cw-e, #cw-w, #cw-r").forEach(i => { i.onchange = paint; });
      m.addEventListener("change", ev => { if (ev.target.id === "cw-ann") sync(); });
      m.querySelector("[data-no]").onclick = close;
      m.querySelector("[data-every]").onclick = () => { close(); e.kind === "office" ? ctx.openPerson(e.pid) : ctx.openSections(); };
      paint();
      m.querySelector("form").onsubmit = async ev => { ev.preventDefault();
        let to = null;
        if (state === "move") {
          to = readTime(m); if (!to.date || !to.start) { m.querySelector("#cw-err").textContent = "Give it a day and a start time."; return; }
          if (["date", "start", "end", "where", "room"].every(k => (to[k] || "") === (usual[k] || ""))) state = "usual";   // moved to where it is anyway
        }
        const go = m.querySelector("#cw-go"); go.disabled = true;
        try {
          const id = (e.change && e.change.id) || uid();
          await change(d => { d.changes = d.changes.filter(x => !(x.ref === b.ref && x.date === date0));
            if (state === "move") d.changes.push({ id, ref: b.ref, date: date0, kind: "move", to, ...(was ? { announced: was } : {}) });
            if (state === "cancel") d.changes.push({ id, ref: b.ref, date: date0, kind: "cancel", ...(was ? { announced: was } : {}) }); }, "Calendar");
          const a = state === "usual" ? null : await announce(m, b.gid ? [b.gid] : []);
          if (a) await change(d => { const x = d.changes.find(y => y.id === id); if (x) x.announced = a; }, "Calendar");
          close(); toast(state === "usual" ? "As usual this week." : `${state === "move" ? "Moved" : "Cancelled"} this week${a ? ", and announced" : ""}.`); draw();
        } catch (x) { go.disabled = false; m.querySelector("#cw-err").textContent = x.message; }
      };
    });
  }
  function eventDialog(x0) {
    const x = x0 ? { ...x0 } : { kind: "other", title: "", date: addDays(st.monday, Math.min(4, Math.max(0, (new Date().getDay() + 6) % 7))), start: "", end: "", where: "", room: "", groups: [] };
    const kinds = ["lecture", "tutorial", "lab", "office", "other"];
    const secs = st.groups.filter(g => g.id);
    modal(`<form class="cw-f">${head(x0 ? "This Week Only" : "Add an Event", x0 ? esc(x0.title || "Event") : "A one-off on the calendar", x0 ? `${dayName(x0.date, true)}, ${x0.start}${x0.end ? ` to ${x0.end}` : ""}` : "A review, a make-up lecture, a visit. Something every week goes in a section instead.", CAL_IC[x.kind] || CAL)}
      ${sec("What", `<span class="kit-seg" role="group" aria-label="Kind" id="cw-k">${kinds.map(k => `<button type="button" data-k="${k}" aria-pressed="${x.kind === k}">${{ lecture: "Lecture", tutorial: "Tutorial", lab: "Lab", office: "Chat", other: "Other" }[k]}</button>`).join("")}</span>
        <label>Title<input type="text" id="cw-tt" value="${esc(x.title)}" placeholder="e.g. Test 2 review"></label>`)}
      ${sec("When and Where", timeRow(x))}
      ${sec("Who It's For", `<select id="cw-g" aria-label="Who it's for"><option value="">Everyone</option>${secs.map(g => `<option value="${esc(g.id)}"${(x.groups || [])[0] === g.id ? " selected" : ""}>${esc(g.name)}</option>`).join("")}</select>`)}
      ${sec("Announcement", '<div id="cw-annw" style="display:grid;gap:10px"></div>')}<p class="lt-err" id="cw-err"></p>
      <div class="cw-acts">${x0 ? `<button type="button" class="lt-btn cw-del" data-del>Remove It</button>` : ""}<span class="grow"></span><button type="button" class="lt-btn" data-no>${x0 ? "Close" : "Cancel"}</button><button type="submit" class="lt-btn primary" id="cw-go">${x0 ? "Save" : "Add It"}</button></div></form>`, (m, close) => {
      const read = () => ({ ...x, ...readTime(m), kind: (m.querySelector("#cw-k [aria-pressed=true]") || {}).dataset?.k || "other", title: m.querySelector("#cw-tt").value.trim(), groups: m.querySelector("#cw-g").value ? [m.querySelector("#cw-g").value] : [] });
      const drawAnn = () => { const box2 = m.querySelector("#cw-annw"); if (!box2) return; const was = box2.querySelector("#cw-ann"); box2.innerHTML = annBox(words(null, null, read()), was ? was.checked : !x0, !!(x0 && x0.announced)); annWire(m); sync(); };
      m.querySelectorAll("[data-k]").forEach(k => { k.onclick = () => { m.querySelectorAll("[data-k]").forEach(y => y.setAttribute("aria-pressed", String(y === k))); const ic = m.querySelector(".cw-hd > svg"); if (ic) ic.outerHTML = CAL_IC[k.dataset.k] || CAL; drawAnn(); }; });
      const sync = () => { const cb = m.querySelector("#cw-ann"), go = m.querySelector("#cw-go"); go.textContent = `${x0 ? "Save" : "Add It"}${cb && cb.checked ? " and Announce" : ""}`; };
      drawAnn(); m.querySelectorAll("input, select").forEach(i => { if (!i.closest("#cw-annw")) i.addEventListener("change", drawAnn); });
      m.addEventListener("change", ev => { if (ev.target.id === "cw-ann") sync(); });
      m.querySelector("[data-no]").onclick = close;
      const del = m.querySelector("[data-del]");
      if (del) del.onclick = async () => { close(); if (confirmBox && !await confirmBox("Remove this event?", `${esc(x0.title || "It")} on ${esc(dayName(x0.date))} comes off the calendar.`, "Remove It")) return;
        await change(d => { d.events = d.events.filter(z => z.id !== x0.id); }, "Calendar").then(() => { toast("Removed."); draw(); }, q => toast(q.message)); };
      m.querySelector("form").onsubmit = async ev => { ev.preventDefault();
        const y = read(); if (!y.title) { m.querySelector("#cw-err").textContent = "Give it a title."; return; }
        if (!y.date || !y.start) { m.querySelector("#cw-err").textContent = "Give it a day and a start time."; return; }
        const go = m.querySelector("#cw-go"); go.disabled = true;
        try {
          const id = x0 ? x0.id : uid();
          await change(d => { d.events = d.events.filter(z => z.id !== id); d.events.push({ ...y, id }); }, "Calendar");
          const a = await announce(m, y.groups);
          if (a) await change(d => { const z = d.events.find(q => q.id === id); if (z) z.announced = a; }, "Calendar");
          close(); st.monday = mondayOf(y.date); toast(`${x0 ? "Saved" : "Added to the calendar"}${a ? ", and announced" : ""}.`); draw();
        } catch (q) { go.disabled = false; m.querySelector("#cw-err").textContent = q.message; }
      };
    });
  }
  function announceDialog(b, ch, ev) {
    const w = words(b, ch, ev);
    modal(`<form class="cw-f">${head("Announce It", ev ? esc(ev.title || "Event") : esc(label(b)), "Posted now on the course page, and emailed to the students it's for.", MEGA)}
      ${sec("", `<label>Title<input type="text" id="cw-at" value="${esc(w.title)}"></label><label>Message<textarea id="cw-ab">${esc(w.body)}</textarea></label>`)}<p class="lt-err" id="cw-err"></p>
      <div class="cw-acts"><span class="grow"></span><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary" id="cw-go">Announce It</button></div></form>`, (m, close) => {
      m.querySelector("[data-no]").onclick = close;
      m.querySelector("form").onsubmit = async e2 => { e2.preventDefault(); const go = m.querySelector("#cw-go"); go.disabled = true;
        try {
          const a = await ctx.announce({ title: m.querySelector("#cw-at").value.trim(), body: m.querySelector("#cw-ab").value.trim(), groups: w.groups });
          await change(d => { const x = ev ? d.events.find(y => y.id === ev.id) : d.changes.find(y => y.id === ch.id); if (x) x.announced = a; }, "Calendar");
          close(); toast("Announced."); draw();
        } catch (x) { go.disabled = false; m.querySelector("#cw-err").textContent = x.message; }
      };
    });
  }
  load().then(draw, e => { box.innerHTML = `<p class="lt-note err">Couldn't read the calendar. ${esc(e.message)}</p>`; });
}
