# UPK-482 — Safety revives a reviewer that is only resting instead of answering the check unavailable

ID: UPK-482
Status: done
Type: bug
Created: 2026-11-16
Project: upkeep

## Why

R-699 (report 351). Safety answered quiet-jackal's gated call "checker unavailable: reviewer sess-b223eb94-abca is resting — revive it first", and sess-a4ca2050-e6b0 the same way earlier that day. In `examples/stations/brian/stations/safety/reviewer.ts`, `standingFor` treats a reviewer as resting only when the board shows it not alive and it is not in `revived`. `revived` is cleared only when a pass sees the session alive and set after a wake, so a reviewer woken and back at rest before any pass saw it alive stayed in `revived`: `conversationFor` skipped the wake and prompted it, `sessions.prompt` threw `SessionResting`, and the check was answered unavailable.

## What

- When prompting a reviewer fails because it is resting (`SessionResting` or `TurnNotRunning`), Safety drops it from `revived`, revives it through the existing wake path with the same words, and delivers the check once more. A failed revive starts a fresh reviewer, as wake already did.
- A second check meeting the same resting reviewer while the wake runs waits on that wake and is delivered to whichever reviewer it produced, so concurrent checks revive it once.
- The test fake now refuses a prompt to a resting session, as the daemon does.

Tests: `examples/stations/brian/stations/safety/reviewer.test.ts` ("a woken reviewer back at rest before any pass saw it alive").

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
