"""The offering's calendar (static/js/calendar.js): a week of the sections' meetings, changed for one week in
Lectern and shown so on the course page.

1. The offering's page: the Calendar under the cards, this week's meetings from the sections.
2. A meeting's panel: This week Moved, with an announcement; the old time is a dashed ghost, the new one yellow,
   and Changes This Week lists it, Announced. The announcement is in announcements.json.
3. Cancelled this week (no announcement), then As Usual again.
4. Add an Event: a one-off, This week only.
5. The course page (a visitor): Latest's This Week lists the changes, and the week's calendar shows them.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_calendar.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

GROUPS = {"format": "lectern-groups/1", "groups": [
    {"id": "l1", "name": "LEC0101", "kind": "lecture", "people": [], "items": [{"id": "a", "day": 1, "start": "11:00", "end": "12:00", "where": "MP 102"}, {"id": "b", "day": 3, "start": "11:00", "end": "12:00", "where": "MP 102"}]},
    {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [], "items": [{"id": "c", "day": 2, "start": "14:00", "end": "15:00", "where": "BA 1200"}]}]}


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import transfer
        transfer.DEMO_SCANS = False
        srv.account()
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        me = ctx.new_page(); me.on("pageerror", lambda e: errors.append(str(e)))
        srv.sign_in(me)
        d = me.evaluate("() => fetch('/api/offerings/demo', {method: 'POST', headers: {'X-Lectern': '1'}}).then(r => r.json())")
        off = f"demo101/{d['term']}"
        srv.put("priv", {f"{off}/groups.json": json.dumps(GROUPS)})
        anns0 = len(json.loads(srv.text("priv", f"{off}/announcements.json"))["items"])

        # 1. The calendar, under the cards.
        me.goto(srv.base + f"#/{off}"); me.wait_for_selector("#lt-cal .cw-b")
        cal = me.locator("#lt-cal")
        expect(cal.locator("button.cw-b")).to_have_count(3)
        print("1 the calendar: this week's meetings")

        # 2. Move Monday's lecture to 15:00, and announce it.
        cal.locator("button.cw-b").first.click()
        expect(me.locator("[data-st=usual]")).to_have_attribute("aria-pressed", "true"); assert me.locator("#cw-movef").is_hidden()
        me.click("[data-st=move]")
        me.fill("#cw-s", "15:00"); me.fill("#cw-e", "16:00"); me.dispatch_event("#cw-e", "change")
        expect(me.locator("#cw-at")).to_have_value("LEC0101 moves to Monday this week")
        me.screenshot(path=f"{OUT}/400-calendar-move.png")
        me.click("#cw-go")
        expect(cal.locator(".cw-b.ghost")).to_have_count(1); expect(cal.locator(".cw-b.moved")).to_have_count(1)
        expect(cal.locator(".cw-changes")).to_contain_text("moved from"); expect(cal.locator(".cw-changes .cw-pill")).to_have_text("Announced")
        c = json.loads(srv.text("priv", f"{off}/calendar.json"))
        assert len(c["changes"]) == 1 and c["changes"][0]["kind"] == "move" and c["changes"][0]["to"]["start"] == "15:00" and c["changes"][0]["announced"], c
        A = json.loads(srv.text("priv", f"{off}/announcements.json"))["items"]
        assert len(A) == anns0 + 1 and A[-1]["title"] == "LEC0101 moves to Monday this week" and A[-1]["groups"] == ["l1"], A[-1]
        print("2 moved this week, and announced")

        # 3. Cancel the tutorial (not announced), then put it back.
        cal.locator("button.cw-b:has-text('TUT0101')").click()
        me.click("[data-st=cancel]")
        me.uncheck("#cw-ann"); expect(me.locator("#cw-go")).to_have_text("Save")
        me.click("#cw-go")
        expect(cal.locator(".cw-b.cancel")).to_have_count(1)
        cal.locator("button.cw-b.cancel").click(); expect(me.locator("[data-st=cancel]")).to_have_attribute("aria-pressed", "true")
        me.click("[data-st=usual]"); me.click("#cw-go")
        expect(cal.locator(".cw-b.cancel")).to_have_count(0)
        assert len(json.loads(srv.text("priv", f"{off}/calendar.json"))["changes"]) == 1
        assert len(json.loads(srv.text("priv", f"{off}/announcements.json"))["items"]) == anns0 + 1
        print("3 cancelled, and put back")

        # 4. A one-off.
        me.click("#lt-cal [data-cw-add]")
        me.fill("#cw-tt", "Test 2 review"); me.fill("#cw-s", "17:00"); me.fill("#cw-e", "18:30")
        me.uncheck("#cw-ann"); me.click("#cw-go")
        expect(cal.locator(".cw-b.new")).to_contain_text("Test 2 review")
        me.wait_for_timeout(300); cal.screenshot(path=f"{OUT}/401-calendar.png")
        print("4 an event added")

        # 5. The course page, as a visitor.
        v = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(v); vp = v.new_page(); vp.on("pageerror", lambda e: errors.append("visitor: " + str(e)))
        vp.goto(srv.base + f"c/chandra/{off}/"); vp.wait_for_selector(".kh-hi")
        if vp.locator(".kh-wh").count():   # (the term's dates: this week is in it)
            expect(vp.locator(".kh-latest")).to_contain_text("Moved this week")
            expect(vp.locator(".kh-latest")).to_contain_text("Test 2 review")
        vp.wait_for_selector("#kh-cal .cw-b")
        expect(vp.locator("#kh-cal .cw-b.ghost")).to_have_count(1); expect(vp.locator("#kh-cal .cw-b.new")).to_have_count(1)
        assert not vp.locator("#kh-cal .cw-b.mine").count(), "a visitor's calendar has someone's sections in yellow"
        vp.screenshot(path=f"{OUT}/402-calendar-course-page.png", full_page=True)
        vp.set_viewport_size({"width": 390, "height": 800}); vp.wait_for_timeout(300)
        assert vp.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "the course page scrolls sideways on a phone"
        vp.screenshot(path=f"{OUT}/403-calendar-phone.png", full_page=True)
        print("5 the course page shows the changes (and fits a phone)")

        b.close()
    print("no page errors" if not errors else errors)
    assert not errors


if __name__ == "__main__":
    main()
