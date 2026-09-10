# SDK-05 — Names are authored text: delete the join-key parser and the personal examples

ID: SDK-05
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)

## Problem

`JOIN_KEY_NAME = /^[a-z][a-z-]*:[^\s·]+ · (.+)$/` lives in
`packages/protocol/src/wire-vocabulary.ts:58` and is applied in the daemon
(`sessions/inbox.ts:122-132`) and the renderer (`sessions/names.ts:23-30`):
Tend core parses Brian's `worker:<slot> · goal` naming to print the goal.
`names.ts:9-13` reasons about `brian_theoai@dev-brian`. The tool descriptions
in `TEND_TOOL_DEFINITIONS` (`index.ts:421, 898, 953`) and
`boards/board-geometry.ts:339` use `{"context": "prs", "board": "pr:3075"}`
as the example every agent reads.

## Outcome

A display name is printed as written. A context that wants a two-line
identity says so with a field. Nothing served to an agent names Brian's
contexts.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts — both halves of spawn, and rename:
//   displayName: string
//   /** A second, quieter line under the name — a goal, a branch, a slot.
//    *  Printed, never parsed. */
//   subtitle?: string
// rename(id: string, name: { displayName: string; subtitle?: string }): Promise<void>

// ContextProps.sessions[] and the wire session summary gain `subtitle?: string`.
```

With SDK-01's `key`, the join key has a home of its own, so no context needs
to encode it in either line.

## Acceptance criteria

- [ ] `JOIN_KEY_NAME` deleted from protocol, daemon and renderer; the goal
  parsers gone; `subtitle` carried end to end and shown on rows, cards, tabs
  and the phone.
- [ ] Tool-description examples use neutral words (`"context": "reviews"`,
  `"board": "notes"`); the comment in `names.ts` uses a neutral host.
- [ ] Shipped examples spawn with `subtitle` where they used the join key;
  Brian's contexts follow in userland.
- [ ] Persisted names that still wear a join key print verbatim; no
  migration rewrites a user's names.

## Open questions / prerequisites

LD-04 removes "devbox" and Brian-attributed comments from core; this ticket
is its SDK-facing half and can land with it.

## Comments

2026-09-09 — Opened from the SDK generality audit.
