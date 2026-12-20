# Teams from Lectern

Lectern exports a course's teams as one JSON file, and BlockLab imports it (a world's **Groups**, then **Upload
groups**). One file holds the teams for every evaluation, so BlockLab can switch to each evaluation's teams on its own
when that evaluation starts.

## The file

```json
{
  "format": "lectern-teams",
  "version": 1,
  "course": "CSC258",
  "term": "2027 Winter",
  "exported": "2027-01-08T14:03:00-05:00",
  "evaluations": [
    {
      "id": "lab1",
      "title": "Lab 1",
      "starts": "2027-01-11T09:00:00-05:00",
      "teams": [
        {"id": "lab1-g01", "members": [
          {"email": "ann.lee@mail.utoronto.ca", "utorid": "leeann1", "name": "Ann Lee"},
          {"email": "bob.ng@mail.utoronto.ca", "utorid": "ngbob2", "name": "Bob Ng"}
        ]},
        {"id": "lab1-g02", "members": [
          {"email": "cat.wu@mail.utoronto.ca", "utorid": "wucat3", "name": "Cat Wu"}
        ]}
      ]
    },
    {
      "id": "lab2",
      "title": "Lab 2",
      "starts": "2027-01-25T09:00:00-05:00",
      "teams": [
        {"id": "lab2-g01", "members": [{"email": "ann.lee@mail.utoronto.ca"}, {"email": "bob.ng@mail.utoronto.ca"}]},
        {"id": "lab2-g02", "members": [{"email": "cat.wu@mail.utoronto.ca"}]}
      ]
    }
  ]
}
```

| Field | What it is |
|---|---|
| `format`, `version` | always `"lectern-teams"` and `1` |
| `course`, `term`, `exported` | for people reading the file; BlockLab doesn't use them |
| `evaluations[].id` | the evaluation's short id: lowercase letters and digits, like `lab3` or `project` |
| `evaluations[].title` | its name, as Lectern shows it, like `Lab 3` |
| `evaluations[].starts` | when its teams take over: the evaluation's first session (or its release time), in ISO 8601 with the UTC offset, like `2027-01-11T09:00:00-05:00`. A time without an offset is read in the course's time zone. |
| `teams[].id` | `<evaluation id>-g<number>`, with the number in two digits: `lab3-g07`. Up to 40 letters, digits, `-`, `_` or `.` |
| `teams[].members` | each member's institutional email (what they sign in to BlockLab with). A member can be a plain email string or an object with `email`, plus `utorid` and `name` if Lectern has them. |

Only evaluations with teams belong in the file. A student is in at most one team per evaluation.

## What BlockLab does with it

- The teams of the evaluation that started most recently become the world's groups straight away. If none has started
  yet, the first evaluation's teams do, so students can get in early.
- Each later evaluation's teams become a scheduled change at its `starts` time (shown under the world's **Settings**,
  **Scheduled changes**). Importing the file again replaces those.
- A team keeps its group's copy of the world when its name changes from one evaluation to the next (`lab1-g07` to
  `lab2-g07`): the copy goes to the new team that has most of the old team's members. All the outpost's progress
  carries over. A team made of people from nowhere else starts from the template.

## How Lectern makes it

In the Gradebook, **Export**, then **Teams for BlockLab** (server/studentteams.py, `export_file`; the route is
`GET /api/student-teams/<owner>/<course>/<term>/export`, for anyone on the teaching team).

- **Which evaluations:** each one done in teams, by its own team set or its gradebook group's. A group's teams are
  each of its evaluations' (Lab 1, Lab 2, … all get the Labs group's teams), sorted by `starts`.
- **`id`:** the evaluation's gradebook id with everything but lowercase letters and digits taken out (`l3`, `a1`),
  made unique by a number on the end. It's worked out over every evaluation in the gradebook, so one evaluation's id
  doesn't change when another gets teams.
- **`starts`:** its earliest release time (its own or a section's) if it has one, else its earliest date and time
  (a section's own date counts), in the course's time zone (`LECTERN_TIMEZONE`, else America/Toronto). A date
  with no time is the start of that day.
- **Team numbers:** a team named `Team 7` is `g07`. Teams students named themselves get the numbers left, in
  order. A group's teams have the same number in each of its evaluations.
- **Members:** enrolled students with an email in the class list. `utorid` is the class list's UTORid field
  (its id `utorid`, or a custom field headed UTORid), and `name` is first and last name.
- **Left out, and said so after the download:** an evaluation with no date or release time; one done in teams
  with no teams yet; a student in a team with no email (a team left with no one isn't in the file). Students
  who've dropped are left out without a note.
