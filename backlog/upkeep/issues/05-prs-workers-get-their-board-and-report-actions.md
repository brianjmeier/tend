# UPK-05 — PR Workers are granted the board and report actions their brief tells them to use

ID: UPK-05
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

PR briefs tell Workers to draw with `boardFlowchart`, `boardTable` and
`boardMermaid` and to file `actions.prs.report`. PR Workers were granted no
board helpers, although PRs publishes them, and a Worker whose origin is a
session (a PRs sub-Worker, or one adopted and later briefed by PRs) got no
`actions.prs.*` task actions, so it could not file the report its brief
requires (R-29; R-33, R-34, R-47, R-50).

## What

`BOARD_HELPERS` moves out of `lib/lead.ts` into `lib/board-helpers.ts` and is
granted as `actions.<owner>.*` when the owner is PRs or Workers.
`workerCapabilityProfile` takes `briefedBy`: task actions follow the station
that briefs the Worker, else its origin as before.
`delegation.capabilitiesFor` passes it through, and PRs' `forSession` passes
`briefedBy: stationId` when its memory holds the session in a lane. PRs' own
delegation and babysitter adoption use the configured station id instead of a
hard-coded `"prs"`. An unbriefed sub-Worker still files no PR report.

## Comments

Fixed by the commit containing this ticket, `fix(prs): grant PR Workers their
board and report actions` (station code; reload). Mirrored into ai-sharing's
station folders.

Red: 12 passed, 2 failed (board helpers absent; briefed session-origin Worker
had no `actions.prs.report`). Green: 14 passed in `lib/worker-capabilities.test.ts`;
2361 passed, 0 failed across `lib`, `stations/prs`, `stations/workers` and
the root station tests after rebasing on `origin/main` (`--timeout 30000`;
source-bundling tests exceed the 5s default under load). `bun install --frozen-lockfile`,
`bun run check-types` and `bun run check-deps` passed.
