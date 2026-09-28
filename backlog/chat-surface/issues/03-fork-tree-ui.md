# CH-03 — Fork and branch tree in the transcript

ID: CH-03
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [Chat surface](../spec.md)
Difficulty: M
Model: Fable 5.1
Effort: medium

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

### 2026-09-22 — spec review

Spec: **minor-gaps**. Proposed status: **ready-for-agent**.
Ranked **#90 (P2)** in the 2026-09-22 prioritization.
Assignment: M · Fable 5.1 · medium effort — Transcript/composer interaction work in the renderer — frontend visual/interaction work routes to Fable per repo convention. Confirmed still unbuilt: today's `fork()` (chat-session.ts) only returns a prefill string for edit-and-resend; there is no sibling list or branch switch.

Definition gaps:

- 'Parity with pi.dev's fork navigation as far as the summary allows' names no concrete behavior, so an agent cannot verify it
- No acceptance-test location is named for either criterion

Proposed acceptance criteria:

- [ ] A branch mark renders at an entry whenever chat-session's forkMessages has more than one sibling for that entry, verified in Transcript.test.tsx
- [ ] Opening a sibling switches the panel's active transcript without discarding the other branch's in-progress draft, verified in chat-session.test.ts

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
