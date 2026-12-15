"""Adding someone to the teaching team without inviting them yet, setting them up, then inviting them.

The owner adds a TA with Add Without Inviting: they're on the team list as "Not invited yet". On their page
the owner gives them a tutorial section and office hours, and their DDAH lists them. Send All Invites gives
the link (no email here); the TA signs in from it, and what was set up is theirs (team.json, groups.json by
their account's id). Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_team_waiting.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, PASSWORD, block_cdns

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BOOK = open(os.path.join(ROOT, "sample-data/demo-courses-private/csc258/f26/grades.json"), encoding="utf-8").read()
PAGE = open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/info.html"), encoding="utf-8").read()
GROUPS = {"format": "lectern-groups/1", "groups": [{"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [],
          "items": [{"id": "x1", "day": 2, "start": "10:00", "end": "11:00", "where": "BA 1200"}]}]}


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        owner = srv.account()
        ta = srv.account(email="ta@utoronto.ca", name="Tara Assistant", handle="tara", admin=False)
        srv.user = owner
        srv.put("priv", {"csc258/f26/grades.json": BOOK, "csc258/f26/groups.json": json.dumps(GROUPS)})
        srv.put("pub", {"csc258/f26/info.html": PAGE})
        b = p.chromium.launch()

        def browser(name):
            ctx = b.new_context(viewport={"width": 1360, "height": 900})
            block_cdns(ctx)
            pg = ctx.new_page()
            pg.on("pageerror", lambda e: errors.append(f"{name} pageerror: {e}"))
            return pg

        # 1. Add Without Inviting: on the list, not invited yet.
        own = browser("owner")
        srv.sign_in(own, hash="#/csc258/f26")
        own.wait_for_selector("#lt-team-new")
        own.click("#lt-team-new"); own.wait_for_selector("#tm-new-email")
        own.fill("#tm-new-email", "ta@utoronto.ca"); own.fill("#tm-new-name", "Tara A.")
        own.screenshot(path=f"{OUT}/w01-add-dialog.png")
        own.click(".lt-modal [data-hold]")
        expect(own.locator("#lt-team")).to_contain_text("Not invited yet")
        expect(own.locator("#lt-team-sendall")).to_contain_text("Send All Invites (1)")
        own.screenshot(path=f"{OUT}/w02-team-waiting.png", full_page=True)
        from server import db
        assert db.one("SELECT sent FROM team_invites WHERE email = 'ta@utoronto.ca'")["sent"] == 0
        pid = db.one("SELECT pid FROM team_invites WHERE email = 'ta@utoronto.ca'")["pid"]

        # 2. Their page: a section and office hours, before they've joined.
        own.click(f"#lt-team [data-person='{pid}']"); own.wait_for_selector("#tm-send")
        expect(own.locator(".tm-page")).to_contain_text("Not invited yet")
        own.click("#tm-runs"); own.click(".tm-run-menu [data-run='t1']")
        expect(own.locator("#tm-runs-box")).to_contain_text("TUT0101")
        own.click("[data-add='office']"); own.wait_for_timeout(800)
        own.screenshot(path=f"{OUT}/w03-their-page.png", full_page=True)
        own.wait_for_function("() => !document.querySelector('#tm-status') || document.querySelector('#tm-status').textContent === ''")
        own.wait_for_timeout(800)
        assert json.loads(srv.text("priv", "csc258/f26/groups.json"))["groups"][0]["people"] == [pid]
        assert pid in json.loads(srv.text("priv", "csc258/f26/team.json"))["people"]

        # 3. DDAHs list them too.
        own.goto(srv.base + "#/csc258/f26/ddahs"); own.wait_for_selector(".dd-row")
        expect(own.locator(".dd-row")).to_contain_text("Tara A.")
        expect(own.locator(".dd-row")).to_contain_text("Not joined yet")
        own.screenshot(path=f"{OUT}/w04-ddahs.png", full_page=True)

        # 4. Send All Invites: no email on this server, so the link is shown.
        own.goto(srv.base + "#/csc258/f26"); own.wait_for_selector("#lt-team-sendall")
        own.click("#lt-team-sendall"); own.click(".lt-modal [data-yes]")
        own.wait_for_selector("#lt-team-msg .lt-linkbox input")
        link = own.input_value("#lt-team-msg .lt-linkbox input")
        expect(own.locator("#lt-team")).to_contain_text("waiting for them to accept")
        assert not own.query_selector("#lt-team-sendall")
        own.screenshot(path=f"{OUT}/w05-sent.png", full_page=True)

        # 5. The TA accepts: what was set up is theirs.
        tp = browser("ta")
        tp.goto(link); tp.wait_for_selector("#jn-in"); tp.click("#jn-in"); tp.wait_for_selector("#sp-pw", state="visible")
        tp.fill("#sp-pw", PASSWORD); tp.click("#sp-go")
        tp.wait_for_selector("#lt-team .lt-orow"); tp.wait_for_timeout(500)
        uid = str(ta["id"])
        assert json.loads(srv.text("priv", "csc258/f26/groups.json"))["groups"][0]["people"] == [uid]
        assert list(json.loads(srv.text("priv", "csc258/f26/team.json"))["people"]) == [uid]
        own.reload(); own.wait_for_selector("#lt-team .lt-orow")
        expect(own.locator("#lt-team")).not_to_contain_text("Not invited yet")
        expect(own.locator("#lt-team")).to_contain_text("Tara Assistant")
        own.screenshot(path=f"{OUT}/w06-joined.png", full_page=True)
        b.close()
    assert not errors, errors
    print("flow_team_waiting: OK")


if __name__ == "__main__":
    main()
