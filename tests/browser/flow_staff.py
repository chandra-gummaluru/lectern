"""Staff: edit the calendar (no announcing) and start a discussion post; the team list; accommodation filters.

Run:  python tests/browser/flow_staff.py
"""
import json, os, sys, time
sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PAGE = open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8").read()
BOOK = open(os.path.join(ROOT, "sample-data/demo-courses-private/csc258/f26/grades.json"), encoding="utf-8").read()


def rq(i, ev, name, st):
    return {"id": f"r{i}", "type": "accommodation", "kind": "alternate", "status": st, "eval": ev, "evalName": name, "first": f"S{i}", "last": "Doe",
            "student": f"100{i}", "email": f"s{i}@mail.utoronto.ca", "submitted": f"2026-10-0{i} 10:00", "details": "Please."}


REQS = [rq(1, "mt", "Midterm", "pending"), rq(2, "mt", "Midterm", "approved"), rq(3, "fe", "Final", "rejected"), rq(4, "fe", "Final", "approved")]


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import db
        owner = srv.account()
        u = srv.account(email="staff@utoronto.ca", name="Sam Staff", handle="stf", admin=False)
        db.run("INSERT INTO members (owner_id, offering, user_id, role, added_by, added) VALUES (?, ?, ?, ?, ?, ?)", (owner["id"], "csc258/f26", u["id"], "staff", owner["id"], time.time()))
        srv.user = owner
        srv.put("pub", {"csc258/f26/course.json": PAGE})
        srv.put("priv", {"csc258/f26/grades.json": BOOK, "csc258/f26/accommodations.json": json.dumps({"requests": REQS}),
                         "csc258/f26/announcements.json": json.dumps({"format": "lectern-announcements/1", "items": [{"id": "w", "title": "Welcome", "date": "Sep 7, 2026, 09:00", "body": "Hi."}]})})
        b = p.chromium.launch()

        def page(email, hash):
            ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
            pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"{email}: {e}"))
            srv.sign_in(pg, email=email, hash=hash); return pg

        # 1. Staff: the calendar (an event, with no Announce it)
        sp = page("staff@utoronto.ca", "#/~chandra/csc258/f26")
        sp.wait_for_selector("[data-cw-add]")
        sp.click("[data-cw-add]"); sp.wait_for_selector("#cw-tt")
        assert sp.locator("#cw-ann").count() == 0, "staff shouldn't get Announce it"
        sp.fill("#cw-tt", "Review session"); sp.locator("[data-day]").first.click()
        sp.fill("#cw-s", "13:00"); sp.locator("#cw-s").press("Tab"); sp.wait_for_timeout(200)
        sp.click("#cw-go"); sp.wait_for_timeout(1500)
        cal = json.loads(srv.text("priv", "csc258/f26/calendar.json"))
        assert [e["title"] for e in cal.get("events", [])] == ["Review session"], cal
        print("1 staff: added an event (no Announce it)")
        # 2. Staff: a discussion post (posting and replying: tests/test_staff_role.py)
        sp.evaluate("location.hash = '#/~chandra/csc258/f26/announcements/w'"); sp.wait_for_selector("[data-new]")
        sp.click("[data-new]"); sp.wait_for_timeout(500)
        sp.screenshot(path=f"{OUT}/st02-new-post.png")
        print("2 staff: Add a Post opens")
        # 3. Owner: the team list (role pills before names; Send Invite as a button)
        op = page("chandra@utoronto.ca", "#/csc258/f26")
        op.evaluate("fetch('/api/teams/chandra/csc258/f26/add', {method:'POST', credentials:'same-origin', headers:{'X-Lectern':'1','Content-Type':'application/json'}, body: JSON.stringify({email:'yang@mail.utoronto.ca', role:'ta', name:'Yang Xu', send:false})}).then(r=>r.status)")
        op.reload(); op.wait_for_selector(".lt-team-list .lt-user")
        op.locator(".lt-team-list").scroll_into_view_if_needed(); op.wait_for_timeout(500)
        op.locator(".lt-team-list").screenshot(path=f"{OUT}/st03-team.png")
        assert op.locator(".lt-team-list [data-send].lt-btn svg").count() == 1
        print("3 team list: pills before names; Send Invite button")
        # 4. Accommodations: by evaluation and by decision
        op.evaluate("location.hash = '#/csc258/f26/accommodations'"); op.wait_for_selector("#acc-ev")
        def n(): return op.locator("#lt-acc [data-req]").count()
        op.click("[data-show='all']"); assert n() == 4, n()
        op.click("[data-show='approved']"); assert n() == 2, n()
        op.select_option("#acc-ev", "fe"); assert n() == 1, n()
        op.click("[data-show='rejected']"); assert n() == 1, n()
        op.select_option("#acc-ev", "mt"); assert n() == 0, n()
        op.click("[data-show='pending']"); assert n() == 1, n()
        op.select_option("#acc-ev", ""); op.click("[data-show='approved']"); op.wait_for_timeout(200)
        op.locator(".lt-rq-list").screenshot(path=f"{OUT}/st05-accom.png")
        print("4 accommodations: by evaluation and decision")
        b.close()
    print("\n".join(errors) or "no page errors")
    assert not errors


if __name__ == "__main__":
    main()
