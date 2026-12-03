# UX-06 — Verify process, activity and connection status

ID: UX-06
Status: ready-for-agent
Created: 2026-09-09
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: high

## Problem

Labels such as resting, settled and needs you can describe distinct process and authored facts; the existing audit has not shown whether users can distinguish them.

## Outcome

Assess whether availability, authored activity and connection freshness remain understandable across list, detail and reconnect.

## Acceptance criteria

- [ ] Fix reproduced failures of the required interactions and rerun their checks; an investigation report alone does not complete delivery.

- [ ] Coordinate failed-view recovery with UX-09; keep client rendering, daemon connection, process and authored workflow facts distinct.
- [ ] Check empty versus loading/unavailable transcripts and rename-refusal feedback in the owning CFG-01/CA-02 slices.

- [ ] Follow the same isolated session across list/detail, process-state changes and a controlled reconnect.
- [ ] Check status text, timestamps, stale-state feedback and non-color alternatives.
- [ ] Identify the owner of each fact and preserve the distinction between core process/connection state and authored workflow state.
- [ ] Record observed confusion or passing evidence without imposing a shared workflow vocabulary on contexts.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX06 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#80 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · high effort — This is an audit of status-ownership boundaries across daemon connection state, process state and authored workflow state — cross-package reasoning with real ambiguity about which layer owns which fact, closer to a research/architecture judgment than bounded UI work.

Out of date:

- UX-09 (the failed-view recovery this ticket is meant to coordinate with) is done and shipped (see UX-09).

Definition gaps:

- Says 'Coordinate failed-view recovery with UX-09' as if UX-09 were still open; UX-09 is done, so this ticket should verify against the actual shipped HeaderState/RegionView failure-slot behavior rather than treat it as a coordination dependency.
- No concrete list of the 'distinct process and authored facts' to check (resting/settled/needs-you vs daemon-connection vs render failure) — the taxonomy exists in prose but isn't turned into a table an agent can walk through.

Proposed acceptance criteria:

- [ ] Enumerate the specific status facts and their owners (client render, daemon connection, process state, authored workflow state) as a table, each with where it is currently surfaced, before assessing confusability.
- [ ] Verify against the already-shipped UX-09 HeaderState/rail-cue behavior, not a hypothetical pending one.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
