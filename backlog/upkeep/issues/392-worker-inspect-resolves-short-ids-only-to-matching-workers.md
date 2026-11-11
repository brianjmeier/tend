# UPK-392 — Worker inspect resolves short ids only to matching Workers

ID: UPK-392
Status: done
Type: bug
Created: 2026-11-11
Project: upkeep

## Why

R-533 (report 242). A Worker inspected its builder by a short id prefix to find its session, and the rebase instructions meant for the builder were mailed to the Lead instead. `inspect` (`examples/stations/brian/lib/worker-recovery.ts`) filtered only by an exact slot or session id, so a short id answered no Worker at all, with no refusal saying so, and the caller went looking for a session elsewhere. An identifier must never fall back to the caller, its supervisor, or an unrelated session.

## What

- `inspect` resolves `workerId`, `slot` and `sessionId` only among the Workers the caller may inspect: an exact id wins, otherwise a unique prefix. It answers that Worker with its canonical workerId and its own sessionId.
- An unknown id refuses with "No Worker you can inspect has the id …"; an ambiguous prefix refuses and names the Workers it matches. A Worker outside the caller's tree never resolves.
- `self: true` stays its own path and still answers the caller's own record.

Tests: `examples/stations/brian/stations/workers/tend.station.test.ts` (a short Worker id inspects only the one Worker it names).

Size: reload.

## Comments

- Landed in the commit that adds this ticket.
