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
import { compactionStatus } from "../../../protocol/src/compaction-status"
import type {
  AssistantBlock,
  ConversationSnapshot,
  Json,
  PendingRequest,
  PiMessage,
} from "./chat-protocol"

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
}

export type ChatEntry =
  | {
      kind: "user"
      key: string
      text: string
      imageCount: number
      local: boolean
      entryId: string | null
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
    }
  | { kind: "bash"; key: string; command: string; output: string; exitCode: number | null }
  | { kind: "compaction"; key: string; summary: string }
  | { kind: "receipt"; key: string; label: string; body: string }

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
}

export type ChatModel = {
  connection: "connecting" | "live" | "lost" | "over"
  status: ChatStatus
  /** A snapshot has landed for this epoch: `status` is the daemon's fact,
   *  not the client's opening 'starting' (ledger 278). */
  synced: boolean
  epoch: number | null
  /** The daemon-owned, text-only composer draft for this conversation. */
  draft: string
  modelName: string | null
  thinkingLevel: string | null
  stats: ChatStats | null
  entries: ChatEntry[]
  /** User messages pi can branch before, in transcript order. */
  forkMessages: { entryId: string; text: string }[]
  live: LiveTail | null
  /** Submitted but unread — the snapshot's queue, copies still in flight,
   *  and compaction-held follow-ups; steers before follow-ups. */
  queued: QueuedMessage[]
  pendingRequests: PendingRequest[]
  statusLines: string[]
  exit: { code: number | null; stderrTail: string } | null
  notices: { key: string; tone: string; message: string }[]
}

/* ————— reduction helpers ————— */

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (Array.isArray(content)) {
    return content
      .map((block) => {
        const b = block as Json
        if (b.type === "text" && typeof b.text === "string") return b.text
        return ""
      })
      .join("")
  }
  return ""
}

const imageCountOf = (content: unknown): number =>
  Array.isArray(content)
    ? content.filter((block) => (block as Json).type === "image").length
    : 0

let keyCounter = 0
const nextKey = (prefix: string): string => `${prefix}-${(keyCounter += 1)}`

const entryFromMessage = (
  message: PiMessage,
  key: string,
  entryId: string | null = null,
): ChatEntry | null => {
  switch (message.role) {
    case "user":
      return {
        kind: "user",
        key,
        text: textOf(message.content),
        imageCount: imageCountOf(message.content),
        local: false,
        entryId,
      }
    case "assistant": {
      const blocks = Array.isArray(message.content)
        ? (message.content as AssistantBlock[])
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
          })),
        stopReason: message.stopReason ?? null,
        errorMessage: typeof message.errorMessage === "string" ? message.errorMessage : null,
        model: typeof message.model === "string" ? message.model : null,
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
      const body = textOf(message.content)
      if (message.display === false || body === "") return null
      return {
        kind: "receipt",
        key,
        label: message.customType ?? message.role,
        body,
      }
    }
  }
}

const reduceMessages = (
  messages: PiMessage[],
  messageEntryIds: Array<string | null>,
  keyAt: (index: number) => string,
): ChatEntry[] => {
  const entries: ChatEntry[] = []
  const toolOwners = new Map<string, ToolCallView>()
  messages.forEach((message, index) => {
    if (message.role === "toolResult") {
      const owner = message.toolCallId ? toolOwners.get(message.toolCallId) : undefined
      if (owner !== undefined) {
        owner.resultText = textOf(message.content)
        owner.details = (message.details as Json | undefined) ?? null
        owner.isError = message.isError === true
        owner.done = true
      }
      return
    }
    const entry = entryFromMessage(message, keyAt(index), messageEntryIds[index] ?? null)
    if (entry === null) return
    if (entry.kind === "assistant") {
      for (const tool of entry.tools) toolOwners.set(tool.toolCallId, tool)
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

const modelNameOf = (model: unknown): string | null => {
  if (typeof model !== "object" || model === null) return null
  const record = model as Json
  if (typeof record.name === "string") return record.name
  if (typeof record.id === "string") return record.id
  return null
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
  subscribe: (listener: () => void) => () => void
  /** Hold composer words durably. Writes debounce and coalesce; clearing is immediate. */
  draft: (draft: string) => void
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
}

/** Fast transient failures stay invisible; a sustained outage backs off to
 *  one reconnect every fifteen seconds while the visible transcript stays. */
const CHAT_RECONNECT_DELAYS_MS = [250, 500, 1_000, 2_000, 4_000, 8_000, 15_000] as const
const CHAT_RECONNECT_ERROR_AFTER = CHAT_RECONNECT_DELAYS_MS.length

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
    modelName: null,
    thinkingLevel: null,
    stats: null,
    entries: [],
    forkMessages: [],
    live: null,
    queued: [],
    pendingRequests: [],
    statusLines: [],
    exit: null,
    notices: [],
  }
  /* Entries appended from message_end since the last snapshot; the next
     snapshot replaces confirmed + folded together. */
  let confirmed: ChatEntry[] = []
  let folded: ChatEntry[] = []
  let localUser: ChatEntry[] = []
  /* The daemon's queue as last snapshotted, and the optimistic copies of
     what this client queued — merged at publish, see `mergeQueued`. */
  let snapshotQueue: { steering: string[]; followUp: string[] } = {
    steering: [],
    followUp: [],
  }
  let localQueued: QueuedMessage[] = []
  /** Texts a mid-run snapshot confirmed with no local copy to retire — pi's
 *  message_end for them is still coming and must not fold them twice. */
  const confirmedAhead = new Map<string, number>()
  /* Compaction is a client-side admission boundary: words remain visible
     here until the daemon can accept them as its ordinary follow-up queue. */
  let afterCompaction: Array<{ key: string; message: string }> = []
  let drainingAfterCompaction = false
  let live: LiveTail | null = null
  const liveTools = new Map<string, ToolCallView>()
  /* Identity stability: the previous snapshot's entries by index, with the
     serialized source message that produced each. */
  let entryCache: { source: string; entry: ChatEntry }[] = []
  let lastRevision = -1
  let reconcilePending = false
  let stopped = false
  let draftTimer: ReturnType<typeof setTimeout> | null = null
  let draftTouched = false
  let latestDraft = ""
  let acceptedDraft: string | undefined
  let queuedDraft: string | undefined
  let writingDraft = false

  const listeners = new Set<() => void>()
  let scheduled = false
  const publish = (): void => {
    /* Coalesce delta storms: one render per scheduled frame. */
    if (scheduled) return
    scheduled = true
    schedule(() => {
      scheduled = false
      model = {
        ...model,
        entries: [...confirmed, ...folded, ...localUser],
        live: live === null ? null : { ...live, tools: [...liveTools.values()] },
        queued: mergeQueued(),
      }
      for (const listener of listeners) listener()
    })
  }

  /** One row per queued message. A snapshot row claims the optimistic copy
   *  with the same words (keeping its key, so the row never remounts);
   *  copies the snapshot has not caught up with — or that pi already
   *  pulled from its queue but has not folded into the transcript yet —
   *  stay until `message_end` confirms them. */
  const mergeQueued = (): QueuedMessage[] => {
    const unclaimed = [...localQueued]
    const claim = (mode: QueuedMessage["mode"], text: string, index: number) => {
      const at = unclaimed.findIndex((q) => q.mode === mode && q.text === text)
      if (at !== -1) return unclaimed.splice(at, 1)[0]!
      return { key: `q-${mode}-${index}`, text, mode }
    }
    const rows = [
      ...snapshotQueue.steering.map((text, i) => claim("steer", text, i)),
      ...snapshotQueue.followUp.map((text, i) => claim("followUp", text, i)),
      ...unclaimed,
    ]
    return [
      ...rows.filter((row) => row.mode === "steer"),
      ...rows.filter((row) => row.mode === "followUp"),
    ]
  }

  /** Retire ONE optimistic copy of `text` — a transcript copy first, then
   *  a queued one — so a person who says the same thing twice still sees
   *  both while they travel. */
  const retireLocal = (text: string): boolean => {
    const at = localUser.findIndex(
      (entry) => entry.kind === "user" && entry.local && entry.text === text,
    )
    if (at !== -1) {
      localUser = [...localUser.slice(0, at), ...localUser.slice(at + 1)]
      return true
    }
    const queuedAt = localQueued.findIndex((q) => q.text === text)
    if (queuedAt !== -1) {
      localQueued = [...localQueued.slice(0, queuedAt), ...localQueued.slice(queuedAt + 1)]
      return true
    }
    return false
  }

  const countUser = (entries: readonly ChatEntry[], text: string): number =>
    entries.filter((entry) => entry.kind === "user" && entry.text === text).length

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
  ): ChatEntry[] => {
    const nextCache: { source: string; entry: ChatEntry }[] = []
    const reduced = reduceMessages(
      messages as PiMessage[],
      messageEntryIds,
      (index) => `m${index}`,
    )
    /* reduceMessages folds toolResults, so entry indices do not line up
       with message indices — cache on the reduced list instead. */
    const previous = entryCache
    const stable = reduced.map((entry, index) => {
      const source = JSON.stringify(entry)
      const cached = previous[index]
      const kept = cached !== undefined && cached.source === source ? cached.entry : entry
      nextCache.push({ source, entry: kept })
      return kept
    })
    entryCache = nextCache
    return stable
  }

  const applySnapshot = (raw: unknown): void => {
    consecutiveFailures = 0
    const state = (raw ?? {}) as ConversationSnapshot
    const snapshotDraft = typeof state.draft === "string" ? state.draft : ""
    if (!draftTouched) {
      latestDraft = snapshotDraft
      acceptedDraft = snapshotDraft
    }
    /* Snapshot authority is total: an absent message list is an empty one
       (the M0 lesson — a partial snapshot must wipe, not linger). */
    const previousConfirmed = confirmed
    const previousFolded = folded
    confirmed = reduceConfirmed(
      Array.isArray(state.messages) ? state.messages : [],
      messageEntryIdsOf(state.messageEntryIds),
    )
    folded = []
    const status = statusOf(state.status)
    if (typeof state.revision === "number") lastRevision = state.revision
    reconcilePending = false
    snapshotQueue = {
      steering: queueTexts(state.queue?.steering ?? []),
      followUp: queueTexts(state.queue?.followUp ?? []),
    }
    if (status !== "running") {
      confirmedAhead.clear()
      localUser = []
      const waiting = new Set(afterCompaction.map((queued) => queued.key))
      localQueued = localQueued.filter((queued) => waiting.has(queued.key))
      live = null
      liveTools.clear()
    } else {
      /* A mid-run snapshot (a dialog, a queue change) already carries any
         user message the daemon folded — the optimistic copies retire ONE
         per newly confirmed copy of the same text, so a prompt that merely
         repeats history is not swallowed by it. The live tail stays: it is
         client-side paint a snapshot cannot carry. */
      const countTexts = (entries: ChatEntry[]): Map<string, number> => {
        const counts = new Map<string, number>()
        for (const entry of entries) {
          if (entry.kind !== "user") continue
          counts.set(entry.text, (counts.get(entry.text) ?? 0) + 1)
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
      for (const [text, count] of newlyConfirmed) {
        for (let n = 0; n < count; n += 1) retireLocal(text)
        /* A copy the snapshot confirmed whose message_end had NOT folded it
           yet is pi's own coming event: remembered so that event does not
           fold it a second time (and nothing else is mistaken for it). */
        const ahead = count - countUser(previousFolded, text)
        if (ahead > 0) confirmedAhead.set(text, (confirmedAhead.get(text) ?? 0) + ahead)
      }
      /* And the tools the daemon folded mid-run are still IN FLIGHT: hand
         their live state back so partials keep painting behind a dialog. */
      reconnectRunningTools()
    }
    model = {
      ...model,
      connection: model.connection === "over" ? "over" : "live",
      status,
      synced: true,
      epoch: typeof state.epoch === "number" ? state.epoch : model.epoch,
      draft: snapshotDraft,
      modelName: modelNameOf(state.model),
      thinkingLevel: state.thinkingLevel ?? null,
      stats: statsOf(state.stats),
      forkMessages: forkMessagesOf(state.forkMessages),
      pendingRequests: Array.isArray(state.pendingRequests)
        ? state.pendingRequests
        : [],
      statusLines: Object.values(state.statusLines ?? {}),
      exit: state.exit ?? null,
    }
    publish()
    if (status !== "compacting") drainAfterCompaction()
  }

  const resetForEpoch = (epoch: number): void => {
    confirmed = []
    folded = []
    localUser = []
    const waiting = new Set(afterCompaction.map((queued) => queued.key))
    localQueued = localQueued.filter((queued) => waiting.has(queued.key))
    snapshotQueue = { steering: [], followUp: [] }
    live = null
    liveTools.clear()
    entryCache = []
    lastRevision = -1
    model = { ...model, epoch, synced: false, exit: null, forkMessages: [] }
    publish()
  }

  const ensureLive = (): LiveTail => {
    if (live === null) {
      live = { textParts: [], thinkingParts: [], tools: [], thinkingOpen: false }
    }
    return live
  }

  const applyDelta = (delta: Json): void => {
    const tail = ensureLive()
    const index = typeof delta.contentIndex === "number" ? delta.contentIndex : 0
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

  /** One write at a time, one newest value waiting behind it. This keeps a
   *  slow earlier save from arriving after a later local edit. */
  const drainDrafts = (): void => {
    if (writingDraft) return
    writingDraft = true
    void (async () => {
      while (queuedDraft !== undefined) {
        const value = queuedDraft
        queuedDraft = undefined
        if (value === acceptedDraft) continue
        try {
          await port.draft(sessionId, value)
          acceptedDraft = value
          if (
            latestDraft === value &&
            queuedDraft === undefined &&
            draftTimer === null
          ) {
            draftTouched = false
          }
        } catch (error) {
          notice(
            "error",
            error instanceof Error ? error.message : "the draft could not be saved",
          )
        }
      }
    })().finally(() => {
      writingDraft = false
      if (queuedDraft !== undefined) drainDrafts()
    })
  }

  const flushDraft = (): void => {
    if (draftTimer !== null) {
      clearTimeout(draftTimer)
      draftTimer = null
    }
    if (!draftTouched) return
    queuedDraft = latestDraft
    drainDrafts()
  }

  const holdDraft = (value: string): void => {
    latestDraft = value
    draftTouched = true
    if (draftTimer !== null) clearTimeout(draftTimer)
    draftTimer = null
    if (value === "") {
      flushDraft()
      return
    }
    draftTimer = setTimeout(flushDraft, options?.draftDebounceMs ?? 350)
  }

  const queueAfterCompaction = (message: string): void => {
    const key = nextKey("u")
    afterCompaction = [...afterCompaction, { key, message }]
    localQueued = [...localQueued, { key, text: message, mode: "followUp" }]
    publish()
  }

  const drainAfterCompaction = (): void => {
    if (
      stopped ||
      drainingAfterCompaction ||
      model.status === "compacting" ||
      afterCompaction.length === 0
    ) {
      return
    }
    drainingAfterCompaction = true
    void (async () => {
      while (!stopped && model.status !== "compacting") {
        const queued = afterCompaction[0]
        if (queued === undefined) break
        try {
          await port.prompt(sessionId, {
            message: queued.message,
            // Pi may already have resumed an extension's original message
            // before its agent_start snapshot reaches us. prompt + followUp
            // starts an idle agent too, so no stale status decision is needed.
            mode: "followUp",
          })
        } catch (error) {
          localQueued = localQueued.filter((item) => item.key !== queued.key)
          notice(
            "error",
            error instanceof Error ? error.message : "the follow-up was refused",
          )
        } finally {
          afterCompaction = afterCompaction.filter((item) => item.key !== queued.key)
        }
      }
    })().finally(() => {
      drainingAfterCompaction = false
      if (afterCompaction.length > 0) drainAfterCompaction()
    })
  }

  const applyEvent = (event: Json): void => {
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
        if (message.role === "user") {
          /* The agent read it: the transcript copy (or the queued one)
             yields to the confirmed message. When no copy is left to
             retire and the snapshot ALREADY confirmed these words (a
             mid-run snapshot beat the event), folding them again would
             print the turn twice — so the fold is skipped. */
          const text = textOf(message.content)
          if (!retireLocal(text)) {
            const ahead = confirmedAhead.get(text) ?? 0
            if (ahead > 0) {
              if (ahead === 1) confirmedAhead.delete(text)
              else confirmedAhead.set(text, ahead - 1)
              break
            }
          }
        }
        if (message.role === "assistant") {
          live = null
          /* keep running tools painting until their execution ends */
        }
        const entry = entryFromMessage(message, nextKey("f"))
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
              } else {
                tool.done = false
              }
              liveTools.set(tool.toolCallId, tool)
            }
          }
          folded = [...folded, entry]
        }
        if (message.role === "toolResult" && typeof message.toolCallId === "string") {
          const owner = liveTools.get(message.toolCallId)
          if (owner !== undefined) {
            owner.resultText = textOf(message.content)
            owner.details = (message.details as Json | undefined) ?? null
            owner.isError = message.isError === true
            owner.done = true
          }
        }
        publish()
        break
      }
      case "tool_execution_start": {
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
          tool.details = (result?.details as Json | undefined) ?? null
          tool.isError = event.isError === true
          tool.done = true
          refreshFoldedOwning(id)
          publish()
        }
        break
      }
      case "extension_ui_request": {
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
  const reconcile = (): void => {
    if (reconcilePending) return
    reconcilePending = true
    const askedEpoch = model.epoch
    void port
      .transcript(sessionId)
      .then((answer) => {
        if (stopped || !reconcilePending) return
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
        applySnapshot({ ...record, messages: record.items })
      })
      .catch(() => {
        reconcilePending = false
      })
  }

  let unsubscribe: () => void = () => {}
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let consecutiveFailures = 0
  const reconnectDelay = (): number =>
    options?.reconnectDelayMs ??
    CHAT_RECONNECT_DELAYS_MS[
      Math.min(consecutiveFailures - 1, CHAT_RECONNECT_DELAYS_MS.length - 1)
    ]
  const handlers = {
    onLine: (line: import("../../../protocol/src/client").TendChatStreamLine) => {
      switch (line.kind) {
        case "hello":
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
          applySnapshot(line.state)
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
          model = { ...model, connection: "over" }
          publish()
          return
      }
    },
    onClosed: () => {
      if (stopped || model.connection === "over" || retryTimer !== null) return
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

  return {
    getModel: () => model,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    draft: holdDraft,
    prompt: async (message, attachments, options) => {
      if (model.status === "compacting") {
        if (attachments !== undefined && attachments.length > 0) {
          const error = new Error(
            "Attachments cannot queue during compaction — send them after it finishes.",
          )
          notice("error", error.message)
          throw error
        }
        queueAfterCompaction(message)
        return
      }
      const streaming = model.status === "running" || options?.steer === true
      if (
        streaming &&
        attachments !== undefined && attachments.length > 0
      ) {
        notice("error", "Attachments ride only an ordinary prompt — send them after the run settles.")
        throw new Error("attachments wait for the settle")
      }
      /* Idle: the agent reads it now — it prints as the next turn. Mid-run:
         pi holds it until the current tool call ends — it waits BELOW the
         agent's work as a queued row, never as a turn already read. */
      const key = nextKey("u")
      if (streaming) {
        localQueued = [...localQueued, { key, text: message, mode: "steer" }]
      } else {
        localUser = [
          ...localUser,
          {
            kind: "user",
            key,
            text: message,
            imageCount:
              attachments?.filter((file) => file.mimeType.startsWith("image/"))
                .length ?? 0,
            local: true,
            entryId: null,
          },
        ]
      }
      publish()
      try {
        await port.prompt(sessionId, {
          message,
          ...(attachments !== undefined && attachments.length > 0
            ? { attachments }
            : {}),
          ...(streaming ? { mode: "steer" as const } : {}),
        })
      } catch (error) {
        if (streaming) localQueued = localQueued.filter((q) => q.key !== key)
        else localUser = localUser.filter((entry) => entry.key !== key)
        notice(
          "error",
          error instanceof Error ? error.message : "the prompt was refused",
        )
        publish()
        /* The refusal travels: the composer hands the words back. */
        throw error
      }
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
      if (model.status === "compacting") {
        queueAfterCompaction(message)
        return
      }
      const key = nextKey("u")
      localQueued = [...localQueued, { key, text: message, mode: "followUp" }]
      publish()
      try {
        await port.prompt(sessionId, { message, mode: "followUp" })
      } catch (error) {
        localQueued = localQueued.filter((q) => q.key !== key)
        publish()
        notice(
          "error",
          error instanceof Error ? error.message : "the follow-up was refused",
        )
        throw error
      }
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
      const answer = await port.transcript(sessionId).catch((error: unknown) => {
        notice("error", error instanceof Error ? error.message : "the transcript could not be read")
        return undefined
      })
      if (stopped) return
      /* A live snapshot outranks a seed that resolved late. */
      if (confirmed.length > 0 || lastRevision !== -1) return
      const record = (answer ?? {}) as {
        items?: unknown[]
      } & ConversationSnapshot
      if (Array.isArray(record.items) && record.items.length > 0) {
        applySnapshot({ ...record, messages: record.items })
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
      flushDraft()
      stopped = true
      if (retryTimer !== null) clearTimeout(retryTimer)
      unsubscribe()
    },
  }
}
