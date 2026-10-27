# UPK-139 — permissions.judge stops waiting for the checker when its call is cancelled

ID: UPK-139
Status: done
Type: bug
Created: 2026-10-26
Project: upkeep

## Why

R-189 (report 87), second fix. After UPK-126 synced, `permissions.judge` still ignored its stop on the devbox at 01:30 and 02:20 UTC on 27 Oct, both times while the daemon drained for an update. The daemon let the call go after 1 s with `ForeignWorkUnjoinedError`. UPK-126 had threaded a stop into Safety's station check, but it was the wrong stop. The RPC ignored its own signal: `procedures["permissions.judge"]` never handed `execution.signal` on, and `call-gate.ts` `judge`/`ask` waited in `heardWithin` for up to 45 s (`CHECK_DEADLINE_MS`), behind the session's queue. The station check runs detached in `decidingOf` with its activation's signal, which the RPC's cancel never reaches.

## What

- `procedures["permissions.judge"]` passes `execution.signal` to `judgeProgramCall`, which passes it through `judgeMappedCall` and `gateMappedCall` to `gate.judge(call, stop)`. Other gate callers pass `null` and behave as before.
- On abort, `heardWithin` stops waiting, and a call queued behind another for the same session stops waiting on it. Either way the call answers at once with the gate's `pending` answer (`PERMISSION_PENDING`). A later call for that session is asked right away.
- The detached check may still finish. Its verdict is handled as for a call that ran past its deadline: it is told to the agent late, and a late allow leaves a short pass. It is never applied to the cancelled call. The 45 s deadline and the station code are unchanged.

Tests: `apps/daemon/src/permissions/call-gate.test.ts`, "a call whose caller stops waiting":
- a judge whose checker never settles answers pending at once when stopped, or when already stopped;
- a call queued behind a stopped one is asked right after;
- a queued call's own stop ends its wait;
- a late verdict is told as for a call past its deadline;
- an unfired stop leaves the call waiting for the verdict.

`apps/daemon/src/transport/procedures.test.ts`: a cancelled `permissions.judge` RPC answers pending at once (it waited 5 s+ before).

Size: install.

## Comments

- Landed in the commit that adds this ticket.
