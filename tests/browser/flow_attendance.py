"""Attendance at a test, end to end against the real server (harness.Server), with a fake camera.

1. The owner opens the Midterm in Evaluations and clicks Take Attendance on session 1 (its Sessions row). The camera
   (a made-up printed student card, played as a fake video) is read in the browser (OCR) and matched to
   the class list: they confirm it's Maya, and the same card read again says she's already in.
2. A TA, on a phone, takes attendance for the same session and enters Zoë by hand (the best match for "ng");
   Maya, already in, can't be entered twice.
3. Back in the owner's editor: session 1's row says "2 students"; on the attendance page, who scanned how many, and
   taking the TA's scanning out takes Zoë out.

    python tests/browser/flow_attendance.py
Asserts as it goes; screenshots in shots/.
"""
import json, os, sys, tempfile
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
sys.path.insert(0, HERE); sys.path.insert(0, ROOT)
from playwright.sync_api import sync_playwright
from harness import Server, OUT, block_cdns

MAYA = {"num": "1009876543", "first": "Maya", "last": "Castillo", "f": {"email": "maya@mail.utoronto.ca"}}
ZOE = {"num": "1001234567", "first": "Zoë", "last": "Ng", "f": {"email": "zoe@mail.utoronto.ca"}}


def book():
    with open(os.path.join(ROOT, "sample-data/demo-courses-private/csc258/f26/grades.json"), encoding="utf-8") as f:
        b = json.load(f)
    b["fields"] = {"idLabel": "Student number", "custom": [{"id": "email", "label": "Email"}]}
    b["students"] = [MAYA, ZOE]
    for e in b["evals"]:
        if e["id"] == "mt":
            e["title"] = "Midterm Test"
    return b


def card_video(p, path):
    """A printed student card (name and number, as the real ones have), as an MJPEG file Chromium can use
    for a fake camera: the same JPEG frame, over and over."""
    b = p.chromium.launch(); pg = b.new_page(viewport={"width": 640, "height": 480})
    pg.set_content(f"""<body style="margin:0;background:#fff;display:flex;align-items:center;justify-content:center;height:480px">
      <div style="font:600 34px Arial,sans-serif;line-height:1.5;color:#000;padding:30px;border:3px solid #000;border-radius:16px">
        STUDENT CARD<br>{MAYA['first']} {MAYA['last']}<br>{MAYA['num']}</div></body>""")
    frame = pg.screenshot(type="jpeg", quality=90); b.close()
    with open(path, "wb") as f:
        for _ in range(60):
            f.write(frame)


def main():
    errors = []
    video = os.path.join(tempfile.mkdtemp(prefix="lectern-cam-"), "card.mjpeg")
    with Server() as srv, sync_playwright() as p:
        card_video(p, video)
        owner = srv.account()
        sam = srv.account(email="sam@utoronto.ca", name="Sam Patel", handle="sam", admin=False)
        srv.user = owner
        from server import db
        db.run("INSERT INTO members (owner_id, offering, user_id, role, added) VALUES (?, 'csc258/f26', ?, 'ta', 0)", (owner["id"], sam["id"]))
        with open(os.path.join(ROOT, "sample-data/demo-courses/csc258/f26/course.json"), encoding="utf-8") as f:
            srv.put("pub", {"csc258/f26/course.json": f.read()})
        srv.put("priv", {"csc258/f26/grades.json": json.dumps(book())})
        b = p.chromium.launch(args=["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", f"--use-file-for-fake-video-capture={video}"])

        # 1. The owner takes attendance with the camera.
        ctx = b.new_context(viewport={"width": 1360, "height": 900}, permissions=["camera"]); block_cdns(ctx)
        me = ctx.new_page(); me.on("pageerror", lambda e: errors.append(f"owner: {e}"))
        srv.sign_in(me, hash="#/csc258/f26/evaluations")
        me.wait_for_selector("[data-lt-tool='grades'] .erow")
        me.locator("[data-lt-tool='grades'] .erow", has_text="Midterm").first.click()
        G = "[data-lt-tool='grades'] "
        me.wait_for_selector(G + ".ss-box [data-at-all]"); me.wait_for_timeout(600)
        assert not me.locator(G + "h3.ed-sec", has_text="Attendance").count(), "no Attendance section: it's on the Sessions rows"
        assert me.inner_text(G + ".ss-box [data-at-all]").strip() == "Take Attendance" and not me.query_selector(G + ".ss-row .ss-atb"), "one Take Attendance, in the Sessions list's top row"
        me.locator(G + ".ss-box").screenshot(path=f"{OUT}/att-1-overview.png")
        me.click(G + ".ss-box [data-at-all]"); me.wait_for_selector(".at-ws #at-go"); me.click("#at-go"); me.wait_for_selector("#at-hand")
        assert me.inner_text(".at-sh h2").strip() == "Session 1", me.inner_text(".at-sh h2")
        if os.path.isdir(os.path.join(ROOT, "static/vendor/tesseract")):   # the card reader (not in every checkout)
            me.wait_for_selector(".at-panel.ask", timeout=60000)   # reading the card (OCR) takes a moment
            who = me.inner_text(".at-panel.ask h3"); print("1 the camera read:", who); me.screenshot(path=f"{OUT}/att-2-ask.png")
            assert "Castillo" in who, who
            me.click(".at-panel [data-yes]"); me.wait_for_selector(".at-panel.ok")
            me.wait_for_selector(".at-panel.bad", timeout=30000)   # the same card, read again
            again = me.inner_text(".at-panel.bad .at-why"); print("  read again:", again); me.screenshot(path=f"{OUT}/att-3-already.png")
            assert "already" in again.lower(), again
            me.click(".at-panel [data-next]")
        else:
            print("1 (no static/vendor/tesseract here: Maya entered by hand)")
            me.click("#at-hand"); me.fill("#at-q", "cast"); me.wait_for_selector("#at-best h3"); me.keyboard.press("Enter"); me.wait_for_selector(".at-panel.ok")

        # 2. A TA, on a phone, enters a student by hand.
        c2 = b.new_context(viewport={"width": 420, "height": 860}, permissions=["camera"]); block_cdns(c2)
        ta = c2.new_page(); ta.on("pageerror", lambda e: errors.append(f"ta: {e}"))
        srv.sign_in(ta, email="sam@utoronto.ca", hash="#/~chandra/csc258/f26/evaluations")
        ta.locator(G + ".erow", has_text="Midterm").first.click(); ta.wait_for_selector(G + ".ss-box [data-at-all]")
        ta.click(G + ".ss-box [data-at-all]"); ta.wait_for_selector(".at-ws #at-go"); ta.click("#at-go"); ta.wait_for_selector("#at-hand"); ta.wait_for_timeout(1500)
        ta.click("#at-hand"); ta.fill("#at-q", "ng"); ta.wait_for_selector("#at-best h3")
        assert "Ng" in ta.inner_text("#at-best"), ta.inner_text("#at-best")
        ta.keyboard.press("Enter"); ta.wait_for_selector(".at-panel.ok"); ta.screenshot(path=f"{OUT}/att-4-hand.png")
        print("2 the TA entered:", ta.inner_text(".at-panel.ok").replace("\n", " / "))
        ta.wait_for_timeout(1500); ta.click("#at-hand"); ta.fill("#at-q", "cast"); ta.wait_for_selector("#at-best h3")
        assert ta.is_disabled(".at-panel [data-yes]"), "Maya's already in: no second entry"
        ta.click(".at-panel [data-cancel]")
        ta.locator("#lt-path button", has_text="Midterm").first.click(); ta.wait_for_selector(G + ".ss-box [data-at-all]")   # leaving ends the TA's scanning

        # 3. The owner: session 1's row says how many students (who's present is on the attendance page); there, who
        #    scanned how many, and taking the TA's scanning out takes Zoë out.
        me.go_back(); me.wait_for_selector(G + ".ss-row[data-at-slot='e'] .ss-count"); me.wait_for_timeout(1500)
        cnt = me.inner_text(G + ".ss-row[data-at-slot='e'] .ss-count")
        print("3 session 1:", cnt); me.locator(G + ".ss-box").screenshot(path=f"{OUT}/att-5-sessions.png")
        assert cnt == "2 students", cnt
        me.click(G + ".ss-box [data-at-all]"); me.wait_for_selector(".at-ws #at-takers .at-taker"); me.wait_for_timeout(500)
        takers = me.inner_text("#at-takers"); print("  taking attendance:", takers.replace("\n", " | "))
        assert "You" in takers and "Sam Patel" in takers and me.inner_text("#at-tot") == "2", takers
        me.locator("#at-takers [data-out]").last.click(); me.wait_for_selector(".lt-modal [data-yes]"); me.click(".lt-modal [data-yes]"); me.wait_for_timeout(1500)
        print("  after taking Sam's out:", me.inner_text("#at-tot"), "present"); me.screenshot(path=f"{OUT}/att-6-deleted.png")
        assert me.inner_text("#at-tot") == "1"

        # 4. The attendance page: the Session's students, absent first; Mark as Present puts Zoë back; Mark as absent takes her out.
        me.wait_for_selector(".at-ws .at-list .kit-row"); me.wait_for_timeout(500)
        rows = lambda: me.eval_on_selector_all(".at-list .kit-row", "e => e.map(r => r.querySelector('.kit-row-t').textContent + ': ' + r.querySelector('.kit-row-r').innerText.replace(/\\n/g, ' '))")
        print("4 the attendance page:", rows(), "|", me.inner_text(".at-big").replace("\n", " "))
        assert rows()[0].startswith("Ng, Zoë") and "Absent" in rows()[0] and "Present" in rows()[1], rows()
        assert me.inner_text("#at-sn") == "Session 1" and "Sam Patel" not in me.inner_text("#at-takers")
        me.screenshot(path=f"{OUT}/att-7-page.png")
        me.click(".at-list [data-present]"); me.wait_for_selector(".at-list [data-present]", state="detached")
        print("  marked present:", rows()); assert all("Present" in r and "Absent" not in r for r in rows()), rows()
        assert me.inner_text("#at-tot") == "2"
        me.locator(".at-list [data-absent]").first.click(); me.wait_for_selector(".at-list [data-present]")
        me.click("#at-seg [data-v='out']"); me.wait_for_timeout(200); assert len(rows()) == 1, rows()
        me.screenshot(path=f"{OUT}/att-8-absent.png")
        me.click("#at-go"); me.wait_for_selector("#at-done"); me.screenshot(path=f"{OUT}/att-9-scanner.png")
        me.click("#at-done"); me.wait_for_selector(".at-ws"); print("  done scanning: back to the page")
        b.close()
    assert not errors, errors
    print("flow_attendance: OK")


if __name__ == "__main__":
    main()
