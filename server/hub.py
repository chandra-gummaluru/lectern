"""The course hub: an offering's course page, served by Lectern itself, in tabs.

The Course Page Builder saves the page as data, course.json, in an offering's public area (older pages
are an info.html, which the builder opens and saves as course.json). The hub is built from course.json,
and the builder shows it the same way (static/js/hub-view.js draws both):

  GET /c/<handle>/<course>/<term>/        the hub (a Lectern page, so it can know who's signed in)
  GET /api/hub/<handle>/<course>/<term>   what this viewer may see of it, tab by tab

/p/<handle>/<course>/<term>/ (and …/info.html) send people here once course.json exists, and
course.json itself is never served from /p/: everything in it reaches people through the API
below, which leaves out the tabs a viewer may not see.

Tabs: every part of the course page is for signed-in people; someone who isn't sees its title and a Sign in
button. With Allow auditing (about.json's "audit"), they also see the Activities, and nothing else.
A lite page (about.json's "lite") has only Announcements and Activities, for everyone: no signing in at all.
(course.json's older "tabs" setting is ignored.) "Signed in" means someone with
a part in this offering: its owner and teaching team (Lectern accounts), and students on its class list
signed in to this course page (students.py: email and a one-time code).

Staff can add ?as=public to see the hub as a signed-out visitor does.
"""
import json
import os
import re
import time
from datetime import date, datetime, timedelta

from flask import Blueprint, abort, jsonify, redirect, render_template, request

from . import db
from .auth import current, Refusal, handles, pages_base
from .core import app_url
from .store import Repo
from .teams import role_of

hub_bp = Blueprint("hub", __name__)

PAGE_DATA = "course.json"
SLUG = re.compile(r"^[\w.-]{1,64}$")

# id, title. Overview and This week first: This week is where the hub opens.
TABS = [
    ("week", "This week"),
    ("announcements", "Announcements"),
    ("lectures", "Activities"),   # the weeks and their lectures, tutorials, labs and the rest (the id stays: addresses keep working)
    ("evaluations", "Evaluations"),
    ("about", "About"),
    ("accommodations", "My requests"),
]
ALWAYS_SIGNED_IN = {"accommodations"}
DEFAULT_VIS = {t: "signed-in" for t, _ in TABS}
STAFF = {"owner", "coordinator", "instructor", "ta", "staff"}


# ── Reading an offering's page data ───────────────────────────────────
def owner_of(handle):
    u = db.one("SELECT id, handle, name, disabled FROM users WHERE handle = ?", (str(handle or "").lower(),))
    return None if not u or u["disabled"] else u


def page_data(owner_id, course, term):
    """course.json's page, or None (not there, or not something the builder wrote)."""
    if not (SLUG.match(course or "") and SLUG.match(term or "")):
        return None
    raw = Repo(owner_id, "pub").read(f"{course}/{term}/{PAGE_DATA}")
    if raw is None:
        return None
    try:
        d = json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        return None
    page = d.get("page") if isinstance(d, dict) else None
    return page if isinstance(page, dict) and isinstance(page.get("sections"), list) else None


def gradebook_files(owner_id, course, term):
    """{evaluation id: [files]}: the files and links each evaluation has in the gradebook (Evaluations → its page).
    They're public (they go on the course page); nothing else of the gradebook is read."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/grades.json")
    try:
        book = json.loads(raw.decode("utf-8")) if raw else {}
    except (ValueError, UnicodeDecodeError):
        return {}
    out = {}
    for e in _list(book.get("evals") if isinstance(book, dict) else None):
        if isinstance(e, dict) and isinstance(e.get("id"), str) and _files(e.get("files")):
            out[e["id"]] = _files(e.get("files"))
    return out


def _num(x):
    try:
        return float(x)
    except (TypeError, ValueError):
        return 0.0


def shows_sofar(owner_id, offering, book=None):
    """Whether My Marks shows each student their grade so far (the gradebook's Settings; off unless turned on)."""
    if book is None:
        try:
            book = json.loads((Repo(owner_id, "priv").read(f"{offering}/grades.json") or b"{}").decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            return False
    return isinstance(book, dict) and isinstance(book.get("policies"), dict) and isinstance(book["policies"].get("show"), dict) and book["policies"]["show"].get("sofar") is True


def gradebook_policies(owner_id, course, term):
    """{evaluation id: {missed, total}}: what happens if each is missed (as the gradebook's editor shows it:
    counts as zero, or makeups and weight moved to others, each with its share) and its points, read from the
    gradebook itself, so the course page is right even before the course page is saved again. Public."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/grades.json")
    try:
        book = json.loads(raw.decode("utf-8")) if raw else {}
    except (ValueError, UnicodeDecodeError):
        return {}
    evals = [e for e in _list(book.get("evals") if isinstance(book, dict) else None) if isinstance(e, dict) and isinstance(e.get("id"), str)]
    by = {e["id"]: e for e in evals}
    r2 = lambda x: round(x * 100) / 100
    out = {}
    for e in evals:
        m, w = e.get("missed") if isinstance(e.get("missed"), dict) else {}, _num(e.get("weight"))
        info = {"total": _num(e.get("total"))} if _num(e.get("total")) > 0 else {}
        if m.get("mode") != "reweight":
            info["missed"] = {"mode": "zero"}
        else:
            mk = [x for x in _list(m.get("makeups")) if isinstance(x, dict) and x.get("id") in by]
            ids = {x["id"] for x in mk}
            to = [x for x in _list(m.get("to")) if isinstance(x, dict) and _num(x.get("share")) > 0 and x.get("id") in by
                  and not by[x["id"]].get("makeupFor") and x["id"] not in ids]
            T = sum(_num(x.get("share")) for x in mk + to)
            k = 100 / T if T > 100 else 1
            pc = lambda x: r2(w * _num(x.get("share")) * k / 100)
            info["missed"] = {"mode": "reweight", "zero": r2(w * max(0.0, 100 - T * k) / 100), "parts":
                              [{"id": x["id"], "name": _s(by[x["id"]].get("name"), 200), "kind": "makeup", "pct": pc(x)} for x in mk]
                              + [{"id": x["id"], "name": _s(by[x["id"]].get("name"), 200), "kind": "shift", "pct": pc(x), "was": _num(by[x["id"]].get("weight"))} for x in to]}
        # Where it's written (a test, a lab or another): everyone's, and each section date's, with the map.
        def where(x):
            w = _s(x.get("where"), 300).strip()
            return {"where": w, **_map(x)} if w else {}
        info.update(where(e))
        ds = [d for d in _list(e.get("dates")) if isinstance(d, dict) and _list(d.get("groups")) and d.get("date")]
        if ds:
            info["dates"] = [{"groups": [str(g) for g in _list(d.get("groups"))], "date": _s(d.get("date"), 10), "time": _s(d.get("time"), 5),
                              **({"release": _s(d.get("release"), 10), "releaseTime": _s(d.get("releaseTime"), 5)} if d.get("release") else {}), **where(d)} for d in ds]
        out[e["id"]] = info
    return out


def announcements_of(owner_id, course, term):
    """The Announcements part's (announcements.js): <course>/<term>/announcements.json's items, or None."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/announcements.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        return None
    return d["items"] if isinstance(d, dict) and isinstance(d.get("items"), list) else None


def about_of(owner_id, course, term):
    """The offering's title and description (Lectern → the offering: the title is asked for when it's made,
    and the description is under its code): <course>/<term>/about.json, or None."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/about.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        return None
    return d if isinstance(d, dict) else None


def lectures_of(owner_id, course, term):
    """The Lectures part's weeks (lectures.js): <course>/<term>/lectures.json in the private files, or None."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/lectures.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        return None
    return d if isinstance(d, dict) and isinstance(d.get("weeks"), list) else None


def sign_in_shown(page, lite=False):
    """The course page has a Sign in button only when something on it is for enrolled students (a part set to
    enrolled, like My Requests): with everything public or hidden (a lite page), there's nothing to sign in for."""
    return any(v == "signed-in" for v in visibility(page or {}, lite=lite).values())


def discussions_off(owner_id, course, term):
    """Discussion is off for the whole course page when it has no Sign in button (sign_in_shown): without a
    way to sign in, no one in the course could take part."""
    page = page_data(owner_id, course, term)
    return lite(owner_id, course, term) or (bool(page) and not sign_in_shown(page))


def closed_discussions(owner_id, course, term):
    """The evaluations, activities and announcements whose discussion is off (Lectern: Allow Discussion
    unticked: "discussion": false), as discussion targets: {"eval:<id>", "act:<id>", "ann:<id>"}."""
    out = set()
    try:
        raw = Repo(owner_id, "priv").read(f"{course}/{term}/grades.json")
        book = json.loads(raw.decode("utf-8")) if raw else {}
    except (ValueError, UnicodeDecodeError):
        book = {}
    for e in _list(book.get("evals") if isinstance(book, dict) else None):
        if isinstance(e, dict) and e.get("discussion") is False and isinstance(e.get("id"), str):
            out.add(f"eval:{e['id']}")
    for w in _list((lectures_of(owner_id, course, term) or {}).get("weeks")):
        for c in _list(w.get("cards") if isinstance(w, dict) else None):
            if isinstance(c, dict) and c.get("discussion") is False and c.get("id"):
                out.add(f"act:{c['id']}")
    for a in _list(announcements_of(owner_id, course, term)):
        if isinstance(a, dict) and a.get("discussion") is False and a.get("id"):
            out.add(f"ann:{a['id']}")
    return out


TEAM_KINDS = {"lecture", "tutorial", "lab", "office", "other"}


def team_of(owner_id, course, term):
    """The teaching team as the course page shows it: each person (owner, instructors, TAs) with what
    their page in Lectern says (team.json: email, office, sections and times). Removed members aren't
    here; nor is anyone whose page says not to show them. Only the owner's account email is shown when their page
    gives none (it's their course page); everyone else's email is shown only if they enter one on their page."""
    off = f"{course}/{term}"
    raw = Repo(owner_id, "priv").read(f"{off}/team.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else {}
    except (ValueError, UnicodeDecodeError):
        d = {}
    info = d.get("people") if isinstance(d, dict) and isinstance(d.get("people"), dict) else {}
    # The activity groups (groups.js): who runs each lecture, tutorial and lab. With them, a person's times are
    # what they run (by group) and their own office hours; without them (older offerings), team.json's times.
    graw = Repo(owner_id, "priv").read(f"{off}/groups.json")
    try:
        gd = json.loads(graw.decode("utf-8")) if graw else None
    except (ValueError, UnicodeDecodeError):
        gd = None
    groups = [g for g in _list(gd.get("groups"))] if isinstance(gd, dict) else None
    o = db.one("SELECT id, name, email FROM users WHERE id = ?", (owner_id,))
    rows = [(o, "owner")] + [(r, r["role"]) for r in db.all_(
        "SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.owner_id = ? AND m.offering = ? ORDER BY m.role, u.name",
        (owner_id, off))]
    out = []
    for u, role in rows:
        me = info.get(str(u["id"])) if isinstance(info.get(str(u["id"])), dict) else {}
        if me.get("show") is False:
            continue
        times = []
        mine = [x for x in _list(me.get("times")) if isinstance(x, dict) and (groups is None or x.get("kind") == "office")]
        runs = []
        if groups is not None:
            from .teams import runs_section
            for g in groups:
                if not runs_section(g, u["id"]):
                    continue
                runs.append(_s(g.get("id"), 40))
                for x in _list(g.get("items")):
                    if isinstance(x, dict):
                        mine.append({**x, "kind": _kind_of(g, x), "section": g.get("name"), "sid": _s(g.get("id"), 40)})
        for x in mine:
            if not isinstance(x, dict):
                continue
            day = x.get("day")
            day = int(day) if isinstance(day, (int, str)) and str(day).isdigit() and 1 <= int(day) <= 7 else 0
            times.append({"id": _s(x.get("id"), 40), "kind": x.get("kind") if x.get("kind") in TEAM_KINDS else "other", "section": _s(x.get("section"), 60), "day": day,
                          "start": _s(x.get("start"), 5), "end": _s(x.get("end"), 5), "where": _s(x.get("where"), 200), **_map(x),
                          **({"sid": x["sid"]} if x.get("sid") else {})})
        out.append({"pid": str(u["id"]), "name": _s(u["name"], 200), "role": role if role in ("coordinator", "ta", "staff") else "instructor", "email": _s(me.get("email"), 200) or (_s(u["email"], 200) if role == "owner" else ""),
                    "office": _s(me.get("office"), 200), "times": times, "sections": runs, "lead": role in ("owner", "coordinator")})
    return out


SECTION_KINDS = ("lecture", "tutorial", "lab")


def section_kind(g):
    """A section's type: its own, or (an older file) from its name (LEC…, TUT…, PRA… or LAB…) or its times."""
    k = g.get("kind") if isinstance(g, dict) else None
    if k in SECTION_KINDS:
        return k
    n = _s(g.get("name"), 100).strip().upper() if isinstance(g, dict) else ""
    for pre, kind in (("LEC", "lecture"), ("TUT", "tutorial"), ("PRA", "lab"), ("LAB", "lab")):
        if n.startswith(pre):
            return kind
    ks = [x.get("kind") for x in _list(g.get("items")) if isinstance(x, dict)] if isinstance(g, dict) else []
    k = max(set(ks), key=ks.count) if ks else None
    return k if k in SECTION_KINDS else "lecture"


def _map(x):
    """A meeting's place on the map (picked in Lectern: static/js/place.js), as an OpenStreetMap link."""
    p = x.get("place") if isinstance(x, dict) else None
    try:
        lat, lon = float(p["lat"]), float(p["lon"])
    except (TypeError, ValueError, KeyError):
        return {}
    if not (-90 <= lat <= 90 and -180 <= lon <= 180):
        return {}
    return {"map": f"https://www.openstreetmap.org/?mlat={lat:.6f}&mlon={lon:.6f}#map=18/{lat:.6f}/{lon:.6f}",
            "address": _s(p.get("address"), 300)}


def _kind_of(g, x):
    """A meeting time's kind, for the team's times: its section's."""
    k = section_kind(g)
    return k


def calendar_of(owner_id, course, term):
    """The offering's calendar changes (calendar.json, written in Lectern: static/js/calendar.js): a week's
    meeting cancelled or moved, and one-off events. {changes: [...], events: [...]}."""
    raw = Repo(owner_id, "priv").read(f"{course}/{term}/calendar.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else {}
    except (ValueError, UnicodeDecodeError):
        d = {}
    iso = lambda v: _s(v, 10) if re.match(r"^\d{4}-\d{2}-\d{2}$", str(v or "")) else ""
    hm = lambda v: _s(v, 5) if re.match(r"^\d{1,2}:\d{2}$", str(v or "")) else ""
    to = lambda t: {"date": iso(t.get("date")), "start": hm(t.get("start")), "end": hm(t.get("end")), "where": _s(t.get("where"), 200), "room": _s(t.get("room"), 100)} if isinstance(t, dict) else None
    ch = [{"id": _s(x.get("id"), 40), "ref": _s(x.get("ref"), 100), "date": iso(x.get("date")), "kind": "move" if x.get("kind") == "move" else "cancel",
           **({"to": to(x.get("to"))} if x.get("kind") == "move" and to(x.get("to")) else {})}
          for x in _list(d.get("changes") if isinstance(d, dict) else None) if isinstance(x, dict) and iso(x.get("date"))]
    ev = [{"id": _s(x.get("id"), 40), "kind": x.get("kind") if x.get("kind") in ("lecture", "tutorial", "lab", "office", "other") else "other",
           "title": _s(x.get("title"), 200), "date": iso(x.get("date")), "start": hm(x.get("start")), "end": hm(x.get("end")),
           "where": _s(x.get("where"), 200), "room": _s(x.get("room"), 100), "groups": _groups(x)}
          for x in _list(d.get("events") if isinstance(d, dict) else None) if isinstance(x, dict) and iso(x.get("date"))]
    out = {"changes": ch, "events": ev}
    for k in ("start", "end"):   # the course's first and last day: nothing on the calendar before or after
        if isinstance(d, dict) and iso(d.get(k)):
            out[k] = iso(d.get(k))
    return out


def groups_of(owner_id, course, term):
    """The sections (groups.json) as the course page shows them: each section (LEC0101…) with its type, its
    weekly meeting times and who runs it (by name). None for an offering without them (its team's times say)."""
    off = f"{course}/{term}"
    raw = Repo(owner_id, "priv").read(f"{off}/groups.json")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        d = None
    if not isinstance(d, dict):
        return None
    names = {}
    o = db.one("SELECT id, name, email FROM users WHERE id = ?", (owner_id,))
    for u in [o] + db.all_("SELECT u.id, u.name, u.email FROM members m JOIN users u ON u.id = m.user_id WHERE m.owner_id = ? AND m.offering = ?", (owner_id, off)):
        if u:
            names[str(u["id"])] = _s(u["name"], 200) or _s(u["email"], 200)
    out = []
    for g in _list(d.get("groups")):
        if not isinstance(g, dict):
            continue
        from .teams import runs_section
        items = []
        for x in _list(g.get("items")):
            if not isinstance(x, dict):
                continue
            day = x.get("day")
            day = int(day) if isinstance(day, (int, str)) and str(day).isdigit() and 1 <= int(day) <= 7 else 0
            items.append({"id": _s(x.get("id"), 40), "kind": _kind_of(g, x), "day": day, "start": _s(x.get("start"), 5),
                          "end": _s(x.get("end"), 5), "where": _s(x.get("where"), 200), "room": _s(x.get("room"), 100), **_map(x)})
        who = [names[p] for p in names if runs_section(g, p)]
        out.append({"id": _s(g.get("id"), 40), "name": _s(g.get("name"), 100), "kind": section_kind(g), "items": items,
                    "who": who})
    return out


def term_name(term):
    """f26 → Fall 2026 (as Lectern names terms)."""
    m = re.match(r"^([wsf])(\d\d)$", term or "", re.I)
    return f"{dict(w='Winter', s='Summer', f='Fall')[m.group(1).lower()]} 20{m.group(2)}" if m else term


def institution():
    return os.environ.get("LECTERN_INSTITUTION", "University of Toronto")


PARTS = ("about.json", "lectures.json", "announcements.json", "grades.json", "team.json")


def page_or_blank(owner_id, course, term):
    """course.json's page; or, for an offering made in Lectern's parts that has none, an empty page (every tab
    public), so its course page is there from the start. None: no such offering."""
    page = page_data(owner_id, course, term)
    if page is not None:
        return page
    if not (SLUG.match(course or "") and SLUG.match(term or "")):
        return None
    priv = Repo(owner_id, "priv")
    return {"sections": []} if any(priv.stat(f"{course}/{term}/{f}") is not None for f in PARTS) else None


def has_hub(owner_id, course, term):
    return Repo(owner_id, "pub").stat(f"{course}/{term}/{PAGE_DATA}") is not None


def auditing(owner_id, course, term):
    """Allow auditing (Lectern → the offering → Students; about.json's "audit"): people who aren't signed in see its
    Activities (and nothing else). Off: the whole course page is for people in the course."""
    return (about_of(owner_id, course, term) or {}).get("audit") is True


def lite(owner_id, course, term):
    """A lite course page (Lectern → the offering → Course Page; about.json's "lite"): only Announcements and
    Activities, for an instructor who posts their own news and materials in a course run elsewhere. It's for
    everyone, with no signing in: no Evaluations, About (team, calendar, rules), marks, requests or discussion."""
    return (about_of(owner_id, course, term) or {}).get("lite") is True


LITE_OFF = ("evaluations", "about", "accommodations")


def visibility(page, audit=False, lite=False):
    """Who sees each part: people in the course (signed in), every part; anyone else, nothing, or with
    auditing allowed, the Activities. A lite page has only Announcements and Activities, for everyone (the rest "off")."""
    vis = dict(DEFAULT_VIS)
    if audit:
        vis["lectures"] = "public"
    if lite:
        vis = {t: "off" if t in LITE_OFF else "public" for t in vis}
    return vis


# ── What goes in each tab ─────────────────────────────────────────────
def _s(x, n=20000):
    return x[:n] if isinstance(x, str) else ""


def _list(x):
    return x if isinstance(x, list) else []


def _files(fs):
    return [{"label": _s(f.get("label"), 200), "url": _s(f.get("url"), 2000)}
            for f in _list(fs) if isinstance(f, dict) and _s(f.get("url")).strip()]


_MON = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
_RANGE = re.compile(r"([a-z]{3})[a-z]*\.?\s*(\d{1,2})(?:\s*[-\u2013\u2014]\s*(?:([a-z]{3})[a-z]*\.?\s*)?(\d{1,2}))?", re.I)
_ISO = re.compile(r"^\d{4}-\d\d-\d\d$")


def week_range(w, year):
    """A week's first and last day (ISO): its dates, or (older pages) read from text like "Sept 8 – 12"."""
    start, end = _s(w.get("start"), 10), _s(w.get("end"), 10)
    if _ISO.match(start):
        return start, end if _ISO.match(end) and end >= start else start
    m = _RANGE.search(_s(w.get("dates"), 100))
    if not m or not year or m.group(1).lower() not in _MON:
        return "", ""
    sm = _MON[m.group(1).lower()]
    em = _MON.get((m.group(3) or "").lower(), sm)
    try:
        a = date(year, sm, int(m.group(2)))
        b = date(year + (1 if em < sm else 0), em, int(m.group(4) or m.group(2)))
    except ValueError:
        return "", ""
    return a.isoformat(), b.isoformat()


def _groups(x):
    """An activity's or announcement's activity groups (only their students see it; none: everyone).
    Older ones had one, "group"."""
    gs = x.get("groups") if isinstance(x.get("groups"), list) else ([x.get("group")] if x.get("group") else [])
    return [_s(g, 40) for g in gs[:50] if isinstance(g, (str, int)) and str(g)]


def _week(w):
    cards = [{"kind": _s(c.get("kind"), 20), "label": _s(c.get("label"), 200), "title": _s(c.get("title"), 500), "description": _s(c.get("description"), 4000),
              "date": _s(c.get("date"), 60), "dates": [_s(d, 60) for d in _list(c.get("dates"))[:20] if isinstance(d, str) and d.strip()], "hours": c.get("hours") if isinstance(c.get("hours"), int) else 1,
              "files": _files(c.get("files")), "id": _s(c.get("id"), 40), "groups": _groups(c),
              # Its files show from this date and time (the course's time zone); none: as soon as they're added.
              "release": _s(c.get("release"), 10), "releaseTime": _s(c.get("releaseTime"), 5)}
             for c in _list(w.get("cards")) if isinstance(c, dict)]
    if w.get("isBreak"):
        return {"isBreak": True, "label": _s(w.get("text"), 200) or _s(w.get("label"), 200), "cards": [], "deadlines": []}
    return {"label": _s(w.get("label"), 200), "dates": _s(w.get("dates"), 100), "start": _s(w.get("start"), 10),
            "end": _s(w.get("end"), 10), "topic": _s(w.get("topic"), 1000), "isBreak": False,
            "deadlines": [_s(d, 200) for d in _list(w.get("deadlines")) if _s(d).strip()],
            "noClass": len(_list(w.get("off"))), "cards": cards}


_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "June", "July", "Aug", "Sept", "Oct", "Nov", "Dec"]
_STAMP = re.compile(r"([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})")


def range_text(start, end):
    """"Sept 8 – 12", "Sept 28 – Oct 2" (as the builder writes a week's dates)."""
    try:
        a = date.fromisoformat(start)
        b = date.fromisoformat(end) if end else a
    except ValueError:
        return ""
    A = f"{_MONTHS[a.month - 1]} {a.day}"
    if a == b:
        return A
    return f"{A} – {b.day}" if a.month == b.month else f"{A} – {_MONTHS[b.month - 1]} {b.day}"


def _stamp_day(t):
    """"Oct 18, 2026, 15:42" → the ISO day, or ""."""
    m = _STAMP.search(t or "")
    if not m or m.group(1).lower() not in _MON:
        return ""
    try:
        return date(int(m.group(3)), _MON[m.group(1).lower()], int(m.group(2))).isoformat()
    except ValueError:
        return ""


def _zone():
    """The course's time zone: announcements' and evaluations' dates and times are local times there."""
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(os.environ.get("LECTERN_TIMEZONE") or "America/Toronto")
    except Exception:
        return None   # no time zone data: the server's own clock


def moment(day, hhmm=""):
    """"2026-11-27", "09:00" (the course's time zone; no time: the start of the day) → seconds since 1970, or None."""
    try:
        d = date.fromisoformat(_s(day, 10))
        h, m = (int(x) for x in _s(hhmm, 5).split(":")) if re.match(r"^\d{1,2}:\d{2}$", _s(hhmm, 5)) else (0, 0)
        return datetime(d.year, d.month, d.day, min(h, 23), min(m, 59), tzinfo=_zone()).timestamp()
    except (ValueError, TypeError):
        return None


def stamp_moment(t):
    """An announcement's date, "Oct 24, 2026, 13:48" → seconds since 1970, or None (no date)."""
    m = _STAMP.search(t or "")
    day = _stamp_day(t)
    if not m or not day:
        return None
    hm = re.search(r"(\d{1,2}):(\d{2})", t[m.end():])
    return moment(day, f"{hm.group(1)}:{hm.group(2)}" if hm else "")


def posts_later(a, now=None):
    """Whether an announcement is scheduled: dated later than now (until then, only the teaching team sees it)."""
    at = stamp_moment(_s((a or {}).get("date"), 60)) if isinstance(a, dict) else None
    return at is not None and at > (time.time() if now is None else now)


def _week_of(day, weeks):
    """The week a day is in: Monday of a week's first day to the day before the next week starts."""
    dated = [w for w in weeks if not w["isBreak"] and w.get("start")]
    found = None
    for j, w in enumerate(dated):
        mon = date.fromisoformat(w["start"]) - timedelta(days=date.fromisoformat(w["start"]).weekday())
        if mon.isoformat() <= day:
            found = w
    return found


def buckets(page, year=None, book_files=None, lectures=None, team=None, announcements=None, about=None):
    """Everything the page says, sorted into its tabs (all of them: the caller leaves out what a viewer can't see).
    lectures: the Lectures part's weeks (lectures.json), when there is one; else the course page's own."""
    secs = [s for s in _list(page.get("sections")) if isinstance(s, dict) and not s.get("hidden")]
    scheme = page.get("scheme") if isinstance(page.get("scheme"), dict) else {}
    weeks, anns, own = [], [], []
    for s in secs:
        if s.get("type") == "schedule":
            own += [w for w in _list(s.get("weeks")) if isinstance(w, dict)]
    for w in (_list(lectures.get("weeks")) if isinstance(lectures, dict) else own):
        if not isinstance(w, dict):
            continue
        wk = _week(w)
        if not wk["isBreak"]:
            wk["start"], wk["end"] = week_range(w, year)
            wk["dates"] = wk["dates"] or range_text(wk["start"], wk["end"])
        wk["i"] = len(weeks)
        weeks.append(wk)
    # Announcements: the Announcements part's (announcements.json), else the course page's own; each in the
    # week its date is in (else, for the course page's, the week it was written in).
    written = [({"label": ""}, a) for a in _list(announcements)] if isinstance(announcements, list) else [(w, a) for w in own for a in _list(w.get("announcements"))]
    for w, a in written:
        if isinstance(a, dict) and (_s(a.get("title")).strip() or _s(a.get("body")).strip()):
            day = _stamp_day(_s(a.get("date"), 60))
            wk = _week_of(day, weeks) if day else None
            if not wk:
                wk = next((x for x in weeks if not x["isBreak"] and x["label"] == _s(w.get("label"), 200)), None)
            on = _s(a.get("on"), 60)
            act = next((c for x in weeks for c in x["cards"] if on.startswith("act:") and c["id"] and c["id"] == on[4:]), None)
            import hashlib
            aid = _s(a.get("id"), 80) or "h-" + hashlib.sha1(f'{_s(a.get("title"))}|{_s(a.get("date"))}'.encode()).hexdigest()[:12]
            anns.append({"id": aid, "title": _s(a.get("title"), 500), "body": _s(a.get("body")), "date": _s(a.get("date"), 60), "on": on,
                         # about an activity: for whoever the activity is for
                         "groups": act["groups"] if act else ([] if on.startswith("act:") else _groups(a)),
                         "at": a.get("at") if isinstance(a.get("at"), (int, float)) else 0,
                         "week": wk["label"] if wk else _s(w.get("label"), 200), "wi": wk["i"] if wk else -1})
    # The gradebook's course rules (its Settings choose which the course page shows).
    rules = [{"title": _s(x.get("title"), 200), "text": _s(x.get("text"), 2000)} for x in _list(scheme.get("policies")) if isinstance(x, dict) and x.get("show")]
    ef = page.get("evalFiles") if isinstance(page.get("evalFiles"), dict) else {}
    desc = about.get("description") if isinstance(about, dict) and isinstance(about.get("description"), str) else page.get("description")
    about_b = {"description": _s(desc), "team": team or [], "sections": [], "policies": [], "rules": rules}
    return {
        "about": about_b,
        "lectures": {"weeks": weeks},
        "announcements": {"items": anns},
        "evaluations": {
            "units": _list(scheme.get("units")),
            "evals": _list(scheme.get("evals")),
            # The gradebook's files first (where they're added now), then any the course page itself had.
            "files": _merge_files(book_files or {}, {k: _files(v) for k, v in ef.items() if isinstance(k, str)}),
        },
        # This week: the term's calendar (each week's name and dates). The browser fills each week in
        # from the tabs above that this viewer can see.
        "week": {"weeks": [{k: wk.get(k, "") for k in ("i", "label", "dates", "start", "end", "isBreak")} for wk in weeks]},
        "accommodations": {},
    }


def _merge_files(a, b):
    out = {k: list(v) for k, v in a.items()}
    for k, v in b.items():
        have = {f["url"] for f in out.get(k, [])}
        out[k] = out.get(k, []) + [f for f in v if f["url"] not in have]
    return {k: v for k, v in out.items() if v}


def year_of(page, term):
    m = re.search(r"\b(20\d\d)\b", _s(page.get("term")))
    if m:
        return int(m.group(1))
    m = re.match(r"^[wsf](\d\d)$", term or "", re.I)
    return 2000 + int(m.group(1)) if m else None


# ── Pages and API ─────────────────────────────────────────────────────
def _offering_or_404(handle, course, term):
    o = owner_of(handle)
    if not o:
        return None, None
    page = page_or_blank(o["id"], course, term)
    return (o, page) if page is not None else (o, None)


# The course page's stylesheet, for showing its parts inside Lectern (its discussions): each of its rules made to
# apply only inside .hb (a selector that doesn't start with .hb gets ".hb " in front), so none of it touches
# Lectern's own page. At-rules with rules inside (@media) are done the same way; @keyframes are kept as they are.
_SCOPED = {}


def _scope_sel(sel):
    """A selector of hub.css, kept to inside .hb: as it is if it's already .hb's; else after :where(.hb), which adds
    nothing to its specificity, so its rules win and lose against each other just as on the course page."""
    sel = sel.strip()
    if not sel or re.match(r"\.hb(?![\w-])", sel) or re.search(r"(^|\s)\.hb(?![\w-])", sel):
        return sel                                   # already .hb's (".hb .x", ":root:not(…) .hb")
    if re.match(r"(html|body|:root)\b", sel):       # the page itself: .hb, here
        rest = re.sub(r"^(html|body|:root)(\.[\w-]+|\[[^\]]*\]|:not\([^)]*\))*\s*", "", sel)
        return f":where(.hb) {rest}".strip() if rest else ":where(.hb)"
    return f":where(.hb) {sel}"


def _split_sels(head):
    parts, depth, cur = [], 0, ""
    for ch in head:
        depth += {"(": 1, ")": -1}.get(ch, 0)
        if ch == "," and depth == 0:
            parts.append(cur); cur = ""
        else:
            cur += ch
    return parts + [cur]


def _scope_css(css):
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
    out, i, n = [], 0, len(css)
    while i < n:
        j = css.find("{", i)
        if j < 0:
            break
        head = css[i:j].strip()
        depth, k = 1, j + 1
        while k < n and depth:
            depth += {"{": 1, "}": -1}.get(css[k], 0)
            k += 1
        inner = css[j + 1:k - 1]
        if head.startswith("@keyframes") or head.startswith("@font-face"):
            out.append(f"{head}{{{inner}}}")
        elif head.startswith("@"):
            out.append(f"{head}{{{_scope_css(inner)}}}")
        else:
            out.append(",".join(_scope_sel(x) for x in _split_sels(head)) + f"{{{inner}}}")
        i = k
    return "\n".join(out)


def _first_name(owner_id, offering, student, u, role):
    """Who to greet: a signed-in student's first name (the class list's), a team member's own first name."""
    if student:
        from .students import roster
        return _s((roster(owner_id, offering).get(student) or {}).get("first"), 60)
    if role in STAFF and u:
        n = str(u["name"] or "").strip()
        return _s(n.split(",")[-1].strip().split(" ")[0] if "," in n else n.split(" ")[0], 60)
    return ""


@hub_bp.get("/css/hub-in-lectern.css")
def hub_css_scoped():
    import os
    from flask import Response
    path = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static", "css", "hub.css")
    m = os.path.getmtime(path)
    if _SCOPED.get("m") != m:
        _SCOPED.update(m=m, css=_scope_css(open(path, encoding="utf-8").read()))
    return Response(_SCOPED["css"], mimetype="text/css", headers={"Cache-Control": "no-cache"})


@hub_bp.get("/c/<handle>/<course>/<term>/")
def hub_page(handle, course, term):
    o, page = _offering_or_404(handle, course, term)
    if not page:
        abort(404)
    a = about_of(o["id"], course, term) or {}
    name = _s(a.get("title"), 300) or _s(page.get("title"), 300)
    return render_template("hub.html", title=f"{course.upper()}: {name}" if name else f"{course.upper()} {term}",
                           api=f"/api/hub/{o['handle']}/{course}/{term}")


@hub_bp.get("/c/<handle>/<course>/<term>")
def hub_slash(handle, course, term):
    return redirect(f"/c/{handle}/{course}/{term}/", code=301)


@hub_bp.get("/api/hub/<handle>/<course>/<term>")
@handles
def hub_api(handle, course, term):
    o, page = _offering_or_404(handle, course, term)
    if not page:
        raise Refusal(404, "There's no course page here.")
    offering = f"{course}/{term}"
    u, _ = current()
    role = role_of(u["id"], o["id"], offering) if u else None
    student = None
    if not role:   # a student signed in to this course page (students.py)
        from .students import student_of
        student = student_of(o["id"], offering)
        role = "student" if student else None
    # The teaching team only looks at the course page (they take part from Lectern): as a visitor (?as=public), or as
    # a typical signed-in student (?as=student, the default for them): no one's marks or requests, no section's own.
    as_ = request.args.get("as")
    preview = (("public" if as_ == "public" else "student") if role in STAFF else False)
    signed = bool(role) and preview != "public"
    audit, is_lite = auditing(o["id"], course, term), lite(o["id"], course, term)
    if is_lite and role == "student":   # a lite page has no signing in: a student is a visitor like anyone else
        role, student = None, None
    vis = visibility(page, audit, is_lite)
    year = year_of(page, term)
    about = about_of(o["id"], course, term)
    all_b = buckets(page, year, gradebook_files(o["id"], course, term), lectures_of(o["id"], course, term), team_of(o["id"], course, term),
                    announcements_of(o["id"], course, term), about)
    all_b["about"]["groups"] = groups_of(o["id"], course, term)
    all_b["about"]["calendar"] = cal = calendar_of(o["id"], course, term)
    dated = [w for w in all_b["lectures"]["weeks"] if not w.get("isBreak") and w.get("start")]
    if dated:   # not set: the Activities' first and last week
        cal.setdefault("start", min(w["start"] for w in dated))
        cal.setdefault("end", max(w.get("end") or w["start"] for w in dated))
    # Each evaluation's policy if it's missed, and its points: the gradebook's own, now.
    pol = gradebook_policies(o["id"], course, term)
    for unit in _list((all_b.get("evaluations") or {}).get("units")):   # (not u: that's who's looking)
        if isinstance(unit, dict) and unit.get("kind") != "group" and unit.get("id") in pol:
            unit.update(pol[unit["id"]])
        for mm in _list(unit.get("members") if isinstance(unit, dict) else None):
            if isinstance(mm, dict) and mm.get("id") in pol and "total" in pol[mm["id"]]:
                mm["total"] = pol[mm["id"]]["total"]
    # Done in teams (studentteams.py): the set's name and sizes, on the evaluation or group it's for, and on a group's members.
    from .studentteams import public_sets
    tsets = public_sets(o["id"], offering)
    for unit in _list((all_b.get("evaluations") or {}).get("units")):
        if isinstance(unit, dict) and unit.get("id") in tsets:
            unit["teams"] = tsets[unit["id"]]
        for mm in _list(unit.get("members") if isinstance(unit, dict) else None):
            if isinstance(mm, dict):
                t = tsets.get(mm.get("id")) or (tsets.get(unit.get("id")) if unit.get("kind") == "group" else None)
                if t:
                    mm["teams"] = t
    # An evaluation's dates for some sections: with those sections' names (the course page says which).
    gname = {str(x.get("id")): x.get("name") or "" for x in all_b["about"]["groups"] or [] if isinstance(x, dict)}
    gkind = {str(x.get("id")): x.get("kind") or "" for x in all_b["about"]["groups"] or [] if isinstance(x, dict)}
    def _named(e):
        for d in _list(e.get("dates") if isinstance(e, dict) else None):
            if isinstance(d, dict):
                d["names"] = [gname[str(i)] for i in _list(d.get("groups")) if gname.get(str(i))]
                d["kinds"] = [gkind.get(str(i), "") for i in _list(d.get("groups")) if gname.get(str(i))]
    for unit in _list((all_b.get("evaluations") or {}).get("units")):
        _named(unit)
        for m in _list(unit.get("members") if isinstance(unit, dict) else None):
            _named(m)
    # An activity or announcement for one activity group is only for its students (and the teaching team).
    if not (role in STAFF and not preview):
        mine = set()
        if student:
            from .students import roster
            mine = set((roster(o["id"], offering).get(student) or {}).get("groups") or [])
        ok = lambda x: not x.get("groups") or bool(set(x["groups"]) & mine)
        # A student in sections sees every section on About (its calendar), theirs marked "mine"; and the office
        # hours of the people who run theirs (for their sections, or for everyone), too.
        sections = all_b["about"].get("groups")
        if student and mine and sections:
            all_b["about"]["groups"] = [{**g, **({"mine": True} if g.get("id") in mine else {})} for g in sections]
            team = []
            for p in all_b["about"].get("team") or []:
                theirs = bool(set(p.get("sections") or []) & mine)
                team.append({**p, **({"mine": True} if theirs else {}),
                             "times": [{**x, **({"mine": True} if (x.get("sid") in mine) or (not x.get("sid") and theirs) else {})} for x in p.get("times") or []]})
            all_b["about"]["team"] = team
        for w in all_b["lectures"]["weeks"]:
            w["cards"] = [c for c in w["cards"] if ok(c)]
        cal = all_b["about"].get("calendar")
        if cal:   # a one-off for some sections: only for their students
            cal["events"] = [e for e in cal.get("events") or [] if ok(e)]
        # A scheduled announcement (dated later than now) isn't on the course page until then.
        now = time.time()
        all_b["announcements"]["items"] = [a for a in all_b["announcements"]["items"] if ok(a) and not posts_later(a, now)]
        # An activity's files and links only from its release (Files and Links → Show Files From): until then
        # the course page says when they'll be there.
        for w in all_b["lectures"]["weeks"]:
            for c in w["cards"]:
                if c.get("release") and (moment(c["release"], c.get("releaseTime")) or 0) > now:
                    c["files"] = []
        # An evaluation with its own dates for some sections: a student's is their section's (else its own).
        def own_date(e):
            if not isinstance(e, dict) or not student:   # a visitor sees every section's date
                return
            for d in _list(e.get("dates")):
                if isinstance(d, dict) and set(map(str, _list(d.get("groups")))) & mine and d.get("date"):
                    e["date"], e["time"] = _s(d.get("date"), 10), _s(d.get("time"), 5)
                    for k in ("where", "map", "address"):
                        if d.get(k):
                            e[k] = _s(d.get(k), 500)
                        else:
                            e.pop(k, None)
                    if d.get("release"):
                        e["release"], e["releaseTime"] = _s(d.get("release"), 10), _s(d.get("releaseTime"), 5)
                    break
            e.pop("dates", None)
        ev = all_b.get("evaluations") or {}
        for unit in _list(ev.get("units")):
            own_date(unit)
            for m in _list(unit.get("members") if isinstance(unit, dict) else None):
                own_date(m)
        for e in _list(ev.get("evals")):
            own_date(e)
        # An assignment's files and links only once it's released (its release date and time: a student's
        # section's, if it has its own; a visitor's, once every section's is past).
        def held(e):
            if not isinstance(e, dict):
                return False
            whens = [(e.get("release"), e.get("releaseTime"))] + [(d.get("release"), d.get("releaseTime")) for d in _list(e.get("dates")) if isinstance(d, dict)]
            return any(r and (moment(r, rt) or 0) > now for r, rt in whens)
        every = [x for u in _list(ev.get("units")) for x in [u, *_list(u.get("members") if isinstance(u, dict) else None)]] + _list(ev.get("evals"))
        withheld = {e.get("id") for e in every if held(e)}
        for e in every:
            if isinstance(e, dict) and e.get("id") in withheld:
                e.pop("files", None)
        if isinstance(ev.get("files"), dict):
            ev["files"] = {k: v for k, v in ev["files"].items() if k not in withheld}
    # A signed-in student's own marks (the gradebook's), for each evaluation's page: points, or what happened.
    marks, sofar = {}, None
    if student and "evaluations" in all_b and not is_lite:   # (a lite page: no marks)
        from .students import roster
        num = (roster(o["id"], offering).get(student) or {}).get("num")
        try:
            book = json.loads((Repo(o["id"], "priv").read(f"{offering}/grades.json") or b"{}").decode("utf-8"))
        except (ValueError, UnicodeDecodeError):
            book = {}
        mine_m = ((book.get("marks") or {}) if isinstance(book, dict) else {}).get(str(num)) if num else None
        # Only the evaluations whose marks are out (the gradebook's "released"; until then, only the team sees them).
        out = {e.get("id") for e in _list(book.get("evals") if isinstance(book, dict) else None) if isinstance(e, dict) and e.get("released") is True}
        booklets = {e.get("id") for e in _list(book.get("evals") if isinstance(book, dict) else None) if isinstance(e, dict) and e.get("released") is True and e.get("booklets") is True}
        for eid, m in (mine_m.items() if isinstance(mine_m, dict) else []):
            if not isinstance(m, dict) or eid not in out:
                continue
            st = m.get("status") or ("missed" if m.get("missed") else "")
            if st in ("missed", "aiv", "excused", "deferred"):
                marks[str(eid)[:64]] = {"status": st}
            elif isinstance(m.get("pts"), (int, float)):
                # With "Students can get their marked booklet": a button for it (scanning.py's my_booklet decides).
                marks[str(eid)[:64]] = {"pts": m["pts"], **({"booklet": True} if eid in booklets else {})}
        # Their grade so far (My Marks), when the gradebook's Settings show it: worked out as the gradebook
        # does, from the released marks only (an unreleased one is not marked yet).
        if num and shows_sofar(o["id"], offering, book):
            from .grading import student_result
            ov = book.get("overrides") if isinstance(book.get("overrides"), dict) else {}
            seen = {"evals": book.get("evals"), "groups": book.get("groups"), "overrides": {str(num): ov.get(str(num)) or {}},
                    "marks": {str(num): {k: v for k, v in (mine_m.items() if isinstance(mine_m, dict) else []) if k in out}}}
            r = student_result(seen, str(num))
            sofar = {"current": r["current"], "done": r["done"], "earned": r["earned"], "pending": r["pending"], "final": r["final"] is not None,
                     "rows": {str(k)[:64]: {"w": x["w"], "status": x["status"], "note": x["note"]} for k, x in r["rows"].items()}}
    head = about or {}
    tabs, data = [], {}
    for tid, title in TABS:
        if vis[tid] == "off":   # not used by this course: not on its course page at all
            continue
        open_ = vis[tid] == "public" or signed
        tabs.append({"id": tid, "title": title, "visibility": vis[tid], "open": open_})
        if open_:
            data[tid] = all_b[tid]
    return jsonify(
        # The code, term and school are the offering's (its folder, and this Lectern's institution); the title is the one it was given.
        course={"title": _s(head.get("title"), 300) or _s(page.get("title"), 300), "code": course.upper(),
                "term": term_name(term), "school": institution(),
                "offering": offering, "year": year},
        viewer={"signedIn": signed, "role": None if preview == "public" else "student" if preview else role, "name": student or "",
                # the greeting's name: a student's first name (the class list's); the teaching team's own
                "first": _first_name(o["id"], offering, student, u, role),
                "staff": role in STAFF, "preview": preview, "staffRole": role if role in STAFF else None,
                **({"marks": marks} if student else {}),
                **({"sofar": sofar} if student and sofar else {}),
                # whether My Marks shows each student their grade so far (the gradebook's Settings)
                **({"showsSofar": shows_sofar(o["id"], offering)} if role in STAFF else {}),
                # a student: the announcements they've seen (the others are New for them)
                **({"seen": [r["ann_id"] for r in db.all_("SELECT ann_id FROM announcements_seen WHERE owner_id = ? AND offering = ? AND email = ?", (o["id"], offering, student))]} if student else {})},
        tabs=tabs, data=data,
        audit=audit, lite=is_lite,
        # Where discussion is off (no Discussion on its page).
        closed=sorted(closed_discussions(o["id"], course, term)),
        lectern=app_url(), signIn=f"/c/{o['handle']}/{offering}/sign-in",
        # The header's Sign in button: there when something on the page is for enrolled students (sign_in_shown).
        signInButton=sign_in_shown(page, is_lite),
        # No Sign in button, no discussions: none on the course page at all.
        discussion=sign_in_shown(page, is_lite),
        pages=f"{pages_base()}{o['handle']}/{offering}/",
    )
