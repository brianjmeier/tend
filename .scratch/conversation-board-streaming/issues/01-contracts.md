# Shared contracts and failing fixtures

Status: ready-for-human
Owner: Coordinator
Blocked by: None

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

packages/protocol/src/client.ts; wire-vocabulary.ts; packages/tend/src/index.ts; shared fixture definitions; spec.md

## Work

Freeze page, control, content-reference, timeline-identity, cursor and block-envelope DTOs from ../spec.md. Specify exact total cache, concurrent-read and transfer budgets in addition to per-object limits. Inventory every sessions.transcript caller and the native/remote route admission paths. Define injected async codec interfaces and integration hooks for all three agents. Keep transport sequence distinct from conversation revision and timeline generation. Record migration of the existing read contract and required build/version pins.

Write failing contract fixtures for a >5.3 MB transcript, a >4 MiB board, unknown oversized content and a fork during paging. Enumerate provider message identity reconciliation, including null entry IDs. No implementation agent starts before these interfaces are published.

## Acceptance

All consumers can compile against agreed contracts; no unnamed full-transcript fallback; exact aggregate resource budgets recorded; fixtures fail for the intended old behavior.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
