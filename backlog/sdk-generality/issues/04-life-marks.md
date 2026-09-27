# SDK-04 — Life marks carry a tone and a word, not workflow words

ID: SDK-04
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)
Difficulty: M
Model: Opus 5.5
Effort: medium

## Problem

`LifeState` (`packages/protocol/src/presentation.ts:3-13`) is
working/settled/queued/needs/returned/resting/gone/broken/lost: the workers
workflow's stage words, offered to every author as Tend's vocabulary. Kit copy
says "Start worker" and "background workers".

(Rewritten 2026-09-23. This ticket also covered Inbox rows:
`ContextInboxItem.kind`'s closed needs/pr/returned/mail/failed list, an
`InboxTone`, and the inbox target's `desk` kind. There is no Inbox on main,
and Brian removed the concept from the backlog. `INBOX_KINDS` and
`StationInboxItem` go with the Inbox residue deletion rather than being
redesigned. See [IR-01](../../inbox-revisit/issues/01-a-place-for-what-needs-you.md).)

## Outcome

A navigation row or related-session row says what colour and what word. The
words are the author's. Tend keeps only the facts it owns: `alive`, `resting`,
`gone`.

## Interface (product requirement)

```ts
// packages/protocol/src/presentation.ts

/** A dot and a word the author chose. Tend draws the dot, prints the word. */
export type LifeMark = {
  readonly tone: "green" | "amber" | "red" | "grey" | "blue"
  readonly word: string
}

export type ContextNavigationRow = {
  readonly id: string
  readonly title: string
  readonly mark?: LifeMark
  readonly target: { readonly session: string } | { readonly view: string }
}

export type RelatedSession = {
  readonly id: string
  readonly sessionId: string | null
  readonly title: string
  readonly mark: LifeMark
  readonly live: boolean
  readonly at?: string
  readonly summary?: string
}
```

The kit's `unread` dot stays a renderer fact (the workers desk wears it for a
tucked conversation's new activity). `RelatedSession.parent` and `.model` go:
the tree is `parentId` on the session, and a model is a chip (SDK-02).

## Acceptance criteria

- [ ] Types above in SDK, protocol and the wire. `LifeState` is deleted, and
  any persisted presentation that carries it migrates without losing ids or
  order.
- [ ] Kit rows and panes render from the mark. Kit copy that says "worker"
  takes its label from `ActionSection.title` or a presentation field.
- [ ] Shipped examples updated; Brian's contexts get a one-line mapping each
  in userland.
- [ ] `docs/rebuild-plan.md` glossary: "mark" and "view" defined; "desk"
  reserved for the Worker desk feature (DK-*) only.

## Open questions / prerequisites

CFG-04 covers the same rows' authored names and attention. Land this as
CFG-04's second half rather than as a parallel change.

## Comments

2026-09-09 — Opened from the SDK generality audit.

### 2026-09-22 — spec review

Spec: **complete**. Proposed status: **ready-for-agent**.
Ranked **#49 (P2)** in the 2026-09-22 prioritization.
Assignment: L · Opus 5.5 · medium effort — Cross-package (protocol, kit, renderer) vocabulary replacement with a persisted-data migration that must not lose ids/order/read state — protocol-shape work, but well-specified with the exact mapping table given, so effort is medium rather than high.

Definition gaps:

- Confirmed unbuilt: `InboxKind`/`INBOX_KINDS` and `LifeState` are both still defined and used in packages/protocol/src/{wire-vocabulary,presentation,client}.ts.

Ranking: [prioritization-2026-09-22](../../prioritization-2026-09-22.md).

2026-09-23 — Rewritten without the Inbox; the ID is kept and the file was
renamed from `04-life-marks.md`. The Inbox half (`ContextInboxItem`
with icon/tone/unresolved/reply/target, the needs→attention …
failed→error migration, and `desk` targets becoming `view`) is dropped: the
feed it shaped is residue to delete, not to redesign. Difficulty went from
L to M. The review above ("Confirmed unbuilt: `InboxKind`/`INBOX_KINDS` …")
is history.

### Historical SDK-04 Inbox/life-marks scope carried during backlog reconciliation (2026-09-27)

The earlier ticket is retained below as history; its old status and wording do not replace this ticket.

> # SDK-04 — Inbox rows and life marks carry icon and tone, not workflow words
>
> ID: SDK-04
> Status: ready-for-agent
> Type: task
> Created: 2026-09-09
> Spec: [SDK generality](../spec.md)
>
> ## Problem
>
> `ContextInboxItem.kind` is the closed list needs/pr/returned/mail/failed
> (`packages/protocol/src/wire-vocabulary.ts:285-291`). Nothing in core emits
> `pr`; only `examples/contexts/brian/contexts/prs/view-model.ts` does, and
> `brian/lib/worker-inbox.ts` has to force its outcomes into `returned` and
> `failed`. `LifeState` (`packages/protocol/src/presentation.ts:3-13`) is
> working/settled/queued/needs/returned/resting/gone/broken/lost: the workers
> workflow's stage words, offered to every author as Tend's vocabulary. The
> inbox target has a kind called `desk`, which is the prs page's concept.
> Kit copy says "Start worker" and "background workers".
>
> ## Outcome
>
> An inbox row says what it looks like and whether it still needs the person;
> a navigation or related-session row says what colour and what word. The
> words are the author's. Tend keeps only the facts it owns: `unresolved`,
> `alive`, `resting`, `gone`.
>
> ## Interface (product requirement)
>
> ```ts
> // packages/tend/src/index.ts
>
> export type InboxTone = "attention" | "done" | "error" | "info"
>
> export type ContextInboxItem = {
>   id: string
>   title: string
>   what: string
>   at: string
>   source?: string
>   /** How the row looks. Absent icon = the tone's default glyph. */
>   icon?: IconName
>   tone?: InboxTone
>   /** Whether the row still calls for the person. Absent = false. */
>   unresolved?: boolean
>   reply?: { action: string; input?: unknown }
>   target?:
>     | { kind: "session"; id: string }
>     | { kind: "page" }
>     | { kind: "view"; key: string }
> }
>
> // packages/protocol/src/presentation.ts
>
> /** A dot and a word the author chose. Tend draws the dot, prints the word. */
> export type LifeMark = {
>   readonly tone: "green" | "amber" | "red" | "grey" | "blue"
>   readonly word: string
> }
>
> export type ContextNavigationRow = {
>   readonly id: string
>   readonly title: string
>   readonly mark?: LifeMark
>   readonly target: { readonly session: string } | { readonly view: string }
> }
>
> export type RelatedSession = {
>   readonly id: string
>   readonly sessionId: string | null
>   readonly title: string
>   readonly mark: LifeMark
>   readonly live: boolean
>   readonly at?: string
>   readonly summary?: string
> }
> ```
>
> Mail rows: the daemon-generated mail row (`to: {kind:"user"}`) uses
> `tone: "info"` with the mail icon; needs rows use `tone: "attention"`. The
> `unread` dot stays a renderer fact. `RelatedSession.parent` and `.model`
> go: the tree is `parentId` on the session; a model is a chip (SDK-02).
>
> ## Acceptance criteria
>
> - [ ] Types above in SDK, protocol and the wire; `INBOX_KINDS` and
>   `LifeState` deleted; the state-document decoder migrates persisted rows
>   (needs→attention, pr→info + git icon, returned→done, mail→info, failed→error)
>   without losing ids, order or read state (CFG-04's migration path).
> - [ ] Kit rows, panes and the inbox render from icon, tone and mark; kit copy
>   that says "worker" takes its label from `ActionSection.title` or a
>   presentation field.
> - [ ] `desk` targets and tabs become `view`; the renderer's tab refs migrate.
> - [ ] Shipped examples updated; Brian's contexts get a one-line mapping each
>   in userland.
> - [ ] `docs/rebuild-plan.md` glossary: "inbox row", "mark", "view" defined;
>   "desk" reserved for the Worker desk feature (DK-*) only.
>
> ## Open questions / prerequisites
>
> CFG-04 is partly shipped on the same rows (attention as the row's declared
> fact); land this as CFG-04's second half rather than a parallel change.
>
> ## Comments
>
> 2026-09-09 — Opened from the SDK generality audit.

### Historical planning branch comments retained at reconciliation

2026-09-23 — Rewritten without the Inbox; the ID is kept and the file was
renamed from `04-inbox-and-life-marks.md`. The Inbox half (`ContextInboxItem`
with icon/tone/unresolved/reply/target, the needs→attention …
failed→error migration, and `desk` targets becoming `view`) is dropped: the
feed it shaped is residue to delete, not to redesign. Difficulty went from
L to M. The review above ("Confirmed unbuilt: `InboxKind`/`INBOX_KINDS` …")
is history.
