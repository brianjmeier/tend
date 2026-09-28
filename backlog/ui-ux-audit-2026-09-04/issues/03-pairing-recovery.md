# UX-03 — Verify pairing, scanning and recovery

ID: UX-03
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: M
Model: Fable 5.1
Effort: medium

## Problem

Auto-submit, scanner cancellation and reconnect recovery have implementation evidence but incomplete current native interaction and physical-camera proof.

## Outcome

Implement Fable’s Connections settings proposal and verify pairing with clear success, pending, error and recovery behavior.

## Acceptance criteria

- [ ] TDA-19: implement Connections settings as a coherent control/state/explanation group, with pairing code when enabled.

- [ ] Exercise empty, partial, complete, invalid and expired codes, paste and retry on iOS and Android.
- [ ] Verify Scan → Cancel preserves manual input, camera denial has a manual recovery path and a stale reconnect cannot override explicit input.
- [ ] Record successful pairing and failure feedback using the isolated audit environment.
- [ ] Obtain or explicitly leave pending Brian’s physical iPad draft → Scan → Cancel → QR result; emulator tests do not prove camera capture.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX03 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#84 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Frontend settings/pairing UI work; the one irreducibly physical-camera check is human, everything else is agent-buildable.

Out of date:

- No TDA-19 or UX-03 commits found; unimplemented.

Definition gaps:

- Criteria don't state what 'expired codes' looks like in the fixture (a deterministic clock/seed for expiry is implied but not specified).

Proposed acceptance criteria:

- [ ] Specify a deterministic fixture for code expiry (fixed clock or seed) so expired-code behavior is reproducible in CI, not timing-dependent.

Needs Brian:

- Physical iPad camera QR capture (draft → Scan → Cancel → QR) explicitly requires Brian; the ticket already anticipates leaving this pending if unavailable.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
