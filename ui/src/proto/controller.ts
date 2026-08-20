/**
 * The chat controller: no React. It reduces the bridge's NDJSON into a chat
 * model the panel renders, on the discipline the daemon will keep —
 * **snapshots are authoritative, progress events are transient paint**.
 *
 * Confirmed entries come only from snapshots (and message_end folds, which
 * the next snapshot replaces whole). The live tail is the one mutable thing,
 * rebuilt delta by delta and discarded the moment its message completes.
 */

import type {
  AssistantBlock,
  BridgeLine,
  BridgeState,
  ChatTransport,
  Json,
  PendingRequest,
  PiMessage,
} from "./protocol"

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
  | { kind: "user"; key: string; text: string; imageCount: number; local: boolean }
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

export type ChatModel = {
  connection: "connecting" | "live" | "lost"
  status: BridgeState["status"]
  modelName: string | null
  thinkingLevel: string | null
  stats: ChatStats | null
  entries: ChatEntry[]
  live: LiveTail | null
  queue: { steering: string[]; followUp: string[] }
  pendingRequests: PendingRequest[]
  statusLines: string[]
  widgets: string[][]
  sessionFile: string | null
  exit: BridgeState["exit"]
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

const entryFromMessage = (message: PiMessage, index: number): ChatEntry | null => {
  switch (message.role) {
    case "user":
      return {
        kind: "user",
        key: `m${index}`,
        text: textOf(message.content),
        imageCount: imageCountOf(message.content),
        local: false,
      }
    case "assistant": {
      const blocks = Array.isArray(message.content)
        ? (message.content as AssistantBlock[])
        : []
      return {
        kind: "assistant",
        key: `m${index}`,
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
        key: `m${index}`,
        command: message.command ?? "",
        output: message.output ?? "",
        exitCode: message.exitCode ?? null,
      }
    default: {
      const body = textOf(message.content)
      if (message.display === false || body === "") return null
      return {
        kind: "receipt",
        key: `m${index}`,
        label: message.customType ?? message.role,
        body,
      }
    }
  }
}

const reduceMessages = (messages: PiMessage[]): ChatEntry[] => {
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
    const entry = entryFromMessage(message, index)
    if (entry === null) return
    if (entry.kind === "assistant") {
      for (const tool of entry.tools) toolOwners.set(tool.toolCallId, tool)
    }
    entries.push(entry)
  })
  return entries
}

const statsOf = (raw: Json | null): ChatStats | null => {
  if (raw === null) return null
  const tokens = raw.tokens as
    | { input?: number; cacheRead?: number }
    | undefined
  const context = raw.contextUsage as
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
    cost: typeof raw.cost === "number" ? raw.cost : null,
    cacheHitPercent: readTotal > 0 ? Math.round((cacheRead / readTotal) * 100) : null,
  }
}

/* ————— the controller ————— */

export type ChatController = {
  getModel: () => ChatModel
  subscribe: (listener: () => void) => () => void
  prompt: (message: string, images?: Json[]) => Promise<void>
  steer: (message: string) => Promise<void>
  followUp: (message: string) => Promise<void>
  abort: () => Promise<void>
  respond: (requestId: string, response: Json) => Promise<void>
  command: (command: Json) => Promise<Json>
  stop: () => void
}

export const createChatController = (transport: ChatTransport): ChatController => {
  let model: ChatModel = {
    connection: "connecting",
    status: "starting",
    modelName: null,
    thinkingLevel: null,
    stats: null,
    entries: [],
    live: null,
    queue: { steering: [], followUp: [] },
    pendingRequests: [],
    statusLines: [],
    widgets: [],
    sessionFile: null,
    exit: null,
    notices: [],
  }
  /* Entries appended from message_end since the last snapshot; the next
     snapshot replaces confirmed + folded together. */
  let confirmed: ChatEntry[] = []
  let folded: ChatEntry[] = []
  let localUser: ChatEntry[] = []
  let live: LiveTail | null = null
  const liveTools = new Map<string, ToolCallView>()

  const listeners = new Set<() => void>()
  let scheduled = false
  const publish = (): void => {
    /* Coalesce delta storms: one React render per animation frame. */
    if (scheduled) return
    scheduled = true
    requestAnimationFrame(() => {
      scheduled = false
      model = {
        ...model,
        entries: [...confirmed, ...folded, ...localUser],
        live: live === null ? null : { ...live, tools: [...liveTools.values()] },
      }
      for (const listener of listeners) listener()
    })
  }

  const queueTexts = (items: unknown[]): string[] =>
    items.map((item) => {
      if (typeof item === "string") return item
      const record = item as Json
      if (typeof record.message === "string") return record.message
      if (typeof record.text === "string") return record.text
      return JSON.stringify(item)
    })

  const applySnapshot = (state: BridgeState): void => {
    confirmed = reduceMessages(state.messages)
    folded = []
    if (state.status !== "running") {
      localUser = []
      live = null
      liveTools.clear()
    }
    model = {
      ...model,
      connection: "live",
      status: state.status,
      modelName:
        state.model !== null && typeof state.model.name === "string"
          ? state.model.name
          : state.model !== null && typeof state.model.id === "string"
            ? state.model.id
            : null,
      thinkingLevel: state.thinkingLevel,
      stats: statsOf(state.stats),
      queue: {
        steering: queueTexts(state.queue.steering),
        followUp: queueTexts(state.queue.followUp),
      },
      pendingRequests: state.pendingRequests,
      statusLines: Object.values(state.statusLines),
      widgets: Object.values(state.widgets).map((w) => w.lines),
      sessionFile: state.sessionFile,
      exit: state.exit,
    }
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

  const notice = (tone: string, message: string): void => {
    model = {
      ...model,
      notices: [...model.notices.slice(-3), { key: nextKey("n"), tone, message }],
    }
    publish()
  }

  const applyEvent = (event: Json): void => {
    switch (event.type) {
      case "agent_start":
        model = { ...model, status: "running" }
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
          const text = textOf(message.content)
          localUser = localUser.filter(
            (entry) => !(entry.kind === "user" && entry.local && entry.text === text),
          )
        }
        if (message.role === "assistant") {
          live = null
          /* keep running tools painting until their execution ends */
        }
        const entry = entryFromMessage(message, 0)
        if (entry !== null) {
          entry.key = nextKey("f")
          if (entry.kind === "assistant") {
            for (const tool of entry.tools) {
              const seen = liveTools.get(tool.toolCallId)
              if (seen !== undefined) {
                tool.partial = seen.partial
                tool.resultText = seen.resultText
                tool.details = seen.details
                tool.isError = seen.isError
                tool.done = seen.done
                liveTools.set(tool.toolCallId, tool)
              } else {
                tool.done = false
                liveTools.set(tool.toolCallId, tool)
              }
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

  const stop = transport.subscribe(
    (line: BridgeLine) => {
      if (line.type === "snapshot") applySnapshot(line.state)
      else if (line.type === "event") applyEvent(line.event)
    },
    () => {
      model = { ...model, connection: "lost" }
      publish()
    },
  )

  return {
    getModel: () => model,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    prompt: async (message, images) => {
      localUser = [
        ...localUser,
        {
          kind: "user",
          key: nextKey("u"),
          text: message,
          imageCount: images?.length ?? 0,
          local: true,
        },
      ]
      publish()
      const command: Json = { type: "prompt", message }
      if (images !== undefined && images.length > 0) command.images = images
      if (model.status === "running") command.streamingBehavior = "steer"
      const response = await transport.command(command)
      if (response.success === false) {
        localUser = localUser.slice(0, -1)
        notice("error", String(response.error ?? "the prompt was refused"))
      }
    },
    steer: async (message) => {
      await transport.command({ type: "prompt", message, streamingBehavior: "steer" })
    },
    followUp: async (message) => {
      await transport.command({ type: "prompt", message, streamingBehavior: "followUp" })
    },
    abort: async () => {
      await transport.command({ type: "abort" })
    },
    respond: async (requestId, response) => {
      await transport.command({
        type: "extension_ui_response",
        id: requestId,
        ...response,
      })
    },
    command: (command) => transport.command(command),
    stop,
  }
}
