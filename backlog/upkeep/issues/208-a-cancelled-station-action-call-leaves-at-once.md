# UPK-208 — A cancelled station action call leaves at once with the stop's reason

ID: UPK-208
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-307 (report 176, alpha.176). Cancelled `actions.safety.verdict` calls on the devbox did not end within 1 s of cancellation, so the daemon logged ForeignWorkUnjoinedError and let them go (3 times, Oct 26–28, around the 14:05Z restart). The verdict handler is synchronous; the wait was in the daemon. `makeActionProcedureResolver` (`transport/procedures.ts`) dropped the call's `execution.signal`, and `invokeAction` (`stations/station-hosting.ts`) took none, so no await between the RPC and the station heard the stop: grant admission (`admitGrantedCall`: capability declaration, the gate, the per-session grant lock, the issuer's review, the journal) and the action body itself. A verdict parked in admission ran after it was let go, when its check was gone, which is why the logged stacks start at `reviewer.verdict` (station.ts:318) rejecting.

## What

- `invokeAction` takes the call's signal (its 7th argument), and the action resolver passes `execution.signal` for every station action, not only Safety's.
- A cancelled call rejects at once with the signal's reason, whether it waits in admission or in the action; an action admitted after its call was cancelled never runs. The action's `ctx.signal` aborts on either the station's stop or its call's.
- The admission that was left goes on and records its call in the grant journal; the next call is served.
- Safety's handler is unchanged.
- Tests: a call cancelled while a busy review holds its admission leaves with the reason, never runs, and the next call is answered; a call cancelled while its action is busy leaves with the reason and the action hears the stop (station-hosting); a shutdown ends a station action call inside the bound with nothing let go (daemon-server).

## Comments

- Landed in the commit that adds this ticket.
- R-212 does not share this root: it was a Safety loop pass that ignored `ctx.signal` in station code (UPK-133). R-183 and R-188 are not in this tree or the Upkeep requests; if they were action calls they share this root and this fixes them.
- `grant-journal.test.ts` "opening a large per-call journal…" times out at 5 s on this Mac under load average ~48, on unchanged main as well; it passes in 11 s with a longer timeout. Unrelated to this change.
