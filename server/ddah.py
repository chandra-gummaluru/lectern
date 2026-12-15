"""DDAHs: each TA's Description of Duties and Allocation of Hours (the job description CUPE 3902 Unit 1 asks for).

Built on the offering's page in Lectern (DDAHs), with a first draft from what Lectern already knows: the
sections a TA runs and their office hours (contact time), the gradebook's evaluations (marking, as the form's
marking worksheet: papers × minutes each), the tests' sessions (invigilation), and the usual meetings and
training. Then exported: a spreadsheet in the columns TAPP's DDAH import reads (Hours 1, Duty 1, …, each
duty "<category>:<text>"), or the DDAH form as a PDF to sign.

Kept in the offering's private files, <course>/<term>/ddah.json:

  { "format": "lectern-ddah/1",
    "course": { "position": "CSC258H1F", "title": "Computer Organization", "department": "Computer Science",
                "supervisor": "Chandra Gummaluru", "enrolment": 300 },
    "people": { "<user id>": {
        "hours": 60, "utorid": "", "first": false, "otherCampus": false,
        "tutorial": "discussion" | "skills" | "review" | "lab" | "none" | "", "size": "small" | "large" | "",
        "perSection": 30,
        "duties": [ { "id", "cat": "training" | "meeting" | "prep" | "contact" | "marking" | "invigilation" | "other",
                      "text": "TUT0101: Mon 10:00–11:00 × 12 weeks", "hours": 12,
                      "n": 50, "mins": 12, "avail": "2026-10-03", "back": "7 days",   (marking: the worksheet's row)
                      "src": "sec:t1" } ],    (made by Fill In; a duty changed by hand loses it, and Fill In leaves it be)
        "skip": ["ev:q1"],                    (Fill In's duties taken off by hand: not put back)
        "updated": "<iso time>" } } }

A marking duty's hours are its papers × minutes ÷ 60. Training is apart from the position's hours (the form:
"Training hours are additional to 'total hours' for the position"); the rest should add up to them.

Who: the owner and coordinators read and change the file (through the store, like team.json). Nobody else on
the team reads it (teams.Access.can_read): a TA sees their own, here, and its PDF.

  GET /api/ddah/<owner>/<course>/<term>/mine                 your own DDAH, and the course's details
  GET /api/ddah/<owner>/<course>/<term>/suggest?user=<id>    owner, coordinators: Fill In's duties for them
  GET /api/ddah/<owner>/<course>/<term>/tapp.csv             owner, coordinators: every DDAH, for TAPP's DDAH import
  GET /api/ddah/<owner>/<course>/<term>/pdf?user=<id>|all    the form: owner, coordinators (anyone's, or all); others their own
"""
import csv
import datetime as dt
import io
import json
import math
import os
import re

from flask import Blueprint, Response, g, jsonify, request, send_file

from . import db
from .auth import Refusal, signed_in

ddah_bp = Blueprint("ddah", __name__)

FILE = "ddah.json"
LEADS = ("owner", "coordinator")
CATS = ("training", "meeting", "prep", "contact", "marking", "invigilation", "other")
CAT_NAME = {"training": "Training", "meeting": "Meetings", "prep": "Preparation", "contact": "Contact Time",
            "marking": "Marking/Grading", "invigilation": "Exam/Test Invigilation", "other": "Other Duties"}
TAPP_CAT = {"training": "training", "meeting": "meeting", "prep": "prep", "contact": "contact", "marking": "marking",
            "invigilation": "other", "other": "other"}
TUTORIAL = {"discussion": "Discussion-based", "skills": "Skill development", "review": "Exam / test / assignment review",
            "lab": "Laboratories / practicals", "none": "None"}
SIZE = {"small": "30 students or less", "large": "31 students or more"}
DAY3 = ["", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
WEEKS = 12              # teaching weeks, when the offering's Activities don't say
FIRST_TRAINING = 4      # hours: a first appointment's mandatory training (the form)
_HM = re.compile(r"^(\d{1,2}):(\d{2})$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


# ── The offering, and who's asking ───────────────────────────────────
def _where(owner, course, term):
    from .teams import clean_offering, owner_by_handle, role_of
    o = owner_by_handle(owner)
    off = clean_offering(f"{course}/{term}")
    role = role_of(g.user["id"], o["id"], off)
    if not role:
        raise Refusal(404, "No such course offering.")
    return o, off, role


def _lead(role):
    if role not in LEADS:
        raise Refusal(403, "Only the offering's owner and coordinators can do that.")


def _read(owner_id, off, name, default=None):
    from .store import Repo
    raw = Repo(owner_id, "priv").read(f"{off}/{name}")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        d = None
    return d if isinstance(d, (dict, list)) else default


def _list(x):
    return x if isinstance(x, list) else []


def _dict(x):
    return x if isinstance(x, dict) else {}


def _num(x, lo=0.0, hi=10000.0):
    try:
        v = float(x)
    except (TypeError, ValueError):
        return 0.0
    return v if math.isfinite(v) and lo <= v <= hi else 0.0


def _s(x, n=500):
    return str(x if x is not None else "").replace("\r", " ").replace("\n", " ").strip()[:n]


def _team(owner, off):
    """Everyone on the team: {id: {name, email, role}}, the owner first; then whoever was added and hasn't
    accepted yet, by their pid (teams.py: their DDAH can be made before they join)."""
    from .teams import invitees
    out = {str(owner["id"]): {"name": owner["name"] or owner["email"], "email": owner["email"], "role": "owner"}}
    for r in db.all_("SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id "
                     "WHERE m.owner_id = ? AND m.offering = ? ORDER BY u.name", (owner["id"], off)):
        out[str(r["id"])] = {"name": r["name"] or r["email"], "email": r["email"], "role": r["role"]}
    for pid, r in invitees(owner["id"], off).items():
        out.setdefault(pid, {"name": r["name"] or r["email"], "email": r["email"], "role": r["role"], "pending": True})
    return out


def load(owner_id, off):
    d = _read(owner_id, off, FILE, {})
    d = d if isinstance(d, dict) else {}
    return {"course": _dict(d.get("course")), "people": {str(k): _dict(v) for k, v in _dict(d.get("people")).items()}}


def duty_hours(x):
    """A duty's hours: a marking duty's from its worksheet row (papers × minutes), any other's as typed."""
    if x.get("cat") == "marking" and (x.get("n") not in (None, "") or x.get("mins") not in (None, "")):
        return round(_num(x.get("n"), 0, 100000) * _num(x.get("mins"), 0, 10000) / 60, 2)
    return round(_num(x.get("hours")), 2)


def duties_of(p):
    return [x for x in _list(p.get("duties")) if isinstance(x, dict) and x.get("cat") in CATS]


def totals(p):
    """(hours on duties, training hours): training is apart from the position's hours."""
    ds = duties_of(p)
    work = sum(duty_hours(x) for x in ds if x["cat"] != "training")
    return round(work, 2), round(sum(duty_hours(x) for x in ds if x["cat"] == "training"), 2)


def split_name(name):
    """("First", "Last") from an account's one name: "Belle Curve" → ("Belle", "Curve"); "Curve, Belle" too."""
    n = _s(name, 200)
    if "," in n:
        last, _, first = n.partition(",")
        return first.strip(), last.strip()
    w = n.split()
    return (" ".join(w[:-1]), w[-1]) if len(w) > 1 else (n, "")


# ── Fill In: a first draft of someone's duties ───────────────────────
def _mins(a, b):
    m1, m2 = _HM.match(str(a or "")), _HM.match(str(b or ""))
    if not (m1 and m2):
        return 0
    v = (int(m2[1]) * 60 + int(m2[2])) - (int(m1[1]) * 60 + int(m1[2]))
    return v if 0 < v <= 16 * 60 else 0


def _hrs(m):
    return round(m / 60, 2)


def _fmt_h(h):
    h = round(float(h), 2)
    return f"{int(h)}" if h == int(h) else f"{h:g}"


def _when(x):
    d = DAY3[x.get("day")] if isinstance(x.get("day"), int) and 1 <= x.get("day") <= 7 else ""
    t = f"{x.get('start')}–{x.get('end')}" if x.get("start") and x.get("end") else _s(x.get("start"), 10)
    return " ".join(v for v in (d, t) if v)


def _date_text(iso):
    try:
        d = dt.date.fromisoformat(str(iso))
    except ValueError:
        return ""
    return f"{d.strftime('%a %b')} {d.day}, {d.year}"


def _duration(text):
    """Minutes, from an exam's Duration ("110 minutes", "2 hours", "1.5 h", "2h 30m", "90"), or 0."""
    t = str(text or "").lower()
    h = re.search(r"(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b", t)
    m = re.search(r"(\d+)\s*(?:m|min|mins|minute|minutes)\b", t)
    if h or m:
        return round((float(h[1]) if h else 0) * 60 + (int(m[1]) if m else 0))
    bare = re.fullmatch(r"\s*(\d{2,3})\s*", t)
    return int(bare[1]) if bare else 0


def _exam_minutes(owner_id, off):
    """{evaluation id: minutes}: from each exam whose settings link it to an evaluation and give a Duration."""
    from .store import Repo
    root = os.path.join(Repo(owner_id, "priv").root, *off.split("/"))
    out = {}
    try:
        names = os.listdir(root)
    except OSError:
        return out
    for n in names:
        p = os.path.join(root, n, "exam.json")
        if n[:1] in "._" or not os.path.isfile(p):
            continue
        try:
            with open(p, encoding="utf-8") as f:
                st = _dict(_dict(json.load(f)).get("settings"))
        except (OSError, ValueError):
            continue
        m = _duration(st.get("duration"))
        if st.get("link") and m:
            out[str(st["link"])] = m
    return out


def _paper_minutes(e):
    """A first guess at the minutes to mark one paper of an evaluation."""
    words = f"{e.get('name', '')} {e.get('label', '')} {e.get('title', '')}".lower()
    if "quiz" in words:
        return 3
    if "exam" in words:
        return 20
    return {"test": 10, "exam": 20, "assignment": 15, "project": 20, "lab": 5}.get(e.get("type"), 10)


def suggest(owner, off, uid):
    """Fill In's duties for one person: [duty], each with a src (what it was made from)."""
    uid = str(uid)
    book = _dict(_read(owner["id"], off, "grades.json", {}))
    groups = _list(_dict(_read(owner["id"], off, "groups.json", {})).get("groups"))
    team = _dict(_read(owner["id"], off, "team.json", {}))
    lect = _dict(_read(owner["id"], off, "lectures.json", {}))
    me = load(owner["id"], off)["people"].get(uid, {})
    weeks = len([w for w in _list(lect.get("weeks")) if isinstance(w, dict) and not w.get("isBreak")]) or WEEKS
    out = []

    def add(src, cat, text, hours, **more):
        out.append({"id": src.replace(":", "-"), "cat": cat, "text": text, "hours": round(hours, 2), "src": src, **more})

    if me.get("first"):
        add("train:first", "training", "Mandatory TA training (first TA appointment)", FIRST_TRAINING)
    add("meet:initial", "meeting", "Initial DDAH meeting with the course supervisor", 1)
    add("meet:midterm", "meeting", "Midterm DDAH review", 0.5)

    # Contact time: the sections they run, every teaching week; and their times to chat (office hours).
    from .hub import section_kind
    kind_name = {"lecture": "Lecture", "tutorial": "Tutorial", "lab": "Lab"}
    for gr in groups:
        if not isinstance(gr, dict) or uid not in {str(p) for p in _list(gr.get("people"))}:
            continue
        items = [x for x in _list(gr.get("items")) if isinstance(x, dict)]
        m = sum(_mins(x.get("start"), x.get("end")) for x in items)
        when = ", ".join(w for w in (_when(x) for x in items) if w)
        name = _s(gr.get("name"), 60) or "a section"
        add(f"sec:{gr.get('id')}", "contact", f"{kind_name.get(section_kind(gr), 'Section')} {name}"
            + (f" ({when})" if when else "") + f": {_fmt_h(_hrs(m))} h a week × {weeks} weeks", _hrs(m) * weeks)
    for x in _list(_dict(_dict(team.get("people")).get(uid)).get("times")):
        if isinstance(x, dict) and x.get("kind") == "office":
            m = _mins(x.get("start"), x.get("end"))
            add(f"oh:{x.get('id') or _when(x)}", "contact", f"Office hours ({_when(x) or 'time to be set'}): "
                f"{_fmt_h(_hrs(m))} h a week × {weeks} weeks", _hrs(m) * weeks)

    # Marking: each evaluation's papers shared among the TAs; invigilating each test's sessions.
    evals = [e for e in _list(book.get("evals")) if isinstance(e, dict) and e.get("id") and not e.get("makeupFor")]
    students = [s for s in _list(book.get("students")) if isinstance(s, dict) and not s.get("dropped")]
    tas = max(1, sum(1 for p in _team(owner, off).values() if p["role"] == "ta"))
    share = math.ceil(len(students) / tas) if students else 0
    lengths = _exam_minutes(owner["id"], off)
    for e in evals:
        name = _s(e.get("name"), 80) or "Evaluation"
        title = _s(e.get("title"), 80)
        label = f"{name} ({title})" if title else name
        avail = ""
        if _DATE.match(str(e.get("date") or "")):
            avail = (dt.date.fromisoformat(e["date"]) + dt.timedelta(days=1)).isoformat()
        mins = _paper_minutes(e)
        add(f"ev:{e['id']}", "marking", label, round(share * mins / 60, 2), n=share, mins=mins, avail=avail, back="7 days")
    for e in evals:
        if e.get("type") not in ("test", "exam"):
            continue
        m = lengths.get(str(e["id"])) or 120
        hours = math.ceil(m / 30) / 2      # to the half hour
        rows = [("1", e)] + [(str(k + 2), d) for k, d in enumerate(x for x in _list(e.get("dates")) if isinstance(x, dict))]
        rows += [(str(len(rows) + k + 1), x) for k, x in enumerate(x for x in _list(e.get("sittings")) if isinstance(x, dict))]
        many = len(rows) > 1
        for n, x in rows:
            bits = [_date_text(x.get("date")), _s(x.get("time"), 10), ", ".join(v for v in (_s(x.get("where"), 80), _s(x.get("room"), 40)) if v)]
            when = ", ".join(b for b in bits if b)
            add(f"inv:{e['id']}:{n}", "invigilation", f"{_s(e.get('name'), 80) or 'Test'}" + (f", session {n}" if many else "")
                + (f": {when}" if when else ""), hours)
    skip = set(_list(me.get("skip")))
    return [x for x in out if x["src"] not in skip]


# ── TAPP's DDAH import: a spreadsheet ────────────────────────────────
def _notes(course, p):
    """The form's facts with no hours, as TAPP's notes."""
    out = []
    if course.get("enrolment") not in (None, ""):
        out.append(f"Estimated enrolment in the course: {_s(course.get('enrolment'), 20)}")
    if p.get("perSection") not in (None, ""):
        out.append(f"Enrolment per TA section at the time of the DDAH: {_s(p.get('perSection'), 20)}")
    if p.get("tutorial") in TUTORIAL:
        out.append(f"Tutorial category: {TUTORIAL[p['tutorial']]}")
    if p.get("size") in SIZE:
        out.append(f"Tutorial size: {SIZE[p['size']]}")
    out.append(f"First TA appointment: {'yes' if p.get('first') else 'no'}")
    return out


def duty_text(x):
    """A duty as the form (and TAPP) say it: a marking duty with its worksheet row."""
    t = _s(x.get("text")) or CAT_NAME.get(x.get("cat"), "Duty")
    if x.get("cat") == "marking":
        bits = []
        if x.get("n") not in (None, "") or x.get("mins") not in (None, ""):
            bits.append(f"{_fmt_h(_num(x.get('n'), 0, 100000))} × {_fmt_h(_num(x.get('mins'), 0, 10000))} min")
        if _DATE.match(str(x.get("avail") or "")):
            bits.append(f"available {_date_text(x['avail'])}")
        if _s(x.get("back")):
            bits.append(f"turnaround {_s(x.get('back'), 60)}")
        if bits:
            t += f" ({'; '.join(bits)})"
    if x.get("cat") == "invigilation" and not t.lower().startswith(("invigilat", "proctor")):
        t = f"Invigilation: {t}"
    return t


def _cell(v):
    """A spreadsheet cell that can't run as a formula (a name typed as =…)."""
    s = str(v)
    return f"'{s}" if s[:1] in ("=", "+", "-", "@", "\t") else s


def tapp_rows(owner, off):
    d = load(owner["id"], off)
    team = _team(owner, off)
    course = d["course"]
    rows = []
    for uid, p in d["people"].items():
        if uid not in team:
            continue
        first, last = split_name(team[uid]["name"])
        duties = [(0, f"note:{n}") for n in _notes(course, p)]
        duties += [(duty_hours(x), f"{TAPP_CAT[x['cat']]}:{duty_text(x)}") for x in sorted(duties_of(p), key=lambda x: CATS.index(x["cat"]))]
        rows.append({"position": _s(course.get("position"), 40), "last": last, "first": first, "utorid": _s(p.get("utorid"), 40),
                     "email": team[uid]["email"], "hours": _fmt_h(_num(p.get("hours"))), "duties": duties})
    rows.sort(key=lambda r: (r["last"].lower(), r["first"].lower()))
    return rows


def tapp_csv(owner, off):
    rows = tapp_rows(owner, off)
    most = max([len(r["duties"]) for r in rows] + [0])
    head = ["Position", "Last Name", "First Name", "UTORid", "Email", "Assignment Hours"]
    for i in range(1, most + 1):
        head += [f"Hours {i}", f"Duty {i}"]
    f = io.StringIO()
    w = csv.writer(f, lineterminator="\r\n")
    w.writerow(head)
    for r in rows:
        line = [_cell(r[k]) for k in ("position", "last", "first", "utorid", "email")] + [r["hours"]]
        for h, t in r["duties"]:
            line += [_fmt_h(h), _cell(t)]
        w.writerow(line + [""] * (len(head) - len(line)))
    return "﻿" + f.getvalue()


# ── The DDAH form, as a PDF ──────────────────────────────────────────
_TEX = {"\\": r"\textbackslash{}", "{": r"\{", "}": r"\}", "$": r"\$", "&": r"\&", "#": r"\#", "%": r"\%", "_": r"\_",
        "^": r"\textasciicircum{}", "~": r"\textasciitilde{}", "<": r"\textless{}", ">": r"\textgreater{}", "|": r"\textbar{}",
        "–": "--", "—": "---", "×": r"$\times$", "÷": r"$\div$", "‘": "`", "’": "'", "“": "``", "”": "''", "…": r"\dots{}"}


def tex(s):
    """Text for LaTeX: its special characters spelled out, and anything outside Latin-1 left out."""
    out = []
    for ch in _s(s, 2000):
        if ch in _TEX:
            out.append(_TEX[ch])
        elif ord(ch) < 32:
            out.append(" ")
        elif ord(ch) < 256:
            out.append(ch)
        else:
            out.append("?")
    return "".join(out)


def _box(on):
    return r"\fbox{\makebox[0.6em]{" + ("X" if on else r"\phantom{X}") + "}}"


def _form(course, who, p, institution):
    work, training = totals(p)
    ds = duties_of(p)
    by = {c: [x for x in ds if x["cat"] == c] for c in CATS}
    L = []
    L.append(r"\begin{center}{\Large\bfseries Description of Duties and Allocation of Hours (DDAH) Form}\\[2pt]"
             + tex(institution) + r" \,·\, All duties of the position shall be specified on this form.\end{center}")
    L.append(r"\vspace{2pt}\renewcommand{\arraystretch}{1.35}")
    L.append(r"\begin{tabularx}{\linewidth}{@{}>{\bfseries}l X >{\bfseries}l X@{}}")
    L.append(f"Teaching Assistant & {tex(who['name'])} & UTORid & {tex(p.get('utorid'))} \\\\ \\hline")
    L.append(f"Course Code & {tex(course.get('position'))} & Course Title & {tex(course.get('title'))} \\\\ \\hline")
    L.append(f"Department & {tex(course.get('department'))} & Course Supervisor & {tex(course.get('supervisor'))} \\\\ \\hline")
    L.append(f"Estimated Enrolment & {tex(course.get('enrolment'))} & Enrolment per TA Section & {tex(p.get('perSection'))} \\\\ \\hline")
    L.append(f"Hours for the Position & {_fmt_h(_num(p.get('hours')))} & First TA Appointment? & {_box(p.get('first'))} Yes \\quad {_box(not p.get('first'))} No \\\\ \\hline")
    L.append(r"\end{tabularx}\par\smallskip")
    opt = lambda on, label: r"\mbox{" + f"{_box(on)} {tex(label)}" + "}"
    L.append(r"{\raggedright{\bfseries Tutorial Category Type:} " + r" \quad ".join(opt(p.get("tutorial") == k, v) for k, v in TUTORIAL.items()) + r"\par}\smallskip")
    L.append(r"{\bfseries Tutorial Size:} " + r" \quad ".join(opt(p.get("size") == k, v) for k, v in SIZE.items()) + r"\par\smallskip")
    L.append(r"{\bfseries Teaching on a campus different from your affiliated campus?} "
             + f"{opt(p.get('otherCampus'), 'Yes')} \\quad {opt(not p.get('otherCampus'), 'No')}\\par\\medskip")

    # The duties: as the form, by kind, each with its hours; then the total, then training (apart from it).
    L.append(r"\renewcommand{\arraystretch}{1.25}")
    L.append(r"\begin{longtable}{@{}p{0.62\linewidth} p{0.14\linewidth} r p{0.07\linewidth}@{}}")
    L.append(r"\hline\bfseries Responsibility / Activity & \bfseries Time / Task & \bfseries Total Time & \bfseries Revised \\ \hline\endhead")

    def section(cat, label=None, rows=None):
        rows = by[cat] if rows is None else rows
        L.append(f"\\multicolumn{{4}}{{@{{}}l}}{{\\bfseries {tex(label or CAT_NAME[cat])}}} \\\\")
        if not rows:
            L.append(r"\quad\textit{None} & & & \\")
        for x in rows:
            each = ""
            if x["cat"] == "marking" and (x.get("n") not in (None, "") or x.get("mins") not in (None, "")):
                each = f"{_fmt_h(_num(x.get('n'), 0, 100000))} $\\times$ {_fmt_h(_num(x.get('mins'), 0, 10000))} min"
            L.append(f"\\quad {tex(_s(x.get('text')) or CAT_NAME[cat])} & {each} & {_fmt_h(duty_hours(x))} h & \\\\")
        L.append(r"\hline")

    section("meeting")
    section("prep")
    section("contact")
    section("invigilation")
    section("other")
    section("marking", "Marking/Grading (see the worksheet below)")
    L.append(f"\\bfseries Total of the duties above & & \\bfseries {_fmt_h(work)} h & \\\\")
    L.append(f"\\bfseries Total hours for the position (as per letter of offer) & & \\bfseries {_fmt_h(_num(p.get('hours')))} h & \\\\ \\hline")
    section("training", "Training (in addition to the position's hours)")
    L.append(f"\\bfseries Total training hours & & \\bfseries {_fmt_h(training)} h & \\\\ \\hline")
    L.append(r"\end{longtable}")

    # The marking worksheet.
    L.append(r"\subsection*{Marking / Grading Worksheet}")
    L.append(r"\begin{longtable}{@{}p{0.31\linewidth} r r r p{0.17\linewidth} p{0.13\linewidth}@{}}")
    L.append(r"\hline\bfseries Assignment & \bfseries \# & \bfseries Min. each & \bfseries Hours & \bfseries Available to TA & \bfseries Turnaround \\ \hline\endhead")
    for x in by["marking"]:
        L.append(f"{tex(_s(x.get('text')) or 'Marking')} & {tex(_fmt_h(_num(x.get('n'), 0, 100000)) if x.get('n') not in (None, '') else '')} & "
                 f"{tex(_fmt_h(_num(x.get('mins'), 0, 10000)) if x.get('mins') not in (None, '') else '')} & {_fmt_h(duty_hours(x))} & "
                 f"{tex(_date_text(x.get('avail')) if _DATE.match(str(x.get('avail') or '')) else '')} & {tex(x.get('back'))} \\\\")
    if not by["marking"]:
        L.append(r"\textit{None} & & & & & \\")
    L.append(r"\hline\end{longtable}")

    # Signatures.
    L.append(r"\vfill\renewcommand{\arraystretch}{2.2}")
    L.append(r"\begin{tabularx}{\linewidth}{@{}l X l p{0.16\linewidth}@{}}")
    for who_ in ("Prepared by (Course Supervisor)", "Approved by (Chair/Designated Authority)", "Accepted by (Teaching Assistant)"):
        L.append(f"{tex(who_)} & \\hrulefill & Date & \\hrulefill \\\\")
    L.append(r"\end{tabularx}")
    L.append(r"\par\smallskip{\small\bfseries Mid-Course Review Changes (if any)}\par{\small Prepared by (Course Supervisor) \hrulefill\ Date \rule{6em}{0.4pt}"
             r" \quad Approved by (Chair) \hrulefill \quad Accepted by (TA) \hrulefill}")
    return "\n".join(L)


def form_pdf(owner, off, uids):
    from .scanning import _compile, latex_ok
    if not latex_ok():
        raise Refusal(503, "This Lectern can't make PDFs: its server doesn't have LaTeX (pdflatex). Ask whoever runs it to install TeX Live.")
    d = load(owner["id"], off)
    team = _team(owner, off)
    inst = os.environ.get("LECTERN_INSTITUTION") or "University of Toronto"
    pages = [_form(d["course"], team[u], d["people"][u], inst) for u in uids if u in team and u in d["people"]]
    if not pages:
        raise Refusal(404, "There's no DDAH to print yet.")
    src = "\n".join([
        r"\documentclass[10pt]{article}",
        r"\usepackage[letterpaper,margin=0.65in,includefoot]{geometry}",
        r"\usepackage[T1]{fontenc}", r"\usepackage[latin1]{inputenc}", r"\usepackage{lmodern}",
        r"\usepackage{array,longtable,tabularx}",
        r"\renewcommand{\familydefault}{\sfdefault}", r"\setlength{\parindent}{0pt}", r"\setlength{\LTpre}{2pt}", r"\setlength{\LTpost}{2pt}", r"\setlength{\LTleft}{0pt}", r"\setlength{\LTright}{\fill}",
        r"\pagestyle{empty}",
        r"\begin{document}",
        "\n\\newpage\n".join(pages),
        r"\end{document}", ""])
    return _compile({"ddah.tex": src.encode("latin-1", "replace")}, "ddah.tex")


# ── The API ──────────────────────────────────────────────────────────
@ddah_bp.get("/api/ddah/<owner>/<course>/<term>/mine")
@signed_in
def mine(owner, course, term):
    o, off, role = _where(owner, course, term)
    d = load(o["id"], off)
    p = d["people"].get(str(g.user["id"]))
    return jsonify(role=role, course=d["course"], ddah=p, me=g.user["id"])


@ddah_bp.get("/api/ddah/<owner>/<course>/<term>/suggest")
@signed_in
def suggest_api(owner, course, term):
    o, off, role = _where(owner, course, term)
    _lead(role)
    uid = str(request.args.get("user") or "")
    if uid not in _team(o, off):
        raise Refusal(404, "They're not on this offering's teaching team.")
    return jsonify(duties=suggest(o, off, uid))


@ddah_bp.get("/api/ddah/<owner>/<course>/<term>/tapp.csv")
@signed_in
def tapp_api(owner, course, term):
    o, off, role = _where(owner, course, term)
    _lead(role)
    r = Response(tapp_csv(o, off).encode("utf-8"), mimetype="text/csv")
    r.headers["Content-Disposition"] = f'attachment; filename="{off.replace("/", "-")}-ddahs-tapp.csv"'
    return r


@ddah_bp.get("/api/ddah/<owner>/<course>/<term>/pdf")
@signed_in
def pdf_api(owner, course, term):
    o, off, role = _where(owner, course, term)
    who = str(request.args.get("user") or "")
    me = str(g.user["id"])
    if role not in LEADS and who != me:
        raise Refusal(403, "You can print only your own DDAH.")
    d = load(o["id"], off)
    team = _team(o, off)
    uids = sorted((u for u in d["people"] if u in team), key=lambda u: split_name(team[u]["name"])[::-1]) if who == "all" else [who]
    pdf = form_pdf(o, off, uids)
    name = "ddahs" if who == "all" else re.sub(r"[^\w-]+", "-", team.get(who, {}).get("name", "ddah")).strip("-").lower() + "-ddah"
    return send_file(io.BytesIO(pdf), mimetype="application/pdf", as_attachment=bool(request.args.get("download")),
                     download_name=f"{off.replace('/', '-')}-{name}.pdf", max_age=0)
