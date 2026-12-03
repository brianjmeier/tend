# UX-03 — Verify pairing, scanning and recovery

ID: UX-03
Status: ready-for-agent
Created: 2026-09-09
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

- [ ] Exercise empty, partial, complete, invalid and expired codes, paste and retry on iOS and Android, each on a phone and tablet layout.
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

### 2026-09-28 — alpha.53 emulator scope

Brian asked that QA cover phones and tablets. The isolated alpha.53 launcher
smoke passed on iPhone 17 Pro, iPad Pro 11-inch M5, Pixel 7 and Pixel Tablet.
The Android run also proved an invalid-code refusal on both layouts. The
iPhone paired attempt failed before enrollment; no tablet paired attempt ran.
None of the four devices has current successful sealed pairing, relaunch,
Home or Settings proof. The typed-code route did not carry the host-minted
QR's seal fingerprint, so a relay page cannot substitute for a pinned native
handoff. See [emulator evidence](../../../.scratch/alpha53-worker-qa/2026-09-28-mobile-emulators.md).

Keep the successful-pairing criteria open. The next native run should exercise
each form factor and reject a wrong fingerprint. Android also exposed the
pairing field as an unlabeled `EditText`; check its accessible name as part of
the interaction pass. The product choice between a fingerprint-required app
handoff and real camera/device QR verification remains open.
