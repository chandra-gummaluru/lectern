r"""Exam Settings › LaTeX: the preamble's packages as a list. Each line that only loads packages is a row (its options,
what it's for), changed, removed or added there; every other line stays in Other LaTeX, in its place. What's saved is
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
        page.click(E + ".sd-sec[data-v='settings']")
        rows = page.locator(E + ".pk-row"); rest = page.locator(E + "#sd-rest"); names = lambda: rows.locator("b").all_inner_texts()

        def saved():
            page.keyboard.press("Control+s"); page.wait_for_timeout(2500)
            return json.loads(srv.text("priv", path))["settings"]["preamble"]

        assert names() == ["array", "circuitikz", "TikZ libraries", "multirow"], names()
        assert rows.nth(1).locator("i").inner_text() == "american"
        assert "usepackage" not in rest.input_value() and rest.input_value().startswith("\\PassOptionsToPackage"), rest.input_value()
        page.locator(E + "#sd-pre").scroll_into_view_if_needed(); page.wait_for_timeout(300); page.screenshot(path=f"{OUT}/460-packages.png")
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
        rest.fill(rest.input_value().replace("% Signals in typewriter: maths letters", "% Signals\n\\usepackage{cancel}")); rows.nth(0).locator(".pk-main").focus()
        expect(rows).to_have_count(5); assert "cancel" in names() and "cancel" not in rest.input_value()
        got = saved(); assert got == want.replace("% Signals in typewriter: maths letters", "% Signals\n\\usepackage{cancel}"), got
        b.close()
    assert not errors, errors
    print("flow_packages: OK")


if __name__ == "__main__":
    main()
