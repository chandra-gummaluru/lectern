r"""The LaTeX above the first page (Edit only), as code in three frames that fold: Packages (the preamble's lines that
only load packages), Preamble (its other lines, each kept in its place) and Macros. A package typed in the preamble moves
to Packages when you leave it, and the other way round. What's saved is still the preamble's text.

    python tests/browser/flow_packages.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

PRE = r"""\PassOptionsToPackage{dvipsnames}{xcolor}
\usepackage{array}
\usepackage[american]{circuitikz}
\usetikzlibrary{automata,positioning,arrows.meta}
% Signals in typewriter: maths letters
\newcommand{\sig}[1]{%
  \texttt{#1}}
\usepackage{multirow} % late"""


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"; path = f"{off}/midterm/exam.json"
        ex = json.loads(srv.text("priv", path)); ex["settings"]["preamble"] = PRE; srv.put("priv", {path: json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        page.wait_for_selector(E + "#sheet[data-pg-from='pdf']", timeout=90000)
        box = page.locator(E + "#lxbox"); tab = lambda k: page.click(E + f"#lxbox [data-act='ltx-tog'][data-v='{k}']")
        code = lambda k: page.locator(E + f"[data-lx='{k}'] textarea"); shown = lambda k: page.locator(E + f"[data-lx='{k}'] pre").inner_text().rstrip("\n")
        still = lambda: expect(page.locator(E + ".shell.compiling")).to_have_count(0, timeout=60000)

        def saved():
            page.keyboard.press("Control+s"); page.wait_for_timeout(2500); still()
            return json.loads(srv.text("priv", path))["settings"]["preamble"]

        assert "array, circuitikz, TikZ libraries, multirow" in box.inner_text() and not page.locator(E + "#lxbox textarea").count(), "folded at first"
        page.screenshot(path=f"{OUT}/459-latex-folded.png")
        tab("packages"); tab("preamble"); page.wait_for_timeout(200); page.screenshot(path=f"{OUT}/460-latex-open.png")
        pk = [l for l in PRE.split("\n") if l.startswith(("\\usepackage", "\\usetikz"))]
        assert code("packages").input_value() == "\n".join(pk) == shown("packages"), code("packages").input_value()
        assert code("preamble").input_value() == "\n".join(l for l in PRE.split("\n") if l not in pk) == shown("preamble")
        # Changed, removed and added: each line keeps its place among the preamble's; a new one follows the one before it.
        code("packages").fill("\n".join([pk[1].replace("american", "european"), pk[2], "\\usepackage{siunitx}", pk[3]])); code("packages").blur()
        want = PRE.replace(pk[0] + "\n", "").replace("american", "european").replace(pk[2], pk[2] + "\n\\usepackage{siunitx}")
        page.wait_for_timeout(1500); still(); got = saved(); assert got == want, got
        # Saved half way through a line: it stays where you're typing it.
        code("packages").click(); page.keyboard.press("Control+End"); page.keyboard.press("Enter"); page.keyboard.type("\\usepackage{can")
        page.keyboard.press("Control+s"); page.wait_for_timeout(2500); page.keyboard.type("cel}")
        assert code("packages").input_value().endswith("\\usepackage{cancel}") and "can" not in code("preamble").input_value()
        # Something else typed there goes to the preamble, and a package typed in the preamble comes here.
        page.keyboard.press("Enter"); page.keyboard.type("\\setlength{\\parskip}{3pt}"); page.keyboard.press("Escape")
        assert code("packages").input_value().endswith("{cancel}") and code("preamble").input_value().endswith("{3pt}")
        page.wait_for_timeout(1500); still()
        code("preamble").click(); page.keyboard.press("Control+Home"); page.keyboard.type("\\usepackage{bm}"); page.keyboard.press("Enter"); page.keyboard.press("Escape")
        assert code("packages").input_value().startswith("\\usepackage{bm}\n") and "bm" not in code("preamble").input_value()
        page.wait_for_timeout(1500); still(); got = saved(); assert got == "\\usepackage{bm}\n" + want + "\n\\usepackage{cancel}\n\\setlength{\\parskip}{3pt}", got
        # Tab indents, Save keeps the cursor there, the macros are counted.
        tab("macros"); page.keyboard.type("\\newcommand{\\RR}{\\mathbb{R}}"); page.keyboard.press("Enter"); page.keyboard.press("Tab"); page.keyboard.type("% 50\\% & <b>")
        page.keyboard.press("Control+s"); page.wait_for_timeout(2500); page.keyboard.type("!")
        assert code("macros").input_value() == "\\newcommand{\\RR}{\\mathbb{R}}\n  % 50\\% & <b>!" == shown("macros")
        # Not in a preview; how it was left is remembered.
        page.locator(E + "#side button:has-text('Student')").click(); expect(box).to_be_hidden()
        page.locator(E + "#side button:has-text('Edit')").first.click(); expect(code("macros")).to_be_visible()
        tab("macros"); expect(code("macros")).to_have_count(0); assert "1 macro" in box.inner_text()
        b.close()
    assert not errors, errors
    print("flow_packages: OK")


if __name__ == "__main__":
    main()
