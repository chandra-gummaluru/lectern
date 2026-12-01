"""Print and Scan, end to end in a browser against the real server (harness.Server), on the demo course.

1. The owner loads the demo course, opens its midterm in the Exam Builder and clicks Print and Scan.
2. They download the student copy (kept as the printed copy); two students "write" it (test_autograde's pen
   on the printed pages, then "scanned"), and the scan is uploaded and marked.
3. They open a booklet, mark its written answers and confirm what the grader wasn't sure of, then send the
   marks to the gradebook (replacing the demo's own Test 1 marks).

    python tests/browser/flow_scans.py
Asserts as it goes; screenshots in shots/.
"""
import io, json, os, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT); sys.path.insert(0, os.path.join(ROOT, "tests"))
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns


def answers(exam):
    """What two students write: everything right, and the first two questions wrong."""
    from server.autograde import grade
    import test_autograde as T
    L = {label: n for label, n in grade.leaves(exam, 0)}
    right = lambda n: next(o["id"] for o in n["options"] if o["correct"])
    comp = lambda n, kind: next(k for k, c in n["comps"].items() if c["kind"] == kind)
    good = {f"{L['1']['id']}.{right(L['1'])}": "fill", f"{L['2']['id']}:T": "fill",
            **{f"{L['3']['id']}.{o['id']}": "tick" for o in L["3"]["options"] if o["correct"]},
            f"{L['4']['id']}.{comp(L['4'], 'num')}": "84", f"{L['5']['id']}.{comp(L['5'], 'num')}": "0.375",
            **T.cells(f"{L['6']['id']}.{comp(L['6'], 'cells')}", "1101"),
            f"{L['7']['id']}.{comp(L['7'], 'frac')}:n": "3", f"{L['7']['id']}.{comp(L['7'], 'frac')}:d": "4",
            f"{L['9(a)']['id']}.{right(L['9(a)'])}": "fill", f"{L['9(b)']['id']}:T": "fill", f"{L['9(c)']['id']}.{comp(L['9(c)'], 'num')}": "30",
            f"{L['10']['id']}.{comp(L['10'], 'num')}": "10"}
    wrong = {k: v for k, v in good.items() if not k.startswith(L["1"]["id"]) and not k.startswith(L["2"]["id"])}
    wrong[f"{L['1']['id']}.{L['1']['options'][0]['id']}"] = "fill"
    wrong[f"{L['2']['id']}:F"] = "fill"
    return [good, wrong]


def scan_pdf(printed, people, ans, path):
    import numpy as np
    from PIL import Image
    import test_autograde as T
    from server.autograde import layout
    src = path + ".printed.pdf"
    open(src, "wb").write(printed)
    t = layout.load_template(src)
    rng = np.random.default_rng(5)
    pages = []
    for k, (who, a) in enumerate(zip(people, ans)):
        pages += [T.scanned(img, rng) for img in T.booklet(t, who, a, T.Pen(k + 11), rng)]
    ims = [Image.fromarray(x) for x in pages]
    ims[0].save(path, format="PDF", save_all=True, append_images=ims[1:], resolution=200)


def main():
    errors = []
    tmp = tempfile.mkdtemp(prefix="lectern-scans-")
    with Server() as srv, sync_playwright() as p:
        from server import transfer
        transfer.DEMO_SCANS = False          # this walkthrough prints and scans its own
        owner = srv.account()
        b = p.chromium.launch()
        ctx = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(ctx)
        me = ctx.new_page(); me.on("pageerror", lambda e: errors.append(f"owner: {e}"))
        srv.sign_in(me)
        d = me.evaluate("""() => fetch('/api/offerings/demo', {method: 'POST', headers: {'X-Lectern': '1'}}).then(r => r.json())""")
        t = d["term"]; off = f"demo101/{t}"
        print("1 the demo course:", off)
        from server import db as _db                                         # a TA on the team, to be a grader
        me_user = srv.user; tia = srv.account(email="tia@utoronto.ca", name="Tia Marks", handle="tia", admin=False); srv.user = me_user
        _db.run("INSERT INTO members (owner_id, offering, user_id, role, added_by, added) VALUES (?, ?, ?, 'ta', ?, ?)", (me_user["id"], off, tia["id"], me_user["id"], time.time()))

        # From the gradebook: Test 1's page. Grading: Mark it from scans, and Marking (Grade opens the Grading page);
        # Files and Links: its test script, then its PDFs (hidden from students, locked).
        G = "[data-lt-tool='grades'] "; M = ".sc-marker "
        def grading():   # Test 1's page → Grade: the Grading page (Upload Scans, the questions)
            me.wait_for_selector(G + ".editor[data-eval='mt'] [data-scan-slot] #sc-grade", timeout=20000)
            me.click(G + ".editor[data-eval='mt'] #sc-grade"); me.wait_for_selector(M + ".sc-qlist", timeout=20000)
        me.evaluate(f"location.hash = '#/{off}/evaluations'"); me.evaluate("location.reload()")
        me.wait_for_selector(G + ".erow[data-id='mt']", timeout=20000); me.click(G + ".erow[data-id='mt']")
        me.wait_for_selector(G + ".editor[data-eval='mt'] .ef-list #sc-edit", timeout=15000)
        me.locator(G + ".editor[data-eval='mt'] .ef-list").scroll_into_view_if_needed(); me.screenshot(path=f"{OUT}/scan-00-scripts.png")
        top = [" ".join(x.split()) for x in me.locator(G + ".editor[data-eval='mt'] .ef-list .kit-rows .kit-row-t").all_inner_texts()]
        assert top == ["Test Script", "Student Copy", "Answer Key", "Marking Guide"], top    # the script, then its PDFs
        sc = me.inner_text(G + ".editor[data-eval='mt'] [data-scan-slot]")
        assert "Upload whole booklets" not in sc and "printed" not in sc, sc
        assert me.is_checked("#sc-scan"), "the demo's midterm is marked from scans"
        secs = [x.strip().title() for x in me.locator(G + ".editor[data-eval='mt'] h3.ed-sec").all_inner_texts()]
        assert "Scans" not in secs and "Marks" not in secs and "Scripts And Scans" not in secs, secs
        assert "booklets scanned" in me.inner_text(G + ".editor[data-eval='mt'] .sc-mark")   # Marking, in Grading
        # Grading: Mark it from scans, Marking, then whether students see their marks, and get their marked booklets.
        y = lambda sel: me.locator(G + ".editor[data-eval='mt'] " + sel).first.bounding_box()["y"]
        assert y("#sc-scan") < y(".sc-mark") < y("[data-rel]") < y("[data-relb]") < y(".miss"), "Grading: scans, Marking, the two tick boxes, then If a Student Misses It"
        assert "Students can get their marked booklet" in me.inner_text(G + ".editor[data-eval='mt'] label:has([data-relb])")
        assert not me.query_selector(G + "[data-act='ev-scans']"), "no Print and Scan button"

        # Sessions: Test 1's own date, for everyone (the demo has no others): its row has Download Scripts, numbered 1-1…
        n = len([s_ for s_ in json.loads(srv.text("priv", f"{off}/grades.json"))["students"] if not s_.get("dropped")])
        sits = me.locator(G + ".editor[data-eval='mt'] .ss-row")
        assert sits.count() == 1 and sits.first.locator(".ss-n").inner_text().strip() == "Session 1", sits.count()
        assert f"{n} students" in sits.first.inner_text() and "Everyone" in sits.first.inner_text(), sits.first.inner_text()
        assert "Sessions" in [x.strip().title() for x in me.locator(G + ".editor[data-eval='mt'] h3.ed-sec").all_inner_texts()]
        # A session's numbered booklets: the Student Copy's Download (One copy, or a session's booklets), not a button on each session's row.
        SC = G + ".editor[data-eval='mt'] [data-ddoc='student']"
        me.wait_for_selector(SC, timeout=15000)
        assert not me.locator(G + ".ss-row .ss-dlb").count(), "a session's row still has Download Scripts"
        me.click(SC); me.wait_for_selector(".sc-ddpop [data-sit='1']")
        assert "ONE COPY" in me.inner_text(".sc-ddpop").upper() and "Session 1" in me.inner_text(".sc-ddpop"), me.inner_text(".sc-ddpop")
        me.locator(".sc-ddpop").screenshot(path=f"{OUT}/scan-00b-student-copy-menu.png")
        me.click(".sc-ddpop [data-sit='1']")
        me.wait_for_selector(".sc-bk #sc-bk-n")
        assert "SESSION 1" in me.inner_text(".sc-bk-kick").upper() and int(me.input_value("#sc-bk-n")) > n and me.input_value("#sc-bk-f") == "1"
        me.fill("#sc-bk-n", "2"); assert "1-1 to 1-2" in me.inner_text("#sc-bk-get"), me.inner_text("#sc-bk-get")
        me.screenshot(path=f"{OUT}/scan-0b-booklets.png")
        url = me.get_attribute("#sc-bk-go", "data-href"); assert "booklets=2" in url and "sitting=1" in url and "print=1" in url, url
        nb = ctx.request.get(srv.base.rstrip("/") + url); assert nb.ok and nb.body()[:4] == b"%PDF"
        me.keyboard.press("Escape")
        me.evaluate("location.reload()"); me.wait_for_selector(G + ".erow[data-id='mt']", timeout=20000); me.click(G + ".erow[data-id='mt']")
        me.wait_for_selector(SC, timeout=15000); me.click(SC); me.click(".sc-ddpop [data-sit='1']")
        me.wait_for_selector(".sc-bk #sc-bk-f"); assert me.input_value("#sc-bk-f") == "3", "carries on from the last batch"
        me.keyboard.press("Escape")

        # 2. The student copy (kept as printed), written on by two students, scanned and uploaded.
        # The Student Copy's single copy is the first item of its Download menu.
        me.click(SC); me.wait_for_selector(".sc-ddpop a")
        sc1 = me.get_attribute(".sc-ddpop a", "href"); me.keyboard.press("Escape"); me.click("body", position={"x": 5, "y": 5})
        opened = [sc1] + [me.get_attribute(G + f".ef-list a[title*='{w}']", "href") for w in ("Answer Key", "Marking Guide")]
        assert all("/api/scans/pdf" in u and "exam=midterm" in u for u in opened), opened
        me.screenshot(path=f"{OUT}/scan-1-page.png", full_page=True)
        assert "print=1" in opened[0] and "print=1" not in opened[1], opened
        for href in opened[1:]:
            k = ctx.request.get(srv.base.rstrip("/") + href); assert k.ok and k.body()[:4] == b"%PDF"
        r = ctx.request.get(srv.base.rstrip("/") + opened[0])
        assert r.ok and r.body()[:4] == b"%PDF", r.status
        exam = json.loads(srv.text("priv", f"{off}/midterm/exam.json"))
        book = json.loads(srv.text("priv", f"{off}/grades.json"))
        people = book["students"][6:8]
        scan = os.path.join(tmp, "Class scan.pdf")
        scan_pdf(r.body(), people, answers(exam), scan)
        me.evaluate("location.reload()"); me.wait_for_selector(G + ".erow[data-id='mt']", timeout=20000); me.click(G + ".erow[data-id='mt']")
        grading()
        assert me.locator(M + "label.lt-btn.add:has(#sc-file)").inner_text().strip() == "Upload Scans", "Upload Scans: in the Grading page's head"
        assert me.inner_text("#lt-path").strip().endswith("Exam Marker"), me.inner_text("#lt-path")
        me.screenshot(path=f"{OUT}/scan-01-grading.png", full_page=True)
        assert json.loads(srv.text("priv", f"{off}/grades.json")) and "printed" not in me.inner_text(M)
        greyed = me.locator(M + ".sc-qlist.off [data-gq]")              # before any scans: listed, greyed out
        assert greyed.count() == 12 and greyed.first.is_disabled() and "No scans yet" in greyed.first.inner_text()
        assert not me.is_disabled(M + "[data-scans]"), "Booklets Scanned opens before any scans"
        me.click(M + "[data-scans]"); me.wait_for_selector(".sc-book #sc-file", state="attached")   # its page: Upload Scans
        assert not me.query_selector(".sc-book .gr-kind") and me.inner_text(".sc-book h2").startswith("Test 1") and "No scans yet" in me.inner_text(".sc-book")
        me.set_input_files(".sc-book #sc-file", scan)                          # read as it comes in: no Mark button
        me.wait_for_selector(".sc-book .sc-files .sc-file", timeout=30000)
        print("2 uploaded:", " ".join(me.inner_text(".sc-book .sc-files .sc-file").split()))
        assert not me.query_selector(".sc-book #sc-mark")
        me.wait_for_selector(".sc-book .sc-file .sc-reading", timeout=15000)      # being read: said on the file itself
        assert me.query_selector(".sc-book .lx-ed-head #sc-wipe") and "Each upload is read" not in me.inner_text(".sc-book")
        me.screenshot(path=f"{OUT}/scan-2a-uploads.png", full_page=True)
        me.locator("#lt-path button", has_text="Exam Marker").first.click(); me.wait_for_selector(M + "[data-scans]")
        assert not me.evaluate("window.Lectern.tools.grades.api.state().unsaved"), "uploading a scan doesn't change the gradebook"
        me.screenshot(path=f"{OUT}/scan-2-marking.png", full_page=True)
        me.wait_for_selector(M + ".sc-qlist:not(.off) [data-gq]", timeout=180000)       # read: its questions open
        me.wait_for_selector(M + ".sc-scan-row .sc-spin", state="detached", timeout=180000)
        card = " ".join(me.inner_text(M + ".sc-scan-row").split())
        n = len([s_ for s_ in book["students"] if not s_.get("dropped")])
        assert card == f"Booklets Scanned 2 / {n} scanned", card                     # the list's first row
        assert f"of the {n} students in the class" in me.get_attribute(M + ".sc-scan-row .dc-t-meta", "title")
        print("  meter:", card.replace("\n", " | "))
        assert me.is_disabled(M + "#sc-email") and me.inner_text(M + "#sc-email") == "Email Booklets", "emailed once every booklet is graded"
        assert not me.query_selector(M + ".sc-qlist .dc-title"), "no GRADING label: it's part of Marks"
        mrow = " ".join(me.inner_text(M + ".sc-qlist [data-match]").split())
        assert mrow == "Booklet Matching 0 / 2 matched · 2 to check", mrow                         # first in the list, like a question
        me.click(M + "[data-match]"); me.wait_for_selector(".sc-book .sc-mcard")   # one booklet at a time
        assert not me.query_selector(".sc-book .gr-kind") and me.locator(".sc-mcard").count() == 1
        assert me.inner_text(".sc-book h2").startswith("Booklet 1") and "To Match" not in me.inner_text(".sc-book")
        assert me.inner_text(".sc-book .lt-req-meta") == "0 / 2 matched", me.inner_text(".sc-book .lt-req-meta")   # said once
        me.screenshot(path=f"{OUT}/scan-2c-matching.png", full_page=True)
        me.select_option("#sc-mwho", people[0]["num"]); me.click("[data-mok]")                 # Okay: the next one
        me.wait_for_selector(".sc-book h2:has-text('Booklet 2')", timeout=10000)
        assert me.evaluate(f"document.querySelector('#sc-mwho option[value=\"{people[0]['num']}\"]').disabled"), "taken: greyed out"
        assert not me.query_selector(".sc-book .lx-acts"), "no Open the Booklet or Stop: the path goes back"
        me.locator("#lt-path button", has_text="Exam Marker").first.click(); me.wait_for_selector(M + ".sc-scan-row")
        me.wait_for_selector(M + ".sc-qlist [data-match]:has-text('1 / 2 matched')", timeout=10000)
        me.screenshot(path=f"{OUT}/scan-2b-marked.png", full_page=True)
        rows = {r_.get_attribute("data-gq"): r_.inner_text().replace("\n", " ") for r_ in me.locator(M + ".sc-qlist [data-gq]").all()}
        print("  questions:", list(rows.values())[:4])
        assert rows["4"].endswith("1 / 2 read · 1 to check") and rows["8"].endswith("0 / 2 marked") and rows["1"].endswith("2 / 2 read"), rows
        assert not me.query_selector(M + "[data-assign]"), "no Assign Graders button: each question has its dropdown"
        me.wait_for_selector(M + "[data-gpk='8'] .pk-btn")
        me.click(M + "[data-gpk='8'] .pk-btn"); me.wait_for_selector(M + "[data-gpk='8'] .pk-pop")
        me.locator(M + "[data-gpk='8'] .pk-chk", has_text="Tia Marks").locator("input").check(); me.wait_for_timeout(500)
        me.screenshot(path=f"{OUT}/scan-2d-graders.png")
        me.keyboard.press("Escape"); me.wait_for_timeout(300)
        saved = me.evaluate(f"fetch('/api/scans?offering={off}&exam=midterm').then(r => r.json()).then(j => j.graders)")
        assert saved.get("8") and "Tia Marks" in me.inner_text(M + "[data-gpk='8']"), saved   # kept, and shown in its dropdown
        assert "Tia Marks" not in me.inner_text(M + "[data-gq='8']"), "the name is in the dropdown, not again in its line"
        assert me.locator(M + "[data-gq='1'] .kit-bar.done").count() == 1 and me.locator(M + "[data-gq='8'] .kit-bar:not(.done)").count() == 1   # each question's bar: full when it's done
        assert not me.query_selector(M + "#sc-fix, " + M + ".lx-sec, " + M + "[data-by]"), "no Fix Scans bar, Gradebook, Marked Booklets or By Booklet in it"
        h = me.evaluate(f"document.querySelector(`.sc-marker .sc-qlist .dc-threads`).clientHeight")
        assert h > 340, ("the Exam Marker shows every question, no box of its own to scroll", h)

        # A question the computer marks: check it against the scans, the answers it wasn't sure how to read, one at a time.
        me.click(M + "[data-gq='4']"); me.wait_for_selector(".sc-book h2")
        assert not me.query_selector(".sc-book .gr-kind"), "no gray caps line above the title"
        assert me.inner_text(".sc-book h2").startswith("Question 4") and me.locator(".sc-q").count() == 1, "one booklet at a time"
        assert me.locator(".sc-chip.on.check").count() == 1 and me.inner_text(".sc-gr-no h3").startswith("Booklet "), "its number, to refer back to"
        assert me.locator(".sc-gr-arrows [data-fixok]").count() == 1 and not me.locator(".sc-gr-arrows [data-bk]").count(), "Okay beside the arrows; Skip only when there's another unsure booklet"
        assert not me.locator(".sc-q .sc-qt:visible").count(), "no name: just the reading"
        me.screenshot(path=f"{OUT}/scan-3a-fix.png", full_page=True)
        assert me.evaluate("getComputedStyle(document.querySelector('.sc-fixing .sc-q')).borderTopWidth") == "0px", "no box around the answer"
        copy = me.locator(".sc-q .dz-field input").first                  # it read 64: fix it to 84, then Okay
        copy.fill("84"); me.click("[data-fixok]"); me.wait_for_timeout(900)
        side = " ".join(me.inner_text(".sc-gr-main").split())
        print("  question 4 checked:", side, "| booklets:", me.locator(".sc-chip").all_inner_texts())
        assert "Booklet " in me.inner_text(".sc-gr-no h3") and "2 / 2 read" in me.inner_text(".sc-gr-meta") and not me.locator(".sc-gr [data-fixok], .sc-gr-arrows .lt-btn").count(), side   # every one checked: no Okay, no Next Unsure
        assert me.locator(".sc-chip").count() == 2 and me.locator(".sc-chip.check").count() == 0
        assert "84" in me.evaluate("[...document.querySelectorAll('.sc-gr-main input')].map(i => i.value)"), "the fix is kept"
        me.screenshot(path=f"{OUT}/scan-3a-fixed.png", full_page=True)
        other = me.locator(".sc-chip:not(.on)").first.inner_text()
        me.keyboard.press("ArrowRight" if int(other) > int(me.locator(".sc-chip.on").inner_text()) else "ArrowLeft"); me.wait_for_timeout(200)
        assert me.locator(".sc-chip.on").inner_text() == other and "Read with confidence." in me.inner_text(".sc-gr-main"), "the arrow keys go between booklets"
        assert not me.query_selector(".sc-book .lx-ed-head .lt-btn"), "no Next Question, See Every Answer or Stop"
        me.locator("#lt-path button", has_text="Exam Marker").first.click(); me.wait_for_selector(M + "[data-gq='10']")
        me.click(M + "[data-gq='10']"); me.wait_for_selector(".sc-book [data-fixok]")
        me.click("[data-fixok]"); me.wait_for_timeout(300)                # a word nobody has typed yet: Okay says so
        assert me.locator(".sc-q").count() == 1
        print("  question 10 waits for the word")

        # A question marked by hand: the grader, every booklet's answer; the first student's gets full marks there.
        me.locator("#lt-path button", has_text="Exam Marker").first.click(); me.wait_for_selector(M + "[data-gq='8']")
        me.locator(M + "[data-gq='8']").click(); me.wait_for_selector(".sc-book .sc-q")
        assert "/questions/8" in me.evaluate("location.hash") and not me.query_selector(".sc-book .gr-kind")
        me.screenshot(path=f"{OUT}/scan-3b-question.png", full_page=True)
        print("  question 8:", me.inner_text(".sc-book .lt-req-meta"), "|", me.locator(".sc-q").count(), "answers to look at")
        assert me.locator(".sc-q").count() == 2
        me.locator(".sc-q").first.locator("[data-full]").click(); me.wait_for_timeout(600)
        assert me.locator(".sc-q").count() == 2 and me.locator(".sc-q.st-done").count() == 1, "the marked one stays, marked"
        assert not me.query_selector(".sc-book [data-qshow], .sc-book .sc-qwho, .sc-book .dc-title"), "no To Look At / All, no names, no Every Answer"

        # 3. Each booklet: mark what's left, then send.
        for n in (1, 2):
            me.evaluate(f"location.hash = '#/{off}/scans/midterm/{n}'")
            me.wait_for_selector(".sc-book .sc-q")
            if n == 1:
                me.screenshot(path=f"{OUT}/scan-4-booklet.png", full_page=True)
            print(f"3 booklet {n}:", me.inner_text(".sc-book h2"), "|", me.inner_text(".sc-book .lt-req-meta"))
            if "Unmatched" in me.inner_text(".sc-book h2"):   # not sure whose it is: the cover says, and they pick
                assert "XXXXXXXXXX" in me.inner_text(".sc-book .lt-req-meta")
                assert not me.locator("[data-cand]").count(), "no suggested students: just the dropdown"
                me.select_option("#sc-who", people[n - 1]["num"])
                me.wait_for_timeout(500)
                print("  whose: chosen", me.inner_text(".sc-book h2"))
            assert people[n - 1]["last"] in me.inner_text(".sc-book h2")
            me.screenshot(path=f"{OUT}/scan-4i-unsure-{n}.png", full_page=True)
            if n == 1:          # Question 8 by its rubric: each comment given sets the score (from zero); a note for the student
                q8 = lambda: me.locator(".sc-q[data-q='8']")
                for k in range(q8().locator("[data-rub]").count()):
                    q8().locator("[data-rub]").nth(k).click(); me.wait_for_timeout(500)
                assert q8().locator("[data-rub][aria-pressed='true']").count() == 2 and q8().locator(".sc-qh .sc-score input").input_value() == "3"
                q8().locator("[data-addn]").click(); me.wait_for_selector(".sc-q[data-q='8'] .sc-cnote-in")
                q8().locator(".sc-cnote-in").fill("Clear and complete."); q8().locator(".sc-cnote-in").press("Enter"); me.wait_for_timeout(400)
                q8().locator("[data-addc]").click(); me.wait_for_selector(".sc-q[data-q='8'] .sc-nd")
                q8().locator(".sc-nd").fill("0"); q8().locator(".sc-nt").fill("Good use of algebra")
                q8().locator("[data-csave]").click(); me.wait_for_timeout(900)
                assert q8().locator("[data-rub]").count() == 3 and q8().locator(".sc-qh .sc-score input").input_value() == "3"
                q8().locator(".sc-hist summary").click()                       # its edit history: who changed what, when
                hist = q8().locator(".sc-hist li").all_inner_texts()
                assert len(hist) >= 4 and "Gave +2 Adds them" in " ".join(hist) and "Note:" in " ".join(hist), hist
                q8().scroll_into_view_if_needed()
                me.screenshot(path=f"{OUT}/scan-4d-comments.png", full_page=True)
                pdf = me.request.get(srv.base.rstrip("/") + me.get_attribute(".sc-book a[href*='annotated']", "href"))
                assert pdf.ok and pdf.body()[:4] == b"%PDF"
                open(f"{OUT}/scan-4e-marked.pdf", "wb").write(pdf.body())
            if n == 2:          # picking their answer on the scan, and the two views of it
                assert not me.locator(".sc-q[data-q='1']").count(), "read with confidence: hidden until asked for"
                me.click("[data-sure]"); me.wait_for_selector(".sc-q[data-q='1']")
                q1 = lambda: me.locator(".sc-q[data-q='1']")                  # a wrong bubble; a person says they chose the right one
                assert q1().locator("[data-hot]").count() == 4 and q1().locator("[data-hot]:not(.right)[aria-pressed='true']").count() == 1
                q1().locator("[data-hot].right").click(); me.wait_for_timeout(700)           # two filled: wrong
                assert q1().locator("[data-hot][aria-pressed='true']").count() == 2 and q1().locator(".sc-qh .sc-score input").input_value() == "0"
                q1().locator("[data-hot]:not(.right)[aria-pressed='true']").click(); me.wait_for_timeout(700)   # the wrong one emptied
                assert q1().locator("[data-hot].right[aria-pressed='true']").count() == 1 and q1().locator(".sc-qh .sc-score input").input_value() == "2"
                assert not q1().locator(".sc-qh .sc-score").is_visible() and me.locator(".sc-q[data-q='8'] .sc-qh .sc-score").is_visible()   # scores: only where a person marks
                q1().screenshot(path=f"{OUT}/scan-4g-picked.png")
                q1().locator("[data-undo]").click(); me.wait_for_timeout(700)
                q2 = me.locator(".sc-q[data-q='2']")
                assert not q2.locator(".sc-cm, .sc-cap").count(), "a choice question: no comments, no note, no instructions"
                q2.screenshot(path=f"{OUT}/scan-4f-grader.png")
                assert me.locator(".lx-sec", has_text="Check What Was Read").count() and me.locator(".lx-sec", has_text="Mark by Hand").count()
                assert not me.locator("[data-view]").count()                     # one view: no Marked tab
            for _ in range(14):
                left = me.locator(".sc-q:not(.st-auto):not(.st-done)")
                if not left.count():
                    break
                q = left.first
                label = q.get_attribute("data-q")
                right_ = {"4": ["84"], "5": ["0.375"], "6": list("1101"), "7": ["3", "4"], "9(c)": ["30"]}
                if q.locator(".sc-rr[data-yes]").count():   # "Is this what it says?"
                    if n == 1 and label in right_:             # no: they type what it says (the right answer) in the copy
                        boxes = q.locator(":scope > .sc-pair .dz-field input")
                        for k, v in enumerate(right_[label]):
                            boxes.nth(k).fill(v)
                        boxes.nth(len(right_[label]) - 1).press("Enter")
                    else:
                        q.locator(".sc-rr[data-yes]").click()
                elif q.locator("[data-keep]").count():      # "Is there working worth part marks?" no
                    q.locator("[data-keep]").click()
                elif q.locator("[data-hotok]").count():     # "Which is their answer?": the bubbles on the scan
                    if n == 1:                              # the first student got it right: click the right ones
                        for _ in range(6):
                            off_ = q.locator("[data-hot].right[aria-pressed='false'], [data-hot]:not(.right)[aria-pressed='true']")
                            if not off_.count() or not q.locator("[data-hotok]").count():
                                break
                            off_.first.click(); me.wait_for_timeout(500)
                        if q.locator("[data-hotok]").count():
                            q.locator("[data-hotok]").click()
                    else:
                        q.locator("[data-hotok]").click()
                elif q.locator(".sc-bl [data-byes]").count():   # a blank of several the grader wasn't sure of: yes
                    q.locator(".sc-bl [data-byes]").first.click()
                elif q.locator(".sc-bl.st-manual .dz-field input").count():   # a blank of several with a word in it: they type just that one
                    f = q.locator(".sc-bl.st-manual .dz-field input").first
                    f.fill("Ottawa" if n == 1 else "Toronto"); f.press("Enter")
                    if n == 1:
                        me.screenshot(path=f"{OUT}/scan-4c-blanks.png", full_page=True)
                elif n == 1 or label == "8":
                    q.locator("[data-full]").click()
                else:
                    q.locator("[data-zero]").click()
                me.wait_for_timeout(450)
            me.wait_for_function("document.querySelector('.sc-book .lt-req-meta').textContent.includes('finished')")
        typed = me.locator(".sc-q", has_text="typed")
        print("  typed readings:", typed.count())
        me.screenshot(path=f"{OUT}/scan-5-finished.png", full_page=True)
        me.locator("#lt-path button", has_text="Exam Marker").first.click()         # back to Grading: the marks go in by themselves,
        me.wait_for_selector(M + "#sc-replace", timeout=15000)   # but not over the different ones there
        print("  differ:", me.inner_text(M + ".sc-looks"))
        assert me.inner_text(M + "#sc-email") == "Email 2 Booklets" and not me.is_disabled(M + "#sc-email"), (me.inner_text(M + "#sc-email"), me.is_disabled(M + "#sc-email"))
        me.click(M + "#sc-replace")
        me.wait_for_selector(".lt-modal [data-yes]")
        print("  asks:", me.inner_text(".lt-modal h2"))
        me.click(".lt-modal [data-yes]")
        me.wait_for_timeout(1500)
        me.screenshot(path=f"{OUT}/scan-6-sent.png", full_page=True)
        book = json.loads(srv.text("priv", f"{off}/grades.json"))
        got = {s["num"]: book["marks"][s["num"]]["mt"] for s in people}
        print("  in the gradebook:", got)
        assert got[people[0]["num"]] == {"pts": 22}, got
        assert got[people[1]["num"]]["pts"] < 22
        shown = me.evaluate(f"window.Lectern.tools.grades.api.book().marks[{json.dumps(people[0]['num'])}].mt")
        assert shown == {"pts": 22}, ("the gradebook open here shows the marks just sent", shown)

        # Students can get their marked booklet: ticked and saved in the gradebook, then a student, signed in to the
        # course page, has theirs emailed to them (email recorded instead of sent).
        import re
        from server import mailer
        os.environ["LECTERN_SMTP_HOST"] = "smtp.example.org"
        outbox = []
        real_deliver = mailer.deliver
        mailer.deliver = lambda to, subject, body, reply_to=None, cfg=None: (outbox.append({"to": to, "subject": subject, "files": [f[0] for f in getattr(body, "files", None) or []], "body": str(body)}), "")[1]
        try:
            me.locator("#lt-path button", has_text="Test 1").first.click(); me.wait_for_selector(G + ".editor[data-eval='mt'] [data-relb]", timeout=15000)
            me.check(G + ".editor[data-eval='mt'] [data-relb]")
            me.keyboard.press("Control+s"); me.wait_for_timeout(2500)
            ev = next(e for e in json.loads(srv.text("priv", f"{off}/grades.json"))["evals"] if e["id"] == "mt")
            assert ev.get("booklets") is True and ev.get("released") is True, ev
            st = people[0]; email = st["f"]["email"].lower() if st.get("f", {}).get("email") else st["email"].lower()
            sc = b.new_context(viewport={"width": 1360, "height": 900}); block_cdns(sc)
            H = {"X-Lectern": "1", "Origin": srv.base.rstrip("/")}
            hub = srv.base + f"api/hub/chandra/demo101/{t}"
            assert sc.request.post(hub + "/code", data={"email": email}, headers=H).ok
            code = re.search(r"\b(\d{8})\b", [m for m in outbox if m["to"] == email and "code" in m["subject"]][-1]["body"]).group(1)
            assert sc.request.post(hub + "/verify", data={"email": email, "code": code}, headers=H).ok
            outbox.clear()
            sp = sc.new_page(); sp.on("pageerror", lambda e: errors.append(f"student: {e}"))
            sp.goto(srv.base + f"c/chandra/demo101/{t}/#evaluation/mt")
            try:
                sp.wait_for_selector("[data-booklet]", timeout=20000)
            except Exception:
                sp.screenshot(path=f"{OUT}/scan-7-fail.png"); print("  page:", sp.url, sp.inner_text("body")[:600]); raise
            sp.locator("[data-booklet]").scroll_into_view_if_needed(); sp.screenshot(path=f"{OUT}/scan-7-student.png")
            sp.click("[data-booklet]")
            sp.wait_for_selector(".ec-bk-st:not([hidden])", timeout=60000)
            said = sp.inner_text(".ec-bk-st")
            print("  student:", said)
            assert said.startswith(f"Sent to {email}") and sp.inner_text("[data-booklet]") == "Emailed", said
            assert len(outbox) == 1 and outbox[0]["to"] == email and outbox[0]["files"][0].endswith(".pdf"), outbox
            sp.screenshot(path=f"{OUT}/scan-7b-student-sent.png")
            sc.close()
        finally:
            mailer.deliver = real_deliver
        b.close()
    assert not errors, errors
    print("flow_scans: OK")


if __name__ == "__main__":
    main()
