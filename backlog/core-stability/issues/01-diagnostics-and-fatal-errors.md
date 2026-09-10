# CS-01 — Persist daemon diagnostics and survive fatal errors

ID: CS-01
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Core stability](../spec.md)

## Problem

The shell spawns the daemon with stderr discarded
(`native/tend-shell/src/desktop/daemon.rs:465`, `launch_agent.rs:95`), so all
~40 `console.error` diagnostics vanish and `runtime/trace-capture.ts` is never
exported. No `unhandledRejection` or `uncaughtException` handler exists, so any
rejecting fire-and-forget call exits the daemon with code 1 without running the
shutdown drain: socket and lock files stay behind and the state writer is not
drained. The shell treats a crash as retirement and does not respawn.

## Outcome

A field failure leaves a log a person can read, a fatal error runs the same
drain as a signal, and the shell brings the daemon back.

## Acceptance criteria

- [ ] The shell gives the daemon child an append-mode log under the state
  directory with size-based rotation; the discovery worker's stderr flows into
  it. `tend diagnose` (or the existing CLI) prints its tail and exports the
  trace capture.
- [ ] One process-level handler for both unhandled rejections and uncaught
  exceptions logs the failure and routes through the memoized `shutdown()`
  with exit 1. The `queueMicrotask` fatal in `state/state-writer.ts:150-160`
  goes through the same path.
- [ ] The shell respawns an unexpectedly exited daemon with a bounded backoff
  and surfaces "daemon restarted" in the connection status; a daemon that
  exits twice inside the window stays down with a visible reason.
- [ ] The daemon supervisor reacts to EPERM and PID reuse, not only ESRCH
  (`bootstrap/daemon-supervisor.ts:40-49`).
- [ ] Tests: an injected rejection produces a drained shutdown and a log line;
  a corrupt-boot scenario leaves a readable message in the log.

## Open questions / prerequisites

Log location and rotation size are engineering choices; keep them documented
in `docs/architecture.md`. Coordinate the export surface with TEL-03 rather
than building a second capture path.

## Comments

2026-09-09 — Opened from the core stability audit; Brian: "we should use both
Rust and EffectTS well and to our advantage instead of sidestepping them so no
error goes unhandled."
