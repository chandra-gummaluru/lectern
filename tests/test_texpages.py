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


COVER = r"""\documentclass{course}
\showstudentinfotrue\showpointstabletrue\showcoverinstructionstrue\showpagenumberstrue
\renewcommand{\CoverInstructionsList}{%s}
\begin{document}
\MakeCoverPage
\begin{questions}
%s
\end{questions}
\end{document}
"""


def test_the_last_page_is_the_page_count():
    """The points table is filled in on LaTeX's second run. When that pushes the cover onto a second page, the pages
    are counted again (it used to say "Page 6 of 5"), and one run, as the builder's sheets use, breaks them the same."""
    import re
    import pypdfium2 as pdfium
    from server import scanning
    cls = scanning._course_cls()
    # As it was: a line where the table will be, so the cover grows on the second run.
    old = re.sub(rb"\\begingroup   % as tall.*?\\endgroup", lambda m: rb"\textit{(compile again)}", cls, count=1, flags=re.S)
    assert old != cls
    for n in range(9, 16):
        tex = (COVER % ("\n".join([r"\item An instruction about the assignment, one line long."] * n),
                        "\n".join([r"\question[2] Q. \newpage"] * 4))).encode()
        for c in (cls, old):
            files = {"course.cls": c, "t.tex": tex}
            doc = pdfium.PdfDocument(scanning._compile(files, "t.tex"))
            assert f"Page {len(doc)} of {len(doc)}" in doc[len(doc) - 1].get_textpage().get_text_range(), n
        assert len(pdfium.PdfDocument(scanning._compile({"course.cls": cls, "t.tex": tex}, "t.tex", passes=1))) == len(doc), n
