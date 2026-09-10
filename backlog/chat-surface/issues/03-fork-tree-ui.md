# CH-03 — Fork and branch tree in the transcript

ID: CH-03
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)

## Problem

D11 made a fork a new durable conversation branch and the model keeps
`parentId`, but the tree itself has no UI (plan §5: "fork/tree UI is v2"). A
person cannot see which branches exist or move between them.

## Outcome

The transcript shows where a conversation forked and lets the person open a
sibling branch without leaving the panel.

## Acceptance criteria

- [ ] A branch mark at the fork point with the sibling count; opening a
  sibling switches the panel's conversation.
- [ ] Parity with pi.dev's fork navigation as far as the summary allows.
- [ ] Works on the phone.

## Comments

2026-09-09 — Opened from LD-06 (D7).
