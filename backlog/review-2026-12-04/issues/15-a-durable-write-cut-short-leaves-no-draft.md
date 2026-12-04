ID: REV-15
Status: needs-triage
Type: bug
Created: 2026-12-04
Project: upkeep
Spec: [Review of 4 December 2026](../README.md)

# A durable write cut short leaves no draft behind

**Why**: The state store now sweeps part files no document names when it opens (this review), but the dot-named `.tmp` drafts that `writeDurable` in `packages/world/src/real.ts` leaves after a crash are not swept by anyone.

**What**: The writer's opening removes its own drafts (`.<name>.<pid>.<n>.tmp`) in the state folder under the lock.

**How it is proved**: A crash test on the fake files that leaves a draft, then opens.

**Ref**: `apps/daemon/src/state/crash.test.ts`.

## Comments
