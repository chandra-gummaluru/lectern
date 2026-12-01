"""Accommodation requests: the students' endpoints and the instructors' decisions, with email faked.

Run with:  python -m pytest
"""
import json

import pytest

from conftest import H, make_user
from server import app, accommodations, mailer, store  # noqa: E402

BOOK = {
    "format": "grade-builder/1", "course": {"code": "CSC258", "term": "Fall 2026"},
    "fields": {"idLabel": "Student number", "custom": [{"id": "email", "label": "Email"}]},
    "evals": [
        {"id": "mt", "name": "Midterm", "type": "test", "date": "2026-10-21", "time": "18:00",
         "accom": {"standard": "Write it the next day", "approval": True, "alternate": False}},
        {"id": "a1", "name": "Assignment 1", "type": "assignment", "accom": {"standard": "48-hour extension", "approval": False, "alternate": True}},
        {"id": "l1", "name": "Lab 1", "type": "assignment"},
    ],
    "students": [
        {"num": "1001", "first": "Maya", "last": "Castillo", "f": {"email": "maya.castillo@mail.utoronto.ca"}},
        {"num": "1002", "first": "Zoë", "last": "Ng", "f": {"email": "zoe.ng@mail.utoronto.ca"}},
        {"num": "1003", "first": "Gone", "last": "Away", "dropped": True, "f": {"email": "gone@mail.utoronto.ca"}},
    ],
    "marks": {}, "overrides": {},
}
MAYA = {"email": "Maya.Castillo@mail.utoronto.ca", "id": "1001", "first": "maya", "last": "CASTILLO"}
WHERE = {"r": "chandra", "o": "csc258/f26", "e": "mt"}


class Teacher:
    """The instructor: an account with this gradebook in its files, and a signed-in client."""
    def __init__(self):
        self.client = app.test_client()
        self.user = make_user(self.client)
        self.repo = store.Repo(self.user["id"], "priv")
        self.put("csc258/f26/grades.json", json.dumps(BOOK))

    def put(self, path, text):
        self.repo.commit({path: text.encode()}, "test", self.repo.head())
        accommodations._books.clear()

    def text(self, path):
        return self.repo.read_text(path)[0]


@pytest.fixture()
def gh():
    return Teacher()


def requests_of(gh):
    v = gh.text("csc258/f26/accommodations.json")
    return json.loads(v)["requests"] if v else []


_students = {}


def submit(e="mt", who=None, **d):
    """Maya (or who) asks from the course page, signed in: the only way to ask now."""
    who = {**MAYA, **(who or {})}
    email = who["email"].lower()
    if email not in _students:
        _students[email] = hub_student(email)
    body = {"e": e, "id": who["id"], "first": who["first"], "last": who["last"], **d}
    return _students[email].post(f"{HUB}/accommodation", json=body, headers=H)


@pytest.fixture(autouse=True)
def _fresh_students():
    _students.clear()
    yield
    _students.clear()


def test_the_sign_in_free_form_is_gone(client, gh):
    # It trusted anyone who knew a student's email, number and name: requests now need the course-page sign-in.
    assert client.get("/request?r=chandra&o=csc258/f26&e=mt").status_code == 404
    assert client.get("/api/accommodations/evaluation", query_string=WHERE).status_code == 404
    for path in ("verify", "submit"):
        r = client.post(f"/api/accommodations/{path}", json={**WHERE, **MAYA, "kind": "standard"})
        assert r.status_code in (403, 404, 405)
        r = client.post(f"/api/accommodations/{path}", json={**WHERE, **MAYA, "kind": "standard"}, headers=H)
        assert r.status_code in (404, 405)
        assert "Access-Control-Allow-Origin" not in client.options(f"/api/accommodations/{path}").headers
    assert not requests_of(gh)


def test_evaluation_info(gh):
    st = hub_student("maya.castillo@mail.utoronto.ca")
    d = st.get(f"{HUB}/accommodation?e=mt").get_json()
    assert d["course"] == {"code": "CSC258", "term": "Fall 2026"}
    assert d["evaluation"]["name"] == "Midterm" and d["idLabel"] == "Student number"
    assert d["standard"] == {"text": "Write it the next day", "approval": True} and d["alternate"] is False
    assert st.get(f"{HUB}/accommodation?e=l1").status_code == 404


@pytest.mark.parametrize("change", [{"id": "1002"}, {"first": "Mia"}, {"last": "Castile"}])
def test_submit_refuses_any_mismatch(gh, change):
    r = submit(who=change, kind="standard")
    assert r.status_code == 400 and r.get_json()["code"] == "mismatch" and not requests_of(gh)


def test_submit_matches_ignoring_case_and_accents(gh):
    assert submit(kind="standard").status_code == 201
    zoe = {"email": "zoe.ng@mail.utoronto.ca", "id": "1002", "first": "Zoe", "last": "Ng"}
    assert submit(who=zoe, kind="standard").status_code == 201


def test_submit_standard(gh):
    r = submit(kind="standard")
    assert r.status_code == 201, r.get_json()
    d = r.get_json()
    assert d["email"] == "maya.castillo@mail.utoronto.ca" and d["emailed"] is False
    [rec] = requests_of(gh)
    assert rec["kind"] == "standard" and rec["standard"] == "Write it the next day" and rec["status"] == "pending"
    assert rec["student"] == "1001" and rec["first"] == "Maya" and rec["evalName"] == "Midterm" and rec["course"] == "CSC258"
    # No receipt by email: students are emailed only about decisions (and marks, and announcements)
    assert not any("received" in m["subject"] for m in mailer.sent)


def test_submit_standard_twice_is_refused(gh):
    submit(kind="standard")
    r = submit(kind="standard")
    assert r.status_code == 409 and r.get_json()["code"] == "duplicate"
    assert len(requests_of(gh)) == 1


def test_submit_alternate(gh):
    assert submit("a1", kind="alternate").status_code == 400   # says what
    assert submit("a1", kind="standard").status_code == 400    # no approval needed
    assert submit("a1", kind="alternate", details="A week, for a surgery.").status_code == 201
    # Not another of the same kind while that one's waiting for a decision
    assert submit("a1", kind="alternate", details="And a quiet room.").status_code == 409
    assert [x["details"] for x in requests_of(gh)] == ["A week, for a surgery."]


def test_alternate_not_offered(gh):
    r = submit(kind="alternate", details="x")
    assert r.status_code == 400 and not requests_of(gh)


def test_submit_retries_when_the_file_changed(gh, monkeypatch):
    st = hub_student("maya.castillo@mail.utoronto.ca"); _students["maya.castillo@mail.utoronto.ca"] = st
    calls = {"n": 0}
    real = store.Repo.write_text

    def flaky(self, *a):
        calls["n"] += 1
        if calls["n"] == 1:   # the instructor saves the file just as the student's request goes in
            gh.put("csc258/f26/accommodations.json", json.dumps({"format": accommodations.FORMAT, "requests": [{"id": "r-other", "student": "1002", "eval": "a1", "kind": "alternate", "status": "pending"}]}))
        return real(self, *a)
    monkeypatch.setattr(store.Repo, "write_text", flaky)
    assert submit(kind="standard").status_code == 201
    assert [x["id"] for x in requests_of(gh)][0] == "r-other" and len(requests_of(gh)) == 2 and calls["n"] == 2


def decide(c, rid, decision, note="", headers=H):
    return c.post("/api/accommodations/decide", headers=headers, json={"offering": "csc258/f26", "id": rid, "decision": decision, "note": note})


def test_decide(client, gh):
    rid = submit(kind="standard").get_json()["id"]
    r = decide(gh.client, rid, "approved", note="See you Thursday at 6.")
    assert r.status_code == 200, r.get_json()
    rec = requests_of(gh)[0]
    assert rec["status"] == "approved" and rec["decidedBy"] == "Chandra Gummaluru" and rec["note"] == "See you Thursday at 6." and rec["decided"]
    m = mailer.sent[-1]
    assert m["to"] == "maya.castillo@mail.utoronto.ca" and m["subject"].endswith("approved") and "See you Thursday at 6." in m["body"]
    r = decide(gh.client, rid, "rejected", note="Sorry, I've had to reject it.")
    rec = requests_of(gh)[0]
    assert rec["status"] == "rejected" and mailer.sent[-1]["subject"].endswith("rejected")
    # The earlier decision stays, as history.
    assert [(h["status"], h["note"]) for h in rec["history"]] == [("approved", "See you Thursday at 6.")] and rec["history"][0]["decidedBy"] == "Chandra Gummaluru"
    decide(gh.client, rid, "approved")
    assert [h["status"] for h in requests_of(gh)[0]["history"]] == ["approved", "rejected"]


def test_just_reply(client, gh):
    """A reply from the teaching team without a decision: kept with the student's replies (in order), emailed,
    and the decision stays as it was."""
    rid = submit(kind="standard").get_json()["id"]
    assert decide(gh.client, rid, "reply").status_code == 400                 # nothing written
    r = decide(gh.client, rid, "reply", note="Which day works for you?")
    assert r.status_code == 200, r.get_json()
    rec = requests_of(gh)[0]
    assert rec["status"] == "pending" and rec["replies"][-1]["text"] == "Which day works for you?" and rec["replies"][-1]["team"] is True
    assert rec["replies"][-1]["name"] == "Chandra Gummaluru" and rec["replies"][-1]["role"] == "owner"
    m = mailer.sent[-1]
    assert m["to"] == "maya.castillo@mail.utoronto.ca" and "a reply on your accommodation request" in m["subject"] and "Which day works for you?" in m["body"]
    decide(gh.client, rid, "approved")
    rec = requests_of(gh)[0]
    assert rec["status"] == "approved" and rec["decidedRole"] == "owner"


def test_decide_needs_access(client, gh):
    rid = submit(kind="standard").get_json()["id"]
    assert decide(client, rid, "approved").status_code == 401                 # a student isn't signed in
    other = app.test_client()
    make_user(other, email="ta@x.ca", name="T A", handle="ta")
    assert decide(other, rid, "approved").status_code == 404                  # someone else's course: not theirs to see
    assert decide(gh.client, rid, "approved", headers={}).status_code == 403  # not from Lectern's page
    assert decide(gh.client, "r-nope", "approved").status_code == 404
    assert decide(gh.client, rid, "maybe").status_code == 400
    assert requests_of(gh)[0]["status"] == "pending"


def test_decide_is_not_open_to_other_sites(client, gh):
    r = client.options("/api/accommodations/decide")
    assert "Access-Control-Allow-Origin" not in r.headers


def test_config_says_what_is_set_up(client):
    d = client.get("/api/config").get_json()
    assert d["email"] is False and d["app_url"] == "http://localhost/" and d["pages"] == "http://localhost/p/"


def with_deadline(gh, by, at=""):
    b = json.loads(json.dumps(BOOK))
    b["evals"][0]["accom"].update(by=by, byTime=at)
    gh.put("csc258/f26/grades.json", json.dumps(b))


def test_deadline_open(gh, monkeypatch):
    monkeypatch.setenv("LECTERN_TIMEZONE", "America/Toronto")
    with_deadline(gh, "2026-10-19", "17:00")
    # 16:59 in Toronto on Oct 19 (UTC-4)
    monkeypatch.setattr(accommodations, "clock", lambda: 1792443540.0)
    st = hub_student("maya.castillo@mail.utoronto.ca"); _students["maya.castillo@mail.utoronto.ca"] = st
    d = st.get(f"{HUB}/accommodation?e=mt").get_json()
    assert d["deadline"]["passed"] is False and d["deadline"]["text"] == "Monday, October 19, 2026, 17:00"
    assert submit(kind="standard").status_code == 201


def test_deadline_passed(gh, monkeypatch):
    monkeypatch.setenv("LECTERN_TIMEZONE", "America/Toronto")
    with_deadline(gh, "2026-10-19", "17:00")
    monkeypatch.setattr(accommodations, "clock", lambda: 1792443540.0 + 120)   # 17:01
    st = hub_student("maya.castillo@mail.utoronto.ca"); _students["maya.castillo@mail.utoronto.ca"] = st
    assert st.get(f"{HUB}/accommodation?e=mt").get_json()["deadline"]["passed"] is True
    r = submit(kind="standard")
    assert r.status_code == 410 and r.get_json()["code"] == "closed" and "has passed" in r.get_json()["error"]
    assert not requests_of(gh)


def test_deadline_without_time_is_end_of_day(gh, monkeypatch):
    monkeypatch.setenv("LECTERN_TIMEZONE", "America/Toronto")
    with_deadline(gh, "2026-10-19")
    monkeypatch.setattr(accommodations, "clock", lambda: 1792443540.0 + 6 * 3600)   # 22:59
    st = hub_student("maya.castillo@mail.utoronto.ca")
    assert st.get(f"{HUB}/accommodation?e=mt").get_json()["deadline"] == {"date": "2026-10-19", "time": "23:59", "text": "Monday, October 19, 2026, 23:59", "passed": False}


# ── From the course page, signed in ──────────────────────────────────
HUB = "/api/hub/chandra/csc258/f26"


def hub_student(email):
    from test_students import code_for
    c = app.test_client()
    assert c.post(f"{HUB}/code", json={"email": email}, headers=H).status_code == 200
    assert c.post(f"{HUB}/verify", json={"email": email, "code": code_for(email)}, headers=H).status_code == 200
    return c


def ask(st, email, **d):
    """Ask from the course page, as the form does."""
    return st.post(f"{HUB}/accommodation", json=d, headers=H)


def test_a_signed_in_student_asks_on_the_course_page(gh):
    # Not signed in: no.
    assert app.test_client().get(f"{HUB}/accommodation?e=a1").status_code == 401
    st = hub_student("maya.castillo@mail.utoronto.ca")
    info = st.get(f"{HUB}/accommodation?e=a1").get_json()
    assert info["alternate"] and info["idLabel"] == "Student number"
    # Their number and name must be theirs (their email is the one they signed in with).
    r = st.post(f"{HUB}/accommodation", json={"e": "a1", "id": "1002", "first": "Maya", "last": "Castillo", "kind": "alternate", "details": "x"}, headers=H)
    assert r.status_code == 400 and r.get_json()["code"] == "mismatch"
    md = "Writing it **later**, see [my note](https://example.com/note) ![pic](https://x/y.png) <script>x</script>"
    r = ask(st, "maya.castillo@mail.utoronto.ca", e="a1", id="1001", first="Maya", last="Castillo", kind="alternate", details=md)
    assert r.status_code == 201, r.get_json()
    got = requests_of(gh)[-1]
    assert got["student"] == "1001" and got["kind"] == "alternate"
    assert got["details"] == "Writing it **later**, see [my note](https://example.com/note)  x"
    # Someone else's number with Maya's session: no.
    r = st.post(f"{HUB}/accommodation", json={"e": "mt", "id": "1002", "first": "Zoë", "last": "Ng", "kind": "standard"}, headers=H)
    assert r.status_code == 400


def test_a_student_sees_only_their_own_requests(gh):
    assert app.test_client().get(f"{HUB}/accommodations").status_code == 401
    st = hub_student("maya.castillo@mail.utoronto.ca")
    assert st.get(f"{HUB}/accommodations").get_json()["requests"] == []
    assert ask(st, "maya.castillo@mail.utoronto.ca", e="a1", id="1001", first="Maya", last="Castillo", kind="alternate", details="Later, please.").status_code == 201
    mine = st.get(f"{HUB}/accommodations").get_json()["requests"]
    assert len(mine) == 1 and mine[0]["eval"] == "a1" and mine[0]["status"] == "pending" and mine[0]["details"] == "Later, please." and "email" not in mine[0]
    other = hub_student("zoe.ng@mail.utoronto.ca")
    assert other.get(f"{HUB}/accommodations").get_json()["requests"] == []


def test_one_request_of_a_kind_at_a_time(gh):
    st = hub_student("maya.castillo@mail.utoronto.ca")
    d = {"e": "a1", "id": "1001", "first": "Maya", "last": "Castillo", "kind": "alternate", "details": "Later, please."}
    assert st.post(f"{HUB}/accommodation", json=d, headers=H).status_code == 201
    assert st.get(f"{HUB}/accommodation?e=a1").get_json()["waiting"] == ["alternate"]
    r = st.post(f"{HUB}/accommodation", json=d, headers=H)
    assert r.status_code == 409 and r.get_json()["code"] == "duplicate"
    rid = requests_of(gh)[-1]["id"]
    assert decide(gh.client, rid, "rejected").status_code == 200          # decided: they can ask again
    assert st.post(f"{HUB}/accommodation", json=d, headers=H).status_code == 201


def test_a_remark_request(gh, monkeypatch):
    b = json.loads(json.dumps(BOOK))
    l1 = next(e for e in b["evals"] if e["id"] == "l1")
    l1["remark"] = {"on": True, "from": "2026-10-01", "by": "2026-10-30"}
    b["marks"] = {"1001": {"l1": {"pts": 7}}}
    gh.put("csc258/f26/grades.json", json.dumps(b))
    monkeypatch.setattr(accommodations, "clock", lambda: 1792443540.0)        # Oct 19, 2026
    st = hub_student("maya.castillo@mail.utoronto.ca")
    assert st.get(f"{HUB}/remark?e=mt").status_code == 404                   # not taking them
    info = st.get(f"{HUB}/remark?e=l1").get_json()
    assert info["marked"] and not info["released"] and info["deadline"]["date"] == "2026-10-30"
    d = {"e": "l1", "id": "1001", "first": "Maya", "last": "Castillo", "details": "Question 2 was marked as wrong, but **it's right**."}
    assert st.post(f"{HUB}/remark", json=d, headers=H).get_json()["code"] == "not-out"
    l1["released"] = True
    gh.put("csc258/f26/grades.json", json.dumps(b))
    r = st.post(f"{HUB}/remark", json=d, headers=H)
    assert r.status_code == 201, r.get_json()
    got = requests_of(gh)[-1]
    assert got["type"] == "remark" and got["student"] == "1001" and got["status"] == "pending"
    assert st.post(f"{HUB}/remark", json=d, headers=H).get_json()["code"] == "duplicate"
    assert st.get(f"{HUB}/remark?e=l1").get_json()["waiting"] is True
    # Zoë has no mark: no.
    zoe = hub_student("zoe.ng@mail.utoronto.ca")
    assert zoe.post(f"{HUB}/remark", json=d, headers=H).get_json()["code"] == "mismatch"           # Maya's details
    d = {**d, "id": "1002", "first": "Zoë", "last": "Ng"}
    assert zoe.post(f"{HUB}/remark", json=d, headers=H).get_json()["code"] == "no-mark"
    # Closed after its deadline.
    monkeypatch.setattr(accommodations, "clock", lambda: 1792443540.0 + 30 * 86400)
    assert zoe.post(f"{HUB}/remark", json=d, headers=H).get_json()["code"] == "closed"
    # Decided as accommodations are; the student sees it among their requests.
    r = gh.client.post("/api/accommodations/decide", headers=H, json={"offering": "csc258/f26", "id": got["id"], "decision": "approved", "note": "Fixed: 9/10."})
    assert r.status_code == 200 and r.get_json()["request"]["status"] == "approved"
    mine = st.get(f"{HUB}/accommodations").get_json()["requests"]
    assert any(x["type"] == "remark" and x["status"] == "approved" for x in mine)


def test_requests_close_when_the_marks_are_out(gh):
    b = json.loads(json.dumps(BOOK))
    a1 = next(e for e in b["evals"] if e["id"] == "a1"); a1["accom"]["by"] = "2099-12-31"
    gh.put("csc258/f26/grades.json", json.dumps(b))
    st = hub_student("maya.castillo@mail.utoronto.ca")
    d = {"e": "a1", "id": "1001", "first": "Maya", "last": "Castillo", "kind": "alternate", "details": "Later."}
    info = st.get(f"{HUB}/accommodation?e=a1").get_json()
    assert not info["deadline"]["passed"] and "marks" not in info["deadline"]
    a1["released"] = True
    gh.put("csc258/f26/grades.json", json.dumps(b))
    r = st.post(f"{HUB}/accommodation", json=d, headers=H)
    assert r.status_code == 410 and "marks came out" in r.get_json()["error"]


def test_a_student_replies_to_their_request(gh):
    st = hub_student("maya.castillo@mail.utoronto.ca")
    assert ask(st, "maya.castillo@mail.utoronto.ca", e="a1", id="1001", first="Maya", last="Castillo", kind="alternate", details="Later, please.").status_code == 201
    rid = st.get(f"{HUB}/accommodations").get_json()["requests"][0]["id"]
    assert st.post(f"{HUB}/accommodations/{rid}/reply", json={"text": "  "}, headers=H).status_code == 400
    r = st.post(f"{HUB}/accommodations/{rid}/reply", json={"text": "Also, **Thursday** works best."}, headers=H)
    assert r.status_code == 200 and r.get_json()["request"]["replies"][0]["text"] == "Also, **Thursday** works best."
    got = requests_of(gh)[-1]
    assert got["unread"] is True and got["replies"][0]["name"] == "Maya Castillo"
    mine = st.get(f"{HUB}/accommodations").get_json()["requests"][0]
    assert mine["replies"][0]["text"].startswith("Also") and mine["history"] == [] and "unread" not in mine
    # Someone else can't reply to it.
    other = hub_student("zoe.ng@mail.utoronto.ca")
    assert other.post(f"{HUB}/accommodations/{rid}/reply", json={"text": "Hi"}, headers=H).status_code == 404


def test_a_ta_handles_remark_requests_but_not_accommodations(gh):
    from server import db
    acc = submit(kind="standard").get_json()["id"]
    rec = {"id": "m-1", "type": "remark", "eval": "mt", "evalName": "Midterm", "kind": "remark", "details": "Q2", "student": "1001",
           "first": "Maya", "last": "Castillo", "email": "maya.castillo@mail.utoronto.ca", "status": "pending", "submitted": "2026-10-26T12:00:00Z"}
    d = json.loads(gh.text("csc258/f26/accommodations.json")); d["requests"].append(rec); gh.put("csc258/f26/accommodations.json", json.dumps(d))
    ta = app.test_client(); t = make_user(ta, email="sam@utoronto.ca", name="Sam Patel", handle="sam")
    db.run("INSERT INTO members (owner_id, offering, user_id, role, added) VALUES (?, 'csc258/f26', ?, 'ta', 0)", (gh.user["id"], t["id"]))
    got = ta.get("/api/accommodations/remarks?owner=chandra&offering=csc258/f26").get_json()["requests"]
    assert [r["id"] for r in got] == ["m-1"]   # the remark request, not the accommodation request
    ask = lambda rid: ta.post("/api/accommodations/decide", headers=H, json={"owner": "chandra", "offering": "csc258/f26", "id": rid, "decision": "approved", "note": "Fixed."})
    assert ask(acc).status_code == 403
    r = ask("m-1")
    assert r.status_code == 200 and r.get_json()["request"]["decidedBy"] == "Sam Patel"
    assert [x["status"] for x in requests_of(gh)] == ["pending", "approved"]
    other = app.test_client(); make_user(other, email="x@utoronto.ca", name="X", handle="xx")
    assert other.get("/api/accommodations/remarks?owner=chandra&offering=csc258/f26").status_code == 404


def test_request_limits_are_per_student_not_per_address(gh, monkeypatch):
    """Two students on the same (campus) address: one hitting the limit doesn't stop the other."""
    monkeypatch.setitem(accommodations.LIMITS, "submit", (2, 600))
    assert [submit(kind="standard").status_code for _ in range(3)][-1] == 429
    zoe = {"email": "zoe.ng@mail.utoronto.ca", "id": "1002", "first": "Zoë", "last": "Ng"}
    assert submit(who=zoe, kind="standard").status_code == 201


# ── Alternate sittings ───────────────────────────────────────────────
def with_sitting(gh, cap=None, **more):
    """The midterm with an alternate sitting (and, in the gradebook, nothing else to request)."""
    b = json.loads(json.dumps(BOOK))
    b["evals"][0]["accom"] = {}
    b["evals"][0]["sittings"] = [{"id": "late", "date": "2026-10-21", "time": "20:00", "where": "Bahen Centre", "room": "BA 1170", **({"cap": cap} if cap else {}), **more}]
    gh.put("csc258/f26/grades.json", json.dumps(b))


def assign(gh, student="1002", sitting="late", **d):
    return gh.client.post("/api/accommodations/assign", headers=H, json={"offering": "csc258/f26", "e": "mt", "sitting": sitting, "student": student, **d})


def test_a_student_asks_for_the_alternate_sitting(gh):
    with_sitting(gh)
    st = hub_student("maya.castillo@mail.utoronto.ca")
    info = st.get(f"{HUB}/accommodation?e=mt").get_json()
    assert [x["id"] for x in info["sittings"]] == ["late"] and info["sittings"][0]["text"] == "Wednesday, October 21, 2026, 20:00 · Bahen Centre, BA 1170"
    assert info["mySitting"] == "" and info["sittings"][0]["full"] is False
    # Which sitting must be said; a reason is optional.
    assert submit(kind="sitting").status_code == 400
    r = submit(kind="sitting", sitting="late")
    assert r.status_code == 201, r.get_json()
    rec = requests_of(gh)[0]
    assert rec["kind"] == "sitting" and rec["sitting"] == "late" and "BA 1170" in rec["sittingText"] and rec["status"] == "pending"
    # One at a time.
    assert submit(kind="sitting", sitting="late").get_json()["code"] == "duplicate"
    # Approved: they're in it (the course page says so), and the email says when and where.
    assert decide(gh.client, rec["id"], "approved").status_code == 200
    assert "BA 1170" in mailer.sent[-1]["body"] and "alternate sitting" in mailer.sent[-1]["subject"]
    assert st.get(f"{HUB}/accommodation?e=mt").get_json()["mySitting"] == "late"


def test_a_full_sitting(gh):
    with_sitting(gh, cap=1)
    assert assign(gh).status_code == 200                      # Zoë: the one place
    r = submit(kind="sitting", sitting="late")                 # Maya can't ask: it's full
    assert r.status_code == 409 and r.get_json()["code"] == "full"
    assert hub_student("maya.castillo@mail.utoronto.ca").get(f"{HUB}/accommodation?e=mt").get_json()["sittings"][0]["full"] is True
    # Approving past the cap needs saying so.
    with_sitting(gh, cap=2)
    rid = submit(kind="sitting", sitting="late").get_json()["id"]
    with_sitting(gh, cap=1)
    r = decide(gh.client, rid, "approved")
    assert r.status_code == 409 and r.get_json()["code"] == "full"
    r = gh.client.post("/api/accommodations/decide", headers=H, json={"offering": "csc258/f26", "id": rid, "decision": "approved", "over": True})
    assert r.status_code == 200 and accommodations.in_sitting(requests_of(gh), "mt", "late") == 2


def test_an_instructor_puts_a_student_in_a_sitting(gh):
    with_sitting(gh)
    r = assign(gh, note="Room changed: see you in BA 1170.")
    assert r.status_code == 200, r.get_json()
    rec = requests_of(gh)[0]
    assert rec["status"] == "approved" and rec["student"] == "1002" and rec["addedBy"] == "Chandra Gummaluru"
    m = mailer.sent[-1]
    assert m["to"] == "zoe.ng@mail.utoronto.ca" and "You're writing Midterm" in m["body"] and "BA 1170" in m["body"]
    assert assign(gh).get_json()["code"] == "duplicate"                           # already in it
    assert assign(gh, student="1003").status_code == 404                           # dropped
    assert assign(gh, sitting="nope").status_code == 404
    # Taken out: reject it (the decision stays in its history).
    assert decide(gh.client, rec["id"], "rejected").status_code == 200
    assert accommodations.in_sitting(requests_of(gh), "mt", "late") == 0


def test_only_a_test_has_sittings(gh):
    b = json.loads(json.dumps(BOOK))
    b["evals"][1]["sittings"] = [{"id": "x", "date": "2026-10-21"}]
    gh.put("csc258/f26/grades.json", json.dumps(b))
    assert accommodations.sittings_of(b["evals"][1]) == []
    assert submit(e="a1", kind="sitting", sitting="x").status_code == 400


def test_an_exam_has_sittings_as_a_test_does():
    ev = {"id": "fx", "type": "exam", "sittings": [{"id": "late", "date": "2027-04-20", "time": "19:00"}]}
    assert [x["id"] for x in accommodations.sittings_of(ev)] == ["late"]
