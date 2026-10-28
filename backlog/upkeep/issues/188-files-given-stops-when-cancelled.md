# UPK-188 — files.given stops waiting when its call is cancelled

ID: UPK-188
Status: done
Type: bug
Created: 2026-10-28
Project: upkeep

## Why

R-296 (report 165). From 2026-10-22 to 2026-10-28 the Mac daemon logged `ForeignWorkUnjoinedError: The files.given call did not end within 1000 ms of its cancellation` 87 times for brian_theoai_ai@dev-brian. The procedures map registered the given-file procedures as `read(input)` and dropped `execution.signal`, so `awaitChange` in `apps/daemon/src/sessions/given-files.ts` kept long-polling for up to 30 s after the Mac had cancelled, and the daemon let the call go.

## What

- `awaitChange` takes an optional `signal`. A stopped wait clears its timer, leaves the waiters and answers at once with the current listing; an already stopped one answers without arming a timer.
- `givenFileProcedures` passes a signal to `files.given`, and `buildProcedures` registers them as `read(input, execution?.signal)`.
- The other long-poll procedures (`sessions.await`, home mail collection) already pass their signal.

Tests: `apps/daemon/src/sessions/given-files.test.ts` (a stopped wait answers at once and leaves nothing waiting), `apps/daemon/src/transport/procedures.test.ts` (files.given hands the call's stop signal to the wait).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
