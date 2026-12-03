# @stri/team-board

The planning board every STRI Research team tool draws. It shows one team's people down the side, days across the top, and that team's jobs in the cells. It was lifted from the Planner (`STRIPlannerScoped`, `src/modules/planning`) for the new Research estate (`stri-research-admin/docs/NEW-RESEARCH-ESTATE.md`, decided 3 Dec 2026).

The five teams are Administration, Grounds, Trials, Laboratory and Software. Each team's tool installs this package and **owns its own jobs**. A fix made here reaches all five.

```json
"@stri/team-board": "github:STRI-Research/stri-team-board#v0.1.0"
```

The package ships TypeScript source, like `@stri/auth`. Add it to `transpilePackages` in `next.config`.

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
  onJobClick={openJobPanel}    // the tool's own job panel
/>
```

- **Read-only** (`readOnly`) is for Administration's all-teams view for admins: nothing can be dragged or added.
- **`JobStore`** (`list`, `create`, `update`) is the only way the board reaches jobs. `httpJobStore(base)` expects these routes:
  - `GET {base}?team=&from=&to=` returning `{ items }`
  - `POST {base}`
  - `PATCH {base}/{id}`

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

## Lifted so far (v0.1.0)

| From the Planner | Here |
|---|---|
| `PlanningGrid`, `GridCell`, `JobCard` | `TeamBoard` (one team, a planned-work row, guests, away, hours, crowded and overdue flags, drag to move, double-click to add) |
| `use-planning-data` | `useBoard` (day, week or month view, rolling window, optimistic moves that roll back) |
| unscheduled jobs | the "Not yet given a day" rail |

Still to bring across, in the order the tools need them:
1. `JobDrawer` and `CreateJobModal`, as slots the tool fills (templates, plots and trials differ by tool).
2. `DayPlanner` and `MonthCalendar`.
3. Bulk select and the job menu.
4. Each viewer's own person order.
5. Day hours / TOIL once Administration holds them.
6. Weather chips.

## Develop

```sh
npm install
npm test          # layout rules, dates, store, Administration client
npm run typecheck
```
