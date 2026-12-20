# Lectern

Lectern is one place to run a course. For each course offering (a course in one term, like CSC258 in Fall 2026) it keeps the **course page**, the **gradebook** and the **exams** together, so they stay in step with each other.

## What you can do with it

- **Build your course page.** Add weekly activities, announcements, evaluations and your teaching team, and Lectern turns them into a course website: this week, announcements, activities, evaluations and what the course is about. You can embed the page in Quercus. When a class can't run one week, cancel or move it on the offering's calendar and announce it in the same step; the course page shows the change. **Add to My Calendar** gives you (and each student, from the course page) a private link for Google Calendar, Apple Calendar or Outlook: your sections, times to chat, events and evaluations, kept up to date.
- **Keep your gradebook.** Set up evaluations (weights, due dates, "best N of M", makeups), import your class list from any CSV (Quercus, ACORN or a spreadsheet: you pick which column is which and what its sections are), and enter marks. The marking scheme appears on your course page automatically, and each evaluation shows up in the week it's due.
- **Write tests, assignments and handouts.** From any evaluation, open its test or assignment and write it in place. Its total marks feed straight back into the gradebook. A handout has no marks: just information, in sections.
- **Print tests and assignments and mark them from scans.** Write them in the Exam Builder: the page as it prints, a question's own tools on it when you select it, and a side panel with Exam Settings, an Outline, and previews of the **Student Copy**, **Answer Key** and **Marking Guide**. On the evaluation's page in Grades (**Scripts and Scans**) are the PDFs and **Mark it from scans**: ticked, each session under **Sessions** has **Download Scripts** for numbered booklets (1-1, 1-2… for session 1, 2-1… for session 2), and after the test you upload the scanned booklets there: each upload is read as it comes in (a booklet's pages can come in any order and any upload), with how many booklets are in of how many students wrote it. Lectern marks the multiple choice, true or false and number answers and finds whose booklet each is; Its questions are listed under the scans: one the computer marks, you check against the scans (only the answers it wasn't sure how to read, one at a time); one marked by hand, you mark. The marks go into the gradebook as they're finished. Under them, **Students can get their marked booklet** puts an **Email Me My Booklet** button on the evaluation's page on the course page, once its marks are out: it emails a signed-in student their own pages, marked (without the answers), to the address the class list has for them.
- **Show students their marks.** Signed-in students see each mark once you release it, on the evaluation's page and all together on the course page's **Evaluations**. You can also show them their grade so far there (the gradebook's **Settings → Grade So Far**; off unless you turn it on).
- **Reuse a course.** **Export** an offering (on its page) and **Import** it on Home as a new term: its course page, evaluations, activities, sections and exams come across, with the dates moved to the new term. Its students, marks, requests and announcements stay behind, so the file is safe to share with a colleague.
- **Handle accommodation requests.** Students request an accommodation for a missed evaluation from the course page. You approve or reject it in Lectern, and the student is emailed the decision.
- **Give an evaluation more than one session.** On a test's, exam's, lab's or other evaluation's page in Evaluations, **Sessions** lists when and where it's written, numbered: session 1 is for everyone, and **Add a Session** adds another for one or more sections, or for **Accommodations** (students ask for it with Request Accommodation; once you approve, they're in it and are emailed when and where). Each session shows how many students write it. An assignment or project has **Due Dates** instead: when it's released to when it's due, for everyone and for any sections with their own.
- **Put students in teams.** On an evaluation's page in Evaluations, tick **Done in teams** under **Teams** (on a group's page, it's the same teams for every evaluation in the group: lab partners for every lab). Its **Open Teams** button shows the teams. Make them yourself (by hand, or **Place Students Without a Team**, which can keep teammates in the same section), or let students make their own on the course page: one makes a team and shares its code, the others join with it, until the date you choose. In the gradebook, **By Team** enters one mark for a whole team. Change one student's mark by hand and it's theirs: the team's mark won't overwrite it. For BlockLab, the gradebook's **Export**, **Teams for BlockLab** gives every evaluation's teams in one file, with when each evaluation's teams take over (docs/lectern-teams.md).
- **Write your TAs' DDAHs.** On the offering's page, the Teaching Team's **DDAHs** lists every TA. Open one, set the position's hours, and **Fill In From Lectern** drafts their Description of Duties and Allocation of Hours from what Lectern already knows: the tutorials and labs they run and their office hours, the marking (each evaluation's papers shared among the TAs, with minutes for each), the tests' sessions to invigilate, the DDAH meetings and, for a first appointment, the 4 hours of training. Change anything, add your own duties, and it keeps a running total against the position's hours. **Export for TAPP** gives a spreadsheet that TAPP's DDAH import reads; **Download PDFs** gives the DDAH forms to sign. Each TA sees their own (My DDAH), and no one else's.
- **Work as a team.** Add instructors and TAs to an offering. Instructors can do everything you can; TAs can see the gradebook and enter marks, but can't change the course setup.

## Who sees what

- **Your course page** is the only thing that's ever published, and only your students and teaching team can see it once signed in. Anyone else sees the course's title and a Sign in button. In the offering's **Course Page** section, **Allow auditing** lets anyone see the Activities (signed in or not), but nothing else; **Lite course page** makes it just Announcements and Activities, open to everyone with no signing in, for when you post your own news and materials in a course run somewhere else.
- **Grades, exams and accommodation requests** are private. Only you and the teaching team you've added can see them.
- **Students** sign in to the course page with their email and a one-time code. They see their own requests, never anyone else's or the gradebook.

## Getting started

1. **Get an invitation.** Lectern is invite-only. Your institution's Lectern administrator sends you an email invitation (or an instructor does, if you're joining their teaching team).
2. **Create your account.** Open the link, then choose your name, a password and the address for your course pages. We recommend turning on two-factor sign-in under **Your account**.
3. **Add a course offering** from Home, then fill in its course page, evaluations and class list. To look around first, **Load the demo course** on Home: a made-up sample course with students, marks and a midterm (ten of its booklets already scanned, and a made-up TA to assign questions to), which you can delete when you're done.
4. **Share your course page** with students: send them its link from the Students card, or embed it in Quercus.

Your work is saved on Lectern's server, and earlier versions are kept, so a mistake can be undone.

To use Lectern as an app, in its own window with its own icon, choose **Install Lectern** from the account menu (top right). On an iPhone or iPad, it shows how to add Lectern to your Home Screen.

## For administrators

This section is for whoever sets up Lectern for an institution or department. You'll need a server (or any computer) with Python 3 and git, and an HTTPS address for it (for example through a Cloudflare Tunnel or nginx).

### Install

```
git clone https://github.com/chandra-gummaluru/lectern.git ~/apps/lectern
~/apps/lectern/new-lectern.sh
```

This installs Lectern and asks a few questions:

1. **Where it lives:** its public address (e.g. `https://lectern.example.edu/`), its port and your institution's name.
2. **Email** (optional, can be set up later): an SMTP login, used for invitations, password resets and students' sign-in codes.
3. **The first administrator:** your email. If you don't have a Lectern account yet, it prints a link that makes one, as an administrator.

Run `python app.py setup` again at any time to change a setting.

### Start it

```
python app.py
```

On a server, run it under tmux or systemd so it keeps running.

**Exams as PDFs, and marking scanned exams** need two more things on the server: LaTeX (TeX Live, with its LaTeX "extra" packages: on Debian or Ubuntu, `sudo apt install texlive-latex-extra texlive-pictures`) and a few Python packages (`pip install -r requirements-scan.txt`). They also let the Exam Builder show LaTeX it can't draw itself (a circuitikz circuit, a TikZ figure, a table) as the picture it makes, using the exam's preamble. Without them the rest of Lectern works, and an exam's Print and Scan page says what's missing.

### Invite people

Sign in to Lectern, turn on two-factor sign-in (Your account, in the menu at the top right), then open **Lectern settings** from the same menu and invite instructors by email.

In Lectern settings you can also see every account, sign someone out, reset their two-factor sign-in if they lose their phone, turn an account off or delete it, make another account an administrator, and change the email settings. Only administrators see Lectern settings. On the server, `python app.py admin their@email` makes someone an administrator too (`--remove` stops it).

### Look after it

- **Back up the `data/` folder** regularly. It holds every account and course, and the key that two-factor sign-in depends on.
- **Email is needed** for invitations, password resets and students signing in. Without it, those features won't work.

All settings, deployment details and how Lectern works inside are in [docs/developers.md](docs/developers.md).
