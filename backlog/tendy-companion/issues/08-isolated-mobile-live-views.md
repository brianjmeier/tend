# TENDY-08 — Host named live views through the isolated mobile bridge

ID: TENDY-08
Status: needs-info
Project: [TD-MOBILE — Native mobile station editing](../projects/native-mobile-editing/spec.md)
Type: task
Created: 2026-10-06
Blocked by: TENDY-05, TENDY-07, TENDY-13 (interaction decision milestone)
Spec: [Tendy](../spec.md)

## Outcome

The desktop WIP deliberately returns an unavailable state whenever isolatedViews is present. Extend the existing mobile/renderer isolated-view bridge to select a named boardViews entry and exchange its existing props/actions without importing authored code into the privileged parent.

## Acceptance

- A real named compiled component mounts inside the existing isolated renderer and recovers missing/failed entries without losing geometry.
- Fresh source values, exact dispatch target and action outcomes use the existing protocol; no alternate command bus or bypass.
- Input/select/button/scroll and keyboard interaction do not move, erase or delete the canvas; frame/handles remain manipulable.
- Touch targets, 16px inputs, keyboard occlusion, focus return, color contrast and text enlargement are exercised at phone/tablet sizes.
- Source updates and restart retain drafts/selection/layout according to the stated boundary.
- Distinguish browser/emulator, packaged shell and physical-device evidence; do not infer enrollment/transport from a responsive screenshot.

## Comments

2026-10-06 — Filed in the agent onboarding handoff. No completion or deployment claim.

2026-10-06 — Generic bridge candidate implemented and tested with paired worker
and Astra review. Actual compiled Day traverses isolated region/presenter/Desk/
Goals without importing authored code into the parent; CamelCase action names
match SDK bounds, native dialog Escape remains native, and layout/note/selection
and the draft node survive. Generic fixture editing, real save/refusal, source
updates, scroll, coarse handle resizing and focus return have scoped evidence.
This does not close actual mobile usability. The real phone fit makes Edit Goal
8.88px; at 100%, Save is outside a 393px viewport and the 704px frame selects
tablet styling. The actual result is `mobile-editing-layout-blocked`.

Brian's question is pending: board overview followed by explicit touch-sized
Open view/full-size interaction (Astra recommendation), or a main view opening
full-size by default. Either must preserve the same opaque iframe/draft and
restore unchanged arrangement/camera/selection. Do not implement dependent
hosting before the answer or certify this phase from the generic fixture.
Browser keyboard proxy and emulated touch are not packaged/physical-device proof.

### 2026-10-07 — Scoped project ownership

This ticket is adopted by the linked project; its existing acceptance and
evidence remain. Cross-project dependencies do not imply shared ownership.

### 2026-10-07 — Interaction decision ownership

TENDY-13 now owns resolving the historical station/board and full-size editing
question. This ticket implements and proves that selected contract through the
existing bridge; it does not independently reopen the same design choice.
The generic isolation proof remains partial and the scaled Goals failure
remains retained. The dependency is the 13 decision milestone, not completed
visual rollout or whole host-portability project.
