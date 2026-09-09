# Daemon history paging and bounded live state

Status: ready-for-human
Owner: Agent A
Blocked by: 01

Implemented locally. See [implementation report](../implementation.md) for decisions, verification and remaining device measurements.

## Contract

Read [the implementation spec](../spec.md) and `docs/rebuild-plan.md` first.

## Owned paths

apps/daemon/src/conversations/ only; integration hooks handed to coordinator

## Work

Implement indexed stable keys, aliases, timeline generation, turn selection, byte budgets, exact deferred content, and bounded detail segments. Use tolerant Pi adaptation; never inspect workflow-specific arbitrary draws. Extend the host read implementation behind the catalogued contract. Capture initial baseline and subscription atomically. Bound/coalesce live activity and replace overflow with a bounded authoritative baseline. Remove full-history gap repair from the server-facing contract.

Verify a cold/resting conversation obtains history through existing authoritative lifecycle without creating an extra child per request. Measure cold-load/index cost and document what remains dependent on Pi full-history reconciliation.

## Acceptance

Oversized and unknown entries remain retrievable; cursor always advances; append preserves older cursors; fork/compaction/revive/restart invalidate correctly; no lost bootstrap events; cancellation joins work.

## Comments


2026-09-09 — Implementation integrated in this worktree. No install or publication performed. Actual iPad performance remains unverified.
