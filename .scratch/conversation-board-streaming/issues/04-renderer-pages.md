# Renderer page merge, visible window and recovery

Status: ready-for-human
Owner: Agent C
Blocked by: 01

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

packages/renderer/src/chat/; relevant packages/renderer/src/sessions/ files; packages/renderer/src/boards/board-stream.ts and tests; coordinator owns client transport wiring

## Work

Separate loaded historical ranges, current authoritative window and transient tail. Merge stable keys and aliases, reject stale generations and prevent older reads rolling back current control state. Extend existing visible-window UI for real older-page reads and detail reads; preserve anchor on prepend and user scroll intent. Bound page/detail retention while preserving visible/focused content and reload cursors. Integrate shared object decoder through injected interfaces. Surface typed protocol and resource errors.

Replace existing full sessions.transcript gap reconciliation with bounded repair. Keep the last complete board during partial transfer or reconnect.

## Acceptance

Concurrent prepend/live/compaction cases pass; no duplicate entries or stale publication; scroll anchor stable; bounded detail viewer; deterministic errors do not become endless retry loops.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
