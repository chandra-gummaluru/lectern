/* A discussion on the course page (server/discuss.py): the posts on an evaluation, an activity or an
   announcement, each a title and a body, opened to see its comments (nested, as on Reddit). Upvotes, no
   downvotes. A student posts by name or anonymous to classmates (their course alias); the teaching team's
   posts are marked with their role, and they can pin, endorse and remove. @ mentions anyone in the course: the
   teaching team by name, students as each viewer sees them.

     mount(host, { api, target, signIn })              api: the hub's /api/hub/<handle>/<course>/<term>
     mount(host, { api, target, signIn, post, onPost })  one post, on its own page (#post/<target>/<id>)
*/
import { richText, toMarkdown } from "./richtext.js";

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {
  up: svg('<path d="M12 4 4.5 12.5H9V20h6v-7.5h4.5z"/>'),
  reply: svg('<path d="M9 7 4 12l5 5"/><path d="M4 12h10a6 6 0 0 1 6 6v1"/>'),
  pin: svg('<path d="M9 3h6l-1 6 3 3v2H7v-2l3-3z"/><path d="M12 14v7"/>'),
  ok: svg('<circle cx="12" cy="12" r="8.5"/><path d="m8.2 12.3 2.6 2.6 5-5.2"/>'),
  hide: svg('<path d="M3 3l18 18"/><path d="M10.6 6.1A9.8 9.8 0 0 1 12 6c5 0 8.5 4.5 9.5 6-.4.6-1.2 1.7-2.4 2.8M6.3 7.6C4.3 9 3 11 2.5 12c1 1.5 4.5 6 9.5 6 1.4 0 2.7-.4 3.8-.9"/>'),
  mask: svg('<path d="M3 9c3-2 15-2 18 0 0 5-3 8-6 8-1.6 0-2.2-1.5-3-1.5S10.6 17 9 17c-3 0-6-3-6-8z"/><circle cx="8.5" cy="11" r="1.2"/><circle cx="15.5" cy="11" r="1.2"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>'),
  back: svg('<path d="m15 6-6 6 6 6"/>'),
  search: svg('<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  chat: svg('<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>'),
  // Endorsed and pinned, as a request's state is in Lectern: a mark in a circle.
  okc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.8 12.3 2.8 2.8 5.6-6"/></svg>',
  pinc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="M10.6 7.6h2.8l-.4 2.6 1.5 1.5v1H9.5v-1l1.5-1.5z"/><path d="M12 12.7v3.6"/></svg>',
  trash: svg('<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>'),
};
const ini = n => String(n || "?").split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
const ago = t => { const m = Math.round((Date.now() / 1000 - t) / 60); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : m < 10080 ? `${Math.round(m / 1440)} d ago` : new Date(t * 1000).toLocaleDateString("en-CA", { month: "short", day: "numeric" }); };
const TOKEN = /@\{([pus]):([\w.@+-]{1,120})\}/g;

export function mount(host, { api, target, signIn, post = null, onPost = null, as = "", link = null, app = false }) {
  // A post opens on its own page; on it, it's the only one shown.
  const page = id => (link ? link(target, id) : `#post/${encodeURIComponent(target)}/${id}`);
  const S = { data: null, open: post, writing: false, replyTo: null, sort: "top", anon: false, folded: new Set(), err: "", q: "" };
  // as: "student" (the teaching team previewing the course page: read only). app: in Lectern, where the team takes part.
  const q = path => (as ? `${path}${path.includes("?") ? "&" : "?"}as=${encodeURIComponent(as)}` : path);
  const call = (path, body) => fetch(`${api}/discussion${body ? path : q(path)}`, body ? { method: "POST", credentials: "same-origin", headers: { "X-Lectern": "1", "Content-Type": "application/json", ...(app ? { "X-Lectern-App": "1" } : {}) }, body: JSON.stringify(body) } : { credentials: "same-origin" })
    .then(r => r.json().catch(() => ({})).then(d => { if (!r.ok) { const e = new Error(d.error || "Something went wrong. Try again in a moment."); e.status = r.status; throw e; } return d; }));
  const load = () => call(`?t=${encodeURIComponent(target)}`).then(d => { S.data = d; draw(); }, e => {
    host.innerHTML = head(0) + (e.status === 401 ? `<div class="dc-none">For people in the course. <a class="hb-btn" href="${esc(signIn)}">Sign in</a> to see the discussion and join it.</div>` : `<p class="dc-none">${esc(e.message)}</p>`);
  });
  const staff = () => S.data && S.data.me.kind === "staff";
  const ro = () => S.data && S.data.me.kind === "preview";   // only looking
  const posts = () => S.data.posts;
  const kids = id => posts().filter(p => p.parent === id);
  const tops = () => posts().filter(p => p.parent == null && (staff() || !(p.removed || p.deleted)));
  const words = p => [p.title, plain(p.body), p.who && p.who.name, ...kids(p.id).map(words)].join(" ").toLowerCase();
  const found = L => { const q = S.q.trim().toLowerCase().split(/\s+/).filter(Boolean); return q.length ? L.filter(p => { const w = words(p); return q.every(x => w.includes(x)); }) : L; };
  const count = id => kids(id).reduce((n, k) => n + 1 + count(k.id), 0);
  const sorted = L => L.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (S.sort === "top" ? b.votes - a.votes || a.at - b.at : b.at - a.at));
  const nameOf = tok => (S.data.names || {})[tok];
  // A post's body is Markdown (bold, italic, links, lists), drawn as the course page draws it; then its mentions.
  const md = t => (window.HubView && window.HubView.markdown ? window.HubView.markdown(t) : `<p>${esc(t)}</p>`);
  const body = t => md(t).replace(TOKEN, (m, k, v) => { const n = nameOf(`${k}:${v}`); return n ? `<span class="at"${n.real ? ` title="${esc(n.name)} to classmates"` : ""}>@${esc(n.real || n.name)}</span>` : "@someone"; });
  const plain = t => String(t || "").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\*\*|[*`~=]/g, "").replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, "").replace(/\s+/g, " ").trim().replace(TOKEN, (m, k, v) => { const n = nameOf(`${k}:${v}`); return n ? `@${n.name}` : "@someone"; });
  const av = (w, cls = "") => `<span class="dc-av${cls}${w && w.anon ? " anon" : ""}${w && w.team ? " staff" : ""}">${!w ? "–" : w.anon ? I.mask : esc(ini(w.name))}</span>`;
  const whoHTML = w => `<b${w.team ? ` class="dc-staffname" title="${esc(w.role || "Teaching team")}"` : ""}>${esc(w.name)}</b>${w.real ? `<span class="dc-real">${esc(w.real)}</span>` : ""}${app && w.team && w.role ? `<span class="kit-pill${/^(TA|Staff)$/.test(w.role) ? " grey" : " yes"}">${esc(w.role)}</span>` : ""}`;
  const marks = p => `${p.endorsed ? `<span class="dc-st ok" title="Endorsed by ${esc(p.endorsed)}" aria-label="Endorsed by ${esc(p.endorsed)}">${I.okc}</span>` : ""}${p.pinned ? `<span class="dc-st pin" title="Pinned" aria-label="Pinned">${I.pinc}</span>` : ""}`;
  const flags = (p, long) => `${p.removed ? `<span class="dc-flag">${I.hide}${long && staff() ? "Removed: only the teaching team sees it" : "Removed"}</span>` : ""}${p.deleted ? `<span class="dc-flag">${I.trash}Deleted by its author</span>` : ""}`;

  function head(n) {
    if (post) return "";
    const tools = S.data && !S.open ? `<div class="dc-tools"><label class="dc-search">${I.search}<input type="search" placeholder="Search posts" aria-label="Search posts" value="${esc(S.q)}"></label><div class="dc-sort" role="tablist"><button data-sort="top" aria-pressed="${S.sort === "top"}">Top</button><button data-sort="new" aria-pressed="${S.sort === "new"}">New</button></div>${S.writing || ro() ? "" : `<button class="hb-btn primary dc-new" data-new>${I.plus}New Post</button>`}</div>` : "";
    return `<div class="dc-head"><h2 class="ec-sec dc-title">Discussion${S.data ? ` <span>· ${n} post${n === 1 ? "" : "s"}</span>` : ""}</h2>${tools}</div>`;
  }
  function composer(kind) {   // "post" (a title and a body), "comment" (on the opened post), "reply" (to a comment)
    if (ro()) return "";
    const me = S.data.me;
    const as = me.kind === "student" ? `<label class="dc-anon" title="Classmates see you as ${esc(me.alias)}; the teaching team sees your name"><input type="checkbox" data-anon${S.anon ? " checked" : ""}>Anonymous to Classmates</label><span class="dc-sp"></span>` : `<span class="dc-hint">You post as ${esc(me.name)}. Type @ to mention someone.</span>`;
    const ph = { post: "Say more: what you've tried, where you're stuck… (@ to mention)", comment: "Add a comment… (@ to mention)", reply: "Write a reply… (@ to mention)" }[kind];
    return `<div class="dc-box${kind === "reply" ? " sm" : ""}" data-kind="${kind}">${kind === "post" ? `<input type="text" class="dc-title-in" placeholder="Title, e.g. Question 3: a truth table, or just the expression?" maxlength="200" aria-label="Title">` : ""}<div class="dc-rt" data-ph="${esc(ph)}" data-label="${kind === "post" ? "Your post" : "Your comment"}"></div>
      <div class="dc-box-foot">${as}${kind !== "comment" ? `<button class="hb-btn dc-post-btn" data-cancel>Cancel</button>` : ""}<button class="hb-btn primary dc-post-btn" data-send="${kind === "reply" ? S.replyTo : kind === "comment" ? S.open : ""}">${{ post: "Post", comment: "Comment", reply: "Reply" }[kind]}</button></div>
      ${S.err ? `<p class="dc-err" role="alert">${esc(S.err)}</p>` : ""}</div>`;
  }
  function rowHTML(p) {
    const n = count(p.id), w = p.who;
    return `<div class="dc-t${w && w.team ? " dc-team" : ""}${p.removed || p.deleted ? " gone" : ""}">
      ${ro() ? `<span class="dc-vote dc-up dc-ro">${I.up}<b>${p.votes}</b></span>` : `<button class="dc-vote dc-up" data-up="${p.id}" aria-pressed="${p.voted}" title="Upvote">${I.up}<b>${p.votes}</b></button>`}
      <button class="dc-t-b" data-open="${p.id}">
        <span class="dc-t-flags">${flags(p)}</span>
        <b class="dc-t-title">${esc(p.title || "(removed)")}</b>
        <span class="dc-t-meta">${w ? `${w.team ? `<span class="dc-staffname" title="${esc(w.role || "Teaching team")}">${esc(w.name)}</span>` : esc(w.name)}${w.real ? ` <i class="dc-real">${esc(w.real)}</i>` : ""} · ` : ""}${ago(p.at)} · ${n} comment${n === 1 ? "" : "s"}</span>
        ${p.body ? `<span class="dc-t-clip">${esc(plain(p.body))}</span>` : ""}
      </button>${p.pinned || p.endorsed ? `<span class="dc-t-st">${marks(p)}</span>` : ""}</div>`;
  }
  function acts(p, top) {
    if (ro()) return `<div class="dc-acts"><span class="dc-up dc-ro" title="Upvotes">${I.up}${p.votes || ""}</span>${top ? `<span class="dc-ncom">${count(p.id)} comment${count(p.id) === 1 ? "" : "s"}</span>` : ""}</div>`;
    const mine = p.who && p.who.you && !p.deleted;
    return `<div class="dc-acts"><button class="dc-up" data-up="${p.id}" aria-pressed="${p.voted}" title="Upvote">${I.up}${p.votes || ""}</button>
      ${top ? `<span class="dc-ncom">${count(p.id)} comment${count(p.id) === 1 ? "" : "s"}</span>` : `<button data-reply="${p.id}">${I.reply}Reply</button>`}
      <span class="dc-staffacts">${mine ? `<button data-del="${p.id}" title="Delete this post (classmates will see that it was deleted)">${I.trash}Delete</button>` : ""}${staff() ? `${top ? `<button data-mod="pin" data-v="${p.id}" data-on="${!p.pinned}">${I.pin}${p.pinned ? "Unpin" : "Pin"}</button>` : ""}${!(p.who && p.who.team) || p.endorsed ? `<button data-mod="endorse" data-v="${p.id}" data-on="${!p.endorsed}">${I.ok}${p.endorsed ? "Unendorse" : "Endorse"}</button>` : ""}${!mine || p.removed ? `<button data-mod="remove" data-v="${p.id}" data-on="${!p.removed}">${I.hide}${p.removed ? "Restore" : "Remove"}</button>` : ""}` : ""}</span></div>`;
  }
  function commentHTML(p) {
    const w = p.who, K = sorted(kids(p.id)), open = !S.folded.has(p.id), n = count(p.id);
    const gone = !w;   // removed or deleted (students see only its place in the thread)
    return `<div class="dc-p${p.removed || p.deleted ? " gone" : ""}">
      <div class="dc-row${w && w.team ? " dc-team" : ""}"${w && w.team ? ` title="${esc(w.role || "")}"` : ""}>${av(w)}
        <div class="dc-b">${gone ? `<p class="dc-removed">${p.deleted ? "Deleted by its author." : "Removed by the teaching team."}</p>` : `
          <div class="dc-who">${whoHTML(w)}<span>${ago(p.at)}</span>${marks(p)}${flags(p, true)}</div>
          <div class="dc-text">${body(p.body)}</div>${acts(p, false)}`}
          ${S.replyTo === p.id ? composer("reply") : ""}</div></div>
      ${K.length ? (open ? `<div class="dc-kids"><button class="dc-line" data-fold="${p.id}" title="Hide the replies" aria-label="Hide the replies"></button>${K.map(commentHTML).join("")}</div>` : `<button class="dc-more" data-fold="${p.id}">Show ${n} repl${n === 1 ? "y" : "ies"}</button>`) : ""}
    </div>`;
  }
  function threadHTML(p) {
    const w = p.who;
    // In Lectern, on its own page: one thread (like a request's): DISCUSSION POST, its title, who and when, Answered
    // or not; then the post and every comment as messages (replies still nest under theirs), and the box to reply.
    if (post && app) {
      const all = posts().filter(x => x.id !== p.id), answered = all.some(x => x.who && x.who.team && !x.removed && !x.deleted), n = 1 + all.length;
      return `<div class="dc-app-head"><div><p class="hs-kick">${I.chat}Discussion Post</p><h1>${esc(w ? p.title : p.title || "Post")}</h1>
          <p class="dc-app-meta">${w ? `${esc(w.name)}${w.real ? ` (${esc(w.real)})` : ""} · Posted ${ago(p.at)} · ${all.length} repl${all.length === 1 ? "y" : "ies"}` : p.deleted ? "Deleted by its author." : "Removed by the teaching team."}${flags(p, true)}</p></div>
          <span class="kit-pill${answered ? " yes" : ""}">${answered ? "Answered" : "Unanswered"}</span></div>
        <h3 class="dc-app-sec">Post and Replies</h3>
        <div class="kit-list dc-app-thread"><div class="kit-count"><span>${n} message${n === 1 ? "" : "s"}</span>${p.pinned || p.endorsed ? `<span class="dc-head-st">${marks(p)}</span>` : ""}</div>
          <div class="dc-p dc-app-op${w && w.team ? " dc-team" : ""}"><div class="dc-row">${av(w)}<div class="dc-b">${w ? `<div class="dc-who">${whoHTML(w)}<span>${ago(p.at)}</span></div>
            <div class="dc-text">${body(p.body)}</div>${acts(p, true)}` : `<p class="dc-removed">${p.deleted ? "Deleted by its author." : "Removed by the teaching team."}</p>`}</div></div></div>
          ${sorted(kids(p.id)).map(commentHTML).join("")}
          <div class="kit-reply dc-app-reply">${composer("comment")}</div></div>`;
    }
    // On its own page: headed as an announcement's page is: DISCUSSION POST, its title, then who and when.
    if (post) return `<div class="dc-op${p.removed || p.deleted ? " gone" : ""}">
        <header class="ec-head"><span class="hs-ic ec-ic">${I.chat}</span><div class="ec-tt"><p class="hs-kick">Discussion Post</p><h1>${esc(w ? p.title : p.title || "Post")}</h1>
          <p class="ec-subline dc-by">${w ? `${whoHTML(w)}<span>· ${ago(p.at)}</span>${flags(p, true)}` : `<span>${p.deleted ? "Deleted by its author." : "Removed by the teaching team."}</span>`}</p></div>${p.pinned || p.endorsed ? `<span class="dc-head-st">${marks(p)}</span>` : ""}</header>
        ${w ? `<div class="dc-text ec-body">${body(p.body)}</div>${acts(p, true)}` : ""}
      </div>
      ${composer("comment")}
      <div class="dc-comments">${sorted(kids(p.id)).map(commentHTML).join("") || `<p class="dc-none">No comments yet.</p>`}</div>`;
    return `<div class="dc-op${w && w.team ? " dc-team" : ""}${p.removed || p.deleted ? " gone" : ""}">
        ${w ? `<div class="dc-who">${av(w)}${whoHTML(w)}<span>${ago(p.at)}</span>${flags(p, true)}</div>
        <h3 class="dc-op-title">${esc(p.title)}</h3><div class="dc-text">${body(p.body)}</div>${acts(p, true)}` : `<p class="dc-removed">${p.deleted ? "Deleted by its author." : "Removed by the teaching team."}</p>`}
      </div>
      ${composer("comment")}
      <div class="dc-comments">${sorted(kids(p.id)).map(commentHTML).join("") || `<p class="dc-none">No comments yet.</p>`}</div>`;
  }
  function draw() {
    const L = tops(), p = S.open && posts().find(x => x.id === S.open);
    if (post) {
      if (onPost) onPost(p || null);
      if (p && !S.seen) { S.seen = true; if (window.HubSeen) window.HubSeen(`post:${post}`); }   // its replies aren't new any more
      if (!p) { host.innerHTML = `<p class="dc-none">This post isn't here any more.</p>`; return; }
    } else if (S.open && !p) S.open = null;
    const F = found(L);
    if (app && !post && !p) {   // in Lectern, under an item: one list (the Kit's): its count row holds the search, Top / New and Add a Post
      const F2 = sorted(F), ini2 = n => String(n || "?").replace(/,/g, "").split(/\s+/).filter(Boolean).map(x => x[0]).slice(0, 2).join("").toUpperCase();
      host.innerHTML = `<div class="kit-list dc-klist"><div class="kit-count"><span>${L.length} post${L.length === 1 ? "" : "s"}</span><div class="kit-tools">
          <label class="kit-find dc-search">${I.search}<input type="search" placeholder="Search posts" aria-label="Search posts" value="${esc(S.q)}"></label>
          <div class="kit-seg dc-sort" role="tablist"><button data-sort="top" aria-pressed="${S.sort === "top"}">Top</button><button data-sort="new" aria-pressed="${S.sort === "new"}">New</button></div>
          ${S.writing || ro() ? "" : `<button class="lt-btn add dc-new" data-new>${I.plus}Add a Post</button>`}</div></div>
        ${S.writing ? `<div class="kit-reply dc-kwrite">${composer("post")}</div>` : ""}
        ${F2.map(x => { const w = x.who, n = count(x.id);
          return `<div class="kit-row dc-krow${x.removed || x.deleted ? " gone" : ""}" data-open="${x.id}" role="button" tabindex="0"><span class="kit-av${w && w.team ? " team" : ""}" aria-hidden="true">${w ? esc(ini2(w.name)) : "–"}</span>
            <div class="kit-row-main"><div class="kit-row-t">${esc(x.title || "(removed)")}</div><div class="kit-row-m">${esc([w ? w.name + (w.real ? ` (${w.real})` : "") : "", ago(x.at), `${n} repl${n === 1 ? "y" : "ies"}`, x.votes ? `${x.votes} vote${x.votes === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · "))}</div></div>
            <div class="kit-row-r">${marks(x)}${flags(x)}</div></div>`; }).join("") || `<div class="kit-empty">${L.length ? "No posts match your search." : "No posts yet."}</div>`}</div>`;
      host.querySelectorAll(".dc-rt").forEach(el => { el._rt = richText(el, { placeholder: el.dataset.ph, label: el.dataset.label }); });
      const f0 = S.writing && host.querySelector(".dc-title-in"); if (f0) f0.focus();
      return;
    }
    host.innerHTML = `${head(L.length)}${!p && S.writing ? composer("post") : ""}${p ? threadHTML(p) : `<div class="dc-threads">${sorted(F).map(rowHTML).join("") || `<p class="dc-none">${L.length ? "No posts match your search." : "No posts yet. Ask the first question."}</p>`}</div>`}`;
    host.querySelectorAll(".dc-rt").forEach(el => { el._rt = richText(el, { placeholder: el.dataset.ph, label: el.dataset.label }); });
    const f = host.querySelector(".dc-box.sm .rt-ed") || (S.writing && !p && host.querySelector(".dc-title-in")); if (f) f.focus();
  }
  const update = d => { S.data = d; S.err = ""; draw(); };

  // @: who can be mentioned, as this viewer sees them: everyone who's posted here (as they posted), and the
  // teaching team (and, for the teaching team, every student by name).
  function mentionable() {
    const seen = new Map();
    posts().forEach(p => { if (!p.who || p.who.you) return; const k = p.who.real ? `${p.who.real}|${p.who.anon}` : `${p.who.name}|${p.who.anon}`; if (!seen.has(k)) seen.set(k, { tok: `p:${p.id}`, label: p.who.real || p.who.name, sub: p.who.real ? `${p.who.name} here` : p.who.team ? p.who.role : "", anon: p.who.anon }); });
    const labels = new Set([...seen.values()].map(x => x.label));   // someone who's posted here: as they posted (not twice)
    (S.data.people || []).forEach(x => { if (x.name === S.data.me.name || labels.has(x.name)) return; labels.add(x.name); seen.set(`${x.tok}`, { tok: x.tok, label: x.name, sub: x.role || "", anon: false }); });
    return [...seen.values()];
  }
  let pop = null;
  const closePop = () => { if (pop) { pop.remove(); pop = null; } };
  function atPopup(ta) {
    closePop();
    const sel = getSelection(); if (!sel.rangeCount || !sel.isCollapsed) return;
    const node = sel.anchorNode, at = sel.anchorOffset;
    if (!node || node.nodeType !== 3 || !ta.contains(node)) return;
    const m = /(^|\s)@([^\s@]*)$/.exec(node.nodeValue.slice(0, at));
    if (!m) return;
    const q = m[2].toLowerCase(), L = mentionable().filter(x => `${x.label} ${x.sub}`.toLowerCase().includes(q)).slice(0, 6);
    if (!L.length) return;
    pop = document.createElement("div"); pop.className = "dc-at-pop";
    pop.innerHTML = L.map((x, i) => `<button type="button" data-i="${i}"${i === 0 ? ' class="on"' : ""}><span class="dc-av${x.anon ? " anon" : ""}">${x.anon ? I.mask : esc(ini(x.label))}</span>${esc(x.label)}${x.sub ? `<small>${esc(x.sub)}</small>` : ""}</button>`).join("");
    const box = host.closest(".hb") || document.body, r = ta.getBoundingClientRect(), h = box.getBoundingClientRect();
    pop.style.left = `${r.left - h.left + 10}px`; pop.style.top = `${r.bottom - h.top - 6}px`;
    box.append(pop);
    const pick = x => {   // the @ and what's typed after it become @Name
      ta._m = [...(ta._m || []), x]; closePop(); ta.focus();
      const r = document.createRange(); r.setStart(node, at - m[2].length - 1); r.setEnd(node, at);
      sel.removeAllRanges(); sel.addRange(r); document.execCommand("insertText", false, `@${x.label} `);
    };
    pop.onmousedown = e => { const b = e.target.closest("[data-i]"); if (b) { e.preventDefault(); pick(L[+b.dataset.i]); } };
    ta._pick = () => pick(L[0]);
  }
  // What's written → what's sent: each @name picked becomes its mention token.
  const tokens = ta => (ta._m || []).reduce((t, x) => t.split(`@${x.label}`).join(`@{${x.tok}}`), toMarkdown(ta).trim());

  host.addEventListener("input", e => {
    if (e.target.matches(".dc-search input")) { S.q = e.target.value; const at = e.target.selectionStart; draw(); const i = host.querySelector(".dc-search input"); if (i) { i.focus(); i.setSelectionRange(at, at); } return; } const ed = e.target.closest && e.target.closest(".dc-box .rt-ed"); if (ed) atPopup(ed); });
  host.addEventListener("keydown", e => {
    if (pop && e.target._pick && (e.key === "Enter" || e.key === "Tab")) { e.preventDefault(); e.target._pick(); }
    else if (pop && e.key === "Escape") closePop();
    else if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && e.target.closest && e.target.closest(".dc-box .rt-ed")) { const b = e.target.closest(".dc-box").querySelector("[data-send]"); if (b) b.click(); }
  });
  host.addEventListener("change", e => { if (e.target.matches("[data-anon]")) S.anon = e.target.checked; });
  host.addEventListener("focusout", () => setTimeout(() => { if (!(document.activeElement && document.activeElement.matches && document.activeElement.matches(".dc-box .rt-ed"))) closePop(); }, 150));
  host.addEventListener("click", e => {
    const b = e.target.closest("button, .dc-krow"); if (!b || !S.data) return;
    const fail = err => { S.err = err.message; draw(); };
    if (b.dataset.sort) { S.sort = b.dataset.sort; return draw(); }
    if (b.hasAttribute("data-new")) { S.writing = true; S.err = ""; return draw(); }
    if (b.hasAttribute("data-cancel")) { S.writing = false; S.replyTo = null; S.err = ""; return draw(); }
    if (b.dataset.open) { location.hash = page(b.dataset.open); return; }
    if (b.dataset.reply) { S.replyTo = +b.dataset.reply; S.err = ""; return draw(); }
    if (b.dataset.fold) { const id = +b.dataset.fold; S.folded.has(id) ? S.folded.delete(id) : S.folded.add(id); return draw(); }
    if (b.dataset.up) { const p = posts().find(x => x.id === +b.dataset.up); return call(`/${p.id}/vote`, { on: !p.voted }).then(update, fail); }
    if (b.dataset.mod) return call(`/${b.dataset.v}/moderate`, { [b.dataset.mod]: b.dataset.on === "true" }).then(update, fail);
    if (b.dataset.del) { if (!app && !confirm("Delete this? Classmates will see that it was deleted.")) return; /* in Lectern, its delete dialog has asked */ return call(`/${b.dataset.del}/delete`, {}).then(update, fail); }
    if (b.dataset.send != null) {
      const box = b.closest(".dc-box"), ta = box.querySelector(".rt-ed"), ti = box.querySelector(".dc-title-in"), text = tokens(ta);
      if (ti && !ti.value.trim()) return ti.focus();
      if (!text) return ta.focus();
      b.disabled = true;
      call("", { t: target, ...(b.dataset.send ? { parent: +b.dataset.send } : { title: ti.value.trim() }), body: text, anon: S.anon })
        .then(d => { if (!b.dataset.send) { S.writing = false; location.hash = page(d.id); return; } S.replyTo = null; update(d); }, err => {   // keep what's written
          b.disabled = false; let el = box.querySelector(".dc-err"); if (!el) { el = document.createElement("p"); el.className = "dc-err"; el.setAttribute("role", "alert"); box.append(el); } el.textContent = err.message; });
    }
  });
  host.innerHTML = head(0) + `<p class="dc-none">Loading ${post ? "the post" : "the discussion"}…</p>`;
  load();
}
