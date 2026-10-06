# TENDY-01 — Revisit the assistant identity and optional companion

ID: TENDY-01
Status: needs-triage
Type: prototype
Created: 2026-10-04
Priority: P3 — bounded follow-up after the audit pass
Spec: [Tendy exploration and artifacts](../spec.md)

## Retained idea

Promote the Day assistant's identity to Tendy while keeping Today discoverable. The existing optional character/compact/hidden presence, scoped handoff and review POC is preserved with source, screenshots, QA, reference research and Astra feedback in the spec.

## On resume

Review the existing prototype with Brian, choose whether the relationship/IA experiment is useful and decide on naming. Refresh against the then-current Tend build, identify a bounded authored-station slice, and separate generic presence hosting from station semantics. Runtime authority/lifecycle/native tests belong in the implementation plan, not a claim that the POC already proves them.

## Completion criteria for this filing

- Prototype, editable source/archive, asset, research, evidence and unresolved questions are committed and indexed.
- The idea stays deferred behind the audit and is not marked implemented or agent-ready.

## Comments

### 2026-10-04 — Deferred

Brian explicitly parked this idea for later and prioritized audit proposals and discussion. This ticket preserves the work; it is not an instruction to continue implementation now.

### 2026-10-04 — Resume after the audit quick-win pass

Brian subsequently authorized starting Tendy once this audit pass is done. Preserve the POC; implementation remains queued behind the audit. Work autonomously in isolated state, document before/after visuals and open decisions, and keep station semantics authored. This supersedes the earlier instruction to wait for Brian to pick it up manually.

### 2026-10-05 — Bounded follow-up selected

Astra pro/adversarial review selected a separate fictional frontend experiment for Today, Conversation and Preferences. Character/Compact/Hidden must retain the same content and ordinary navigation. Opening a question names Workers and sends nothing; no pause, permissions, background execution or production rename is introduced. [Experiment](../experiment/index.html). The original POC stays intact. Native/runtime authority implementation remains outside this slice.

### 2026-10-05 — Bounded POC delivered

[Interactive experiment](../experiment/index.html), [visual comparisons](../experiment/review.html), [CUA scope](../experiment/cua-verification.json) and [Astra review](../experiment/astra-review.md) are retained. The reversible frontend slice is verified; production identity, mounting, conversation authority and native hosting remain needs-triage. A larger architecture decision is not inferred from a successful POC.
