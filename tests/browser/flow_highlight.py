"""Highlight (\\hl, the yellow box Beamer+ highlights with): \\hl{...} in a question shows highlighted; selecting text
and pressing Ctrl+Shift+H (or the toolbar's Highlight) highlights it, and again takes it off; saved as \\hl{...};
the PDF has the yellow box (course.cls v2.9).

    python tests/browser/flow_highlight.py
"""
import io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
import pypdfium2 as pdfium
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
        ex = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        v = ex["items"][0]["variants"][0]; v["body"] = "A \\hl{\\textbf{latch}} stores one bit of state using feedback."
        srv.put("priv", {f"{off}/midterm/exam.json": json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        body = E + ".blk.q[data-i='0'] .q-body"
        page.wait_for_selector(body + " mark b", timeout=60000)
        bg = page.locator(body + " mark").evaluate("m => getComputedStyle(m).backgroundColor")
        print("shown:", page.locator(body + " mark").inner_text(), bg); assert bg == "rgb(248, 196, 69)"
        # Highlight "one bit" with the keys; take the highlight off "latch" with the toolbar button.
        page.locator(body).click()
        page.locator(body).evaluate("""e => { const t = [...e.childNodes].find(n => n.nodeType === 3 && n.data.includes('one bit')), i = t.data.indexOf('one bit');
          const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 7); getSelection().removeAllRanges(); getSelection().addRange(r); }""")
        page.keyboard.press("Control+Shift+H"); page.wait_for_timeout(200)
        assert page.locator(body + " mark").count() == 2
        page.locator(body + " mark").first.evaluate("m => { const r = document.createRange(); r.selectNodeContents(m.firstChild); getSelection().removeAllRanges(); getSelection().addRange(r); }")
        page.click(E + ".tb-b[data-act='hl']"); page.wait_for_timeout(200)
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        saved = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))["items"][0]["variants"][0]["body"]
        print("saved:", saved)
        assert saved == "A \\textbf{latch} stores \\hl{one bit} of state using feedback.", saved
        assert "\\newcommand{\\hl}" in srv.text("priv", f"{off}/midterm/course.cls"), "course.cls v2.9 written with the exam"
        r = page.request.get(srv.base + f"api/scans/pdf?offering={off}&exam=midterm&doc=student", headers={"X-Lectern": "1"})
        assert r.ok, r.text()
        doc = pdfium.PdfDocument(io.BytesIO(r.body())); n = next(i for i in range(len(doc)) if "one bit" in doc[i].get_textpage().get_text_range())
        img = doc[n].render(scale=2).to_pil().convert("RGB"); img.save(f"{OUT}/440-highlight-pdf.png")
        yellow = sum(1 for px in img.get_flattened_data() if abs(px[0] - 248) < 6 and abs(px[1] - 196) < 6 and abs(px[2] - 69) < 6)
        print("yellow pixels in the PDF:", yellow); assert yellow > 300
        page.locator(body).scroll_into_view_if_needed(); page.screenshot(path=f"{OUT}/441-highlight.png")
        b.close()
    assert not errors, errors
    print("flow_highlight: OK")


if __name__ == "__main__":
    main()
