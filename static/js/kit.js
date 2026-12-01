/* The Kit (docs/ui-patterns.md): HTML for the pieces every page shares, so they look the same everywhere.
   Styles: static/css/shell.css, "The Kit". */
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const SVG = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const KIT_ICONS = {
  public: SVG('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  enrolled: SVG('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>'),
  hidden: SVG('<path d="M3 3l18 18"/><path d="M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.1M6.6 6.6C3.8 8.4 2 12 2 12s3.5 7 10 7a9.6 9.6 0 0 0 5.4-1.6"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  chev: SVG('<path d="m6 9 6 6 6-6"/>'),
};
// A list's first row: its count, and on the right its search, filters and Add (HTML strings).
export const countRow = (count, ...tools) => `<div class="kit-count"><span>${esc(count)}</span>${tools.length ? `<div class="kit-tools">${tools.join("")}</div>` : ""}</div>`;
// "And N more": clicked, the list shows the rest (the caller draws them) and scrolls inside its box.
export const moreRow = n => `<button type="button" class="kit-more" data-kit-more>And ${n} more${KIT_ICONS.chev}</button>`;
export const emptyRow = text => `<div class="kit-empty">${esc(text)}</div>`;
// Status: waiting (white), yes (approved, answered: yellow), no (rejected: grey).
export const pill = (text, kind = "") => `<span class="kit-pill${kind ? ` ${kind}` : ""}">${esc(text)}</span>`;
// "Castillo, Maya" → MC; "Belle Curve" → BC.
export const initials = name => { const n = String(name || ""), w = (n.includes(",") ? n.split(",").reverse().join(" ") : n).split(/\s+/).filter(Boolean);
  return w.map(x => x[0]).slice(0, 2).join("").toUpperCase() || "?"; };
// Yellow for the owner, coordinators and instructors; grey for TAs and students.
export const TEAM_ROLES = new Set(["owner", "coordinator", "instructor"]);
export const avatar = (name, role = "") => `<span class="kit-av${TEAM_ROLES.has(role) ? " team" : ""}" aria-hidden="true">${esc(initials(name))}</span>`;
// Who sees it: public → enrolled → hidden → public …; `locked` (a reason) can't be changed.
export const VIS_NEXT = { public: "enrolled", enrolled: "hidden", hidden: "public" };
const VIS_SAYS = { public: "Public: anyone with the link", enrolled: "Enrolled: students in the course, signed in", hidden: "Hidden: not on the course page" };
export const visButton = (state = "public", locked = "", attrs = "") => {
  const t = locked || `${VIS_SAYS[state] || VIS_SAYS.public}. Click to change.`;
  return `<button type="button" class="kit-vis" data-vis="${esc(state)}" title="${esc(t)}" aria-label="${esc(t)}"${locked ? " disabled" : ""} ${attrs}>${KIT_ICONS[state] || KIT_ICONS.public}</button>`;
};
// A thread: each message (avatar, name, time, an optional tag, the text), then the reply box (its HTML).
export const message = ({ name, role = "", when = "", tag = "", html = "" }) =>
  `<div class="kit-msg">${avatar(name, role)}<div style="flex:1;min-width:0"><div class="kit-msg-h"><b${TEAM_ROLES.has(role) ? ' class="team"' : ""}>${esc(name)}</b>${when ? `<time>${esc(when)}</time>` : ""}${tag}</div><div class="kit-msg-t">${html}</div></div></div>`;
// Wire "And N more" in a root: clicking it calls more(button), which draws the rest; the list then scrolls.
export function wireMore(root, more) {
  root.querySelectorAll("[data-kit-more]").forEach(b => { b.onclick = () => { const list = b.closest(".kit-list"); if (list) list.classList.add("open"); more(b); }; });
}
// A list row: { icon (svg html) or lead (html), title (html), meta (html), right (html), cls, attrs }.
export const row = ({ icon = "", lead = "", title = "", meta = "", right = "", cls = "", attrs = "" }) =>
  `<div class="kit-row${cls ? ` ${cls}` : ""}" ${attrs}>${lead || (icon ? `<span class="kit-row-ic">${icon}</span>` : "")}<div class="kit-row-main"><div class="kit-row-t">${title}</div>${meta ? `<div class="kit-row-m">${meta}</div>` : ""}</div>${right ? `<div class="kit-row-r">${right}</div>` : ""}</div>`;
// A progress bar under a row's meta: done of all.
export const bar = (done, all) => `<div class="kit-bar${all && done >= all ? " done" : ""}"><span style="width:${all ? Math.round(100 * Math.min(1, done / all)) : 0}%"></span></div>`;
