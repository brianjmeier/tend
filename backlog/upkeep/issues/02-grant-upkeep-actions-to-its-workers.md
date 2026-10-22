# UPK-02 — Upkeep's keeper and builders receive their station actions

ID: UPK-02
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Upkeep's keeper and builders run as Workers with an Upkeep station origin.
`lib/worker-capabilities.ts` recognized only Backlog, PRs and Retrospective as
task-action stations. Their catalogues therefore omitted every Upkeep action;
the keeper could not process reports and builders could not hold or land work.

## What

Add Upkeep to `WorkerActionStationIds` and `TASK_ACTIONS`, granting `merge`,
`ask`, `askReporter`, `writeSpec`, `notTend`, `hold` and `landed` through the
`@action` grant. Wire the configured Upkeep station ID in `profile-workers.ts`
and update explicit station-ID fixtures. Existing keeper/builder authorization
checks remain unchanged; `dismiss`, `installed` and `fix` stay person-only.

Regression tests cover Upkeep-origin Workers owned by Workers or Upkeep,
custom station IDs, person-only exclusions and unrelated-origin isolation.
Station `lib` paths in Tend are symlinks to the shared owner, so all nine
stations receive the same implementation. The setup's real copies receive the
same capability files and scoped caller/fixture edits, preserving setup-only
voice configuration and tests.

## Comments

Fixed by the commit containing this ticket, `fix(upkeep): grant station actions
to keeper and builders` (station code; reload). Mirrored under ai-sharing's
`brian-setup/tend/lib/` and `brian-setup/tend/contexts/*/lib/`.

Red: 9 passed, 3 failed because the Upkeep action grant was empty. Green:
142 passed, 0 failed across worker capabilities, delegation, clone transfer,
agent-callable UI actions and Upkeep station tests. `bun install
--frozen-lockfile`, `bun run check-types` and `bun run check-deps` passed using
Bun 1.4.3 (the default Bun 1.3.2 is below the suite's required 1.4.2).
