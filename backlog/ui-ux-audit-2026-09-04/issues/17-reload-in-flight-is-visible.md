# UX-17 — A context reload in flight shows nothing on the page

ID: UX-17
Status: needs-triage
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: seen while capturing [UX-09](09-context-view-recovery.md)'s retained last-good case, the 2026-09-23 UX gap pass; relates to [UX-10](10-leaf-loader.md)
Difficulty: S
Model: Fable 5.1
Effort: medium

## Problem

After Reload context, the shell marks `data-reloading`, and the region's interior is `inert` and
`aria-busy`. But the page draws no visible sign of the wait: the word "reloading" appears only in
Settings. Evidence (on `claude/close-gaps-ux`): the
`evidence/2026-09-23-ux09/view-last-good-reload-*.png` frames look identical to the healthy page,
and `probe-last-good.json` records the inert and busy state. This is an observation, not a UX-09
defect.

## Outcome

A reload in flight is visible where the person is looking, as one of the app's generic waits.

## Acceptance criteria

- [ ] Brian confirms the wait should show on the page (why this is `needs-triage`).
- [ ] The page header, or its state slot, shows the wait with UX-10's loader treatment.
- [ ] The interior's inertness has a visible counterpart.
- [ ] There is no second signal where the shell already says it.
- [ ] If [UX-10](10-leaf-loader.md) (generic waits) takes this, close this ticket by reference to
  it.

## Comments
