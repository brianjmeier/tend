# UX-02 — Verify composer and terminal with the software keyboard

ID: UX-02
Status: ready-for-agent
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Terminal input, drafts and essential controls may be obscured or lose their position when the native keyboard opens or the device rotates; this is unverified.

## Outcome

A clear account of keyboard usability on phone and tablet, including the physical iPad checks left by the release.

## Acceptance criteria

- [ ] Fix reproduced failures of the required interactions and rerun their checks; an investigation report alone does not complete delivery.

- [ ] Exercise composer and terminal input in portrait and landscape with keyboard show/hide.
- [ ] Verify multiline drafts, transcript/terminal scroll, cursor visibility and escape/control-key access across resize and return.
- [ ] Cover native iOS and Android plus tablet behavior; separate emulator evidence from physical-device observations.
- [ ] Record reproducible failures or passing evidence and identify any physical checks that still require Brian.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX02 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).
