/* Discussions in Lectern: the teaching team takes part here (on the course page they only look). It's the
   course page's own discussion (discuss.js), drawn with the course page's own styles (/css/hub-in-lectern.css:
   hub.css scoped to .hb), so it looks exactly as students see it.

     #/<course>/<term>/discussions                      every post in the offering: unanswered first, by item, searchable
     #/<course>/<term>/discussions/<target>/<post id>   one post, with its comments: reply, endorse, pin, remove

   Each evaluation, activity and announcement in Lectern also has its own discussion under it (mountDiscussion). */

let cssOn = false;
export function css() {
  if (cssOn) return; cssOn = true;
  const l = document.createElement("link"); l.rel = "stylesheet"; l.href = "/css/hub-in-lectern.css"; document.head.appendChild(l);
}
const KIND = { eval: "Evaluation", act: "Activity", ann: "Announcement" };
const CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/></svg>';
const ago = s => { const d = (Date.now() / 1000 - s); return d < 60 ? "just now" : d < 3600 ? `${Math.floor(d / 60)} min ago` : d < 86400 ? `${Math.floor(d / 3600)} h ago` : d < 86400 * 30 ? `${Math.floor(d / 86400)} d ago` : new Date(s * 1000).toLocaleDateString("en-CA", { month: "short", day: "numeric" }); };
const plain = t => String(t || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/@\{[pus]:[^}]*\}/g, "@someone").replace(/\*\*|[*`~=]/g, "").replace(/\s+/g, " ").trim();

// The course page's discussion of one thing (target: eval:<id>, act:<id>, ann:<id>), in host.
export function mountDiscussion(host, { handle, c, t, target, post = null, link, onPost = null }) {
  css();
  host.classList.add("hb", "lt-dc");
  host.innerHTML = `<section class="dc"></section>`;
  return import("/static/js/discuss.js").then(x => x.mount(host.firstElementChild, { api: `/api/hub/${encodeURIComponent(handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`,
    target, post, onPost, link, app: true, signIn: "/" }));
}

export function discussionsPage({ $, esc, pageHTML, go, api, renderPath, steps, handle, c, t, r, here, hashOf }) {
  css();
  const A = `/api/hub/${encodeURIComponent(handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}`;
  const link = (tg, id) => hashOf({ page: "discuss", c, t, tg, id: String(id) });
  if (r.tg && r.id) {   // one post: as on the course page
    renderPath([...steps, { label: "Discussions", go: () => go({ page: "discuss", c, t }) }, { label: "Post" }]);
    pageHTML(`<div class="lt-in lt-dc-page"><div class="hb lt-dc"><article class="ec-card dc-page" id="dc-host"></article></div></div>`);
    const host = $("#dc-host");
    import("/static/js/discuss.js").then(x => x.mount(host, { api: A, target: r.tg, post: +r.id, link, app: true, signIn: "/",
      onPost: p => { if (here()) renderPath([...steps, { label: "Discussions", go: () => go({ page: "discuss", c, t }) }, { label: p ? p.title || "Post" : "Post" }]); } }));
    return;
  }
  renderPath([...steps, { label: "Discussions" }]);
  const S = discussionsPage.S = discussionsPage.S && discussionsPage.S.key === `${handle}/${c}/${t}` ? discussionsPage.S : { key: `${handle}/${c}/${t}`, show: "open", item: "", q: "" };
  pageHTML(`<div class="lt-in lt-dc-page"><div class="lx"><div class="lx-head"><h1>Discussions</h1></div>
    <p class="lx-lede">Students' posts on the course page, from every evaluation, activity and announcement. Students see your replies there.</p></div>
    <div id="dc-all"><div class="kit-list"><div class="kit-empty">Reading the discussions…</div></div></div></div>`);
  let D = null;
  const box = () => $("#dc-all");
  const nameOf = tg => { const n = (D.names || {})[tg]; return n ? `${n.name}${n.title && n.kind === "eval" && n.title !== n.name ? ` / ${n.title}` : ""}` : KIND[tg.split(":")[0]] || "Discussion"; };
  function draw() {
    const b = box(); if (!b) return;
    const live = D.posts.filter(p => !p.deleted && !p.removed);
    const open = live.filter(p => !p.answered);
    const items = [...new Set(D.posts.map(p => p.target))].sort((x, y) => nameOf(x).localeCompare(nameOf(y)));
    const qs = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const L = (S.show === "open" ? open : S.show === "all" ? D.posts : D.posts.filter(p => p.removed || p.deleted))
      .filter(p => !S.item || p.target === S.item)
      .filter(p => { const w = `${p.title} ${plain(p.body)} ${p.who && p.who.name} ${p.who && p.who.real || ""} ${nameOf(p.target)}`.toLowerCase(); return qs.every(x => w.includes(x)); })
      .sort((x, y) => (S.show === "open" ? x.at - y.at : y.last - x.last));
    // One list (the Kit's): its count row holds the search, which item and Unanswered / All. Each post a row: the
    // poster's face, its title / what it's under, who, when and how many replies; Unanswered (or Removed).
    const ini = n => { n = String(n || "?"); return (n.includes(",") ? n.split(",").reverse().join(" ") : n).split(/\s+/).filter(Boolean).map(x => x[0]).slice(0, 2).join("").toUpperCase(); };
    b.innerHTML = `<div class="kit-list lt-dc-list"><div class="kit-count"><span>${L.length} post${L.length === 1 ? "" : "s"}</span><div class="kit-tools">
        <label class="kit-find dc-search"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4 4"/></svg><input type="search" placeholder="Search posts" aria-label="Search posts" value="${esc(S.q)}"></label>
        <select class="lt-dc-item" aria-label="Which item"><option value="">Everything</option>${items.map(tg => `<option value="${esc(tg)}"${S.item === tg ? " selected" : ""}>${esc(`${KIND[tg.split(":")[0]]}: ${nameOf(tg)}`)}</option>`).join("")}</select>
        <div class="kit-seg dc-sort" role="tablist"><button data-show="open" aria-pressed="${S.show === "open"}">Unanswered${open.length ? ` ${open.length}` : ""}</button><button data-show="all" aria-pressed="${S.show === "all"}">All</button></div></div></div>
      ${L.map(p => { const w = p.who, name = w ? w.name : "";
        return `<div class="kit-row lt-dc-row${p.removed || p.deleted ? " gone" : ""}" data-open="${esc(p.target)}|${p.id}" role="button" tabindex="0">
          <span class="kit-av${w && w.team ? " team" : ""}" aria-hidden="true">${esc(ini(name))}</span>
          <div class="kit-row-main"><div class="kit-row-t">${esc(p.title || "(untitled)")}<span class="of"> / ${esc(nameOf(p.target))}</span></div>
            <div class="kit-row-m">${esc([name + (w && w.real ? ` (${w.real})` : ""), ago(p.at), `${p.comments} repl${p.comments === 1 ? "y" : "ies"}`, p.votes ? `${p.votes} vote${p.votes === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "))}</div></div>
          <div class="kit-row-r">${p.removed ? `<span class="kit-pill grey">Removed</span>` : p.deleted ? `<span class="kit-pill grey">Deleted</span>` : p.answered ? "" : `<span class="kit-pill">Unanswered</span>`}</div></div>`; }).join("")
        || `<div class="kit-empty">${S.show === "open" ? (D.posts.length ? "Nothing unanswered: every post has a reply from the teaching team." : "No posts yet.") : qs.length || S.item ? "No posts match." : "No posts yet."}</div>`}</div>`;
    const inp = b.querySelector(".dc-search input");
    inp.oninput = () => { S.q = inp.value; const at = inp.selectionStart; draw(); const i = box().querySelector(".dc-search input"); i.focus(); i.setSelectionRange(at, at); };
    b.querySelector(".lt-dc-item").onchange = e => { S.item = e.target.value; draw(); };
    b.querySelectorAll("[data-show]").forEach(x => { x.onclick = () => { S.show = x.dataset.show; draw(); }; });
    b.querySelectorAll("[data-open]").forEach(x => { const o = () => { const [tg, id] = x.dataset.open.split("|"); go({ page: "discuss", c, t, tg, id }); };
      x.onclick = o; x.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target === x) { e.preventDefault(); o(); } }; });
  }
  api(`${A}/discussion/all`).then(d => { if (!here()) return; D = d; draw(); }, e => { const b = box(); if (b) b.innerHTML = `<p class="dc-none">${esc(e.message)}</p>`; });
}

// How many posts nobody on the teaching team has answered yet (the offering card's badge).
export const unanswered = (api, handle, c, t) => api(`/api/hub/${encodeURIComponent(handle)}/${encodeURIComponent(c)}/${encodeURIComponent(t)}/discussion/all`)
  .then(d => d.posts.filter(p => !p.answered && !p.removed && !p.deleted).length);
