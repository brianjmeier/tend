# CS-19 — Three full-suite flakes are named, reproducible and gone

ID: CS-19
Status: needs-triage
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

- [ ] Each of the three is reproduced on its own with the cause named from the code, then
  fixed; any one that cannot be fixed deterministically is quarantined with its own ticket.
- [ ] Three consecutive full runs on a quiet machine report no failure.
- [ ] A flake that appears later is caught by the run that saw it, with the failing output
  kept beside it.

## Comments

2026-10-12 — filed from the `feat/station-handoffs` worktree. Left alone there because that
branch cannot reach any of the three.
