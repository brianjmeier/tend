# WC-16 — A remote replacement's own history entry reaches its devbox only on the next sync

ID: WC-16
Status: needs-triage
Type: bug
Priority: unprioritized
Created: 2026-09-23
Blocked by: none
Spec: [Workers collaboration](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)
Was: [WC-08](08-context-change-record.md) acceptance criterion 5 "known lag" (closing proof row #7) and its 2026-09-18 comment
Difficulty: S
Model: Opus 5.5
Effort: medium

## Problem

When a devbox Worker lands a replacement, the owner writes the change-log entry only once the
generation activates. The `host.sync` that ships history to the hosting daemon runs before that. So
`stations.history` on the devbox lacks the Worker's own change until the next sync (WC-08 comment,
2026-09-18). A Worker that calls `contextSource` right after landing sees the previous change as
`latestChange`. The `claude/close-gaps-workers` branch makes the action and the skill say so, but
the lag itself had no home ([closing proof](../../closing-proof-2026-09-23.md), WC-08 row #7).

## Outcome

The hosting daemon holds the new entry as soon as the landing completes. Two ways to get there:
adopt the entry the settlement's receipt already carries (when it fitted the 16 KB cap), or have the
owner ship history after activation.

## Acceptance criteria

- [ ] A test: after a hosted Worker's `landReplacement` returns, `stations.history` on the hosting
  daemon answers the new entry first, with no further sync.
- [ ] The case where the receipt dropped its entry for the cap is covered (the drop is pinned on
  `claude/close-gaps-workers`): the devbox gets the entry on the next sync, and nothing wrong is
  shown in the meantime.
- [ ] `stations.source(...).latestChange` on the devbox names the new entry. The lag sentence in
  `workers/tend-guidance.ts` and the `contextSource` description is then removed.

## Comments
