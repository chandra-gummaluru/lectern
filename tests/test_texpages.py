"""Where the Exam Builder's sheets break (server/scanning.py, /api/scans/pages): the PDF of the builder's LaTeX, made
in the exam's folder, and the page and height of each PGM marker in it. (Skipped without pdflatex or pypdfium2.)"""
import shutil

import pytest

pytest.importorskip("pypdfium2")
if not shutil.which("pdflatex"):
    pytest.skip("needs pdflatex", allow_module_level=True)

from conftest import H  # noqa: E402

API = "/api/scans/pages"


@pytest.fixture()
def demo(client, user):
    r = client.post("/api/offerings/demo", headers=H)
    assert r.status_code == 200, r.get_json()
    return {"offering": f"demo101/{r.get_json()['term']}", "exam": "midterm"}


def doc(n, filler=6):
    qs = "\n".join(f"\\question[2] \\PGM{{q{k}:}}Question {k}. " + "Some words to fill a line or two. " * filler + "\n\\vspace{3cm}"
                   for k in range(1, n + 1))
    return f"\\documentclass{{course}}\n\\begin{{document}}\n\\section*{{\\PGM{{s1:}}Part A}}\n\\begin{{questions}}\n{qs}\n\\end{{questions}}\n\\end{{document}}\n"


def test_markers_land_where_the_pdf_puts_them(client, demo):
    r = client.post(API, json={**demo, "tex": doc(8)}, headers=H)
    assert r.status_code == 200, r.get_json()
    d = r.get_json()
    ids = [m["id"] for m in d["marks"]]
    assert ids == ["s1:"] + [f"q{k}:" for k in range(1, 9)], ids
    assert d["pages"] >= 2
    pages = [m["page"] for m in d["marks"]]
    assert pages == sorted(pages) and pages[0] == 1 and pages[-1] == d["pages"]
    # Down the page: from below the top margin (1.75in = 126pt) to above the bottom one (792 - 72pt), in order.
    for a, b in zip(d["marks"], d["marks"][1:]):
        assert 126 < a["y"] < 720
        if a["page"] == b["page"]:
            assert a["y"] < b["y"]
    # The same again comes from the cache.
    assert client.post(API, json={**demo, "tex": doc(8)}, headers=H).get_json() == d


def test_the_marking_guide_and_errors(client, demo):
    tex = doc(2).replace("\\vspace{3cm}", "\\begin{solution}\nA long solution.\\vspace{16cm}\n\\end{solution}", 1)
    st = client.post(API, json={**demo, "tex": tex}, headers=H).get_json()
    gd = client.post(API, json={**demo, "tex": tex, "doc": "guide"}, headers=H).get_json()
    assert st["pages"] == 1 and gd["pages"] == 2, (st, gd)
    r = client.post(API, json={**demo, "tex": doc(1).replace("Part A", "\\oops")}, headers=H)
    assert r.status_code == 422 and "oops" in r.get_json()["error"] or "Undefined" in r.get_json()["error"]
    assert client.post(API, json={**demo, "tex": "hello"}, headers=H).status_code == 400
