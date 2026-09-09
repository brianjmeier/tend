# UX-06 — Verify process, activity and connection status

ID: UX-06
Status: ready-for-agent
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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
