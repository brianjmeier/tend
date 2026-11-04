# UPK-343 — Workers compact themselves through Workers, which runs the compaction once they rest and tells them to carry on

ID: UPK-343
Status: done
Type: bug
Created: 2026-11-04
Project: upkeep

## Why

R-467 (report 275), with R-468. A Worker could call `sessions.compact` with a keep note, but the daemon's turn-end compaction (`compactAtTurnEnd`/`compactIfAsked` in `apps/daemon/src/conversations/conversation-host.ts`) runs only when its gate holds at that moment. It was seen stranded when queued mail arrived at the turn's end, and when the conversation was moved off its home account. The Worker then slept, and a retry was refused because the old request was still set. Only batch Workers were told self-compaction exists. Brian chose a fix inside Workers only: no daemon change, and other stations' sessions keep today's behaviour.

## What

- `actions.workers.compactMe({ keep })` (`lib/self-compaction.ts`, wired in `stations/workers/station.ts`): only a Worker of this station may call it, and only for its own conversation; the person and other sessions are refused. A program whose live description has no `compact` action is refused with that reason. The request `{ sessionId, keep, askedAt }` is kept in `self-compactions.json` beside the roster, so it survives a reload. A second call before it runs replaces the note.
- Every loop pass compacts each stored request whose Worker rests (not running, compacting, stopping or waiting, and no question open) with `tend.sessions.configure({ setting: "compact", value: null })`, where it stands, moved off its home account or not. It then sends `Tend compacted your conversation. Carry on from your note: …` queued, so it starts the next turn, and clears the request. A refused or failed configure is logged and sends `Tend could not compact: <reason>. Carry on from your note: …`. The request is claimed in the file before configuring, so overlapping passes compact once; a claim left by an earlier activation runs again after a reload.
- Briefs: batch Workers' goal and queued tickets name `compactMe` after each ticket's commit, and every other Worker's goal ends with one line naming it at a natural break. Both are gated on the tend's `sessions.configure`; no brief names `sessions_compact` any more. `compactMe` is granted to Workers' own Workers.
- Program capability is not visible to a station before a Worker launches, so the brief is gated on the tend, and the program is checked when the Worker calls the action.

Tests: `lib/self-compaction.test.ts`, `stations/workers/tend.station.test.ts` (compactMe, batch and ordinary briefs), `lib/worker-capabilities.test.ts`.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
