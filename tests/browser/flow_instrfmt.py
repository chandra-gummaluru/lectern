"""Formatting in lists of lines: the cover's Instructions (and Aids Allowed) and an assignment's Instructions take
inline code (Ctrl+E), bold and the rest from the bar, a highlight, and maths typed with $, as a question's text does.
Saved as LaTeX in each line (\\texttt{...}, \\textbf{...}, $...$) and printed in the PDF.

    python tests/browser/flow_instrfmt.py
"""
import io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
import pypdfium2 as pdfium
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

# Selects `word` in the first text of the list's line that has it.
PICK = """(e, w) => { const tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); let t;
  while ((t = tw.nextNode())) { const i = t.data.indexOf(w); if (i >= 0) { const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + w.length);
    getSelection().removeAllRanges(); getSelection().addRange(r); return true; } } return false; }"""
END = """e => { const li = e.querySelector('li:last-child'), r = document.createRange(); r.selectNodeContents(li); r.collapse(false);
  getSelection().removeAllRanges(); getSelection().addRange(r); }"""


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        exam = lambda: json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        ins = E + ".cv-ins .ed.lines"
        page.wait_for_selector(ins, timeout=60000)

        # The cover: its bar has the line buttons, off until the cursor is in a list.
        page.locator(E + ".cover-blk").click(position={"x": 20, "y": 20}); page.wait_for_timeout(200)
        lf = E + "#qbar [data-lf]"
        assert page.locator(lf).count() == 6, page.locator(lf).count()
        assert page.locator(lf).first.is_disabled(), "off with no list being typed in"
        # Inline code with the keys.
        page.locator(ins).click(); page.locator(ins).evaluate(PICK, "carefully"); page.wait_for_timeout(100)
        assert not page.locator(lf).first.is_disabled(), "on in the instructions"
        page.keyboard.press("Control+e"); page.wait_for_timeout(150)
        assert page.locator(ins + " code").inner_text() == "carefully"
        # Bold and a highlight from the bar.
        page.locator(ins).evaluate(PICK, "partial credit"); page.click(lf + "[data-v='bold']"); page.wait_for_timeout(150)
        page.locator(ins).evaluate(PICK, "begin"); page.click(lf + "[data-act='hl']"); page.wait_for_timeout(150)
        # Maths typed with $ at the end of the last line.
        page.locator(ins).evaluate(END); page.keyboard.type(" Use $"); page.keyboard.type("n^2"); page.keyboard.press("Enter")
        page.keyboard.type(" bits."); page.wait_for_timeout(150)
        assert page.locator(ins + " .mchip").count() == 1
        # Aids Allowed too.
        aids = E + ".mrow.aids .ed.lines"
        page.locator(aids).click(); page.locator(aids).evaluate(PICK, "None"); page.keyboard.press("Control+e"); page.wait_for_timeout(150)
        page.screenshot(path=f"{OUT}/450-instructions-formatting.png")
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        cv = exam()["cover"]; print("saved instructions:", cv["instructions"]); print("saved aids:", cv["aids"])
        lines = cv["instructions"].split("\n")
        assert lines == ["Do not \\hl{begin} until instructed to do so.", "Read each question \\texttt{carefully}.",
                         "Show your work where instructed; \\textbf{partial credit} requires visible reasoning. Use $n^2$ bits."], lines
        assert cv["aids"] == "\\texttt{None}", cv["aids"]
        r = page.request.get(srv.base + f"api/scans/pdf?offering={off}&exam=midterm&doc=student", headers={"X-Lectern": "1"})
        assert r.ok, r.text()
        cover = pdfium.PdfDocument(io.BytesIO(r.body()))[0]; text = cover.get_textpage().get_text_range()
        assert "carefully" in text and "partial credit" in text, text
        cover.render(scale=2).to_pil().save(f"{OUT}/451-instructions-pdf.png")

        # An assignment's instructions, under its heading (no block is selected there).
        ex = exam(); ex["settings"]["layout"] = "assignment"; ex["cover"]["on"] = False; ex["settings"]["instructions"] = "Submit report.pdf on MarkUs."
        srv.put("priv", {f"{off}/midterm/exam.json": json.dumps(ex)}); page.reload()
        hi = E + ".ho-ins .ed.lines"; page.wait_for_selector(hi, timeout=60000)
        page.locator(hi).click(); page.locator(hi).evaluate(PICK, "report.pdf"); page.wait_for_timeout(100)
        assert not page.locator(lf).first.is_disabled(), "on in an assignment's instructions"
        page.keyboard.press("Control+e"); page.locator(hi).evaluate(PICK, "MarkUs"); page.click(lf + "[data-v='italic']"); page.wait_for_timeout(150)
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        got = exam()["settings"]["instructions"]; print("assignment:", got)
        assert got == "Submit \\texttt{report.pdf} on \\textit{MarkUs}.", got
        b.close()
    assert not errors, errors
    print("flow_instrfmt: OK")


if __name__ == "__main__":
    main()
