"""The offering's calendar (static/js/calendar.js): a week of the sections' meetings, changed for one week in
Lectern and shown so on the course page.

1. The offering's page: the Calendar under the cards, this week's meetings from the sections.
2. A meeting: its panel, the calendar box's right side. Move it, with the announcement ticked; the calendar shows it as
   you go (the old time dashed); saved, Changes This Week lists it, Announced, and it's in announcements.json.
3. Cancel it (not announced), then Put It Back.
4. Add an Event: a one-off.
5. The course page (a visitor): Latest's This Week lists the changes, and the week's calendar shows them.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_calendar.py
"""
import json
import re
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
        cal.locator("button.cw-b").first.click(); me.wait_for_selector("#lt-cal .cw-side")
        expect(me.locator("#cw-go")).to_be_disabled(); assert not me.query_selector("#cw-ann")   # nothing picked yet
        me.click("[data-pick=move]")
        me.fill("#cw-s", "15:00"); me.fill("#cw-e", "16:00"); me.dispatch_event("#cw-e", "change")
        expect(cal.locator(".cw-calpane .cw-b.ghost")).to_have_count(1)   # the calendar shows it before it's saved
        expect(me.locator("#cw-ann")).to_be_checked(); expect(me.locator("#cw-go")).to_have_text("Move and Announce")
        me.screenshot(path=f"{OUT}/400-calendar-move.png")
        me.click("#cw-go"); me.wait_for_selector("#lt-cal .cw-side", state="detached")
        expect(cal.locator(".cw-b.ghost")).to_have_count(1); expect(cal.locator(".cw-b.moved")).to_have_count(1)
        expect(cal.locator(".cw-changes")).to_contain_text("moved from"); expect(cal.locator(".cw-changes .cw-pill")).to_have_text("Announced")
        c = json.loads(srv.text("priv", f"{off}/calendar.json"))
        assert len(c["changes"]) == 1 and c["changes"][0]["kind"] == "move" and c["changes"][0]["to"]["start"] == "15:00" and c["changes"][0]["announced"], c
        A = json.loads(srv.text("priv", f"{off}/announcements.json"))["items"]
        assert len(A) == anns0 + 1 and re.match(r"^Changed – LEC0101: Mon, \w+ \d+ / 15:00 / MP 102$", A[-1]["title"]) and A[-1]["groups"] == ["l1"], A[-1]
        print("2 moved this week, and announced")

        # 3. Cancel the tutorial (not announced), then put it back.
        cal.locator("button.cw-b:has-text('TUT0101')").click()
        me.click("[data-pick=cancel]")
        me.uncheck("#cw-ann"); expect(me.locator("#cw-go")).to_have_text("Cancel It")
        me.click("#cw-go"); me.wait_for_selector("#lt-cal .cw-side", state="detached")   # (saved: the panel closes)
        expect(cal.locator(".cw-b.cancel")).to_have_count(1)
        cal.locator("button.cw-b.cancel").click(); expect(me.locator(".cw-opt[data-opt=cancel]")).to_have_class(re.compile("on"))
        me.click("[data-back]")
        expect(cal.locator(".cw-b.cancel")).to_have_count(0)
        assert len(json.loads(srv.text("priv", f"{off}/calendar.json"))["changes"]) == 1
        assert len(json.loads(srv.text("priv", f"{off}/announcements.json"))["items"]) == anns0 + 1
        print("3 cancelled, and put back")

        # 4. A one-off.
        me.click("#lt-cal [data-cw-add]")
        me.fill("#cw-tt", "Test 2 review"); me.fill("#cw-s", "17:00"); me.fill("#cw-e", "18:30"); me.dispatch_event("#cw-e", "change")
        me.uncheck("#cw-ann"); expect(me.locator("#cw-go")).to_have_text("Add"); me.click("#cw-go")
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

        # 6. The course's first and last day: the course ends last Wednesday. Lectern opens at its last week, goes no
        #    further, and Thursday and Friday can't be picked; the course page says there are no classes this week.
        import datetime
        td = datetime.date.today(); mon = td - datetime.timedelta(days=td.weekday())
        endd = (mon - datetime.timedelta(days=5)).isoformat()
        me.goto(srv.base + f"#/{off}"); me.wait_for_selector("#lt-cal #cw-start")
        assert me.inner_text("#lt-cal #cw-start").strip() not in ("", "First day"), "the first day isn't the Activities' first week"
        c = json.loads(srv.text("priv", f"{off}/calendar.json")); c["end"] = endd
        srv.put("priv", {f"{off}/calendar.json": json.dumps(c)})
        me.reload(); me.wait_for_selector("#lt-cal #cw-end")
        expect(me.locator("#lt-cal [data-wk='7']")).to_be_disabled()
        assert not me.locator("#lt-cal [data-wk='0']").count(), "This Week shows, at the course's last week"
        me.click("#lt-cal [data-cw-add]"); me.wait_for_selector("#lt-cal .cw-side")
        expect(me.locator(f"#lt-cal [data-day='{(mon - datetime.timedelta(days=4)).isoformat()}']")).to_be_disabled()
        expect(me.locator(f"#lt-cal [data-day='{endd}']")).to_be_enabled()
        cal.locator(".cw-term").screenshot(path=f"{OUT}/404-calendar-course-dates.png")
        vp.set_viewport_size({"width": 1360, "height": 1000}); vp.reload(); vp.wait_for_selector("#kh-cal .cw-none")
        expect(vp.locator("#kh-cal")).to_contain_text("No classes this week. The course runs from")
        print("6 nothing after the course's last day")

        b.close()
    print("no page errors" if not errors else errors)
    assert not errors


if __name__ == "__main__":
    main()
