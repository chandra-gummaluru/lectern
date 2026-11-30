"""The Exam Builder's LaTeX chips, drawn: a question with a circuitikz circuit in it shows the circuit (typeset by the
server with the exam's preamble), clicking it still opens its LaTeX, and LaTeX that doesn't compile keeps its chip
and says why.

    python tests/browser/flow_texpreview.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

CIRCUIT = r"""\begin{center}
\begin{circuitikz}
\draw (0,0) node[nor port] (n1) {} (0,-2) node[nor port] (n2) {} (2.5,-1) node[nor port] (n3) {};
\draw (n1.out) -| (n3.in 1) (n2.out) -| (n3.in 2);
\draw (n1.in 1) -- ++(-0.6,0) node[left]{$A$} (n1.in 2) -- ++(-0.6,0) node[left]{$A$};
\draw (n2.in 1) -- ++(-0.6,0) node[left]{$B$} (n2.in 2) -- ++(-0.6,0) node[left]{$B$};
\draw (n3.out) -- ++(0.6,0) node[right]{$Y$};
\end{circuitikz}
\end{center}"""


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account()
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]
        off = f"demo101/{term}"
        ex = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        ex["settings"]["preamble"] = r"\usepackage{circuitikz}"
        v = ex["items"][0]["variants"][0]
        v["body"] = "By De Morgan's law, this circuit is equivalent to a single:\n" + CIRCUIT
        v2 = ex["items"][1]["variants"][0]
        v2["body"] = v2["body"] + "\n" + r"\begin{tabular}{cc}\oops 1 & 2\end{tabular}"   # doesn't compile
        srv.put("priv", {f"{off}/midterm/exam.json": json.dumps(ex)})

        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "   # (reload: Lectern lists the new offering)
        page.wait_for_selector(E + ".rchip.block.pv img", timeout=60000)
        img = page.locator(E + ".rchip.block.pv img").first
        box = img.bounding_box(); print("picture:", box)
        assert box and box["width"] > 150 and box["height"] > 60
        bad = page.locator(E + ".rchip.block.pv-bad")
        expect(bad).to_have_count(1, timeout=60000)
        print("the one that doesn't compile:", bad.get_attribute("title"))
        assert "oops" in bad.get_attribute("title") or "Undefined" in bad.get_attribute("title")
        page.locator(E + ".rchip.block.pv").first.scroll_into_view_if_needed()
        page.screenshot(path=f"{OUT}/420-tex-preview.png", full_page=False)
        # Clicking the picture opens its LaTeX, as the chip did.
        page.locator(E + ".rchip.block.pv").first.click()
        # Its source opens right under it, on the page; the figure above is drawn again as you type. Done closes it.
        chip = E + ".rchip.block.pv"
        page.wait_for_selector(E + ".texed-in textarea")
        src = page.input_value(E + ".texed-in textarea")
        assert "circuitikz" in src and page.locator(E + ".texed-gut span").count() == len(src.split("\n"))
        page.screenshot(path=f"{OUT}/421-tex-edit.png", full_page=False)
        page.click(E + ".texed-in textarea"); page.keyboard.press("Control+End"); page.keyboard.type("\n% a comment"); page.wait_for_timeout(900)
        assert "% a comment" in page.locator(E + ".rchip.block").first.get_attribute("data-src"), "as you type"
        page.click(E + ".texed-done"); page.wait_for_timeout(300)
        assert not page.locator(E + ".texed-in").count()
        page.keyboard.press("Control+s"); page.wait_for_timeout(2000)
        page.locator(E + ".rchip.block.pv").first.click(); page.wait_for_selector(E + ".texed-in textarea")
        page.keyboard.press("Escape"); page.wait_for_timeout(200)
        assert not page.locator(E + ".texed-in").count(), "Esc closes it"
        b.close()
    assert not errors, errors
    print("flow_texpreview: OK")


if __name__ == "__main__":
    main()
