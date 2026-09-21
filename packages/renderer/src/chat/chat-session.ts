/**
 * The chat controller: no React. It reduces one conversation stream into a
 * render model, on the daemon's own discipline — **snapshots are
 * authoritative, progress events are transient paint**.
 *
 * Confirmed entries come only from snapshots (and message_end folds, which
 * the next snapshot replaces whole). The live tail is the one mutable
 * thing, rebuilt delta by delta and discarded when its message completes.
 *
 * Three hardenings over the M0 prototype this was promoted from:
 *   - **Identity-stable confirmed entries.** A snapshot re-reduces the whole
 *     message list, but an entry whose source message did not change keeps
 *     its previous object identity, so a memoized row never re-renders for
 *     a snapshot that did not touch it.
 *   - **Epoch changes reset.** A revive re-greets with a new epoch; caches
 *     from the previous child are dropped whole.
 *   - **Gap reconcile.** A progress revision beyond the last seen +1 means
 *     lines were lost (a reconnect raced a coalesce): the controller pulls
 *     `sessions.transcript` once and applies it as the snapshot it is.
 */

import type {
  TendUploadedFile,
  TendChatConfigure,
  TendChatPort,
} from "../../../protocol/src/client"
import type { ConversationStatus } from "../../../protocol/src/wire-vocabulary"
import { deliveredMail } from "../../../protocol/src/conversation-pages"
import { CONVERSATION_PAINT_BYTES, CONVERSATION_PAINT_MAX_PART_INDEX, CONVERSATION_PAINT_MAX_TOOLS, ConversationReadFailure, CONVERSATION_CONTENT_SEGMENT_BYTES, CONVERSATION_MAX_PARALLEL_READS, CONVERSATION_RENDERER_DETAIL_BYTES, CONVERSATION_RENDERER_HISTORY_BYTES, sameConversationTimeline, type ConversationTimeline, type ConversationRead, type ConversationContentRef, type ConversationContentAnswer, type ConversationWidget } from "../../../protocol/src/conversation-pages"
import { createConversationHistory, type HistoryNavigation, type HistoryRow } from "./conversation-history"
import { compactionStatus } from "../../../protocol/src/compaction-status"
import { createChatDraft } from "./chat-draft"
import { OutgoingMessages, witnessOf, type Delivery, type OutgoingMessage, type Witness } from "./outgoing-messages"
import type {
  AssistantBlock,
  ConversationSnapshot,
  Json,
  PendingRequest,
  PiMessage,
} from "./chat-protocol"
import { ladderDelay } from "../../../protocol/src/backoff"
import { outputRateOf, providerReplyOf } from "../../../protocol/src/provider-output-rate"

/* ————— the render model ————— */

export type ToolCallView = {
  toolCallId: string
  toolName: string
  args: Json
  /* running while result is absent; partial output replaces (never appends) */
  partial: string | null
  resultText: string | null
  /* the tool's structured details — pi's edit tool puts its display diff here */
  details: Json | null
  isError: boolean
  done: boolean
  /** A result too large for its page reads head-first: what it left behind,
   *  and the reference the row expands it by. */
  omitted: { bytes: number; lines: number } | null
  content: ConversationContentRef | null
  /** Raw bounded facts for authored bodies. Optional means the older source
   *  did not observe the fact; an observed literal null remains null. */
  hasCall?: boolean
  callCompleteness?: "complete" | "preview"
  callContent?: ConversationContentRef | null
  resultContent?: unknown
  resultDetails?: unknown
  resultIsError?: boolean | null
  resultCompleteness?: "complete" | "preview"
}

export type ChatEntry =
  | {
      kind: "user"
      key: string
      text: string
      imageCount: number
      attachmentNames?: readonly string[]
      local: boolean
      entryId: string | null
      delivery?: Delivery
      deliveryError?: string
      /** Set when the page carried this turn head-first: Tend's own count of
       *  what waits behind it, never part of the author's words, and the
       *  daemon's witness for the whole payload it was cut from. */
      omitted?: { bytes: number; lines: number } | null
      fingerprint?: string
      submittedFingerprint?: string
    }
  | {
      kind: "assistant"
      key: string
      textParts: string[]
      thinkingParts: string[]
      tools: ToolCallView[]
      stopReason: string | null
      errorMessage: string | null
      model: string | null
      omitted?: { bytes: number; lines: number } | null
    }
  /** Mail the daemon delivered into this lane. It rides pi's transcript as
   *  a user message because words are how an agent hears anything — but it
   *  is not the person speaking, and it never prints as their turn. */
  | { kind: "mail"; key: string; text: string; entryId: string | null; omitted?: { bytes: number; lines: number } | null }
  | { kind: "bash"; key: string; command: string; output: string; exitCode: number | null }
  | { kind: "compaction"; key: string; summary: string }
  | { kind: "receipt"; key: string; label: string; body: string; omitted?: { bytes: number; lines: number } | null }
  | { kind: "tool-result"; key: string; entryId: string | null; tool: ToolCallView }

export type LiveTail = {
  textParts: string[]
  thinkingParts: string[]
  tools: ToolCallView[]
  thinkingOpen: boolean
}

export type ChatStats = {
  contextTokens: number | null
  contextWindow: number | null
  contextPercent: number | null
  cost: number | null
  cacheHitPercent: number | null
}

export type ChatStatus = Exclude<ConversationStatus, "waiting"> | "starting"

/** A message the agent has NOT read yet: waiting locally for compaction, or
 *  in pi's steer queue (after the current tool call) / follow-up queue (once
 *  the turn settles). It leaves this list when pi folds it into the
 *  transcript as a user message. */
export type QueuedMessage = {
  key: string
  text: string
  mode: "steer" | "followUp"
  delivery?: Delivery
  deliveryError?: string
}

export type ChatModel = {
  history?: HistoryNavigation & { loading: boolean; bytes: number; timeline?: ConversationTimeline }
  contentRefs?: Record<string, ConversationContentRef>
  details?: Array<{ field: string; content: ConversationContentRef }>
  controlsDeferred?: boolean
  interrupted?: boolean
  connection: "connecting" | "live" | "lost" | "over"
  status: ChatStatus
  /** A snapshot has landed for this epoch: `status` is the daemon's fact,
   *  not the client's opening 'starting' (ledger 278). */
  synced: boolean
  epoch: number | null
  /** The visible draft; local edits stay protected until their saved echo. */
  draft: string
  draftVersion: number
  modelName: string | null
  /** Pi's model fields exactly as the snapshot supplied them. Missing wire
   *  fields stay null; display formatting must never manufacture identity. */
  modelIdentity?: {
    readonly provider: string | null
    readonly id: string | null
    readonly name: string | null
  } | null
  thinkingLevel: string | null
  stats: ChatStats | null
  /** Output tokens per second of the last finished reply long enough to
   *  rate, clocked by the agent program at the provider's edge. */
  outputRate: number | null
  entries: ChatEntry[]
  /** User messages pi can branch before, in transcript order. */
  forkMessages: { entryId: string; text: string }[]
  live: LiveTail | null
  /** Submitted but unread — the snapshot's queue, copies still in flight,
   *  and compaction-held follow-ups; steers before follow-ups. */
  queued: QueuedMessage[]
  pendingRequests: PendingRequest[]
  statusLines: string[]
  widgets?: readonly ConversationWidget[]
  exit: { code: number | null; stderrTail: string } | null
  notices: { key: string; tone: string; message: string }[]
}

/* ————— reduction helpers ————— */

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        const b = (typeof block === "object" && block !== null ? block : {}) as Json
        if (b.type === "text" && typeof b.text === "string") return b.text
        return ""
      })
      .join("")
  }
  return ""
}

const imageCountOf = (content: unknown): number =>
  Array.isArray(content)
    ? content.filter((block) => typeof block === "object" && block !== null && (block as Json).type === "image").length
    : 0

let keyCounter = 0
const nextKey = (prefix: string): string => `${prefix}-${(keyCounter += 1)}`

const omittedOf = (message: PiMessage): { bytes: number; lines: number } | null => {
  const held = message.omitted
  if (message.deferred !== true) return null
  return { bytes: typeof held?.bytes === "number" ? held.bytes : 0, lines: typeof held?.lines === "number" ? held.lines : 0 }
}

const legacyDetailsOf = (details: unknown): Json | null =>
  (details as Json | undefined) ?? null

const completenessOf = (
  message: PiMessage,
  content: ConversationContentRef | null = null,
): "complete" | "preview" =>
  message.deferred === true || omittedOf(message) !== null || content !== null
    ? "preview"
    : "complete"

const resultToolOf = (
  message: PiMessage,
  content: ConversationContentRef | null,
): ToolCallView => ({
  toolCallId: typeof message.toolCallId === "string" ? message.toolCallId : "",
  toolName: typeof message.toolName === "string" ? message.toolName : "",
  args: {},
  partial: null,
  resultText: textOf(message.content),
  details: legacyDetailsOf(message.details),
  isError: message.isError === true,
  done: true,
  omitted: omittedOf(message),
  content,
  hasCall: false,
  resultContent: message.content,
  resultDetails: message.details,
  resultIsError: typeof message.isError === "boolean" ? message.isError : null,
  resultCompleteness: completenessOf(message, content),
})

const applyResult = (
  owner: ToolCallView,
  message: PiMessage,
  content: ConversationContentRef | null,
): void => {
  owner.resultText = textOf(message.content)
  owner.details = legacyDetailsOf(message.details)
  owner.isError = message.isError === true
  owner.done = true
  owner.omitted = omittedOf(message)
  owner.content = content
  owner.resultContent = message.content
  owner.resultDetails = message.details
  owner.resultIsError = typeof message.isError === "boolean" ? message.isError : null
  owner.resultCompleteness = completenessOf(message, content)
}

/** Preserve the difference between an unobserved result and an observed
 * result whose raw field is literally undefined. Public projection uses own
 * properties as the result-presence witness. */
const adoptOptionalResultFacts = (target: ToolCallView, source: ToolCallView): void => {
  if (Object.hasOwn(source, "resultContent")) target.resultContent = source.resultContent
  else delete target.resultContent
  if (Object.hasOwn(source, "resultDetails")) target.resultDetails = source.resultDetails
  else delete target.resultDetails
  if (Object.hasOwn(source, "resultIsError")) target.resultIsError = source.resultIsError
  else delete target.resultIsError
  if (Object.hasOwn(source, "resultCompleteness")) target.resultCompleteness = source.resultCompleteness
  else delete target.resultCompleteness
}

const entryFromMessage = (
  message: PiMessage,
  key: string,
  entryId: string | null = null,
): ChatEntry | null => {
  if (message.deferred && message.role !== "user" && message.role !== "assistant") {
    return { kind: "receipt", key, label: `Deferred ${message.role ?? "entry"}`, body: textOf(message.content), omitted: omittedOf(message) }
  }
  switch (message.role) {
    case "user": {
      const text = textOf(message.content)
      const mail = deliveredMail(text)
      if (mail !== undefined) {
        return { kind: "mail", key, text: mail, entryId, omitted: omittedOf(message) }
      }
      return {
        kind: "user",
        key,
        text,
        imageCount: imageCountOf(message.content),
        local: false,
        entryId,
        omitted: omittedOf(message),
        ...(typeof message.fingerprint === "string" ? { fingerprint: message.fingerprint } : {}),
        ...(typeof message.submittedFingerprint === "string" ? { submittedFingerprint: message.submittedFingerprint } : {}),
      }
    }
    case "assistant": {
      const blocks = Array.isArray(message.content)
        ? (message.content.filter(block => typeof block === "object" && block !== null) as AssistantBlock[])
        : []
      return {
        kind: "assistant",
        key,
        textParts: blocks.filter((b) => b.type === "text").map((b) => b.text),
        thinkingParts: blocks
          .filter((b) => b.type === "thinking")
          .map((b) => b.thinking),
        tools: blocks
          .filter((b): b is Extract<AssistantBlock, { type: "toolCall" }> => b.type === "toolCall")
          .map((b) => ({
            toolCallId: b.id,
            toolName: b.name,
            args: b.arguments ?? {},
            partial: null,
            resultText: null,
            details: null,
            isError: false,
            done: true,
            omitted: null,
            content: null,
            hasCall: true,
            callCompleteness: completenessOf(message),
          })),
        stopReason: message.stopReason ?? null,
        errorMessage: typeof message.errorMessage === "string" ? message.errorMessage : null,
        model: typeof message.model === "string" ? message.model : null,
        omitted: omittedOf(message),
      }
    }
    case "toolResult":
      /* folded into the owning assistant entry by reduceMessages */
      return null
    case "bashExecution":
      return {
        kind: "bash",
        key,
        command: message.command ?? "",
        output: message.output ?? "",
        exitCode: message.exitCode ?? null,
      }
    case "compactionSummary":
      return typeof message.summary === "string" && message.summary !== ""
        ? { kind: "compaction", key, summary: message.summary }
        : null
    default: {
      const body = textOf(message.content) || JSON.stringify(message)
      if (message.display === false) return null
      return {
        kind: "receipt",
        key,
        label: message.customType ?? message.role ?? "Unknown entry",
        body,
      }
    }
  }
}

const reduceMessages = (
  messages: PiMessage[],
  messageEntryIds: Array<string | null>,
  keyAt: (index: number) => string,
  refAt: (index: number) => ConversationContentRef | undefined = () => undefined,
): ChatEntry[] => {
  const entries: ChatEntry[] = []
  const toolOwners = new Map<string, ToolCallView>()
  messages.forEach((candidate, index) => {
    const message: PiMessage = typeof candidate === "object" && candidate !== null ? candidate : { role: "unknown", content: JSON.stringify(candidate) }
    if (message.role === "toolResult") {
      const owner = message.toolCallId ? toolOwners.get(message.toolCallId) : undefined
      if (owner !== undefined) {
        /* A deferred result folds under its call like any other: it reads by
           its own head, and says what is still waiting behind it. */
        applyResult(owner, message, refAt(index) ?? null)
      } else {
        // Paging and assistant previews can omit a tool call while its result
        // is loaded. Keep that independent message readable by its stable key;
        // reducing again folds it once if the complete owner later arrives.
        entries.push({
          kind: "tool-result",
          key: keyAt(index),
          entryId: messageEntryIds[index] ?? null,
          tool: resultToolOf(message, refAt(index) ?? null),
        })
      }
      return
    }
    const entry = entryFromMessage(message, keyAt(index), messageEntryIds[index] ?? null)
    if (entry === null) return
    if (entry.kind === "assistant") {
      for (const tool of entry.tools) {
        tool.callContent = refAt(index) ?? null
        tool.callCompleteness = completenessOf(message, tool.callContent)
        toolOwners.set(tool.toolCallId, tool)
      }
    }
    entries.push(entry)
  })
  return entries
}

const statsOf = (raw: unknown): ChatStats | null => {
  if (typeof raw !== "object" || raw === null) return null
  const record = raw as Json
  const tokens = record.tokens as
    | { input?: number; cacheRead?: number }
    | undefined
  const context = record.contextUsage as
    | { tokens?: number | null; contextWindow?: number; percent?: number | null }
    | undefined
  const input = tokens?.input ?? 0
  const cacheRead = tokens?.cacheRead ?? 0
  const readTotal = input + cacheRead
  return {
    contextTokens: context?.tokens ?? null,
    contextWindow: context?.contextWindow ?? null,
    contextPercent:
      typeof context?.percent === "number"
        ? Math.round(context.percent * 10) / 10
        : null,
    cost: typeof record.cost === "number" ? record.cost : null,
    cacheHitPercent: readTotal > 0 ? Math.round((cacheRead / readTotal) * 100) : null,
  }
}

const outputRateOfSnapshot = (raw: unknown): number | null => {
  const reply = providerReplyOf(raw)
  return reply === null ? null : outputRateOf(reply)
}

const modelNameOf = (model: unknown): string | null => {
  if (typeof model !== "object" || model === null) return null
  const record = model as Json
  if (typeof record.name === "string") return record.name
  if (typeof record.id === "string") return record.id
  return null
}

const modelIdentityOf = (model: unknown): NonNullable<ChatModel["modelIdentity"]> | null => {
  if (typeof model === "string") {
    return { provider: null, id: model, name: null }
  }
  if (typeof model !== "object" || model === null) return null
  const record = model as Json
  const provider = typeof record.provider === "string" ? record.provider : null
  const id = typeof record.id === "string" ? record.id : null
  const name = typeof record.name === "string" ? record.name : null
  return provider === null && id === null && name === null
    ? null
    : { provider, id, name }
}

const statusOf = (value: unknown): ChatStatus =>
  value === "running" ||
  value === "compacting" ||
  value === "exited" ||
  value === "starting"
    ? value
    : "idle"

const messageEntryIdsOf = (value: unknown): Array<string | null> =>
  Array.isArray(value)
    ? value.map((entryId) => (typeof entryId === "string" ? entryId : null))
    : []

const forkMessagesOf = (value: unknown): ChatModel["forkMessages"] =>
  Array.isArray(value)
    ? value.flatMap((candidate) => {
        if (typeof candidate !== "object" || candidate === null) return []
        const record = candidate as Json
        return typeof record.entryId === "string" &&
          typeof record.text === "string"
          ? [{ entryId: record.entryId, text: record.text }]
          : []
      })
    : []

/* ————— the controller ————— */

export type ChatController = {
  getModel: () => ChatModel
  loadHistory: (direction: "older" | "newer", cursor?: string) => Promise<void>
  pinHistory: (keys: readonly string[]) => void
  readContent: (reference: ConversationContentRef, offset?: number, signal?: AbortSignal) => Promise<{ text: string; offset: number; nextOffset: number | null; byteLength: number }>
  /** An entry the page carried head-first, made whole in place: read back
   *  and re-reduced, so its row renders as if the page had carried it — a
   *  turn as the turn, a tool result folded under its call with its details.
   *  `complete: false` says the entry is past the renderer's budget and
   *  belongs to the bounded viewer instead, never a piece of it. */
  completeEntry: (reference: ConversationContentRef) => Promise<{ complete: boolean }>
  subscribe: (listener: () => void) => () => void
  /** Hold composer words durably. Writes debounce and coalesce; clearing is immediate. */
  draft: (draft: string) => void
  /** Consume exactly this edit and publish its outgoing row in one update.
   * A repeated click from an old render is ignored. Validation throws before
   * consuming anything; transport outcomes belong to the outgoing row. */
  submit: (input: {
    draftVersion: number
    message: string
    attachments?: readonly TendUploadedFile[]
    mode?: "steer" | "followUp"
  }) => Promise<void> | null
  /** The person's Retry on a failed send: the same words under the same
   *  invocation id walk the ladder again. Resolves on acceptance; rejects
   *  when the ladder is spent again. */
  retryDelivery: (key: string) => Promise<void>
  prompt: (
    message: string,
    attachments?: TendUploadedFile[],
    /** steer: hold the words for the agent's next tool call even while it
     *  waits on a dialog (the status reads idle then). */
    options?: { readonly steer?: boolean },
  ) => Promise<void>
  reload: () => Promise<void>
  fork: (entryId: string) => Promise<{ cancelled: boolean; text: string }>
  followUp: (message: string) => Promise<void>
  abort: () => Promise<void>
  respond: (requestId: string, response: object) => Promise<void>
  configure: (change: TendChatConfigure) => Promise<void>
  agentInfo: () => Promise<unknown>
  /** A resting session's transcript, pulled once off the durable record —
   *  the stream cannot snapshot what no child holds (S11/D5). Applied only
   *  while nothing live has arrived. */
  seed: () => Promise<void>
  /** A panel-side refusal joining the same notice channel the stream feeds. */
  notify: (tone: string, message: string) => void
  stop: () => void
}

export type ChatControllerOptions = {
  /** Render-coalescing seam: production uses requestAnimationFrame; tests
   *  pass their own so a 10k-delta storm is measurably one publish. */
  schedule?: (run: () => void) => void
  /** How long a lost stream waits before knocking again. */
  reconnectDelayMs?: number
  /** Quiet-window before composer words cross the wire. */
  draftDebounceMs?: number
  /** How long a failed send waits before its next attempt. */
  deliveryRetryDelayMs?: number
}

/** Fast transient failures stay invisible; a sustained outage backs off to
 *  one reconnect every fifteen seconds while the visible transcript stays. */
const CHAT_RECONNECT_DELAYS_MS = [250, 500, 1_000, 2_000, 4_000, 8_000, 15_000] as const
const CHAT_RECONNECT_ERROR_AFTER = CHAT_RECONNECT_DELAYS_MS.length

/** A failed send walks this ladder on its own — half a minute for a machine
 *  to come back — then stands failed until the person's Retry walks it
 *  again. Every attempt carries the message's one invocation id, so the
 *  daemon prompts at most once however many times the words cross. */
const CHAT_DELIVERY_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const
const CHAT_DELIVERY_FAILED_AFTER = CHAT_DELIVERY_RETRY_DELAYS_MS.length

export const createChatController = (
  port: TendChatPort,
  sessionId: string,
  options?: ChatControllerOptions,
): ChatController => {
  const schedule =
    options?.schedule ??
    (typeof requestAnimationFrame === "function"
      ? (run: () => void) => requestAnimationFrame(() => run())
      : (run: () => void) => setTimeout(run, 16))

  let model: ChatModel = {
    connection: "connecting",
    status: "starting",
    synced: false,
    epoch: null,
    draft: "",
    draftVersion: 0,
    modelName: null,
    modelIdentity: null,
    thinkingLevel: null,
    stats: null,
    outputRate: null,
    entries: [],
    forkMessages: [],
    live: null,
    queued: [],
    pendingRequests: [],
    statusLines: [],
    widgets: [],
    exit: null,
    notices: [],
  }
  /* Entries appended from message_end since the last snapshot; the next
     snapshot replaces confirmed + folded together. */
  const history = createConversationHistory()
  const utf8 = new TextEncoder()
  let historyRows: HistoryRow[] = []
  let sourceKeys = new Map<string, string>()
  /* Entries read back whole, by the content they replaced: a content id is
     scoped to its revision, so a rewritten row never wears a stale body. */
  const completed = new Map<string, { message: PiMessage; bytes: number }>()
  let completedBytes = 0
  /* One at a time: rows ask together when a page lands, and the read pool
     is four wide. */
  let completing: Promise<unknown> = Promise.resolve()
  const forgetHistory = (): void => {
    history.clear(); historyRows = []; sourceKeys.clear(); completed.clear(); completedBytes = 0
  }
  let readFence = 0
  let activeReads = 0
  const reads = new Set<AbortController>()
  const invalidateReads = () => {
    readFence += 1
    for (const read of reads) read.abort()
  }
  let loadingHistory = false
  let protocolFailed = false
  let confirmed: ChatEntry[] = []
  let folded: ChatEntry[] = []
  const outgoing = new OutgoingMessages()
  /** Snapshot confirmations whose message_end events have not arrived yet. */
  const confirmedAhead = new Map<string, number>()
  /* Compaction is a client-side admission boundary: words remain visible
     here until the daemon can accept them as its ordinary follow-up queue. */
  let afterCompaction: OutgoingMessage[] = []
  let drainingAfterCompaction = false
  let live: LiveTail | null = null
  let liveBytes = 0
  let foldedBytes = 0
  const liveTools = new Map<string, ToolCallView>()
  /* Identity stability: the previous snapshot's entries by index, with the
     serialized source message that produced each. */
  let entryCache: { sourceKey: string; source: string; entry: ChatEntry }[] = []
  let lastRevision = -1
  let reconcilePending = false
  let stopped = false

  const listeners = new Set<() => void>()
  const publicationWaiters = new Set<() => void>()
  const finishPublication = (): void => {
    const waiting = [...publicationWaiters]
    publicationWaiters.clear()
    for (const resolve of waiting) resolve()
  }
  let scheduled = false
  /* A ladder between rungs. Every publication wakes the sleepers whose
     wait is over, so a transcript echo, a restart or stop() ends the wait
     at once instead of when its timer fires. */
  const sleepers = new Set<{ readonly isOver: () => boolean; readonly wake: () => void }>()
  const sleep = (ms: number, isOver: () => boolean): Promise<void> =>
    new Promise(resolve => {
      const sleeper = { isOver, wake: () => { clearTimeout(timer); sleepers.delete(sleeper); resolve() } }
      const timer = setTimeout(sleeper.wake, ms)
      sleepers.add(sleeper)
    })
  const wakeSettledLadders = (): void => {
    for (const sleeper of sleepers) if (sleeper.isOver()) sleeper.wake()
  }

  const publishNow = (): void => {
    scheduled = false
    wakeSettledLadders()
    if (stopped) { finishPublication(); return }
    model = {
      ...model,
      draft: draft.value,
      draftVersion: draft.version,
      entries: [...confirmed, ...folded, ...outgoing.entries()],
      live: live === null ? null : { ...live, tools: [...liveTools.values()] },
      queued: outgoing.queue(),

    }
    try { for (const listener of listeners) listener() } finally { finishPublication() }
  }
  const publish = (): void => {
    /* Coalesce delta storms: one render per scheduled frame. */
    if (scheduled) return
    scheduled = true
    schedule(() => {
      if (scheduled) publishNow()
    })
  }
  const publishAndWait = (): Promise<void> => new Promise(resolve => {
    if (stopped) { resolve(); return }
    publicationWaiters.add(resolve)
    publish()
  })

  /** What the daemon said about a payload it carried head-first, if anything:
   *  absent means the words on the page ARE the words that were sent. */
  const witnessIn = (held: { fingerprint?: string; submittedFingerprint?: string }): Witness | undefined =>
    held.fingerprint === undefined && held.submittedFingerprint === undefined ? undefined : {
      ...(held.fingerprint === undefined ? {} : { whole: held.fingerprint }),
      ...(held.submittedFingerprint === undefined ? {} : { submitted: held.submittedFingerprint }),
    }

  /** What names a user's turn across projections: ONE namespace, whichever
   *  way the turn arrived. The same message can be carried whole by a
   *  snapshot and shaped in its progress envelope — the witness the daemon
   *  sends and the witness of the words it sent whole are the same value, so
   *  bookkeeping must never hold one of each. */
  const nameOf = (entry: ChatEntry): string =>
    entry.kind === "user" ? entry.fingerprint ?? witnessOf(entry.text) : entry.key
  const countUser = (entries: readonly ChatEntry[], name: string): number =>
    entries.filter((entry) => entry.kind === "user" && nameOf(entry) === name).length

  const queueTexts = (items: unknown[]): string[] =>
    items.map((item) => {
      if (typeof item === "string") return item
      const record = item as Json
      if (typeof record.message === "string") return record.message
      if (typeof record.text === "string") return record.text
      return JSON.stringify(item)
    })

  /** Re-reduce the whole list, reusing the previous entry object wherever
   *  the source message is byte-identical — frozen rows keep identity. */
  const reduceConfirmed = (
    messages: unknown[],
    messageEntryIds: Array<string | null>,
    keys?: string[],
    refs?: Array<ConversationContentRef | undefined>,
  ): ChatEntry[] => {
    const nextCache: { sourceKey: string; source: string; entry: ChatEntry }[] = []
    const reduced = reduceMessages(
      messages as PiMessage[],
      messageEntryIds,
      // Legacy user rows can acquire a durable ID after outgoing confirmation.
      // Keep their source slot so that enrichment does not remount the row.
      (index) => keys?.[index] ?? ((messages[index] as PiMessage)?.role !== "user" && messageEntryIds[index]
        ? `entry-${messageEntryIds[index]}` : `m${index}`),
      (index) => refs?.[index],
    )
    /* reduceMessages folds toolResults, so entry indices do not line up
       with message indices — cache on the reduced list instead. */
    const previous = new Map(entryCache.map(cached => [cached.sourceKey, cached]))
    const stable = reduced.map((entry) => {
      const sourceKey = entry.key
      const cached = previous.get(sourceKey)
      if (entry.kind === "user" && cached?.entry.kind === "user" &&
          entry.text === cached.entry.text && entry.imageCount === cached.entry.imageCount &&
          (entry.entryId === null || cached.entry.entryId === null || entry.entryId === cached.entry.entryId)) {
        entry.key = cached.entry.key
      }
      const source = JSON.stringify(entry)
      const kept = cached !== undefined && cached.source === source ? cached.entry : entry
      nextCache.push({ sourceKey, source, entry: kept })
      return kept
    })
    entryCache = nextCache
    return stable
  }

  const updateHistoryModel = (): void => {
    if (!history.timeline()) return
    const renderedKeys = new Map(entryCache.map(cached => [cached.sourceKey, cached.entry.key]))
    sourceKeys = new Map(entryCache.map(cached => [cached.entry.key, cached.sourceKey]))
    const navigation = history.navigation()
    model = { ...model,
      history: { ...navigation, timeline: history.timeline(), loading: loadingHistory, bytes: history.byteLength(),
        gaps: navigation.gaps.map(gap => ({ ...gap, afterKey: renderedKeys.get(gap.afterKey) ?? gap.afterKey })) },
      contentRefs: Object.fromEntries(historyRows.flatMap(row => row.metadata.content ? [[renderedKeys.get(row.metadata.key) ?? row.metadata.key, row.metadata.content]] : [])),
    }
  }
  const reduceHistory = (): void => {
    historyRows = history.rows().map(row => {
      const whole = row.metadata.content === undefined ? undefined : completed.get(row.metadata.content.id)
      if (whole === undefined) return row
      const { content: _content, ...metadata } = row.metadata
      return { ...row, message: whole.message, metadata }
    })
    confirmed = reduceConfirmed(
      historyRows.map(row => row.message),
      historyRows.map(row => row.metadata.entryId),
      historyRows.map(row => row.metadata.key),
      historyRows.map(row => row.metadata.content),
    )
    updateHistoryModel()
  }

  const applySnapshot = (raw: unknown, streamBaseline = false): void => {
    if (stopped || protocolFailed) return
    consecutiveFailures = 0
    const state = (raw ?? {}) as ConversationSnapshot
    if (state.page) {
      const held = history.timeline()
      const next = state.page.timeline
      if (held && (held.sessionId !== next.sessionId || held.incarnation !== next.incarnation || held.epoch !== next.epoch)) {
        resetForEpoch(state.epoch ?? next.epoch)
      } else {
        if (typeof state.revision === "number" && state.revision < lastRevision) return
        if (held && !sameConversationTimeline(held, next)) {
          // Compaction/reconciliation replaces history, not the running session
          // or its custody of messages awaiting delivery confirmation.
          invalidateReads()
          forgetHistory()
          entryCache = []
          model = { ...model, history: undefined, contentRefs: {}, details: [], controlsDeferred: false }
        }
      }
    }
    if (!state.page && typeof state.revision === "number" && state.revision < lastRevision) return
    const draftDeferred = state.page?.details?.some(detail => detail.field === "draft") === true
    const snapshotDraft = draftDeferred ? model.draft : typeof state.draft === "string" ? state.draft : ""
    if (!draftDeferred) draft.observe(snapshotDraft)
    /* Snapshot authority is total: an absent message list is an empty one
       (the M0 lesson — a partial snapshot must wipe, not linger). */
    const previousConfirmed = confirmed
    const previousFolded = folded
    if (state.page) {
      try {
        history.merge(state.page, Array.isArray(state.messages) ? state.messages : [], state.revision ?? 0)
        reduceHistory()
      } catch (error) {
        notice("error", error instanceof Error ? error.message : "The conversation page could not be loaded")
        return
      }
    } else {
      confirmed = reduceConfirmed(Array.isArray(state.messages) ? state.messages : [], messageEntryIdsOf(state.messageEntryIds))
    }
    folded = []
    foldedBytes = 0
    const status = statusOf(state.status)
    // Idle and reconnect snapshots recover events that may never arrive.
    // They cannot leave debt to consume a later identical user's message.
    if (status !== "running" || streamBaseline) confirmedAhead.clear()
    if (typeof state.revision === "number") lastRevision = state.revision
    reconcilePending = false

    {
      /* Only newly confirmed messages release outgoing custody, regardless
         of agent status. A draft save or a repeated historical message is
         not evidence that a pending prompt disappeared or was delivered. */
      /* Counted by what names the turn, so a page that carried it head-first
         still points at the same message. */
      const countTexts = (entries: ChatEntry[]): Map<string, number> => {
        const counts = new Map<string, number>()
        for (const entry of entries) {
          if (entry.kind !== "user") continue
          counts.set(nameOf(entry), (counts.get(nameOf(entry)) ?? 0) + 1)
        }
        return counts
      }
      const before = countTexts(previousConfirmed)
      const after = countTexts(confirmed)
      const newlyConfirmed = new Map<string, number>()
      for (const [text, count] of after) {
        const grown = count - (before.get(text) ?? 0)
        if (grown > 0) newlyConfirmed.set(text, grown)
      }
      const foldedUsers = previousFolded.filter(entry => entry.kind === "user")
      const seen = new Map<string, number>()
      for (const entry of confirmed) {
        if (entry.kind !== "user") continue
        const identity = nameOf(entry)
        const occurrence = (seen.get(identity) ?? 0) + 1
        seen.set(identity, occurrence)
        if (occurrence <= (before.get(identity) ?? 0)) continue
        const foldedAt = foldedUsers.findIndex(fold => nameOf(fold) === identity)
        const key = foldedAt === -1
          ? outgoing.confirm(entry.text, witnessIn(entry))?.key
          : foldedUsers.splice(foldedAt, 1)[0]!.key
        if (key !== undefined) entry.key = key
      }
      for (const [text, count] of newlyConfirmed) {
        /* A copy the snapshot confirmed whose message_end had NOT folded it
           yet is pi's own coming event: remembered so that event does not
           fold it a second time (and nothing else is mistaken for it). */
        const ahead = count - countUser(previousFolded, text)
        // Initial history is a baseline, not a set of events still to arrive.
        if (model.synced && status === "running" && !streamBaseline && ahead > 0) {
          confirmedAhead.set(text, (confirmedAhead.get(text) ?? 0) + ahead)
        }
      }
      /* And the tools the daemon folded mid-run are still IN FLIGHT: hand
         their live state back so partials keep painting behind a dialog. */
      if (status === "running") reconnectRunningTools()
    }
    outgoing.observeQueue({
      steering: queueTexts(state.queue?.steering ?? []),
      followUp: queueTexts(state.queue?.followUp ?? []),
    })
    if (status !== "running") {
      live = null
      liveTools.clear()
    }
    model = {
      ...model,
      connection: model.connection === "over" ? "over" : "live",
      status,
      synced: true,
      interrupted: status === "running" && (model.interrupted === true || state.progressInterrupted === true),
      details: state.page?.details ?? [],
      controlsDeferred: state.page?.details?.some(detail => ["draft", "queue", "pendingRequests"].includes(detail.field)) === true,
      epoch: typeof state.epoch === "number" ? state.epoch : model.epoch,
      draft: draft.value,
      draftVersion: draft.version,
      modelName: modelNameOf(state.model),
      modelIdentity: modelIdentityOf(state.model),
      thinkingLevel: state.thinkingLevel ?? null,
      stats: statsOf(state.stats),
      outputRate: outputRateOfSnapshot(state.lastReply),
      forkMessages: forkMessagesOf(state.forkMessages),
      pendingRequests: Array.isArray(state.pendingRequests)
        ? state.pendingRequests
        : [],
      statusLines: Object.values(state.statusLines ?? {}),
      widgets: Array.isArray(state.widgets) ? state.widgets : [],
      exit: state.exit ?? null,
    }
    updateHistoryModel()
    if (model.interrupted || status !== "running") { live = null; liveBytes = 0; liveTools.clear() }
    publish()
    if (status !== "compacting") drainAfterCompaction()
  }

  const resetForEpoch = (epoch: number): void => {
    invalidateReads()
    forgetHistory()
    liveBytes = 0
    foldedBytes = 0
    model = { ...model, history: undefined, contentRefs: {}, details: [], controlsDeferred: false, interrupted: false }
    confirmed = []
    folded = []
    outgoing.changeEpoch(new Set(afterCompaction.map(queued => queued.key)))
    confirmedAhead.clear()
    live = null
    liveTools.clear()
    entryCache = []
    lastRevision = -1
    model = { ...model, epoch, synced: false, modelIdentity: null, widgets: [], exit: null, forkMessages: [] }
    publish()
  }

  const ensureLive = (): LiveTail => {
    if (live === null) {
      live = { textParts: [], thinkingParts: [], tools: [], thinkingOpen: false }
    }
    return live
  }

  const interruptPaint = (): void => {
    live = null
    liveBytes = 0
    liveTools.clear()
    model = { ...model, interrupted: true }
    publish()
  }
  const applyDelta = (delta: Json): void => {
    const index = typeof delta.contentIndex === "number" ? delta.contentIndex : 0
    const growth = typeof delta.delta === "string" ? utf8.encode(delta.delta).byteLength : 0
    if (!Number.isSafeInteger(index) || index < 0 || index > CONVERSATION_PAINT_MAX_PART_INDEX || liveBytes + growth > CONVERSATION_PAINT_BYTES || liveTools.size >= CONVERSATION_PAINT_MAX_TOOLS) {
      interruptPaint()
      reconcile()
      return
    }
    liveBytes += growth
    const tail = ensureLive()
    switch (delta.type) {
      case "text_start":
        tail.textParts[index] = tail.textParts[index] ?? ""
        break
      case "text_delta":
        tail.textParts[index] = (tail.textParts[index] ?? "") + String(delta.delta ?? "")
        break
      case "thinking_start":
        tail.thinkingOpen = true
        tail.thinkingParts[index] = tail.thinkingParts[index] ?? ""
        break
      case "thinking_delta":
        tail.thinkingParts[index] =
          (tail.thinkingParts[index] ?? "") + String(delta.delta ?? "")
        break
      case "thinking_end":
        tail.thinkingOpen = false
        break
      case "toolcall_end": {
        const call = delta.toolCall as Json | undefined
        if (call !== undefined && typeof call.id === "string") {
          liveTools.set(call.id, {
            toolCallId: call.id,
            toolName: String(call.name ?? "tool"),
            args: (call.arguments as Json) ?? {},
            partial: null,
            resultText: null,
            details: null,
            isError: false,
            done: false,
            omitted: null,
            content: null,
            hasCall: true,
            callCompleteness: "complete",
          })
        }
        break
      }
      default:
        break
    }
    publish()
  }

  /** A tool event landed on a tool a completed entry owns: that entry gets
   *  a new identity so the memoized row repaints with the mutated tool. */
  const refreshFoldedOwning = (toolCallId: string): void => {
    const rekey = (entries: ChatEntry[]): ChatEntry[] =>
      entries.map((entry) =>
        entry.kind === "assistant" &&
        entry.tools.some((tool) => tool.toolCallId === toolCallId)
          ? { ...entry, tools: [...entry.tools] }
          : entry,
      )
    folded = rekey(folded)
    confirmed = rekey(confirmed)
  }

  /** A mid-run snapshot rebuilt the transcript, but a tool without a result
   *  is not done — it is running behind whatever blocked the settle. Adopt
   *  the live execution state into the rebuilt objects and keep the live
   *  registry pointing at what the panel now shows. */
  const reconnectRunningTools = (): void => {
    for (const entry of confirmed) {
      if (entry.kind !== "assistant") continue
      for (const tool of entry.tools) {
        if (tool.resultText !== null || tool.isError) continue
        const live = liveTools.get(tool.toolCallId)
        if (live !== undefined && live !== tool) {
          tool.partial = live.partial
          tool.resultText = live.resultText
          tool.details = live.details
          tool.isError = live.isError
          tool.done = live.done
          adoptOptionalResultFacts(tool, live)
          liveTools.set(tool.toolCallId, tool)
        } else if (live === undefined) {
          /* No execution record yet: the call streamed but has not ended —
             running, not done. */
          tool.done = false
          liveTools.set(tool.toolCallId, tool)
        }
      }
    }
  }

  const notice = (tone: string, message: string): void => {
    model = {
      ...model,
      notices: [...model.notices.slice(-3), { key: nextKey("n"), tone, message }],
    }
    publish()
  }

  const draft = createChatDraft(
    value => port.draft(sessionId, value),
    error => notice("error", error instanceof Error ? error.message : "The draft could not be saved."),
    options?.draftDebounceMs,
  )
  const holdDraft = (value: string): void => {
    if (model.details?.some(detail => detail.field === "draft")) { notice("error", "The full draft must be available before editing"); return }
    draft.edit(value)
    publishNow()
  }

  const sendOnce = async (message: OutgoingMessage): Promise<void> => {
    const epoch = outgoing.attempt(message)
    await port.prompt(sessionId, {
      message: message.text,
      invocationId: message.invocationId,
      ...(message.attachments.length === 0 ? {} : { attachments: message.attachments }),
      ...(message.mode === undefined ? {} : { mode: message.mode }),
    })
    outgoing.accept(message, epoch)
  }

  const rungDelay = (rung: number): number =>
    options?.deliveryRetryDelayMs ?? ladderDelay(CHAT_DELIVERY_RETRY_DELAYS_MS, rung)

  /* Stream confirmation wins over a lost or failed RPC answer: a message the
     transcript has echoed is delivered whatever the wire said, so the ladder
     stops the moment it is observed. Until then a failed attempt proves
     nothing about delivery — which is exactly why every attempt carries the
     same invocation id. */
  const isSettled = (message: OutgoingMessage): boolean =>
    stopped || message.observed || message.delivery === "failed"
  const deliver = async (message: OutgoingMessage): Promise<void> => {
    for (let rung = 0; ; rung += 1) {
      try {
        await sendOnce(message)
        return
      } catch (error) {
        if (isSettled(message)) return
        if (rung === CHAT_DELIVERY_FAILED_AFTER) {
          outgoing.failed(message, error)
          throw error
        }
        outgoing.retrying(message, error)
      } finally {
        publishNow()
      }
      await sleep(rungDelay(rung), () => isSettled(message))
      if (isSettled(message)) return
    }
  }

  const sendPrompt = (
    message: string,
    attachments: readonly TendUploadedFile[] = [],
    mode?: "steer" | "followUp",
    consumeDraft?: number,
  ): Promise<void> | null => {
    if (consumeDraft !== undefined && consumeDraft !== draft.version) return null
    const refuse = (reason: string): never => {
      if (consumeDraft === undefined) notice("error", reason)
      throw new Error(reason)
    }
    if (model.controlsDeferred) refuse("Current controls exceed the view budget and cannot be edited here")
    if (stopped) refuse("This conversation is no longer open.")
    if (consumeDraft !== undefined && !model.synced) refuse("The conversation is still connecting. Try sending again in a moment.")
    if (message.trim() === "" && attachments.length === 0) refuse("A prompt needs words or an attachment.")
    const compacting = model.status === "compacting"
    if (attachments.length > 0 && (compacting || mode !== undefined)) {
      refuse(compacting
        ? "Attachments cannot queue during compaction — send them after it finishes."
        : "Attachments ride only an ordinary prompt — send them after the run settles.")
    }
    const receipt = outgoing.add(nextKey("u"), message, attachments, compacting ? "followUp" : mode, compacting)
    if (compacting) afterCompaction.push(receipt)
    if (consumeDraft !== undefined) draft.edit("")
    publishNow()
    return compacting ? Promise.resolve() : deliver(receipt)
  }

  const drainAfterCompaction = (): void => {
    if (stopped || drainingAfterCompaction || model.status === "compacting" || afterCompaction.length === 0) return
    drainingAfterCompaction = true
    void (async () => {
      while (!stopped && model.status !== "compacting") {
        const queued = afterCompaction.shift()
        if (queued === undefined) break
        queued.delivery = "sending"
        publishNow()
        // Follow-up starts an idle agent too. The daemon, not a stale local
        // status, decides whether to start or queue it.
        await deliver(queued).catch(() => {})
      }
    })().finally(() => {
      drainingAfterCompaction = false
      if (afterCompaction.length > 0) drainAfterCompaction()
    })
  }

  const applyEvent = (event: Json): void => {
    if (event.type === "tend_progress_interrupted") {
      interruptPaint()
      reconcile()
      return
    }
    /* An interruption is a lost footing, not a lost turn: the paint stays
       dark only until a message is whole again — the interrupted one
       ending (its message_end carries it entire, and folds it), or the
       next one starting, because from its first delta the live tail has
       no hole in it. */
    if (model.interrupted) {
      const role = (event.message as PiMessage | undefined)?.role
      const whole = role === "assistant" && (event.type === "message_start" || event.type === "message_end")
      if (!whole) {
        if (event.type !== "agent_settled") return
      } else {
        liveBytes = 0
        model = { ...model, interrupted: false }
      }
    }
    const compacting = compactionStatus(event)
    if (compacting !== undefined) {
      model = { ...model, status: compacting }
      publish()
      if (compacting !== "compacting") {
        reconcile()
        drainAfterCompaction()
      }
      return
    }
    switch (event.type) {
      case "agent_start":
        model = { ...model, status: model.status === "compacting" ? "compacting" : "running" }
        publish()
        break
      case "agent_settled":
        /* The snapshot that follows is authoritative; keep painting until then. */
        break
      case "message_start": {
        const message = event.message as PiMessage | undefined
        if (message?.role === "assistant") {
          live = { textParts: [], thinkingParts: [], tools: [], thinkingOpen: false }
          liveBytes = 0
          liveTools.clear()
          publish()
        }
        break
      }
      case "message_update": {
        const delta = event.assistantMessageEvent as Json | undefined
        if (delta !== undefined) applyDelta(delta)
        break
      }
      case "message_end": {
        const message = event.message as PiMessage | undefined
        if (message === undefined) break
        let confirmedKey: string | undefined
        if (message.role === "user") {
          /* Consume snapshot-ahead evidence first: a delayed event for an
             earlier message must not claim a newer identical submission. */
          const text = textOf(message.content)
          const identity = message.fingerprint ?? witnessOf(text)
          const ahead = confirmedAhead.get(identity) ?? 0
          if (ahead > 0) {
            if (ahead === 1) confirmedAhead.delete(identity)
            else confirmedAhead.set(identity, ahead - 1)
            break
          }
          confirmedKey = outgoing.confirm(text, witnessIn(message))?.key
        }
        if (message.role === "assistant") {
          live = null
          /* keep running tools painting until their execution ends */
        }
        const entry = entryFromMessage(message, confirmedKey ?? nextKey("f"))
        if (entry !== null) {
          if (entry.kind === "assistant") {
            for (const tool of entry.tools) {
              const seen = liveTools.get(tool.toolCallId)
              if (seen !== undefined) {
                tool.partial = seen.partial
                tool.resultText = seen.resultText
                tool.details = seen.details
                tool.isError = seen.isError
                tool.done = seen.done
                adoptOptionalResultFacts(tool, seen)
              } else {
                tool.done = false
              }
              liveTools.set(tool.toolCallId, tool)
            }
          }
          foldedBytes += utf8.encode(JSON.stringify(entry)).byteLength
          if (foldedBytes > CONVERSATION_PAINT_BYTES) {
            folded = []
            foldedBytes = 0
            interruptPaint()
            reconcile()
            break
          }
          folded = [...folded, entry]
        }
        if (message.role === "toolResult") {
          const owner = typeof message.toolCallId === "string" ? liveTools.get(message.toolCallId) : undefined
          if (owner !== undefined) {
            applyResult(owner, message, null)
          } else {
            const orphan: ChatEntry = { kind: "tool-result", key: nextKey("f"), entryId: null, tool: resultToolOf(message, null) }
            foldedBytes += utf8.encode(JSON.stringify(orphan)).byteLength
            if (foldedBytes > CONVERSATION_PAINT_BYTES) {
              folded = []
              foldedBytes = 0
              interruptPaint()
              reconcile()
              break
            }
            folded = [...folded, orphan]
          }
        }
        publish()
        break
      }
      case "tool_execution_start": {
        if (liveTools.size >= CONVERSATION_PAINT_MAX_TOOLS) { interruptPaint(); reconcile(); break }
        const id = String(event.toolCallId ?? "")
        const existing = liveTools.get(id)
        if (existing === undefined) {
          liveTools.set(id, {
            toolCallId: id,
            toolName: String(event.toolName ?? "tool"),
            args: (event.args as Json) ?? {},
            partial: null,
            resultText: null,
            details: null,
            isError: false,
            done: false,
            omitted: null,
            content: null,
            hasCall: true,
            callCompleteness: "complete",
          })
        }
        publish()
        break
      }
      case "tool_execution_update": {
        const id = String(event.toolCallId ?? "")
        const tool = liveTools.get(id)
        if (tool !== undefined) {
          const partial = event.partialResult as { content?: unknown } | undefined
          /* partialResult is CUMULATIVE — replace, never append */
          tool.partial = textOf(partial?.content)
          refreshFoldedOwning(id)
          publish()
        }
        break
      }
      case "tool_execution_end": {
        const id = String(event.toolCallId ?? "")
        const tool = liveTools.get(id)
        if (tool !== undefined) {
          const result = event.result as { content?: unknown; details?: unknown } | undefined
          tool.resultText = textOf(result?.content)
          tool.details = legacyDetailsOf(result?.details)
          tool.isError = event.isError === true
          tool.done = true
          tool.resultContent = result?.content
          tool.resultDetails = result?.details
          tool.resultIsError = typeof event.isError === "boolean" ? event.isError : null
          tool.resultCompleteness = "complete"
          refreshFoldedOwning(id)
          publish()
        }
        break
      }
      case "extension_ui_request": {
        // An explicit return to the editor releases the matching outgoing copy.
        if (event.method === "set_editor_text" && typeof event.text === "string") outgoing.confirm(event.text)
        if (event.method === "notify") {
          notice(String(event.notifyType ?? "info"), String(event.message ?? ""))
        }
        break
      }
      case "extension_error":
        notice("error", `extension error: ${String(event.error ?? "").slice(0, 200)}`)
        break
      default:
        break
    }
  }

  /** The gap reconcile: lines were lost, the pull-read is the snapshot —
   *  but only if it still describes THIS epoch and is not older than what
   *  the stream has shown since. */
  const boundedRead = async (query: ConversationRead, signal?: AbortSignal): Promise<unknown> => {
    if (stopped) throw new Error("The conversation is closed")
    if (activeReads >= CONVERSATION_MAX_PARALLEL_READS) throw new Error("Too many conversation reads are in progress")
    activeReads += 1
    const read = new AbortController()
    const abort = () => read.abort(signal?.reason)
    reads.add(read)
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
    try {
      read.signal.throwIfAborted()
      const answer = await port.transcript(sessionId, query, read.signal)
      read.signal.throwIfAborted()
      return answer
    } finally {
      signal?.removeEventListener("abort", abort)
      reads.delete(read)
      activeReads -= 1
    }
  }

  const reconcile = (): void => {
    if (reconcilePending) return
    reconcilePending = true
    const askedEpoch = model.epoch
    const fence = readFence
    void boundedRead({ read: "recent" })
      .then((answer) => {
        if (stopped || fence !== readFence || !reconcilePending) return
        reconcilePending = false
        const record = (answer ?? {}) as {
          held?: boolean
          items?: unknown[]
          revision?: number
          epoch?: number
        } & ConversationSnapshot
        if (record.held !== true) return
        if (model.epoch !== askedEpoch || record.epoch !== askedEpoch) return
        if (typeof record.revision === "number" && record.revision < lastRevision) {
          return
        }
        /* Only a live tail this snapshot supersedes costs the paint its
           footing; a resync with nothing in flight is not an interruption. */
        applySnapshot({ ...record, messages: record.items, progressInterrupted: record.status === "running" && live !== null })
      })
      .catch((error: unknown) => {
        reconcilePending = false
        if (!stopped && fence === readFence) notice("error", error instanceof Error ? error.message : "The recent conversation page could not be read")
      })
  }

  let unsubscribe: () => void = () => {}
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let consecutiveFailures = 0
  let awaitingStreamBaseline = false
  const reconnectDelay = (): number =>
    options?.reconnectDelayMs ??
    ladderDelay(CHAT_RECONNECT_DELAYS_MS, consecutiveFailures - 1)
  const handlers = {
    onLine: (line: import("../../../protocol/src/client").TendChatStreamLine) => {
      if (stopped || protocolFailed) return
      switch (line.kind) {
        case "hello":
          awaitingStreamBaseline = true
          if (model.epoch !== null && line.epoch !== model.epoch) {
            /* A revive: the previous child's caches are history. */
            resetForEpoch(line.epoch)
          } else {
            model = {
              ...model,
              connection:
                consecutiveFailures >= CHAT_RECONNECT_ERROR_AFTER
                  ? "lost"
                  : "live",
              epoch: line.epoch,
            }
            publish()
          }
          return
        case "snapshot":
          applySnapshot(line.state, awaitingStreamBaseline)
          awaitingStreamBaseline = false
          draft.reconnect()
          return
        case "progress": {
          if (lastRevision !== -1 && line.revision > lastRevision + 1) {
            /* Lines went missing between what we hold and this paint. */
            lastRevision = line.revision
            reconcile()
            return
          }
          /* At or below the last seen revision = paint already superseded
             by a snapshot; re-reducing it would double it. */
          if (line.revision <= lastRevision) return
          lastRevision = line.revision
          if (typeof (line.event as Json | undefined)?.type === "string") {
            applyEvent(line.event as Json)
          }
          return
        }
        case "end":
          invalidateReads()
          model = { ...model, connection: "over" }
          publish()
          return
      }
    },
    onProtocolFailure: (detail: string) => {
      if (protocolFailed || stopped) return
      protocolFailed = true
      invalidateReads()
      if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null }
      unsubscribe()
      model = { ...model, connection: "lost" }
      notice("error", detail)
    },
    onClosed: () => {
      if (protocolFailed || stopped || model.connection === "over" || retryTimer !== null) return
      draft.disconnect()
      consecutiveFailures += 1
      if (consecutiveFailures >= CHAT_RECONNECT_ERROR_AFTER) {
        model = { ...model, connection: "lost" }
        publish()
      }
      /* A brief network or daemon hand-off is ordinary: retry immediately,
         then back off. The transcript remains usable, and only a sustained
         outage earns the visible lost state. */
      retryTimer = setTimeout(() => {
        retryTimer = null
        if (!stopped && model.connection !== "over") connect()
      }, reconnectDelay())
    },
  }
  const connect = (): void => {
    unsubscribe()
    unsubscribe = port.subscribe(sessionId, handlers)
  }
  connect()

  const readContent: ChatController["readContent"] = async (reference, offset = 0, signal) => {
    const fence = readFence
    const answer = await boundedRead({ read: "content", contentId: reference.id, offset }, signal).catch(error => {
      const code = error instanceof ConversationReadFailure ? error.code : undefined
      if (!stopped && fence === readFence && (code === "stale-cursor" || code === "stale-content")) reconcile()
      throw error
    }) as ConversationContentAnswer
    if (stopped || fence !== readFence) throw new Error("The conversation changed while content was loading")
    if (answer.kind !== "content" || answer.contentId !== reference.id || answer.offset !== offset || answer.byteLength !== reference.byteLength || typeof answer.data !== "string") throw new Error("Invalid content segment")
    if (answer.data.length > Math.ceil(CONVERSATION_CONTENT_SEGMENT_BYTES / 3) * 4) throw new Error("Content segment exceeded its byte budget")
    const bytes = Uint8Array.from(atob(answer.data), character => character.charCodeAt(0))
    if (bytes.length > CONVERSATION_CONTENT_SEGMENT_BYTES || offset + bytes.length > reference.byteLength || (answer.nextOffset !== null && answer.nextOffset !== offset + bytes.length) || (answer.nextOffset === null && offset + bytes.length !== reference.byteLength)) throw new Error("Invalid content segment boundary")
    // End at a UTF-8 boundary. The next read repeats at most three bytes,
    // allowing each viewer page to decode independently without data loss.
    let end = bytes.length
    if (answer.nextOffset !== null && end > 0) {
      let lead = end - 1
      while (lead > 0 && (bytes[lead]! & 0xc0) === 0x80) lead--
      const head = bytes[lead]!
      const width = head < 0x80 ? 1 : head < 0xe0 ? 2 : head < 0xf0 ? 3 : 4
      if (lead + width > end) end = lead
    }
    if (end === 0 && reference.byteLength > offset) throw new Error("The content segment did not advance")
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(0, end)), offset, nextOffset: offset + end < reference.byteLength ? offset + end : null, byteLength: reference.byteLength }
  }

  /** Never a piece of one: an entry past the renderer's own budget is
   *  REFUSED here, whole, and the row routes the reader to the bounded
   *  viewer — half a JSON document standing in for the entry would read
   *  like the entry while silently dropping its tail. */
  const completeEntry: ChatController["completeEntry"] = (reference) => {
    if (reference.byteLength > CONVERSATION_RENDERER_DETAIL_BYTES) return Promise.resolve({ complete: false })
    const read = completing.catch(() => undefined).then(() => completed.has(reference.id) ? { complete: true } : readEntryWhole(reference))
    completing = read
    return read
  }
  const readEntryWhole = async (reference: ConversationContentRef): Promise<{ complete: boolean }> => {
    const segments: string[] = []
    let offset: number | null = 0
    while (offset !== null) {
      const page = await readContent(reference, offset)
      segments.push(page.text)
      offset = page.nextOffset
    }
    const parsed = JSON.parse(segments.join("")) as unknown
    if (typeof parsed !== "object" || parsed === null) throw new Error("The entry could not be read as a message")
    completed.set(reference.id, { message: parsed as PiMessage, bytes: reference.byteLength })
    completedBytes += reference.byteLength
    /* Bounded like the history it overlays — but a body a loaded row still
       wears is never dropped, or the row would only ask for it again. */
    const worn = new Set(history.rows().flatMap(row => row.metadata.content === undefined ? [] : [row.metadata.content.id]))
    for (const [id, held] of completed) {
      if (completedBytes <= CONVERSATION_RENDERER_HISTORY_BYTES) break
      if (worn.has(id)) continue
      completed.delete(id)
      completedBytes -= held.bytes
    }
    reduceHistory()
    publish()
    return { complete: true }
  }

  return {
    getModel: () => model,
    pinHistory: keys => history.pin(keys.map(key => sourceKeys.get(key) ?? key)),
    loadHistory: async (direction, explicitCursor) => {
      const navigation = history.navigation()
      const cursor = explicitCursor ?? (direction === "older" ? navigation.before : navigation.after)
      const timeline = history.timeline()
      if (!cursor || !timeline || loadingHistory || stopped) return
      loadingHistory = true
      updateHistoryModel()
      publish()
      const fence = readFence
      try {
        const answer = await boundedRead({ read: direction, cursor }) as ConversationSnapshot & { items?: unknown[] }
        if (stopped || fence !== readFence) return
        if (!answer.page || !sameConversationTimeline(timeline, answer.page.timeline)) throw new Error("The conversation changed while history was loading")
        history.merge(answer.page, answer.items ?? answer.messages ?? [], answer.revision ?? 0)
        reduceHistory()
      } catch (error) {
        if (!stopped && fence === readFence) {
          notice("error", error instanceof Error ? error.message : "History could not be loaded")
          const code = error instanceof ConversationReadFailure ? error.code : undefined
          if (code === "stale-cursor" || code === "stale-content") reconcile()
        }
      } finally {
        loadingHistory = false
        if (!stopped) { updateHistoryModel(); await publishAndWait() }
      }
    },
    readContent,
    completeEntry,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    draft: holdDraft,
    submit: ({ draftVersion, message, attachments, mode }) =>
      sendPrompt(message, attachments, mode ?? (model.status === "running" ? "steer" : undefined), draftVersion),
    retryDelivery: async (key) => {
      const message = stopped ? undefined : outgoing.retry(key)
      if (message === undefined) return
      publishNow()
      await deliver(message)
    },
    prompt: async (message, attachments, options) => {
      await sendPrompt(message, attachments, model.status === "running" || options?.steer === true ? "steer" : undefined)
    },
    reload: async () => {
      if (model.status === "running") {
        const error = new Error("Reload after the current run settles.")
        notice("error", error.message)
        throw error
      }
      if (model.status === "compacting") {
        const error = new Error(
          "Wait for compaction to finish before reloading.",
        )
        notice("error", error.message)
        throw error
      }
      try {
        await port.prompt(sessionId, { message: "/reload" })
        notice("info", "Pi extensions and resources reloaded.")
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the reload was refused",
        )
        throw error
      }
    },
    fork: async (entryId) => {
      try {
        return await port.fork(sessionId, entryId)
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the fork was refused",
        )
        throw error
      }
    },
    followUp: async (message) => {
      await sendPrompt(message, [], "followUp")
    },
    abort: async () => {
      try {
        await port.abort(sessionId)
      } catch (error) {
        notice("error", error instanceof Error ? error.message : "the abort was refused")
        throw error
      }
    },
    respond: async (requestId, response) => {
      const askedEpoch = model.epoch
      try {
        await port.respond(sessionId, requestId, response)
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the answer was refused",
        )
        throw error
      }
      /* A successful response is the daemon's acknowledgement that this
         request is no longer pending. Clear the card immediately so a
         missed or delayed snapshot cannot leave it standing. A revive that
         raced the answer starts clean and must not inherit the old dialog. */
      if (model.epoch !== askedEpoch) return
      model = {
        ...model,
        pendingRequests: model.pendingRequests.filter(
          (pending) => pending.id !== requestId,
        ),
      }
      publish()
    },
    configure: async (change) => {
      const compaction = "compact" in change
      const previousStatus = model.status
      if (compaction && previousStatus === "idle") {
        model = { ...model, status: "compacting" }
        publish()
      }
      try {
        await port.configure(sessionId, change)
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the change was refused",
        )
      } finally {
        /* The daemon's snapshots normally take this from compacting to idle.
           If the command never reached it, do not strand the optimistic
           loader locally. */
        if (compaction && model.status === "compacting") {
          model = { ...model, status: previousStatus }
          publish()
          drainAfterCompaction()
        }
      }
    },
    agentInfo: () => port.agentInfo(sessionId),
    seed: async () => {
      const fence = readFence
      const answer = await boundedRead({ read: "recent" }).catch((error: unknown) => {
        notice("error", error instanceof Error ? error.message : "the transcript could not be read")
        return undefined
      })
      if (stopped || fence !== readFence) return
      /* A live snapshot outranks a seed that resolved late. */
      if (confirmed.length > 0 || lastRevision !== -1) return
      const record = (answer ?? {}) as {
        items?: unknown[]
      } & ConversationSnapshot
      if (record.page || (Array.isArray(record.items) && record.items.length > 0)) {
        applySnapshot({ ...record, messages: record.items ?? [] })
        return
      }
      /* Nothing on the record (or none readable): the pull has answered,
         so the skeleton resolves to the empty read-only transcript (h8,
         ledger 255) instead of standing for ever on 'connecting'. */
      if (model.connection === "connecting") {
        model = { ...model, connection: "live" }
        publish()
      }
    },
    notify: (tone, message) => {
      notice(tone, message)
    },
    stop: () => {
      draft.flush()
      stopped = true
      wakeSettledLadders()
      finishPublication()
      invalidateReads()
      forgetHistory()
      if (retryTimer !== null) clearTimeout(retryTimer)
      unsubscribe()
    },
  }
}
