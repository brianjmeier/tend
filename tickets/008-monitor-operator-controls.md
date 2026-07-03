# TICKET-008: Monitor operator controls in the app

**Status:** done (2026-07-01)
**Label:** P1
**Area:** contexts
**Depends on:** —
**Created:** 2026-06-22

## Summary

Give the app operator controls and visibility for the monitor automation engine.
Today the board has zero control over the scheduler/monitors.

## Context

- The runtime exposes scheduler start/stop/tick/status and monitor_runtime
  actions, but they are only reachable from the CLI / agent tools, not the Tauri
  app. Workstream 4: "Tauri/app monitor operator commands and board visibility"
  is unchecked.

> **Update (2026-07-01): done.** No new Tauri command was needed — reads ride
> `tend_board_get` (kind `read`, scheduler summary per monitor on both
> transports) and mutations ride `tend_monitor_runtime` (kind `write-remote`,
> Rust-side action allowlist `status|start|stop|tick|dispatch`), which satisfies
> the read/mutate permission split. The board already had start/stop/run-now
> controls; this pass added the missing health rendering — consecutive
> failures, circuit state, and dead-letter counts as a warning fragment with
> `lastError` as hover detail — and folded those fields into the board
> signature so health changes repaint.

## Acceptance criteria

- [x] Tauri commands to read scheduler/monitor status and start/stop/tick a
      monitor, with the same canonical-authority treatment as other sensitive
      commands.
- [x] Board surfaces scheduler state (running/stopped, last tick, next tick) and
      monitor health.
- [x] Operator can start/stop the scheduler and trigger a manual tick from the
      app.
- [x] Read-only vs mutating controls respect the permission model.

## Notes

- Feeds ticket 002 (the board needs this data to show live automation activity).
