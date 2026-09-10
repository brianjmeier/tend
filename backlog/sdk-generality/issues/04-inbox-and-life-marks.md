# SDK-04 — Inbox rows and life marks carry icon and tone, not workflow words

ID: SDK-04
Status: ready-for-agent
Type: task
Created: 2026-09-09
Spec: [SDK generality](../spec.md)

## Problem

`ContextInboxItem.kind` is the closed list needs/pr/returned/mail/failed
(`packages/protocol/src/wire-vocabulary.ts:285-291`). Nothing in core emits
`pr`; only `examples/contexts/brian/contexts/prs/view-model.ts` does, and
`brian/lib/worker-inbox.ts` has to force its outcomes into `returned` and
`failed`. `LifeState` (`packages/protocol/src/presentation.ts:3-13`) is
working/settled/queued/needs/returned/resting/gone/broken/lost: the workers
workflow's stage words, offered to every author as Tend's vocabulary. The
inbox target has a kind called `desk`, which is the prs page's concept.
Kit copy says "Start worker" and "background workers".

## Outcome

An inbox row says what it looks like and whether it still needs the person;
a navigation or related-session row says what colour and what word. The
words are the author's. Tend keeps only the facts it owns: `unresolved`,
`alive`, `resting`, `gone`.

## Interface (product requirement)

```ts
// packages/tend/src/index.ts

export type InboxTone = "attention" | "done" | "error" | "info"

export type ContextInboxItem = {
  id: string
  title: string
  what: string
  at: string
  source?: string
  /** How the row looks. Absent icon = the tone's default glyph. */
  icon?: IconName
  tone?: InboxTone
  /** Whether the row still calls for the person. Absent = false. */
  unresolved?: boolean
  reply?: { action: string; input?: unknown }
  target?:
    | { kind: "session"; id: string }
    | { kind: "page" }
    | { kind: "view"; key: string }
}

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

Mail rows: the daemon-generated mail row (`to: {kind:"user"}`) uses
`tone: "info"` with the mail icon; needs rows use `tone: "attention"`. The
`unread` dot stays a renderer fact. `RelatedSession.parent` and `.model`
go: the tree is `parentId` on the session; a model is a chip (SDK-02).

## Acceptance criteria

- [ ] Types above in SDK, protocol and the wire; `INBOX_KINDS` and
  `LifeState` deleted; the state-document decoder migrates persisted rows
  (needs→attention, pr→info + git icon, returned→done, mail→info, failed→error)
  without losing ids, order or read state (CFG-04's migration path).
- [ ] Kit rows, panes and the inbox render from icon, tone and mark; kit copy
  that says "worker" takes its label from `ActionSection.title` or a
  presentation field.
- [ ] `desk` targets and tabs become `view`; the renderer's tab refs migrate.
- [ ] Shipped examples updated; Brian's contexts get a one-line mapping each
  in userland.
- [ ] `docs/rebuild-plan.md` glossary: "inbox row", "mark", "view" defined;
  "desk" reserved for the Worker desk feature (DK-*) only.

## Open questions / prerequisites

CFG-04 is partly shipped on the same rows (attention as the row's declared
fact); land this as CFG-04's second half rather than a parallel change.

## Comments

2026-09-09 — Opened from the SDK generality audit.
