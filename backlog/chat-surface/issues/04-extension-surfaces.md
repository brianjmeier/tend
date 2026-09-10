# CH-04 — Extension surfaces in the transcript: widgets, highlighting, bash

ID: CH-04
Status: needs-triage
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)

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
