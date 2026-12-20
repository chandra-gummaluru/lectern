"""Student teams: team sets for an evaluation or a gradebook group, made by the teaching team or by students."""
import json
import random

import pytest

from conftest import H
from server import db, store, studentteams, teams
from test_hub import publish, with_tabs
from test_students import sign_in
from test_teams import add, member
from server import app

API = "/api/student-teams/chandra/csc258/f26"
HUB = "/api/hub/chandra/csc258/f26"

# Sections: two tutorials. Students 1–6 in TUT1, 7–10 in TUT2; 11 dropped.
GROUPS = {"format": "lectern-groups/1", "groups": [
    {"id": "t1", "name": "TUT0101", "kind": "tutorial", "people": [], "items": []},
    {"id": "t2", "name": "TUT0102", "kind": "tutorial", "people": [], "items": []}]}


def student(i, dropped=False):
    return {"num": str(100 + i), "first": f"S{i}", "last": "Last", "f": {"email": f"s{i}@mail.utoronto.ca"},
            "groups": ["t1" if i <= 6 else "t2"], **({"dropped": True} if dropped else {})}


BOOK = {"format": "grade-builder/1",
        "evals": [{"id": "a1", "name": "Assignment 1"}, {"id": "a2", "name": "Assignment 2"}] + [{"id": f"l{i}", "name": f"Lab {i}"} for i in range(1, 9)]
        + [{"id": "mt", "name": "Midterm"}],
        "groups": [{"id": "glab", "name": "Labs", "weight": 10, "keep": 8, "members": [f"l{i}" for i in range(1, 9)]}],
        "students": [student(i) for i in range(1, 11)] + [student(11, dropped=True)], "marks": {}}


@pytest.fixture()
def course(client, user):
    publish(user, with_tabs(evaluations="signed-in"))
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/grades.json": json.dumps(BOOK).encode(), "csc258/f26/groups.json": json.dumps(GROUPS).encode()}, "seed", r.head())
    return user


def new_set(client, **kw):
    d = {"name": "Teams", "applies": "e:a1", "mode": "staff", "min": 2, "max": 3, **kw}
    r = client.post(f"{API}/sets", json=d, headers=H)
    assert r.status_code == 200, r.get_json()
    return r.get_json()["id"]


def the_set(client, sid):
    return next(s for s in client.get(API).get_json()["sets"] if s["id"] == sid)


def student_client(i):
    c = app.test_client()
    sign_in(c, f"s{i}@mail.utoronto.ca")
    return c


# ── The teaching team ────────────────────────────────────────────────
def test_a_set_for_a_group_covers_each_evaluation_in_it(client, course):
    sid = new_set(client, name="Lab Partners", applies="g:glab")
    s = the_set(client, sid)
    assert s["for"] == "Labs" and s["evals"] == sorted(f"l{i}" for i in range(1, 9)) and s["teams"] == []
    # An evaluation has one team set: not again for Lab 3, nor the whole group.
    for applies in ("e:l3", "g:glab"):
        r = client.post(f"{API}/sets", json={"name": "Again", "applies": applies}, headers=H)
        assert r.status_code == 409 and "Lab Partners" in r.get_json()["error"]
    # Others are fine; and changing the set itself doesn't clash with itself.
    new_set(client, name="A1", applies="e:a1")
    assert client.post(f"{API}/sets/{sid}", json={"name": "Lab Partners", "applies": "g:glab", "max": 2}, headers=H).status_code == 200
    # Not something the gradebook doesn't have.
    assert client.post(f"{API}/sets", json={"name": "X", "applies": "e:nope"}, headers=H).status_code == 400


def test_checks_on_a_sets_settings(client, course):
    bad = [{"name": ""}, {"name": "x", "min": 4, "max": 2}, {"name": "x", "mode": "anyone"}, {"name": "x", "section": "seminar"},
           {"name": "x", "lockDate": "next week"}, {"name": "x", "applies": "q:a1"}]
    for d in bad:
        assert client.post(f"{API}/sets", json=d, headers=H).status_code == 400, d


def test_only_coordinators_change_teams_the_rest_of_the_team_looks(client, course):
    sid = new_set(client)
    ta, _ = member("alan@utoronto.ca", "alan")
    add(client, "alan@utoronto.ca", "ta", who=ta)
    d = ta.get(API).get_json()
    assert d["canEdit"] is False and [s["id"] for s in d["sets"]] == [sid]
    for path, body in [("sets", {"name": "x"}), (f"sets/{sid}", {"name": "x"}), (f"sets/{sid}/fill", {}), (f"sets/{sid}/teams", {}),
                       (f"sets/{sid}/move", {"num": "101", "team": "new"}), (f"sets/{sid}/clear", {}), (f"sets/{sid}/delete", {})]:
        assert ta.post(f"{API}/{path}", json=body, headers=H).status_code == 403, path
    co, _ = member("cora@utoronto.ca", "cora")
    add(client, "cora@utoronto.ca", "coordinator", who=co)
    assert co.post(f"{API}/sets/{sid}/fill", json={}, headers=H).status_code == 200
    stranger, _ = member("eve@utoronto.ca", "eve")
    assert stranger.get(API).status_code == 404


def test_teams_by_hand(client, course):
    sid = new_set(client)
    t = client.post(f"{API}/sets/{sid}/teams", json={}, headers=H).get_json()["id"]
    assert client.post(f"{API}/sets/{sid}/move", json={"num": "101", "team": t}, headers=H).status_code == 200
    r = client.post(f"{API}/sets/{sid}/move", json={"num": "102", "team": "new"}, headers=H).get_json()
    s = the_set(client, sid)
    assert [(x["name"], x["members"]) for x in s["teams"]] == [("Team 1", ["101"]), ("Team 2", ["102"])]
    # Moving takes them out of the team they were in; an empty team made by the teaching team stays.
    client.post(f"{API}/sets/{sid}/move", json={"num": "102", "team": t}, headers=H)
    assert [x["members"] for x in the_set(client, sid)["teams"]] == [["101", "102"], []]
    # Renamed (not to another team's name), out of every team, deleted.
    assert client.post(f"{API}/sets/{sid}/teams/{t}", json={"name": "Team 2"}, headers=H).status_code == 409
    assert client.post(f"{API}/sets/{sid}/teams/{t}", json={"name": "Owls"}, headers=H).status_code == 200
    client.post(f"{API}/sets/{sid}/move", json={"num": "101", "team": 0}, headers=H)
    assert client.post(f"{API}/sets/{sid}/teams/{r['team']}/delete", json={}, headers=H).status_code == 200
    assert [(x["name"], x["members"]) for x in the_set(client, sid)["teams"]] == [("Owls", ["102"])]
    # Not someone who isn't on the class list (or is dropped).
    assert client.post(f"{API}/sets/{sid}/move", json={"num": "111", "team": t}, headers=H).status_code == 404
    assert client.post(f"{API}/sets/{sid}/move", json={"num": "101", "team": "abc"}, headers=H).status_code == 400


def test_placing_students_without_a_team(client, course):
    random.seed(1)
    sid = new_set(client, max=3)
    client.post(f"{API}/sets/{sid}/move", json={"num": "101", "team": "new"}, headers=H)
    r = client.post(f"{API}/sets/{sid}/fill", json={}, headers=H).get_json()
    T = the_set(client, sid)["teams"]
    everyone = sorted(n for t in T for n in t["members"])
    assert everyone == [str(100 + i) for i in range(1, 11)]   # the ten enrolled, not the dropped one
    assert r["placed"] == 9 and all(len(t["members"]) <= 3 for t in T) and len(T) == 4
    assert sorted(len(t["members"]) for t in T) == [2, 2, 3, 3]   # as even as can be
    # Again: nobody's left to place.
    assert client.post(f"{API}/sets/{sid}/fill", json={}, headers=H).get_json() == {"ok": True, "placed": 0, "made": 0}
    client.post(f"{API}/sets/{sid}/clear", json={}, headers=H)
    assert the_set(client, sid)["teams"] == []


def test_placing_keeps_teammates_in_one_section(client, course):
    sid = new_set(client, max=4, section="tutorial")
    client.post(f"{API}/sets/{sid}/fill", json={}, headers=H)
    secs = {**{str(100 + i): "t1" for i in range(1, 7)}, **{str(100 + i): "t2" for i in range(7, 11)}}
    T = the_set(client, sid)["teams"]
    assert all(len({secs[n] for n in t["members"]}) == 1 for t in T)
    assert sorted(len(t["members"]) for t in T) == [3, 3, 4]   # six in TUT1 (3 + 3), four in TUT2


def test_deleting_a_set_deletes_its_teams(client, course):
    sid = new_set(client)
    client.post(f"{API}/sets/{sid}/fill", json={}, headers=H)
    assert client.post(f"{API}/sets/{sid}/delete", json={}, headers=H).status_code == 200
    assert client.get(API).get_json()["sets"] == []
    assert db.one("SELECT COUNT(*) AS n FROM student_team_members")["n"] == 0


# ── Students ─────────────────────────────────────────────────────────
def test_students_make_their_own_teams(client, course):
    sid = new_set(client, mode="students", max=2)
    a, b, c = student_client(1), student_client(2), student_client(3)
    got = a.get(f"{HUB}/teams?e=a1").get_json()
    assert got["set"]["name"] == "Teams" and got["set"]["open"] and got["team"] is None
    made = a.post(f"{HUB}/teams/create", json={"set": sid, "name": "Night Owls"}, headers=H).get_json()
    code = made["team"]["code"]
    assert made["team"]["name"] == "Night Owls" and made["team"]["members"] == [{"name": "S1 Last", "me": True}]
    # A wrong code; the right one (any case, with a space).
    assert b.post(f"{HUB}/teams/join", json={"set": sid, "code": "ZZZZZZ"}, headers=H).status_code == 404
    j = b.post(f"{HUB}/teams/join", json={"set": sid, "code": f"{code[:3].lower()} {code[3:]}"}, headers=H).get_json()
    assert [m["name"] for m in j["team"]["members"]] == ["S1 Last", "S2 Last"] and j["team"]["full"]
    # Full: a team has at most 2 here.
    r = c.post(f"{HUB}/teams/join", json={"set": sid, "code": code}, headers=H)
    assert r.status_code == 409 and r.get_json()["code"] == "full"
    # Teammates see names, not emails or numbers.
    assert "mail" not in json.dumps(j) and "101" not in json.dumps(j)
    # Leaving: the last one out, and the team's gone.
    b.post(f"{HUB}/teams/leave", json={"set": sid}, headers=H)
    a.post(f"{HUB}/teams/leave", json={"set": sid}, headers=H)
    assert the_set(client, sid)["teams"] == []


def test_a_students_team_shows_on_each_evaluation_of_its_group(client, course):
    sid = new_set(client, applies="g:glab", mode="students")
    a = student_client(1)
    a.post(f"{HUB}/teams/create", json={"set": sid}, headers=H)
    for unit in ("glab", "l1", "l8"):
        assert a.get(f"{HUB}/teams?e={unit}").get_json()["team"]["name"] == "Team 1", unit
    assert a.get(f"{HUB}/teams?e=mt").get_json() == {"set": None, "team": None}


def test_students_cant_change_teams_the_teaching_team_makes(client, course):
    sid = new_set(client, mode="staff")
    client.post(f"{API}/sets/{sid}/fill", json={}, headers=H)
    a = student_client(1)
    got = a.get(f"{HUB}/teams?e=a1").get_json()
    assert got["team"] and "code" not in got["team"] and not got["set"]["open"]
    for path, body in [("create", {"set": sid}), ("leave", {"set": sid}), ("rename", {"set": sid, "name": "x"})]:
        r = a.post(f"{HUB}/teams/{path}", json=body, headers=H)
        assert r.status_code == 403 and r.get_json()["code"] == "staff-made", path


def test_teams_lock_at_their_date(client, course):
    sid = new_set(client, mode="students", lockDate="2020-01-01", lockTime="17:00")
    a = student_client(1)
    assert a.get(f"{HUB}/teams?e=a1").get_json()["set"]["open"] is False
    r = a.post(f"{HUB}/teams/create", json={"set": sid}, headers=H)
    assert r.status_code == 403 and r.get_json()["code"] == "locked"
    # The teaching team still can.
    assert client.post(f"{API}/sets/{sid}/move", json={"num": "101", "team": "new"}, headers=H).status_code == 200
    client.post(f"{API}/sets/{sid}", json={"name": "Teams", "applies": "e:a1", "mode": "students", "lockDate": "2099-01-01"}, headers=H)
    assert a.post(f"{HUB}/teams/leave", json={"set": sid}, headers=H).status_code == 200


def test_joining_keeps_teammates_in_one_section(client, course):
    sid = new_set(client, mode="students", max=4, section="tutorial")
    a, z = student_client(1), student_client(7)   # TUT0101, TUT0102
    code = a.post(f"{HUB}/teams/create", json={"set": sid}, headers=H).get_json()["team"]["code"]
    r = z.post(f"{HUB}/teams/join", json={"set": sid, "code": code}, headers=H)
    assert r.status_code == 409 and r.get_json()["code"] == "section"
    assert student_client(2).post(f"{HUB}/teams/join", json={"set": sid, "code": code}, headers=H).status_code == 200


def test_switching_teams_and_renaming(client, course):
    sid = new_set(client, mode="students", max=3)
    a, b = student_client(1), student_client(2)
    a.post(f"{HUB}/teams/create", json={"set": sid}, headers=H)
    code_b = b.post(f"{HUB}/teams/create", json={"set": sid}, headers=H).get_json()["team"]["code"]
    j = a.post(f"{HUB}/teams/join", json={"set": sid, "code": code_b}, headers=H).get_json()   # a's own team, now empty, goes
    assert [t["name"] for t in the_set(client, sid)["teams"]] == ["Team 2"] and len(j["team"]["members"]) == 2
    assert a.post(f"{HUB}/teams/join", json={"set": sid, "code": code_b}, headers=H).get_json()["code"] == "already"
    assert a.post(f"{HUB}/teams/rename", json={"set": sid, "name": "Hedgehogs"}, headers=H).get_json()["team"]["name"] == "Hedgehogs"


def test_wrong_codes_are_limited(client, course):
    sid = new_set(client, mode="students")
    a = student_client(1)
    codes = [a.post(f"{HUB}/teams/join", json={"set": sid, "code": f"WRONG{i}"}, headers=H).status_code for i in range(12)]
    assert codes[:10] == [404] * 10 and codes[-1] == 429


def test_signed_out_and_the_teaching_team(client, course):
    new_set(client, mode="students")
    anon = app.test_client()
    assert anon.get(f"{HUB}/teams?e=a1").status_code == 401
    got = client.get(f"{HUB}/teams?e=a1").get_json()   # the owner, looking at the course page
    assert got["preview"] and got["team"] is None and got["set"]["name"] == "Teams"


def test_one_team_per_set_even_at_once(client, course):
    """The database keeps a student in one team of a set, and a team to its size, whoever writes."""
    sid = new_set(client, mode="students", max=2)
    with db.transaction() as c:
        t = studentteams._new_team(c, sid, "", "test")
        studentteams._put(c, sid, "101", t, "test")
    with pytest.raises(Exception):
        db.run("INSERT INTO student_team_members (set_id, team_id, num, added) VALUES (?, ?, ?, 0)", (sid, t, "101"))


# ── The course page and the gradebook ────────────────────────────────
def test_the_course_page_says_whats_done_in_teams(client, course):
    new_set(client, name="Lab Partners", applies="g:glab", mode="students", min=2, max=2)
    units = {u["id"]: u for u in client.get(HUB).get_json()["data"]["evaluations"]["units"]}
    assert units["glab"]["teams"]["name"] == "Lab Partners" and units["glab"]["teams"]["group"]
    assert all(m["teams"]["name"] == "Lab Partners" for m in units["glab"]["members"])
    assert "teams" not in units["a1"]


def test_a_tas_team_marks_keep_their_team():
    old = json.dumps({"students": [{"num": "1"}, {"num": "2"}], "evals": [{"id": "a1"}], "marks": {}})
    new = json.dumps({"students": [], "evals": [], "marks": {"1": {"a1": {"pts": 7, "team": "12"}}, "2": {"a1": {"pts": 5, "team": "<script>", "own": True, "x": 1}}}})
    m = json.loads(teams.with_marks(old, new))["marks"]
    assert m == {"1": {"a1": {"pts": 7, "team": "12"}}, "2": {"a1": {"pts": 5, "own": True}}}


# ── Every evaluation's teams, for BlockLab (docs/lectern-teams.md) ───
def dated_book():
    """BOOK with dates: Lab 1 and 2 (the Labs group), Assignment 1 (a release time), Midterm (a section's earlier date).
    Student 3 has a UTORid (the class list's UTORid field); student 4 no email."""
    b = json.loads(json.dumps(BOOK))
    b["course"] = {"code": "CSC258", "term": "Fall 2026"}
    b["fields"] = {"idLabel": "Student number", "custom": [{"id": "uid", "label": "UTORid"}]}
    when = {"l1": {"date": "2026-09-18", "time": "09:00"}, "l2": {"date": "2026-09-25", "time": "09:00"},
            "a1": {"date": "2026-10-02", "time": "23:59", "release": "2026-09-14", "releaseTime": "10:00"},
            "mt": {"date": "2026-10-28", "time": "18:10", "dates": [{"groups": ["t2"], "date": "2026-10-27", "time": "15:00"}]}}
    for e in b["evals"]:
        e.update(when.get(e["id"], {}))
    b["students"][2]["f"]["uid"] = "lasts3"
    b["students"][3]["f"] = {}
    return b


def test_teams_export_for_blocklab(client, course):
    r = store.Repo(course["id"], "priv")
    r.commit({"csc258/f26/grades.json": json.dumps(dated_book()).encode()}, "dates", r.head())
    labs = new_set(client, applies="g:glab", max=4)
    for n in ("101", "102", "103"):
        client.post(f"{API}/sets/{labs}/move", json={"num": n, "team": "new" if n == "101" else the_set(client, labs)["teams"][0]["id"]}, headers=H)
    t1 = the_set(client, labs)["teams"][0]["id"]
    client.post(f"{API}/sets/{labs}/teams/{t1}", json={"name": "Team 7"}, headers=H)
    client.post(f"{API}/sets/{labs}/move", json={"num": "104", "team": "new"}, headers=H)   # no email: an empty team in the file
    client.post(f"{API}/sets/{labs}/move", json={"num": "105", "team": "new"}, headers=H)
    t5 = next(t["id"] for t in the_set(client, labs)["teams"] if "105" in t["members"])
    client.post(f"{API}/sets/{labs}/teams/{t5}", json={"name": "The Gates"}, headers=H)   # a student's name: the first number left
    a1 = new_set(client, applies="e:a1")
    client.post(f"{API}/sets/{a1}/move", json={"num": "106", "team": "new"}, headers=H)
    new_set(client, applies="e:mt")   # no teams yet
    new_set(client, applies="e:a2")   # no date, and no teams

    d = client.get(f"{API}/export").get_json()
    f = d["file"]
    assert d["name"] == "csc258-f26-teams.json"
    assert (f["format"], f["version"], f["course"], f["term"]) == ("lectern-teams", 1, "CSC258", "Fall 2026")
    assert f["exported"][-6:] in ("-04:00", "-05:00")
    # By when they start: Assignment 1 from its release, then the labs at their sessions.
    assert [(e["id"], e["title"], e["starts"]) for e in f["evaluations"]] == [
        ("a1", "Assignment 1", "2026-09-14T10:00:00-04:00"), ("l1", "Lab 1", "2026-09-18T09:00:00-04:00"), ("l2", "Lab 2", "2026-09-25T09:00:00-04:00")]
    l1, l2 = f["evaluations"][1], f["evaluations"][2]
    assert [t["id"] for t in l1["teams"]] == ["l1-g01", "l1-g07"]   # Team 7 keeps 7; The Gates gets 1; 104's team (no email) isn't there
    assert [t["id"] for t in l2["teams"]] == ["l2-g01", "l2-g07"]   # the group's teams: the same numbers in each lab
    assert l1["teams"][1]["members"] == [{"email": "s1@mail.utoronto.ca", "name": "S1 Last"}, {"email": "s2@mail.utoronto.ca", "name": "S2 Last"},
                                         {"email": "s3@mail.utoronto.ca", "utorid": "lasts3", "name": "S3 Last"}]
    assert f["evaluations"][0]["teams"] == [{"id": "a1-g01", "members": [{"email": "s6@mail.utoronto.ca", "name": "S6 Last"}]}]
    assert d["notes"] == ["Lab 3, Lab 4, Lab 5, Lab 6, Lab 7 and Lab 8 have no date or release time, so they aren't in the file. Give each one in Evaluations.",
                          "Assignment 2 and Midterm are done in teams but have none yet, so they aren't in the file.",
                          "1 student is in a team but has no email in the class list, so they're left out of the file."]


def test_teams_export_notes_and_ids():
    assert studentteams.eval_ids([{"id": "Lab-1"}, {"id": "lab1"}, {"id": "__"}, {"id": "l2"}]) == {"Lab-1": "lab1", "lab1": "lab12", "__": "e3", "l2": "l2"}
    T = [{"id": 1, "name": "Team 2"}, {"id": 2, "name": "Rockets"}, {"id": 3, "name": "Team 2"}, {"id": 4, "name": "Team 1"}]
    assert studentteams.team_numbers(T) == {1: 2, 4: 1, 2: 3, 3: 4}
    e = {"date": "2027-01-25", "time": "09:00", "dates": [{"groups": ["x"], "date": "2027-01-24", "time": "14:00"}]}
    assert studentteams._iso(studentteams.starts_at(e)) == "2027-01-24T14:00:00-05:00"
    assert studentteams.starts_at({"date": ""}) is None


def test_teams_export_is_the_teaching_teams(client, course):
    new_set(client, applies="g:glab")
    ta, _ = member("ta@x.ca", "tee")
    add(client, "ta@x.ca", "ta", who=ta)
    assert ta.get(f"{API}/export").status_code == 200
    s = student_client(1)
    assert s.get(f"{API}/export").status_code in (401, 404)
