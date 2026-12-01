/* The course page (/c/<handle>/<course>/<term>/): one simple page for students, like Lectern's own.

   One call to the hub's API (server/hub.py) brings back the course, who's looking, each part (and
   whether this viewer may open it) and the content of the parts they may open. The rest is drawing.
   The page opens on a home with the latest announcement, the weeks, and the evaluations; each one
   opens its own page, with a path back, as in Lectern:

     #                    home
     #announcements       every announcement, newest first
     #activities          the weeks
     #week/<i>            one week: its activities (with their files), what's due, its announcements
     #evaluations         every evaluation and its weight
     #evaluation/<id>     one evaluation (or group): when, its weight, files, accommodations
     #marks               My Marks: a signed-in student's released marks, and their grade so far if it's shown
     #about, #accommodations

   Older addresses still work (#lectures, #evaluations/<id>, #week). About and My accommodations are
   drawn by hub-view.js, which the Course Page Builder uses too. */
(() => {
"use strict";

const root = document.getElementById("hb");
const $ = id => document.getElementById(id);
let D = null;

const { esc, LOCK, markdown, currentWeek, today } = window.HubView;
const tab = id => (D.tabs || []).find(t => t.id === id);
const data = id => (D.data || {})[id] || null;
const open = id => { const t = tab(id); return !!(t && t.open); };
// For the teaching team: a part that visitors who aren't signed in don't see (it's marked with a lock).
const hidden = id => { const t = tab(id); return !!(t && D.viewer.staff && t.visibility === "signed-in"); };

// ── Small things ─────────────────────────────────────────────────────
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const CHEV = svg('<path d="m9 6 6 6-6 6"/>');
const PLUS = svg('<path d="M12 5v14M5 12h14"/>');
const KIND_ICON = {
  lecture: svg('<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>'),
  tutorial: svg('<path d="M4 5h11a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3v-3H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z"/><path d="M19 9h1a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-1v3l-3-3h-3"/>'),
  lab: svg('<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>'),
  other: svg('<circle cx="12" cy="12" r="3.5"/><circle cx="12" cy="12" r="8.5"/>'),
};
const EV_ICON = {
  assignment: svg('<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h4"/>'),
  test: svg('<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V3h6v1"/><path d="m9 13 2 2 4-4"/>'),
  exam: svg('<rect x="4.5" y="3" width="15" height="18" rx="2"/><path d="M8 7.5h8M8 11h8M8 14.5h5"/><path d="m14 18 1.5 1.5L19 16"/>'),
  project: svg('<path d="m12 3 8.5 4.5L12 12 3.5 7.5z"/><path d="m3.5 12 8.5 4.5 8.5-4.5M3.5 16.5 12 21l8.5-4.5"/>'),
  lab: KIND_ICON.lab, other: KIND_ICON.other,
  group: svg('<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>'),
};
const KIND_NAME = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab", other: "Other" };
const EV_NAME = { assignment: "Assignment", test: "Test", exam: "Exam", project: "Project", lab: "Lab", other: "Other" };
const kindOf = c => (KIND_NAME[c.kind] ? c.kind : (Object.keys(KIND_NAME).find(k => String(c.label || "").toLowerCase().startsWith(k)) || "lecture"));
const evType = e => (EV_NAME[e.type] ? e.type : "assignment");
const fmtW = n => String(Math.round(Number(n || 0) * 100) / 100);
const fromIso = s => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s || ""); return m ? new Date(+m[1], m[2] - 1, +m[3]) : null; };
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const addDays = (s, n) => { const d = fromIso(s); if (!d) return ""; d.setDate(d.getDate() + n); return iso(d); };
const mondayOf = s => { const d = fromIso(s); if (!d) return ""; d.setDate(d.getDate() - (d.getDay() + 6) % 7); return iso(d); };
const day = (s, year) => { const d = fromIso(s); return d ? d.toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric", ...(year ? { year: "numeric" } : {}) }) : ""; };
// An evaluation's when: "Due Fri, Oct 2 at 23:59", a test's "Wed, Oct 28 at 18:10".
// An assignment: released, then due; a test, a lab or another: its date.
const isDue = e => evType(e) === "assignment" || e.type === "project";
const evWhen1 = e => [isDue(e) && e.release ? `Released ${day(e.release)}${e.releaseTime ? ` at ${e.releaseTime}` : ""}` : "", e.date ? `${isDue(e) ? "Due " : ""}${day(e.date)}${e.time ? ` at ${e.time}` : ""}` : ""].filter(Boolean).join(" · ");
// (The teaching team also sees the dates some sections have of their own; a student gets their section's.)
const evWhen = e => { const own = evWhen1(e), D = (e.dates || []).filter(d => d.date); if (!D.length) return own;
  const G = ((data("about") || {}).groups) || [], gn = ids => ids.map(id => (G.find(x => x.id === id) || {}).name).filter(Boolean).join(", ") || "Some sections";
  return [own && `${own} (everyone else)`, ...D.map(d => `${gn(d.groups)}: ${day(d.date)}${d.time ? ` at ${d.time}` : ""}`)].filter(Boolean).join(" · "); };
// An activity's or announcement's stamp ("Oct 18, 2026, 15:42") → "Sun, Oct 18 at 15:42".
function stampText(t) {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t || ""); if (!m) return String(t || "");
  const d = new Date(`${m[1]} ${m[2]}, ${m[3]}`); if (isNaN(d)) return String(t || "");
  const tm = (/(\d{1,2}:\d\d)/.exec(t) || [])[1];
  return `${day(iso(d))}${tm ? ` at ${tm}` : ""}`;
}
const datesOf = c => (Array.isArray(c.dates) && c.dates.filter(Boolean).length ? c.dates.filter(Boolean) : c.date ? [c.date] : []);
function href(u) {
  u = String(u || "").trim(); if (!u) return "";
  if (/^(https?:|mailto:)/i.test(u)) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u) || u.startsWith("//")) return "";
  try { return new URL(u, D.pages || location.href).href; } catch (_) { return ""; }
}
const filesHTML = fs => { const L = (fs || []).map(f => [f, href(f.url)]).filter(x => x[1]); return L.length ? `<div class="hs-files">${L.map(([f, h]) => `<a class="hs-file" href="${esc(h)}" target="_blank" rel="noopener">${esc(f.label || "Download")}</a>`).join("")}</div>` : ""; };
const annTime = a => { const t = Date.parse(String(a.date || "")); return isNaN(t) ? a.at || 0 : t; };

// The weeks (with their place in the term), this week, and what's dated in a week.
const weeks = () => ((data("lectures") || {}).weeks || []);
const realWeeks = () => weeks().filter(w => !w.isBreak);
const weekNum = w => { const m = /(\d+)/.exec(w.label || ""); return m ? m[1] : String(realWeeks().indexOf(w) + 1); };
function thisWeek() {
  const cal = weeks().filter(w => !w.isBreak && w.start);
  if (!cal.length) return null;
  const cw = currentWeek(weeks().map(w => ({ ...w })), today());
  return cw && cw.dated[cw.k] ? cw.dated[cw.k].i : null;
}
function weekSpan(w) {
  if (!w.start) return null;
  const R = realWeeks(), nx = R.slice(R.indexOf(w) + 1).find(y => y.start);
  return [mondayOf(w.start), nx ? addDays(mondayOf(nx.start), -1) : addDays(mondayOf(w.end || w.start), 6)];
}
// Activities kept in another week with days in this one (a lecture from a Friday into the next Monday):
// shown in this week too, with only this week's days, as "Continued".
const isoOfStamp = t => { const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/.exec(t || ""); if (!m) return /^\d{4}-\d\d-\d\d/.test(t || "") ? t.slice(0, 10) : ""; const d = new Date(`${m[1]} ${m[2]}, ${m[3]}`); return isNaN(d) ? "" : iso(d); };
const contIn = w => { const s = weekSpan(w); if (!s) return [];
  return realWeeks().filter(v => v !== w).flatMap(v => (v.cards || []).map(c => ({ c, v, D: datesOf(c).filter(t => { const d = isoOfStamp(t); return d && d >= s[0] && d <= s[1]; }) }))).filter(o => o.D.length)
    .map(o => ({ ...o.c, dates: o.D, date: o.D[0], contFrom: o.v.label || "another week" })); };
// Each continued one goes in by its date: before the first of this week's own that starts later.
const cardsIn = w => { const L = [...(w.cards || [])], first = c => isoOfStamp(datesOf(c)[0] || "") || "9999";
  for (const c of contIn(w)) { const k = L.findIndex(x => !x.contFrom && first(x) > first(c)); L.splice(k < 0 ? L.length : k, 0, c); } return L; };
const allEvals = () => { const E = data("evaluations"); return E ? E.evals || [] : []; };
const evalsIn = w => { const s = weekSpan(w); return s ? allEvals().filter(e => e.date && e.date >= s[0] && e.date <= s[1]).sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)) : []; };
const annsIn = w => ((data("announcements") || {}).items || []).filter(a => a.wi === w.i).sort((a, b) => annTime(b) - annTime(a));

// ── Pieces ───────────────────────────────────────────────────────────
const DAY3 = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const head = (title, sub) => `<header class="hs-head"><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</header>`;
const path = steps => `<nav class="hs-path" aria-label="Where you are"><a href="#">Home</a>${steps.map(([l, h]) => `<span aria-hidden="true">›</span>${h ? `<a href="${h}">${esc(l)}</a>` : `<b>${esc(l)}</b>`}`).join("")}</nav>`;
const secHead = (title, h, extra = "") => `<a class="hs-sec-h" href="${h}"><h2>${esc(title)}</h2>${extra}${CHEV}</a>`;
function lockedSec(id, title) {
  return `<section class="hs-sec"><div class="hs-sec-h hs-off"><h2>${esc(title)}</h2>${LOCK}</div><div class="hs-locked"><span>For people in the course.</span><a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in</a></div></section>`;
}
function lockedPage(id, title) {
  if (!tab(id === "marks" ? "evaluations" : id)) return PAGES.home();   // a part this course doesn't use
  return `${path([[title]])}<div class="hb-locked">${LOCK}<h2>${esc(title)}</h2><p>${id === "accommodations" ? "Sign in to ask for accommodations and follow your requests." : id === "marks" ? "Sign in to see your marks." : "This part of the course page is for people in the course. Sign in to see it."}</p>
    <a class="hb-btn primary" href="${esc(D.signIn || D.lectern)}">Sign in</a></div>`;
}
const annsOn = key => ((data("announcements") || {}).items || []).filter(a => a.on === key).sort((x, y) => annTime(y) - annTime(x));
// For the teaching team: what's only for some sections says which.
const groupTag = ids => { if (!(ids || []).length || !D.viewer.staff) return ""; const G = ((data("about") || {}).groups) || [], n = ids.map(id => (G.find(x => x.id === id) || {}).name).filter(Boolean); return `<span class="hs-tag hs-gtag" title="Only their students see this">${esc(n.length ? n.join(", ") : "Some groups")} only</span>`; };
// New: an announcement a signed-in student hasn't seen yet. Shown in full, it's seen (told to the server a
// moment later; it stays marked New on this page until they leave it).
let SEEN0 = null; const shownNew = new Set();
const seenSet = () => SEEN0 || (SEEN0 = new Set((D.viewer && D.viewer.seen) || []));
const isNew = a => !!(D.viewer && D.viewer.role === "student" && a.id && !seenSet().has(a.id));
const note = a => { if (isNew(a)) shownNew.add(a.id); return ""; };
const unread = () => ((data("announcements") || {}).items || []).filter(isNew).length;
function markSeen() {
  const SEEN = seenSet(), ids = [...shownNew].filter(id => !SEEN.has(id)); shownNew.clear();
  if (!ids.length) return;
  setTimeout(() => { ids.forEach(id => SEEN.add(id)); paintBadge(); fetch(`${root.dataset.api}/seen`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => {}); }, 1500);
}
const MEGAPHONE = svg('<path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/>');
// An announcement, as an activity's card is: its icon, ANNOUNCEMENT (and its sections), its title and date, its message.
const annGo = a => (a.id ? ` data-go="#announcement/${encodeURIComponent(a.id)}" role="link" tabindex="0" title="Open it: its discussion too"` : "");
// New (not seen yet): a status on the right, as a request's Approved / Rejected is (.ma-pill), in the gold.
const NEW_ST = (cls = "") => `<span class="hs-st-new${cls ? ` ${cls}` : ""}">New</span>`;
const annCard = a => `<article class="hs-card hs-ann hs-act hd-row${isNew(a) ? " hs-new" : ""}${a.id ? " wk-go" : ""}"${note(a)}${annGo(a)}><span class="hs-ic">${MEGAPHONE}</span><div class="hs-act-b hd-main"><div class="hd"><p class="hs-kick">Announcement${groupTag(a.groups)}</p>${a.title ? `<h3>${esc(a.title)}</h3>` : ""}<p class="hs-when">${esc(stampText(a.date))}</p></div><div class="hs-body">${markdown(a.body)}</div></div>${isNew(a) ? NEW_ST("hd-side") : ""}</article>`;
// Discussions (discuss.js): a link to one from an activity's or an announcement's row, with how many posts it
// has (signed-in people only: they're for the people in the course); and the discussion itself, at the
// bottom of an item's page.
const CHAT = svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>');
const dcLink = (t, href) => (D.viewer.signedIn && !dcOff(t) ? `<a class="hs-file dc-link" href="${href}">${CHAT}Discussion<span class="dc-link-n" data-dcn="${esc(t)}"></span></a>` : "");
// An item's buttons in one row: its files and links, then its Discussion (as the files' buttons are).
// An activity with no files (yet): when they'll be there (Show Files From, while it's still to come), else Coming soon.
const soonOf = c => { const d = c && c.release ? day(c.release) : "", t = c && c.release && /^\d{1,2}:\d{2}$/.test(c.releaseTime || "") ? c.releaseTime : "";
  return `<p class="hs-soon">${d ? `Files from ${esc(d)}${t ? ` at ${esc(t)}` : ""}` : "Files coming soon"}</p>`; };
const withDc = (files, link, soon) => { const f = filesHTML(files); return f ? (link ? f.replace(/<\/div>$/, `${link}</div>`) : f) : `${soon ? `<p class="hs-soon">Files coming soon</p>` : ""}${link ? `<div class="hs-files">${link}</div>` : ""}`; };
// Discussion is on unless Lectern turned it off for the item (Allow Discussion unticked), or for the whole
// course (its Sign in button hidden: D.discussion false).
const TEAM_IC = svg('<circle cx="8" cy="8" r="3"/><circle cx="16.5" cy="9" r="2.5"/><path d="M2.5 19c0-3.2 2.5-5.5 5.5-5.5s5.5 2.3 5.5 5.5"/><path d="M14 14.2c.8-.4 1.6-.6 2.5-.6 2.6 0 5 2 5 5.4"/>');
const PAGE_IC = svg('<path d="M6 3.5h8l4 4V20.5H6z"/><path d="M14 3.5v4h4"/><path d="m9 14 2 2 4-4"/>');
// Email Me My Booklet: the server sends it to the address the class list has for them (server/scanning.py).
document.addEventListener("click", async e => {
  const b = e.target.closest("[data-booklet]"); if (!b || b.disabled) return;
  const st = b.closest(".ec-accrow").querySelector(".ec-bk-st");
  b.disabled = true; b.textContent = "Emailing…";
  try {
    const r = await fetch(`${root.dataset.api}/booklet`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json" }, body: JSON.stringify({ e: b.dataset.booklet }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || "Something went wrong. Try again in a moment.");
    b.textContent = "Emailed"; st.textContent = `Sent to ${d.email}. It can take a few minutes to arrive.`;
  } catch (x) {
    b.disabled = false; b.textContent = "Email Me My Booklet";
    st.textContent = x instanceof TypeError ? "Couldn't reach the course page. Check your connection and try again." : x.message;
  }
  st.hidden = false;
});
const REDO = svg('<path d="M20 12a8 8 0 1 1-2.34-5.66"/><path d="M20 4v5h-5"/>');
const HEART = svg('<path d="M12 21s-7.5-4.4-7.5-10.2A4.3 4.3 0 0 1 12 8.1a4.3 4.3 0 0 1 7.5 2.7C19.5 16.6 12 21 12 21z"/>');
const dcOff = t => D.discussion === false || (D.closed || []).includes(t);
const dcHere = t => (dcOff(t) ? "" : `<section class="dc" data-dc="${esc(t)}"></section>`);
let DCN = null, DCN_AT = 0;
function discussions(m) {
  m.querySelectorAll("[data-dc]").forEach(el => import("/static/js/discuss.js").then(x => x.mount(el, { api: root.dataset.api, target: el.dataset.dc, signIn: D.signIn || D.lectern, as: D.viewer.preview === "student" ? "student" : "",
    ...(el.dataset.post ? { post: +el.dataset.post, onPost: p => { const b = m.querySelector(".hs-path b"); if (b) b.textContent = p ? p.title || "Post" : "Post"; if (p && p.title) document.title = p.title; } } : {}) })).catch(e => console.error(e)));
  const spans = m.querySelectorAll("[data-dcn]"); if (!spans.length || !D.viewer.signedIn) return;
  const fill = () => spans.forEach(sp => { const n = (DCN || {})[sp.dataset.dcn] || 0; sp.textContent = n ? ` · ${n}` : ""; });
  if (DCN && Date.now() - DCN_AT < 30000) return fill();
  fetch(`${root.dataset.api}/discussion/counts`, { credentials: "same-origin" }).then(r => r.ok ? r.json() : { counts: {} }).then(d => { DCN = d.counts || {}; DCN_AT = Date.now(); fill(); }).catch(() => {});
}
const findActivity = id => { for (const w of weeks()) for (const c of w.cards || []) if (String(c.id) === String(id)) return { w, c }; return null; };
// An announcement as a row in a card's group (a week's page, Announcements): as an activity's row is.
const annItem = a => `<div class="wk-item${isNew(a) ? " wk-new" : ""}${a.id ? " wk-go" : ""}"${note(a)}${annGo(a)}><span class="hs-ic">${MEGAPHONE}</span><div class="wk-b"><p class="hs-kick">Announcement${groupTag(a.groups)}</p><h3>${esc(a.title || "Announcement")}</h3><p class="wk-when">${esc(stampText(a.date))}</p><div class="hs-body">${markdown(a.body)}</div></div>${isNew(a) ? NEW_ST() : ""}${a.id ? CHEV : ""}</div>`;
// An evaluation as a row in a card's group (a week's page, a group's): it opens the evaluation's page.
const evItem = e => `<a class="wk-item wk-link" href="#evaluation/${encodeURIComponent(e.id)}"><span class="hs-ic">${EV_ICON[evType(e)]}</span><div class="wk-b"><p class="hs-kick">${esc(e.name)}</p><h3>${esc(e.title || e.name)}</h3>${evWhen(e) ? `<p class="wk-when">${esc(evWhen(e))}</p>` : ""}</div>${CHEV}</a>`;
function weekRow(w, now) {
  if (w.isBreak) return `<p class="hs-break">${esc(w.label || "Break")}</p>`;
  const bits = [w.dates, w.topic].filter(Boolean).map(esc).join(" · ");
  return `<a class="hs-row hs-wk${w.i === now ? " now" : ""}" href="#week/${w.i}"><span class="hs-num${w.i === now ? " on" : ""}" title="${w.i === now ? "This week" : ""}">${esc(weekNum(w))}</span><span class="hs-t"><b>${esc(w.label || "Week")}</b>${bits ? `<small>${bits}</small>` : ""}</span>${CHEV}</a>`;
}
// A week, opened: its row, then its activities and what's due, inside it (as a week is in Lectern).
function weekOpen(w, now) {
  const evs = open("evaluations") ? evalsIn(w) : [];
  const body = (cardsIn(w).length ? cardsIn(w).map(activityCard).join("") : `<p class="hs-empty">${w.noClass ? "No class this week." : "No activities this week."}</p>`) + evs.map(e => evRow(e)).join("");
  return `<div class="hs-group hs-wkopen">${weekRow(w, now).replace('class="hs-row hs-wk', 'class="hs-row hs-wk hs-grp')}<div class="hs-stack">${body}</div></div>`;
}
const weekList = () => { const now = thisWeek(); return `<div class="hs-list">${weeks().map(w => weekRow(w, now)).join("")}</div>`; };
function evRow(e, weight) {
  const t = evType(e);
  return `<a class="hs-row hs-ev" href="#evaluation/${encodeURIComponent(e.id)}"><span class="hs-ic">${EV_ICON[t]}</span><span class="hs-t"><small class="hs-kick">${esc(e.name)}</small><b>${esc(e.title || e.name)}</b>${evWhen(e) ? `<small>${esc(evWhen(e))}</small>` : ""}</span>${weight != null ? `<span class="hs-w">${fmtW(weight)}%</span>` : ""}${CHEV}</a>`;
}
// An announcement about an activity, under it: its date, title and message.
const annMini = a => `<div class="hs-mini"><p class="hs-kick">Announcement · ${esc(stampText(a.date))}</p>${a.title ? `<b>${esc(a.title)}</b>` : ""}<div class="hs-body">${markdown(a.body)}</div></div>`;
function activityCard(c) {
  const k = kindOf(c), D_ = datesOf(c).map(stampText).join(" · ");
  const anns = c.id && !c.contFrom ? annsOn(`act:${c.id}`) : [];
  return `<article class="hs-card hs-act hd-row${c.id ? " wk-go" : ""}"${c.id ? ` data-go="#activity/${encodeURIComponent(c.id)}" role="link" tabindex="0" title="Open it: its discussion too"` : ""}><span class="hs-ic">${KIND_ICON[k]}</span><div class="hs-act-b hd-main"><div class="hd"><p class="hs-kick">${esc(KIND_NAME[k])}${c.contFrom ? ` · Continued from ${esc(c.contFrom)}` : ""}${groupTag(c.groups)}</p><h3>${esc(c.title || c.label || "Untitled")}</h3>${D_ ? `<p class="hs-when">${esc(D_)}</p>` : ""}</div>${c.description ? `<div class="hs-body">${markdown(c.description)}</div>` : ""}${filesHTML(c.files) || soonOf(c)}${anns.length ? `<div class="hs-on">${anns.map(annMini).join("")}</div>` : ""}</div></article>`;
}
// Request Accommodation: when the gradebook says students can ask (until its deadline, if there is one).
const asksAny = e => { const a = e.accom || {}; return !!(a.approval || a.alternate || (e.sittings || []).length); };
function requestHTML(e) {
  const a = e.accom || {}; if (!asksAny(e)) return "";
  const by = a.by ? new Date(`${a.by}T${a.byTime || "23:59"}`) : null;
  if (by && !isNaN(by) && by < new Date()) return `<p class="hs-note">The deadline for accommodation requests has passed.</p>`;
    const when = by && !isNaN(by) ? `<span class="hs-by">Request by ${esc(day(a.by))}, ${esc(a.byTime || "23:59")}</span>` : "";
  // Signed in: the request is made here, on the course page. Not signed in: sign in first.
  const btn = D.viewer.signedIn ? `<a class="hb-btn" href="#request/${encodeURIComponent(e.id)}">Request Accommodation</a>`
    : `<a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in to Request an Accommodation</a>`;
  return `<div class="hs-req">${btn}${when}</div>`;
}
// Every evaluation (a group with its own inside it), each opening its page; the weight on the right.
function evalList() {
    const U = (data("evaluations").units || []);
    const rows = U.map(u => (u.kind === "group"
      ? `<div class="hs-group"><a class="hs-row hs-ev hs-grp" href="#evaluation/${encodeURIComponent(u.id)}"><span class="hs-ic">${EV_ICON.group}</span><span class="hs-t"><small class="hs-kick">Group</small><b>${esc(u.name)}</b><small>The best ${u.keep} of ${u.count} count, ${fmtW(u.weight / Math.max(1, u.keep))}% each</small></span><span class="hs-w">${fmtW(u.weight)}%</span>${CHEV}</a>
          <div class="hs-list">${(u.members || []).map(m => evRow(m)).join("")}</div></div>`
      : evRow(u, u.weight))).join("");
  return U.length ? `<div class="hs-list">${rows}</div>` : `<p class="hs-empty">The marking scheme will appear here.</p>`;
}
const unitOf = id => { const E = data("evaluations"); if (!E) return null; for (const u of E.units || []) { if (u.id === id) return { u }; if (u.kind === "group") { const m = (u.members || []).find(x => x.id === id); if (m) return { u: m, group: u }; } } const e = allEvals().find(x => x.id === id); return e ? { u: e } : null; };

// A row that opens a page of the course page (Evaluations, About the Course…), locked when it isn't open.
// (My Marks is always for signed-in people, whoever else can see the evaluations.)
const linkRow = (id, t, sub, tb) => { const ok = id === "marks" ? open(tb) && D.viewer.signedIn : open(tb || id), hid = id === "marks" ? D.viewer.staff : hidden(tb || id);
  return `<a class="hs-row hs-link" href="#${id}"><span class="hs-t"><b>${esc(t)}</b><small>${esc(sub)}</small></span>${!ok || hid ? `<span class="hs-lock" title="${ok ? "Visitors who aren't signed in don't see this" : "Sign in to see this"}">${LOCK}</span>` : ""}${CHEV}</a>`; };
// ── Requesting an accommodation ──────────────────────────────────────
// Signed in, so the course page knows who's asking (the email they signed in with); to be sure it's them,
// they give their identifier and name too, which must match the class list exactly (server/accommodations.py).
const ReqForm = (() => {
  let ev = null, info = null, rt = null, keep = {};
  const api = (method, body) => fetch(`${root.dataset.api}/accommodation${method === "GET" ? `?e=${encodeURIComponent(ev.id)}` : ""}`, {
    method, credentials: "same-origin", headers: method === "GET" ? {} : { "X-Lectern": "1", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  }).then(r => r.json().catch(() => ({})).then(d => { if (!r.ok) { const x = new Error(d.error || "Something went wrong. Try again in a moment."); x.code = d.code; x.status = r.status; throw x; } return d; }),
    e => { if (e.status) throw e; throw new Error("Couldn't reach the course page. Check your connection and try again."); });
  const box = () => $("rq-box");
  // Names as they're written: a capital at the start of each part ("jeremy o'neil-smith" → "Jeremy O'Neil-Smith").
  const capital = v => v.replace(/(^|[\s\-'’])(\p{Ll})/gu, (m, a, b) => a + b.toUpperCase());
  function start(u) {
    ev = u; info = null; rt = null; keep = {};
    if (!D.viewer.signedIn) { box().innerHTML = `<div class="hs-card"><p>Sign in to request an accommodation.</p><a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in</a></div>`; return; }
    api("GET").then(d => { info = d; form(); }, e => { box().innerHTML = `<div class="hs-card rq-card"><p>${esc(e.message)}</p><div class="rq-acts"><a class="hb-btn" href="#evaluation/${encodeURIComponent(ev.id)}">Back to ${esc(ev.name)}</a></div></div>`; });
  }
  function form(err) {
    const s = info.standard, W = info.waiting || [], k = keep, dl = info.deadline;
    // One request of a kind at a time: one waiting for a decision (or the standard one, approved) can't be asked for again.
    const stdNo = W.includes("standard") ? "You've asked for it: it's waiting for a decision." : info.approvedStandard ? "You've asked for it, and it's been approved." : "";
    const altNo = W.includes("alternate") ? "You've asked for one: it's waiting for a decision." : "";
    const SIT = info.sittings || [], sitNo = info.mySitting ? "You're in it already." : W.includes("sitting") ? "You've asked for it: it's waiting for a decision." : SIT.length && SIT.every(x => x.full) ? "It's full. Contact your instructor if you can't write it at its own time." : "";
    const canStd = !!(s && s.approval) && !stdNo, alt = !!info.alternate && !altNo, sit = SIT.length > 0 && !sitNo;
    const byEl = document.getElementById("rq-by");   // the deadline, under the title
    if (byEl) { byEl.hidden = !dl || !dl.date; byEl.innerHTML = dl && dl.date ? `Requests close ${esc(dl.text)}, or when the marks are out if that's sooner` : ""; }
    if (dl && dl.passed) { box().innerHTML = `<div class="hs-card rq-card"><p>${dl.marks ? `Requests for ${esc(ev.name)} closed when its marks came out.` : `The deadline to request an accommodation for ${esc(ev.name)} has passed (${esc(dl.text)}).`} If you still need one, contact your instructor.</p></div>`; return; }
    if (!canStd && !alt && !sit && (stdNo || altNo || sitNo)) { box().innerHTML = sentHTML("You've Asked Already", `Your request for ${esc(ev.name)} is waiting for a decision. You'll get an email when it's decided.`, ""); return; }
    const kind = k.kind || ([canStd, alt, sit].filter(Boolean).length === 1 ? (canStd ? "standard" : alt ? "alternate" : "sitting") : "");
    // Each choice as Lectern's ticks are: the radio, its name, and a line under it.
    const opt = (v, t, sub, on, off) => `<label class="rq-choice${off ? " off" : ""}"><input type="radio" name="kind" class="rq-opt" data-kind="${v}" value="${v}"${on && !off ? " checked" : ""}${off ? " disabled" : ""}><b>${esc(t)}</b><span>${esc(sub)}</span></label>`;
    const staff = D.viewer.role !== "student";
    box().innerHTML = `<form class="hs-card rq-card" id="rq-form" novalidate>
      ${staff ? `<p class="rq-note">This is what a student sees. Only students signed in to the course page can send one.</p>` : ""}
      <h2 class="hs-h2">Confirm It's You</h2>
      <p class="rq-help">For security purposes, please provide us with the following information.</p>
      <div class="rq-grid">
        <label class="rq-f">${esc(String(info.idLabel || "Student Number").replace(/\b\w/g, c => c.toUpperCase()))}<input type="text" name="id" autocomplete="off" spellcheck="false" value="${esc(k.id || "")}"></label>
        <label class="rq-f">First Name<input type="text" name="first" autocomplete="given-name" spellcheck="false" value="${esc(k.first || "")}"></label>
        <label class="rq-f">Last Name<input type="text" name="last" autocomplete="family-name" spellcheck="false" value="${esc(k.last || "")}"></label>
      </div>
      <h2 class="hs-h2 rq-h2">What You Need</h2>
      <p class="rq-help">Choose one of the following accommodations.</p>
      <div class="rq-opts" role="radiogroup" aria-label="What you need">
        ${opt("standard", "The Standard Accommodation", canStd ? s.text : stdNo || (s ? `It applies without a request: ${s.text}` : "Not available for this evaluation."), kind === "standard", !canStd)}
        ${opt("alternate", "An Alternate Accommodation", alt ? "Something other than the standard accommodation: say what you need." : altNo || "Not available for this evaluation.", kind === "alternate", !alt)}
        ${SIT.length ? opt("sitting", SIT.length > 1 ? "An Alternate Sitting" : "The Alternate Sitting", sit ? (SIT.length > 1 ? "Write it at another time and place: choose which below." : `Write it ${SIT[0].text}.`) : sitNo, kind === "sitting", !sit) : ""}
      </div>
      <div class="rq-more" id="rq-sit"${kind === "sitting" ? "" : " hidden"}>
        ${SIT.length > 1 ? `<div class="rq-opts" role="radiogroup" aria-label="Which sitting">${SIT.map(x => `<label class="rq-choice${x.full ? " off" : ""}"><input type="radio" name="sitting" value="${esc(x.id)}"${k.sitting === x.id && !x.full ? " checked" : ""}${x.full ? " disabled" : ""}><b>${esc(x.text)}</b><span>${x.full ? "Full" : x.cap ? `Room for ${x.cap}` : ""}</span></label>`).join("")}</div>` : ""}
        <label class="rq-f">Why (optional)<textarea class="rq-ta" name="why" maxlength="4000" rows="3" placeholder="e.g. Another test at the same time">${esc(k.why || "")}</textarea></label>
      </div>
      <div class="rq-more" id="rq-more"${kind === "alternate" ? "" : " hidden"}><div id="rq-rt"></div>
        <small class="rq-help">To share a document (a doctor's note, say), add a link to it. Files and pictures can't be attached.</small></div>
      <p class="rq-err" id="rq-err" role="alert">${esc(err || "")}</p>
      <div class="rq-acts"><span class="sp"></span><a class="hb-btn" href="#evaluation/${encodeURIComponent(ev.id)}">Cancel</a><button type="submit" class="hb-btn primary"${staff ? " disabled" : ""}>Send Request</button></div>
    </form>`;
    const f = $("rq-form");
    ["first", "last"].forEach(n => { const el = f[n]; el.addEventListener("input", () => { const p = el.selectionStart, v = capital(el.value); if (v !== el.value) { el.value = v; el.setSelectionRange(p, p); } }); });
    let chosen = kind;
    f.querySelectorAll(".rq-opt").forEach(b => { b.onchange = () => {
      chosen = b.dataset.kind;
      $("rq-more").hidden = chosen !== "alternate";
      $("rq-sit").hidden = chosen !== "sitting";
      if (chosen === "alternate" && rt) rt.el.focus();
    }; });
    import("/static/js/richtext.js").then(m => {
      rt = m.richText($("rq-rt"), { value: k.details || "", placeholder: "e.g. Writing it on a different day, because…", label: "What you need" });
    }).catch(() => { $("rq-rt").innerHTML = `<textarea class="rq-ta" maxlength="4000">${esc(k.details || "")}</textarea>`; rt = { get: () => $("rq-rt").querySelector("textarea").value, el: $("rq-rt").querySelector("textarea") }; });
    if (!err) f.id.focus();
    f.onsubmit = ev2 => {
      ev2.preventDefault();
      const one = SIT.length === 1 ? SIT[0].id : "", picked = f.querySelector('input[name="sitting"]:checked');
      const d = { e: ev.id, id: f.id.value.trim(), first: capital(f.first.value.trim()), last: capital(f.last.value.trim()), kind: chosen,
        details: chosen === "alternate" && rt ? rt.get().trim() : chosen === "sitting" ? f.why.value.trim() : "", ...(chosen === "sitting" ? { sitting: one || (picked ? picked.value : "") } : {}) };
      keep = { ...d, why: chosen === "sitting" ? d.details : k.why };
      const say = t => { $("rq-err").textContent = t; };
      if (!d.id || !d.first || !d.last) return say(`Fill in your ${info.idLabel.toLowerCase()}, first name and last name.`);
      if (!d.kind) return say("Choose what you're asking for.");
      if (d.kind === "alternate" && !d.details) { say("Say what you need."); if (rt) rt.el.focus(); return; }
      if (d.kind === "sitting" && !d.sitting) return say("Choose which sitting.");
      const b = f.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Sending…";
      api("POST", d).then(done, e => form(e.message));
    };
  }
  function done(res) {
    keep = { id: keep.id, first: keep.first, last: keep.last };
    box().innerHTML = sentHTML("Request Sent", `Your instructor will review it, and you'll get an email at <b>${esc(res.email)}</b> when it's approved or rejected.${res.emailed ? " We've emailed you a copy." : ""}`, res.id);
  }
  function sentHTML(title, text, ref) {
    return `<div class="rq-sent"><span class="rq-sent-ic" aria-hidden="true">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>')}</span><div class="rq-sent-b"><b>${title}</b><p>${text}</p>${ref ? `<small>Reference ${esc(ref)}</small>` : ""}</div></div>
      <div class="rq-acts"><span class="sp"></span><a class="hb-btn" href="#evaluation/${encodeURIComponent(ev.id)}">Back to ${esc(ev.name)}</a></div>`;
  }
  return { start };
})();

// ── Requesting a remark ──────────────────────────────────────────────
// Signed in, and their mark is out: they say what should be looked at again and why; a code emailed to them
// confirms it (as an accommodation request's does); decided in Lectern's Remark Requests.
const RemarkForm = (() => {
  let ev = null, info = null, rt = null, keep = {};
  const api = (method, body) => fetch(`${root.dataset.api}/remark${method === "GET" ? `?e=${encodeURIComponent(ev.id)}` : ""}`, {
    method, credentials: "same-origin", headers: method === "GET" ? {} : { "X-Lectern": "1", "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined,
  }).then(r => r.json().catch(() => ({})).then(d => { if (!r.ok) { const x = new Error(d.error || "Something went wrong. Try again in a moment."); x.code = d.code; throw x; } return d; }),
    e => { if (e.code !== undefined) throw e; throw new Error("Couldn't reach the course page. Check your connection and try again."); });
  const box = () => $("rq-box");
  const back = () => `<a class="hb-btn" href="#evaluation/${encodeURIComponent(ev.id)}">Back to ${esc(ev.name)}</a>`;
  function start(u) {
    ev = u; info = null; rt = null; keep = {};
    if (!D.viewer.signedIn) { box().innerHTML = `<div class="hs-card"><p>Sign in to request a remark.</p><a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in</a></div>`; return; }
    api("GET").then(d => { info = d; form(); }, e => { box().innerHTML = `<div class="hs-card rq-card"><p>${esc(e.message)}</p><div class="rq-acts">${back()}</div></div>`; });
  }
  function form(err) {
    const by = document.getElementById("rq-by"), dl = info.deadline;
    if (by) { by.hidden = !dl; by.textContent = dl ? `Requests close ${dl.text}` : ""; }
    const stop = info.closed ? `The deadline to request a remark for ${ev.name} has passed (${dl ? dl.text : ""}).`
      : info.notYet ? `Remark requests for ${ev.name} open ${info.from ? info.from.text : "later"}.`
      : !info.released || !info.marked ? `You can ask once your mark for ${ev.name} is out.` : "";
    if (info.waiting) { box().innerHTML = sentHTML("You've Asked Already", `Your remark request for ${esc(ev.name)} is waiting for a decision. You'll get an email when it's decided.`, ""); return; }
    if (stop) { box().innerHTML = `<div class="hs-card rq-card"><p>${esc(stop)}</p><div class="rq-acts">${back()}</div></div>`; return; }
    const staff = D.viewer.role !== "student";
    box().innerHTML = `<form class="hs-card rq-card" id="rq-form" novalidate>
      ${staff ? `<p class="rq-note">This is what a student sees. Only students signed in to the course page can send one.</p>` : ""}
      <h2 class="hs-h2">Confirm It's You</h2>
      <p class="rq-help">For security purposes, please provide us with the following information.</p>
      <div class="rq-grid">
        <label class="rq-f">${esc(String(info.idLabel || "Student Number").replace(/\b\w/g, c => c.toUpperCase()))}<input type="text" name="id" autocomplete="off" spellcheck="false" value="${esc(keep.id || "")}"></label>
        <label class="rq-f">First Name<input type="text" name="first" autocomplete="given-name" spellcheck="false" value="${esc(keep.first || "")}"></label>
        <label class="rq-f">Last Name<input type="text" name="last" autocomplete="family-name" spellcheck="false" value="${esc(keep.last || "")}"></label>
      </div>
      <h2 class="hs-h2 rq-h2">What Should Be Remarked</h2>
      <p class="rq-help">Say which questions or parts, and why you think they should be looked at again.</p>
      <div class="rq-more"><div id="rq-rt"></div><small class="rq-help">To share a document, add a link to it. Files and pictures can't be attached.</small></div>
      <p class="rq-err" id="rq-err" role="alert">${esc(err || "")}</p>
      <div class="rq-acts"><span class="sp"></span><a class="hb-btn" href="#evaluation/${encodeURIComponent(ev.id)}">Cancel</a><button type="submit" class="hb-btn primary"${staff ? " disabled" : ""}>Send Request</button></div>
    </form>`;
    const f = $("rq-form");
    const cap = v => v.replace(/(^|[\s\-'’])(\p{Ll})/gu, (m0, a, b) => a + b.toUpperCase());
    ["first", "last"].forEach(n => { const el = f[n]; el.addEventListener("input", () => { const p = el.selectionStart, v = cap(el.value); if (v !== el.value) { el.value = v; el.setSelectionRange(p, p); } }); });
    import("/static/js/richtext.js").then(m => { rt = m.richText($("rq-rt"), { value: keep.details || "", placeholder: "e.g. Question 2(b): my answer is the same as the solution's, but it lost 2 marks…", label: "What should be remarked" }); });
    if (!err) f.id.focus();
    f.onsubmit = e2 => {
      e2.preventDefault();
      const d = { e: ev.id, id: f.id.value.trim(), first: cap(f.first.value.trim()), last: cap(f.last.value.trim()), details: rt ? rt.get().trim() : "" };
      keep = { ...d };
      if (!d.id || !d.first || !d.last) { $("rq-err").textContent = `Fill in your ${String(info.idLabel || "student number").toLowerCase()}, first name and last name.`; return; }
      if (!d.details) { $("rq-err").textContent = "Say what should be remarked, and why."; if (rt) rt.el.focus(); return; }
      const b = f.querySelector("button[type=submit]"); b.disabled = true; b.textContent = "Sending…";
      api("POST", d).then(done, e => form(e.message));
    };
  }
  function done(res) {
    keep = { id: keep.id, first: keep.first, last: keep.last };
    box().innerHTML = sentHTML("Request Sent", `Your instructor will review it, and you'll get an email at <b>${esc(res.email)}</b> when it's decided.${res.emailed ? " We've emailed you a copy." : ""}`, res.id);
  }
  function sentHTML(title, text, ref) {
    return `<div class="rq-sent"><span class="rq-sent-ic" aria-hidden="true">${svg('<path d="M5 12.5l4.5 4.5L19 7.5"/>')}</span><div class="rq-sent-b"><b>${title}</b><p>${text}</p>${ref ? `<small>Reference ${esc(ref)}</small>` : ""}</div></div>
      <div class="rq-acts"><span class="sp"></span>${back()}</div>`;
  }
  return { start };
})();

// ── One evaluation, as one card (as the gradebook's editor and a student's page have it) ──
// Its dates (a signed-in student's section's; everyone's otherwise), its grading (worth, and their mark),
// what happens if it's missed (the gradebook's two choices, the chosen one marked, and where its weight goes),
// its files and its announcements. Request Accommodation sits at the top, where the editor's buttons are.
function evalCard(u, group, E) {
  const t = evType(u), files = filesHTML((E.files || {})[u.id] || u.files), A = annsOn(`eval:${u.id}`);
  const at = (d, tm) => (d ? `${day(d, true)}${tm ? ` at ${tm}` : ""}` : "To be announced");
  const due = isDue(u), me = D.viewer && D.viewer.role === "student";
  const sec = title => `<h2 class="ec-sec">${esc(title)}</h2>`;
  // Dates: one row each (the course's, and each section's own), Released and Due (or its Date).
  const PIN = svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');
  const rows = [{ who: (u.dates || []).length ? "All other sections" : me ? "" : "Everyone", date: u.date, time: u.time, release: u.release, releaseTime: u.releaseTime, where: u.where, map: u.map, address: u.address },
    ...(u.dates || []).map(d => ({ who: (d.names || []).join(", ") || "Some sections", ...d }))];
  if ((u.dates || []).length) rows.push(rows.shift());   // the sections' own first, then everyone else's
  (u.sittings || []).forEach(x => rows.push({ ...x, who: "", alt: true }));   // a test's other times and places, by request: "… (alternate sitting)"
  // Its facts, together in one area (no boxes): when (each section's, if they differ), what it's worth, its points.
  const tile = (k, v, sub = "", cls = "") => `<div class="ec-fact${cls}"><small>${esc(k)}</small><b>${esc(v)}</b>${sub ? `<span>${esc(sub)}</span>` : ""}</div>`;
  // Its dates, a row each: whose (a section's icon and name, or everyone), then when (released, and due or its date).
  const CAL = svg('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>');
  const OPEN = svg('<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>');
  const ALL = svg('<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.6c2.6.2 4.5 2.2 4.5 5.4"/>');
  const whoIc = r => (r.kinds && r.kinds.length ? KIND_ICON[r.kinds[0]] || KIND_ICON.other : ALL);
  const dates = `<div class="ec-when">${rows.map(r => `<div class="ec-wrow">
      ${r.who ? `<span class="ec-wwho"><span class="hs-ic sm">${whoIc(r)}</span>${esc(r.who)}</span>` : ""}
      <span class="ec-wat">${due && r.release ? `<span class="ec-wd"><span class="hs-ic sm">${OPEN}</span><small>Released</small>${esc(at(r.release, r.releaseTime))}</span>` : ""}<span class="ec-wd"><span class="hs-ic sm">${CAL}</span>${due ? "<small>Due</small>" : ""}${esc(at(r.date, r.time))}${r.alt ? ` <span class="ec-walt">(alternate sitting)</span>` : ""}</span>${r.where ? `<span class="ec-wd"><span class="hs-ic sm">${PIN}</span>${r.map ? `<a href="${esc(r.map)}" target="_blank" rel="noopener" title="${esc(r.address || "On the map")}">${esc(r.where)}</a>` : esc(r.where)}</span>` : ""}</span></div>`).join("")}</div>`;
  // Grading: what it's worth, and its points (theirs, once it's marked).
  const m = (D.viewer.marks || {})[u.id], total = u.total;
  const ST = { missed: "Not submitted", aiv: "Academic integrity issue", excused: "Excused", deferred: "Deferred" };
  // Grading, as the dates are: one row of what it's worth, out of how many points, and their mark.
  const outOf = total ? fmtW(total) : "—";
  const mark = m && m.status ? ST[m.status] : m && m.pts != null ? `${fmtW(m.pts)} / ${total ? fmtW(total) : "?"}${total ? ` (${fmtW(Math.round(m.pts / total * 1000) / 10)}%)` : ""}` : me ? "Not marked yet" : "Sign in to see it";
  const worthV = group ? `${fmtW(group.weight / Math.max(1, group.keep))}%` : u.weight != null ? `${fmtW(u.weight)}%` : "—";
  const PCT = svg('<path d="M19 5 5 19"/><circle cx="7" cy="7" r="2.5"/><circle cx="17" cy="17" r="2.5"/>');
  const PTS = svg('<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>');
  const MARK = svg('<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.2"/>');
  const fact = (ic, k, v, cls = "") => `<span class="ec-wd${cls}"><span class="hs-ic sm">${ic}</span><small>${esc(k)}</small>${esc(v)}</span>`;
  // Their mark, big (as the gradebook shows a student's): the percent, with its points under it.
  const marked = m && m.pts != null, pc = marked && total ? Math.round(m.pts / total * 1000) / 10 : null;
  const big = m && m.status ? `<b class="ec-mk-st">${esc(ST[m.status])}</b>` : marked ? `<b>${pc != null ? `${fmtW(pc)}%` : fmtW(m.pts)}</b><small>${fmtW(m.pts)} / ${total ? fmtW(total) : "?"}</small>` : `<b class="ec-mk-none">—</b><small>${me ? "Not marked yet" : "Sign in to see your mark"}</small>`;
  const grading = `<div class="ec-grading"><div class="ec-mk">${big}</div></div>`;
  // Under its title: what it's worth and out of how many points, in words.
  const subline = [worthV !== "—" ? `Worth ${worthV} of your grade` : "", total ? `${fmtW(total)} points` : "", group ? `in ${group.name}, where the best ${group.keep} of ${group.count} count` : ""].filter(Boolean).join(" · ");
  // If you miss it: the gradebook's choice (as its editor shows it, not to be changed here).
  const w = fmtW(u.weight), mi = u.missed;
  const opt = (on, ttl, sub) => `<p class="ec-p ec-pol">${esc(sub)}</p>`;
  const policy = !group && mi ? `<div>${mi.mode === "reweight" && (mi.parts || []).length ? "" : opt(true, "", `If you miss it, it counts as zero: the ${w}% stays, with a mark of 0.`)}</div>
    ${mi.mode === "reweight" && (mi.parts || []).length ? `<div class="ec-rw"><p class="ec-rw-h">If you miss it, its ${w}% goes to…</p>${mi.parts.map(x => {
      const it = unitOf(x.id), ic = EV_ICON[it ? evType(it.u) : "assignment"];
      return `<div class="ec-rw-row"><span class="hs-ic sm">${ic}</span><b>${esc(x.name)}</b><span class="sp"></span>${x.kind === "shift" && x.was != null ? `<s>${fmtW(x.was)}%</s><span class="ec-arrow">→</span><b>${fmtW(x.was + x.pct)}%</b>` : `<b>${fmtW(x.pct)}%</b>`}</div>`; }).join("")}
      ${mi.zero > 0 ? `<div class="ec-rw-row ec-zero"><span class="sp"></span>${fmtW(mi.zero)}% counts as zero</div>` : ""}</div>` : ""}` : (u.notes || []).map(n => `<p class="ec-p">${esc(n)}</p>`).join("");
  // Accommodations: the standard one (if it must be asked for), and until when.
  const a = u.accom || {}, by = a.by ? `${day(a.by, true)}, ${a.byTime || "23:59"}, or when the marks are out if that's sooner` : "";
  // Accommodations: one row, as the dates are: what can be asked for and until when, and the button to ask.
  const HAND = HEART;
  const asks = [a.standard && a.approval ? (policy && mi ? "The policy above applies only if you request it and it's approved." : `The standard accommodation (${String(a.standard).replace(/\.\s*$/, "")}) applies only if you request it and it's approved.`) : "", a.alternate ? (a.standard && a.approval ? "You can also ask for something else." : "You can ask for an alternate accommodation.") : ""].filter(Boolean).join(" ");
  const sits = u.sittings || [];
  const asks2 = [asks, sits.length ? `If you can't write it at its own time, you can ask for ${sits.length > 1 ? "an alternate sitting" : "the alternate sitting"}.` : ""].filter(Boolean).join(" ");
  if (me && sits.length) setTimeout(() => mySitting(u), 0);
  const accShut = accomShut(u);   // closed: why (the button says only that they are)
  const acc = (a.standard && a.approval) || a.alternate || sits.length ? `<div class="ec-accrow"><span class="hs-ic sm">${HAND}</span><div class="ec-acct"><b>Accommodations</b><span>${esc(asks2)}</span>${sits.length ? `<small class="ec-mysit" hidden></small>` : ""}${accShut ? `<small>${esc(accShut)}</small>` : by ? `<small>Requests close ${esc(by)}.</small>` : ""}</div>@@REQ@@</div>` : "";
  const req = requestBtn(u);
  // Remarks: once their mark is out, a student can ask for it to be looked at again (while requests are open).
  const rk = u.remark, rkBy = rk && rk.by ? new Date(`${rk.by}T${rk.byTime || "23:59"}`) : null, rkFrom = rk && rk.from ? new Date(`${rk.from}T${rk.fromTime || "00:00"}`) : null;
  const rkBtn = !rk ? "" : !D.viewer.signedIn ? `<a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in to Request a Remark</a>`
    : rkBy && !isNaN(rkBy) && rkBy < new Date() ? `<button type="button" class="hb-btn" disabled>Requests Closed</button>`
    : me && m && !(rkFrom && rkFrom > new Date()) ? `<a class="hb-btn" href="#remark/${encodeURIComponent(u.id)}">${PLUS}Request a Remark</a>` : "";
  const rkText = !rk ? "" : me && !m ? "Once your mark is out, you can ask for it to be looked at again." : rkFrom && rkFrom > new Date() ? `You can ask for your mark to be looked at again from ${rk.from ? `${day(rk.from, true)}${rk.fromTime ? `, ${rk.fromTime}` : ""}` : ""}.` : "You can ask for your mark to be looked at again.";
  const rmk = rk ? `<div class="ec-accrow"><span class="hs-ic sm">${REDO}</span><div class="ec-acct"><b>Remarks</b><span>${esc(rkText)}</span>${rk.by ? `<small>${rkBy && !isNaN(rkBy) && rkBy < new Date() ? `Requests are closed because the deadline (${esc(`${day(rk.by, true)}, ${rk.byTime || "23:59"}`)}) has passed.` : `Requests close ${esc(`${day(rk.by, true)}, ${rk.byTime || "23:59"}`)}.`}</small>` : ""}</div>${rkBtn ? `<span class="ec-accbtn">${rkBtn}</span>` : ""}</div>` : "";
  // Their marked booklet (the gradebook's "Students can get their marked booklet"): emailed to them, never downloaded.
  const bk = me && m && m.booklet ? `<div class="ec-accrow"><span class="hs-ic sm">${PAGE_IC}</span><div class="ec-acct"><b>Marked Booklet</b><span>Your own pages, with each question's score and the marker's comments, emailed to you.</span><small class="ec-bk-st" hidden></small></div><span class="ec-accbtn"><button type="button" class="hb-btn" data-booklet="${esc(u.id)}">Email Me My Booklet</button></span></div>` : "";
  const tm = teamRow(u, group);
  // The Kit's sections (docs/ui-patterns.md), in the order a student needs them.
  const whenRows = rows.map((r, i) => KL.row({
    ic: due ? CAL : `<span class="kl-num">${i + 1}</span>`,
    title: esc(r.alt ? "Alternate sitting" : due ? (r.who || "Due") : rows.length > 1 || !r.who ? `Session ${i + 1}` : r.who),
    meta: [!due && rows.length > 1 && r.who ? esc(r.who) : due && r.who ? "" : "", due && r.release ? `Released ${esc(at(r.release, r.releaseTime))}` : "", `${due ? "Due " : ""}${esc(at(r.date, r.time))}`, r.where ? esc(r.where) : ""].filter(Boolean).join(" · "),
    right: r.alt ? KL.pill("By request") : "" })).join("");
  const sessN = rows.length;
  const missRow = !group && mi ? (mi.mode === "reweight" && (mi.parts || []).length
      ? (mi.parts.every(x => x.kind === "makeup") ? KL.row({ ic: REDO, title: "Makeup", meta: "If you miss it with an approved accommodation, you write a makeup instead." })
        : KL.row({ ic: REDO, title: "Shift Weight", meta: "If you miss it with an approved accommodation, its weight moves to other evaluations, so they count for more." }))
      : KL.row({ ic: REDO, title: "Grade Zero", meta: "If you miss it, it counts as zero." })) : "";
  const fileList = ((E.files || {})[u.id] || u.files || []).map(f => [f, href(f.url)]).filter(x => x[1]);
  const fileRows = fileList.map(([f, h]) => KL.row({ ic: svg('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4"/>'), title: esc(f.label || "Download"), right: `<a class="hb-btn sm" href="${esc(h)}" target="_blank" rel="noopener">${OPEN}Open</a>` })).join("");
  // Accommodations and remarks: this student's requests for it (filled in once they're read), and the button to ask.
  const signed = D.viewer.signedIn, student = me && !D.viewer.preview;
  if (student && (acc || rk)) setTimeout(() => fillMyReqs(u.id), 0);
  const addBtn = b => (b || "").includes("disabled") ? b : (b || "").replace('class="hb-btn"', 'class="hb-btn add"');
  const accHelp = esc([asks2, accShut || (by ? `Requests close ${by}.` : "")].filter(Boolean).join(" "));
  const accList = KL.list(student ? `<span data-kr-n="acc">Your requests</span>` : "Requests", addBtn(req), student ? `<div data-kr="acc"><div class="kl-empty">Reading your requests…</div></div>` : "", signed ? "A student sees their own requests here." : "Sign in to ask for an accommodation.")
    + (sits.length ? `<p class="ks-help ec-mysit" hidden></p>` : "");
  const rkHelp = esc([rkText, rk && rk.by ? (rkBy && !isNaN(rkBy) && rkBy < new Date() ? `Requests are closed: the deadline (${day(rk.by, true)}, ${rk.byTime || "23:59"}) has passed.` : `Requests close ${day(rk.by, true)}, ${rk.byTime || "23:59"}.`) : ""].filter(Boolean).join(" "));
  const rkList = KL.list(student ? `<span data-kr-n="rmk">Your requests</span>` : "Requests", addBtn(rkBtn), student ? `<div data-kr="rmk"><div class="kl-empty">Reading your requests…</div></div>` : "", signed ? "A student sees their own requests here." : "Sign in to ask for a remark.");
  return `${path([["Evaluations", "#evaluations"], ...(group ? [[group.name, `#evaluation/${encodeURIComponent(group.id)}`]] : []), [u.name]])}
    <article class="ec-card">
      <header class="ec-head"><span class="hs-ic ec-ic">${EV_ICON[t]}</span><div class="ec-tt"><p class="hs-kick">${esc(u.name)}</p><h1>${titleOf(u)}</h1>${worthText(u, group) ? `<p class="ec-subline">${esc(worthText(u, group))}${group ? ` · in ${esc(group.name)}` : ""}</p>` : ""}</div>${grading}</header>
      ${KL.sec(due ? "Due Dates" : "When and Where", "", KL.list(`${sessN} ${due ? `date${sessN === 1 ? "" : "s"}` : `session${sessN === 1 ? "" : "s"}`}`, "", whenRows))}
      ${missRow ? KL.sec("If You Miss It", "", KL.list(null, "", missRow)) : (u.notes || []).length ? KL.sec("If You Miss It", "", (u.notes || []).map(n => `<p class="ks-help">${esc(n)}</p>`).join("")) : ""}
      ${tm ? KL.sec("Teams", "", `<div class="ks-box">${tm}</div>`) : ""}
      ${fileRows ? KL.sec("Files and Links", "", KL.list(`${fileList.length} file${fileList.length === 1 ? "" : "s"}`, "", fileRows)) : ""}
      ${bk ? KL.sec("Marked Booklet", "", `<div class="ks-box">${bk}</div>`) : ""}
      ${A.length ? KL.sec("Announcements", "", `<div class="hs-stack">${A.map(annCard).join("")}</div>`) : ""}
      ${dcHere(`eval:${u.id}`)}
      ${acc ? KL.sec("Accommodations", `${accHelp}${student ? " Only you and the teaching team see these." : ""}`, accList) : ""}
      ${rk ? KL.sec("Remark Requests", `${rkHelp}${student ? " Only you and the teaching team see these." : ""}`, rkList) : ""}
    </article>`;
}
// A student's requests for one evaluation (its page's Accommodations and Remark Requests): each a row that opens it.
function fillMyReqs(eid) {
  fetch(`${root.dataset.api}/accommodations`, { credentials: "same-origin" }).then(r => (r.ok ? r.json() : { requests: [] })).then(d => {
    const R = (d.requests || []).filter(r => r.eval === eid), when = x => { const t = new Date(x); return isNaN(t) ? "" : t.toLocaleDateString("en-CA", { month: "short", day: "numeric" }); };
    const TONE = { approved: "gold", rejected: "grey", pending: "" }, WORD = { approved: "Approved", rejected: "Rejected", pending: "Waiting" };
    [["acc", R.filter(r => r.type !== "remark")], ["rmk", R.filter(r => r.type === "remark")]].forEach(([k, L]) => {
      const box = document.querySelector(`[data-kr="${k}"]`), n = document.querySelector(`[data-kr-n="${k}"]`); if (!box) return;
      if (n) n.textContent = `${L.length} request${L.length === 1 ? "" : "s"}`;
      box.innerHTML = L.map(r => { const st = WORD[r.status] ? r.status : "pending";
        const what = r.type === "remark" ? String(r.details || "").replace(/[#*_`>]/g, "").trim().slice(0, 90) || "A remark" : r.kind === "standard" ? "The standard accommodation" : r.kind === "sitting" ? `The alternate sitting${r.sittingText ? `: ${r.sittingText}` : ""}` : String(r.details || "").replace(/[#*_`>]/g, "").trim().slice(0, 90) || "An alternate accommodation";
        return KL.row({ ic: r.type === "remark" ? REDO : HEART, title: esc(what), meta: esc(`Sent ${when(r.submitted)}`), right: `${KL.pill(WORD[st], TONE[st])}${CHEV}`, href: `#myrequest/${encodeURIComponent(r.id)}` }); }).join("")
        || `<div class="kl-empty">${k === "rmk" ? "You haven't asked for a remark." : "You haven't asked for one."}</div>`;
    });
  }).catch(() => {});
}
// ── Teams (server/studentteams.py): an evaluation (or a group's evaluations) done in student teams ──
// The row says so for everyone; a signed-in student's own team is filled in (teamFill), with what they can do:
// make a team (it gets a code), join one with its code, rename it or leave it, while the set lets students.
function teamRow(u, group) {
  const T = u.teams; if (!T) return "";
  const size = T.min === T.max ? `teams of ${T.max}` : `teams of ${T.min} to ${T.max}`;
  const whole = T.group ? ` The same team for every evaluation in ${group ? group.name : u.name}.` : "";
  setTimeout(() => teamFill(u.id), 0);
  return `<div class="ec-accrow tm-row" data-tm="${esc(u.id)}"><span class="hs-ic sm">${TEAM_IC}</span><div class="ec-acct"><b>Teams</b><span>Done in ${esc(size)}.${esc(whole)}</span><div class="tm-box"><small>${D.viewer.signedIn ? "Loading your team…" : ""}</small></div></div>
    ${D.viewer.signedIn ? "" : `<span class="ec-accbtn"><a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in to See Your Team</a></span>`}</div>`;
}
function teamFill(id, got) {
  const row = document.querySelector(`.tm-row[data-tm="${CSS.escape(id)}"]`); if (!row || !D.viewer.signedIn) return;
  const box = row.querySelector(".tm-box"), btns = () => row.querySelector(".ec-accbtn") || row.appendChild(Object.assign(document.createElement("span"), { className: "ec-accbtn" }));
  const call = (what, body) => fetch(`${root.dataset.api}/teams/${what}`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json" }, body: JSON.stringify(body) })
    .then(r => r.json().then(d => (r.ok ? d : Promise.reject(new Error(d.error || "That didn't work. Try again in a moment.")))));
  const draw = d => {
    const S = d.set, t = d.team; if (!S) { box.innerHTML = ""; return; }
    if (d.preview) { box.innerHTML = `<small>A student sees their team here${S.mode === "students" ? ", and makes or joins one" : ""}.</small>`; return; }
    const who = t ? t.members.map(m => `${esc(m.name)}${m.me ? " (you)" : ""}`).join(", ") : "";
    const closed = S.mode === "students" && !S.open ? `Teams can't be changed any more${S.lock ? ` (since ${esc(S.lock)})` : ""}.` : "";
    const until = S.open && S.lock ? ` You can change teams until ${esc(S.lock)}.` : "";
    let html = "", acts = "";
    if (t) {
      html = `<p class="tm-mine">You're in <b>${esc(t.name)}</b>: ${who}.</p>${t.code ? `<p class="tm-code">Teammates join with the code <code>${esc(t.code)}</code>${t.full ? " (it's full)" : ` (${t.size} of ${S.max})`}.${until}</p>` : ""}${closed ? `<small>${closed}</small>` : ""}`;
      if (S.open) acts = `<button type="button" class="hb-btn" data-tm-act="rename">Rename</button><button type="button" class="hb-btn" data-tm-act="leave">Leave</button>`;
    } else if (S.open) {
      html = `<p class="tm-mine">You're not in a team yet. Make one and share its code, or join a teammate's with theirs.${until}</p>
        <div class="tm-join"><input type="text" class="tm-in" placeholder="A team's code" autocomplete="off" spellcheck="false" maxlength="12" aria-label="A team's code"><button type="button" class="hb-btn" data-tm-act="join">Join</button></div>`;
      acts = `<button type="button" class="hb-btn" data-tm-act="create">Make a Team</button>`;
    } else {
      html = `<p class="tm-mine">You're not in a team yet. ${S.mode === "students" ? `${closed} ` : ""}Your instructors will put you in one.</p>`;
    }
    box.innerHTML = `${html}<p class="rq-err tm-err"></p>`;
    btns().innerHTML = acts; if (!acts) btns().remove();
    const err = box.querySelector(".tm-err"), go = (what, body) => call(what, { set: S.id, ...body }).then(draw).catch(e => { err.textContent = e.message; });
    function wire() { row.querySelectorAll("[data-tm-act]").forEach(b => { b.onclick = () => {
      err.textContent = "";
      const a = b.dataset.tmAct;
      if (a === "join") { const v = box.querySelector(".tm-in").value.trim(); if (!v) { err.textContent = "Type the code your teammate gave you."; return; } go("join", { code: v }); }
      if (a === "create") go("create", {});
      if (a === "leave") { btns().innerHTML = `<button type="button" class="hb-btn" data-tm-act="leave-yes">Leave ${esc(t.name)}</button><button type="button" class="hb-btn" data-tm-act="back">Stay</button>`;
        if (t.size === 1) err.textContent = "You're the only one in it, so the team goes."; wire(); }
      if (a === "leave-yes") go("leave", {});
      if (a === "back") draw(d);
      if (a === "rename") { box.querySelector(".tm-mine").innerHTML = `<span class="tm-join"><input type="text" class="tm-name" value="${esc(t.name)}" maxlength="40" aria-label="Your team's name"></span>`;
        btns().innerHTML = `<button type="button" class="hb-btn" data-tm-act="rename-yes">Save</button><button type="button" class="hb-btn" data-tm-act="back">Cancel</button>`; wire();
        const n = box.querySelector(".tm-name"); n.focus(); n.select(); n.addEventListener("keydown", e => { if (e.key === "Enter") row.querySelector('[data-tm-act="rename-yes"]').click(); if (e.key === "Escape") draw(d); }); }
      if (a === "rename-yes") { const v = box.querySelector(".tm-name").value.trim(); if (!v) { err.textContent = "Give your team a name."; return; } if (v === t.name) return draw(d); go("rename", { name: v }); }
    }; }); }
    wire();
    const inp = box.querySelector(".tm-in"); if (inp) inp.addEventListener("keydown", e => { if (e.key === "Enter") row.querySelector('[data-tm-act="join"]').click(); });
  };
  if (got) return draw(got);
  fetch(`${root.dataset.api}/teams?e=${encodeURIComponent(id)}`, { credentials: "same-origin" }).then(r => r.json().then(d => (r.ok ? d : Promise.reject(new Error(d.error || "")))))
    .then(draw).catch(e => { box.innerHTML = `<small>${esc(e.message || "Your team couldn't be loaded. Try again in a moment.")}</small>`; });
}
// A signed-in student's alternate sitting, once they're in one: under Accommodations on the test's page.
function mySitting(u) {
  fetch(`${root.dataset.api}/accommodation?e=${encodeURIComponent(u.id)}`, { credentials: "same-origin" }).then(r => (r.ok ? r.json() : null)).then(d => {
    const el = document.querySelector(".ec-mysit"); if (!el || !d || !d.mySitting) return;
    const x = (d.sittings || []).find(y => y.id === d.mySitting); if (!x) return;
    el.hidden = false; el.innerHTML = `<b>You're writing it at the alternate sitting:</b> ${esc(x.text)}`;
  }).catch(() => {});
}
// Request Accommodation, at the top of an evaluation's card: when students can ask (until its deadline).
// Why accommodation requests for an evaluation are closed ("" while they're open): its marks are out, or its deadline has passed.
function accomShut(e) {
  const a = e.accom || {}; if (!asksAny(e)) return "";
  if (e.released || (D.viewer.marks || {})[e.id]) return "Requests are closed because the marks have been released.";
  const by = a.by ? new Date(`${a.by}T${a.byTime || "23:59"}`) : null;
  if (by && !isNaN(by) && by < new Date()) return `Requests are closed because the deadline (${day(a.by, true)}, ${a.byTime || "23:59"}) has passed.`;
  return "";
}
function requestBtn(e) {
  if (!asksAny(e)) return "";
  if (accomShut(e)) return `<button type="button" class="hb-btn" disabled>Requests Closed</button>`;
  return D.viewer.signedIn ? `<a class="hb-btn" href="#request/${encodeURIComponent(e.id)}">${PLUS}Request an Accommodation</a>` : `<a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign in to Request an Accommodation</a>`;
}

// ── The Kit, on the course page (as in Lectern: docs/ui-patterns.md): a list is rows in one box, its first row the
// count (with its tools on the right); a row is an icon, a serif title and a grey line, things on the right. ──
const KL = {
  list: (count, tools, rows, empty = "") => `<div class="kl">${count != null ? `<div class="kl-count"><span>${count}</span>${tools ? `<div class="kl-tools">${tools}</div>` : ""}</div>` : ""}${rows || (empty ? `<div class="kl-empty">${empty}</div>` : "")}</div>`,
  row: ({ ic = "", title, meta = "", right = "", href = "", go = "", cls = "" }) => {
    const inner = `${ic ? `<span class="kl-ic">${ic}</span>` : ""}<span class="kl-main"><span class="kl-t">${title}</span>${meta ? `<span class="kl-m">${meta}</span>` : ""}</span>${right ? `<span class="kl-r">${right}</span>` : ""}`;
    return href ? `<a class="kl-row${cls ? ` ${cls}` : ""}" href="${href}">${inner}</a>`
      : `<div class="kl-row${cls ? ` ${cls}` : ""}"${go ? ` data-go="${go}" role="link" tabindex="0"` : ""}>${inner}</div>`;
  },
  head: (title, sub = "", right = "", cls = "") => `<div class="kl-ghead${cls ? ` ${cls}` : ""}"><span class="kl-gt">${title}</span>${sub ? `<span class="kl-gs">${sub}</span>` : ""}${right ? `<span class="kl-gr">${right}</span>` : ""}</div>`,
  pill: (t, tone = "") => `<span class="kl-pill${tone ? ` ${tone}` : ""}">${t}</span>`,
  more: (n, what, act) => `<button type="button" class="kl-more" data-more="${act}">And ${n} more ${what}</button>`,
  link: (t, h) => `<a class="kl-link" href="${h}">${esc(t)}${CHEV}</a>`,
  sec: (title, help, inner) => `<section class="ks"><h2 class="ks-h">${esc(title)}</h2>${help ? `<p class="ks-help">${help}</p>` : ""}${inner}</section>`,
};
const titleOf = u => `${esc(u.name || u.title || "Evaluation")}${u.title && u.name && u.title !== u.name ? `<span class="of"> / ${esc(u.title)}</span>` : ""}`;
const worthText = (u, group) => group ? `Worth ${fmtW(group.weight / Math.max(1, group.keep))}% of your grade if it's among the best ${group.keep}` : u.weight != null ? `Worth ${fmtW(u.weight)}% of your grade` : "";
const daysTo = s => { const d = fromIso(s), t = fromIso(today()); return d && t ? Math.round((d - t) / 864e5) : null; };
const leftText = n => n == null ? "" : n <= 0 ? "Today" : n === 1 ? "Tomorrow" : `${n} days left`;
const timeOfStamp = t => (/(\d{1,2}:\d\d)/.exec(t || "") || [])[1] || "";
const firstOf = () => String((D.viewer && D.viewer.first) || "").trim();
const hello = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const LOCK_SM = `<span class="kl-lock" title="Sign in to see this">${LOCK}</span>`;

// ── Home: hello (or, signed out, the course and Sign In); Latest (the newest announcements, then this week);
// the course's three parts as cards; and about the course: the teaching team, the sections and their week
// (a calendar, with this week's changes), the rules. ──
const CAL_IC = svg('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>');
const XS = svg('<path d="M6 6l12 12M18 6 6 18"/>');
const MAIL_IC = svg('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>');
const CLOCK_IC = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>');
const CHAT_IC = svg('<path d="M4 5h16v11H9l-5 4z"/>');
const plainText = s => String(s || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>]+/g, "").replace(/\s+/g, " ").trim();
const dayLong = d => (fromIso(d) || new Date()).toLocaleDateString("en-CA", { weekday: "short", month: "short", day: "numeric" });
const addIso = (d, n) => { const x = fromIso(d); x.setDate(x.getDate() + n); return iso(x); };
// The newest announcements, three (and how many more).
function homeAnns() {
  if (!tab("announcements")) return "";
  if (!open("announcements")) return KL.list("Announcements", "", "", `${LOCK_SM} Sign in to see the announcements.`);
  const items = (data("announcements").items || []).slice().sort((x, y) => annTime(y) - annTime(x));
  if (!items.length) return KL.list("Announcements", "", "", "No announcements yet.");
  const n = unread();
  const rows = items.slice(0, 3).map(a => `<div class="kl-msg kh-msg${isNew(a) ? " new" : ""}"${note(a)}${annGo(a)}><span class="kl-msg-ic">${MEGAPHONE}</span><div class="kl-msg-b"><p class="kl-msg-h"><span>${esc(stampText(a.date))}</span>${isNew(a) ? KL.pill("New", "gold") : ""}${groupTag(a.groups)}</p>
    ${a.title ? `<h3>${esc(a.title)}</h3>` : ""}<p class="kh-clip">${esc(plainText(a.body))}</p></div></div>`).join("");
  const more = items.length > 3 ? `<a class="kl-more" href="#announcements">And ${items.length - 3} more announcement${items.length - 3 === 1 ? "" : "s"}</a>` : "";
  return KL.list(`Announcements${n ? ` · ${n} new` : ""}`, "", rows + more);
}
// This week's calendar changes (calendar.json): a section's meeting cancelled or moved, a one-off added. For a
// student in sections, theirs (and their instructors' times to chat); otherwise all of them.
function calChanges(from, to) {
  const a = data("about") || {}, cal = a.calendar || {}, G = a.groups || [], T = a.team || [], out = [];
  const me = D.viewer.role === "student" && G.some(g => g.mine);
  const find = ref => { const [k, id, tid] = String(ref || "").split(":");
    if (k === "g") { const g = G.find(x => x.id === id), x = g && (g.items || []).find(y => y.id === tid); return x ? { kind: g.kind, title: g.name, x, mine: !!g.mine } : null; }
    if (k === "p") { const p = T.find(y => y.pid === id), x = p && (p.times || []).find(y => y.id === tid); return x ? { kind: "office", title: `Available to chat · ${p.name}`, x, mine: !!x.mine } : null; }
    return null; };
  (cal.changes || []).forEach(c => { const b = find(c.ref); if (!b || (me && !b.mine)) return;
    const on = c.date >= from && c.date <= to, there = c.to && c.to.date >= from && c.to.date <= to; if (!on && !there) return;
    out.push({ d: c.kind === "move" && there ? c.to.date : c.date, t: c.kind === "move" ? c.to.start : b.x.start, ic: c.kind === "cancel" ? XS : CAL_IC, kick: c.kind === "cancel" ? "Cancelled this week" : "Moved this week", title: b.title, kind: b.kind,
      when: c.kind === "cancel" ? `Not on ${dayLong(c.date)} at ${b.x.start}. Back as usual next week.` : `${dayLong(c.to.date)} · ${c.to.start}${c.to.end ? ` to ${c.to.end}` : ""}${c.to.where ? ` · ${[c.to.where, c.to.room].filter(Boolean).join(", ")}` : ""}, instead of ${dayLong(c.date)} at ${b.x.start}` }); });
  (cal.events || []).forEach(e => { if (e.date < from || e.date > to) return;
    out.push({ d: e.date, t: e.start, ic: KIND_ICON[e.kind] || (e.kind === "office" ? CHAT_IC : CAL_IC), kick: "This week only", title: e.title || "An extra session", kind: e.kind,
      when: `${dayLong(e.date)} · ${e.start}${e.end ? ` to ${e.end}` : ""}${e.where ? ` · ${[e.where, e.room].filter(Boolean).join(", ")}` : ""}` }); });
  return out;
}
// An activity's files, as Lectern's week says it: how many (a paperclip), not each one (they're on its page).
const CLIP = svg('<path d="m21 11-8.6 8.6a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7l-8.6 8.6a1.7 1.7 0 0 1-2.4-2.4L15.5 7"/>');
const nFiles = c => { const n = (c.files || []).filter(f => href(f.url)).length; return n ? `<p class="kh-meta"><span class="kh-files">${CLIP}${n} file${n === 1 ? "" : "s"}</span></p>` : ""; };
// This week: its head (its number in a circle), then each activity, what's due, and the calendar's changes, by day.
// A week's activities and evaluations, as Lectern's Activities lists them: each its type's icon, its type small
// above its title, when, a line of its description, and how many files. (Home's This Week, and Activities.)
const actRow = c => { const kk = kindOf(c), D0 = datesOf(c);
  return `<div class="kh-wi" ${c.id ? `data-go="#activity/${encodeURIComponent(c.id)}" role="link" tabindex="0"` : ""}><span class="kh-wic">${KIND_ICON[kk]}</span><div class="kh-wb"><p class="kh-wk">${esc(KIND_NAME[kk])}${c.contFrom ? ` · Continued from ${esc(c.contFrom)}` : ""}${groupTag(c.groups)}</p>
    <h3>${esc(c.title || c.label || "Untitled")}</h3>${D0.length ? `<p class="kh-ww">${esc(D0.map(stampText).join(" · "))}</p>` : ""}${c.description ? `<p class="kh-clip">${esc(plainText(c.description))}</p>` : ""}${nFiles(c)}</div></div>`; };
const evWeekRow = e => { const mine = D.viewer.role === "student" && !(D.viewer.marks || {})[e.id];
  return `<a class="kh-wi${isDue(e) && mine ? " due" : ""}" href="#evaluation/${encodeURIComponent(e.id)}"><span class="kh-wic">${EV_ICON[evType(e)]}</span><div class="kh-wb"><p class="kh-wk">${isDue(e) ? "Due" : esc(EV_NAME[evType(e)] || "Evaluation")}</p>
    <h3>${titleOf(e)}</h3><p class="kh-ww">${esc(evWhen1(e))}</p></div></a>`; };
// A week's head: its number in a circle (this week's filled), its name, and its dates, topic and how many activities.
const weekHead = (w, k, now, go) => `<div class="kh-wh${now ? " now" : ""}"${go ? ` data-go="${go}" role="link" tabindex="0"` : ""}><span class="kh-wn">${k || "·"}</span><div><b>${esc(w.label || `Week ${k}`)}</b><span>${esc([w.dates, w.topic, `${(w.cards || []).length} activit${(w.cards || []).length === 1 ? "y" : "ies"}`].filter(Boolean).join(" · "))}</span></div>${now ? KL.pill("This week", "gold") : ""}</div>`;
// This week: its head, then each activity, what's due, and the calendar's changes, by day.
function homeWeek(w) {
  const s = weekSpan(w); if (!s) return "";
  const R = realWeeks(), k = R.findIndex(x => x.i === w.i) + 1, now = w.i === thisWeek();
  const items = [];
  cardsIn(w).forEach(c => { const D0 = datesOf(c); items.push({ d: isoOfStamp(D0[0] || "") || s[1], t: timeOfStamp(D0[0] || ""), h: actRow(c) }); });
  if (open("evaluations")) evalsIn(w).filter(e => !e.makeupFor).forEach(e => items.push({ d: e.date, t: e.time || "", h: evWeekRow(e) }));
  calChanges(s[0], s[1]).forEach(x => items.push({ d: x.d, t: x.t || "", h: `<div class="kh-wi kh-ch"><span class="kh-wic">${x.ic}</span><div class="kh-wb"><p class="kh-wk">${esc(x.kick)}</p><h3>${esc(x.title)}</h3><p class="kh-ww">${esc(x.when)}</p></div></div>` }));
  items.sort((a, b) => `${a.d}${a.t || "99"}`.localeCompare(`${b.d}${b.t || "99"}`));
  return KL.list(`${now ? "This Week" : "Coming Up"}${R.length && k ? ` · Week ${k} of ${R.length}` : ""}`, "", weekHead(w, k, now, "") + (items.map(x => x.h).join("") || `<div class="kl-empty">${w.noClass ? "No class this week." : "Nothing on this week."}</div>`));
}
// The course's parts, three cards (a lock: sign in to see it).
function homeCards() {
  const v = D.viewer, me = v.role === "student" && !v.preview, A = ((data("announcements") || {}).items || []).length, n = unread(), R = realWeeks();
  const acts = R.reduce((k, w) => k + (w.cards || []).length, 0), k = R.findIndex(x => x.i === thisWeek()) + 1, E = allEvals().filter(e => !e.makeupFor).length;
  const SF = v.sofar, M = Object.keys(v.marks || {}).length;
  const tile = (id, tb, ic, title, sub, fact, corner) => !tab(tb) ? "" : `<a class="kh-tile" href="#${id}"><span class="kh-tt"><span class="kh-tic">${ic}</span>${open(tb) ? corner || "" : LOCK_SM}</span><span class="kh-tn">${esc(title)}</span><span class="kh-ts">${esc(sub)}</span><span class="kh-tf">${esc(open(tb) ? fact : "Sign in to see it")}</span></a>`;
  const T = [tile("announcements", "announcements", MEGAPHONE, "Announcements", "News for the class, newest first.", me && n ? `${n} new` : `${A} announcement${A === 1 ? "" : "s"}`, me && n ? KL.pill(`${n} new`, "gold") : ""),
    tile("activities", "lectures", KIND_ICON.lecture, "Activities", "The term, week by week: lectures, tutorials and labs, with their files.", `${k ? `Week ${k} of ${R.length}` : `${R.length} week${R.length === 1 ? "" : "s"}`} · ${acts} activit${acts === 1 ? "y" : "ies"}`),
    tile("evaluations", "evaluations", EV_ICON.assignment, "Evaluations", me ? "When each one is, what it's worth, and your mark once it's released." : "When each one is, and what it's worth.",
      me && SF && SF.current != null ? `${fmtW(Math.round(SF.current * 10) / 10)}% so far · ${M} released` : `${E} evaluation${E === 1 ? "" : "s"}`)].filter(Boolean);
  return T.length ? `<div class="kh-tiles">${T.join("")}</div>` : "";
}
// About the course, on Home: the teaching team, the sections (yours first) and their week, the rules.
function homeAbout() {
  if (!open("about")) return "";
  const a = data("about") || {}, G = a.groups || [], T = a.team || [], signed = D.viewer.signedIn;
  const ROLE = { coordinator: "Coordinator", instructor: "Instructor", ta: "TA", staff: "Staff" };
  const ini = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  const h = (t, help) => `<h3 class="kh-ah">${esc(t)}</h3>${help ? `<p class="kh-ahelp">${esc(help)}</p>` : ""}`;
  const team = T.map(p => { const sec = (p.sections || []).map(id => (G.find(g => g.id === id) || {}).name).filter(Boolean), chat = (p.times || []).filter(x => x.kind === "office" && x.day);
    const chatLine = chat.length ? `<span class="kh-chat">${CLOCK_IC}Available to chat ${esc(chat.map(x => `${DAY3[x.day]} ${x.start}${x.where || p.office ? ` · ${x.where || p.office}` : ""}`).join("; "))}</span>` : "";
    return KL.row({ ic: `<span class="kh-av${p.mine ? " mine" : ""}">${esc(ini(p.name))}</span>`, title: esc(p.name), meta: esc([p.email, sec.join(", ")].filter(Boolean).join(" · ")) + chatLine,
      right: `${KL.pill(ROLE[p.role] || "", p.lead ? "gold" : "")}${p.email ? `<a class="kh-mail" href="mailto:${esc(p.email)}" aria-label="Email ${esc(p.name)}" title="Email ${esc(p.name)}">${MAIL_IC}</a>` : ""}` }); }).join("");
  const RULE = svg('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>');
  const rules = (a.rules || []).filter(r => r.title || r.text).map(r => `<div class="kh-rule"><span class="kh-wic">${RULE}</span><div>${r.title ? `<b>${esc(r.title)}</b>` : ""}${r.text ? `<div class="hs-body">${markdown(r.text)}</div>` : ""}</div></div>`).join("");
  const anyCal = G.some(g => (g.items || []).length) || T.some(p => (p.times || []).some(x => x.kind === "office"));
  if (anyCal) setTimeout(homeCal, 0);
  return `<div class="kh-about">
    ${T.length ? `${h("Teaching Team")}${KL.list(`${T.length} ${T.length === 1 ? "person" : "people"}`, "", team)}` : ""}
    ${h("Course Calendar", `Every week of the term: the sections and when the teaching team is available to chat.${anyCal && signed && G.some(g => g.mine) ? " Yours are in yellow." : ""}`)}${anyCal ? `<div class="kl kh-cal"><div id="kh-cal"></div></div>` : KL.list(null, "", "", "No times yet.")}
    ${rules ? `${h("Course Rules")}<div class="kh-rules">${rules}</div>` : ""}
    ${a.description && D.viewer.signedIn ? `${h("About the Course")}<div class="hs-body kh-desc">${markdown(a.description)}</div>` : ""}</div>`;
}
// The week's calendar (static/js/calendar.js draws it): this week, with its changes; a student's own in yellow.
function homeCal() {
  const box = document.getElementById("kh-cal"); if (!box) return;
  const a = data("about") || {};
  import("/static/js/calendar.js").then(C => {
    if (!document.getElementById("kh-cal")) return;
    const signed = D.viewer.signedIn, base = C.weekly(a.groups || [], (a.team || []).map(p => ({ ...p, times: (p.times || []).map(x => ({ ...x, mine: signed && !!x.mine })) })));
    if (!signed) base.forEach(b => { b.mine = false; });
    const td = today(), mon = C.mondayOf(td);
    box.innerHTML = C.weekHTML(C.weekEvents(base, a.calendar || {}, mon), { monday: mon, today: td });
  }).catch(() => { box.innerHTML = ""; });
}
// This week's card, even when there's nothing on: why (the term hasn't started, it's over, or it's a break).
function weekCard(w) {
  if (!tab("lectures")) return "";
  if (!open("lectures")) return KL.list("This Week", "", "", `${LOCK_SM} Sign in to see this week's activities.`);
  const got = w && weekSpan(w) ? homeWeek(w) : "";
  if (got) return got;
  const R = realWeeks().filter(x => x.start), td = today(), first = R[0], last = R[R.length - 1];
  const why = !R.length ? "The weeks will appear here." : first.start > td ? `The term starts ${first.dates ? `with ${first.label || "Week 1"}, ${first.dates}` : "soon"}.` : last && (last.end || last.start) < td ? "The term is over." : "No class this week.";
  return KL.list("This Week", "", "", why);
}
function homePage() {
  const c = D.course, v = D.viewer, a = data("about") || {}, signed = v.signedIn;
  const w = open("lectures") ? (realWeeks().find(x => x.i === thisWeek()) || realWeeks().find(x => x.start && x.start >= today()) || null) : null;
  const latest = [homeAnns(), weekCard(w)].filter(Boolean);
  const L = latest.length ? `<h2 class="kh-h2">Latest</h2><div class="kh-latest">${latest.join("")}</div>` : "";
  const rest = `${L}${homeCards()}${homeAbout()}`;
  document.title = [c.code, c.title].filter(Boolean).join(": ") || "Course page";
  if (!signed) {
    const desc = a.description ? `<div class="kh-lede hs-body">${markdown(a.description)}</div>` : "";
    const ask = D.signInButton === false ? "" : `<div class="kh-ask"><span class="kh-ask-ic">${svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>')}</span><div><b>In the course?</b><span>Sign in with your school email for your sections, your marks, what's due and the discussion.</span></div><a class="hb-btn" href="${esc(D.signIn || D.lectern)}">Sign In</a></div>`;
    return `<h1 class="kh-hi">${esc(c.title || c.code || "Course page")}</h1>${desc}${ask}${rest}`;
  }
  // Signed in: hello, and today in a sentence (what's on, and what's due next).
  const td = today(), tdCards = w ? cardsIn(w).flatMap(x => datesOf(x).filter(t => isoOfStamp(t) === td).map(t => ({ x, t: timeOfStamp(t) }))).sort((p, q) => (p.t || "").localeCompare(q.t || "")) : [];
  const next = allEvals().filter(e => !e.makeupFor && e.date && e.date >= td && !((v.marks || {})[e.id])).sort((p, q) => `${p.date}${p.time}`.localeCompare(`${q.date}${q.time}`))[0];
  const bits = [];
  if (tdCards.length) bits.push(`You have <b>${esc(tdCards[0].x.title || tdCards[0].x.label || "a class")}${tdCards[0].t ? ` at ${esc(tdCards[0].t)}` : ""}</b> today`);
  if (next) { const n = daysTo(next.date); bits.push(`${bits.length ? "and " : ""}<b>${esc(next.name)} ${isDue(next) ? "is due" : "is"} ${n <= 0 ? "today" : n === 1 ? "tomorrow" : n < 7 ? `on ${fromIso(next.date).toLocaleDateString("en-CA", { weekday: "long" })}` : `on ${esc(day(next.date))}`}</b>`); }
  const line = bits.length ? `${bits.join(", ")}.` : "Nothing on today.";
  return `<h1 class="kh-hi">${hello()}${firstOf() ? `, ${esc(firstOf())}` : ""}.</h1><p class="kh-lede">${line}</p>${rest}`;
}

// A group's head, as Lectern's: GROUP OF TESTS (its members' type), its name, and what it's worth.
const PLURAL = { assignment: "Assignments", test: "Tests", exam: "Exams", project: "Projects", lab: "Labs", other: "Evaluations" };
const groupHead = u => { const T = [...new Set((u.members || []).map(evType))], each = u.weight / Math.max(1, u.keep);
  return `<a class="kh-gh" href="#evaluation/${encodeURIComponent(u.id)}"><span class="kh-wic">${EV_ICON.group}</span><div class="kh-wb"><p class="kh-wk">Group of ${esc(T.length === 1 ? PLURAL[T[0]] || "Evaluations" : "Evaluations")}</p><h3>${esc(u.name)}</h3>
    <p class="kh-ww">Worth ${fmtW(u.weight)}% of your grade: the best ${u.keep} of ${u.count} count, ${fmtW(Math.round(each * 100) / 100)}% each.</p></div></a>`; };
// Evaluations: every one, under its group's or type's head, with what it's worth; signed in, your mark on the right
// (Released) or Pending. Each opens its page (its sessions, files, discussion and requests).
const ST_WORD = { missed: "Not submitted", aiv: "Academic integrity issue", excused: "Excused", deferred: "Deferred" };
function evalsPage() {
  if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
  const v = D.viewer, me = v.role === "student" && !v.preview, M = v.marks || {}, U = data("evaluations").units || [], MK = allEvals().filter(x => x.makeupFor);
  const mark = e => { const m = M[e.id], t = e.total;
    if (m && m.status) return `<span class="km"><b class="st">${esc(ST_WORD[m.status] || m.status)}</b></span>`;
    if (m && m.pts != null) { const p = t ? Math.round(m.pts / t * 1000) / 10 : null;
      return `<span class="km"><b class="${p == null ? "" : p >= 80 ? "hi" : p >= 60 ? "mid" : "lo"}">${p != null ? `${fmtW(p)}%` : fmtW(m.pts)}</b><small>${fmtW(m.pts)} / ${t ? fmtW(t) : "?"}</small></span>`; }
    return me ? `<span class="km"><b class="none">—</b></span>` : ""; };
  const state = e => (!me ? "" : M[e.id] ? "Released" : "Pending");
  const row = (e, group, mk) => KL.row({ ic: EV_ICON[evType(e)], title: mk ? `${titleOf(e)}<span class="of"> · makeup for ${esc(mk.name)}</span>` : titleOf(e),
    meta: esc([state(e), !M[e.id] ? evWhen1(e) : "", mk ? "" : worthText(e, group)].filter(Boolean).join(" · ")), right: mark(e), href: `#evaluation/${encodeURIComponent(e.id)}`, cls: [me ? `st-${M[e.id] ? "rel" : "pend"}` : "", group ? "in" : ""].filter(Boolean).join(" ") });
  const one = (e, group) => row(e, group) + MK.filter(x => x.makeupFor === e.id).map(x => row(x, group, e)).join("");
  const rows = U.map(u => u.kind === "group"
    ? groupHead(u) + (u.members || []).map(m => one(m, u)).join("")
    : one(u)).join("");
  const seg = me ? `<span class="kl-seg" role="group" aria-label="Show">${[["all", "All"], ["rel", "Released"], ["pend", "Pending"]].map(([k, l], i) => `<button type="button" data-evf="${k}" aria-pressed="${i === 0}">${l}</button>`).join("")}</span>` : "";
  const SF = v.sofar, sofar = me && SF && SF.current != null ? `<div class="km-big"><b>${fmtW(Math.round(SF.current * 10) / 10)}%</b><small>${SF.final ? "Your course grade" : "Your grade so far"}</small></div>` : "";
  const n = allEvals().length;
  return `${path([["Evaluations"]])}<header class="hs-head kh-phead"><div><h1>Evaluations</h1><p>When each one is and what it's worth${me ? ", with your mark once it's released" : ""}. A group, like Quizzes, counts its best few. Open one for its sessions, files and discussion.</p></div>${sofar}</header>
    <div class="kh-evs">${KL.list(`${n} evaluation${n === 1 ? "" : "s"}`, seg, rows, "The marking scheme will appear here.")}</div>`;
}
document.addEventListener("click", e => {   // Evaluations' All / Released / Pending
  const b = e.target.closest("[data-evf]"); if (!b) return;
  const k = b.dataset.evf, box = b.closest(".kl");
  box.querySelectorAll("[data-evf]").forEach(x => x.setAttribute("aria-pressed", String(x === b)));
  box.querySelectorAll(".kl-row").forEach(r => { r.hidden = k !== "all" && !r.classList.contains(`st-${k}`); });
  box.querySelectorAll(".kh-gh").forEach(h => { let x = h.nextElementSibling, any = false; while (x && x.classList.contains("in")) { if (!x.hidden && x.classList.contains("kl-row")) any = true; x = x.nextElementSibling; } h.hidden = !any; });
});

// Activities: as Lectern's: one list, each week a tinted head (its number in a circle) with its activities and
// evaluations under it; a divider, a grey row. This week first, then the weeks before it, then the ones to come;
// three at first, then And N more weeks.
function activitiesPage() {
  if (!open("lectures")) return lockedPage("lectures", "Activities");
  const now = thisWeek(), R = realWeeks(), L = weeks(), k = Math.max(0, L.findIndex(w => w.i === now));
  const order = now == null ? L : [...L.slice(0, k + 1).reverse(), ...L.slice(k + 1)];   // (breaks too, where they fall)
  const week = w => {
    if (w.isBreak) return `<div class="kh-break"><b>${esc(w.label || "Break")}</b></div>`;
    const evs = open("evaluations") ? evalsIn(w).filter(e => !e.makeupFor) : [], cards = cardsIn(w);
    return weekHead(w, R.findIndex(x => x.i === w.i) + 1, w.i === now, `#week/${w.i}`)
      + cards.map(actRow).join("") + evs.map(evWeekRow).join("")
      + (!cards.length && !evs.length ? `<div class="kh-wnone">${w.noClass ? "No class this week." : "Nothing yet."}</div>` : "");
  };
  let cut = 0, seen = 0; while (cut < order.length && seen < 3) { if (!order[cut].isBreak) seen++; cut++; }   // three weeks at first
  const shown = order.slice(0, cut).map(week).join(""), rest = order.slice(cut), nRest = rest.filter(w => !w.isBreak).length;
  const hiddenWeeks = rest.length ? `<div class="kl-rest" hidden>${rest.map(week).join("")}</div>${nRest ? KL.more(nRest, nRest === 1 ? "week" : "weeks", "weeks") : ""}` : "";
  const n = R.reduce((a, w) => a + (w.cards || []).length, 0);
  return `${path([["Activities"]])}<header class="hs-head kh-phead"><h1>Activities</h1><p>The term's weeks, and each week's lectures, tutorials and labs, with their files and links.</p></header>
    <div class="kh-acts">${KL.list(`${R.length} week${R.length === 1 ? "" : "s"} · ${n} activit${n === 1 ? "y" : "ies"}`, "", shown + hiddenWeeks, "The weeks will appear here.")}</div>`;
}
document.addEventListener("click", e => {   // And N more weeks
  const b = e.target.closest("[data-more]"); if (!b) return;
  const r = b.previousElementSibling; if (r && r.classList.contains("kl-rest")) { r.hidden = false; b.remove(); }
});

// ── Pages ────────────────────────────────────────────────────────────
const PAGES = {
  home() {
    const c = D.course, a = data("about"), out = [];
    const shown = new Set();   // what has a See all link already (it isn't listed again below)
    // The newest announcement in full, then this week opened (the first week, before the term starts).
    if (open("announcements")) {
      const items = (data("announcements").items || []).slice().sort((x, y) => annTime(y) - annTime(x));
      if (items.length) { out.push(`<section class="hs-sec">${annCard(items[0])}<div class="hs-list hs-after">${linkRow("announcements", "All Announcements", unread() > (isNew(items[0]) ? 1 : 0) ? `${unread() - (isNew(items[0]) ? 1 : 0)} more new · ${items.length} in all, newest first.` : `${items.length} announcement${items.length === 1 ? "" : "s"}, newest first.`)}</div></section>`); shown.add("announcements"); }
    }
    if (open("lectures")) {
      const now = thisWeek(), w = realWeeks().find(x => x.i === now) || realWeeks()[0];
      if (w) { out.push(`<section class="hs-sec">${weekOpen(w, now)}<div class="hs-list hs-after">${linkRow("activities", "All Weeks", "The term, week by week: lectures, tutorials and labs, with their files.", "lectures")}</div></section>`); shown.add("activities"); }
    }
    // Then everything else, each a page of its own.
    const more = [
      ["announcements", "Announcements", "News for the class, newest first."],
      ["activities", "Activities", "The term, week by week: lectures, tutorials and labs, with their files.", "lectures"],
      ["evaluations", "Evaluations", "Every evaluation, its weight and when it is."],
      ["marks", "My Marks", "Your mark on each evaluation, once it's out.", "evaluations"],
      ["about", "About the Course", "The teaching team, class times and when they're available to chat, and the course's rules."],
      ["accommodations", "My Requests", "Your accommodation and remark requests, and what was decided."],
    ].filter(([id, , , t]) => tab(t || id) && !shown.has(id));
    if (more.length) out.push(`<section class="hs-sec"><div class="hs-list">${more.map(([id, t, s, tb]) => linkRow(id, t, s, tb)).join("")}</div></section>`);
    document.title = [c.code, c.title].filter(Boolean).join(": ") || "Course page";
    return out.join("");
  },
  announcements() {
    if (!open("announcements")) return lockedPage("announcements", "Announcements");
    const items = (data("announcements").items || []).slice().sort((a, b) => annTime(b) - annTime(a));
    // The title, then each announcement a card of its own, newest first.
    return `${path([["Announcements"]])}${head("Announcements", "News for the class, newest first.")}
      ${items.length ? `<div class="hs-cards">${items.map(annItem).join("")}</div>` : `<p class="hs-empty">No announcements yet.</p>`}`;
  },
  activities() {
    if (!open("lectures")) return lockedPage("lectures", "Activities");
    // The title, then the term's weeks, a card each.
    const now = thisWeek();
    const rows = weeks().map(w => w.isBreak ? `<div class="wk-item wk-break">${esc(w.label || "Break")}</div>`
      : `<a class="wk-item wk-link hs-wk${w.i === now ? " wk-now" : ""}" href="#week/${w.i}"><span class="hs-num${w.i === now ? " on" : ""}"${w.i === now ? ' title="This week"' : ""}>${esc(weekNum(w))}</span><div class="wk-b"><p class="hs-kick">${esc(w.label || "Week")}</p><h3>${esc(w.topic || w.label || "Week")}</h3>${w.dates ? `<p class="wk-when">${esc(w.dates)}</p>` : ""}</div>${CHEV}</a>`).join("");
    return `${path([["Activities"]])}${head("Activities", "The term, week by week: open a week for its lectures, tutorials and labs, their files, and what's due.")}
      ${rows ? `<div class="hs-cards">${rows}</div>` : `<p class="hs-empty">The weeks will appear here.</p>`}`;
  },
  week(arg) {
    if (!open("lectures")) return lockedPage("lectures", "Activities");
    const w = weeks().find(x => String(x.i) === String(arg) && !x.isBreak);
    if (!w) return PAGES.activities();
    const now = thisWeek() === w.i, R = realWeeks(), k = R.indexOf(w), prev = R[k - 1], next = R[k + 1];
    const evs = open("evaluations") ? evalsIn(w) : [], anns = open("announcements") ? annsIn(w) : [];
    const sub = [w.dates, w.topic].filter(Boolean).map(esc).join(" · ") + (now ? ` <span class="hs-tag">This week</span>` : "");
    // One card, as an evaluation's page is: the week at the top, then its activities, what's due, and its
    // announcements, each a row (no cards inside the card).
    const item = (ic, kick, title, when, rest = "", go = "") => `<div class="wk-item${go ? " wk-go" : ""}"${go ? ` data-go="${go}" role="link" tabindex="0" title="Open it: its discussion too"` : ""}><span class="hs-ic">${ic}</span><div class="wk-b"><p class="hs-kick">${kick}</p><h3>${esc(title)}</h3>${when ? `<p class="wk-when">${esc(when)}</p>` : ""}${rest}</div>${go ? CHEV : ""}</div>`;
    const acts = cardsIn(w).map(c => { const k = kindOf(c), anns = c.id && !c.contFrom ? annsOn(`act:${c.id}`) : [];
      return item(KIND_ICON[k], `${esc(KIND_NAME[k])}${c.contFrom ? ` · Continued from ${esc(c.contFrom)}` : ""}${groupTag(c.groups)}`, c.title || c.label || "Untitled", datesOf(c).map(stampText).join(" · "),
        `${c.description ? `<div class="hs-body">${markdown(c.description)}</div>` : ""}${filesHTML(c.files) || soonOf(c)}${anns.length ? `<div class="hs-on">${anns.map(annMini).join("")}</div>` : ""}`, c.id ? `#activity/${encodeURIComponent(c.id)}` : ""); }).join("");
    const due = evs.map(evItem).join("");
    const an = anns.map(annItem).join("");
    return `<div class="wk-top">${path([["Activities", "#activities"], [w.label || "Week"]])}<nav class="wk-pn" aria-label="Other weeks">${prev ? `<a class="hb-btn" href="#week/${prev.i}" title="${esc(prev.label || "Previous week")}">${svg('<path d="m15 6-6 6 6 6"/>')}Previous</a>` : `<span class="hb-btn wk-off" aria-disabled="true">${svg('<path d="m15 6-6 6 6 6"/>')}Previous</span>`}${next ? `<a class="hb-btn" href="#week/${next.i}" title="${esc(next.label || "Next week")}">Next${svg('<path d="m9 6 6 6-6 6"/>')}</a>` : `<span class="hb-btn wk-off" aria-disabled="true">Next${svg('<path d="m9 6 6 6-6 6"/>')}</span>`}</nav></div>
      <article class="ec-card wk-card">
        <header class="ec-head"><span class="hs-num${now ? " on" : ""}"${now ? ' title="This week"' : ""}>${esc(weekNum(w))}</span><div class="ec-tt"><p class="hs-kick">${esc(w.label || "Week")}</p><h1>${esc(w.topic || w.label || "Week")}</h1>${w.dates ? `<p class="ec-subline">${esc(w.dates)}</p>` : ""}</div></header>
        ${[acts, due, an].filter(Boolean).map(x => `<div class="wk-group"><div class="wk-list">${x}</div></div>`).join("") || `<p class="hs-empty">${w.noClass ? "No class this week." : "No activities this week."}</p>`}
      </article>
`;
  },
  evaluations() {
    if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
    // The title, then each evaluation a card with its weight: a group a tinted card with its own inside it,
    // and a makeup a dashed card under the evaluation it's for.
    const U = data("evaluations").units || [], MK = allEvals().filter(x => x.makeupFor);
    const W = w => (w != null ? `<span class="wk-w">${fmtW(w)}%</span>` : "");
    const row = (e, w, sub, mk) => `<a class="wk-item wk-link hs-ev${sub ? " wk-sub" : ""}${mk ? " mk" : ""}" href="#evaluation/${encodeURIComponent(e.id)}"><span class="hs-ic">${EV_ICON[e.kind === "group" ? "group" : evType(e)]}</span><div class="wk-b"><p class="hs-kick">${esc(e.kind === "group" ? "Group" : mk ? `Makeup for ${mk.name}` : e.name)}</p><h3>${esc(e.kind === "group" ? e.name : e.title || e.name)}</h3>${e.kind === "group" ? `<p class="wk-when">The best ${e.keep} of ${e.count} count, ${fmtW(e.weight / Math.max(1, e.keep))}% each</p>` : evWhen(e) ? `<p class="wk-when">${esc(evWhen(e))}</p>` : ""}</div>${W(w)}${CHEV}</a>`;
    const one = (e, w, sub) => row(e, w, sub) + MK.filter(x => x.makeupFor === e.id).map(x => row(x, null, sub, e)).join("");
    const rows = U.map(u => u.kind === "group" ? `<div class="hs-gcard">${row(u, u.weight)}<div class="hs-cards">${(u.members || []).map(m => one(m, null, true)).join("")}</div></div>` : one(u, u.weight)).join("");
    return `${path([["Evaluations"]])}${head("Evaluations", "Every evaluation, its weight and when it is. Together they make up your course grade.")}
      ${rows ? `<div class="hs-cards">${rows}</div>` : `<p class="hs-empty">The marking scheme will appear here.</p>`}`;
  },
  evaluation(arg) {
    if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
    const f = unitOf(arg); if (!f) return PAGES.evaluations();
    if (UPD && (UPD.items || []).some(x => x.kind === "mark" && x.eval === f.u.id)) setTimeout(() => seenUpd(`eval:${f.u.id}`), 0);   // its mark isn't new any more
    const { u, group } = f, E = data("evaluations");
    if (u.kind === "group") {
      return `${path([["Evaluations", "#evaluations"], [u.name]])}
        <article class="ec-card wk-card">
          <header class="ec-head"><span class="hs-ic ec-ic">${EV_ICON.group}</span><div class="ec-tt"><p class="hs-kick">Group</p><h1>${esc(u.name)}</h1><p class="ec-subline">Worth ${fmtW(u.weight)}% of your grade: the best ${u.keep} of ${u.count} count, ${fmtW(u.weight / Math.max(1, u.keep))}% each.</p></div></header>
          ${u.teams ? `<div class="ec-part">${teamRow(u, null)}</div>` : ""}
          ${(u.members || []).length ? `<div class="wk-group"><div class="wk-list">${u.members.map(evItem).join("")}</div></div>` : ""}
        </article>`;
    }
    return evalCard(u, group, E);
  },
  // One activity (#activity/<id>): its card, and its discussion.
  activity(arg) {
    if (!open("lectures")) return lockedPage("lectures", "Activities");
    const f = findActivity(arg); if (!f) return PAGES.activities();
    const { w, c } = f, k = kindOf(c), anns = c.id ? annsOn(`act:${c.id}`) : [], when = datesOf(c).map(stampText).join(" · ");
    return `${path([["Activities", "#activities"], [w.label || "Week", `#week/${w.i}`], [c.title || c.label || "Activity"]])}
      <article class="ec-card wk-card">
        <header class="ec-head"><span class="hs-ic ec-ic">${KIND_ICON[k]}</span><div class="ec-tt"><p class="hs-kick">${esc(KIND_NAME[k])}${c.contFrom ? ` · Continued from ${esc(c.contFrom)}` : ""}${groupTag(c.groups)}</p><h1>${esc(c.title || c.label || "Untitled")}</h1>${when ? `<p class="ec-subline">${esc(when)}</p>` : ""}</div></header>
        ${c.description ? `<div class="hs-body ec-body">${markdown(c.description)}</div>` : ""}${filesHTML(c.files) || (c.release ? soonOf(c) : "")}
        ${anns.length ? `<div class="wk-group"><div class="wk-list">${anns.map(annItem).join("")}</div></div>` : ""}
        ${dcHere(`act:${c.id}`)}
      </article>`;
  },
  // One post of a discussion (#post/<target>/<id>), on its own page: the way to it is the item it's on.
  post(arg) {
    const t = String(arg || ""), id = decodeURIComponent(location.hash.slice(1)).split("/")[2], [k, x] = [t.slice(0, t.indexOf(":")), t.slice(t.indexOf(":") + 1)];
    let way = null;
    if (k === "eval" && open("evaluations")) { const f = unitOf(x); if (f) way = [["Evaluations", "#evaluations"], [f.u.title || f.u.name || "Evaluation", `#evaluation/${encodeURIComponent(f.u.id)}`]]; }
    if (k === "act" && open("lectures")) { const f = findActivity(x); if (f) way = [["Activities", "#activities"], [f.w.label || "Week", `#week/${f.w.i}`], [f.c.title || f.c.label || "Activity", `#activity/${encodeURIComponent(f.c.id)}`]]; }
    if (k === "ann" && open("announcements")) { const a = ((data("announcements") || {}).items || []).find(y => String(y.id) === x); if (a) way = [["Announcements", "#announcements"], [a.title || "Announcement", `#announcement/${encodeURIComponent(a.id)}`]]; }
    if (!way || !/^\d+$/.test(id || "")) return PAGES.home();
    if (dcOff(t)) return PAGES[{ eval: "evaluation", act: "activity", ann: "announcement" }[k]](x);   // discussion's off: the item itself
    return `${path([...way, ["Post"]])}
      <article class="ec-card dc-page"><section class="dc" data-dc="${esc(t)}" data-post="${esc(id)}"></section></article>`;
  },
  // One announcement (#announcement/<id>): it, and its discussion.
  announcement(arg) {
    if (!open("announcements")) return lockedPage("announcements", "Announcements");
    const a = ((data("announcements") || {}).items || []).find(x => String(x.id) === String(arg)); if (!a) return PAGES.announcements();
    note(a);
    return `${path([["Announcements", "#announcements"], [a.title || "Announcement"]])}
      <article class="ec-card wk-card">
        <header class="ec-head"><span class="hs-ic ec-ic">${MEGAPHONE}</span><div class="ec-tt"><p class="hs-kick">Announcement${groupTag(a.groups)}</p><h1>${esc(a.title || "Announcement")}</h1><p class="ec-subline">${esc(stampText(a.date))}</p></div>${isNew(a) ? NEW_ST() : ""}</header>
        <div class="hs-body ec-body">${markdown(a.body)}</div>
        ${dcHere(`ann:${a.id}`)}
      </article>`;
  },
  // (Its description is in the header already.)
  about() {
    if (!open("about")) return lockedPage("about", "About the Course");
    const a = data("about"), G = a.groups, T = a.team || [];
    // The rest (the course page's own sections, the rules) as it was drawn; without sections, the team's times too.
    const rest = HubView.draw({ ...D, data: { ...D.data, about: { ...a, description: "", ...(G ? { team: [], groups: null, rules: [] } : {}) } } }, "about").replace(/<h2 class="hb-h2">About the course<\/h2>/, "");
    const desc = a.description ? `<div class="hs-body ab-desc">${markdown(a.description)}</div>` : "";
    if (!G) return `${path([["About the Course"]])}${head("About the Course", "")}${desc}${rest}`;
    const mine = D.viewer && D.viewer.role === "student";
    // One card, as a week's page is: each section and each person a row (their kind's icon, or their initials),
    // with their times as lines of icons: the days, the hours, and where.
    const CAL = svg('<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>');
    const CLOCK = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>');
    const PIN = svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');
    const MAIL = svg('<rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/>');
    const fact = (ic, html) => `<span class="ec-wd"><span class="hs-ic sm">${ic}</span>${html}</span>`;
    const timesHTML = I => { const L = [];   // the days that share a time and a place, together
      I.slice().sort((x, y) => (x.day || 9) - (y.day || 9)).forEach(x => { const k = `${x.start}|${x.end}|${x.where || ""}`, l = L.find(y => y.k === k); if (l) l.days.push(DAY3[x.day]); else L.push({ k, days: [DAY3[x.day]].filter(Boolean), x }); });
      return `<div class="ab-times">${L.map(l => `<div class="ab-time">${fact(CAL, esc(l.days.join(", ")))}${l.x.start ? fact(CLOCK, esc([l.x.start, l.x.end].filter(Boolean).join("–"))) : ""}${l.x.where ? fact(PIN, l.x.map ? `<a href="${esc(l.x.map)}" target="_blank" rel="noopener" title="${esc(l.x.address || "On the map")}">${esc(l.x.where)}</a>` : esc(l.x.where)) : ""}</div>`).join("")}</div>`; };
    const SEC = { lecture: "Lecture Section", tutorial: "Tutorial Section", lab: "Lab Section" };
    const item = (ic, kick, title, rest) => `<div class="wk-item">${ic}<div class="wk-b"><p class="hs-kick">${kick}</p><h3>${esc(title)}</h3>${rest}</div></div>`;
    const secsUnused = G.slice().sort((x, y) => (["lecture", "tutorial", "lab"].indexOf(x.kind) - ["lecture", "tutorial", "lab"].indexOf(y.kind)) || String(x.name).localeCompare(String(y.name), undefined, { numeric: true }))
      .map(g => item(`<span class="hs-ic">${KIND_ICON[g.kind] || KIND_ICON.other}</span>`, esc(SEC[g.kind] || "Section"), g.name || "Section",
        `${(g.who || []).length ? `<p class="ab-who">${esc(g.who.join(", "))}</p>` : ""}${(g.items || []).length ? timesHTML(g.items) : ""}`)).join("");
    const ROLE = { coordinator: "Coordinator", instructor: "Instructor", ta: "TA", staff: "Staff" };
    const ini = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
    const people = T.map(p => item(`<span class="hs-av ab-av" aria-hidden="true">${esc(ini(p.name))}</span>`, esc(ROLE[p.role] || ""), p.name,
        `<div class="ab-times ab-contact">${p.email ? `<div class="ab-time">${fact(MAIL, `<a href="mailto:${esc(p.email)}">${esc(p.email)}</a>`)}${p.office ? fact(PIN, esc(p.office)) : ""}</div>` : ""}</div>`)).join("");
    // The week, as a calendar: each section's meetings and the team's office hours, a block each (its kind's
    // icon, its name and room); clicking one says more under the calendar.
    const secs = weekCalendar(G, T);
    // The course's rules (the gradebook's), a row each.
    const RULE = svg('<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.2 7.5 9.5 4.3-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2.2 2.2L15.5 10"/>');
    const rules = (a.rules || []).filter(r => r.title || r.text).map(r => item(`<span class="hs-ic">${RULE}</span>`, "Policy", r.title || "Policy", r.text ? `<div class="hs-body">${markdown(r.text)}</div>` : "")).join("");
    const c = D.course;
    // The title, then each section, each person and each policy a card of its own.
    return `${path([["About the Course"]])}${head("About the Course", esc([c.term, c.school].filter(Boolean).join(" · ")))}
      ${desc}<div class="ab-page">${secs}${[people, rules].filter(Boolean).map(x => `<div class="hs-cards">${x}</div>`).join("")}</div>
      ${rest.replace(/\s/g, "") ? `<div class="ab-rest">${rest}</div>` : ""}`;
  },
  // Requesting an accommodation for one evaluation (#request/<id>): drawn once what can be asked for is in.
  request(arg) {
    if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
    const f = unitOf(arg); if (!f || f.u.kind === "group") return PAGES.evaluations();
    const { u, group } = f;
    setTimeout(() => ReqForm.start(u), 0);
    return `${path([["Evaluations", "#evaluations"], ...(group ? [[group.name, `#evaluation/${encodeURIComponent(group.id)}`]] : []), [u.name, `#evaluation/${encodeURIComponent(u.id)}`], ["Request an Accommodation"]])}
      <article class="ec-card rq-page">
        <header class="ec-head"><span class="hs-ic ec-ic">${HEART}</span><div class="ec-tt"><p class="hs-kick">Accommodation Request</p><h1>${evalTitle(u)}</h1><p class="ec-subline" id="rq-by" hidden></p></div></header>
        <div id="rq-box"><p class="hs-empty">Loading…</p></div>
      </article>`;
  },
  // Requesting a remark for one evaluation (#remark/<id>): what should be looked at again, and why.
  remark(arg) {
    if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
    const f = unitOf(arg); if (!f || f.u.kind === "group") return PAGES.evaluations();
    const { u, group } = f;
    setTimeout(() => RemarkForm.start(u), 0);
    return `${path([["Evaluations", "#evaluations"], ...(group ? [[group.name, `#evaluation/${encodeURIComponent(group.id)}`]] : []), [u.name, `#evaluation/${encodeURIComponent(u.id)}`], ["Request a Remark"]])}
      <article class="ec-card rq-page">
        <header class="ec-head"><span class="hs-ic ec-ic">${REDO}</span><div class="ec-tt"><p class="hs-kick">Remark Request</p><h1>${evalTitle(u)}</h1><p class="ec-subline" id="rq-by" hidden></p></div></header>
        <div id="rq-box"><p class="hs-empty">Loading…</p></div>
      </article>`;
  },
  // My Marks (#marks): every evaluation, as the Evaluations page lists them, with the student's mark on each once
  // it's released; and, when the gradebook's Settings show it, their grade so far (server/grading.py works it out
  // as the gradebook does, from the released marks) with what each evaluation counts for.
  marks() {
    if (!open("evaluations")) return lockedPage("evaluations", "Evaluations");
    if (!D.viewer.signedIn) return lockedPage("marks", "My Marks");
    const v = D.viewer, M = v.marks || {}, SF = v.sofar || null, R = (SF && SF.rows) || {};
    const U = data("evaluations").units || [], MK = allEvals().filter(x => x.makeupFor && M[x.id]);
    const ST = { missed: "Not submitted", aiv: "Academic integrity issue", excused: "Excused", deferred: "Deferred" };
    const pct = n => `${fmtW(Math.round(n * 10) / 10)}%`;
    // Their mark, on the right: the percent, with the points under it (or what happened, or not out yet).
    const markCell = e => {
      const m = M[e.id], t = e.total;
      if (m && m.status) return `<span class="mm-mk mm-st"><b>${esc(ST[m.status] || m.status)}</b></span>`;
      if (m && m.pts != null) return `<span class="mm-mk"><b>${t ? pct(m.pts / t * 100) : fmtW(m.pts)}</b><small>${fmtW(m.pts)} / ${t ? fmtW(t) : "?"}</small></span>`;
      return `<span class="mm-mk mm-none"><b>—</b><small>Not out yet</small></span>`;
    };
    // Under its title: what it's worth; once it's settled (with the grade so far), what happened to it and
    // what it counts for now, as the gradebook says.
    const sub = (e, group) => {
      const r = R[e.id];
      if (r && r.status !== "pending") {
        const notes = String(r.note || "").split(" · ").filter(n => n && !/^One of the best /.test(n));
        return [...notes, r.w > 0 ? `Counts for ${fmtW(Math.round(r.w * 100) / 100)}% of your grade${group ? `, as one of the best ${group.keep}` : ""}` : ""].filter(Boolean).map(esc).join(" · ");
      }
      return esc(group ? `Worth ${fmtW(group.weight / Math.max(1, group.keep))}% if it's among the best ${group.keep}` : e.weight != null ? `Worth ${fmtW(e.weight)}%` : "");
    };
    const row = (e, opts = {}) => { const r = R[e.id], off = r && (r.status === "notcounted" || r.status === "excused");
      return `<a class="wk-item wk-link hs-ev mm-row${opts.sub ? " wk-sub" : ""}${opts.mk ? " mk" : ""}${off ? " mm-off" : ""}" href="#evaluation/${encodeURIComponent(e.id)}"><span class="hs-ic">${EV_ICON[evType(e)]}</span>
        <div class="wk-b"><p class="hs-kick">${esc(opts.mk ? `Makeup for ${opts.mk.name}` : e.name)}</p><h3>${esc(e.title || e.name)}</h3>${opts.mk ? "" : sub(e, opts.group) ? `<p class="wk-when">${sub(e, opts.group)}</p>` : ""}</div>${markCell(e)}${CHEV}</a>`; };
    const one = (e, opts = {}) => row(e, opts) + MK.filter(x => x.makeupFor === e.id).map(x => row(x, { ...opts, mk: e })).join("");
    const rows = U.map(u => u.kind === "group"
      ? `<div class="hs-gcard"><a class="wk-item wk-link hs-ev" href="#evaluation/${encodeURIComponent(u.id)}"><span class="hs-ic">${EV_ICON.group}</span><div class="wk-b"><p class="hs-kick">Group</p><h3>${esc(u.name)}</h3><p class="wk-when">${esc(`Worth ${fmtW(u.weight)}%: the best ${u.keep} of ${u.count} count`)}</p></div>${CHEV}</a><div class="hs-cards">${(u.members || []).map(m => one(m, { sub: true, group: u })).join("")}</div></div>`
      : one(u)).join("");
    // The grade so far, on top: the average of what's settled, and how much of the course that is.
    const nOut = Object.keys(M).length;
    const sum = !SF ? "" : SF.current == null
      ? `<article class="ec-card mm-sum"><div class="mm-big"><small>Course Grade</small><b class="mm-none">—</b></div><p class="mm-what">None of your marks are out yet. Your grade so far will appear here as they are.</p></article>`
      : `<article class="ec-card mm-sum"><div class="mm-big"><small>Course Grade</small><b>${pct(SF.current)}</b></div>
          <p class="mm-what">${SF.final ? "Every evaluation is marked. This is your grade from your marks" : `Your grade so far: the average of your marks that are out, which make up ${fmtW(Math.round(SF.done * 10) / 10)}% of the course${SF.pending ? `; ${SF.pending} evaluation${SF.pending === 1 ? " isn't" : "s aren't"} marked yet` : ""}`}. It follows the marking scheme (best of, makeups, and any accommodation you have). Your final grade can still be adjusted by the course's rules, such as rounding.</p></article>`;
    const staff = v.staff || v.preview
      ? `<p class="hs-empty mm-note">Each student sees their own marks here, once they're out${v.showsSofar ? ", and their grade so far" : ""}. ${v.showsSofar ? "The grade so far can be turned off" : "Their grade so far can be turned on"} in the gradebook's Settings.</p>` : "";
    return `${path([["My Marks"]])}${head("My Marks", "Your mark on each evaluation, once it's out.")}
      ${staff || sum}
      ${rows ? `<div class="hs-cards">${rows}</div>` : `<p class="hs-empty">The marking scheme will appear here.</p>`}
      ${!staff && !nOut && !SF ? `<p class="mm-foot">None of your marks are out yet.</p>` : ""}`;
  },
  // The student's requests (accommodations.py), a card each as the other lists are: its state's icon, the
  // evaluation, what was asked for, when, what was decided, and the note that came with it.
  accommodations() {
    if (!open("accommodations")) return lockedPage("accommodations", "My Requests");
    setTimeout(myRequests, 0);
    setTimeout(() => seenUpd("requests"), 0);
    return `${path([["My Requests"]])}${head("My Requests", "Your accommodation and remark requests, and what was decided.")}<div id="ma-box"><p class="hs-empty">Loading…</p></div>`;
  },
  // One of the student's requests (#myrequest/<id>), in the Item Head style: what they asked for, then the
  // decision and the discussion with the teaching team, where they can reply.
  myrequest(arg) {
    if (!open("accommodations")) return lockedPage("accommodations", "My Requests");
    setTimeout(() => MyRequest.start(arg), 0);
    return `${path([["Evaluations", "#evaluations"], ["Request"]])}<article class="ec-card rq-page" id="mr-card"><p class="hs-empty">Loading…</p></article>`;
  },
};

// The new pages (the Kit): Home, Evaluations (with your marks: My Marks is it now) and Activities.
Object.assign(PAGES, { home: homePage, evaluations: evalsPage, marks: evalsPage, accommodations: evalsPage, activities: activitiesPage });

const REQ_IC = {
  approved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.8 12.3 2.8 2.8 5.6-6"/></svg>',
  rejected: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.8 8.8 6.4 6.4M15.2 8.8l-6.4 6.4"/></svg>',
  pending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17h.01" stroke-width="2.8"/></svg>',
};
// An evaluation as a title: its name, then " / " and its title in gray when it has its own (Test 1 / Midterm Test).
const evalTitle = u => `${esc(u.name || u.title || "Evaluation")}${u.title && u.name && u.title !== u.name ? `<span class="ec-of"> / ${esc(u.title)}</span>` : ""}`;
const REQ_WORD = { approved: "Approved", rejected: "Rejected", pending: "Waiting for a decision" };
function myRequests() {
  const box = document.getElementById("ma-box"); if (!box) return;
  if (D.viewer.preview) { box.innerHTML = `<p class="hs-empty">A student sees their own accommodation and remark requests here.</p>`; return; }
  const when = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }); };
  fetch(`${root.dataset.api}/accommodations`, { credentials: "same-origin" }).then(r => r.json().then(d => (r.ok ? d : Promise.reject(new Error(d.error || "Your requests couldn't be loaded. Try again in a moment.")))))
    .then(d => {
      const R = d.requests || [];
      // Each request in the Item Head style (docs/ui-patterns.md): a small icon by the kicker, the evaluation as the
      // title, one line of facts; the status on the right; then what they asked (the decision and the discussion are on its own page).
      box.innerHTML = R.length ? `<div class="hs-cards">${R.map(r => { const st = REQ_IC[r.status] ? r.status : "pending", rm = r.type === "remark";
        const facts = [rm ? "" : r.kind === "standard" ? "Standard accommodation" : r.kind === "sitting" ? "Alternate sitting" : "Alternate accommodation", `Asked ${when(r.submitted)}`].filter(Boolean).join(" · ");
        return `<div class="wk-item wk-go ma-req st-${st}" data-go="#myrequest/${encodeURIComponent(r.id)}" role="link" tabindex="0" title="Open this request">
          <div class="wk-b"><div class="ma-head"><span class="ma-kic">${rm ? REDO : HEART}</span><p class="hs-kick">${rm ? "Remark Request" : "Accommodation Request"}</p>
              <h3>${evalTitle({ name: r.evalName, title: (unitOf(r.eval) || {}).u?.title })}</h3><p class="ma-facts">${esc(facts)}</p><span class="ma-pill v-${st}">${esc(st === "pending" ? "Waiting" : REQ_WORD[st])}</span></div>
            ${!rm && r.kind === "sitting" ? `<div class="hs-body"><p>${esc(r.sittingText || "")}</p>${r.details ? markdown(r.details) : ""}</div>` : !rm && r.kind === "standard" ? (r.standard ? `<div class="hs-body"><p>${esc(r.standard)}</p></div>` : "") : r.details ? `<div class="hs-body">${markdown(r.details)}</div>` : ""}
           </div>${CHEV}</div>`; }).join("")}</div>`
        : `<p class="hs-empty">No requests yet. Ask from an evaluation's page, with Request Accommodation or Request Remark.</p>`;
    }, e => { box.innerHTML = `<p class="hs-empty">${esc(e.message)}</p>`; });
}

const MyRequest = (() => {
  const ini = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  const stamp = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); };
  const REPLY = svg('<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>');
  let R = null;
  const thread = r => [
    ...[...(r.history || []), ...(r.status !== "pending" ? [r] : [])].map(x => ({ t: x.decided || "", h: `<div class="ma-cmt"><span class="ma-av" aria-hidden="true">${esc(ini(x.decidedBy))}</span><div class="ma-cb"><p class="ma-ch"><b>${esc(x.decidedBy || "Your instructor")}</b><span>${esc(stamp(x.decided))}</span><span class="ma-v v-${esc(x.status)}">${esc(REQ_WORD[x.status] || "")}</span></p>${x.note ? `<div class="ma-cn">${markdown(x.note)}</div>` : ""}</div></div>` })),
    ...(r.replies || []).map(x => ({ t: x.at || "", h: `<div class="ma-cmt you"><span class="ma-av" aria-hidden="true">${esc(ini(x.name))}</span><div class="ma-cb"><p class="ma-ch"><b>${esc(x.name || "You")}</b><span>${esc(stamp(x.at))}</span></p><div class="ma-cn">${markdown(x.text || "")}</div></div></div>` })),
  ].sort((a, b) => String(a.t).localeCompare(String(b.t))).map(x => x.h).join("");
  function draw() {
    const card = document.getElementById("mr-card"); if (!card) return;
    const r = R, st = REQ_IC[r.status] ? r.status : "pending", rm = r.type === "remark";
    const u = (unitOf(r.eval) || {}).u || {};
    const facts = [rm ? "" : r.kind === "standard" ? "Standard accommodation" : r.kind === "sitting" ? "Alternate sitting" : "Alternate accommodation", `Asked ${stamp(r.submitted)}`].filter(Boolean).join(" · ");
    const T = thread(r);
    card.innerHTML = `<header class="ec-head"><span class="hs-ic ec-ic">${rm ? REDO : HEART}</span><div class="ec-tt"><p class="hs-kick">${rm ? "Remark Request" : "Accommodation Request"}</p><h1>${evalTitle({ name: r.evalName, title: u.title })}</h1><p class="ec-subline">${esc(facts)}</p></div><span class="ma-pill v-${st}">${esc(st === "pending" ? "Waiting" : REQ_WORD[st])}</span></header>
      <h2 class="ec-sec">What You Asked For</h2><div>${!rm && r.kind === "sitting" ? `<div class="mr-ask"><p>The alternate sitting: ${esc(r.sittingText || "")}</p>${r.details ? markdown(r.details) : ""}</div>` : !rm && r.kind === "standard" ? `<div class="mr-ask"><p>${esc(r.standard || "The standard accommodation")}</p></div>` : `<div class="mr-ask">${markdown(r.details || "")}</div>`}</div>
      <h2 class="ec-sec">Decision and Discussion</h2><div>
        ${T ? `<div class="mr-thread">${T}</div>` : `<p class="hs-empty mr-none">No decision yet: your instructor will look at it. You'll get an email when it's decided.</p>`}
        <div class="mr-reply" id="mr-reply"><button type="button" class="mr-reply-btn" id="mr-rbtn">${REPLY}Reply</button></div></div>`;
    document.getElementById("mr-rbtn").onclick = compose;
    document.title = `${r.evalName || "Request"} · ${D.course.code || D.course.title}`;
  }
  function compose() {
    const box = document.getElementById("mr-reply");
    box.innerHTML = `<div class="mr-compose"><div id="mr-rt"></div><p class="rq-err" id="mr-err" role="alert"></p>
      <div class="mr-foot"><span class="mr-note">Your instructor sees it in Lectern.</span><button type="button" class="hb-btn" id="mr-cancel">Cancel</button><button type="button" class="hb-btn primary" id="mr-send">Reply</button></div></div>`;
    let rt = null;
    import("/static/js/richtext.js").then(m => { rt = m.richText(document.getElementById("mr-rt"), { value: "", placeholder: "Write a reply…", label: "Reply" }); setTimeout(() => rt.el.focus(), 0); });
    document.getElementById("mr-cancel").onclick = draw;
    const send = document.getElementById("mr-send");
    send.onclick = () => {
      const text = rt ? rt.get().trim() : "";
      if (!text) { document.getElementById("mr-err").textContent = "Write a reply first."; return; }
      send.disabled = true; send.textContent = "Sending…";
      fetch(`${root.dataset.api}/accommodations/${encodeURIComponent(R.id)}/reply`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json" }, body: JSON.stringify({ text }) })
        .then(r => r.json().then(d => (r.ok ? d : Promise.reject(new Error(d.error || "Your reply couldn't be sent. Try again in a moment.")))))
        .then(d => { R = d.request; draw(); }, e => { send.disabled = false; send.textContent = "Reply"; document.getElementById("mr-err").textContent = e.message; });
    };
  }
  function start(id) {
    fetch(`${root.dataset.api}/accommodations`, { credentials: "same-origin" }).then(r => r.json().then(d => (r.ok ? d : Promise.reject(new Error(d.error || "Your requests couldn't be loaded. Try again in a moment.")))))
      .then(d => { const card = document.getElementById("mr-card"); if (!card) return; R = (d.requests || []).find(x => x.id === id);
        if (!R) { card.innerHTML = `<p class="hs-empty">That request isn't there any more. <a href="#evaluations">See the evaluations</a>.</p>`; return; }
        const p = document.querySelector(".hs-path b:last-child, .hb-path b:last-child");
        if (p) { p.textContent = R.type === "remark" ? "Remark Request" : "Accommodation Request"; const ev = document.createElement("a"); ev.href = `#evaluation/${encodeURIComponent(R.eval)}`; ev.textContent = R.evalName || "Evaluation";
          const sep = document.createElement("span"); sep.setAttribute("aria-hidden", "true"); sep.textContent = "›"; p.before(ev, sep); }
        draw(); },
      e => { const card = document.getElementById("mr-card"); if (card) card.innerHTML = `<p class="hs-empty">${esc(e.message)}</p>`; });
  }
  return { start };
})();

// ── About the Course's week: a calendar of the sections' meetings and the office hours ───────
const minutes = t => { const m = /^(\d{1,2}):(\d{2})$/.exec(String(t || "")); return m ? +m[1] * 60 + +m[2] : null; };
let CAL_EV = [];
const OH_IC = svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>');
function weekCalendar(G, T) {
  const SEC = { lecture: "Lecture", tutorial: "Tutorial", lab: "Lab" };
  const ini = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
  const E = [];
  (G || []).forEach(g => (g.items || []).forEach(x => { const a = minutes(x.start), b = minutes(x.end) ?? (a != null ? a + 60 : null);
    if (x.day && a != null) E.push({ kind: g.kind || "other", mine: !!g.mine, day: x.day, a, b, title: g.name || "Section", kick: SEC[g.kind] || "Section", where: x.where || "", map: x.map || "", address: x.address || "", who: (g.who || []).join(", "), start: x.start, end: x.end }); }));
  (T || []).forEach(p => (p.times || []).filter(x => x.kind === "office" && x.day).forEach(x => { const a = minutes(x.start), b = minutes(x.end) ?? (a != null ? a + 60 : null);
    if (a != null) E.push({ kind: "office", mine: !!x.mine, day: x.day, a, b, title: `Available to chat · ${ini(p.name)}`, kick: "Available to chat", where: x.where || p.office || "", map: x.map || "", address: x.address || "", who: p.name, start: x.start, end: x.end }); }));
  if (!E.length) return "";
  CAL_EV = E;
  const days = [1, 2, 3, 4, 5, ...[6, 7].filter(d => E.some(e => e.day === d))];
  const lo = Math.floor(Math.min(...E.map(e => e.a)) / 60) * 60, hi = Math.ceil(Math.max(...E.map(e => e.b)) / 60) * 60;
  const H = 54, px = m => ((m - lo) / 60) * H;
  // Meetings at the same time on a day share its width.
  const col = d => { const L = E.map((e, i) => ({ e, i })).filter(x => x.e.day === d).sort((x, y) => x.e.a - y.e.a), lanes = [];
    L.forEach(x => { let k = lanes.findIndex(end => end <= x.e.a); if (k < 0) { k = lanes.length; lanes.push(0); } lanes[k] = x.e.b; x.k = k; });
    return L.map(x => { const n = Math.max(1, ...L.filter(y => y.e.a < x.e.b && x.e.a < y.e.b).map(y => y.k + 1));
      return `<button type="button" class="cal-ev k-${esc(x.e.kind)}${x.e.mine ? " mine" : ""}" data-ev="${x.i}" style="top:${px(x.e.a)}px;height:${Math.max(22, px(x.e.b) - px(x.e.a) - 3)}px;left:calc(${x.k / n * 100}% + 2px);width:calc(${100 / n}% - 4px)" title="${esc(`${x.e.title}, ${x.e.start}–${x.e.end}${x.e.where ? `, ${x.e.where}` : ""}`)}">
        <b><span class="cal-ic">${x.e.kind === "office" ? OH_IC : KIND_ICON[x.e.kind] || KIND_ICON.other}</span>${esc(x.e.title)}</b><span>${esc(x.e.start)}–${esc(x.e.end)}</span>${x.e.where ? `<span>${esc(x.e.where)}</span>` : ""}</button>`; }).join(""); };
  const hours = []; for (let m = lo; m < hi; m += 60) hours.push(m);
  return `<article class="ec-card cal-card"><div class="cal-stage"><div class="cal-scroll"><div class="cal" style="--n:${days.length}">
      <div class="cal-h"></div>${days.map(d => `<div class="cal-h">${DAY3[d]}</div>`).join("")}
      <div class="cal-times" style="height:${px(hi)}px">${hours.map(m => `<span style="top:${px(m)}px">${String(m / 60).padStart(2, "0")}:00</span>`).join("")}</div>
      ${days.map(d => `<div class="cal-day" style="height:${px(hi)}px">${hours.map(m => `<i style="top:${px(m)}px"></i>`).join("")}${col(d)}</div>`).join("")}
    </div></div><div class="cal-det" id="cal-det" hidden></div></div>
    <div class="cal-key">${E.some(e => e.mine) ? `<span><i></i>Yours</span>` : ""}<span class="cal-hint">Click a meeting for its details.</span></div>
  </article>`;
}
// A meeting's details cover the calendar (the same size), with Back (or Esc) to the week.
function calClose() { const d = document.getElementById("cal-det"); if (!d || d.hidden) return; d.hidden = true; d.closest(".cal-stage").classList.remove("open"); const on = document.querySelector(".cal-ev.on"); if (on) { on.classList.remove("on"); on.focus(); } }
document.addEventListener("keydown", e => { if (e.key === "Escape") calClose(); });
document.addEventListener("click", e => {
  if (e.target.closest("#cal-back")) return calClose();
  const b = e.target.closest(".cal-ev"); if (!b) return;
  const x = CAL_EV[+b.dataset.ev], box = document.getElementById("cal-det"); if (!x || !box) return;
  document.querySelectorAll(".cal-ev.on").forEach(y => y.classList.remove("on")); b.classList.add("on");
  const PIN = svg('<path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>');
  const CLOCK = svg('<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>');
  const BACK = svg('<path d="m15 6-6 6 6 6"/>');
  const office = x.kind === "office";
  const all = CAL_EV.filter(y => y.kind === x.kind && y.title === x.title).sort((p, q) => p.day - q.day || p.a - q.a);
  const meets = !office && all.length > 1 ? all.map(y => `${DAY3[y.day]} ${y.start}–${y.end}${y.where && y.where !== x.where ? ` (${y.where})` : ""}`).join(", ") : "";
  box.innerHTML = `<button type="button" class="hb-btn cal-back" id="cal-back">${BACK}Back to the Week</button>
    <header class="ec-head"><span class="hs-ic ec-ic">${office ? OH_IC : KIND_ICON[x.kind] || KIND_ICON.other}</span><div class="ec-tt"><p class="hs-kick">${esc(x.kick)}</p><h1>${esc(office ? x.who : x.title)}</h1>${!office && x.who ? `<p class="ec-subline">${esc(x.who)}</p>` : ""}</div>${x.mine ? `<span class="cal-yours">${office ? "Your instructor" : "Your section"}</span>` : ""}</header>
    <div class="cal-facts"><p><span class="hs-ic sm">${CLOCK}</span>${esc(DAY3[x.day])}, ${esc(x.start)}–${esc(x.end)}</p>${x.where ? `<p><span class="hs-ic sm">${PIN}</span>${x.map ? `<a href="${esc(x.map)}" target="_blank" rel="noopener" title="${esc(x.address || "On the map")}">${esc(x.where)}</a>` : esc(x.where)}</p>` : ""}</div>
    ${meets ? `<p class="cal-also">This section meets: <b>${esc(meets)}</b></p>` : ""}`;
  box.hidden = false; box.closest(".cal-stage").classList.add("open");
  document.getElementById("cal-back").focus();
});

// ── What's new (replies to discussions they're in; requests decided): a count on the account button ──
let UPD = null;
function updates() {
  if (!D || !D.viewer.signedIn || D.viewer.preview) return;
  fetch(`${root.dataset.api}/updates`, { credentials: "same-origin" }).then(r => (r.ok ? r.json() : null)).then(d => {
    UPD = d; paintBadge();
  }).catch(() => {});
}
// The count: the server's (replies, decisions, marks) and the announcements they haven't seen yet.
function newAnns() { return ((data("announcements") || {}).items || []).filter(isNew); }
function paintBadge() {
  const b = $("hb-acct"); if (!b) return;
  const old = b.querySelector(".hb-badge"); if (old) old.remove();
  const n = ((UPD && UPD.count) || 0) + newAnns().length;
  if (n) b.insertAdjacentHTML("beforeend", `<span class="hb-badge" title="${n} new" aria-label="${n} new">${n > 99 ? "99+" : n}</span>`);
}
// Something's been looked at (a discussion opened, My Requests): it's not new any more.
function seenUpd(what) {
  if (!D || !D.viewer.signedIn || D.viewer.preview) return;
  fetch(`${root.dataset.api}/updates/seen`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json" }, body: JSON.stringify({ what }) }).then(updates).catch(() => {});
}
window.HubSeen = seenUpd;

// ── The page ─────────────────────────────────────────────────────────
function route() {
  let [id, arg] = decodeURIComponent(location.hash.slice(1)).split("/");
  if (id === "lectures") id = "activities";
  if (id === "evaluations" && arg) id = "evaluation";
  if (id === "week" && !arg) { id = ""; }
  return { id: PAGES[id] && id !== "home" ? id : "home", arg };
}

document.addEventListener("click", e => { const g = e.target.closest("[data-go]"); if (!g || e.target.closest("a, button") || (getSelection && String(getSelection()).length)) return; location.hash = g.dataset.go; });
document.addEventListener("keydown", e => { const g = e.target.closest && e.target.closest("[data-go]"); if (g && e.target === g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); location.hash = g.dataset.go; } });
// The teaching team only looks (they take part from Lectern): what a student would use is shown, but off.
const STUDENT_ONLY = { request: "asks for an accommodation", remark: "asks for a remark", myrequest: "sees one of their requests" };
function previewOnly(m) {
  if (!D.viewer.preview) return;
  m.querySelectorAll('a.hb-btn[href^="#request/"], a.hb-btn[href^="#remark/"]').forEach(a => { const b = document.createElement("button"); b.type = "button"; b.className = "hb-btn"; b.disabled = true; b.textContent = a.textContent; b.title = "Students use this; you're previewing the course page"; a.replaceWith(b); });
}
function draw() {
  const { id, arg } = route(), m = $("hb-main");
  if (D.viewer.preview && STUDENT_ONLY[id]) { m.innerHTML = `${path([["Request"]])}<article class="ec-card"><p class="hs-empty">Here a student ${STUDENT_ONLY[id]}. You're previewing the course page, so it's not something you can use here.</p></article>`; return; }
  try { m.innerHTML = PAGES[id](arg); markSeen(); discussions(m); previewOnly(m); }
  catch (e) { console.error(e); m.innerHTML = `<p class="hb-empty">Something went wrong showing this part of the page.</p>`; }
  if (id !== "home") { const h = m.querySelector(".hs-head h1, .hb-h2, .hb-locked h2"); document.title = `${h ? h.textContent : "Course page"} · ${D.course.code || D.course.title}`; }
}

function header() {
  const c = D.course, v = D.viewer;
  $("hb-sub").textContent = [c.term, c.school].filter(Boolean).join(" · ");
  const t = $("hb-title");
  t.innerHTML = `<a href="#">${esc([c.code, c.title].filter(Boolean).join(": ") || "Course page")}</a>`;
  t.title = t.textContent;
  // The course's description, in the header under the term and school.
  const a = data("about"), hin = document.querySelector(".hb-head-in");
  // (The course's description is on About the Course, not in the header.)
  const ROLE = { owner: "Instructor", instructor: "Instructor", ta: "TA", staff: "Staff", student: "Student" };
  // Who's signed in, as Lectern's bar has it: a button with their name that opens a menu (or Sign in).
  // Students sign in to this course page (its own sign-in: email and a code); the teaching team is signed in to Lectern.
  const USER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>';
  const DOWN = '<svg class="hb-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const who = $("hb-who");
  if (v.staff) {   // the teaching team: which view (a student's, or a visitor's), not an account
    const here = v.preview === "public" ? "public" : "student";
    who.innerHTML = `<div class="hb-acct-wrap"><button type="button" class="hb-acct hb-view" id="hb-acct" aria-haspopup="menu" aria-expanded="false"><span class="hb-view-l">Viewing as</span><span>${here === "public" ? "Public" : "Student"}</span>${DOWN}</button></div>`;
    const btn = $("hb-acct"); let menu = null;
    const close = () => { if (menu) { menu.remove(); menu = null; btn.setAttribute("aria-expanded", "false"); } };
    btn.onclick = e => {
      e.stopPropagation(); if (menu) return close();
      menu = document.createElement("div"); menu.className = "hb-menu hb-view-menu"; menu.setAttribute("role", "menu");
      const opt = (k, n, sub) => `<a role="menuitemradio" aria-checked="${here === k}" href="${esc(location.pathname + (k === "public" ? "?as=public" : "") + location.hash)}"><b>${n}</b><span>${sub}</span></a>`;
      menu.innerHTML = opt("student", "Student", "A signed-in student in the course") + opt("public", "Public", "A visitor who isn't signed in") + `<hr><a role="menuitem" href="${esc(D.lectern)}">Open in Lectern</a>`;
      btn.after(menu); btn.setAttribute("aria-expanded", "true");
    };
    document.addEventListener("click", e => { if (menu && !menu.contains(e.target)) close(); });
    document.addEventListener("keydown", e => { if (menu && e.key === "Escape") { close(); btn.focus(); } });
  } else if (!v.signedIn) { who.innerHTML = D.signInButton === false ? "" : `<a class="hb-acct" href="${esc(D.signIn || D.lectern)}">${USER}<span>Sign In</span></a>`; }   // (a course can turn the button off)
  else {
    who.innerHTML = `<div class="hb-acct-wrap"><button type="button" class="hb-acct" id="hb-acct" aria-haspopup="menu" aria-expanded="false">${USER}<span>${esc(v.name)}</span>${DOWN}</button></div>`;
    const btn = $("hb-acct"); let menu = null;
    const close = () => { if (menu) { menu.remove(); menu = null; btn.setAttribute("aria-expanded", "false"); } };
    btn.onclick = e => {
      e.stopPropagation(); if (menu) return close();
      menu = document.createElement("div"); menu.className = "hb-menu"; menu.setAttribute("role", "menu");
      const U = [...newAnns().map(a => ({ kind: "ann", a })), ...((UPD && UPD.items) || [])].slice(0, 12);
      const item = x => x.kind === "ann" ? `<a role="menuitem" class="hb-upd" href="#announcement/${encodeURIComponent(x.a.id)}"><b>New announcement</b><span>${esc(x.a.title || "Announcement")}</span></a>`
        : x.kind === "reply" ? `<a role="menuitem" class="hb-upd" href="#post/${encodeURIComponent(x.target)}/${x.post}"><b>${x.n} new repl${x.n === 1 ? "y" : "ies"}</b><span>${esc(x.title || "Your post")}</span></a>`
        : x.kind === "mark" ? `<a role="menuitem" class="hb-upd" href="#evaluation/${encodeURIComponent(x.eval)}"><b>Your mark is out</b><span>${esc(x.name)}</span></a>`
        : `<a role="menuitem" class="hb-upd" href="#myrequest/${encodeURIComponent(x.id || "")}"><b>${x.type === "remark" ? "Remark" : "Accommodation"} request ${esc(x.status)}</b><span>${esc(x.evalName)}</span></a>`;
      menu.innerHTML = `${U.length ? `${U.map(item).join("")}<hr>` : ""}
        <p>Signed in as <b>${esc(v.name)}</b>${v.role ? `<br><span>${esc(ROLE[v.role] || v.role)}</span>` : ""}</p><hr>
        ${v.staff ? `<a role="menuitem" href="${esc(D.lectern)}">Edit in Lectern</a><a role="menuitem" href="${esc(location.pathname + "?as=public" + location.hash)}">See it as a visitor</a>` : ""}
        ${v.role === "student" ? `<hr><button type="button" role="menuitem" id="hb-out">Sign out</button>` : ""}`;
      btn.after(menu); btn.setAttribute("aria-expanded", "true");
      menu.querySelectorAll('.hb-upd, a[href^="#"]').forEach(a => { a.onclick = () => close(); });
      const out = $("hb-out");
      if (out) out.onclick = async () => { out.disabled = true; await fetch(`${root.dataset.api}/sign-out`, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1" } }).catch(() => {}); location.reload(); };
    };
    document.addEventListener("click", e => { if (menu && !menu.contains(e.target)) close(); });
    updates();
    document.addEventListener("keydown", e => { if (menu && e.key === "Escape") { close(); btn.focus(); } });
  }
  const bar = $("hb-staff");
  if (v.staff) {
    const base = location.pathname;
    bar.innerHTML = `<div class="hb-staff-in"><span class="grow">${v.preview === "public"
      ? "You're seeing the course page as a visitor who isn't signed in sees it."
      : `You're seeing the course page as a student sees it. Parts marked ${LOCK.replace("<svg", '<svg style="width:12px;height:12px;vertical-align:-1px"')} are hidden from visitors.`} To take part in discussions, or change anything, use Lectern.</span><a href="${esc(D.lectern)}">Open in Lectern</a></div>`;
    void base;
    bar.hidden = false;
  }
  const nav = $("hb-tabs"); if (nav) nav.hidden = true;   // no tabs: the home page and its paths
}

async function load() {
  const as = new URLSearchParams(location.search).get("as");
  try {
    const r = await fetch(root.dataset.api + (as ? `?as=${encodeURIComponent(as)}` : ""), { credentials: "same-origin" });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error || "This course page couldn't be loaded.");
    D = j;
  } catch (e) {
    $("hb-main").innerHTML = `<p class="hb-empty">${esc(e.message || "This course page couldn't be loaded.")}</p>`;
    return;
  }
  header();
  draw();
  addEventListener("hashchange", () => { scrollTo({ top: 0 }); draw(); });
}
load();
})();
