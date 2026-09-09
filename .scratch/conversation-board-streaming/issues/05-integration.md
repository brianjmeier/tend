# Integrate catalogue, routes and all consumers

Status: ready-for-human
Owner: Coordinator
Blocked by: 02, 03, 04

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

packages/tend/src/index.ts and catalogue projections; packages/protocol/src/client.ts and wire version; apps/daemon/src/transport/daemon-server.ts; packages/renderer/src/client/page-client.ts and shared-verbs.ts; version files

## Work

Wire the independently implemented modules into both streams and the transcript read. Apply public catalogued read schema and implementation consistently across human, agent and context callers. Ensure remote session ownership/auth checks are reused. Add fair bounded writes between board/chat/control traffic; avoid redundant gzip on any hop. Thread typed errors and cancellation through adapters. Migrate mocks/fixtures as needed with explicit ownership handoff.

Keep initial chat bootstrap on the atomic stream; older pages use bounded reads. Bump paired wire/build identifiers as required, without installing or publishing.

## Acceptance

Desktop and browser integration passes; zero full-history fallback callers; new read payloads fit unary bridge; transcript, board and heartbeat traffic coexist; check-types and check-deps pass.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
