"""Exam Settings › Upload JSON: a file that isn't an exam.json changes nothing and says so; an exam.json
replaces the open script (still linked to its evaluation), Undo brings the old one back, and Save keeps it.

    python tests/browser/flow_upload_json.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        path = f"{off}/midterm/exam.json"
        before = json.loads(srv.text("priv", path))
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        page.wait_for_selector(E + ".blk.q", timeout=60000)
        title = lambda: page.locator(E + "#sd-head").inner_text()
        if page.locator(E + "[data-act='up-json']").count() == 0: page.click(E + ".sd-sec[data-v='settings']")
        status = lambda: page.locator("#lt-unsaved").is_visible() if page.locator("#lt-unsaved").count() else None
        toast = lambda: page.locator(E + "#toast-root").inner_text()

        def upload(name, text):
            with page.expect_file_chooser() as fc:
                page.click(E + "[data-act='up-json']")
            fc.value.set_files(files=[{"name": name, "mimeType": "application/json", "buffer": text.encode()}])
            page.wait_for_timeout(600)

        head0 = title()
        # 1. Not JSON, JSON that isn't an exam, and an exam whose items aren't a list: nothing changes.
        for name, text in [("notes.json", "{not json"), ("grades.json", json.dumps({"format": "grade-builder/1"})),
                           ("broken.json", json.dumps({"format": "exam-builder/3", "items": {"a": 1}}))]:
            upload(name, text)
            print(name, "→", toast()); assert "Nothing was changed" in toast(), toast()
            assert title() == head0
        assert not page.locator(E + "#status .st-pill").count(), "still saved"
        # 2. An exam.json: it replaces the script, still linked to the evaluation.
        new = json.loads(json.dumps(before)); new["settings"]["title"] = "Uploaded Midterm"; new["settings"]["link"] = "something-else"
        new["items"] = new["items"][:2]
        upload("midterm-v2.json", json.dumps(new))
        print("uploaded →", toast(), "|", title().replace("\n", " "))
        assert "Uploaded midterm-v2.json" in toast() and "Uploaded Midterm" in title()
        page.screenshot(path=f"{OUT}/450-upload-json.png")
        # 3. Undo brings the old one back; Redo the upload; Save keeps it.
        page.click(E + ".lt-toast-act"); page.wait_for_timeout(400); assert title() == head0, title()
        page.keyboard.press("Control+Shift+Z"); page.wait_for_timeout(400)
        assert "Uploaded Midterm" in title(), title()
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        saved = json.loads(srv.text("priv", path))
        print("saved:", saved["settings"]["title"], len(saved["items"]), "items, link", saved["settings"].get("link"))
        assert saved["settings"]["title"] == "Uploaded Midterm" and len(saved["items"]) == 2
        assert saved["settings"].get("link") == before["settings"].get("link"), "still this evaluation's"
        b.close()
    assert not errors, errors
    print("flow_upload_json: OK")


if __name__ == "__main__":
    main()
