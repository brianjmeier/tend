# DK-13 — A session's desk tab leaves with the session

ID: DK-13
Status: done
Type: bug
Priority: unprioritized
Created: 2026-09-21
Blocked by: none
Spec: [Feature context](../spec.md)
Success: [Scoped completion proof and evidence gate](../../success.md#ticket-completion-map)

## Problem

Archive a session whose desk is open and its tab stays, now titled `session:sess-28a2bb83-fc9b`
— the tab key, not a name. Seen on alpha.43–45 after archiving the QA throwaway sessions.

## Root cause

A session's own desk is a `desk` tab keyed `session:<id>` (DK-09). `tabIsLive` in
`packages/renderer/src/shell/tab-id.ts` keeps a desk tab while its *context* is on the board,
so the tab outlives the session; the label rule in `Shell.tsx` then finds no session and falls
back to the key. A `session` tab would have been pruned with the session.

## Outcome

A desk keyed by a session is that session's own desk: it is live while the session is on the
board and leaves with it, like a session tab. A tree saved before the `session:` spelling (a bare
id) keeps its old rule.

## Acceptance criteria

- [x] `tabIsLive` for a `desk` whose key is a session route requires that session live;
  `tab-id.test.ts` pins the archived case and the legacy bare-id case.

## Comments

- 2026-09-21 — Filed and fixed the same evening.
