# UX-02 — Verify composer and terminal with the software keyboard

ID: UX-02
Status: ready-for-agent
Created: 2026-09-09
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: medium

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

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#83 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend verification/fix work on composer and terminal surfaces across iOS/Android/tablet.

Out of date:

- No commits reference this ticket or its TDA proposals; unimplemented, matching ready-for-agent.

Definition gaps:

- No criterion states what counts as a 'reproduced failure' worth fixing vs an acceptable platform limitation (e.g. known OS keyboard quirks).
- Physical iPad checks are called out as owed from the release follow-up but the ticket doesn't say who signs off when physical access isn't available (compare UX-03's explicit 'leave pending Brian' clause).

Proposed acceptance criteria:

- [ ] Add an explicit fallback clause: if physical iPad access is unavailable, the ticket may close with emulator evidence plus an explicit note of what remains pending Brian, mirroring UX-03.

Needs Brian:

- Physical iPad/Android device access, if unavailable to the agent, needs Brian to either provide it or accept simulator-only evidence.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
