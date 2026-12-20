# Lectern: technical reference

The details behind Lectern: how it's set up and deployed, how accounts and security work, where files are kept, and how the code is put together. For an overview of what Lectern does, see the [README](../README.md).

## A new Lectern, in one go

On a server (or your own computer), with Python 3 and git:

```
git clone https://github.com/chandra-gummaluru/lectern.git ~/apps/lectern
~/apps/lectern/new-lectern.sh
```

`new-lectern.sh` makes a Python environment (`.venv` in the folder; `LECTERN_VENV=~/venvs/cenv ./new-lectern.sh` uses one you have), installs what Lectern needs, then runs **`python app.py setup`**, which asks:

1. **Where it lives:** its public address (e.g. `https://lectern.changapp.net/`), whether HTTPS is handled in front of it (a Cloudflare Tunnel or nginx: almost always yes), its port and institution.
2. **Email** (optional): an SMTP login, and sends a test email. (It can also be set up later, in Lectern settings.)
3. **The first admin:** an email. The Lectern account with that email becomes an admin; with no account yet, it prints an invitation link that makes one, as an admin.

It writes `.env` (readable only by you), checks that Lectern answers the way visitors will reach it (a redirect loop or a missing package shows up here, not in a browser), and says how to start it and point a tunnel at it. Run `python app.py setup` again any time to change a setting: Enter keeps each one.

Then start it with `python app.py` (under tmux or systemd on a server), make your account (the link), turn on two-factor sign-in, and invite people from Lectern settings (the account menu).

## Run it

On your own computer, without the questions:

```
pip install -r requirements.txt
python app.py admin you@utoronto.ca
python app.py
```

It prints an invitation link: open it to create your Lectern account, as an admin: your name, the address for your course pages (e.g. `chandra` → `/p/chandra/csc258/f26/info.html`) and a password. Lectern opens at <http://localhost:5003/> (`--port` or `LECTERN_PORT` changes the port). Turn on two-factor sign-in (Your account) to open Lectern settings and invite others.

To try password resets without SMTP, start it with `LECTERN_PRINT_EMAILS=1`: emails are then printed to the server's log instead of sent (never do this on a real server: they carry sign-in links).

## Lectern settings (for admins)

In Lectern's account menu, for admins only (`#/settings`, `settings.js`, its API in `admin.py`). Until December 2026 this was a separate admin panel at `/admin`, with accounts and a sign-in of its own: `/admin` now leads here, and each of its admins became the admin flag on the Lectern account with the same email (`db.py`, once).

- **An admin is a Lectern account marked admin** (`users.is_admin`). On the server, `python app.py admin you@example.com` marks the account with that email, or prints an invitation link that makes one as an admin; `python app.py admin --remove you@example.com` takes it off. In Lectern settings, an admin can make another account an admin, or stop one being one, never their own.
- **Two-factor sign-in has to be on** for Lectern settings to open (the server checks; without it they say so and point to Your account).
- **In Lectern settings:** invite people to make Lectern accounts; see every account; sign one out everywhere, let it try again after wrong passwords, turn off its two-factor sign-in (a lost phone), turn it off or back on, delete it, or make it an admin; set up email (SMTP). Turning anything off, deleting an account, making or removing an admin and changing the email settings need the admin's password again (wrong ones count towards the account's lock). An admin can't turn off, delete or un-admin their own account: another admin, or the server, can.
- **Deleting an account** needs its email typed out too. It signs them out, takes their course pages offline, and ends their teaching teams. Their files aren't erased: they're moved to `data/deleted/<when>-<handle>/` (with an `account.json` saying whose) for whoever runs the server to remove when sure, and their page address is never given to anyone else.
- **Email** set up in Lectern settings is kept in the database (the SMTP password encrypted with the server's key) and used instead of `.env`'s. Saving sends a test email to the admin first; nothing is saved unless it goes through.

## Accounts and security

- **Invite-only.** There's no public sign-up. An admin invites each person by email from Lectern settings (or an instructor, to a teaching team); the link works once, for 7 days.
- **Passwords** are hashed with **argon2id** (salted, memory-hard) and never stored, logged or sent anywhere else. They travel only inside HTTPS: Lectern refuses to take a password over plain HTTP anywhere but `localhost`, and redirects HTTP to HTTPS. New passwords need at least 12 characters and can't be a very common one or contain your email or name (NIST SP 800-63B: length, not symbol rules).
- **Two-factor sign-in** (optional, recommended): any authenticator app (TOTP, RFC 6238). Each code works once. Ten one-time **recovery codes** for when the phone isn't there. Secrets are encrypted at rest (AES-256-GCM); recovery codes are stored only as keyed hashes. Swapping in a new app, or making new recovery codes, needs a current code too. An admin can turn it off for someone who lost their phone, from the admin panel.
- **Sessions** are server-side: the browser holds only a random 256-bit value in an `HttpOnly`, `Secure`, `SameSite=Lax` cookie (`__Host-lectern`), and the server keeps only its SHA-256. A session ends after 12 hours unused or 7 days at most (`LECTERN_SESSION_IDLE_HOURS`, `LECTERN_SESSION_DAYS`), at sign-out, when the password changes (every other device) or is reset (all of them). **Your account** lists where you're signed in, and signs any of them out. If a session ends while you're working, Lectern asks you to sign in again in a window, and nothing unsaved is lost.
- **Guessing** is slowed down: each address and each email has a limit, and after 5 wrong passwords or codes in a row an account waits (30 s, then 1, 2, 4… up to 15 minutes). A browser that has signed in to the account before isn't held up by that wait, so nobody can lock you out by guessing. A wrong email and a wrong password look exactly the same (message, timing and waiting), as does "forgot password" for an email with no account.
- **Forgotten passwords:** a link by email, good for an hour, once. With two-factor on, the reset needs a code (or a recovery code) as well. Every device is signed out, and you get an email whenever your password or two-factor sign-in changes.
- **Requests** that change anything must come from Lectern's own page (a custom header, the `Origin` and `Sec-Fetch-Site` checks, and SameSite cookies), so other sites can't act as you. Lectern's pages send a strict Content-Security-Policy (no inline scripts, no framing), `X-Content-Type-Options`, `Referrer-Policy` and, over HTTPS, HSTS.
- **Your files** are yours: each account sees only its own. Every version a save replaces or deletes is kept (in `history/` on the server), so a mistake or a deleted course offering can be got back by whoever runs the server. Each account has a space limit, kept versions included (`LECTERN_QUOTA_MB`, default 2048).
- **Published course pages** (`/p/<handle>/…`) are served in a sandbox (`Content-Security-Policy: sandbox`): their scripts run, but in an origin of their own, with no access to Lectern or your session. For more separation still, serve them from another address (`LECTERN_PAGES_URL`, e.g. `https://pages.lectern.changapp.net/`, pointing at the same server's `/p/`).

## Deploying (lectern.changapp.net)

Lectern must be served over **HTTPS**. Behind nginx (or another proxy) that handles HTTPS:

1. Run it on the same machine, listening only on `127.0.0.1` (the default), e.g. `gunicorn -w 2 -b 127.0.0.1:5003 app:app` or `python app.py`. Nothing should reach it except through the proxy. (`python app.py` is Flask's own server, fine for a small class; gunicorn copes better with a crowd.)
2. In nginx, pass `X-Forwarded-For $remote_addr` and `X-Forwarded-Proto $scheme`, and redirect HTTP to HTTPS.
3. In `.env` beside `app.py` (copy `.env.example`): **`LECTERN_APP_URL=https://lectern.changapp.net/`** (required: links in emails use only this address, and requests for any other host name are refused) and `LECTERN_BEHIND_PROXY=1`.
4. Fill in the `LECTERN_SMTP_…` settings (any SMTP login; for Gmail, an app password), so invitations, password resets and students' receipts are emailed.
5. `python app.py admin you@utoronto.ca`: open the link it prints (or, with an account already, sign in), turn on two-factor sign-in, and invite people from Lectern settings.

**Back up** the data folder (`LECTERN_DATA_DIR`, default `data/` beside `app.py`): `lectern.db` (accounts), `files/` (everyone's courses), `history/` (old versions) and `secret.key`. Without `secret.key` (or `LECTERN_SECRET_KEY`, if you set one), two-factor secrets and recovery codes can't be checked. The folder is in `.gitignore`: never commit it.

**Embedding a course page in Quercus:** in a Quercus page's HTML editor, `<iframe src="https://lectern.changapp.net/c/<handle>/<course>/<term>/" width="100%" height="900" style="border:0"></iframe>`. Course pages (`/c/…`) may be framed by `https://q.utoronto.ca` and `https://utoronto.instructure.com` (`LECTERN_EMBED_FROM` replaces that list); Lectern's own pages can't be framed anywhere. Inside the frame, only what's open to visitors works (nothing, or with **Allow auditing** the Activities); signing in needs the page opened on its own, since browsers don't send Lectern's cookie inside another site's frame.

**Heavy traffic.** Lectern limits how often each person (and each address) can sign in, ask for codes, post, vote and send requests, and it runs at most `LECTERN_PASSWORD_SLOTS` (default 4) password checks at once: each takes 64 MiB, so a flood of sign-in tries can't use up the server's memory (beyond that, people are asked to try again in a moment). These limits are kept in memory, so a restart resets them (students' daily code caps are in the database and survive it). Behind a Cloudflare Tunnel, the server's own address stays hidden and Cloudflare absorbs floods; for a further layer, add a Cloudflare rate-limiting rule for `/api/auth/` and `/api/admin/login` (e.g. 20 requests a minute per address).

Other settings: `LECTERN_INSTITUTION` (under the wordmark; default "University of Toronto"), `LECTERN_LEARN_MORE` (the splash's "Learn more" link; hidden when unset), `LECTERN_MAX_UPLOAD_MB` (one save, default 64).

## Teaching teams

Each course offering has a **Teaching Team** (on its page). Its owner, the account whose files it's in, adds people by email, as:

- **Instructor:** everything the owner can do with that offering: its course page, evaluations, gradebook, exams, accommodation requests, and its team. They can't remove the owner.
- **TA:** sees the gradebook (marks, grades, students) and the evaluations and exams, and **enters marks**. A TA can't change evaluations, students, settings, exams or the course page, can't see students' accommodation requests, and can't change the team (but can leave it). The server enforces this: from a TA's save it takes only the marks (and no more than 25 cleared at once), and Lectern tells a TA before saving if anything else would be undone.

Adding someone emails them a link (or, without SMTP, shows it to send yourself). They join only once they accept: by signing in, or, new to Lectern, by making an account then and there, which is how a TA gets an account without an admin. To allow that only for your institution's addresses, set `LECTERN_TEAM_DOMAINS=utoronto.ca` (setup asks). A link works once, for 7 days, and stops working if whoever sent it leaves the team. Offerings shared with you are on your Home, marked with the owner's name and your role, at addresses like `#/~chandra/csc258/f26`.

Two people saving the same gradebook at once: the second is told it changed and can replace it or reopen it, as before. (Replacing overwrites the other's marks; reopen instead when in doubt.)

## Accommodation requests

In **Evaluations**, each evaluation has an **Accommodations** section. Its standard accommodation is its own policy for missed work (its makeups, and where its weight moves), so there's nothing to type. Choose **Students must request the standard accommodation** (it then applies only once you approve), **Students can request an alternate accommodation**, and a **Request By** date and time (the same calendar as the evaluation's date). With either kind of request on, the course page shows **Request Accommodation** beside that evaluation (in its week and in the marking scheme). The course page has them once the gradebook is saved.

Students ask on the course page itself, signed in with the code it emails them (so only the student can ask in their own name). They also give their identifier, first and last name, which must match the class list. Then they ask for the standard accommodation or describe an alternate one; it's listed on that evaluation's page on the course page (its Accommodations or Remark Requests list), and opens there as a thread (`#myrequest/<id>`). After the request-by time, the course page says the deadline has passed.

Requests go in your private files, `csc258/f26/accommodations.json`. The offering's **Accommodations** page lists them; **Approve** or **Reject** (with an optional note) saves the decision and emails the student. A student who needs something else makes another request (up to 10 per evaluation).

**Alternate sittings.** A test's `sittings` in `grades.json` (`[{id, date, time, where, room, place, cap}]`, edited as Accommodations rows under Sessions in Grades) are other times and places to write it; the course page lists them with its date (`schemeOf` publishes them). A student asks for one with Request Accommodation (a request of kind `sitting`, with `sitting` and `sittingText`); approved, they're in it (`accommodations.in_sitting`), the email says when and where, and the test's page shows them theirs. A full sitting (`cap`) takes no more requests, and approving past it needs `over` (Lectern asks first). An instructor can put a student in one (`POST /api/accommodations/assign`: an approved request with `addedBy`); rejecting it takes them out. Any evaluation but an assignment or project can have them (`sittings_of`). **Sessions** in Grades (`sessionsHTML`/`mountSessions` in grade-builder.html) shows one numbered list: the evaluation's own date (everyone), then `e.dates` rows (some sections, picked like an announcement's audience), then `e.sittings` (Accommodations), each with its student count; picking Accommodations on a sections row turns it into a sitting and back. Caps are no longer shown there but are still enforced. An assignment's or project's list is **Due Dates** (release to due) with no Accommodations rows.

Optional: `LECTERN_TIMEZONE` (request deadlines; default `America/Toronto`).

## The course hub

Each offering's course page is served by Lectern in tabs at `/c/<handle>/<course>/<term>/`: **This week** (it opens here), **Announcements**, **Activities**, **Evaluations**, **About** and **My accommodations**.

- **Nothing is made on the course page itself.** Each part of it comes from a part of the offering in Lectern, read live: Activities (`lectures.json`), Announcements (`announcements.json`, each in the week of its date), Evaluations (the gradebook: weights, dates, files and links), the Teaching Team (each person's activities, when they're available to chat, and contact details: `team.json`), and the title and description (`about.json`), which are under the course code on the offering's page. The code, term and school are the offering's (its folder, and `LECTERN_INSTITUTION`). About shows the description, the teaching team, and the gradebook's course rules that its **Grade Settings** choose to show.
- **The calendar** (`static/js/calendar.js`): a week of the sections' meetings (`groups.json`) and the team's times to chat (`team.json`'s `office` times). On the offering's page, under its cards, an instructor clicks a meeting and, in a panel at the calendar's right side, moves or cancels it for that week (Put It Back undoes it), or adds a one-off; the week shows the change as it's made, each optionally announced (a new item in `announcements.json`, then the announcement email). The changes are kept in `<course>/<term>/calendar.json` (`changes`: `{ref, date, kind: cancel|move, to}`, a meeting named `g:<section>:<time>` or `p:<person>:<time>`; `events`: one-offs). The course page's Home gets them as `about.calendar` (`server/hub.py`, `calendar_of`) and shows them in This Week and in the week's calendar (the same module draws it), a student's own sections in yellow.
- **Scheduled.** An announcement dated later than now isn't on the course page until its date and time, and an assignment's files and links aren't there until its release date (a student's section's own, if it has one; for visitors, once every section's has passed). Likewise an activity's files and links wait for its **Show Files From** date and time (`release`, `releaseTime` on its card in `lectures.json`); until then the course page says "Files from …" instead of "Files coming soon". The teaching team, in Lectern, sees them all along. Uploaded files are public files, so only their buttons wait: someone with a file's address can still open it. Times are the course's (`LECTERN_TIMEZONE`). Lectern lists such an announcement as "Scheduled for …". Its email, if ticked, waits in `announcement_mail` and goes out when it's posted (`classmail.send_due`, every 30 seconds in a background thread that starts with the server's first request), as the announcement is then: edited, it goes out edited; moved, it waits; deleted or unticked, it doesn't go out; from someone no longer on the team, it's dropped. Each is claimed before it's sent, so it goes out once even with several workers.
- The **Course Page** card (the offering's page, the last of its eight cards) opens the course page itself in a new tab; Lectern's course page editor has a preview (**Preview** shows a visitor's view), a link to the live page, and a link to the live page.
- **Who sees the course page.** Every part is for signed-in people; a visitor gets the course's title and code and a Sign in button (`hub.visibility`: every tab `signed-in`, so the API sends no tab's data). **Allow auditing** (a tick box in the offering's **Course Page** section, `pagePart` in `lectern.js`; saved as `"audit": true` in `about.json`, read by `hub.auditing`) makes Activities public: a visitor, signed in or not, gets the Activities and nothing else (the API also says `audit`). Uploaded files are public files either way: someone with a file's address can open it. The teaching team's **See it as a visitor** shows exactly this.
- **Lite course page** (the same section; `"lite": true` in `about.json`, read by `hub.lite`): only Announcements and Activities (and This week), public, with no signing in anywhere: Evaluations, About and My requests are `off` (`hub.LITE_OFF`), there's no Sign in button or discussion (`sign_in_shown` is false), a signed-in student is treated as a visitor, the sign-in page redirects to the course page, and the code, requests' and booklet APIs refuse (404). The teaching team gets an **Open in Lectern** button where the view switch would be. Allow auditing is greyed out (there's nothing more to open). Lectern itself is unchanged: the gradebook and the rest are still there for the team.
- It's saved as `course.json` (an older page, only `info.html`, opens and becomes one when saved). Its published address (`/p/<handle>/<course>/<term>/` or `…/info.html`) leads to the hub once it has a `course.json`, and `course.json` itself is never served from `/p/`.
- **Signed in** means the offering's owner and teaching team (their Lectern accounts), and its students: each signs in to that course's page with their email and a one-time code it emails them (the course page's own **Sign in**, `/c/<handle>/<course>/<term>/sign-in`). That needs email set up on the server. Staff see a bar on the hub with **See it as a visitor** (`?as=public`).

## Students

- **The offering's Students card is the class list**, under the Teaching Team on its page: add students one at a time or import a class list, drop or remove them, and email them the course page's link. It's the gradebook's students (`grades.json`): the gradebook shows them for marks, but students are added and changed only here. A student with marks or notes is dropped (kept), not deleted.
- **Select** (instructors) puts a tick box on each row (shift-click ticks a run; the bar's box ticks everyone the search finds, past the first eight too), and the count row becomes a bar: **Sections** (for each kind: keep, one section for all, or none), **Drop**, **Re-enrol**, **Send the Link** (only those who can still be sent it), **Delete** (students and their `marks`, `overrides` and `finals`, as the gradebook's bin does; asked first, saying how many have marks). A delete's toast has **Undo**, which puts back the students and their marks that aren't back already (`toast(msg, { label, run })` in lectern.js). Walkthrough `flow_students_bulk`.
- **Import a Class List** reads any CSV or tab-separated file and asks which column is which: the identifier (a student number such as Quercus's "Student SIS ID" is preferred to its own "Student ID"), email and the gradebook's other fields; names from one column ("Last, First" or "First Last") or two; and a column for each kind of section (one column can serve more than one kind, as Quercus's "Section Name" does). Each value in a section column is then mapped to one of the course's sections of that kind, a new one, or left out; codes (LEC0101, TUT0102, PRA0103) are found inside longer names ("CSC258H5 F LEC0201") to suggest the match, and another kind's codes are left out. A student on several rows (one per section) is one student with all their sections. `importDialog` in students.js; walkthrough `flow_import_map`.
- **What each student has** (the identifier's name, the email domain, and any other fields such as UTORid) is set in the card before the first student is added, and fixed from then on.
- **Every student has an email**, at the domain set there (e.g. `mail.utoronto.ca`): it's how they sign in. The card and the gradebook say who's missing one.
- Each enrolled student (not dropped) with an email can sign in; the card shows who has, and who's been sent the link.
- **Each offering can have its own email settings** (no screen for them now that Email the Class is gone; the API is still there, `server/classmail.py`): any SMTP login, e.g. a course address as the sender. Saving sends you a test first; nothing is saved unless it goes through. They're kept on the server (not in the gradebook, which TAs can read), the password encrypted with the server's key and never shown again. Without them, Lectern's own email (Lectern settings', or `.env`'s) is used. The offering's accommodation emails and sign-in codes use them too.

## Marks on the course page, and the grade so far

- A signed-in student's marks come in the course page's API (`viewer.marks`, `server/hub.py`), only for evaluations the gradebook has **released**. The course page shows each on its evaluation's page and all of them on **Evaluations** (`#evaluations`, `evalsPage` in `static/js/hub.js`; the older `#marks` and `#accommodations` addresses open it too), each Released or Pending.
- **Grade so far** (`viewer.sofar`) is there only when the gradebook's Settings turn it on (`policies.show.sofar`). `server/grading.py` works it out exactly as the gradebook does (the Grade Builder's `studentResult`: makeups, reweighting, best N of M, the student's own accommodations), from the released marks only, so an unreleased mark counts as not marked yet. The final rules (ranges, rounding, automatic fail) aren't applied. `tests/test_grading.py` runs the builder's own JavaScript with node on the sample gradebooks (and randomized versions of them) and checks both agree, so **a change to `studentResult` needs the same change in `grading.py`**.

## TAs' DDAHs

`server/ddah.py`, `static/js/ddah.js`. Each TA's Description of Duties and Allocation of Hours (CUPE 3902 Unit 1's job description), kept in the offering's private `ddah.json` (`course`: position code, title, department, supervisor, enrolment; `people.<user id>`: hours, UTORid, first appointment, tutorial category and size, enrolment per section, and `duties`: `{id, cat, text, hours}`, a marking duty with `n`, `mins`, `avail`, `back`, its hours `n × mins ÷ 60`).

- **Pages.** `#/<c>/<t>/ddahs` (the course's details and every TA, from the Teaching Team's **DDAHs**) and `#/<c>/<t>/ddahs/<user id>` (one TA's, by kind as the form lists them: meetings, preparation, contact time, marking, invigilation, other duties, training). A TA's own is `#/<c>/<t>/ddahs/me` (**My DDAH**, and on their page in the team).
- **Who.** The owner and coordinators read and write the file through the store (saved as they type). `teams.Access.can_read` hides it from everyone else; `GET /api/ddah/…/mine` gives a person their own.
- **Fill In** (`GET /api/ddah/…/suggest?user=`): the sections they run × the teaching weeks (the Activities' weeks that aren't breaks, else 12), their office hours, each evaluation (not makeups) with the enrolled students ÷ the TAs and a guess at minutes a paper, each test's sessions (its own, its sections', its sittings) at the linked exam's Duration rounded up to the half hour (else 2 h), the two DDAH meetings, and 4 h of training for a first appointment. Each has a `src`; Fill In again redoes only those. A duty changed by hand keeps its source as `from` and a removed one goes in `skip`, so neither comes back.
- **Totals.** Training is apart from the position's hours (the form: "Training hours are additional"); every other duty should add up to them.
- **Export for TAPP** (`GET /api/ddah/…/tapp.csv`): Position, Last Name, First Name, UTORid, Email, Assignment Hours, then Hours n / Duty n, each duty `<category>:<text>` with TAPP's categories (meeting, prep, contact, marking, training, other; invigilation goes as other, the form's facts as `note:` with 0 hours). Names are split from the account's name (last word = last name): TAPP matches by UTORid when there is one.
- **The form** (`GET /api/ddah/…/pdf?user=<id>|all`): LaTeX through `scanning._compile` (the same guest pdflatex), every text escaped by `ddah.tex`. A TA can print only their own.
- Left out of Export (`transfer.LEFT_OUT`): it's about this term's people. Tests: `tests/test_ddah.py`, `tests/browser/flow_ddah.py`.

## Calendar feeds (Add to My Calendar)

Each person gets one private link (`/cal/<token>.ics`, an iCalendar feed) that Google Calendar, Apple Calendar or Outlook subscribes to; the calendar app fetches it on its own schedule (Google: every few hours, up to a day), so changes in Lectern reach it then. `server/calfeed.py`, `static/js/calsub.js` (the panel, the same on both pages), the `cal_links` table.

- **Who:** the teaching team from the offering's Calendar → **Add to My Calendar** (a dialog; one link for every offering they own or are on); a signed-in student from the course page's Course Calendar → **Add to My Calendar** (a panel; one link for every course page they've signed in to or been sent, while they're on its class list; not a lite page). Offerings whose last day is over 120 days ago are left out.
- **What's in it** (`opts`, saved as soon as it's changed; the link stays the same): section meetings, times to chat, events, evaluations; for the team, **Just Mine** (the sections they run and their own times to chat; everything in an offering where they run none) or **Whole Course**. A student gets what the course page shows them: their sections (all, if they have none), events for everyone or their sections, and each evaluation on their section's date, or their approved sitting's.
- **Changes:** a section's weekly time is one repeating event (RRULE to the course's last day, in the course's time zone with a VTIMEZONE). A week cancelled is an EXDATE; a week moved is an EXDATE plus its own event on the new day ("(moved)"). UIDs come from the offering and the section/time/event/evaluation ids, so every fetch has the same ones and the calendar app updates instead of duplicating.
- **Evaluations:** a test's, lab's or other's sessions at their time, as long as the linked exam's Duration says ("110 minutes", "2 hours", "1h 50m"), else an hour; for the team, each section's date and each sitting too (labelled). An assignment's or project's due date is an all-day event ("Assignment 1 due 11:59 pm").
- **The link:** a random token, kept as its hash (to find it) and encrypted (to show it again). **Make a New Link** replaces it; the old one answers 404. `fetched` records when a calendar app last asked. Fetches are limited per address (600 an hour).
- Tests: tests/test_calfeed.py; walkthrough `flow_calfeed`.

## Export, Import and the demo course

`server/transfer.py`.
- **Export** (an offering's page, instructors only): a `.zip` with `lectern-export.json`, then `pub/` and `priv/` holding the offering's files relative to its folder. Left out: the gradebook's students, marks, accommodations (`overrides`), set grades (`finals`) and released flags; `accommodations.json`, `announcements.json` and `team.json`; who runs each section in `groups.json` (those are this server's accounts). Discussions, attendance and sign-ins are in the database and never go.
- **Import** (Home): reads the manifest first (`/import/peek`), then brings the files in as a new offering of yours under any course and term you don't have, leaving the same things out again (a file can be made by hand). **Move its dates** shifts every date by whole weeks, from the first Monday of the old term to the new one's, so each keeps its weekday: ISO dates and announcement stamps in the JSON files (whole strings only, so links are left alone), each week's dates text, and the long dates and term name in exams (`exam.json` and the `.tex` files). Uploads up to `LECTERN_MAX_UPLOAD_MB`.
- **The demo course** (Home): `sample-data/demo-course`, a generic made-up course (DEMO101, A Sample Course, written for Fall 2026), loaded as `demo101` in the current term with the same date move. Its students get `@example.com` emails (which take no mail), the marks of the evaluations whose dates have passed are kept and released, and Grade So Far is on. Its midterm comes scanned: `sample-data/demo-course/scans/midterm` (made by `tools/make_demo_scans.py`; run it again after changing the demo midterm) has the printed student copy and ten students' booklets, which `transfer._demo_scans` puts in as printed and uploaded, then reads; those ten students' midterm marks are left out of the gradebook, to come from their booklets. Its TA, Belle Curve (`DEMO_TA`), is one account shared by every demo, turned off (no sign-in, password reset or session; its address is `.invalid`), a grader of questions 8 and 10. Tests turn the scans off (`transfer.DEMO_SCANS`, in conftest). Deleting an offering deletes only its files, so loading the demo again first clears everything else Lectern keeps about it (`_demo_fresh`: its scans, attendance, discussions, team, students' sign-ins, mail settings and notices).

## Marking scanned exams

`server/autograde/` marks printed exams from their scans: multiple choice, true or false, multiple answers, number boxes, fractions and rows of cells, and finds whose exam it is from the cover's student-number boxes. Each exam's scans are part of its evaluation's page in Grades, **Scripts and Scans** (`static/js/scans.js`, drawn into the evaluation's page by `scansEl` in `lectern.js`; its booklets and questions open as pages of their own at `#/<course>/<term>/scans/<exam>/…`; `server/scanning.py`, `/api/scans…`) does it all in Lectern:

- **Print.** The server compiles the exam's saved `.tex` files with pdflatex: the student copy, answer key and marking guide, per version. LaTeX runs as a guest: `-no-shell-escape`, `openin_any=p` and `openout_any=p` (it reads and writes only in its own temporary folder: no absolute paths, no `..`), and limits on time and file size; `tests/test_scanning.py` checks it can't read `/etc/hostname`. PDFs are cached by what they're made from (`data/latex/cache`, 14 days; LaTeX's own font caches in `data/latex/var`). The owner's or a coordinator's download of the student copy is kept as the **printed copy**, and scans are marked against it, so an exam changed after printing still marks right (the page says when it has changed). Settings: `LECTERN_LATEX_AT_ONCE` (compiles at once, default 2).
- **Marking from scans** is ticked on the evaluation's page (`POST /api/scans/scan`, the exam's `settings.scan` in exam.json). The Exam Builder writes a test's `.tex` ready either way: its answer pieces' `\ScanID` tags always, and its `\ScanCode` line commented out (`% \ScanCode{…}`) when it's off; the server turns the line on or off as it compiles (`scan_switch`), so ticking it never leaves stale files. An assignment's layout changes with it (answer spaces, a cover), so one ticked on its evaluation's page is saved once more in the Exam Builder (the page says so: `scanReady`; the builder opens it unsaved).
- **Sittings and numbered booklets.** An evaluation's sessions are its own date and place (session 1), then its sections' own dates (`dates`), then its accommodations sittings (`_sittings`, in the order Sessions shows them; how many write at a sections row comes from the roster's groups, and at a sitting from the approved sitting requests in accommodations.json). **Download Scripts** on a session's row (filled in by scans.js `fillDl`) prints that many copies of the student copy, each numbered in its QR codes (`numbered.py`, `LECTERN|<code>|<page>|<booklet>`): sitting `k`'s booklet `n` is `k × 1000 + n` in the code, shown and printed as `k-n` ("2-15"). Each batch carries on from that sitting's last (`printed.json`'s `booklets` ranges, `_next_booklet`), so a number is never printed twice.
- **Scans.** Uploaded one file at a time (PDFs or images, up to `LECTERN_MAX_SCAN_MB`, default 1024). Each upload starts the grader in a background thread by itself (`_start_mark`; an upload while it's marking is picked up by another pass when it's done, in `_mark_job`); `job.json` has its progress, with a heartbeat: a server restart shows it stopped. Pages are put together into booklets by where they are in the uploads, unless they're from **numbered booklets**: printed from the Exam Builder's Student Copy (`/api/scans/pdf?print=1&booklets=N`, numbers carrying on from the last printed, kept in `printed.json`), `autograde/numbered.py` draws each booklet's number into its pages' QR codes (`LECTERN|<code>|<page>|<booklet>`, as squares over the student copy's own pages, no LaTeX run per copy), and `grade.booklets` puts those pages together by their number wherever they are, in any upload (it remembers where each page is on the way through and lines them up a booklet at a time after). A numbered booklet's name in `review.json` is its code and number, so pages uploaded later keep its review. Each booklet lists the template pages it's `missing`, and the page shows how many booklets are whole of how many wrote it (`wrote`: the evaluation's attendance if it was taken, else the class). Who marks each question is `graders.json` ({label: [user id]}, set by the owner or a coordinator with `/api/scans/graders`): a TA sees and can mark only theirs and the ones nobody is on (`_mine`). The Scans part is drawn on the evaluation's page in Grades (`scansPage` with `into`, mounted by `Lectern.fillScans`).
- **Review.** Each booklet: its cover (whose it is: confirm or pick from the class list), and every question with a picture of the answer, what was read, the answer and its score. A person's scores and choices are kept in `review.json`, apart from the grader's `results.json`, so marking again (more scans) keeps them (booklets are known by their scanned pages).
- **A student's own booklet.** With the gradebook's **Students can get their marked booklet** (the evaluation's `booklets`, only with `released`; left out by `transfer.scrub_book`), the course page shows a signed-in student with a mark an **Email Me My Booklet** button (`hub.py` adds `booklet` to their mark; `hub.js` posts it). `POST /api/hub/<handle>/<course>/<term>/booklet {e}` (`scanning.my_booklet`) takes nothing else from the request: the student is their course-page session (`students.student_of`), the address is the class list's for that session, the exam is the one exam whose `settings.link` is the evaluation (`_linked_exam`; none or two, nothing), and the booklet is the only one matched to their number, finished, whose total is their gradebook mark (so a misread or a changed mark sends nothing). Every refusal says the same thing (`_NOT_HERE`). It's emailed, never downloadable, without the answers; at most 3 a day per student and booklet (`asked.json`), 10 tries an hour per student and 30 per address. `Exam.of` loads an exam with no role check, for this.
- **Send.** Each finished booklet (student known, every question marked or checked) becomes the student's mark for the exam's evaluation (`settings.link`), written into `grades.json` by the server. Marks that differ from what's there are listed and replaced only when asked.
- **Who.** Anyone on the teaching team sees the page and the PDFs; the owner and coordinators print the copy that's marked against, upload, mark and delete; they and TAs review and send marks.
- **Where.** `data/scans/<owner id>/<course>/<term>/<exam>/` (`printed/`, `uploads/`, `pictures-<when>/`, `results.json`, `review.json`): outside the offering's files, so students' scans aren't versioned, exported or counted in the account's space. **Delete the scans and results** removes the folder; deleting an account moves it with the account's files.

The grader can also be run by hand, without Lectern's page:

1. **Mark it from scans** on the evaluation's page (or, with the Exam Builder on its own, Exam Settings › **Marking from scans**). The student copy then gets a black square near each corner and a QR code at the top left of every page (`LECTERN|<course-term-exam[-version]>|<page>`), and every answer piece gets an invisible tag in the PDF giving where it is (`\ScanCode` and `\ScanID` in `course.cls` v2.6; the answer key and marking guide get none of it). Compile the student copy as usual and print that PDF.
2. **Scan** the written exams, whole booklets one after another, any page order within a booklet, either way up.
3. **Mark:**

   ```
   pip install -r requirements-scan.txt
   python app.py autograde exam.json --pdf midterm.pdf --scans scans.pdf --class grades.json --out results
   ```

   One `--pdf` per version (the printed student copies), any number of `--scans` (PDFs or images), and the offering's gradebook for its class list. It writes `results/review.html` (each booklet, a picture of every answer, what was read, the ones to look at), `marks.csv` and `results.json`.

How it reads a page: the QR code says which exam, version and page it is; the corner squares line the scan up with the printed page, so every tagged piece is at known pixels; the printed ink (outlines, labels) is taken away, leaving the student's. A bubble is filled from a quarter of its inside, a check box is ticked from a little ink. Handwriting is split into characters and each is read by a small convolutional network run in numpy (`digits.py`, weights in `digits.npz`, made by `train_digits.py` with TensorFlow from MNIST's 60,000 digits, digits and symbols in handwriting-like fonts, and scribbles): a digit, or "something else" ($, %, a letter), read as `?`. Every character is first thinned to its skeleton and drawn again at one width, so a fine pen and a felt tip look alike to it. The student's ink is found by hysteresis (pale ink counts when it joins clearly dark ink), and each box is read twice, strictly and loosely, keeping the surer reading: light strokes stay whole and blurry ones stay thin. Its probabilities are softened (a temperature of 2) and averaged over the character shifted a pixel each way, so a wrong reading is rarely also a sure one. On MNIST's test digits: 98% right as drawn, 95% as a pen and scanner leave them. The student is the class-list number that best fits the cover's digits, matched without a person only when the next likeliest student is about 400 times less likely.

Each question comes back **marked**, **check** (marked, but a person should look: two bubbles filled, unsure handwriting, a wrong number in a question with room for working), **mark by hand** (written answers, blanks and boxes with words) or **page missing**. Handwriting is careful on purpose: a reading that matches the answer is trusted, but one that doesn't is marked wrong only when every digit is clear and the right answer is an unlikely reading of the same ink; anything else is a check, which asks "Is this what it says?" (Yes, or No and type what it says: the score follows). A mark that surely isn't a digit at either end ($30, 30 cm) is left out when the rest is right. Any reading can be clicked and corrected; for bubbles, the options are buttons. A booklet whose student isn't matched shows as "Unmatched, Student 1" (XXXXXXXXXX) until someone picks the student. Multiple answers is all or nothing; answer pieces in one question share its marks.

`tests/test_autograde.py` makes an exam with the builder's own LaTeX code, compiles it, writes answers on its pages (held-out handwritten digits the network never saw), "scans" them (turned, scaled, blurred, speckled, out of order, upside down) and checks the results. On 210 such booklets (half of them in a thin pen, numbers sometimes written with a $): no student matched wrongly, nearly every bubble read right, no handwriting marked wrong without a flag; about a third of handwritten answers, mostly the wrong ones, go to a check. Real pens and scanners will differ: look at the first real batch closely.

## Where things are

| | Private (only you) | Public (published at `/p/<handle>/`) |
| --- | --- | --- |
| Course page | | `csc258/f26/info.html` and its linked files |
| Grades | `csc258/f26/grades.json` | |
| Exams | `csc258/f26/<exam>/exam.json` and its `.tex` files | |
| Scanned exams | `data/scans/<account id>/csc258/f26/<exam>/` (outside the files: scans, results, the printed copy) | |
| Accommodation requests | `csc258/f26/accommodations.json` | |

A course offering is the same folder in both. Only the course page and its files are public; grades and exams never are. On the server they're under `data/files/<account id>/pub` and `…/priv`.

## How it's put together

```
app.py                  python app.py: the runner (and its commands: setup, admin, autograde)
new-lectern.sh          a new Lectern: code, Python environment, requirements, then setup
requirements.txt        the server's Python packages (requirements-dev.txt: pytest, Playwright; requirements-scan.txt: marking scans)
server/                 the Flask server (one module per area; each starts with what it does)
  core.py               the Flask app: HTTPS, cross-site request checks, security headers (no caching)
  paths.py              where things are
  db.py                 the database (SQLite, in the data folder): accounts, sessions, versions, students
  security.py           argon2id, two-factor codes (TOTP), tokens, encryption, rate limits
  auth.py               Lectern accounts: sign-in, two-factor, invitations, resets, /api/auth/…
  admin.py              Lectern settings' API, for admins (users.is_admin): invitations, accounts, admins, email settings
  cli.py, wizard.py     python app.py admin | setup (the questions, .env, the first admin, the checks)
  store.py              each account's files (/api/store/…, the builders' git-style save calls) and /p/…
  pages.py              /: the splash and the app (one page); /api/config
  tools.py, scope_css.py  the builders, split to share one page: /tools/<name>.css|.json|.js
  teams.py              teaching teams: members, roles, invitations
  hub.py                the course page (/c/<handle>/<course>/<term>/) and its API (/api/hub/…)
  students.py           each offering's class list, and students signing in to its course page
  accommodations.py     accommodation and remark requests (from the signed-in course page) and decisions
  studentteams.py       student teams: team sets for an evaluation or a gradebook group, made by the team or by students; their export for BlockLab (docs/lectern-teams.md)
  ddah.py               TAs' DDAHs: Fill In's first draft, TAPP's spreadsheet, the DDAH form as a PDF
  calfeed.py            calendar feeds: each person's Lectern calendar as a link their calendar app subscribes to (.ics)
  discuss.py            discussions on the course page
  attendance.py         attendance at a test (ID cards read by a phone's camera)
  places.py             finding a building or address for a Where
  classmail.py          emailing a class, and each offering's own email settings (/api/mail/…)
  mailer.py             email (SMTP)
  autograde/            marking scanned exams (python app.py autograde): layout, scan, read, digits, grade, report
  scanning.py           an exam's PDFs (pdflatex), Mark it from scans, sittings and numbered booklets, scans, marking them, review, marks to the gradebook
templates/              index.html (the splash and the app), hub.html and hub-signin.html (the course page)
static/css/             splash.css, shell.css (Lectern), hub.css (the course page)
static/js/              one file per page or part, each starting with what it is. The main ones:
  lectern.js            the shell: Home, a course offering, the pinned path, opening builders
  scope.js              runs each builder in its own scope (see below)
  hub.js, hub-view.js   the course page (hub-view.js is its look, shared with the Course Page Builder)
  scans.js              an evaluation's Scripts and Scans: its PDFs, Mark it from scans, Download Scripts on each session, scans, the grader's results, reviewing a booklet
  studentteams.js       student teams: the Teams section of an evaluation's (or group's) page, and its teams' page
  ddah.js               TAs' DDAHs: the list (the course's details, every TA) and one TA's duties and hours
  settings.js           Lectern settings, for admins: invitations, accounts, admins, email (server/admin.py)
  sw.js                 the service worker that makes Lectern installable as an app (Install Lectern, in the
                        account menu); it caches nothing, and only shows "You're offline" when the server can't be reached
static/vendor/          Tesseract (reading ID cards in the browser), with its licences
tools/                  the three builders, each still a single HTML file that works on its own;
                        suite.css (their shared look, kept identical in all three) and course.cls (the exam class: the
                        Exam Builder carries a copy, COURSE_CLS, which must stay identical; a test checks)
docs/                   ui-patterns.md (named UI patterns to follow); archive/ (the early build plans)
sample-data/            made-up courses and a class list, for trying Lectern and for the tests
tests/                  python -m pytest (the server); tests/browser/ (Playwright walkthroughs: see its README)
```

**One page, each builder in its own scope.** The builders stay single files in `tools/`. The server splits each into its markup, its CSS (every rule prefixed with `[data-lt-tool="<name>"]`) and its script, wrapped so that inside it `document` and `window` are stand-ins: `getElementById` and `querySelector` look only in the builder's element, `document.body` is that element, and its key and click listeners only hear events while it's the one showing. So all three can keep their own `#stage`, `#home`, `#save`, menus and windows on one page, and a builder's unsaved work stays open while you look at another. Each builder's file ends with a short **Lectern** section: Lectern hands it where its files are (`connect`: an area, `pub`, `priv` or a team owner's `<handle>.priv`, and where pages are published), opens files and has the one Save. A builder reads and saves at `/api/store/<area>/…` (`scope.js` adds Lectern's header and signs you in again if the session ended). The builders only run inside Lectern: `/tools/<name>.html` goes to Lectern.

**The top bar and path.** On Lectern's pages the bar is Home · Back/Forward · path · status · account (Save, Your account, Accounts, Sign out). Inside a builder, the builder's own bar is the top bar (its Home button goes to Lectern's Home), and the path strip sits directly under it, pinned, e.g. `Home › csc258 / f26 › Grades › Students › Castillo, Maya`. The builders' in-page paths are folded into the strip.

## How the builders connect

- **Course page ← Grades.** Opening a course page in Lectern hands it the gradebook's marking scheme (names, weights, dates, "best N of M", not-submitted rules; never students or marks). The page gets a read-only Marking scheme section (in place of a hand-made Grading table) with Edit in Grades, and each evaluation appears in the week of its date: a pill beside the week (dark for tests) and a card under the lectures. The course page owns the files and links attached to each evaluation.
- **Grades → tests and assignments.** Each evaluation has Build: it opens the evaluation's test (cover page, answer spaces) or assignment (due date and instructions at the top, no answer spaces unless it's marked from scans), starting one named and dated the first time (a test for a test or an exam, an assignment for anything else). The document names the evaluation it's for, and its total marks become the evaluation's out of (read-only in Grades).
- **Three kinds of document.** An exam.json's `settings.layout` is `exam` (a test), `assignment` or `handout` (no marks: sections of information; its questions and rough-work pages are left out of the PDF). Files saved before `exam-builder/3` had only `exam` and `handout`, and their `handout` means `assignment`: the Exam Builder (`normalize`), Lectern (`docKind` in lectern.js) and the server (`doc_kind` in scanning.py) all read it that way.
- **Paragraphs.** In the Exam Builder each line of text is a paragraph. `paras()` puts a blank line between text lines (not inside environments or display maths), and `paraTex()` wraps text with more than one paragraph in course.cls's `paragraphs` environment: a blank line (`\ParagraphSkip`) between paragraphs, no indent, justified.
- **Subsections.** A section (`kind: "page"`) has a `level`: 1 (left out; a handout's section, or a test's or assignment's content page on a page of its own), 2 a subsection, 3 a subsubsection (`levelOf`). Levels 2 and 3 follow on from what's before them in every kind of document (`\subsection*`, `\subsubsection*`), are added from the bar under the page, and the strip's first dropdown changes any section's level. The outline indents them.
- **Callouts.** course.cls v2.8's `\begin{callout}[icon]{Title} ... \end{callout}`: a black-and-white box (tcolorbox, breakable) with a small TikZ icon at its top left: info (the default), note, tip, warning, alert, task, question or none. In the builder it's the toolbar's box button (or Insert › Box with an icon): a block whose title and text are edited in place (`calloutBlock`), its icon picked from its icon button. Its text is a page of its own: `paraTex` gives each callout's lines their own paragraphs (`calloutTex`), and whether the text around it has more than one goes by the text outside callouts. The `warning` and `note` paragraphs share its icons.

The plans Lectern was built from (GitHub-era: before Lectern kept everything on its own server) are in `docs/archive/`.
