# LD-06 — Bring the chat-surface arc into the backlog

ID: LD-06
Status: done
Type: task
Created: 2026-09-09
Spec: [Launch decoupling](../spec.md)

## Problem

`docs/chat-surface-plan.md` and `docs/chat-surface-decisions.md` track the
chat interface's next steps as a "v2 backlog" category with no ticket IDs, so
the Backlog Stack cannot rank them against core stability, and the parts of
the chat surface that depend on Brian's contexts (CFG-01's footer and loading
presentation, the Pi extension conventions in CFG-02) have no launch-scoped
slice.

## Outcome

The chat-surface work is a handful of rankable tickets with a clear launch
subset.

## Acceptance criteria

- [x] Read both docs and cut the v2 items into vertical slices under a
  `backlog/chat-surface/` feature, each with acceptance criteria and its
  CFG dependency named.
- [x] Mark which slices launch needs (a stranger's first conversation works
  with the shipped defaults) and which wait.
- [x] Link the tickets from both docs so the two homes stop diverging.

## Open questions / prerequisites

Brian to confirm whether slicing happens now or once this placeholder is
ranked. `docs/devbox-tend-cutover.md` also has no ticket; decide whether it
belongs here or in LD-05.

## Comments

2026-09-09 — Opened as a placeholder from the backlog check.

2026-09-09 — Done the same day: `backlog/chat-surface/` holds CH-01…CH-06; the delegation coupling became SDK-01. Launch subset: CH-01 (the seam CFG-01 needs); CH-02 is stability polish; the rest wait. `docs/devbox-tend-cutover.md` is left to LD-05.
