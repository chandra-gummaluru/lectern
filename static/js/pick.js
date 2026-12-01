/* A dropdown of tick boxes: a button saying what's ticked ("LEC0101, LEC0201", or what none means), and a
   list under it to tick and untick. For choosing several of a few things, e.g. an activity's groups.

     pickMany(host, { options: [[value, label] or { value, label, kick, icon }…], value: [values], empty: "Everyone in the course",
                      emptyHint, emptyIcon, icon,
                      label, disabled, onChange(values) }) → { get, set }

   pickOne: a dropdown for choosing one of many, each with its icon, a small grey line over its name, under
   headings; a search field filters them as you type (↑/↓ and Enter work there too).

     pickOne(host, { options: [{ value, label, kick, icon, group }…], value, empty: "Nothing in particular",
                     emptyHint, search: "Search…", label, id, disabled, onChange(value) }) → { get, set }
*/
const CARET = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);

let open = null;   // the list that's open: { host, close }
// Its list under the button; when a box around it would cut it off (a list's rounded corners: overflow hidden),
// over the page instead (fixed, at the button), above the button if there's no room below. Scrolling closes it.
function place(pop, host) {
  let clip = false;
  for (let el = host.parentElement; el && el !== document.body; el = el.parentElement) { const c = getComputedStyle(el); if (/(hidden|clip|auto|scroll)/.test(c.overflow + c.overflowY)) { clip = true; break; } }
  if (!clip) return;
  const r = host.getBoundingClientRect(), h = Math.min(pop.offsetHeight || 300, 340), below = innerHeight - r.bottom - 8;
  Object.assign(pop.style, { position: "fixed", left: `${r.left}px`, width: `${r.width}px`, right: "auto",
    top: below >= h || below >= r.top ? `${r.bottom + 4}px` : `${Math.max(8, r.top - 4 - h)}px` });
  const gone = e => { if (!pop.contains(e.target)) { removeEventListener("scroll", gone, true); if (open && open.host === host) open.close(); } };
  addEventListener("scroll", gone, true);
}
document.addEventListener("mousedown", e => { if (open && !open.host.contains(e.target)) open.close(); }, true);
document.addEventListener("keydown", e => { if (open && e.key === "Escape") { const b = open.host.querySelector("button"); open.close(); if (b) b.focus(); } }, true);

const PEOPLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.3 3-5.3 6-5.3s5.4 2 6 5.3"/><path d="M15.5 4.9a3.2 3.2 0 0 1 0 6.2M17.7 14.6c1.7.7 2.9 2.4 3.3 4.9"/></svg>';
// Options as [value, label] or { value, label, kick, icon }.
const asOpt = o => (Array.isArray(o) ? { value: String(o[0]), label: o[1] } : { ...o, value: String(o.value) });

export function pickMany(host, { options = [], value = [], empty = "None", emptyHint = "", emptyIcon = PEOPLE, icon = "", allowEmpty = true, noun = "sections", label = "", id = "", disabled = false, onChange = () => {} } = {}) {
  let v = value.map(String);
  const O = options.map(asOpt);
  host.classList.add("pk", "pk1");
  host.innerHTML = `<button type="button" class="pk-btn pk1-btn"${id ? ` id="${esc(id)}"` : ""} aria-haspopup="listbox" aria-expanded="false"${label ? ` aria-label="${esc(label)}"` : ""}${disabled ? " disabled" : ""}><span class="pk1-cur"></span>${CARET}</button>`;
  const btn = host.firstElementChild;
  const ico = x => (x ? `<span class="pk1-ic">${x}</span>` : "");
  const row = o => `${ico(o.icon || icon)}<span class="pk1-t">${o.kick ? `<small>${esc(o.kick)}</small>` : ""}<b>${esc(o.label)}</b></span>`;
  const show = () => {
    const on = O.filter(o => v.includes(o.value));
    btn.querySelector(".pk1-cur").innerHTML = !on.length ? `${ico(emptyIcon)}<span class="pk1-t${disabled ? "" : " pk1-empty"}"><b>${esc(empty)}</b>${emptyHint && allowEmpty && !disabled ? `<small>${esc(emptyHint)}</small>` : ""}</span>`
      : on.length === 1 ? row(on[0]) : `${ico(icon || on[0].icon)}<span class="pk1-t"><small>${on.length} ${esc(noun)}</small><b>${esc(on.map(o => o.label).join(", "))}</b></span>`;
    host.dataset.value = v.join(",");
  };
  const close = () => { const p = host.querySelector(".pk-pop"); if (p) p.remove(); btn.setAttribute("aria-expanded", "false"); if (open && open.host === host) open = null; };
  btn.onclick = () => {
    if (open && open.host === host) return close();
    if (open) open.close();
    const pop = document.createElement("div");
    pop.className = "pk-pop pk1-pop"; pop.setAttribute("role", "listbox"); pop.setAttribute("aria-multiselectable", "true");
    const draw = () => {
      pop.innerHTML = `<div class="pk1-list">${O.length && allowEmpty ? `<button type="button" class="pk1-opt pk-all" aria-selected="${!v.length}">${ico(emptyIcon)}<span class="pk1-t pk1-empty"><b>${esc(empty)}</b>${emptyHint ? `<small>${esc(emptyHint)}</small>` : ""}</span>${!v.length ? CHECK : ""}</button><p class="pk1-h">Or only</p>` : ""}
        ${O.map(o => `<label class="pk1-opt pk-chk"><input type="checkbox" value="${esc(o.value)}"${v.includes(o.value) ? " checked" : ""}>${row(o)}</label>`).join("") || `<p class="pk-none">Nothing to choose yet.</p>`}</div>`;
    };
    pop.addEventListener("change", e => {
      const k = e.target.value;
      v = e.target.checked ? [...new Set([...v, k])] : v.filter(x => x !== k);
      show(); draw(); onChange(v.slice());
    });
    pop.addEventListener("click", e => { if (!e.target.closest(".pk-all")) return; if (!v.length) return close(); v = []; show(); draw(); onChange([]); });
    draw();
    host.append(pop); btn.setAttribute("aria-expanded", "true"); place(pop, host);
    open = { host, close };
  };
  show();
  return { get: () => v.slice(), set: nv => { v = (nv || []).map(String); show(); } };
}

const CHECK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const NONE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5"/><path d="M6 18 18 6"/></svg>';

export function pickOne(host, { options = [], value = "", empty = "None", emptyHint = "", search = "Search…", label = "", id = "", disabled = false, onChange = () => {} } = {}) {
  let v = String(value || "");
  host.classList.add("pk", "pk1");
  host.innerHTML = `<button type="button" class="pk-btn pk1-btn"${id ? ` id="${esc(id)}"` : ""} aria-haspopup="listbox" aria-expanded="false"${label ? ` aria-label="${esc(label)}"` : ""}${disabled ? " disabled" : ""}><span class="pk1-cur"></span>${CARET}</button>`;
  const btn = host.firstElementChild;
  const row = o => `<span class="pk1-ic">${o.icon || ""}</span><span class="pk1-t">${o.kick ? `<small>${esc(o.kick)}</small>` : ""}<b>${esc(o.label)}</b></span>`;
  const show = () => {
    const o = options.find(x => String(x.value) === v);
    btn.querySelector(".pk1-cur").innerHTML = o ? row(o) : `<span class="pk1-ic">${NONE}</span><span class="pk1-t pk1-empty"><b>${esc(empty)}</b>${emptyHint ? `<small>${esc(emptyHint)}</small>` : ""}</span>`;
    host.dataset.value = v;
  };
  const close = () => { const p = host.querySelector(".pk-pop"); if (p) p.remove(); btn.setAttribute("aria-expanded", "false"); if (open && open.host === host) open = null; };
  const choose = k => { close(); btn.focus(); if (k === v) return; v = k; show(); onChange(v); };
  btn.onclick = () => {
    if (open && open.host === host) return close();
    if (open) open.close();
    const pop = document.createElement("div");
    pop.className = "pk-pop pk1-pop"; pop.setAttribute("role", "listbox");
    const many = options.length > 6;
    pop.innerHTML = `${many ? `<div class="pk1-q"><input type="search" placeholder="${esc(search)}" aria-label="${esc(search)}" autocomplete="off" spellcheck="false"></div>` : ""}<div class="pk1-list"></div>`;
    const list = pop.querySelector(".pk1-list"), q = pop.querySelector("input");
    let at = -1;
    const draw = () => {
      const f = String(q ? q.value : "").trim().toLowerCase();
      const hit = o => !f || [o.label, o.kick, o.group].some(x => String(x || "").toLowerCase().includes(f));
      let html = f ? "" : `<button type="button" class="pk1-opt" role="option" data-v="" aria-selected="${v === ""}"><span class="pk1-ic">${NONE}</span><span class="pk1-t pk1-empty"><b>${esc(empty)}</b>${emptyHint ? `<small>${esc(emptyHint)}</small>` : ""}</span>${v === "" ? CHECK : ""}</button>`;
      let last = null;
      options.filter(hit).forEach(o => {
        if (o.group && o.group !== last) { html += `<p class="pk1-h">${esc(o.group)}</p>`; last = o.group; }
        const on = String(o.value) === v;
        html += `<button type="button" class="pk1-opt" role="option" data-v="${esc(o.value)}" aria-selected="${on}">${row(o)}${on ? CHECK : ""}</button>`;
      });
      list.innerHTML = html || `<p class="pk-none">Nothing matches.</p>`;
      at = -1;
    };
    const opts = () => [...list.querySelectorAll(".pk1-opt")];
    const mark = () => opts().forEach((b, i) => { b.classList.toggle("on", i === at); if (i === at) b.scrollIntoView({ block: "nearest" }); });
    list.addEventListener("click", e => { const b = e.target.closest(".pk1-opt"); if (b) choose(b.dataset.v); });
    pop.addEventListener("keydown", e => {
      const L = opts();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); at = Math.max(0, Math.min(L.length - 1, at + (e.key === "ArrowDown" ? 1 : -1))); mark(); }
      else if (e.key === "Enter" && e.target === q) { e.preventDefault(); const b = L[at >= 0 ? at : 0]; if (b) choose(b.dataset.v); }
    });
    if (q) q.addEventListener("input", draw);
    draw();
    host.append(pop); btn.setAttribute("aria-expanded", "true"); place(pop, host);
    open = { host, close };
    if (q) q.focus({ preventScroll: true });
    const cur = list.querySelector('[aria-selected="true"]'); if (cur) cur.scrollIntoView({ block: "nearest" });
  };
  show();
  return { get: () => v, set: nv => { v = String(nv || ""); show(); } };
}
