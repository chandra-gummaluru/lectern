"""DDAHs, end to end against the real server: the owner opens DDAHs from the Teaching Team, sets the course's
details, opens a TA's, sets the position's hours, fills it in from Lectern (their tutorial and office hours, the
marking, the tests' sessions, the meetings and first-appointment training), changes a marking row and adds a
duty of their own, downloads the form and the TAPP spreadsheet; then the TA sees their own, read only.

    python tests/browser/flow_ddah.py
"""
import csv, io, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns


def sample(path):
    with open(os.path.join(ROOT, "sample-data", path), encoding="utf-8") as f:
        return f.read()


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import db
        owner = srv.account()
        ta = srv.account(email="belle@utoronto.ca", name="Belle Curve", handle="belle", admin=False)
        srv.user = owner
        db.run("INSERT INTO members (owner_id, offering, user_id, role, added) VALUES (?, ?, ?, ?, ?)", (owner["id"], "csc258/f26", ta["id"], "ta", time.time()))
        B = json.loads(sample("demo-courses-private/csc258/f26/grades.json"))
        groups = {"format": "lectern-groups/1", "groups": [
            {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [str(ta["id"])], "items": [{"id": "a", "day": 2, "start": "10:00", "end": "11:00", "where": "BA 2135"}]},
            {"id": "t2", "name": "TUT0102", "kind": "tutorial", "people": [], "items": [{"id": "b", "day": 4, "start": "10:00", "end": "11:00"}]}]}
        team = {"format": "lectern-team/1", "people": {str(ta["id"]): {"times": [{"id": "oh", "kind": "office", "day": 3, "start": "14:00", "end": "15:00"}]}}}
        srv.put("priv", {"csc258/f26/grades.json": json.dumps(B), "csc258/f26/groups.json": json.dumps(groups), "csc258/f26/team.json": json.dumps(team)})
        srv.put("pub", {"csc258/f26/course.json": sample("demo-courses/csc258/f26/course.json")})
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}, accept_downloads=True)
        block_cdns(ctx)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" and "favicon" not in m.text else None)
        shot = lambda pg, n: pg.screenshot(path=f"{OUT}/{n}.png", full_page=True)
        srv.sign_in(page, hash="#/csc258/f26")

        # 1. The Teaching Team's DDAHs button → the list: the course's details (a new file starts with what Lectern knows).
        page.wait_for_selector("#lt-team-ddah"); page.click("#lt-team-ddah")
        page.wait_for_selector(".dd-row")
        expect(page.locator("[data-c='position']")).to_have_value("CSC258")
        page.fill("[data-c='position']", "CSC258H1F"); page.fill("[data-c='department']", "Computer Science")
        page.wait_for_timeout(1200)
        expect(page.locator(".dd-row")).to_have_count(1)
        expect(page.locator(".dd-row .kit-pill")).to_have_text("Not started")
        shot(page, "500-ddahs-list")
        assert json.loads(srv.text("priv", "csc258/f26/ddah.json"))["course"]["position"] == "CSC258H1F"

        # 2. Belle's: the hours, a first appointment, then Fill In From Lectern.
        page.click(".dd-row"); page.wait_for_selector("#dd-fill")
        page.fill("[data-p='hours']", "60"); page.fill("[data-p='utorid']", "curvebel"); page.check("[data-p='first']")
        page.select_option("[data-p='tutorial']", "skills"); page.click("[data-seg='size'][data-v='small']")
        page.click("#dd-fill")
        page.wait_for_selector(".dd-list[data-cat='marking'] .dd-duty")
        txt = page.inner_text("#dd-cats")
        for want in ("TUT0101", "Office hours", "Initial DDAH meeting", "Mandatory TA training", "Logic design"):
            assert want in txt or page.locator(f"#dd-cats input[value*='{want}']").count(), want
        n_auto = page.locator(".dd-auto").count()
        assert n_auto >= 6, n_auto
        shot(page, "501-ddah-filled")

        # 3. A marking row changed by hand (no longer Lectern's), and a duty of our own.
        row = page.locator(".dd-list[data-cat='marking'] .dd-duty").first
        row.locator("[data-k='mins']").fill("12")
        expect(row.locator(".dd-auto")).to_have_count(0)
        page.click(".dd-list[data-cat='other'] [data-add='other']")
        page.locator(".dd-list[data-cat='other'] .dd-duty").last.locator("[data-k='text']").fill("Discussion board")
        page.locator(".dd-list[data-cat='other'] .dd-duty").last.locator("[data-k='hours']").fill("6")
        page.wait_for_timeout(1300)
        expect(page.locator("#dd-status")).to_have_text("", timeout=5000)
        d = json.loads(srv.text("priv", "csc258/f26/ddah.json"))["people"][str(ta["id"])]
        assert d["hours"] == 60 and d["first"] is True and d["utorid"] == "curvebel" and d["tutorial"] == "skills" and d["size"] == "small"
        mine = [x for x in d["duties"] if x["cat"] == "other"]
        assert mine and mine[-1]["text"] == "Discussion board" and mine[-1]["hours"] == 6 and "src" not in mine[-1]
        changed = [x for x in d["duties"] if x.get("from")]
        assert len(changed) == 1 and changed[0]["mins"] == 12
        # Filling in again keeps both (and doesn't add the changed one back).
        before = len(d["duties"])
        page.click("#dd-fill"); page.wait_for_timeout(1500)
        d2 = json.loads(srv.text("priv", "csc258/f26/ddah.json"))["people"][str(ta["id"])]
        assert len(d2["duties"]) == before, (len(d2["duties"]), before)
        # A Lectern duty taken off stays off.
        page.locator(".dd-list[data-cat='meeting'] [data-del]").last.click()
        page.click("#lt-modal-root button:has-text('Remove')"); page.wait_for_timeout(1200)   # (every delete asks first)
        page.click("#dd-fill"); page.wait_for_timeout(1500)
        d3 = json.loads(srv.text("priv", "csc258/f26/ddah.json"))["people"][str(ta["id"])]
        assert len([x for x in d3["duties"] if x["cat"] == "meeting"]) == 1 and d3["skip"]
        page.evaluate("window.scrollTo(0, document.body.scrollHeight)"); page.wait_for_timeout(200)
        shot(page, "502-ddah-changed")
        total = page.inner_text("#dd-total")
        assert "of 60 h" in total and "Plus 4 h of training" in total, total

        # 4. Downloads: this form, then every form and the TAPP spreadsheet from the list.
        import shutil
        latex = bool(shutil.which("pdflatex"))
        if latex:
            with page.expect_download() as dl:
                page.click("#dd-pdf")
            assert open(dl.value.path(), "rb").read(4) == b"%PDF"
        page.evaluate("location.hash = '#/csc258/f26/ddahs'")
        page.wait_for_selector(".dd-row")
        expect(page.locator(".dd-row .kit-pill")).not_to_have_text("Not started")
        shot(page, "503-ddahs-list-after")
        with page.expect_download() as dl:
            page.click("#dd-tapp")
        rows = list(csv.reader(io.StringIO(open(dl.value.path(), encoding="utf-8-sig").read())))
        assert rows[0][:6] == ["Position", "Last Name", "First Name", "UTORid", "Email", "Assignment Hours"], rows[0]
        assert rows[1][:6] == ["CSC258H1F", "Curve", "Belle", "curvebel", "belle@utoronto.ca", "60"], rows[1]
        assert any(c.startswith("contact:Tutorial TUT0101") for c in rows[1]) and "other:Discussion board" in rows[1]
        if latex:
            with page.expect_download() as dl:
                page.click("#dd-pdfs")
            assert open(dl.value.path(), "rb").read(4) == b"%PDF"

        # 5. Belle sees her own, read only (and not the file).
        ctx2 = b.new_context(viewport={"width": 1360, "height": 900})
        block_cdns(ctx2)
        tp = ctx2.new_page()
        tp.on("pageerror", lambda e: errors.append(f"pageerror (TA): {e}"))
        srv.sign_in(tp, email="belle@utoronto.ca", hash="#/~chandra/csc258/f26")
        tp.wait_for_selector("#lt-team-ddah"); expect(tp.locator("#lt-team-ddah")).to_have_text("My DDAH")
        tp.click("#lt-team-ddah"); tp.wait_for_selector(".dd-ed")
        assert tp.locator("#dd-fill").count() == 0 and tp.locator("[data-add]").count() == 0
        assert tp.locator("[data-p='hours']").is_disabled() and tp.locator("[data-p='hours']").input_value() == "60"
        shot(tp, "504-ddah-ta")
        tp.evaluate("location.hash = '#/~chandra/csc258/f26/ddahs'"); tp.wait_for_selector(".dd-ed")   # the list: their own
        r = tp.evaluate("fetch('/api/store/chandra.priv/contents/csc258/f26/ddah.json?ref=main').then(r => r.status)")
        assert r == 404, r

        b.close()
    errors = [e for e in errors if "Failed to load resource" not in e]
    assert not errors, errors
    print("flow_ddah: OK")


if __name__ == "__main__":
    main()
