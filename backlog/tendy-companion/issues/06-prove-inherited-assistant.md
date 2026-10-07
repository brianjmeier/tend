# TENDY-06 — Prove inherited Tendy navigation and conversation continuity

ID: TENDY-06
Status: done
Project: [TD-PRESENCE — Compact Tendy presence and source notices](../projects/companion-presence/spec.md)
Type: task
Created: 2026-10-06
Dependency: TENDY-05 (done)
Spec: [Tendy](../spec.md)

## Outcome

Finish and verify the authored Day presentation WIP. It is one inherited Tendy instance, not a singleton implementation for all instances.

## Acceptance

- Selection matches backend alive-first day-assistant identity; existing sessions/refs/model/memory/grants/launch sources remain unchanged.
- Ordinary opening from two locations sends no message and supplies no compose text; existing draft, board and history remain.
- An absent assistant uses the existing explicit openAssistant action; duplicate clicks coalesce and the returned target waits for publication.
- Read-only navigation/render does not spawn an assistant.
- Missing/retired/moved/failed targets show truthful behavior and do not overwrite another session's draft.
- Resolve visible Today planning versus persisted Day header naming intentionally. Do not change station ID to fix a label.

## Evidence

Authored tests reported 206 passes/734 assertions. No live Tendy rename or native continuity migration is claimed. Existing alpha.75 Day continuity is a preservation baseline, not deployment of this WIP.

Current independent phase PR: [#534](https://github.com/brianjmeier/tend/pull/534),
targeting `codex/tendy-companion`, head `37d45931e4f0a1e41ac3a713d937f92d5212ba79`.
It excludes generic board work and actual Goals. All three type projects,
210 authored tests, two real acceptance tests/38 assertions and the exact PR
renderer proof pass. [Continuity receipt](../implementation/continuity/README.md),
[exact-source evidence](../implementation/continuity/evidence/exact-phase06-pr/result.json).
GitHub CI could not start because of the account billing/spending-limit annotation;
the PR remains draft and unmerged. No remote CI pass is claimed.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

2026-10-06 — Completed with a worker and Astra/source review. The fixed ten-second
publication admission cannot renew on unrelated updates; stale request state
is retired by direct inherited opening. Today is the declared visible planning
title, with `day`/role/session identity retained. Exact standalone browser
verification found sticky navigation intercepting Talk to Tendy; `isolate` on
authored Day content keeps its layers beneath the generic menu. Normal menu
and Today search preserve the inherited conversation without compose or sends.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.
