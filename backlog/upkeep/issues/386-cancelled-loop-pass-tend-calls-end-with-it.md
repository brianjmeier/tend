# UPK-386 — A cancelled loop pass's own Tend calls end with it, so every station's loop stops when told

ID: UPK-386
Status: done
Type: bug
Created: 2026-11-08
Project: upkeep

## Why

R-523 (report 285; also #122, #187, #284). Station loop passes on dev-brian ignored cancellation and were let go: Safety's loop twice ("The safety loop run did not end within 1000 ms of its cancellation"), Workers' five times, Backlog's once. `startLoopHost` (`apps/daemon/src/stations/loop-host.ts`) aborted a per-pass signal on stop, reload and the 10-minute deadline, but handed the station its long-lived Tend handle, so the Tend calls a pass was awaiting never noticed. A let-go pass kept running beside its replacement and kept writing through the station's handle; for Safety, two reconcile/draw passes raced.

## What

- `passBoundTend` (`apps/daemon/src/stations/pass-handle.ts`) is a per-pass view over the station's handle with the same shape. Once the pass's signal aborts, every in-flight call through it rejects at once ("…no longer waits on this Tend call; a call already sent may still finish where it runs.") and every new call is refused ("…its Tend handle refuses every further call."), both carrying the abort reason as `cause`. Calls already sent elsewhere may still finish there; idempotency is unchanged.
- `startLoopHost` gives each pass its own bound handle. Station code, actions, arrival and prompted handlers are unchanged.
- A pass still let go while blocked in its own non-Tend work can no longer act through Tend.

Tests: `apps/daemon/src/stations/loop-host.test.ts` — a pass awaiting a never-answering call ends within the stop bound; a pass past its deadline ends at its pending call instead of being let go a deadline later; a let-go pass's later call is refused; a pass that is not stopped calls normally.

Size: install.

## Comments

- Landed in the commit that adds this ticket.
