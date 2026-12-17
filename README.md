# @stri/team-board

The planning board every STRI Research team tool draws. It shows one team's people down the side, days across the top, and that team's jobs in the cells. It was lifted from the Planner (`STRIPlannerScoped`, `src/modules/planning`) for the new Research estate (`stri-research-admin/docs/NEW-RESEARCH-ESTATE.md`, decided 3 Dec 2026).

The five teams are Administration, Grounds, Trials, Laboratory and Software. Each team's tool installs this package and **owns its own jobs**. A fix made here reaches all five.

```json
"@stri/team-board": "github:STRI-Research/stri-team-board#v0.1.0"
```

The package ships TypeScript source, like `@stri/auth`. Add it to `transpilePackages` in `next.config`.

## A row is its person's whole day

All Research work is kept in Research Administration (Sam, 4 Dec 2026). A row shows every job its person has in view, from any team. Another team's jobs are shown dashed, with the team's name. They can't be dragged, and their panel opens read-only: they are changed in that team's app. Planned work and the "not yet given a day" rail hold only this team's jobs.

On the server, `administration(...)` reads a board (`boardJobs`), the team's standard jobs (`templates`), and adds, changes and deletes jobs as the signed-in person (`createJob`, `updateJob`, `deleteJob`; `actor` is their Suite session token). Administration decides who may change what.

## Who is away, and Mark away (v0.4.0)

Absences are kept in Research Administration for every team (Sam, 4 Dec 2026), as the Planner kept them. A board shows a neutral **Away**, **WFH** or **Off-site** on a person's day, never the reason.

- Pass `awaySource` (for example `httpAwaySource("/api/board/away")`). The board loads who is away for the days in view.
- With `mark` and `clear`, a right-click on a person's day offers **Mark away…** and **Clear away**, and the toolbar has a **Mark away** button.
- The dialog is the Planner's: who (or the whole team, for a bank holiday), from and to, weekends skipped unless ticked, the reason, TOIL hours against the person's balance, and a private note.
- `canMarkAway(rowId)` says whose days the signed-in person may mark. It defaults to `canEditRow`, and to nobody on a read-only board. Administration decides in the end: themselves, or the people of a team they administer.

`httpAwaySource(base)` expects these routes, which pass the change to Administration as the signed-in person:

- `GET {base}?from=&to=` returning `{ items: [{ personId, date, state }] }`
- `POST {base}` (a `MarkAway`) returning `{ marked }`
- `DELETE {base}?personId=&date=`
- `GET {base}/balances` returning `{ balances: { [personId]: hours } }`

On the server: `admin.away(from, to)`, `admin.markAway(actor, input)`, `admin.clearAway(actor, personId, date)` and `admin.toilBalances(actor)`. The key needs `absences:read` and `absences:write`. A refusal from Administration comes back in its own words; show `{ error }`.

## The one rule: a job carries its team

The Planner decided a job's team in three different ways: from the assignee's row, from `scheduled_jobs.team`, or from `people.team`. The board uses one: **a job is on a board when `job.team` is that board's team**. Who holds the job doesn't change this. Someone from another team who holds one of this team's jobs appears as a **guest** row. Dragging a job changes its person and its day, never its team.

## Using it

```tsx
// a client component
import { TeamBoard, httpJobStore } from "@stri/team-board";
import "@stri/team-board/board.css";

const store = httpJobStore("/api/board/jobs"); // the tool's own routes, behind its own authz

<TeamBoard
  team="Grounds"
  people={people}              // from Administration, see below
  store={store}
  away={away}                  // Map<"personId::yyyy-mm-dd", "away"|"remote"|"offsite">
  canEditRow={(id) => isTeamAdmin || id === me}
  templates={templates}        // the tool's standard jobs: { id, name, category?, hours? }
  jobExtras={(job) => <Extras job={job} />}  // the tool's own fields in the job panel
/>
```

- **Job panel and new-job form** are built in. Clicking a card opens the panel (job, person, day, status, hours, notes, delete). Double-clicking a cell, or **New job**, opens the form. A job is either one of the tool's templates or a typed name. `onJobClick` / `onCreate` replace either with the tool's own.
- **Read-only** (`readOnly`) is for Administration's all-teams view for admins: nothing can be dragged or added.
- **`JobStore`** (`list`, `create`, `update`, and optionally `remove`) is the only way the board reaches jobs. Without `remove` there is no Delete. `httpJobStore(base)` expects these routes:
  - `GET {base}?team=&from=&to=` returning `{ items }`
  - `POST {base}`
  - `PATCH {base}/{id}`
  - `DELETE {base}/{id}`

  For tests and previews there is `memoryJobStore()`.
- **Styling** is plain CSS on the STRIUX tokens (`--stri-accent` and the rest from `@stri/auth/ui/tokens.css`). It works the same in a Tailwind tool (Grounds) and in one without Tailwind (Trials). Each tool's accent colour comes through. There is no Tailwind dependency.

## Server side: Administration

```ts
import { administration, syncPeople } from "@stri/team-board/server";

const admin = administration({ baseUrl: process.env.ADMINISTRATION_URL!, apiKey: process.env.ADMINISTRATION_API_KEY! });

const people = await admin.people();                              // the directory
cursor = await syncPeople(admin, cursor, { upsert, remove });     // keep a local copy right, every minute or so
await admin.reportMembers("Grounds", usersOfThisTool, true);      // the tool's user list, which is its team
```

- **The key's scopes:**
  - `staff:read` for people and the change feed;
  - `teams:write` to report the tool's own user list (a key may report only its own team);
  - `staff:write` only to add people who never sign in.
- **Don't point `baseUrl` at a host that redirects.** A redirect drops the API key, so the client refuses to follow one.

## Training (v0.5.0)

Research Administration keeps the training record; every team's app shows the
signed-in person their own. `TrainingPage` draws it: what to read in their own
time, what is coming up, what they have done; opening a session shows its
outline, training record and resources, with **I have read this**.

```tsx
// Server: the person's training, as them (their Suite session is the actor).
const mine = await admin.myTraining(actor);
const session = await admin.trainingSession(actor, id);
await admin.selfComplete(actor, id, readSeconds);

// A route behind this app's sign-in that sends a training file on
// (Administration's store is private; never link to it directly):
//   GET /training/files?p=…  →  return (await admin.trainingFile(p)) ?? new Response(null, { status: 404 });

<TrainingPage mine={mine} loadSession={open} markRead={read} fileHref={(p) => `/training/files?p=${encodeURIComponent(p)}`} onChanged={router.refresh} />
```

The key needs `training:read` and `training:write`.

`initialOpenId` opens a session straight away: a ticker card that links to
training points at `/training?open=<id>`.

## News and H&S (v0.6.0)

Research Administration keeps the news: the day's notes, people's reactions,
and standing announcements on set days (an H&S reminder each Monday, a safety
sign while a machine is in use). Every team's app shows the ticker under its
board, and its people post a note for the day and react, as they could in the
Planner.

`NewsTicker` is the bar: H&S first in red, standing announcements and flashing
cards ahead, then the day's news. It scrolls, pauses under the pointer or
keyboard focus, stands still for anyone who asks their system for less motion,
and folds away (remembered per app). Clicking a card opens its training session
or link; the thumbs on a note are the person's own.

`NewsPage` is the day's notes: step through the days, post a note (typed,
dictated, or drafted by Administration's AI), react, delete your own.

```tsx
// Server, as the person:
const items = await admin.newsTicker(actor);           // today, London
const day = await admin.newsDay(actor, date);
await admin.postNews(actor, { body, kind: "news" | "hs", date });
await admin.deleteNews(actor, id);                      // their own only
const note = await admin.reactNews(actor, id, "🎉");    // on or off
await admin.voteNews(actor, id, "up" | "down" | null);
const ideas = await admin.suggestNews(actor, transcript); // when day.ai

// A route behind this app's sign-in that sends an announcement's image on:
//   GET /news/files?p=…  →  return (await admin.newsFile(p)) ?? new Response(null, { status: 404 });

<NewsTicker items={items} imageHref={(p) => `/news/files?p=${encodeURIComponent(p)}`}
  trainingHref={(id) => `/training?open=${id}`} onVote={vote} />
<NewsPage initial={day} loadDay={load} post={post} remove={remove} react={react} suggest={suggest} />
```

The key needs `news:read`, and `news:react` to post, vote and react. The
ticker's weather cards belong to Research Grounds, which adds them itself.

## The old board's extras (v0.7.0)

Sam, 8 Dec 2026: the shared board gets every extra of the Planner's old one, for every team. They are kept in Research Administration, and Administration decides who may do what.

- **Week plan**, above the board, folded away until opened. Work the team wants done but hasn't given a day, in four columns by importance and how soon it's needed: Do this week, Plan it in, Fit around, Someday. Drag a card onto a day to make it a job there; drag a job up into a column to put it back in the plan (deleted from the board unless it was completed). **Plan the week** is the Monday review: carry over what was promised and not done, commit new work to the week, drop what isn't happening. Its Team Admins change it; everyone in the team sees it. Administration says who may (`canPlan` overrides).
- **Personal to-dos**, on a person's row on the days they fall due: one-off, weekly, fortnightly, or monthly on a date or the nth weekday. Tick them on the board. The 📋 on a person's row opens their list, for them or a Team Admin of their team.
- **Left undone**, in the toolbar: the team's jobs past their day and not finished. Give the reason (one click, or several at once), with undo; send one back to the week plan; complete it after the fact ("Rescued" in its panel); or delete it. With the reasons of the last 30 days.
- **Attachments** in a job's panel: upload, camera, or **Phone QR**, a 15-minute link that lets whoever scans it add photos to that job without signing in. Big phone photos are scaled down before sending (the limit is 4 MB).
- **Overtime and TOIL on a day**: a cell shows its hours against the 7.5-hour day, and a dashed **+1.5h** when a person's day runs over (every hour at a weekend or on a day off). Click it to bank the hours as TOIL, or as paid overtime for those marked for it on Administration's Absence tab.

A tool turns them on in three files and one prop:

```ts
// app/api/board/x/[...path]/route.ts — behind the sign-in
export const { GET, POST, PATCH, PUT, DELETE } = boardExtrasRoute({ team: "Software", admin: adminClient, actor: actorToken, signedIn });
// app/api/phone-upload/[token]/route.ts — outside the sign-in
export const { GET, POST } = phoneUploadRoute({ admin: adminClient });
// app/m/upload/[token]/route.ts — outside the sign-in: a self-contained phone page
export const { GET } = phoneUploadPage({ appName: "Research Software" });
```

```tsx
<TeamBoard ... extras={useMemo(() => httpBoardExtras(), [])} me={myAdministrationId} canActFor={(id) => teamAdmin || id === me} />
```

Let `api/phone-upload/` and `m/upload/` past the sign-in middleware. The key needs `jobs:read`, `jobs:write`, `absences:read` and `absences:write`, which every team app's key already has. `dayHeader` draws something in each day's header (Grounds: the weather).

## The rest of the old board (v0.8.0)

Step 6 stage 2 (8 Dec 2026), on every board:

- **Jobs**, in the toolbar: the team's standard jobs by category, with a search. Drag one onto a day to make the job there, or into the week plan.
- **Several jobs at once**: Ctrl or Cmd and click cards to pick them, then set their status, person or day.
- **Copy and paste**, from the right-click menu: copy a job (or a week-plan card) and paste it onto any day.
- **The day view** shows each person's day one standard day wide, each job as wide as its hours. Drag a job's right edge to change its hours in quarter-hours; in the middle of the day it borrows from the next job.
- **Your own row order**: drag a person's name onto another's. Kept in this browser; "reset" puts the team's order back.
- **The job panel**: a time slider marked at 7.5 hours (warning past it that overtime is recorded on the day); notes that save as you type; dictation (the browser's own); **Polish with AI**, which rewrites the notes as a diary entry for the person to take or leave (Administration's AI); **Save & mark complete** and **Reopen**. A job can't be completed without who, when, what and how long, plus what the tool's own fields need.
- **A tool's own fields**: `jobFields` puts the tool's own part of a job in the panel and saves it with the job, as `extra`, through the tool's routes to Administration (Grounds: plots, trials and venue; `JobFields`).
- **Boards refresh themselves** on coming back to the window and every two minutes, so changes made in another app or on a phone show.
- A new job may keep its own name beside its standard job (`extra.name`, as Grounds' spray sheets do), and a standard job carries its category's `locationMode`.

## Lifted so far (v0.2.0)

| From the Planner | Here |
|---|---|
| `PlanningGrid`, `GridCell`, `JobCard` | `TeamBoard` (one team, a planned-work row, guests, away, hours, crowded and overdue flags, drag to move, double-click to add) |
| `use-planning-data` | `useBoard` (day, week or month view, rolling window, optimistic moves that roll back) |
| unscheduled jobs | the "Not yet given a day" rail |
| `JobDrawer`, `CreateJobModal` | `JobPanel` (shared fields; each tool's own in `jobExtras`) |

Still to bring across, in the order the tools need them:
1. `DayPlanner` and `MonthCalendar`.
2. Bulk select and the job menu.
3. Each viewer's own person order.
4. Day hours / TOIL once Administration holds them.
5. Weather chips.

## Develop

```sh
npm install
npm test          # layout rules, dates, store, Administration client
npm run typecheck
```

## A link to one job (v0.9.0)

Another app can link straight to a job on a team's board, for example a trial's Grounds jobs listed in Research Trials.

- Pass `start` (the job's day) and `openJobId`. The board opens on that day and opens the job's panel once it has loaded.
- If the job isn't on the board's days (moved or deleted since the link was made), the board says so.
- The tool reads both from its page address, for example Grounds' `/planner?job=<id>&date=<YYYY-MM-DD>`.

## News and H&S are posted only in Administration (v0.10.0)

Sam, 10 Dec 2026: only Administration posts news and H&S notes. Every other team's app reads them and reacts.

- Leave out `post` and `remove` and `NewsPage` only reads. It says notes are posted in Administration, with a link when `postHref` is given.
- Administration's API refuses posts, deletes and AI drafts from the other apps' keys too.

## Your own row and the planned work row are marked (v0.11.1)

So an app can style them. Nothing looks different until it does.

- The signed-in person's name cell and day cells carry `data-me` (from the `me` prop).
- The planned work row's day cells carry `data-planned`, as its name cell already did.

## One click to add, and time away beside the job (v0.12.0)

Sam, 17 Dec 2026, for the Consulting Planner. All three are off unless an app asks for them.

- `singleClick`: one click on a day's empty space adds a job. Cards, to-dos and hours still open their own thing.
- `awayWithJobs`: the add window has Job and Absence tabs for the same person and day, and the toolbar's Mark away button goes. Right-clicking a day still offers it.
- `awayNote`: the away form's line about who sees the reason, in the app's own words.

## Windows you can move (v0.13.0)

Sam, 17 Dec 2026: "make the window draggable like the job allocator" (stri-planning's striux-ui branch). Off unless an app asks for it.

- `movable`: the job and away windows move by their title bar. They stay on screen, and the next window opens where the last was left (kept in the browser).
- Double-click the title bar to put the window back where it started.

## The job allocator (v0.14.0)

Sam, 17 Dec 2026: the Planner's job allocator (stri-planning's striux-ui branch) "is more intuitive, can we replicate". Off unless an app passes `allocator`.

- A window beside the board, not over it, one size whichever tab shows, moved by its title bar and opened where it was last left.
- It carries a target: the person and day the next job lands on. Clicking a day sets it (with `singleClick`), clicking another moves it, and the day is outlined on the board.
- Jobs: the standard jobs by category, searchable, coloured by `categoryTones`. Click one to settle its details with the person and day filled in; saving comes back to the list for the next one. Drag one onto any day to add it there and then. "+ New job" is for work that isn't on the list.
- Absence: time away for the same person and day. Right-clicking a day and choosing to mark someone away opens this tab.
- `allocatorNote` is the line under the list.
- `JobPanel` and `AwayDialog` take `embedded` to sit inside it.

## Planned work panel, colours, hover and a live reorder (v0.15.0)

Sam, 17 Dec 2026, for the Consulting Planner.

- `plannedPanel`: the team's planned work is its own panel above the board, its days lined up with the board's and scrolling with it. Clicking it opens the allocator with Jobs only: planned work has no one to be absent.
- `cardTone(job)`: a job card's colour, on the day, week and month views. Done, overdue and cancelled still show as before.
- `hoverCross`: hovering a day lights up its person and its date.
- Reordering people: the rows now move as a dragged name passes over them, so the new order shows before it's dropped. Letting go somewhere else puts them back. This is on for every app.

## Calendar weeks, folding the weekend, and more views (v0.16.0)

Sam, 17 Dec 2026: "the week to show the actual week not next 7 days, with option to toggle weekends like in ux redesign".

- `calendar`: Week is Monday to Sunday and Month the calendar month, and the arrows move a whole week or month. The range in view is named beside the arrows. Without it, the views still roll from the start day.
- `weekendToggle`: a Weekends button, off by default (the working week), remembered in the browser. Weekend work still loads; while it's hidden the button counts it.
- `extraModes`: more buttons beside Day, Week and Month for views the app shows itself (the Consulting Planner's Year).

## Dates over the planned work panel (v0.16.1)

Sam, 17 Dec 2026: "Can i have another day date header for the planned work please". With `plannedPanel`, the panel above the board now has its own row of day headers, the same as the board's, so the dates are there without looking down. Both light up together on hover.

## Show switches, arrows in the jobs list, and an Absence list (v0.17.0)

Sam, 17 Dec 2026: "weekend and jobs toggles need to be clearer and in a different location", "the jobs menu thing (not job allocator) should have dropdown arrows", and "absence section in allocator needs the same makeover that jobs section got".

- `showSwitches`: Weekends and the standard jobs list become labelled on/off switches under "Show", at the right of the bar. Without it, the plain buttons stay where they were.
- The jobs list's categories have an arrow that turns when they open (every app).
- The allocator's Absence tab starts on a list of the kinds of absence, grouped and coloured like the jobs (`absenceTone`). Picking one opens the form with it filled in, at the top. Back or Escape returns to the list.
