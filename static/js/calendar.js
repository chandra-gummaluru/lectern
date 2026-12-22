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

import { pickMany } from "./pick.js";
import { CAL_ADD } from "./calsub.js";
import { SECTION_NAME, SECTION_ICON, sectionKind } from "./groups.js";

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
const CLOCK = SV('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>');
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
  return out.filter(x => mins(x.start) != null && inCourse(cal, x.date));
}
// The course's first and last day (calendar.json's start and end; else its Activities' first and last week):
// nothing is on the calendar before or after.
export const inCourse = (cal, d) => !cal || ((!cal.start || d >= cal.start) && (!cal.end || d <= cal.end));
export function courseDates(cal, weeks) {
  const W = (weeks || []).filter(w => w && !w.isBreak && /^\d{4}-\d{2}-\d{2}$/.test(w.start || "")).map(w => [w.start, /^\d{4}-\d{2}-\d{2}$/.test(w.end || "") ? w.end : w.start]);
  return { start: (cal && cal.start) || (W.length ? W.map(x => x[0]).sort()[0] : ""), end: (cal && cal.end) || (W.length ? W.map(x => x[1]).sort().pop() : "") };
}
const shortDay = d => dateOf(d).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", year: "numeric" });
export const courseRunsText = r => r.start && r.end ? `The course runs from ${shortDay(r.start)} to ${shortDay(r.end)}.` : "";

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
.cw-f input:focus,.cw-f select:focus,.cw-f textarea:focus{outline:none;border-color:#f7c548;box-shadow:0 0 0 3px rgb(247 197 72/.14)}
.cw-f textarea{height:84px;padding:8px 10px;resize:vertical;line-height:1.5}
.cw-f .kit-seg{justify-self:start}
.cw-f p.cw-note,.cw-note{margin:0;font-size:13.5px;line-height:1.5;color:var(--cw-ink2)} .cw-note[hidden],.cw-sec[hidden]{display:none}
.cw-tick{display:flex !important;gap:10px;align-items:flex-start;cursor:pointer;font-weight:400 !important}
.cw-tick input{margin:2px 0 0;width:16px;height:16px;flex:none;accent-color:#1f2329} .cw-tick b{display:block;font-size:14px;font-weight:600} .cw-tick small{display:block;font-size:12.5px;color:var(--cw-ink3);margin-top:1px}
.cw-annf{display:grid;gap:10px;padding-left:26px} .cw-annf[hidden]{display:none}
.cw-acts{display:flex;align-items:center;gap:8px;margin-top:18px;padding-top:14px;border-top:1px solid var(--cw-line)} .cw-acts .grow{flex:1} .cw-acts .cw-del{color:#b42318} .cw-every{font-size:13px}
.cw-b.sel{box-shadow:0 0 0 2px #1f2329 !important}
.cw-split{display:flex;align-items:stretch} .cw-calpane{flex:1;min-width:0}
.cw-side{width:360px;flex:none;border-left:1px solid #d4d5d8;background:#fff;display:flex;flex-direction:column;--cw-line:#e6e5e1;--cw-ink:#1f2329;--cw-ink2:#4a4f57;--cw-ink3:#7a7f87;font:14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--cw-ink)}
.cw-sh{display:flex;gap:12px;align-items:flex-start;padding:16px 16px 14px;border-bottom:1px solid var(--cw-line)}
.cw-shic{width:34px;height:34px;border-radius:9px;background:#fbf0d2;border:1px solid #e8cf7c;color:#7d5c00;display:grid;place-items:center;flex:none} .cw-shic svg{width:17px;height:17px}
.cw-sh > div{flex:1;min-width:0} .cw-sh p{margin:0;font:700 10.5px/1.3 system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:var(--cw-ink3)}
.cw-sh h3{margin:1px 0 0;font:500 22px/1.15 "EB Garamond",Georgia,serif} .cw-sh small{display:block;margin-top:2px;font-size:12.5px;color:var(--cw-ink3)}
.cw-x{width:28px;height:28px;border-radius:7px;border:1px solid #d4d5d8;background:#fff;display:grid;place-items:center;color:var(--cw-ink2);cursor:pointer;flex:none;padding:0} .cw-x svg{width:13px;height:13px}
.cw-sb{padding:14px 16px;display:grid;gap:10px;align-content:start}
.cw-opt{border:1px solid #d4d5d8;border-radius:9px;overflow:hidden} .cw-opt.on{border-color:#1f2329;box-shadow:0 0 0 1px #1f2329}
.cw-oh{display:flex;gap:10px;align-items:center;width:100%;padding:10px 12px;border:0;background:#fff;text-align:left;cursor:pointer;font:inherit;color:inherit}
.cw-oh b{display:block;font-size:13.5px;font-weight:600} .cw-oh small{display:block;font-size:12px;color:var(--cw-ink3)}
.cw-radio{width:16px;height:16px;border-radius:50%;border:1.5px solid #d4d5d8;box-sizing:border-box;flex:none} .cw-opt.on .cw-radio{border:5px solid #1f2329}
.cw-ob{display:none;padding:0 12px 12px 38px;gap:8px} .cw-opt.on .cw-ob{display:grid}
.cw-days{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.cw-days button{height:34px;border-radius:8px;border:1px solid #d4d5d8;background:#fff;font:600 12.5px system-ui,sans-serif;color:var(--cw-ink2);cursor:pointer;padding:0}
.cw-days button[aria-pressed=true]{background:#1f2329;border-color:#1f2329;color:#fff}
.cw-days button:disabled,.cw-nav button:disabled{opacity:.35;cursor:default}
.cw-term{display:flex;flex-wrap:wrap;align-items:center;gap:8px 10px;padding:12px 16px;border-bottom:1px solid var(--cw-line,#e6e5e1)}
.cw-term-l{font:600 14px system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--cw-ink,#1f2329);margin-right:4px}
.cw-term-to{color:var(--cw-ink3,#7a7f87);font-size:13.5px}
.cw-term small{flex-basis:100%;color:var(--cw-ink3,#7a7f87);font-size:12.5px}
.cw-term-f .lxw-btn{min-width:180px}
.cw-three{display:grid;grid-template-columns:1fr 1fr 1.25fr;gap:8px}
.cw-ic{position:relative;display:block;min-width:0} .cw-ic svg{position:absolute;left:9px;top:11px;width:14px;height:14px;color:var(--cw-ink3);pointer-events:none}
.cw-ic input,.cw-input{width:100%;min-width:0;height:36px;box-sizing:border-box;border:1px solid #d4d5d8;border-radius:8px;padding:0 8px 0 28px;font:14px system-ui,sans-serif;background:#fff;color:var(--cw-ink)}
.cw-input{padding:0 10px} .cw-ic input:focus,.cw-input:focus{outline:none;border-color:#f7c548;box-shadow:0 0 0 3px rgb(247 197 72/.14)}
.cw-ic input[type=time]::-webkit-calendar-picker-indicator{display:none}
.cw-cap{margin:6px 0 0;font:700 10.5px/1.3 system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;color:var(--cw-ink3)} .cw-sb > .cw-cap:first-child{margin-top:0}
.cw-kinds{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.cw-kinds button{display:grid;place-items:center;gap:3px;height:52px;border-radius:8px;border:1px solid #d4d5d8;background:#fff;color:var(--cw-ink2);font:600 11.5px system-ui,sans-serif;cursor:pointer;padding:0}
.cw-kinds button svg{width:16px;height:16px} .cw-kinds button[aria-pressed=true]{border-color:#1f2329;box-shadow:0 0 0 1px #1f2329;color:var(--cw-ink)}
.cw-side .cw-tick{margin-top:4px}
.cw-sf{margin-top:auto;display:flex;align-items:center;gap:8px;padding:12px 16px;border-top:1px solid var(--cw-line);background:#fcfbf9} .cw-sf .grow{flex:1} .cw-sf .cw-del{color:#b42318}
.cw-sf .lt-btn svg{width:14px;height:14px}
@media (max-width:900px){.cw-split{flex-direction:column}.cw-side{width:auto;border-left:0;border-top:1px solid #d4d5d8}}
@media (max-width:700px){.cw-in{padding-left:46px}}`;
  document.head.appendChild(s);
}
// The week: Monday to Friday (and the weekend, if anything's on), from the first hour anything starts to the last it ends.
export function weekHTML(evs, { monday, today = "", clickable = false, selected = null, empty = "Nothing on the calendar this week." } = {}) {
  style();
  const days = evs.some(e => e.date >= addDays(monday, 5)) ? 7 : 5;
  if (!evs.length) return `<div class="cw"><div class="cw-none">${escH(empty)}</div></div>`;
  let lo = Math.min(...evs.map(e => mins(e.start))), hi = Math.max(...evs.map(e => mins(e.end) ?? mins(e.start) + 60));
  const T0 = Math.min(9, Math.floor(lo / 60)), T1 = Math.max(17, Math.ceil(hi / 60)), PX = 46;
  const y = m => (m - T0 * 60) / 60 * PX;
  const hrs = Array.from({ length: T1 - T0 + 1 }, (_, k) => `<div class="cw-hr" style="top:${k * PX}px"><span>${T0 + k}:00</span></div>`).join("");
  const TAG = { cancel: "Cancelled this week", moved: "Moved this week", new: "", ghost: "" };
  const cols = Array.from({ length: days }, (_, k) => { const d = addDays(monday, k);
    return `<div class="cw-col${d === today ? " today" : ""}" style="height:${(T1 - T0) * PX}px">${evs.map((e, i) => [e, i]).filter(([e]) => e.date === d).map(([e, i]) => {
      const a = mins(e.start), b = mins(e.end) ?? a + 60, h = Math.max(24, y(b) - y(a) - 4), cls = ["cw-b", e.state || (e.mine ? "mine" : ""), selected && selected(e) ? "sel" : ""].filter(Boolean).join(" ");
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
    const [G, T, N, f, W] = await Promise.all([ctx.groups().catch(() => []), ctx.team().catch(() => ({})), ctx.names().catch(() => []), Store.readFile(repo, path).catch(() => null), (ctx.weeks ? ctx.weeks() : Promise.resolve([])).catch(() => [])]);
    st.weeks = W || [];
    const names = Object.fromEntries((N || []).map(p => [String(p.id), p.name]));
    st.groups = G || [];
    const team = Object.entries((T && T.people) || {}).map(([pid, p]) => ({ pid, name: names[pid] || "", office: p.office || "", times: p.times || [] })).filter(p => p.name);
    st.base = weekly(st.groups, team, { names, mineG: g => (g.people || []).map(String).includes(String(me)), mineP: p => String(p.pid) === String(me) });
    if (f) { try { st.cal = JSON.parse(f.text); } catch (_) {} st.sha = f.sha; }
    st.cal.changes = st.cal.changes || []; st.cal.events = st.cal.events || [];
    // Open at this week, or the course's first or last week when today is before or after it.
    const R = courseRange(), td = isoOf(new Date());
    st.monday = mondayOf(R.start && td < R.start ? R.start : R.end && td > R.end ? R.end : td);
  }
  const courseRange = () => courseDates(st.cal, st.weeks);
  const inR = d => { const R = courseRange(); return (!R.start || d >= R.start) && (!R.end || d <= R.end); };
  const homeWeek = () => { const R = courseRange(), td = isoOf(new Date()); return mondayOf(R.start && td < R.start ? R.start : R.end && td > R.end ? R.end : td); };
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
  const label = e => `${e.kind === "office" ? `${CAL_WORD.office}${e.who ? ` (${e.who})` : ""}` : e.title}`;
  const weekDays = () => [0, 1, 2, 3, 4].map(k => addDays(st.monday, k));
  // The calendar as it'll be: what's saved, with the panel's change (st.draft) in place of any for the same meeting.
  function preview() {
    const cal = { ...courseRange(), changes: [...st.cal.changes], events: [...st.cal.events] }, d = st.draft;
    if (d && d.change) { cal.changes = cal.changes.filter(x => !(x.ref === d.change.ref && x.date === d.change.date)); if (d.change.kind) cal.changes.push(d.change); }
    if (d && d.event) { cal.events = cal.events.filter(x => x.id !== d.event.id); if (d.event.date && mins(d.event.start) != null) cal.events.push(d.event); }
    return weekEvents(st.base, cal, st.monday);
  }
  const isSel = e => { const S = st.sel; if (!S) return false;
    if (S.type === "event") return e.state === "new" && e.event && e.event.id === S.id;
    return e.ref === S.ref && (e.change ? e.change.date === S.date : e.date === S.date) && e.state !== "ghost"; };
  function draw() {
    const end = addDays(st.monday, 4);
    const range = `${dateOf(st.monday).toLocaleDateString("en-CA", { month: "short", day: "numeric" })} – ${dateOf(end).toLocaleDateString("en-CA", dateOf(end).getMonth() === dateOf(st.monday).getMonth() ? { day: "numeric" } : { month: "short", day: "numeric" })}`;
    const ch = st.cal.changes.filter(x => (x.date >= st.monday && x.date <= addDays(st.monday, 6)) || (x.to && x.to.date >= st.monday && x.to.date <= addDays(st.monday, 6)));
    const ev = st.cal.events.filter(x => x.date >= st.monday && x.date <= addDays(st.monday, 6));
    const baseOf = ref => st.base.find(b => b.ref === ref);
    const rows = [...ch.map(x => { const b = baseOf(x.ref); if (!b) return "";
        const txt = x.kind === "cancel" ? `<b>${esc(label(b))}</b> on ${esc(dayName(x.date))} at ${esc(b.start)} cancelled`
          : `<b>${esc(label(b))}</b> moved from ${esc(dayName(x.date))} ${esc(b.start)} to <b>${esc(dayName(x.to.date))} ${esc(x.to.start)}</b>`;
        return `<div class="cw-ch">${x.kind === "cancel" ? XS : CAL}<span>${txt}</span>${x.announced ? '<span class="cw-pill">Announced</span>' : edit && ctx.announce ? `<button type="button" class="lt-btn sc-sm" data-ann-ch="${esc(x.id)}">${MEGA}Announce It</button>` : ""}</div>`; }),
      ...ev.map(x => `<div class="cw-ch">${PLUS}<span><b>${esc(x.title || "Event")}</b> added, ${esc(dayName(x.date))} ${esc(x.start)}${x.end ? ` to ${esc(x.end)}` : ""}${whereOf(x) ? `, ${esc(whereOf(x))}` : ""}</span>${x.announced ? '<span class="cw-pill">Announced</span>' : edit && ctx.announce ? `<button type="button" class="lt-btn sc-sm" data-ann-ev="${esc(x.id)}">${MEGA}Announce It</button>` : ""}</div>`)].filter(Boolean);
    const CR = courseRange(), first = CR.start ? mondayOf(CR.start) : "", last = CR.end ? mondayOf(CR.end) : "";
    const runs = edit ? `<div class="cw-term"><span class="cw-term-l">Course Dates</span><span class="cw-term-f" id="cw-start-f"></span><span class="cw-term-to">to</span><span class="cw-term-f" id="cw-end-f"></span><small>Nothing goes on the calendar before or after.</small></div>`
      : CR.start && CR.end ? `<div class="cw-term"><small>${esc(courseRunsText(CR))}</small></div>` : "";
    box.innerHTML = `<div class="kit-list cw-list"><div class="kit-count"><span class="cw-nav"><button type="button" data-wk="-7" aria-label="Last week"${first && st.monday <= first ? " disabled" : ""}>${BACK}</button><b>${esc(range)}</b><button type="button" data-wk="7" aria-label="Next week"${last && st.monday >= last ? " disabled" : ""}>${FWD}</button></span>
      <div class="kit-tools">${st.monday !== homeWeek() ? `<button type="button" class="lt-btn" data-wk="0">This Week</button>` : ""}${ctx.subscribe ? `<button type="button" class="lt-btn" data-cw-sub>${CAL_ADD}Add to My Calendar</button>` : ""}${edit ? `<button type="button" class="lt-btn add" data-cw-add>${PLUS}Add an Event</button>` : ""}</div></div>
      ${runs}<div class="cw-split${st.sel ? " open" : ""}"><div class="cw-calpane"></div>${st.sel ? `<aside class="cw-side" aria-label="Change it"></aside>` : ""}</div>
      ${rows.length ? `<div class="cw-changes"><p>Changes this week · ${rows.length}</p>${rows.join("")}</div>` : ""}</div>`;
    box.querySelectorAll("[data-wk]").forEach(b => { b.onclick = () => { st.monday = +b.dataset.wk ? addDays(st.monday, +b.dataset.wk) : homeWeek(); st.sel = null; st.draft = null; draw(); }; });
    const add = box.querySelector("[data-cw-add]"); if (add) add.onclick = () => openNew();
    const sub = box.querySelector("[data-cw-sub]"); if (sub) sub.onclick = () => ctx.subscribe();   // your own calendar link (calsub.js)
    if (edit && ctx.whenField) {
      // The course's first and last day: saved in calendar.json (until then, its Activities' first and last week).
      const setDate = k => async ({ date }) => {
        const o = { ...courseRange(), [k]: date };
        if (o.start && o.end && o.end < o.start) { toast("The course ends before it starts."); return draw(); }
        try { await change(d => { if (date) d[k] = date; else delete d[k]; }, "Calendar"); }
        catch (e) { toast(e.message); }
        if (!inR(st.monday) && !inR(addDays(st.monday, 4))) st.monday = homeWeek();
        st.sel = null; st.draft = null; draw();
      };
      ctx.whenField(box.querySelector("#cw-start-f"), { date: CR.start, withTime: false, id: "cw-start", label: "The course's first day", empty: "First day", max: CR.end || "", onChange: setDate("start") });
      ctx.whenField(box.querySelector("#cw-end-f"), { date: CR.end, withTime: false, id: "cw-end", label: "The course's last day", empty: "Last day", min: CR.start || "", onChange: setDate("end") });
    }
    box.querySelectorAll("[data-ann-ch]").forEach(b => { b.onclick = () => { const x = st.cal.changes.find(y => y.id === b.dataset.annCh), bb = x && baseOf(x.ref); if (bb) announceDialog(bb, x); }; });
    box.querySelectorAll("[data-ann-ev]").forEach(b => { b.onclick = () => { const x = st.cal.events.find(y => y.id === b.dataset.annEv); if (x) announceDialog(null, null, x); }; });
    drawCal();
    if (st.sel) side();
  }
  // The week (again, on each change in the panel: it shows what saving would do).
  function drawCal() {
    const pane = box.querySelector(".cw-calpane"); if (!pane) return;
    const E = preview();
    const CR = courseRange(), outside = !weekDays().some(inR);
    pane.innerHTML = weekHTML(E, { monday: st.monday, today: isoOf(new Date()), clickable: edit, selected: isSel, empty: outside ? `No classes this week. ${courseRunsText(CR)}` : st.base.length ? "Nothing on the calendar this week." : "No times yet: add them to the sections (below), and when the team is available to chat (on each person's page)." });
    pane.querySelectorAll("[data-cw]").forEach(b => { b.onclick = () => { const e = E[+b.dataset.cw]; if (e.state === "new") openEvent(e.event); else if (e.state !== "new") openMeeting(e); }; });
  }
  const close = () => { st.sel = null; st.draft = null; draw(); };
  function openMeeting(e) {
    const date0 = e.change ? e.change.date : e.date;
    st.sel = { type: "meeting", ref: e.ref, date: date0 }; st.draft = null; draw();
  }
  function openEvent(x) { st.sel = { type: "event", id: x.id }; st.draft = null; draw(); }
  function openNew() {
    const td = isoOf(new Date()), d = weekDays().includes(td) ? td : st.monday;
    st.sel = { type: "event", id: null }; st.draft = null; draw();
  }
  // What an announcement about a change says (and who it's for: a section's students, or everyone).
  // What an announcement about a change says, the same way each time (and who it's for: a section's students,
  // or everyone). Title: "Changed – <name>: <day> / <time> / <place>" ("Cancelled – …"; a one-off: "New – …"); message: what it was, and what it is now.
  function words(b, ch, ev) {
    const at = x => [dayName(x.date), x.start, whereOf(x)].filter(Boolean).join(" / ");
    const was = x => `${dayName(x.date)} at ${x.start}${whereOf(x) ? ` in ${whereOf(x)}` : ""}`;
    if (ev) { const name = ev.title || "An extra session";
      return { title: `New – ${name}: ${at(ev)}`, body: `${name} is on ${dayName(ev.date)} at ${ev.start}${ev.end ? ` to ${ev.end}` : ""}${whereOf(ev) ? ` in ${whereOf(ev)}` : ""}.`, groups: ev.groups || [] }; }
    const name = b.kind === "office" ? `${CAL_WORD.office}${b.who ? ` (${b.who.split(" ")[0]})` : ""}` : b.title;
    const groups = b.gid ? [b.gid] : [], usual = { date: ch.date, start: b.start, where: b.where, room: b.room };
    if (ch.kind === "cancel") return { title: `Cancelled – ${name}: ${at(usual)}`, body: `${name} on ${was(usual)} is cancelled this week. It's back as usual next week.`, groups };
    const t2 = { ...ch.to, date: ch.to.date || ch.date };
    return { title: `Changed – ${name}: ${at(t2)}`, body: `${name}, which was on ${was(usual)}, is now on ${was(t2)}. It's back as usual next week.`, groups };
  }
  // Announce it: a tick box. The words are written from the change (words, above): no fields to fill in.
  // The panel, the calendar box's right side: one meeting this week (Move it / Cancel it), or an event (one-off).
  // (No tick box for staff: they edit the calendar but don't post announcements, ctx.announce null.)
  const tick = (on, was, to) => !ctx.announce ? "" : `<label class="cw-tick"><input type="checkbox" id="cw-ann"${on ? " checked" : ""}><span><b>Announce it</b><small>${was ? "Announced already: tick it to announce this change again." : `Posted on the course page and emailed to ${to}.`}</small></span></label>`;
  const daysRow = (sel) => `<div class="cw-days" role="group" aria-label="Day">${weekDays().map(d => `<button type="button" data-day="${d}" aria-pressed="${d === sel}"${inR(d) ? "" : ' disabled title="Outside the course dates"'}>${dateOf(d).toLocaleDateString("en-CA", { weekday: "short" })}</button>`).join("")}</div>`;
  const hm = v => { const k = mins(String(v || "").replace(/\s/g, "")); return k == null ? "" : `${String(Math.floor(k / 60)).padStart(2, "0")}:${String(k % 60).padStart(2, "0")}`; };
  const timeRow3 = x => `<div class="cw-three"><label class="cw-ic">${CLOCK}<input type="text" inputmode="numeric" id="cw-s" value="${esc(x.start || "")}" placeholder="13:00" aria-label="Starts"></label><label class="cw-ic">${CLOCK}<input type="text" inputmode="numeric" id="cw-e" value="${esc(x.end || "")}" placeholder="14:00" aria-label="Ends"></label><label class="cw-ic">${PIN}<input type="text" id="cw-w" value="${esc(x.where || "")}" placeholder="Where" aria-label="Where"></label></div>`;
  const sideHead = (ic, kick, title, meta) => `<div class="cw-sh"><span class="cw-shic">${ic}</span><div><p>${esc(kick)}</p><h3>${esc(title)}</h3>${meta ? `<small>${esc(meta)}</small>` : ""}</div><button type="button" class="cw-x" data-close aria-label="Close">${XS}</button></div>`;
  const forWho = w => (w.groups && w.groups.length ? `${w.groups.map(id => (st.groups.find(g => g.id === id) || {}).name).filter(Boolean).join(", ") || "its section"}'s students` : "everyone in the course");
  function side() {
    const el = box.querySelector(".cw-side"); if (!el) return;
    const S = st.sel;
    if (S.type === "meeting") return sideMeeting(el, S);
    return sideEvent(el, S);
  }
  function sideMeeting(el, S) {
    const b = st.base.find(y => y.ref === S.ref); if (!b) return close();
    const date0 = S.date, cur = st.cal.changes.find(x => x.ref === b.ref && x.date === date0), was = cur && cur.announced;
    const usual = { date: date0, start: b.start, end: b.end, where: whereOf(b) };
    const same = st.base.filter(y => (b.gid ? y.gid === b.gid : y.pid === b.pid) && y.start === b.start && y.end === b.end && y.kind === b.kind).map(y => y.day).sort();
    const every = `Every ${same.map(d => ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][d]).join(" and ")}, ${b.start}${b.end ? ` to ${b.end}` : ""}${whereOf(b) ? ` · ${whereOf(b)}` : ""}`;
    let state = cur ? (cur.kind === "move" ? "move" : "cancel") : "";
    let to = cur && cur.to ? { ...cur.to, where: whereOf(cur.to) } : { ...usual };
    const name = b.kind === "office" ? `${CAL_WORD.office}${b.who ? ` · ${b.who}` : ""}` : `${CAL_WORD[b.kind] || "Section"} · ${b.title}`;
    el.innerHTML = `${sideHead(CAL_IC[b.kind] || CAL, name, dayName(date0), every)}
      <div class="cw-sb">
        <div class="cw-opt" data-opt="move"><button type="button" class="cw-oh" data-pick="move"><span class="cw-radio"></span><span><b>Move it</b><small>Another day, time or room</small></span></button>
          <div class="cw-ob">${daysRow(to.date)}${timeRow3(to)}</div></div>
        <div class="cw-opt" data-opt="cancel"><button type="button" class="cw-oh" data-pick="cancel"><span class="cw-radio"></span><span><b>Cancel it</b><small>No ${esc(b.kind === "office" ? "time to chat" : b.title)} this ${esc(weekdayOf(date0))}</small></span></button></div>
        <div id="cw-annw"></div><p class="lt-err" id="cw-err"></p>
      </div>
      <div class="cw-sf">${cur ? `<button type="button" class="lt-btn" data-back>${BACK}Put It Back</button>` : ""}<span class="grow"></span><button type="button" class="lt-btn" id="cw-go" disabled>Save</button></div>`;
    const words2 = () => state === "cancel" ? words(b, { kind: "cancel", date: date0 }) : words(b, { kind: "move", date: date0, to: { date: to.date, start: to.start, end: to.end, where: to.where, room: "" } });
    const paint = () => {
      el.querySelectorAll("[data-opt]").forEach(o => o.classList.toggle("on", o.dataset.opt === state));
      el.querySelectorAll("[data-day]").forEach(x => x.setAttribute("aria-pressed", String(x.dataset.day === to.date)));
      const w = el.querySelector("#cw-annw"), cb = w.querySelector("#cw-ann");
      w.innerHTML = state ? tick(cb ? cb.checked : !was, was, forWho(words2())) : "";
      sync();
      const moved = state === "move" && to.date && to.start;
      st.draft = state === "cancel" ? { change: { id: "draft", ref: b.ref, date: date0, kind: "cancel" } }
        : moved ? { change: { id: "draft", ref: b.ref, date: date0, kind: "move", to: { date: to.date, start: to.start, end: to.end, where: to.where, room: "" } } } : null;
      drawCal();
    };
    const sync = () => { const cb = el.querySelector("#cw-ann"), go = el.querySelector("#cw-go"), ann = cb && cb.checked;
      go.disabled = !state; go.innerHTML = state === "cancel" ? `${ann ? MEGA : XS}Cancel${ann ? " and Announce" : " It"}` : state === "move" ? `${ann ? MEGA : CAL}Move${ann ? " and Announce" : " It"}` : "Save"; };
    el.querySelectorAll("[data-pick]").forEach(x => { x.onclick = () => { state = x.dataset.pick; paint(); }; });
    el.querySelectorAll("[data-day]").forEach(x => { x.onclick = () => { to.date = x.dataset.day; state = "move"; paint(); }; });
    const rd = () => { to.start = hm(el.querySelector("#cw-s").value); to.end = hm(el.querySelector("#cw-e").value); to.where = el.querySelector("#cw-w").value.trim(); state = "move"; paint(); };
    el.querySelectorAll("#cw-s, #cw-e, #cw-w").forEach(x => { x.onchange = rd; });
    el.addEventListener("change", ev => { if (ev.target.id === "cw-ann") sync(); });
    el.querySelector("[data-close]").onclick = close;
    const back = el.querySelector("[data-back]");
    if (back) back.onclick = async () => { back.disabled = true;
      try { await change(d => { d.changes = d.changes.filter(x => !(x.ref === b.ref && x.date === date0)); }, "Calendar"); toast("Put back, as every week."); close(); } catch (x) { back.disabled = false; toast(x.message); } };
    el.querySelector("#cw-go").onclick = async () => {
      const err = el.querySelector("#cw-err"); err.textContent = "";
      if (state === "move") {
        if (!to.date || !to.start) { err.textContent = "Give it a day and a start time."; return; }
        if (!inR(to.date)) { err.textContent = "That's outside the course dates."; return; }
        if (to.end && mins(to.end) <= mins(to.start)) { err.textContent = "It ends before it starts."; return; }
        if (to.date === usual.date && to.start === usual.start && (to.end || "") === (usual.end || "") && (to.where || "") === (usual.where || "")) { err.textContent = "That's when and where it is every week. Pick another day, time or room."; return; }
      }
      const go = el.querySelector("#cw-go"); go.disabled = true;
      try {
        const id = (cur && cur.id) || uid(), cb = el.querySelector("#cw-ann");
        await change(d => { d.changes = d.changes.filter(x => !(x.ref === b.ref && x.date === date0));
          d.changes.push({ id, ref: b.ref, date: date0, kind: state, ...(state === "move" ? { to: { date: to.date, start: to.start, end: to.end, where: to.where, room: "" } } : {}), ...(was ? { announced: was } : {}) }); }, "Calendar");
        const a = cb && cb.checked ? await ctx.announce(words2()) : null;
        if (a) await change(d => { const x = d.changes.find(y => y.id === id); if (x) x.announced = a; }, "Calendar");
        toast(`${state === "move" ? "Moved" : "Cancelled"} this week${a ? ", and announced" : ""}.`); close();
      } catch (x) { go.disabled = false; err.textContent = x.message; }
    };
    paint();
  }
  function sideEvent(el, S) {
    const x0 = S.id ? st.cal.events.find(y => y.id === S.id) : null; if (S.id && !x0) return close();
    const td = isoOf(new Date());
    const x = x0 ? { ...x0, where: whereOf(x0) } : { id: uid(), kind: "other", title: "", date: weekDays().includes(td) && inR(td) ? td : weekDays().find(inR) || st.monday, start: "", end: "", where: "", groups: [] };
    S.id = S.id || null; const id = x.id;
    const KINDS = [["lecture", "Lecture"], ["tutorial", "Tutorial"], ["lab", "Lab"], ["office", "Chat"], ["other", "Other"]];
    el.innerHTML = `${sideHead(x0 ? CAL_IC[x0.kind] || CAL : PLUS, x0 ? "Event" : "Add an Event", x0 ? x0.title || "Event" : "A one-off session", x0 ? `${dayName(x0.date)}, ${x0.start}${x0.end ? ` to ${x0.end}` : ""}` : "Every week: add it to a section.")}
      <div class="cw-sb">
        <p class="cw-cap">What</p><div class="cw-kinds" role="group" aria-label="Kind">${KINDS.map(([k, l]) => `<button type="button" data-k="${k}" aria-pressed="${x.kind === k}">${CAL_IC[k]}<span>${l}</span></button>`).join("")}</div>
        <input type="text" id="cw-tt" class="cw-input" value="${esc(x.title)}" placeholder="Its title, e.g. Test 2 review" aria-label="Title">
        <p class="cw-cap">When and where</p>${daysRow(x.date)}${timeRow3(x)}
        <p class="cw-cap">Who it's for</p><div id="cw-g"></div>
        <div id="cw-annw"></div><p class="lt-err" id="cw-err"></p>
      </div>
      <div class="cw-sf">${x0 ? `<button type="button" class="lt-btn cw-del" data-del>Remove It</button>` : ""}<span class="grow"></span><button type="button" class="lt-btn" id="cw-go">Add</button></div>`;
    const secs = st.groups.filter(g => g.id).sort((p, q) => String(p.name).localeCompare(String(q.name), undefined, { numeric: true }));
    const who = pickMany(el.querySelector("#cw-g"), { options: secs.map(g => ({ value: g.id, label: g.name || "Untitled section", kick: SECTION_NAME[sectionKind(g)], icon: SECTION_ICON[sectionKind(g)] })),
      value: x.groups || [], id: "cw-gp", label: "Who it's for", empty: "Everyone in the course", emptyHint: "Every student sees it", onChange: v => { x.groups = v; paint(); } });
    const read = () => { x.title = el.querySelector("#cw-tt").value.trim(); x.start = hm(el.querySelector("#cw-s").value); x.end = hm(el.querySelector("#cw-e").value); x.where = el.querySelector("#cw-w").value.trim(); x.groups = who.get(); };
    const ev = () => ({ id, kind: x.kind, title: x.title, date: x.date, start: x.start, end: x.end, where: x.where, room: "", groups: x.groups || [] });
    const paint = () => {
      el.querySelectorAll("[data-k]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.k === x.kind)));
      el.querySelectorAll("[data-day]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.day === x.date)));
      const w = el.querySelector("#cw-annw"), cb = w.querySelector("#cw-ann");
      w.innerHTML = tick(cb ? cb.checked : !x0, x0 && x0.announced, forWho(words(null, null, ev())));
      sync();
      st.draft = { event: { ...ev(), title: x.title || "New event" } }; drawCal();
    };
    const sync = () => { const cb = el.querySelector("#cw-ann"), ann = cb && cb.checked; el.querySelector("#cw-go").innerHTML = `${ann ? MEGA : x0 ? CAL : PLUS}${x0 ? "Save" : "Add"}${ann ? " and Announce" : ""}`; };
    el.querySelectorAll("[data-k]").forEach(b => { b.onclick = () => { x.kind = b.dataset.k; paint(); }; });
    el.querySelectorAll("[data-day]").forEach(b => { b.onclick = () => { x.date = b.dataset.day; paint(); }; });
    el.querySelectorAll("#cw-tt, #cw-s, #cw-e, #cw-w").forEach(i => { i.onchange = () => { read(); paint(); }; });
    el.addEventListener("change", e2 => { if (e2.target.id === "cw-ann") sync(); });
    el.querySelector("[data-close]").onclick = close;
    const del = el.querySelector("[data-del]");
    if (del) del.onclick = async () => { if (confirmBox && !await confirmBox("Remove this event?", `${esc(x0.title || "It")} on ${esc(dayName(x0.date))} comes off the calendar.`, "Remove It")) return;
      try { await change(d => { d.events = d.events.filter(z => z.id !== id); }, "Calendar"); toast("Removed."); close(); } catch (q) { toast(q.message); } };
    el.querySelector("#cw-go").onclick = async () => {
      read(); const err = el.querySelector("#cw-err"); err.textContent = "";
      if (!x.title) { err.textContent = "Give it a title."; return; }
      if (!x.date || !x.start) { err.textContent = "Give it a day and a start time."; return; }
      if (!inR(x.date)) { err.textContent = "That's outside the course dates."; return; }
      if (x.end && mins(x.end) <= mins(x.start)) { err.textContent = "It ends before it starts."; return; }
      const go = el.querySelector("#cw-go"); go.disabled = true;
      try {
        const cb = el.querySelector("#cw-ann"), y = ev();
        await change(d => { d.events = d.events.filter(z => z.id !== id); d.events.push({ ...y, ...(x0 && x0.announced ? { announced: x0.announced } : {}) }); }, "Calendar");
        const a = cb && cb.checked ? await ctx.announce(words(null, null, y)) : null;
        if (a) await change(d => { const z = d.events.find(q => q.id === id); if (z) z.announced = a; }, "Calendar");
        toast(`${x0 ? "Saved" : "Added to the calendar"}${a ? ", and announced" : ""}.`); close();
      } catch (q) { go.disabled = false; err.textContent = q.message; }
    };
    paint();
  }
  // Announce It (Changes This Week): straight away, in the change's own words (after a yes).
  async function announceDialog(b, ch, ev) {
    const w = words(b, ch, ev);
    if (confirmBox && !await confirmBox("Announce it?", `“${esc(w.title)}” is posted on the course page and emailed to ${forWho(w)}.`, "Announce It")) return;
    try {
      const a = await ctx.announce({ title: w.title, body: w.body, groups: w.groups });
      await change(d => { const x = ev ? d.events.find(y => y.id === ev.id) : d.changes.find(y => y.id === ch.id); if (x) x.announced = a; }, "Calendar");
      toast("Announced."); draw();
    } catch (x) { toast(x.message); }
  }
  load().then(draw, e => { box.innerHTML = `<p class="lt-note err">Couldn't read the calendar. ${esc(e.message)}</p>`; });
}
