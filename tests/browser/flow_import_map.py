"""Students → Import a Class List: map a CSV's columns, its names and its sections onto Lectern's.

A Quercus-style list (tabs; Student Name, Student ID, Student SIS ID, Email, Section Name), with each
student on one row per section. The course already has LEC0101 and TUT0101.
1. Guessed: the student number is the SIS ID (not Quercus's own Student ID); names are one column; the
   Section Name column is both the lecture and the tutorial column. Each value is matched to a section:
   LEC0101 and TUT0101 to the course's, "CSC258H5 F LEC0201" and TUT0102 to new ones, and the other
   kind's codes left out.
2. "CSC258H5 F LEC0201" is changed to LEC0101 by hand; names switch to two columns and back.
3. Import: one student per number, with both their sections, and TUT0102 added to the course's sections.
Asserts as it goes; screenshots in shots/.

Run:  python tests/browser/flow_import_map.py
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DATA = json.loads(open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8").read())
BOOK = {"format": "grade-builder/1", "fields": {"idLabel": "Student Number", "emailDomain": "mail.utoronto.ca",
        "custom": [{"id": "email", "label": "Email"}]}, "evals": [], "groups": [], "students": [], "marks": {}}
GROUPS = {"format": "lectern-groups/1", "groups": [
    {"id": "L1", "name": "LEC0101", "kind": "lecture", "people": [], "items": []},
    {"id": "T1", "name": "TUT0101", "kind": "tutorial", "people": [], "items": []}]}
TSV = "\n".join("\t".join(r) for r in [
    ["Student Name", "Student ID", "Student SIS ID", "Email", "Section Name"],
    ["Adeyemi, Nadia", "403078", "1008991410", "nadia.adeyemi@mail.utoronto.ca", "LEC0101"],
    ["Adeyemi, Nadia", "403078", "1008991410", "nadia.adeyemi@mail.utoronto.ca", "TUT0101"],
    ["Felix Ahmed", "256692", "1008830909", "Felix.Ahmed@mail.utoronto.ca", "CSC258H5 F LEC0201"],
    ["Felix Ahmed", "256692", "1008830909", "Felix.Ahmed@mail.utoronto.ca", "TUT0102"],
    ["Bauer, Daniel", "122695", "1010589131", "daniel.bauer@mail.utoronto.ca", "LEC0101"],
]) + "\n"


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
        srv.sign_in(me, hash="#/csc258/f26")
        me.wait_for_selector("#st-import")

        # 1. What's guessed
        me.click("#st-import"); me.wait_for_selector(".lt-st-drop")
        me.set_input_files(".lt-st-drop input", files=[{"name": "classlist.txt", "mimeType": "text/plain", "buffer": TSV.encode()}])
        me.wait_for_selector("#im-sum")
        M = ".lt-modal "
        assert me.locator(M + "#im-f0 option:checked").inner_text().startswith("Student SIS ID"), me.locator(M + "#im-f0 option:checked").inner_text()
        assert me.locator(M + "#im-f1 option:checked").inner_text().startswith("Email")
        expect(me.locator(M + '[data-nm="one"]')).to_have_attribute("aria-pressed", "true")
        assert me.locator(M + "#im-n-one option:checked").inner_text().startswith("Student Name")
        for k in ("lecture", "tutorial"):
            assert me.locator(M + f"#im-s-{k} option:checked").inner_text().startswith("Section Name"), k
        assert me.locator(M + "#im-s-lab option:checked").inner_text() == "(none)"
        val = lambda k, v: me.locator(M + f'select[data-sk="{k}"][data-sv="{v}"]')
        assert val("lecture", "LEC0101").input_value() == "g:L1"
        assert val("lecture", "CSC258H5 F LEC0201").input_value() == "new:LEC0201"
        assert val("lecture", "TUT0101").input_value() == "skip"
        assert val("tutorial", "TUT0101").input_value() == "g:T1"
        assert val("tutorial", "TUT0102").input_value() == "new:TUT0102"
        assert val("tutorial", "LEC0101").input_value() == "skip"
        expect(me.locator(M + "#im-sum")).to_contain_text("3 new students")
        expect(me.locator(M + "#im-sum")).to_contain_text("Adds 2 sections")
        me.screenshot(path=f"{OUT}/215-import-map.png", full_page=True)
        me.locator(M).screenshot(path=f"{OUT}/215b-import-map-modal.png")
        print("1 guessed: SIS ID, one name column, Section Name for lectures and tutorials")

        # 2. Change a value by hand; names to two columns and back
        val("lecture", "CSC258H5 F LEC0201").select_option("g:L1")
        expect(me.locator(M + "#im-sum")).to_contain_text("Adds 1 section")
        me.click(M + '[data-nm="two"]'); me.wait_for_selector(M + "#im-n-first")
        me.click(M + '[data-nm="one"]'); me.wait_for_selector(M + "#im-n-one")
        print("2 mapped by hand")

        # 3. Import
        me.click(M + "[data-ok]"); me.wait_for_timeout(1200)
        st = {s["num"]: s for s in json.loads(srv.text("priv", "csc258/f26/grades.json"))["students"]}
        G = json.loads(srv.text("priv", "csc258/f26/groups.json"))["groups"]
        tut2 = next(g for g in G if g["name"] == "TUT0102")
        assert tut2["kind"] == "tutorial" and not any(g["name"] == "LEC0201" for g in G), G
        assert sorted(st) == ["1008830909", "1008991410", "1010589131"], sorted(st)
        assert (st["1008991410"]["first"], st["1008991410"]["last"]) == ("Nadia", "Adeyemi")
        assert (st["1008830909"]["first"], st["1008830909"]["last"]) == ("Felix", "Ahmed")
        assert st["1008830909"]["f"]["email"] == "felix.ahmed@mail.utoronto.ca"
        assert sorted(st["1008991410"]["groups"]) == ["L1", "T1"], st["1008991410"]
        assert sorted(st["1008830909"]["groups"]) == sorted(["L1", tut2["id"]]), st["1008830909"]
        assert st["1010589131"]["groups"] == ["L1"], st["1010589131"]
        print("3 imported:", {n: s["groups"] for n, s in st.items()})
        b.close()
    if errors:
        print("\n".join(errors)); sys.exit(1)
    print("flow_import_map: OK")


if __name__ == "__main__":
    main()
