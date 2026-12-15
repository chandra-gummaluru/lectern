"""The Exam Builder's sheets: the exam drawn as pages of paper, broken where the PDF breaks them. Each question is on
the same page in the editor (Edit and Student) as in the student copy's PDF; a long question pushes the rest on at once
(the estimate) and then by the PDF; the rough-work page and the end line land where the PDF puts them.

    python tests/browser/flow_sheets.py
"""
import io, json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
import pypdfium2 as pdfium
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

LONG = " ".join(["This question has a long introduction, long enough to fill most of a page on its own."] * 40)


def pdf_pages(page, srv, off):
    """{question number: page} in the saved student copy."""
    r = page.request.get(srv.base + f"api/scans/pdf?offering={off}&exam=midterm&doc=student", headers={"X-Lectern": "1"})
    assert r.ok, r.text()
    doc = pdfium.PdfDocument(io.BytesIO(r.body()))
    out, tf = {}, []
    for n in range(len(doc)):
        text = doc[n].get_textpage().get_text_range()
        for q in re.findall(r"Question (\d+)", text):
            out.setdefault(int(q), n + 1)
        tf += [n + 1] * len(re.findall(r"\bTrue\b", text))
    return out, len(doc), tf


def sheet_pages(page, E):
    """{question number: the sheet it's drawn on} in the editor, and how many sheets."""
    return page.locator(E + "#sheet").evaluate("""s => {
      const R = s.getBoundingClientRect(), gaps = [...s.querySelectorAll('.pg-gap')].map(g => g.getBoundingClientRect().top);
      const out = {};
      const on = el => 1 + gaps.filter(t => t < el.getBoundingClientRect().top).length;
      s.querySelectorAll('.blk.q .pq-line > b').forEach(b => { const m = b.textContent.match(/Question (\\d+)/); if (m) out[m[1]] = on(b); });
      return [out, gaps.length + 1, s.dataset.pages, s.dataset.pgFrom, [...s.querySelectorAll('.pq-tf')].map(on)]; }""")


def check(page, srv, off, E, view):
    want, n, tf = pdf_pages(page, srv, off)
    page.wait_for_selector(E + "#sheet[data-pg-from='pdf']", timeout=60000); page.wait_for_timeout(500)
    got, sheets, said, _, tf2 = sheet_pages(page, E)
    print(f"{view}: PDF {n} pages {want} | sheets {sheets} ({said}) {got} | True/False on {tf} / {tf2}")
    assert tf == tf2, (tf, tf2)
    assert sheets == n == int(said), (sheets, n, said)
    assert {int(k): v for k, v in got.items()} == want, (got, want)


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        page.wait_for_selector(E + "#sheet.paged", timeout=60000)
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)   # the PDF is made from what's saved
        check(page, srv, off, E, "Edit")
        page.screenshot(path=f"{OUT}/430-sheets-edit.png", full_page=True)
        # Each sheet has the header, and the footer says which page of how many.
        foot = page.locator(E + ".pg-gap .sheet-foot").nth(1).inner_text()
        assert "Page 3 of" in foot, foot
        # A long introduction to question 2: the questions after it move on at once, then to where the PDF puts them.
        page.locator(E + ".blk.q[data-i='1'] .ed.rich").first.click(); page.keyboard.press("End"); page.keyboard.type(" " + LONG[:400])
        page.evaluate("t => document.execCommand('insertText', false, t)", " " + LONG)
        page.wait_for_timeout(400)
        now = sheet_pages(page, E); print("while typing:", now[1:]); assert now[3] == "estimate" and now[1] >= 5, "moved on at once"
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        check(page, srv, off, E, "Edit, long question 2")
        page.locator(E + "#side button:has-text('Student')").click(); page.wait_for_timeout(500)
        check(page, srv, off, E, "Student")
        page.screenshot(path=f"{OUT}/431-sheets-student.png", full_page=True)
        b.close()
    assert not errors, errors
    print("flow_sheets: OK")


if __name__ == "__main__":
    main()
