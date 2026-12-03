# UX-07 — Verify keyboard and assistive navigation

ID: UX-07
Status: ready-for-agent
Created: 2026-09-09
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Difficulty: L
Model: Fable 5.1
Effort: high

## Problem

Focus entry, return and visibility through panes and dialogs have not been exercised in the current native audit.

## Outcome

A reproducible account of keyboard and assistive navigation through the main app flows.

## Acceptance criteria

- [ ] Fix reproduced failures of the required interactions and rerun their checks; an investigation report alone does not complete delivery.

- [ ] Verify history navigation and chooser-versus-fold controls, and ensure truncated content and failure details are accessible without hover.

- [ ] Complete a keyboard-only desktop path through navigation, session takeover, menus, Settings and Archive without destructive actions.
- [ ] Check focus entry/return, visible focus, overlay occlusion and alternatives to pointer-only interactions.
- [ ] Exercise representative VoiceOver and TalkBack flows and record accessible names and navigation order.
- [ ] Record device/build and behavioral evidence; screenshots alone cannot prove accessibility.

## Open questions / prerequisites

Use the isolated fixtures and device verification requirements in the [feature spec](../spec.md).

## Evidence

Preserves candidate UX07 from the [original research map](../map.md). Read that map for prior evidence, platform guidance and setup limitations; its historical investigation order is not an assigned backlog priority.

## Delivery

Follow the [Fable build and review contract](../../research/2026-09-05-fable-design-audit.md).
Engineering evidence: [research brief](../../research/2026-09-05-authoring-surfaces.md).

## Comments

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#85 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Fable 5.1 · high effort — Breadth across the whole app (keyboard-only path + two assistive technologies + Settings/Archive) makes this ambiguous and failure-prone even though it's frontend work; Fable builds it, high effort for the cross-surface accessibility judgment calls.

Out of date:

- UX-07-1 (useRestoreFocus/trapTabKey/useOverlayFocus, Menu/Palette/Confirm focus contract) shipped in commit ac8c294d. The ticket's overlay-occlusion and focus-entry/return criteria are partly satisfied for kit overlays already.

Definition gaps:

- Doesn't credit or scope around the UX-07-1 slice already shipped (overlay focus contract for Menu/Palette/Confirm) — remaining scope should be explicitly 'everything outside overlays: full-page keyboard path, VoiceOver/TalkBack flows, Settings/Archive'.
- 'Screenshots alone cannot prove accessibility' is stated but no concrete accessible-name/focus-order assertion format is specified for the behavioral evidence required.

Proposed acceptance criteria:

- [ ] Scope remaining work explicitly to: full keyboard-only page-level path (nav → takeover → Settings → Archive), VoiceOver/TalkBack flows, and truncated-content/failure-detail accessibility without hover — citing UX-07-1 as already covering kit-overlay focus.
- [ ] Require an automated focus-order/accessible-name assertion (e.g. testing-library role/name queries) per flow, not screenshots.

Needs Brian:

- Representative VoiceOver/TalkBack verification benefits from a human accessibility pass alongside automated checks, though an agent can prepare and run most of it.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
