# UPK-476 — A merge rule's setter can always clear it, and the Fixers lead clears one its own Worker set

ID: UPK-476
Status: done
Type: bug
Created: 2026-11-14
Project: upkeep

## Why

R-681 (report 337). #4488 had three approvals at d02b9d325 but could not fold into #4337: a preview rule icy-parrot set for the old head 6377a9e04 (through `startPreview`) still held it. Only the setter or Brian could remove a rule, yet a Fixers Worker's catalogue (`examples/stations/brian/lib/worker-capabilities.ts`, the Fixers task actions) served `startPreview` without `mergeRules`, so icy-parrot could not clear its own rule. `withRules` in `examples/stations/brian/lib/merge-rules.ts` refused the Fixers lead quiet-jackal too.

## What

- A Fixers Worker that can start a preview round also has `actions.fixers.mergeRules`, so a setter can always remove its own rule.
- The Fixers lead may remove a rule a Worker of its own station set. The feed entry and the PR note record the removal as for that Worker.
- Notes stay Brian's to clear. A Worker still cannot remove a rule someone else set. Brian's own removal is unchanged.

Tests: `lib/worker-capabilities.test.ts`, `lib/merge-rules.test.ts`, `lib/pr-station/merge-rules.test.ts`.

## Comments

- Landed in the commit that adds this file (trailer `R-681 · UPK-476`).
