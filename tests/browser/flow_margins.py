r"""Exam Settings › Margins: a small page whose edges are dragged, and a number for each. The sheets follow, breaking where
the PDF does, and the PDF's text is where the margins say (its header and footer as wide as the text); no less than the
header, footer and a scanner's codes need; Reset. Then Download, beside Upload: JSON, ZIP (which uploads again) and LaTeX.

    python tests/browser/flow_margins.py
"""
import io, json, os, sys, zipfile
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
import pypdfium2 as pdfium
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns
from flow_sheets import check

PNG = bytes.fromhex("89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360606060000000050001a5f645400000000049454e44ae426082")


def edges(page, srv, off, n):
    """How far page n's footer is from the page's sides in the PDF, in cm: (its left end from the left, its right end from the right)."""
    r = page.request.get(srv.base + f"api/scans/pdf?offering={off}&exam=midterm&doc=student", headers={"X-Lectern": "1"}); assert r.ok, r.text()
    tp = pdfium.PdfDocument(io.BytesIO(r.body()))[n - 1].get_textpage(); t = tp.get_text_range(); end = f"Page {n} of "
    a, b = tp.get_charbox(t.rindex("DEMO101")), tp.get_charbox(t.rindex(end) + len(end))
    return round(a[0] * 2.54 / 72, 2), round(21.59 - b[2] * 2.54 / 72, 2)


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        srv.account(); b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 1000}, accept_downloads=True); block_cdns(ctx)
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        srv.sign_in(page, hash="#/")
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        term = page.request.post(srv.base + "api/offerings/demo", headers=H).json()["term"]; off = f"demo101/{term}"; path = f"{off}/midterm/exam.json"
        srv.put("priv", {f"{off}/midterm/figures/dot.png": PNG})
        page.goto(srv.base + f"#/{off}/exams/midterm"); page.reload(); E = "[data-lt-tool='exams'] "
        still = lambda: (page.wait_for_timeout(1700), expect(page.locator(E + ".shell.compiling")).to_have_count(0, timeout=90000))
        page.wait_for_selector(E + "#sheet[data-pg-from='pdf']", timeout=90000); still()
        page.click(E + ".sd-sec[data-v='settings']"); page.wait_for_timeout(300)
        page.select_option(E + '#set-ver-n', '2'); page.wait_for_timeout(300); page.screenshot(path=f"{OUT}/470-margins.png"); page.select_option(E + '#set-ver-n', '1')
        val = lambda k: page.locator(E + f"[data-mg='{k}']").input_value(); saved = lambda: json.loads(srv.text("priv", path))["settings"]["margins"]
        def save(): page.keyboard.press("Control+s"); page.wait_for_timeout(2500); still()
        assert [val(k) for k in "trbl"] == ["4.4", "2.5", "2.5", "2.5"] and not page.locator(E + "[data-act='mg-reset']").is_visible()
        # Drag the left edge in; type the others.
        page.locator(E + "[data-mgh='l']").scroll_into_view_if_needed()
        h, pg = page.locator(E + "[data-mgh='l']").bounding_box(), page.locator(E + ".mg-page").bounding_box()
        y = h["y"] + h["height"] / 2; page.mouse.move(h["x"] + 5, y); page.mouse.down(); page.mouse.move(pg["x"] + pg["width"] * 4 / 21.59, y, steps=5); page.mouse.up()
        assert abs(float(val("l")) - 4) <= 0.2, val("l")
        for k, v in (("l", "4"), ("r", "1.8"), ("t", "6"), ("b", "3.5")):
            page.fill(E + f"[data-mg='{k}']", v); page.keyboard.press("Tab")
        still(); page.keyboard.press("Escape"); save()
        assert saved() == {"t": 6, "r": 1.8, "b": 3.5, "l": 4}, saved()
        assert "\\PageMargins{6cm}{1.8cm}{3.5cm}{4cm}" in srv.text("priv", f"{off}/midterm/midterm.tex")
        page.evaluate("scrollTo(0, 0)"); page.screenshot(path=f"{OUT}/471-margins-changed.png", full_page=True)
        check(page, srv, off, E, "Margins 6, 1.8, 3.5, 4")
        l, r = edges(page, srv, off, 4); print("the PDF's text:", l, r); assert abs(l - 4) < 0.06 and abs(r - 1.8) < 0.06, "the header and footer are as wide as the text"
        s = page.locator(E + "#sheet"); pad = s.evaluate("e => { const c = getComputedStyle(e); return [c.paddingLeft, c.paddingRight].map(x => parseFloat(x) * 2.54 / 96); }")
        assert abs(pad[0] - 4) < 0.05 and abs(pad[1] - 1.8) < 0.05, pad
        # No less than what's in them needs.
        page.fill(E + "[data-mg='t']", "1"); page.keyboard.press("Tab"); assert val("t") == "3.8"
        expect(page.locator(E + "#toast-root")).to_contain_text("The top margin is at least 3.8 cm")
        page.fill(E + "[data-mg='l']", "0.5"); page.keyboard.press("Tab"); assert val("l") == "1.6"; still(); save()
        check(page, srv, off, E, "Margins 3.8, 1.8, 3.5, 1.6")
        page.click(E + "[data-act='mg-reset']"); assert val("t") == "4.4" and not page.locator(E + "[data-act='mg-reset']").is_visible(); still()

        def dl(k):
            page.click(E + "[data-act='dl']"); page.wait_for_timeout(100)
            with page.expect_download() as d: page.click(f".fpop [data-pa='dl'][data-v='{k}']")
            return d.value.suggested_filename, open(d.value.path(), "rb").read()
        page.click(E + "[data-act='dl']"); page.wait_for_timeout(200); page.screenshot(path=f"{OUT}/472-download.png"); page.keyboard.press("Escape")
        n, d = dl("json"); assert n == "midterm.json" and json.loads(d)["settings"]["margins"] is None, "as it is here, not as it was saved"
        n, d = dl("tex"); assert n == "midterm.tex" and d.startswith(b"% ") and b"\\documentclass{course}" in d and b"PageMargins" not in d
        n, d = dl("zip"); z = zipfile.ZipFile(io.BytesIO(d)); assert n == "midterm.zip" and z.testzip() is None
        print(z.namelist()); assert sorted(z.namelist()) == sorted(f"midterm/{x}" for x in ("exam.json", "course.cls", "midterm.tex", "midterm-key.tex", "midterm-guide.tex", "figures/dot.png"))
        assert z.read("midterm/figures/dot.png") == PNG
        save(); assert saved() is None
        with page.expect_file_chooser() as fc: page.click(E + "[data-act='up-json']")
        fc.value.set_files(files=[{"name": n, "mimeType": "application/zip", "buffer": d}])
        expect(page.locator(E + "#toast-root")).to_contain_text("Uploaded midterm.zip: the script and 1 image")
        # An exam from before with space above its header: a bigger top margin.
        ex = json.loads(srv.text("priv", path)); ex["settings"].pop("margins"); ex["settings"]["topSpace"] = 1.5; page.evaluate("window.onbeforeunload = null")
        b.close(); b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1360, "height": 1000}); block_cdns(ctx); page = ctx.new_page()
        srv.put("priv", {path: json.dumps(ex)}); srv.sign_in(page, hash=f"#/{off}/exams/midterm")
        page.wait_for_selector(E + "#sheet.paged", timeout=90000); page.click(E + ".sd-sec[data-v='settings']")
        assert page.locator(E + "[data-mg='t']").input_value() == "5.9"
        b.close()
    assert not errors, errors
    print("flow_margins: OK")


if __name__ == "__main__":
    main()
