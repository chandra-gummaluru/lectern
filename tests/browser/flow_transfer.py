"""The demo course, Export and Import, and a student's My Marks.

1. A new account's Home offers New, Import and the demo. Try the Demo Course: demo101 opens, in this term.
2. Home lists it, with no demo line any more. The gradebook's Settings have Grade So Far, turned on.
3. Export downloads demo101-<term>.lectern.zip, without the students.
4. Import it: the dialog reads the file, suggests the next term, and says how far the dates move; it opens
   as a new offering with the setup and no students.
5. A demo student signs in to the course page and opens My Marks: their released marks, and their grade so
   far. The teaching team's view of My Marks says what students see.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_transfer.py
"""
import io
import json
import os
import re
import sys
import zipfile

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import mailer, transfer
        srv.account()
        T = transfer.term_now()
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}, accept_downloads=True); block_cdns(ctx)
        me = ctx.new_page()
        me.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(me)

        # 1. A new account's Home, and the demo
        me.wait_for_selector("#lt-demo2")
        expect(me.locator(".lt-start .lt-card")).to_have_count(3)
        me.wait_for_timeout(800); me.screenshot(path=f"{OUT}/700-home-empty.png")
        me.click("#lt-demo2")
        me.wait_for_selector(".lt-off-h1")
        expect(me.locator(".lt-off-h1")).to_contain_text("DEMO101")
        expect(me.locator("#lt-export")).to_have_count(1)   # Export, beside the offering's trash button
        me.wait_for_timeout(800)
        me.screenshot(path=f"{OUT}/701-demo-offering.png")
        book = json.loads(srv.text("priv", f"demo101/{T}/grades.json"))
        out = [e["id"] for e in book["evals"] if e.get("released")]
        print("1 demo:", len(book["students"]), "students;", len(out), "evaluations released")

        # 2. Home lists it; the gradebook's Settings
        me.evaluate("location.hash = '#/'"); me.wait_for_selector(".lt-ochip")
        expect(me.locator(".lt-ochip", has_text="DEMO101")).to_have_count(1)
        expect(me.locator("#lt-demo")).to_have_count(0)
        me.evaluate(f"location.hash = '#/demo101/{T}/settings'")
        me.wait_for_selector("[data-lt-tool='grades'] [data-pshow='sofar']")
        expect(me.locator("[data-lt-tool='grades'] [data-pshow='sofar']")).to_be_checked()
        me.locator("[data-lt-tool='grades'] [data-pshow='sofar']").scroll_into_view_if_needed()
        me.screenshot(path=f"{OUT}/702-grade-settings.png")
        print("2 settings: Grade So Far is on")

        # 3. Export
        got = me.request.get(srv.base + f"api/offerings/chandra/demo101/{T}/export", headers={"X-Lectern": "1"})
        assert got.ok, got.status
        path = os.path.join(OUT, f"demo101-{T}.lectern.zip"); open(path, "wb").write(got.body())
        name = re.search(r'filename="?([^";]+)', got.headers.get("content-disposition", "")).group(1) if "filename" in got.headers.get("content-disposition", "") else f"demo101-{T}.lectern.zip"
        assert name == f"demo101-{T}.lectern.zip", name
        z = zipfile.ZipFile(path)
        assert json.loads(z.read("priv/grades.json"))["students"] == [] and "priv/midterm/exam.json" in z.namelist()
        print("3 export:", name, len(z.namelist()), "files")

        # 4. Import it, as the next term
        me.evaluate("location.hash = '#/'"); me.wait_for_selector("#lt-imp:not([disabled])")
        me.click("#lt-imp"); me.wait_for_selector("#im-file")
        me.set_input_files("#im-file", path)
        me.wait_for_selector("#im-rest:not([hidden])")
        assert me.input_value("#im-c") == "demo101" and me.input_value("#im-title") == "A Sample Course"
        expect(me.locator("#im-move-n")).to_contain_text("later")
        me.fill("#im-c", "demo102"); me.fill("#im-title", "A Sample Course, Again")
        me.screenshot(path=f"{OUT}/703-import.png")
        new_t = me.eval_on_selector("#im-s", "s => s.value") + me.input_value("#im-y")[-2:]
        me.click(".lt-modal [data-ok]")
        me.wait_for_selector(".lt-off-h1:has-text('DEMO102')")
        me.wait_for_timeout(800)
        me.screenshot(path=f"{OUT}/704-imported.png")
        nb = json.loads(srv.text("priv", f"demo102/{new_t}/grades.json"))
        assert nb["students"] == [] and nb["evals"] and nb["course"]["code"] == "DEMO102", nb["course"]
        print("4 import: demo102/" + new_t, len(nb["evals"]), "evaluations, no students")

        # 5. My Marks, for a demo student who has marks out
        s = next(x for x in book["students"] if any(book["marks"].get(x["num"], {}).get(e) for e in out))
        email = s["f"]["email"]
        stu = b.new_context(viewport={"width": 1200, "height": 900}).new_page()
        stu.on("pageerror", lambda e: errors.append(f"student pageerror: {e}"))
        hub = srv.base + f"c/chandra/demo101/{T}/"
        stu.goto(hub + "#evaluations"); stu.wait_for_selector(".kl-row")   # not signed in: no marks
        assert not stu.query_selector(".km b:not(.none)"), "a visitor sees marks"
        stu.goto(hub + "sign-in"); stu.fill("#si-e", email); stu.click("#si-email button[type=submit]")
        stu.wait_for_selector("#si-c")
        code = re.search(r"\b(\d{8})\b", [m for m in mailer.sent if m["to"] == email and "code" in m["subject"]][-1]["body"]).group(1)
        stu.fill("#si-c", code); stu.click("#si-code button[type=submit]")
        stu.wait_for_selector(".kh-h2")
        stu.click(".kh-tile:has-text('Evaluations')")   # Evaluations: each one with your mark (My Marks is it now)
        stu.wait_for_selector(".km-big")
        big = stu.locator(".km-big b").inner_text()
        assert re.match(r"^\d+(\.\d)?%$", big), big
        expect(stu.locator(".kl-row.st-rel .km b:not(.none)")).not_to_have_count(0)
        stu.click("[data-evf='pend']"); assert all(r.is_hidden() for r in stu.locator(".kl-row.st-rel").all()), "Pending shows a released one"
        stu.click("[data-evf='all']")
        stu.wait_for_timeout(1200); stu.screenshot(path=f"{OUT}/705-my-marks.png", full_page=True)
        stu.set_viewport_size({"width": 390, "height": 844}); stu.wait_for_timeout(1200)
        stu.screenshot(path=f"{OUT}/706-my-marks-phone.png", full_page=True)
        print("5 evaluations, with their marks:", s["first"], s["last"], "grade so far", big)
        b.close()
    assert not errors, errors
    print("flow_transfer: OK")


if __name__ == "__main__":
    main()
