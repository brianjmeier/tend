# TICKET-006: Monitor route durability (leases / attempts / recovery)

**Status:** done (2026-07-01)
**Label:** P1
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Harden monitor route dispatch so automation survives failures. Dedupe claims and
atomic writes already exist; route-level durability does not.

## Context

- `agent/extensions/tend.ts`: `dispatchMonitorEvents()` (~:3490) marks events
  routed + increments attempts, but dispatch failures are not recorded per
  event, and routed events have no timeout/stuck recovery.
- Workstream 4 of the prod-readiness plan: "Route attempts are recorded with
  status, retry count, and error reason" and "stuck routed events lack timeout
  recovery" remain unchecked.

> **Update (2026-07-01): done.** Most of this landed in the durability wave
> (`tend-inbox-events.ts`: leases, attempt history, backoff, dead-letter +
> requeue). This pass closed the remainder: `reclaimStuckRoutes` now ages a
> lease-less routed event past `stuckRouteTimeoutMs(intervalMs)`
> (`max(2×interval, lease TTL)`, stamped via the new `routedAt` field) instead
> of reclaiming it on the next tick (which duplicated every non-session route),
> caps reclaim loops at 3 before dead-lettering
> (`stuck-route-reclaims-exhausted`), and reconciles a routed event whose
> session already terminalized to that session's outcome instead of re-pending
> it. All pinned in `tend-monitor-durability.test.mjs`.

## Acceptance criteria

- [x] Per-event route attempt history: status, retry count, error reason,
      timestamps.
- [x] Per-event leases with claim ownership and expiry (not just dedupe).
- [x] Retry backoff for failed dispatch.
- [x] Stuck-route recovery: a routed event that never produced a session is
      reconciled/retried after a timeout.
- [x] Superseded events reconciled against session lifecycle.
- [x] Tests cover failure-injection paths, not just the happy path.

## Notes

- Keep deterministic polling/dedupe/locks in code; `tool_code`/subagents handle
  only bounded actions.
