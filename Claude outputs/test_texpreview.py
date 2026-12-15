"""The Exam Builder's LaTeX chips drawn as pictures (server/scanning.py, /api/scans/tex-preview): a circuit typeset as
the exam would be, cropped; LaTeX's errors said; the same sandbox as the exam's PDFs. (Skipped without pdflatex,
circuitikz or the scan packages.)"""
import base64
import io
import shutil
import subprocess

import pytest

pytest.importorskip("pypdfium2")
Image = pytest.importorskip("PIL.Image")
if not shutil.which("pdflatex"):
    pytest.skip("needs pdflatex", allow_module_level=True)

from server import app, scanning  # noqa: E402
from conftest import H, make_user  # noqa: E402

API = "/api/scans/tex-preview"
CIRCUIT = r"""\begin{center}
\begin{circuitikz}\draw (0,2) node[nand port] (g) {} (g.out) -- ++(1,0) node[right] {$Y$};
\draw (g.in 1) -- ++(-1,0) node[left] {$A$} (g.in 2) -- ++(-1,0) node[left] {$B$};
\end{circuitikz}
\end{center}"""


def has_circuitikz():
    try:
        return bool(subprocess.run(["kpsewhich", "circuitikz.sty"], capture_output=True, text=True).stdout.strip())
    except OSError:
        return False


@pytest.fixture()
def demo(client, user):
    r = client.post("/api/offerings/demo", headers=H)
    assert r.status_code == 200, r.get_json()
    return {"offering": f"demo101/{r.get_json()['term']}", "exam": "midterm"}


def draw(client, demo, src, preamble="", macros=""):
    return client.post(API, json={**demo, "src": src, "preamble": preamble, "macros": macros}, headers=H)


@pytest.mark.skipif(not has_circuitikz(), reason="needs circuitikz")
def test_a_circuit_is_drawn_as_on_paper(client, user, demo):
    r = draw(client, demo, CIRCUIT, preamble=r"\usepackage{circuitikz}")
    assert r.status_code == 200, r.get_json()
    d = r.get_json()
    img = Image.open(io.BytesIO(base64.b64decode(d["png"])))
    assert img.format == "PNG" and 460 < d["w"] < 480 and 20 < d["h"] < 300   # the text's width (6.5in); cropped above and below
    assert abs(img.width / d["w"] - scanning.PREVIEW_DPI / 72) < 0.05
    # Again: the same picture, from the cache (it doesn't count against the limit).
    scanning_limit = scanning.PREVIEW_LIMIT
    try:
        scanning.PREVIEW_LIMIT = (0, 600)
        assert draw(client, demo, CIRCUIT, preamble=r"\usepackage{circuitikz}").get_json() == d
    finally:
        scanning.PREVIEW_LIMIT = scanning_limit


def test_the_exams_macros_and_course_cls(client, user, demo):
    # course.cls's own commands work (a bubble), and the exam's macros.
    r = draw(client, demo, r"\begin{center}\choice[\gate{NAND}]\end{center}", macros=r"\newcommand{\gate}[1]{#1 gate}")
    assert r.status_code == 200, r.get_json()


def test_latex_errors_are_said(client, user, demo):
    r = draw(client, demo, r"\begin{circuitikz}\draw (0,0) -- (1,1);\end{circuitikz}")   # no \usepackage{circuitikz}
    assert r.status_code == 422 and "LaTeX" in r.get_json()["error"] and "circuitikz" in r.get_json()["error"]
    assert draw(client, demo, "   ").status_code == 400
    assert draw(client, demo, "x" * (scanning.PREVIEW_MAX + 1)).status_code == 413


def test_it_stays_in_its_folder(client, user, demo):
    assert draw(client, demo, r"\input{/etc/hostname}").status_code == 422
    assert draw(client, demo, r"\immediate\write18{touch pwned}x").status_code == 200   # \write18 is ignored


def test_only_the_teaching_team(client, user, demo):
    assert app.test_client().post(API, json={**demo, "src": "x"}, headers=H).status_code == 401
    other = app.test_client()
    make_user(other, email="eve@utoronto.ca", name="Eve", handle="eve")
    assert other.post(API, json={**demo, "owner": "chandra", "src": "x"}, headers=H).status_code == 404


def test_without_latex(client, user, demo, monkeypatch):
    monkeypatch.setattr(scanning.shutil, "which", lambda name: None)
    r = draw(client, demo, "x")
    assert r.status_code == 503 and r.get_json()["code"] == "no-latex"


def test_a_table_is_laid_out_in_the_builders_column(client, demo):
    """width: the builder's column in points. A table as wide as the text is that wide, so its letters come out the size
    of the text beside it; tw says so, for placing it."""
    src = "\\begin{tabular*}{\\linewidth}{@{}l@{\\extracolsep{\\fill}}r@{}}\\hline Item & Marks \\\\ \\hline\\end{tabular*}"
    wide = client.post(API, json={**demo, "src": src}, headers=H).get_json()
    narrow = client.post(API, json={**demo, "src": src, "width": 429}, headers=H).get_json()
    assert 460 < wide["w"] < 480 and 425 < narrow["w"] < 440 and narrow["tw"] == 429, (wide["w"], narrow["w"], narrow["tw"])
    assert client.post(API, json={**demo, "src": src, "width": "lots"}, headers=H).get_json()["w"] == wide["w"]   # ignored
