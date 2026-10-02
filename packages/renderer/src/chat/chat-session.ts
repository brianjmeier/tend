/**
 * The chat controller: no React. It reduces one conversation stream into a
 * render model, on the daemon's own discipline — **snapshots are
 * authoritative, progress events are transient paint**.
 *
 * What it reduces is Tend's reading vocabulary (SDK-03): items with roles
 * and parts, deltas keyed on a part, asks whole, the run pill with the
 * program's own busy word, chips, a hand line, the program's description.
 * No program's frame reaches this file; the transport adapter folded it
 * before the daemon ever saw it.
 *
 * Confirmed entries come only from snapshots (and `item` folds, which the
 * next snapshot replaces whole). The live tail is the one mutable thing,
 * rebuilt delta by delta and discarded when its item completes.
 *
 * Three hardenings over the M0 prototype this was promoted from:
 *   - **Identity-stable confirmed entries.** A snapshot re-reduces the whole
 *     row list, but an entry whose source row did not change keeps its
 *     previous object identity, so a memoized row never re-renders for a
 *     snapshot that did not touch it.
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
  TendChatStreamLine,
} from "../../../protocol/src/client"
import { deliveredMail } from "../../../protocol/src/conversation-pages"
import { CONVERSATION_PAINT_BYTES, CONVERSATION_PAINT_MAX_PART_INDEX, CONVERSATION_PAINT_MAX_TOOLS, ConversationReadFailure, CONVERSATION_CONTENT_SEGMENT_BYTES, CONVERSATION_MAX_PARALLEL_READS, CONVERSATION_RENDERER_DETAIL_BYTES, CONVERSATION_RENDERER_HISTORY_BYTES, sameConversationTimeline, type ConversationTimeline, type ConversationRead, type ConversationContentRef, type ConversationContentAnswer, type ConversationWidget } from "../../../protocol/src/conversation-pages"
import { settingOf, textOfItem, type ConversationChip, type ConversationMode, type ConversationPreview, type ConversationProgressEvent, type ConversationSnapshot, type ConversationTranscriptRow } from "../../../protocol/src/conversation-wire"
import type { ConversationAnswer, ConversationAskRequest, ConversationDelta, ConversationItem, ConversationPart, ConversationProgramsAnswer, ConversationSwitch, ProgramDescription, ProgramSetting, UsageLimit } from "../../../tend/src/index"
import { createConversationHistory, type HistoryNavigation, type HistoryRow } from "./conversation-history"
import { createChatDraft } from "./chat-draft"
import { OutgoingMessages, witnessOf, type Delivery, type OutgoingMessage, type Witness } from "./outgoing-messages"
import { ladderDelay } from "../../../protocol/src/backoff"
import type { Timers } from "../../../protocol/src/timers"
import { outputRateOf, providerReplyOf } from "../../../protocol/src/provider-output-rate"

/* ————— the render model ————— */

export type ToolCallView = {
  toolCallId: string
  toolName: string
  args: unknown
  /* running while result is absent; partial output replaces (never appends) */
  partial: string | null
  resultText: string | null
  /* the tool's structured detail — a program's edit tool puts its display diff here */
  details: unknown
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
      /** The turn was stopped by the person: one muted row, never an error. */
      aborted: boolean
      errorMessage: string | null
      omitted?: { bytes: number; lines: number } | null
    }
  /** Mail the daemon delivered into this lane. It rides the transcript as
   *  a user item because words are how an agent hears anything — but it is
   *  not the person speaking, and it never prints as their turn. */
  | { kind: "mail"; key: string; text: string; entryId: string | null; omitted?: { bytes: number; lines: number } | null }
  | { kind: "compaction"; key: string; summary: string }
  /** A line that is Tend's own — the daemon's `note: "system"` row, such as
   *  what a program switch did — printed whole and muted, never as the
   *  program's words. */
  | { kind: "note"; key: string; text: string; switched?: ConversationSwitch }
  | { kind: "receipt"; key: string; label: string; body: string; omitted?: { bytes: number; lines: number } | null }
  | { kind: "tool-result"; key: string; entryId: string | null; tool: ToolCallView }

export type LiveTail = {
  textParts: string[]
  thinkingParts: string[]
  tools: ToolCallView[]
  thinkingOpen: boolean
}

export type ChatStatus = "idle" | "running" | "exited" | "starting"

/** A message the agent has NOT read yet: waiting locally while the program
 *  is busy, or in the program's own queue in one of its declared modes —
 *  a steer (lands in the running turn) or a queued mode (lands after it).
 *  It leaves this list when the program folds it into the transcript as a
 *  user item. */
export type QueuedMessage = {
  key: string
  text: string
  /** The declared mode's id. */
  mode: string
  /** Whether that mode lands after the running turn. */
  queued: boolean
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
  /** The program's own word for an operation that refuses new words
   *  ("compacting"); printed on the run pill, never matched on. */
  busy: string | null
  /** A snapshot has landed for this epoch: `status` is the daemon's fact,
   *  not the client's opening 'starting' (ledger 278). */
  synced: boolean
  /** Some epoch has synced: an epoch reset (a revive, a program switch)
   *  refreshes what is on the page without blanking it. */
  hasSynced: boolean
  epoch: number | null
  /** The visible draft; local edits stay protected until their saved echo. */
  draft: string
  draftVersion: number
  /** The person's sent words, oldest first, as the daemon keeps them: the
   *  composer's ↑ / ↓. */
  sent: readonly string[]
  /** The model the conversation is on, as the program labels it: the
   *  reserved `model` setting's current option, else the program's `model`
   *  chip. Never manufactured. */
  modelName: string | null
  /** The reserved `model` setting's current value (`provider/id`), the
   *  picker's identity for it. */
  modelValue: string | null
  /** The reserved `effort` setting's current value, else the `effort` chip. */
  effort: string | null
  /** The program's chips, replace-whole — the print line's facts. */
  chips: readonly ConversationChip[]
  /** The agent's own hand line. */
  statusLine: string | null
  /** What the program says about itself: settings, commands, chips. */
  program: ProgramDescription
  /** The delivery modes the program's transport declared. */
  modes: readonly ConversationMode[]
  /** Output tokens per second of the last finished reply long enough to
   *  rate, clocked by the agent program at the provider's edge. */
  outputRate: number | null
  entries: ChatEntry[]
  /** User items the program can branch before, in transcript order. */
  forkMessages: { entryId: string; text: string }[]
  live: LiveTail | null
  /** Submitted but unread — the snapshot's queue, copies still in flight,
   *  and busy-held messages; steers before queued ones. */
  queued: QueuedMessage[]
  pendingRequests: ConversationAskRequest[]
  widgets?: readonly ConversationWidget[]
  exit: { code: number | null; reason?: string } | null
  limit: UsageLimit | null
  notices: { key: string; tone: string; message: string }[]
}

/* ————— the program's facts ————— */

export { settingOf }

const choiceOf = (program: ProgramDescription, id: string): { value: string | null; label: string | null } => {
  const setting = settingOf(program, id)
  if (setting === undefined || setting.kind === "action" || setting.value === undefined) return { value: null, label: null }
  if (setting.kind === "text") return { value: setting.value, label: setting.value }
  return { value: setting.value, label: setting.options.find(option => option.value === setting.value)?.label ?? setting.value }
}

/** The declared mode that steers the running turn, and the one that lands
 *  after it — by the transport's `queued` mark, never by a mode's id. */
/** The command id a program declares for reloading its extensions and
 *  resources; `controller.reload()` sends it only when declared. */
export const RELOAD_COMMAND = "reload"

export const steerModeOf = (modes: readonly ConversationMode[]): string | undefined => modes.find(mode => mode.queued !== true)?.id
export const queuedModeOf = (modes: readonly ConversationMode[]): string | undefined => modes.find(mode => mode.queued === true)?.id

const EMPTY_PROGRAM: ProgramDescription = { settings: [], commands: [], chips: [] }

/* ————— reduction helpers ————— */

let keyCounter = 0
const nextKey = (prefix: string): string => `${prefix}-${(keyCounter += 1)}`

const omittedOf = (preview: ConversationPreview | undefined): { bytes: number; lines: number } | null =>
  preview?.omitted === undefined ? null : preview.omitted

const completenessOf = (
  preview: ConversationPreview | undefined,
  content: ConversationContentRef | null = null,
): "complete" | "preview" =>
  preview !== undefined || content !== null ? "preview" : "complete"

type ToolPart = Extract<ConversationPart, { kind: "tool" }>

const toolViewOf = (part: ToolPart, preview: ConversationPreview | undefined): ToolCallView => ({
  toolCallId: part.callId,
  toolName: part.name,
  args: part.input ?? {},
  partial: null,
  resultText: null,
  details: null,
  isError: false,
  done: part.state !== "running",
  omitted: null,
  content: null,
  hasCall: true,
  callCompleteness: completenessOf(preview),
})

const resultToolOf = (
  part: ToolPart,
  preview: ConversationPreview | undefined,
  content: ConversationContentRef | null,
): ToolCallView => ({
  toolCallId: part.callId,
  toolName: part.name,
  args: {},
  partial: null,
  resultText: part.output ?? "",
  details: part.detail ?? null,
  isError: part.state === "failed",
  done: true,
  omitted: omittedOf(preview),
  content,
  hasCall: false,
  resultContent: part.output,
  resultDetails: part.detail,
  resultIsError: part.state === "failed",
  resultCompleteness: completenessOf(preview, content),
})

const applyResult = (
  owner: ToolCallView,
  part: ToolPart,
  preview: ConversationPreview | undefined,
  content: ConversationContentRef | null,
): void => {
  owner.resultText = part.output ?? ""
  owner.details = part.detail ?? null
  owner.isError = part.state === "failed"
  owner.done = true
  owner.omitted = omittedOf(preview)
  owner.content = content
  owner.resultContent = part.output
  owner.resultDetails = part.detail
  owner.resultIsError = part.state === "failed"
  owner.resultCompleteness = completenessOf(preview, content)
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

const adoptLive = (target: ToolCallView, live: ToolCallView): void => {
  target.partial = live.partial
  target.resultText = live.resultText
  target.details = live.details
  target.isError = live.isError
  target.done = live.done
  adoptOptionalResultFacts(target, live)
}

/** The tool result part of a tool item, if it is one. */
const resultPartOf = (item: ConversationItem): ToolPart | undefined =>
  item.role === "tool" ? item.parts.find((part): part is ToolPart => part.kind === "tool") : undefined

const entryFromItem = (
  item: ConversationItem,
  preview: ConversationPreview | undefined,
  key: string,
  entryId: string | null = null,
): ChatEntry | null => {
  switch (item.role) {
    case "user": {
      const text = textOfItem(item)
      const mail = deliveredMail(text)
      if (mail !== undefined) {
        return { kind: "mail", key, text: mail, entryId, omitted: omittedOf(preview) }
      }
      return {
        kind: "user",
        key,
        text,
        imageCount: item.parts.filter(part => part.kind === "image").length,
        local: false,
        entryId,
        omitted: omittedOf(preview),
        ...(preview?.fingerprint === undefined ? {} : { fingerprint: preview.fingerprint }),
        ...(preview?.submittedFingerprint === undefined ? {} : { submittedFingerprint: preview.submittedFingerprint }),
      }
    }
    case "agent": {
      const notes = item.parts.filter((part): part is Extract<ConversationPart, { kind: "note" }> => part.kind === "note")
      const aborted = notes.some(note => note.note === "aborted")
      const error = notes.find(note => note.note !== "aborted")
      return {
        kind: "assistant",
        key,
        textParts: item.parts.flatMap(part => (part.kind === "text" ? [part.text] : [])),
        thinkingParts: item.parts.flatMap(part => (part.kind === "thinking" ? [part.text] : [])),
        tools: item.parts.flatMap(part => (part.kind === "tool" ? [toolViewOf(part, preview)] : [])),
        aborted,
        errorMessage: error?.text ?? null,
        omitted: omittedOf(preview),
      }
    }
    case "tool":
      /* folded into the owning agent entry by reduceRows */
      return null
    case "note": {
      const compaction = item.parts.find(part => part.kind === "note" && part.note === "compaction")
      if (compaction !== undefined && compaction.kind === "note") {
        return compaction.text === "" ? null : { kind: "compaction", key, summary: compaction.text }
      }
      const body = item.parts.flatMap(part => ("text" in part ? [part.text] : [])).join("\n")
      const system = item.parts.find((part): part is Extract<ConversationPart, { kind: "note" }> => part.kind === "note" && (part.note === "system" || part.note === "error"))
      if (system !== undefined) {
        /* Tend's switch note carries the two programs beside its words:
           the renderer draws them as marks, and the words stay whole. */
        return body === "" ? null : { kind: "note", key, text: body, ...(system.switched === undefined ? {} : { switched: system.switched }) }
      }
      return { kind: "receipt", key, label: "Note", body, omitted: omittedOf(preview) }
    }
  }
}

const reduceRows = (
  rows: readonly ConversationTranscriptRow[],
  keyAt: (index: number) => string,
  refAt: (index: number) => ConversationContentRef | undefined = () => undefined,
): ChatEntry[] => {
  const entries: ChatEntry[] = []
  const toolOwners = new Map<string, ToolCallView>()
  rows.forEach((row, index) => {
    const result = resultPartOf(row.item)
    if (result !== undefined) {
      const owner = toolOwners.get(result.callId)
      if (owner !== undefined) {
        /* A deferred result folds under its call like any other: it reads by
           its own head, and says what is still waiting behind it. */
        applyResult(owner, result, row.preview, refAt(index) ?? null)
      } else {
        // Paging and previews can omit a tool call while its result is
        // loaded. Keep that independent item readable by its stable key;
        // reducing again folds it once if the complete owner later arrives.
        entries.push({
          kind: "tool-result",
          key: keyAt(index),
          entryId: row.cursor ?? null,
          tool: resultToolOf(result, row.preview, refAt(index) ?? null),
        })
      }
      return
    }
    const entry = entryFromItem(row.item, row.preview, keyAt(index), row.cursor ?? null)
    if (entry === null) return
    if (entry.kind === "assistant") {
      for (const tool of entry.tools) {
        tool.callContent = refAt(index) ?? null
        tool.callCompleteness = completenessOf(row.preview, tool.callContent)
        toolOwners.set(tool.toolCallId, tool)
      }
    }
    entries.push(entry)
  })
  return entries
}

/* The provider's pace on the last finished reply rides the snapshot's own
   `lastReply` (the neutral fact the daemon folds); the generic
   `ConversationSnapshot` type carries only Tend's reading vocabulary, so it
   is read through a local cast and never widens the wire type. */
const outputRateOfSnapshot = (raw: unknown): number | null => {
  const reply = providerReplyOf(raw)
  return reply === null ? null : outputRateOf(reply)
}

const statusOf = (value: unknown): ChatStatus =>
  value === "running" || value === "exited" || value === "starting" ? value : "idle"

const rowsOf = (value: unknown): ConversationTranscriptRow[] =>
  Array.isArray(value)
    ? value.flatMap((candidate) => {
        if (typeof candidate !== "object" || candidate === null) return []
        const row = candidate as Partial<ConversationTranscriptRow>
        if (typeof row.item !== "object" || row.item === null || !Array.isArray(row.item.parts)) return []
        return [row as ConversationTranscriptRow]
      })
    : []

const forkMessagesOf = (rows: readonly ConversationTranscriptRow[]): ChatModel["forkMessages"] =>
  rows.flatMap((row) => {
    if (row.item.role !== "user" || row.cursor === undefined) return []
    const text = textOfItem(row.item)
    return text === "" ? [] : [{ entryId: row.cursor, text }]
  })

const programOf = (value: unknown): ProgramDescription => {
  if (typeof value !== "object" || value === null) return EMPTY_PROGRAM
  const record = value as Partial<ProgramDescription>
  return {
    ...(typeof record.label === "string" ? { label: record.label } : {}),
    settings: Array.isArray(record.settings) ? record.settings : [],
    commands: Array.isArray(record.commands) ? record.commands : [],
    chips: Array.isArray(record.chips) ? record.chips : [],
    ...(record.detail === undefined ? {} : { detail: record.detail }),
  }
}

const chipsOf = (value: unknown): ConversationChip[] =>
  Array.isArray(value)
    ? value.flatMap((chip) => (typeof chip === "object" && chip !== null && typeof (chip as ConversationChip).label === "string" && typeof (chip as ConversationChip).value === "string" ? [chip as ConversationChip] : []))
    : []

const modesOf = (value: unknown): ConversationMode[] =>
  Array.isArray(value)
    ? value.flatMap((mode) => (typeof mode === "object" && mode !== null && typeof (mode as ConversationMode).id === "string" ? [mode as ConversationMode] : []))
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
    /** One of the program's declared modes. */
    mode?: string
    /** The words as typed, apart from what Tend attached; null keeps none. */
    recall: string | null
  }) => Promise<void> | null
  /** The person's Retry on a failed send: the same words under the same
   *  invocation id walk the ladder again. Resolves on acceptance; rejects
   *  when the ladder is spent again. */
  retryDelivery: (key: string) => Promise<void>
  prompt: (
    message: string,
    /** The words as typed, for the sent history; null keeps none. */
    recall: string | null,
    attachments?: TendUploadedFile[],
    /** steer: hold the words for the agent's next step even while it
     *  waits on a dialog (the status reads idle then). */
    options?: { readonly steer?: boolean },
  ) => Promise<void>
  reload: () => Promise<void>
  fork: (entryId: string) => Promise<{ cancelled: boolean; text: string; id?: string }>
  /** Queue the words for after the running turn, in the program's queued mode. */
  followUp: (message: string, recall: string | null) => Promise<void>
  abort: () => Promise<void>
  respond: (requestId: string, answer: ConversationAnswer) => Promise<void>
  configure: (change: TendChatConfigure) => Promise<boolean>
  /** The machine's programs and the record's current one — a pull-read the
   *  provider menu makes while it is open. */
  programs: (signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  /** A resting session's transcript, pulled once off the durable record —
   *  the stream cannot snapshot what no child holds (S11/D5). Applied only
   *  while nothing live has arrived. */
  seed: () => Promise<void>
  /** A panel-side refusal joining the same notice channel the stream feeds. */
  notify: (tone: string, message: string) => void
  stop: () => void
}

export type ChatControllerOptions = {
  /** The reconnect ladder, the delivery retries and the draft's quiet
   *  window wait on these. */
  timers: Timers
  /** Each sent message's invocation id, drawn once and carried by every
   *  attempt. */
  mintId: () => string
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

/** The reserved setting id for the program's station rewrite. */
export const COMPACT_SETTING = "compact"

/** One live tail part, as the deltas build it. */
type LivePart = { kind: "text" | "thinking"; text: string; open: boolean } | { kind: "tool"; callId: string }

export const createChatController = (
  port: TendChatPort,
  sessionId: string,
  options: ChatControllerOptions,
): ChatController => {
  const timers = options.timers
  const schedule =
    options.schedule ??
    (typeof requestAnimationFrame === "function"
      ? (run: () => void) => requestAnimationFrame(() => run())
      : (run: () => void) => timers.setTimeout(run, 16))

  let model: ChatModel = {
    connection: "connecting",
    status: "starting",
    busy: null,
    synced: false,
    hasSynced: false,
    epoch: null,
    draft: "",
    draftVersion: 0,
    sent: [],
    modelName: null,
    modelValue: null,
    effort: null,
    chips: [],
    statusLine: null,
    program: EMPTY_PROGRAM,
    modes: [],
    outputRate: null,
    entries: [],
    forkMessages: [],
    live: null,
    queued: [],
    pendingRequests: [],
    widgets: [],
    exit: null,
    limit: null,
    notices: [],
  }
  /* Entries appended from `item` folds since the last snapshot; the next
     snapshot replaces confirmed + folded together. */
  const history = createConversationHistory()
  const utf8 = new TextEncoder()
  let historyRows: HistoryRow[] = []
  let sourceKeys = new Map<string, string>()
  /* Entries read back whole, by the content they replaced: a content id is
     scoped to its revision, so a rewritten row never wears a stale body. */
  const completed = new Map<string, { item: ConversationItem; bytes: number }>()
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
  const outgoing = new OutgoingMessages(options.mintId)
  /** Snapshot confirmations whose `item` events have not arrived yet. */
  const confirmedAhead = new Map<string, number>()
  /* A busy program is a client-side admission boundary: words remain
     visible here until the daemon can accept them as its ordinary queue. */
  let whileBusy: OutgoingMessage[] = []
  let drainingBusy = false
  /** Changes still in flight: words wait for them, so they never reach a
   *  program that is being replaced (a switch) or reconfigured. */
  let configuring = 0
  /* The live tail's parts, keyed on the part index the deltas name. */
  let liveParts: (LivePart | undefined)[] | null = null
  let liveBytes = 0
  let foldedBytes = 0
  const liveTools = new Map<string, ToolCallView>()
  /* Identity stability: the previous snapshot's entries by index, with the
     serialized source that produced each. */
  let entryCache: { sourceKey: string; source: string; entry: ChatEntry }[] = []
  let lastRevision = -1
  let reconcilePending = false
  let stopped = false

  const isQueuedMode = (mode: string | undefined): boolean =>
    mode !== undefined && model.modes.some(declared => declared.id === mode && declared.queued === true)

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
      const sleeper = { isOver, wake: () => { timers.clearTimeout(timer); sleepers.delete(sleeper); resolve() } }
      const timer = timers.setTimeout(sleeper.wake, ms)
      sleepers.add(sleeper)
    })
  const wakeSettledLadders = (): void => {
    for (const sleeper of sleepers) if (sleeper.isOver()) sleeper.wake()
  }

  const liveTail = (): LiveTail | null => {
    if (liveParts === null) return null
    const tools: ToolCallView[] = []
    const textParts: string[] = []
    const thinkingParts: string[] = []
    let thinkingOpen = false
    for (const part of liveParts) {
      if (part === undefined) continue
      if (part.kind === "text") textParts.push(part.text)
      else if (part.kind === "thinking") { thinkingParts.push(part.text); if (part.open) thinkingOpen = true }
      else if (part.kind === "tool") {
        const tool = liveTools.get(part.callId)
        if (tool !== undefined) tools.push(tool)
      }
    }
    return { textParts, thinkingParts, tools, thinkingOpen }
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
      live: liveTail(),
      queued: outgoing.queue(isQueuedMode),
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
  const witnessIn = (held: { fingerprint?: string; submittedFingerprint?: string } | undefined): Witness | undefined =>
    held === undefined || (held.fingerprint === undefined && held.submittedFingerprint === undefined) ? undefined : {
      ...(held.fingerprint === undefined ? {} : { whole: held.fingerprint }),
      ...(held.submittedFingerprint === undefined ? {} : { submitted: held.submittedFingerprint }),
    }

  /** What names a user's turn across projections: ONE namespace, whichever
   *  way the turn arrived. The same item can be carried whole by a
   *  snapshot and shaped in its progress envelope — the witness the daemon
   *  sends and the witness of the words it sent whole are the same value, so
   *  bookkeeping must never hold one of each. */
  const nameOf = (entry: ChatEntry): string =>
    entry.kind === "user" ? entry.fingerprint ?? witnessOf(entry.text) : entry.key
  const countUser = (entries: readonly ChatEntry[], name: string): number =>
    entries.filter((entry) => entry.kind === "user" && nameOf(entry) === name).length

  /** Re-reduce the whole list, reusing the previous entry object wherever
   *  the source row is byte-identical — frozen rows keep identity. */
  const reduceConfirmed = (
    rows: readonly ConversationTranscriptRow[],
    keys?: string[],
    refs?: Array<ConversationContentRef | undefined>,
  ): ChatEntry[] => {
    const nextCache: { sourceKey: string; source: string; entry: ChatEntry }[] = []
    const reduced = reduceRows(
      rows,
      // User rows can acquire a durable cursor after outgoing confirmation.
      // Keep their source slot so that enrichment does not remount the row.
      (index) => keys?.[index] ?? (rows[index]!.item.role !== "user" && rows[index]!.cursor !== undefined
        ? `entry-${rows[index]!.cursor}` : `m${index}`),
      (index) => refs?.[index],
    )
    /* reduceRows folds tool results, so entry indices do not line up with
       row indices — cache on the reduced list instead. */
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
      const held = row.message as ConversationTranscriptRow
      const { preview: _preview, ...rest } = held
      return { ...row, message: { ...rest, item: whole.item }, metadata }
    })
    const rows = historyRows.map(row => row.message as ConversationTranscriptRow)
    confirmed = reduceConfirmed(
      rows,
      historyRows.map(row => row.metadata.key),
      historyRows.map(row => row.metadata.content),
    )
    updateHistoryModel()
  }

  /* The model and the effort the composer wears come from the reserved
     settings alone; a chip's label is the program's own words and is
     matched on by nothing here. */
  const applyProgramFacts = (program: ProgramDescription, chips: readonly ConversationChip[]): void => {
    const chosenModel = choiceOf(program, "model")
    const chosenEffort = choiceOf(program, "effort")
    model = {
      ...model,
      program,
      chips,
      modelName: chosenModel.label,
      modelValue: chosenModel.value,
      effort: chosenEffort.value,
    }
  }

  const applySnapshot = (raw: unknown, streamBaseline = false): void => {
    if (stopped || protocolFailed) return
    consecutiveFailures = 0
    const state = (raw ?? {}) as Partial<ConversationSnapshot>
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
    /* Snapshot authority is total: an absent row list is an empty one (the
       M0 lesson — a partial snapshot must wipe, not linger). */
    const previousConfirmed = confirmed
    const previousFolded = folded
    const rows = rowsOf(state.items)
    if (state.page) {
      try {
        history.merge(state.page, rows, state.revision ?? 0)
        reduceHistory()
      } catch (error) {
        notice("error", error instanceof Error ? error.message : "The conversation page could not be loaded")
        return
      }
    } else {
      confirmed = reduceConfirmed(rows)
    }
    folded = []
    foldedBytes = 0
    const status = statusOf(state.status)
    const busy = typeof state.busy === "string" ? state.busy : null
    // Idle and reconnect snapshots recover events that may never arrive.
    // They cannot leave debt to consume a later identical user's message.
    if (status !== "running" || streamBaseline) confirmedAhead.clear()
    if (typeof state.revision === "number") lastRevision = state.revision
    reconcilePending = false

    {
      /* Only newly confirmed rows release outgoing custody, regardless of
         agent status. A draft save or a repeated historical message is not
         evidence that a pending prompt disappeared or was delivered. */
      /* Counted by what names the turn, so a page that carried it head-first
         still points at the same item. */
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
        /* A copy the snapshot confirmed whose `item` had NOT folded it yet
           is the program's own coming event: remembered so that event does
           not fold it a second time (and nothing else is mistaken for it). */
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
    const modes = modesOf(state.modes)
    model = { ...model, modes }
    outgoing.observeQueue(Array.isArray(state.queue) ? state.queue : [], isQueuedMode)
    if (status !== "running") {
      liveParts = null
      liveTools.clear()
    }
    applyProgramFacts(programOf(state.program), chipsOf(state.chips))
    model = {
      ...model,
      connection: model.connection === "over" ? "over" : "live",
      status,
      busy,
      synced: true,
      hasSynced: true,
      interrupted: status === "running" && (model.interrupted === true || state.progressInterrupted === true),
      details: state.page?.details ?? [],
      controlsDeferred: state.page?.details?.some(detail => ["draft", "queue", "pendingRequests"].includes(detail.field)) === true,
      epoch: typeof state.epoch === "number" ? state.epoch : model.epoch,
      draft: draft.value,
      draftVersion: draft.version,
      sent: state.page?.details?.some(detail => detail.field === "sent") === true
        ? model.sent
        : Array.isArray(state.sent) ? state.sent.filter((entry): entry is string => typeof entry === "string") : [],
      statusLine: typeof state.statusLine === "string" ? state.statusLine : null,
      outputRate: outputRateOfSnapshot((state as { lastReply?: unknown }).lastReply),
      forkMessages: forkMessagesOf(rows),
      pendingRequests: Array.isArray(state.pendingRequests)
        ? state.pendingRequests.filter((ask): ask is ConversationAskRequest => typeof ask === "object" && ask !== null && typeof ask.requestId === "string")
        : [],
      widgets: Array.isArray(state.widgets) ? state.widgets : [],
      exit: state.exit ?? null,
      limit: state.limit ?? null,
    }
    updateHistoryModel()
    if (model.interrupted || status !== "running") { liveParts = null; liveBytes = 0; liveTools.clear() }
    publish()
    if (busy === null) drainWhileBusy()
    const sentDetail = state.page?.details?.find(detail => detail.field === "sent")
    if (sentDetail !== undefined) void readSentWhole(sentDetail.content)
  }

  /** A history past the snapshot's control budget arrives as a reference:
   *  read it whole, so ↑ / ↓ never walk a stale list. */
  const readSentWhole = async (reference: ConversationContentRef): Promise<void> => {
    try {
      const segments: string[] = []
      let offset: number | null = 0
      while (offset !== null) {
        const page = await readContent(reference, offset)
        segments.push(page.text)
        offset = page.nextOffset
      }
      const parsed = JSON.parse(segments.join("")) as unknown
      if (!Array.isArray(parsed) || !parsed.every((entry): entry is string => typeof entry === "string")) throw new Error("it is not a list of messages")
      if (model.details?.some(detail => detail.field === "sent" && detail.content.id === reference.id) !== true) return
      model = { ...model, sent: parsed }
      publish()
    } catch (error) {
      notice("error", `Your sent messages could not be loaded for ↑ / ↓: ${error instanceof Error ? error.message : "the read failed"}.`)
    }
  }

  const resetForEpoch = (epoch: number): void => {
    invalidateReads()
    forgetHistory()
    liveBytes = 0
    foldedBytes = 0
    model = { ...model, history: undefined, contentRefs: {}, details: [], controlsDeferred: false, interrupted: false }
    confirmed = []
    folded = []
    outgoing.changeEpoch(new Set(whileBusy.map(queued => queued.key)))
    confirmedAhead.clear()
    liveParts = null
    liveTools.clear()
    entryCache = []
    lastRevision = -1
    /* The previous child's facts are history too: a revived program says
       its own description and chips before it wears any. */
    model = { ...model, epoch, synced: false, modelName: null, modelValue: null, effort: null, chips: [], program: EMPTY_PROGRAM, outputRate: null, widgets: [], exit: null, limit: null, forkMessages: [], pendingRequests: [] }
    publish()
  }

  const interruptPaint = (): void => {
    liveParts = null
    liveBytes = 0
    liveTools.clear()
    model = { ...model, interrupted: true }
    publish()
  }

  const liveToolOf = (part: ToolPart): ToolCallView => {
    const standing = liveTools.get(part.callId)
    if (standing !== undefined) return standing
    if (liveTools.size >= CONVERSATION_PAINT_MAX_TOOLS) throw new RangeError("too many live tools")
    const view = toolViewOf(part, undefined)
    view.done = false
    view.callCompleteness = "complete"
    liveTools.set(part.callId, view)
    return view
  }

  /** One delta on the open item: `open` places a part at its index (an
   *  open on a standing tool part replaces its output — a cumulative
   *  partial), `append` grows a text or thinking part, `close` ends one — a
   *  tool with its result. */
  const applyDelta = (delta: ConversationDelta): void => {
    const index = delta.part
    const growth = delta.op === "append" ? utf8.encode(delta.text).byteLength : delta.op === "open" ? utf8.encode(JSON.stringify(delta.body)).byteLength : 0
    if (!Number.isSafeInteger(index) || index < 0 || index > CONVERSATION_PAINT_MAX_PART_INDEX || liveBytes + growth > CONVERSATION_PAINT_BYTES) {
      interruptPaint()
      reconcile()
      return
    }
    liveBytes += growth
    const toolPart = delta.op !== "append" && delta.body?.kind === "tool" ? delta.body : undefined
    /* A tool the transcript already owns (its call folded under an agent
       turn) keeps painting there: its execution never opens a second tail. */
    const inTail = liveParts !== null && liveParts.some(part => part !== undefined && part.kind === "tool" && part.callId === toolPart?.callId)
    if (toolPart !== undefined && liveTools.has(toolPart.callId) && !inTail) {
      const tool = liveTools.get(toolPart.callId)!
      if (delta.op === "open") {
        tool.partial = toolPart.output ?? null
      } else {
        applyResult(tool, toolPart, undefined, null)
        tool.partial = null
      }
      refreshFoldedOwning(toolPart.callId)
      publish()
      return
    }
    if (liveParts === null) liveParts = []
    const parts = liveParts
    try {
      switch (delta.op) {
        case "open": {
          const body = delta.body
          if (body.kind === "tool") {
            const tool = liveToolOf(body)
            tool.args = body.input ?? {}
            tool.toolName = body.name
            if (body.state === "running") tool.partial = body.output ?? null
            else applyResult(tool, body, undefined, null)
            parts[index] = { kind: "tool", callId: body.callId }
          } else if (body.kind === "text" || body.kind === "thinking") {
            parts[index] = { kind: body.kind, text: body.text, open: true }
          }
          break
        }
        case "append": {
          const part = parts[index]
          if (part === undefined) parts[index] = { kind: "text", text: delta.text, open: true }
          else if (part.kind !== "tool") part.text += delta.text
          break
        }
        case "close": {
          const part = parts[index]
          const body = delta.body
          if (body?.kind === "tool") {
            const tool = liveToolOf(body)
            applyResult(tool, body, undefined, null)
            tool.partial = null
            if (part === undefined) parts[index] = { kind: "tool", callId: body.callId }
          } else if (part !== undefined && part.kind !== "tool") {
            if (body !== undefined && (body.kind === "text" || body.kind === "thinking")) part.text = body.text
            part.open = false
          }
          break
        }
      }
    } catch {
      interruptPaint()
      reconcile()
      return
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
          adoptLive(tool, live)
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
    timers,
    options.draftDebounceMs,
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
      recall: message.recall,
    })
    outgoing.accept(message, epoch)
  }

  const rungDelay = (rung: number): number =>
    options.deliveryRetryDelayMs ?? ladderDelay(CHAT_DELIVERY_RETRY_DELAYS_MS, rung)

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
    recall: string | null,
    attachments: readonly TendUploadedFile[] = [],
    mode?: string,
    consumeDraft?: number,
  ): Promise<void> | null => {
    if (consumeDraft !== undefined && consumeDraft !== draft.version) return null
    const refuse = (reason: string): never => {
      if (consumeDraft === undefined) notice("error", reason)
      throw new Error(reason)
    }
    if (model.controlsDeferred) refuse("Current controls exceed the view budget and cannot be edited here")
    if (stopped) refuse("This conversation is no longer open.")
    if (message.trim() === "" && attachments.length === 0) refuse("A prompt needs words or an attachment.")
    const busy = model.busy !== null
    /* Held words land after the busy operation in the program's queued mode,
       or as a plain prompt when it declares none. Words typed before the
       conversation syncs, or while a change is in flight, wait as sent. */
    const isHeld = busy || configuring > 0 || (consumeDraft !== undefined && !model.synced)
    const receipt = outgoing.add(nextKey("u"), message, recall, attachments, busy ? queuedModeOf(model.modes) : mode, busy)
    if (isHeld) whileBusy.push(receipt)
    if (consumeDraft !== undefined) draft.edit("")
    publishNow()
    return isHeld ? Promise.resolve() : deliver(receipt)
  }

  const isHolding = (): boolean => model.busy !== null || configuring > 0 || !model.synced

  /** A conversation lost before it ever synced cannot take what waited for
   *  it: those words stand as not delivered, with Retry, never held unseen. */
  const failUnsyncedHolds = (): void => {
    if (model.synced || whileBusy.length === 0) return
    for (const held of whileBusy) outgoing.failed(held, new Error("The conversation did not connect."))
    whileBusy = []
    publishNow()
  }

  const drainWhileBusy = (): void => {
    if (stopped || drainingBusy || isHolding() || whileBusy.length === 0) return
    drainingBusy = true
    void (async () => {
      while (!stopped && !isHolding()) {
        const queued = whileBusy.shift()
        if (queued === undefined) break
        queued.delivery = "sending"
        publishNow()
        // A queued prompt starts an idle agent too. The daemon, not a stale
        // local status, decides whether to start or queue it.
        await deliver(queued).catch(() => {})
      }
    })().finally(() => {
      drainingBusy = false
      if (whileBusy.length > 0) drainWhileBusy()
    })
  }

  const foldEntry = (entry: ChatEntry): boolean => {
    foldedBytes += utf8.encode(JSON.stringify(entry)).byteLength
    if (foldedBytes > CONVERSATION_PAINT_BYTES) {
      folded = []
      foldedBytes = 0
      interruptPaint()
      reconcile()
      return false
    }
    folded = [...folded, entry]
    return true
  }

  const applyItem = (item: ConversationItem, preview: ConversationPreview | undefined): void => {
    let confirmedKey: string | undefined
    if (item.role === "user") {
      /* Consume snapshot-ahead evidence first: a delayed event for an
         earlier message must not claim a newer identical submission. */
      const text = textOfItem(item)
      const identity = preview?.fingerprint ?? witnessOf(text)
      const ahead = confirmedAhead.get(identity) ?? 0
      if (ahead > 0) {
        if (ahead === 1) confirmedAhead.delete(identity)
        else confirmedAhead.set(identity, ahead - 1)
        return
      }
      confirmedKey = outgoing.confirm(text, witnessIn(preview))?.key
    }
    if (item.role === "agent") {
      liveParts = null
      /* keep running tools painting until their execution ends */
    }
    const result = resultPartOf(item)
    if (result !== undefined) {
      const owner = liveTools.get(result.callId)
      if (owner !== undefined) {
        applyResult(owner, result, preview, null)
        owner.partial = null
        refreshFoldedOwning(result.callId)
      } else {
        foldEntry({ kind: "tool-result", key: nextKey("f"), entryId: null, tool: resultToolOf(result, preview, null) })
      }
      publish()
      return
    }
    const entry = entryFromItem(item, preview, confirmedKey ?? nextKey("f"))
    if (entry !== null) {
      if (entry.kind === "assistant") {
        for (const tool of entry.tools) {
          const seen = liveTools.get(tool.toolCallId)
          if (seen !== undefined) adoptLive(tool, seen)
          else tool.done = false
          liveTools.set(tool.toolCallId, tool)
        }
      }
      if (!foldEntry(entry)) return
    }
    publish()
  }

  const applyEvent = (event: ConversationProgressEvent): void => {
    if (event.kind === "interrupted") {
      interruptPaint()
      reconcile()
      return
    }
    /* An interruption is a lost footing, not a lost turn: the paint stays
       dark only until an item is whole again — the interrupted one ending
       (its `item` carries it entire, and folds it), or the next one
       starting, because from its first delta the live tail has no hole in
       it. */
    if (model.interrupted) {
      const whole = event.kind === "item" || (event.kind === "delta" && event.delta.op === "open" && liveParts === null)
      if (!whole) {
        if (event.kind !== "status" && event.kind !== "settled") return
      } else {
        liveBytes = 0
        model = { ...model, interrupted: false }
      }
    }
    switch (event.kind) {
      case "status": {
        const busy = event.busy ?? null
        model = { ...model, status: event.status, busy }
        if (event.status !== "running") { liveParts = null; liveTools.clear() }
        publish()
        if (busy === null) drainWhileBusy()
        break
      }
      case "settled":
        /* The snapshot that follows is authoritative; keep painting until then. */
        break
      case "item":
        applyItem(event.item, event.preview)
        break
      case "delta":
        applyDelta(event.delta)
        break
      case "request":
        model = { ...model, pendingRequests: [...model.pendingRequests.filter(ask => ask.requestId !== event.ask.requestId), event.ask] }
        publish()
        break
      case "answered":
        model = { ...model, pendingRequests: model.pendingRequests.filter(ask => ask.requestId !== event.requestId) }
        publish()
        break
      case "statusLine":
        model = { ...model, statusLine: event.text }
        publish()
        break
      case "chips":
        applyProgramFacts(model.program, event.chips)
        publish()
        break
      case "draft":
        // An explicit return to the editor releases the matching outgoing copy.
        outgoing.confirm(event.text)
        publish()
        break
      case "queue":
        outgoing.observeQueue(event.queued, isQueuedMode)
        publish()
        break
      case "exited":
        model = { ...model, status: "exited", busy: null, exit: { code: event.code, ...(event.reason === undefined ? {} : { reason: event.reason }) }, pendingRequests: [] }
        liveParts = null
        liveTools.clear()
        publish()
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

  const boundedPrograms = async (signal?: AbortSignal): Promise<ConversationProgramsAnswer> => {
    if (stopped) throw new Error("The conversation is closed")
    const read = new AbortController()
    const abort = () => read.abort(signal?.reason)
    reads.add(read)
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
    try {
      read.signal.throwIfAborted()
      return await port.programs(sessionId, read.signal)
    } finally {
      signal?.removeEventListener("abort", abort)
      reads.delete(read)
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
        const record = (answer ?? {}) as { held?: boolean } & Partial<ConversationSnapshot>
        if (record.held !== true) return
        if (model.epoch !== askedEpoch || record.epoch !== askedEpoch) return
        if (typeof record.revision === "number" && record.revision < lastRevision) {
          return
        }
        /* Only a live tail this snapshot supersedes costs the paint its
           footing; a resync with nothing in flight is not an interruption. */
        applySnapshot({ ...record, progressInterrupted: record.status === "running" && liveParts !== null })
      })
      .catch((error: unknown) => {
        reconcilePending = false
        if (!stopped && fence === readFence) notice("error", error instanceof Error ? error.message : "The recent conversation page could not be read")
      })
  }

  let unsubscribe: () => void = () => {}
  let retryTimer: unknown = null
  let consecutiveFailures = 0
  let awaitingStreamBaseline = false
  const reconnectDelay = (): number =>
    options.reconnectDelayMs ??
    ladderDelay(CHAT_RECONNECT_DELAYS_MS, consecutiveFailures - 1)
  const handlers = {
    onLine: (line: TendChatStreamLine) => {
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
          applyEvent(line.event)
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
      if (retryTimer !== null) { timers.clearTimeout(retryTimer); retryTimer = null }
      unsubscribe()
      model = { ...model, connection: "lost" }
      failUnsyncedHolds()
      notice("error", detail)
    },
    onClosed: () => {
      if (protocolFailed || stopped || model.connection === "over" || retryTimer !== null) return
      draft.disconnect()
      consecutiveFailures += 1
      if (consecutiveFailures >= CHAT_RECONNECT_ERROR_AFTER) {
        model = { ...model, connection: "lost" }
        failUnsyncedHolds()
        publish()
      }
      /* A brief network or daemon hand-off is ordinary: retry immediately,
         then back off. The transcript remains usable, and only a sustained
         outage earns the visible lost state. */
      retryTimer = timers.setTimeout(() => {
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
    if (typeof parsed !== "object" || parsed === null || !Array.isArray((parsed as ConversationItem).parts)) throw new Error("The entry could not be read as an item")
    completed.set(reference.id, { item: parsed as ConversationItem, bytes: reference.byteLength })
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
        const answer = await boundedRead({ read: direction, cursor }) as Partial<ConversationSnapshot>
        if (stopped || fence !== readFence) return
        if (!answer.page || !sameConversationTimeline(timeline, answer.page.timeline)) throw new Error("The conversation changed while history was loading")
        history.merge(answer.page, rowsOf(answer.items), answer.revision ?? 0)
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
    submit: ({ draftVersion, message, attachments, mode, recall }) =>
      sendPrompt(message, recall, attachments, mode ?? (model.status === "running" ? steerModeOf(model.modes) : undefined), draftVersion),
    retryDelivery: async (key) => {
      const message = stopped ? undefined : outgoing.retry(key)
      if (message === undefined) return
      publishNow()
      await deliver(message)
    },
    prompt: async (message, recall, attachments, options) => {
      await sendPrompt(message, recall, attachments, model.status === "running" || options?.steer === true ? steerModeOf(model.modes) : undefined)
    },
    reload: async () => {
      /* A program's commands are its own slash words, sent as a prompt of
         `/<id>` the way the palette sends every one of them; a reload is
         the command the program declares as `reload`, and a program that
         declares none is not sent a sentence it would read as the
         person's words. */
      const declared = model.program.commands.find(command => command.id === RELOAD_COMMAND)
      if (declared === undefined) {
        const error = new Error("The program declares no reload command.")
        notice("error", error.message)
        throw error
      }
      if (model.status === "running") {
        const error = new Error("Reload after the current run settles.")
        notice("error", error.message)
        throw error
      }
      if (model.busy !== null) {
        const error = new Error(`Wait for the program to finish ${model.busy} before reloading.`)
        notice("error", error.message)
        throw error
      }
      try {
        await port.prompt(sessionId, { message: `/${declared.id}`, recall: null })
        notice("info", "The program was asked to reload its extensions and resources.")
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
    followUp: async (message, recall) => {
      await sendPrompt(message, recall, [], queuedModeOf(model.modes))
    },
    abort: async () => {
      try {
        await port.abort(sessionId)
      } catch (error) {
        notice("error", error instanceof Error ? error.message : "the abort was refused")
        throw error
      }
    },
    respond: async (requestId, answer) => {
      const askedEpoch = model.epoch
      try {
        await port.respond(sessionId, requestId, answer)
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
          (pending) => pending.requestId !== requestId,
        ),
      }
      publish()
    },
    configure: async (change) => {
      const compaction = change.setting === COMPACT_SETTING
      configuring += 1
      const previousBusy = model.busy
      if (compaction && previousBusy === null && model.status === "idle") {
        /* The optimistic run pill, until the program speaks its own word. */
        model = { ...model, busy: settingOf(model.program, COMPACT_SETTING)?.label ?? "compacting" }
        publish()
      }
      let accepted = false
      try {
        await port.configure(sessionId, change)
        accepted = true
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the change was refused",
        )
      } finally {
        /* The daemon's snapshots normally take this from busy to idle. If
           the command never reached it, do not strand the optimistic loader
           locally. */
        if (compaction && model.busy !== null && previousBusy === null) {
          model = { ...model, busy: previousBusy }
          publish()
          drainWhileBusy()
        }
        configuring -= 1
        drainWhileBusy()
      }
      return accepted
    },
    seed: async () => {
      const fence = readFence
      const answer = await boundedRead({ read: "recent" }).catch((error: unknown) => {
        notice("error", error instanceof Error ? error.message : "the transcript could not be read")
        return undefined
      })
      if (stopped || fence !== readFence) return
      /* A live snapshot outranks a seed that resolved late. */
      if (confirmed.length > 0 || lastRevision !== -1) return
      const record = (answer ?? {}) as Partial<ConversationSnapshot>
      if (record.page || (Array.isArray(record.items) && record.items.length > 0)) {
        applySnapshot(record)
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
    programs: (signal) => boundedPrograms(signal),
    stop: () => {
      draft.flush()
      stopped = true
      wakeSettledLadders()
      finishPublication()
      invalidateReads()
      forgetHistory()
      if (retryTimer !== null) timers.clearTimeout(retryTimer)
      unsubscribe()
    },
  }
}
