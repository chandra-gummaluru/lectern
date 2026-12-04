"""The course hub: the course page in tabs, from course.json, with signed-in-only tabs kept private."""
import json
import os

import pytest

from conftest import H, make_user
from server import app, store
from test_teams import add, member

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SAMPLE = json.load(open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8"))


def publish(user, page=None, path="csc258/f26"):
    p = store.Repo(user["id"], "pub")
    files = {f"{path}/info.html": b"<div class='cpb-page'>258</div>"}
    if page is not False:
        files[f"{path}/course.json"] = json.dumps({"format": "lectern-course/1", "page": page or SAMPLE["page"]}).encode()
    p.commit(files, "seed", p.head())


def with_tabs(**tabs):
    page = json.loads(json.dumps(SAMPLE["page"]))
    page["tabs"] = tabs
    return page


def audit(user, on=True, path="csc258/f26"):
    """Allow auditing (Lectern → the offering → Students): about.json's "audit"."""
    r = store.Repo(user["id"], "priv")
    raw = r.read(f"{path}/about.json")
    a = json.loads(raw) if raw else {"format": "lectern-about/2", "title": "", "description": ""}
    a["audit"] = on
    r.commit({f"{path}/about.json": json.dumps(a).encode()}, "audit", r.head())


@pytest.fixture()
def anon():
    return app.test_client()


def test_the_hub_page_and_its_api(client, user, anon):
    publish(user)
    r = anon.get("/c/chandra/csc258/f26/")
    assert r.status_code == 200 and b"/static/js/hub.js" in r.data
    v = anon.get("/api/hub/chandra/csc258/f26").get_json()
    assert v["viewer"] == {"signedIn": False, "role": None, "name": "", "first": "", "staff": False, "preview": False, "staffRole": None}
    j = client.get("/api/hub/chandra/csc258/f26").get_json()   # (the teaching team, seeing it as a student)
    assert j["course"]["code"] == "CSC258" and j["course"]["year"] == 2026
    assert [t["id"] for t in j["tabs"]] == ["week", "announcements", "lectures", "evaluations", "about", "accommodations"]
    assert set(j["data"]) == {"week", "announcements", "lectures", "evaluations", "about", "accommodations"}
    # The page's old contact and meeting-time tables aren't shown: the teaching team's sections and times are.
    assert not [s for s in j["data"]["about"]["sections"] if s["type"] != "text"]
    weeks = j["data"]["week"]["weeks"]
    assert weeks[0]["start"] == "2026-09-07" and any(w["isBreak"] for w in weeks)
    assert j["data"]["announcements"]["items"][0]["title"] == "Welcome to CSC258!"
    assert j["data"]["evaluations"]["units"]


def test_no_course_json_no_hub(client, user, anon):
    publish(user, page=False)
    assert anon.get("/c/chandra/csc258/f26/").status_code == 404
    assert anon.get("/api/hub/chandra/csc258/f26").status_code == 404
    assert anon.get("/c/nobody/csc258/f26/").status_code == 404
    # The old page is still served as it was.
    assert anon.get("/p/chandra/csc258/f26/info.html").status_code == 200


def test_the_published_address_leads_to_the_hub(client, user, anon):
    publish(user)
    for path in ("/p/chandra/csc258/f26/info.html", "/p/chandra/csc258/f26/", "/p/Chandra/csc258/f26/index.html"):
        r = anon.get(path)
        assert r.status_code == 302 and r.headers["Location"].endswith("/c/chandra/csc258/f26/"), path
    # The data only through the API (which leaves out what a visitor can't see).
    assert anon.get("/p/chandra/csc258/f26/course.json").status_code == 404


def test_only_people_in_the_course_see_it_unless_auditing_is_allowed(client, user, anon):
    """Not signed in: the course's title and a Sign in button, nothing else. With Allow auditing (about.json's
    "audit"), the Activities too, and still nothing else. Signed in: everything."""
    publish(user, with_tabs(lectures="public", announcements="public", accommodations="public"))   # (the old setting: ignored)
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    assert all(t["visibility"] == "signed-in" and not t["open"] for t in j["tabs"])
    assert j["data"] == {} and j["signInButton"] is True and j["audit"] is False
    assert j["course"]["code"] == "CSC258"
    audit(user)
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    vis = {t["id"]: (t["visibility"], t["open"]) for t in j["tabs"]}
    assert vis["lectures"] == ("public", True) and all(v == ("signed-in", False) for k, v in vis.items() if k != "lectures")
    assert set(j["data"]) == {"lectures"} and j["audit"] is True
    assert "Welcome to CSC258!" not in json.dumps(j)   # (an announcement: not for auditors)
    # The teaching team's "See it as a visitor" is an auditor's view, too; signed in, everything.
    assert set(client.get("/api/hub/chandra/csc258/f26?as=public").get_json()["data"]) == {"lectures"}
    assert "announcements" in client.get("/api/hub/chandra/csc258/f26").get_json()["data"]
    audit(user, False)
    assert anon.get("/api/hub/chandra/csc258/f26").get_json()["data"] == {}


def test_the_teaching_team_sees_it_as_a_student_or_a_visitor(client, user, anon):
    publish(user)
    j = client.get("/api/hub/chandra/csc258/f26").get_json()   # as a typical signed-in student (they take part from Lectern)
    assert j["viewer"]["signedIn"] and j["viewer"]["role"] == "student" and j["viewer"]["preview"] == "student" and j["viewer"]["staffRole"] == "owner" and "marks" not in j["viewer"]
    assert "lectures" in j["data"] and "accommodations" in j["data"]
    p = client.get("/api/hub/chandra/csc258/f26?as=public").get_json()
    assert p["viewer"]["preview"] and not p["viewer"]["signedIn"] and "accommodations" not in p["data"]
    ta, _ = member("alan@utoronto.ca", "alan")
    add(client, "alan@utoronto.ca", "ta", who=ta)
    t = ta.get("/api/hub/chandra/csc258/f26").get_json()
    assert t["viewer"]["staffRole"] == "ta" and "lectures" in t["data"]


def test_someone_elses_account_is_a_visitor(client, user):
    publish(user, with_tabs(lectures="signed-in"))
    other, _ = member("someone@utoronto.ca", "someone")
    j = other.get("/api/hub/chandra/csc258/f26").get_json()
    assert not j["viewer"]["signedIn"] and "accommodations" not in j["data"]


def test_hidden_sections_and_bad_links(client, user, anon):
    page = json.loads(json.dumps(SAMPLE["page"]))
    for s in page["sections"]:
        if s["type"] == "table":
            s["hidden"] = True
    page["sections"][0]["weeks"][1]["cards"][0]["files"] = [{"label": "x", "url": ""}, {"label": "Slides", "url": "lec.pdf"}]
    publish(user, page)
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    assert not [s for s in j["data"]["about"]["sections"] if s["type"] == "table"]
    assert j["data"]["lectures"]["weeks"][1]["cards"][0]["files"] == [{"label": "Slides", "url": "lec.pdf"}]
    assert j["pages"].endswith("/p/chandra/csc258/f26/")


def test_junk_course_json(client, user, anon):
    p = store.Repo(user["id"], "pub")
    p.commit({"csc258/f26/course.json": b"not json"}, "seed", p.head())
    assert anon.get("/api/hub/chandra/csc258/f26").status_code == 404
    p.commit({"csc258/f26/course.json": json.dumps({"page": {"title": "x", "sections": [{"type": "schedule", "weeks": [7, None, {"cards": "no"}]}, "junk"]}}).encode()}, "seed", p.head())
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    assert j["data"]["lectures"]["weeks"][0]["cards"] == []


def test_about_has_the_description_team_and_the_gradebooks_rules(client, user, anon):
    page = json.loads(json.dumps(SAMPLE["page"]))
    pol = [x for x in page["sections"] if x["type"] == "policies"][0]
    pol["blocks"] = [{"heading": "Note to self", "body": "Secret"}]
    page["scheme"] = dict(page.get("scheme") or {}, policies=[{"id": "fail:1", "title": "Automatic Fail", "text": "Below 40% on the exam: at most 47%.", "show": True},
                                                            {"id": "round", "title": "Rounding", "text": "Rounded up.", "show": False}])
    publish(user, page)
    a = client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["about"]
    assert a["rules"] == [{"title": "Automatic Fail", "text": "Below 40% on the exam: at most 47%."}]
    # The page's own sections and policies aren't shown any more: only the description, the team and the rules.
    assert a["sections"] == [] and a["policies"] == [] and "Secret" not in json.dumps(a)


def test_evaluations_dont_point_at_the_old_request_form(client, user, anon):
    publish(user)
    assert "request" not in client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["evaluations"]


def test_evaluation_files_come_from_the_gradebook(client, user, anon):
    page = json.loads(json.dumps(SAMPLE["page"]))
    page["evalFiles"] = {"mt": [{"label": "Old practice", "url": "https://example.edu/old.pdf"}]}
    publish(user, page)
    book = {"evals": [{"id": "mt", "name": "Midterm", "files": [{"label": "Practice", "url": "https://example.edu/mt.pdf"}, {"label": "Empty", "url": ""}]},
                      {"id": "a1", "name": "A1"}], "students": [{"num": "1", "first": "Secret", "last": "Student"}], "marks": {"1": {"mt": {"pts": 3}}}}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/grades.json": json.dumps(book).encode()}, "seed", r.head())
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    assert j["data"]["evaluations"]["files"] == {"mt": [{"label": "Practice", "url": "https://example.edu/mt.pdf"}, {"label": "Old practice", "url": "https://example.edu/old.pdf"}]}
    assert "Secret" not in json.dumps(j)


def test_lectures_come_from_the_lectures_part(client, user, anon):
    publish(user)
    lec = {"format": "lectern-lectures/1", "weeks": [
        {"id": "a", "label": "Week 1", "start": "2026-09-07", "end": "2026-09-11", "topic": "Gates",
         "cards": [{"id": "x", "kind": "lecture", "label": "Lecture 01", "title": "Transistors", "files": [{"label": "Slides", "url": "https://example.edu/1.pdf"}]}]},
        {"id": "b", "isBreak": True, "text": "Reading Week"},
        {"id": "c", "label": "Week 2", "start": "2026-09-14", "end": "2026-09-18", "cards": []}]}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/lectures.json": json.dumps(lec).encode()}, "seed", r.head())
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    weeks = j["data"]["lectures"]["weeks"]
    assert [w["label"] for w in weeks] == ["Week 1", "Reading Week", "Week 2"]
    assert weeks[0]["dates"] == "Sept 7 – 11" and weeks[0]["cards"][0]["title"] == "Transistors"
    # The course page's announcement (Sep 7) lands in the week its date is in.
    ann = j["data"]["announcements"]["items"][0]
    assert ann["title"] == "Welcome to CSC258!" and ann["wi"] == 0 and ann["week"] == "Week 1"
    # Nothing else of the private files: lectures.json isn't served anywhere public.
    assert anon.get("/p/chandra/csc258/f26/lectures.json").status_code == 404


def test_the_teaching_team_on_the_course_page(client, user, anon):
    publish(user)
    ta, tu = member("alan@utoronto.ca", "alan")
    add(client, "alan@utoronto.ca", "ta", who=ta)
    info = {"people": {str(user["id"]): {"office": "BA 4010", "times": [{"kind": "lecture", "section": "LEC0101", "day": 1, "start": "10:00", "end": "11:00", "where": "BA 1170"}]},
                       str(tu["id"]): {"email": "alan@cs.example.edu", "times": [{"kind": "office", "day": "4", "start": "11:00", "end": "12:00", "where": "BA 3201"}]}}}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/team.json": json.dumps(info).encode()}, "seed", r.head())
    team = client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["about"]["team"]
    assert [(p["name"], p["role"], p["email"]) for p in team] == [("Chandra Gummaluru", "instructor", "chandra@utoronto.ca"), ("ALAN", "ta", "alan@cs.example.edu")]
    # Without an email on their page, a member's account email isn't shown (only the owner's is).
    del info["people"][str(tu["id"])]["email"]
    r.commit({"csc258/f26/team.json": json.dumps(info).encode()}, "seed", r.head())
    team2 = client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["about"]["team"]
    assert [p["email"] for p in team2] == ["chandra@utoronto.ca", ""] and "alan@utoronto.ca" not in json.dumps(team2)
    info["people"][str(tu["id"])]["email"] = "alan@cs.example.edu"
    r.commit({"csc258/f26/team.json": json.dumps(info).encode()}, "seed", r.head())
    assert team[0]["times"][0]["section"] == "LEC0101" and team[1]["times"][0]["day"] == 4
    info["people"][str(tu["id"])]["show"] = False
    r.commit({"csc258/f26/team.json": json.dumps(info).encode()}, "seed", r.head())
    assert len(client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["about"]["team"]) == 1


def test_announcements_come_from_the_announcements_part(client, user, anon):
    publish(user)
    items = [{"id": "a", "title": "Midterm rooms", "date": "Oct 28, 2026, 09:00", "body": "EX 100"}, {"id": "b", "title": "", "body": ""}]
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/announcements.json": json.dumps({"items": items}).encode()}, "seed", r.head())
    got = client.get("/api/hub/chandra/csc258/f26").get_json()["data"]["announcements"]["items"]
    assert [(a["title"], a["week"]) for a in got] == [("Midterm rooms", "Week 7")]   # Oct 28 is in Week 7; the course page's own aren't shown


def test_the_offerings_title_and_description(client, user, anon):
    publish(user, with_tabs(overview="signed-in"))
    about = {"format": "lectern-about/2", "title": "Computer Organization!", "description": "Gates to CPUs."}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/about.json": json.dumps(about).encode()}, "seed", r.head())
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    assert j["data"]["about"]["description"] == "Gates to CPUs."
    # The title is the offering's; the code, term and school come from the offering and this Lectern.
    assert j["course"]["title"] == "Computer Organization!" and j["course"]["code"] == "CSC258" and j["course"]["term"] == "Fall 2026"
    assert j["course"]["school"] == "University of Toronto"
    # A visitor gets the title, but not the description (About is for people in the course).
    v = anon.get("/api/hub/chandra/csc258/f26").get_json()
    assert v["course"]["title"] == "Computer Organization!" and "Gates to CPUs." not in json.dumps(v)


def test_an_offering_made_in_lectern_has_a_course_page_without_course_json(client, user, anon):
    r = store.Repo(user["id"], "priv")
    r.commit({"csc369/f26/about.json": json.dumps({"format": "lectern-about/2", "title": "Operating Systems", "description": ""}).encode()}, "seed", r.head())
    assert anon.get("/c/chandra/csc369/f26/").status_code == 200
    j = client.get("/api/hub/chandra/csc369/f26").get_json()
    assert j["course"]["title"] == "Operating Systems" and all(t["open"] for t in j["tabs"])
    assert anon.get("/c/chandra/csc369/f26/sign-in").status_code == 200
    assert anon.get("/c/chandra/nothing/f26/").status_code == 404


def test_an_activity_or_announcement_for_one_activity_group(client, user, anon):
    """One for an activity group (LEC0101) is only for its students: a visitor doesn't get it; an announcement
    about such an activity is for the same students."""
    publish(user)
    lec = {"format": "lectern-lectures/1", "weeks": [{"id": "a", "label": "Week 1", "start": "2026-09-07", "end": "2026-09-11",
                                                     "cards": [{"id": "x", "kind": "lab", "label": "Lab 1", "title": "Gates"},
                                                               {"id": "y", "kind": "lecture", "label": "Lecture 01", "title": "Only 0101", "group": "g1"},
                                                               {"id": "z", "kind": "lab", "label": "Lab 2", "title": "0101 and 0201", "groups": ["g1", "g2"]}]}]}
    ann = {"format": "lectern-announcements/1", "items": [{"id": "1", "title": "For all", "date": "Sep 8, 2026, 09:00", "body": "x"},
                                                            {"id": "2", "title": "For 0101", "date": "Sep 8, 2026, 09:00", "body": "x", "group": "g1"},
                                                            {"id": "3", "title": "About the 0101 lecture", "date": "Sep 8, 2026, 09:00", "body": "x", "on": "act:y"}]}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/lectures.json": json.dumps(lec).encode(), "csc258/f26/announcements.json": json.dumps(ann).encode()}, "seed", r.head())
    audit(user)   # (a visitor sees the Activities)
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    assert [c["title"] for c in j["data"]["lectures"]["weeks"][0]["cards"]] == ["Gates"]
    j = client.get("/api/hub/chandra/csc258/f26").get_json()   # the teaching team sees it as a typical student: not a section's own
    assert [c["title"] for c in j["data"]["lectures"]["weeks"][0]["cards"]] == ["Gates"]
    assert [a["title"] for a in j["data"]["announcements"]["items"]] == ["For all"]
    assert [t["title"] for t in j["tabs"]][2] == "Activities"


def test_an_evaluations_dates_for_some_sections(client, user, anon):
    """Dates some sections have of their own: the teaching team and visitors get them all (the page says whose);
    a signed-in student, their own section's (test_students)."""
    page = json.loads(json.dumps(SAMPLE["page"]))
    e = page["scheme"]["evals"][0]
    e["date"], e["dates"] = "2026-10-02", [{"groups": ["g1"], "date": "2026-10-05", "time": "18:00"}]
    publish(user, page)
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    if "evaluations" in j["data"]:
        got = next(x for x in j["data"]["evaluations"]["evals"] if x["id"] == e["id"])
        assert got["date"] == "2026-10-02" and got["dates"][0]["date"] == "2026-10-05"
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    got = next(x for x in j["data"]["evaluations"]["evals"] if x["id"] == e["id"])
    assert got["dates"] == [{"groups": ["g1"], "date": "2026-10-05", "time": "18:00"}]


def test_a_scheduled_announcement_waits_for_its_date(client, user, anon):
    """Dated later than now: not on the course page (for visitors, students, or the team's preview) until then."""
    publish(user)
    ann = {"format": "lectern-announcements/1", "items": [{"id": "now", "title": "Posted", "date": "Sep 8, 2026, 09:00", "body": "x"},
                                                            {"id": "later", "title": "Scheduled", "date": "Sep 8, 2099, 09:00", "body": "x"},
                                                            {"id": "nodate", "title": "No date", "body": "x"}]}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/announcements.json": json.dumps(ann).encode()}, "seed", r.head())
    for who in (client,):
        got = [a["title"] for a in who.get("/api/hub/chandra/csc258/f26").get_json()["data"]["announcements"]["items"]]
        assert "Posted" in got and "No date" in got and "Scheduled" not in got
    assert "Scheduled" not in json.dumps(anon.get("/api/hub/chandra/csc258/f26").get_json())


def test_announcement_times_are_the_courses(monkeypatch):
    from server import hub
    monkeypatch.setenv("LECTERN_TIMEZONE", "America/Toronto")
    at = hub.stamp_moment("Nov 27, 2026, 09:30")
    assert at == 1795789800                                  # 14:30 UTC (EST is UTC-5)
    assert hub.stamp_moment("Nov 27, 2026") == at - 9.5 * 3600
    assert hub.stamp_moment("") is None and hub.stamp_moment("soon") is None
    assert hub.posts_later({"date": "Nov 27, 2026, 09:30"}, now=at - 1) and not hub.posts_later({"date": "Nov 27, 2026, 09:30"}, now=at)


def test_an_assignments_files_wait_for_its_release(client, user, anon):
    page = json.loads(json.dumps(SAMPLE["page"]))
    a, b = page["scheme"]["evals"][0], page["scheme"]["evals"][1]
    a.update(type="assignment", release="2099-01-05", releaseTime="09:00", files=[{"label": "Handout", "url": "https://example.edu/a.pdf"}])
    b.update(type="assignment", release="2020-01-05", releaseTime="09:00", files=[{"label": "Old", "url": "https://example.edu/b.pdf"}])
    for u in page["scheme"]["units"]:
        for x in [u, *(u.get("members") or [])]:
            if x.get("id") == a["id"]:
                x.update(release=a["release"], releaseTime=a["releaseTime"], files=a["files"])
    publish(user, page)
    book = {"evals": [{"id": a["id"], "name": "A", "files": [{"label": "Handout", "url": "https://example.edu/a.pdf"}]},
                      {"id": b["id"], "name": "B", "files": [{"label": "Old", "url": "https://example.edu/b.pdf"}]}]}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/grades.json": json.dumps(book).encode()}, "seed", r.head())
    for who in (anon, client):
        j = who.get("/api/hub/chandra/csc258/f26").get_json()
        if "evaluations" not in j["data"]:
            continue
        assert "example.edu/a.pdf" not in json.dumps(j)            # not released yet: no files anywhere
        assert j["data"]["evaluations"]["files"].get(b["id"])       # released: its files
        got = next(x for x in j["data"]["evaluations"]["evals"] if x["id"] == a["id"])
        assert got["release"] == "2099-01-05"                       # the page still says when


def test_an_activitys_files_wait_for_their_release(client, user, anon):
    """Show Files From: an activity's files and links aren't on the course page until then (it says when)."""
    publish(user)
    lec = {"format": "lectern-lectures/1", "weeks": [
        {"id": "a", "label": "Week 1", "start": "2026-09-07", "end": "2026-09-11", "cards": [
            {"id": "later", "kind": "lecture", "title": "Later", "release": "2099-01-11", "releaseTime": "08:00", "files": [{"label": "Slides", "url": "https://example.edu/later.pdf"}]},
            {"id": "past", "kind": "lecture", "title": "Past", "release": "2020-01-11", "files": [{"label": "Slides", "url": "https://example.edu/past.pdf"}]},
            {"id": "none", "kind": "lecture", "title": "Always", "files": [{"label": "Slides", "url": "https://example.edu/always.pdf"}]}]}]}
    r = store.Repo(user["id"], "priv"); r.commit({"csc258/f26/lectures.json": json.dumps(lec).encode()}, "seed", r.head())
    audit(user)   # (a visitor sees the Activities)
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    cards = {c["id"]: c for c in j["data"]["lectures"]["weeks"][0]["cards"]}
    assert "example.edu/later.pdf" not in json.dumps(j)                  # not yet: no files anywhere
    assert cards["later"]["files"] == [] and cards["later"]["release"] == "2099-01-11" and cards["later"]["releaseTime"] == "08:00"
    assert cards["past"]["files"] and cards["none"]["files"]               # released, or never held back


def test_the_calendars_changes_are_on_the_course_page(client, user, anon):
    """calendar.json (Lectern's offering calendar): a week's meeting cancelled or moved, and one-offs; a one-off
    for a section is only for its students."""
    publish(user)
    priv = store.Repo(user["id"], "priv")
    groups = {"format": "lectern-groups/1", "groups": [{"id": "l1", "name": "LEC0101", "kind": "lecture", "people": [], "items": [{"id": "a", "day": 2, "start": "10:00", "end": "11:00", "where": "BA 1170"}]}]}
    cal = {"format": "lectern-calendar/1",
           "changes": [{"id": "x", "ref": "g:l1:a", "date": "2026-11-03", "kind": "move", "to": {"date": "2026-11-05", "start": "13:00", "end": "14:00", "where": "MP 103"}},
                       {"id": "y", "ref": "g:l1:a", "date": "2026-11-10", "kind": "cancel"}, {"id": "z", "ref": "g:l1:a", "date": "not a date"}],
           "events": [{"id": "e", "kind": "other", "title": "Review", "date": "2026-11-06", "start": "17:00", "end": "18:00"},
                      {"id": "f", "kind": "lab", "title": "For TUT9", "date": "2026-11-06", "start": "9:00", "groups": ["t9"]}]}
    priv.commit({"csc258/f26/groups.json": json.dumps(groups).encode(), "csc258/f26/calendar.json": json.dumps(cal).encode()}, "seed", priv.head())
    j = client.get("/api/hub/chandra/csc258/f26").get_json()
    c = j["data"]["about"]["calendar"]
    assert [(x["id"], x["kind"]) for x in c["changes"]] == [("x", "move"), ("y", "cancel")]
    assert c["changes"][0]["to"] == {"date": "2026-11-05", "start": "13:00", "end": "14:00", "where": "MP 103", "room": ""}
    assert j["data"]["about"]["groups"][0]["items"][0]["id"] == "a"   # (a change names the meeting)
    assert [e["id"] for e in c["events"]] == ["e"]   # (seen as a student: a section's own one-off is for its students)
    v = anon.get("/api/hub/chandra/csc258/f26").get_json()
    if v["data"].get("about"):
        assert [e["id"] for e in v["data"]["about"]["calendar"]["events"]] == ["e"]   # a visitor: not a section's own


def test_a_lite_course_page_has_only_announcements_and_activities_for_everyone(client, user, anon):
    """Lite course page (about.json's "lite"): Announcements and Activities, for anyone, with no signing in: no
    Evaluations, About, marks, requests or discussion, no Sign in button, and the sign-in page and codes are gone."""
    publish(user)
    r = store.Repo(user["id"], "priv")
    r.commit({"csc258/f26/about.json": json.dumps({"format": "lectern-about/2", "title": "Computer Organization", "description": "Gates.", "lite": True}).encode()}, "seed", r.head())
    j = anon.get("/api/hub/chandra/csc258/f26").get_json()
    assert [(t["id"], t["visibility"], t["open"]) for t in j["tabs"]] == [("week", "public", True), ("announcements", "public", True), ("lectures", "public", True)]
    assert set(j["data"]) == {"week", "announcements", "lectures"} and "Gates." not in json.dumps(j["data"])
    assert j["lite"] is True and j["signInButton"] is False and j["discussion"] is False
    assert client.get("/api/hub/chandra/csc258/f26").get_json()["data"].keys() == j["data"].keys()
    assert anon.get("/api/hub/chandra/csc258/f26/accommodation?e=mt").status_code == 404
    assert anon.get("/c/chandra/csc258/f26/sign-in").status_code == 302
    assert anon.post("/api/hub/chandra/csc258/f26/code", json={"email": "maya@utoronto.ca"}, headers=H).status_code == 404
    assert anon.get("/api/hub/chandra/csc258/f26/discussion?t=act:x").status_code in (401, 403, 404)
