"""Lectern settings, for admins (admin.py): Lectern accounts marked admin, with two-factor on."""
import json
import os

import pytest

from conftest import H, PASSWORD, make_user
from server import app, auth, db, mailer, security, store


@pytest.fixture(autouse=True)
def clean_limits():
    auth.limiter.reset()


def make_admin(c, email="root@x.ca", name="Root", handle="rooty", two_factor=True):
    u = make_user(c, email=email, name=name, handle=handle)
    db.run("UPDATE users SET is_admin = 1, totp_secret = ? WHERE id = ?", (security.encrypt("JBSWY3DPEHPK3PXP") if two_factor else None, u["id"]))
    return db.one("SELECT * FROM users WHERE id = ?", (u["id"],))


@pytest.fixture()
def adm():
    c = app.test_client()
    c.me = make_admin(c)
    return c


def test_admin_is_now_a_link_to_lectern_settings(client):
    r = client.get("/admin")
    assert r.status_code == 302 and r.headers["Location"].endswith("/#/settings")


def test_only_admins_with_two_factor(client, user):
    assert app.test_client().get("/api/admin/overview").status_code == 401                 # signed out
    r = client.get("/api/admin/overview")
    assert r.status_code == 403 and r.get_json()["code"] == "not-admin"                    # an account, not an admin
    assert client.get("/api/auth/me").get_json()["user"]["admin"] is False
    c2 = app.test_client(); make_admin(c2, email="two@x.ca", handle="two", two_factor=False)
    r = c2.get("/api/admin/overview")
    assert r.status_code == 403 and r.get_json()["code"] == "need-2fa"                     # an admin, without two-factor
    assert c2.get("/api/auth/me").get_json()["user"]["admin"] is True
    assert client.post("/api/admin/invites", json={"email": "x@x.ca"}, headers=H).status_code == 403


def test_invite_and_look_after_accounts(adm):
    r = adm.post("/api/admin/invites", json={"email": "ta@x.ca"}, headers=H).get_json()
    assert r["ok"] and "#invite=" in r["link"]
    ov = adm.get("/api/admin/overview").get_json()
    assert [i["email"] for i in ov["invites"]] == ["ta@x.ca"] and not ov["invites"][0]["admin"]
    assert {u["email"]: u["admin"] for u in ov["users"]} == {"root@x.ca": True}
    u = make_user(app.test_client(), email="u@x.ca", name="U", handle="uu")
    act = lambda **k: adm.post(f"/api/admin/users/{u['id']}", json=k, headers=H)
    assert act(action="sign-out").status_code == 200
    assert act(action="disable").status_code == 403                                        # needs the password
    assert act(action="disable", password=PASSWORD).status_code == 200
    assert db.one("SELECT disabled FROM users WHERE id = ?", (u["id"],))["disabled"] == 1
    assert act(action="enable").status_code == 200
    assert adm.post("/api/admin/invites", json={"email": "x@x.ca"}).status_code == 403     # no X-Lectern header


def test_make_and_remove_admins(adm):
    other = app.test_client(); u = make_user(other, email="u@x.ca", name="U", handle="uu")
    act = lambda **k: adm.post(f"/api/admin/users/{u['id']}", json=k, headers=H)
    assert act(action="make-admin").status_code == 403                                     # the password again
    assert act(action="make-admin", password=PASSWORD).status_code == 200
    assert other.get("/api/auth/me").get_json()["user"]["admin"] is True
    assert any("admin" in m["subject"] for m in mailer.sent)
    assert other.get("/api/admin/overview").get_json()["code"] == "need-2fa"               # until their two-factor is on
    assert act(action="remove-admin", password=PASSWORD).status_code == 200
    assert other.get("/api/admin/overview").get_json()["code"] == "not-admin"


def test_not_your_own_account(adm):
    me = adm.me["id"]
    for action in ("disable", "delete", "reset-2fa", "remove-admin"):
        r = adm.post(f"/api/admin/users/{me}", json={"action": action, "password": PASSWORD, "confirm": "root@x.ca"}, headers=H)
        assert r.status_code == 400 and r.get_json()["code"] == "self", action
    assert db.one("SELECT is_admin, disabled FROM users WHERE id = ?", (me,))["is_admin"] == 1


def test_wrong_passwords_count_towards_the_lock(adm):
    u = make_user(app.test_client(), email="u@x.ca", name="U", handle="uu")
    codes = [adm.post(f"/api/admin/users/{u['id']}", json={"action": "disable", "password": "nope nope nope"}, headers=H).status_code for _ in range(auth.LOCK_AFTER + 1)]
    assert codes[:auth.LOCK_AFTER] == [403] * auth.LOCK_AFTER and codes[-1] == 429
    assert adm.post(f"/api/admin/users/{u['id']}", json={"action": "disable", "password": PASSWORD}, headers=H).status_code == 429


def test_an_admins_invitation_makes_an_admin(client):
    tok = auth.create_invite("new@x.ca", admin=True)
    r = client.post("/api/auth/invite/accept", json={"token": tok, "name": "New", "handle": "newbie", "password": PASSWORD}, headers=H)
    assert r.status_code == 200 and r.get_json()["user"]["admin"] is True


def test_old_admins_move_to_their_lectern_accounts(client):
    """db.py, once: each admin panel account becomes the admin flag on the Lectern account with its email;
    the flag's old values don't count."""
    a = make_user(client, email="root@x.ca", name="Root", handle="rooty")
    b = make_user(app.test_client(), email="old@x.ca", name="Old", handle="old")
    c = db.conn()
    c.execute("INSERT INTO admins (email, name, pw_hash, totp_secret, created) VALUES ('root@x.ca', 'Root', 'x', 'x', 0)")
    c.execute("UPDATE users SET is_admin = 1 WHERE id = ?", (b["id"],))                   # stale, from before
    c.execute("DELETE FROM settings WHERE key = 'admins-in-lectern'")
    db._migrate(c)
    flags = {r["email"]: r["is_admin"] for r in db.all_("SELECT email, is_admin FROM users")}
    assert flags == {"root@x.ca": 1, "old@x.ca": 0}
    db._migrate(c)                                                                         # only once
    assert db.one("SELECT is_admin FROM users WHERE id = ?", (a["id"],))["is_admin"] == 1


# ── Deleting an account ──────────────────────────────────────────────
def test_delete_an_account(client, adm, tmp_path):
    from test_store import save
    u = make_user(client)
    save(client, "pub", {"csc258/f26/info.html": "<h1>258</h1>"})
    save(client, "priv", {"csc258/f26/grades.json": "{}"})
    ta = app.test_client(); t = make_user(ta, email="ta@x.ca", name="T A", handle="ta")
    db.run("INSERT INTO members (owner_id, offering, user_id, role, added) VALUES (?, 'csc258/f26', ?, 'ta', 0)", (u["id"], t["id"]))
    go = lambda **k: adm.post(f"/api/admin/users/{u['id']}", json={"action": "delete", **k}, headers=H)
    assert go(password=PASSWORD, confirm="wrong@x.ca").status_code == 400            # their email, typed
    assert go(password="not it at all", confirm=u["email"]).status_code == 403        # the admin's password
    assert db.one("SELECT 1 FROM users WHERE id = ?", (u["id"],))
    assert go(password=PASSWORD, confirm=u["email"].upper()).status_code == 200
    assert not db.one("SELECT 1 FROM users WHERE id = ?", (u["id"],))
    assert not db.one("SELECT 1 FROM members WHERE owner_id = ?", (u["id"],))
    assert client.get("/api/auth/me").get_json().get("user") is None                   # signed out
    assert client.get("/p/chandra/csc258/f26/info.html").status_code == 404           # pages offline
    assert not os.path.exists(tmp_path / "data" / "files" / str(u["id"]))
    kept = list((tmp_path / "data" / "deleted").glob("*-chandra"))
    assert kept and (kept[0] / "files" / "priv" / "csc258" / "f26" / "grades.json").read_text() == "{}"
    assert json.loads((kept[0] / "account.json").read_text())["email"] == u["email"]
    assert any("deleted" in m["subject"] for m in mailer.sent)
    assert "taken" in auth.handle_problem("chandra") and auth.suggest_handle("chandra@x.ca") != "chandra"   # the address stays theirs
    nu = make_user(app.test_client(), email="new@x.ca", name="N", handle="newbie")    # a new account sees none of it
    assert store.Repo(nu["id"], "priv").read_text("csc258/f26/grades.json") is None or nu["id"] != u["id"]


# ── Email (SMTP) settings ────────────────────────────────────────────
def test_email_settings_from_the_panel(adm, monkeypatch):
    tried = []
    def fake(to, subject, body, reply_to=None, cfg=None):
        tried.append((to, cfg))
        return "" if cfg and cfg.get("password") == "app-password" else "535 Authentication failed"
    monkeypatch.setattr(mailer, "deliver", fake)
    assert adm.get("/api/admin/email").get_json()["source"] == ""
    new = {"host": "smtp.gmail.com", "port": "587", "security": "starttls", "user": "lectern@x.ca", "from": "Lectern <lectern@x.ca>"}
    r = adm.post("/api/admin/email", json={**new, "smtpPassword": "wrong", "password": PASSWORD}, headers=H)
    assert r.status_code == 400 and "535" in r.get_json()["error"] and not mailer.configured()   # a failing test saves nothing
    assert adm.post("/api/admin/email", json={**new, "smtpPassword": "app-password", "password": "nope"}, headers=H).status_code == 403
    r = adm.post("/api/admin/email", json={**new, "smtpPassword": "app-password", "password": PASSWORD}, headers=H)
    assert r.status_code == 200 and tried[-1][0] == "root@x.ca"
    j = adm.get("/api/admin/email").get_json()
    assert j["source"] == "panel" and j["hasPassword"] and "app-password" not in json.dumps(j)
    assert "app-password" not in db.one("SELECT value FROM settings WHERE key = 'smtp'")["value"]   # encrypted
    assert mailer.settings()["password"] == "app-password" and mailer.configured()
    # Blank password: keeps the saved one.
    assert adm.post("/api/admin/email", json={**new, "from": "Other <o@x.ca>", "password": PASSWORD}, headers=H).status_code == 200
    assert mailer.settings()["from"] == "Other <o@x.ca>" and mailer.settings()["password"] == "app-password"
    assert adm.post("/api/admin/email", json={**new, "host": "bad host\r\n", "password": PASSWORD}, headers=H).status_code == 400
    assert adm.post("/api/admin/email", json={"action": "remove", "password": PASSWORD}, headers=H).status_code == 200
    assert not mailer.configured()


def test_email_settings_need_an_admin(client, user):
    assert client.get("/api/admin/email").status_code == 403
    assert client.post("/api/admin/email", json={"action": "remove"}, headers=H).status_code == 403
    assert app.test_client().get("/api/admin/email").status_code == 401
