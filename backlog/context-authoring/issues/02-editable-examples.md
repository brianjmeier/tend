# CA-02 — Ship editable examples that fit Tend across surfaces

ID: CA-02
Status: ready-for-agent
Created: 2026-09-09
Type: task
Priority: unprioritized
Blocked by: [CA-01](01-authoring-friction.md)
Project: [Stations](../../stations/spec.md)
Spec: [Easier context authoring](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Tokens and individual components do not by themselves teach authors how to
assemble a complete context with coherent layout, states and navigation.

## Outcome

A small set of working, copy-owned examples that make the common path easy and
allow arbitrary customization using existing public primitives.

## Acceptance criteria

- [ ] TDA-02–03, TDA-05, TDA-11, TDA-35 and TDA-41 / FixWorkersRow / FixPhoneLane: implement the authored-context proposals in editable examples and representative fixtures.

- [ ] Add old/partial-draw fixtures and authored compatibility handling, phone-accessible related PR sessions, proportional Workers rows with accurate mixed repository/branch facts, and one separator between visible facts.
- [ ] Demonstrate optional kit choice controls and the authored inline recovery state; retain access to unresolved error details and avoid duplicate selection receipts.
- [ ] Surface rejected rename actions through the example session-row helper, preserving the old name and a recoverable UI. Include chooser/fold semantics and touch access to full identity.
- [ ] Keep PR/profile/worker semantics in copied context code. Reproduce the artifact's personal-context cases in repository fixtures; do not mutate installed configuration or assume repository examples match it.

- [ ] Choose examples from CA-01's actual tasks and extend existing kit/templates
  before adding parallel components.
- [ ] Include typed draw/action wiring, design tokens and text voices, adaptive
  layouts, intentional scroll ownership and accessible action states.
- [ ] Demonstrate region/desk and matching `present` navigation without core
  interpretation of workflow meaning; cover narrow panes as well as phones.
- [ ] Prove a user can copy an example, change its data shape, behavior and layout,
  and retain those edits through ordinary reload and subsequent tooling use.
- [ ] Validate representative content and interaction states across supported
  surfaces and appearances; record any host limitations explicitly.
- [ ] Keep every convenience optional; no required schema, layout DSL or private
  renderer imports. Copy operations are explicit and preserve existing files.

## Open questions / prerequisites

CA-01 selects the initial examples and any concrete primitive fixes. CA-03 is
the intended reusable verification tool; existing fixtures can verify early work.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

2026-09-18 — From the Tiago call, adopted into the
[Stations](../../stations/spec.md) project. This ticket's examples are the
"basic, somewhat generic" contexts Brian described at 31:38 (his own are "too
particular for my workflow"); their consumer is
[ST-05](../../stations/issues/05-two-doors.md), the detach. New criterion:
each shipped example is one the door can install unedited — copied byte for
byte into the contexts root, it activates and runs.

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#63 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend/visual example authoring across surfaces (region/desk/sidebar/phone, light/dark) is squarely fable territory per repo convention; low conceptual ambiguity once CA-01 narrows scope.

Definition gaps:

- The criteria list is a dense, comma-packed enumeration of many small proposals (TDA-02–03/05/11/35/41, FixWorkersRow, FixPhoneLane) with no per-item acceptance test named — an agent can't verify 'TDA-11 implemented' without going to read TDA-11 itself, which isn't linked from this ticket.
- The 2026-09-18 Stations addition ('each shipped example is one the door can install unedited') has no test named for 'installs unedited' — needs a concrete check (e.g., a copy-and-activate smoke test in the ST-05 fixture).

Proposed acceptance criteria:

- [ ] Link each TDA-* item to its source proposal doc inline so the ticket is self-contained.
- [ ] Add one acceptance test: copying each shipped example byte-for-byte into a contexts root activates without edits (proves the ST-05 unedited-install criterion).

Still waits on: CA-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
