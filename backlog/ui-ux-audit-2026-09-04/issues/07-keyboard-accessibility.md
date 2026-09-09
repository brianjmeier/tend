# UX-07 — Verify keyboard and assistive navigation

ID: UX-07
Status: ready-for-agent
Type: research
Priority: unprioritized
Blocked by: none (ticket dependencies)
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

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
