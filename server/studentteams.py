"""Student teams: an offering's students in teams, for an evaluation or for every evaluation in a gradebook group.

(Not the teaching team, teams.py; and not the gradebook's groups, which group evaluations: "Quizzes, best 4 of 5".)

A team set is one way of putting the class in teams, e.g. "A1 partners" or "Project teams". It's for one
evaluation ("e:<id>") or one gradebook group ("g:<id>": then it's for each evaluation in the group, so a lab
group's partners are the same for every lab). An evaluation has at most one team set.

How the teams are made (mode):
  staff     the teaching team makes them: by hand, or Place Students Without a Team (random, sized, by section)
  students  students make them on the course page (Create a Team gives a code; teammates join with it), until
            the set's lock date and time; then only the teaching team changes them (and places whoever has none)

Sizes (min_size, max_size): a student can't join a full team; Place Students fills teams to between the two.
Same section (section = lecture | tutorial | lab): teammates are all in the same section of that type.

Marks stay each student's own (grades.json's marks[num][eval]). The Gradebook's By Team view writes a team's
mark to each of its members, as { pts, team: "<team id>" }; a member's mark changed by hand loses the tag.
So nothing that reads marks changes, and a student who moves keeps the marks they had.

Kept in the database (db.py's team_sets, student_teams, student_team_members), not the offering's files:
students write to it, several at once, and a team's last place must go to one of them only.

Who may do what: the coordinators (and the owner) change everything; the rest of the teaching team sees the
teams (a TA enters team marks in the Gradebook). A student sees their own team (teammates' names, not
their emails) and, while the set lets them, creates, joins, renames and leaves one.

The teaching team (signed in to Lectern):
  GET  /api/student-teams/<owner>/<course>/<term>                       every set and its teams
  POST /api/student-teams/<owner>/<course>/<term>/sets                  { name, applies, mode, min, max, section, lockDate, lockTime }  a new set
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>             (the same)  change it
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/delete
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/teams       { name? }   a new, empty team
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/teams/<t>   { name }    rename it
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/teams/<t>/delete        its students have no team
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/move        { num, team: <id> | 0 (none) | "new" }
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/fill        place every enrolled student without a team
  POST /api/student-teams/<owner>/<course>/<term>/sets/<id>/clear       every team gone
  GET  /api/student-teams/<owner>/<course>/<term>/export                { file, name, notes }: every evaluation's
                                                                         teams as one "lectern-teams" file, for BlockLab
                                                                         (docs/lectern-teams.md)

A student (signed in to the course page, students.py):
  GET  /api/hub/<handle>/<course>/<term>/teams?e=<evaluation or group id>   its set, and their team
  POST /api/hub/<handle>/<course>/<term>/teams/create   { set, name? }
  POST /api/hub/<handle>/<course>/<term>/teams/join     { set, code }
  POST /api/hub/<handle>/<course>/<term>/teams/rename   { set, name }
  POST /api/hub/<handle>/<course>/<term>/teams/leave    { set }
"""
import json
import random
import re
import secrets
import time
from datetime import datetime

from flask import Blueprint, g, jsonify, request

from . import db
from .auth import Refusal, body, handles, limiter, log, signed_in, text

steams_bp = Blueprint("studentteams", __name__)

MODES = ("staff", "students")
SECTION_KINDS = ("lecture", "tutorial", "lab")
MAX_NAME = 60
MAX_TEAM_NAME = 40
MAX_SIZE = 50
MAX_SETS = 50
CODE_ABC = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0/O, 1/I/L: read aloud or copied by hand
CODE_LEN = 6
LIMITS = {"change": (40, 600), "miss": (10, 600)}   # a student's team changes, and wrong codes, per 10 minutes
_ID = re.compile(r"^[\w.-]{1,64}$")
_DATE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_TIME = re.compile(r"^\d{1,2}:\d{2}$")


# ── The offering: its gradebook and sections ─────────────────────────
def _read_json(owner_id, off, name):
    from .store import Repo
    raw = Repo(owner_id, "priv").read(f"{off}/{name}")
    try:
        d = json.loads(raw.decode("utf-8")) if raw else None
    except (ValueError, UnicodeDecodeError):
        d = None
    return d if isinstance(d, dict) else {}


def _list(x):
    return x if isinstance(x, list) else []


class Book:
    """What team sets need of the gradebook (read fresh): its evaluations, groups and enrolled students."""
    def __init__(self, owner_id, off):
        b = _read_json(owner_id, off, "grades.json")
        self.evals = {str(e.get("id")): e for e in _list(b.get("evals")) if isinstance(e, dict) and e.get("id")}
        self.groups = {str(x.get("id")): x for x in _list(b.get("groups")) if isinstance(x, dict) and x.get("id")}
        self.course = b.get("course") if isinstance(b.get("course"), dict) else {}
        fields = b.get("fields") if isinstance(b.get("fields"), dict) else {}
        # The UTORid: a field of the class list (its id "utorid", or headed UTORid), if it has one.
        uid = ["utorid"] + [str(x.get("id")) for x in _list(fields.get("custom")) if isinstance(x, dict) and x.get("id") and re.search(r"utorid", str(x.get("label") or ""), re.I)]
        self.students = {}   # num → {first, last, groups, email, utorid}, enrolled only
        for s in _list(b.get("students")):
            if isinstance(s, dict) and s.get("num") not in (None, "") and not s.get("dropped"):
                f = s.get("f") if isinstance(s.get("f"), dict) else {}
                self.students[str(s["num"])] = {"first": str(s.get("first") or ""), "last": str(s.get("last") or ""),
                                                "groups": [str(x) for x in _list(s.get("groups"))],
                                                "email": str(f.get("email") or s.get("email") or "").strip().lower(),
                                                "utorid": next((str(f.get(k) or "").strip() for k in uid if str(f.get(k) or "").strip()), str(s.get("utorid") or "").strip())}
        kinds = {}
        from .hub import section_kind
        for x in _list(_read_json(owner_id, off, "groups.json").get("groups")):
            if isinstance(x, dict) and x.get("id"):
                kinds[str(x["id"])] = section_kind(x)
        self.section_kind = kinds

    def covered(self, applies):
        """The evaluations a set is for: one, or a group's members."""
        k, _, i = str(applies or "").partition(":")
        if k == "e":
            return {i} if i in self.evals else set()
        if k == "g" and i in self.groups:
            return {str(m) for m in _list(self.groups[i].get("members"))}
        return set()

    def label(self, applies):
        k, _, i = str(applies or "").partition(":")
        if k == "e" and i in self.evals:
            return str(self.evals[i].get("name") or i)
        if k == "g" and i in self.groups:
            return str(self.groups[i].get("name") or i)
        return ""

    def section_of(self, num, kind):
        """A student's section of one type (its id), or ""."""
        s = self.students.get(str(num))
        return next((x for x in (s["groups"] if s else []) if self.section_kind.get(x) == kind), "")

    def name(self, num):
        s = self.students.get(str(num))
        return f"{s['first']} {s['last']}".strip() if s else ""


# ── Reading sets and teams ───────────────────────────────────────────
def _moment(d, t):
    from .hub import moment
    return moment(d, t or "23:59")


def is_open(st, now=None):
    """Whether students can still change their teams in this set."""
    if st["mode"] != "students":
        return False
    if not st["lock_date"]:
        return True
    m = _moment(st["lock_date"], st["lock_time"])
    return m is None or (now or time.time()) < m


def sets_of(owner_id, off):
    return db.all_("SELECT * FROM team_sets WHERE owner_id = ? AND offering = ? ORDER BY id", (owner_id, off))


def teams_of(set_id):
    """[{id, name, code, members: [num]}], by name (numbers in names in order: Team 2 before Team 10)."""
    T = db.all_("SELECT * FROM student_teams WHERE set_id = ?", (set_id,))
    M = db.all_("SELECT team_id, num FROM student_team_members WHERE set_id = ? ORDER BY added, num", (set_id,))
    by = {t["id"]: {"id": t["id"], "name": t["name"], "code": t["code"], "members": []} for t in T}
    for m in M:
        if m["team_id"] in by:
            by[m["team_id"]]["members"].append(m["num"])
    key = lambda t: [int(x) if x.isdigit() else x.lower() for x in re.split(r"(\d+)", t["name"])]
    return sorted(by.values(), key=key)


def set_json(st, book=None):
    return {"id": st["id"], "name": st["name"], "applies": st["applies"], "for": book.label(st["applies"]) if book else "",
            "evals": sorted(book.covered(st["applies"])) if book else [], "mode": st["mode"], "min": st["min_size"], "max": st["max_size"],
            "section": st["section"], "lockDate": st["lock_date"], "lockTime": st["lock_time"], "open": is_open(st)}


def set_for(owner_id, off, unit, book):
    """The team set for an evaluation or a gradebook group (its id), or None. A group's set is its members' too."""
    unit = str(unit or "")
    for st in sets_of(owner_id, off):
        if st["applies"] in (f"e:{unit}", f"g:{unit}") or unit in book.covered(st["applies"]):
            return st
    return None


def public_sets(owner_id, off):
    """For the course page (hub.py): {evaluation or group id: {name, mode, min, max}}, what's done in teams."""
    out = {}
    for st in sets_of(owner_id, off):
        k, _, i = st["applies"].partition(":")
        if k in ("e", "g") and i:
            out.setdefault(i, {"set": st["id"], "name": st["name"], "mode": st["mode"], "min": st["min_size"], "max": st["max_size"], "group": k == "g"})
    return out


# ── Changing them ────────────────────────────────────────────────────
def _code(c, set_id):
    for _ in range(50):
        x = "".join(secrets.choice(CODE_ABC) for _ in range(CODE_LEN))
        if not c.execute("SELECT 1 FROM student_teams WHERE set_id = ? AND code = ?", (set_id, x)).fetchone():
            return x
    raise Refusal(503, "Couldn't make a code for the team. Try again.")


def _next_name(c, set_id):
    n = 0
    for r in c.execute("SELECT name FROM student_teams WHERE set_id = ?", (set_id,)):
        m = re.match(r"^Team (\d+)$", r["name"])
        if m:
            n = max(n, int(m.group(1)))
    return f"Team {n + 1}"


def _new_team(c, set_id, name, by):
    name = name or _next_name(c, set_id)
    _name_free(c, set_id, name)
    return c.execute("INSERT INTO student_teams (set_id, name, code, created, created_by) VALUES (?, ?, ?, ?, ?)",
                     (set_id, name, _code(c, set_id), time.time(), by)).lastrowid


def _clean_team_name(v):
    v = re.sub(r"\s+", " ", str(v or "")).strip()
    if len(v) > MAX_TEAM_NAME:
        raise Refusal(400, f"Keep the team's name to {MAX_TEAM_NAME} characters.")
    return v


def _name_free(c, set_id, name, but=0):
    if c.execute("SELECT 1 FROM student_teams WHERE set_id = ? AND lower(name) = lower(?) AND id != ?", (set_id, name, but)).fetchone():
        raise Refusal(409, f"There's a team called {name} already.", "name")


def _size(c, team_id):
    return c.execute("SELECT COUNT(*) AS n FROM student_team_members WHERE team_id = ?", (team_id,)).fetchone()["n"]


def _put(c, set_id, num, team_id, by):
    """num in team_id (out of any other team in the set). A student's team left empty is deleted."""
    was = c.execute("SELECT team_id FROM student_team_members WHERE set_id = ? AND num = ?", (set_id, num)).fetchone()
    c.execute("DELETE FROM student_team_members WHERE set_id = ? AND num = ?", (set_id, num))
    if team_id:
        c.execute("INSERT INTO student_team_members (set_id, team_id, num, added, added_by) VALUES (?, ?, ?, ?, ?)", (set_id, team_id, num, time.time(), by))
    return was["team_id"] if was else None


def _drop_if_empty(c, team_id):
    if team_id and not _size(c, team_id):
        c.execute("DELETE FROM student_teams WHERE id = ?", (team_id,))


def fill(c, st, book, by="staff", rng=random):
    """Every enrolled student without a team, placed: in each section (if the set keeps teammates in one), into
    the teams with room and as many new teams as it takes, filling the smallest first so sizes come out even,
    and none past max_size. Returns how many were placed and how many teams were made."""
    placed_ids = {r["num"] for r in c.execute("SELECT num FROM student_team_members WHERE set_id = ?", (st["id"],))}
    loose = [n for n in book.students if n not in placed_ids]
    members = {r["id"]: [] for r in c.execute("SELECT id FROM student_teams WHERE set_id = ?", (st["id"],))}
    for r in c.execute("SELECT team_id, num FROM student_team_members WHERE set_id = ?", (st["id"],)):
        members.setdefault(r["team_id"], []).append(r["num"])
    sec = (lambda n: book.section_of(n, st["section"])) if st["section"] else (lambda n: "")
    def team_sec(tid):   # its members' section; "*" for an empty team (anyone); None when they're mixed
        S = {sec(n) for n in members[tid]}
        return S.pop() if len(S) == 1 else (None if S else "*")
    by_sec = {}
    for n in loose:
        by_sec.setdefault(sec(n), []).append(n)
    hi = max(1, st["max_size"])
    placed = made = 0
    for s, people in sorted(by_sec.items()):
        rng.shuffle(people)
        room = [tid for tid in members if team_sec(tid) in (s, "*") and len(members[tid]) < hi]
        spare = sum(hi - len(members[tid]) for tid in room)
        for _ in range(max(0, -(-(len(people) - spare) // hi))):
            tid = _new_team(c, st["id"], "", by)
            members[tid] = []
            room.append(tid)
            made += 1
        for n in people:
            tid = min((t for t in room if len(members[t]) < hi), key=lambda t: (len(members[t]), t))
            _put(c, st["id"], n, tid, by)
            members[tid].append(n)
            placed += 1
    return placed, made


# ── Every evaluation's teams, for BlockLab (docs/lectern-teams.md) ──────
# One file for the course: each evaluation done in teams (its own set's, or its group's: the same teams for each
# lab), with when its teams take over. BlockLab makes the latest started evaluation's teams the world's groups
# and schedules the rest.
EXPORT_FORMAT, EXPORT_VERSION = "lectern-teams", 1


def eval_ids(evals):
    """{gradebook id: the file's id}: lowercase letters and digits only ("l3", "a1"), unique, from every evaluation
    in the gradebook's order (so an evaluation's id doesn't change when another one gets teams)."""
    out, used = {}, set()
    for i, e in enumerate(evals, 1):
        base = re.sub(r"[^a-z0-9]", "", str(e.get("id") or "").lower())[:30] or f"e{i}"
        x, k = base, 2
        while x in used:
            x, k = f"{base}{k}", k + 1
        used.add(x)
        out[str(e.get("id"))] = x
    return out


def starts_at(e):
    """When an evaluation's teams take over (seconds since 1970), or None (no date): its earliest release (its own
    or a section's), else its earliest date (a test's or lab's session; a section's own date counts)."""
    from .hub import moment
    whens = [e] + [d for d in _list(e.get("dates")) if isinstance(d, dict)]
    rel = [moment(x["release"], x.get("releaseTime")) for x in whens if x.get("release")]
    ses = [moment(x["date"], x.get("time")) for x in whens if x.get("date")]
    pick = [m for m in rel if m is not None] or [m for m in ses if m is not None]
    return min(pick) if pick else None


def _iso(at):
    """2027-01-11T09:00:00-05:00: the course's time zone, with its offset."""
    from .hub import _zone
    return datetime.fromtimestamp(at).astimezone(_zone()).isoformat(timespec="seconds")


def team_numbers(teams):
    """{team id: its number in the file}: a "Team 7" keeps 7; the rest (named by students) get the numbers left,
    in order. The same for every evaluation of a group's set, so a lab group's team is g07 in each lab."""
    out, taken = {}, set()
    for t in teams:
        m = re.match(r"^Team (\d+)$", t["name"])
        n = int(m.group(1)) if m else 0
        if 0 < n < 1000 and n not in taken:
            out[t["id"]] = n
            taken.add(n)
    n = 0
    for t in teams:
        if t["id"] not in out:
            n += 1
            while n in taken:
                n += 1
            out[t["id"]] = n
            taken.add(n)
    return out


def export_file(owner_id, off, now=None):
    """(the "lectern-teams" file, notes: what was left out and why, in words)."""
    from .students import _EMAIL
    book = Book(owner_id, off)
    ids = eval_ids(list(book.evals.values()))
    sets = sets_of(owner_id, off)
    made = {}   # set id → (teams, numbers)
    out, no_date, no_teams, no_email = [], [], [], set()
    for eid, e in book.evals.items():
        st = next((x for x in sets if eid in book.covered(x["applies"])), None)
        if not st:
            continue
        if st["id"] not in made:
            T = teams_of(st["id"])
            made[st["id"]] = (T, team_numbers(T))
        T, nums = made[st["id"]]
        title = str(e.get("name") or eid)
        rows = []
        for t in T:
            ms = []
            for num in t["members"]:
                s = book.students.get(str(num))
                if not s:
                    continue   # left the course
                if not _EMAIL.match(s["email"]):
                    no_email.add(str(num))
                    continue
                name = f"{s['first']} {s['last']}".strip()
                ms.append({"email": s["email"], **({"utorid": s["utorid"]} if s["utorid"] else {}), **({"name": name} if name else {})})
            if ms:
                rows.append({"id": f"{ids[eid]}-g{nums[t['id']]:02d}", "members": ms})
        rows.sort(key=lambda r: int(r["id"].rsplit("-g", 1)[1]))
        if not rows:
            no_teams.append(title)
            continue
        at = starts_at(e)
        if at is None:
            no_date.append(title)
            continue
        out.append((at, {"id": ids[eid], "title": title, "starts": _iso(at), "teams": rows}))
    out.sort(key=lambda x: x[0])
    c, _, t = off.partition("/")
    f = {"format": EXPORT_FORMAT, "version": EXPORT_VERSION, "course": str(book.course.get("code") or c.upper()),
         "term": str(book.course.get("term") or t), "exported": _iso(now or time.time()), "evaluations": [x[1] for x in out]}
    def names(L):
        return L[0] if len(L) == 1 else ", ".join(L[:-1]) + " and " + L[-1]
    notes = []
    if no_date:
        notes.append(f"{names(no_date)} {'has' if len(no_date) == 1 else 'have'} no date or release time, so {'it isn' if len(no_date) == 1 else 'they aren'}'t in the file. Give {'it' if len(no_date) == 1 else 'each'} one in Evaluations.")
    if no_teams:
        notes.append(f"{names(no_teams)} {'is' if len(no_teams) == 1 else 'are'} done in teams but {'has' if len(no_teams) == 1 else 'have'} none yet, so {'it isn' if len(no_teams) == 1 else 'they aren'}'t in the file.")
    if no_email:
        k = len(no_email)
        notes.append(f"{k} student{' is' if k == 1 else 's are'} in a team but {'has' if k == 1 else 'have'} no email in the class list, so they're left out of the file.")
    return f, notes


# ── The teaching team's API ──────────────────────────────────────────
def _where(owner, course, term, lead=False):
    from .teams import LEAD, clean_offering, owner_by_handle, role_of
    o = owner_by_handle(owner)
    off = clean_offering(f"{course}/{term}")
    role = role_of(g.user["id"], o["id"], off)
    if not role:
        raise Refusal(404, "No such course offering.")
    if lead and role not in LEAD:
        raise Refusal(403, "Only the offering's coordinators can change its student teams.", "lead")
    return o, off, role


def _set(o, off, sid):
    st = db.one("SELECT * FROM team_sets WHERE id = ? AND owner_id = ? AND offering = ?", (int(sid), o["id"], off))
    if not st:
        raise Refusal(404, "That team set isn't there any more.")
    return st


def _team(c, st, tid):
    t = c.execute("SELECT * FROM student_teams WHERE id = ? AND set_id = ?", (int(tid or 0), st["id"])).fetchone()
    if not t:
        raise Refusal(404, "That team isn't there any more.")
    return t


def _int(d, k, lo, hi, default):
    v = d.get(k, default)
    try:
        v = int(v)
    except (TypeError, ValueError):
        raise Refusal(400, "Sizes are whole numbers.")
    return max(lo, min(hi, v))


def _fields(d, book, o, off, but=0):
    """A set's settings from a form, checked."""
    name = re.sub(r"\s+", " ", text(d, "name", 200)).strip()
    if not name:
        raise Refusal(400, "Give the team set a name, e.g. Project Teams.", "name")
    if len(name) > MAX_NAME:
        raise Refusal(400, f"Keep its name to {MAX_NAME} characters.", "name")
    applies = text(d, "applies", 80)
    k, _, i = applies.partition(":")
    if applies and not (k in ("e", "g") and _ID.match(i)):
        raise Refusal(400, "Choose an evaluation or a group.", "applies")
    if applies and not book.covered(applies) and not (k == "g" and i in book.groups):
        raise Refusal(400, "That evaluation or group isn't in the gradebook (save the gradebook first).", "applies")
    if applies:   # an evaluation has one team set at most
        mine = book.covered(applies) | ({f"g:{i}"} if k == "g" else set())
        for other in sets_of(o["id"], off):
            if other["id"] == but or not other["applies"]:
                continue
            theirs = book.covered(other["applies"]) | ({other["applies"]} if other["applies"].startswith("g:") else set())
            both = (mine & theirs) or ({applies} & {other["applies"]})
            if both:
                names = sorted(book.evals[x].get("name") or x for x in both if x in book.evals) or [book.label(applies)]
                raise Refusal(409, f"{', '.join(names)} {'is' if len(names) == 1 else 'are'} already done in {other['name']}. An evaluation has one team set.", "applies")
    mode = text(d, "mode", 20) or "staff"
    if mode not in MODES:
        raise Refusal(400, "Choose who makes the teams.")
    lo, hi = _int(d, "min", 1, MAX_SIZE, 1), _int(d, "max", 1, MAX_SIZE, 4)
    if lo > hi:
        raise Refusal(400, "The smallest a team can be is more than the largest.", "size")
    section = text(d, "section", 20)
    if section and section not in SECTION_KINDS:
        raise Refusal(400, "Choose a section type, or none.")
    ld, lt = text(d, "lockDate", 10), text(d, "lockTime", 5)
    if ld and not _DATE.match(ld) or lt and not _TIME.match(lt):
        raise Refusal(400, "Give the date as 2026-12-01 and the time as 17:00.", "lock")
    if lt and not ld:
        lt = ""
    return {"name": name, "applies": applies, "mode": mode, "min_size": lo, "max_size": hi, "section": section, "lock_date": ld, "lock_time": lt}


def _all(o, off, role):
    book = Book(o["id"], off)
    from .teams import LEAD
    out = []
    for st in sets_of(o["id"], off):
        out.append({**set_json(st, book), "teams": teams_of(st["id"])})
    return jsonify(you=role, canEdit=role in LEAD, sets=out)


@steams_bp.get("/api/student-teams/<owner>/<course>/<term>")
@signed_in
def staff_all(owner, course, term):
    o, off, role = _where(owner, course, term)
    return _all(o, off, role)


@steams_bp.get("/api/student-teams/<owner>/<course>/<term>/export")
@signed_in
def staff_export(owner, course, term):
    """Every evaluation's teams as one file, for BlockLab: the teaching team (who see the teams and their emails)."""
    o, off, role = _where(owner, course, term)
    f, notes = export_file(o["id"], off)
    c, _, t = off.partition("/")
    log(g.user["id"], "team-export", f"{o['handle']}/{off} {len(f['evaluations'])}")
    return jsonify(file=f, name=f"{c}-{t}-teams.json", notes=notes)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets")
@signed_in
def staff_new_set(owner, course, term):
    o, off, role = _where(owner, course, term, lead=True)
    book = Book(o["id"], off)
    f = _fields(body(), book, o, off)
    with db.transaction() as c:
        if c.execute("SELECT COUNT(*) AS n FROM team_sets WHERE owner_id = ? AND offering = ?", (o["id"], off)).fetchone()["n"] >= MAX_SETS:
            raise Refusal(409, f"An offering can have {MAX_SETS} team sets.")
        sid = c.execute("""INSERT INTO team_sets (owner_id, offering, name, applies, mode, min_size, max_size, section, lock_date, lock_time, created, created_by)
                           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                        (o["id"], off, f["name"], f["applies"], f["mode"], f["min_size"], f["max_size"], f["section"], f["lock_date"], f["lock_time"], time.time(), g.user["id"])).lastrowid
    log(g.user["id"], "team-set-new", f"{o['handle']}/{off} {sid} {f['name']}")
    return jsonify(ok=True, id=sid)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>")
@signed_in
def staff_change_set(owner, course, term, sid):
    o, off, role = _where(owner, course, term, lead=True)
    _set(o, off, sid)
    f = _fields(body(), Book(o["id"], off), o, off, but=sid)
    db.run("""UPDATE team_sets SET name = ?, applies = ?, mode = ?, min_size = ?, max_size = ?, section = ?, lock_date = ?, lock_time = ?
              WHERE id = ?""", (f["name"], f["applies"], f["mode"], f["min_size"], f["max_size"], f["section"], f["lock_date"], f["lock_time"], sid))
    return jsonify(ok=True)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/delete")
@signed_in
def staff_delete_set(owner, course, term, sid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    db.run("DELETE FROM team_sets WHERE id = ?", (sid,))
    log(g.user["id"], "team-set-delete", f"{o['handle']}/{off} {sid} {st['name']}")
    return jsonify(ok=True)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/teams")
@signed_in
def staff_new_team(owner, course, term, sid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    name = _clean_team_name(body().get("name"))
    with db.transaction() as c:
        tid = _new_team(c, st["id"], name, f"staff:{g.user['id']}")
    return jsonify(ok=True, id=tid)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/teams/<int:tid>")
@signed_in
def staff_rename_team(owner, course, term, sid, tid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    name = _clean_team_name(body().get("name"))
    if not name:
        raise Refusal(400, "Give the team a name.", "name")
    with db.transaction() as c:
        _team(c, st, tid)
        _name_free(c, st["id"], name, tid)
        c.execute("UPDATE student_teams SET name = ? WHERE id = ?", (name, tid))
    return jsonify(ok=True)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/teams/<int:tid>/delete")
@signed_in
def staff_delete_team(owner, course, term, sid, tid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    with db.transaction() as c:
        _team(c, st, tid)
        c.execute("DELETE FROM student_teams WHERE id = ?", (tid,))
    return jsonify(ok=True)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/move")
@signed_in
def staff_move(owner, course, term, sid):
    """A student into a team (or a new one, or none). The teaching team can go past the largest size: Lectern says so."""
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    d = body()
    num, to = str(d.get("num") or ""), d.get("team")
    book = Book(o["id"], off)
    with db.transaction() as c:
        if num not in book.students and not c.execute("SELECT 1 FROM student_team_members WHERE set_id = ? AND num = ?", (st["id"], num)).fetchone():
            raise Refusal(404, "That student isn't on the class list.")
        if to == "new":
            tid = _new_team(c, st["id"], "", f"staff:{g.user['id']}")
        elif to in (0, "0", None, ""):
            tid = None
        else:
            try:
                tid = _team(c, st, int(to))["id"]
            except (TypeError, ValueError):
                raise Refusal(400, "Which team?")
        _put(c, st["id"], num, tid, f"staff:{g.user['id']}")
    return jsonify(ok=True, team=tid)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/fill")
@signed_in
def staff_fill(owner, course, term, sid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    book = Book(o["id"], off)
    with db.transaction() as c:
        placed, made = fill(c, st, book, f"staff:{g.user['id']}")
    return jsonify(ok=True, placed=placed, made=made)


@steams_bp.post("/api/student-teams/<owner>/<course>/<term>/sets/<int:sid>/clear")
@signed_in
def staff_clear(owner, course, term, sid):
    o, off, role = _where(owner, course, term, lead=True)
    st = _set(o, off, sid)
    db.run("DELETE FROM student_teams WHERE set_id = ?", (st["id"],))
    log(g.user["id"], "team-set-clear", f"{o['handle']}/{off} {sid}")
    return jsonify(ok=True)


# ── A student's API, from the course page ────────────────────────────
def _student(handle, course, term):
    from .students import _offering, roster, student_of
    o, off = _offering(handle, course, term)
    email = student_of(o["id"], off)
    if not email:
        raise Refusal(401, "Sign in to the course page to see your team.", "signed-out")
    s = roster(o["id"], off).get(email)
    num = (s or {}).get("num")
    if not num:
        raise Refusal(403, "You're not on the class list.")
    return o, off, str(num)


def _limit(o, off, num, kind):
    n, w = LIMITS[kind]
    if not limiter.ok(f"steam-{kind}:{o['id']}/{off}/{num}", n, w):
        raise Refusal(429, "That's a lot of changes at once. Wait a few minutes, then try again.", "rate")


def _my_team(set_id, num):
    r = db.one("SELECT team_id FROM student_team_members WHERE set_id = ? AND num = ?", (set_id, num))
    return r["team_id"] if r else None


def _lock_text(st):
    if not st["lock_date"]:
        return ""
    from datetime import date
    try:
        d = date.fromisoformat(st["lock_date"])
    except ValueError:
        return ""
    return f"{d.strftime('%a, %b')} {d.day}, {d.year}, {st['lock_time'] or '23:59'}"


def _student_view(st, book, num):
    """The set as a student sees it, and their team: teammates' names only."""
    tid = _my_team(st["id"], num) if num else None
    team = None
    if tid:
        t = db.one("SELECT * FROM student_teams WHERE id = ?", (tid,))
        M = [r["num"] for r in db.all_("SELECT num FROM student_team_members WHERE team_id = ? ORDER BY added, num", (tid,))]
        open_ = is_open(st)
        team = {"id": t["id"], "name": t["name"], "size": len(M), "full": len(M) >= st["max_size"],
                "members": [{"name": book.name(n) or "A student who's left the course", "me": n == num} for n in M],
                **({"code": t["code"]} if open_ else {})}
    return {"set": {"id": st["id"], "name": st["name"], "mode": st["mode"], "min": st["min_size"], "max": st["max_size"],
                    "section": st["section"], "open": is_open(st), "lock": _lock_text(st)}, "team": team}


def _open_set(o, off, d):
    st = db.one("SELECT * FROM team_sets WHERE id = ? AND owner_id = ? AND offering = ?", (int(d.get("set") or 0), o["id"], off))
    if not st:
        raise Refusal(404, "That's not a team set of this course.")
    if st["mode"] != "students":
        raise Refusal(403, "Your instructors make the teams for this one.", "staff-made")
    if not is_open(st):
        raise Refusal(403, f"Teams for {st['name']} can't be changed any more{' (since ' + _lock_text(st) + ')' if st['lock_date'] else ''}. Ask your instructor.", "locked")
    return st


@steams_bp.get("/api/hub/<handle>/<course>/<term>/teams")
@handles
def hub_team(handle, course, term):
    from .students import _offering
    from .teams import role_of
    from .auth import current
    o, off = _offering(handle, course, term)
    u, _ = current()
    book = Book(o["id"], off)
    unit = str(request.args.get("e") or "")[:64]
    st = set_for(o["id"], off, unit, book)
    if u and role_of(u["id"], o["id"], off):   # the teaching team, looking at the course page: no team of their own
        return jsonify(**(_student_view(st, book, None) if st else {"set": None, "team": None}), preview=True)
    o, off, num = _student(handle, course, term)
    return jsonify(_student_view(st, book, num) if st else {"set": None, "team": None})


@steams_bp.post("/api/hub/<handle>/<course>/<term>/teams/create")
@handles
def hub_create(handle, course, term):
    o, off, num = _student(handle, course, term)
    d = body()
    st = _open_set(o, off, d)
    _limit(o, off, num, "change")
    name = _clean_team_name(d.get("name"))
    book = Book(o["id"], off)
    if num not in book.students:
        raise Refusal(403, "You're not on the class list.")
    with db.transaction() as c:
        tid = _new_team(c, st["id"], name, f"student:{num}")
        _drop_if_empty(c, _put(c, st["id"], num, tid, f"student:{num}"))
    return jsonify(ok=True, **_student_view(st, book, num))


@steams_bp.post("/api/hub/<handle>/<course>/<term>/teams/join")
@handles
def hub_join(handle, course, term):
    o, off, num = _student(handle, course, term)
    d = body()
    st = _open_set(o, off, d)
    _limit(o, off, num, "change")
    code = re.sub(r"[\s-]", "", text(d, "code", 40)).upper()
    book = Book(o["id"], off)
    with db.transaction() as c:
        t = c.execute("SELECT * FROM student_teams WHERE set_id = ? AND code = ?", (st["id"], code)).fetchone() if code else None
        if not t:
            if not limiter.ok(f"steam-miss:{o['id']}/{off}/{num}", *LIMITS["miss"]):
                raise Refusal(429, "Too many codes that didn't match. Wait a few minutes, then try again.", "rate")
            raise Refusal(404, "No team has that code. Check it with whoever made the team.", "code")
        if _my_team(st["id"], num) == t["id"]:
            raise Refusal(409, f"You're in {t['name']} already.", "already")
        if _size(c, t["id"]) >= st["max_size"]:
            raise Refusal(409, f"{t['name']} is full: a team has at most {st['max_size']}.", "full")
        if st["section"]:
            mine = book.section_of(num, st["section"])
            theirs = {book.section_of(r["num"], st["section"]) for r in c.execute("SELECT num FROM student_team_members WHERE team_id = ?", (t["id"],))}
            if theirs and theirs != {mine}:
                raise Refusal(409, f"Teammates must be in the same {st['section']} section, and {t['name']} is in another one.", "section")
        _drop_if_empty(c, _put(c, st["id"], num, t["id"], f"student:{num}"))
    return jsonify(ok=True, **_student_view(st, book, num))


@steams_bp.post("/api/hub/<handle>/<course>/<term>/teams/rename")
@handles
def hub_rename(handle, course, term):
    o, off, num = _student(handle, course, term)
    d = body()
    st = _open_set(o, off, d)
    _limit(o, off, num, "change")
    name = _clean_team_name(d.get("name"))
    if not name:
        raise Refusal(400, "Give your team a name.", "name")
    with db.transaction() as c:
        tid = _my_team(st["id"], num)
        if not tid:
            raise Refusal(409, "You're not in a team yet.")
        _name_free(c, st["id"], name, tid)
        c.execute("UPDATE student_teams SET name = ? WHERE id = ?", (name, tid))
    return jsonify(ok=True, **_student_view(st, Book(o["id"], off), num))


@steams_bp.post("/api/hub/<handle>/<course>/<term>/teams/leave")
@handles
def hub_leave(handle, course, term):
    o, off, num = _student(handle, course, term)
    st = _open_set(o, off, body())
    _limit(o, off, num, "change")
    with db.transaction() as c:
        _drop_if_empty(c, _put(c, st["id"], num, None, f"student:{num}"))
    return jsonify(ok=True, **_student_view(st, Book(o["id"], off), num))
