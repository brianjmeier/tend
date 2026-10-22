# UPK-36 — The PRs visual fixtures render the current Pull Requests view again

ID: UPK-36
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

R-87, from report 21: `visual.html?state=design-adoption` and
`visual.html?state=shell&layout=m3prs` crashed on tend main, so the Pull
Requests page could not be screenshotted from its fixtures and UPK-34's builder
wrote a throwaway harness instead.

Two stale fixtures, two crashes:

- `design-adoption`: its Workers sample (the default selection) built sessions
  as untyped objects with no `conversation.asks`, and
  `examples/stations/brian/lib/session-life.ts` reads `conversation.asks.waiting`
  ("reading 'waiting'"). The page threw before Pull Requests could be chosen.
- `shell&layout=m3prs`: the shell's `prs` station carried `s2PrsBoard`, the
  pre-redesign draw (`yours` / `market` / `fixing`). The current view reads
  `draw.rows`, so it failed with "rows is not iterable" and showed "view not
  loaded".

## What

- `tooling/visual/src/design-adoption-fixture.tsx`: `session()` returns the
  protocol's `TendBoardStation["sessions"][number]`, with `asks`, `callsign`
  and `identityRevision`, so `check-types` names the next field the fixture
  misses.
- `tooling/visual/src/visual-fixtures.ts`: the shell's `prs` station draws
  `s2PrsDraw`, built by the station's own `drawOf` (`prs/testing/board.ts`)
  over the PRs the sidebar names, so the draw follows the station's shape.
- `tooling/visual/src/prs-fixtures.test.tsx`: mounts `DesignAdoptionFixture`,
  chooses Pull Requests and expects PR rows; mounts the PRs view over the
  shell state's `prs` draw and expects PR rows. Both failed before the fix.

## Comments

- Landed in the commit that adds this ticket (size: reload).
- Screenshots (1440×900, served by the desktop vite config, fixture views
  built with `bun tooling/visual/fixture-views.ts examples/stations/brian/stations`):
  `/tmp/r87/shots/design-adoption-prs.png` (7 PR rows, no page error) and
  `/tmp/r87/shots/shell-m3prs.png` (4 PR rows shown, no page error).
- Not changed: the older PR desk states (`prs-desk`, `prs-desk-3473`,
  `prs-market`, `smart-search`) still carry the pre-redesign `s2PrsBoard`
  draw and its tests pin that shape.
