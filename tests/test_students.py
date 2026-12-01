"""Students: each offering's class list (the gradebook's students), and signing in to its course page with an emailed code."""
import json
import re

import pytest

from conftest import H
from server import app, mailer, store, students
from test_hub import publish, with_tabs
from test_teams import add, member

API = "/api/students/chandra/csc258/f26"
HUB = "/api/hub/chandra/csc258/f26"


@pytest.fixture()
def course(client, user):
    publish(user, with_tabs(lectures="signed-in"))
    return user


def enrol(user, *emails, dropped=(), more=()):
    """The gradebook's students (the offering's Students card writes them)."""
    st = [{"num": str(1000 + i), "first": e.split("@")[0], "last": "S", "f": {"email": e}} for i, e in enumerate(emails)]
    st += [{"num": str(2000 + i), "first": e.split("@")[0], "last": "D", "f": {"email": e}, "dropped": True} for i, e in enumerate(dropped)]
    st += list(more)
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/grades.json": json.dumps({"format": "grade-builder/1", "students": st, "evals": [], "marks": {}}).encode()}, "seed", r.head())


def code_for(email):
    m = [x for x in mailer.sent if x["to"] == email and "code" in x["subject"]]
    return re.search(r"\b(\d{8})\b", m[-1]["body"]).group(1)


def sign_in(c, email):
    assert c.post(f"{HUB}/code", json={"email": email}, headers=H).status_code == 200
    r = c.post(f"{HUB}/verify", json={"email": email, "code": code_for(email)}, headers=H)
    assert r.status_code == 200, r.get_json()
    return r


def test_the_class_list_is_the_gradebooks(client, course):
    enrol(course, "Maya@Mail.Utoronto.ca", "ben@mail.utoronto.ca", dropped=["gone@mail.utoronto.ca"],
          more=[{"num": "9", "first": "No", "last": "Email", "f": {}}])
    r = client.post(f"{API}/invite", json={}, headers=H)
    assert r.status_code == 200
    to = {m["to"] for m in mailer.sent}
    assert {"maya@mail.utoronto.ca", "ben@mail.utoronto.ca"} <= to and "gone@mail.utoronto.ca" not in to
    invite = [m for m in mailer.sent if m["to"] == "maya@mail.utoronto.ca"][-1]
    assert "/c/chandra/csc258/f26/" in invite["body"]
    lst = client.get(API).get_json()
    assert lst["link"].endswith("/c/chandra/csc258/f26/")
    # Only someone on it: not a dropped student, or a stranger.
    assert client.post(f"{API}/invite", json={"email": "gone@mail.utoronto.ca"}, headers=H).status_code == 404


def test_tas_see_it_but_cant_send_links(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    ta, _ = member("alan@utoronto.ca", "alan")
    add(client, "alan@utoronto.ca", "ta", who=ta)
    assert ta.get(API).status_code == 200
    assert ta.post(f"{API}/invite", json={}, headers=H).status_code == 403
    other, _ = member("eve@utoronto.ca", "eve")
    assert other.get(API).status_code == 403


def test_dropped_students_cant_sign_in(client, course):
    enrol(course, "maya@mail.utoronto.ca", dropped=["gone@mail.utoronto.ca"])
    st = app.test_client()
    st.post(f"{HUB}/code", json={"email": "gone@mail.utoronto.ca"}, headers=H)
    assert not [m for m in mailer.sent if m["to"] == "gone@mail.utoronto.ca"]


def test_a_student_signs_in_with_a_code(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    before = st.get(HUB).get_json()
    assert "accommodations" not in before["data"] and before["signIn"] == "/c/chandra/csc258/f26/sign-in"
    assert st.get("/c/chandra/csc258/f26/sign-in").status_code == 200
    sign_in(st, "maya@mail.utoronto.ca")
    j = st.get(HUB).get_json()
    assert j["viewer"]["signedIn"] and j["viewer"]["role"] == "student" and j["viewer"]["name"] == "maya@mail.utoronto.ca"
    assert client.get(API).get_json()["state"]["maya@mail.utoronto.ca"]["last_in"] > 0
    assert "lectures" in j["data"] and "accommodations" in j["data"]
    # Not a Lectern session: nothing of Lectern opens.
    assert st.get("/api/auth/me").get_json().get("user") is None
    assert st.get(API).status_code == 401
    # Signing out ends it.
    st.post(f"{HUB}/sign-out", headers=H)
    assert not st.get(HUB).get_json()["viewer"]["signedIn"]


def test_the_answer_never_says_whos_in_the_course(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    a = st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    b = st.post(f"{HUB}/code", json={"email": "stranger@mail.utoronto.ca"}, headers=H)
    assert a.status_code == b.status_code == 200 and a.get_json() == b.get_json()
    assert not [m for m in mailer.sent if m["to"] == "stranger@mail.utoronto.ca"]


def test_codes_are_one_use_expire_and_stop_after_wrong_tries(client, course, monkeypatch):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    good = code_for("maya@mail.utoronto.ca")
    bad = "00000000" if good != "00000000" else "11111111"
    for _ in range(students.MAX_TRIES):
        assert st.post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": bad}, headers=H).status_code == 400
    assert st.post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": good}, headers=H).status_code == 400   # cancelled
    # A new code works once.
    sign_in(st, "maya@mail.utoronto.ca")
    used = code_for("maya@mail.utoronto.ca")
    assert app.test_client().post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": used}, headers=H).status_code == 400
    # And expires.
    st2 = app.test_client()
    st2.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    later = __import__("time").time() + students.CODE_MINUTES * 60 + 5
    monkeypatch.setattr(students.time, "time", lambda: later)
    assert st2.post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": code_for("maya@mail.utoronto.ca")}, headers=H).status_code == 400


def test_a_student_session_is_for_that_course_only(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    publish(course, None, path="csc108/f26")
    st = app.test_client()
    sign_in(st, "maya@mail.utoronto.ca")
    assert not st.get("/api/hub/chandra/csc108/f26").get_json()["viewer"]["signedIn"]


def test_taken_off_the_list_signs_them_out(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    sign_in(st, "maya@mail.utoronto.ca")
    enrol(course, dropped=["maya@mail.utoronto.ca"])   # dropped in the Students card
    assert not st.get(HUB).get_json()["viewer"]["signedIn"]
    st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    assert not [m for m in mailer.sent if m["to"] == "maya@mail.utoronto.ca" and "code" in m["subject"]][1:]


def test_asking_for_codes_is_rate_limited(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    codes = [st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H).status_code for _ in range(8)]
    assert codes[:5] == [200] * 5 and 429 in codes[5:]


def test_wrong_codes_have_a_daily_cap_that_survives_a_restart(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    st = app.test_client()
    st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    good = code_for("maya@mail.utoronto.ca")
    bad = "00000000" if good != "00000000" else "11111111"
    for i in range(students.DAILY_MISSES):
        if i and i % students.MAX_TRIES == 0:   # that code's used up: a new one, as the student would ask
            students.limiter.reset(); st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
        assert st.post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": bad}, headers=H).status_code == 400
    students.limiter.reset()   # as a restart would: the in-memory limits forget, the daily cap doesn't
    r = st.post(f"{HUB}/code", json={"email": "maya@mail.utoronto.ca"}, headers=H)
    assert r.status_code == 429 and r.get_json()["code"] == "daily"
    r = st.post(f"{HUB}/verify", json={"email": "maya@mail.utoronto.ca", "code": code_for("maya@mail.utoronto.ca")}, headers=H)
    assert r.status_code == 429
    # Someone else in the class isn't affected.
    enrol(course, "maya@mail.utoronto.ca", "zoe@mail.utoronto.ca")
    sign_in(app.test_client(), "zoe@mail.utoronto.ca")


def test_codes_sent_have_a_daily_cap_whoever_asks(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    for who in ("maya@mail.utoronto.ca", "stranger@mail.utoronto.ca"):   # the same answer either way
        for _ in range(students.DAILY_CODES):
            students.limiter.reset()
            assert app.test_client().post(f"{HUB}/code", json={"email": who}, headers=H).status_code == 200
        students.limiter.reset()
        assert app.test_client().post(f"{HUB}/code", json={"email": who}, headers=H).status_code == 429


def test_a_student_sees_their_own_sections(client, course):
    """Signed in, a student in LEC0102 sees their section (not LEC0101), the people who run it (and the
    coordinators), and an evaluation on their section's date."""
    import json as _j
    from test_hub import SAMPLE
    ta, tu = member("alan@utoronto.ca", "alan")
    add(client, "alan@utoronto.ca", "ta", who=ta)
    tb, tbu = member("bea@utoronto.ca", "bea")
    add(client, "bea@utoronto.ca", "ta", who=tb)
    page = _j.loads(_j.dumps(SAMPLE["page"])); page["tabs"] = {"lectures": "signed-in"}
    e = page["scheme"]["evals"][0]; e["date"], e["dates"] = "2026-10-02", [{"groups": ["g2"], "date": "2026-10-05", "time": "18:00"}]
    publish(course, page)
    st = [{"num": "1", "first": "Maya", "last": "S", "f": {"email": "maya@mail.utoronto.ca"}, "groups": ["g2"]}]
    groups = {"groups": [{"id": "g1", "name": "LEC0101", "kind": "lecture", "people": [str(tu["id"])], "items": [{"id": "a", "day": 1, "start": "10:00", "end": "11:00", "where": "BA 1170"}]},
                         {"id": "g2", "name": "LEC0102", "kind": "lecture", "people": [str(tbu["id"])], "items": [{"id": "b", "day": 2, "start": "13:00", "end": "14:00", "where": "GB 120"}]}]}
    r = store.Repo(course["id"], "priv")
    r.commit({"csc258/f26/grades.json": _j.dumps({"format": "grade-builder/1", "students": st, "evals": [], "marks": {}}).encode(),
              "csc258/f26/groups.json": _j.dumps(groups).encode()}, "seed", r.head())
    s = app.test_client(); sign_in(s, "maya@mail.utoronto.ca")
    j = s.get(HUB).get_json()
    about = j["data"]["about"]
    # Every section (the calendar), theirs marked; the people who run theirs marked too
    assert [(g["name"], bool(g.get("mine"))) for g in about["groups"]] == [("LEC0101", False), ("LEC0102", True)]
    mine = [p["name"] for p in about["team"] if p.get("mine")]
    assert any("bea" in n.lower() for n in mine) and not any("alan" in n.lower() for n in mine), mine
    ev = next(x for x in j["data"]["evaluations"]["evals"] if x["id"] == e["id"])
    assert ev["date"] == "2026-10-05" and ev["time"] == "18:00" and "dates" not in ev
    staff = client.get(HUB).get_json()["data"]["about"]   # the teaching team: every section
    assert [g["name"] for g in staff["groups"]] == ["LEC0101", "LEC0102"]


def test_announcements_a_student_has_seen(client, course):
    """The course page tells the server which announcements a student has seen; the rest are New for them."""
    import json as _j
    enrol(course, "maya@mail.utoronto.ca")
    r = store.Repo(course["id"], "priv")
    r.commit({"csc258/f26/announcements.json": _j.dumps({"items": [{"id": "a1", "title": "One", "date": "Sep 8, 2026, 09:00", "body": "x"},
                                                                     {"id": "a2", "title": "Two", "date": "Sep 9, 2026, 09:00", "body": "y"}]}).encode()}, "seed", r.head())
    s = app.test_client(); sign_in(s, "maya@mail.utoronto.ca")
    j = s.get(HUB).get_json()
    assert j["viewer"]["seen"] == [] and {a["id"] for a in j["data"]["announcements"]["items"]} == {"a1", "a2"}
    assert s.post(f"{HUB}/seen", json={"ids": ["a2"]}, headers=H).status_code == 200
    assert s.get(HUB).get_json()["viewer"]["seen"] == ["a2"]
    assert app.test_client().post(f"{HUB}/seen", json={"ids": ["a1"]}, headers=H).status_code == 401   # not signed in
    assert "seen" not in client.get(HUB).get_json()["viewer"]   # the teaching team: nothing is New for them


def test_a_student_sees_only_the_marks_that_are_out(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    r = store.Repo(course["id"], "priv")
    b = json.loads(r.read("csc258/f26/grades.json"))
    b["evals"] = [{"id": "mt", "name": "Test 1"}, {"id": "a1", "name": "A1", "released": True}]
    b["marks"] = {"1000": {"mt": {"pts": 30}, "a1": {"pts": 8}}}
    r.commit({"csc258/f26/grades.json": json.dumps(b).encode()}, "marks", r.head())
    st = app.test_client(); sign_in(st, "maya@mail.utoronto.ca")
    assert st.get(HUB).get_json()["viewer"]["marks"] == {"a1": {"pts": 8}}


def test_my_marks_grade_so_far_only_when_turned_on_and_only_from_released_marks(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    r = store.Repo(course["id"], "priv")
    b = json.loads(r.read("csc258/f26/grades.json"))
    b["evals"] = [{"id": "mt", "name": "Test 1", "total": 50, "weight": 60, "missed": {"mode": "zero"}},
                  {"id": "a1", "name": "Assn 1", "total": 10, "weight": 40, "released": True, "missed": {"mode": "zero"}}]
    b["marks"] = {"1000": {"mt": {"pts": 10}, "a1": {"pts": 8}}, "2000": {"a1": {"pts": 1}}}
    b["overrides"] = {"2000": {"a1": {"weight": 0}}}
    r.commit({"csc258/f26/grades.json": json.dumps(b).encode()}, "marks", r.head())
    st = app.test_client(); sign_in(st, "maya@mail.utoronto.ca")
    assert "sofar" not in st.get(HUB).get_json()["viewer"]                   # off until the gradebook turns it on
    assert client.get(HUB).get_json()["viewer"]["showsSofar"] is False      # (the teaching team is told which)
    b["policies"] = {"show": {"sofar": True}}
    r.commit({"csc258/f26/grades.json": json.dumps(b).encode()}, "on", r.head())
    v = st.get(HUB).get_json()["viewer"]
    # Test 1's 10/50 isn't out: it's not marked yet, so the grade so far is the assignment's 80%, on 40% of the course.
    assert v["sofar"]["current"] == pytest.approx(80) and v["sofar"]["done"] == pytest.approx(40) and v["sofar"]["pending"] == 1
    assert v["sofar"]["rows"]["mt"]["status"] == "pending" and v["sofar"]["rows"]["a1"]["status"] == "graded"
    assert client.get(HUB).get_json()["viewer"]["showsSofar"] is True and "sofar" not in client.get(HUB).get_json()["viewer"]
    assert "sofar" not in app.test_client().get(HUB).get_json()["viewer"]    # nobody's signed in


def test_a_lecture_hall_on_one_address_can_all_sign_in(client, course):
    """Campus Wi-Fi can put a whole class behind one address: told to sign in at once, they all can."""
    many = [f"s{i}@mail.utoronto.ca" for i in range(60)]
    enrol(course, *many)
    for e in many:                       # every test client comes from the same address
        sign_in(app.test_client(), e)


def test_marking_announcements_seen_is_rate_limited(client, course):
    enrol(course, "maya@mail.utoronto.ca")
    s = app.test_client()
    sign_in(s, "maya@mail.utoronto.ca")
    n = students.LIMITS["seen"][0]
    codes = [s.post(f"{HUB}/seen", json={"ids": ["a1"]}, headers=H).status_code for _ in range(n + 1)]
    assert codes[:-1] == [200] * n and codes[-1] == 429
