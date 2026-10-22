# UPK-18 — Monitors wake a session at a time and watch PRs per head, and every lead can hold them

ID: UPK-18
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Nothing woke a resting session at a time or on a schedule (R-27, R-68): the
PRs lead asked for hourly #pr-market updates and fell back to detached
scripts calling `tend call sessions.send` with its inherited session token,
which stopped working once the session rested and was revived ("The session
mail authority changed before admission"). Leads could not hold monitors at
all: monitors lived only inside Workers, keyed by a Worker's slot, granted
only to Workers' own sessions. Waiting for "CI green and CodeRabbit approved
at the current head", once per head and including PRs opened later (R-43),
needed polling: the PRs lead's `watch` covers only listed PRs and the
fixer/gaveUp/plate/listed facts. Brian ruled 2026-10-22: native timed watch
and PR predicates, built with monitors as the primitive.

## What

- `lib/worker-monitors.ts`: a record has a `kind` — absent or `check` (old
  files decode unchanged), `timer` `{at?, everyMinutes?, dueAt}`, or `pr`
  `{prs: number[] | "open", require, firedHeads}` with `then`. The owner is
  the record's `sessionId`; `slot` is optional and Workers-only. The cap of
  five applies to every owner.
- `lib/monitor-kinds.ts` (pure): `dueTimers` (a one-time timer fires once; a
  repeating one fires once for any number of missed beats and is next due on
  its own beat), `prMatches` (`ci-green-at-head`, `bot-approved-at-head`, once
  per head; `"open"` takes PRs listed later).
- `lib/session-monitors.ts`: arming (`wakeAt`, `watchPrs`), `listFor`,
  `remove`, and `pass(reach, liveSessions, prs?)`, which lets go of slotless
  monitors whose owner left the board and mails each timer due and each PR
  watch newly met (one mail a pass listing every PR; `then: act` runs the
  action as the owner with `pr` added).
- `stations/prs/facts.ts`: `reviewBotVerdictAtHead`, the review bot's latest
  review state when it is on the head, so evaluation reads station memory.
- `lib/lead-monitors.ts` and `lib/lead.ts`: every lead holds `wakeAt`,
  `listMonitors`, `removeMonitor` (and the PRs lead `watchPrs`) on its own
  station, granted and named in its skill; anyone else is refused. Workers,
  PRs and Backlog run the pass in their loops. The Lead Worker also holds
  `addMonitor`; Workers' `addMonitor` takes `kind: "timer"` and gains
  `wakeAt`, and a Worker's check path is unchanged.
- Guidance: the lead skill's "Wake yourself at a time" section, the PRs
  lead's pointer from `watch` to `watchPrs` for CI and review-bot waits, the
  `worker-monitors` skill, and `docs/worker-monitors.md`.

No daemon change: the station loop's 30 seconds is the granularity, and the
mail revives a resting owner.

## Comments

Fixed by the commit containing this ticket; mirrored into ai-sharing brian-setup/tend, `feat(stations): monitors wake a
session at a time and watch PRs per head, and every lead holds them` (station
code; reload).

Red first: `lib/session-monitors.test.ts` failed to load (no timer or PR
kind), `stations/prs/facts.test.ts` failed on the missing verdict. Green:
`bun install --frozen-lockfile`, `check-types`, `check-deps`, and
`env -u CLAUDECODE bun test lib stations testing` under
`examples/stations/brian` (3140 pass after rebasing on origin/main).

Decisions: the owner field stays `sessionId` (no rename, old files untouched).
`at` and `everyMinutes` may be given together (first wake at `at`, then every
interval), so "09:00 every day" is one timer; a repeating timer steps on its
own beat (`dueAt + k·every`), which equals `now + every` when a pass lands on
the beat and does not drift by the loop's lateness. `bot-approved-at-head`
reads the bot's latest review, so a later COMMENTED review on the same head
does not count as approved. `runCheck` was left out of the shared runner:
Workers keeps its own check path.

Follow-up from the commit security review: a PR watch that acts now checks
its action as its owner for every PR it names when it is armed (as a Worker's
acting check monitor does), and refuses `["open"]` with `act`, so it can
never press on a pull request nobody named. The call at fire time still goes
through Tend's own grant and policy check.
