"""Marking scanned exams (server/autograde), end to end, on made-up scans.

An exam with every kind of answer the grader marks is written with the Exam Builder's own LaTeX code (taken out of
tools/exam-builder.html and run with node), compiled with pdflatex in two versions, and "printed": each page is
drawn at 200 dpi, a student's answers are put on it (filled bubbles, ticks, held-out handwritten digits from
tests/heldout-digits.npz, which the digit reader never trained on), and it's "scanned": turned a little,
scaled, shifted, blurred, speckled, some pages upside down and out of order. Then the grader must find each
student, and mark what it can exactly as a person would. (Skipped without pdflatex, node, or the scan packages.)
"""
import json
import math
import os
import re
import shutil
import subprocess

import pytest

np = pytest.importorskip("numpy")
cv2 = pytest.importorskip("cv2")
pytest.importorskip("pypdfium2")
if not shutil.which("pdflatex") or not shutil.which("node"):
    pytest.skip("needs pdflatex and node", allow_module_level=True)

from server.autograde import grade, layout, report, scan  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BUILDER = os.path.join(ROOT, "tools", "exam-builder.html")
NAMES = ["LET", "num", "fmtNum", "TOKEN", "isQ", "levelOf", "LEVEL_NAME", "nodePoints", "variantFor", "numbering", "KINDS", "layoutOf", "assignment", "handout", "braced", "findEnv", "paras", "calloutTex", "paraTex", "texEsc", "ptsTex", "cm",
         "examSlug", "pts", "scanning", "scanReady", "MARGINS", "marginMin", "marginMax", "marginsOf", "spaced", "scanId", "scanCode", "spaceTex", "solutionTex", "markingTex", "itemize", "widestRow",
         "boxSizeTex", "studentInfoTex", "pgm", "cellCount", "cellItems", "cellGiven", "TBL_W", "compTex", "bodyTex", "choicesTex", "nodeTex", "genTex"]


def builder_js():
    """The builder's LaTeX functions, as a script: reads {exam, version} on stdin, prints that version's .tex."""
    lines = open(BUILDER, encoding="utf-8").read().split("\n")
    out = []
    for n in NAMES:
        start = next((i for i, l in enumerate(lines) if re.match(rf"^(const {n} = |function {n}\()", l)), None)
        assert start is not None, f"{n} isn't in the exam builder any more: update this test"
        end = start + 1
        while end < len(lines) and not re.match(r"^(const|let|function|async function|//|[A-Za-z_$][\w$]*\.)", lines[end]):
            end += 1
        out.append("\n".join(lines[start:end]))
    return 'let model, PG_MARKS = false; const stored = { path: "csc258/f26/midterm/exam.json" };\n' + "\n".join(out) + """
let inp = ""; process.stdin.on("data", d => inp += d).on("end", () => {
  const { exam, version } = JSON.parse(inp); model = exam; process.stdout.write(genTex(version));
});"""


def opt(i, correct=False, text=None):
    return {"id": f"o{i}", "text": text or f"Option {i}", "correct": correct}


def node(nid, typ="written", **kw):
    n = {"id": nid, "type": typ, "body": "", "points": 1, "solution": "", "rubric": [], "space": {"mode": "none", "h": "4cm"},
         "options": [], "layout": "stack", "answer": "true", "comps": {}, "parts": []}
    n.update(kw)
    return n


def question(qid, *variants):
    return {"kind": "question", "id": qid, "marking": "full", "newPage": False, "tags": [], "notes": "", "variants": list(variants)}


def make_exam():
    return {
        "format": "exam-builder/2",
        "settings": {"title": "Midterm", "courseCode": "CSC258", "courseName": "", "term": "Fall 2026", "instructors": "", "date": "",
                     "duration": "", "university": "University of Toronto", "department": "", "target": 0, "versions": 2,
                     "margins": None, "pageNumbers": True, "macros": "", "preamble": "", "layout": "exam", "instructions": "",
                     "link": "", "scan": True},
        "cover": {"on": True, "pointsTable": True, "scoreRow": True, "instructionsOn": False, "goodLuck": False, "aids": "", "instructions": "",
                  "fields": [{"id": "f1", "label": "Last Name", "type": "boxes", "count": 16, "beside": False},
                             {"id": "f2", "label": "First Name", "type": "boxes", "count": 16, "beside": False},
                             {"id": "f3", "label": "UTORId", "type": "boxes", "count": 8, "beside": False},
                             {"id": "f4", "label": "Student #", "type": "boxes", "count": 10, "beside": True}]},
        "items": [
            question("q1", node("mcA", "mc", points=2, body="Which is a universal gate?", options=[opt(1), opt(2, True), opt(3), opt(4)]),
                     node("mcB", "mc", points=2, body="Which is not a universal gate?", options=[opt(1), opt(2), opt(3, True), opt(4)])),
            question("q2", node("tf", "tf", answer="false", body="A latch is edge-triggered.")),
            question("q3", node("ms", "ms", points=2, body="Which are sequential?", layout="row", options=[opt(1, True), opt(2), opt(3, True)])),
            question("q4", node("n4", body="Six times seven is [[c1]].", points=2, comps={"c1": {"kind": "num", "w": "3cm", "ans": "42"}})),
            question("q5", node("n5", points=4, body="Eleven in binary: [[c2]]. Three quarters: $[[c3]]$",
                                comps={"c2": {"kind": "cells", "n": 4, "cell": "9mm", "ans": "1,0,1,1"},
                                       "c3": {"kind": "frac", "w": "1.8cm", "num": "3", "den": "4"}})),
            question("q6", node("n6", points=3, body="Explain why.", space={"mode": "height", "h": "3cm"})),
            {"kind": "break", "id": "br", "title": "", "body": ""},
            question("q7", node("n7", body="Two parts.", parts=[
                node("p7a", "mc", body="Pick C.", layout="cols3", options=[opt(1), opt(2), opt(3, True)]),
                node("p7b", points=2, body="The answer is [[c4]].", space={"mode": "height", "h": "2.5cm"},
                     comps={"c4": {"kind": "num", "w": "3.5cm", "ans": "-3.5"}})])),
        ],
        "total": 0,
    }


ROSTER = [{"num": n, "first": f, "last": l} for n, f, l in [
    ("1008789130", "Iris", "Bauer"), ("1008155252", "Arjun", "Castillo"), ("1009342761", "Maya", "Okafor"),
    ("1007621984", "Liam", "Nguyen"), ("1006213409", "Sofia", "Rossi"), ("1009977143", "Ben", "Adeyemi")]]


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    d = tmp_path_factory.mktemp("exam")
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), d / "course.cls")
    exam = make_exam()
    js = builder_js()
    pdfs = []
    for v, name in ((0, "midterm-A"), (1, "midterm-B")):
        p = subprocess.run(["node", "-e", js], input=json.dumps({"exam": exam, "version": v}), capture_output=True, text=True, timeout=60)
        assert p.returncode == 0, p.stderr
        (d / f"{name}.tex").write_text(p.stdout, encoding="utf-8")
        for _ in range(2):
            r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{name}.tex"], cwd=d, capture_output=True, text=True, timeout=120)
            assert r.returncode == 0, r.stdout[-3000:]
        pdfs.append(str(d / f"{name}.pdf"))
    return exam, pdfs, d


def test_builder_carries_the_class():
    """The class the builder writes into each exam folder is tools/course.cls."""
    src = open(BUILDER, encoding="utf-8").read()
    m = re.search(r"^const COURSE_CLS = (\".*\");$", src, re.M)
    assert json.loads(m.group(1)) == open(os.path.join(ROOT, "tools", "course.cls"), encoding="utf-8").read()


def test_without_scanning_its_code_is_commented_out():
    # A test is always written ready to scan: its pieces' tags, and its \ScanCode line commented out when it's off
    # (ticked on the evaluation's page, the server turns it on as it compiles: scanning.scan_switch).
    exam = make_exam()
    exam["settings"]["scan"] = False
    p = subprocess.run(["node", "-e", builder_js()], input=json.dumps({"exam": exam, "version": 0}), capture_output=True, text=True, timeout=60)
    assert "\n% \\ScanCode{" in p.stdout and "\n\\ScanCode{" not in p.stdout and "\\ScanID{" in p.stdout


def tex_of(exam, version=0):
    p = subprocess.run(["node", "-e", builder_js()], input=json.dumps({"exam": exam, "version": version}), capture_output=True, text=True, timeout=60)
    assert p.returncode == 0, p.stderr
    return p.stdout


def test_an_assignment_can_be_scanned_too():
    # Marked from scans, an assignment gets the codes and its answer spaces; without, it has neither (as before).
    exam = make_exam()
    exam["settings"]["layout"] = "assignment"
    run = lambda: subprocess.run(["node", "-e", builder_js()], input=json.dumps({"exam": exam, "version": 0}), capture_output=True, text=True, timeout=60).stdout
    on = run()
    assert "\\ScanCode{" in on and "\\ScanID{n6.space}" in on and "\\answerspace{3cm}" in on
    exam["settings"]["scan"] = False
    off = run()
    assert "\\ScanCode" not in off and "\\answerspace" not in off


def test_a_handout_has_no_marks(tmp_path):
    # A handout: its heading and sections that follow on (no new pages); no questions, cover, scan codes
    # or end-of-exam line, even with scanning ticked. And it compiles.
    exam = make_exam()
    exam["settings"].update(layout="handout", versions=1, date="Monday, January 12, 2027")
    exam["items"] = [{"kind": "page", "id": "s1", "title": "Overview", "body": "First paragraph.\nSecond paragraph, with $x^2$.\n\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}"},
                     {"kind": "page", "id": "s2", "title": "Lab rules", "body": "Be kind."}] + exam["items"][:2]
    tex = tex_of(exam)
    assert "\\begin{questions}" not in tex and "\\question" not in tex and "\\MakeCoverPage" not in tex
    assert "\\ScanCode" not in tex and "\\EndOfExam" not in tex and "\\clearpage" not in tex
    assert "\\section*{Overview}" in tex and "\\section*{Lab rules}" in tex
    assert "\\begin{paragraphs}\nFirst paragraph.\n\nSecond paragraph, with $x^2$.\n\\begin{itemize}\n\\item one\n\\item two\n\\end{itemize}\n\\end{paragraphs}" in tex
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    (tmp_path / "h.tex").write_text(tex, encoding="utf-8")
    r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "h.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-3000:]


def test_subsections_and_callouts(tmp_path):
    # Subsections and subsubsections follow on in any kind of document (no new page, even in an assignment), and a
    # callout's lines are paragraphs of their own, as at the top level. And it compiles.
    exam = make_exam()
    exam["settings"].update(layout="assignment", versions=1, scan=False)
    exam["cover"]["on"] = False
    box = "Before.\n\\begin{callout}[task]{What's marked: Pre-lab (1 mark)}\nSubmit all of these.\nEvery one.\n\\begin{checklist}\n\\item a\n\\end{checklist}\n\\end{callout}\nAfter."
    exam["items"] = [{"kind": "page", "id": "s1", "level": 2, "title": "Part I", "body": box},
                     {"kind": "page", "id": "s2", "level": 3, "title": "The truth table", "body": "\\begin{callout}[tip]{}\nOne line.\n\\end{callout}"}] + exam["items"][:2]
    tex = tex_of(exam)
    assert "\\subsection*{Part I}" in tex and "\\subsubsection*{The truth table}" in tex and "\\clearpage" not in tex
    assert ("\\begin{callout}[task]{What's marked: Pre-lab (1 mark)}\n\\begin{paragraphs}\nSubmit all of these.\n\nEvery one.\n"
            "\\begin{checklist}\n\\item a\n\\end{checklist}\n\\end{paragraphs}\n\\end{callout}") in tex, tex
    assert "\\begin{callout}[tip]{}\nOne line.\n\\end{callout}" in tex
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    (tmp_path / "s.tex").write_text(tex, encoding="utf-8")
    r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "s.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-3000:]


def test_tables_given_cells_and_code_blanks(tmp_path):
    # A table with a sized column and row and a cell to fill in; a row of cells with a given box; a blank in code.
    # The builder writes course.cls v2.10's pieces, they compile (student copy and key), and the grader leaves given
    # boxes alone.
    exam = make_exam()
    table = ("\\begin{center}\n\\ttfamily\n\\begin{tabular}{c|w{c}{1.2cm}}\n$x$ & $D$ \\\\ \\hline\n"
             "\\rowheight{8mm}0 & [[t1]] \\\\\n1 & 0\n\\end{tabular}\n\\end{center}")
    code = "\\begin{lstlisting}[style=struct, escapeinside={(*}{*)}]\nbeq $t0, $zero, (*[[b1]]*)\n\\end{lstlisting}"
    n = node("n9", points=3, body="Fill in.\n" + table + "\nBits: [[c9]]\n" + code,
             comps={"t1": {"kind": "tcell", "ans": "1", "w": "1.2cm", "h": "8mm"},
                    "c9": {"kind": "cells", "n": 3, "cell": "9mm", "ans": "1,,1", "items": ["1", "0", "1"], "given": [1]},
                    "b1": {"kind": "blank", "len": "2cm", "ans": "done"}})
    exam["items"] = [question("q9", n)]
    tex = tex_of(exam)
    assert "\\ScanID{n9.t1}\\anscell{1.2cm}{8mm}{1}" in tex, tex
    assert "\\anscells[9mm]{{1},{\\given{0}},{1}}" in tex, tex
    assert "(*\\ScanID{n9.b1}\\ansblank[2cm]{done}*)" in tex, tex
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    for name, opt_ in (("s", ""), ("k", "solutions")):
        src = tex if not opt_ else tex.replace("\\documentclass{course}", "\\documentclass[solutions]{course}", 1)
        (tmp_path / f"{name}.tex").write_text(src, encoding="utf-8")
        r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{name}.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
        assert r.returncode == 0, r.stdout[-2000:]
    from server.autograde.annotate import pieces
    ids = [i for i, _ in pieces(n)]
    assert "n9.c9:c0" in ids and "n9.c9:c1" not in ids and "n9.t1" in ids and "n9.b1" in ids
    assert grade.piece_right(n["comps"]["c9"], "11") and not grade.piece_right(n["comps"]["c9"], "101")


def test_each_line_is_a_paragraph():
    # A line of text is a paragraph (a blank line between them in the PDF); environments, display maths and
    # comments are left as they are, and a run of blank lines is one break.
    exam = make_exam()
    exam["settings"]["scan"] = False
    body = "One.\nTwo.\n\n\nThree, then a table:\n\\begin{tabular}{ll}\na & b \\\\\n\nc & d\n\\end{tabular}\n\\[\nx = 1\n\\]\n% a note\nFour \\\\\nstill four."
    exam["items"][5]["variants"][0]["body"] = body
    tex = tex_of(exam)
    want = ("\\question[3] \\begin{paragraphs}\nOne.\n\nTwo.\n\nThree, then a table:\n\\begin{tabular}{ll}\na & b \\\\\n\nc & d\n\\end{tabular}"
            "\n\\[\nx = 1\n\\]\n% a note\nFour \\\\\nstill four.\n\\end{paragraphs}")
    assert want in tex, tex[tex.index("Question 6"):][:500]
    one = make_exam()
    assert "\\begin{paragraphs}" not in tex_of(one)          # one paragraph each: as before


def test_layout_has_every_piece(built):
    exam, pdfs, _ = built
    ta, tb = (layout.load_template(p) for p in pdfs)
    assert ta.code == "csc258-fall-2026-midterm-a" and tb.code == "csc258-fall-2026-midterm-b"
    assert len(ta.pages) == 3
    ids = set().union(*(p.regions for p in ta.pages))
    want = {"mcA.o1", "mcA.o4", "tf:T", "tf:F", "ms.o3", "n4.c1", "n5.c2:c0", "n5.c2:c3", "n5.c3:n", "n5.c3:d", "n6.space",
            "p7a.o3", "p7b.c4", "p7b.space", "cover:f3:c9", "cover:f0:c15"}
    assert want <= ids, want - ids
    assert "mcB.o1" in set().union(*(p.regions for p in tb.pages)) and "mcB.o1" not in ids
    assert "p7a.o1" in ta.pages[2].regions                      # after the page break


# ── Making scans ───────────────────────────────────────────────────────

DIGITS = np.load(os.path.join(ROOT, "tests", "heldout-digits.npz"))


class Pen:
    def __init__(self, seed):
        self.rng = np.random.default_rng(seed)
        self.used = {}

    def digit(self, d):
        """A held-out handwritten digit (white on black, 20x20), a different one each time."""
        idx = np.where(DIGITS["labels"] == d)[0]
        k = self.used.get(d, int(self.rng.integers(0, len(idx))))
        self.used[d] = k + 1
        return DIGITS["images"][idx[k % len(idx)]]


def write_digit(img, pen, d, x, y, h):
    g = pen.digit(d)
    g = cv2.resize(g, (int(h), int(h)), interpolation=cv2.INTER_CUBIC)
    ink = (255 - (g > 100) * (255 - int(pen.rng.integers(20, 70)))).astype(np.uint8)
    H, W = img.shape
    y, x = int(y), int(x)
    part = img[y:y + ink.shape[0], x:x + ink.shape[1]]
    np.minimum(part, ink[:part.shape[0], :part.shape[1]], out=part)


def write_text(img, pen, text, rect):
    """Handwriting in a box: digits, a minus sign, a decimal point."""
    x, y, w, h = rect
    ch = 0.62 * h
    cx, base = x + 0.12 * h, y + 0.18 * h
    for c in text:
        if c.isdigit():
            write_digit(img, pen, int(c), cx, base, ch)
            cx += 0.62 * ch
        elif c == "-":
            cv2.line(img, (int(cx + 2), int(base + ch / 2)), (int(cx + 0.5 * ch), int(base + ch / 2)), 40, 3)
            cx += 0.6 * ch
        elif c == ".":
            cv2.circle(img, (int(cx + 0.38 * ch), int(base + 0.82 * ch)), 3, 40, -1)
            cx += 0.62 * ch


def fill_bubble(img, rect, pen):
    x, y, w, h = rect
    cv2.circle(img, (int(x + w / 2 + pen.rng.normal(0, 1)), int(y + h / 2 + pen.rng.normal(0, 1))), int(0.42 * w), int(pen.rng.integers(30, 90)), -1)


def tick(img, rect):
    x, y, w, h = rect
    pts = np.array([[x + 0.2 * w, y + 0.55 * h], [x + 0.42 * w, y + 0.8 * h], [x + 0.85 * w, y + 0.15 * h]], np.int32)
    cv2.polylines(img, [pts], False, 35, 3)


def scanned(img, rng, upside_down=False):
    """Print and scan: a small turn, scale and shift, blur, speckles, a grey background."""
    h, w = img.shape
    M = cv2.getRotationMatrix2D((w / 2, h / 2), float(rng.uniform(-2, 2)) + (180 if upside_down else 0), float(rng.uniform(0.96, 1.02)))
    M[:, 2] += rng.uniform(-25, 25, 2)
    out = cv2.warpAffine(img, M, (w, h), borderValue=255)
    out = cv2.GaussianBlur(out, (3, 3), 0.8).astype(np.float32)
    out = out * 0.92 + 8 + rng.normal(0, 6, out.shape)
    out[rng.random(out.shape) < 0.0005] = 0
    return np.clip(out, 0, 255).astype(np.uint8)


def booklet(t, student, answers, pen, rng):
    """One student's pages, written on: answers maps a piece's id to what they wrote."""
    pages = []
    for tp in t.pages:
        img = tp.image.copy()
        if tp.number == 1 and student:
            for i, d in enumerate(student["num"]):
                x, y, w, h = tp.regions[f"cover:f3:c{i}"]
                write_digit(img, pen, int(d), x + 0.15 * w, y + 0.15 * h, 0.7 * h)
        for rid, what in answers.items():
            r = tp.regions.get(rid)
            if r is None:
                continue
            if what == "fill":
                fill_bubble(img, r, pen)
            elif what == "tick":
                tick(img, r)
            else:
                write_text(img, pen, what, r)
        pages.append(img)
    return pages


def cells(rid, s):
    return {f"{rid}:c{i}": c for i, c in enumerate(s) if c != "_"}


HANDWRITTEN = {"4", "5", "7(b)"}


def test_marks_scans(built, tmp_path):
    """Every student is found; every bubble is marked as a person would; every handwritten answer is either marked
    right or sent to a person (never marked wrong without a flag)."""
    exam, pdfs, _ = built
    ta, tb = (layout.load_template(p) for p in pdfs)
    rng = np.random.default_rng(7)
    S = {s["num"]: s for s in ROSTER}
    # (student, template, answers, expected score per question, expected status per question)
    perfect = {"mcA.o2": "fill", "tf:F": "fill", "ms.o1": "tick", "ms.o3": "tick", "n4.c1": "42", **cells("n5.c2", "1011"),
               "n5.c3:n": "3", "n5.c3:d": "4", "p7a.o3": "fill", "p7b.c4": "-3.5"}
    cases = [
        (S["1008789130"], ta, perfect,
         {"1": 2, "2": 1, "3": 2, "4": 2, "5": 4, "6": None, "7(a)": 1, "7(b)": 2}),
        (S["1009342761"], tb, {"mcB.o1": "fill", "tf:T": "fill", "ms.o1": "tick", "n4.c1": "24", **cells("n5.c2", "1011"),
                               "n5.c3:n": "6", "n5.c3:d": "8", "p7a.o2": "fill", "p7b.c4": "35"},
         {"1": 0, "2": 0, "3": 0, "4": 0, "5": 4, "6": None, "7(a)": 0, "7(b)": 0}),
        (S["1007621984"], ta, {"mcA.o2": "fill", "mcA.o3": "fill", "ms.o1": "tick", "ms.o3": "tick", "n4.c1": "42", **cells("n5.c2", "1001"),
                               "n5.c3:n": "3", "n5.c3:d": "4", "p7a.o3": "fill", "p7b.c4": "-3.5"},
         {"1": "check", "2": 0, "3": 2, "4": 2, "5": 2, "6": None, "7(a)": 1, "7(b)": 2}),
        (S["1009977143"], tb, {"mcB.o3": "fill", "tf:F": "fill", "ms.o1": "tick", "ms.o3": "tick", "n4.c1": "42", **cells("n5.c2", "1011"),
                               "n5.c3:n": "3", "n5.c3:d": "4", "p7a.o3": "fill", "p7b.c4": "-3.5"},
         {"1": 2, "2": 1, "3": 2, "4": 2, "5": 4, "6": None, "7(a)": 1, "7(b)": 2}),
    ]
    from PIL import Image
    scans = []
    for k, (st, t, ans, _) in enumerate(cases):
        pages = booklet(t, st, ans, Pen(k), rng)
        order = [0, 2, 1] if k == 1 else [0, 1, 2]            # booklet 2: pages out of order, one upside down
        scans += [scanned(pages[i], rng, upside_down=(k == 1 and i == 2)) for i in order]
    path = tmp_path / "scans.pdf"
    ims = [Image.fromarray(s) for s in scans]
    ims[0].save(path, save_all=True, append_images=ims[1:], resolution=200)

    res = grade.run(exam, pdfs, [str(path)], ROSTER)
    unsure = []
    assert res["unread"] == []
    assert len(res["booklets"]) == len(cases)
    assert all(b["missing"] == [] for b in res["booklets"]), "every booklet is whole"
    short = tmp_path / "short.pdf"                       # the first booklet without its last page: page 3 is missing
    ims[0].save(short, save_all=True, append_images=ims[1:2], resolution=200)
    assert [b["missing"] for b in grade.run(exam, pdfs, [str(short)], ROSTER)["booklets"]] == [[3]]
    for b, (st, t, _, want) in zip(res["booklets"], cases):
        assert b["student"]["num"] == st["num"], b["student"]
        assert b["student"]["status"] == "auto", b["student"]
        got = {q["label"]: q for q in b["questions"]}
        assert set(got) == set(want)
        for label, score in want.items():
            q = got[label]
            if score is None:
                assert q["status"] == "manual", (label, q)
                continue
            if score == "check":
                assert q["status"] == "check", (label, q)
                continue
            if q["status"] == "check" and label in HANDWRITTEN:     # an unsure read goes to a person: fine, if rare
                unsure.append((b["student"]["name"], label, q["read"]))
                continue
            assert q["score"] == score, (b["student"]["name"], label, {k: v for k, v in q.items() if k != "picture"})
    assert len(unsure) <= 6, unsure                            # of 16 handwritten answers (wrong ones are looked at more)
    b3 = {q["label"]: q for q in res["booklets"][2]["questions"]}
    assert b3["2"]["status"] == "auto" and b3["2"]["read"] == "none"   # left blank
    b2 = {q["label"]: q for q in res["booklets"][1]["questions"]}
    assert b2["7(b)"]["status"] == "check"                     # wrong (or unsure), with room for working: a person looks
    report.write(res, str(tmp_path / "out"))
    assert (tmp_path / "out" / "review.html").exists() and (tmp_path / "out" / "marks.csv").read_text().count("\n") == len(cases) + 1


def test_numbered_booklets_find_their_pages(built, tmp_path):
    # Numbered copies (each booklet's number in its QR codes): pages in any order, split over uploads, come together.
    from server.autograde import numbered
    from PIL import Image
    exam, pdfs, _ = built
    t = layout.load_template(pdfs[0])
    data = numbered.numbered(open(pdfs[0], "rb").read(), t.code, 7, 3)          # booklets 7, 8 and 9
    src = tmp_path / "numbered.pdf"
    src.write_bytes(data)
    pages = [img for _, img in scan.load_pages(str(src))]
    P = len(t.pages)
    assert len(pages) == 3 * P
    assert scan.find_qr(pages[P + 1])[0] == (t.code, 2, 8)
    rng = np.random.default_rng(5)
    pg = lambda b, p: scanned(pages[(b - 7) * P + p - 1], rng, upside_down=(b == 8 and p == 2))
    first = [pg(7, 1), pg(9, 3), pg(8, 3), pg(8, 1), pg(8, 2), pg(7, 2)]          # mixed up, and some left for later
    later = [pg(9, 1), pg(7, 3), pg(9, 2)]
    files = []
    for name, ims in (("first.pdf", first), ("later.pdf", later)):
        f = tmp_path / name
        Image.fromarray(ims[0]).save(f, save_all=True, append_images=[Image.fromarray(x) for x in ims[1:]], resolution=200)
        files.append(str(f))
    only_first = grade.run(exam, pdfs, files[:1], ROSTER)
    assert [(b["booklet"], b["missing"]) for b in only_first["booklets"]] == [(7, [3]), (8, []), (9, [1, 2])]
    res = grade.run(exam, pdfs, files, ROSTER)
    assert res["unread"] == []
    assert [(b["booklet"], b["missing"], b["twins"]) for b in res["booklets"]] == [(7, [], 0), (8, [], 0), (9, [], 0)]
    assert numbered.numbered(open(pdfs[0], "rb").read(), t.code, 1, 1)[:4] == b"%PDF"


def test_unknown_pages_are_reported(built, tmp_path):
    exam, pdfs, _ = built
    from PIL import Image
    blank = np.full((2200, 1700), 250, np.uint8)
    p = tmp_path / "blank.png"
    Image.fromarray(blank).save(p)
    res = grade.run(exam, pdfs[:1], [str(p)], ROSTER)
    assert res["booklets"] == [] and len(res["unread"]) == 1


def test_numbers():
    assert grade.number("3/4") == 0.75 and grade.number("-3.5") == -3.5 and grade.number(".5") == 0.5
    assert grade.number("") is None and grade.number("1/0") is None and grade.number("4-") is None
    assert grade.same(grade.number("6/8"), 0.75)
    assert not grade.same(0.749, 0.75) and grade.same(0.749, 0.75, "0.01")


def test_blanks_worth_their_own_marks():
    from server.autograde.grade import blank_points, score_typed
    words = {"kind": "blank", "ans": "Ottawa"}
    n = {"points": 3, "body": "[[a]] and [[b]] and [[c]]", "comps": {"a": {**words}, "b": {"kind": "num", "ans": "10"}, "c": {"kind": "num", "ans": "7"}}}
    cs = [n["comps"][k] for k in "abc"]
    assert blank_points(n, cs) == [1, 1, 1]                      # no marks of their own: an even share
    n["comps"]["a"]["pts"] = "2"
    assert blank_points(n, cs) == [2, 0.5, 0.5]                  # one with its own: the others share what's left
    n["comps"]["b"]["pts"], n["comps"]["c"]["pts"], n["points"] = "1", "1", 4
    assert blank_points(n, cs) == [2, 1, 1]
    assert score_typed(n, "ottawa; 10; 8")[0] == 3 and score_typed(n, "Toronto; 10; 7")[0] == 2
    even = {"points": 1, "body": "[[a]] [[b]] [[c]]", "comps": {k: {"kind": "num", "ans": "1"} for k in "abc"}}
    assert score_typed(even, "1; 1; 0")[0] == 0.5                # an even share: to the half mark, as before


def test_multiple_select_marks_off_per_wrong_box():
    from server.autograde.grade import score_typed, auto_comments
    opts = [{"id": "a", "text": "14", "correct": True}, {"id": "b", "text": "25", "correct": False},
            {"id": "c", "text": "36", "correct": True}, {"id": "d", "text": "49", "correct": False}]
    n = {"type": "ms", "points": 2, "options": opts}
    assert score_typed(n, "AC")[0] == 2 and score_typed(n, "A")[0] == 0           # all or nothing
    n["penalty"] = "1"
    assert score_typed(n, "A")[0] == 1 and score_typed(n, "ABC")[0] == 1 and score_typed(n, "BD")[0] == 0   # never below 0
    said = auto_comments(n, {"points": 2, "score": 1, "read": "A, B, C", "answer": "A, C"})
    assert said == [{"text": "Incorrect answer selected: 25", "delta": -1}]
    said = auto_comments(n, {"points": 2, "score": 1, "read": "A", "answer": "A, C"})
    assert said[0]["text"] == "Correct answer not selected" and said[0]["answer"] == "36"


def test_a_single_answer_can_be_read_as_two_or_none():
    from server.autograde.grade import score_typed, auto_comments
    tf = {"type": "tf", "points": 1, "answer": "false"}
    assert score_typed(tf, "False") == (1, "False") and score_typed(tf, "True, False") == (0, "True, False") and score_typed(tf, "") == (0, "none")
    mc = {"type": "mc", "points": 2, "options": [{"id": "a"}, {"id": "b", "correct": True}, {"id": "c"}]}
    assert score_typed(mc, "B")[0] == 2 and score_typed(mc, "BC") == (0, "B, C") and score_typed(mc, "") == (0, "none")
    assert auto_comments(mc, {"points": 2, "score": 0, "read": "B, C"})[0]["text"] == "More than one answer selected"


def test_figures_read_and_written_back(tmp_path):
    # The builder's Figure block: an image centred on the line with its caption (\captionof, kept with it in a
    # minipage), or without one, or a figure float, is read and written back exactly as it was; other images stay
    # LaTeX. course.cls v2.11 provides \captionof, so it compiles without the caption package (and with it).
    lines = open(BUILDER, encoding="utf-8").read().split("\n")
    js = []
    for n in ("braced", "FIG_IMG", "parseFigure", "figTex"):
        start = next(i for i, l in enumerate(lines) if re.match(rf"^(const {n} = |function {n}\()", l))
        end = start + 1
        while end < len(lines) and not re.match(r"^(const|let|function|async function|//|[A-Za-z_$][\w$]*\.)", lines[end]):
            end += 1
        js.append("\n".join(lines[start:end]))
    with_cap = ("\\begin{center}\\begin{minipage}{\\linewidth}\\centering\n\\includegraphics[width=0.8\\linewidth]{figures/a.png}\n"
                "\\captionof{figure}{The \\textit{Logisim} window: $\\{a,b\\}$.}\n\\end{minipage}\\end{center}")
    bare = "\\begin{center}\n\\includegraphics[width=0.5\\linewidth]{figures/a.png}\n\\end{center}"
    flt = "\\begin{figure}[h]\n\\centering\n\\includegraphics[width=\\textwidth]{figures/a.png}\n\\caption{A float}\\label{fig:a}\n\\end{figure}"
    other = "\\begin{center}\n\\includegraphics[scale=0.5]{figures/a.png}\n\\end{center}"
    js.append("const cs = " + json.dumps([with_cap, bare, flt, other]) + ";\nprocess.stdout.write(JSON.stringify(cs.map(c => { const f = parseFigure(c); return f && [f.len, figTex(f)]; })));")
    p = subprocess.run(["node", "-e", "\n".join(js)], capture_output=True, text=True, timeout=60)
    got = json.loads(p.stdout)
    for c, g in zip((with_cap, bare, flt), got):
        assert g == [len(c), c]
    assert got[3] is None
    os.makedirs(tmp_path / "figures")
    cv2.imwrite(str(tmp_path / "figures" / "a.png"), np.full((40, 80, 3), 128, np.uint8))
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    for name, pre in (("plain", ""), ("withcaption", "\\usepackage{caption}\n")):
        doc = f"\\documentclass{{course}}\n{pre}\\begin{{document}}\nBefore.\n{with_cap}\n{bare}\n{flt}\nAfter.\n\\end{{document}}\n"
        (tmp_path / f"{name}.tex").write_text(doc, encoding="utf-8")
        r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{name}.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
        assert r.returncode == 0, r.stdout[-2000:]


def test_booktabs_tables_with_captions(tmp_path):
    # A table edited as a grid can be booktabs (\toprule, \midrule under a row, \bottomrule, @{} at the edges), \small,
    # with a caption above or below (\captionof{table}). Read and written back (the first as the builder lays it out,
    # the others exactly); \hline tables are unchanged; one the grid can't hold (\cmidrule) stays LaTeX. It compiles.
    lines = open(BUILDER, encoding="utf-8").read().split("\n")
    js = []
    for n in ("TBL_RE", "splitTop", "TBL_FILL", "parseTable", "tableTex"):
        start = next(i for i, l in enumerate(lines) if re.match(rf"^(const {n} = |function {n}\()", l))
        end = start + 1
        while end < len(lines) and not re.match(r"^(const|let|function|async function|//|[A-Za-z_$][\w$]*\.)", lines[end]):
            end += 1
        js.append("\n".join(lines[start:end]))
    chips = ("\\begin{center}\\small\n\\begin{tabular}{@{}l l@{}}\n\\toprule\n\\textbf{Chip} & \\textbf{Output} \\\\\n\\midrule\n"
             "\\texttt{74LS08} & 3, \\ 6 \\\\\n\\texttt{74LS32} & 1 \\& 2 \\\\\n\\bottomrule\n\\end{tabular}\n"
             "\\captionof{table}{The chips. Pin 14 is \\texttt{VCC}.}\n\\end{center}")
    chips_out = chips.replace("\\begin{center}\\small", "\\begin{center}\n\\small").replace("{@{}l l@{}}", "{@{}ll@{}}")
    above = "\\begin{center}\n\\captionof{table}{Above}\\label{t:a}\n\\begin{tabular}{@{}lr@{}}\n\\toprule\na & b \\\\\n\\bottomrule\n\\end{tabular}\n\\end{center}"
    lined = "\\begin{center}\n\\begin{tabular}{|l|r|}\\hline\na & b \\\\ \\hline\nc & d \\\\ \\hline\n\\end{tabular}\n\\end{center}"
    cmid = "\\begin{center}\n\\begin{tabular}{@{}lr@{}}\n\\toprule\na & b \\\\\n\\cmidrule{1-1}\nc & d \\\\\n\\bottomrule\n\\end{tabular}\n\\end{center}"
    js.append("const cs = " + json.dumps([chips, above, lined, cmid]) + ";\nprocess.stdout.write(JSON.stringify(cs.map(c => { const m = c.match(TBL_RE), t = m && parseTable(m, null); return t && tableTex(t); })));")
    got = json.loads(subprocess.run(["node", "-e", "\n".join(js)], capture_output=True, text=True, timeout=60).stdout)
    assert got == [chips_out, above, lined, None], got
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    (tmp_path / "t.tex").write_text(f"\\documentclass{{course}}\n\\begin{{document}}\n{chips_out}\n{above}\n{lined}\n\\end{{document}}\n", encoding="utf-8")
    r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", "t.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
    assert r.returncode == 0, r.stdout[-2000:]


def test_subfigures(tmp_path):
    # Several images in one figure (subcaption's subfigure, each with its "(a) …" caption): in a row (\hfill), stacked
    # or in a grid (\par\medskip between rows), in a minipage with \captionsetup{type=figure} or a figure float. Read
    # and written back exactly; different widths stay LaTeX. It compiles and letters (a), (b)… afresh in each figure
    # with course.cls's own subfigure, with the caption package (subcaption is loaded for it) and with subcaption.
    lines = open(BUILDER, encoding="utf-8").read().split("\n")
    js = []
    for n in ("braced", "FIG_IMG", "parseFigure", "figTex"):
        start = next(i for i, l in enumerate(lines) if re.match(rf"^(const {n} = |function {n}\()", l))
        end = start + 1
        while end < len(lines) and not re.match(r"^(const|let|function|async function|//|[A-Za-z_$][\w$]*\.)", lines[end]):
            end += 1
        js.append("\n".join(lines[start:end]))

    def sub(p, c, w="0.48"):
        return (f"\\begin{{subfigure}}[t]{{{w}\\linewidth}}\\centering\n\\includegraphics[width=\\linewidth]{{figures/{p}}}"
                + (f"\n\\caption{{{c}}}" if c else "") + "\n\\end{subfigure}")
    M, E = "\\begin{center}\\begin{minipage}{\\linewidth}\\centering\\captionsetup{type=figure}\n", "\n\\end{minipage}\\end{center}"
    row = M + sub("a.png", "Before") + "\\hfill\n" + sub("b.png", "After $x$") + "\n\\caption{Two states.}" + E
    col = M + sub("a.png", "A", "0.6") + "\n\\par\\medskip\n" + sub("b.png", "B", "0.6") + E
    grid = M + sub("a.png", "1") + "\\hfill\n" + sub("b.png", "2") + "\n\\par\\medskip\n" + sub("a.png", "3") + "\n\\caption{Grid.}" + E
    flt = ("\\begin{figure}[h]\n\\centering\n" + sub("a.png", "x", "0.32") + "\\hfill\n" + sub("b.png", "y", "0.32") + "\\hfill\n"
           + sub("a.png", "z", "0.32") + "\n\\caption{Float}\\label{f:x}\n\\end{figure}")
    mixed = row.replace("{0.48\\linewidth}", "{0.3\\linewidth}", 1)
    js.append("const cs = " + json.dumps([row, col, grid, flt, mixed]) + ";\nprocess.stdout.write(JSON.stringify(cs.map(c => { const f = parseFigure(c); return f && [f.len === c.length, figTex(f), f.subs.length, f.cols]; })));")
    got = json.loads(subprocess.run(["node", "-e", "\n".join(js)], capture_output=True, text=True, timeout=60).stdout)
    assert got == [[True, row, 2, 2], [True, col, 2, 1], [True, grid, 3, 2], [True, flt, 3, 3], None], got
    os.makedirs(tmp_path / "figures")
    for name, rgb in (("a", (200, 60, 60)), ("b", (60, 60, 200))):
        cv2.imwrite(str(tmp_path / "figures" / f"{name}.png"), np.full((50, 80, 3), rgb, np.uint8))
    shutil.copy(os.path.join(ROOT, "tools", "course.cls"), tmp_path / "course.cls")
    import pypdfium2 as pdfium
    for name, pre in (("plain", ""), ("cap", "\\usepackage{caption}\n"), ("subcap", "\\usepackage{subcaption}\n")):
        (tmp_path / f"{name}.tex").write_text(f"\\documentclass{{course}}\n{pre}\\begin{{document}}\n{row}\n{col}\n{grid}\n{flt}\n\\end{{document}}\n", encoding="utf-8")
        r = subprocess.run(["pdflatex", "-interaction=nonstopmode", "-halt-on-error", f"{name}.tex"], cwd=tmp_path, capture_output=True, text=True, timeout=120)
        assert r.returncode == 0, (name, r.stdout[-2000:])
        text = " ".join(pg.get_textpage().get_text_range() for pg in pdfium.PdfDocument(str(tmp_path / f"{name}.pdf")))
        letters = re.findall(r"\(([a-z])\) ?(Before|After|A|B|1|2|3|x|y|z)\b", text)
        assert [l for l, _ in letters] == list("ab" "ab" "abc" "abc"), (name, letters)

