# UPK-488 — A model or program the person picks stays until the person changes it

ID: UPK-488
Status: done
Type: bug
Created: 2026-11-17
Project: upkeep

## Why

R-710 (report 350). Brian switched a session off the default model (Opus 5.5 on pi) and was switched back automatically a while later. `configure({ setting: "model" })` wrote only `run.configured.model` and kept `run.home` and `run.leftFrom`, and a person's program switch kept them too (`routedAsIs` in `relaunch`). So the ladder still owned the session: the idle sweep (`moveUp` from `routeRunning`), `reviveReleased` and `reviveOnce`/`homeDueOf` walked it back up the ladder, and `wornOn` wore the rung's model on the program hop. Brian asked for the fix as a freeze exception.

## What

- `configure` and `relaunch`/`switchProgram` take `by: "person" | "station"` (`ChosenBy`). The app's `sessions.configure` passes `person`; a station's (such as the Brian supervisor's provider-retry configure) passes `station`.
- When the person sets the model, `recordConfigured` drops `home` and `leftFrom`; when the person switches the program, `relaunch` lands it with neither. With `home` unset, `decide`'s idle branch stays put and `releasedRecordOf`/`homeDueOf` skip the session; a hard limit may still move it, and on the same program `wornOn` keeps the picked model.
- A station's configure keeps `home`, so a timed return still undoes an automatic move when the person has not chosen since.

Tests: `apps/daemon/src/conversations/conversation-host-usage-limit.test.ts` (a model the person picks on the fallback stays past the reset; the same on a resting fallback revived past the reset; a station's model keeps the return; a program the person switches to stays past the reset), `apps/daemon/src/sessions/session-host.test.ts` (the app's configure is the person's, a station's is the station's).

## Comments

- Landed in the commit that carries this ticket (R-710 · UPK-488).
