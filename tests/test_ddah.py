"""TAs' DDAHs: who sees them, Fill In's first draft, TAPP's spreadsheet and the form's PDF."""
import csv
import io
import json
import shutil

import pytest

from conftest import H
from server import ddah, store
from test_store import read
from test_teams import add, member

API = "/api/ddah/chandra/csc258/f26"

BOOK = {"format": "grade-builder/1", "course": {"code": "CSC258"},
        "evals": [{"id": "q1", "name": "Quiz 1", "label": "Quiz", "type": "test", "total": 10, "date": "2026-09-25", "time": "17:00"},
                  {"id": "a1", "name": "Assignment 1", "title": "Problem set", "type": "assignment", "total": 20, "date": "2026-10-02"},
                  {"id": "mt", "name": "Test 1", "title": "Midterm", "type": "test", "date": "2026-10-28", "time": "18:00", "where": "EX 100",
                   "dates": [{"date": "2026-10-29", "time": "09:00", "where": "BA 1170", "groups": ["t2"]}]},
                  {"id": "mk", "name": "Makeup", "type": "test", "makeupFor": "mt"}],
        "students": [{"num": str(1000 + i), "first": f"S{i}", "last": "L"} for i in range(9)] + [{"num": "999", "first": "D", "last": "L", "dropped": True}],
        "marks": {}}


def groups(ta_id):
    return {"format": "lectern-groups/1", "groups": [
        {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [str(ta_id)],
         "items": [{"id": "x", "day": 1, "start": "10:00", "end": "11:00", "where": "BA 2135"}]},
        {"id": "t2", "name": "TUT0102", "kind": "tutorial", "people": [], "items": [{"id": "y", "day": 3, "start": "10:00", "end": "12:00"}]}]}


@pytest.fixture()
def course(client, user):
    """chandra's csc258/f26 with two TAs (Belle runs TUT0101, with an office hour) and a coordinator."""
    tac, ta = member("belle@utoronto.ca", "belle")
    t2c, ta2 = member("tom@utoronto.ca", "tom")
    cc, co = member("cora@utoronto.ca", "cora")
    team = {"format": "lectern-team/1", "people": {str(ta["id"]): {"times": [{"id": "oh1", "kind": "office", "day": 3, "start": "14:00", "end": "15:30"}]}}}
    weeks = {"weeks": [{"label": f"Week {i}"} for i in range(1, 11)] + [{"label": "Reading Week", "isBreak": True}]}
    exam = {"settings": {"link": "mt", "duration": "110 minutes"}}
    d = {"format": "lectern-ddah/1", "course": {"position": "CSC258H1F", "title": "Computer Organization", "enrolment": 300},
         "people": {str(ta["id"]): {"hours": 60, "utorid": "curvebel", "first": True, "tutorial": "skills", "size": "small", "perSection": 25,
                                    "duties": [{"id": "a", "cat": "contact", "text": "TUT0101", "hours": 12},
                                               {"id": "b", "cat": "marking", "text": "Assignment 1", "n": 45, "mins": 12, "avail": "2026-10-03", "back": "7 days", "hours": 99},
                                               {"id": "c", "cat": "training", "text": "Training", "hours": 4},
                                               {"id": "d", "cat": "invigilation", "text": "Test 1", "hours": 2}]},
                    str(ta2["id"]): {"hours": 45, "duties": [{"id": "e", "cat": "prep", "text": "=cmd|' /C calc'!A0", "hours": 5}]}}}
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/grades.json": json.dumps(BOOK).encode(), "csc258/f26/groups.json": json.dumps(groups(ta["id"])).encode(),
              "csc258/f26/team.json": json.dumps(team).encode(), "csc258/f26/lectures.json": json.dumps(weeks).encode(),
              "csc258/f26/midterm/exam.json": json.dumps(exam).encode(), "csc258/f26/ddah.json": json.dumps(d).encode()}, "seed", r.head())
    assert add(client, "belle@utoronto.ca", "ta", who=tac).status_code == 200
    assert add(client, "tom@utoronto.ca", "ta", who=t2c).status_code == 200
    assert add(client, "cora@utoronto.ca", "coordinator", who=cc).status_code == 200
    return {"owner": user, "ta": ta, "tac": tac, "ta2": ta2, "t2c": t2c, "co": co, "cc": cc}


def test_only_the_leads_read_the_file_and_a_ta_reads_their_own(client, course):
    assert read(client, "priv", "csc258/f26/ddah.json") is not None
    assert read(course["cc"], "chandra.priv", "csc258/f26/ddah.json") is not None        # a coordinator
    for c in (course["tac"], course["t2c"]):
        assert read(c, "chandra.priv", "csc258/f26/ddah.json") is None                   # a TA: not everyone's
        tree = c.get("/api/store/chandra.priv/git/trees/main?recursive=1").get_json()["tree"]
        assert "csc258/f26/ddah.json" not in {t["path"] for t in tree}
        assert read(c, "chandra.priv", "csc258/f26/grades.json") is not None             # (the rest as before)
    mine = course["tac"].get(f"{API}/mine").get_json()
    assert mine["ddah"]["utorid"] == "curvebel" and mine["course"]["position"] == "CSC258H1F"
    assert course["t2c"].get(f"{API}/mine").get_json()["ddah"]["hours"] == 45
    assert client.get(f"{API}/mine").get_json()["ddah"] is None                          # the owner has none of their own
    # Only the leads make drafts or the spreadsheet.
    for path in (f"{API}/suggest?user={course['ta']['id']}", f"{API}/tapp.csv"):
        assert course["tac"].get(path).status_code == 403
        assert course["cc"].get(path).status_code == 200


def test_fill_in_drafts_from_the_offering(client, course):
    ta = course["ta"]["id"]
    ds = client.get(f"{API}/suggest?user={ta}").get_json()["duties"]
    by = {x["src"]: x for x in ds}
    assert by["train:first"]["hours"] == 4                       # a first appointment
    assert by["meet:initial"]["hours"] == 1 and by["meet:midterm"]["hours"] == 0.5
    assert by["sec:t1"]["cat"] == "contact" and by["sec:t1"]["hours"] == 10 and "TUT0101" in by["sec:t1"]["text"]   # 1 h × 10 weeks
    assert "sec:t2" not in by                                     # not theirs
    assert by["oh:oh1"]["hours"] == 15                            # 1.5 h × 10 weeks
    # Marking: 9 enrolled students between 2 TAs → 5 papers each; the makeup isn't marked separately.
    assert by["ev:a1"]["n"] == 5 and by["ev:a1"]["mins"] == 15 and by["ev:a1"]["hours"] == 1.25 and by["ev:a1"]["avail"] == "2026-10-03"
    assert by["ev:q1"]["mins"] == 3 and "ev:mk" not in by
    # Invigilation: each test session; the midterm's exam says 110 minutes → 2 h.
    assert by["inv:mt:1"]["hours"] == 2 and "session 1" in by["inv:mt:1"]["text"] and "EX 100" in by["inv:mt:1"]["text"]
    assert by["inv:mt:2"]["hours"] == 2 and "BA 1170" in by["inv:mt:2"]["text"]
    assert by["inv:q1:1"]["hours"] == 2 and "session" not in by["inv:q1:1"]["text"]        # one session: no number
    assert "inv:a1:1" not in by                                   # an assignment has no sessions
    # A duty taken off by hand stays off.
    r = store.Repo(course["owner"]["id"], "priv")
    d = json.loads(r.read("csc258/f26/ddah.json"))
    d["people"][str(ta)]["skip"] = ["ev:q1", "meet:midterm"]
    r.commit({"csc258/f26/ddah.json": json.dumps(d).encode()}, "skip", r.head())
    srcs = {x["src"] for x in client.get(f"{API}/suggest?user={ta}").get_json()["duties"]}
    assert "ev:q1" not in srcs and "meet:midterm" not in srcs and "ev:a1" in srcs
    assert client.get(f"{API}/suggest?user=99999").status_code == 404


def test_tapp_spreadsheet(client, course):
    r = client.get(f"{API}/tapp.csv")
    assert r.status_code == 200 and r.mimetype == "text/csv" and "attachment" in r.headers["Content-Disposition"]
    rows = list(csv.reader(io.StringIO(r.data.decode("utf-8-sig"))))
    head = rows[0]
    assert head[:8] == ["Position", "Last Name", "First Name", "UTORid", "Email", "Assignment Hours", "Hours 1", "Duty 1"]
    belle = next(x for x in rows[1:] if x[1] == "BELLE" or x[2] == "BELLE")
    assert belle[0] == "CSC258H1F" and belle[3] == "curvebel" and belle[5] == "60"
    duties = list(zip(belle[6::2], belle[7::2]))
    notes = [t for h, t in duties if t.startswith("note:")]
    assert "note:Tutorial category: Skill development" in notes and "note:First TA appointment: yes" in notes
    assert "note:Estimated enrolment in the course: 300" in notes
    work = [(h, t) for h, t in duties if t and not t.startswith("note:")]
    assert work[0] == ("4", "training:Training")                                      # in the form's order
    assert ("9", "marking:Assignment 1 (45 × 12 min; available Sat Oct 3, 2026; turnaround 7 days)") in work   # 45 × 12 min: 9 h
    assert ("12", "contact:TUT0101") in work and ("2", "other:Invigilation: Test 1") in work
    tom = next(x for x in rows[1:] if x is not belle)
    assert tom[7] == "note:Estimated enrolment in the course: 300" and "note:First TA appointment: no" in tom and "prep:=cmd" in ",".join(tom)      # (inside a duty: no formula)
    assert all(len(x) == len(head) for x in rows)
    assert ddah._cell("=1+1") == "'=1+1" and ddah._cell("Belle") == "Belle"


def test_totals_and_names():
    p = {"duties": [{"cat": "marking", "n": 45, "mins": 12, "hours": 1}, {"cat": "contact", "hours": "12"}, {"cat": "training", "hours": 4}, {"cat": "nope", "hours": 9}]}
    assert ddah.totals(p) == (21.0, 4.0)
    assert ddah.split_name("Belle Curve") == ("Belle", "Curve") and ddah.split_name("Curve, Belle") == ("Belle", "Curve")
    assert ddah.split_name("Mononym") == ("Mononym", "")
    assert [ddah._duration(x) for x in ("110 minutes", "2 hours", "1.5 h", "2h 30m", "90", "")] == [110, 120, 90, 150, 90, 0]
    assert ddah.tex("50% of $x & {y}_1 ~ #2 \\ é ✓") == r"50\% of \$x \& \{y\}\_1 \textasciitilde{} \#2 \textbackslash{} é ?"


@pytest.mark.skipif(not shutil.which("pdflatex"), reason="no LaTeX")
def test_the_form_as_a_pdf(client, course):
    ta, ta2 = course["ta"]["id"], course["ta2"]["id"]
    r = client.get(f"{API}/pdf?user={ta}&download=1")
    assert r.status_code == 200, r.get_json()
    assert r.data[:4] == b"%PDF" and "attachment" in r.headers["Content-Disposition"]
    assert client.get(f"{API}/pdf?user=all").data[:4] == b"%PDF"
    assert course["tac"].get(f"{API}/pdf?user={ta}").status_code == 200        # their own
    assert course["tac"].get(f"{API}/pdf?user={ta2}").status_code == 403       # not someone else's
    assert course["tac"].get(f"{API}/pdf?user=all").status_code == 403
    assert client.get(f"{API}/pdf?user={course['co']['id']}").status_code == 404   # no DDAH for them


def test_export_leaves_ddahs_out():
    from server import transfer
    assert "ddah.json" in transfer.LEFT_OUT
