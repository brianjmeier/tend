# CS-19 — Three full-suite flakes are named, reproducible and gone

ID: CS-19
Status: ready-for-human
Type: bug
Created: 2026-10-12
Spec: [Core stability](../spec.md)

## Problem

Three tests fail only under the full suite and pass when their files run alone, so every
full-suite verdict carries a shrug and a re-run:

- `apps/daemon/src/bootstrap/daemon-sidecar.test.ts` — "normal bootstrap reclaims its
  killed private socket through the dead-owner lock and publishes 0600" (581 ms when it
  failed).
- `apps/daemon/src/conversations/conversation-host.test.ts` — "a conversation put to rest
  mid-turn wakes to the mail it was holding" (70 ms when it failed).
- `packages/renderer/src/chat/chat-session.test.ts` — "a spent ladder stands failed with
  its reason; Retry walks it again under the same id" (timed out after 5000 ms).

Seen 2026-10-12 in the `station-handoffs` worktree (branch `feat/station-handoffs`, based
on `809295a90`): `bun test` → 12549 pass / 213 skip / 18 todo / **3 fail** across 12783
tests and 1419 files in 1091 s. The same three files alone on that worktree → 505 pass /
0 fail. Nothing in that branch reaches daemon bootstrap, conversation hosting or the chat
controller, so the failures are load- or timing-shaped: a private-socket ownership race, a
mail delivery raced by a turn's end, and a five-second timeout under parallel load.

## Outcome

The full suite gives one verdict a person can trust: a red run means broken, and the flakes
are fixed (or quarantined with the cause named) rather than re-run away.

## Acceptance criteria

- [x] Each of the three is reproduced on its own with the cause named from the code, then
  fixed; any one that cannot be fixed deterministically is quarantined with its own ticket.
- [ ] Three consecutive full runs on a quiet machine report no failure. (Owed: see 2026-10-14.)
- [ ] A flake that appears later is caught by the run that saw it, with the failing output
  kept beside it.

## Comments

2026-10-12 — filed from the `feat/station-handoffs` worktree. Left alone there because that
branch cannot reach any of the three.

2026-10-14 — the three causes, each fixed and passing 10 runs in a row:

- Bootstrap: the first station pass after serving starts the source publication relay; a
  SIGTERM during that pass made `start()` throw "Publication relay is shutting down.", the
  drain reported a failure and the daemon exited 1. A relay asked to start while it stops
  now starts nothing (`fix(machines): a daemon stopped as its first station pass lands
  exits cleanly`).
- Mail held behind a turn: not a lost delivery. Pi's user rows arrive with the history read
  after the settle, the agent's reply arrives live; the test waited for the reply text and
  counted user rows in the gap. It now waits for the mail's own row (`test(conversations):
  wait for held mail's own row, not the agent's echo of it`).
- Chat spent ladder: after the App and sign-in suites run in the same process, a
  `setImmediate` waits for the next real wake; the test clock stepped through those and
  crossed 5 s. It steps through zero-delay timers now (`test(chat): step the controller
  clock through timer turns, not setImmediate`).
- A fourth of the same shape: four fork tests in `conversation-host.test.ts` forked once the
  reply text showed, before the host settled, and fork refused with "Wait for the current
  run to settle" (seen 1 in 12 file runs). They settle through the host's own settled event
  now (`test(conversations): fork tests wait for the host's own settle before forking`);
  12 file runs, three at a time, all clean.

Three consecutive full runs on the landing worktree (12884 tests, about 1200 s each): none
of the flakes above appeared; runs 1 and 2 failed the same 7 tests and run 3 the same 6, all
deterministic, so the full-run box stays open. `rules-engine-lab.test.ts`
failed on main because the lab fixture GitHub did not serve the prs review history (fixed in
the same landing, and it passed in run 3). `install-station-types.test.ts` and
`tooling/verification/runtime-resources.behavior.test.ts` need installed dependencies in the
checkout and fail in a worktree whose `node_modules` holds only the Vite cache. Still owed:
three clean full runs on a checkout with its dependencies installed.
