# SDK-01 — Await a conversation's progress, and an idempotent spawn key

ID: SDK-01
Status: ready-for-agent
Type: task
Created: 2026-09-09
Project: [Stations](../../stations/spec.md)
Spec: [SDK generality](../spec.md)
Difficulty: L
Model: Opus 5.5
Effort: high

## Problem

`sessions.await` parks on mail or on a session's alive/resting/gone. It cannot
park on a conversation doing anything, so a delegating context that wants to
know "has my worker settled, and did it answer" has no public read to wait on.
Brian's four delegation contexts stayed on terminals for exactly this: their
stall detection and babysitter revival read pi session files directly
(`docs/chat-surface-decisions.md`, S11). Separately, `spawn` has no idempotency
key, so a context that must not double-spawn after a crash smuggles a
`worker:<slot>` key into the display name and reconciles it by parsing
(`examples/contexts/brian/lib/worker-delegation.ts:393-431`,
`worker-identity.ts`, `conversation-naming.ts`).

## Outcome

A context waits on a conversation's revision or status through the catalogue,
and spawns idempotently by a key it chooses. No authored code needs pi's files
or a naming convention to run a delegation loop.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts

export type SessionAwaitInput = {
  message?: { afterRevision: number }
  session?: { id: string; until: SessionAwaitState }
  /** Park until a conversation moves: its revision passes a number, or its
   *  status becomes one of the named statuses. `settled` is sugar for
   *  status in {"idle","waiting","exited"} — the run is not streaming. */
  conversation?: {
    id: string
    until:
      | { afterRevision: number }
      | { status: readonly ConversationStatus[] }
      | { settled: true }
  }
  timeoutMs?: number
}

export type SessionAwaitAnswer =
  | { kind: "message"; revision: number }
  | { kind: "session"; state: SessionAwaitState }
  | { kind: "conversation"; revision: number; status: ConversationStatus; pendingRequests: number }
  | { kind: "timeout" }

// spawn — both halves of the union gain:
//   /** Idempotency: one live session per (context, key). A repeated key
//    *  returns the existing session instead of spawning; `existing` says
//    *  which happened. Keys are the caller's words, never parsed by Tend. */
//   key?: string
// and the answer becomes:
//   Promise<{ id: string; existing: boolean }>
```

Rules: a key is scoped to the calling context and survives archive (an
archived session with the key is restored, not re-spawned) until delete.
`ConversationStatus` stays `idle | running | waiting | exited`. The wait is
served from the conversation summary the state document already carries; it
never opens the transcript.

## Acceptance criteria

- [ ] Types above land in `index.ts`, the catalogue (`sessions.await`,
  `sessions.spawn`) and the wire decoders; `key` is validated like
  `displayName` (bounded, no control characters) and stored on the record.
- [ ] `await` on a conversation resolves from summary revisions without
  holding the state writer; a resting conversation answers `exited` at once.
- [ ] `tend/testing`'s conversation kit can advance a fake conversation's
  revision and status so an authored delegation loop is testable.
- [ ] One shipped example delegating context runs its wait/revive loop on
  these two changes only; the recipe is documented beside it. Brian's four
  contexts migrate in userland afterwards, not in this ticket.
- [ ] `docs/rebuild-plan.md` §5 lists the new wait and the key; the glossary
  gains "key" as a caller-chosen idempotency word.

## Open questions / prerequisites

Coordinate with SDK-02: `settled` must not depend on pi's `agent_settled`
event name but on the status the transport reports (SDK-03).

## Comments

2026-09-09 — Opened from the SDK generality audit; replaces the earlier
CH-01 draft, which had proposed workflow-shaped "delegation facts".

2026-09-10 — **Cross-reference from the desk round.** The desk's own key is not this key and must not
be confused with it: `d:<contextId>/<key>` is a *tab address*, and on the Workers page it is the
session id. Nothing in the desk needs `worker:<slot>` — DK-05 (closed 2026-09-23)
and [DK-09](../../desk/issues/09-one-way-in.md) make every entry point open that desk by session id,
and the tab's title comes from the context's `present()` rather than from parsing a name. So when this
ticket gives `spawn` a real idempotency key, the renderer has no desk-side dependency on the smuggled
one to unwind; the remaining readers are the name parsers [SDK-05](05-names-are-text.md) deletes.

2026-09-10 — **Read [What is Tend's, and what is yours](../../concepts.md) before this ticket.**
Brian's clarification that day: decoupling Tend from his workflow conventions is not an argument
against Tend having concepts of its own. A worker and a context are Tend's — that is why the SDK can
move a worker between contexts — and so are the conversation, the composer and the board. What this
ticket removes is a *convention*, never the concept underneath it.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#25 (P1)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · high effort — Touches session/conversation lifecycle state in the daemon plus protocol wire decoders and the state document — exactly the daemon-lifecycle/protocol category the rubric reserves for opus; crash-safety of the idempotency key is failure-prone.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

### Historical main comments retained at reconciliation

2026-09-10 — **Cross-reference from the desk round.** The desk's own key is not this key and must not
be confused with it: `d:<contextId>/<key>` is a *tab address*, and on the Workers page it is the
session id. Nothing in the desk needs `worker:<slot>` — [DK-05](../../desk/issues/05-one-destination.md)
and [DK-09](../../desk/issues/09-one-way-in.md) make every entry point open that desk by session id,
and the tab's title comes from the context's `present()` rather than from parsing a name. So when this
ticket gives `spawn` a real idempotency key, the renderer has no desk-side dependency on the smuggled
one to unwind; the remaining readers are the name parsers [SDK-05](05-names-are-text.md) deletes.
