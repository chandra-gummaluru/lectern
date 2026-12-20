"""Calendar feeds: a person's Lectern calendar as a link their calendar app subscribes to (iCalendar, .ics).

A teaching-team member's link (Lectern → an offering → Calendar → Add to My Calendar) covers every offering
they're on; a student's (the course page → Course Calendar → Add to My Calendar, signed in) every course page
whose class list they're on. Calendar apps fetch the link on their own schedule (Google: every few hours to a
day), so a change made in Lectern reaches them at the next fetch. Each meeting, event and session keeps the
same UID in every version of the feed, so a change updates it there instead of adding another.

  meetings    each section's weekly times: one repeating event from the course's first day to its last. A week
              cancelled is left out (EXDATE); a week moved is left out and added on its new day, as its own event.
  office      when each person on the teaching team is available to chat (team.json), the same way
  events      calendar.json's one-off events
  evals       a test's, a lab's or another's sessions (its date, each section's date, each sitting), as long as the
              exam linked to it says (Duration on its cover) or an hour; an assignment's or project's due date, all day

What's in a link is its person's (opts): the kinds above, and, for the team, "mine" (the sections they run, their
own times; everything if they run none) or "all". A student's is what the course page shows them: their sections,
their section's or sitting's date for each evaluation, events for everyone or their sections.

The link is a random token, kept encrypted (so it can be shown again) and as its hash (to find it). Reset makes a
new one; the old one then finds nothing (404), and the calendar app stops updating that calendar.

  GET  /cal/<token>.ics                                    the feed (no sign-in: the link is the key)
  GET  /api/calendar-link                                  (Lectern) your link and what's in it, made on first ask
  POST /api/calendar-link {opts?, reset?}                  change what's in it, or make a new link
  GET  /api/hub/<handle>/<course>/<term>/calendar-link     (a student signed in to that course page) theirs
  POST /api/hub/<handle>/<course>/<term>/calendar-link
"""
import functools
import json
import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse

from flask import Blueprint, Response, g, jsonify, request

from . import db, security as sec
from .auth import Refusal, body, handles, ip, limiter, signed_in
from .store import Repo

calfeed_bp = Blueprint("calfeed", __name__)

KINDS = ("meetings", "office", "events", "evals")
PURPOSE = "calendar-link"
OLD_DAYS = 120          # an offering whose last day was longer ago than this isn't in a feed
DEFAULT_MINUTES = 60    # a meeting with no end, or a session whose exam doesn't say how long it is
_HM = re.compile(r"^(\d{1,2}):(\d{2})$")
_ISO = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_SLUG = re.compile(r"^[A-Za-z0-9][\w.-]{0,63}$")
WORD = {"lecture": "Lecture", "tutorial": "Tutorial", "lab": "Lab", "office": "Available to Chat", "other": "Event"}


# ── Links ─────────────────────────────────────────────────────────────
def _opts(raw, student=False):
    try:
        d = json.loads(raw) if isinstance(raw, str) else (raw or {})
    except ValueError:
        d = {}
    d = d if isinstance(d, dict) else {}
    kinds = [k for k in KINDS if k in (d.get("kinds") if isinstance(d.get("kinds"), list) else KINDS)]
    out = {"kinds": kinds}
    if not student:
        out["scope"] = "all" if d.get("scope") == "all" else "mine"
    return out


def _row(user_id=None, email=None, make=True):
    if user_id is not None:
        r = db.one("SELECT * FROM cal_links WHERE user_id = ?", (user_id,))
    else:
        r = db.one("SELECT * FROM cal_links WHERE email = ? AND user_id IS NULL", (email,))
    if r or not make:
        return r
    tok = sec.new_token()
    db.run("INSERT INTO cal_links (token_hash, token_enc, user_id, email, opts, created) VALUES (?, ?, ?, ?, ?, ?)",
           (sec.token_hash(tok), sec.encrypt(tok, PURPOSE), user_id, None if user_id is not None else email,
            json.dumps(_opts({}, student=user_id is None)), time.time()))
    return _row(user_id, email, make=False)


def _base():
    from .core import app_url
    return str(app_url() or "").rstrip("/")


def _show(r):
    """What the dialog shows: the link (https and webcal), Google's add-by-link page, what's in it, when last fetched."""
    tok = sec.decrypt(r["token_enc"], PURPOSE)
    url = f"{_base()}/cal/{tok}.ics"
    webcal = re.sub(r"^https?://", "webcal://", url)
    from urllib.parse import quote
    return {"url": url, "webcal": webcal, "google": f"https://calendar.google.com/calendar/r?cid={quote(webcal, safe='')}",
            "opts": _opts(r["opts"], student=r["user_id"] is None), "fetched": r["fetched"] or 0}


def _change(r, d):
    """{opts} saves what's in it; {reset: true} makes a new link (the old one stops working)."""
    if d.get("reset") is True:
        tok = sec.new_token()
        db.run("UPDATE cal_links SET token_hash = ?, token_enc = ?, created = ?, fetched = 0 WHERE id = ?",
               (sec.token_hash(tok), sec.encrypt(tok, PURPOSE), time.time(), r["id"]))
    if isinstance(d.get("opts"), dict):
        db.run("UPDATE cal_links SET opts = ? WHERE id = ?", (json.dumps(_opts(d["opts"], student=r["user_id"] is None)), r["id"]))
    return db.one("SELECT * FROM cal_links WHERE id = ?", (r["id"],))


def _limit(key, n=60, window=3600):
    if not limiter.ok(key, n, window):
        raise Refusal(429, "Too many changes to your calendar link. Try again in a while.")


@calfeed_bp.get("/api/calendar-link")
@signed_in
def my_link():
    return jsonify(_show(_row(user_id=g.user["id"])))


@calfeed_bp.post("/api/calendar-link")
@signed_in
def change_my_link():
    _limit(f"cal-link:u{g.user['id']}")
    return jsonify(_show(_change(_row(user_id=g.user["id"]), body())))


def _student(handle, course, term):
    from .hub import owner_of, lite
    from .students import student_of
    o = owner_of(handle)
    if not o or not (_SLUG.match(course or "") and _SLUG.match(term or "")):
        raise Refusal(404, "There's no course page here.")
    email = student_of(o["id"], f"{course}/{term}")
    if not email or lite(o["id"], course, term):
        raise Refusal(401, "Sign in to the course page first.")
    return email


@calfeed_bp.get("/api/hub/<handle>/<course>/<term>/calendar-link")
@handles
def student_link(handle, course, term):
    return jsonify(_show(_row(email=_student(handle, course, term))))


@calfeed_bp.post("/api/hub/<handle>/<course>/<term>/calendar-link")
@handles
def change_student_link(handle, course, term):
    email = _student(handle, course, term)
    _limit(f"cal-link:s{email}")
    return jsonify(_show(_change(_row(email=email), body())))


# ── The feed ─────────────────────────────────────────────────────────
@calfeed_bp.get("/cal/<token>.ics")
def feed(token):
    if not limiter.ok(f"cal-feed:{ip()}", 600, 3600):
        return Response("Too many requests.\n", 429, {"Retry-After": "600", "Content-Type": "text/plain"})
    r = db.one("SELECT * FROM cal_links WHERE token_hash = ?", (sec.token_hash(token),)) if 20 <= len(token) <= 100 else None
    if not r:
        return Response("There's no calendar at this link. Make a new one in Lectern.\n", 404, {"Content-Type": "text/plain"})
    if time.time() - (r["fetched"] or 0) > 300:
        db.run("UPDATE cal_links SET fetched = ? WHERE id = ?", (time.time(), r["id"]))
    if r["user_id"] is not None:
        u = db.one("SELECT id, name, disabled FROM users WHERE id = ?", (r["user_id"],))
        if not u or u["disabled"]:
            return Response("This calendar isn't available.\n", 404, {"Content-Type": "text/plain"})
        events, names = team_events(u["id"], _opts(r["opts"]))
    else:
        events, names = student_events(r["email"], _opts(r["opts"], student=True))
    name = "Lectern" + (f": {', '.join(names)}" if 0 < len(names) <= 3 else "")
    text = ics(events, name)
    return Response(text, 200, {"Content-Type": "text/calendar; charset=utf-8", "Cache-Control": "private, max-age=300",
                                "Content-Disposition": 'inline; filename="lectern.ics"', "X-Robots-Tag": "noindex"})


# ── What's in it ─────────────────────────────────────────────────────
def _json(owner_id, path):
    raw = Repo(owner_id, "priv").read(path)
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        d = None
    return d


def _list(x):
    return x if isinstance(x, list) else []


def _offerings_of_user(uid):
    """(owner id, offering, role) for every offering this person owns or is on the team of."""
    out = []
    root = Repo(uid, "priv").root
    try:
        for c in sorted(os.listdir(root)):
            if not _SLUG.match(c) or c[0] in "._" or not os.path.isdir(os.path.join(root, c)):
                continue
            for t in sorted(os.listdir(os.path.join(root, c))):
                if _SLUG.match(t) and t[0] not in "._" and os.path.isdir(os.path.join(root, c, t)) and \
                        any(os.path.isfile(os.path.join(root, c, t, f)) for f in ("grades.json", "groups.json", "calendar.json", "about.json", "lectures.json")):
                    out.append((uid, f"{c}/{t}", "owner"))
    except OSError:
        pass
    for m in db.all_("SELECT owner_id, offering, role FROM members WHERE user_id = ?", (uid,)):
        out.append((m["owner_id"], m["offering"], m["role"]))
    return out


def _course_dates(owner_id, course, term, cal):
    """The course's first and last day: calendar.json's, else its Activities' first and last week (as the course page)."""
    start, end = cal.get("start") or "", cal.get("end") or ""
    if not (start and end):
        lec = _json(owner_id, f"{course}/{term}/lectures.json") or {}
        W = [w for w in _list(lec.get("weeks") if isinstance(lec, dict) else None) if isinstance(w, dict) and not w.get("isBreak") and _ISO.match(str(w.get("start") or ""))]
        if W:
            start = start or min(w["start"] for w in W)
            end = end or max((w.get("end") if _ISO.match(str(w.get("end") or "")) else w["start"]) for w in W)
    return start, end


class Offering:
    """One offering's calendar data, read once."""
    def __init__(self, owner_id, offering):
        from .hub import calendar_of, groups_of, team_of
        from .students import course_name
        self.owner, self.off = owner_id, offering
        self.course, self.term = offering.split("/")
        self.code = self.course.upper()
        self.name = course_name(owner_id, self.course, self.term)
        self.cal = calendar_of(owner_id, self.course, self.term)
        self.start, self.end = _course_dates(owner_id, self.course, self.term, self.cal)
        self.groups = groups_of(owner_id, self.course, self.term) or []
        self.team = team_of(owner_id, self.course, self.term)
        raw_g = _json(owner_id, f"{offering}/groups.json")
        self.raw_groups = _list(raw_g.get("groups")) if isinstance(raw_g, dict) else []
        book = _json(owner_id, f"{offering}/grades.json")
        self.book = book if isinstance(book, dict) else {}
        o = db.one("SELECT handle FROM users WHERE id = ?", (owner_id,))
        self.page = f"{_base()}/c/{o['handle']}/{self.course}/{self.term}" if o else ""

    def last_day(self):
        days = [self.end] + [e.get("date") for e in self.cal.get("events") or []] + \
               [x.get("date") for e in _list(self.book.get("evals")) if isinstance(e, dict) for x in [e, *_list(e.get("dates")), *_list(e.get("sittings"))] if isinstance(x, dict)]
        days = [d for d in days if d and _ISO.match(str(d))]
        return max(days) if days else ""

    def recent(self):
        last = self.last_day()
        return not last or last >= (date.today() - timedelta(days=OLD_DAYS)).isoformat()

    def uid(self, *parts):
        host = urlparse(_base()).hostname or "lectern"
        return "-".join(["lectern", str(self.owner), self.course, self.term, *[re.sub(r"[^\w.-]", "_", str(p)) for p in parts]]) + f"@{host}"


def _mins(hm):
    m = _HM.match(str(hm or ""))
    return int(m.group(1)) * 60 + int(m.group(2)) if m and int(m.group(1)) < 24 and int(m.group(2)) < 60 else None


def _where(x):
    w, r = str(x.get("where") or ""), str(x.get("room") or "")
    return ", ".join(v for v in (w, r if r and r not in w else "") if v)


def _weekly(O, pick_group, pick_person, kinds):
    """The weekly meetings: sections' times (meetings) and the team's times to chat (office)."""
    out = []
    if "meetings" in kinds:
        for g in O.groups:
            if not pick_group(g):
                continue
            who = ", ".join(g.get("who") or [])
            for x in g.get("items") or []:
                out.append({"ref": f"g:{g['id']}:{x['id']}", "title": f"{O.code} {WORD.get(g.get('kind'), 'Section')} · {g.get('name') or 'Section'}",
                            "day": x.get("day"), "start": x.get("start"), "end": x.get("end"), "where": _where(x), "who": who, "uid": ("g", g["id"], x["id"])})
    if "office" in kinds:
        for p in O.team:
            if not pick_person(p):
                continue
            for x in p.get("times") or []:
                if x.get("kind") != "office":
                    continue
                out.append({"ref": f"p:{p['pid']}:{x['id']}", "title": f"{O.code} {WORD['office']} · {p.get('name') or ''}".rstrip(" ·"),
                            "day": x.get("day"), "start": x.get("start"), "end": x.get("end"), "where": _where(x) or (p.get("office") or ""), "who": "", "uid": ("p", p["pid"], x["id"])})
    return out


def _series(O, b):
    """A weekly meeting as events: the repeating one, and each week moved, on its new day."""
    if not (O.start and O.end) or _mins(b["start"]) is None or not (isinstance(b["day"], int) and 1 <= b["day"] <= 7):
        return []
    s0 = date.fromisoformat(O.start)
    first = s0 + timedelta(days=(b["day"] - 1 - s0.weekday()) % 7)
    if first.isoformat() > O.end:
        return []
    changes = [c for c in O.cal.get("changes") or [] if c.get("ref") == b["ref"]]
    skip = sorted({c["date"] for c in changes if c.get("date")})
    desc = "\n".join(v for v in (b["who"] and f"With {b['who']}", O.page) if v)
    ev = {"uid": O.uid(*b["uid"]), "title": b["title"], "date": first.isoformat(), "start": b["start"], "end": b["end"], "where": b["where"],
          "desc": desc, "url": O.page, "until": O.end, "exdates": skip}
    out = [ev]
    for c in changes:   # moved: on its new day and time, as its own event
        to = c.get("to") or {}
        if c.get("kind") == "move" and _ISO.match(str(to.get("date") or "")):
            out.append({"uid": O.uid(*b["uid"], "moved", c["date"]), "title": b["title"] + " (moved)", "date": to["date"],
                        "start": to.get("start") or b["start"], "end": to.get("end") or (b["end"] if not to.get("start") else ""),
                        "where": _where(to) or b["where"], "desc": "\n".join(v for v in (f"Moved from {_nice(c['date'])}.", desc) if v), "url": O.page})
    return out


def _nice(d):
    try:
        x = date.fromisoformat(d)
    except ValueError:
        return d
    return f"{x.strftime('%A, %B')} {x.day}"


def _ampm(hm):
    m = _mins(hm)
    if m is None:
        return ""
    h, mm = divmod(m, 60)
    return f"{(h % 12) or 12}:{mm:02d} {'am' if h < 12 else 'pm'}"


def _one_offs(O, ok):
    out = []
    for e in O.cal.get("events") or []:
        if not ok(e):
            continue
        out.append({"uid": O.uid("e", e.get("id") or e.get("date")), "title": f"{O.code} {e.get('title') or WORD.get(e.get('kind'), 'Event')}",
                    "date": e["date"], "start": e.get("start") or "", "end": e.get("end") or "", "where": _where(e), "url": O.page, "desc": O.page,
                    **({} if _mins(e.get("start")) is not None else {"allday": True})})
    return out


def _duration(O, eid, cache={}):
    """How long a session is: the linked exam's Duration ("90 minutes", "2 hours", "1h 50m"), or an hour."""
    from .scanning import _linked_exam
    key = (O.owner, O.off, eid)
    if key in cache and cache[key][0] > time.time() - 300:
        return cache[key][1]
    mins = DEFAULT_MINUTES
    try:
        folder = _linked_exam(O.owner, O.off, eid)
        if folder:
            st = (_json(O.owner, f"{O.off}/{folder}/exam.json") or {}).get("settings") or {}
            mins = minutes(str(st.get("duration") or "")) or DEFAULT_MINUTES
    except Exception:
        pass
    cache[key] = (time.time(), mins)
    return mins


def minutes(text):
    """ "90 minutes" → 90, "2 hours" → 120, "1h 50m" → 110, "1.5 hours" → 90; None if it doesn't say."""
    t = text.lower()
    h = re.search(r"(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours)\b", t)
    m = re.search(r"(\d+)\s*(?:m|min|mins|minute|minutes)\b", t)
    total = (float(h.group(1)) * 60 if h else 0) + (int(m.group(1)) if m else 0)
    return int(round(total)) if 0 < total <= 24 * 60 else None


def _eval_name(e):
    return str(e.get("name") or e.get("label") or "Evaluation").strip()


def _evals(O, rows_for):
    """The evaluations' sessions and due dates. rows_for(e) → [(row, label)]: which of its dates this person gets
    (row: the evaluation itself, one of its dates for some sections, or a sitting)."""
    out = []
    gname = {g["id"]: g.get("name") or "" for g in O.groups}
    for e in _list(O.book.get("evals")):
        if not isinstance(e, dict) or not _SLUG.match(str(e.get("id") or "")):
            continue
        due = e.get("type") in ("assignment", "project")
        for row, label in rows_for(e, gname):
            d = str(row.get("date") or "")
            if not _ISO.match(d):
                continue
            tm, name = str(row.get("time") or ""), _eval_name(e)
            rid = row.get("id") if row is not e else "e"
            base = {"uid": O.uid("v", e["id"], rid), "url": O.page, "where": _where(row) or _where(e)}
            if due:
                out.append({**base, "title": f"{O.code} {name} due" + (f" {_ampm(tm)}" if _mins(tm) is not None else "") + (f" · {label}" if label else ""),
                            "date": d, "allday": True, "desc": "\n".join(v for v in (f"Due {_nice(d)}" + (f", {_ampm(tm)}" if _mins(tm) is not None else "") + ".", O.page) if v)})
            elif _mins(tm) is not None:
                end = _mins(tm) + _duration(O, e["id"])
                out.append({**base, "title": f"{O.code} {name}" + (f" · {label}" if label else ""), "date": d, "start": tm,
                            "end": f"{min(end, 23 * 60 + 59) // 60:02d}:{min(end, 23 * 60 + 59) % 60:02d}", "desc": O.page})
            else:
                out.append({**base, "title": f"{O.code} {name}" + (f" · {label}" if label else ""), "date": d, "allday": True, "desc": O.page})
    return out


def _sections_label(row, gname):
    return ", ".join(n for n in (gname.get(str(i)) for i in _list(row.get("groups"))) if n)


def team_events(uid, opts):
    kinds, scope = set(opts["kinds"]), opts.get("scope", "mine")
    events, names = [], []
    seen = set()
    for owner, off, role in _offerings_of_user(uid):
        if (owner, off) in seen:
            continue
        seen.add((owner, off))
        try:
            O = Offering(owner, off)
        except Exception:
            continue
        if not O.recent():
            continue
        names.append(O.code)
        from .teams import runs_section
        mine_ids = {str(g.get("id")) for g in O.raw_groups if isinstance(g, dict) and runs_section(g, uid)}
        just_mine = scope == "mine" and bool(mine_ids)
        pick_group = (lambda g: str(g["id"]) in mine_ids) if just_mine else (lambda g: True)
        pick_person = (lambda p: str(p.get("pid")) == str(uid)) if scope == "mine" else (lambda p: True)
        for b in _weekly(O, pick_group, pick_person, kinds):
            events += _series(O, b)
        if "events" in kinds:
            events += _one_offs(O, (lambda e: not e.get("groups") or bool(set(map(str, e["groups"])) & mine_ids)) if just_mine else (lambda e: True))
        if "evals" in kinds:
            def rows_for(e, gname, just_mine=just_mine, mine_ids=mine_ids):
                rows = [(e, "")]
                for d in _list(e.get("dates")):
                    if isinstance(d, dict) and (not just_mine or set(map(str, _list(d.get("groups")))) & mine_ids):
                        rows.append((d, _sections_label(d, gname)))
                if not just_mine:
                    for s in _list(e.get("sittings")):
                        if isinstance(s, dict) and e.get("type") not in ("assignment", "project"):
                            rows.append((s, "Accommodations"))
                if len(rows) > 1 and rows[0][0] is e:   # with dates for some sections, the evaluation's own date is everyone else's
                    rows[0] = (e, "Everyone else" if any(r[1] and r[1] != "Accommodations" for r in rows[1:]) else "")
                return rows
            events += _evals(O, rows_for)
    return events, names


def student_events(email, opts):
    from .hub import lite
    from .students import roster
    from .accommodations import FILE as REQ_FILE
    kinds = set(opts["kinds"])
    events, names = [], []
    for r in db.all_("SELECT DISTINCT owner_id, offering FROM course_students WHERE email = ?", (email,)):
        owner, off = r["owner_id"], r["offering"]
        try:
            course, term = off.split("/")
            me = roster(owner, off).get(email)
            if not me or lite(owner, course, term):
                continue
            O = Offering(owner, off)
        except Exception:
            continue
        if not O.recent():
            continue
        names.append(O.code)
        mine = set(me.get("groups") or [])
        known = {str(g["id"]) for g in O.groups}
        has = bool(mine & known)
        pick_group = (lambda g: str(g["id"]) in mine) if has else (lambda g: True)
        for b in _weekly(O, pick_group, lambda p: True, kinds):
            events += _series(O, b)
        if "events" in kinds:
            events += _one_offs(O, lambda e: not e.get("groups") or bool(set(map(str, e["groups"])) & mine))
        if "evals" in kinds:
            reqs = _json(owner, f"{off}/{REQ_FILE}") or {}
            sat = {}   # evaluation → the sitting their approved request put them in
            for q in _list(reqs.get("requests") if isinstance(reqs, dict) else None):
                if isinstance(q, dict) and q.get("kind") == "sitting" and q.get("status") == "approved" and str(q.get("student")) == str(me.get("num")):
                    sat[q.get("eval")] = q.get("sitting")

            def rows_for(e, gname, mine=mine, sat=sat):
                if e.get("id") in sat:
                    s = next((s for s in _list(e.get("sittings")) if isinstance(s, dict) and s.get("id") == sat[e["id"]]), None)
                    if s:
                        return [(s, "")]
                for d in _list(e.get("dates")):
                    if isinstance(d, dict) and set(map(str, _list(d.get("groups")))) & mine and d.get("date"):
                        return [(d, "")]
                return [(e, "")]
            events += _evals(O, rows_for)
    return events, names


# ── iCalendar ────────────────────────────────────────────────────────
def _zone():
    try:
        from zoneinfo import ZoneInfo
        name = os.environ.get("LECTERN_TIMEZONE") or "America/Toronto"
        return name, ZoneInfo(name)
    except Exception:
        return "UTC", timezone.utc


def _esc(s):
    return str(s or "").replace("\\", "\\\\").replace(";", "\\;").replace(",", "\\,").replace("\r\n", "\\n").replace("\n", "\\n").replace("\r", "")


def _fold(line):
    """Lines of at most 75 octets, continued with a space (RFC 5545), never splitting a character."""
    out, cur = [], b""
    for ch in line:
        b = ch.encode("utf-8")
        if len(cur) + len(b) > (75 if not out else 74):
            out.append(cur.decode("utf-8"))
            cur = b""
        cur += b
    out.append(cur.decode("utf-8"))
    return "\r\n ".join(out)


def _vtimezone(name, tz, years):
    """The zone's rules for those years, as each change of offset (no RRULE: whatever the zone does)."""
    if name == "UTC":
        return []
    lo, hi = min(years) - 1, max(years) + 1
    t = datetime(lo, 1, 1, tzinfo=timezone.utc)
    stop = datetime(hi + 1, 1, 1, tzinfo=timezone.utc)
    off = lambda x: x.astimezone(tz).utcoffset()
    fmt = lambda td: ("+" if td >= timedelta(0) else "-") + f"{abs(int(td.total_seconds())) // 3600:02d}{abs(int(td.total_seconds())) % 3600 // 60:02d}"
    cur = off(t)
    first = t.astimezone(tz)
    lines = ["BEGIN:VTIMEZONE", f"TZID:{name}",
             "BEGIN:DAYLIGHT" if first.dst() else "BEGIN:STANDARD", f"DTSTART:{(t + cur).strftime('%Y%m%dT%H%M%S')}",
             f"TZOFFSETFROM:{fmt(cur)}", f"TZOFFSETTO:{fmt(cur)}", f"TZNAME:{first.tzname()}", "END:DAYLIGHT" if first.dst() else "END:STANDARD"]
    step = timedelta(minutes=15)
    while t < stop:
        nxt = t + timedelta(days=1)
        if off(nxt) != cur:   # a change within this day: find it to the quarter hour
            x = t
            while off(x + step) == cur:
                x += step
            x += step
            new = off(x)
            loc = x.astimezone(tz)
            kind = "DAYLIGHT" if loc.dst() else "STANDARD"
            lines += [f"BEGIN:{kind}", f"DTSTART:{(x + cur).strftime('%Y%m%dT%H%M%S')}", f"TZOFFSETFROM:{fmt(cur)}",
                      f"TZOFFSETTO:{fmt(new)}", f"TZNAME:{loc.tzname()}", f"END:{kind}"]
            cur = new
        t = nxt
    return lines + ["END:VTIMEZONE"]


def _hhmm(hm):
    m = _mins(hm)
    return f"{m // 60:02d}{m % 60:02d}00"


def _end(e):
    s, en = _mins(e.get("start")), _mins(e.get("end"))
    if en is None or en <= s:
        en = min(s + DEFAULT_MINUTES, 23 * 60 + 59)
    return f"{en // 60:02d}{en % 60:02d}00"


def ics(events, name="Lectern"):
    zname, tz = _zone()
    now = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    years = {int(e["date"][:4]) for e in events if _ISO.match(str(e.get("date") or ""))} or {date.today().year}
    L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Lectern//Calendar feed//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
         f"X-WR-CALNAME:{_esc(name)}", f"X-WR-TIMEZONE:{zname}", "REFRESH-INTERVAL;VALUE=DURATION:PT1H", "X-PUBLISHED-TTL:PT1H"]
    if any(not e.get("allday") for e in events):
        L += _vtimezone(zname, tz, years)
    tzp = f";TZID={zname}" if zname != "UTC" else ""
    for e in events:
        d = e["date"].replace("-", "")
        L += ["BEGIN:VEVENT", f"UID:{e['uid']}", f"DTSTAMP:{now}", f"SUMMARY:{_esc(e['title'])}"]
        if e.get("allday"):
            nxt = (date.fromisoformat(e["date"]) + timedelta(days=1)).strftime("%Y%m%d")
            L += [f"DTSTART;VALUE=DATE:{d}", f"DTEND;VALUE=DATE:{nxt}", "TRANSP:TRANSPARENT"]
        else:
            z = "Z" if zname == "UTC" else ""
            L += [f"DTSTART{tzp}:{d}T{_hhmm(e['start'])}{z}", f"DTEND{tzp}:{d}T{_end(e)}{z}"]
        if e.get("until"):   # weekly, to the course's last day (UNTIL in UTC, as RFC 5545 asks with a TZID)
            last = datetime.combine(date.fromisoformat(e["until"]), datetime.max.time().replace(microsecond=0), tzinfo=tz)
            L.append(f"RRULE:FREQ=WEEKLY;UNTIL={last.astimezone(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}")
            if e.get("exdates"):
                z = "Z" if zname == "UTC" else ""
                L.append(f"EXDATE{tzp}:" + ",".join(f"{x.replace('-', '')}T{_hhmm(e['start'])}{z}" for x in e["exdates"]))
        if e.get("where"):
            L.append(f"LOCATION:{_esc(e['where'])}")
        if e.get("desc"):
            L.append(f"DESCRIPTION:{_esc(e['desc'])}")
        if e.get("url"):
            L.append(f"URL:{e['url']}")
        L.append("END:VEVENT")
    L.append("END:VCALENDAR")
    return "\r\n".join(_fold(x) for x in L) + "\r\n"
