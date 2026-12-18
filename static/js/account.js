/* Your account (#/account): your name, your course pages' address, your password, two-factor sign-in
   (an authenticator app, and recovery codes for when the phone isn't there) and where you're signed in.
   (Inviting people and looking after accounts is in Lectern settings, for admins: settings.js.) */
import { api, PW_RULE, codeFields, wireCode } from "./auth.js";

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const when = t => t ? new Date(t * 1000).toLocaleString("en-CA", { month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false }) : "never";
const day = t => t ? new Date(t * 1000).toLocaleDateString("en-CA", { month: "short", day: "numeric", year: "numeric" }) : "";

// A short name for a browser, from its user agent.
function device(ua) {
  ua = String(ua || "");
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "A browser";
  const os = /iPhone|iPad/.test(ua) ? "iPhone or iPad" : /Android/.test(ua) ? "Android" : /Mac OS X/.test(ua) ? "Mac" : /Windows/.test(ua) ? "Windows" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}

function form(m, onSubmit) {
  const f = m.querySelector("form"), err = m.querySelector(".lt-err"), go = m.querySelector("[type=submit]");
  f.onsubmit = async e => {
    e.preventDefault(); err.textContent = ""; go.disabled = true;
    try { await onSubmit(); } catch (x) { err.textContent = x.message; } finally { go.disabled = false; }
  };
}

function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
  a.download = name; document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function showCodes(ctx, codes, close) {
  const text = `Lectern recovery codes for ${ctx.S.user.email}\nEach works once, in place of a code from your authenticator app.\n\n${codes.join("\n")}\n`;
  return `<h2>Your recovery codes</h2>
    <p>If your phone isn't there, each of these signs you in once instead of a code. Keep them somewhere safe (a password manager, or printed). <b>They aren't shown again.</b></p>
    <ol class="lt-codes">${codes.map(c => `<li><code>${esc(c)}</code></li>`).join("")}</ol>
    <div class="lt-modal-acts" style="justify-content:flex-start"><button type="button" class="lt-btn" data-copy>Copy</button><button type="button" class="lt-btn" data-dl>Download</button></div>
    <label class="lt-check"><input type="checkbox" data-saved> I've saved them</label>
    <div class="lt-modal-acts"><button type="button" class="lt-btn primary" data-done disabled>Done</button></div>`;
}
function wireCodes(ctx, m, codes, close) {
  const text = `Lectern recovery codes for ${ctx.S.user.email}\nEach works once, in place of a code from your authenticator app.\n\n${codes.join("\n")}\n`;
  m.querySelector("[data-copy]").onclick = async () => { try { await navigator.clipboard.writeText(text); ctx.toast("Copied."); } catch (_) { ctx.toast("Couldn't copy: use Download."); } };
  m.querySelector("[data-dl]").onclick = () => download("lectern-recovery-codes.txt", text);
  m.querySelector("[data-saved]").onchange = e => { m.querySelector("[data-done]").disabled = !e.target.checked; };
  m.querySelector("[data-done]").onclick = close;
}

// ── #/account ────────────────────────────────────────────────────────
const $$q = s => [...document.querySelectorAll(s)];

export async function accountPage(ctx) {
  const { S, pageHTML, modal, toast } = ctx;
  const u = S.user;
  // A profile card (who you are, how many offerings), then lists like every page's: Profile, Security, Teaching
  // Teams (other people's offerings you're on), Where You're Signed In.
  const offs = ctx.offerings ? ctx.offerings() : [], mine = offs.filter(o => !o.owner), theirs = offs.filter(o => o.owner);
  const ini = String(u.name || u.email).split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join("").toUpperCase();
  const row = (title, meta, right = "", icon = "") => `<div class="kit-row">${icon ? `<span class="kit-row-ic">${icon}</span>` : ""}<div class="kit-row-main"><div class="kit-row-t">${title}</div>${meta ? `<div class="kit-row-m">${meta}</div>` : ""}</div>${right ? `<div class="kit-row-r">${right}</div>` : ""}</div>`;
  const ICO = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const BOOK = ICO('<path d="M2 4.5h6a4 4 0 0 1 4 4V20a3 3 0 0 0-3-3H2zM22 4.5h-6a4 4 0 0 0-4 4V20a3 3 0 0 1 3-3h7z"/>'), SCREEN = ICO('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>');
  const PEN = ICO('<path d="M4 20h4L19 9l-4-4L4 16z"/>'), OUT = ICO('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>');
  pageHTML(`<div class="lt-in lt-account">
    <div class="lt-off-head"><h1>Your Account</h1><div class="lt-off-acts"><button type="button" class="lt-btn" id="ac-signout">Sign Out</button></div></div>
    <section class="ac-card">
      <span class="kit-av team ac-av" aria-hidden="true">${esc(ini)}</span>
      <div class="ac-who"><div class="ac-name">${esc(u.name || u.email)}</div><div class="ac-meta">${esc(u.email)}${u.admin ? " · Lectern admin" : ""}</div></div>
      <div class="ac-stats"><div><b>${mine.length}</b><span>Offering${mine.length === 1 ? "" : "s"}</span></div><div><b>${theirs.length}</b><span>Team${theirs.length === 1 ? "" : "s"} you're on</span></div></div>
    </section>

    <h3 class="lt-blk-h">Profile</h3>
    <div class="kit-list">
      ${row("Name", esc(u.name || "Not set"), `<button type="button" class="lt-btn" id="ac-name-edit">${PEN}Change</button>`)}
      ${row("Email", `${esc(u.email)} · To change it, ask your Lectern admin.`)}
      ${row("Course Pages", `Public at ${esc(String(u.site || "").replace(/^https?:\/\//, ""))}`, `<a class="lt-btn" href="${esc(u.site)}" target="_blank" rel="noopener">${OUT}Open</a>`)}
    </div>

    <h3 class="lt-blk-h">Security</h3>
    <div class="kit-list">
      ${row("Password", `Last changed ${esc(day(u.passwordChanged))}. Changing it signs you out everywhere else.`, `<button type="button" class="lt-btn" id="ac-pw">Change Password</button>`)}
      ${u.twoFactor
        ? row("Two-Factor Sign-In", `On: signing in needs your password and a code from your authenticator app. <b>${u.recoveryLeft}</b> recovery code${u.recoveryLeft === 1 ? "" : "s"} left${u.recoveryLeft <= 3 ? ": make new ones soon" : ""}.`, `<button type="button" class="lt-btn" id="ac-rec">New Recovery Codes</button><button type="button" class="lt-btn" id="ac-off">Turn Off</button>`)
        : row("Two-Factor Sign-In", "Off. Ask for a code from an authenticator app when you sign in, so a stolen password isn't enough.", `<button type="button" class="lt-btn" id="ac-on">Set Up</button>`)}
    </div>

    ${theirs.length ? `<h3 class="lt-blk-h">Teaching Teams</h3><p class="lt-blk-help">Other people's offerings you're on the team for. They're on Home with your own.</p>
    <div class="kit-list"><div class="kit-count"><span>${theirs.length} offering${theirs.length === 1 ? "" : "s"}</span></div>
      ${theirs.map((o, i) => row(`<button type="button" class="ac-open" data-off="${i}">${esc(o.c.toUpperCase())}<span class="of"> / ${esc(o.term)}</span></button>`, `${esc(o.ownerName)}'s offering`,
        `<span class="kit-pill${/TA|Staff/.test(o.role) ? " grey" : ""}">${esc(o.role)}</span>`, BOOK)).join("")}</div>` : ""}

    <h3 class="lt-blk-h">Where You're Signed In</h3>
    <div class="kit-list" id="ac-sessions"><div class="kit-empty">Loading…</div></div>
  </div>`);
  $$q("[data-off]").forEach(b => { b.onclick = () => { const o = theirs[+b.dataset.off]; ctx.openOffering(o.c, o.t, o.owner); }; });
  document.querySelector("#ac-signout").onclick = () => (ctx.signOut ? ctx.signOut() : null);
  document.querySelector("#ac-name-edit").onclick = () => modal(`<h2>Your Name</h2>
    <form novalidate><div class="lt-form"><label>Name<input type="text" id="ac-name" value="${esc(u.name)}" autocomplete="name"></label></div>
    <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Save</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close; m.querySelector("#ac-name").focus();
    form(m, async () => { const d = await api("/api/auth/profile", { name: m.querySelector("#ac-name").value }); close(); toast("Saved."); again(d.user); });
  });
  const again = user => { if (user) ctx.setUser(user); accountPage(ctx); };
  const $ = s => document.querySelector(s);


  $("#ac-pw").onclick = () => modal(`<h2>Change password</h2>
    <form novalidate><div class="lt-form">
      <input type="email" autocomplete="username" value="${esc(u.email)}" hidden readonly>
      <label>Current password<input type="password" id="cp-cur" autocomplete="current-password"></label>
      <label>New password<input type="password" id="cp-new" autocomplete="new-password"><small>${PW_RULE}</small></label>
      <label>New password, again<input type="password" id="cp-new2" autocomplete="new-password"></label>
    </div><p class="lt-err"></p>
    <div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Change password</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    form(m, async () => {
      if (m.querySelector("#cp-new").value !== m.querySelector("#cp-new2").value) throw new Error("The two new passwords aren't the same.");
      const d = await api("/api/auth/password", { current: m.querySelector("#cp-cur").value, password: m.querySelector("#cp-new").value });
      close(); toast("Password changed. Other devices are signed out."); again(d.user);
    });
  });

  const on = $("#ac-on");
  if (on) on.onclick = () => modal(`<h2>Turn on two-factor sign-in</h2>
    <form novalidate><p>First, your password.</p><div class="lt-form">
      <input type="email" autocomplete="username" value="${esc(u.email)}" hidden readonly>
      <label>Password<input type="password" id="tf-pw" autocomplete="current-password"></label></div>
    <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Continue</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    form(m, async () => {
      const s = await api("/api/auth/2fa/setup", { password: m.querySelector("#tf-pw").value });
      m.innerHTML = `<h2>Scan this with your app</h2>
        <p>In your authenticator app, add an account and scan the code. Or type in the key.</p>
        <div class="lt-qr">${s.qr}</div>
        <p class="lt-key">Key: <code>${esc(s.secret)}</code></p>
        <form novalidate><div class="lt-form"><label>Then enter the 6-digit code it shows<input type="text" id="tf-code" inputmode="numeric" autocomplete="one-time-code" maxlength="7" placeholder="6-digit code"></label></div>
        <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Turn on</button></div></form>`;
      m.querySelector("[data-no]").onclick = close;
      m.querySelector("#tf-code").focus();
      form(m, async () => {
        const d = await api("/api/auth/2fa/enable", { code: m.querySelector("#tf-code").value.replace(/\s+/g, "") });
        ctx.setUser(d.user);
        m.innerHTML = showCodes(ctx, d.codes);
        wireCodes(ctx, m, d.codes, () => { close(); toast("Two-factor sign-in is on."); again(); });
      });
    });
  }, { sticky: true });

  const rec = $("#ac-rec");
  if (rec) rec.onclick = () => modal(`<h2>New recovery codes</h2>
    <form novalidate><p>This replaces your old recovery codes: they stop working.</p><div class="lt-form">
      <input type="email" autocomplete="username" value="${esc(u.email)}" hidden readonly>
      <label>Password<input type="password" id="rc-pw" autocomplete="current-password"></label>
      ${codeFields("rc", true)}</div>
    <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn primary">Make new codes</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    const get = wireCode(m, "rc");
    form(m, async () => {
      const d = await api("/api/auth/recovery", { password: m.querySelector("#rc-pw").value, ...get() });
      ctx.setUser(d.user);
      m.innerHTML = showCodes(ctx, d.codes);
      wireCodes(ctx, m, d.codes, () => { close(); again(); });
    });
  }, { sticky: true });

  const off = $("#ac-off");
  if (off) off.onclick = () => modal(`<h2>Turn off two-factor sign-in?</h2>
    <form novalidate><p>Then your password alone signs you in.</p><div class="lt-form">
      <input type="email" autocomplete="username" value="${esc(u.email)}" hidden readonly>
      <label>Password<input type="password" id="to-pw" autocomplete="current-password"></label>
      ${codeFields("to", true)}</div>
    <p class="lt-err"></p><div class="lt-modal-acts"><button type="button" class="lt-btn" data-no>Cancel</button><button type="submit" class="lt-btn lt-btn-danger">Turn off</button></div></form>`, (m, close) => {
    m.querySelector("[data-no]").onclick = close;
    const get = wireCode(m, "to");
    form(m, async () => {
      const d = await api("/api/auth/2fa/disable", { password: m.querySelector("#to-pw").value, ...get() });
      close(); toast("Two-factor sign-in is off."); again(d.user);
    });
  });

  // Sessions
  let list;
  try { list = (await api("/api/auth/sessions")).sessions; }
  catch (x) { const el = $("#ac-sessions"); if (el) el.innerHTML = `<p class="lt-note err">${esc(x.message)}</p>`; return; }
  const box = $("#ac-sessions"); if (!box) return;
  const MON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>`;
  box.innerHTML = `<div class="kit-count"><span>${list.length} device${list.length === 1 ? "" : "s"}</span>${list.length > 1 ? `<div class="kit-tools"><button type="button" class="lt-btn" id="ac-others">Sign Out Everywhere Else</button></div>` : ""}</div>
    ${list.map(s => `<div class="kit-row lt-sess"><span class="kit-row-ic">${MON}</span><div class="kit-row-main"><div class="kit-row-t">${esc(device(s.agent))}</div>
      <div class="kit-row-m">${esc(s.ip)} · Signed in ${esc(when(s.created))} · ${s.current ? "Active now" : `Active ${esc(when(s.lastSeen))}`}</div></div>
      <div class="kit-row-r">${s.current ? `<span class="kit-pill yes">This One</span>` : `<button type="button" class="lt-btn" data-out="${esc(s.id)}">Sign Out</button>`}</div></div>`).join("")}`;
  const others = $("#ac-others");
  if (others) others.onclick = async () => { await api("/api/auth/sessions/revoke", { id: "others" }); toast("Signed out everywhere else."); accountPage(ctx); };
  box.querySelectorAll("[data-out]").forEach(b => { b.onclick = async () => { await api("/api/auth/sessions/revoke", { id: b.dataset.out }); accountPage(ctx); }; });
}
