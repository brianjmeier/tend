# CA-03 — Preview arbitrary contexts across layouts and states

ID: CA-03
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: [CA-01](01-authoring-friction.md)
Spec: [Easier context authoring](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Opus 5.5
Effort: high

## Problem

Tend has internal visual fixtures, but authors need an easy feedback loop for
their own contexts, including host integration and styles that isolated component
screenshots can miss.

## Outcome

An accessible preview workflow for arbitrary authored context source, usable by
both people and agents without editing Tend's fixture code for each context.

## Acceptance criteria

- [ ] Let CB-02's worker-supplied action consume the same authoring feedback loop; distinguish a successful isolated preview from actual activated readiness before work can enter a new context.

- [ ] Include old/partial draws, view load/render failure, phone related-session rows, mixed/long identity data, empty transcripts and light/dark control states from the merged Fable audit in reusable fixtures.

- [ ] Reuse the actual view compiler, style pipeline and host rendering contracts;
  remove reliance on named built-in contexts or Brian's source paths in this flow.
- [ ] Accept explicit authored source and fixture data; preview region, optional
  desk and sidebar projection with desktop, narrow pane and phone layouts.
- [ ] Switch appearances and representative data/action states; exercise focus,
  overflow, long labels and touch affordances through real interactions.
- [ ] Give actionable feedback for compilation, style, import and rendering
  failures; make edits visible through a documented repeatable loop.
- [ ] Keep fixture action dispatch isolated from live workflow side effects;
  clearly show when preview behavior is simulated or a capability is unavailable.
- [ ] Allow a person and the builder agent to obtain the same preview and capture
  evidence. Cross-device claims include real supported-host checks where browser
  resizing cannot establish platform behavior.

## Open questions / prerequisites

Generalize the existing real-compiler fixture runner to explicit source and fixture inputs. Use isolated simulated action ports and render the actual region/Desk/present paths. Prove an arbitrary context name and modified draw/layout, both appearances and container widths. CA-01 supplies baseline comparison cases; the first implementation is the reusable harness/library plus a documented local command, consumed by the builder through its authored action. No special preview SDK verb.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#62 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Opus 5.5 · high effort — Touches the real view compiler, style pipeline and host rendering contracts (cross-package primitive work) with real design ambiguity about the preview harness's entry point — matches opus per rubric ('cross-package refactors ... any spec with real ambiguity').

Definition gaps:

- No named acceptance test for 'the builder agent and a person obtain the same preview' — needs a concrete check (e.g., same CLI/API path produces identical rendered output for both callers).
- 'Actionable feedback for compilation, style, import and rendering failures' has no example error taxonomy or format specified.

Proposed acceptance criteria:

- [ ] Define a stable preview-result shape (ok/error union) shared by both the human command and the builder's authored action, tested once and reused.
- [ ] Name the concrete failure categories (compile, style-scope, import-resolution, render-crash) and one fixture per category.

Still waits on: CA-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
