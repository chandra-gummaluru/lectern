"""Add to My Calendar: the calendar link in Lectern (the teaching team) and on the course page (a student).

1. Lectern → the offering → Calendar → Add to My Calendar (beside Add an Event): a dialog with what's in the link, the link to copy,
   Add to Google Calendar and Open in Calendar App. Whole Course and unticking Events save at once; the
   link (fetched as a calendar app would) has every section then, and no events.
2. Make a New Link: asked first; the old link stops (404), the new one works.
3. A student signs in on the course page: under Course Calendar, Add to My Calendar opens their own link, with
   no Just Mine / Whole Course; it has their tutorial, not the other one.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_calfeed.py
"""
import json
import os
import re
import sys
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = json.loads(open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8").read())
DATA["page"]["tabs"] = {"lectures": "signed-in"}
CAL = {"format": "lectern-calendar/1", "start": "2026-09-08", "end": "2026-12-07", "changes": [],
       "events": [{"id": "rv", "kind": "other", "title": "Review session", "date": "2026-11-20", "start": "15:00", "end": "17:00"}]}
BOOK = {"format": "grade-builder/1", "fields": {"idLabel": "Student Number", "emailDomain": "mail.utoronto.ca", "custom": [{"id": "email", "label": "Email"}]},
        "evals": [{"id": "mt", "name": "Midterm", "type": "test", "date": "2026-10-28", "time": "18:10"}],
        "students": [{"num": "1001", "first": "Maya", "last": "Castillo", "name": "Castillo, Maya", "f": {"email": "maya.castillo@mail.utoronto.ca"}, "groups": ["l1", "t1"]}],
        "marks": {}}


def groups(owner):
    return {"format": "lectern-groups/1", "groups": [
        {"id": "l1", "name": "LEC0101", "kind": "lecture", "people": [str(owner)], "items": [{"id": "m", "day": 1, "start": "10:00", "end": "11:00", "where": "MP 102"}]},
        {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [], "items": [{"id": "x", "day": 2, "start": "14:00", "end": "15:00"}]},
        {"id": "t2", "name": "TUT0102", "kind": "tutorial", "people": [], "items": [{"id": "y", "day": 4, "start": "09:00", "end": "10:00"}]}]}


def get(url):
    try:
        with urllib.request.urlopen(url) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, ""


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import mailer
        u = srv.account()
        srv.put("pub", {"csc258/f26/course.json": json.dumps(DATA)})
        srv.put("priv", {"csc258/f26/grades.json": json.dumps(BOOK), "csc258/f26/groups.json": json.dumps(groups(u["id"])), "csc258/f26/calendar.json": json.dumps(CAL)})
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        me = ctx.new_page()
        me.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(me, hash="#/csc258/f26")

        # 1. The dialog
        me.wait_for_selector("#lt-cal [data-cw-sub]")
        me.click("#lt-cal [data-cw-sub]"); me.wait_for_selector(".lt-modal .cs-link input")
        link = me.locator(".lt-modal .cs-link input").input_value()
        assert re.search(r"/cal/[\w-]{20,}\.ics$", link), link
        assert me.locator(".lt-modal [data-google]").get_attribute("href").startswith("https://calendar.google.com/calendar/r?cid=webcal")
        assert me.locator(".lt-modal [data-webcal]").get_attribute("href").startswith("webcal://")
        expect(me.locator('.lt-modal [data-sc="mine"]')).to_have_attribute("aria-pressed", "true")
        expect(me.locator(".lt-modal .cs-foot")).to_contain_text("No calendar app has checked it yet")
        code, text = get(link)
        assert code == 200 and "LEC0101" in text and "TUT0101" not in text and "Review session" in text, text[:400]
        me.click('.lt-modal [data-sc="all"]'); expect(me.locator(".lt-modal .cs-note")).to_have_text("Saved")
        me.uncheck('.lt-modal [data-k="events"]'); expect(me.locator(".lt-modal .cs-note")).to_have_text("Saved")
        expect(me.locator('.lt-modal [data-sc="all"]')).to_have_attribute("aria-pressed", "true")
        assert me.locator(".lt-modal .cs-link input").input_value() == link   # the same link
        code, text = get(link)
        assert code == 200 and "TUT0101" in text and "TUT0102" in text and "Review session" not in text, text[:400]
        me.locator(".lt-modal").screenshot(path=f"{OUT}/220-calendar-link.png")
        print("1 the dialog: Whole Course, no Events; the link follows")

        # 2. A new link
        me.click(".lt-modal [data-reset]"); me.wait_for_selector(".lt-modal [data-yes]")
        me.click(".lt-modal [data-yes]")
        expect(me.locator(".lt-modal .cs-link input")).not_to_have_value(link)
        new = me.locator(".lt-modal .cs-link input").input_value()
        assert get(link)[0] == 404 and get(new)[0] == 200
        me.click(".lt-modal [data-no]")
        expect(me.locator(".lt-modal")).to_have_count(0)
        print("2 a new link: the old one stopped")

        # 3. A student, on the course page
        stu = b.new_context(viewport={"width": 1200, "height": 900}).new_page()
        stu.on("pageerror", lambda e: errors.append(f"student pageerror: {e}"))
        stu.goto(srv.base + "c/chandra/csc258/f26/sign-in"); stu.wait_for_selector("#si-e")
        stu.fill("#si-e", "maya.castillo@mail.utoronto.ca"); stu.click("#si-email button[type=submit]")
        stu.wait_for_selector("#si-c")
        code = re.search(r"\b(\d{8})\b", [m for m in mailer.sent if m["to"] == "maya.castillo@mail.utoronto.ca" and "code" in m["subject"]][-1]["body"]).group(1)
        stu.fill("#si-c", code); stu.click("#si-code button[type=submit]")
        stu.wait_for_selector("[data-calsub]")
        stu.click("[data-calsub]"); stu.wait_for_selector("#kh-calsub .cs-link input")
        assert stu.locator("#kh-calsub [data-sc]").count() == 0
        slink = stu.locator("#kh-calsub .cs-link input").input_value()
        assert slink != new and slink.endswith(".ics")
        code, text = get(slink)
        assert code == 200 and "TUT0101" in text and "TUT0102" not in text and "Midterm" in text, text[:400]
        stu.locator(".kh-calsub").scroll_into_view_if_needed()
        stu.locator(".kh-calsub").screenshot(path=f"{OUT}/221-calendar-link-student.png")
        stu.click("[data-calsub]"); expect(stu.locator("#kh-calsub")).to_be_hidden()
        print("3 a student's own link, from the course page")
        b.close()
    if errors:
        print("\n".join(errors)); sys.exit(1)
    print("flow_calfeed: OK")


if __name__ == "__main__":
    main()
