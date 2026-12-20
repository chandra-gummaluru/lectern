"""Turn a class list (Student Name, Student ID, Student SIS ID, Email, Section Name) into a CSV
that Lectern's Students -> Import a Class List reads with every column picked for you.

    python tools/classlist_to_lectern.py <class list file> [more files...]

or drag the class list onto this script on Windows. Writes "<name>-lectern.csv" beside each file.

- The student number is "Student SIS ID" (Quercus's "Student ID" is its own internal number).
- A student listed on several rows (one per section) becomes one row with all their sections.
- Section names are reduced to their codes (LEC0101, TUT0102, PRA0103) and split into
  Lecture / Tutorial / Lab columns. A name with no code goes in Lecture as it is.
- Tabs or commas, and UTF-8 or UTF-16 (Excel's "Unicode Text") files are all fine.
"""
import csv, io, re, sys
from pathlib import Path

CODE = re.compile(r"\b(LEC|TUT|PRA|LAB)\s*-?\s*(\d{4})\b", re.I)
KIND = {"LEC": "Lecture", "TUT": "Tutorial", "PRA": "Lab", "LAB": "Lab"}


def read_text(path):
    raw = Path(path).read_bytes()
    if raw[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return raw.decode("utf-16")
    for enc in ("utf-8-sig", "cp1252"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            pass
    return raw.decode("latin-1")


def col(header, *names):
    h = [x.strip().lower() for x in header]
    for n in names:
        if n in h:
            return h.index(n)
    return -1


def convert(path):
    text = read_text(path)
    first = text.splitlines()[0] if text.strip() else ""
    sep = "\t" if first.count("\t") >= first.count(",") else ","
    rows = [r for r in csv.reader(io.StringIO(text), delimiter=sep) if any(c.strip() for c in r)]
    if not rows:
        raise SystemExit(f"{path} is empty.")
    H = rows[0]
    i_name = col(H, "student name", "student", "name")
    i_sis = col(H, "student sis id", "sis user id", "sis id")
    i_id = col(H, "student id", "id")
    i_mail = col(H, "email", "e-mail")
    i_sec = col(H, "section name", "section", "sections")
    if i_name < 0 or (i_sis < 0 and i_id < 0):
        raise SystemExit(f"{path}: couldn't find the Student Name and Student SIS ID columns. Header: {H}")

    get = lambda r, i: r[i].strip() if 0 <= i < len(r) else ""
    people, notes = {}, []
    for n, r in enumerate(rows[1:], start=2):
        name = get(r, i_name)
        if not name or "points possible" in " ".join(r).lower() or name.lower() == "test student":
            continue
        num = re.sub(r"\.0+$", "", get(r, i_sis))
        if not num:
            num = get(r, i_id)
            if not num:
                notes.append(f"row {n} ({name}): no SIS ID or ID, left out")
                continue
            notes.append(f"row {n} ({name}): no SIS ID, used Student ID {num} instead")
        p = people.setdefault(num, {"name": name, "email": "", "Lecture": [], "Tutorial": [], "Lab": []})
        p["email"] = p["email"] or get(r, i_mail).lower()
        sec = get(r, i_sec)
        codes = CODE.findall(sec)
        for pre, digits in codes:
            k, code = KIND[pre.upper()], f"{pre.upper() if pre.upper() != 'LAB' else 'PRA'}{digits}"
            if code not in p[k]:
                p[k].append(code)
        if sec and not codes and sec not in p["Lecture"]:
            p["Lecture"].append(sec)

    out = Path(path).with_name(Path(path).stem + "-lectern.csv")
    with open(out, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["Student Number", "Student", "Email", "Lecture", "Tutorial", "Lab"])
        for num, p in people.items():
            for k in ("Lecture", "Tutorial", "Lab"):
                if len(p[k]) > 1:
                    notes.append(f"{p['name']} ({num}) is in {len(p[k])} {k.lower()} sections ({', '.join(p[k])}); Lectern keeps the last")
            w.writerow([num, p["name"], p["email"], *(p[k][-1] if p[k] else "" for k in ("Lecture", "Tutorial", "Lab"))])
    print(f"{out.name}: {len(people)} students")
    for x in notes:
        print("  note:", x)


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(__doc__)
    for p in sys.argv[1:]:
        convert(p)
    if sys.platform == "win32" and "PROMPT" not in __import__("os").environ:
        input("\nPress Enter to close.")   # dragged onto the script: keep the window open
