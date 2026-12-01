"""The demo course's scans: loading the demo reads its ten scanned midterm booklets, and its TA is there to
assign questions to. (Screenshots in shots/.)

    python tests/browser/flow_demo_scans.py
"""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE); sys.path.insert(0, os.path.dirname(os.path.dirname(HERE)))
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account()
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        me = ctx.new_page(); me.on("pageerror", lambda e: errors.append(str(e)))
        srv.sign_in(me)
        d = me.evaluate("""() => fetch('/api/offerings/demo', {method: 'POST', headers: {'X-Lectern': '1'}}).then(r => r.json())""")
        off = f"demo101/{d['term']}"
        G = "[data-lt-tool='grades'] "
        me.evaluate(f"location.hash = '#/{off}/evaluations'"); me.evaluate("location.reload()")
        me.wait_for_selector(G + ".erow[data-id='mt']", timeout=20000); me.click(G + ".erow[data-id='mt']")
        me.wait_for_selector(G + ".editor[data-eval='mt'] #sc-grade", timeout=30000)
        slot = G + ".editor[data-eval='mt'] [data-scan-slot]"
        print("sections:", me.locator(G + ".editor[data-eval='mt'] h3.ed-sec").all_inner_texts(), "| marking:", " ".join(me.inner_text(slot).split()))
        me.locator(slot).first.scroll_into_view_if_needed(); me.screenshot(path=f"{OUT}/demo-scans-0-scripts.png")
        assert "Edit Test Script" in me.inner_text(G + ".editor[data-eval='mt'] .ef-list")   # Files and Links: the script, then its PDFs
        secs = [x.strip().title() for x in me.locator(G + ".editor[data-eval='mt'] h3.ed-sec").all_inner_texts()]
        assert "Marks" not in secs and "Scripts And Scans" not in secs, secs
        me.click(G + ".editor[data-eval='mt'] #sc-grade")                                   # Grade: the Grading page
        L = ".sc-marker "
        me.wait_for_selector(L + ".sc-qlist:not(.off) [data-gq]", timeout=180000)
        me.wait_for_selector(L + ".sc-scan-row .sc-spin", state="detached", timeout=180000)
        me.wait_for_timeout(500)
        me.screenshot(path=f"{OUT}/demo-scans-0b-grading.png", full_page=True)
        scanned = " ".join(me.inner_text(L + ".sc-scan-row").split())
        print("scanned:", scanned)
        me.locator("#lt-path button", has_text="Test 1").first.click(); me.wait_for_selector(slot + " .sc-mark:has-text('10 of 30 booklets scanned')", timeout=15000)   # back on Test 1: Marking says so too
        me.click(G + ".editor[data-eval='mt'] #sc-grade"); me.wait_for_selector(L + ".sc-qlist [data-gpk]", timeout=15000)
        assert "10 / 30 scanned" in scanned, scanned
        assert not me.query_selector(L + "[data-assign]"), "no Assign Graders button: the dropdowns are there"
        assert me.locator(L + "[data-gpk]").count() >= 10, "a graders dropdown on each question (the demo has a TA)"
        me.locator(L).scroll_into_view_if_needed(); me.screenshot(path=f"{OUT}/demo-scans-1.png")
        assert "Belle Curve" in me.inner_text(L), "the TA is a grader of questions 8 and 10"
        last = me.locator(L + "[data-gpk]").last
        last.scroll_into_view_if_needed(); last.locator("button").first.click(); me.wait_for_timeout(400)
        me.screenshot(path=f"{OUT}/demo-scans-2-pick.png")
        pop = me.locator(L + "[data-gpk].up .pk-pop").bounding_box(); lst = me.locator(L + ".dc-threads").bounding_box()
        assert pop and pop["y"] >= lst["y"] - 1 and pop["y"] + pop["height"] <= lst["y"] + lst["height"] + 1, ("the last one opens upwards, inside the list", pop, lst)
        assert not me.query_selector(L + "[data-gpk] small, " + L + "[data-gpk] .pk1-t small"), "no role (TA, Instructor) above the names"
        b.close()
    assert not errors, errors
    print("flow_demo_scans: OK")


if __name__ == "__main__":
    main()
