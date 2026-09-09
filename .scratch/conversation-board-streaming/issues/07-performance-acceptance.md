# End-to-end and performance evidence

Status: ready-for-human
Owner: Agent C after ownership handoff
Blocked by: 05

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

tests/acceptance/ dedicated streaming tests; isolated benchmark tooling; .scratch/conversation-board-streaming/evidence/

## Work

Create synthetic representative fixtures without private session contents. Compare full baseline, paged identity and paged gzip; include highly compressible, incompressible, huge-turn, huge-board and concurrent live cases. Measure raw/framed bytes, useful paint, codec/JSON time, peak buffers/queues/cache, scroll behavior and reconnect. Compare 64 KiB versus larger compression blocks before recommending defaults.

Use an isolated app/daemon only; do not install or touch ~/.config/tend. Record Mac and actual iPad results separately. If iPad access is unavailable, preserve that as unverified instead of substituting Mac timings.

## Acceptance

Original failure shape works; resource caps observed under slow clients; no control starvation; documented performance tradeoff supports chosen defaults; coordinator runs full applicable gates before completion.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
