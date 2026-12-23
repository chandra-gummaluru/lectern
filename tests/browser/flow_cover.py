"""The Exam Builder's cover: a script that's just been opened is covered, and doesn't scroll, until its figures are drawn
and its pages are the PDF's. So is another version or PDF of it, and a change once you've clicked away; not while you're editing. The cover
lifts if the PDF can't be made, and the page scrolls again if you go elsewhere in Lectern meanwhile.

    python tests/browser/flow_cover.py
"""
import os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from flask import jsonify, request
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns


def main():
    errors, slow = [], {"s": 2.5, "fail": False}
    srv = Server()

    @srv.app.before_request
    def pages():   # (in the server: a slow route here would hold up the test too)
        if request.path == "/api/scans/pages":
            if slow["fail"]:
                return jsonify(error="It didn't compile."), 400
            time.sleep(slow["s"])

    with srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        E = "[data-lt-tool='exams'] "; on = page.locator(E + ".shell.compiling"); cover = page.locator(E + ".eb-cover")
        lock = lambda: page.evaluate("document.documentElement.style.overflow")
        Y = lambda: page.evaluate("scrollY")

        # Opened: covered, and neither the wheel nor the keyboard scrolls it.
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload()
        expect(on).to_have_count(1, timeout=30000); expect(cover).to_contain_text("Compiling…")
        page.mouse.move(850, 500); page.mouse.wheel(0, 900); page.keyboard.press("PageDown"); page.wait_for_timeout(700)
        assert Y() == 0 and lock() == "hidden", (Y(), lock())
        width = page.locator(E + "#sheet").bounding_box()["x"]
        page.screenshot(path=f"{OUT}/440-cover.png")
        expect(on).to_have_count(0, timeout=60000)
        assert page.locator(E + "#sheet").get_attribute("data-pg-from") == "pdf"
        assert not page.locator(E + ".pv-wait").count(), "every figure is drawn"
        assert lock() == "" and page.locator(E + "#sheet").bounding_box()["x"] == width, "nothing shifted sideways"
        assert not cover.is_visible(), "gone at once, no fade"; page.screenshot(path=f"{OUT}/441-cover-lifted.png")
        page.mouse.wheel(0, 900); page.wait_for_timeout(400); assert Y() > 0, "it scrolls again"

        # An edit: not covered while you're at it; covered once you've clicked away.
        q = page.locator(E + ".blk.q[data-i='1'] .ed.rich").first; q.click(); page.keyboard.press("End"); page.keyboard.type(" More.")
        page.wait_for_timeout(2500); expect(on).to_have_count(0)
        page.keyboard.type(" And more."); assert "And more." in q.inner_text()
        page.keyboard.press("Escape"); expect(on).to_have_count(1, timeout=8000); expect(on).to_have_count(0, timeout=60000)
        page.wait_for_selector(E + "#sheet[data-pg-from='pdf']", timeout=60000)

        # The answers are another PDF: covered. The student copy's pages are known already: not.
        page.locator(E + "#side button:has-text('Answers')").click(); expect(on).to_have_count(1); expect(on).to_have_count(0, timeout=60000)
        page.locator(E + "#side button:has-text('Student')").click(); page.wait_for_timeout(300); expect(on).to_have_count(0)
        page.locator(E + "#side button:has-text('Edit')").first.click(); page.wait_for_timeout(300); expect(on).to_have_count(0)

        # The PDF can't be made (changed, so it's asked for again): the cover lifts all the same.
        slow["fail"] = True
        q.click(); page.keyboard.press("End"); page.keyboard.type(" Again.")
        page.locator(E + "#side button:has-text('Answers')").click(); expect(on).to_have_count(0, timeout=8000)
        assert page.locator(E + "#sheet").get_attribute("data-pg-from") == "estimate"
        slow["fail"] = False; slow["s"] = 4

        # Going elsewhere while it's covered: that page scrolls.
        page.locator(E + "#side button:has-text('Student')").click(); expect(on).to_have_count(1)
        assert lock() == "hidden"
        page.evaluate(f"location.hash = '#/{off}'"); page.wait_for_timeout(1200)
        print("elsewhere:", page.url, repr(lock())); assert lock() == ""
        b.close()
    assert not errors, errors
    print("flow_cover: OK")


if __name__ == "__main__":
    main()
