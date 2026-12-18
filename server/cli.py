"""Lectern's command line, on the server: admins, setup, and marking scanned exams.

  python app.py admin you@example.com    make the Lectern account with that email an admin (Lectern settings, in its
                                         account menu); with no account yet, print an invitation link that makes one
  python app.py admin --remove you@example.com   stop it being an admin
  python app.py setup                    set this Lectern up (or change its settings), adding the first admin
  python app.py autograde exam.json --pdf <student copy>.pdf --scans <scans>.pdf [--class grades.json]
                                         mark scanned exams (see server/autograde; needs requirements-scan.txt)

Everything else (inviting people, looking after accounts, admins, email settings) is in Lectern settings.
"""
import re
import sys
import time

from . import db

COMMANDS = ("setup", "admin", "autograde")


def ask(q, default=""):
    try:
        a = input(f"{q}{f' [{default}]' if default else ''}: ").strip()
    except EOFError:
        sys.exit(1)
    return a or default


def add_admin(email, out=print, remove=False):
    """Make the Lectern account with this email an admin (or, with remove, stop it being one). With no account
    yet, an invitation: the account it makes is an admin's."""
    email = email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
        sys.exit(f"{email} isn't an email address.")
    u = db.one("SELECT * FROM users WHERE email = ?", (email,))
    if remove:
        if not u or not u["is_admin"]:
            return out(f"{email} isn't an admin.")
        db.run("UPDATE users SET is_admin = 0 WHERE id = ?", (u["id"],))
        db.run("INSERT INTO events (user_id, kind, at, detail) VALUES (?, 'admin:removed-from-terminal', ?, ?)", (u["id"], time.time(), email))
        return out(f"{email} isn't an admin any more.")
    if u:
        if u["is_admin"]:
            out(f"{email} is already an admin.")
        else:
            db.run("UPDATE users SET is_admin = 1 WHERE id = ?", (u["id"],))
            db.run("INSERT INTO events (user_id, kind, at, detail) VALUES (?, 'admin:made-from-terminal', ?, ?)", (u["id"], time.time(), email))
            out(f"{email} ({u['name']}) is an admin now.")
        if not u["totp_secret"]:
            out("Lectern settings open once they turn on two-factor sign-in (Your account, in Lectern).")
        return out("They'll find Lectern settings in the account menu.")
    from .auth import create_invite
    from .core import configured_url
    tok = create_invite(email, admin=True)
    out(f"{email} has no Lectern account yet. This link makes one, as an admin (it works once, for 7 days):\n")
    out(f"  {configured_url() or 'http://localhost:5003/'}#invite={tok}\n")
    out("Then turn on two-factor sign-in (Your account) to open Lectern settings, in the account menu.")


def main(argv):
    if argv and argv[0] == "setup":
        from .wizard import main as setup
        return setup(argv[1:])
    if len(argv) == 2 and argv[0] == "admin":
        return add_admin(argv[1])
    if len(argv) == 3 and argv[0] == "admin" and argv[1] == "--remove":
        return add_admin(argv[2], remove=True)
    if argv and argv[0] == "autograde":
        from .autograde import main as autograde
        return autograde(argv[1:])
    print(__doc__)
    sys.exit(1)
