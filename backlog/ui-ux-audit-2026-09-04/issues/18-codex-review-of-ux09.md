# UX-18 — A Codex review pass for UX-09 (TDA-01 recovery)

ID: UX-18
Status: done
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: `claude/close-gaps-ux` merged (the evidence and review record it reviews)
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [UX-09](09-context-view-recovery.md) AC1b, the shared delivery contract's second half (closing proof row #2); the 2026-09-23 UX gap pass review (blocker finding)
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

The shared delivery contract (`backlog/research/2026-09-05-fable-design-audit.md`) says the
implementation and its visual evidence go to Codex for code, behaviour, accessibility and
integration review before a ticket closes. For UX-09 that review has not run. The 2026-09-23 gap
pass rewrote its sign-off as an internal-consistency review and recorded the Codex handoff as open
([closing proof](../../closing-proof-2026-09-23.md), UX-09 row #2).

## Inputs

- `packages/renderer/src/contexts/RegionView.tsx`
- `packages/kit/src/panes.tsx` (`HeaderState`)
- `packages/renderer/src/shell/{Shell,ContextPage}.tsx`
- `backlog/ui-ux-audit-2026-09-04/evidence/2026-09-23-ux09/`: `signoff.md`, the probes and 88 PNGs
  (on `claude/close-gaps-ux`)

## Outcome

A recorded Codex review, with each finding resolved or filed.

## Acceptance criteria

- [x] The review record names the reviewer, the commit, the findings and each finding's resolution.
- [x] It is linked from UX-09's Comments.
- [ ] The live TDA-01 artifact comparison (UX-09 AC1b's first half) is not this ticket's. It stays
  with Brian (see UX-09).

## Comments

2026-09-25 — Codex reviewed #298 at `b79ba713f` on a current-main replay.
The [review record](../evidence/2026-09-23-ux09/codex-review.md) records two
evidence-test corrections and the remaining iPad/live-artifact/native checks.
