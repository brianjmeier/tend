# UPK-101 — Stations respect Brian's working hours: no Slack posts off-hours, only the allowed bots review, and an at-risk due date gets asked about

ID: UPK-101
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

Report R-129 (report 49). Stations treated every hour the same. Off-hours and at weekends, agents posted to Slack and asked Brian for decisions, and reviews he did not want kept running. Nothing noticed a due date slipping.

Brian's rules (2026-10-26, confirmed on board ask `ask:895a4e4b-ddfc-44fa-aceb-3fd6f515c59b`):
1. Working hours are 9:00–18:00 America/Los_Angeles, Monday to Friday.
2. No Slack posts outside his hours. Safety refuses them at its permission gate, and no station holds his Slack token.
3. Outside his hours, only Tarun's and Alan's bots review. Other reviews are fixed and dismissed.
4. A due date is at risk when the work left needs more working hours than are left. Backlog then asks Brian how to reprioritize or simplify. The ask does not wait (`waits: false`) and states its assumption.

Causes:
- Every Slack post is the agent's own Slack MCP tool, behind Safety's gate (`stations/safety/station.ts`), and nothing there knew the time of day.
- PR review requests and review handling in `stations/prs` had no notion of hours.
- Backlog's Linear queries loaded only a project's id and name, so no due date was ever read.

## What

- `lib/working-hours.ts` owns the hours. Its config holds the zone, days, start, end and an off-hours reviewer allow-list of `{login, marker}` entries. The defaults are `{REDDITARUN, /Silly Goose/}` and `{alanpog, /<!-- prra:(claim|close) /}`.
  - It offers pure functions on an injected instant: `isWorking`, `nextWorkingStart`, `workingHoursBetween`, `endOfWorkingDay`, `allowedOffHours`, and the wording `hoursLine`/`describe`.
  - Zone math goes through `Intl`, so daylight-saving changes are handled.
- Safety: one table of Slack send tool names covers MCP servers whose name contains `slack`.
  - Off-hours, those calls are refused, even when the rules allow them, with: "Outside Brian's working hours (9:00–18:00 PT, Mon–Fri). Keep the message and post it after Mon Oct 26, 9:00 PT."
  - Reads and searches pass.
  - Workers' collaboration guidance and Backlog's spec brief carry one line: the refusal is not a failure, so keep the message and post it later.
- PRs: the store resolves a `ReviewHours` rule once per pass and hands it to the facts.
  - Off-hours, `rereviewOwedBy` is empty, so no person is asked to review.
  - A fixed change request (at an older head) submitted off-hours lands in `offHoursDismissals`, unless its login and its body marker both match an allow-list entry.
  - The rerequest lane dismisses each one through GraphQL `dismissPullRequestReview`, once the fix lane is credited at the head.
  - A plain review from REDDITARUN or alanpog is dismissed. The configured review bot (CodeRabbit), Brian and the PR author are never dismissed.
  - In hours nothing changes.
- Backlog:
  - Linear's team query reads each project's `targetDate`. A new `BacklogDueTickets` query reads each open ticket's `dueDate`: for projects with a target date, and for every open ticket with a due date. The read is cached for an hour.
  - `TicketSource.dueDates()` returns one due date per project target, holding all its open tickets, and one per distinct ticket due date, holding the open tickets due by then.
  - `stations/backlog/due-dates.ts` estimates the work left as open tickets × `hoursPerTicket`, which defaults to 4 in `Settings.dueDates`. When that exceeds `workingHoursBetween(now, end of the due day)`, the project's lead raises one `sessions_ask`. Backlog's own lead raises it when the project has none.
  - The ask names the project, the date and the open tickets. It offers three options, recommended first: cut scope, move the date, prioritize the project. It sets `waits: false` with an assumption.
  - Asks are recorded in `backlog.due-asks.json`. A new ask goes out only when the date moves or fewer tickets stand open than when it asked.

## Comments

- Tests:
  - `lib/working-hours.test.ts`: Friday 17:59 PT is working and 18:00 is not. From Saturday the next start is Monday 9:00 PT. Both daylight-saving changes are handled. Working hours across a weekend count only weekdays. The allow-list needs both the login and the marker to match.
  - `stations/safety/tend.station.test.ts`, which fails before the fix: a Slack send at Saturday 10:00 PT is refused with the wording above. Off-hours reads and searches pass. On a weekday at 10:00 PT the usual rules decide.
  - `stations/prs/ticks.test.ts`: off-hours a fixed change request asks no person. Reviews from REDDITARUN and alanpog with their markers are kept; without them they are dismissed, and so are other people's. An unfixed change request is not dismissed. In hours the reviewer is asked again and nothing is dismissed. The prs harness runs always-in-hours by default, so the existing prs tests are unchanged.
  - `stations/backlog/due-dates.test.ts`: 10 open tickets with 8 working hours left raise exactly one ask, with `waits: false` and an assumption. The next pass, and a restart, do not ask again. A moved date asks again, and so does a drop in the open count. A project with enough time raises nothing. With no lead on the board nothing is asked.
  - `stations/backlog/sources/linear.test.ts`: the decoder accepts `targetDate` and `dueDate`, refuses non-dates, groups by project and date, and reads again only past the hour.
- Gates:
  - Green: `check-types`, `check-deps`, the station suites, and the repo-wide station-source tests.
  - Two tests time out under this machine's load on clean main as well: `tests/acceptance/rules-engine-lab.test.ts` "lab copies…" and `stations/prs/properties.test.ts`. Both pass alone or with a longer timeout.
- Out of scope: the coordination design (R-159), and UI.
- Not gated: `actions.prs.requestReview`, an agent's own explicit request. Only the station's own requests are gated.
- Commit: see the commit that adds this file.
