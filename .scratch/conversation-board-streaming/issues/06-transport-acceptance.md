# Native, sealed and remote transport acceptance

Status: ready-for-human
Owner: Agent B after ownership handoff
Blocked by: 05

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

native/tend-shell/src/desktop/board_stream.rs and uds.rs; native/tend-shell/src/connection/; apps/daemon/src/transport/daemon-channel-client.ts; relevant phone and transport tests

## Work

Audit native byte carriers and limits, synthetic Response handling, remote consumption and re-encoding. Keep common object decompression in TypeScript consumers unless an actual native semantic consumer requires it. Test content references/cursors through routing and auth, not just direct localhost. Exercise a board larger than the old line limit and bounded conversation pages through desktop bytes, sealed phone frames and daemon-to-daemon merge.

Prove corruption, disconnect, cancellation, shutdown, unsupported protocol and coalescing behavior across the real boundaries. Report unavailable hardware/build prerequisites accurately.

## Acceptance

All consuming paths decode exactly once; no allowlist or size mismatch; no partial remote merge; Cargo tests with output under .cache/ and applicable native/mobile build checks pass.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
