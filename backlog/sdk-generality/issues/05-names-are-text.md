# SDK-05 — Names are authored text: delete the join-key parser and the personal examples

ID: SDK-05
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)
Difficulty: XS
Model: Opus 5.5
Effort: low

## Problem

`JOIN_KEY_NAME = /^[a-z][a-z-]*:[^\s·]+ · (.+)$/` lives in
`packages/protocol/src/wire-vocabulary.ts:58` and is applied in the daemon
(`sessions/inbox.ts:122-132`, which is Inbox residue queued for deletion as of
2026-09-23) and the renderer (`sessions/names.ts:23-30`):
Tend core parses Brian's `worker:<slot> · goal` naming to print the goal.
`names.ts:9-13` reasons about `brian@dev-brian`. The tool descriptions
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

- [x] `JOIN_KEY_NAME` deleted from protocol, daemon and renderer; the goal
  parsers gone (#181); `subtitle` carried end to end (#198) and shown on rows, cards, tabs
  and the phone (`.scratch/generic-core-launch/subtitle-ui-evidence.md`).
- [x] Tool-description examples use neutral words (`"context": "reviews"`,
  `"board": "notes"`); the comment in `names.ts` uses a neutral host (`30dd28a`).
- [ ] Shipped examples spawn with `subtitle` where they used the join key;
  Brian's contexts follow in userland.
- [x] Persisted names that still wear a join key print verbatim; no
  migration rewrites a user's names (#181).

## Open questions / prerequisites

LD-04 removes "devbox" and Brian-attributed comments from core; this ticket
is its SDK-facing half and can land with it.

## Comments

2026-09-09 — Opened from the SDK generality audit.

2026-09-10 — **What the desk round (DK-01…DK-09) does and does not do for this.** Brian asked for the
two efforts to be linked, because both are about a Worker's identity being carried by a key that only
his setup understands.

*What it settles.* The desk is addressed by a key of its own — `d:<contextId>/<key>` — and on the
Workers page that key IS the session id, an opaque wire id, never `worker:<slot>`. The tab's *title*
comes from the context's own `present()` (`contexts/workers/tend.view.tsx`'s presenter, tested at
`tend.view.test.tsx`: "titles each Worker's desk with the Worker's own name … so a desk tab never
prints the session id"). So the desk path already does what this ticket asks of names: an id for
identity, authored text for display, no parsing. DK-05 (closed 2026-09-23) makes
the Worker row land there, and [DK-09](../../desk/issues/09-one-way-in.md) makes every other entry
point land there too — after which nothing a person uses to reach a Worker reads a name to decide
what to open.

*What it leaves.* `goalOfName` (`packages/renderer/src/sessions/names.ts:27`) is still read by five
surfaces, and two of them still open a **session tab** for a Worker rather than its desk:

- `packages/renderer/src/shell/palette-index.ts:179,182` — ⌘K's session entries: `goalOfName(...)`
  for the label, `tab: sessionTab(session.id)` for the destination.
- `packages/renderer/src/shell/sidebar-model.ts:182,183` — the sidebar's fallback rows, for a context
  with no presenter. (Workers has one, so its sidebar rows already target the desk.)
- `SessionPane.tsx`, `ArchivePage.tsx`, `DetachedBoardWindow.tsx` — display only.

DK-09 changes those two destinations. **It does not delete the parser** — the labels still go through
`goalOfName`, and this ticket is what deletes it. Land `subtitle` and the two are done: the last
readers become display-only, and then have nothing to parse.

*What SDK-01 covers, not this.* The reason a name carries a key at all is that `spawn` has no
idempotency key — `SDK-01`. Neither ticket in the desk round changes that; a context still smuggles
`worker:<slot>` into the display name until SDK-01 lands.

2026-09-10 — **Read [What is Tend's, and what is yours](../../concepts.md) before this ticket.**
Brian's clarification that day: decoupling Tend from his workflow conventions is not an argument
against Tend having concepts of its own. A worker and a context are Tend's — that is why the SDK can
move a worker between contexts — and so are the conversation, the composer and the board. What this
ticket removes is a *convention*, never the concept underneath it.

2026-09-16 — Backlog sweep: three of four criteria landed in #181, #198 and `30dd28a` without the ticket being updated; `grep` finds no reader of `JOIN_KEY_NAME` or `goalOfName` on `main`. The one open criterion is the shipped examples spawning with `subtitle` where they used the join key — `examples/contexts/brian/contexts/{prs,backlog,tunnels}` already read `subtitle`; a reviewer confirms no shipped example still encodes a key into `displayName`, then closes this.

### 2026-09-22 — spec review

Spec: **stale**. Proposed status: **ready-for-agent** (launch-critical).
Ranked **#26 (P1)** in the 2026-09-22 prioritization.
Assignment: XS · Sonnet 5 · low effort — Once SDK-01's key exists, this is a small, mechanical removal of one prefix call in one file plus a verification grep — no ambiguity, one package.

Out of date:

- 2026-09-16 comment's completion claim about shipped examples not encoding a key into displayName.

Definition gaps:

- The 2026-09-16 sweep comment claims the last open criterion just needs a reviewer to confirm 'no shipped example still encodes a key into displayName' — false. examples/contexts/brian/lib/worker-launch.ts:365 still does `displayName: boundedDisplayName(workerIdentity(slot), goalTitle(entry.goal))`, i.e. still prefixes `worker:<slot>`, because worker-projection.ts/worker-identity.ts still use that prefix as the crash-safe join key (SDK-01's idempotency key hasn't landed, so there is nowhere else to put a durable key).
- The 'Blocked by:' field is empty/absent but this ticket cannot truthfully close its last criterion until SDK-01 lands; the dependency is only stated in 2026-09-10 prose comments, not the header.

Proposed acceptance criteria:

- [ ] Once SDK-01's spawn `key` lands, `worker-launch.ts`'s displayName drops the `workerIdentity(slot)` prefix, using `key` for idempotent reconciliation instead of parsing the name (grep for `workerIdentity(` finds no call feeding `displayName`).
- [ ] A reviewer re-runs the grep for `JOIN_KEY_NAME`/`goalOfName`/`workerIdentity(...)` feeding any `displayName:` across `examples/contexts/**` and finds none, then closes.

Still waits on: SDK-01.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Brian does not trust Sonnet or Haiku with real work: reassigned from Sonnet 5 to Opus 5.5 at the same effort.

### Historical main comments retained at reconciliation

*What it settles.* The desk is addressed by a key of its own — `d:<contextId>/<key>` — and on the
Workers page that key IS the session id, an opaque wire id, never `worker:<slot>`. The tab's *title*
comes from the context's own `present()` (`contexts/workers/tend.view.tsx`'s presenter, tested at
`tend.view.test.tsx`: "titles each Worker's desk with the Worker's own name … so a desk tab never
prints the session id"). So the desk path already does what this ticket asks of names: an id for
identity, authored text for display, no parsing. [DK-05](../../desk/issues/05-one-destination.md) makes
the Worker row land there, and [DK-09](../../desk/issues/09-one-way-in.md) makes every other entry
point land there too — after which nothing a person uses to reach a Worker reads a name to decide
what to open.
