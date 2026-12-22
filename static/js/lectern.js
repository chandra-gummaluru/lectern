/* ============================================================
   Lectern — the shell: splash and sign-in, Home, a course
   offering's page, your account, the pinned path, and opening the builders.

   Routes (in the address, so Back and reload work):
     #/                    Home: every course offering
     #/csc258/f26          one offering: its course page, grades and exams
     #/csc258/f26/course   the Course Page Builder on csc258/f26/course.json (public repo)
     #/csc258/f26/grades   the Grade Builder on csc258/f26/grades.json (private repo)
     #/csc258/f26/lectures   the weeks and their lectures (lectures.js), shown on the course page
     #/csc258/f26/announcements   announcements (announcements.js), each in its week on the course page
     #/csc258/f26/team/12    a teaching team member: their sections, times and office hours (team.js)
     #/csc258/f26/student-teams/3   an evaluation's (or a group's) student teams (studentteams.js; set on its page in Evaluations)
     #/csc258/f26/exams/midterm   the Exam Builder on csc258/f26/midterm/exam.json (private repo)
     #/csc258/f26/scans/midterm[/3]   the exam on paper: its PDFs, its scans and their marks (scans.js); /3: booklet 3;
                                      /questions/4: question 4, in every booklet
     #/~ana/csc258/f26/…   the same, for an offering in someone else's files that you're on the teaching team of
     #/account             your account: password, two-factor sign-in, sessions
   Everything is kept on Lectern's server, in your account's two areas: "pub" (course pages, published
   at /p/<handle>/…) and "priv" (grades, exams). See store.js and server/store.py.
   ============================================================ */
import * as Auth from "./auth.js";
import { mapUrl, placeField, placeOf } from "./place.js";
import { enhanceSelects } from "./select.js";
enhanceSelects();   // every dropdown drawn as the About picker
import * as Store from "./store.js";
import { accountPage } from "./account.js";
import { settingsPage } from "./settings.js";
import { lecturesPage } from "./lectures.js";
import { teamMemberPage } from "./team.js";
import { announcementsPage, addAnnouncement } from "./announcements.js";
import { mountOfferingCalendar } from "./calendar.js";
import { whenField } from "./when.js";
import { mountAttendance, attendRows } from "./attendance.js";
import * as Kit from "./kit.js";
import { scansPage } from "./scans.js";
import { discussionsPage, mountDiscussion, unanswered, css as hubCSS } from "./discussions.js";
import { studentsCard } from "./students.js";
import { emailCard } from "./mailsettings.js";
import { groupsCard, groupPage, readGroups, groupIdsFor, GROUP_ICON, runsSection, sectionKind, SECTION_ICON, sortSections } from "./groups.js";
import { pickMany } from "./pick.js";
import { mountTeamsSection, studentTeamsPage } from "./studentteams.js";
import { ddahListPage, ddahPage, DDAH_ICON } from "./ddah.js";
import { richText } from "./richtext.js";
import { linkPanel } from "./calsub.js";
import { COURSE_ICONS, courseIcon, guessIcon, iconName, isIcon } from "./courseicons.js";

const Lectern = window.Lectern;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const slugOK = s => /^[\w.-]+$/.test(s) && !/^[._]/.test(s);
const termName = t => { const m = /^([wsf])(\d{2})$/i.exec(t); return m ? `${{ w: "Winter", s: "Summer", f: "Fall" }[m[1].toLowerCase()]} 20${m[2]}` : t; };
const termKey = t => { const m = /^([wsf])(\d{2})$/i.exec(t); return m ? Number(m[2]) * 10 + { w: 1, s: 2, f: 3 }[m[1].toLowerCase()] : -1; };
const termOrder = (a, b) => termKey(b) - termKey(a) || a.localeCompare(b);   // newest first: f26 > s26 > w26 > f25
const isTerm = t => /^[wsf]\d{2}$/i.test(t);
const encPath = p => p.split("/").map(encodeURIComponent).join("/");

const svgI = (d, w = 2) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  link: svgI('<path d="M10 14a5 5 0 0 0 7.1 0l3-3a5 5 0 0 0-7.1-7.1l-1.2 1.2"/><path d="M14 10a5 5 0 0 0-7.1 0l-3 3a5 5 0 0 0 7.1 7.1l1.2-1.2"/>'),
  plus: svgI('<path d="M12 5v14M5 12h14"/>'),
  upload: svgI('<path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>'),
  download: svgI('<path d="M12 4v11M7.5 10.5 12 15l4.5-4.5"/><path d="M4 15v3.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V15"/>'),
  demo: svgI('<path d="M9 3h6M10 3v6l-5.5 9.5A1.7 1.7 0 0 0 6 21h12a1.7 1.7 0 0 0 1.5-2.5L14 9V3"/><path d="M7.5 15h9"/>', 1.8),
  term: svgI('<rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/>', 1.8),
  up: svgI('<path d="m18 15-6-6-6 6"/>'),
  down: svgI('<path d="m6 9 6 6 6-6"/>'),
  lectures: svgI('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>'),
  out: svgI('<path d="M14 4h6v6M20 4l-9 9M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"/>'),
  folder: svgI('<path d="M3 7.5A2.5 2.5 0 0 1 5.5 5H9l2 2.5h7.5A2.5 2.5 0 0 1 21 10v7.5a2.5 2.5 0 0 1-2.5 2.5h-13A2.5 2.5 0 0 1 3 17.5z"/>', 1.8),
  search: svgI('<circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/>', 2),
  chat: svgI('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>', 1.8),
  page: svgI('<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M3 9h18M8 13h3M8 16h6"/>', 1.8),
  grades: svgI('<path d="M4 20V4M4 20h16"/><path d="m8 15 3.5-4 3 2.5L20 7"/>', 1.8),
  exam: svgI('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>', 1.8),
  doc: svgI('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>', 1.8),
  lock: svgI('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>', 1.8),
  globe: svgI('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>', 1.8),
  trash: svgI('<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/>', 1.8),
  evals: svgI('<path d="M9 6h11M9 12h11M9 18h11"/><path d="m3.5 6 1.2 1.2L7 5M3.5 12l1.2 1.2L7 11M3.5 18l1.2 1.2L7 17"/>', 1.8),
  gear: svgI('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>', 1.6),
  warn: svgI('<path d="M12 3 2 20h20z"/><path d="M12 10v4M12 17h.01"/>'),
  team: svgI('<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.1c2.6.2 4.5 2.1 4.5 4.9"/>', 1.8),
  mail: svgI('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>', 1.8),
  accom: svgI('<path d="M12 3 4.5 6v5.5c0 4.6 3.1 8.2 7.5 9.5 4.4-1.3 7.5-4.9 7.5-9.5V6z"/><path d="m8.8 12 2.2 2.2 4.2-4.4"/>', 1.8),
  user: svgI('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>', 1.8),
};
const TOOLS = {
  course: { title: "Course Page", file: "course.json", repo: "pub" },
  grades: { title: "Gradebook", file: "grades.json", repo: "priv" },
  exams: { title: "Exams", file: "exam.json", repo: "priv" },
};

// ── State ────────────────────────────────────────────────────────────
const S = {
  user: null,          // { id, email, name, handle, twoFactor, recoveryLeft, site }
  shared: [],          // offerings in others' files you're on the team of: { owner (handle), ownerName, offering, role }
  offerings: null,     // "c/t" → { c, t, page, grades, exams: [] }
  listing: null, listError: null,
  route: { page: "home" },
  ready: false,
};

// Whose files an offering is in: "" for your own, else the owner's handle (a teaching team you're on).
// Pages inside an offering take it from the route, so links within one stay in the same owner's files.
const curOwner = () => (S.route && S.route.o) || "";
const pagesBase = () => (S.user ? S.user.site.slice(0, -(S.user.handle.length + 1)) : "");
const siteURL = (o = curOwner()) => (S.user ? (o ? `${pagesBase()}${o}/` : S.user.site) : "");
// The course page itself (the hub, server/hub.py), at Lectern's own address.
const hubURL = (c, t, o = curOwner()) => `${location.origin}/c/${encodeURIComponent(o || (S.user && S.user.handle) || "")}/${encPath(`${c}/${t}`)}/`;
const liveURL = (c, t, o = curOwner()) => { const s = siteURL(o); return s ? `${s}${encPath(`${c}/${t}/info.html`)}` : ""; };
const okey = (c, t, o = curOwner()) => `${o}|${c}/${t}`;
const offering = (c, t, o = curOwner()) => (S.offerings && S.offerings.get(okey(c, t, o))) || { c, t, o, page: false, grades: false, exams: [] };
// Your role in an offering: owner (your own), instructor or ta.
const roleIn = (c, t, o = curOwner()) => !o ? "owner" : ((S.shared.find(x => x.owner === o && x.offering === `${c}/${t}`) || {}).role || "");
const canEdit = (c, t, o) => ["owner", "coordinator"].includes(roleIn(c, t, o));   // everything (instructors: their groups' activities and announcements)
const area = (which, o = curOwner()) => (o ? `${o}.${which}` : which);
const ROLE_NAME = { owner: "Owner", coordinator: "Coordinator", instructor: "Instructor", ta: "TA", staff: "Staff" };
const A_ROLE = { coordinator: "a coordinator", instructor: "an instructor", ta: "a TA", staff: "staff" };
const ownerName = o => ((S.shared.find(x => x.owner === o) || {}).ownerName || o);

// ── Messages and windows ─────────────────────────────────────────────
// act: { label, run } puts a button on it (Undo), and keeps it up longer. A builder shows its own here too, in its own
// box (root), and says if it's about something that didn't work (bad).
function toast(msg, act, { root = $("#lt-toast-root"), bad: isBad = false } = {}) {
  if (!root.classList.contains("lt-toasts")) root.className = "lt-toasts";
  const el = document.createElement("div");
  // A card in Lectern's colours: a gold tick, or a red mark for something that didn't work.
  const bad = isBad || /^(couldn't|can't|cannot|none of them|the links? didn't|nothing was|not saved|error)\b/i.test(String(msg).trim());
  el.className = "lt-toast" + (bad ? " bad" : ""); el.setAttribute("role", bad ? "alert" : "status");
  el.innerHTML = `<span class="lt-toast-ic" aria-hidden="true">${bad
    ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 7v6M12 17h.01"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6.5 12.5 3.5 3.5 7.5-8"/></svg>'}</span><span class="lt-toast-t"></span>`;
  el.querySelector(".lt-toast-t").textContent = msg;
  if (act && act.label && act.run) {
    const b = document.createElement("button");
    b.type = "button"; b.className = "lt-toast-act"; b.textContent = act.label;
    b.onclick = () => { el.remove(); act.run(); };
    el.append(b); el.classList.add("has-act");
  }
  root.append(el);
  setTimeout(() => el.remove(), act ? 10000 : 4200);
}
Lectern.toast = toast;
function modal(html, onReady, { sticky = false, onClose = null } = {}) {   // sticky: Escape and the backdrop don't close it
  const bg = document.createElement("div");
  bg.className = "lt-modal-bg";
  bg.innerHTML = `<div class="lt-modal" role="dialog" aria-modal="true">${html}</div>`;
  $("#lt-modal-root").append(bg);
  const m = bg.firstElementChild;
  const close = () => { bg.remove(); document.removeEventListener("keydown", onKey, true); if (onClose) onClose(); };
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); if (!sticky) close(); } };
  document.addEventListener("keydown", onKey, true);
  bg.addEventListener("mousedown", e => { if (e.target === bg && !sticky) close(); });
  onReady(m, close);
  const first = m.querySelector("input, select, .primary");
  if (first) first.focus();
  return close;
}
// A question with two answers. Deleting (or removing) is red, and Enter answers it; closing it is No.
function confirmBox(title, text, yes, no = "Cancel") {
  const danger = /^(delete|remove)\b/i.test(yes);
  return new Promise(res => {
    let answered = false;
    const answer = v => { if (!answered) { answered = true; res(v); } };
    modal(`<h2>${esc(title)}</h2>${text ? `<p>${text}</p>` : ""}<div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>${esc(no)}</button><button type="button" class="lt-btn ${danger ? "lt-btn-danger" : "primary"}" data-yes>${esc(yes)}</button></div>`, (m, close) => {
      m.querySelector("[data-no]").onclick = () => { answer(false); close(); };
      m.querySelector("[data-yes]").onclick = () => { answer(true); close(); };
      if (danger) setTimeout(() => m.querySelector("[data-yes]").focus(), 0);
    }, { onClose: () => answer(false) });
  });
}

// ── Splash ───────────────────────────────────────────────────────────
function showSplash(msg = "", isError = false) {
  document.documentElement.classList.remove("lt-has-session");
  document.body.className = "lt-on-splash";
  $("#app").hidden = true; $("#splash").hidden = false;
  document.title = $("title").dataset.splash || document.title;
  const st = $("#splash-status");
  st.className = `sp-hint${isError ? " is-error" : ""}`;
  st.textContent = msg || "";
}

// ── Starting a session ───────────────────────────────────────────────
function showApp() {
  document.documentElement.classList.remove("lt-has-session");
  $("#splash").hidden = true; $("#app").hidden = false;
}

async function start(user, how, team, note) {
  S.user = user;
  S.ready = true;
  if (note) setTimeout(() => toast(note), 300);
  showApp();
  renderBar();
  connectAll();
  listAll();
  // A new account on a teaching team: straight to that offering. Any other new account: to its page,
  // to turn on two-factor sign-in.
  if (team) {
    const [c, t] = team.offering.split("/");
    const isNew = Date.now() / 1000 - (user.created || 0) < 300;
    toast(`You're on the teaching team for ${c.toUpperCase()} ${t}.${isNew ? " When you have a moment, turn on two-factor sign-in (Your account)." : ""}`);
    await listed();
    return go({ page: "offering", c, t, o: team.owner });
  }
  if (how === "invite") { toast(`Welcome to Lectern, ${user.name.split(" ")[0]}. Next: turn on two-factor sign-in.`); return go({ page: "account" }); }
  route();
}
function signOut() {
  Auth.signOut().finally(() => { try { sessionStorage.clear(); } catch (_) {} location.replace("/"); });
}
// Your session ended mid-work (too long idle, or signed out elsewhere): sign in again, in a window,
// so nothing unsaved is lost; the call that noticed is then made again (auth.js, scope.js).
Auth.setReauth(() => Auth.reauthWindow(modal, S.user ? S.user.email : "", signOut)());
Lectern.reauth = Auth.reauth;

// ── Listing every course offering ────────────────────────────────────
function listAll() {
  const map = new Map();
  const add = (c, t, what, owner = "") => {
    if ([c, t].some(x => x.startsWith(".") || x.startsWith("_"))) return;
    if (owner && !S.shared.some(x => x.owner === owner && x.offering === `${c}/${t}`)) return;
    const k = okey(c, t, owner), o = map.get(k) || { c, t, o: owner, page: false, grades: false, exams: [] };
    if (what.page) o.page = true;
    if (what.grades) o.grades = true;
    if (what.exams) what.exams.forEach(e => { if (!o.exams.includes(e)) o.exams.push(e); });
    if (what.folder) o.folder = true;
    map.set(k, o);
  };
  S.listing = (async () => {
    // The teams you're on (their offerings are in their owners' files), then every owner's files you can see.
    try { S.shared = (await Auth.api("/api/teams/mine")).shared; } catch (_) {}
    const owners = ["", ...new Set(S.shared.map(x => x.owner))];
    await Promise.all(owners.map(async owner => {
      const [pv, pb] = await Promise.all([Store.tree(area(Store.PRIV, owner)), Store.tree(area(Store.PUB, owner))]);
      pb.forEach(x => {
        const p = x.path.split("/");
        if (x.type === "tree" && p.length === 2) add(p[0], p[1], { folder: true }, owner);
        if (x.type === "blob" && p.length === 3 && (p[2] === "course.json" || p[2] === "info.html")) add(p[0], p[1], { page: true }, owner);
      });
      pv.forEach(x => {
        const p = x.path.split("/");
        if (x.type === "tree" && p.length === 2) add(p[0], p[1], { folder: true }, owner);
        if (x.type === "blob" && p.length === 3 && p[2] === "grades.json") add(p[0], p[1], { grades: true }, owner);
        if (x.type === "blob" && p.length === 4 && p[3] === "exam.json") add(p[0], p[1], { exams: [p[2]] }, owner);
      });
    }));
    // A shared offering is there even before it has files.
    S.shared.forEach(x => { const [c, t] = x.offering.split("/"); add(c, t, {}, x.owner); });
    // A folder that has nothing yet counts only if it's named like a term (f26, w27, s26).
    for (const [k, o] of map) if (!o.o && !o.page && !o.grades && !o.exams.length && !isTerm(o.t)) map.delete(k);
    map.forEach(o => o.exams.sort());
    S.offerings = map; S.listError = null;
    return map;
  })().catch(e => { S.listError = e; throw e; });
  // Pages that show the list draw again when it arrives (not a builder). Your account counts your offerings.
  const redraw = () => { if (["home", "offering", "accom", "lectures", "team", "groups", "steams", "announcements", "account"].includes(S.route.page)) renderPage(); };
  S.listing.then(redraw, redraw);
  return S.listing;
}
const listed = () => (S.listing || listAll()).catch(() => null);

// ── Routes ───────────────────────────────────────────────────────────
function parseHash() {
  let p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(decodeURIComponent);
  let o = "";
  if (p[0] && /^~[a-z0-9-]+$/.test(p[0])) { o = p[0].slice(1); p = p.slice(1); }   // someone else's offering (a team you're on)
  if (S.user && o === S.user.handle) o = "";
  if (p.length >= 2 && slugOK(p[0]) && slugOK(p[1])) {
    const [c, t, tool, e] = p;
    if (tool === "course") return { page: "tool", tool, c, t, o };
    // The gradebook's three parts: Evaluations, the Gradebook (grades and students) and the course's Settings
    const part = { evaluations: "evals", gradebook: "book", grades: "book", settings: "settings" }[tool];
    if (part) return { page: "tool", tool: "grades", part, c, t, o };
    if (tool === "exams" && e && slugOK(e)) return { page: "tool", tool, c, t, e, o };
    if (tool === "accommodations") return { page: "accom", c, t, o, q: e || "" };
    if (tool === "remarks") return { page: "accom", k: "remark", c, t, o, q: e || "" };
    if (tool === "lectures" || tool === "activities") return { page: "lectures", c, t, o, w: e || "", l: p[4] || "" };
    if (tool === "team" && e) return { page: "team", c, t, o, p: e };
    if (tool === "ddahs") return { page: "ddah", c, t, o, p: e || "" };
    if ((tool === "groups" || tool === "sections") && e) return { page: "groups", c, t, o, g: e };
    if (tool === "student-teams" && e && /^\d+$/.test(e)) return { page: "steams", c, t, o, s: e };
    if (tool === "announcements") return { page: "announcements", c, t, o, a: e || "" };
    if (tool === "attendance" && e && slugOK(e)) return { page: "attend", c, t, o, e };
    if (tool === "scans" && e && slugOK(e)) return { page: "scans", c, t, o, e, b: /^\d+$/.test(p[4] || "") ? p[4] : "", q: p[4] === "questions" && p[5] ? p[5] : "" };
    if (tool === "discussions") return { page: "discuss", c, t, o, tg: e || "", id: p[4] || "" };
    return { page: "offering", c, t, o };
  }
  if (p.length === 1 && p[0] === "account") return { page: "account" };
  if (p.length === 1 && p[0] === "settings") return { page: "settings" };
  return { page: "home" };
}
const PARTS = { evals: { slug: "evaluations", title: "Evaluations" }, book: { slug: "gradebook", title: "Gradebook" }, settings: { slug: "settings", title: "Gradebook" } };
const partOf = view => view === "evals" ? "evals" : view === "settings" ? "settings" : "book";
const hashFor = r => {
  if (r.page === "home") return "#/";
  if (r.page === "account") return "#/account";
  if (r.page === "settings") return "#/settings";
  const at = `#/${r.o ? `~${r.o}/` : ""}${r.c}/${r.t}`;
  return r.page === "offering" ? at : r.page === "ddah" ? `${at}/ddahs${r.p ? `/${encodeURIComponent(r.p)}` : ""}` : r.page === "accom" ? `${at}/${r.k === "remark" ? "remarks" : "accommodations"}${r.q ? `/${encodeURIComponent(r.q)}` : ""}` : r.page === "team" ? `${at}/team/${encodeURIComponent(r.p)}` : r.page === "groups" ? `${at}/sections/${encodeURIComponent(r.g)}` : r.page === "steams" ? `${at}/student-teams/${encodeURIComponent(r.s)}` : r.page === "announcements" ? `${at}/announcements${r.a ? `/${encodeURIComponent(r.a)}` : ""}` : r.page === "attend" ? `${at}/attendance/${encodeURIComponent(r.e)}` : r.page === "scans" ? `${at}/scans/${encodeURIComponent(r.e)}${r.q ? `/questions/${encodeURIComponent(r.q)}` : r.b ? `/${r.b}` : ""}` : r.page === "discuss" ? `${at}/discussions${r.tg && r.id ? `/${encodeURIComponent(r.tg)}/${encodeURIComponent(r.id)}` : ""}` : r.page === "lectures" ? `${at}/activities${r.w ? `/${encodeURIComponent(r.w)}${r.l ? `/${encodeURIComponent(r.l)}` : ""}` : ""}` : r.tool === "exams" ? `${at}/exams/${r.e}`
    : r.tool === "grades" ? `${at}/${PARTS[r.part || "book"].slug}` : `${at}/${r.tool}`;
};
const routeKey = r => hashFor(r);
let pendingOpen = null;      // options for the next open (copy from, title), set by a button just before it navigates
function go(r, opts = null) {
  // Within an offering, links stay in the same owner's files unless they say otherwise.
  if (r.c && r.o === undefined) r = { ...r, o: curOwner() };
  pendingOpen = opts;
  const h = hashFor(r);
  if (location.hash === h) route(); else location.hash = h;
}
const scrolls = {};
let seq = 0;
async function route() {
  if (!S.ready) return;
  scrolls[routeKey(S.route)] = window.scrollY;
  const r = parseHash(), my = ++seq, prevTool = S.route.page === "tool";
  S.route = r;
  closeMenu();
  if (r.page === "tool") return openTool(r, my);
  // Coming back from a builder: what's in the repositories may have changed (a save made a new file).
  if (prevTool) listAll();
  showPageChrome();
  renderPage();
  window.scrollTo(0, scrolls[routeKey(r)] || 0);
}
window.addEventListener("hashchange", () => {
  if (/^#(invite|join|reset)=/.test(location.hash)) return location.reload();   // an invitation or reset link, pasted into this tab
  stamp(); route();
});

// ── Back and Forward ─────────────────────────────────────────────────
// Every page is a step in the browser's history: Lectern's own pages (by their address) and the pages
// inside a builder (a week, a student, the marking guide…), which have the same address, so each step
// also carries where the builder was (lt). Back/Forward (and the browser's own) go through them.
const H = { at: 0, top: 0, applying: false };
let pendingWhere = null;     // where a builder should go once it's open, after Back/Forward to its address
function stamp() {           // a step we just arrived at by address gets its number
  const st = history.state || {};
  if (st.i == null) { H.at += 1; H.top = H.at; history.replaceState({ ...st, i: H.at }, ""); }
  else H.at = st.i;
  drawNav();
}
window.addEventListener("popstate", e => {
  const st = e.state || {};
  if (st.i != null) H.at = st.i;
  drawNav();
  if (!st.lt) return;
  // Same address (inside a builder): put the builder back where it was. Otherwise route() opens the
  // builder first, then this is applied.
  if (S.route.page === "tool" && hashFor(S.route) === location.hash && Lectern.tools[S.route.tool] && Lectern.active === S.route.tool) applyWhere(Lectern.tools[S.route.tool], st.lt);
  else pendingWhere = st.lt;
});
function applyWhere(t, lt) {
  if (!t.api.goto) return;
  H.applying = true;
  try { t.api.goto(lt); } finally { setTimeout(() => { H.applying = false; }, 50); }
}
// Inside a builder: when its page changes, that's a new step (unless we're going Back/Forward to it).
function noteWhere(t) {
  if (!t.api.where || H.applying) return;
  const lt = t.api.where(), st = history.state || {};
  const url = S.route.page === "tool" ? hashFor(S.route) : location.hash;
  if (!st.lt) { history.replaceState({ ...st, lt }, "", url); return; }
  if (JSON.stringify(st.lt) === JSON.stringify(lt)) return;
  H.at += 1; H.top = H.at;
  history.pushState({ i: H.at, lt }, "", url);
  drawNav();
}
function navButtons() {
  return `<span class="lt-nav"><button type="button" data-nav="-1" title="Back to the page you were on" aria-label="Back">${svgI('<path d="M15 18l-6-6 6-6"/>')}</button><button type="button" data-nav="1" title="Forward" aria-label="Forward">${svgI('<path d="M9 18l6-6-6-6"/>')}</button></span>`;
}
function drawNav() {
  document.querySelectorAll('[data-nav="-1"]').forEach(b => { b.disabled = H.at <= 1; });
  document.querySelectorAll('[data-nav="1"]').forEach(b => { b.disabled = H.at >= H.top; });
}
document.addEventListener("click", e => {
  const b = e.target.closest && e.target.closest("[data-nav]");
  if (!b || b.disabled) return;
  e.preventDefault(); e.stopPropagation();
  b.dataset.nav === "-1" ? history.back() : history.forward();
}, true);
$("#lt-home").insertAdjacentHTML("afterend", navButtons());
stamp();

// ── Top bar and path (on Lectern's own pages) ────────────────────────
function showPageChrome() {
  pendingWhere = null;
  Lectern.show(null);
  document.body.className = "lt-on-app lt-on-page";
  $("#lt-bar").hidden = false; $("#lt-page").hidden = false;
  syncBarHeight();
}
function syncBarHeight() { document.documentElement.style.setProperty("--lt-tb", `${$("#lt-bar").offsetHeight}px`); }
new ResizeObserver(() => { if (!$("#lt-bar").hidden) syncBarHeight(); }).observe($("#lt-bar"));

function unsavedTools() {
  return Object.entries(Lectern.tools).filter(([, t]) => t.api && t.api.state().unsaved && t.api.state().path).map(([name, t]) => ({ name, path: t.api.state().path }));
}
function routeForPath(tool, path, part, o) {
  const p = path.split("/");
  if (o === undefined) o = (Lectern.tools[tool] && Lectern.tools[tool].owner) || "";
  return tool === "exams" ? { page: "tool", tool, c: p[0], t: p[1], e: p[2], o } : tool === "grades" ? { page: "tool", tool, part: part || "book", c: p[0], t: p[1], o } : { page: "tool", tool, c: p[0], t: p[1], o };
}
function renderBar() {
  const st = $("#lt-status");
  const un = unsavedTools();
  st.innerHTML = `${un.length ? `<button type="button" class="lt-pill" id="lt-unsaved" title="${esc(un.map(u => u.path).join("\n"))}">${ICON.warn}${un.length === 1 ? `<span>Not saved<span class="lt-pill-x">: ${esc(un[0].path.split("/").slice(0, un[0].name === "exams" ? 3 : 2).join("/"))} ${esc(TOOLS[un[0].name].title.toLowerCase())}</span></span>` : `${un.length} not saved`}</button>` : ""}`;
  const u = $("#lt-unsaved");
  if (u) u.onclick = () => go(routeForPath(un[0].name, un[0].path));
  const a = $("#lt-acct");
  const who = S.user ? `${ICON.user}<span>${esc(S.user.name || S.user.email)}</span>` : "";
  a.innerHTML = who ? who + CHEV : "";
  a.hidden = !who;
  if (saving) st.innerHTML = `<span class="lt-saving">${esc(savingText)}</span>`;
  if (menuEl) drawMenuSave();
}
const CHEV = '<svg class="lt-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
$("#lt-home").onclick = () => go({ page: "home" });

// ── Save: one button saves every course page, gradebook and exam with changes ──
const SAVE_WHAT = { course: "course page", grades: "gradebook", exams: "exam" };
function saveLabel(u) {
  const p = u.path.split("/");
  return u.name === "exams" ? `${p[0]}/${p[1]} ${p[2]}` : `${p[0]}/${p[1]} ${SAVE_WHAT[u.name]}`;
}
let saving = false, savingText = "";
// Save lives in the account menu; while saving, the progress shows in the bar's status.
function setSaving(t) { savingText = t; renderBar(); }
async function saveAll() {
  const un = unsavedTools().filter(u => Lectern.tools[u.name].api.save);
  if (saving || !un.length) return;
  saving = true;
  const where = "elsewhere (another tab, or another computer)";
  const done = [], failed = [];
  try {
    for (let k = 0; k < un.length; k++) {
      const u = un[k], api = Lectern.tools[u.name].api;
      setSaving(un.length > 1 ? `Saving ${k + 1} of ${un.length}…` : "Saving…");
      const p = u.path.split("/"), what = u.name === "exams" ? `${p[2]} exam` : SAVE_WHAT[u.name];
      const msg = `Update ${p[0]} ${p[1]} ${what}`;
      const t = Lectern.tools[u.name], ta = roleIn(p[0], p[1], t.owner || "") === "ta";
      // A TA saves marks only: not exams or the course page, and only the marks in a gradebook (the server
      // keeps everything else as it was, so say so first if they changed anything else).
      if (["staff", "instructor"].includes(roleIn(p[0], p[1], t.owner || ""))) { failed.push({ u, error: "Your role can look at this, but not change it: ask a coordinator." }); continue; }
      if (ta && u.name !== "grades") { failed.push({ u, error: "As a TA you can't save changes here: ask an instructor." }); continue; }
      if (ta && t.taBase && t.taBase !== noMarks(api.book())
          && !await confirmBox("Only marks are saved", "As a TA, only your marks are saved. Your other changes here (evaluations, students or settings) will be undone. Save the marks?", "Save the marks", "Cancel")) {
        failed.push({ u, error: "Not saved." }); continue;
      }
      let r;
      try { r = await api.save(msg); } catch (e) { r = { error: e.message }; }
      if (r.conflict) {
        const yes = await confirmBox("Changed elsewhere", `<code>${esc(u.path)}</code> changed ${where} since you opened it. Replace that version with yours? (Or skip it, and open it again to see the other changes.)`, "Replace it with mine", "Skip it");
        if (yes) { try { r = await api.save(msg, true); } catch (e) { r = { error: e.message }; } }
        else { failed.push({ u, error: "Skipped: it changed elsewhere." }); continue; }
      }
      if (r.ok && ta) await reopenAfterTA(t, u.path);   // show what was kept: the gradebook as saved
      if (r.ok) done.push(u); else failed.push({ u, error: r.error || "Couldn't save." });
      if (r.ok && u.name === "grades" && !ta) await syncScheme(p[0], p[1], t.owner || "").catch(e => console.warn("[Lectern] marking scheme:", e));
      if (r.ok && u.name === "grades" && ["owner", "coordinator"].includes(roleIn(p[0], p[1], t.owner || ""))) {   // marks just made visible: email those students
        const res = await Auth.api(gradesAPI(p[0], p[1], t.owner || ""), {}).catch(e => { console.warn("[Lectern] grade emails:", e); return null; });
        if (res && res.emailed) toast(`Emailed ${res.emailed} student${res.emailed === 1 ? "" : "s"} that their mark${res.emailed === 1 ? " is" : "s are"} out.`);
        if (g0()) g0().refreshNotices && g0().refreshNotices();
      }
    }
  } finally {
    saving = false; savingText = ""; renderBar();
  }
  if (failed.length) modal(`<h2>${done.length ? "Some changes weren't saved" : "Not saved"}</h2>
    ${done.length ? `<p>Saved ${esc(done.map(saveLabel).join(", "))}.</p>` : ""}
    <ul class="lt-fails">${failed.map(f => `<li><b>${esc(saveLabel(f.u))}</b>: ${esc(f.error)}</li>`).join("")}</ul>
    <div class="lt-modal-acts"><button type="button" class="lt-btn primary" data-ok>OK</button></div>`, (m, close) => { m.querySelector("[data-ok]").onclick = close; });
  else if (done.length) toast(`Saved ${done.map(saveLabel).join(", ")}.`);
  if (done.length) {   // new files: Home and the course offering's page show them
    await listAll().catch(() => null);
    const r = S.route; if (r.page === "tool" && Lectern.tools[r.tool]) toolPath(Lectern.tools[r.tool]);
  }
}
Lectern.saveAll = saveAll;
const gradesAPI = (c, t, o) => `/api/mail/${encodeURIComponent(o || curOwner() || S.user.handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/grades`;
const g0 = () => Lectern.tools.grades && Lectern.tools.grades.api;
// For the gradebook: each evaluation's marks as students know them (told, waiting to be told, changed since),
// and emailing the changes. Coordinators only (others get null).
Lectern.gradeNotices = async () => {
  const r = S.route; if (!r.c || !r.t || !["owner", "coordinator"].includes(roleIn(r.c, r.t))) return null;
  try { return await Auth.api(gradesAPI(r.c, r.t)); } catch (_) { return null; }
};
Lectern.notifyGrades = async e => { const r = S.route; return Auth.api(gradesAPI(r.c, r.t), { e, changes: true }); };

// A TA's gradebook: what it was when opened (tidied by the builder), apart from marks, to tell whether a
// TA changed anything else; and after a save, open it again from the server so it shows what was kept.
const noMarks = b => { try { const x = JSON.parse(JSON.stringify(b)); delete x.marks; return JSON.stringify(x); } catch (_) { return ""; } };
async function reopenAfterTA(t, path) {
  const where = t.api.where ? t.api.where() : null;
  try {
    await t.api.open(path.split("/").slice(0, 2).join("/"), true);
    t.taBase = noMarks(t.api.book());
    if (where && t.api.goto) t.api.goto(where);
  } catch (e) { console.warn("[Lectern] reopen:", e); }
}

// ── Deleting asks first: every delete button in Lectern and its builders opens a dialog, and its Delete goes ahead. ──
// (Not the course offering's, which asks you to type its name; nor the ones with a dialog of their own.)
const DELETES = 'button.trash, button.ic.trash, button.c.x[data-act="del"], button[data-act="del"], button[data-act="delcol"], button[data-act="tdel"], button[data-act="pol-fdel"], button[data-act="pol-bdel"], button[data-act="fld-del"], button[data-ed="delete"], button[data-ed="gdelete"], button[data-ed="sremove"], button[data-act="evdel"], button[data-act="grpdel"], button[data-at-del], button[data-del], button[data-del-break], button[data-act="pdel"], button[data-act="delvar"], button[data-act="frm"]';
// The question, from the button's own label: "Delete student (and their marks)" → "Delete student?", "And their marks."
function deleteQuestion(b) {
  let t = (b.getAttribute("title") || b.getAttribute("aria-label") || b.textContent || "").replace(/\s+/g, " ").trim().replace(/…$/, "");
  if (!/^(delete|remove)\b/i.test(t)) t = "Delete this";
  const m = t.match(/^(.*?)\s*\((.*)\)\s*$/);
  const head = (m ? m[1] : t).replace(/^(delete|remove)$/i, "$1 this");
  const more = m ? `${m[2][0].toUpperCase()}${m[2].slice(1)}.` : "";
  return { head: `${head}?`, more, yes: /^remove\b/i.test(head) ? "Remove" : "Delete" };
}
let passing = null;
function twin(b) {
  const data = [...b.attributes].filter(x => x.name.startsWith("data-") || x.name === "id");
  if (!data.length) return null;
  const sel = `${b.tagName.toLowerCase()}${data.map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join("")}`;
  const all = document.querySelectorAll(sel);
  return all.length === 1 ? all[0] : null;
}
document.addEventListener("click", async e => {
  const b = e.target.closest && e.target.closest(DELETES);
  if (!b || b.disabled || b.id === "lt-del-off") return;
  if (b === passing) { passing = null; return; }   // asked and answered: let it through
  e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
  const q = deleteQuestion(b);
  if (!await confirmBox(q.head, esc(q.more), q.yes)) return;
  const go = document.body.contains(b) ? b : twin(b);   // redrawn while it asked (e.g. a list that refreshes): the same button
  if (!go || go.disabled) return;
  passing = go; go.click();
}, true);
// Ctrl+S (⌘S) is the same Save, in a builder too.
window.addEventListener("keydown", e => {
  if (!((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s")) return;
  if (!document.body.classList.contains("lt-on-app")) return;
  e.preventDefault(); e.stopImmediatePropagation(); e.stopPropagation();
  saveAll();
}, true);

// The account menu: who's signed in, Save, your account, sign out.
let menuEl = null;
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; $("#lt-acct").setAttribute("aria-expanded", "false"); } }
$("#lt-acct").onclick = e => {
  e.stopPropagation();
  if (menuEl) return closeMenu();
  menuEl = document.createElement("div");
  menuEl.className = "lt-menu"; menuEl.setAttribute("role", "menu");
  menuEl.innerHTML = `<p>Signed in as <b>${esc(S.user && (S.user.name || S.user.email))}</b><br><span class="lt-menu-sub">${esc(S.user && S.user.email)}</span></p><hr>
       <button type="button" role="menuitem" data-m="save" class="lt-menu-save"></button><hr>
       <button type="button" role="menuitem" data-m="account">Your account</button>${S.user && S.user.admin ? `
       <button type="button" role="menuitem" data-m="settings">Lectern settings</button>` : ""}${installable() ? `
       <button type="button" role="menuitem" data-m="install">Install Lectern</button>` : ""}
       <button type="button" role="menuitem" data-m="out">Sign out</button>`;
  $("#lt-acct").after(menuEl);
  drawMenuSave();
  $("#lt-acct").setAttribute("aria-expanded", "true");
  menuEl.onclick = async ev => {
    const m = ev.target.closest("[data-m]"); if (!m || m.disabled) return;
    closeMenu();
    if (m.dataset.m === "save") saveAll();
    if (m.dataset.m === "account") go({ page: "account" });
    if (m.dataset.m === "settings") go({ page: "settings" });
    if (m.dataset.m === "install") installApp();
    if (m.dataset.m === "out") {
      const un = unsavedTools();
      if (un.length && !await confirmBox("Not saved", `${esc(un.map(saveLabel).join(", "))} ${un.length === 1 ? "has" : "have"} changes that aren't saved. Sign out and lose them?`, "Sign out", "Cancel")) return;
      Lectern.leaving = true;
      signOut();
    }
  };
};
// Install Lectern: as an app of its own (its own window and icon, in the dock or on the home screen).
// The browser's install offer is kept by boot.js; iPhones and iPads have none, so there it says how.
// Not shown once Lectern is running as the app, or in a browser that can't install it.
const runningAsApp = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
function installable() { return !runningAsApp() && !!(window.LecternInstall && window.LecternInstall.prompt || isIOS()); }
async function installApp() {
  const p = window.LecternInstall && window.LecternInstall.prompt;
  if (p) {
    window.LecternInstall.prompt = null;   // the browser offers it once
    p.prompt();
    const { outcome } = await p.userChoice;
    if (outcome === "accepted") toast("Lectern is installed. Open it from your apps, or from its icon.");
    return;
  }
  modal(`<h2>Install Lectern</h2><p>In Safari, tap <b>Share</b> (the square with an arrow), then <b>Add to Home Screen</b>. Lectern then opens from its own icon, in a window of its own.</p>
    <div class="lt-modal-acts"><button type="button" class="lt-btn primary" data-ok>OK</button></div>`, (m, close) => { m.querySelector("[data-ok]").onclick = close; });
}
// The menu's Save: what it would save, or that everything is saved.
function drawMenuSave() {
  const b = menuEl && menuEl.querySelector('[data-m="save"]'); if (!b) return;
  const un = unsavedTools();
  b.disabled = saving || !un.length;
  b.innerHTML = `<span>${saving ? esc(savingText || "Saving…") : un.length ? "Save" : "Everything is saved"}</span><kbd>${/Mac|iP/.test(navigator.platform) ? "⌘S" : "Ctrl+S"}</kbd>`;
  b.title = un.length ? `Save ${un.map(saveLabel).join(", ")}` : "";
}
document.addEventListener("click", e => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); });
document.addEventListener("keydown", e => { if (e.key === "Escape") closeMenu(); });

// The path strip: always there, e.g. Home › csc258 / f26 › Gradebook › Students › Castillo, Maya.
function renderPath(steps) {
  const nav = $("#lt-path");
  requestAnimationFrame(() => { nav.scrollLeft = nav.scrollWidth; nav.classList.toggle("scrolled", nav.scrollLeft > 0); });
  if (!nav.dataset.fade) { nav.dataset.fade = "1"; nav.addEventListener("scroll", () => nav.classList.toggle("scrolled", nav.scrollLeft > 0), { passive: true }); }
  nav.innerHTML = steps.map((s, k) => {
    const last = k === steps.length - 1;
    const inner = esc(s.label);
    const el = !last && s.go ? `<button type="button" class="lt-step" data-k="${k}" title="${inner}">${inner}</button>` : `<span class="lt-step${last ? " cur" : ""}"${last ? ' aria-current="page"' : ""} title="${inner}">${inner}</span>`;
    return el + (last ? "" : '<span class="lt-sep" aria-hidden="true">›</span>');
  }).join("");
  nav.querySelectorAll("button[data-k]").forEach(b => { b.onclick = () => steps[Number(b.dataset.k)].go(); });
  nav.scrollLeft = nav.scrollWidth;   // on a narrow screen, the end of the path is what shows
  const tail = steps.slice(1).map(s => s.label);
  document.title = tail.length ? `${tail.slice(-2).join(" · ")} · Lectern` : "Lectern";
}
// The path starts at the repository (Home: all its courses).
const HOME_STEP = { label: "Home", go: () => go({ page: "home" }) };
const offeringLabel = (c, t, o = curOwner()) => `${c} / ${t}${o ? ` (${ownerName(o)})` : ""}`;
const offeringStep = (c, t) => ({ label: offeringLabel(c, t), go: () => go({ page: "offering", c, t }) });

// ── Lectern's own pages ──────────────────────────────────────────────
function pageHTML(html) { $("#lt-page").innerHTML = html; fillDiscussions($("#lt-page")); }
// An item's discussion (an evaluation's, an activity's, an announcement's), under it in Lectern: each slot
// (data-dc-slot="<target>") gets it, mounted once per item and kept while you're in that offering.
const DC = new Map();
function discussionEl(target) {
  const r = S.route, key = `${curOwner()}/${r.c}/${r.t}/${target}`;
  let el = DC.get(key);
  if (!el || Date.now() - el._at > 60000) {
    el = document.createElement("div"); el._at = Date.now();
    mountDiscussion(el, { handle: curOwner() || S.user.handle, c: r.c, t: r.t, target, link: (tg, id) => hashFor({ page: "discuss", c: r.c, t: r.t, o: r.o, tg, id: String(id) }) });
    DC.set(key, el);
  }
  return el;
}
function fillDiscussions(root) { if (!root || !S.route.c) return; root.querySelectorAll("[data-dc-slot]").forEach(s => { if (!s.firstChild) s.appendChild(discussionEl(s.dataset.dcSlot)); }); }
Lectern.discussionEl = discussionEl;
// An evaluation's exam on its page in Grades: in Grading, Mark it from scans and Marking (Grade opens the Grading page:
// upload, mark, send marks); in Files and Links, the script and its PDFs (data-scan-files: its rows go in the list).
// Each slot (data-scan-slot="<exam folder>") gets it, kept while you stay on the page (so typing elsewhere doesn't redraw it).
const SC = new Map();
// Sending marks from scans writes the gradebook, which may be open in Grades: not over changes in it that aren't
// saved yet, and opened again after, so it shows them.
const gradesSending = r => ({ before: () => (unsavedTools().some(u => u.name === "grades") ? "Save the gradebook first: it has changes that aren't saved." : ""),
  after: async () => { const t = Lectern.tools.grades; if (!t || !t.api || !t.api.open || !t.api.state().path) return;
    const where = t.api.where ? t.api.where() : null;
    try { await t.api.open(`${r.c}/${r.t}`, true); if (t.taBase) t.taBase = noMarks(t.api.book()); if (where && t.api.goto) t.api.goto(where); } catch (e) { console.warn("[Lectern] reopen:", e); } } });
function scansEl(folder, scriptName) {
  const r = S.route, key = `${curOwner()}/${r.c}/${r.t}/${folder}`, at = location.hash;
  let el = SC.get(key);
  if (el && el._hash === at) { if (Date.now() - el._at > 10000) { el._at = Date.now(); el._view.load(); } return el; }
  if (el) el._view.leave();
  el = document.createElement("div"); el._at = Date.now(); el._hash = at;
  el._files = document.createElement("div"); el._files.className = "kit-rows";   // its script and PDFs, rows of Files and Links
  hubCSS();   // its list of booklets is the requests' list (the course page's list styles)
  el._view = scansPage({ $, esc, pageHTML, toast, confirmBox, go, api: Auth.api, renderPath, steps: [], owner: curOwner(), into: el, scriptName, filesInto: el._files,
    openExam: () => go({ page: "tool", tool: "exams", c: r.c, t: r.t, e: folder }),
    sending: gradesSending(r),
    unsaved: () => unsavedTools().some(u => u.name === "exams" && u.path === `${r.c}/${r.t}/${folder}/exam.json`) }, { page: "scans", c: r.c, t: r.t, e: folder });
  SC.set(key, el);
  return el;
}
addEventListener("hashchange", () => SC.forEach(el => { el._at = 0; }));   // back on the page after going elsewhere: read them again
Lectern.fillScans = root => { if (!root || !S.route.c) return;
  root.querySelectorAll("[data-scan-slot]").forEach(s => { if (!s.firstChild) s.appendChild(scansEl(s.dataset.scanSlot, s.dataset.scanName)); });
  root.querySelectorAll("[data-scan-files]").forEach(s => { s.replaceWith(scansEl(s.dataset.scanFiles)._files); });
  // Each session's Download Scripts (its row in Sessions): the exam's scans view fills them.
  new Set([...root.querySelectorAll("[data-dl-folder]")].map(x => x.dataset.dlFolder)).forEach(f => {
    const el = SC.get(`${curOwner()}/${S.route.c}/${S.route.t}/${f}`); if (el && el._view.fillDl) el._view.fillDl(); }); };
Lectern.fillDiscussions = fillDiscussions;
Lectern.kit = Kit;   // the Kit's pieces (kit.js), for the tools hosted in Lectern
// Who's signed in, and their role in this offering (for notes: who wrote each one).
Lectern.me = () => { const r = S.route, role = r.c && r.t ? roleIn(r.c, r.t) : "owner"; return { name: (S.user && (S.user.name || S.user.email)) || "", role: ROLE_NAME[role] || "", team: role !== "ta" && role !== "staff" }; };
function renderPage() {
  renderBar();
  const r = S.route;
  if (r.page === "home") { renderPath([{ label: HOME_STEP.label }]); return homePage(); }
  if (r.page === "offering") { renderPath([HOME_STEP, { label: offeringLabel(r.c, r.t) }]); return offeringPage(r.c, r.t); }
  if (r.page === "accom") { const L = r.k === "remark" ? "Remark Requests" : "Accommodations"; renderPath([HOME_STEP, offeringStep(r.c, r.t), r.q ? { label: L, go: () => go({ page: "accom", k: r.k, c: r.c, t: r.t }) } : { label: L }, ...(r.q ? [{ label: "Request" }] : [])]); return accomPage(r.c, r.t, r.q, r.k || ""); }
  if (r.page === "lectures") return lecturesPage({ $, esc, pageHTML, toast, confirmBox, go, Store, area, canEdit, ICON, renderPath, route: () => S.route,
    steps: [HOME_STEP, offeringStep(r.c, r.t)], uploadPublic: Lectern.uploadPublic,
    // The gradebook's evaluations: each week shows the ones dated in it, and opens one in the Evaluations.
    evaluations: async () => { const b = await getBook(r.c, r.t).catch(() => null); return b ? (b.evals || []).map(e => ({ id: e.id, name: e.name || e.label || "Evaluation", type: e.type || "assignment", title: String(e.title || "").trim(), date: e.date || "", time: e.time || "", dates: secDates(e) })) : []; },
    openEval: id => go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }, { where: { view: "evals", evalEd: id, groupEd: "", student: "", stAcc: "", stFrom: "" } }),
    groups: () => readGroups(Store, area(Store.PRIV), r.c, r.t).then(x => x.data.groups), me: S.user.id }, r);
  if (r.page === "discuss") { const key = hashFor(r);
    return discussionsPage({ $, esc, pageHTML, go, api: Auth.api, renderPath, steps: [HOME_STEP, offeringStep(r.c, r.t)], handle: curOwner() || S.user.handle, c: r.c, t: r.t, r,
      here: () => hashFor(S.route) === key, hashOf: x => hashFor({ ...x, o: r.o }) }); }
  if (r.page === "attend") {   // taking attendance: the camera, for your session (the editor's Attendance section starts it)
    const key = hashFor(r), toEval = { label: "Evaluations", go: () => go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }) };
    renderPath([HOME_STEP, offeringStep(r.c, r.t), toEval, { label: "Attendance" }]);
    pageHTML(`<div class="lt-att2"><div id="at-box"><div class="lt-loading" style="min-height:160px">Reading attendance…</div></div></div>`);
    const box = $("#at-box"), slot = Lectern._attSlot || ""; Lectern._attSlot = "";
    mountAttendance(box, { esc, toast, api: Auth.api, confirmBox, owner: curOwner() || "", c: r.c, t: r.t, e: r.e, slot,
      groups: () => readGroups(Store, area(Store.PRIV), r.c, r.t).then(x => (x.data && x.data.groups) || []),
      onDone: () => { if (hashFor(S.route) === key) Lectern.openAttendance(r.e); },
      path: ev => renderPath([HOME_STEP, offeringStep(r.c, r.t), toEval, { label: ev.name, go: () => Lectern.openAttendance(r.e) }, { label: "Attendance" }]) });
    return { leave: () => box._stop && box._stop() };
  }
  if (r.page === "scans") {   // an exam on paper: its PDFs, scans and their marks (the Exam Builder's Print and Scan opens it)
    const openExam = () => go({ page: "tool", tool: "exams", c: r.c, t: r.t, e: r.e });
    hubCSS();   // its list of booklets is the requests' list (the course page's list styles)
    return scansPage({ $, esc, pageHTML, toast, confirmBox, go, api: Auth.api, renderPath, steps: [HOME_STEP, offeringStep(r.c, r.t)], owner: curOwner(), openExam,
      openEval: id => go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }, { where: { view: "evals", evalEd: id, groupEd: "", student: "", stAcc: "", stFrom: "" } }),
      sending: gradesSending(r),
      unsaved: () => unsavedTools().some(u => u.name === "exams" && u.path === `${r.c}/${r.t}/${r.e}/exam.json`) }, r);
  }
  if (r.page === "announcements") return announcementsPage({ $, esc, pageHTML, toast, confirmBox, go, Store, area, canEdit, ICON, renderPath, route: () => S.route,
    steps: [HOME_STEP, offeringStep(r.c, r.t)], markdown: s => window.HubView.markdown(s), me: S.user.id, api: Auth.api, owner: () => curOwner() || S.user.handle,
    // What an announcement can be about (an activity, an evaluation), and the groups it can be for.
    groups: () => readGroups(Store, area(Store.PRIV), r.c, r.t).then(x => x.data.groups),
    evaluations: async () => { const b = await getBook(r.c, r.t).catch(() => null); return b ? (b.evals || []).map(e => ({ id: e.id, name: e.name || e.label || "Evaluation", type: e.type || "assignment", title: String(e.title || "").trim() })) : []; },
    activities: async () => { const t = await readPriv(`${r.c}/${r.t}/lectures.json`).catch(() => null); let d = null; try { d = t ? JSON.parse(t) : null; } catch (_) {}
      return ((d && d.weeks) || []).filter(w => !w.isBreak).flatMap(w => (w.cards || []).map(x => ({ id: x.id, week: w.label || "Week", name: x.title || x.label || "Untitled", kind: x.kind || "lecture", groups: Array.isArray(x.groups) ? x.groups.map(String) : x.group ? [String(x.group)] : [] }))); } }, r);
  if (r.page === "team") return teamMemberPage({ $, esc, pageHTML, toast, go, Store, area, canEdit, ICON, renderPath, route: () => S.route, ROLE_NAME, A_ROLE, confirmBox,
    left: async () => { toast(`You left ${r.c}/${r.t}.`); await listAll().catch(() => null); go({ page: "home" }); },
    steps: [HOME_STEP, offeringStep(r.c, r.t)], api: Auth.api, owner: () => curOwner() || S.user.handle,
    groups: () => readGroups(Store, area(Store.PRIV), r.c, r.t).then(x => x.data.groups) }, r);
  if (r.page === "ddah") { const dctx = { $, esc, pageHTML, toast, confirmBox, go, Store, area, canEdit, ICON, renderPath, route: () => S.route, ROLE_NAME,
      steps: [HOME_STEP, offeringStep(r.c, r.t)], api: Auth.api, owner: curOwner() || S.user.handle,
      book: () => getBook(r.c, r.t), about: () => readAbout(r.c, r.t).then(v => v.data) };
    return r.p ? ddahPage(dctx, r) : ddahListPage(dctx, r); }
  if (r.page === "steams") return studentTeamsPage({ $, esc, pageHTML, toast, confirmBox, modal, go, canEdit, ICON, renderPath, route: () => S.route,
    steps: [HOME_STEP, offeringStep(r.c, r.t), { label: "Evaluations", go: () => go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }) }], api: Auth.api, openFor: applies => openApplies(r.c, r.t, applies), owner: curOwner() || S.user.handle, book: () => teamsBook(r.c, r.t),
    openStudent: num => { S.studentFrom = { num: String(num), route: { ...S.route } }; go({ page: "tool", tool: "grades", part: "book", c: r.c, t: r.t }, { where: { view: "students", student: num, stFrom: "grades", stAcc: "", evalEd: "", groupEd: "" } }); } }, r);
  if (r.page === "groups") return groupPage({ $, esc, pageHTML, toast, confirmBox, go, Store, repo: area(Store.PRIV), canEdit, ICON, renderPath, route: () => S.route,
    steps: [HOME_STEP, offeringStep(r.c, r.t)], team: () => teamPeople(r.c, r.t), students: () => getBook(r.c, r.t).then(b => (b && b.students) || []) }, r);
  const ctx = { S, pageHTML, modal, toast, setUser: u => { S.user = u; renderBar(); },
    // Your offerings, and other people's you're on the team for (their owner, your role); and Sign Out (the menu's).
    offerings: () => (S.offerings ? [...S.offerings.values()] : []).map(o => ({ c: o.c, t: o.t, term: termName(o.t), owner: o.o || "", ownerName: o.o ? ownerName(o.o) : "", role: ROLE_NAME[roleIn(o.c, o.t, o.o)] || "" })),
    openOffering: (c, t, o) => go({ page: "offering", c, t, o }),
    signOut: () => $('#lt-bar [data-m="out"]') ? $('#lt-bar [data-m="out"]').click() : signOut() };
  if (r.page === "account") { renderPath([HOME_STEP, { label: "Your Account" }]); return accountPage(ctx); }
  if (r.page === "settings") { renderPath([HOME_STEP, { label: "Lectern Settings" }]);
    return settingsPage({ pageHTML, modal, toast, api: Auth.api, me: () => S.user || {}, here: () => S.route.page === "settings", openAccount: () => go({ page: "account" }) }); }
}

let homeTerm = "";   // the term picked on the home page; this term until someone picks another
function homePage() {
  const all = S.offerings ? [...S.offerings.values()].sort((a, b) => termOrder(a.t, b.t) || a.c.localeCompare(b.c)) : null;
  const terms = all ? [...new Set(all.map(o => o.t))].sort(termOrder) : [];
  // This term, or failing that the next one coming, or failing that the latest past one.
  const now = new Date(), mo = now.getMonth();
  const nowKey = (now.getFullYear() % 100) * 10 + (mo >= 8 ? 3 : mo >= 4 ? 2 : 1);
  if (!terms.includes(homeTerm)) homeTerm = terms.filter(t => termKey(t) >= nowKey).pop() || terms[0] || "";
  const termGroups = [["This term", terms.filter(t => termKey(t) === nowKey)], ["Upcoming", terms.filter(t => termKey(t) > nowKey).reverse()], ["Past terms", terms.filter(t => termKey(t) < nowKey)]].filter(g => g[1].length);
  const termOpt = t => `<option value="${esc(t)}" data-icon="${esc(ICON.term)}"${t === homeTerm ? " selected" : ""}>${esc(termName(t))}</option>`;
  pageHTML(`<div class="lt-in">
    <h1>Your Courses</h1>
    <p class="lt-lede">Each course offering is a course in one term, like <code>csc258/f26</code>, with a course page for students, its evaluations, a gradebook and a teaching team. Offerings you're on someone else's team for are here too.</p>
    <div class="lt-sec"><h2>Course Offerings</h2>${terms.length ? `<select class="lt-filter lt-term-pick" id="lt-term" aria-label="Term">${termGroups.map(([h, ts]) => `<optgroup label="${h}">${ts.map(termOpt).join("")}</optgroup>`).join("")}</select>` : ""}
      <button type="button" class="lt-btn" id="lt-imp"${all ? "" : " disabled"} title="Bring in a course offering exported from Lectern">${ICON.upload}Import</button>
      <button type="button" class="lt-btn add" id="lt-new"${all ? "" : " disabled"}>${ICON.plus}Add a Course Offering</button></div>
    <div id="lt-list"></div>
    ${all && all.length && !all.some(o => !o.o && o.c === DEMO_COURSE) ? `<p class="lt-demo-line">${ICON.demo}<span>Want to try something first? <button type="button" class="lt-link" id="lt-demo">Load the demo course</button>, a made-up course you can delete when you're done.</span></p>` : ""}
  </div>`);
  $("#lt-new").onclick = newOfferingDialog;
  $("#lt-imp").onclick = importDialog;
  if ($("#lt-demo")) $("#lt-demo").onclick = e => loadDemo(e.currentTarget);
  const ts = $("#lt-term"); if (ts) ts.onchange = () => { homeTerm = ts.value; homePage(); };
  const list = $("#lt-list");
  if (S.listError) { list.innerHTML = `<p class="lt-note err">Couldn't read your courses. ${esc(S.listError.message)} <button type="button" class="lt-link" id="lt-retry">Try again</button></p>`; $("#lt-retry").onclick = () => { listAll(); }; return; }
  if (!all) { list.innerHTML = `<div class="lt-tbox"><div class="lt-older">${'<div class="lt-ochip ghost"><div class="lt-ghost-bar" style="width:45%;height:18px;margin:0"></div></div>'.repeat(3)}</div></div>`; return; }
  if (!all.length) {
    list.innerHTML = `<div class="lt-start"><button type="button" class="lt-card new" id="lt-new2">${ICON.plus}<span>New Course Offering</span><small>A new term of a course, or a new course</small></button>
      <button type="button" class="lt-card new" id="lt-imp2">${ICON.upload}<span>Import a Course Offering</span><small>One exported from Lectern, yours or a colleague's</small></button>
      <button type="button" class="lt-card new" id="lt-demo2">${ICON.demo}<span>Try the Demo Course</span><small>A made-up sample course with students, marks and a midterm</small></button></div>`;
    $("#lt-new2").onclick = newOfferingDialog; $("#lt-imp2").onclick = importDialog; $("#lt-demo2").onclick = e => loadDemo(e.currentTarget);
    return;
  }
  // The term's courses, each with its icon and title (from about.json), over the term drawn large in the
  // window's corner (fixed: it stays put as the page scrolls).
  const offs = all.filter(o => o.t === homeTerm);
  const live = o => (o.page ? liveURL(o.c, o.t, o.o) : "");
  const team = o => (o.o ? `${esc(ownerName(o.o))}'s · ${ROLE_NAME[roleIn(o.c, o.t, o.o)] || ""}` : "");
  const known = o => (aboutCache.get(`${o.o || ""}/${o.c}/${o.t}`) || {}).data || null;
  const iconOf = o => { const a = known(o); return a && isIcon(a.icon) ? a.icon : guessIcon(o.c); };
  const iconEl = (o, k) => canEdit(o.c, o.t, o.o)
    ? `<button type="button" class="lt-oicon edit" data-chip data-pick="${k}" title="Change icon" aria-label="Change the icon for ${esc(o.c.toUpperCase())}">${courseIcon(iconOf(o))}</button>`
    : `<span class="lt-oicon">${courseIcon(iconOf(o))}</span>`;
  list.innerHTML = `<div class="lt-tbox"><span class="lt-tbox-bg" aria-hidden="true">${esc(homeTerm)}</span>
    <div class="lt-older">${offs.map((o, k) => `<div class="lt-ochip go" role="link" tabindex="0" data-k="${k}" aria-label="Open ${esc(o.c)} ${esc(o.t)}">
      <span class="lt-ochip-bg" aria-hidden="true">${courseIcon(iconOf(o))}</span>
      <span class="lt-ochip-top">${iconEl(o, k)}${o.o ? `<small class="lt-ochip-team">${team(o)}</small>` : ""}</span>
      <span class="lt-ochip-m"><b>${esc(o.c.toUpperCase())}</b><span class="lt-ochip-t" data-title>${esc((known(o) || {}).title || "")}</span></span>
      ${live(o) ? `<a class="lt-ochip-st on" href="${esc(live(o))}" target="_blank" rel="noopener" data-chip title="${esc(live(o))}"><span>${esc(new URL(live(o), location.href).pathname.replace(/\/((index|info)\.html)?$/, ""))}</span>${ICON.out}</a>`
        : `<small class="lt-ochip-st">No course page yet</small>`}
    </div>`).join("")}</div>
  </div>`;
  list.querySelectorAll("[data-k]").forEach(el => {
    const o = offs[Number(el.dataset.k)];
    const open = e => { if (e.target.closest("[data-chip]")) return; go({ page: "offering", c: o.c, t: o.t, o: o.o }); };
    el.addEventListener("click", open);
    el.addEventListener("keydown", e => { if (e.target !== el) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(e); } });
    const pick = el.querySelector("[data-pick]");
    const draw = id => { el.querySelector(".lt-oicon").innerHTML = el.querySelector(".lt-ochip-bg").innerHTML = courseIcon(id); };   // the icon, and its large copy behind the card
    if (pick) pick.onclick = () => iconPicker(iconOf(o), o.c, async id => {
      draw(id);
      try {
        const v = await readAbout(o.c, o.t, o.o || "");
        v.data.icon = id;
        v.sha = await Store.writeText(area(Store.PRIV, o.o || ""), `${o.c}/${o.t}/about.json`, JSON.stringify(v.data, null, 1) + "\n", "Icon", v.sha);
      } catch (e) { toast(`Couldn't save the icon. ${e.message}`); draw(iconOf(o)); }
    });
    // Its title and chosen icon, once its about.json is read.
    readAbout(o.c, o.t, o.o || "").then(v => {
      if (!el.isConnected) return;
      el.querySelector("[data-title]").textContent = v.data.title || "";
      draw(iconOf(o));
    }).catch(() => {});
  });
}
// Choosing a course's icon: every icon, by subject, with a search. onPick(id) gets the one clicked.
function iconPicker(current, code, onPick) {
  const groups = [...new Set(COURSE_ICONS.map(i => i.group))];
  modal(`<h2>Course Icon</h2><p>Shown on ${esc(String(code || "the course").toUpperCase())}'s card.</p>
    <input type="search" class="lt-ip-q" placeholder="Search, e.g. chemistry" autocomplete="off" spellcheck="false" aria-label="Search icons">
    <div class="lt-ip">${groups.map(g => `<section data-g><h3>${esc(g)}</h3><div class="lt-ip-grid">${COURSE_ICONS.filter(i => i.group === g).map(i =>
      `<button type="button" class="lt-ip-i${i.id === current ? " on" : ""}" data-id="${i.id}" data-q="${esc((i.name + " " + i.group + " " + i.id).toLowerCase())}" title="${esc(i.name)}" aria-label="${esc(i.name)}">${courseIcon(i.id)}<span>${esc(i.name)}</span></button>`).join("")}</div></section>`).join("")}
      <p class="lt-ip-none" hidden>No icon matches that.</p></div>
    <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button></div>`, (m, close) => {
    m.classList.add("lt-modal-wide");
    m.querySelector("[data-no]").onclick = close;
    m.querySelectorAll("[data-id]").forEach(b => { b.onclick = () => { close(); onPick(b.dataset.id); }; });
    const q = m.querySelector(".lt-ip-q");
    q.oninput = () => {
      const w = q.value.trim().toLowerCase(); let any = false;
      m.querySelectorAll("[data-g]").forEach(sec => {
        let n = 0; sec.querySelectorAll("[data-id]").forEach(b => { const ok = !w || b.dataset.q.includes(w); b.hidden = !ok; n += ok; });
        sec.hidden = !n; any = any || n > 0;
      });
      m.querySelector(".lt-ip-none").hidden = any;
    };
    const on = m.querySelector(".lt-ip-i.on"); if (on) on.scrollIntoView({ block: "center" });
  });
}
// ── Export, Import and the demo course (server/transfer.py) ─────────
const DEMO_COURSE = "demo101";
// Export: the offering as a .zip (its course page, gradebook setup, activities, sections and exams; not its
// students, marks, requests or announcements), downloaded.
async function exportOffering(c, t, btn) {
  const was = btn.innerHTML; btn.disabled = true; btn.textContent = "Exporting…";
  try {
    const r = await fetch(`/api/offerings/${encodeURIComponent(curOwner() || S.user.handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/export`, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) { let m = ""; try { m = (await r.json()).error; } catch (_) {} throw new Error(m || `Something went wrong (${r.status}).`); }
    const url = URL.createObjectURL(await r.blob()), a = document.createElement("a");
    a.href = url; a.download = `${c}-${t}.lectern.zip`; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    toast(`Exported ${c}/${t}, without its students, marks, requests or announcements.`);
  } catch (e) { toast(`Couldn't export it. ${e.message}`); }
  finally { btn.disabled = false; btn.innerHTML = was; }
}
// Import: an exported offering, as a new one of yours: its course and term (the file's, to start with: a
// new term is the usual change), with its dates moved to the new term by whole weeks.
function importDialog() {
  const now = new Date(), y = now.getFullYear() % 100, mo = now.getMonth();
  modal(`<h2>Import a Course Offering</h2><p>From a file exported from Lectern (an offering's Export button). It comes in as a new offering of yours, without the students, marks, requests or announcements it had.</p>
    <div class="lt-form">
      <label class="lt-imp-file"><span>Export file</span><input type="file" id="im-file" accept=".zip,application/zip"></label>
      <p class="lt-imp-what" id="im-what" hidden></p>
      <div id="im-rest" hidden>
        <label>Course<input type="text" id="im-c" placeholder="csc258" spellcheck="false" autocomplete="off"><small>Lower case, as in the folder name.</small></label>
        <label>Title<input type="text" id="im-title" autocomplete="off"></label>
        <div class="two">
          <label>Term<select id="im-s"><option value="f">Fall</option><option value="w">Winter</option><option value="s">Summer</option></select></label>
          <label>Year<input type="text" id="im-y" value="20${String(y).padStart(2, "0")}" inputmode="numeric" autocomplete="off"></label>
        </div>
        <label class="lt-check"><input type="checkbox" id="im-move" checked> <span>Move its dates to the new term <small id="im-move-n"></small></span></label>
      </div>
    </div>
    <p class="lt-err" id="im-err"></p>
    <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok disabled>Import</button></div>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    const $m = q => m.querySelector(q), err = $m("#im-err"), ok = $m("[data-ok]");
    let file = null, from = null;
    const send = (path, extra = {}) => { const f = new FormData(); f.append("file", file); Object.entries(extra).forEach(([k, v]) => f.append(k, v));
      return fetch(path, { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1" }, body: f })
        .then(r => r.json().catch(() => ({})).then(d => (r.ok ? d : Promise.reject(new Error(d.error || `Something went wrong (${r.status}).`))))); };
    const target = () => { const yy = /^(?:20)?(\d{2})$/.exec($m("#im-y").value.trim()); return yy ? `${$m("#im-s").value}${yy[1]}` : ""; };
    // How far the dates move: from the first Monday of the old term to the new one's (as the server does it).
    const monday = t => { const x = /^([wsf])(\d{2})$/.exec(t); if (!x) return null; const d = new Date(2000 + +x[2], { w: 0, s: 4, f: 8 }[x[1]], 1); d.setDate(1 + (8 - d.getDay()) % 7); return d; };
    const moveNote = () => { const a = monday(from && from.term), b = monday(target()), n = a && b ? Math.round((b - a) / 6048e5) : 0;
      $m("#im-move-n").textContent = n ? `(${Math.abs(n)} week${Math.abs(n) === 1 ? "" : "s"} ${n > 0 ? "later" : "earlier"}, so each keeps its weekday)` : "(it's the same term: nothing moves)"; };
    ["#im-s", "#im-y"].forEach(q => $m(q).addEventListener("input", moveNote));
    $m("#im-file").onchange = async () => {
      file = $m("#im-file").files[0] || null; from = null; err.textContent = ""; ok.disabled = true; $m("#im-rest").hidden = true; $m("#im-what").hidden = true;
      if (!file) return;
      try { from = (await send("/api/offerings/import/peek")).export; }
      catch (e) { err.textContent = e.message; return; }
      const bits = [from.hasPage && "its course page", from.hasGrades && "its evaluations", from.exams.length && `${from.exams.length} exam${from.exams.length === 1 ? "" : "s"}`].filter(Boolean);
      $m("#im-what").innerHTML = `<b>${esc(from.course.toUpperCase())} ${esc(from.termName)}</b>${from.title ? `: ${esc(from.title)}` : ""}<br><span>${esc(bits.length ? `With ${bits.join(", ").replace(/, ([^,]*)$/, " and $1")}.` : `${from.files} files.`)}</span>`;
      $m("#im-what").hidden = false; $m("#im-rest").hidden = false;
      $m("#im-c").value = from.course; $m("#im-title").value = from.title;
      // The next term after the file's, to start with (importing is mostly for a new term).
      const x = /^([wsf])(\d{2})$/.exec(from.term);
      if (x) { const order = ["w", "s", "f"], k = order.indexOf(x[1]), nk = (k + 1) % 3; $m("#im-s").value = order[nk]; $m("#im-y").value = `20${String(+x[2] + (nk === 0 ? 1 : 0)).padStart(2, "0")}`; }
      moveNote(); ok.disabled = false;
    };
    ok.onclick = async () => {
      const c = $m("#im-c").value.trim().toLowerCase().replace(/\s+/g, ""), t = target();
      if (!slugOK(c)) { err.textContent = "Enter the course as letters and numbers, e.g. csc258."; return; }
      if (!t) { err.textContent = "Enter the year, e.g. 2027."; return; }
      if (S.offerings && S.offerings.has(okey(c, t))) { err.textContent = `You already have ${c}/${t}. Choose another term.`; return; }
      ok.disabled = true; ok.textContent = "Importing…"; err.textContent = "";
      try {
        const d = await send("/api/offerings/import", { course: c, term: t, title: $m("#im-title").value.trim(), moveDates: $m("#im-move").checked ? "1" : "0" });
        close();
        toast(`Imported ${d.course}/${d.term}.${d.weeks ? ` Its dates moved ${Math.abs(d.weeks)} weeks ${d.weeks > 0 ? "later" : "earlier"}.` : ""}`);
        forgetOffering(d.course, d.term, "");
        await listAll().catch(() => null);
        go({ page: "offering", c: d.course, t: d.term, o: "" });
      } catch (e) { ok.disabled = false; ok.textContent = "Import"; err.textContent = e.message; }
    };
  });
}
// The demo course: sample-data's generic DEMO101 (A Sample Course) in this term, dated to it, with made-up students and marks.
async function loadDemo(btn) {
  if (btn) btn.disabled = true;
  try {
    const d = await Auth.api("/api/offerings/demo", {});
    forgetOffering(d.course, d.term, "");
    toast("The demo course is ready. Delete it from its page when you're done.");
    await listAll().catch(() => null);
    go({ page: "offering", c: d.course, t: d.term, o: "" });
  } catch (e) {
    if (btn) btn.disabled = false;
    if (e.code === "have") { const t = (/\/(\w+)\)/.exec(e.message) || [])[1]; if (t) return go({ page: "offering", c: DEMO_COURSE, t, o: "" }); }
    toast(`Couldn't load the demo course. ${e.message}`);
  }
}
function newOfferingDialog() {
  const now = new Date(), y = now.getFullYear() % 100, mo = now.getMonth();
  const season = mo >= 8 ? "f" : mo >= 4 ? "s" : "w";
  modal(`<h2>New Course Offering</h2><p>A course in one term, in its own folder, e.g. <code>csc258/f26</code>.</p>
    <div class="lt-form">
      <div class="lt-no-c"><label>Course<input type="text" id="no-c" placeholder="csc258" spellcheck="false" autocomplete="off"><small>Lower case, as in the folder name.</small></label>
        <button type="button" class="lt-oicon edit" id="no-icon" title="Choose its icon" aria-label="Icon">${courseIcon("book")}</button></div>
      <label>Title<input type="text" id="no-title" placeholder="e.g. Computer Organization" autocomplete="off"><small>On the course page, with the course code, term and ${esc(INSTITUTION())}.</small></label>
      <div class="two">
        <label>Term<select id="no-s"><option value="f">Fall</option><option value="w">Winter</option><option value="s">Summer</option></select></label>
        <label>Year<input type="text" id="no-y" value="20${String(y).padStart(2, "0")}" inputmode="numeric" autocomplete="off"></label>
      </div>
      <p class="lt-form-h">What each student has</p>
      <div class="two">
        <label>Identifier<input type="text" id="no-id" value="Student Number" autocomplete="off"><small>Unique for each student.</small></label>
        <label>Email domain<input type="text" id="no-dom" placeholder="e.g. mail.utoronto.ca" spellcheck="false" autocomplete="off"><small>They sign in with it. Blank: any.</small></label>
      </div>
      <label>More fields<input type="text" id="no-more" placeholder="e.g. UTORid" autocomplete="off"><small>Besides their name and email; separate them with commas. Fixed once there are students.</small></label>
    </div>
    <p class="lt-err" id="no-err"></p>
    <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn primary" data-ok>Continue</button></div>`, (m, close) => {
    m.querySelector("#no-s").value = season;
    m.querySelector("[data-no]").onclick = close;
    let icon = "", picked = false;   // guessed from the course's letters until one is picked
    const iconBtn = m.querySelector("#no-icon"), drawIcon = () => { icon = picked ? icon : guessIcon(m.querySelector("#no-c").value); iconBtn.innerHTML = courseIcon(icon); iconBtn.title = `${iconName(icon)}: choose another`; };
    m.querySelector("#no-c").addEventListener("input", drawIcon); drawIcon();
    iconBtn.onclick = () => iconPicker(icon, m.querySelector("#no-c").value, id => { icon = id; picked = true; drawIcon(); });
    const ok = async () => {
      const c = m.querySelector("#no-c").value.trim().toLowerCase().replace(/\s+/g, "");
      const yy = /^(?:20)?(\d{2})$/.exec(m.querySelector("#no-y").value.trim());
      const title = m.querySelector("#no-title").value.trim();
      const err = m.querySelector("#no-err");
      if (!slugOK(c)) { err.textContent = "Enter the course as letters and numbers, e.g. csc258."; return; }
      if (!title) { err.textContent = "Enter the course's title, e.g. Computer Organization."; return m.querySelector("#no-title").focus(); }
      if (!yy) { err.textContent = "Enter the year, e.g. 2026."; return; }
      const t = `${m.querySelector("#no-s").value}${yy[1]}`;
      const path = `${c}/${t}/about.json`, repo = area(Store.PRIV, "");
      m.querySelector("[data-ok]").disabled = true;
      try {   // its folder starts with its title (about.json): an offering that's there already keeps its own
        if (!await Store.readFile(repo, path)) await Store.writeText(repo, path, JSON.stringify({ format: "lectern-about/2", title, description: "", icon }, null, 1) + "\n", `New course offering ${c} ${t}`, null);
        // Its class list's fields (the gradebook's): what each student has, set here once.
        const gpath = `${c}/${t}/grades.json`;
        if (!await Store.readFile(repo, gpath)) {
          const dom = m.querySelector("#no-dom").value.trim().toLowerCase().replace(/^@/, "");
          const more = [...new Set(m.querySelector("#no-more").value.split(",").map(x => x.trim()).filter(x => x && !/^(e-?mail|first ?name|last ?name)$/i.test(x)))];
          const book = { format: "grade-builder/1", course: { code: c.toUpperCase(), term: termName(t) },
            fields: { idLabel: m.querySelector("#no-id").value.trim() || "Student Number", emailDomain: dom, custom: [{ id: "email", label: "Email" }, ...more.map(label => ({ id: Math.random().toString(36).slice(2, 10), label }))] },
            evals: [], groups: [], students: [], marks: {}, overrides: {}, finals: {} };
          await Store.writeText(repo, gpath, JSON.stringify(book, null, 2) + "\n", `New course offering ${c} ${t}: its gradebook`, null);
        }
      } catch (e) { err.textContent = `Couldn't make it. ${e.message}`; m.querySelector("[data-ok]").disabled = false; return; }
      close();
      forgetOffering(c, t, "");
      await listAll().catch(() => null);
      go({ page: "offering", c, t, o: "" });
    };
    m.querySelector("[data-ok]").onclick = ok;
    m.querySelectorAll("input").forEach(i => i.addEventListener("keydown", e => { if (e.key === "Enter") ok(); }));
  });
}

// The offering's title and description (about.json in its private files): the title is asked for when it's
// made, and both are changed on its page, under its code. An older offering without one starts from its
// course page's (course.json), and has one from the first change.
const aboutCache = new Map();   // "<owner>/<c>/<t>" → { data, sha }
// An offering deleted, or loaded again (the demo, an import, a new one): nothing kept of the one before (its title
// and description with the version they were read at, its evaluations' attendance, discussions and scans).
function forgetOffering(c, t, o = curOwner()) {
  const pre = `${o || ""}/${c}/${t}`;
  for (const m of [aboutCache, DC, SC]) for (const k of [...m.keys()]) if (k === pre || k.startsWith(pre + "/")) m.delete(k);
}
async function readAbout(c, t, o = curOwner()) {
  const k = `${o}/${c}/${t}`;
  if (aboutCache.has(k)) return aboutCache.get(k);
  const f = await Store.readFile(area(Store.PRIV, o), `${c}/${t}/about.json`);
  let data = null; try { data = f ? JSON.parse(f.text) : null; } catch (_) {}
  if (!data || typeof data !== "object") {
    let page = null; try { page = JSON.parse(await Store.readText(area(Store.PUB, o), `${c}/${t}/course.json`) || "null"); page = page && page.page; } catch (_) {}
    data = { format: "lectern-about/2", title: (page && page.title) || "", description: (page && page.description) || "" };
  }
  const v = { data: { ...data, format: data.format || "lectern-about/2", title: String(data.title || ""), description: String(data.description || "") }, sha: f ? f.sha : null };
  aboutCache.set(k, v);
  return v;
}
let aboutTimer = 0, aboutSaving = null, aboutAgain = null;
function saveAboutSoon(c, t, o, v, msg = "Title and description") {
  const el = $("#lt-about-st"); if (el) { el.textContent = "Saving…"; el.classList.remove("bad"); }
  clearTimeout(aboutTimer);
  aboutTimer = setTimeout(async function save() {
    if (aboutSaving) { aboutAgain = save; return; }
    aboutSaving = (async () => {
      const st = () => $("#lt-about-st");
      try {
        v.sha = await Store.writeText(area(Store.PRIV, o), `${c}/${t}/about.json`, JSON.stringify(v.data, null, 1) + "\n", msg, v.sha);
        if (st()) st().textContent = "";
      } catch (e) {
        if (st()) { st().textContent = "Not saved"; st().classList.add("bad"); }
        toast(e.conflict ? "The title or description changed somewhere else. Reload to see it; your last change wasn't saved." : `Couldn't save. ${e.message}`);
      } finally { aboutSaving = null; if (aboutAgain) { const f = aboutAgain; aboutAgain = null; f(); } }
    })();
  }, 600);
}
const INSTITUTION = () => ($(".sp-inst") && $(".sp-inst").textContent.trim()) || "";

function offeringPage(c, t) {
  const o = offering(c, t), loading = !S.offerings && !S.listError;
  const role = roleIn(c, t), edit = role === "owner" || role === "coordinator", ta = role === "ta", own = !curOwner();
  const book = path => ` data-part="${path}"${!o.grades && loading ? " disabled" : ""}`;
  // A part of the offering: a tile (the whole card opens it). Its corner: who sees it on the course page (an
  // owner or coordinator clicks it round: public, enrolled, hidden); its last line, a fact about it (filled in after).
  const tile = (id, icon, title, sub, part, off) => `<a class="lt-tile${off ? " off" : ""}" href="#" data-tile="${id}"${off ? ' aria-disabled="true"' : ""}>
      <span class="lt-tile-top"><span class="lt-tile-ic">${icon}</span></span>
      <span class="lt-tile-t">${esc(title)}</span><span class="lt-tile-s">${esc(sub)}</span><span class="lt-tile-m" data-fact="${id}"></span></a>`;
  pageHTML(`<div class="lt-in">
    <span class="lt-off-bg" id="lt-off-bg" aria-hidden="true">${courseIcon(guessIcon(c))}</span>
    <div class="lt-off-head">
      <div class="lt-off-id"><h1 class="lt-off-h1"><span>${esc(c.toUpperCase())}</span><span id="lt-h1-title"></span></h1>
        <p class="lt-term-line">${esc(termName(t))}</p>
        ${!own ? `<p class="lt-team-line">${esc(ownerName(curOwner()))}'s course offering · you're ${A_ROLE[role] || "a coordinator"}</p>` : ""}</div>
      <div class="lt-off-acts">${edit ? `<button type="button" class="lt-btn" id="lt-export" title="Download this offering as a file, to import as a new term or share with a colleague">${ICON.download}Export</button><button type="button" class="lt-btn lt-trash" id="lt-del-off" title="Delete this course offering…" aria-label="Delete this course offering">${ICON.trash}</button>` : ""}</div>
    </div>
    <div class="lt-about" id="lt-about"></div>
    ${loading ? `<p class="lt-note">Checking what it has…</p>` : ""}
    ${S.listError ? `<p class="lt-note err">Couldn't read your courses. ${esc(S.listError.message)}</p>` : ""}
    ${role === "staff" ? `<p class="lt-note">As staff you decide accommodation requests (any section's), edit the calendar and take part in discussions. You can look at everything else here, but not change it.</p>` : ""}
    ${role === "instructor" ? `<p class="lt-note">As an instructor you add and change the activities and announcements for your sections (the ones you run: set on your page in the teaching team). Everything else is the coordinators'.</p>` : ""}
    ${ta ? `<p class="lt-note">As a TA you can enter marks in the gradebook for every student, decide remark requests, and look at the evaluations and exams.</p>` : ""}
    <div class="lt-tiles" id="lt-tiles">
      ${tile("anns", ICON.megaphone || ICON.mail, "Announcements", "News for the class, each in the week of its date.", "announcements")}
      ${tile("lectures", ICON.lectures, "Activities", "The term's weeks and each week's lectures, tutorials and labs.", "lectures")}
      ${tile("evals", ICON.evals, "Evaluations", o.grades || !edit ? "Assignments, tests and exams: weights, sessions, scripts and files." : "No evaluations yet. Add the first one here.", "evaluations", !o.grades && !edit && !loading)}
      ${tile("book", ICON.grades, "Gradebook", o.grades || !edit ? "Marks, every student's grade, and the course's grade settings." : "Starts with the evaluations.", "", !o.grades && !edit && !loading)}
    </div>
    <div id="lt-loose"></div>
    <div class="lt-tiles lt-tiles2">
      ${edit || role === "staff" ? tile("accom", ICON.accom, "Accommodations", "Students' requests from the course page. Approve or reject each one.", "accommodations") : ""}
      ${edit || role === "staff" || ta ? tile("rmk", ICON.evals, "Remark Requests", "Requests to remark an evaluation once its marks are out.", "") : ""}
      ${tile("dc", ICON.chat, "Discussions", "Students' posts on the course page. Answer them here.", "")}
      <a class="lt-tile" id="lt-view-page" href="${esc(hubURL(c, t))}" target="_blank" rel="noopener" title="The course page, as students see it (a new tab)">
        <span class="lt-tile-top"><span class="lt-tile-ic">${ICON.page}</span><span class="lt-tile-out" aria-hidden="true">${ICON.out || ""}</span></span>
        <span class="lt-tile-t">Course Page</span><span class="lt-tile-s">The course's own page, as students see it. Opens in a new tab.</span>
        <span class="lt-tile-m">${esc(new URL(hubURL(c, t), location.href).pathname.replace(/\/$/, ""))}</span></a>
    </div>
    <div class="lt-blocks">
      <section class="lt-part lt-wide lt-team lt-calsec" id="lt-cal">
        <div class="lt-part-head">${ICON.lectures}<h2>Calendar</h2></div>
        <div class="lt-team-body"><p class="lt-part-text">Every week's sections and times to chat${edit ? ". Click one to move or cancel it for a week; Add an Event for a one-off" : ""}.</p>
        <div class="lt-cal-body"></div></div>
      </section>
      <section class="lt-part lt-wide lt-team" id="lt-team">
        <div class="lt-part-head">${ICON.team}<h2>Teaching Team</h2></div>
        <div class="lt-team-body"><p class="lt-part-text">Loading…</p></div>
      </section>
      <section class="lt-part lt-wide lt-team" id="lt-groups">
        <div class="lt-part-head">${GROUP_ICON}<h2>Sections</h2></div>
        <div class="lt-team-body"><p class="lt-part-text">Loading…</p></div>
      </section>
      <section class="lt-part lt-wide lt-team" id="lt-students">
        <div class="lt-part-head">${ICON.user}<h2>Students</h2></div>
        <div class="lt-team-body"><p class="lt-part-text">Loading…</p></div>
      </section>
      <section class="lt-part lt-wide lt-team" id="lt-cpage">
        <div class="lt-part-head">${ICON.page}<h2>Course Page</h2></div>
        <p class="lt-part-text">What's on the course page, and who can see it.</p>
        <div class="lt-team-body lt-page-body"></div>
      </section>
      ${edit ? `<section class="lt-part lt-wide lt-team" id="lt-email">
        <div class="lt-part-head">${ICON.mail}<h2>Email</h2></div>
        <p class="lt-part-text">How emails to the class go out, and the signature on them.</p>
        <div class="lt-team-body em-body"></div>
      </section>` : ""}
    </div>
  </div>`);
  const here = () => S.route.page === "offering" && S.route.c === c && S.route.t === t;
  const open = { anns: () => go({ page: "announcements", c, t }), lectures: () => go({ page: "lectures", c, t }),
    evals: () => go({ page: "tool", tool: "grades", part: "evals", c, t }), book: () => go({ page: "tool", tool: "grades", part: "book", c, t }),
    accom: () => go({ page: "accom", c, t }), rmk: () => go({ page: "accom", k: "remark", c, t }), dc: () => go({ page: "discuss", c, t }) };
  $$("#lt-page [data-tile]").forEach(a => { a.onclick = e => { e.preventDefault(); if (e.target.closest(".kit-vis") || a.getAttribute("aria-disabled")) return; open[a.dataset.tile](); }; });
  const fact = (id, text, hot) => { const el = $(`[data-fact="${id}"]`); if (!el || !here()) return; el.textContent = text; el.closest(".lt-tile").classList.toggle("hot", !!hot); };
  const pl = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  readPriv(`${c}/${t}/announcements.json`).then(x => { const d = x ? JSON.parse(x) : null, n = ((d && d.items) || (Array.isArray(d) ? d : [])).length; fact("anns", n ? pl(n, "announcement", "announcements") : "None yet"); }).catch(() => {});
  readPriv(`${c}/${t}/lectures.json`).then(x => { const d = x ? JSON.parse(x) : null, w = ((d && d.weeks) || []).filter(y => !y.isBreak), n = w.reduce((k, y) => k + (y.cards || []).length, 0);
    fact("lectures", w.length ? `${pl(w.length, "week", "weeks")} · ${pl(n, "activity", "activities")}` : "No weeks yet"); }).catch(() => {});
  if (o.grades) readPriv(`${c}/${t}/grades.json`).then(x => { const b = x ? JSON.parse(x) : null; if (!b) return;
    fact("evals", pl((b.evals || []).filter(e => !e.makeupFor).length, "evaluation", "evaluations"));
    fact("book", pl((b.students || []).filter(st => !st.dropped).length, "student", "students")); }).catch(() => {});
  unanswered(Auth.api, curOwner() || S.user.handle, c, t).then(n => fact("dc", n ? `${pl(n, "post", "posts")} to answer` : "No unanswered posts", n)).catch(() => {});
  if (o.grades) readAccom(c, t).then(d => { if (!d) return;
    [["accom", false], ["rmk", true]].forEach(([id, rm]) => { const n = d.requests.filter(x => (x.status === "pending" || x.unread) && (x.type === "remark") === rm).length;
      fact(id, n ? `${n} waiting for you` : "No requests waiting", n); }); }).catch(() => {});
  else { fact("accom", "No requests waiting"); fact("rmk", "No requests waiting"); }
  // Staff edit the calendar too (this week's changes, events, the course's dates), but don't post announcements.
  // Add to My Calendar: your own calendar link (every offering you're on), for Google Calendar and the rest (calsub.js).
  const calLink = () => modal(`<h2>Add to My Calendar</h2><div id="cs-box"></div><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Done</button></div>`, (m, close) => {
    m.classList.add("lt-modal-wide");
    m.querySelector("[data-no]").onclick = close;
    linkPanel(m.querySelector("#cs-box"), { get: () => Auth.api("/api/calendar-link"), post: b => Auth.api("/api/calendar-link", b), team: true, esc, btn: "lt-btn", toast,
      confirm: () => confirmBox("Make a new link?", "Your calendar link stops working, and the calendar it's in stops updating. Add the new link to your calendar instead.", "Make a New Link") });
  });
  mountOfferingCalendar($("#lt-cal .lt-cal-body"), { esc, toast, modal, confirmBox, Store, repo: area(Store.PRIV), c, t, edit: edit || role === "staff", me: S.user.id, subscribe: calLink,
    groups: () => readGroups(Store, area(Store.PRIV), c, t).then(x => (x.made && x.data && x.data.groups) || []),   // (sections not made yet: their times aren't kept)
    team: () => readPriv(`${c}/${t}/team.json`).then(x => (x ? JSON.parse(x) : {})),
    names: () => teamPeople(c, t),
    weeks: () => readPriv(`${c}/${t}/lectures.json`).then(x => { try { return (x && JSON.parse(x).weeks) || []; } catch (_) { return []; } }),
    whenField,
    announce: !edit ? null : ({ title, body, groups }) => addAnnouncement({ Store, repo: area(Store.PRIV), pub: area(Store.PUB), api: Auth.api, owner: curOwner() || S.user.handle, c, t, title, body, groups }),
    openPerson: pid => go({ page: "team", c, t, p: pid }),
    openSections: () => { const el = $("#lt-groups"); if (el) el.scrollIntoView({ behavior: "smooth", block: "start" }); } });
  const exp = $("#lt-export"); if (exp) exp.onclick = () => exportOffering(c, t, exp);
  const del = $("#lt-del-off"); if (del) del.onclick = () => deleteOfferingDialog(c, t);
  aboutPart(c, t, edit);
  teamPart(c, t);
  groupsPart(c, t);
  studentsPart(c, t);
  pagePart(c, t, edit);
  if (edit) emailCard({ box: $("#lt-email .em-body"), esc, toast, api: Auth.api, owner: curOwner() || S.user.handle, c, t });
  // Exams and handouts that no evaluation builds (made before they were linked): still reachable here.
  if (o.exams.length) docLinks(c, t).then(links => {
    const linked = new Set(Object.values(links).map(d => d.folder)), loose = o.exams.filter(e => !linked.has(e)), el = $("#lt-loose");
    if (!el || !loose.length || S.route.page !== "offering" || S.route.c !== c || S.route.t !== t) return;
    el.innerHTML = `<p class="lt-part-text lt-loose-h">Not linked to an evaluation:</p><ul class="lt-rows">${loose.map(e => `<li><button type="button" class="row" data-exam="${esc(e)}">${ICON.doc}${esc(e)}</button></li>`).join("")}</ul>`;
    el.querySelectorAll("[data-exam]").forEach(b => { b.onclick = () => go({ page: "tool", tool: "exams", c, t, e: b.dataset.exam }); });
  }).catch(() => {});
}

// Under the code: the title and the description, changed right there (they save by themselves).
async function aboutPart(c, t, edit) {
  const o = curOwner(), box = $("#lt-about");
  const here = () => S.route.page === "offering" && S.route.c === c && S.route.t === t && curOwner() === o && document.body.contains(box);
  let v;
  try { v = await readAbout(c, t, o); } catch (e) { if (here()) box.innerHTML = `<p class="lt-note err">Couldn't read the title and description. ${esc(e.message)}</p>`; return; }
  if (!here()) return;
  const d = v.data;
  { const bg = $("#lt-off-bg"); if (bg && isIcon(d.icon)) bg.innerHTML = courseIcon(d.icon); }   // the course's icon, drawn large behind the page
  if (!edit) {
    if (d.title) $("#lt-h1-title").innerHTML = `<span class="lt-h1-colon">:</span> ${esc(d.title)}`;
    $(".lt-off-h1").title = $(".lt-off-h1").textContent;
    box.innerHTML = d.description ? `<div class="lt-about-desc">${window.HubView.markdown(d.description)}</div>` : "";
    return;
  }
  $("#lt-h1-title").innerHTML = `<span class="lt-h1-colon">:</span> <span class="lt-h1-in" id="lt-title" contenteditable="plaintext-only" role="textbox" aria-label="The course's title" data-ph="Add the course's title" spellcheck="true">${esc(d.title)}</span>`;
  box.innerHTML = `<div class="lt-about-desc" id="lt-desc"></div>
    <span class="lt-about-st" id="lt-about-st" aria-live="polite"></span>`;
  const ti = $("#lt-title"), tEmpty = () => ti.classList.toggle("empty", !ti.textContent.trim());
  tEmpty();
  const full = () => { $(".lt-off-h1").title = d.title ? `${c.toUpperCase()}: ${d.title}` : ""; };
  full();
  ti.oninput = () => { d.title = ti.textContent.replace(/\s+/g, " ").trim(); tEmpty(); full(); saveAboutSoon(c, t, o, v); };
  ti.onkeydown = e => { if (e.key === "Enter") { e.preventDefault(); ti.blur(); } };
  ti.onpaste = e => { e.preventDefault(); document.execCommand("insertText", false, (e.clipboardData.getData("text/plain") || "").replace(/\s+/g, " ")); };
  richText($("#lt-desc"), { value: d.description, quiet: true, label: "The course's description", placeholder: "Add a description: what the course is about, in a few sentences. Students see it on the course page's About tab.",
    onChange: md => { d.description = md; saveAboutSoon(c, t, o, v); } });
}

// The course page's settings, in about.json (server/hub.py reads them): "lite" (only Announcements and
// Activities on it) and "audit" (anyone can see its Activities). Each tick saves straight away.
async function pagePart(c, t, edit) {
  const o = curOwner(), box = $("#lt-cpage .lt-page-body");
  const here = () => S.route.page === "offering" && S.route.c === c && S.route.t === t && curOwner() === o && document.body.contains(box);
  let v;
  try { v = await readAbout(c, t, o); } catch (e) { if (here()) box.innerHTML = `<p class="lt-note err">Couldn't read the course page's settings. ${esc(e.message)}</p>`; return; }
  if (!here()) return;
  const dis = edit ? "" : " disabled";
  const tick = (k, title, line, off) => `<label class="lx-tick${off ? " off" : ""}"><input type="checkbox" data-pg="${k}"${v.data[k] === true ? " checked" : ""}${off ? " disabled" : dis}><b>${title}</b><span>${line}</span></label>`;
  const draw = () => {
    box.innerHTML = tick("lite", "Lite course page", "Only Announcements and Activities, for anyone to see, with no signing in: for posting your own news and materials when the course is run somewhere else. No Evaluations, About, marks, requests or discussion on it.")
      + tick("audit", "Allow auditing", v.data.lite === true ? "A lite course page is open to everyone already." : "Anyone can see the Activities, signed in or not, but nothing else. Off: the course page is only for the students on the class list and the teaching team; anyone else sees its title and Sign in.", v.data.lite === true);
    wireTicks();
  };
  const SAID = { lite: ["Lite course page: Announcements and Activities, for everyone.", "Full course page."], audit: ["Auditing allowed: anyone can see the Activities.", "Auditing off: the course page is only for people in the course."] };
  const wireTicks = () => box.querySelectorAll("[data-pg]").forEach(x => { x.onchange = () => {
    const k = x.dataset.pg; v.data[k] = x.checked;
    saveAboutSoon(c, t, o, v, `${x.checked ? "" : "No "}${k === "lite" ? "lite course page" : "auditing"}`);
    toast(SAID[k][x.checked ? 0 : 1]);
    if (k === "lite") draw();
  }; });
  draw();
}

// ── The teaching team: who else works on this offering, as instructor or TA ──
// Instructors add people by email (someone without an account gets an invitation that makes one),
// change roles and remove people; anyone can leave. The server enforces what each role may do.
// ── Students: the class list (students.js): the gradebook's students, who can sign in to the course page ──
function gradebookOf(c, t, o = curOwner()) {
  const g = Lectern.tools.grades;
  return g && g.api && g.api.state().path === `${c}/${t}/grades.json` && (g.owner || "") === o ? g : null;
}
function studentsPart(c, t) {
  const box = $("#lt-students .lt-team-body"), o = curOwner(), owner = o || S.user.handle;
  return studentsCard({ box, esc, toast, modal, confirmBox, Store, area: a => area(a, o), api: Auth.api, owner, lead: canEdit(c, t), ICON, termName,
    // The sections (a student is in one of each type), and the ones a class list names (made if they're new).
    groups: () => readGroups(Store, area(Store.PRIV, o), c, t).then(x => x.data.groups),
    groupIds: names => groupIdsFor(Store, area(Store.PRIV, o), c, t, names),
    groupsChanged: () => groupsPart(c, t),
    // A student's own page, in the gradebook (their marks, accommodations, notes; dropping or deleting them).
    openStudent: num => { S.studentFrom = { num: String(num), route: { ...S.route } }; go({ page: "tool", tool: "grades", part: "book", c, t }, { where: { view: "students", student: num, stFrom: "grades", stAcc: "", evalEd: "", groupEd: "" } }); },
    here: () => S.route.page === "offering" && S.route.c === c && S.route.t === t && curOwner() === o && document.body.contains(box),
    gradebook: () => gradebookOf(c, t, o),
    // The file changed: an open gradebook reads it again when it next shows; a new one is on Home.
    changedBook: made => { const g = gradebookOf(c, t, o); if (g) g.stale = true; if (made) listAll().catch(() => null); } }, c, t);
}

// ── Student teams (studentteams.js): students in teams for an evaluation, or every evaluation in a group ──
// (Set on the evaluation's page in Evaluations: Lectern.teamsEl; the teams themselves on their own page.)
// The gradebook (its students, evaluations and groups) with the sections, and each section's type.
async function teamsBook(c, t, o = curOwner()) {
  const [b, G] = await Promise.all([getBook(c, t).catch(() => null), readGroups(Store, area(Store.PRIV, o), c, t).catch(() => ({ data: { groups: [] } }))]);
  return { ...(b || {}), groupsList: G.data.groups, sectionKinds: Object.fromEntries(G.data.groups.map(g => [g.id, sectionKind(g)])) };
}
// ── Sections (groups.js): the course's lecture, tutorial and lab sections and their weekly times ──
// (With whoever was added and hasn't accepted yet, by their pid, for coordinators: they can be set up meanwhile.)
const teamPeople = (c, t) => Auth.api(`/api/teams/${encodeURIComponent(curOwner() || S.user.handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`).then(d => [...d.people, ...(d.invites || [])].map(p => ({ id: String(p.id), name: p.name || p.email, email: p.email, ...(p.pending ? { pending: true } : {}) })));
// Someone added who hasn't accepted: where their invitation is.
const inviteState = i => !i.sent ? "Not invited yet" : i.expired ? "Invitation expired: send it again" : `Invited ${new Date(i.sent * 1000).toLocaleDateString(undefined, { month: "short", day: "numeric" })}: waiting for them to accept`;
function groupsPart(c, t) {
  const box = $("#lt-groups .lt-team-body"), o = curOwner();
  return groupsCard({ box, esc, toast, modal, go, Store, repo: area(Store.PRIV, o), lead: canEdit(c, t), ICON,
    here: () => S.route.page === "offering" && S.route.c === c && S.route.t === t && curOwner() === o && document.body.contains(box),
    students: () => getBook(c, t).then(b => (b && b.students) || []) }, c, t);
}

async function teamPart(c, t) {
  const box = $("#lt-team .lt-team-body"), o = curOwner(), owner = o || S.user.handle;
  const here = () => S.route.page === "offering" && S.route.c === c && S.route.t === t && curOwner() === o && document.body.contains(box);
  const base = `/api/teams/${encodeURIComponent(owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;
  let d;
  try { d = await Auth.api(base); } catch (e) { if (here()) box.innerHTML = `<p class="lt-note err">${esc(e.message)}</p>`; return; }
  if (!here()) return;
  const lead = d.you === "owner" || d.you === "coordinator";
  const toSend = d.invites.filter(i => !i.sent || i.expired).length;
  // Coordinator, instructor, TA or staff: a switch, like Lectern's other choices.
  const roleSeg = (cur, attrs, label, small = true) => `<span class="lt-seg${small ? " lt-seg-sm" : ""}" role="radiogroup" aria-label="${esc(label)}">${[["coordinator", "Coordinator"], ["instructor", "Instructor"], ["ta", "TA"], ["staff", "Staff"]].map(([v, n]) =>
    `<button type="button" role="radio" ${attrs} data-v="${v}" aria-checked="${cur === v}" aria-pressed="${cur === v}">${n}</button>`).join("")}</span>`;
  const roleSel = p => roleSeg(p.role, `data-role="${p.id}"`, `Role for ${p.email}`);
  box.innerHTML = `<div class="lt-st-head"><p class="lt-part-text">${lead ? "Coordinators do everything here (the team too). Instructors add and change their sections' activities and announcements. TAs enter marks for every student and decide remark requests. Staff decide accommodation requests and edit the calendar." : "The people who work on this offering."}</p></div>
    <div class="lt-olist lt-team-list kit-list"><div class="kit-count"><span>${d.people.length} member${d.people.length === 1 ? "" : "s"}${d.invites.length ? ` · ${d.invites.length} not joined yet` : ""}</span>${lead || d.you === "ta" ? `<div class="kit-tools">${lead && toSend ? `<button type="button" class="lt-btn" id="lt-team-sendall" title="Email an invitation to everyone not invited yet, or whose invitation expired">${ICON.mail}Send All Invites (${toSend})</button>` : ""}<button type="button" class="lt-btn" id="lt-team-ddah" title="${lead ? "Each TA's Description of Duties and Allocation of Hours: for TAPP, or to print" : "Your Description of Duties and Allocation of Hours"}">${DDAH_ICON}${lead ? "DDAHs" : "My DDAH"}</button>${lead ? `<button type="button" class="lt-btn add" id="lt-team-new">${ICON.plus}Add a Team Member</button>` : ""}</div>` : ""}</div>${d.people.map(p => `<div class="lt-orow lt-user">${Kit.avatar(p.name || p.email, p.role)}
        <button type="button" class="lt-user-who lt-user-open" data-person="${p.id}" title="${lead && p.role !== "owner" ? "Their role, the sections they run, office hours and contact details" : "Their sections, office hours and contact details"}"><b>${esc(p.name || p.email)}${p.id === d.me ? " (you)" : ""}</b><span>${esc(p.email)}</span></button>
        <span class="lt-orow-r">${p.role === "owner" ? Kit.pill("Owner", "yes") : Kit.pill(ROLE_NAME[p.role], p.role === "ta" || p.role === "staff" ? "grey" : "")}</span>
      </div>`).join("")}
      ${d.invites.map(i => `<div class="lt-orow lt-user lt-user-waiting">${Kit.avatar(i.name || i.email)}
        <button type="button" class="lt-user-who lt-user-open" data-person="${esc(i.id)}" title="Their role, the sections they run, office hours and DDAH: set them up before they join"><b>${esc(i.name || i.email)}</b><span>${i.name ? `${esc(i.email)} · ` : ""}${esc(inviteState(i))}</span></button>
        <span class="lt-orow-r">${lead ? `<button type="button" class="lt-btn sc-sm" data-send="${esc(i.id)}">${ICON.mail}${i.sent ? "Send Again" : "Send Invite"}</button>` : ""}${Kit.pill(ROLE_NAME[i.role] || i.role, "grey")}</span></div>`).join("")}</div>
    ${lead ? `<div id="lt-team-msg"></div>` : ""}`;
  const again = () => teamPart(c, t);
  const call = async (what, body) => { try { await Auth.api(`${base}/${what}`, body); return true; } catch (e) { toast(e.message); again(); return false; } };
  box.querySelectorAll("button[data-role]").forEach(b => {
    b.onclick = async () => {
      if (b.getAttribute("aria-pressed") === "true") return;
      b.parentElement.querySelectorAll("button").forEach(x => { const on = x === b; x.setAttribute("aria-pressed", on); x.setAttribute("aria-checked", on); });
      if (await call("role", { user: Number(b.dataset.role), role: b.dataset.v })) toast(`Now ${A_ROLE[b.dataset.v]}.`);
    };
  });
  box.querySelectorAll("[data-person]").forEach(b => { b.onclick = () => go({ page: "team", c, t, p: b.dataset.person }); });
  const dd = $("#lt-team-ddah"); if (dd) dd.onclick = () => go({ page: "ddah", c, t, ...(lead ? {} : { p: "me" }) });
  box.querySelectorAll("[data-remove]").forEach(b => {
    b.onclick = async () => {
      const me = Number(b.dataset.remove) === d.me;
      if (!await confirmBox(me ? "Leave this team?" : "Remove them from the team?", me ? `You won't see ${esc(c)}/${esc(t)} any more, unless someone adds you again.` : "They won't see this offering any more. You can add them again.", me ? "Leave" : "Remove")) return;
      if (!await call("remove", { user: Number(b.dataset.remove) })) return;
      if (me) { toast(`You left ${c}/${t}.`); await listAll().catch(() => null); return go({ page: "home" }); }
      again();
    };
  });
  // Links the server couldn't email: shown (only to coordinators) to send another way.
  const showLinks = list => {
    const msg = $("#lt-team-msg"); if (!msg || !list.length) return;
    msg.innerHTML = `<p class="lt-note">The server can't send email, so send ${list.length === 1 ? "them this link" : "each of them their link"}: they join once they open it (and sign in, or make an account). Only to them: a link works for whoever has it.
      ${list.map(x => `${list.length > 1 ? `<b>${esc(x.email)}</b>` : ""}<span class="lt-linkbox"><input type="text" readonly value="${esc(x.link)}"><button type="button" class="lt-btn" data-copy="${esc(x.link)}">Copy</button></span>`).join("")}</p>`;
    msg.querySelectorAll("[data-copy]").forEach(cp => { cp.onclick = async () => { try { await navigator.clipboard.writeText(cp.dataset.copy); toast("Copied."); } catch (_) { cp.previousElementSibling.select(); } }; });
  };
  const sent = async (r, one) => {
    await again();
    const links = r.sent.filter(x => x.link), mailed = r.sent.length - links.length;
    if (r.stopped) toast(`Sent ${r.sent.length}. ${r.stopped}`);
    else if (mailed) toast(one ? `Invitation emailed to ${r.sent[0].email}. They join once they accept it.` : `Emailed ${mailed} invitation${mailed === 1 ? "" : "s"}.`);
    else if (!r.sent.length) toast("Everyone's already been invited.");
    showLinks(links);
  };
  box.querySelectorAll("[data-send]").forEach(b => { b.onclick = async () => {
    b.disabled = true;
    try { await sent(await Auth.api(`${base}/send`, { id: b.dataset.send }), true); } catch (e) { toast(e.message); b.disabled = false; }
  }; });
  const all = $("#lt-team-sendall");
  if (all) all.onclick = async () => {
    if (!await confirmBox("Send all invites?", `${toSend} ${toSend === 1 ? "person gets" : "people get"} an email with a link to join this offering's teaching team.`, "Send")) return;
    all.disabled = true;
    try { await sent(await Auth.api(`${base}/send`, { all: true }), false); } catch (e) { toast(e.message); all.disabled = false; }
  };
  // Adding someone: their email and role, in a window; an invitation to accept, now or later.
  const add = $("#lt-team-new");
  if (add) add.onclick = () => modal(`<h2>Add a Team Member</h2><p>They get an email with a link to join this offering's teaching team, and join once they accept it (signing in, or making an account). Or add them without inviting them yet: set up their sections, office hours and DDAH, then send the invitation when you're ready.</p>
      <div class="lt-form">
        <label>Email<input type="email" id="tm-new-email" placeholder="name@utoronto.ca" autocomplete="off" spellcheck="false"></label>
        <label>Name <small>(until they join, when their account's is used)</small><input type="text" id="tm-new-name" placeholder="Optional" autocomplete="off"></label>
        <div><span class="lt-field-l">Role</span>${roleSeg("ta", 'data-newrole=""', "Role", false)}<small class="lt-role-help" id="tm-new-help"></small></div>
      </div>
      <p class="lt-err" id="tm-new-err"></p>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn" data-hold>Add Without Inviting</button><button type="button" class="lt-btn primary" data-ok>Add and Invite</button></div>`, (m, close) => {
    let newRole = "ta";
    const HELP = { coordinator: "Does everything here, the team too.", instructor: "Adds and changes the activities and announcements for the sections they run (set on their page).", ta: "Enters marks for every student and decides remark requests; sees the gradebook and exams.", staff: "Decides accommodation requests from any activity group; changes nothing else." };
    const help = () => { m.querySelector("#tm-new-help").textContent = HELP[newRole]; };
    help();
    m.querySelectorAll("button[data-newrole]").forEach(b => { b.onclick = () => { newRole = b.dataset.v; m.querySelectorAll("button[data-newrole]").forEach(x => { const on = x === b; x.setAttribute("aria-pressed", on); x.setAttribute("aria-checked", on); }); help(); }; });
    m.querySelector("[data-no]").onclick = close;
    const ok = m.querySelector("[data-ok]"), hold = m.querySelector("[data-hold]"), err = m.querySelector("#tm-new-err"), em = m.querySelector("#tm-new-email"), nm = m.querySelector("#tm-new-name");
    const send = async (now = true) => {
      const email = em.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { err.textContent = "Enter their email address."; return em.focus(); }
      ok.disabled = hold.disabled = true; err.textContent = "";
      try {
        const r = await Auth.api(`${base}/add`, { email, role: newRole, name: nm.value.trim(), send: now });
        close();
        if (!now) { await again(); toast(`Added ${(nm.value.trim() || email).replace(/\.$/, "")}. Send the invitation when you're ready.`); return; }
        await sent({ sent: [{ id: r.id, email, emailed: r.emailed, ...(r.link ? { link: r.link } : {}) }] }, true);
      } catch (x) { err.textContent = x.message; ok.disabled = hold.disabled = false; }
    };
    ok.onclick = () => send(true);
    hold.onclick = () => send(false);
    [em, nm].forEach(el => el.addEventListener("keydown", e => { if (e.key === "Enter") send(true); }));
  });
}
function deleteOfferingDialog(c, t) {
  const o = offering(c, t), name = `${c}/${t}`;
  const open = unsavedTools().filter(u => u.path.startsWith(`${name}/`));
  if (open.length) return confirmBox("Not saved", `<code>${esc(open[0].path)}</code> has changes that aren't saved. Save or discard them before deleting <code>${esc(name)}</code>.`, "OK", "Cancel");
  const what = [o.page && "its course page and files", o.grades && "its gradebook", o.exams.length && `${o.exams.length} exam${o.exams.length === 1 ? "" : "s"}`].filter(Boolean);
  modal(`<h2>Delete ${esc(name)}?</h2>
    <p>This deletes <code>${esc(name)}</code>${what.length ? `: ${esc(what.join(", ").replace(/, ([^,]*)$/, " and $1"))}` : ""}, and takes its course page off the web. The server keeps a copy of every version, so your Lectern admin can still get it back.</p>
    <div class="lt-form"><label><span>Type <code>${esc(name)}</code> to confirm</span><input type="text" id="del-name" autocomplete="off" spellcheck="false"></label></div>
    <p class="lt-err" id="del-err"></p>
    <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn lt-btn-danger" data-ok disabled>Delete</button></div>`, (m, close) => {
    const inp = m.querySelector("#del-name"), ok = m.querySelector("[data-ok]");
    inp.addEventListener("input", () => { ok.disabled = inp.value.trim() !== name; });
    m.querySelector("[data-no]").onclick = close;
    ok.onclick = async () => {
      ok.disabled = true; ok.textContent = "Deleting…";
      try {
        const msg = `Delete ${name}`;
        await Store.deleteFolder(area(Store.PUB), name, msg);
        await Store.deleteFolder(area(Store.PRIV), name, msg);
        forgetOffering(c, t);
        close();
        toast(`Deleted ${name}.`);
        S.offerings && S.offerings.delete(okey(c, t));
        listAll();
        go({ page: "home" });
      } catch (e) { ok.disabled = false; ok.textContent = "Delete"; m.querySelector("#del-err").textContent = e.message; }
    };
  });
}

// ── Accommodations: requests from the course page, approved or rejected here ──
// Students' requests are in your private files, <course>/<term>/accommodations.json (the server writes
// them: students don't sign in). A decision goes through the server too, which saves it and emails the student.
async function readAccom(c, t) {
  // A TA handles remark requests but can't read the file (its accommodation requests can hold medical details).
  if (roleIn(c, t) === "ta") return { requests: (await Auth.api(`/api/accommodations/remarks?owner=${encodeURIComponent(curOwner() || "")}&offering=${encodeURIComponent(`${c}/${t}`)}`)).requests || [] };
  const text = await readPriv(`${c}/${t}/accommodations.json`);
  if (!text) return { requests: [] };
  try { const d = JSON.parse(text); return { requests: Array.isArray(d.requests) ? d.requests : [] }; } catch (_) { return { requests: [], bad: true }; }
}
let serverCfg = null;
const getCfg = () => serverCfg || (serverCfg = fetch("/api/config").then(r => r.json()).catch(() => ({})));
const accomUI = { show: "pending", ev: "" };
const fmtStamp = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }); };
const STATUS = { pending: "Waiting", approved: "Approved", rejected: "Rejected" };

// The same page lists remark requests (k = "remark": the course page's Request Remark), kept in the same file.
// Decide a request; approving into a full alternate sitting asks first, then approves past its cap.
async function decideOver(body) {
  try { return await Auth.api("/api/accommodations/decide", body); }
  catch (e) {
    if (e.code !== "full" || body.over) throw e;
    if (!await confirmBox("The sitting is full", esc(e.message), "Approve Anyway")) throw new Error("Not approved: the sitting is full.");
    return Auth.api("/api/accommodations/decide", { ...body, over: true });
  }
}
async function accomPage(c, t, q = "", k = "") {
  hubCSS();
  if (accomUI.k !== `${c}/${t}/${k}`) { accomUI.k = `${c}/${t}/${k}`; accomUI.q = ""; accomUI.ev = ""; }   // each list its own search
  const RM = k === "remark", here = x => go({ page: "accom", ...(RM ? { k } : {}), c, t, ...x });
  pageHTML(q ? `<div class="lt-in lt-accom"><div class="lx ed"><div id="lt-acc"><div class="lt-loading" style="min-height:160px">Reading the request…</div></div></div></div>`
    : `<div class="lt-in lt-accom"><div class="lx">
    <div class="lx-head"><h1>${RM ? "Remark Requests" : "Accommodations"}</h1></div>
    <p class="lx-lede">Requests from the course page's ${RM ? "Request Remark" : "Request Accommodation"} buttons. Open one to decide it: deciding emails the student.</p>
    <div id="lt-acc"><div class="lt-loading" style="min-height:160px">Reading requests…</div></div>
  </div></div>`);
  const mine = () => S.route.page === "accom" && S.route.c === c && S.route.t === t && (S.route.q || "") === q && (S.route.k || "") === k;
  let data, book, cfg;
  try { [data, book, cfg] = await Promise.all([readAccom(c, t), getBook(c, t).catch(() => null), getCfg()]); }
  catch (e) { if (mine()) $("#lt-acc").innerHTML = `<p class="lt-note err">Couldn't read the requests. ${esc(e.message)}</p>`; return; }
  if (!mine()) return;
  data = { ...data, requests: data.requests.filter(x => (x.type === "remark") === RM) };
  const evals = (book && book.evals) || [];
  const asks = RM ? evals.filter(e => e.remark && e.remark.on) : evals.filter(e => e.accom && ((e.accom.approval && String(e.accom.standard || "").trim()) || e.accom.alternate));
  const canDecide = true;
  const draw = () => {
    if (q) return drawOne();
    const all = data.requests.slice().sort((a, b) => String(b.submitted).localeCompare(String(a.submitted)));
    const words = String(accomUI.q || "").toLowerCase().split(/\s+/).filter(Boolean);
    const hay = r => `${r.first} ${r.last} ${r.student} ${r.email} ${r.evalName} ${r.standard || ""} ${plainOf(r.details || "")} ${r.decidedBy || ""}`.toLowerCase();
    const byEv = all.filter(r => (!accomUI.ev || r.eval === accomUI.ev) && words.every(w => hay(r).includes(w)));
    // The decision: Waiting, Approved, Rejected, or All.
    const of = st => byEv.filter(r => r.status === st), pending = of("pending");
    if (!["pending", "approved", "rejected", "all"].includes(accomUI.show)) accomUI.show = "all";
    const list = accomUI.show === "all" ? byEv : of(accomUI.show);
    // The evaluation: every one that takes requests, and any others requests were made for.
    const evNames = [...new Map([...asks.map(e => [e.id, e.name || e.label || e.id]), ...all.map(r => [r.eval, r.evalName])]).entries()];
    const notes = [
      !cfg.email ? `<p class="lt-note"><b>Emails aren't being sent:</b> the server has no SMTP settings, so students won't hear about decisions.</p>` : "",
      book && !asks.length ? `<p class="lt-note">No evaluation takes requests yet. In <button type="button" class="lt-link" data-evals>Evaluations</button>, open one and set its <b>${RM ? "Remark Requests" : "Accommodations"}</b>; then save the gradebook so its buttons appear.</p>` : "",
      data.bad ? `<p class="lt-note err"><code>accommodations.json</code> couldn't be read.</p>` : "",
    ].join("");
    // The same list as Lectern's Discussions (and the course page's): its head (what's shown, then search, the
    // evaluation and the switch) and its rows, in the course page's own styles.
    const seg = (k2, label, n) => `<button type="button" data-show="${k2}" aria-pressed="${accomUI.show === k2}">${label}${n ? ` ${n}` : ""}</button>`;
    const noun = RM ? "remark request" : "request";
    // One list (the Kit's): its count row holds the search, the evaluation and Waiting / Decided / All.
    $("#lt-acc").innerHTML = `${notes}<div class="kit-list lt-rq-list"><div class="kit-count"><span>${list.length} ${noun}${list.length === 1 ? "" : "s"}</span><div class="kit-tools">
        <label class="kit-find">${ICON.search}<input type="search" id="acc-q" placeholder="Search requests" aria-label="Search requests" value="${esc(accomUI.q || "")}"></label>
        ${evNames.length > 1 || accomUI.ev ? `<select class="lt-dc-item" id="acc-ev" aria-label="Evaluation"><option value="">Every Evaluation</option>${evNames.map(([id, n]) => `<option value="${esc(id)}"${accomUI.ev === id ? " selected" : ""}>${esc(n || id)}</option>`).join("")}</select>` : ""}
        <div class="kit-seg dc-sort" role="tablist">${seg("pending", "Waiting", pending.length)}${seg("approved", "Approved", 0)}${seg("rejected", "Rejected", 0)}${seg("all", "All", 0)}</div></div></div>
      ${list.map(reqRow).join("")}
      ${list.length ? "" : `<div class="kit-empty">${words.length ? "No requests match your search." : !all.length ? "No requests yet." : accomUI.show === "pending" ? `Nothing waiting${accomUI.ev ? " for this evaluation" : ""}: every request has a decision.` : `No ${accomUI.show === "all" ? "" : `${STATUS[accomUI.show].toLowerCase()} `}requests${accomUI.ev ? " for this evaluation" : ""}.`}</div>`}</div>`;
    const qi = $("#acc-q"); if (qi) qi.oninput = () => { accomUI.q = qi.value; const at = qi.selectionStart; draw(); const i = $("#acc-q"); if (i) { i.focus(); i.setSelectionRange(at, at); } };
    $("#lt-acc").querySelectorAll("[data-show]").forEach(b => { b.onclick = () => { accomUI.show = b.dataset.show; draw(); }; });
    const f = $("#acc-ev"); if (f) f.onchange = () => { accomUI.ev = f.value; draw(); };
    const ev = $("#lt-acc [data-evals]"); if (ev) ev.onclick = () => go({ page: "tool", tool: "grades", part: "evals", c, t });
    $("#lt-acc").querySelectorAll("[data-req]").forEach(card => {
      const open = () => here({ q: card.dataset.req });
      card.onclick = e => { if (!e.target.closest("a")) open(); };
      card.onkeydown = e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } };
    });
  };
  // One request, as an activity's or an evaluation's page: what they asked for, every decision (the
  // earlier ones too), and deciding (or changing the decision, or its note).
  const KIND = r => (r.type === "remark" ? "Remark" : r.kind === "standard" ? "Standard accommodation" : r.kind === "sitting" ? "Alternate sitting" : "Alternate accommodation");
  function drawOne() {
    const r = data.requests.find(x => x.id === q);
    if (!r) { $("#lt-acc").innerHTML = `<p class="lx-empty">That request isn't there any more. <button type="button" class="lt-link" id="acc-back">See all requests</button></p>`; $("#acc-back").onclick = () => here({}); return; }
    renderPath([HOME_STEP, offeringStep(c, t), { label: RM ? "Remark Requests" : "Accommodations", go: () => here({}) }, { label: `${r.first} ${r.last}`.trim() || "Request" }]);
    const pend = r.status === "pending", name = [r.last, r.first].filter(Boolean).join(", ");
    // One thread (like a post's and a student's notes): what they asked, then every decision and reply in order,
    // then a reply box: Approve, Reject or Just Reply, emailed to the student.
    const md = x => (window.HubView ? window.HubView.markdown(x || "") : esc(x || ""));
    const asked = r.kind === "standard" ? `<p>The standard accommodation: ${esc(r.standard)}</p>${r.details ? md(r.details) : ""}`
      : r.kind === "sitting" ? `<p>${r.addedBy ? `Put in the alternate sitting by ${esc(r.addedBy)}` : "The alternate sitting"}: ${esc(r.sittingText || "")}</p>${r.details ? md(r.details) : ""}` : md(r.details);
    const roleOf = k => ROLE_NAME[k] || "";
    const msg = (who, at, role, team, html, extra = "") => `<div class="kit-msg"><span class="kit-av${team && !/^(ta|staff)$/.test(role) ? " team" : ""}" aria-hidden="true">${esc(Kit.initials(who))}</span><div class="kit-msg-b">
        <div class="kit-msg-h"><b${team && !/^(ta|staff)$/.test(role) ? ' class="team"' : ""}>${esc(who)}</b>${at ? `<time>${esc(fmtStamp(at))}</time>` : ""}${role && roleOf(role) ? Kit.pill(roleOf(role), /^(ta|staff)$/.test(role) ? "grey" : "yes") : ""}${extra}</div>
        <div class="kit-msg-t lt-req-md">${html}</div></div></div>`;
    const items = [{ t: r.submitted || "", h: msg(name || r.student, r.submitted, "", false, asked) },
      ...decisionsOf(r).map(x => ({ t: x.decided || "", h: msg(x.decidedBy || "The teaching team", x.decided, x.decidedRole || "", true, x.note ? md(x.note) : `<p class="lx-help">${esc(STATUS[x.status] || x.status)}, with no note.</p>`, Kit.pill(STATUS[x.status] || x.status, x.status === "approved" ? "yes" : "grey")) })),
      ...replies(r).map(x => ({ t: x.at || "", h: msg(x.name || (x.team ? "The teaching team" : "The student"), x.at, x.role || "", !!x.team, md(x.text)) }))]
      .sort((x, y) => String(x.t).localeCompare(String(y.t)));
    $("#lt-acc").innerHTML = `<div class="lx-editor lt-req-ed st-${esc(r.status)}">
        <div class="lt-req-top"><div><p class="gr-kind">${r.type === "remark" ? ICON.evals : ICON.accom}${r.type === "remark" ? "Remark Request" : esc(KIND(r))}</p>
          <h2><button type="button" class="lt-link lt-req-who" id="acc-name-open" title="Their page in the gradebook">${esc(name)}</button><span class="lt-req-of"> / ${r.eval ? `<button type="button" class="lt-link" id="acc-ev-open" title="Open it in the Evaluations">${esc(r.evalName)}</button>` : esc(r.evalName)}</span></h2>
          <p class="lt-req-meta"><button type="button" class="lt-link" id="acc-st-open" title="Their page in the gradebook">${esc(r.student)}</button>${r.email ? ` · <a href="mailto:${esc(r.email)}">${esc(r.email)}</a>` : ""} · Asked ${esc(fmtStamp(r.submitted))}</p></div>
          ${Kit.pill(STATUS[r.status] || r.status, r.status === "approved" ? "yes" : r.status === "rejected" ? "grey" : "")}</div>
        <h3 class="lt-blk-h">Request and Replies</h3>
        <div class="kit-list lt-req-thread"><div class="kit-count"><span>${items.length} message${items.length === 1 ? "" : "s"}</span></div>
          ${items.map(x => x.h).join("")}
          <div class="kit-reply" id="acc-reply-box"><div class="lt-req-rt"></div>
            <div class="lt-req-cfoot"><span class="kit-seg" role="group" aria-label="With your reply">${[["approved", "Approve"], ["rejected", "Reject"], ["reply", "Just Reply"]].map(([v, l]) => `<button type="button" data-pick="${v}">${l}</button>`).join("")}</span>
              <span class="spacer"></span><button type="button" class="lt-btn" id="acc-send"></button></div>
            <p class="lt-err" id="acc-err"></p></div></div>
      </div>`;
    {
      const box = $("#acc-reply-box"), send = box.querySelector("#acc-send");
      let pick = pend ? "approved" : "reply";
      const note = richText(box.querySelector(".lt-req-rt"), { value: "", placeholder: pick === "reply" ? "Write a reply; the student sees it on the course page." : "Write a reply; the student sees it with your decision.", label: "Reply to the student" });
      const MAIL = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>';
      const show = () => { box.querySelectorAll("[data-pick]").forEach(y => y.setAttribute("aria-pressed", String(y.dataset.pick === pick)));
        send.innerHTML = `${cfg.email ? MAIL : REPLY_IC}${pick === "approved" ? "Approve" : pick === "rejected" ? "Reject" : "Reply"}${cfg.email ? " and Email" : ""}`;
        send.title = cfg.email ? `Emailed to ${r.email || "the student"}` : "No email: the server's isn't set up"; };
      show();
      box.querySelectorAll("[data-pick]").forEach(x => { x.onclick = () => { pick = x.dataset.pick; show(); }; });
      send.onclick = async () => {
        const text = note.get().trim();
        if (pick === "reply" && !text) { box.querySelector("#acc-err").textContent = "Write a reply first."; return note.el.focus(); }
        send.disabled = true;
        try {
          const d = await decideOver({ owner: curOwner() || undefined, offering: `${c}/${t}`, id: r.id, decision: pick, note: text });
          Object.assign(r, d.request);
          toast(`${pick === "approved" ? "Approved" : pick === "rejected" ? "Rejected" : "Replied"}. ${d.emailed ? `Emailed ${r.email}.` : "No email was sent (the server's email isn't set up)."}`);
          if (mine()) drawOne();
        } catch (e) { send.disabled = false; box.querySelector("#acc-err").textContent = e.message; }
      };
    }
    $("#lt-acc").querySelectorAll("[data-decide]").forEach(b => { b.onclick = () => decideDialog(r, b.dataset.decide); });
    const evB = $("#acc-ev-open"); if (evB) evB.onclick = () => go({ page: "tool", tool: "grades", part: "evals", c, t }, { where: { view: "evals", evalEd: r.eval, groupEd: "", student: "", stAcc: "", stFrom: "" } });
    const toStudent = () => go({ page: "tool", tool: "grades", part: "book", c, t }, { where: { view: "students", student: r.student, stFrom: "grades", stAcc: "", evalEd: "", groupEd: "" } });
    ["#acc-st-open", "#acc-name-open"].forEach(sel => { const x = $(sel); if (x) x.onclick = toStudent; });
  }
  // A request, as the other parts' cards are: what it is above the student's name; when and who under it; what
  // they asked for; the decision; Approve and Reject (or the other way, once decided) on the right.
  // Its state as an icon beside it, like the other parts' cards: approved ✓ (green), rejected ✕ (red), waiting ? (yellow).
  const ST_ICON = {
    approved: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.8 12.3 2.8 2.8 5.6-6"/></svg>',
    rejected: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m8.8 8.8 6.4 6.4M15.2 8.8l-6.4 6.4"/></svg>',
    pending: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M9.6 9.3a2.5 2.5 0 0 1 4.8 1c0 1.7-2.4 2.2-2.4 3.6"/><path d="M12 17h.01" stroke-width="2.8"/></svg>',
  };
  // The decision, as a comment: who decided (their initials), what and when, and their note to the student.
  const plainOf = md => String(md || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`]+/g, "").replace(/^\s*(?:[-*]|\d+\.)\s+/gm, "").replace(/\s+/g, " ").trim();
  const initials = n => String(n || "").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase() || "?";
  // Each decision, the earlier ones first (a changed decision keeps the ones before it).
  const REPLY_IC = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/></svg>';
  const decisionsOf = r => [...(Array.isArray(r.history) ? r.history : []), ...(r.status !== "pending" ? [r] : [])];
  const decisionHTML = r => `<div class="lt-cmt lt-cmt-staff"><span class="lt-cmt-av" aria-hidden="true">${esc(initials(r.decidedBy))}</span>
      <div class="lt-cmt-b"><p class="lt-cmt-h"><b>${esc(r.decidedBy || "The teaching team")}</b>${r.decided ? `<span class="lt-cmt-t">${esc(fmtStamp(r.decided))}</span>` : ""}<span class="lt-cmt-v v-${esc(r.status)}">${esc(STATUS[r.status] || r.status)}</span></p>
        ${r.note ? `<div class="lt-cmt-n lt-cmt-md">${window.HubView ? window.HubView.markdown(r.note) : esc(r.note)}</div>` : ""}</div></div>`;
  // The discussion: the decisions (each reply from the teaching team is one) and the student's replies, in order.
  const replies = r => (Array.isArray(r.replies) ? r.replies : []);
  const studentReplyHTML = x => `<div class="lt-cmt"><span class="lt-cmt-av" aria-hidden="true">${esc(initials(x.name))}</span>
      <div class="lt-cmt-b"><p class="lt-cmt-h"><b>${esc(x.name || "The student")}</b>${x.at ? `<span class="lt-cmt-t">${esc(fmtStamp(x.at))}</span>` : ""}</p>
        <div class="lt-cmt-n lt-cmt-md">${window.HubView ? window.HubView.markdown(x.text || "") : esc(x.text)}</div></div></div>`;
  const threadHTML = r => [...decisionsOf(r).map(x => ({ t: x.decided || "", h: decisionHTML(x) })), ...replies(r).map(x => ({ t: x.at || "", h: studentReplyHTML(x) }))]
    .sort((a, b) => String(a.t).localeCompare(String(b.t))).map(x => x.h).join("");
  const lastWord = r => r.status === "pending" ? "Waiting for a decision" : `${STATUS[r.status]}${r.decidedBy ? ` by ${r.decidedBy}` : ""}${r.decided ? ` · ${fmtStamp(r.decided)}` : ""}${(r.history || []).length ? ` · changed ${r.history.length} time${r.history.length > 1 ? "s" : ""}` : ""}`;
  // A request, in the Item Head style (docs/ui-patterns.md): what it is by a small icon, "Last, First / Evaluation",
  // the student's line; the status on the right; what they asked, and the last word on it.
  // A request as a row: the student's face, their name / the evaluation, what kind of request and when, who
  // decided it; its status, a pill on the right (only there).
  const decidedLine = r => [r.decidedBy ? `Decided by ${r.decidedBy}` : "", r.decided ? fmtStamp(r.decided) : "", (r.history || []).length ? `changed ${r.history.length} time${r.history.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
  const reqRow = r => `<div class="kit-row lt-rq-row st-${esc(r.status)}" data-req="${esc(r.id)}" role="button" tabindex="0">
      ${Kit.avatar([r.last, r.first].filter(Boolean).join(", ") || r.student)}
      <div class="kit-row-main"><div class="kit-row-t">${esc([r.last, r.first].filter(Boolean).join(", "))}<span class="of"> / ${esc(r.evalName)}</span></div>
        <div class="kit-row-m">${esc(`${KIND(r)} ${r.addedBy ? "added" : "requested"} · ${fmtStamp(r.submitted)}`)}</div>
        ${r.status === "pending" || !decidedLine(r) ? "" : `<div class="kit-row-m lt-rq-last">${esc(decidedLine(r))}</div>`}</div>
      <div class="kit-row-r">${r.unread ? Kit.pill("New Reply", "yes") : ""}${Kit.pill(STATUS[r.status] || r.status, r.status === "approved" ? "yes" : r.status === "rejected" ? "grey" : "")}</div></div>`;
  const reqCard = r => `<article class="lx-row lt-req lt-req-item hd-row st-${esc(r.status)}" data-req="${esc(r.id)}" role="button" tabindex="0" title="Open this request">
      <div class="lx-main hd-main"><div class="lt-rq-head">
        <span class="lt-rq-ic" aria-hidden="true">${r.type === "remark" ? ICON.evals : ICON.accom}</span><p class="lx-kind">${r.unread ? `<span class="lt-new">New reply</span>` : ""}${r.type === "remark" ? "Remark Request" : "Accommodation Request"}</p>
        <h3>${esc([r.last, r.first].filter(Boolean).join(", "))}<span class="lt-req-of"> / ${esc(r.evalName)}</span></h3>
        <p class="lx-when">${esc([r.type === "remark" ? "" : KIND(r), r.student, r.email, `Asked ${fmtStamp(r.submitted)}`].filter(Boolean).join(" · "))}</p>
        <span class="lt-req-pill v-${esc(r.status)}">${esc(r.status === "pending" ? "Waiting" : STATUS[r.status] || r.status)}</span></div>
        <p class="lx-clip">${esc(r.kind === "standard" ? r.standard : plainOf(r.details))}</p>
        ${r.status === "pending" ? "" : `<p class="lt-req-last">${esc(lastWord(r))}</p>`}
      </div>
      <span class="lx-side hd-side lt-req-go" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 6 6 6-6 6"/></svg></span>
    </article>`;
  function decideDialog(r, decision) {
    if (!r) return;
    const yes = decision === "approved", same = r.status === decision;
    modal(`<h2>${same ? "Change the note?" : `${yes ? "Approve" : "Reject"} this request?`}</h2>
      <p>${esc(r.first)} ${esc(r.last)}, ${esc(r.evalName)}: ${r.type === "remark" ? "a remark" : r.kind === "standard" ? `the standard accommodation (${esc(r.standard)})` : "an alternate accommodation"}. ${cfg.email ? `They're emailed at <b>${esc(r.email)}</b>.` : "The server has no SMTP settings, so no email is sent."}</p>
      <div class="lt-form"><div class="lt-f-rt"><span class="lt-f-l">Note to the student</span><div id="dc-note"></div><small>Optional. It goes in the email.</small></div></div>
      <p class="lt-err" id="dc-err"></p>
      <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="button" class="lt-btn ${yes ? "primary" : "lt-btn-danger"}" data-ok>${same ? "Save the Note" : yes ? "Approve" : "Reject"}</button></div>`, (m, close) => {
      m.querySelector("[data-no]").onclick = close;
      const note = richText(m.querySelector("#dc-note"), { value: r.status === "pending" ? "" : r.note || "", placeholder: r.type === "remark" ? (yes ? "e.g. Question 2 is now 8/10: your mark is updated." : "e.g. The marking scheme takes off for the missing units.") : yes ? "e.g. Write it Thursday at 6 in BA 2135." : "e.g. Please come to office hours to talk about it.", label: "Note to the student" });
      setTimeout(() => note.el.focus(), 0);
      const ok = m.querySelector("[data-ok]");
      ok.onclick = async () => {
        ok.disabled = true; ok.textContent = yes ? "Approving…" : "Rejecting…";
        try {
          const d = await decideOver({ owner: curOwner() || undefined, offering: `${c}/${t}`, id: r.id, decision, note: note.get() });
          Object.assign(r, d.request);
          close();
          toast(`${yes ? "Approved" : "Rejected"}. ${d.emailed ? `Emailed ${r.email}.` : "No email was sent (the server's email isn't set up)."}`);
          if (mine()) draw();
        } catch (e) { ok.disabled = false; ok.textContent = yes ? "Approve" : "Reject"; m.querySelector("#dc-err").textContent = e.message; }
      };
    });
  }
  draw();
}

// ── Cross-links: Grades → the course page, and evaluations ↔ their exams and handouts ──
const num = x => (Number.isFinite(+x) ? +x : 0);
const fmtW = n => String(Math.round(num(n) * 100) / 100);

// A file in your private files (grades, exams).
const readPriv = (path, o = curOwner()) => Store.readText(area(Store.PRIV, o), path);

// The gradebook for an offering: the Grade Builder's copy when it has that one open (so changes not yet
// saved count too), else the file in the private repository.
async function getBook(c, t) {
  const g = Lectern.tools.grades, path = `${c}/${t}/grades.json`;
  if (g && g.api && g.api.state().path === path && !g.stale) return g.api.book();
  if (!offering(c, t).grades) return null;
  const text = await readPriv(path);
  try { return text ? JSON.parse(text) : null; } catch (_) { return null; }
}

// The course page shows the gradebook's evaluations and course rules from its course.json: once the gradebook
// is saved, they go there too, so nothing waits for the course page to be saved. (An open course page with
// changes not saved yet gets them when it's shown, and saves them itself.)
async function syncScheme(c, t, o) {
  const path = `${c}/${t}/course.json`, repo = area(Store.PUB, o), cp = Lectern.tools.course;
  const open = cp && cp.api && cp.api.state().path === path && (cp.owner || "") === o;
  if (open && cp.api.state().unsaved) return;
  const f = await Store.readFile(repo, path); if (!f) return;
  const d = JSON.parse(f.text), g = Lectern.tools.grades;
  if (!d || !d.page || !g || !g.api) return;
  const sc = schemeOf(g.api.book(), `${c}/${t}/grades.json`);
  if (JSON.stringify(d.page.scheme) === JSON.stringify(sc)) return;
  d.page.scheme = sc;
  await Store.writeText(repo, path, JSON.stringify(d, null, 1) + "\n", `Update ${c} ${t} marking scheme`, f.sha);
  if (open) cp.stale = true;   // it opens again, from the file
}

// An evaluation's dates for some sections: [{ groups, date, time }] (the gradebook's).
const whereOf_ = o => (String(o.where || "").trim() ? { where: String(o.where).trim(), ...(mapUrl(o.place) ? { map: mapUrl(o.place), address: o.place.address || "" } : {}) } : {});
const secDates = e => (Array.isArray(e.dates) ? e.dates : []).filter(o => o && (o.groups || []).length && o.date).map(o => ({ groups: o.groups.map(String), date: String(o.date), time: String(o.time || ""), ...(o.release ? { release: String(o.release), releaseTime: String(o.releaseTime || "") } : {}), ...whereOf_(o) }));
// What the course page shows from a gradebook: each evaluation and group with its weight, date and rules.
// Never students or marks: only this goes to the public page.
function schemeOf(b, from) {
  const evals = (b.evals || []).filter(e => !e.makeupFor), groups = b.groups || [];
  const byId = id => evals.find(e => e.id === id);
  const makeups = e => (b.evals || []).filter(x => x.makeupFor === e.id);
  const notes = e => {   // what happens if it isn't submitted: makeups (each for a part of its weight) and weight moved to others
    const m = e.missed || {}, w = num(e.weight), any = id => (b.evals || []).find(x => x.id === id);
    if (m.mode !== "reweight") return [];
    const mk = (m.makeups || []).filter(x => any(x.id)), to = (m.to || []).filter(x => num(x.share) > 0 && byId(x.id) && !mk.some(y => y.id === x.id));
    const T = [...mk, ...to].reduce((t, x) => t + num(x.share), 0), k = T > 100 ? 100 / T : 1, pc = x => `${fmtW(w * num(x.share) * k / 100)}%`;
    const bits = [...mk.map(x => `the makeup ${any(x.id).name} counts for ${pc(x)}`), ...to.map(x => `${pc(x)} moves to ${byId(x.id).name}`)];
    if (!bits.length) return [];
    const rest = Math.max(0, 100 - T * k);
    return [`If it isn't submitted, ${bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}` : bits[0]}${rest > 1e-9 ? `; ${fmtW(w * rest / 100)}% counts as zero` : ""}.`];
  };
  // The same, for the course page to draw as the gradebook does: where its weight goes, part by part.
  const missedOf = e => {
    const m = e.missed || {}, w = num(e.weight), any = id => (b.evals || []).find(x => x.id === id);
    if (m.mode !== "reweight") return { missed: { mode: "zero" } };
    const mk = (m.makeups || []).filter(x => any(x.id)), to = (m.to || []).filter(x => num(x.share) > 0 && byId(x.id) && !mk.some(y => y.id === x.id));
    const T = [...mk, ...to].reduce((t, x) => t + num(x.share), 0), k = T > 100 ? 100 / T : 1, pc = x => Math.round(w * num(x.share) * k) / 100;
    return { missed: { mode: "reweight", parts: [...mk.map(x => ({ id: x.id, name: any(x.id).name, kind: "makeup", pct: pc(x) })), ...to.map(x => ({ id: x.id, name: byId(x.id).name, kind: "shift", pct: pc(x), was: num(byId(x.id).weight) }))],
      zero: Math.round(w * Math.max(0, 100 - T * k)) / 100 } };
  };
  // Accommodations (Grades → an evaluation): the standard one, and whether students can ask, until when.
  const accom = e => {
    const a = e.accom || {}, standard = String(a.standard || "").trim(), approval = !!a.approval && !!standard, alternate = !!a.alternate;
    const sits = (e.type === "test" || e.type === "exam") && (e.sittings || []).some(o => o && o.date);   // a sitting is asked for too
    if (!standard && !alternate && !sits) return {};
    return { accom: { standard, approval, alternate, ...(approval || alternate || sits) && a.by ? { by: a.by, byTime: a.byTime || "" } : {} } };
  };
  // A test's alternate sittings (another time and place to write it): when, where and its cap, for the course page.
  const sittings = e => { const L = e.type === "test" || e.type === "exam" ? (e.sittings || []).filter(o => o && o.date) : [];
    return L.length ? { sittings: L.map(o => ({ id: o.id, date: o.date, time: o.time || "", ...whereOf_(o), ...(o.room && !String(o.where || "").includes(o.room) ? { room: o.room } : {}), ...(o.cap ? { cap: o.cap } : {}) })) } : {}; };
  // Remark requests: when they open and close (the course page shows Request Remark once the student's mark is out).
  const remark = e => { const r = e.remark || {}; return r.on ? { remark: { from: r.from || "", fromTime: r.fromTime || "", by: r.by || "", byTime: r.byTime || "" } } : {}; };
  // An evaluation's files and links (Evaluations → its page): what students get for it, on the course page.
  const files = e => { const fs = (e.files || []).filter(f => f && String(f.url || "").trim()).map(f => ({ label: String(f.label || ""), url: String(f.url).trim() })); return fs.length ? { files: fs } : {}; };
  const brief = e => ({ id: e.id, name: e.name, title: String(e.title || "").trim(), ...(secDates(e).length ? { dates: secDates(e) } : {}), type: ["test", "exam", "lab", "other", "project"].includes(e.type) ? e.type : "assignment", ...(num(e.total) > 0 ? { total: num(e.total) } : {}), date: e.date || "", time: e.time || "", ...whereOf_(e), ...(e.release && !["test", "exam", "lab", "other"].includes(e.type) ? { release: e.release, releaseTime: e.releaseTime || "" } : {}), ...accom(e), ...sittings(e), ...remark(e), ...files(e), ...(e.released ? { released: true } : {}) });
  const units = [], seen = new Set();
  evals.forEach(e => {
    const g = groups.find(x => (x.members || []).includes(e.id));
    if (g) {
      if (seen.has(g.id)) return;
      seen.add(g.id);
      const mem = g.members.map(byId).filter(Boolean);
      units.push({ kind: "group", id: g.id, name: g.name, weight: num(g.weight), keep: Math.min(num(g.keep) || 1, mem.length || 1), count: mem.length, members: mem.map(m => ({ ...brief(m), notes: [] })) });
    } else units.push({ kind: "eval", ...brief(e), weight: num(e.weight), notes: notes(e), ...missedOf(e) });
  });
  // The course rules (the gradebook's Settings), worded for students, each saying whether the course page shows it
  // (its Settings choose: the rules do unless turned off; rounding and grade ranges don't unless turned on).
  const P = b.policies || {}, policies = [], pc = x => `${fmtW(x)}%`, SH = P.show || {};
  const target = t => t.startsWith("g:") ? ((groups.find(g => g.id === t.slice(2)) || {}).name ? `your average on ${groups.find(g => g.id === t.slice(2)).name}` : "") : ((b.evals || []).find(e => e.id === t) || {}).name ? `your mark on ${(b.evals || []).find(e => e.id === t).name}` : "";
  const CODE = { IPR: "IPR (in progress)", SDF: "SDF (standing deferred)", INC: "INC (incomplete)", NGA: "NGA (no grade available)", GWR: "GWR (grade withheld pending review)", AII: "AII (academic integrity issue)", WDR: "WDR (withdrawn)" };
  (P.autofail || []).forEach(a => {
    const ev = a.target && !a.target.startsWith("g:") ? (b.evals || []).find(e => e.id === a.target) : null;
    const w = a.when === "missed" || a.when === "deferred" ? (ev ? `you don't submit ${ev.name}` : "") : a.target && target(a.target);
    if (!w) return;
    const cond = a.when === "missed" ? `If ${w}` : a.when === "deferred" ? `If ${ev.name} is deferred for you` : `If ${w} is below ${pc(a.below)}`;
    const res = a.effect === "code" ? `your course grade is ${CODE[a.code] || a.code}` : `your course grade is ${a.effect === "set" ? "set to" : "at most"} ${pc(a.value)}`;
    policies.push({ id: `fail:${a.id}`, kind: "autofail", title: a.effect === "code" || (a.when || "below") !== "below" ? "Course Grade Rules" : "Automatic Fail", show: SH.rules !== false, text: `${cond}, ${res}.` });
  });
  const R = P.round || {};
  if (num(R.step) > 0) policies.push({ id: "round", kind: "round", title: "Rounding", show: !!SH.round, text: R.dir === "up" ? `Course grades are rounded up to ${num(R.step) === 1 ? "a whole percent" : `a multiple of ${pc(R.step)}`}.` : R.dir === "down" ? `Course grades are rounded down to ${num(R.step) === 1 ? "a whole percent" : `a multiple of ${pc(R.step)}`}.` : `Course grades are rounded to the nearest ${num(R.step) === 1 ? "whole percent" : pc(R.step)}.` });
  (P.buckets || []).forEach(x => policies.push({ id: `range:${x.id}`, kind: "range", title: "Grade Adjustments", show: !!SH.ranges, text: `A course grade from ${pc(x.from)} to ${pc(x.to)} becomes ${pc(x.value)}.` }));
  // Every evaluation by its date for the course page, makeups too (each says what it's a makeup for).
  return { from, units, evals: (b.evals || []).map(e => ({ ...brief(e), ...(e.makeupFor ? { makeupFor: e.makeupFor } : {}) })), policies };
}

// An evaluation's file, uploaded from Evaluations: into the offering's public files (<course>/<term>/evaluations/),
// under a name not taken yet. → its public address, for the course page's button.
// For the gradebook: the students' accommodation requests (for whoever may read them: coordinators and staff;
// others get null), and the Accommodations page, to decide them.
// Put a student in a test's alternate sitting (the test's page in Grades): an approved request, emailed to them.
// over: past the sitting's cap. A refusal's code says why ("full", "duplicate", "pending").
Lectern.assignSitting = async (e, sitting, student, over) => { const r = S.route;
  return Auth.api("/api/accommodations/assign", { owner: curOwner() || undefined, offering: `${r.c}/${r.t}`, e, sitting, student, ...(over ? { over: true } : {}) }); };
Lectern.requests = async () => {
  const r = S.route; if (!r.c || !r.t || !["owner", "coordinator", "staff"].includes(roleIn(r.c, r.t))) return null;
  try { return (await readAccom(r.c, r.t)).requests; } catch (_) { return null; }
};
// For a builder, after something that ends its page (a student dropped or deleted): the page before it,
// if Lectern has one; false if not (the builder goes to its own list).
// A student's page opened from one of Lectern's (the offering's Students): back to that page.
Lectern.back = num => { const f = S.studentFrom; if (!f || (num != null && f.num !== String(num))) return false; S.studentFrom = null; go(f.route); return true; };
// A change in a builder that isn't a step of its own (the page it was on is about to be left).
Lectern.quiet = fn => { const was = H.applying; H.applying = true; try { fn(); } finally { setTimeout(() => { H.applying = was && H.applying; }, 300); } };
// What the open offering's gradebook lets you change: everything (owner, coordinators), its marks (TAs), or
// nothing (instructors, staff): the Grade Builder disables the rest, as the server would refuse it.
Lectern.access = () => { const r = S.route; const role = r.c && r.t ? roleIn(r.c, r.t) : "owner"; return ["owner", "coordinator"].includes(role) ? "all" : role === "ta" ? "marks" : "view"; };
// A student's attendance (the gradebook's student page): { evalId: { in: {at, by} | null } } for each evaluation it was taken for.
Lectern.attendanceOf = num => { const r = S.route; if (!r.c || !r.t) return Promise.resolve({});
  return Auth.api(`/api/attendance/student?owner=${encodeURIComponent(curOwner() || "")}&offering=${encodeURIComponent(`${r.c}/${r.t}`)}&num=${encodeURIComponent(num)}`).then(d => d.evals || {}, () => ({})); };
// An evaluation's attendance, on its Sessions rows (the editor's [data-at-slot] rows): Take Attendance and each
// row's count (attendance.js attendRows). Take Attendance opens the scanner page; leaving it comes back here.
Lectern.fillAttend = (root, id) => { const r = S.route; if (!r.c || !r.t) return;
  attendRows(root, { esc, toast, api: Auth.api, confirmBox, owner: curOwner() || "", c: r.c, t: r.t, e: String(id), onScan: () => go({ page: "attend", c: r.c, t: r.t, e: String(id) }),
    onOpen: slot => { Lectern._attSlot = slot; go({ page: "attend", c: r.c, t: r.t, e: String(id) }); } }); };
Lectern.openAttendance = id => { const r = S.route; if (!r.c || !r.t) return;
  go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }, { where: { view: "evals", evalEd: String(id), groupEd: "", student: "", stAcc: "", stFrom: "" } });
  let n = 0; const find = () => { const s = document.querySelector("[data-lt-tool='grades'] .ss-box"); if (s) { const h = s.previousElementSibling || s; h.scrollIntoView({ block: "start", behavior: "smooth" }); } else if (++n < 40) setTimeout(find, 100); }; setTimeout(find, 150); };
// The Exam Builder's Print and Scan: the open exam on paper.
// A script's PDF (doc: student, key or guide; v: its version letter, if it has versions), made on the server, in a new tab.
// print: a student copy, kept as the copy its scans are marked against (only the owner and coordinators keep one).
// more: { booklets, from }: numbered copies (each booklet's number in its QR codes), from the next number by default.
Lectern.openDoc = (folder, doc, v, print, more) => { const r = S.route, o = curOwner(); if (!r.c || !r.t || !folder) return;
  const keep = print && doc === "student" && canEdit(r.c, r.t);
  window.open(`/api/scans/pdf?${new URLSearchParams({ ...(o ? { owner: o } : {}), offering: `${r.c}/${r.t}`, exam: folder, doc, ...(v ? { v } : {}), ...(keep ? { print: 1, ...(more || {}) } : {}) })}`, "_blank", "noopener");
  if (keep) setTimeout(() => { const el = SC.get(`${o}/${r.c}/${r.t}/${folder}`); if (el && el._view) el._view.load(); }, 4000); };
Lectern.openScansFor = folder => { const r = S.route; if (r.c && r.t && folder) go({ page: "scans", c: r.c, t: r.t, e: folder }); };   // from an evaluation in Grades
// The Exam Builder's Print and Scan: a script linked to an evaluation has its Scans on the evaluation's page, in
// Grades; one that isn't, its own Print and Scan page.
// A script's scanning, for printing it: { scan, wrote: {n, from}, nextBooklet, canPrint }, or null.
Lectern.scanInfo = async folder => { const r = S.route, o = curOwner(); if (!r.c || !r.t || !folder) return null;
  try { const x = await Auth.api(`/api/scans?${new URLSearchParams({ ...(o ? { owner: o } : {}), offering: `${r.c}/${r.t}`, exam: folder })}`);
    return { scan: !!(x.exam && x.exam.scan), wrote: x.wrote, nextBooklet: x.nextBooklet || 1, canPrint: !!(x.can && x.can.print) }; } catch (_) { return null; } };
// The Exam Builder's LaTeX chips (a circuit, a figure, a table), drawn by the server as the exam would be: { png, w, h }.
Lectern.texPreview = (src, preamble, macros, width) => { const r = S.route, o = curOwner(); if (!r.c || !r.t) return Promise.reject(new Error("No course offering."));
  return Auth.api("/api/scans/tex-preview", { ...(o ? { owner: o } : {}), offering: `${r.c}/${r.t}`, ...(r.e ? { exam: r.e } : {}), src, preamble, macros, ...(width ? { width } : {}) }); };
// The Exam Builder's sheets: where the PDF of tex (the student copy, or doc "guide") breaks its pages: { pages, marks }.
Lectern.texPages = (tex, doc) => { const r = S.route, o = curOwner(); if (!r.c || !r.t) return Promise.reject(new Error("No course offering."));
  return Auth.api("/api/scans/pages", { ...(o ? { owner: o } : {}), offering: `${r.c}/${r.t}`, ...(r.e ? { exam: r.e } : {}), tex, doc }); };
Lectern.openScans = () => { const r = S.route; if (!(r.page === "tool" && r.tool === "exams" && r.e)) return;
  const t = Lectern.tools.exams, st = t && t.api ? t.api.state() : {};
  if (st.link) return go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }, { where: { view: "evals", evalEd: st.link, groupEd: "", student: "", stAcc: "", stFrom: "" } });
  go({ page: "scans", c: r.c, t: r.t, e: r.e }); };
Lectern.openAccom = () => { const r = S.route; if (r.c && r.t) go({ page: "accom", c: r.c, t: r.t }); };
// One request's own page (what they asked for, every decision, and deciding it).
Lectern.openRequest = id => { const r = S.route; if (r.c && r.t) go({ page: "accom", ...(String(id).startsWith("m-") ? { k: "remark" } : {}), c: r.c, t: r.t, q: String(id) }); };
// For the gradebook: the offering's sections (an evaluation's dates for some of them), and the dropdown to pick them.
Lectern.sections = async () => { const r = S.route; if (!r.c || !r.t) return []; const G = await readGroups(Store, area(Store.PRIV), r.c, r.t); return sortSections(G.data.groups).map(g => ({ id: g.id, name: g.name || "Untitled section", kind: sectionKind(g) })); };
Lectern.pickMany = pickMany;
// For the gradebook: where a test is written (a place on the map, and a room).
Lectern.placeField = placeField;
Lectern.placeOf = placeOf;
// For the gradebook: a rich text box (a student's notes), and Markdown drawn as the course page draws it.
Lectern.richText = richText;
Lectern.markdown = md => window.HubView.markdown(md || "");
Lectern.sectionIcon = k => SECTION_ICON[k] || SECTION_ICON.lecture;
// For the gradebook: a TA's or instructor's sections (the ones they run), or null.
// The student teams (studentteams.js), for the Gradebook's By Team view; and a team set's page.
Lectern.studentTeams = async () => { const r = S.route; if (!r.c || !r.t) return null;
  return Auth.api(`/api/student-teams/${encodeURIComponent(curOwner() || S.user.handle)}/${encodeURIComponent(r.c)}/${encodeURIComponent(r.t)}`); };
// Every evaluation's teams as one file for BlockLab (the Gradebook's Export): { file, name, notes }.
Lectern.teamsExport = async () => { const r = S.route; if (!r.c || !r.t) throw new Error("Open a course offering first.");
  return Auth.api(`/api/student-teams/${encodeURIComponent(curOwner() || S.user.handle)}/${encodeURIComponent(r.c)}/${encodeURIComponent(r.t)}/export`); };
Lectern.openTeamSet = id => { const r = S.route; if (r.c && r.t) go({ page: "steams", c: r.c, t: r.t, s: String(id) }); };
// An evaluation's (or group's) page in Evaluations, by what a team set is for ("e:<id>" or "g:<id>").
function openApplies(c, t, applies) {
  const [k, id] = [String(applies).slice(0, 1), String(applies).slice(2)];
  go({ page: "tool", tool: "grades", part: "evals", c, t }, { where: { view: "evals", evalEd: k === "e" ? id : "", groupEd: k === "g" ? id : "", student: "", stAcc: "", stFrom: "" } });
}
// The Teams section of an evaluation's or a group's page in Evaluations (the Gradebook draws a slot for it).
const TMS = new Map();
Lectern.teamsEl = (applies, name) => { const r = S.route, o = curOwner(), key = `${o}/${r.c}/${r.t}/${applies}`;
  let el = TMS.get(key);
  if (!el) { const c = r.c, t = r.t; el = document.createElement("div");
    mountTeamsSection(el, { esc, toast, confirmBox, api: Auth.api, owner: o || S.user.handle, lead: canEdit(c, t), applies, name: () => el._name || "Teams",
      book: () => teamsBook(c, t, o), openTeams: id => go({ page: "steams", c, t, s: String(id) }), openGroup: id => openApplies(c, t, `g:${id}`) }, c, t);
    TMS.set(key, el); }
  else if (el._back) setTimeout(el._back, 0);
  el._name = name;
  return el; };
Lectern.myGroups = async () => {
  const r = S.route; if (!r.c || !r.t || !["ta", "instructor"].includes(roleIn(r.c, r.t))) return null;
  const G = await readGroups(Store, area(Store.PRIV), r.c, r.t);
  return new Set(G.data.groups.filter(g => runsSection(g, S.user.id)).map(g => g.id));
};
Lectern.uploadPublic = async (file, into = "evaluations") => {
  const r = S.route; if (!r.c || !r.t) throw new Error("Open a course offering first.");
  const repo = area(Store.PUB), folder = `${r.c}/${r.t}/${into === "lectures" ? "lectures" : "evaluations"}`;
  const clean = String(file.name || "file").normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^[-.]+|-+$/g, "") || "file";
  const dot = clean.lastIndexOf("."), base = dot > 0 ? clean.slice(0, dot) : clean, ext = dot > 0 ? clean.slice(dot) : "";
  const have = new Set((await Store.tree(repo)).map(x => x.path));
  let name = clean, k = 2;
  while (have.has(`${folder}/${name}`)) name = `${base}-${k++}${ext}`;
  await Store.upload(repo, `${folder}/${name}`, file, `Upload ${name} (evaluation file)`);
  return `${siteURL()}${encPath(`${folder}/${name}`)}`;
};

// The teaching team as the course page shows it (as server/hub.py's team_of does): each person, with their
// page's email, office, sections and times (team.json).
async function teamFor(c, t) {
  const owner = curOwner() || S.user.handle;
  const [d, raw, G] = await Promise.all([Auth.api(`/api/teams/${encodeURIComponent(owner)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`), readPriv(`${c}/${t}/team.json`).catch(() => null), readGroups(Store, area(Store.PRIV), c, t).catch(() => null)]);
  let info = {}; try { info = (JSON.parse(raw || "{}") || {}).people || {}; } catch (_) {}
  const fromGroups = id => (G ? G.data.groups.filter(g => runsSection(g, id)).flatMap(g => g.items.map(x => ({ kind: sectionKind(g), section: g.name, day: x.day, start: x.start, end: x.end, where: x.where, place: x.place }))) : null);
  return d.people.filter(p => (info[p.id] || {}).show !== false).map(p => {
    const me = info[p.id] || {};
    return { name: p.name || p.email, role: ["coordinator", "ta", "staff"].includes(p.role) ? p.role : "instructor", email: me.email || p.email, office: me.office || "",
      times: [...(fromGroups(p.id) || []), ...(me.times || []).filter(x => !G || x.kind === "office")].map(x => ({ kind: x.kind || "other", section: x.section || "", day: Number(x.day) || 0, start: x.start || "", end: x.end || "", where: x.where || "", ...(mapUrl(x.place) ? { map: mapUrl(x.place), address: x.place.address || "" } : {}) })) };
  });
}

// What kind of document an exam.json is: "exam" (a test), "assignment" or "handout". Before exam-builder/3 a
// "handout" was what's now an assignment.
const docKind = d => (d.layout === "handout" && d.format !== "exam-builder/3" ? "assignment" : d.layout === "assignment" || d.layout === "handout" ? d.layout : "exam");
// Each evaluation's test, assignment or handout in an offering: the Exam Builder's open one, and every exam.json
// that names the evaluation it's for. → { evaluation id: { folder, total, layout } }
async function docLinks(c, t) {
  const out = {}, x = Lectern.tools.exams, live = x && x.api ? x.api.state() : null;
  const add = (folder, d) => { if (d.link && !out[d.link]) out[d.link] = { folder, total: num(d.total), layout: docKind(d), versions: Math.max(1, num(d.versions) || 1) }; };
  if (live && live.path && live.path.startsWith(`${c}/${t}/`)) add(live.path.split("/")[2], live);
  await Promise.all(offering(c, t).exams.map(async e => {
    if (live && live.path === `${c}/${t}/${e}/exam.json`) return;
    try { const j = JSON.parse(await readPriv(`${c}/${t}/${e}/exam.json`) || "null"); if (j && j.settings) add(e, { link: j.settings.link, total: j.total, format: j.format, layout: j.settings.layout, versions: j.settings.versions }); } catch (_) {}
  }));
  return out;
}

// Build, from an evaluation in Grades: open its test or assignment, or start one (a test for a test or an exam,
// otherwise an assignment), named after it and dated.
Lectern.build = async info => {
  const r = S.route; if (!r.c) return;
  const links = await docLinks(r.c, r.t).catch(() => ({}));
  if (links[info.id]) return go({ page: "tool", tool: "exams", c: r.c, t: r.t, e: links[info.id].folder });
  const taken = new Set(offering(r.c, r.t).exams);
  const x = Lectern.tools.exams && Lectern.tools.exams.api ? Lectern.tools.exams.api.state() : null;
  if (x && x.path && x.path.startsWith(`${r.c}/${r.t}/`)) taken.add(x.path.split("/")[2]);   // the exam open now, if it's this offering's
  const base = String(info.name || info.label || "exam").split(":")[0].trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "exam";
  let folder = base, k = 2; while (taken.has(folder)) folder = `${base}-${k++}`;
  let date = "";
  if (info.date) {
    const d = new Date(`${info.date}T${info.time || "12:00"}`);
    if (!isNaN(d)) date = d.toLocaleDateString("en-CA", { weekday: "long", month: "long", day: "numeric", year: "numeric" }) + (info.time ? `, ${info.time}` : "");
  }
  go({ page: "tool", tool: "exams", c: r.c, t: r.t, e: folder }, { title: info.name, date, layout: info.type === "test" || info.type === "exam" ? "exam" : "assignment", link: info.id, created: true });
};

// Before a builder shows: the course page gets the gradebook's scheme; the gradebook gets its linked documents.
async function crossLink(tool, r, t, opts) {
  try {
    if (tool === "course") {
      const b = await getBook(r.c, r.t).catch(() => null);
      t.api.setScheme(b ? schemeOf(b, `${r.c}/${r.t}/grades.json`) : null, { edit: v => go({ page: "tool", tool: "grades", part: v === "settings" ? "settings" : "evals", c: r.c, t: r.t }) });
      if (t.api.setTeam) t.api.setTeam(await teamFor(r.c, r.t).catch(() => null));
      if (t.api.setAbout) { aboutCache.delete(`${curOwner()}/${r.c}/${r.t}`); const a = await readAbout(r.c, r.t).catch(() => null); t.api.setAbout({ ...(a ? a.data : {}), code: r.c.toUpperCase(), term: termName(r.t), school: INSTITUTION() }); }
      if (t.api.setAnnouncements) { let a = null; try { a = JSON.parse(await readPriv(`${r.c}/${r.t}/announcements.json`) || "null"); } catch (_) {} t.api.setAnnouncements(a && Array.isArray(a.items) ? a.items : null); }
      if (t.api.setLectures) { let l = null; try { l = JSON.parse(await readPriv(`${r.c}/${r.t}/lectures.json`) || "null"); } catch (_) {} t.api.setLectures(l && Array.isArray(l.weeks) ? l : null); }
    }
    if (tool === "grades") t.api.setLinks(await docLinks(r.c, r.t));
  } catch (e) { console.warn("[Lectern] cross-link:", e); }
}

// ── The builders ─────────────────────────────────────────────────────
// Each builder keeps its files in one area of yours on Lectern's server ("pub" or "priv", or a team owner's
// "<handle>.priv"), at /api/store/<area>/…; site is where the published pages are.
function connection(tool, o = curOwner()) {
  return { area: area(TOOLS[tool].repo === "pub" ? Store.PUB : Store.PRIV, o), site: siteURL(o) };
}
function connectAll() {
  Object.entries(Lectern.tools).forEach(([name, t]) => {
    if (!t.api) return;
    try { t.api.connect(connection(name, t.owner || "")); } catch (e) { console.error(e); }
  });
}

// Once per builder: its bar's Home button goes to Lectern's Home, the path strip
// sits under its bar, and the strip follows what the builder shows.
function fitTool(t) {
  if (t.fitted) return;
  t.fitted = true;
  const root = t.root, tb = $(".tb", root), path = $("#lt-path");
  root.addEventListener("click", e => {
    if (e.target.closest("#home-btn")) { e.preventDefault(); e.stopPropagation(); go({ page: "home" }); }
  }, true);
  // The builder's bar becomes the strip under Lectern's: the path, then its own view switch and tools.
  // (Its Home, Save and status go: Lectern's bar has them.)
  if (tb) tb.classList.add("lt-tb");
  // The builder's own --tbh (what sticks under its bar) now has the path strip under it too.
  const sync = () => {
    if (Lectern.active !== t.name) return;
    const h = (tb ? tb.offsetHeight : 0) + $("#lt-bar").offsetHeight;
    if (t.usesTbh) { const want = `${h}px`; if (root.style.getPropertyValue("--tbh") !== want) { t.tbhSet = want; root.style.setProperty("--tbh", want); } }
  };
  t.sync = sync;
  new MutationObserver(() => {
    const v = root.style.getPropertyValue("--tbh");
    if (v && v !== t.tbhSet) { t.usesTbh = true; sync(); }
  }).observe(root, { attributes: true, attributeFilter: ["style"] });
  if (tb) new ResizeObserver(sync).observe(tb);
  let raf = 0;
  new MutationObserver(recs => {
    if (Lectern.active !== t.name || recs.every(r => path.contains(r.target))) return;
    cancelAnimationFrame(raf); raf = requestAnimationFrame(() => toolPath(t));
  }).observe(root, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-pressed", "hidden"] });
}

// The path inside a builder: Lectern's part (Home › csc258 / f26 › Grades), then the
// builder's own (its in-page path, or the view it's on).
function toolSteps(t) {
  const cr = [...t.root.querySelectorAll("#stage .crumbs, .stage .crumbs")].find(n => !n.closest("[hidden]"));
  if (cr) return [...cr.children].filter(n => n.matches("button, .cur")).map(n => n.matches("button") ? { label: n.textContent.trim(), go: () => n.click() } : { label: n.textContent.trim() });
  const seg = t.root.querySelector("#tb-view .seg button[aria-pressed='true']");
  return seg ? [{ label: seg.textContent.trim() }] : [];
}
function toolPath(t) {
  const st = t.api.state();
  let r = S.route;
  // The builder's own Open window may have opened another file: follow it.
  if (st.path) {
    const p = routeForPath(t.name, st.path, r.part);
    if (hashFor(p) !== hashFor(r)) { r = S.route = p; history.replaceState({ i: H.at }, "", hashFor(p)); }
  }
  // The gradebook went to a page in another of its parts (e.g. an evaluation from a grade): follow it.
  // noteWhere then makes it a step at the new address.
  if (t.name === "grades" && st.view && partOf(st.view) !== (r.part || "book")) { r = S.route = { ...r, part: partOf(st.view) }; t.api.section(r.part); }
  const steps = [HOME_STEP, offeringStep(r.c, r.t)];
  if (t.name === "exams") steps.push({ label: "Evaluations", go: () => go({ page: "tool", tool: "grades", part: "evals", c: r.c, t: r.t }) }, { label: st.title || r.e });
  const own = toolSteps(t);
  const title = t.name === "grades" ? PARTS[r.part || "book"].title : TOOLS[t.name].title;
  if (own.length && own[0].label === title) { const first = own.shift(); steps.push(own.length ? { label: title, go: first.go } : { label: title }); }
  else if (t.name !== "exams") steps.push(own.length && t.api.top ? { label: title, go: () => t.api.top() } : { label: title });
  renderPath([...steps, ...own]);
  renderBar();
  noteWhere(t);
}

async function openTool(r, my) {
  const tool = r.tool;
  const opts = pendingOpen; pendingOpen = null;
  const folder = tool === "exams" ? `${r.c}/${r.t}/${r.e}` : `${r.c}/${r.t}`;
  const target = `${folder}/${TOOLS[tool].file}`;
  let t = Lectern.tools[tool] && Lectern.tools[tool].api ? Lectern.tools[tool] : null;
  // Already showing that file: just show the builder again.
  if (!(t && t.api.state().path === target && (t.owner || "") === curOwner() && !t.stale)) {
    showPageChrome();
    renderPath([HOME_STEP, offeringStep(r.c, r.t), { label: tool === "exams" ? r.e : TOOLS[tool].title }]);
    pageHTML(`<div class="lt-loading">Opening ${esc(target)}…</div>`);
    await listed();
    if (my !== seq) return;
    try {
      if (!t) {
        $("#lt-page").hidden = true; $("#lt-bar").hidden = true;      // the builder starts visible, so it lays out right
        t = await Lectern.mount(tool, $("#lt-tools"));
        Lectern.show(null);
        $("#lt-page").hidden = false; $("#lt-bar").hidden = false;
      }
      const st = t.api.state();
      if (!(st.path === target && (t.owner || "") === curOwner()) && st.unsaved && st.path) {
        const discard = await confirmBox("Not saved", `<code>${esc(st.path)}</code> has changes that aren't saved yet. Open <code>${esc(target)}</code> instead and lose them?`, "Discard and open", "Keep editing it");
        if (my !== seq) return;
        if (!discard) return go(routeForPath(tool, st.path));
      }
      t.owner = curOwner();   // whose files it's working in (yours, or a team's owner's)
      t.api.connect(connection(tool, t.owner));
      const o = offering(r.c, r.t);
      const has = tool === "course" ? o.page : tool === "grades" ? o.grades : o.exams.includes(r.e);
      await t.api.open(folder, has, opts && opts.copyFrom, opts && opts.title, opts || {});
      t.stale = false;
      t.taBase = tool === "grades" && roleIn(r.c, r.t) === "ta" && t.api.book ? noMarks(t.api.book()) : "";
      const where = "in Lectern";
      if (!has) toast(tool === "course" ? `Started ${target}. Save to create it.` : tool === "grades" ? `New gradebook for ${r.c}/${r.t}. Save to put it ${where}.`
        : opts && opts.created ? `New ${({ assignment: "assignment", handout: "handout" })[opts.layout] || "test"} for ${opts.title}, in ${folder}. Its total marks become the evaluation's out of. Save to put it ${where}.` : `New exam ${folder}. Save to put it ${where}.`);
    } catch (e) {
      if (my !== seq) return;
      $("#lt-page").hidden = false; $("#lt-bar").hidden = false;
      pageHTML(`<div class="lt-in"><p class="lt-note err">Couldn't open <code>${esc(target)}</code>. ${esc(e.message)}</p><p style="margin-top:16px"><button type="button" class="lt-btn" id="lt-back">Back to ${esc(r.c)} / ${esc(r.t)}</button></p></div>`);
      $("#lt-back").onclick = () => go({ page: "offering", c: r.c, t: r.t });
      console.error(e);
      return;
    }
    if (my !== seq) return;
  }
  await crossLink(tool, r, t, opts);
  if (my !== seq) return;
  // Show it: Lectern's bar stays; the path goes into the builder's own bar, under it.
  fitTool(t);
  $("#lt-bar").hidden = false; $("#lt-page").hidden = true;
  document.body.className = `lt-on-app lt-on-tool lt-tool-${tool}`;
  syncBarHeight();
  Lectern.show(tool);
  if (tool === "grades" && t.api.section) t.api.section(r.part || "book");
  t.sync();
  if (pendingWhere) { applyWhere(t, pendingWhere); pendingWhere = null; }
  else if (opts && opts.where) applyWhere(t, opts.where);   // e.g. a student's page, from the offering's Students card
  else if (t.api.where && !(history.state || {}).lt) history.replaceState({ ...(history.state || {}), lt: t.api.where() }, "");
  toolPath(t);
  window.scrollTo(0, scrolls[routeKey(S.route)] || 0);
}

// ── Start ────────────────────────────────────────────────────────────
$("title").dataset.splash = document.title;
(async () => {
  const onSignedIn = (user, how, team, note) => start(user, how, team, note);
  // An invitation or reset link always shows its step, even when signed in already (as someone else, maybe).
  if (/^#(invite|reset)=/.test(location.hash)) { await Auth.signOut(); showSplash(); return Auth.initSplash(onSignedIn); }
  let d = null;
  try { d = await Auth.me(); } catch (e) { showSplash(e.message, true); Auth.initSplash(onSignedIn); return; }
  // A teaching team's invitation, already signed in: accept it straight away.
  const join = /^#join=([\w-]{20,200})$/.exec(location.hash);
  if (join && d.signedIn) {
    history.replaceState(null, "", location.pathname + location.search + "#/");
    try { const j = await Auth.api("/api/teams/join", { token: join[1] }); return start(d.user, "join", { owner: j.owner, offering: j.offering }); }
    catch (e) { start(d.user); return setTimeout(() => toast(e.message), 300); }
  }
  if (d.signedIn) return start(d.user);
  showSplash();
  Auth.initSplash(onSignedIn);
})();
