"""Calendar feeds (calfeed.py): each person's link, what's in it for the team and for a student, changes to the
calendar as a calendar app sees them, and resetting the link."""
import json

import pytest

from conftest import H
from server import app, calfeed, store
from test_hub import publish, with_tabs
from test_students import sign_in
from test_teams import add, member

HUB = "/api/hub/chandra/csc258/f26"

CAL = {"format": "lectern-calendar/1", "start": "2026-09-08", "end": "2026-12-07",
       "changes": [{"id": "c1", "ref": "g:l1:m", "date": "2026-10-12", "kind": "cancel"},
                   {"id": "c2", "ref": "g:t1:x", "date": "2026-10-20", "kind": "move", "to": {"date": "2026-10-21", "start": "16:00", "end": "17:00", "where": "BA", "room": "2135"}}],
       "events": [{"id": "rv", "kind": "other", "title": "Review session", "date": "2026-11-20", "start": "15:00", "end": "17:00", "where": "MP 102"},
                  {"id": "t2x", "kind": "tutorial", "title": "Extra tutorial", "date": "2026-11-21", "start": "10:00", "end": "11:00", "groups": ["t2"]},
                  {"id": "ad", "kind": "other", "title": "Drop deadline", "date": "2026-11-02"}]}
BOOK = {"format": "grade-builder/1",
        "evals": [{"id": "mt", "name": "Midterm", "type": "test", "date": "2026-10-28", "time": "18:10", "where": "EX 100",
                   "dates": [{"id": "d2", "groups": ["t2"], "date": "2026-10-29", "time": "09:00", "where": "BA 1170"}],
                   "sittings": [{"id": "s1", "date": "2026-10-30", "time": "09:00", "where": "AC 223"}]},
                  {"id": "a1", "name": "Assignment 1", "type": "assignment", "date": "2026-10-02", "time": "23:59"},
                  {"id": "fe", "name": "Final Exam", "type": "test", "date": "", "time": ""}],
        "students": [{"num": "1001", "first": "Maya", "last": "C", "f": {"email": "maya@mail.utoronto.ca"}, "groups": ["l1", "t1"]},
                     {"num": "1002", "first": "Ben", "last": "O", "f": {"email": "ben@mail.utoronto.ca"}, "groups": ["l1", "t2"]}],
        "marks": {}}
ACC = {"format": "lectern-accommodations/1", "requests": [{"id": "r1", "kind": "sitting", "eval": "mt", "sitting": "s1", "student": "1002", "status": "approved"}]}


def groups(owner_id, ta_id):
    return {"format": "lectern-groups/1", "groups": [
        {"id": "l1", "name": "LEC0101", "kind": "lecture", "people": [str(owner_id)],
         "items": [{"id": "m", "day": 1, "start": "10:00", "end": "11:00", "where": "MP 102"}, {"id": "w", "day": 3, "start": "10:00", "end": "11:00", "where": "MP 102"}]},
        {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [str(ta_id)], "items": [{"id": "x", "day": 2, "start": "14:00", "end": "15:00", "where": "BA 3175"}]},
        {"id": "t2", "name": "TUT0102", "kind": "tutorial", "people": [], "items": [{"id": "y", "day": 4, "start": "09:00", "end": "10:00"}]}]}


@pytest.fixture()
def course(client, user):
    publish(user, with_tabs(lectures="signed-in"))
    tac, ta = member("belle@utoronto.ca", "belle")
    team = {"format": "lectern-team/1", "people": {str(user["id"]): {"times": [{"id": "oh", "kind": "office", "day": 5, "start": "13:00", "end": "14:00", "where": "BA 4010"}]},
                                                   str(ta["id"]): {"times": [{"id": "ob", "kind": "office", "day": 3, "start": "15:00", "end": "16:00"}]}}}
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/grades.json": json.dumps(BOOK).encode(), "csc258/f26/groups.json": json.dumps(groups(user["id"], ta["id"])).encode(),
              "csc258/f26/team.json": json.dumps(team).encode(), "csc258/f26/calendar.json": json.dumps(CAL).encode(),
              "csc258/f26/accommodations.json": json.dumps(ACC).encode(),
              "csc258/f26/midterm/exam.json": json.dumps({"settings": {"link": "mt", "duration": "110 minutes"}}).encode()}, "seed", r.head())
    assert add(client, "belle@utoronto.ca", "ta", who=tac).status_code == 200
    return {"owner": user, "ta": ta, "tac": tac}


def parse(text):
    """The feed's events: {UID: {property: value}} (lines unfolded; parameters kept in the name, e.g. DTSTART;TZID=…)."""
    lines = []
    for ln in text.split("\r\n"):
        if ln.startswith(" ") and lines:
            lines[-1] += ln[1:]
        elif ln:
            lines.append(ln)
    evs, cur = {}, None
    for ln in lines:
        if ln == "BEGIN:VEVENT":
            cur = {}
        elif ln == "END:VEVENT":
            evs[cur["UID"]] = cur
            cur = None
        elif cur is not None:
            k, v = ln.split(":", 1)
            cur[k] = v
    return lines, evs


def fetch(c, link):
    path = link["url"].split("://", 1)[1].split("/", 1)[1]
    r = app.test_client().get("/" + path)
    assert r.status_code == 200, r.data
    assert r.headers["Content-Type"].startswith("text/calendar")
    return r.get_data(as_text=True)


def by_title(evs, part):
    return [e for e in evs.values() if part in e["SUMMARY"]]


def test_the_owners_link_and_feed(client, course):
    assert app.test_client().get("/api/calendar-link").status_code == 401
    link = client.get("/api/calendar-link").get_json()
    assert link["url"].endswith(".ics") and link["webcal"].startswith("webcal://") and "cid=webcal%3A%2F%2F" in link["google"]
    assert link["opts"] == {"kinds": ["meetings", "office", "events", "evals"], "scope": "mine"}
    assert client.get("/api/calendar-link").get_json()["url"] == link["url"]   # the same link each time
    text = fetch(client, link)
    lines, evs = parse(text)
    assert all(len(x.encode()) <= 75 for x in text.split("\r\n"))
    assert "BEGIN:VTIMEZONE" in lines and "TZID:America/Toronto" in lines and "X-WR-CALNAME:Lectern: CSC258" in lines
    # Just mine: the lecture they run (Monday's with Thanksgiving left out), their own time to chat; no tutorials.
    lec = by_title(evs, "Lecture · LEC0101")
    assert len(lec) == 2
    mon = next(e for e in lec if e["DTSTART;TZID=America/Toronto"] == "20260914T100000")
    assert mon["RRULE"] == "FREQ=WEEKLY;UNTIL=20261208T045959Z" and mon["EXDATE;TZID=America/Toronto"] == "20261012T100000"
    assert mon["LOCATION"] == "MP 102" and mon["URL"].endswith("/c/chandra/csc258/f26")
    assert not by_title(evs, "TUT01")
    assert [e["SUMMARY"] for e in by_title(evs, "Available to Chat")] == ["CSC258 Available to Chat · Chandra Gummaluru"]
    # Events (everyone's and, as they run no tutorial, not TUT0102's); one with no time is all day.
    assert by_title(evs, "Review session")[0]["DTEND;TZID=America/Toronto"] == "20261120T170000"
    assert not by_title(evs, "Extra tutorial")
    assert by_title(evs, "Drop deadline")[0]["DTSTART;VALUE=DATE"] == "20261102"
    # Evaluations: the midterm as long as its exam says (110 minutes), the assignment all day, nothing undated.
    mt = by_title(evs, "Midterm")
    assert [e["DTSTART;TZID=America/Toronto"] for e in mt] == ["20261028T181000"] and mt[0]["DTEND;TZID=America/Toronto"] == "20261028T200000"
    a1 = by_title(evs, "Assignment 1")[0]
    assert a1["SUMMARY"] == "CSC258 Assignment 1 due 11:59 pm" and a1["DTSTART;VALUE=DATE"] == "20261002" and a1["DTEND;VALUE=DATE"] == "20261003"
    assert not by_title(evs, "Final Exam")


def test_the_whole_course_and_a_moved_week(client, course):
    link = client.post("/api/calendar-link", json={"opts": {"scope": "all", "kinds": ["meetings", "office", "events", "evals", "nonsense"]}}, headers=H).get_json()
    assert link["opts"] == {"kinds": ["meetings", "office", "events", "evals"], "scope": "all"}
    _, evs = parse(fetch(client, link))
    tue = by_title(evs, "Tutorial · TUT0101")
    series = next(e for e in tue if "RRULE" in e)
    assert series["DTSTART;TZID=America/Toronto"] == "20260908T140000" and series["EXDATE;TZID=America/Toronto"] == "20261020T140000"
    moved = next(e for e in tue if "RRULE" not in e)
    assert moved["SUMMARY"].endswith("(moved)") and moved["DTSTART;TZID=America/Toronto"] == "20261021T160000" and moved["LOCATION"] == "BA\\, 2135"
    assert len(by_title(evs, "Available to Chat")) == 2 and by_title(evs, "Extra tutorial")
    mt = sorted((e["DTSTART;TZID=America/Toronto"], e["SUMMARY"]) for e in by_title(evs, "Midterm"))
    assert mt == [("20261028T181000", "CSC258 Midterm · Everyone else"), ("20261029T090000", "CSC258 Midterm · TUT0102"),
                  ("20261030T090000", "CSC258 Midterm · Accommodations")]
    # The UIDs stay the same from one fetch to the next, so a calendar app updates them instead of adding more.
    assert set(parse(fetch(client, link))[1]) == set(evs)


def test_kinds_and_a_tas_own(client, course):
    link = client.post("/api/calendar-link", json={"opts": {"kinds": ["evals"]}}, headers=H).get_json()
    _, evs = parse(fetch(client, link))
    assert evs and all("Midterm" in e["SUMMARY"] or "Assignment" in e["SUMMARY"] for e in evs.values())
    ta = course["tac"].get("/api/calendar-link").get_json()
    _, evs = parse(fetch(course["tac"], ta))
    titles = {e["SUMMARY"] for e in evs.values()}
    assert "CSC258 Tutorial · TUT0101" in titles and "CSC258 Tutorial · TUT0101 (moved)" in titles
    assert not any("LEC0101" in t or "TUT0102" in t for t in titles)
    assert {t for t in titles if "Chat" in t} == {"CSC258 Available to Chat · BELLE"}


def test_a_students_feed_is_theirs(client, course):
    st = app.test_client()
    assert st.get(f"{HUB}/calendar-link").status_code == 401
    sign_in(st, "maya@mail.utoronto.ca")
    link = st.get(f"{HUB}/calendar-link").get_json()
    assert "scope" not in link["opts"]
    _, evs = parse(fetch(st, link))
    titles = {e["SUMMARY"] for e in evs.values()}
    assert {"CSC258 Lecture · LEC0101", "CSC258 Tutorial · TUT0101", "CSC258 Tutorial · TUT0101 (moved)"} <= titles
    assert not any("TUT0102" in t for t in titles) and "CSC258 Extra tutorial" not in titles
    assert [e["DTSTART;TZID=America/Toronto"] for e in by_title(evs, "Midterm")] == ["20261028T181000"]
    # Ben: TUT0102's date, but his approved sitting comes first.
    st2 = app.test_client()
    sign_in(st2, "ben@mail.utoronto.ca")
    _, evs = parse(fetch(st2, st2.get(f"{HUB}/calendar-link").get_json()))
    assert [e["DTSTART;TZID=America/Toronto"] for e in by_title(evs, "Midterm")] == ["20261030T090000"]
    assert "CSC258 Extra tutorial" in {e["SUMMARY"] for e in evs.values()}
    # Dropped: their link has nothing of the course.
    r = store.Repo(course["owner"]["id"], "priv")
    b = json.loads(r.read("csc258/f26/grades.json"))
    b["students"][1]["dropped"] = True
    r.commit({"csc258/f26/grades.json": json.dumps(b).encode()}, "drop", r.head())
    with app.test_request_context():
        link = calfeed._show(calfeed._row(email="ben@mail.utoronto.ca"))
    assert parse(fetch(st2, link))[1] == {}


def test_reset_makes_a_new_link_and_the_old_one_stops(client, course):
    old = client.get("/api/calendar-link").get_json()
    new = client.post("/api/calendar-link", json={"reset": True}, headers=H).get_json()
    assert new["url"] != old["url"] and new["opts"] == old["opts"]
    path = lambda l: "/" + l["url"].split("://", 1)[1].split("/", 1)[1]
    assert app.test_client().get(path(old)).status_code == 404
    assert app.test_client().get(path(new)).status_code == 200
    assert app.test_client().get("/cal/not-a-real-token-at-all-0000.ics").status_code == 404


def test_minutes():
    assert [calfeed.minutes(x) for x in ("110 minutes", "2 hours", "1h 50m", "1.5 hours", "3 hrs", "Two hours", "")] == [110, 120, 110, 90, 180, None, None]
