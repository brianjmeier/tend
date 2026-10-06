# SDK-06 — A durable per-context store

ID: SDK-06
Status: ready-for-agent
Type: task
Created: 2026-09-09
Project: [Stations](../../stations/spec.md)
Spec: [SDK generality](../spec.md)
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

A context that must remember something across reloads and daemon restarts
has only `draw` (a whole-region value, redrawn each loop) and files it manages
itself. Brian's contexts hand-rolled four durable JSON stores
(`examples/contexts/brian/lib/durable-file.ts`, `private-state.ts`,
`delivery-*/state.ts`), each with its own atomic write, decode and recovery.
Every workflow with a roster, a queue or a ledger will do the same.

## Outcome

A context keeps small named values in the state document, with the same
durability, bounds and one-writer guarantees Tend gives sessions, and reads
them back after any restart.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts — on the Tend interface:

store: {
  /** Read: one value by key, with the revision that wrote it. Absent = never set. */
  get(input: { key: string }): Promise<{ value: unknown; revision: number } | undefined>
  /** Read: the keys this context holds, with revisions. */
  list(input?: { prefix?: string }): Promise<readonly { key: string; revision: number; bytes: number }[]>
  /** Verb: set one value. `ifRevision` makes it a compare-and-set: refused
   *  speakably when the stored revision differs; absent = last write wins. */
  set(input: { key: string; value: unknown; ifRevision?: number }): Promise<{ revision: number }>
  /** Verb: delete one key. Deleting an absent key is a successful no-op. */
  delete(input: { key: string }): Promise<void>
}
```

Rules: scoped to the calling context (an agent credential reaches it only
through an authored action, like `contexts.load`); keys are
`wellFormedName`-shaped; a value is JSON, at most 64 KiB; a context holds at
most 1 MiB and 256 keys, refused not trimmed (the mailbox precedent);
revisions are per key, monotonic from 1; values are opaque to Tend and never
projected to the wire. Replacing context source keeps the store; deleting a
context deletes it.

## Acceptance criteria

- [ ] Interface and catalogue entries (`store.get`, `store.list` reads;
  `store.set`, `store.delete` verbs) with schemas; the state document gains a
  `stores` section under the same writer, with `schemaVersion` handling from
  CS-05.
- [ ] Bounds enforced with speakable refusals; CAS proven under concurrent
  loop and action writers.
- [ ] `tend/testing` provides an in-memory store; one shipped example keeps
  its roster in it; the four hand-rolled stores in Brian's lib have a
  documented one-line replacement.
- [ ] `packages/tend/README.md` documents the store beside mail with its bounds.

## Open questions / prerequisites

PERF-02 may move persistence to SQLite; the interface above does not change
if it does.

## Comments

2026-09-09 — Opened from the SDK generality audit.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#27 (P1)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — New daemon-owned durable-state section under the same state-document writer, with CAS proven under concurrent loop/action writers and bounds enforcement — daemon lifecycle/concurrency territory per the rubric.

Definition gaps:

- Confirmed unbuilt: no `store:` verb group found in packages/tend/src/index.ts.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).
