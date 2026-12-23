ID: QA-13
Status: backlog
Landed:
Type: task
Created: 2026-12-23
Project: self-testing

# Small gaps the reviews of 23 December left

**Why**: None of these was worth holding a change for, and none has been seen by a
person.

**What**: - `apps/daemon/src/porting/git.ts`: a `tsconfig.json` deleted between the look
and the read makes that port attempt fail.

- `tests/journeys/cut-off.test.ts` takes the first new home in `/tmp` as its
  own.
- `apps/daemon/src/settings/followers.ts`: a save that fails as a turn ends
  leaves one old request saved for good.
- `packages/programs/src/acp/conversation.ts`: a late piece of the turn before
  counts as a sign of the new one.
- `apps/daemon/src/machines/listings.ts`: the mark that a machine's listing
  cannot be read stays until the next good one, not until the link drops.
- `apps/daemon/src/compose.ts`: with a garden, its parent and Home on three
  machines, Automations are read from the nearest one.
- `tunnels.*` calls from a linked machine could declare `changesOutsideTend`.

**How to verify**: each has a test that fails today, or is struck from the list with the
reason.
