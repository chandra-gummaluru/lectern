"""The Exam Builder's tables, booktabs and captioned: a \\small booktabs table with \\captionof{table} under it opens
as a grid (its rules drawn, its caption typed in place as "Table 1: …"), its caption and a cell are edited, Booktabs
and Small switch off and on, Insert › Table makes a booktabs table, and Save writes the LaTeX back.

    python tests/browser/flow_tablecaps.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

T = r"""\begin{center}
\small
\begin{tabular}{@{}llll@{}}
\toprule
\textbf{Chip} & \textbf{Gates} & \textbf{Inputs} & \textbf{Output} \\
\midrule
\texttt{74LS04} & six \texttt{NOT} & 1, 3, 5, 9, 11, 13 & 2, 4, 6, 8, 10, 12 (in the same order) \\
\texttt{74LS08} & four 2-input \texttt{AND} & 1 \& 2, \ 4 \& 5, \ 9 \& 10, \ 12 \& 13 & 3, \ 6, \ 8, \ 11 \\
\texttt{74LS32} & four 2-input \texttt{OR} & 1 \& 2, \ 4 \& 5, \ 9 \& 10, \ 12 \& 13 & 3, \ 6, \ 8, \ 11 \\
\bottomrule
\end{tabular}
\captionof{table}{The three chips you use in this pre-lab. Pin 14 is \texttt{VCC} and pin 7 is \texttt{GND} on all three.}
\end{center}"""


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        folder = f"{off}/midterm"
        exam = lambda: json.loads(srv.text("priv", f"{folder}/exam.json"))
        ex = exam(); ex["items"][0]["variants"][0]["body"] = "Use these chips (write \\textasciitilde{} for NOT).\n" + T
        srv.put("priv", {f"{folder}/exam.json": json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        q1 = E + ".blk.q[data-i='0'] "
        page.wait_for_selector(q1 + ".tblk", timeout=60000); page.wait_for_timeout(800)
        tb = page.locator(q1 + ".tblk").first
        cap = tb.locator(".tbl-cap")
        assert tb.locator(".tbl-grid tr").count() == 4 and "Pin 14" in cap.inner_text()
        assert "Table" in cap.evaluate("e => getComputedStyle(e, '::before').content")
        tb.scroll_into_view_if_needed(); page.locator(q1).screenshot(path=f"{OUT}/480-table-closed.png")
        assert page.locator(q1 + ".rchip.tsym").inner_text() == "~" and page.locator(q1 + ".rchip:not(.tsym):not(.tsp)").count() == 0

        # Open it (select the question), and type in a cell and the caption.
        page.locator(q1 + ".q-body").first.evaluate("e => e.dispatchEvent(new MouseEvent('click', { bubbles: true }))")
        tb.click(position={"x": 20, "y": 10}); page.wait_for_timeout(400)
        page.wait_for_selector(q1 + ".tblk.open", timeout=5000)
        tb = page.locator(q1 + ".tblk").first; cap = tb.locator(".tbl-cap")
        cell = tb.locator(".tbl-grid tr").nth(1).locator("td").nth(3)
        cell.click(); page.wait_for_timeout(100)
        assert tb.locator("[data-act='tbl'][data-p='bt']").get_attribute("aria-pressed") == "true"
        assert tb.locator("[data-act='tbl'][data-v='small']").get_attribute("aria-pressed") == "true"
        page.keyboard.press("End"); page.keyboard.type(", left to right", delay=20)
        cap.click(); page.keyboard.press("End"); page.keyboard.type(" Check them first.", delay=20)
        page.wait_for_timeout(300); page.locator(q1).screenshot(path=f"{OUT}/481-table-open.png")
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        body = exam()["items"][0]["variants"][0]["body"]; print(body)
        assert "\\toprule\n\\textbf{Chip}" in body and "\\midrule\n\\texttt{74LS04}" in body and "\\bottomrule\n\\end{tabular}" in body
        assert "(in the same order), left to right \\\\" in body
        assert "\\captionof{table}{The three chips you use in this pre-lab. Pin 14 is \\texttt{VCC} and pin 7 is \\texttt{GND} on all three. Check them first.}\n\\end{center}" in body
        assert "\\small\n\\begin{tabular}{@{}llll@{}}" in body
        assert "(write \\textasciitilde{} for NOT)" in body

        # The Row menu: insert a row below, then delete it; the Column menu: a width.
        tb.locator(".tbl-grid tr").nth(1).locator("td").first.click(); page.wait_for_timeout(100)
        assert tb.locator(".tbl-m[data-v='row']").inner_text().startswith("Row 2")
        tb.locator(".tbl-m[data-v='row']").click(); page.wait_for_timeout(150)
        page.screenshot(path=f"{OUT}/482-table-rowmenu.png"); page.locator(".fpop").screenshot(path=f"{OUT}/483-rowmenu.png")
        page.locator(".fpop [data-tm='row-below']").click(); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first; assert tb.locator(".tbl-grid tr").count() == 5
        tb.locator(".tbl-m[data-v='row']").click(); page.locator(".fpop [data-tm='row-del']").click(); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first; assert tb.locator(".tbl-grid tr").count() == 4
        tb.locator(".tbl-m[data-v='col']").click(); page.locator(".fpop [data-tm-in='w']").fill("2cm"); page.keyboard.press("Enter"); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first
        assert "w{l}{2cm}" in tb.get_attribute("data-meta").replace('\\"', '"') or '"w":"2cm"' in tb.get_attribute("data-meta"), tb.get_attribute("data-meta")
        tb.locator(".tbl-m[data-v='col']").click(); page.locator(".fpop [data-tm-in='w']").fill(""); page.keyboard.press("Enter"); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first

        # Booktabs off: \hline lines; on again: back to booktabs. Small off.
        tb.locator(".tbl-grid td").first.click()
        tb.locator("[data-act='tbl'][data-v='bt-off']").click(); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first
        assert tb.locator("[data-p='lines']").get_attribute("aria-pressed") == "true"
        tb.locator("[data-act='tbl'][data-v='bt-on']").click(); page.wait_for_timeout(200)
        tb = page.locator(q1 + ".tblk").first
        tb.locator("[data-act='tbl'][data-v='small']").click(); page.wait_for_timeout(200)
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        body = exam()["items"][0]["variants"][0]["body"]
        assert "\\begin{tabular}{@{}llll@{}}\n\\toprule" in body and "\\small" not in body and "Check them first." in body, body

        # Insert › Table: booktabs, a header row.
        cap.click(); page.keyboard.press("End")   # the cursor in the caption: the new table goes after this one
        page.locator(E + "button:has-text('Insert')").first.click(); page.locator(".fpop [data-pa='table']").click(); page.wait_for_timeout(300)
        page.keyboard.type("A", delay=20); page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        body = exam()["items"][0]["variants"][0]["body"]
        assert body.count("\\toprule") == 2 and "\\begin{tabular}{@{}lll@{}}" in body, body
    assert not errors, errors
    print("flow_tablecaps: OK")


if __name__ == "__main__":
    main()
