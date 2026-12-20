"""The Exam Builder's Files panel (the exam's figures/ folder): upload several images, Insert one at the cursor in a
question, drop one onto a question's text, see where each is used, Save (they upload; previews from Lectern), Replace
one under the same name, remove one that's used (a warning; Keep undoes it) and one that isn't (gone on Save), and
the student PDF shows the replaced image. Then Exam Settings › Upload JSON or ZIP with a zipped exam folder (its
exam.json and figures/): the script is replaced and its image waits in Files, to upload on Save.

    python tests/browser/flow_files.py
"""
import base64, io, json, os, sys, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
import pypdfium2 as pdfium
from PIL import Image
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns


def png(rgb, size=(120, 80)):
    b = io.BytesIO(); Image.new("RGB", size, rgb).save(b, "PNG"); return b.getvalue()


BLUE, GREEN, RED = png((40, 90, 220)), png((30, 160, 60)), png((230, 20, 20))
END = """e => { const r = document.createRange(); r.selectNodeContents(e); r.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(r); }"""
# Drops a PNG (base64) onto the middle of an element, as a file dragged from the computer.
DROP = """([e, name, b64]) => { const bin = atob(b64), u = Uint8Array.from(bin, c => c.charCodeAt(0));
  const dt = new DataTransfer(); dt.items.add(new File([u], name, { type: "image/png" }));
  const r = e.getBoundingClientRect(), at = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + r.height / 2 };
  e.dispatchEvent(new DragEvent("dragover", at)); e.dispatchEvent(new DragEvent("drop", at)); }"""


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
        saved = lambda: sorted(e["path"] for e in srv.repo("priv").walk() if e["type"] == "blob" and e["path"].startswith(f"{folder}/figures/"))
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        page.wait_for_selector(E + ".sd-sec[data-v='files']", timeout=60000)
        page.click(E + ".sd-sec[data-v='files']")
        F = E + ".sd-files "; rows = F + ".fl-row"
        page.wait_for_selector(F + ".fl-msg:has-text('No images yet')")
        row = lambda name: page.locator(rows, has=page.locator(f".fl-txt b:text-is('{name}')"))
        line = lambda name: row(name).locator("small").inner_text()

        # Upload two at once (a .gif is refused: LaTeX can't include it).
        page.set_input_files(F + "#fl-file", files=[{"name": "circuit diagram.png", "mimeType": "image/png", "buffer": BLUE},
                                                    {"name": "waves.png", "mimeType": "image/png", "buffer": GREEN},
                                                    {"name": "anim.gif", "mimeType": "image/gif", "buffer": b"GIF89a"}])
        page.wait_for_timeout(200)
        assert page.locator(rows).count() == 2, page.locator(rows).count()
        print("waiting:", line("circuit-diagram.png")); assert line("circuit-diagram.png").startswith("Uploads when you save") and "Not used" in line("circuit-diagram.png")
        assert page.locator(E + ".sd-sec[data-v='files'] .sd-meta").inner_text() == "2 images"

        # Insert one at the cursor in Q1's text; drop the other onto Q2's.
        q1 = E + ".blk.q[data-i='0'] .q-body"; page.locator(q1).click(); page.locator(q1).evaluate(END)
        row("circuit-diagram.png").locator("[data-act='fl-ins']").click(); page.wait_for_timeout(200)
        assert "Used in Q1" in line("circuit-diagram.png"), line("circuit-diagram.png")
        q2 = E + ".blk.q[data-i='1'] .q-body"; page.locator(q2).click()
        page.evaluate(DROP, [page.locator(q2).element_handle(), "Wave Form.png", base64.b64encode(GREEN).decode()]); page.wait_for_timeout(300)
        assert "Used in Q2" in line("Wave-Form.png"), line("Wave-Form.png")
        page.screenshot(path=f"{OUT}/460-files-waiting.png")

        # Save: all three go up (one isn't used yet: it's kept all the same); previews come back from Lectern.
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        figs = saved(); print("saved:", figs)
        assert figs == [f"{folder}/figures/{n}" for n in ("Wave-Form.png", "circuit-diagram.png", "waves.png")], figs
        ex = exam()
        assert "\\begin{center}\n\\includegraphics[width=0.5\\linewidth]{figures/circuit-diagram.png}\n\\end{center}" in ex["items"][0]["variants"][0]["body"]   # a Figure block
        assert "{figures/Wave-Form.png}" in json.dumps(ex["items"][1])
        page.wait_for_selector(rows + " .fl-pic img", timeout=10000); page.wait_for_timeout(500)
        assert page.locator(rows + " .fl-pic img").count() == 3
        assert line("waves.png").endswith("Not used"), line("waves.png")

        # Replace the one in Q1 with a red one, under the same name.
        with page.expect_file_chooser() as fc: row("circuit-diagram.png").locator("[data-act='fl-rep']").click()
        fc.value.set_files(files=[{"name": "new.png", "mimeType": "image/png", "buffer": RED}]); page.wait_for_timeout(200)
        assert line("circuit-diagram.png").startswith("Replaced when you save")

        # Remove the one used in Q2: a warning; Cancel, then Remove and Keep. Remove the unused one for real.
        row("Wave-Form.png").locator("[data-act='fl-rm']").click()
        page.wait_for_selector(".modal:has-text('used in Q2')"); page.click("#rm-no")
        row("Wave-Form.png").locator("[data-act='fl-rm']").click(); page.click("#rm-yes"); page.wait_for_timeout(150)
        assert line("Wave-Form.png").startswith("Removed when you save"), line("Wave-Form.png")
        row("Wave-Form.png").locator("[data-act='fl-keep']").click(); page.wait_for_timeout(150)
        assert "Used in Q2" in line("Wave-Form.png")
        row("waves.png").locator("[data-act='fl-rm']").click(); page.wait_for_timeout(150)
        assert line("waves.png") == "Removed when you save"
        page.screenshot(path=f"{OUT}/461-files-changes.png")
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        figs = saved(); print("after:", figs)
        assert figs == [f"{folder}/figures/{n}" for n in ("Wave-Form.png", "circuit-diagram.png")], figs
        assert srv.repo("priv").read(f"{folder}/figures/circuit-diagram.png") == RED
        assert page.locator(rows).count() == 2

        # The student PDF has the red image (Q1) and the green one (Q2).
        r = page.request.get(srv.base + f"api/scans/pdf?offering={off}&exam=midterm&doc=student", headers={"X-Lectern": "1"})
        assert r.ok, r.text()
        doc = pdfium.PdfDocument(io.BytesIO(r.body())); red = green = 0
        for i in range(len(doc)):
            img = doc[i].render(scale=1).to_pil().convert("RGB")
            for px in img.get_flattened_data():
                red += abs(px[0] - 230) < 12 and px[1] < 40 and px[2] < 40
                green += abs(px[0] - 30) < 12 and abs(px[1] - 160) < 12 and abs(px[2] - 60) < 12
        print("red, green pixels in the PDF:", red, green); assert red > 1000 and green > 1000
        page.locator(F).screenshot(path=f"{OUT}/462-files-saved.png")

        # A zipped exam folder, as Windows or a Mac makes one (deflated, with a __MACOSX folder alongside).
        ex = exam(); ex["settings"]["title"] = "Zipped Midterm"
        ex["items"][0]["variants"][0]["body"] = "Look at the plot. \\includegraphics[width=0.5\\linewidth]{figures/plot.png}"
        z = io.BytesIO()
        with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("quiz2/exam.json", json.dumps(ex)); zf.writestr("quiz2/figures/plot.png", BLUE)
            zf.writestr("quiz2/figures/notes.txt", "not an image"); zf.writestr("__MACOSX/quiz2/._exam.json", "junk")
        if not page.locator(E + "[data-act='up-json']").count(): page.click(E + ".sd-sec[data-v='settings']")
        with page.expect_file_chooser() as fc: page.click(E + "[data-act='up-json']")
        fc.value.set_files(files=[{"name": "quiz2.zip", "mimeType": "application/zip", "buffer": z.getvalue()}]); page.wait_for_timeout(800)
        msg = page.locator(E + "#toast-root").inner_text(); print("zip:", msg)
        assert "Uploaded quiz2.zip: the script and 1 image" in msg, msg
        assert "Zipped Midterm" in page.locator(E + "#sd-head").inner_text()
        assert line("plot.png").startswith("Uploads when you save") and "Used in Q1" in line("plot.png"), line("plot.png")
        bad = io.BytesIO(); zipfile.ZipFile(bad, "w").writestr("readme.txt", "hi")
        with page.expect_file_chooser() as fc: page.click(E + "[data-act='up-json']")
        fc.value.set_files(files=[{"name": "other.zip", "mimeType": "application/zip", "buffer": bad.getvalue()}]); page.wait_for_timeout(500)
        assert "no exam.json in it. Nothing was changed" in page.locator(E + "#toast-root").inner_text()
        page.keyboard.press("Control+s"); page.wait_for_timeout(4000)
        assert exam()["settings"]["title"] == "Zipped Midterm"
        assert srv.repo("priv").read(f"{folder}/figures/plot.png") == BLUE, saved()
        b.close()
    assert not errors, errors
    print("flow_files: OK")


if __name__ == "__main__":
    main()
