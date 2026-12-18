"""Lectern settings, for admins: invitations, accounts, admins and email. In Lectern itself (#/settings).

An admin is a Lectern account marked admin (users.is_admin). The first is marked on the server
(`python app.py admin you@example.com`: an account with that email, or an invitation that makes one an
admin when it's accepted); after that, an admin can make another account an admin. Admin settings need
two-factor sign-in turned on, and anything that turns something off, deletes it or makes someone an admin
needs the admin's password again. (Until December 2026 admins had accounts and a sign-in of their own, at
/admin, now a link to Lectern settings; db.py moved each one over to the Lectern account with its email.)

An admin:
  - invites people to make Lectern accounts (Lectern is otherwise closed),
  - looks after accounts: signs them out everywhere, lets them try again after wrong passwords,
    turns off their two-factor sign-in (a lost phone), turns an account off or back on, deletes it,
  - makes another account an admin, or stops it being one (never their own),
  - sets how Lectern's emails go out (SMTP).

Changes need the X-Lectern header like everything else (core.py).

  GET  /admin                           → Lectern settings (#/settings)
  GET  /api/admin/overview              accounts, waiting invitations
  POST /api/admin/invites               { email }
  POST /api/admin/invites/revoke        { id }
  POST /api/admin/users/<id>            { action: sign-out | unlock | reset-2fa | disable | enable | delete
                                          | make-admin | remove-admin, password?, confirm? }
  GET  /api/admin/email                 the SMTP settings (never the password)
  POST /api/admin/email                 { host, port, security, user, from, smtpPassword?, password } | { action: remove, password }
"""
import functools
import json
import os
import re
import time

from flask import Blueprint, g, jsonify, redirect

from . import db, mailer, security as sec
from .store import _sha_cache
from .auth import (Refusal, WAIT, _fail, _locked, body, create_invite, current, invite_link, ip, limiter,
                   need_https, norm_email, notify, send_invite, site_of, text)

admin_bp = Blueprint("admin", __name__)


def now():
    return time.time()


def log(kind, detail=""):
    who = g.admin["email"] if getattr(g, "admin", None) else ""
    db.run("INSERT INTO events (user_id, kind, ip, at, detail) VALUES (?, ?, ?, ?, ?)",
           (g.admin["id"] if getattr(g, "admin", None) else None, f"admin:{kind}", ip(), now(), f"{who} {detail}".strip()))


# ── Who may ──────────────────────────────────────────────────────────
def admin_required(fn):
    """Signed in to Lectern, as an admin, with two-factor sign-in on."""
    @functools.wraps(fn)
    def run(*a, **k):
        u, h = current()
        if not u:
            return jsonify(error="Your session has ended. Please sign in again.", code="signed-out"), 401
        if not u["is_admin"]:
            return jsonify(error="Only Lectern's admins can do that.", code="not-admin"), 403
        if not u["totp_secret"]:
            return jsonify(error="Turn on two-factor sign-in (Your account) to use Lectern settings.", code="need-2fa"), 403
        g.user = g.admin = u
        g.session = h
        try:
            return fn(*a, **k)
        except Refusal as e:
            return jsonify(error=str(e), code=e.code), e.status
    return run


def check_admin_password(pw):
    """For anything that turns something off, deletes it or makes an admin: the admin's password, again.
    Wrong ones count towards the account's lock, as at sign-in."""
    need_https()
    u = db.one("SELECT * FROM users WHERE id = ?", (g.admin["id"],))
    if _locked(u):
        raise Refusal(429, WAIT, "rate")
    if not sec.check_password(u["pw_hash"], str(pw or ""))[0]:
        _fail(u)
        raise Refusal(403, "That password isn't right.", "password")


@admin_bp.get("/admin")
@admin_bp.get("/admin/")
def panel():
    return redirect("/#/settings", code=302)


# ── The panel's API ──────────────────────────────────────────────────
@admin_bp.get("/api/admin/overview")
@admin_required
def overview():
    t = now()
    users = db.all_("SELECT * FROM users ORDER BY created")
    invites = db.all_("SELECT * FROM invites WHERE used = 0 AND expires > ? ORDER BY created DESC", (t,))
    teams = {r["user_id"]: r["n"] for r in db.all_("SELECT user_id, COUNT(*) AS n FROM members GROUP BY user_id")}
    return jsonify(
        me=g.admin["id"], email=mailer.configured(),
        users=[{"id": u["id"], "email": u["email"], "name": u["name"], "handle": u["handle"], "site": site_of(u["handle"]),
                "twoFactor": bool(u["totp_secret"]), "disabled": bool(u["disabled"]), "locked": u["locked_until"] > t,
                "lastLogin": u["last_login"], "created": u["created"], "teams": teams.get(u["id"], 0), "admin": bool(u["is_admin"])} for u in users],
        invites=[{"id": i["token_hash"][:16], "email": i["email"], "created": i["created"], "expires": i["expires"], "admin": bool(i["is_admin"])} for i in invites],
    )


@admin_bp.post("/api/admin/invites")
@admin_required
def invite():
    email = norm_email(text(body(), "email"))
    if not limiter.ok(f"admin-invite:{g.admin['id']}", 60, 3600):
        raise Refusal(429, "That's a lot of invitations at once. Wait a while, then try again.", "rate")
    tok = create_invite(email)
    link = invite_link(tok)
    emailed = send_invite(email, link, "Your Lectern admin")
    log("invited", email)
    return jsonify(ok=True, email=email, emailed=emailed, **({} if emailed else {"link": link}))


@admin_bp.post("/api/admin/invites/revoke")
@admin_required
def invite_revoke():
    which = text(body(), "id", 40)
    if not re.fullmatch(r"[0-9a-f]{16}", which):
        raise Refusal(400, "Which invitation?")
    db.run("DELETE FROM invites WHERE substr(token_hash, 1, 16) = ? AND used = 0", (which,))
    log("invite-cancelled", which)
    return jsonify(ok=True)


@admin_bp.post("/api/admin/users/<int:uid>")
@admin_required
def user_action(uid):
    d = body()
    action = text(d, "action", 40)
    u = db.one("SELECT * FROM users WHERE id = ?", (uid,))
    if not u:
        raise Refusal(404, "No such account.")
    if uid == g.admin["id"] and action in ("reset-2fa", "disable", "delete", "remove-admin", "make-admin"):
        raise Refusal(400, "Not your own account: another admin can do that (your own two-factor and password are in Your account).", "self")
    if action in ("reset-2fa", "disable", "delete", "make-admin", "remove-admin"):
        check_admin_password(text(d, "password", sec.MAX_PASSWORD))
    if action == "delete":
        if norm_email(text(d, "confirm")) != u["email"]:
            raise Refusal(400, "Type their email exactly to confirm.", "confirm")
        where = delete_user(u)
        log("delete", f"{u['email']} ({u['handle']}) files kept in {where}")
        return jsonify(ok=True)
    if action == "disable":
        with db.transaction() as c:
            c.execute("UPDATE users SET disabled = 1 WHERE id = ?", (uid,))
            c.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
    elif action == "enable":
        db.run("UPDATE users SET disabled = 0, failed = 0, locked_until = 0 WHERE id = ?", (uid,))
    elif action == "unlock":
        db.run("UPDATE users SET failed = 0, locked_until = 0 WHERE id = ?", (uid,))
    elif action == "sign-out":
        db.run("DELETE FROM sessions WHERE user_id = ?", (uid,))
    elif action == "make-admin":
        db.run("UPDATE users SET is_admin = 1 WHERE id = ?", (uid,))
        notify(u, "you're now a Lectern admin", ["You can now open Lectern settings (in the account menu): invitations, accounts, admins and email. "
                                                  "They need two-factor sign-in turned on."])
    elif action == "remove-admin":
        db.run("UPDATE users SET is_admin = 0 WHERE id = ?", (uid,))
    elif action == "reset-2fa":
        with db.transaction() as c:
            c.execute("UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_step = 0 WHERE id = ?", (uid,))
            c.execute("DELETE FROM recovery_codes WHERE user_id = ?", (uid,))
            c.execute("DELETE FROM sessions WHERE user_id = ?", (uid,))
        notify(u, "two-factor sign-in was turned off", ["Your Lectern admin turned off two-factor sign-in for your account (for example, after a lost phone). Sign in and turn it on again."])
    else:
        raise Refusal(400, "Unknown action.")
    log(action, u["email"])
    return jsonify(ok=True)


# ── Deleting an account ──────────────────────────────────────────────
def delete_user(u):
    """Delete an account: it can't sign in, its course pages go offline, it leaves every teaching team, and the
    teams on its own offerings end. Its files (and their old versions) aren't erased: they're moved to
    data/deleted/<when>-<handle>/, with a note of whose they were, for the server's owner to remove by hand
    when sure. Its page address stays taken (handle_problem), so old links never show someone else's pages.
    Returns the folder the files went to (relative to the data folder)."""
    uid, root = u["id"], db.data_dir()
    stamp = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
    rel = os.path.join("deleted", f"{stamp}-{u['handle']}")
    dest = os.path.join(root, rel)
    os.makedirs(dest, exist_ok=False)
    moved = []
    try:
        for part in ("files", "history", "scans"):     # first, so that a later account can never find these under its id
            src = os.path.join(root, part, str(uid))
            if os.path.isdir(src):
                os.replace(src, os.path.join(dest, part))
                moved.append(part)
        with open(os.path.join(dest, "account.json"), "w", encoding="utf-8") as fh:
            json.dump({"id": uid, "email": u["email"], "name": u["name"], "handle": u["handle"], "created": u["created"],
                       "deleted": now(), "by": g.admin["email"]}, fh, indent=2)
        with db.transaction() as c:
            c.execute("INSERT OR IGNORE INTO retired_handles (handle, at) VALUES (?, ?)", (u["handle"], now()))
            c.execute("DELETE FROM objects WHERE user_id = ?", (uid,))
            c.execute("DELETE FROM commits WHERE user_id = ?", (uid,))
            c.execute("DELETE FROM invites WHERE email = ? AND used = 0", (u["email"],))
            # The links they sent stop working; the people they added stay (anyone who can add people can invite them).
            c.execute("UPDATE team_invites SET expires = 0 WHERE created_by = ? AND used = 0 AND sent > 0", (uid,))
            c.execute("DELETE FROM users WHERE id = ?", (uid,))   # sessions, codes, teams, repos… go with it
    except Exception:
        for part in moved:                    # put things back as they were
            os.replace(os.path.join(dest, part), os.path.join(root, part, str(uid)))
        raise
    _sha_cache.clear()
    mailer.send_later(u["email"], "Lectern: your account was deleted",
                      f"{mailer.hi(u['name'])}\n\nYour Lectern admin deleted your Lectern account. You can't sign in any more, and your "
                      f"course pages are no longer published. If this is a mistake, ask your Lectern admin.\n")
    return rel


# ── Email (SMTP) settings ────────────────────────────────────────────
_HOST = re.compile(r"^[A-Za-z0-9.-]{1,253}$")


def _email_json():
    s = mailer.settings()
    return {"source": s["source"], "host": s["host"], "port": str(s.get("port") or ""), "security": s.get("security") or "starttls",
            "user": s.get("user") or "", "from": s.get("from") or "", "hasPassword": bool(s.get("password"))}   # never the password itself


@admin_bp.get("/api/admin/email")
@admin_required
def email_get():
    return jsonify(_email_json())


@admin_bp.post("/api/admin/email")
@admin_required
def email_set():
    """Save the SMTP settings (after a test email to the admin goes through), or remove them (back to .env's)."""
    d = body()
    check_admin_password(text(d, "password", sec.MAX_PASSWORD))
    if d.get("action") == "remove":
        db.run("DELETE FROM settings WHERE key = 'smtp'")
        log("email-removed")
        return jsonify(ok=True, **_email_json())
    host = text(d, "host", 253).strip()
    security = text(d, "security", 10).strip().lower() or "starttls"
    port = text(d, "port", 6).strip() or ("465" if security == "ssl" else "587")
    user, frm = text(d, "user", 254).strip(), text(d, "from", 300).strip()
    if not _HOST.match(host):
        raise Refusal(400, "Enter the SMTP server, e.g. smtp.gmail.com.", "host")
    if security not in ("starttls", "ssl", "none"):
        raise Refusal(400, "Security is STARTTLS, SSL or none.", "security")
    if not port.isdigit() or not 0 < int(port) < 65536:
        raise Refusal(400, "The port is a number, e.g. 587.", "port")
    if any(ch in user + frm for ch in "\r\n"):
        raise Refusal(400, "That address can't have line breaks.", "from")
    pw = text(d, "smtpPassword", 500)
    if not pw:   # blank: keep the one it has (the panel never shows it)
        pw = mailer.settings().get("password") or ""
    cfg = {"host": host, "port": port, "security": security, "user": user, "from": frm, "password": pw}
    err = mailer.deliver(g.admin["email"], "Lectern: email works",
                         f"{mailer.hi(g.admin['name'])}\n\nThis is the test email from Lectern settings: "
                         f"Lectern can send email through {host}.\n", cfg=cfg)
    if err:
        raise Refusal(400, f"The test email didn't go through, so nothing was saved: {err}", "smtp")
    stored = {k: cfg[k] for k in ("host", "port", "security", "user", "from")}
    if pw:
        stored["password_enc"] = sec.encrypt(pw, "smtp")
    db.run("INSERT INTO settings (key, value) VALUES ('smtp', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (json.dumps(stored),))
    log("email-set", host)
    return jsonify(ok=True, **_email_json())
