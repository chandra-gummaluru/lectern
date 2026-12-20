"""The Exam Builder's Figure block: an image centred on the line with its caption under it (\\captionof{figure}),
edited in place instead of as LaTeX. A saved one shows its picture (read from the exam's folder) and numbered caption;
its sides drag to size it (a share of the line); its width menu, the caption typed in place (maths and bold too);
Enter leaves the caption; Insert › Image makes a new one; Save writes the same LaTeX back.

    python tests/browser/flow_figures.py
"""
import io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

FIG = ("\\begin{center}\\begin{minipage}{\\linewidth}\\centering\n\\includegraphics[width=0.8\\linewidth]{figures/logisim-window.png}\n"
       "\\captionof{figure}{The \\textit{Logisim} window: (1) the toolbar, with the Poke tool first; (2) the circuit.}\n\\end{minipage}\\end{center}")


def window_png():
    im = Image.new("RGB", (900, 560), (245, 245, 245)); d = ImageDraw.Draw(im)
    d.rectangle([0, 0, 899, 40], fill=(220, 222, 226)); d.rectangle([0, 40, 180, 559], fill=(232, 234, 238))
    for i in range(7): d.rectangle([10 + i * 34, 8, 36 + i * 34, 32], outline=(90, 90, 90), width=2)
    d.rectangle([380, 220, 460, 300], outline=(20, 20, 20), width=3); d.line([300, 240, 380, 240], fill=(0, 140, 0), width=3)
    d.line([300, 280, 380, 280], fill=(0, 140, 0), width=3); d.line([460, 260, 560, 260], fill=(0, 140, 0), width=3)
    b = io.BytesIO(); im.save(b, "PNG"); return b.getvalue()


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
        ex = exam(); body0 = "To put a schematic in your report, use File $\\to$ Export Image.\n" + FIG
        ex["items"][0]["variants"][0]["body"] = body0
        srv.put("priv", {f"{folder}/exam.json": json.dumps(ex), f"{folder}/figures/logisim-window.png": window_png()})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        q1 = E + ".blk.q[data-i='0'] "
        page.wait_for_selector(q1 + ".figblk .fg-img > img", timeout=60000); page.wait_for_timeout(600)
        fig = page.locator(q1 + ".figblk").first
        cap = fig.locator(".fg-cap")
        print("caption:", cap.inner_text())
        assert "Logisim" in cap.inner_text() and cap.locator("i").count() == 1
        before = cap.evaluate("e => getComputedStyle(e, '::before').content"); print("numbered:", before); assert "Figure" in before
        fig.scroll_into_view_if_needed(); fig.screenshot(path=f"{OUT}/470-figure.png")

        # Select Q1 and point at the figure: its handles and bar.
        cap.click(); page.wait_for_timeout(300)
        fig.hover(); page.wait_for_timeout(200)
        assert fig.locator(".fg-h.r").is_visible() and fig.locator("[data-act='figw']").inner_text() == "80%"
        page.locator(q1).screenshot(path=f"{OUT}/471-figure-hover.png")

        # Drag its right side in: narrower, in 5% steps.
        h = fig.locator(".fg-h.r").bounding_box(); line = fig.bounding_box()["width"]
        page.mouse.move(h["x"] + 4, h["y"] + 19); page.mouse.down()
        page.mouse.move(h["x"] + 4 - line * 0.15, h["y"] + 19, steps=8); page.mouse.up(); page.wait_for_timeout(200)
        w = fig.get_attribute("data-w"); print("dragged to:", w); assert w == "0.5", w
        # The width menu: 75%.
        fig.hover(); fig.locator("[data-act='figw']").click(); page.locator(".fpop [data-pa='figw'][data-v='0.75']").click()
        assert fig.get_attribute("data-w") == "0.75"

        # Type at the end of the caption, with maths; Enter goes on after the figure.
        cap.click(); page.keyboard.press("End"); page.keyboard.type(" Click a gate to see $x$ here.", delay=40); page.wait_for_timeout(200)
        page.keyboard.press("Enter"); page.keyboard.type("Then save it."); page.wait_for_timeout(300)
        page.locator(q1).screenshot(path=f"{OUT}/472-figure-edited.png")

        # Insert › Image (the toolbar's image button): a new figure with an empty caption, after this one.
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        body = exam()["items"][0]["variants"][0]["body"]; print("saved:\n" + body)
        assert "\\includegraphics[width=0.75\\linewidth]{figures/logisim-window.png}" in body
        assert "\\captionof{figure}{The \\textit{Logisim} window: (1) the toolbar, with the Poke tool first; (2) the circuit. Click a gate to see $x$ here.}" in body
        assert body.rstrip().endswith("\\end{minipage}\\end{center}\nThen save it."), body[-120:]

        # Unchanged, it saves exactly as it was.
        ex = exam(); ex["items"][0]["variants"][0]["body"] = body0; srv.put("priv", {f"{folder}/exam.json": json.dumps(ex)})
        page.reload(); page.wait_for_selector(q1 + ".figblk .fg-img > img", timeout=60000)
        page.locator(q1 + ".figblk .fg-cap").click(); page.keyboard.press("End"); page.keyboard.type(" "); page.keyboard.press("Backspace")
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        assert FIG in exam()["items"][0]["variants"][0]["body"], exam()["items"][0]["variants"][0]["body"]

    assert not errors, errors
    print("flow_figures: OK")


if __name__ == "__main__":
    main()
