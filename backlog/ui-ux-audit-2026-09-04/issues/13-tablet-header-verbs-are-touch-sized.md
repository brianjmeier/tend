# UX-13 — iPad: the header's recovery verbs are 24px presses on a touch screen

ID: UX-13
Status: ready-for-human
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [UX-09](09-context-view-recovery.md), the 2026-09-23 UX gap pass (a recorded difference in its review record); relates to [UX-01](01-touch-targets.md)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

At 834×1194 and 1024×768 the page header uses the desktop treatment: `HeaderState` sizes its
presses `phone ? "touch" : "sm"`. So Retry, Reload and Use default view are 52×24 and 123×24
presses beside a 28px `⋯`, on a screen that `useScreen` marks `touch: true`. TDA-01, as the
repository records it, settles only the phone's bar.

Evidence (on `claude/close-gaps-ux`):
`backlog/ui-ux-audit-2026-09-04/evidence/2026-09-23-ux09/*-ipad-*.png`, and `probe.json`
`buttons`.

## Outcome

The header's verbs meet the touch-target rule on a tablet, and the desktop header does not change.

## Acceptance criteria

- [ ] Brian decides the tablet treatment (why this is `ready-for-human`): touch-height presses in
  the desktop header, or the phone's bar.
- [ ] A kit test covers the header slot's presses for the tablet screen kind.
- [ ] TDA-01 slot geometry on desktop is unchanged (`panes.test.tsx` green).
- [ ] Evidence at 834 and 1024, light and dark.
- [ ] If [UX-01](01-touch-targets.md) (touch targets) takes this, close this ticket by reference
  to it.

## Comments
