# DK-21 — Decide what the shell's B key does over a view's own desk

ID: DK-21
Status: needs-info
Type: task
Priority: unprioritized
Created: 2026-09-23
Blocked by: none (builds on `claude/close-gaps-desk`)
Spec: [The Worker desk](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [DK-09](09-one-way-in.md), an observation from the 2026-09-23 desk gap pass
Difficulty: S
Model: Opus 5.5
Effort: low

## Problem

The 2026-09-23 gap pass made `⋯ → Open board` land on a view's desk as a request (DK-09 closing
proof row #11). The shell's B key (`case "sheet"` in `packages/renderer/src/shell/Shell.tsx`) still
toggles the session pane's sheet for the focused session, while a Workers desk answers its own B
inside the desk. Nobody verified which one answers when focus is on the desk's chrome rather than
inside the desk.

## Outcome

B over a session's desk has one answer, and it reaches the same surface the `⋯` verb reaches.

## Acceptance criteria

- [ ] Brian says whether the shell's B is meant for session surfaces only (why this is
  `needs-info`).
- [ ] If B should reach the desk: a Shell-level test presses B with focus on a view's desk chrome
  and asserts that the desk's board region answers, not the pane's sheet.
- [ ] If B is for session surfaces only: his ruling is recorded here and in DK-09's Comments, and
  the ticket closes.
- [ ] B inside the desk's own keymap does not change.

## Comments
