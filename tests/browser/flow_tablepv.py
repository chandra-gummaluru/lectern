"""The Exam Builder's tables set at a size: a table with \\small (or \\centering, \\arraystretch…) before it, with or
without { } around both, is one block drawn as a picture at that size, and its LaTeX comes back unchanged when the
question is saved (a { } group used to become text, saved as \\{ … \\}).

    python tests/browser/flow_tablepv.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

T = r"""\begin{tabularx}{\linewidth}{@{}l l X r@{}}
\toprule
\textbf{Item} & \textbf{When} & \textbf{What you do} & \textbf{Marks} \\
\midrule
Prelab & Before & Answer the questions & 2 \\
Demo & In lab & Show the TA & 3 \\
\midrule
\multicolumn{3}{@{}l}{\textbf{Total}} & \textbf{5} \\
\bottomrule
\end{tabularx}"""
CASES = ["{\\small\n" + T + "\n}", "\\small\n" + T, T]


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
        ex["settings"]["preamble"] = r"\usepackage{tabularx}"
        for k, src in enumerate(CASES):
            ex["items"][k]["variants"][0]["body"] = f"Table {k + 1}:\n" + src
        srv.put("priv", {f"{off}/midterm/exam.json": json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        expect(page.locator(E + ".rchip.block.pv img")).to_have_count(3, timeout=90000)
        srcs = [c.get_attribute("data-src") for c in page.locator(E + ".rchip").all()]
        print("chips:", [s[:24] for s in srcs])
        assert srcs[:3] == CASES, "each table is one chip, with what's set before it, and no other TeX chips"
        widths = [page.locator(E + ".rchip.block.pv img").nth(k).bounding_box()["height"] for k in range(3)]
        print("picture heights:", widths)
        assert widths[0] < widths[2] and widths[1] < widths[2], "\\small draws smaller"
        page.locator(E + ".rchip.block").first.scroll_into_view_if_needed(); page.wait_for_timeout(300)
        page.screenshot(path=f"{OUT}/425-table-preview.png")
        # Change each question's text, so its LaTeX is written again from the page, and save.
        for k in range(3):
            page.locator(E + f".blk.q[data-i='{k}'] .ed.rich").first.get_by_text(f"Table {k + 1}:").click()
            page.wait_for_timeout(300); page.keyboard.press("Home"); page.keyboard.type("A ")
            page.keyboard.press("Escape"); page.wait_for_timeout(300)
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        ex2 = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        for k, src in enumerate(CASES):
            body = ex2["items"][k]["variants"][0]["body"]
            print(repr(body[:40]))
            assert body.endswith(":\n" + src), body
        b.close()
    assert not errors, errors
    print("flow_tablepv: OK")


if __name__ == "__main__":
    main()
