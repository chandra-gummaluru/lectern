/* Lectern settings (#/settings), for Lectern's admins (accounts marked admin: server/admin.py): invitations,
   accounts (and deleting them), the admins, and how Lectern's emails go out. Two-factor sign-in has to be on;
   turning something off, deleting it or making someone an admin asks for your password again.
   (Until December 2026 this was the admin panel at /admin, with accounts and a sign-in of its own.) */

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const when = t => t ? new Date(t * 1000).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "never";
const day = t => t ? new Date(t * 1000).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "";

let api, modal, toast, me, here, page, draw;   // set by settingsPage

export function settingsPage(ctx) {
  ({ api, modal, toast } = ctx);
  me = ctx.me();
  here = ctx.here;
  ctx.pageHTML(`<div class="lt-in lt-account" id="lxa-page"><div class="lt-loading">Reading accounts…</div></div>`);
  page = $("#lxa-page");
  draw = () => drawPanel().catch(x => { if (here()) page.innerHTML = `<h1>Lectern settings</h1><p class="lt-note err">${esc(x.message)}</p>`; });
  if (!me.admin) { page.innerHTML = `<h1>Lectern settings</h1><p class="lt-note">Only Lectern's admins can open these.</p>`; return; }
  if (!me.twoFactor) return needTwoFactor(ctx);
  draw();
}
function needTwoFactor(ctx) {
  page.innerHTML = `<h1>Lectern settings</h1><p class="lt-note">Turn on <b>two-factor sign-in</b> first: Lectern settings can invite people, turn accounts off and delete them, so they need it.
    <button type="button" class="lt-link" id="lxa-2fa">Your account</button></p>`;
  $("#lxa-2fa").onclick = ctx.openAccount;
}

// Turning something off: the admin's password again.
function withPassword(title, text, label, run, kind = "lt-btn-danger") {
  modal(`<h2>${esc(title)}</h2><form novalidate><p>${text}</p><div class="lt-form">
      <label>Your password<input type="password" id="ap-pw" autocomplete="current-password"></label></div>
      <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn ${kind}">${esc(label)}</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    m.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      const go = m.querySelector("[type=submit]"); go.disabled = true;
      try { await run(m.querySelector("#ap-pw").value); close(); draw(); } catch (x) { m.querySelector(".lt-err").textContent = x.message; go.disabled = false; }
    };
  });
}

// ── The panel ────────────────────────────────────────────────────────
async function drawPanel() {
  const d = await api("/api/admin/overview");
  if (!here()) return;
  const admins = d.users.filter(u => u.admin);
  page.innerHTML = `
    <h1>Lectern settings</h1>
    ${d.email ? "" : `<p class="lt-lede"><b>Email isn't set up</b>, so you'll get invitation links to send yourself: set it up under <button type="button" class="lt-link" id="lxa-to-mail">Email</button>.</p>`}

    <div class="lt-three lt-off-parts">
    <section class="lt-part lt-wide lt-team" id="lxa-accounts">
      <div class="lt-part-head">${I.team}<h2>Accounts</h2></div>
      <div class="lt-team-body">
    <div class="lt-st-head"><p class="lt-part-text">Each person with an account can make course offerings and invite their teaching team. Invite them by email: the link works once, for 7 days.</p>
      <div class="lt-st-acts"><button type="button" class="lt-btn add" id="lxa-invite">${PLUS}Invite Someone</button></div></div>
    <div class="lt-st-bar"><p class="lt-part-text lt-st-count">${d.users.length ? `${d.users.length} account${d.users.length === 1 ? "" : "s"}` : "No accounts yet."}${d.invites.length ? ` · ${d.invites.length} invited` : ""}</p></div>
    ${d.users.length || d.invites.length ? `<div class="lt-olist lxa-users">${d.invites.map(i => `<div class="lt-orow lt-user">
      <div class="lt-user-who"><b>${esc(i.email)}</b><span>Invited ${esc(day(i.created))} · <em>the link works until ${esc(day(i.expires))}</em></span></div>
      <span class="lt-tags"><span class="lt-tag dim">Invited</span>${i.admin ? `<span class="lt-tag ok">Admin</span>` : ""}</span>
      <span class="lt-orow-r"><button type="button" class="lt-link" data-revoke="${esc(i.id)}">Cancel</button></span></div>`).join("")}${d.users.map(u => `<div class="lt-orow lt-user">
      <div class="lt-user-who"><b>${esc(u.name || u.email)}${u.id === d.me ? " (you)" : ""}</b><span>${esc(u.email)} · <a href="${esc(u.site)}" target="_blank" rel="noopener">${esc(u.handle)}</a> · last sign-in ${esc(when(u.lastLogin))}</span></div>
      <span class="lt-tags">${u.admin ? `<span class="lt-tag ok">Admin</span>` : ""}${u.twoFactor ? `<span class="lt-tag ok">2FA</span>` : `<span class="lt-tag dim">No 2FA</span>`}${u.teams ? `<span class="lt-tag dim">On ${u.teams} team${u.teams === 1 ? "" : "s"}</span>` : ""}${u.disabled ? `<span class="lt-tag bad">Off</span>` : ""}${u.locked ? `<span class="lt-tag bad">Waiting (wrong passwords)</span>` : ""}</span>
      <span class="lt-orow-r lxa-more-wrap"><button type="button" class="lxa-more" data-more="${u.id}" aria-haspopup="menu" aria-expanded="false" aria-label="Manage ${esc(u.email)}" title="Manage">${DOTS}</button></span></div>`).join("")}</div>` : ""}
      </div>
    </section>

    <section class="lt-part lt-wide lt-team" id="lxa-email">
      <div class="lt-part-head">${I.mail}<h2>Email</h2></div>
      <p class="lt-part-text">How Lectern's own emails go out: invitations, password resets, security notices and students' sign-in codes.</p>
      <div class="lt-team-body em-body" id="lxa-mail"><p class="lt-part-text">Loading…</p></div>
    </section>

    <section class="lt-part lt-wide lt-team" id="lxa-admins">
      <div class="lt-part-head">${I.lock}<h2>Admins</h2></div>
      <div class="lt-team-body">
    <div class="lt-st-head"><p class="lt-part-text">Who can open Lectern settings. To make someone an admin, open the ⋯ menu on their account above. On the server: <code>python app.py admin them@example.com</code></p></div>
    <div class="lt-olist lxa-admin-list">${admins.map(a => `<div class="lt-orow lt-user">
      <div class="lt-user-who"><b>${esc(a.name || a.email)}${a.id === d.me ? " (you)" : ""}</b><span>${esc(a.email)} · last sign-in ${esc(when(a.lastLogin))}</span></div>
      <span class="lt-tags">${a.twoFactor ? "" : `<span class="lt-tag dim">No 2FA: can't open settings</span>`}${a.disabled ? `<span class="lt-tag bad">Off</span>` : ""}</span>
      <span class="lt-orow-r lxa-acts">${a.id === d.me ? "" : `<button type="button" class="lt-link lt-del" data-unadmin="${a.id}">Stop Being an Admin</button>`}</span>
    </div>`).join("")}</div>
      </div>
    </section>
    </div>`;

  $("#lxa-invite").onclick = () => inviteDialog(d.email);
  const toMail = $("#lxa-to-mail"); if (toMail) toMail.onclick = () => $("#lxa-email").scrollIntoView({ behavior: "smooth", block: "start" });   // (not a #link: Lectern's pages are its addresses)
  page.querySelectorAll("[data-revoke]").forEach(b => { b.onclick = async () => { await api("/api/admin/invites/revoke", { id: b.dataset.revoke }); draw(); }; });
  page.querySelectorAll("[data-more]").forEach(b => { b.onclick = e => { e.stopPropagation(); userMenu(b, d.users.find(x => x.id === Number(b.dataset.more)), d.me); }; });
  page.querySelectorAll("[data-unadmin]").forEach(b => { b.onclick = () => userAct(d.users.find(x => x.id === Number(b.dataset.unadmin)), "remove-admin"); });
  drawEmail();
}

// Inviting someone: a dialog, as Add a Student is in Lectern. Without email, it shows the link to send them.
const svgI = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const I = {   // the cards' icons, as in Lectern
  team: svgI('<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c0-3.3 2.7-5.5 6-5.5s6 2.2 6 5.5"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.1c2.6.2 4.5 2.1 4.5 4.9"/>'),
  mail: svgI('<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="m3.5 7 8.5 6 8.5-6"/>'),
  lock: svgI('<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>'),
};
const PLUS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
function inviteDialog(emailOn) {
  modal(`<h2>Invite Someone</h2><form novalidate>
      <div class="lt-form"><label>Email<input type="email" id="iv-email" placeholder="name@utoronto.ca" autocomplete="off" autocapitalize="off" spellcheck="false">
        <small>${emailOn ? "They're emailed a link to make their account. It works once, for 7 days." : "Email isn't set up, so you'll get the link to send them yourself. It works once, for 7 days."}</small></label></div>
      <div id="iv-link"></div>
      <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Invite</button></div></form>`, (m, close) => {
    const go = m.querySelector("[type=submit]"), err = m.querySelector(".lt-err"), inp = m.querySelector("#iv-email");
    m.querySelector("[data-no]").onclick = close;
    setTimeout(() => inp.focus(), 0);
    m.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      if (go.dataset.done) return close();
      go.disabled = true; err.textContent = "";
      try {
        const r = await api("/api/admin/invites", { email: inp.value.trim() });
        draw();
        if (r.emailed) { close(); toast(`Invitation emailed to ${r.email}.`); return; }
        inp.readOnly = true;
        m.querySelector("#iv-link").innerHTML = `<p class="lt-note">Send <b>${esc(r.email)}</b> this link (only to them: it works for whoever has it):
          <span class="lt-linkbox"><input type="text" readonly value="${esc(r.link)}"><button type="button" class="lt-btn" data-copy>Copy</button></span></p>`;
        m.querySelector("[data-copy]").onclick = async () => { try { await navigator.clipboard.writeText(r.link); toast("Copied."); } catch (_) { m.querySelector("#iv-link input").select(); } };
        m.querySelector("[data-no]").hidden = true; go.textContent = "Done"; go.dataset.done = "1";
      } catch (x) { err.textContent = x.message; }
      finally { go.disabled = false; }
    };
  });
}

// Each account's actions, in a menu (⋯).
const DOTS = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>`;
let openMenu = null;
function closeUserMenu() { if (openMenu) { openMenu.btn.setAttribute("aria-expanded", "false"); openMenu.el.remove(); openMenu = null; } }
document.addEventListener("click", closeUserMenu);
document.addEventListener("keydown", e => { if (e.key === "Escape" && openMenu) { const b = openMenu.btn; closeUserMenu(); b.focus(); } });
function userMenu(btn, u, self) {
  const again = openMenu && openMenu.btn === btn;
  closeUserMenu();
  if (again) return;
  const el = document.createElement("div");
  el.className = "lt-menu lxa-menu"; el.setAttribute("role", "menu");
  const item = (act, label, cls = "") => `<button type="button" role="menuitem" data-act="${act}"${cls ? ` class="${cls}"` : ""}>${label}</button>`;
  const mine = u.id === self;   // your own: only signing out (the rest is another admin's to do)
  el.innerHTML = `<p><b>${esc(u.name || u.email)}</b><br><span class="lt-menu-sub">${esc(u.email)}</span></p><hr>
    ${item("sign-out", mine ? "Sign out everywhere (you too)" : "Sign out everywhere")}
    ${u.locked ? item("unlock", "Let them try again") : ""}
    ${!mine && u.twoFactor ? item("reset-2fa", "Turn off two-factor sign-in") : ""}
    ${mine ? "" : u.disabled ? item("enable", "Turn account on") : item("disable", "Turn account off")}
    ${mine ? "" : u.admin ? item("remove-admin", "Stop being an admin") : item("make-admin", "Make an admin")}
    ${mine ? "" : `<hr>${item("delete", "Delete account…", "lxa-danger")}`}`;
  btn.after(el); btn.setAttribute("aria-expanded", "true");
  openMenu = { el, btn };
  el.querySelector("[role=menuitem]").focus();
  el.onclick = e => { e.stopPropagation(); const m = e.target.closest("[data-act]"); if (!m) return; closeUserMenu(); userAct(u, m.dataset.act); };
}
async function userAct(u, act) {
  const go = password => api(`/api/admin/users/${u.id}`, { action: act, password });
  if (act === "delete") return deleteUser(u);
  if (act === "reset-2fa") return withPassword("Turn off their two-factor sign-in?", `For ${esc(u.email)}, e.g. after a lost phone. They're signed out and emailed, and can turn it on again.`, "Turn it off", go);
  if (act === "make-admin") return withPassword("Make them an admin?", `${esc(u.email)} can open Lectern settings (once their two-factor sign-in is on): invite people, turn accounts off, delete them, and make other admins. They're emailed.`, "Make an Admin", go, "primary");
  if (act === "remove-admin") return withPassword("Stop them being an admin?", `${esc(u.email)} can't open Lectern settings any more. Their account and courses aren't changed.`, "Stop Being an Admin", go);
  if (act === "disable") return withPassword("Turn this account off?", `${esc(u.email)} is signed out and can't sign in, and their published course pages stop showing. Nothing is deleted: you can turn it back on.`, "Turn it off", go);
  try { await go(""); toast({ "sign-out": `Signed ${u.email} out everywhere.`, unlock: "They can try again now.", enable: "Turned on." }[act] || "Done."); draw(); } catch (x) { toast(x.message); }
}

// Deleting an account: the admin's password, and their email typed out.
function deleteUser(u) {
  modal(`<h2>Delete this account?</h2><form novalidate>
      <p><b>${esc(u.name || u.email)}</b> (${esc(u.email)}) can't sign in any more, their course pages go offline, they leave every teaching team${u.teams ? ` (${u.teams})` : ""}, and the teams on their own offerings end. They're emailed.</p>
      <p>Their files aren't erased: they're moved to <code>data/deleted/</code> on the server, for whoever runs it to remove when sure. Their page address (<code>${esc(u.handle)}</code>) isn't given to anyone else. To just stop them signing in, turn the account off instead.</p>
      <div class="lt-form">
        <label>Type their email to confirm<input type="text" id="dl-email" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${esc(u.email)}"></label>
        <label>Your password<input type="password" id="dl-pw" autocomplete="current-password"></label></div>
      <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn lt-btn-danger" disabled>Delete account</button></div></form>`, (m, close) => {
    const go = m.querySelector("[type=submit]"), typed = m.querySelector("#dl-email");
    typed.oninput = () => { go.disabled = typed.value.trim().toLowerCase() !== u.email.toLowerCase(); };
    m.querySelector("[data-no]").onclick = close;
    m.querySelector("form").onsubmit = async e => {
      e.preventDefault();
      if (go.disabled) return;
      go.disabled = true;
      try {
        await api(`/api/admin/users/${u.id}`, { action: "delete", confirm: typed.value.trim(), password: m.querySelector("#dl-pw").value });
        close(); toast(`Deleted ${u.email}.`); draw();
      } catch (x) { m.querySelector(".lt-err").textContent = x.message; go.disabled = false; }
    };
  });
}

// Email: the server's own sender, as a row like the Sender row on an offering's Email card. It opens in place.
let mailEditing = false;
async function drawEmail() {
  const box = $("#lxa-mail");
  if (!box || !here()) return;
  let e;
  try { e = await api("/api/admin/email"); } catch (x) { if (here()) box.innerHTML = `<p class="lt-note err">${esc(x.message)}</p>`; return; }
  const set = !!e.host, sec = e.security || "starttls";
  const who = set ? esc(e.from || e.user || "No From address") : "Not set up: invitations, password resets and students' sign-in codes can't be emailed.";
  const via = set ? `Through ${esc(e.host)} · ${{ starttls: "STARTTLS", ssl: "SSL", none: "no encryption" }[sec] || esc(sec)}${e.port ? ` · port ${esc(e.port)}` : ""}${e.source === "env" ? " · from the server's <code>.env</code>" : ""}` : "";
  const form = `<form id="lxa-mail-f" class="em-form" novalidate><div class="lx-grid two">
      <label class="lx-f lx-span2">From<input type="text" id="ml-from" value="${esc(e.from)}" placeholder="Lectern &lt;lectern@example.com&gt;" autocomplete="off" spellcheck="false"></label>
      <label class="lx-f">SMTP Server<input type="text" id="ml-host" value="${esc(e.host)}" placeholder="smtp.gmail.com" autocomplete="off" spellcheck="false"></label>
      <label class="lx-f">Security<select id="ml-sec">${[["starttls", "STARTTLS"], ["ssl", "SSL"], ["none", "None"]].map(([v, t]) => `<option value="${v}"${v === sec ? " selected" : ""}>${t}</option>`).join("")}</select></label>
      <label class="lx-f">Port<input type="text" id="ml-port" inputmode="numeric" value="${esc(e.port)}" placeholder="${sec === "ssl" ? "465" : "587"}"></label>
      <label class="lx-f">Username<input type="text" id="ml-user" value="${esc(e.user)}" autocomplete="off" spellcheck="false"></label>
      <label class="lx-f lx-span2">Password<input type="password" id="ml-pw" autocomplete="new-password" placeholder="${e.hasPassword ? "Unchanged" : "For Gmail, an app password"}"></label>
    </div>
    <p class="lx-help">Lectern sends a test email to <b>${esc(me.email)}</b> first; the settings are kept only if it goes through. The password is kept encrypted and never shown again.${e.source === "env" ? " Saving here takes over from the server's <code>.env</code>." : ""} Leave From blank to send from the username.</p>
    <div class="lt-part-acts em-acts"><button type="button" class="lt-btn" id="ml-cancel">Cancel</button><button type="submit" class="lt-btn primary">Send Test and Save</button></div></form>`;
  box.innerHTML = `<div class="pp-rows em-rows"><div class="em-row${mailEditing ? " open" : ""}"><div class="em-line">
      <div class="em-txt"><b>Sender</b><span class="em-val${set ? "" : " em-none"}">${who}</span>${via ? `<span class="em-via">${via}</span>` : ""}</div>
      ${mailEditing ? "" : `<div class="em-btns">${e.source === "panel" ? `<button type="button" class="lt-btn" id="ml-rm">Remove</button>` : ""}<button type="button" class="lt-btn" id="ml-edit">${set ? "Change" : "Set Up"}</button></div>`}
    </div>${mailEditing ? form : ""}</div></div>
    <p class="lx-help em-foot">Courses use this sender too, unless they set their own. Any SMTP login works: for Gmail, <code>smtp.gmail.com</code> and an app password.</p>`;
  if (!mailEditing) {
    $("#ml-edit").onclick = () => { mailEditing = true; drawEmail().then(() => $("#ml-from") && $("#ml-from").focus()); };
    const rm = $("#ml-rm");
    if (rm) rm.onclick = () => withPassword("Remove the email settings?", "Lectern goes back to the server's <code>.env</code> settings, or to no email (links to send yourself).", "Remove",
      async password => { await api("/api/admin/email", { action: "remove", password }); toast("Email settings removed."); });
    return;
  }
  $("#ml-sec").onchange = () => { $("#ml-port").placeholder = $("#ml-sec").value === "ssl" ? "465" : "587"; };
  $("#ml-cancel").onclick = () => { mailEditing = false; drawEmail(); };
  $("#lxa-mail-f").onsubmit = ev => {
    ev.preventDefault();
    const s = { host: $("#ml-host").value.trim(), security: $("#ml-sec").value, port: $("#ml-port").value.trim(), user: $("#ml-user").value.trim(), smtpPassword: $("#ml-pw").value, from: $("#ml-from").value.trim() };
    if (!s.host) return toast("Enter the SMTP server first.");
    withPassword("Save the email settings?", `Lectern sends a test email to <b>${esc(me.email)}</b> first; they're saved only if it goes through.`, "Send Test and Save",
      async password => { await api("/api/admin/email", { ...s, password }); mailEditing = false; toast(`It works: the test went to ${me.email}. Saved.`); }, "primary");
  };
}

