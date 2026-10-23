# UPK-70 — The sign-in notice test waits for the notice instead of asserting it before the host delivers it

ID: UPK-70
Status: done
Type: bug
Created: 2026-10-23
Project: upkeep

## Why

Report R-127 (the Upkeep keeper). The alpha.140 install:local gate failed on "a sign-in process that never offers an address does not hold back the worker that moved on" (`apps/daemon/src/conversations/conversation-host.test.ts`), so nothing was published. The host calls `policy.signedOut(notice)` concurrently with moving the worker to fake-b, and nothing orders that call before fake-b writes its lines. The test waited for fake-b's lines, then asserted `notices` had length 1 at once; under the parallel shard load fake-b's lines landed first and it saw 0.

## What

- Test only. The test's `signedOut` now waits on a `movedOn` resolver, released after fake-b's lines are seen, before it records the notice, so the race the shard load hit happens on every run. With the old assertion that fails ("Expected length: 1, Received length: 0").
- The notice is awaited through `until(() => notices.length === 1 ? notices : undefined, "the sign-in notice")` and then asserted to have length exactly 1. No sleep or retry.
- The sibling tests in "the sign-in question end to end" do not read `notices` right after another wait (they await `sessions.signedOut` directly or wait through `until`), so they are unchanged.

## Comments

- Verified: the test alone 3/3, the whole file (470 pass), and `bun run tooling/test-shards.ts core` (5060 pass, 0 fail). One earlier core-shard run had a single other failure whose name was not captured; the rerun was clean.
- Commit: see `fix(conversations): the sign-in notice test waits for the notice` on main.
