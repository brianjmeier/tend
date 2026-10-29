# UPK-275 — The memory line counts memory that really exists: reservations end when the work runs, agent starts ask what their program uses, and small asks go ahead

ID: UPK-275
Status: done
Type: bug
Created: 2026-10-29
Project: upkeep

## Why

R-389 (report 227). On the devbox (31.3 GB total, MemAvailable 14.3 GB, derived floor 8.4 GB), Pantry database leases asking 0.1 GB waited 7–13 min "waiting for memory", with 30 waiters in line. All Pantry databases together used about 1 GB.

In `memory-admission.ts` every admitted start held a reservation of what it asked for 60 s (`ADMITTED_SETTLE_MS`). An agent start asked a flat 1 GiB (`CONVERSATION_START_BYTES`). A started pi holds about 270 MB, and once it runs, MemAvailable already counts that memory, while the reservation still took away 1 GiB. So the line counted the same memory twice. At about 6 starts a minute the reservations held all of the headroom. `admitHeads` was strict FIFO, so a 0.1 GB database waited behind 1 GiB heads.

## What

- A reservation ends when its work runs. `wait` answers a `MemoryHold` whose `settled()` ends it. The conversation host settles once the agent process is up (its pid exists), or at once when it never comes up. Stations call the new `tend.memory.settle({ key })`. Pantry settles a database start when its job reports the database started (or failed), and a schema build when it ends. `ADMITTED_SETTLE_MS` stays only as the upper bound for a holder that never settles.
- Agent starts are sized by what their program has been seen to use (`machines/start-memory.ts`). `START_SAMPLE_MS` (30 s) after a start, the program's resident memory is read through an injected `ResidentReader` (`/proc/<pid>/status` VmRSS on Linux, `ps -o rss=` on macOS, bound in `daemon-sidecar.ts`). The ask is the `START_PERCENTILE` (p90) of the program's last `START_SAMPLES_KEPT` (20) samples, at least `START_FLOOR_BYTES` (256 MiB). A program never measured still asks `CONVERSATION_START_BYTES`. The record is in memory only and starts fresh with each daemon.
- Backfill. When the head does not fit, later waiters that fit go, in line order, so person-before-automatic still holds. The head keeps its place. After `HEAD_PATIENCE_MS` (2 min) of being skipped, backfill stops until the head is admitted, so a big ask is never starved.
- `memory.machines` reports `reservedBytes`, the memory held for admitted starts not yet running. An older daemon that does not send it decodes as `null`.
- Pantry feature-detects `tend.memory.settle`. On a tend without it, Pantry starts databases as before and the reservation expires after 60 s.

## Comments

- Landed in the commit that adds this ticket.
- Size: install (daemon, protocol, SDK). Pantry's change reloads on its own and is a no-op until the install.
- `TransportClient` and `NdjsonChild` gained `pid()` so the conversation host can name the process to measure.
