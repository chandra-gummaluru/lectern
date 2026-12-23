"""The Exam Builder in Lectern, on the demo course's midterm: the side panel (the exam's name and marks; Edit, or a
preview of the Student Copy, or of the answers and marking; Exam Settings; the Outline), and the selected question's
own strips (its type and formatting across the top; moving, copying and deleting it on the right; its answer space,
a new page, tags and a private note across the bottom). No bar of its own, no dock, nothing floating.

    python tests/browser/flow_examui.py
Asserts as it goes; screenshots in shots/.
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, "tests"))
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

X = "[data-lt-tool='exams'] "


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import transfer
        transfer.DEMO_SCANS = False
        srv.account()
        b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1440, "height": 900}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e)))
        srv.sign_in(page)
        d = page.evaluate("""() => fetch('/api/offerings/demo', {method: 'POST', headers: {'X-Lectern': '1'}}).then(r => r.json())""")
        off = f"demo101/{d['term']}"
        exam = lambda: json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        page.evaluate(f"location.hash = '#/{off}/exams/midterm'"); page.evaluate("location.reload()")
        page.wait_for_selector(X + ".eb-side .sd-tog", timeout=20000); page.wait_for_timeout(600)
        shown = lambda sel: page.locator(X + sel).count() and page.locator(X + sel).first.is_visible()

        # The side panel; no bar of the builder's own, no dock, nothing floating.
        assert page.inner_text(X + ".sd-kick").strip().upper() == "TEST" and page.inner_text(X + ".sd-name").strip() == "Midterm"
        assert page.inner_text(X + ".sd-stats").startswith("22 marks · 10 questions"), page.inner_text(X + ".sd-stats")
        views = page.locator(X + ".sd-tog button")
        assert views.all_inner_texts() == ["Edit", "Student", "Answers"], views.all_inner_texts()   # one preview for the answers and marking
        assert [views.nth(k).get_attribute("title") for k in range(2)] == ["Edit the exam", "Student Copy"]
        assert views.first.get_attribute("aria-pressed") == "true"
        for sel in (".tb", "#ctx", ".dock", ".float-in button", ".blk-ctl"):
            assert not shown(sel), f"{sel} isn't shown"
        assert page.evaluate("[...document.querySelectorAll(\"[data-lt-tool='exams'] .eb-side > .sd-sec b\")].map(b => b.textContent)") == ["Exam Settings", "Outline", "Files"]
        rows = page.locator(X + "#sd-outline .ol-row")
        items = exam()["items"]
        assert rows.count() == len(items) + 1 and rows.first.inner_text().strip() == "Cover Page", rows.count()
        page.screenshot(path=f"{OUT}/220-exam-ui.png")

        # Editing: every question's answer shows; only the selected one's explanation and marking.
        assert not page.locator(X + ".pq-sol").first.is_visible(), "nothing selected: no explanations"
        assert page.locator(X + "#qbar").is_visible() and page.locator(X + "#qbar [data-act='fmt']").first.is_disabled(), "the bar stays, greyed out"
        q2 = next(k for k, it in enumerate(items) if it.get("kind") == "question" and k > 0)
        page.locator(X + "#sd-outline .ol-row[data-v]").nth(q2 + 1).click(); page.wait_for_timeout(600)
        blk = X + f".blk.q[data-i='{q2}']"
        assert "sel" in page.get_attribute(blk, "class")
        assert "on" in page.locator(X + "#sd-outline .ol-row").nth(q2 + 1).get_attribute("class"), "its outline row is tinted"
        assert page.locator(blk + " .pq-sol").is_visible()
        assert page.locator(blk + " .pq-mark").is_visible()
        # Its marking: no buttons to add a comment; the last line, light grey "Optional comment…", is one once typed in.
        mk = blk + " .pq-mark"
        assert not page.query_selector(mk + " [data-act=rbadd]") and not page.query_selector(mk + " [data-act=rbfull]")
        n0 = page.locator(mk + " .rb-rows .rb-line").count()
        page.screenshot(path=f"{OUT}/221a-marking-ghost.png")
        page.click(mk + " .rb-ghost"); page.keyboard.type("Missed a case")
        page.wait_for_timeout(300)
        assert page.locator(mk + " .rb-rows .rb-line").count() == n0 + 1, "typing in the grey line didn't make a comment"
        assert page.locator(mk + " .rb-rows .rb-t").last.input_value() == "Missed a case"
        assert page.locator(mk + " .rb-ghost").input_value() == ""
        page.keyboard.press("Control+z"); page.wait_for_timeout(300)
        top, bot = X + "#qbar", blk + " > .qstrip.qs-bot"   # the tools: one bar above the page
        assert page.locator(top + " [data-act='m-type']").is_visible() and page.locator(top + " [data-act='m-insert']").is_visible()
        assert [page.get_attribute(top + f" [data-act='{a}']", "title") for a in ("up", "down", "dup", "del")] == ["Move up", "Move down", "Duplicate", "Delete"]
        assert page.locator(bot + " .cx-newpage").count() == 1 and page.locator(bot + " .qm-add").count() == 1 and "Starts a new page" in page.inner_text(bot)
        page.screenshot(path=f"{OUT}/221-exam-selected.png")

        # Its points, in the "/2" box; its answer space and a tag, on the bottom strip.
        page.fill(blk + " .pt-in", "5"); page.keyboard.press("Tab"); page.wait_for_timeout(400)
        assert page.locator(X + "#sd-outline .ol-row").nth(q2 + 1).locator(".ol-p").inner_text() == "5", "the outline follows"
        page.locator(X + "#sd-outline .ol-row[data-v]").nth(q2 + 1).click(); page.wait_for_timeout(300)
        page.select_option(bot + " .cx-space", "height"); page.wait_for_timeout(400)
        assert page.locator(blk + " .pq-space").count() == 1 and page.locator(bot + " .cx-step").count() == 1
        page.fill(bot + " .qm-add", "primes"); page.keyboard.press("Enter"); page.wait_for_timeout(300)
        # Inline code: select a word, the strip's button (or Ctrl+E); it's \texttt in the LaTeX.
        body = blk + " .ed.rich"
        page.click(body); page.keyboard.press("End"); page.keyboard.type(" An nMOS")
        for _ in range(4): page.keyboard.press("Shift+ArrowLeft")
        page.click(top + " [data-act='icode']"); page.wait_for_timeout(200)
        assert page.locator(body + " > code").first.inner_text() == "nMOS"
        page.keyboard.press("End"); page.keyboard.press("Control+e"); page.keyboard.type("is a "); page.keyboard.press("Control+e"); page.wait_for_timeout(100); page.keyboard.type("gate"); page.wait_for_timeout(300)
        assert page.locator(body + " > code").nth(1).inner_text() == "gate", "Ctrl+E with nothing selected: code to type over"
        page.click(top + " [data-act='down']"); page.wait_for_timeout(400)
        moved = X + f".blk.q[data-i='{q2 + 1}']"
        assert "sel" in page.get_attribute(moved, "class") and "primes" in page.inner_text(moved + " .qs-bot"), "moved down, still selected"
        page.keyboard.press("Control+s"); page.wait_for_timeout(2500)
        it = exam()["items"][q2 + 1]
        v = it["variants"][0]
        assert "An \\texttt{nMOS} is a \\texttt{gate}" in v["body"].replace("~", " ").replace("\u00a0", " "), v["body"]
        assert v["points"] == 5 and v["space"]["mode"] == "height" and it["tags"] == ["primes"], (v["points"], v["space"], it["tags"])

        # A question with parts: clicking (b) opens (b) alone, not (a).
        q3 = next(k for k, it in enumerate(exam()["items"]) if it.get("kind") == "question" and k > q2 + 1)
        page.locator(X + "#sd-outline .ol-row[data-v]").nth(q3 + 1).click(); page.wait_for_timeout(300)
        blk3 = X + f".blk.q[data-i='{q3}']"
        page.click(X + "#qbar [data-act='subadd-sel']"); page.wait_for_timeout(300)
        page.locator(X + "#sd-outline .ol-row[data-v]").nth(q3 + 1).click(); page.wait_for_timeout(300)
        page.click(X + "#qbar [data-act='subadd-sel']"); page.wait_for_timeout(300)
        parts = page.locator(blk3 + " [data-path^='parts.']")
        assert parts.count() >= 2, parts.count()
        page.locator(blk3 + " [data-path='parts.1'] .ed.rich").first.click(); page.wait_for_timeout(300)
        shown = lambda path: page.locator(blk3 + f" [data-path='{path}'] > .pq-sol").first.is_visible()
        assert shown("parts.1") and not shown("parts.0"), "only the part clicked opens"
        page.screenshot(path=f"{OUT}/221b-exam-part.png")
        page.keyboard.press("Control+s"); page.wait_for_timeout(2000)

        # A row of cells: its answers typed into the cells themselves (each a small text box), one each; + and − change how many.
        page.locator(X + "#sd-outline .ol-row", has_text="Write 13 in binary").click(); page.wait_for_timeout(300)
        cells = X + ".blk.q.sel .c-cells.live .cbox"
        n0 = page.locator(cells).count()
        page.locator(cells).first.click(); page.keyboard.press("Control+a"); page.keyboard.type("10")
        assert [page.locator(cells).nth(k).text_content() for k in range(2)] == ["1", "0"], "one a cell, on to the next"
        page.click(X + ".blk.q.sel [data-act='cell-add']"); page.wait_for_timeout(200)
        assert page.locator(cells).count() == n0 + 1
        page.locator(cells).last.click(); page.keyboard.press("Backspace"); page.wait_for_timeout(200)
        assert page.locator(cells).count() == n0, "Backspace in an empty last cell takes it away"
        page.click(X + ".blk.q.sel [data-act='cell-add']"); page.wait_for_timeout(200)
        assert not page.locator(X + ".cmore").count(), "no ⋯ menu: a handle, a pill and an ×"
        page.keyboard.press("Control+s"); page.wait_for_timeout(2000)
        c = next(v for it in exam()["items"] if it.get("kind") == "question" for v in it["variants"] if "binary" in v["body"])
        cc = next(x for x in c["comps"].values() if x["kind"] == "cells")
        assert cc["n"] == n0 + 1 and cc["ans"].startswith("1,0"), cc

        # The previews: read-only, as each PDF prints.
        for view, name in (("student", "Student Copy"), ("guide", "Marking Guide")):
            page.click(X + f".sd-tog [data-v='{view}']"); page.wait_for_timeout(500)
            assert not page.locator(X + "#pv-line").count(), "no preview line"
            assert not page.locator(X + ".qstrip.qs-bot").count() and page.locator(X + "#qbar [data-act='fmt']").first.is_disabled() and not page.locator(X + ".addbar").is_visible()
            assert page.evaluate("[...document.querySelectorAll(\"[data-lt-tool='exams'] #sheet [contenteditable]\")].every(e => e.getAttribute('contenteditable') === 'false')")
            sols, marks = page.locator(X + "#sheet .pq-sol").count(), page.locator(X + "#sheet .pq-mark.ro").count()
            assert (sols > 0) == (view != "student") and (marks > 0) == (view == "guide"), (view, sols, marks)
            page.screenshot(path=f"{OUT}/222-exam-{view}.png")
        before = exam()
        page.locator(X + "#sheet .opt-row button.dot:not(.right)").first.click(); page.wait_for_timeout(300)
        page.keyboard.press("Control+s"); page.wait_for_timeout(1500)
        assert exam() == before, "a preview changes nothing"
        page.click(X + ".sd-tog [data-v='edit']"); page.wait_for_timeout(400)
        assert views.first.get_attribute("aria-pressed") == "true"

        # Exam Settings: open first, above the outline.
        page.click(X + "[data-act='side-tog'][data-v='settings']"); page.wait_for_timeout(300)
        page.select_option(X + "#set-ver-n", "2"); page.wait_for_timeout(400)
        assert "2 versions" in page.inner_text(X + ".sd-stats") and page.locator(X + "#ver-sel").count() == 1
        page.uncheck(X + "#set-pnum"); page.wait_for_timeout(300)
        page.fill(X + "input[data-set='topSpace']", "1"); page.keyboard.press("Tab"); page.wait_for_timeout(300)
        assert page.locator(X + ".top-space-pv").count() == 1
        assert not page.locator(X + ".sd-settings input[data-set='duration'], " + X + ".sd-settings input[data-set='target']").count(), "the duration is edited on the cover"
        rough = lambda: sum(1 for x in page.evaluate("Lectern.tools ? [] : []") or [])
        assert not page.locator(X + ".sd-settings [data-act='rough-end']").count(), "a rough-work page is added from the bottom of the page, like a page break"
        assert "on the evaluation's page" in page.inner_text(X + ".sd-settings"), "marking from scans is ticked on the evaluation's page"
        page.click(X + "[data-act='ltx-tog'][data-v='macros']"); page.fill(X + "textarea[data-set='macros']", "\\newcommand{\\R}{\\mathbb{R}}"); page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}/225-exam-settings.png")
        assert page.inner_text(X + ".sd-dd").strip() == "Test"
        page.click(X + ".sd-dd"); page.wait_for_selector(".fpop .kind-menu"); page.screenshot(path=f"{OUT}/225b-exam-kind.png")
        assert [x.strip() for x in page.locator(".fpop .kind-menu button").all_inner_texts()] == ["Test", "Assignment", "Handout"]
        assert page.locator(".fpop .kind-menu .sd-kpic").count() == 3
        page.click(".fpop .kind-menu [data-v='handout']"); page.wait_for_timeout(400)
        assert views.all_inner_texts() == ["Edit", "Student"], "a handout has no answer key or marking guide"
        assert not page.locator(X + "#sd-outline .ol-add").count(), "adding is under the page, not in the outline"
        page.screenshot(path=f"{OUT}/226-exam-handout.png")
        page.click(X + ".sd-dd"); page.click(".fpop .kind-menu [data-v='exam']"); page.wait_for_timeout(400)
        page.keyboard.press("Control+s"); page.wait_for_timeout(2500)
        S = exam()["settings"]
        assert S["versions"] == 2 and S["pageNumbers"] is False and S["topSpace"] == 1 and S["layout"] == "exam" and "\\R" in S["macros"], S
        b.close()
    assert not errors, errors
    print("flow_examui: OK")


if __name__ == "__main__":
    main()
