# UX-03 — Verify pairing, scanning and recovery

ID: UX-03
Status: ready-for-agent
Type: task
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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
