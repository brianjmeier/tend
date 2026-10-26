
import type {
  TendUploadedFile,
  TendChatConfigure,
  TendChatPort,
  TendChatStreamLine,
} from "../../../protocol/src/client"
import type { Said, SentTurn } from "../../../protocol/src/conversation-pages"
import { CONVERSATION_PAINT_BYTES, CONVERSATION_PAINT_MAX_PART_INDEX, CONVERSATION_PAINT_MAX_TOOLS, ConversationReadFailure, CONVERSATION_CONTENT_SEGMENT_BYTES, CONVERSATION_MAX_PARALLEL_READS, CONVERSATION_RENDERER_DETAIL_BYTES, CONVERSATION_RENDERER_HISTORY_BYTES, sameConversationTimeline, type ConversationTimeline, type ConversationRead, type ConversationContentRef, type ConversationContentAnswer, type ConversationWidget } from "../../../protocol/src/conversation-pages"
import { settingOf, textOfItem, turnOfRow, type ConversationChip, type ConversationPreview, type ConversationProgressEvent, type ConversationSnapshot, type ConversationTranscriptRow } from "../../../protocol/src/conversation-wire"
import type { ConversationAnswer, ConversationAskRequest, ConversationDelta, ConversationForkAnswer, ConversationItem, ConversationPart, ConversationProgramsAnswer, ConversationSwitch, ConversationWithdrawn, MessageDelivery, ProgramDescription, ProgramSetting, UsageLimit } from "../../../tend/src/index"
import { createConversationHistory, type HistoryNavigation, type HistoryRow } from "./conversation-history"
import { createChatDraft } from "./chat-draft"
import { OutgoingMessages, witnessOf, type Anchor, type Delivery, type OutgoingMessage, type Witness } from "./outgoing-messages"
import { ladderDelay } from "../../../protocol/src/backoff"
import { isSustainedAway, isTransientFailure } from "../../../protocol/src/connection-state"
import type { Clock } from "../../../protocol/src/clock"
import { outputRateOf, providerReplyOf } from "../../../protocol/src/provider-output-rate"


export type ToolCallView = {
  toolCallId: string
  toolName: string
  args: unknown
  partial: string | null
  resultText: string | null
  details: unknown
  isError: boolean
  done: boolean
  omitted: { bytes: number; lines: number } | null
  content: ConversationContentRef | null
  hasCall?: boolean
  callCompleteness?: "complete" | "preview"
  inputCompleteness?: "complete" | "preview"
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
      turn: SentTurn
      local: boolean
      entryId: string | null
      delivery?: Delivery
      deliveryError?: string
      omitted?: { bytes: number; lines: number } | null
      fingerprint?: string
      submittedFingerprint?: string
      /** When the program recorded the turn (ISO); absent until it has. */
      at?: string
    }
  | {
      kind: "assistant"
      key: string
      textParts: string[]
      thinkingParts: string[]
      tools: ToolCallView[]
      aborted: boolean
      errorMessage: string | null
      omitted?: { bytes: number; lines: number } | null
      at?: string
    }
  | { kind: "said"; key: string; said: Said; entryId: string | null; omitted?: { bytes: number; lines: number } | null; at?: string }
  | { kind: "compaction"; key: string; summary: string }
  | { kind: "restart"; key: string }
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

export type QueuedMessage = {
  key: string
  text: string
  queued: MessageDelivery
  delivery?: Delivery
  deliveryError?: string
  turn: SentTurn
  said?: Said
}

export type ChatModel = {
  history?: HistoryNavigation & { loading: boolean; bytes: number; timeline?: ConversationTimeline }
  contentRefs?: Record<string, ConversationContentRef>
  details?: Array<{ field: string; content: ConversationContentRef }>
  controlsDeferred?: boolean
  interrupted?: boolean
  connection: "connecting" | "live" | "lost" | "over"
  status: ChatStatus
  busy: string | null
  synced: boolean
  hasSynced: boolean
  epoch: number | null
  draft: string
  draftVersion: number
  sent: readonly string[]
  modelName: string | null
  modelValue: string | null
  effort: string | null
  chips: readonly ConversationChip[]
  statusLine: string | null
  program: ProgramDescription
  outputRate: number | null
  entries: ChatEntry[]
  forkMessages: { entryId: string; text: string; words: string }[]
  live: LiveTail | null
  queued: QueuedMessage[]
  steers: boolean
  pendingRequests: ConversationAskRequest[]
  widgets?: readonly ConversationWidget[]
  exit: { code: number | null; reason?: string } | null
  limit: UsageLimit | null
  notices: { key: string; tone: string; message: string }[]
}


export { settingOf }

const choiceOf = (program: ProgramDescription, id: string): { value: string | null; label: string | null } => {
  const setting = settingOf(program, id)
  if (setting === undefined || setting.kind === "action" || setting.value === undefined) return { value: null, label: null }
  if (setting.kind === "text") return { value: setting.value, label: setting.value }
  return { value: setting.value, label: setting.options.find(option => option.value === setting.value)?.label ?? setting.value }
}

export const RELOAD_COMMAND = "reload"

const EMPTY_PROGRAM: ProgramDescription = { settings: [], commands: [], chips: [] }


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
  details: part.detail ?? null,
  isError: false,
  done: part.state !== "running",
  omitted: null,
  content: null,
  hasCall: true,
  callCompleteness: part.inputCompleteness === "preview" ? "preview" : completenessOf(preview),
  inputCompleteness: part.inputCompleteness ?? "complete",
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

const resultPartOf = (item: ConversationItem): ToolPart | undefined =>
  item.role === "tool" ? item.parts.find((part): part is ToolPart => part.kind === "tool") : undefined

const atOf = (item: ConversationItem): { at?: string } => (item.at === undefined ? {} : { at: item.at })

const entryFromRow = (
  row: ConversationTranscriptRow,
  key: string,
  entryId: string | null,
): ChatEntry | null => {
  const { item, preview } = row
  switch (item.role) {
    case "user": {
      if (row.said !== undefined) {
        return { kind: "said", key, said: row.said, entryId, omitted: omittedOf(preview), ...atOf(item) }
      }
      const text = textOfItem(item)
      return {
        kind: "user",
        key,
        text,
        imageCount: item.parts.filter(part => part.kind === "image").length,
        turn: turnOfRow(row),
        local: false,
        entryId,
        omitted: omittedOf(preview),
        ...(preview?.fingerprint === undefined ? {} : { fingerprint: preview.fingerprint }),
        ...(preview?.submittedFingerprint === undefined ? {} : { submittedFingerprint: preview.submittedFingerprint }),
        ...atOf(item),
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
        ...atOf(item),
      }
    }
    case "tool":
      return null
    case "note": {
      if (item.parts.some(part => part.kind === "note" && part.note === "restart")) return { kind: "restart", key }
      const compaction = item.parts.find(part => part.kind === "note" && part.note === "compaction")
      if (compaction !== undefined && compaction.kind === "note") {
        return compaction.text === "" ? null : { kind: "compaction", key, summary: compaction.text }
      }
      const body = item.parts.flatMap(part => ("text" in part ? [part.text] : [])).join("\n")
      const system = item.parts.find((part): part is Extract<ConversationPart, { kind: "note" }> => part.kind === "note" && (part.note === "system" || part.note === "error"))
      if (system !== undefined) {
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
        applyResult(owner, result, row.preview, refAt(index) ?? null)
      } else {
        entries.push({
          kind: "tool-result",
          key: keyAt(index),
          entryId: row.cursor ?? null,
          tool: resultToolOf(result, row.preview, refAt(index) ?? null),
        })
      }
      return
    }
    const entry = entryFromRow(row, keyAt(index), row.cursor ?? null)
    if (entry === null) return
    if (entry.kind === "assistant") {
      for (const tool of entry.tools) {
        tool.callContent = refAt(index) ?? null
        tool.callCompleteness = tool.callCompleteness === "preview" ? "preview" : completenessOf(row.preview, tool.callContent)
        toolOwners.set(tool.toolCallId, tool)
      }
    }
    entries.push(entry)
  })
  return entries
}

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
    if (row.item.role !== "user" || row.said !== undefined || row.cursor === undefined) return []
    const text = textOfItem(row.item)
    return text === "" ? [] : [{ entryId: row.cursor, text, words: turnOfRow(row).words }]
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


export type ChatController = {
  getModel: () => ChatModel
  loadHistory: (direction: "older" | "newer", cursor?: string) => Promise<void>
  pinHistory: (keys: readonly string[]) => void
  readContent: (reference: ConversationContentRef, offset?: number, signal?: AbortSignal) => Promise<{ text: string; offset: number; nextOffset: number | null; byteLength: number }>
  completeEntry: (reference: ConversationContentRef) => Promise<{ complete: boolean }>
  subscribe: (listener: () => void) => () => void
  draft: (draft: string) => void
  submit: (input: {
    draftVersion: number
    message: string
    attachments?: readonly TendUploadedFile[]
    delivery: MessageDelivery
    recall: string | null
  }) => Promise<void> | null
  retryDelivery: (key: string) => Promise<void>
  deleteFailedDelivery: (key: string) => void
  prompt: (
    message: string,
    recall: string | null,
    attachments?: TendUploadedFile[],
    options?: { readonly wakes?: boolean; readonly delivery?: MessageDelivery },
  ) => Promise<void>
  reload: () => Promise<void>
  fork: (entryId: string) => Promise<ConversationForkAnswer>
  followUp: (message: string, recall: string | null) => Promise<void>
  abort: () => Promise<void>
  withdraw: (message: string | null) => Promise<readonly ConversationWithdrawn[]>
  /** Stops the turn; what the program had not answered comes back. */
  recall: () => Promise<readonly ConversationWithdrawn[]>
  steerQueued: (message: string) => Promise<void>
  respond: (requestId: string, answer: ConversationAnswer) => Promise<void>
  configure: (change: TendChatConfigure) => Promise<boolean>
  holdInputs: () => () => void
  retainWork: () => () => void
  hasPendingWork: () => boolean
  programs: (signal?: AbortSignal) => Promise<ConversationProgramsAnswer>
  seed: () => Promise<void>
  notify: (tone: string, message: string) => void
  stop: () => void
}

export type ChatControllerOptions = {
  timers: Clock
  mintId: () => string
  schedule?: (run: () => void) => void
  reconnectDelayMs?: number
  draftDebounceMs?: number
  deliveryRetryDelayMs?: number
  preparePrompt?: ((input: Parameters<TendChatPort["prompt"]>[1]) => Parameters<TendChatPort["prompt"]>[1] | Promise<Parameters<TendChatPort["prompt"]>[1]>) | undefined
}

const CHAT_RECONNECT_DELAYS_MS = [250, 500, 1_000, 2_000, 4_000, 8_000, 15_000] as const

const CHAT_DELIVERY_RETRY_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 15_000] as const

export const COMPACT_SETTING = "compact"
export const CONTINUE_SETTING = "continue"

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
    outputRate: null,
    entries: [],
    forkMessages: [],
    live: null,
    queued: [],
    steers: false,
    pendingRequests: [],
    widgets: [],
    exit: null,
    limit: null,
    notices: [],
  }
  const history = createConversationHistory()
  const utf8 = new TextEncoder()
  let historyRows: HistoryRow[] = []
  let sourceKeys = new Map<string, string>()
  const completed = new Map<string, { item: ConversationItem; bytes: number }>()
  let completedBytes = 0
  let completing: Promise<unknown> = Promise.resolve()
  const forgetHistory = (): void => {
    history.clear(); historyRows = []; sourceKeys.clear(); completed.clear(); completedBytes = 0
  }
  let readFence = 0
  let activeReads = 0
  const slotWaiters = new Set<{ readonly wake: () => void; readonly refuse: (reason: unknown) => void }>()
  const reads = new Set<AbortController>()
  const invalidateReads = () => {
    readFence += 1
    for (const read of reads) read.abort()
  }
  let loadingHistory = false
  let protocolFailed = false
  let confirmed: ChatEntry[] = []
  let folded: ChatEntry[] = []
  let previousEpochEntries: readonly ChatEntry[] | null = null
  let restartBaseline = new Map<string, number>()
  const outgoing = new OutgoingMessages(options.mintId)
  const confirmedAhead = new Map<string, number>()
  let whileBusy: OutgoingMessage[] = []
  let drainingBusy = false
  let configuring = 0
  let retainedWork = 0
  let awaitingConfigurationEpoch: number | null = null
  let configurationRead = 0
  let liveParts: (LivePart | undefined)[] | null = null
  const livePartBytes = new Map<string, number>()
  let liveBytes = 0
  let foldedBytes = 0
  const liveTools = new Map<string, ToolCallView>()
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
      entries: outgoing.mergeEntries(previousEpochEntries ?? [...confirmed, ...folded]),
      live: liveTail(),
      queued: outgoing.queue(),
    }
    try { for (const listener of listeners) listener() } finally { finishPublication() }
  }
  const publish = (): void => {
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

  const witnessIn = (held: { fingerprint?: string; submittedFingerprint?: string } | undefined): Witness | undefined =>
    held === undefined || (held.fingerprint === undefined && held.submittedFingerprint === undefined) ? undefined : {
      ...(held.fingerprint === undefined ? {} : { whole: held.fingerprint }),
      ...(held.submittedFingerprint === undefined ? {} : { submitted: held.submittedFingerprint }),
    }

  const nameOf = (entry: ChatEntry): string =>
    entry.kind === "user" ? entry.fingerprint ?? witnessOf(entry.text) : entry.key
  const countUser = (entries: readonly ChatEntry[], name: string): number =>
    entries.filter((entry) => entry.kind === "user" && nameOf(entry) === name).length
  const countTexts = (entries: readonly ChatEntry[]): Map<string, number> => {
    const counts = new Map<string, number>()
    for (const entry of entries) {
      if (entry.kind === "user") counts.set(nameOf(entry), (counts.get(nameOf(entry)) ?? 0) + 1)
    }
    return counts
  }
  const confirmOutgoing = (text: string, witness: Witness | undefined, carried: boolean): OutgoingMessage | undefined => {
    const current = outgoing.confirm(text, witness)
    if (current !== undefined || !carried) return current
    return outgoing.confirmCarried(text, witness)
  }

  const confirmSaid = (said: Said): void => {
    for (const letter of said.letters) {
      if (letter.from.kind === "user" && letter.mail === null && letter.content.kind === "words") confirmOutgoing(letter.content.body, undefined, true)
    }
  }

  const reduceConfirmed = (
    rows: readonly ConversationTranscriptRow[],
    keys?: string[],
    refs?: Array<ConversationContentRef | undefined>,
  ): ChatEntry[] => {
    const nextCache: { sourceKey: string; source: string; entry: ChatEntry }[] = []
    const reduced = reduceRows(
      rows,
      (index) => keys?.[index] ?? (rows[index]!.item.role !== "user" && rows[index]!.cursor !== undefined
        ? `entry-${rows[index]!.cursor}` : `m${index}`),
      (index) => refs?.[index],
    )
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
    awayMs = 0
    const state = (raw ?? {}) as Partial<ConversationSnapshot>
    if (state.page) {
      const held = history.timeline()
      const next = state.page.timeline
      if (held && (held.sessionId !== next.sessionId || held.incarnation !== next.incarnation || held.epoch !== next.epoch)) {
        resetForEpoch(state.epoch ?? next.epoch)
      } else {
        if (typeof state.revision === "number" && state.revision < lastRevision) return
        if (held && !sameConversationTimeline(held, next)) {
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
    const previousConfirmed = confirmed
    const previousFolded = folded
    const rows = rowsOf(state.items)
    if (state.page) {
      try {
        history.merge(state.page, rows, state.revision ?? 0)
        reduceHistory()
      } catch (error) {
        noticeFailure(error, "The conversation page could not be loaded")
        return
      }
    } else {
      confirmed = reduceConfirmed(rows)
    }
    folded = []
    previousEpochEntries = null
    foldedBytes = 0
    const status = statusOf(state.status)
    const busy = typeof state.busy === "string" ? state.busy : null
    if (status !== "running" || streamBaseline) confirmedAhead.clear()
    if (typeof state.revision === "number") lastRevision = state.revision
    reconcilePending = false

    {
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
          ? confirmOutgoing(entry.text, witnessIn(entry), occurrence > (restartBaseline.get(identity) ?? 0))?.key
          : foldedUsers.splice(foldedAt, 1)[0]!.key
        if (key !== undefined) entry.key = key
      }
      for (const entry of confirmed) if (entry.kind === "said") confirmSaid(entry.said)
      outgoing.reanchor(confirmed)
      for (const [text, count] of newlyConfirmed) {
        const ahead = count - countUser(previousFolded, text)
        if (model.synced && status === "running" && !streamBaseline && ahead > 0) {
          confirmedAhead.set(text, (confirmedAhead.get(text) ?? 0) + ahead)
        }
      }
      if (status === "running") reconnectRunningTools()
    }
    outgoing.observeQueue(Array.isArray(state.queue) ? state.queue : [])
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
      synced: awaitingConfigurationEpoch === null ||
        typeof state.epoch === "number" && state.epoch !== awaitingConfigurationEpoch,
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
      steers: Array.isArray(state.deliveries) && state.deliveries.includes("steer"),
      pendingRequests: Array.isArray(state.pendingRequests)
        ? state.pendingRequests.filter((ask): ask is ConversationAskRequest => typeof ask === "object" && ask !== null && typeof ask.requestId === "string")
        : [],
      widgets: Array.isArray(state.widgets) ? state.widgets : [],
      exit: state.exit ?? null,
      limit: state.limit ?? null,
    }
    if (model.synced) awaitingConfigurationEpoch = null
    updateHistoryModel()
    if (model.interrupted || status !== "running") { liveParts = null; liveBytes = 0; livePartBytes.clear(); liveTools.clear() }
    publish()
    if (busy === null) drainWhileBusy()
    const sentDetail = state.page?.details?.find(detail => detail.field === "sent")
    if (sentDetail !== undefined) void readSentWhole(sentDetail.content)
  }

  const applyRestingRead = (raw: unknown, epochAtRead: number | null, revisionAtRead: number): void => {
    const record = (raw ?? {}) as { held?: boolean } & Partial<ConversationSnapshot>
    if (record.held === true) return
    const isEpochKnownAtRead = epochAtRead !== null
    const isAnotherEpoch = typeof record.epoch === "number" && model.epoch !== null && record.epoch !== model.epoch
    if ((isEpochKnownAtRead && model.epoch !== epochAtRead) || isAnotherEpoch || lastRevision !== revisionAtRead) return
    if (record.page || (Array.isArray(record.items) && record.items.length > 0)) {
      applySnapshot(record)
      return
    }
    if (model.connection === "connecting") {
      model = { ...model, connection: "live" }
      publish()
    }
  }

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
      if (!isTransientFailure(error)) notice("error", `Your sent messages could not be loaded for ↑ / ↓: ${error instanceof Error ? error.message : "the read failed"}.`)
    }
  }

  const resetForEpoch = (epoch: number): void => {
    previousEpochEntries = previousEpochEntries ?? [...confirmed, ...folded]
    restartBaseline = countTexts(previousEpochEntries)
    invalidateReads()
    forgetHistory()
    liveBytes = 0
    livePartBytes.clear()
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
    model = { ...model, epoch, synced: false, modelName: null, modelValue: null, effort: null, chips: [], program: EMPTY_PROGRAM, outputRate: null, widgets: [], exit: null, limit: null, forkMessages: [], pendingRequests: [] }
    publish()
  }

  const interruptPaint = (): void => {
    liveParts = null
    liveBytes = 0
    livePartBytes.clear()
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
    view.callCompleteness = part.inputCompleteness ?? "complete"
    liveTools.set(part.callId, view)
    return view
  }

  const applyDelta = (delta: ConversationDelta): void => {
    const index = delta.part
    const paintKey = delta.op !== "append" && delta.body?.kind === "tool" ? `tool:${delta.body.callId}` : `part:${index}`
    const replacement = delta.op !== "append" && delta.body !== undefined ? utf8.encode(JSON.stringify(delta.body)).byteLength : null
    const growth = delta.op === "append" ? utf8.encode(delta.text).byteLength : replacement === null ? 0 : replacement - (livePartBytes.get(paintKey) ?? 0)
    if (!Number.isSafeInteger(index) || index < 0 || index > CONVERSATION_PAINT_MAX_PART_INDEX || liveBytes + growth > CONVERSATION_PAINT_BYTES) {
      interruptPaint()
      reconcile()
      return
    }
    liveBytes += growth
    livePartBytes.set(paintKey, replacement ?? ((livePartBytes.get(paintKey) ?? 0) + growth))
    const toolPart = delta.op !== "append" && delta.body?.kind === "tool" ? delta.body : undefined
    const inTail = liveParts !== null && liveParts.some(part => part !== undefined && part.kind === "tool" && part.callId === toolPart?.callId)
    if (toolPart !== undefined && liveTools.has(toolPart.callId) && !inTail) {
      const tool = liveTools.get(toolPart.callId)!
      if (delta.op === "open") {
        tool.partial = toolPart.output ?? null
        tool.details = toolPart.detail ?? null
        tool.args = toolPart.input ?? tool.args
        tool.callCompleteness = toolPart.inputCompleteness ?? "complete"
        tool.inputCompleteness = toolPart.inputCompleteness ?? "complete"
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
            tool.callCompleteness = body.inputCompleteness ?? "complete"
            tool.inputCompleteness = body.inputCompleteness ?? "complete"
            if (body.state === "running") {
              tool.partial = body.output ?? null
              tool.details = body.detail ?? null
            } else applyResult(tool, body, undefined, null)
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

  const noticeFailure = (error: unknown, fallback: string): void => {
    if (isTransientFailure(error)) return
    notice("error", error instanceof Error ? error.message : fallback)
  }

  const draft = createChatDraft(
    value => port.draft(sessionId, value),
    error => noticeFailure(error, "The draft could not be saved."),
    timers,
    options.draftDebounceMs,
  )
  const holdDraft = (value: string): void => {
    if (model.details?.some(detail => detail.field === "draft")) { notice("error", "The full draft must be available before editing"); return }
    draft.edit(value)
    publishNow()
  }

  const sendOnce = async (message: OutgoingMessage): Promise<void> => {
    if (message.prepared === undefined) {
      const input = {
        message: message.text,
        invocationId: message.invocationId,
        ...(message.attachments.length === 0 ? {} : { attachments: message.attachments }),
        delivery: message.asked,
        recall: message.recall,
      }
      const prepared = options.preparePrompt === undefined ? input : options.preparePrompt(input)
      message.prepared = prepared instanceof Promise ? await prepared : prepared
      publishNow()
    }
    if (isSettled(message)) return
    const epoch = outgoing.attempt(message)
    const answer = await port.prompt(sessionId, { ...message.prepared })
    if (answer.turn === "handled" || answer.turn === "recalled") outgoing.handled(message)
    else outgoing.accept(message, epoch)
  }

  const rungDelay = (rung: number): number =>
    options.deliveryRetryDelayMs ?? ladderDelay(CHAT_DELIVERY_RETRY_DELAYS_MS, rung)

  const isSettled = (message: OutgoingMessage): boolean =>
    stopped || message.observed || message.delivery === "failed"
  const deliver = async (message: OutgoingMessage): Promise<void> => {
    const startedAt = timers.now()
    for (let rung = 0; ; rung += 1) {
      try {
        await sendOnce(message)
        return
      } catch (error) {
        if (isSettled(message)) return
        if (!isTransientFailure(error)) {
          outgoing.refused(message, error)
          throw error
        }
        if (message.prepared === undefined || isSustainedAway(timers.now() - startedAt)) {
          outgoing.failed(message, error)
          throw error
        }
        outgoing.retrying(message, error)
      } finally {
        publishNow()
      }
      const delay = rungDelay(rung)
      await sleep(delay, () => isSettled(message))
      if (isSettled(message)) return
    }
  }

  const anchorOfSend = (): Anchor => {
    if (!model.hasSynced) return { kind: "unseen" }
    const last = (previousEpochEntries ?? [...confirmed, ...folded]).at(-1)
    return last === undefined ? { kind: "first" } : { kind: "after", key: last.key }
  }

  let deliveries: Promise<void> | null = null
  const hasLeftItsTurn = (message: OutgoingMessage): boolean =>
    stopped || message.observed || message.delivery === "accepted" || !outgoing.isPending(message.key)
  const deliverInTurn = (message: OutgoingMessage): Promise<void> => {
    const released = Promise.withResolvers<void>()
    const release = { isOver: () => hasLeftItsTurn(message), wake: () => { sleepers.delete(release); released.resolve() } }
    sleepers.add(release)
    const turn = deliveries === null ? deliver(message) : deliveries.then(() => deliver(message))
    void turn.catch(() => {}).then(wakeSettledLadders)
    deliveries = released.promise
    void released.promise.then(() => { if (deliveries === released.promise) deliveries = null })
    return turn
  }

  const sendPrompt = (
    message: string,
    recall: string | null,
    attachments: readonly TendUploadedFile[],
    delivery: MessageDelivery,
    wakes: boolean,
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
    const isHeld = busy || configuring > 0 || awaitingConfigurationEpoch !== null || (consumeDraft !== undefined && !model.synced)
    const isQueued = busy || model.status === "running"
    const receipt = outgoing.add(nextKey("u"), message, recall, attachments, delivery, isQueued, {
      held: busy, anchor: anchorOfSend(), at: new Date(timers.now()).toISOString(), wakes,
    })
    if (isHeld) whileBusy.push(receipt)
    if (consumeDraft !== undefined) draft.edit("")
    publishNow()
    return isHeld ? Promise.resolve() : deliverInTurn(receipt)
  }

  const withdraw = async (message: string | null): Promise<readonly ConversationWithdrawn[]> => {
    try {
      const { withdrawn } = await port.withdraw(sessionId, message)
      outgoing.withdrawn(withdrawn.map(taken => taken.message))
      publishNow()
      return withdrawn
    } catch (error) {
      noticeFailure(error, "the queued messages could not be taken back")
      throw error
    }
  }

  const recall = async (): Promise<readonly ConversationWithdrawn[]> => {
    try {
      const { withdrawn } = await port.recall(sessionId)
      outgoing.recalled(withdrawn.map(taken => taken.message))
      publishNow()
      return withdrawn
    } catch (error) {
      noticeFailure(error, "the turn could not be stopped")
      throw error
    }
  }

  const isHolding = (): boolean => model.busy !== null || configuring > 0 || !model.synced

  const holdInputs = (): (() => void) => {
    configuring += 1
    publishNow()
    let held = true
    return () => {
      if (!held) return
      held = false
      configuring -= 1
      drainWhileBusy()
      publishNow()
    }
  }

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
        await deliverInTurn(queued).catch(() => {})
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

  const applyItem = (row: ConversationTranscriptRow): void => {
    const { item, preview } = row
    let confirmedKey: string | undefined
    if (row.said !== undefined) confirmSaid(row.said)
    if (item.role === "user" && row.said === undefined) {
      const text = textOfItem(item)
      const identity = preview?.fingerprint ?? witnessOf(text)
      const ahead = confirmedAhead.get(identity) ?? 0
      if (ahead > 0) {
        if (ahead === 1) confirmedAhead.delete(identity)
        else confirmedAhead.set(identity, ahead - 1)
        return
      }
      confirmedKey = confirmOutgoing(text, witnessIn(preview), true)?.key
    }
    if (item.role === "agent") {
      liveParts = null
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
    const entry = entryFromRow(row, confirmedKey ?? nextKey("f"), null)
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
    if (model.interrupted) {
      const whole = event.kind === "item" || (event.kind === "delta" && event.delta.op === "open" && liveParts === null)
      if (!whole) {
        if (event.kind !== "status" && event.kind !== "settled") return
      } else {
        liveBytes = 0
        livePartBytes.clear()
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
        break
      case "item":
        applyItem(event)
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
        outgoing.confirm(event.text)
        publish()
        break
      case "queue":
        outgoing.observeQueue(event.queued)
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

  const freeSlot = (signal: AbortSignal | undefined): Promise<void> => new Promise((resolve, reject) => {
    const waiter = {
      wake: () => {
        signal?.removeEventListener("abort", abort)
        slotWaiters.delete(waiter)
        resolve()
      },
      refuse: (reason: unknown) => {
        signal?.removeEventListener("abort", abort)
        slotWaiters.delete(waiter)
        reject(reason)
      },
    }
    const abort = () => waiter.refuse(signal?.reason)
    slotWaiters.add(waiter)
    signal?.addEventListener("abort", abort, { once: true })
    if (signal?.aborted) abort()
  })

  const boundedRead = async (query: ConversationRead, signal?: AbortSignal): Promise<unknown> => {
    if (stopped) throw new Error("The conversation is closed")
    while (activeReads >= CONVERSATION_MAX_PARALLEL_READS) {
      await freeSlot(signal)
      if (stopped) throw new Error("The conversation is closed")
    }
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
      slotWaiters.values().next().value?.wake()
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
    const revisionAtRead = lastRevision
    const fence = readFence
    void boundedRead({ read: "recent" })
      .then((answer) => {
        if (stopped || fence !== readFence || !reconcilePending) return
        reconcilePending = false
        const record = (answer ?? {}) as { held?: boolean } & Partial<ConversationSnapshot>
        if (record.held !== true) {
          applyRestingRead(record, askedEpoch, revisionAtRead)
          return
        }
        if (model.epoch !== askedEpoch || record.epoch !== askedEpoch) return
        if (typeof record.revision === "number" && record.revision < lastRevision) {
          return
        }
        applySnapshot({ ...record, progressInterrupted: record.status === "running" && liveParts !== null })
      })
      .catch((error: unknown) => {
        reconcilePending = false
        if (!stopped && fence === readFence) noticeFailure(error, "The recent conversation page could not be read")
      })
  }

  const confirmReconnected = (): void => {
    const fence = readFence
    const failures = consecutiveFailures
    const epochAtRead = model.epoch
    const revisionAtRead = lastRevision
    void boundedRead({ read: "recent" })
      .then((answer) => {
        if (stopped || fence !== readFence || failures !== consecutiveFailures || model.connection !== "lost") return
        consecutiveFailures = 0
        awayMs = 0
        model = { ...model, connection: "live" }
        publish()
        if (!model.hasSynced) applyRestingRead(answer, epochAtRead, revisionAtRead)
      })
      .catch(() => {})
  }

  let wantsRestingRead = false
  let restingReadsOut = 0
  const restingRead = async (): Promise<void> => {
    const fence = readFence
    const epochAtRead = model.epoch
    const revisionAtRead = lastRevision
    restingReadsOut += 1
    const answer = await boundedRead({ read: "recent" }).catch((error: unknown) => {
      noticeFailure(error, "the transcript could not be read")
      return undefined
    }).finally(() => { restingReadsOut -= 1 })
    if (stopped) return
    if (fence !== readFence) {
      if (!model.hasSynced) await restingRead()
      return
    }
    applyRestingRead(answer, epochAtRead, revisionAtRead)
  }

  let unsubscribe: () => void = () => {}
  let retryTimer: unknown = null
  let consecutiveFailures = 0
  let awayMs = 0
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
            resetForEpoch(line.epoch)
          } else {
            model = {
              ...model,
              connection: isSustainedAway(awayMs) ? "lost" : "live",
              epoch: line.epoch,
            }
            if (isSustainedAway(awayMs)) confirmReconnected()
            publish()
          }
          if (wantsRestingRead && !model.hasSynced && restingReadsOut === 0) void restingRead()
          return
        case "snapshot":
          applySnapshot(line.state, awaitingStreamBaseline)
          awaitingStreamBaseline = false
          draft.reconnect()
          return
        case "progress": {
          if (lastRevision !== -1 && line.revision > lastRevision + 1) {
            lastRevision = line.revision
            reconcile()
            return
          }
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
      if (isSustainedAway(awayMs)) {
        model = { ...model, connection: "lost" }
        failUnsyncedHolds()
        publish()
      }
      const delay = reconnectDelay()
      awayMs += delay
      retryTimer = timers.setTimeout(() => {
        retryTimer = null
        if (!stopped && model.connection !== "over") connect()
      }, delay)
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
    const worn = new Set(history.rows().flatMap(row => row.metadata.content === undefined ? [] : [row.metadata.content.id]))
    for (const [id, held] of completed) {
      if (completedBytes <= CONVERSATION_RENDERER_HISTORY_BYTES) break
      if (worn.has(id)) continue
      completed.delete(id)
      completedBytes -= held.bytes
    }
    reduceHistory()
    await publishAndWait()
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
          noticeFailure(error, "History could not be loaded")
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
    submit: ({ draftVersion, message, attachments, delivery, recall }) =>
      sendPrompt(message, recall, attachments ?? [], delivery, false, draftVersion),
    retryDelivery: async (key) => {
      const message = stopped ? undefined : outgoing.retry(key)
      if (message === undefined) return
      publishNow()
      try {
        await deliver(message)
      } finally {
        wakeSettledLadders()
      }
    },
    deleteFailedDelivery: (key) => {
      if (!stopped && outgoing.deleteFailed(key)) publishNow()
    },
    prompt: async (message, recall, attachments, options) => {
      await sendPrompt(message, recall, attachments ?? [], options?.delivery ?? "steer", options?.wakes === true)
    },
    reload: async () => {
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
        await port.prompt(sessionId, { message: `/${declared.id}`, delivery: "queue", recall: null })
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
      await sendPrompt(message, recall, [], "queue", false)
    },
    abort: async () => {
      try {
        await port.abort(sessionId)
      } catch (error) {
        noticeFailure(error, "the abort was refused")
        throw error
      }
    },
    withdraw,
    recall,
    steerQueued: async (message) => {
      try {
        await port.steer(sessionId, message)
      } catch (error) {
        noticeFailure(error, "the steer was refused")
        throw error
      }
      outgoing.steered(message)
      publishNow()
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
      const askedEpoch = model.epoch
      const release = holdInputs()
      const previousBusy = model.busy
      if (compaction && previousBusy === null && model.status === "idle") {
        model = { ...model, busy: settingOf(model.program, COMPACT_SETTING)?.label ?? "compacting" }
        publish()
      }
      let accepted = false
      try {
        await port.configure(sessionId, change)
        accepted = true
        const configuration = change.setting === "program" || change.setting === "fork" ? ++configurationRead : configurationRead
        if ((change.setting === "program" || change.setting === "fork") && (model.epoch === askedEpoch || !model.synced)) {
          awaitingConfigurationEpoch = askedEpoch
          model = { ...model, synced: false }
          publish()
          const fence = readFence
          const isCurrent = () => !stopped && fence === readFence && configuration === configurationRead && model.epoch === askedEpoch
          void boundedRead({ read: "recent" }).then(async answer => {
            if (!isCurrent() || typeof answer !== "object" || answer === null) return
            const snapshot = answer as Partial<ConversationSnapshot>
            if (typeof snapshot.epoch !== "number" || !Array.isArray(snapshot.items)) return
            if (change.setting === "fork" && snapshot.epoch === askedEpoch) return
            if (change.setting === "program" && snapshot.epoch === askedEpoch) {
              const revision = snapshot.revision
              if (typeof revision !== "number") return
              const programAtHand = () => revision < lastRevision ? model.program : programOf(snapshot.program)
              const modelMatches = () => change.targetModel === undefined || choiceOf(programAtHand(), "model").value === change.targetModel.value
              if (!modelMatches()) return
              const facts = await boundedPrograms()
              if (!isCurrent() || facts.currentProgram !== change.value || !modelMatches()) return
              awaitingConfigurationEpoch = null
              if (revision < lastRevision) {
                model = { ...model, synced: true }
                publish()
                drainWhileBusy()
                return
              }
            }
            applySnapshot(snapshot)
          }).catch(error => {
            if (isCurrent()) noticeFailure(error, "The updated conversation could not be read.")
          })
        }
      } catch (error) {
        notice(
          "error",
          error instanceof Error ? error.message : "the change was refused",
        )
      } finally {
        if (compaction && model.busy !== null && previousBusy === null) {
          model = { ...model, busy: previousBusy }
          publish()
          drainWhileBusy()
        }
        release()
      }
      return accepted
    },
    seed: async () => {
      wantsRestingRead = true
      await restingRead()
    },
    notify: (tone, message) => {
      notice(tone, message)
    },
    programs: (signal) => boundedPrograms(signal),
    holdInputs,
    retainWork: () => {
      retainedWork += 1
      let retained = true
      return () => {
        if (!retained) return
        retained = false
        retainedWork -= 1
        publishNow()
      }
    },
    hasPendingWork: () => retainedWork > 0 || configuring > 0 ||
      awaitingConfigurationEpoch !== null && (model.epoch === awaitingConfigurationEpoch || !model.synced) ||
      outgoing.entries().length > 0 || outgoing.queue().some(message => message.delivery === "sending" || message.delivery === "failed"),
    stop: () => {
      if (stopped) return
      draft.flush()
      stopped = true
      for (const waiter of [...slotWaiters]) waiter.refuse(new Error("The conversation is closed"))
      wakeSettledLadders()
      finishPublication()
      invalidateReads()
      forgetHistory()
      previousEpochEntries = null
      if (retryTimer !== null) timers.clearTimeout(retryTimer)
      unsubscribe()
    },
  }
}
