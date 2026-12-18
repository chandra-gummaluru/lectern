"""The staff role: looks at everything, decides accommodation requests, takes part in discussions and edits the calendar."""
from conftest import H
from test_students import HUB, course  # noqa: F401  (course is a fixture)
from test_discuss import APP, D, people
from test_teams import add, member


def staff_member(client):
    s, _ = member("sam@utoronto.ca", "sam")
    add(client, "sam@utoronto.ca", "staff", who=s)
    return s


def test_staff_post_and_reply_in_discussions(client, course):
    maya, _ = people(course)
    s = staff_member(client)
    pid = maya.post(D, json={"t": "eval:mt", "title": "Q3?", "body": "Which room?"}, headers=H).get_json()["id"]
    r = s.post(D, json={"t": "eval:mt", "parent": pid, "body": "EX 100."}, headers=APP)
    assert r.status_code == 201, r.get_json()
    reply = next(p for p in r.get_json()["posts"] if p["parent"] == pid)
    assert reply["who"]["team"] and reply["who"]["role"] == "Staff"
    r = s.post(D, json={"t": "eval:mt", "title": "Room change", "body": "The test is in EX 100."}, headers=APP)
    assert r.status_code == 201, r.get_json()


def test_staff_edit_the_calendar_and_nothing_else(client, user):
    import json
    from server import store
    from test_store import save, read
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/grades.json": b"{}", "csc258/f26/calendar.json": b'{"events": []}'}, "seed", r.head())
    s = staff_member(client)
    cal = json.dumps({"events": [{"id": "e1", "title": "Review", "date": "2026-12-01", "start": "10:00"}]})
    res = save(s, "chandra.priv", {"csc258/f26/calendar.json": cal})
    assert res.status_code in (200, 201), res.get_json()
    assert json.loads(read(client, "priv", "csc258/f26/calendar.json"))["events"][0]["title"] == "Review"
    for path in ("csc258/f26/grades.json", "csc258/f26/announcements.json", "csc258/f26/lectures.json"):
        res = save(s, "chandra.priv", {path: "{}"})
        assert res.status_code == 403, (path, res.status_code)
    assert save(s, "chandra.priv", {"csc258/f26/calendar.json": None}).status_code == 403   # not deleting it
