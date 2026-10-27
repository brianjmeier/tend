# UPK-118 — Stop wins over everything in flight: a tool result, queued delivery, steer or wake never restarts a stopped turn

ID: UPK-118
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-167 (report 73). Brian pressed Stop; the session showed "stopping", then carried on working. Brian, 2026-10-26: "stopping should mean stop and should have like the higher priority of everything."

Causes, each reproduced with a fake program on Pi, Claude Code, Codex and OpenCode:

- The daemon sent work after the stop itself. Once the stopped turn settled, `drainHeld` in `apps/daemon/src/conversations/conversation-host.ts` sent held mail as a new turn, and mail or a station steer sent `when: now` after the stop started one at once.
- A turn the program started on its own after the stop (a tool result coming back, a wake) cleared the stop in `passTurnEdge` and ran on. Nothing stopped it again.
- OpenCode: a chunk the program sent after its turn ended set the adapter to running (`foldChunk` in `packages/tend/src/opencode-transport.ts`), and no prompt was left to end that run, so the card read running for good.
- A program that ignored the abort stayed "stopping" for as long as it ran.

## What

- A person's stop of a running turn sets `isStopLatched` on the conversation in conversation-host, the one owner. While it is set:
  - mail, station prompts and steers are held, whatever their delivery or `when`; `when: running` mail is refused as no turn running;
  - held messages do not drain, and the empty-turn nudge is not sent;
  - a turn the program starts on its own is stopped again and reads "stopping" until it settles.
- The latch clears on the person's next send, which goes ahead of everything held, or on Continue. Held messages then go after it in order. A stop that fails restores the latch as it was.
- A message the person queued before the stop is their next send: it goes once the stopped turn ends and releases the latch, and what else waited goes after it. (The app's Stop recalls those messages into the composer first; this is for the plain abort verb, which the install gate's update hold uses.)
- After `STOP_GRACE_MS` (5 s), a turn still running after the stop is cut by putting the conversation to rest (the existing hard stop), recorded as interrupted by the person.
- A relaunch carries the latch to the new child, so Stop before any answer (`recall`, UPK-109), whose rewind relaunches, still holds what waited.
- A station's stop (`by: "tend"`, e.g. the permission checker's) sets no latch: its own verdict after the stop is still delivered.
- OpenCode's abort ack ends a run that no prompt holds open: the words are kept as an item, then idle and settled.

Tests: `apps/daemon/src/conversations/conversation-host-stop.test.ts`, for each of Pi, Claude Code, Codex and OpenCode: a tool result after the stop starts no turn and the session ends idle and stopped; a steer and a queued mail wait for the person's message and go after it; a program that ignores the stop is rested after the grace; Continue releases held mail. Also a wake the program starts on its own is stopped again, and a station's stop latches nothing. `packages/tend/src/opencode-transport.test.ts` covers the unheld run; `conversation-host-recall.test.ts` checks mail held behind a recalled turn stays held, on all five fakes. The fake programs gained `--resumes-after-stop` and `--ignores-stop`.

Size: install.

## Comments

- Landed in fd52849.
- The update hold in `tests/acceptance/conversation.gate.ts` (steady-whale, 2026-10-26) waited forever after that commit: the latch held the person's own queued message, so the conversation never went idle. Fixed in the follow-up commit: the person's own queued message goes after the stop.
