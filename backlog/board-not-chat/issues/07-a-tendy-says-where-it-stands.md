ID: BNC-07
Status: in-review
Type: task
Created: 2026-11-24
Blocked by: ruling 8; BOARD-2 (in flight)
Spec: [A board, not a chat](../spec.md), built by [the plan](../plan.md) as STATUS-1

# A Tendy says where it stands in one line that replaces the last

**Why**: Fifteen reports were appended where one line overwritten would do. A Tendy's line in every list above it is today the tail of its last message, kept in memory only, with no age of its own.

**What**: `tendy.standing` sets one short line that replaces the last, kept with the Tendy and its time, surviving a restart. Every list of Tendies shows it with its age, on every machine. The tool answers that the line is shown on every board above and should not be repeated.

**How it is proved**: a Builder's line shows on the head's board with its age, a second replaces it, it survives a restart, and a far Tendy's shows too. `toolkits/tendy/index.test.ts`, `apps/daemon/src/tendies/index.test.ts`, `packages/view/src/fill.test.ts`, `apps/daemon/src/machines/listings.test.ts`.

**Ref**: `apps/daemon/src/turns/index.ts:1011-1027` (the line is the last words, in memory), `packages/view/src/fill.ts:167`, `apps/daemon/src/tendies/index.ts:1533` (a row's age is its start).

## Comments
- 2026-11-28: built on brian/night-standing. `tendy.standing` sets one line of at most 80 characters, kept on the Tendy's record with the daemon's time; every list of Tendies shows it with its age in place of the last words, on both machines. No region (ruling 8); the roles do not pick it yet (BNC-09).
