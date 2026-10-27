# UPK-144 — The Backlog loop stops when told

ID: UPK-144
Status: done
Type: bug
Created: 2026-10-27
Project: upkeep

## Why

R-228 (report 122). On the devbox the Backlog loop ignored its cancellation four times and the daemon let it go after 1 s with ForeignWorkUnjoinedError. `loop.run` in `examples/stations/brian/stations/backlog/station.ts` awaited about thirty steps in sequence and never read `props.signal`, so a pass let go kept writing the store, drawing, mailing leads and settling requests after the station had moved on, racing the next pass.

## What

- The loop body runs under `passSteps(props.signal)` from `lib/pass-step.ts`, as Safety, Pantry and Upkeep do. Each step checks the signal before it starts; a stop ends the pass with `PassStopped`, which the loop takes as a quiet stop.
- Steps that write the store (`tick`, `pruneIntents`, `publish`, the `settle*` passes) finish the write they started; no later step starts. Every other step is let go at the stop. The draw is left out when stopped.
- The order and content of the steps are unchanged. No tend call the loop makes takes a signal, so none is passed on.

Tests: `tend.station.test.ts` — a pass stopped while the ticket index blocks ends at once with no later step and no draw; an already-stopped pass does nothing; an unstopped pass runs every step through to the draw.

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
