# TICKET-007: Scheduler restart recovery

**Status:** done (2026-07-01)
**Label:** P1
**Area:** contexts
**Depends on:** 006
**Created:** 2026-06-22

## Summary

Make the monitor scheduler recover correctly across process restarts and failures.

## Context

- `agent/extensions/tend.ts`: `startScheduler()`/`scheduleNext()`/
  `stopScheduler()` (~:3577–3675) use durable records + in-memory timers with a
  TTL lock. On crash mid-tick a lock can orphan until TTL expiry; there is no
  circuit-breaker or dead-letter queue.
- Workstream 4: "Scheduler restart recovery for expired locks, disabled monitors,
  working hours, and dispatch-failure backoff" is unchecked.

> **Update (2026-07-01): done.** `recoverSchedulersOnStart()` (durability wave)
> already covered lock reclaim, disabled monitors at restart, backoff/circuit
> persistence, and the circuit breaker. This pass added the mid-run gate — a
> monitor disabled or deleted while its scheduler runs now stops at the next
> timer fire instead of waiting for a restart (manual `monitor_runtime
> tick/dispatch` stays allowed as an operator override) — and a pinning test for
> the working-hours gate after restart. Leases are durable JSON records; autossh
> is not used anywhere in the runtime.

## Acceptance criteria

- [x] On startup, expired locks are reclaimed and in-flight schedulers resume.
- [x] Disabled monitors are not ticked.
- [x] Working-hours gate honored after restart (next-active-at respected).
- [x] Dispatch-failure backoff persists across restarts.
- [x] A monitor that fails persistently stops retrying (circuit-breaker) instead
      of looping forever.

## Notes

- `autossh -M 0` is an SSH session-supervision primitive — do NOT use it as the
  route lease/retry primitive; route leases need durable claim/expiry/attempt
  state (see 006).
