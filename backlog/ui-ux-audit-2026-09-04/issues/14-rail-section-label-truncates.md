# UX-14 — The rail's section label truncates at the 244px rail

ID: UX-14
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Desktop and mobile UX](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: seen while photographing [UX-09](09-context-view-recovery.md), the 2026-09-23 UX gap pass (pre-existing)
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

At 1440, "Workers" renders as "Wor…" once the section row also holds the machine pin, the attention
count, the count and `+`. The UX-09 cue adds about 10px and makes it worse. Evidence (on
`claude/close-gaps-ux`): `backlog/ui-ux-audit-2026-09-04/evidence/2026-09-23-ux09/view-*-desk-1440.png`,
in the rail.

## Outcome

The section name stays readable at the default rail width.

## Acceptance criteria

- [ ] At 1440, with a machine pin, an attention count and a cue in the row, the label is not
  truncated, or it truncates last, after the pin.
- [ ] Sidebar tests (or `rows.test`) pin the row's priority.
- [ ] Before and after captures.

## Comments
