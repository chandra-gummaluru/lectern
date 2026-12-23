# Browser walkthroughs

Each `flow_*.py` drives Lectern in Chromium (Playwright) against the real server, running in this
process with an empty data folder of its own. Run one at a time:

    pip install -r requirements-dev.txt
    python -m playwright install chromium
    python tests/browser/flow_auth.py

Screenshots go in `shots/` (not committed). Most flows assert as they go and print what they saw;
a flow is fine when it ends without an error (several print `<name>: OK`).

## Helpers

- `harness.py`: the server (`Server`), an account, putting files in it, signing a page in.
- `walkthrough.py`: for the flows first written against a fake GitHub. They still describe an account's
  files as two repositories (`Walkthrough`, `Repo`, `make_walkthrough()`), and this maps them onto the
  real server. One server per process.

## The flows

| Area | Flows |
|---|---|
| Accounts and the shell | `flow_auth`, `flow_shell`, `flow_bar`, `flow_nav`, `flow_save`, `flow_install` |
| Teaching teams and roles | `flow_teams`, `flow_team`, `flow_roles`, `flow_ddah` (TAs' DDAHs: Fill In, changes kept, the PDF and TAPP's spreadsheet, a TA's own read only), `flow_staff` (staff edit the calendar and post in discussions; the team list; accommodations filtered by evaluation and decision) |
| Gradebook | `flow_evals`, `flow_fx`, `flow_cellst`, `flow_finals`, `flow_makeups`, `flow_policies` |
| Exams | `flow_examui` (the side panel, the four views, a question's own strips), `flow_scans` (Scripts and Scans: the PDFs, Mark it from scans, a sitting's numbered booklets, scans, marking, review, marks to the gradebook), `flow_texpreview` (LaTeX chips drawn as pictures), `flow_sheets` (the exam as pages, broken where the PDF breaks them), `flow_cover` (a script just opened is covered and doesn't scroll until it's compiled; so is a change once you've clicked away), `flow_still` (what you click, or type in, stays where it is on the screen), `flow_margins` (Exam Settings › Margins, dragged and typed: the sheets and the PDF follow; Download JSON, ZIP and LaTeX, the ZIP uploaded again), `flow_packages` (the LaTeX frames above the first page: packages added, changed and removed; the preamble's other lines kept in place; macros), `flow_highlight` (`\hl`, Beamer+'s yellow highlight: Ctrl+Shift+H, saved and printed), `flow_instrfmt` (the cover's Instructions and Aids Allowed and an assignment's Instructions: inline code, bold, highlight and `$` maths, saved and printed), `flow_tablepv` (a table with `\small` before it, drawn as one picture and saved unchanged), `flow_upload_json` (Upload: a bad file changes nothing; an exam.json replaces the script, Undo, Save), `flow_files` (the Files panel: upload, Insert, drop onto a question, where each is used, Replace, Remove and Keep, Save, the images in the PDF; a zipped exam folder uploaded with its figures), `flow_figures` (a Figure block: the picture, a numbered caption typed in place, its sides dragged to size it, saved as `\captionof{figure}`), `flow_textfonts` (`\textsf`, `\textsc`… shown in their font and typed in; `\emph` kept; an inline LaTeX chip on the baseline), `flow_subfigures` (+ Image: subfigures side by side, stacked or in a grid, their own (a) captions, resized together, replaced and removed), `flow_tablecaps` (a booktabs, `\small`, captioned table as a grid: Booktabs and Small switches, the caption typed in place, Insert › Table) |
| Course page | `flow_calfeed` (Add to My Calendar: the team's link and a student's, what's in it, a new link), `flow_hub`, `flow_course`, `flow_drag`, `flow_lectures`, `flow_parts`, `flow_sections`, `flow_links`, `flow_evalfiles`, `flow_ann` |
| Students | `flow_students`, `flow_students_bulk` (Select: sections, drop, re-enrol, delete everyone and Undo), `flow_import_map` (Import a Class List: columns, one or two name columns, each section value mapped to the course's sections or a new one), `flow_accommodations`, `flow_attendance`, `flow_mail`, `flow_student_teams` (team sets, teams made on the course page, By Team marks) |
| Export, Import, the demo course, My Marks | `flow_transfer` |
