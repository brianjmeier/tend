# CH-04 — Extension surfaces in the transcript: widgets, highlighting, bash

ID: CH-04
Status: needs-triage
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)
Difficulty: XS
Model: Brian (human)
Effort: low

## Problem

Three deferred surfaces from D7 and S11: pi's `setWidget` strip has no home in
the panel; code blocks render without Shiki highlighting; the `bash`
affordance was deferred because the escape hatch is a sibling shell in the
same cwd and surfacing it needs a new wire verb.

## Outcome

Decide which of the three earn a slice, and ship those as ordinary transcript
surfaces through CFG-02's configurable extension interpretation rather than
hard-coded renderer cases.

## Acceptance criteria

- [ ] Triage each of the three: needed for launch, later, or never.
- [ ] Any shipped surface goes through the CFG-02 integration seam and has a
  generic fallback.

## Comments

2026-09-09 — Opened from LD-06 (D7, S11 bash deferral).

### 2026-09-22 — spec review

Spec: **major-gaps**. Proposed status: **needs-triage**.
Ranked **#106 (P3)** in the 2026-09-22 prioritization.
Assignment: XS · Brian (human) · low effort — A product-scope call Brian should make; an agent can prepare a one-page tradeoff summary of the three surfaces beforehand.

Definition gaps:

- No criteria for what makes a surface 'needed for launch' vs 'later' vs 'never' — this is purely a triage decision with no decision framework given

Proposed acceptance criteria:

- [ ] A recorded per-surface decision (ship-now/later/never) with one sentence of rationale, appended under Comments

Needs Brian:

- Which of the three surfaces (widget strip placement, code highlighting, bash escape hatch) are worth shipping before launch

Still waits on: CFG-02.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
