"""python app.py setup and python app.py admin: answers in; .env and the first admin out."""
import os

import pytest

from server import cli, db, security, wizard  # noqa: F401

SECRET = "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
PW = "correct horse battery staple"


@pytest.fixture(autouse=True)
def fixed_secret(monkeypatch):
    monkeypatch.setattr(security, "new_totp_secret", lambda: SECRET)


def run(monkeypatch, tmp_path, answers, secrets):
    monkeypatch.setattr(wizard, "BASE_PATH", str(tmp_path))
    monkeypatch.setattr("builtins.input", lambda q="": (lambda a: a() if callable(a) else a)(answers.pop(0)))
    monkeypatch.setattr(wizard.getpass, "getpass", lambda q="": secrets.pop(0))
    monkeypatch.setattr(wizard, "check", lambda env, path: True)
    wizard.main([])
    return wizard.read_env(str(tmp_path / ".env"))


def test_setup_behind_a_tunnel(monkeypatch, tmp_path):
    env = run(monkeypatch, tmp_path, ["lectern.changapp.net", "", "", "", "utoronto.ca", "n", "chandra@cs.toronto.edu"], [])
    assert env["LECTERN_APP_URL"] == "https://lectern.changapp.net/" and env["LECTERN_BEHIND_PROXY"] == "1" and env["LECTERN_PORT"] == "5003"
    assert env["LECTERN_TEAM_DOMAINS"] == "utoronto.ca"
    assert oct(os.stat(tmp_path / ".env").st_mode & 0o777) == "0o600"
    # No account with that email yet: an invitation that makes an admin's.
    inv = db.one("SELECT * FROM invites WHERE email = 'chandra@cs.toronto.edu'")
    assert inv and inv["is_admin"] == 1 and db.one("SELECT COUNT(*) AS n FROM users")["n"] == 0


def test_setup_again_keeps_settings_and_other_keys(monkeypatch, tmp_path):
    (tmp_path / ".env").write_text("LECTERN_APP_URL=https://a.example/\nLECTERN_BEHIND_PROXY=1\nLECTERN_TIMEZONE=America/Vancouver\n")
    env = run(monkeypatch, tmp_path, ["", "", "", "", "", "n", "a@x.ca"], [])
    assert env["LECTERN_APP_URL"] == "https://a.example/" and env["LECTERN_TIMEZONE"] == "America/Vancouver"
    assert (tmp_path / ".env.bak").exists()


def test_plain_http_is_refused_away_from_localhost(monkeypatch, tmp_path):
    env = run(monkeypatch, tmp_path, ["http://lectern.example.org", "https://lectern.example.org", "", "", "", "", "n", "a@x.ca"], [])
    assert env["LECTERN_APP_URL"] == "https://lectern.example.org/"


def test_admin_command(capsys):
    from conftest import make_user
    from server import app
    u = make_user(app.test_client(), email="ad@x.ca")
    cli.main(["admin", "ad@x.ca"])                       # an account: marked admin
    assert db.one("SELECT is_admin FROM users WHERE id = ?", (u["id"],))["is_admin"] == 1
    assert "two-factor" in capsys.readouterr().out       # (settings open once it's on)
    cli.main(["admin", "--remove", "ad@x.ca"])
    assert db.one("SELECT is_admin FROM users WHERE id = ?", (u["id"],))["is_admin"] == 0
    cli.main(["admin", "new@x.ca"])                       # no account: an admin's invitation, its link printed
    assert "#invite=" in capsys.readouterr().out and db.one("SELECT is_admin FROM invites WHERE email = 'new@x.ca'")["is_admin"] == 1
    with pytest.raises(SystemExit):
        cli.main(["admin", "not an email"])


def test_no_other_commands(capsys):
    with pytest.raises(SystemExit):
        cli.main(["invite", "x@x.ca"])
