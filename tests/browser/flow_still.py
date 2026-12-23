r"""The Exam Builder keeps your place: clicking something to edit it doesn't move it, though the question before it closes
(its figures' source turns back into pictures) and its own opens; nor do the new page breaks after an edit. While
you're editing, compiling shows nothing over the page; when you've clicked away, it's covered.

    python tests/browser/flow_still.py
"""
import json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from flask import request
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns

FIG = "\\begin{center}\n\\begin{tikzpicture}\n" + "\n".join(f"  \\draw ({k},0) circle (0.4); % circle {k}" for k in range(9)) + "\n  \\draw (0,-3) -- (8,-3);\n\\end{tikzpicture}\n\\end{center}"
CODE = "\\begin{lstlisting}\nfor i in range(10):\n    print(i)\n\\end{lstlisting}"


def main():
    errors, slow = [], {"s": 0}
    srv = Server()

    @srv.app.before_request
    def pages():
        if request.path in ("/api/scans/pages", "/api/scans/tex-preview"):
            time.sleep(slow["s"])

    with srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"
        ex = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        for k, it in enumerate(ex["items"]):
            for v in it.get("variants") or []:
                v["body"] += f"\nBefore the figure {k}.\n" + (FIG if k % 2 else CODE + "\nBetween them.\n" + FIG) + f"\nAfter the figure {k}."
        srv.put("priv", {f"{off}/midterm/exam.json": json.dumps(ex)})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        page.wait_for_selector(E + "#sheet[data-pg-from='pdf']", timeout=90000); page.wait_for_timeout(1500)
        cover = page.locator(E + ".shell.compiling")

        qs = page.locator(E + ".blk.q")
        TOP = "() => { const r = document.createRange(); r.selectNodeContents(__n); return r.getBoundingClientRect().top; }"

        def text(k, words):
            """Click a line of question k's text, half way down the window: how far it moved while the button was down, and since."""
            x, y = qs.nth(k).locator(".ed.rich").first.evaluate("""(e, w) => {
              const t = document.createTreeWalker(e, 4); let n; while ((n = t.nextNode())) if (n.textContent.trim().startsWith(w)) break;
              window.__n = n; const r = document.createRange(); r.selectNodeContents(n);
              scrollBy(0, r.getBoundingClientRect().top - 450); const b = r.getBoundingClientRect(); return [b.left + 50, b.top + 10]; }""", words)
            page.wait_for_timeout(200); y0 = page.evaluate(TOP)
            page.mouse.move(x, y); page.mouse.down(); y1 = page.evaluate(TOP); page.mouse.up(); page.wait_for_timeout(900)
            return round(y1 - y0), round(page.evaluate(TOP) - y0)

        def figure(k):
            """The same for a figure: its source opens where its picture was."""
            f = qs.nth(k).locator(".rchip.block").first; f.evaluate("e => scrollBy(0, e.getBoundingClientRect().top - 450)"); page.wait_for_timeout(200)
            h = f.element_handle(); top = "e => (e.getClientRects().length ? e : e.nextElementSibling).getBoundingClientRect().top"
            y0 = h.evaluate(top); bx = h.bounding_box(); page.mouse.move(bx["x"] + 200, bx["y"] + 20)
            page.mouse.down(); y1 = h.evaluate(top); page.mouse.up(); page.wait_for_timeout(900)
            return round(y1 - y0), round(h.evaluate(top) - y0)

        body = lambda k: qs.nth(k).locator(".ed.rich").first.inner_text()
        for k, words in [(8, "After"), (6, "After"), (3, "Before"), (7, "After"), (2, "Before"), (5, "After"), (4, "Before")]:
            d = text(k, words); page.keyboard.type("XYZ"); page.wait_for_timeout(100)
            print(k, words, d); assert max(map(abs, d)) <= 2, "what you click stays where it is"
            assert "XYZ" in body(k), "and it's what you type in"
            for _ in range(3): page.keyboard.press("Backspace")
        for k in (2, 7, 5):
            d = figure(k); print(k, "figure", d); assert max(map(abs, d)) <= 2, "a figure too"

        # Typing: the page breaks come in behind you, with no cover, and the line you're on stays put.
        slow["s"] = 1.5
        text(6, "After"); page.keyboard.type(" More words."); y0 = page.evaluate(TOP)
        for _ in range(20):
            page.wait_for_timeout(200); assert not cover.count(), "no cover while you're editing"
        assert abs(page.evaluate(TOP) - y0) <= 2, (y0, page.evaluate(TOP))
        # Clicked away with something still to compile: covered.
        page.keyboard.type(" And more."); page.keyboard.press("Escape")
        expect(cover).to_have_count(1, timeout=8000); expect(cover).to_have_count(0, timeout=60000)
        b.close()
    assert not errors, errors
    print("flow_still: OK")


if __name__ == "__main__":
    main()
