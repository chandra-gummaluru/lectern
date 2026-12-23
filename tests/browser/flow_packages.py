r"""The LaTeX above the first page (Edit only), in three frames that fold: Packages, Preamble and Macros. The packages: a list. Each line that only loads packages is a row (its options,
what it's for), changed, removed or added there; every other line is in Preamble, in its place. What's saved is
still the preamble's text, unchanged where nothing was changed.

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
        assert "array, circuitikz, TikZ libraries, multirow" in box.inner_text() and not page.locator(E + ".pk-row").count(), "folded at first"
        page.screenshot(path=f"{OUT}/459-latex-folded.png")
        tab("packages")
        rows = page.locator(E + ".pk-row"); rest = page.locator(E + "#sd-rest"); names = lambda: rows.locator("b").all_inner_texts()

        def saved():
            page.keyboard.press("Control+s"); page.wait_for_timeout(2500); expect(page.locator(E + ".shell.compiling")).to_have_count(0, timeout=60000)
            return json.loads(srv.text("priv", path))["settings"]["preamble"]

        assert names() == ["array", "circuitikz", "TikZ libraries", "multirow"], names()
        assert rows.nth(1).locator("i").inner_text() == "american"
        page.wait_for_timeout(200); page.screenshot(path=f"{OUT}/460-packages.png")
        tab("preamble"); page.screenshot(path=f"{OUT}/462-preamble.png")
        assert "usepackage" not in rest.input_value() and rest.input_value().startswith("\\PassOptionsToPackage"), rest.input_value()
        assert page.locator(E + ".ltx-in pre").inner_text().rstrip("\n") == rest.input_value(), "the coloured code is the code"
        assert page.locator(E + ".ltx-in pre i").count() == 2, "comments"
        # Add one, with an option; it goes after the last.
        page.click(E + ".pk-add"); page.wait_for_timeout(150); page.screenshot(path=f"{OUT}/461-package-add.png")
        page.click(".fpop [data-v='siunitx']"); page.keyboard.type("per-mode=symbol"); page.keyboard.press("Enter")
        expect(rows).to_have_count(5); assert names()[-1] == "siunitx"
        # A TikZ library joins the ones there; one already there isn't added twice.
        page.click(E + ".pk-add"); page.click(".fpop [data-v='lib']"); page.keyboard.type("calc, automata"); page.keyboard.press("Enter")
        expect(rows.nth(2)).to_contain_text("automata, positioning, arrows.meta, calc")
        # Change an option; remove one; Esc changes nothing.
        rows.nth(1).locator(".pk-main").click(); page.locator(".fpop [data-pk='opts']").fill("european"); page.click(".fpop [data-pa='done']")
        assert rows.nth(1).locator("i").inner_text() == "european"
        rows.nth(0).locator(".pk-main").click(); page.locator(".fpop [data-pk='names']").fill("nope"); page.keyboard.press("Escape"); assert names()[0] == "array"
        rows.nth(0).hover(); rows.nth(0).locator(".pk-x").click(); expect(rows).to_have_count(4)
        want = PRE.replace("\\usepackage{array}\n", "").replace("american", "european").replace("arrows.meta", "arrows.meta,calc") + "\n\\usepackage[per-mode=symbol]{siunitx}"
        got = saved(); assert got == want, got
        # The rest: typed in place; a \usepackage pasted there joins the list, where it was.
        rest.fill(rest.input_value().replace("% Signals in typewriter: maths letters", "% Signals\n\\usepackage{cancel}")); rest.blur(); assert "cancel" not in rest.input_value()
        expect(rows).to_have_count(5); assert "cancel" in names()
        got = saved(); assert got == want.replace("% Signals in typewriter: maths letters", "% Signals\n\\usepackage{cancel}"), got
        # Typing straight in: Tab indents, Save keeps the cursor there, the macros work on the page.
        expect(page.locator(E + ".shell.compiling")).to_have_count(0, timeout=60000)
        tab("macros"); page.keyboard.type("\\newcommand{\\RR}{\\mathbb{R}}"); page.keyboard.press("Enter"); page.keyboard.press("Tab"); page.keyboard.type("% 50\\% & <b>")
        page.keyboard.press("Control+s"); page.wait_for_timeout(2500); page.keyboard.type("!")
        mac = page.locator(E + "textarea[data-set='macros']"); assert mac.input_value() == "\\newcommand{\\RR}{\\mathbb{R}}\n  % 50\\% & <b>!", mac.input_value()
        assert page.locator(E + "[data-lx='macros'] pre").inner_text().rstrip("\n") == mac.input_value() and "1 macro" in box.inner_text()
        # Not in a preview; how it was left is remembered.
        page.locator(E + "#side button:has-text('Student')").click(); expect(box).to_be_hidden()
        page.locator(E + "#side button:has-text('Edit')").first.click(); expect(mac).to_be_visible()
        tab("macros"); expect(mac).to_have_count(0)
        b.close()
    assert not errors, errors
    print("flow_packages: OK")


if __name__ == "__main__":
    main()
