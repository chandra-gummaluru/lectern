"""Students card: Select, then do one thing to many students (sections, drop, re-enrol, delete, undo).

Twelve students (only eight show at first), sections LEC0101, LEC0102 and TUT0101; one student has marks.
1. Select: a tick box on each row; the count row is the bar of actions (off until someone is ticked).
   Tick one, shift-click another: everything between is ticked. Clicking a row ticks it (doesn't open it).
2. Find "ahmed", then the bar's box: the ones found are ticked, even past the first eight.
3. Sections: the selected get TUT0101 and keep their lectures; then None for tutorials takes it off.
4. Drop two, then Re-enrol one of them.
5. Select all 12, Delete: the question says all, and that marks go too. Undo puts them back, marks too.
   Delete again: the list is empty, the gradebook has no students or marks, and Select is gone.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_students_bulk.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = json.loads(open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8").read())
NAMES = [("Nadia", "Adeyemi"), ("Felix", "Ahmed"), ("Sara", "Ahmed"), ("Daniel", "Bauer"), ("Mei", "Chen"), ("Omar", "Diallo"),
         ("Lena", "Fischer"), ("Ravi", "Gupta"), ("Ana", "Li"), ("Tom", "Novak"), ("Ines", "Ortiz"), ("Kai", "Sato")]
STUDENTS = [{"num": str(1001 + i), "first": f, "last": l, "name": f"{l}, {f}", "f": {"email": f"{f.lower()}.{l.lower()}@mail.utoronto.ca"},
             "groups": ["L1" if i % 2 == 0 else "L2"]} for i, (f, l) in enumerate(NAMES)]
BOOK = {"format": "grade-builder/1", "fields": {"idLabel": "Student Number", "emailDomain": "mail.utoronto.ca", "custom": [{"id": "email", "label": "Email"}]},
        "evals": [{"id": "q1", "name": "Quiz 1", "type": "quiz", "weight": 10, "outOf": 10}], "groups": [], "students": STUDENTS,
        "marks": {"1001": {"q1": 8}}, "overrides": {}, "finals": {}}
GROUPS = {"format": "lectern-groups/1", "groups": [
    {"id": "L1", "name": "LEC0101", "kind": "lecture", "people": [], "items": []},
    {"id": "L2", "name": "LEC0102", "kind": "lecture", "people": [], "items": []},
    {"id": "T1", "name": "TUT0101", "kind": "tutorial", "people": [], "items": []}]}
S = "#lt-students "


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account()
        srv.put("pub", {"csc258/f26/course.json": json.dumps(DATA)})
        srv.put("priv", {"csc258/f26/grades.json": json.dumps(BOOK), "csc258/f26/groups.json": json.dumps(GROUPS)})
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        me = ctx.new_page()
        me.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        book = lambda: json.loads(srv.text("priv", "csc258/f26/grades.json"))
        by = lambda: {s["num"]: s for s in book()["students"]}
        row = lambda num: me.locator(S + f'.lt-orow[data-num="{num}"]')
        count = me.locator(S + "#st-selcount")
        srv.sign_in(me, hash="#/csc258/f26")
        me.wait_for_selector(S + "#st-pick")

        # 1. Select
        me.click(S + "#st-pick"); me.wait_for_selector(S + ".lt-st-bar")
        expect(count).to_have_text("Select all 12")
        for k in ("drop", "enrol", "delete", "sections"):   # (Send the Link only shows with email set up)
            expect(me.locator(S + f'[data-bulk="{k}"]')).to_be_disabled()
        row("1001").locator("[data-st-pick]").click()
        row("1004").locator("[data-st-pick]").click(modifiers=["Shift"])
        expect(count).to_have_text("4 selected")
        row("1005").locator("[data-st-open]").click()           # a row's name ticks it, and doesn't open the gradebook
        expect(count).to_have_text("5 selected")
        assert "#/csc258/f26" in me.url and "grades" not in me.url, me.url
        expect(me.locator(S + '[data-bulk="drop"]')).to_be_enabled()
        expect(me.locator(S + '[data-bulk="enrol"]')).to_be_disabled()   # none of them is dropped
        me.screenshot(path=f"{OUT}/216-students-select.png")
        print("1 selecting: shift-click and the row's name tick")

        # 2. Find, then tick everyone found
        row("1001").locator("[data-st-pick]").click(modifiers=["Shift"])   # untick 1001..1005 (from 1005, the last one clicked)
        expect(count).to_have_text("Select all 12")
        me.fill(S + "#st-find", "ahmed")
        expect(count).to_have_text("Select the 2 found")
        me.click(S + "#st-pickall")
        expect(count).to_have_text("2 selected")
        me.fill(S + "#st-find", "")
        expect(count).to_have_text("2 selected")
        print("2 found and ticked: 1002, 1003")

        # 3. Sections
        me.click(S + '[data-bulk="sections"]'); me.wait_for_selector('.lt-modal [data-bs="tutorial"]')
        me.select_option('.lt-modal [data-bs="tutorial"]', "T1"); me.click(".lt-modal [data-ok]")
        me.wait_for_timeout(800)
        st = by()
        assert sorted(st["1002"]["groups"]) == ["L2", "T1"] and sorted(st["1003"]["groups"]) == ["L1", "T1"], (st["1002"], st["1003"])
        assert st["1004"]["groups"] == ["L2"]
        expect(count).to_have_text("2 selected")   # still selecting, the same ones
        me.click(S + '[data-bulk="sections"]'); me.wait_for_selector('.lt-modal [data-bs="tutorial"]')
        me.select_option('.lt-modal [data-bs="tutorial"]', "none"); me.click(".lt-modal [data-ok]")
        me.wait_for_timeout(800)
        st = by(); assert st["1002"]["groups"] == ["L2"] and st["1003"]["groups"] == ["L1"], (st["1002"], st["1003"])
        print("3 sections: TUT0101 given, then taken off; lectures kept")

        # 4. Drop two, re-enrol one
        me.click(S + '[data-bulk="drop"]'); me.wait_for_timeout(800)
        st = by(); assert st["1002"].get("dropped") and st["1003"].get("dropped"), st
        expect(me.locator(S + '[data-bulk="enrol"]')).to_be_enabled()
        expect(me.locator(S + '[data-bulk="drop"]')).to_be_disabled()
        me.fill(S + "#st-find", "felix")                          # dropped ones sort last, past the first eight
        row("1002").locator("[data-st-pick]").click()            # untick Felix: only Sara is re-enrolled
        expect(count).to_have_text("1 selected (1 not shown)")
        me.fill(S + "#st-find", "")
        me.click(S + '[data-bulk="enrol"]'); me.wait_for_timeout(800)
        st = by(); assert st["1002"].get("dropped") and not st["1003"].get("dropped"), (st["1002"], st["1003"])
        print("4 dropped 1002 and 1003, re-enrolled 1003")

        # 5. Delete everyone; Undo; delete again
        me.click(S + "#st-pickall")
        expect(count).to_have_text("12 selected")
        me.click(S + '[data-bulk="delete"]'); me.wait_for_selector(".lt-modal [data-yes]")
        expect(me.locator(".lt-modal h2")).to_have_text("Delete all 12 students?")
        expect(me.locator(".lt-modal")).to_contain_text("the marks of the 1 with marks")
        me.screenshot(path=f"{OUT}/217-students-delete-all.png")
        me.click(".lt-modal [data-yes]"); me.wait_for_timeout(900)
        B = book(); assert B["students"] == [] and "1001" not in B["marks"], B
        expect(me.locator(S + ".lt-orow[data-num]")).to_have_count(0)
        expect(me.locator(S + "#st-pick")).to_have_count(0)
        expect(me.locator(".lt-toast.has-act")).to_contain_text("Deleted 12 students, with their marks")
        me.screenshot(path=f"{OUT}/218-students-deleted-undo.png")
        me.click(".lt-toast.has-act .lt-toast-act"); me.wait_for_timeout(900)
        B = book(); assert len(B["students"]) == 12 and B["marks"]["1001"] == {"q1": 8}, B
        assert by()["1002"].get("dropped") and sorted(by()["1002"]["groups"]) == ["L2"]
        expect(me.locator(S + ".lt-orow[data-num]")).to_have_count(12)   # all back
        print("5a deleted all 12, Undo put them back with 1001's mark")
        me.click(S + "#st-pick"); me.click(S + "#st-pickall"); me.click(S + '[data-bulk="delete"]')
        me.click(".lt-modal [data-yes]"); me.wait_for_timeout(900)
        B = book(); assert B["students"] == [] and B["marks"] == {}, B
        expect(me.locator(S + ".kit-empty")).to_be_visible()
        expect(me.locator("#lt-groups .lt-sec-row", has_text="LEC0101")).to_contain_text("0 students")   # the Sections card's counts follow
        print("5b deleted all again: none left")
        b.close()
    if errors:
        print("\n".join(errors)); sys.exit(1)
    print("flow_students_bulk: OK")


if __name__ == "__main__":
    main()
