# UPK-32 — A woken conversation clears "waiting for an agent" before it re-sends the failed prompt

ID: UPK-32
Status: done
Type: bug
Created: 2026-10-22
Project: upkeep

## Why

Two conversation-host sign-in tests failed about 1 run in 3 (R-82, from R-79's
report 16): "with no free rung it waits with the signed-out note…" and "a held
worker gets a waiting question…". The person could see the same thing: after a
sign-in woke a held conversation, its glance could still say "waiting for an
agent" while the re-sent prompt was already running. `wakeHeld` cleared
`heldForAgent` and fired the summary write without awaiting it, then re-sent the
failed prompt, so the prompt could reach the agent before the glance changed.

## What

- `wakeHeld` in `conversation-host.ts` awaits the summary write that drops
  `waitingForAgent` before it re-sends the failed prompt or hands off. When no
  rung is free, the re-armed hold keeps its fire-and-forget write.
- New test "a woken conversation's glance stops waiting before its failed prompt
  is sent again": the agent's `encode` records the glance at the moment the
  re-sent prompt is encoded. It failed on every run before the fix.
- The held-worker sign-in test had a second race: it read the `tend-asks` board
  as soon as the ask was recorded, but the widget is drawn by a later write. It
  now waits for the widget. The `waitingForAgent` assertions are unchanged.

Both named tests passed 20 runs in a row, and the full file is green (463 tests).

## Comments

- Landed in the commit that adds this ticket (size: install).
