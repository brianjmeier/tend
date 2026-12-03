# UIA-01 — Prototype and discuss Day's settings destination and persistence

ID: UIA-01
Status: in-review
Status was: in-progress
Type: prototype
Created: 2026-10-04
Priority: P0 — first in the current design effort
Spec: [UI/IA audit](../spec.md)

## Problem and evidence

IA-01: Day settings appears at the top of the work screen, mixing configuration with the user's plan. IA-02: staged schema fields share Save/Cancel with calendar and assistant controls that persist immediately. See [findings](../report/index.html#finding/IA-01), [persistence finding](../report/index.html#finding/IA-02), screenshots 067-003/004 and their source anchors in the report.

## Authorized next slice

Build a separate working proposal that preserves Tend's visual language: an authored Day settings destination reached contextually from Day and from Stations settings, with a clear return to the previous work/scroll position. Make General, Calendars and Assistant permissions intelligible, and distinguish staged changes from immediate changes. Prototype pending/saved/refused/cancel states using simulated or owned isolated data. Compare the proposed hierarchy with the captured current composition and discuss the tradeoff with Brian.

## Completion criteria

- Before screenshots, concept skill reasoning and exact source references accompany the prototype.
- Pointer and phone-sized flows demonstrate navigation, section selection, Save/Cancel or immediate persistence, failure and return-to-work behavior.
- State plainly what persists, when, what Cancel affects and who owns the behavior.
- Record the unresolved questions and Brian's decision; implementation is a later agreed slice.
- No core Day-specific route or interpretation, no real permission changes, and no claimed native keyboard proof from responsive screenshots.

## Comments

### 2026-10-04 — Filed

Brian made the audit the current priority and requested proposal prototypes and discussion. This is the first prototype because it addresses his explicit information architecture example. Tendy is deferred separately.

### 2026-10-04 — Autonomous quick-win pass authorized

Brian now authorizes autonomous isolated implementation and verification, quick wins first, with Astra pro/adversarial discussion and no waiting for answers. Difficult/rearchitecture items are explicitly deferred. [Execution goals and ownership](../execution/goals.md), [finding disposition and visual cases](../execution/changes.json). The previous human discussion checkpoint is superseded for this pass; capture before/after evidence and record questions for Brian's later review.

### 2026-10-05 — Bounded autonomous pass delivered

All32 original findings now have dispositions:24 bounded implementations with scoped visual/source approval,3 existing capabilities and5 deferred architecture proposals. [Before/after review](../execution/index.html), [coverage and deferred questions](../execution/coverage.md), [agent record](../execution/changes.json). The original whole-flow contract is still broader than this pass; this ticket remains open for its explicitly retained scope. SSC-01 owner settings admission and native/external branches are not marked solved.
