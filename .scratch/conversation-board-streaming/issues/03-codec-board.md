# Shared codec and complete board transfers

Status: ready-for-human
Owner: Agent B
Blocked by: 01

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

New packages/protocol/src/stream-objects* files; new apps/daemon/src/transport board/object encoding helpers and colocated tests; no daemon-server.ts edits

## Work

Implement begin/block/end validation, identity/gzip injection, encoded-size selection, UTF-8 correctness, bounded incremental decode and atomic object completion. Add board encoder coalescing before expensive work: one active transfer plus newest pending revision, finish active transfers to prevent starvation. Inject async daemon codec and use bounded caches. Supply server integration functions to coordinator.

Keep complete WireSnapshot semantics and opaque payloads. No entity deltas, separate whiteboard subscriptions, HTTP content-encoding assumptions, or compression around ciphertext.

## Acceptance

Exact round trips for nested opaque JSON and incompressible/multibyte fixtures; bounded decompression, malformed order and truncation refusal; no partial board publication; slow readers cannot grow pending state.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
