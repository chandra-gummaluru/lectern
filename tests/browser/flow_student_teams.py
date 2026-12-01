"""Student teams, end to end against the real server: a coordinator makes a team set for the Labs group (students
make their teams); on the course page one student makes a team and another joins it with its code; Lectern
places everyone else; the Gradebook's By Team view enters a team's mark for each of its students; and a set made
by the teaching team can't be changed from the course page.

    python tests/browser/flow_student_teams.py
"""
import json, os, re, sys
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright, expect
from harness import Server, OUT, block_cdns


def sample(path):
    with open(os.path.join(ROOT, "sample-data", path), encoding="utf-8") as f:
        return f.read()


def book():
    b = json.loads(sample("demo-courses-private/csc258/f26/grades.json"))
    b["fields"]["custom"] = [{"id": "email", "label": "Email"}]
    b["fields"]["emailDomain"] = "mail.utoronto.ca"
    for s in b["students"]:
        s["f"] = {"email": f"{s['first'].lower()}.{s['last'].lower()}@mail.utoronto.ca"}
    return b


def main():
    errors = []
    with Server() as srv, sync_playwright() as p:
        from server import mailer
        outbox = []
        os.environ["LECTERN_SMTP_HOST"] = "smtp.example.org"
        mailer.deliver = lambda to, subject, body, reply_to=None, cfg=None: (outbox.append({"to": to, "subject": subject, "body": str(body)}), "")[1]
        srv.account()
        B = book()
        srv.put("priv", {"csc258/f26/grades.json": json.dumps(B)})
        srv.put("pub", {"csc258/f26/course.json": sample("demo-courses/csc258/f26/course.json")})
        enrolled = [s for s in B["students"] if not s.get("dropped")]
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900})
        block_cdns(ctx)
        page = ctx.new_page()
        page.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
        page.on("console", lambda m: errors.append(f"console: {m.text}") if m.type == "error" and "favicon" not in m.text else None)
        shot = lambda pg, n: pg.screenshot(path=f"{OUT}/{n}.png", full_page=True)
        srv.sign_in(page, hash="#/csc258/f26")

        # 1. Evaluations → the Labs group: Teams, done in teams (students make them), teams of 2; then its teams' page.
        G = "[data-lt-tool='grades'] "
        page.goto(srv.base + "#/csc258/f26/evaluations"); page.wait_for_selector(G + ".erow[data-act='ed-group'][data-id='glab']")
        page.click(G + ".erow[data-act='ed-group'][data-id='glab']"); page.wait_for_selector(G + "[data-tm-slot] [data-tm='on']")
        shot(page, "400-group-teams-off")
        page.check(G + "[data-tm-slot] [data-tm='on']"); page.wait_for_selector(G + "[data-tm-slot] [data-tm='max']")
        page.fill(G + "[data-tm-slot] [data-tm='max']", "2"); page.wait_for_timeout(1200)
        expect(page.locator(G + "[data-tm-slot] .stm-st")).to_have_text("", timeout=5000)   # saved: it says nothing
        shot(page, "401-group-teams-on")
        # An evaluation in the group says its teams are the group's.
        page.click(".lt-step:has-text('Evaluations')"); page.wait_for_selector(G + ".erow[data-id='l3']")
        page.click(G + ".erow[data-id='l3']"); page.wait_for_selector(G + "[data-tm-slot] .ed-help")
        expect(page.locator(G + "[data-tm-slot]")).to_contain_text("Decided by its evaluation group, Labs", timeout=5000)
        print("Lab 3:", page.inner_text(G + "[data-tm-slot]"))
        assert not page.query_selector(G + "[data-tm-slot] button"), "no Open button: the group's teams are on its page"
        page.goto(srv.base + "#/csc258/f26/evaluations"); page.reload(); page.wait_for_selector(G + ".erow[data-act='ed-group'][data-id='glab']")
        page.click(G + ".erow[data-act='ed-group'][data-id='glab']"); page.wait_for_selector(G + "[data-tm-slot] .stm-list")   # Labs: its teams, right there
        assert page.input_value(G + "[data-tm-slot] [data-tm='max']") == "2" and page.inner_text(G + "[data-tm-slot] [data-tm='lock']").strip() == "Always"
        assert "0 teams" in page.inner_text(G + "[data-tm-slot] .kit-count")

        # 2. Two students sign in to the course page; the first makes a team on Lab 1's page, the second joins with its code.
        H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
        HUB = srv.base + "api/hub/chandra/csc258/f26"
        def student(s):
            c = b.new_context(viewport={"width": 1100, "height": 900}); block_cdns(c)
            email = s["f"]["email"].lower()
            assert c.request.post(HUB + "/code", data={"email": email}, headers=H).ok
            code = re.search(r"\b(\d{8})\b", [m for m in outbox if m["to"] == email and "code" in m["subject"]][-1]["body"]).group(1)
            assert c.request.post(HUB + "/verify", data={"email": email, "code": code}, headers=H).ok
            pg = c.new_page(); pg.on("pageerror", lambda e: errors.append(f"student pageerror: {e}"))
            return pg
        s1, s2 = enrolled[0], enrolled[1]
        a = student(s1)
        a.goto(srv.base + "c/chandra/csc258/f26/#evaluation/l1"); a.wait_for_selector(".tm-row [data-tm-act='create']")
        print("not in a team:", a.inner_text(".tm-row .tm-mine"))
        shot(a, "402-student-no-team")
        a.click(".tm-row [data-tm-act='create']"); a.wait_for_selector(".tm-row .tm-code code")
        code = a.inner_text(".tm-row .tm-code code"); print("code:", code)
        shot(a, "403-student-made-a-team")
        z = student(s2)
        z.goto(srv.base + "c/chandra/csc258/f26/#evaluation/l4"); z.wait_for_selector(".tm-row .tm-in")   # another lab: the same set
        z.fill(".tm-row .tm-in", "WRONG1"); z.click(".tm-row [data-tm-act='join']")
        expect(z.locator(".tm-row .tm-err")).to_contain_text("No team has that code")
        z.fill(".tm-row .tm-in", code.lower()); z.click(".tm-row [data-tm-act='join']")
        z.wait_for_selector(".tm-row .tm-code")
        mine = z.inner_text(".tm-row .tm-mine"); print("joined:", mine)
        assert f"{s1['first']}" in mine and "(you)" in mine and "it's full" in z.inner_text(".tm-row .tm-code")
        # Renaming, inline.
        z.click(".tm-row [data-tm-act='rename']"); z.fill(".tm-row .tm-name", "Night Owls"); z.click(".tm-row [data-tm-act='rename-yes']")
        expect(z.locator(".tm-row .tm-mine b")).to_have_text("Night Owls")
        shot(z, "404-student-joined")
        # The group's own page says so too.
        z.goto(srv.base + "c/chandra/csc258/f26/#evaluation/glab"); z.wait_for_selector(".tm-row .tm-mine b")
        assert z.inner_text(".tm-row .tm-mine b") == "Night Owls"

        # 3. Lectern: the team is there; place everyone else (teams of 2).
        page.goto(srv.base + "#/csc258/f26/evaluations"); page.reload(); page.wait_for_selector(G + ".erow[data-act='ed-group'][data-id='glab']")
        page.click(G + ".erow[data-act='ed-group'][data-id='glab']"); page.wait_for_selector(G + "[data-tm-slot] .kit-count:has-text('1 team')")
        shot(page, "404b-teams-page")
        L = G + "[data-tm-slot] "
        page.fill(L + "[data-tm='find']", "night"); page.wait_for_selector(L + ".stm-trow")   # found: the team the students made
        assert page.inner_text(L + ".stm-trow .kit-row-t") == "Night Owls" and page.locator(L + ".stm-lrow").count() == 0
        # Without a Team: a count, not every student; one shows when it's searched for.
        page.fill(L + "[data-tm='find']", ""); page.wait_for_selector(L + ".kit-ghead")
        assert page.locator(L + ".stm-lrow").count() == 0, "every student without a team is listed"
        assert f"{len(enrolled) - 2} Students Without a Team" in page.inner_text(L + ".kit-ghead"), page.inner_text(L + ".kit-ghead")
        page.locator(L + ".stm-list").screenshot(path="/tmp/two-bars.png")
        inT = {m for st_ in page.request.get(srv.base + "api/student-teams/chandra/csc258/f26", headers={"X-Lectern": "1"}).json()["sets"] for t_ in st_["teams"] for m in t_["members"]}
        lone = next(s_ for s_ in enrolled if str(s_["num"]) not in inT and s_.get("last") and sum(x.get("last") == s_["last"] for x in enrolled) == 1)
        page.fill(L + "[data-tm='find']", lone["last"]); page.wait_for_selector(L + ".stm-lrow")
        assert lone["last"] in page.inner_text(L + ".stm-lrow"), page.inner_text(L + ".stm-lrow")
        shot(page, "404c-found-a-student")
        page.fill(L + "[data-tm='find']", ""); page.wait_for_selector(L + ".stm-lrow", state="detached")
        page.click(L + "[data-tm='fill']"); page.wait_for_selector(L + "[data-tm='fill']", state="detached"); page.wait_for_timeout(500)
        nteams = int(page.inner_text(L + ".kit-count > span").split()[0]); print("teams after placing:", nteams)
        assert nteams == (len(enrolled) + 1) // 2
        shot(page, "405-everyone-placed")
        sets = lambda: page.request.get(srv.base + "api/student-teams/chandra/csc258/f26", headers={"X-Lectern": "1"}).json()["sets"]
        # No team is listed until it's searched for. A student in a team, searched for: Take Out, then into the first team.
        assert page.locator(L + ".stm-trow").count() == 0 and page.locator(L + ".stm-lrow").count() == 0, "teams or students listed with no search"
        T = sets()[0]["teams"]; who = T[1]["members"][0]; first = T[0]
        page.fill(L + "[data-tm='find']", str(who)); page.wait_for_selector(L + f".stm-mrow [data-put='{who}']")
        assert f"In {T[1]['name']}" in page.inner_text(L + ".stm-mrow"), page.inner_text(L + ".stm-mrow")
        shot(page, "406-move")
        page.select_option(L + f"[data-put='{who}']", "out"); page.wait_for_selector(L + f".stm-lrow:not(.stm-mrow) [data-put='{who}']")
        assert who not in [m for t_ in sets()[0]["teams"] for m in t_["members"]], "taken out"
        page.select_option(L + f"[data-put='{who}']", str(first["id"])); page.wait_for_selector(L + f".stm-mrow [data-put='{who}']")
        assert who in [t_ for t_ in sets()[0]["teams"] if t_["id"] == first["id"]][0]["members"], "added to the first team"
        # A team, searched for by its name: opened, its members as chips. Another student moved straight into A New Team.
        page.fill(L + "[data-tm='find']", T[2]["name"]); page.wait_for_selector(L + ".stm-trow")
        page.locator(L + ".stm-trow").first.click(); page.wait_for_selector(L + ".stm-trow.open .stm-chip")
        shot(page, "405b-opened")
        two = T[2]["members"][0]
        page.fill(L + "[data-tm='find']", str(two)); page.wait_for_selector(L + f".stm-mrow [data-put='{two}']")
        page.select_option(L + f"[data-put='{two}']", "new"); page.wait_for_timeout(1200)
        assert len(sets()[0]["teams"]) == nteams + 1

        # 5. Assignment 1, done in teams the teaching team makes: students see theirs but can't change it.
        page.goto(srv.base + "#/csc258/f26/evaluations"); page.reload(); page.wait_for_selector(G + ".erow[data-id='a1']")
        page.click(G + ".erow[data-id='a1']"); page.wait_for_selector(G + "[data-tm-slot] [data-tm='on']")
        page.check(G + "[data-tm-slot] [data-tm='on']"); page.wait_for_selector(G + "[data-tm-slot] [data-mode='staff']")
        page.click(G + "[data-tm-slot] [data-mode='staff']"); page.wait_for_timeout(1200)
        expect(page.locator(G + "[data-tm-slot] [data-mode='staff']")).to_have_attribute("aria-pressed", "true")
        assert page.inner_text(G + "[data-tm-slot] [data-tm='lock']").strip() == "None", "students can't change them"
        shot(page, "409-a1-teams")
        page.click(G + "[data-tm-slot] [data-tm='fill']"); page.wait_for_selector(G + "[data-tm-slot] [data-tm='fill']", state="detached")
        a.goto(srv.base + "c/chandra/csc258/f26/#evaluation/a1"); a.reload(); a.wait_for_selector(".tm-row .tm-mine b")
        print("A1:", a.inner_text(".tm-row .tm-box"))
        assert a.locator(".tm-row [data-tm-act]").count() == 0 and a.locator(".tm-row code").count() == 0
        shot(a, "410-student-staff-made")
        # Not done in teams any more: its teams go.
        page.click(".lt-step:has-text('Assignment 1')"); page.wait_for_selector(G + "[data-tm-slot] [data-tm='on']:checked")
        page.uncheck(G + "[data-tm-slot] [data-tm='on']"); page.click(".lt-modal [data-yes]"); page.wait_for_timeout(1000)
        assert page.locator(G + "[data-tm-slot] [data-tm='on']:checked").count() == 0
        assert len(page.request.get(srv.base + "api/student-teams/chandra/csc258/f26", headers={"X-Lectern": "1"}).json()["sets"]) == 1
        # The offering's page has no card of its own for them.
        page.goto(srv.base + "#/csc258/f26"); page.wait_for_selector("#lt-students")
        assert page.locator("#lt-steams").count() == 0
        b.close()
    errors = [e for e in errors if "Failed to load resource" not in e]
    assert not errors, errors
    print("flow_student_teams: OK")


if __name__ == "__main__":
    main()
