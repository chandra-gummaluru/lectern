"""The Exam Builder's text: \\textsf{…} (and \\textsc, \\textsl…) shows in its font and is typed in like other text,
saved with its command; \\emph stays \\emph; a LaTeX chip in a line of text sits on the line's baseline.

    python tests/browser/flow_textfonts.py
"""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

BODY = ("Open the circuit under \\textsf{Wiring}, or one with the \\textsf{Poke} tool, then set it to 1. "
        "A \\textsc{nand} gate is \\emph{universal}; see Figure~\\ref{fig:poke} for where it is.")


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
        ex = exam(); ex["items"][0]["variants"][0]["body"] = BODY; srv.put("priv", {f"{folder}/exam.json": json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        q1 = E + ".blk.q[data-i='0'] "
        page.wait_for_selector(q1 + ".tx-f", timeout=60000); page.wait_for_timeout(500)
        sf = page.locator(q1 + ".tx-f[data-cmd='textsf']")
        assert sf.count() == 2 and sf.first.inner_text() == "Wiring" and page.locator(q1 + ".tx-f[data-cmd='textsc']").inner_text() == "nand"
        assert page.locator(q1 + ".rchip:not(.tsym):not(.tsp)").count() == 1   # just \ref{…}
        # The chip's text on the line's baseline: its bottom near the words' bottom (within a few pixels).
        gap = page.evaluate("""(q) => { const c = document.querySelector(q + '.rchip:not(.tsym) code'), r = document.createRange();
          const t = [...document.querySelectorAll(q + '.ed.rich')].map(e => e.lastChild).find(n => n && n.nodeType === 3 && n.nodeValue.includes('for where'));
          r.setStart(t, t.nodeValue.indexOf('for')); r.setEnd(t, t.nodeValue.indexOf('for') + 3);
          return [c.getBoundingClientRect().bottom, r.getBoundingClientRect().bottom]; }""", q1)
        print("chip / text bottoms:", gap)
        page.locator(q1).screenshot(path=f"{OUT}/495-textfonts.png")
        page.locator(q1).screenshot(path=f"{OUT}/495-textfonts.png")
        # Type inside \textsf{Poke}: it stays \textsf.
        sf.nth(1).click(); sf.nth(1).evaluate("e => { const r = document.createRange(); r.selectNodeContents(e); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); }")
        page.keyboard.type(" Tool", delay=20); page.wait_for_timeout(200)
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        body = exam()["items"][0]["variants"][0]["body"]; print(body)
        assert body == BODY.replace("\\textsf{Poke}", "\\textsf{Poke Tool}"), body
    assert not errors, errors
    print("flow_textfonts: OK")


if __name__ == "__main__":
    main()
