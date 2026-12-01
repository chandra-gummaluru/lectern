"""Gradebook: a mark typed in place; the table scrolls sideways (the wheel over its heads too).
Run: python tests/browser/flow_cellst.py"""
import os, sys
sys.path.insert(0, os.path.dirname(__file__))
src = open(os.path.join(os.path.dirname(__file__), "flow_fx.py")).read().split("def main")[0]
exec(src)
from flow_links import ev

def main():
    import json
    from playwright.sync_api import sync_playwright
    book = {"format": "grade-builder/1", "course": {"code": "CSC258", "term": "Fall 2026"},
            "evals": [ev("a1", "Assignment", "Assignment", "A1", "assignment", 50), ev("fe", "Final Exam", "Final Exam", "FE", "test", 50)], "groups": [],
            "students": [{"num": "1", "first": "Maya", "last": "Castillo", "f": {}}, {"num": "2", "first": "Ken", "last": "Ito", "f": {}}],
            "marks": {"1": {"a1": {"pts": 8}}, "2": {"a1": {"missed": True}}}, "overrides": {}}
    gh = Walkthrough()
    gh.add(Repo("chandra-gummaluru/courses-private", True, {"csc258/f26/grades.json": json.dumps(book)}))
    gh.add(Repo("chandra-gummaluru/courses", False, {"README.md": "x"}))
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch(); ctx = b.new_context(viewport={"width": 1360, "height": 900}); gh.attach(ctx)
        ctx.route("https://cdnjs.cloudflare.com/**", lambda r: r.abort()); ctx.route("https://fonts.googleapis.com/**", lambda r: r.abort())
        page = ctx.new_page(); page.on("pageerror", lambda e: errors.append(str(e))); page.goto(BASE)
        page.evaluate("""() => { sessionStorage.setItem('lectern.github', JSON.stringify({access_token:'tok', refresh_token:'r', expires_at: Date.now()+8*3600e3})); localStorage.setItem('lectern.repos', JSON.stringify({priv:'chandra-gummaluru/courses-private', pub:'chandra-gummaluru/courses'})); }""")
        G = "[data-lt-tool='grades'] "
        page.goto(BASE + "#/csc258/f26/gradebook"); page.reload(); page.wait_for_timeout(2500)
        # a mark typed in place; the wheel over the heads scrolls the table sideways
        page.fill(G + "input.mk[data-s='2'][data-e='fe']", "6"); page.keyboard.press("Tab"); page.wait_for_timeout(300)
        assert page.input_value(G + "input.mk[data-s='2'][data-e='fe']") == "6"
        page.set_viewport_size({"width": 480, "height": 700}); page.wait_for_timeout(300)
        sc = G + ".bk-scroll"
        print("scroll:", page.evaluate(f"(() => {{ const s = document.querySelector(\"{sc}\"); return [s.scrollWidth, s.clientWidth, getComputedStyle(s).overflowX]; }})()"))
        page.hover(G + ".bk-grid thead th.c-grade"); page.mouse.wheel(0, 300); page.wait_for_timeout(300)
        left = page.evaluate(f"document.querySelector(\"{sc}\").scrollLeft"); print("scrollLeft after wheel:", left); assert left > 0
        page.screenshot(path=f"{OUT}/230-book-scrolled.png")
        b.close()
    print("\n".join(errors) or "no page errors")

if __name__ == "__main__":
    main()
