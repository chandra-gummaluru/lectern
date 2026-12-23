"""The Exam Builder's subfigures: a figure's "+ Image" puts a second image beside it, each with its own caption "(a) …";
the layout switches between side by side, stacked and a grid (so many across); an image is replaced or removed (one
left: a single figure again); Save writes subcaption's subfigures (\\captionsetup{type=figure}, \\hfill in a row,
\\par\\medskip between rows, \\caption).

    python tests/browser/flow_subfigures.py
"""
import io, json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from PIL import Image
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns


def png(rgb, size=(300, 200)):
    b = io.BytesIO(); Image.new("RGB", size, rgb).save(b, "PNG"); return b.getvalue()


FIG = ("\\begin{center}\\begin{minipage}{\\linewidth}\\centering\n\\includegraphics[width=0.6\\linewidth]{figures/red.png}\n"
       "\\captionof{figure}{The circuit, three ways.}\n\\end{minipage}\\end{center}")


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
        body = lambda: exam()["items"][0]["variants"][0]["body"]
        ex = exam(); ex["items"][0]["variants"][0]["body"] = "Compare the three.\n" + FIG
        srv.put("priv", {f"{folder}/exam.json": json.dumps(ex), f"{folder}/figures/red.png": png((220, 50, 50)),
                         f"{folder}/figures/green.png": png((40, 160, 70)), f"{folder}/figures/blue.png": png((40, 80, 220))})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        q1 = E + ".blk.q[data-i='0'] "
        page.wait_for_selector(q1 + ".figblk .fg-img > img", timeout=60000); page.wait_for_timeout(500)
        fig = lambda: page.locator(q1 + ".figblk").first

        def pick(name):   # the figure picker: an image in figures/
            page.wait_for_selector(f".modal [data-p$='/figures/{name}'], [data-p$='/figures/{name}']", timeout=10000)
            page.locator(f"[data-p$='/figures/{name}']").first.click(); page.wait_for_timeout(300)

        fig().locator(".fg-cap").click(); page.wait_for_timeout(200); fig().hover()
        fig().locator("[data-act='figadd']").click(); pick("green.png")
        f = fig(); assert "multi" in f.get_attribute("class") and f.locator(".fg-sub").count() == 2 and f.get_attribute("data-cols") == "2"
        assert f.get_attribute("data-sw") == "0.48" and "The circuit" in f.locator(":scope > .fg-cap").inner_text()

        # Their captions: (a) and (b).
        f.hover(); f.locator(".fg-scap").nth(0).click(); page.keyboard.type("Red", delay=20)
        f.locator(".fg-scap").nth(1).click(); page.keyboard.type("Green", delay=20)
        assert "(a)" in f.locator(".fg-scap").nth(0).evaluate("e => getComputedStyle(e, '::before').content") or "counter" in f.locator(".fg-scap").nth(0).evaluate("e => getComputedStyle(e, '::before').content")
        f.hover(); page.wait_for_timeout(150); page.locator(q1).screenshot(path=f"{OUT}/490-subfig-row.png")

        # A third (side by side: three across), then a grid (2 across), then stacked.
        f.locator("[data-act='figadd']").click(); pick("blue.png")
        f = fig(); assert f.locator(".fg-sub").count() == 3 and f.get_attribute("data-cols") == "3" and f.get_attribute("data-sw") == "0.32"
        f.hover(); f.locator("[data-act='figlayout'][data-v='grid']").click(); page.wait_for_timeout(200)
        f = fig(); f.hover(); assert f.get_attribute("data-cols") == "2" and f.locator(".fg-row").count() == 2 and "2 across" in f.locator(".fg-cols").inner_text()
        f.hover(); page.wait_for_timeout(150); page.locator(q1).screenshot(path=f"{OUT}/491-subfig-grid.png")
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        t = body(); print(t)
        assert "\\begin{center}\\begin{minipage}{\\linewidth}\\centering\\captionsetup{type=figure}\n\\begin{subfigure}[t]{0.48\\linewidth}\\centering\n\\includegraphics[width=\\linewidth]{figures/red.png}\n\\caption{Red}\n\\end{subfigure}\\hfill\n" in t
        assert "\\caption{Green}\n\\end{subfigure}\n\\par\\medskip\n\\begin{subfigure}[t]{0.48\\linewidth}\\centering\n\\includegraphics[width=\\linewidth]{figures/blue.png}\n\\end{subfigure}\n\\caption{The circuit, three ways.}\n\\end{minipage}\\end{center}" in t

        f.hover(); f.locator("[data-act='figlayout'][data-v='col']").click(); page.wait_for_timeout(200)
        f = fig(); assert f.get_attribute("data-cols") == "1" and f.get_attribute("data-sw") == "0.6" and f.locator(".fg-row").count() == 3
        # Drag the middle one's right side in: every image narrower.
        sub = f.locator(".fg-sub").nth(1); sub.hover(); h = sub.locator(".fg-h.r").bounding_box(); line = f.locator(".fg-rows").bounding_box()["width"]
        page.mouse.move(h["x"] + 4, h["y"] + 10); page.mouse.down(); page.mouse.move(h["x"] + 4 - line * 0.1, h["y"] + 10, steps=6); page.mouse.up(); page.wait_for_timeout(200)
        assert fig().get_attribute("data-sw") == "0.4", fig().get_attribute("data-sw")
        page.locator(q1).screenshot(path=f"{OUT}/492-subfig-stacked.png")

        # Replace the third, remove two: a single figure again, its caption kept.
        f = fig(); f.locator(".fg-sub").nth(2).hover(); f.locator(".fg-sub").nth(2).locator("[data-act='figsubrep']").click(); pick("red.png")
        f = fig(); assert f.locator(".fg-sub").nth(2).get_attribute("data-path") == "figures/red.png"
        f.locator(".fg-sub").nth(0).hover(); f.locator(".fg-sub").nth(0).locator("[data-act='figsubdel']").click(); page.wait_for_timeout(150)
        f = fig(); assert f.locator(".fg-sub").count() == 2
        f.locator(".fg-sub").nth(0).hover(); f.locator(".fg-sub").nth(0).locator("[data-act='figsubdel']").click(); page.wait_for_timeout(150)
        f = fig(); assert "multi" not in f.get_attribute("class") and f.get_attribute("data-path") == "figures/red.png"
        page.keyboard.press("Control+s"); page.wait_for_timeout(3000)
        t = body(); assert "\\includegraphics[width=0.5\\linewidth]{figures/red.png}\n\\captionof{figure}{The circuit, three ways.}" in t, t
    assert not errors, errors
    print("flow_subfigures: OK")


if __name__ == "__main__":
    main()
