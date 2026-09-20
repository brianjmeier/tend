import { createSerialWorker } from "../runtime/serial-worker"
import { admitOperation } from "../runtime/owned-operation"
import type { DaemonScope } from "../runtime/daemon-runtime"
/**
 * The Inbox (Stage 2, h6): one feed of everything that needs you or came
 * back, across contexts and machines, derived by the daemon from what it
 * already knows and never from a verb a context calls:
 *
 *   1. a session waiting on a question (its conversation glance says so);
 *   2. mail an agent or a context sent to a session (the user's own is not
 *      news to the user);
 *   3. rows its explicit authored inbox projection commits with a draw.
 *
 * What the document keeps is small and per user: when a question was first
 * seen (the item's own age, h6), which items were read and when, and the
 * body of every read item so it can still print for seven days after its
 * source leaves. Items ride the snapshot; `inbox.list / read / readAll` are
 * the verbs. Pure over the document, apart from the host at the end.
 *
 * Two facts ride each item apart (D-06): `read`, the person's mark, and
 * `unresolved`, the source's — a question still waiting, a row its context
 * still publishes as open. Reading never resolves; a kept copy whose source
 * left is settled. The document never stores resolution: it is derived on
 * every projection, so a record written before the fact existed reads the
 * same as one written after.
 *
 * Attention is the row's declared fact (CFG-04), never its kind's: a
 * waiting conversation's by the daemon, an authored row's own `unresolved`,
 * else `needs` as the shipped default — a `pr` row that says nothing is
 * news. A read copy keeps the attention it bore, so a source that left
 * never has to be read off a workflow's word; a copy kept before the fact
 * was written gains it on the state document's migration ladder.
 */

import { expectKeys, type Refuse } from "../../../../packages/boards/src/board-geometry"
import { isInboxKind, isRecord, type InboxKind,
  isIsoStamp,
} from "../../../../packages/protocol/src/wire-vocabulary"
import type {
  ContextRecord,
  SessionRecord,
  StateDocument,
  WireSnapshot,
} from "../state/state-document"
import { emptyRecord } from "../state/state-records"
import type { StationInboxItem } from "../../../../packages/tend/src/index"
import type { StateWriter } from "../state/state-writer"
import type { SnapshotSource } from "../state/snapshot-merge"
import { report } from "../runtime/report"
import { speakably } from "../../../../packages/protocol/src/errors"

export type InboxTarget =
  | { kind: "session"; id: string }
  | { kind: "desk"; contextId: string; key: string }
  | { kind: "page"; contextId: string }

export type WireInboxItem = {
  id: string
  kind: InboxKind
  title: string
  what: string
  source: string
  contextId: string
  /** When the ITEM arrived — never the session's age. */
  at: string
  read: boolean
  /** The attention the row bears (CFG-04): what its source declared — a
   *  waiting question, an authored row's own `unresolved`, else `needs` as
   *  the shipped default. Never a kind's workflow meaning: a `pr` row is
   *  news unless it says otherwise. A kept copy wears what it bore. */
  needsYou: boolean
  /** Open until its source settles it (D-06): the attention a source still
   *  stands behind — a question still waiting, an authored row its context
   *  still publishes. Independent of `read`; a kept copy is settled. */
  unresolved: boolean
  target: InboxTarget
  /** A failed launch's Retry (ledger 190 / 101 b): the action to dispatch
   *  again, with what was asked. Only on `failed` rows born of a refused
   *  action invocation. */
  retry?: { action: string; input: unknown }
  /** An authored row's Reply (D-06): the context's user-only action the
   *  verb dispatches, with what to send. Carried as the row carries it;
   *  the renderer offers it only while the row is unresolved. */
  reply?: { action: string; input?: unknown }
}

export type WireInbox = { items: WireInboxItem[]; unread: number }

/** A read item as the document keeps it: everything but the two facts the
 *  projection derives — the mark is the record's, resolution the source's.
 *  The attention it bore rides with the body (CFG-04). */
export type KeptInboxItem = Omit<WireInboxItem, "read" | "unresolved">

/** An item a source stands behind right now, with the resolution only the
 *  source can speak. */
export type LiveInboxItem = KeptInboxItem & { unresolved: boolean }

/** The one user's inbox state (the wire has one user today). */
export type InboxRecord = {
  /** A question's first sighting, by item id — the age the row prints. */
  seen: Record<string, string>
  /** Read marks, by item id: when it was read. */
  read: Record<string, string>
  /** Read items whole, so a source that left still prints for a while. */
  kept: Record<string, KeptInboxItem>
}

/** A read item leaves seven days after its mark (h6). */
export const INBOX_READ_RETENTION_MS = 7 * 24 * 60 * 60 * 1000

export const emptyInboxRecord = (): InboxRecord => ({
  seen: emptyRecord(),
  read: emptyRecord(),
  kept: emptyRecord(),
})

/** The attention an authored row declares (CFG-04): its own `unresolved`,
 *  else the shipped default — `needs` asks for the person; every other
 *  kind, `pr` included, is news until the row says otherwise. The core
 *  never reads a workflow's meaning off a kind. */
export const declaredAttentionOf = (row: { kind: InboxKind; unresolved?: boolean }): boolean =>
  row.unresolved ?? row.kind === "needs"

/** A session speaks its literal display name; an unnamed session speaks its id. */
export const spokenNameOf = (session: {
  id: string
  displayName: string
}): string => {
  return session.displayName.length > 0 ? session.displayName : session.id
}

const WHAT_CLIP = 120

const firstLineOf = (body: string): string => {
  const line = body.split(/\r?\n/, 1)[0]?.trim() ?? ""
  return line.length > WHAT_CLIP ? `${line.slice(0, WHAT_CLIP - 1)}…` : line
}

/* ——— the sources ——— */

const isWaiting = (session: SessionRecord): boolean =>
  session.run?.kind === "conversation" &&
  (session.run.summary.pendingRequests > 0 ||
    session.run.summary.status === "waiting")

export const needsItemIdOf = (session: SessionRecord): string | null =>
  session.run?.kind === "conversation" && isWaiting(session)
    ? `needs:${session.id}:${session.run.summary.epoch}`
    : null

const needsItemOf = (
  context: ContextRecord,
  session: SessionRecord,
  seen: Record<string, string>,
): LiveInboxItem | null => {
  const id = needsItemIdOf(session)
  if (id === null || session.run?.kind !== "conversation") return null
  /* The age is the first sighting; until the host records one there is
     nothing honest to print, and the host records it on the next commit. */
  const at = seen[id]
  if (at === undefined) return null
  /* The row's 'what' is the QUESTION the child asked, in its own words
     (ledger 127) — never the hand, which narrates something else ('MCP:
     0/3 servers' is not an ask). A wordless dialog says only that it asks. */
  const question = session.run.summary.question
  const parent = context.sessions.find((candidate) =>
    candidate.id === session.parentId && candidate.id !== session.id,
  )
  return {
    id,
    kind: "needs",
    title: spokenNameOf(session),
    what:
      question === undefined || question.length === 0
        ? "asks a question"
        : `asks: ${firstLineOf(question)}`,
    source:
      parent === undefined
        ? context.title
        : `${context.title} · ${spokenNameOf(parent)} › ${spokenNameOf(session)}`,
    contextId: context.id,
    at,
    /* Waiting is attention by definition — the shipped default the daemon
       derives; the answer takes the item with it. */
    needsYou: true,
    unresolved: true,
    target: { kind: "session", id: session.id },
  }
}

/** Mail is news only when a hand addressed the PERSON (`to: user`): a note
 *  from one hand to another — a worker's report to its supervisor, the
 *  contexts' own mailing — is internal and never listed (rulings 2). */
const mailItemsOf = (
  context: ContextRecord,
  session: SessionRecord,
): LiveInboxItem[] =>
  (session.mail?.messages ?? []).flatMap((message) =>
    message.from.kind === "user" || message.to?.kind !== "user"
      ? []
      : [
          {
            id: `mail:${session.id}:${message.revision}`,
            kind: "mail" as const,
            title: spokenNameOf(session),
            what: `sent a note: ${firstLineOf(message.body)}`,
            source: context.title,
            contextId: context.id,
            at: message.createdAt,
            needsYou: false,
            unresolved: false,
            target: { kind: "session" as const, id: session.id },
          },
        ],
  )

const targetOf = (value: unknown, context: ContextRecord): InboxTarget | null => {
  if (value === undefined) return { kind: "page", contextId: context.id }
  if (!isRecord(value)) return null
  if (value.kind === "page") return { kind: "page", contextId: context.id }
  if (value.kind === "session" && typeof value.id === "string") {
    return { kind: "session", id: value.id }
  }
  if (value.kind === "desk" && typeof value.key === "string") {
    const contextId = typeof value.context === "string" ? value.context : context.id
    return { kind: "desk", contextId, key: value.key }
  }
  return null
}

/** Only explicit materialized rows are projected; the draw is never read.
 *  A row speaks its own attention when it carries `unresolved`; otherwise
 *  the shipped default stands in (`declaredAttentionOf`). While the context
 *  still publishes the row, that attention is what is unresolved. */
const publishedItemsOf = (context: ContextRecord): LiveInboxItem[] => {
  return (context.inboxItems ?? []).flatMap((row: unknown): LiveInboxItem[] => {
    if (
      !isRecord(row) ||
      typeof row.id !== "string" ||
      row.id.length === 0 ||
      !isInboxKind(row.kind) ||
      typeof row.title !== "string" ||
      typeof row.what !== "string" ||
      !isIsoStamp(row.at)
    ) {
      return []
    }
    const target = targetOf(row.target, context)
    if (target === null) return []
    const reply = replyOf(row.reply)
    const attention = declaredAttentionOf({
      kind: row.kind,
      ...(typeof row.unresolved === "boolean" ? { unresolved: row.unresolved } : {}),
    })
    return [
      {
        id: `ctx:${context.id}:${row.id}`,
        kind: row.kind,
        title: row.title,
        what: row.what,
        source: typeof row.source === "string" ? row.source : context.title,
        contextId: context.id,
        at: row.at,
        needsYou: attention,
        unresolved: attention,
        target,
        ...(reply === undefined ? {} : { reply }),
      },
    ]
  })
}

/** The reply as the decoded row carries it (`decodeContextInboxItems`
 *  refused anything else before the row was committed). */
const replyOf = (value: unknown): WireInboxItem["reply"] =>
  isRecord(value) && typeof value.action === "string"
    ? { action: value.action, ...(Object.hasOwn(value, "input") ? { input: value.input } : {}) }
    : undefined

const ACTION_VERB = /^actions\.([^.]+)\.([^.]+)$/

/** One dispatch as the invocation record and a row's reply both spell it:
 *  the verb, and the input by the same rule `sameRetry` compares by. */
const dispatchKeyOf = (verb: string, input: unknown): string =>
  `${verb} ${JSON.stringify(input)}`

/** What the feed's own Reply verbs dispatch — `actions.<context>.<action>`
 *  with the row's input (`{}` when it carries none, as the hand sends it)
 *  — off every authored row a context still publishes and every kept copy
 *  (a row answered and withdrawn still reads for seven days). */
const replyDispatchesOf = (document: StateDocument): ReadonlySet<string> => {
  const keys = new Set<string>()
  const note = (contextId: string, reply: WireInboxItem["reply"]): void => {
    if (reply === undefined) return
    keys.add(dispatchKeyOf(`actions.${contextId}.${reply.action}`, reply.input ?? {}))
  }
  for (const context of document.contexts) {
    for (const item of publishedItemsOf(context)) note(item.contextId, item.reply)
  }
  for (const kept of Object.values(document.inbox?.kept ?? {})) note(kept.contextId, kept.reply)
  return keys
}

/** The refusal's class: its first line with every number and clock face
 *  blanked, so "resting 4m, until 20:04 UTC" and "resting 11m, until 20:15
 *  UTC" are one failure told twice, and "#3445" and "#3462" of the same
 *  complaint are one row (PR-03). */
const messageClassOf = (line: string): string =>
  line.replace(/\d\d:\d\d UTC/g, "").replace(/\d+/g, "")

/** The shape `restingNote` in examples/contexts/brian/lib/github-budget.ts
 *  spells a GitHub budget rest. The daemon cannot import a context's code,
 *  so it knows the refusal by its opening words. */
const RATE_LIMIT_REFUSAL = /^GitHub rate limit hit — resting/

/** A short, stable key for a coalesced row's id (FNV-1a over the class):
 *  the id must not change as the group grows, or a read copy of the old
 *  row would print beside the new one for seven days. */
const digestOf = (text: string): string => {
  let hash = 0x811c9dc5
  for (const char of text) {
    hash ^= char.codePointAt(0)!
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash.toString(16).padStart(8, "0")
}

/** A refused action from ANY caller — the intake, ⌘K, the CLI, an agent —
 *  is a failed launch (ledger 190): the invocation record keeps the verb,
 *  the input, the instant and the hand, and the row's Retry dispatches it
 *  again. Except a row's own Reply (D-06, HR-02): the request it answered
 *  IS the row, and a refusal — stale, already answered — is a toast on the
 *  hand that sent it, never a second request wearing a Retry that would
 *  send the stale reply again.
 *
 *  One row per (context, action, class of complaint), not per press
 *  (PR-03): the same launch refused the same way three times is one row
 *  that says ×3, stands at the newest refusal and retries the newest
 *  input — the Inbox reports the failure, the hand that pressed already got
 *  each toast. A GitHub budget rest carries no Retry at all: the retry
 *  would meet the same rest, and the board's own status line already
 *  counts it down. */
const failedLaunchItemsOf = (document: StateDocument): LiveInboxItem[] => {
  const replies = replyDispatchesOf(document)
  const groups = new Map<string, { item: LiveInboxItem; count: number }>()
  for (const answer of Object.values(document.invocations)) {
    if (answer.outcome !== "error" || answer.failed === undefined) continue
    if (replies.has(dispatchKeyOf(answer.failed.verb, answer.failed.input))) continue
    const match = ACTION_VERB.exec(answer.failed.verb)
    if (match === null) continue
    const context = document.contexts.find((candidate) => candidate.id === match[1])
    if (context === undefined) continue
    const action = match[2]!
    const message = firstLineOf(answer.message)
    const key = `${context.id}:${action}:${digestOf(messageClassOf(message))}`
    const held = groups.get(key)
    if (held !== undefined && Date.parse(held.item.at) >= Date.parse(answer.failed.at)) {
      held.count += 1
      continue
    }
    const title = context.actions?.find((entry) => entry.name === action)?.title ?? action
    groups.set(key, {
      count: (held?.count ?? 0) + 1,
      item: {
        id: `failed:${key}`,
        kind: "failed" as const,
        title,
        what: `launch failed: ${message}`,
        source: context.title,
        contextId: context.id,
        at: answer.failed.at,
        needsYou: false,
        unresolved: false,
        target: { kind: "page" as const, contextId: context.id },
        ...(RATE_LIMIT_REFUSAL.test(message) ? {} : { retry: { action, input: answer.failed.input } }),
      },
    })
  }
  /* The newest refusal's row, wearing the count once it is a repeat. */
  return [...groups.values()].map(({ item, count }) => (count > 1 ? { ...item, what: `${item.what} · ×${count}` } : item))
}

/** Every item a source stands behind right now. */
export const liveInboxItemsOf = (document: StateDocument): LiveInboxItem[] => {
  const seen = document.inbox?.seen ?? emptyRecord<string>()
  return [
    ...document.contexts.flatMap((context) => [
      ...context.sessions.flatMap((session) => {
        const needs = needsItemOf(context, session, seen)
        return [...(needs === null ? [] : [needs]), ...mailItemsOf(context, session)]
      }),
      ...publishedItemsOf(context),
    ]),
    ...failedLaunchItemsOf(document),
  ]
}

/* ——— the projection ——— */

const byNewest = (left: WireInboxItem, right: WireInboxItem): number => {
  const delta = Date.parse(right.at) - Date.parse(left.at)
  if (Number.isNaN(delta) || delta === 0) return left.id < right.id ? -1 : left.id > right.id ? 1 : 0
  return delta
}

const toInbox = (items: WireInboxItem[]): WireInbox => {
  const sorted = [...items].sort(byNewest)
  return {
    items: sorted,
    unread: sorted.filter((item) => !item.read).length,
  }
}

/** The feed as the snapshot carries it: live items, plus the read ones
 *  whose source has left (kept until the host prunes them — settled as far
 *  as THIS document can tell, since nothing local stands behind them; a
 *  remote that still publishes one open reopens it in `mergeInbox`), each
 *  with its read mark applied. */
export const projectInbox = (document: StateDocument): WireInbox => {
  const record = document.inbox ?? emptyInboxRecord()
  const byId = new Map<string, LiveInboxItem>()
  for (const item of liveInboxItemsOf(document)) byId.set(item.id, item)
  for (const [id, kept] of Object.entries(record.kept)) {
    if (!byId.has(id)) byId.set(id, { ...kept, unresolved: false })
  }
  return toInbox(
    [...byId.values()].map((item) => ({
      ...cloneKept(item),
      read: Object.hasOwn(record.read, item.id),
    })),
  )
}

/* ——— the writes ——— */

const sameStrings = (
  left: Record<string, string>,
  right: Record<string, string>,
): boolean => {
  const leftKeys = Object.keys(left)
  return (
    leftKeys.length === Object.keys(right).length &&
    leftKeys.every((key) => right[key] === left[key])
  )
}

/**
 * What the host commits after every document: a first sighting for every
 * question now waiting, no sighting for one that stopped, and the read marks
 * and kept bodies of items whose source left dropped once they are older
 * than the retention. `undefined` when the record already says all that.
 */
export const reconcileInbox = (
  document: StateDocument,
  now: number,
): StateDocument | undefined => {
  const record = document.inbox ?? emptyInboxRecord()
  const stamp = new Date(now).toISOString()
  const waiting = new Set(
    document.contexts.flatMap((context) =>
      context.sessions.flatMap((session) => {
        const id = needsItemIdOf(session)
        return id === null ? [] : [id]
      }),
    ),
  )
  const seen = emptyRecord<string>()
  for (const id of waiting) seen[id] = record.seen[id] ?? stamp
  const live = new Map(liveInboxItemsOf(document).map((item) => [item.id, item]))
  const read = emptyRecord<string>()
  const kept = emptyRecord<KeptInboxItem>()
  for (const [id, readAt] of Object.entries(record.read)) {
    /* A question's id is its session + epoch: once the ask is answered the
       mark goes with it, or the next question in the same epoch would be
       born read and never reach Needs you. */
    if (id.startsWith("needs:") && !waiting.has(id)) continue
    /* A failed launch's row is one per class of complaint (PR-03), so a
       launch refused again after the row was read moves the row, not a new
       one: the mark goes, and the row is news again. */
    const failedAgain = live.get(id)
    if (failedAgain?.kind === "failed" && Date.parse(failedAgain.at) > Date.parse(readAt)) continue
    const standing = live.has(id) || waiting.has(id)
    const body = record.kept[id]
    const fresh = now - Date.parse(readAt) < INBOX_READ_RETENTION_MS
    /* A mark with a source keeps; one without needs a kept body and a
       fresh mark to go on printing. */
    if (!standing && (body === undefined || !fresh)) continue
    read[id] = readAt
    if (body !== undefined) kept[id] = body
  }
  if (
    sameStrings(seen, record.seen) &&
    sameStrings(read, record.read) &&
    Object.keys(kept).length === Object.keys(record.kept).length
  ) {
    return undefined
  }
  return { ...document, inbox: { seen, read, kept } }
}

/** Mark items read, keeping each one's body; `undefined` when every one
 *  already was. */
export const markInboxRead = (
  document: StateDocument,
  items: readonly WireInboxItem[],
  now: number,
): StateDocument | undefined => {
  const record = document.inbox ?? emptyInboxRecord()
  const unread = items.filter((item) => !Object.hasOwn(record.read, item.id))
  if (unread.length === 0) return undefined
  const stamp = new Date(now).toISOString()
  const read = { ...record.read }
  const kept = { ...record.kept }
  for (const item of unread) {
    /* The body keeps the attention it bore; the mark and the resolution
       are derived again on every projection. */
    const { read: _read, unresolved: _unresolved, ...body } = item
    read[item.id] = stamp
    kept[item.id] = cloneKept(body)
  }
  return { ...document, inbox: { seen: { ...record.seen }, read, kept } }
}

/* ——— the merge ——— */

/** The reading daemon's feed: its own items as projected, then every
 *  remote daemon's, wearing THIS daemon's read marks — the marks are the
 *  reader's, wherever the item is held. An id the local feed already
 *  carries (a kept copy of a remote item) keeps its body and its mark, but
 *  resolution is every source's to speak (D-06): the local projection
 *  settles a kept copy only because nothing LOCAL stands behind it, so a
 *  remote that still publishes the id open keeps the row open. */
export const mergeInbox = (
  local: WireInbox | undefined,
  remotes: readonly (WireInbox | undefined)[],
  readMarks: ReadonlySet<string>,
): WireInbox => {
  const byId = new Map<string, WireInboxItem>()
  for (const item of local?.items ?? []) byId.set(item.id, item)
  for (const remote of remotes) {
    for (const item of remote?.items ?? []) {
      const held = byId.get(item.id)
      if (held === undefined) byId.set(item.id, { ...item, read: readMarks.has(item.id) })
      else if (item.unresolved && !held.unresolved) byId.set(item.id, { ...held, unresolved: true })
    }
  }
  return toInbox([...byId.values()])
}

const sameTarget = (left: InboxTarget, right: InboxTarget): boolean =>
  left.kind === right.kind &&
  (left.kind === "session" ? left.id === (right as { id: string }).id : left.contextId === (right as { contextId: string }).contextId) &&
  (left.kind !== "desk" || left.key === (right as { key: string }).key)

const sameRetry = (
  left: WireInboxItem["retry"] | WireInboxItem["reply"],
  right: WireInboxItem["retry"] | WireInboxItem["reply"],
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.action === right.action &&
    JSON.stringify(left.input) === JSON.stringify(right.input))

const sameItem = (left: WireInboxItem, right: WireInboxItem): boolean =>
  left.id === right.id &&
  sameRetry(left.retry, right.retry) &&
  sameRetry(left.reply, right.reply) &&
  left.kind === right.kind &&
  left.title === right.title &&
  left.what === right.what &&
  left.source === right.source &&
  left.contextId === right.contextId &&
  left.at === right.at &&
  left.read === right.read &&
  left.needsYou === right.needsYou &&
  left.unresolved === right.unresolved &&
  sameTarget(left.target, right.target)

export const sameInbox = (
  left: WireInbox | undefined,
  right: WireInbox | undefined,
): boolean =>
  left === right ||
  (left !== undefined &&
    right !== undefined &&
    left.unread === right.unread &&
    left.items.length === right.items.length &&
    left.items.every((item, index) => sameItem(item, right.items[index]!)))

const cloneKept = <Item extends KeptInboxItem>(item: Item): Item => ({
  ...item,
  target: { ...item.target },
  ...(item.retry === undefined
    ? {}
    : { retry: { action: item.retry.action, input: structuredClone(item.retry.input) } }),
  ...(item.reply === undefined
    ? {}
    : {
        reply: {
          action: item.reply.action,
          ...(Object.hasOwn(item.reply, "input") ? { input: structuredClone(item.reply.input) } : {}),
        },
      }),
})

export const cloneInbox = (inbox: WireInbox): WireInbox => ({
  items: inbox.items.map(cloneKept),
  unread: inbox.unread,
})

/* ——— the decoders ——— */

export const INBOX_ITEM_KEYS = Object.freeze([
  "id",
  "kind",
  "title",
  "what",
  "source",
  "contextId",
  "at",
  "read",
  "needsYou",
  "target",
] as const)

/** `retry` rides only a failed launch born of a refused action; `reply`
 *  only an authored row that carries one. */
export const INBOX_ITEM_OPTIONAL_KEYS = Object.freeze(["retry", "reply"] as const)

/** `unresolved` is always sent, and tolerated absent from a daemon that
 *  predates it (D-06): for such an item attention was resolution. */
export const INBOX_ITEM_LEGACY_ABSENT_KEYS = Object.freeze(["unresolved"] as const)

const expectExact = (
  value: unknown,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
  optional: readonly string[] = [],
): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  expectKeys(value, keys, optional, where, refuse)
  return value
}

const decodeRetry = (
  value: unknown,
  where: string,
  refuse: Refuse,
): NonNullable<WireInboxItem["retry"]> => {
  const record = expectExact(value, ["action", "input"], where, refuse)
  return { action: expectString(record.action, `${where}.action`, refuse), input: record.input }
}

const expectString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

/** `{ action, input? }` — the input is the action's, opaque here. */
const decodeReply = (
  value: unknown,
  where: string,
  refuse: Refuse,
): NonNullable<WireInboxItem["reply"]> => {
  const record = expectExact(value, ["action"], where, refuse, ["input"])
  return {
    action: expectString(record.action, `${where}.action`, refuse),
    ...(Object.hasOwn(record, "input") ? { input: record.input } : {}),
  }
}

/** The author's explicit boundary is strict; malformed output rejects its
 * draw before either the paint or notifications can be published. */
export const decodeContextInboxItems = (
  value: unknown,
  where: string,
  refuse: Refuse,
): StationInboxItem[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  const ids = new Set<string>()
  return value.map((item: unknown, index: number): StationInboxItem => {
    const at = `${where}[${index}]`
    const row = expectExact(item, ["id", "kind", "title", "what", "at"], at, refuse, ["source", "target", "unresolved", "reply"])
    const id = expectString(row.id, `${at}.id`, refuse)
    if (id.length === 0 || ids.has(id)) refuse(`${at}.id must be nonempty and unique`)
    ids.add(id)
    if (!isInboxKind(row.kind)) refuse(`${at}.kind must be an inbox kind`)
    if (!isIsoStamp(row.at)) refuse(`${at}.at must be a date`)
    if (row.unresolved !== undefined && typeof row.unresolved !== "boolean") {
      refuse(`${at}.unresolved must be a boolean`)
    }
    let target: StationInboxItem["target"]
    if (row.target !== undefined) {
      if (!isRecord(row.target)) refuse(`${at}.target must be an object`)
      if (row.target.kind === "page") {
        expectExact(row.target, ["kind"], `${at}.target`, refuse)
        target = { kind: "page" }
      } else if (row.target.kind === "session") {
        expectExact(row.target, ["kind", "id"], `${at}.target`, refuse)
        target = { kind: "session", id: expectString(row.target.id, `${at}.target.id`, refuse) }
      } else if (row.target.kind === "desk") {
        expectExact(row.target, ["kind", "key"], `${at}.target`, refuse, ["context"])
        target = {
          kind: "desk",
          key: expectString(row.target.key, `${at}.target.key`, refuse),
          ...(row.target.context === undefined ? {} : { context: expectString(row.target.context, `${at}.target.context`, refuse) }),
        }
      } else refuse(`${at}.target.kind must be session, page, or desk`)
    }
    return {
      id,
      kind: row.kind,
      title: expectString(row.title, `${at}.title`, refuse),
      what: expectString(row.what, `${at}.what`, refuse),
      at: row.at,
      ...(row.source === undefined ? {} : { source: expectString(row.source, `${at}.source`, refuse) }),
      ...(row.unresolved === undefined ? {} : { unresolved: row.unresolved }),
      ...(row.reply === undefined ? {} : { reply: decodeReply(row.reply, `${at}.reply`, refuse) }),
      ...(target === undefined ? {} : { target }),
    }
  })
}

const decodeTarget = (value: unknown, where: string, refuse: Refuse): InboxTarget => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  if (value.kind === "session") {
    expectExact(value, ["kind", "id"], where, refuse)
    return { kind: "session", id: expectString(value.id, `${where}.id`, refuse) }
  }
  if (value.kind === "desk") {
    expectExact(value, ["kind", "contextId", "key"], where, refuse)
    return {
      kind: "desk",
      contextId: expectString(value.contextId, `${where}.contextId`, refuse),
      key: expectString(value.key, `${where}.key`, refuse),
    }
  }
  if (value.kind === "page") {
    expectExact(value, ["kind", "contextId"], where, refuse)
    return { kind: "page", contextId: expectString(value.contextId, `${where}.contextId`, refuse) }
  }
  refuse(`${where}.kind must be "session", "desk", or "page"`)
}

/** A kept body, or a wire item less its derived facts. `needsYou` is the
 *  attention the copy bore (CFG-04) and is required: a copy the document
 *  kept before attention was written gains it on the state document's
 *  migration ladder (version 0 → 1), not here. */
const decodeKept = (value: unknown, where: string, refuse: Refuse): KeptInboxItem => {
  const record = expectExact(
    value,
    INBOX_ITEM_KEYS.filter((key) => key !== "read"),
    where,
    refuse,
    INBOX_ITEM_OPTIONAL_KEYS,
  )
  const kind = expectString(record.kind, `${where}.kind`, refuse)
  if (!isInboxKind(kind)) refuse(`${where}.kind "${kind}" is not an inbox kind`)
  const at = expectString(record.at, `${where}.at`, refuse)
  if (!isIsoStamp(at)) refuse(`${where}.at must be a date`)
  const needsYou = record.needsYou
  if (typeof needsYou !== "boolean") refuse(`${where}.needsYou must be a boolean`)
  return {
    id: expectString(record.id, `${where}.id`, refuse),
    kind,
    title: expectString(record.title, `${where}.title`, refuse),
    what: expectString(record.what, `${where}.what`, refuse),
    source: expectString(record.source, `${where}.source`, refuse),
    contextId: expectString(record.contextId, `${where}.contextId`, refuse),
    at,
    needsYou,
    target: decodeTarget(record.target, `${where}.target`, refuse),
    ...(Object.hasOwn(record, "retry")
      ? { retry: decodeRetry(record.retry, `${where}.retry`, refuse) }
      : {}),
    ...(Object.hasOwn(record, "reply")
      ? { reply: decodeReply(record.reply, `${where}.reply`, refuse) }
      : {}),
  }
}

/** One wire item, exactly — the shape the renderer and the reading daemon
 *  both refuse anything else of. */
export const decodeWireInboxItem = (
  value: unknown,
  where: string,
  refuse: Refuse,
): WireInboxItem => {
  const record = expectExact(value, INBOX_ITEM_KEYS, where, refuse, [
    ...INBOX_ITEM_OPTIONAL_KEYS,
    ...INBOX_ITEM_LEGACY_ABSENT_KEYS,
  ])
  const { read, unresolved, ...rest } = record
  if (typeof read !== "boolean") refuse(`${where}.read must be a boolean`)
  if (unresolved !== undefined && typeof unresolved !== "boolean") {
    refuse(`${where}.unresolved must be a boolean`)
  }
  const kept = decodeKept(rest, where, refuse)
  return { ...kept, read, unresolved: unresolved ?? kept.needsYou }
}

export const decodeWireInbox = (
  value: unknown,
  where: string,
  refuse: Refuse,
): WireInbox => {
  const record = expectExact(value, ["items", "unread"], where, refuse)
  if (!Array.isArray(record.items)) refuse(`${where}.items must be an array`)
  if (
    typeof record.unread !== "number" ||
    !Number.isSafeInteger(record.unread) ||
    record.unread < 0
  ) {
    refuse(`${where}.unread must be a non-negative integer`)
  }
  return {
    items: record.items.map((item: unknown, index: number) =>
      decodeWireInboxItem(item, `${where}.items[${index}]`, refuse),
    ),
    unread: record.unread,
  }
}

const decodeStamps = (
  value: unknown,
  where: string,
  refuse: Refuse,
): Record<string, string> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  const stamps = emptyRecord<string>()
  for (const [id, stamp] of Object.entries(value)) {
    const at = expectString(stamp, `${where}["${id}"]`, refuse)
    if (!isIsoStamp(at)) refuse(`${where}["${id}"] must be a date`)
    stamps[id] = at
  }
  return stamps
}

/** The document's record, hostile like every other. */
export const decodeInboxRecord = (
  value: unknown,
  where: string,
  refuse: Refuse,
): InboxRecord => {
  const record = expectExact(value, ["seen", "read", "kept"], where, refuse)
  if (!isRecord(record.kept)) refuse(`${where}.kept must be an object`)
  const kept = emptyRecord<KeptInboxItem>()
  for (const [id, item] of Object.entries(record.kept)) {
    kept[id] = decodeKept(item, `${where}.kept["${id}"]`, refuse)
  }
  return {
    seen: decodeStamps(record.seen, `${where}.seen`, refuse),
    read: decodeStamps(record.read, `${where}.read`, refuse),
    kept,
  }
}

/* ——— the host ——— */

export type InboxHost = {
  /** `inbox.list`: the feed as the reading daemon shows it. */
  list(): WireInbox
  /** `inbox.read`: one item, idempotent; an id the feed does not carry
   *  refuses speakably. */
  read(id: string): Promise<void>
  /** `inbox.readAll`: every unread item; answers how many it marked. */
  readAll(): Promise<{ read: number }>
  stop(): Promise<void>
}

/**
 * Keeps the record honest behind every commit (first sightings, prunes) and
 * answers the three verbs off the snapshot this daemon shows — the merged
 * one on the desktop, so a remote item is read here, where the reader is.
 */
export const createInboxHost = (options: {
  scope: DaemonScope
  readonly writer: StateWriter
  readonly snapshots: SnapshotSource
  readonly now?: () => number
}): InboxHost => {
  const now = options.now ?? Date.now
  let stopped = false
  const reconciliations = createSerialWorker({
    parent: options.scope,
    closedMessage: "The publication owner is closed.",
    closeAdmission: () => {
      stopped = true
      unsubscribe()
    },
  })
  const scope = reconciliations.scope
  const admit = <T>(operation: () => Promise<T>): Promise<T> =>
    stopped
      ? Promise.reject(new Error("The publication owner is closed."))
      : admitOperation(scope, operation, "The publication owner is closed.")

  const reconcile = (): void => {
    if (stopped) return
    // Earlier-phase publishers still reach this subscription during root
    // shutdown. Its established owner joins them until the inbox phase closes.
    const reconciliation = options.writer
      .writeIfChanged((document) => reconcileInbox(document, now()))
      .then(() => {}, (error: unknown) => {
        report("[tend] the inbox could not record its sightings:", error)
      })
    reconciliations.enqueue(() => reconciliation)
  }
  const unsubscribe = options.writer.subscribe(() => reconcile())
  reconcile()
  const items = (): readonly WireInboxItem[] =>
    options.snapshots.current().inbox?.items ?? []
  return {
    list: () => options.snapshots.current().inbox ?? { items: [], unread: 0 },
    read: (id) => admit(async () => {
      const item = items().find((candidate) => candidate.id === id)
      if (item === undefined) speakably(`The inbox has no item "${id}".`)
      await options.writer.writeIfChanged((document) =>
        markInboxRead(document, [item], now()),
      )
    }),
    readAll: () => admit(async () => {
      const unread = items().filter((item) => !item.read)
      await options.writer.writeIfChanged((document) =>
        markInboxRead(document, unread, now()),
      )
      return { read: unread.length }
    }),
    stop: () => scope.close(),
  }
}

/* The type the merger's `current` carries; re-exported so callers need not
   reach into state-document for it. */
export type { WireSnapshot }
