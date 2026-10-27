
import type { GatedCallKind } from "./permissions"
import type { GatedAsk, ProgramCall } from "./program-calls"
import type {
  ChildTransport,
  ConversationAskRequest,
  ConversationChip,
  ConversationEvent,
  ConversationItem,
  ConversationPart,
  ConversationRequest,
  ProgramDescription,
  ProgramSetting,
} from "./index"
import { isRecord, numberOf, speakably, stringOf, tokensOf, toolBody, withoutKey, type ToolPart } from "./transport-helpers"
import { acpMcpServers } from "./mcp-registration"


export type OpencodeResume = { readonly sessionId: string }

const SESSION_ID = /^[A-Za-z0-9_-]{1,128}$/

export const opencodeResumeOf = (resume: unknown): OpencodeResume | undefined =>
  isRecord(resume) && typeof resume.sessionId === "string" && SESSION_ID.test(resume.sessionId) ? { sessionId: resume.sessionId } : undefined


const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_IMAGES_PER_PROMPT = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024
export const TOOL_OUTPUT_HEAD_BYTES = 16 * 1024

const RESERVED = Object.freeze({ model: "model", effort: "effort", permissionMode: "permissionMode", compact: "compact", fork: "fork" })
const MODE_OPTION = "mode"

type Verb = "init" | "init-load" | "new" | "load" | "turn" | "compact" | "set"
type Ack = "turn" | "compact" | "answer" | "abort"

const requestIdOf = (commandId: string, verb: Verb): string => `${commandId}#${verb}`
const ackIdOf = (commandId: string, ack: Ack, requestId?: string): string =>
  `${commandId}#ack:${ack}${requestId === undefined ? "" : `:${requestId}`}`

type ParsedId =
  | { readonly commandId: string; readonly verb: Verb }
  | { readonly commandId: string; readonly verb: "ack"; readonly ack: Ack; readonly requestId?: string }

const VERBS: readonly Verb[] = ["init", "init-load", "new", "load", "turn", "compact", "set"]
const ACKS: readonly Ack[] = ["turn", "compact", "answer", "abort"]

const parseId = (id: unknown): ParsedId | undefined => {
  if (typeof id !== "string") return undefined
  const hash = id.indexOf("#")
  if (hash <= 0) return undefined
  const commandId = id.slice(0, hash)
  const rest = id.slice(hash + 1)
  if (rest.startsWith("ack:")) {
    const [ack, ...requestId] = rest.slice(4).split(":")
    if (!ACKS.includes(ack as Ack)) return undefined
    return { commandId, verb: "ack", ack: ack as Ack, ...(requestId.length === 0 ? {} : { requestId: requestId.join(":") }) }
  }
  return VERBS.includes(rest as Verb) ? { commandId, verb: rest as Verb } : undefined
}

const rpc = (id: string, method: string, params: Record<string, unknown>): Record<string, unknown> =>
  ({ jsonrpc: "2.0", id, method, params })

const notification = (method: string, params: Record<string, unknown>): Record<string, unknown> =>
  ({ jsonrpc: "2.0", method, params })

const ack = (commandId: string, verb: Ack, requestId?: string): Record<string, unknown> =>
  rpc(ackIdOf(commandId, verb, requestId), "session/list", { cwd: "." })

const INITIALIZE_PARAMS = Object.freeze({
  protocolVersion: 1,
  clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
  clientInfo: { name: "tend", version: "0.1.0" },
})

const handshake = (commandId: string, resume: unknown): readonly unknown[] => {
  const named = opencodeResumeOf(resume)
  return [
    rpc(requestIdOf(commandId, named === undefined ? "init" : "init-load"), "initialize", { ...INITIALIZE_PARAMS }),
    named === undefined
      ? rpc(requestIdOf(commandId, "new"), "session/new", { cwd: ".", mcpServers: acpMcpServers() })
      : rpc(requestIdOf(commandId, "load"), "session/load", { sessionId: named.sessionId, cwd: ".", mcpServers: acpMcpServers() }),
  ]
}

const sessionIdOf = (resume: unknown): string => {
  const named = opencodeResumeOf(resume)
  return named === undefined ? speakably("OpenCode has not opened a session yet; its session id is not known.") : named.sessionId
}

type ContentBlock = Record<string, unknown>

const encodePrompt = (request: Extract<ConversationRequest, { kind: "prompt" }>, commandId: string, sessionId: string): readonly unknown[] => {
  const attachments = request.attachments ?? []
  if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
    speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
  }
  const images: ContentBlock[] = []
  const links: ContentBlock[] = []
  for (const attachment of attachments) {
    if (attachment.mimeType.startsWith("image/") && attachment.base64 !== undefined) {
      if (images.length >= MAX_IMAGES_PER_PROMPT || attachment.sizeBytes > MAX_IMAGE_BYTES) {
        speakably("A prompt can carry at most four images of at most 8 MiB each.")
      }
      images.push({ type: "image", data: attachment.base64, mimeType: attachment.mimeType })
      continue
    }
    links.push({ type: "resource_link", uri: `file://${attachment.path}`, name: attachment.name, mimeType: attachment.mimeType, size: attachment.sizeBytes })
    if (attachment.note !== null) links.push({ type: "text", text: attachment.note })
  }
  const words = request.message === "" && images.length + links.length > 0 ? "Please inspect the attached files." : request.message
  const prompt: ContentBlock[] = [...(words === "" ? [] : [{ type: "text", text: words }]), ...images, ...links]
  return [
    rpc(requestIdOf(commandId, "turn"), "session/prompt", { sessionId, prompt }),
    ack(commandId, "turn"),
  ]
}

type AskDetail = { readonly id: unknown; readonly options: readonly string[]; readonly unrenderable?: string }

const askDetailOf = (detail: unknown): AskDetail => {
  if (!isRecord(detail) || (typeof detail.id !== "string" && typeof detail.id !== "number")) {
    return speakably("OpenCode's answer needs the ask's own request; it was not remembered.")
  }
  const options = Array.isArray(detail.options) ? detail.options.filter((option): option is string => typeof option === "string") : []
  return { id: detail.id, options, ...(typeof detail.unrenderable === "string" ? { unrenderable: detail.unrenderable } : {}) }
}

const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>, commandId: string): readonly unknown[] => {
  const detail = askDetailOf(request.detail)
  const answer = request.answer
  if (detail.unrenderable !== undefined) {
    if (answer.kind !== "cancelled" && !(answer.kind === "choice" && answer.value === "decline")) {
      return speakably("Tend cannot show this request; decline it.")
    }
    return [
      refusal(detail.id, `The person declined ${detail.unrenderable}, which Tend could not show them.`),
      ack(commandId, "answer", request.requestId),
    ]
  }
  const outcome = answer.kind === "cancelled"
    ? { outcome: "cancelled" }
    : answer.kind === "choice" && detail.options.includes(answer.value)
      ? { outcome: "selected", optionId: answer.value }
      : speakably(`OpenCode's permission takes one of its options (${detail.options.join(", ")}), not ${answer.kind === "choice" ? `"${answer.value}"` : "words"}.`)
  return [
    { jsonrpc: "2.0", id: detail.id, result: { outcome } },
    ack(commandId, "answer", request.requestId),
  ]
}

const encode: ChildTransport["encode"] = (request, context) => {
  const { commandId } = context
  switch (request.kind) {
    case "prompt":
      return encodePrompt(request, commandId, currentSessionIdOf(context))
    case "abort":
      return [notification("session/cancel", { sessionId: currentSessionIdOf(context) }), ack(commandId, "abort")]
    case "withdraw":
      return speakably("OpenCode keeps no queue of its own to take back.")
    case "respond":
      return encodeAnswer(request, commandId)
    case "configure": {
      const setting = request.setting
      if (setting === RESERVED.compact) {
        return [
          rpc(requestIdOf(commandId, "compact"), "session/prompt", { sessionId: currentSessionIdOf(context), prompt: [{ type: "text", text: "/compact" }] }),
          ack(commandId, "compact"),
        ]
      }
      if (setting === RESERVED.fork) return speakably("OpenCode has no fork before a message: it copies a whole session, so a branch is a new conversation.")
      const value = stringOf(request.value)
      if (value === undefined || value === "") return speakably(`OpenCode's "${setting}" setting takes one of its values.`)
      const configId = setting === RESERVED.permissionMode ? MODE_OPTION : setting
      return [rpc(requestIdOf(commandId, "set"), "session/set_config_option", { sessionId: currentSessionIdOf(context), configId, value })]
    }
    case "describe":
      return []
    case "history":
      return []
    case "probe":
      return request.probe.kind === "describe"
        ? handshake(commandId, context.resume)
        : speakably("OpenCode keeps no transcript Tend can read; there is no history read to probe.")
  }
}



type ConfigOption = {
  readonly id: string
  readonly name: string
  readonly kind: "select" | "text"
  readonly value?: string
  readonly options: readonly { readonly value: string; readonly label: string; readonly description?: string }[]
}

type OpenItem = {
  readonly role: "user" | "agent"
  readonly messageId?: string
  readonly parts: readonly ConversationPart[]
}

export type OpencodeMemo = {
  readonly status: "idle" | "running"
  readonly busy?: string
  readonly loading: boolean
  readonly open?: OpenItem
  readonly tools: Readonly<Record<string, number>>
  readonly asks: Readonly<Record<string, unknown>>
  readonly crossed: readonly string[]
  readonly turns: readonly string[]
  readonly facts: {
    readonly version?: string
    readonly sessionId?: string
    readonly configOptions?: readonly ConfigOption[]
    readonly commands?: readonly { readonly id: string; readonly label: string; readonly description?: string }[]
    readonly usage?: { readonly used: number; readonly size: number; readonly cost?: number; readonly currency?: string }
  }
}

export const OPENCODE_MEMO0: OpencodeMemo = Object.freeze({
  status: "idle",
  loading: false,
  tools: {},
  asks: {},
  crossed: [],
  turns: [],
  facts: {},
})

const memoOf = (memo: unknown): OpencodeMemo =>
  isRecord(memo) && isRecord(memo.facts) && isRecord(memo.tools) && isRecord(memo.asks) && Array.isArray(memo.crossed) && Array.isArray(memo.turns) ? (memo as OpencodeMemo) : OPENCODE_MEMO0

const currentSessionIdOf = (context: { readonly memo?: unknown; readonly resume?: unknown }): string =>
  memoOf(context.memo).facts.sessionId ?? sessionIdOf(context.resume)

type Fold = { events: ConversationEvent[]; memo: OpencodeMemo; reply?: readonly unknown[] }
const nothing = (memo: OpencodeMemo): Fold => ({ events: [], memo })

const statusEvent = (memo: OpencodeMemo): ConversationEvent =>
  ({ kind: "status", status: memo.status, ...(memo.busy === undefined ? {} : { busy: memo.busy }) })

const chipsOf = (memo: OpencodeMemo): Extract<ConversationEvent, { kind: "chips" }> => {
  const usage = memo.facts.usage
  const chips: ConversationChip[] = []
  if (usage !== undefined) {
    const percent = usage.size > 0 ? Math.max(0, Math.min(100, Math.round((usage.used / usage.size) * 100))) : undefined
    chips.push({ id: "context", label: "context", value: `${tokensOf(usage.used)} / ${tokensOf(usage.size)}${percent === undefined ? "" : ` (${String(percent)}%)`}` })
    if (usage.cost !== undefined && usage.cost > 0) {
      chips.push({ label: "cost", value: `${usage.currency === undefined || usage.currency === "USD" ? "$" : `${usage.currency} `}${usage.cost >= 10 ? usage.cost.toFixed(0) : usage.cost.toFixed(2)}` })
    }
  }
  return { kind: "chips", chips }
}

const descriptionOf = (memo: OpencodeMemo): Partial<ProgramDescription> => {
  const { facts } = memo
  const settings: ProgramSetting[] = []
  for (const option of facts.configOptions ?? []) {
    const id = option.id === RESERVED.model ? RESERVED.model : option.id === MODE_OPTION ? RESERVED.permissionMode : option.id
    const worn = id === RESERVED.model || id === RESERVED.permissionMode
    const label = id === RESERVED.permissionMode ? "Mode" : option.name
    if (option.kind === "select") {
      const current = option.value !== undefined && !option.options.some(candidate => candidate.value === option.value) ? [{ value: option.value, label: option.value }] : []
      settings.push({ id, label, kind: "choice", ...(option.value === undefined ? {} : { value: option.value }), worn, options: [...current, ...option.options] })
    } else {
      settings.push({ id, label, kind: "text", ...(option.value === undefined ? {} : { value: option.value }), worn })
    }
  }
  settings.push({ id: RESERVED.compact, label: "Compact the context", kind: "action" })
  return {
    label: "OpenCode",
    settings,
    commands: facts.commands ?? [],
    chips: chipsOf(memo).chips,
    detail: {
      ...(facts.version === undefined ? {} : { version: facts.version }),
      ...(facts.sessionId === undefined ? {} : { sessionId: facts.sessionId }),
    },
  }
}

const configOptionsOf = (value: unknown): readonly ConfigOption[] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((option: unknown): ConfigOption[] => {
    if (!isRecord(option) || typeof option.id !== "string" || option.id === "") return []
    const name = stringOf(option.name) ?? option.id
    const current = stringOf(option.currentValue)
    if (option.type === "select") {
      const options = (Array.isArray(option.options) ? option.options.filter(isRecord) : []).flatMap(candidate =>
        typeof candidate.value === "string"
          ? [{ value: candidate.value, label: stringOf(candidate.name) ?? candidate.value, ...(typeof candidate.description === "string" ? { description: candidate.description } : {}) }]
          : [])
      return [{ id: option.id, name, kind: "select", ...(current === undefined ? {} : { value: current }), options }]
    }
    if (option.type === "boolean") {
      const value = typeof option.currentValue === "boolean" ? String(option.currentValue) : current
      return [{ id: option.id, name, kind: "select", ...(value === undefined ? {} : { value }), options: [{ value: "true", label: "On" }, { value: "false", label: "Off" }] }]
    }
    return [{ id: option.id, name, kind: "text", ...(current === undefined ? {} : { value: current }), options: [] }]
  })
}

const commandsOf = (value: unknown): OpencodeMemo["facts"]["commands"] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((command: unknown) => {
    if (!isRecord(command) || typeof command.name !== "string" || command.name === "") return []
    const description = stringOf(command.description)
    return [{ id: command.name, label: `/${command.name}`, ...(description === undefined || description === "" ? {} : { description }) }]
  })
}

const textOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (isRecord(content)) {
    if (content.type === "text" && typeof content.text === "string") return content.text
    if (content.type === "content") return textOf(content.content)
    if (content.type === "diff") return `${stringOf(content.path) ?? ""}\n${stringOf(content.newText) ?? ""}`
    return ""
  }
  if (!Array.isArray(content)) return ""
  return content.map(textOf).filter(text => text !== "").join("\n")
}

const head = (text: string): string => {
  const encoded = new TextEncoder().encode(text)
  if (encoded.byteLength <= TOOL_OUTPUT_HEAD_BYTES) return text
  return `${new TextDecoder().decode(encoded.slice(0, TOOL_OUTPUT_HEAD_BYTES))}…`
}

const cursorOf = (open: OpenItem): { cursor?: string } => {
  if (open.messageId !== undefined) return { cursor: open.messageId }
  const tool = open.parts.find((part): part is ToolPart => part.kind === "tool")
  return tool === undefined ? {} : { cursor: tool.callId }
}

const closeOpen = (memo: OpencodeMemo, as: "agent" | "note" = "agent"): Fold => {
  const open = memo.open
  const next: OpencodeMemo = { ...memo, open: undefined, tools: {} }
  if (open === undefined || open.parts.length === 0) return nothing(next)
  const item: ConversationItem = as === "note"
    ? { role: "note", parts: [{ kind: "note", text: open.parts.map(part => (part.kind === "text" ? part.text : "")).join(""), note: "compaction" }] }
    : { role: open.role, parts: open.parts }
  return { events: [{ kind: "item", item, ...cursorOf(open) }], memo: next }
}

type Paint = Extract<ConversationEvent, { kind: "delta" }>["delta"]
type PaintOf = Paint extends infer Delta ? (Delta extends { part: number } ? Omit<Delta, "part"> : never) : never
const paint = (memo: OpencodeMemo, part: number, delta: PaintOf): ConversationEvent[] =>
  memo.loading || memo.busy !== undefined ? [] : [{ kind: "delta", delta: { ...delta, part } as Paint }]

const foldChunk = (memo: OpencodeMemo, role: "user" | "agent", kind: "text" | "thinking", update: Record<string, unknown>): Fold => {
  const content = isRecord(update.content) ? update.content : undefined
  if (content?.type === "image") {
    const messageId = stringOf(update.messageId)
    const closed = memo.open !== undefined && memo.open.role === role && (messageId === undefined || memo.open.messageId === messageId) ? nothing(memo) : closeOpen(memo)
    const open: OpenItem = closed.memo.open ?? { role, ...(messageId === undefined ? {} : { messageId }), parts: [] }
    const image: ConversationPart = { kind: "image", ...(typeof content.mimeType === "string" ? { mimeType: content.mimeType } : {}) }
    const next = { ...closed.memo, open: { ...open, parts: [...open.parts, image] } }
    return { events: [...closed.events, ...paint(next, open.parts.length, { op: "open", body: image })], memo: next }
  }
  const text = textOf(update.content)
  const messageId = stringOf(update.messageId)
  const events: ConversationEvent[] = []
  let next = memo
  const same = next.open !== undefined && next.open.role === role && (messageId === undefined || next.open.messageId === undefined || next.open.messageId === messageId)
  if (!same) {
    const closed = closeOpen(next)
    events.push(...closed.events)
    next = closed.memo
  }
  if (next.status === "idle" && !next.loading && role === "agent") {
    next = { ...next, status: "running" }
    events.push(statusEvent(next))
  }
  const open: OpenItem = next.open ?? { role, ...(messageId === undefined ? {} : { messageId }), parts: [] }
  const last = open.parts[open.parts.length - 1]
  if (last !== undefined && last.kind === kind) {
    const parts = [...open.parts.slice(0, -1), { kind, text: last.text + text }]
    next = { ...next, open: { ...open, ...(open.messageId === undefined && messageId !== undefined ? { messageId } : {}), parts } }
    if (text !== "") events.push(...paint(next, parts.length - 1, { op: "append", text }))
    return { events, memo: next }
  }
  const parts = [...open.parts, { kind, text }]
  next = { ...next, open: { ...open, ...(open.messageId === undefined && messageId !== undefined ? { messageId } : {}), parts } }
  events.push(...paint(next, parts.length - 1, { op: "open", body: { kind, text } }))
  return { events, memo: next }
}

const toolStateOf = (status: unknown): ToolPart["state"] =>
  status === "completed" ? "done" : status === "failed" ? "failed" : "running"

const toolDetailOf = (update: Record<string, unknown>, previous: unknown): Record<string, unknown> => ({
  ...(isRecord(previous) ? previous : {}),
  ...(typeof update.kind === "string" ? { kind: update.kind } : {}),
  ...(typeof update.title === "string" ? { title: update.title } : {}),
  ...(Array.isArray(update.locations) ? { locations: update.locations } : {}),
})

const foldTool = (memo: OpencodeMemo, update: Record<string, unknown>, fresh: boolean): Fold => {
  const callId = stringOf(update.toolCallId)
  if (callId === undefined) return nothing(memo)
  const events: ConversationEvent[] = []
  let next = memo
  const index = next.tools[callId]
  if (fresh || index === undefined) {
    if (next.open !== undefined && next.open.role !== "agent") {
      const closed = closeOpen(next)
      events.push(...closed.events)
      next = closed.memo
    }
    if (next.status === "idle" && !next.loading) {
      next = { ...next, status: "running" }
      events.push(statusEvent(next))
    }
    const open: OpenItem = next.open ?? { role: "agent", parts: [] }
    const name = stringOf(update.title) ?? stringOf(update.name) ?? stringOf(update.kind) ?? "tool"
    const body = toolBody(callId, name, update.rawInput, toolStateOf(update.status), {
      ...(update.content === undefined ? {} : { output: head(textOf(update.content)) }),
      detail: toolDetailOf(update, undefined),
    })
    const parts = [...open.parts, body]
    next = { ...next, open: { ...open, parts }, tools: { ...next.tools, [callId]: parts.length - 1 } }
    const at = parts.length - 1
    events.push(...paint(next, at, body.state === "running" ? { op: "open", body } : { op: "close", body }))
    return { events, memo: next }
  }
  const open = next.open
  const standing = open?.parts[index]
  if (open === undefined || standing === undefined || standing.kind !== "tool") return nothing(memo)
  const state = update.status === undefined || update.status === null ? standing.state : toolStateOf(update.status)
  const output = update.content !== undefined && update.content !== null
    ? head(textOf(update.content))
    : isRecord(update.rawOutput) && typeof update.rawOutput.output === "string" ? head(update.rawOutput.output) : standing.output
  const body = toolBody(callId, standing.name, update.rawInput ?? standing.input, state, {
    ...(output === undefined ? {} : { output }),
    detail: toolDetailOf(update, standing.detail),
  })
  const parts = open.parts.map((part, at) => (at === index ? body : part))
  next = { ...next, open: { ...open, parts } }
  events.push(...paint(next, index, state === "running" ? { op: "open", body } : { op: "close", body }))
  return { events, memo: next }
}

const decodeUpdate = (memo: OpencodeMemo, update: Record<string, unknown>): Fold => {
  switch (update.sessionUpdate) {
    case "user_message_chunk":
      return foldChunk(memo, "user", "text", update)
    case "agent_message_chunk":
      return foldChunk(memo, "agent", "text", update)
    case "agent_thought_chunk":
      return foldChunk(memo, "agent", "thinking", update)
    case "tool_call":
      return foldTool(memo, update, true)
    case "tool_call_update":
      return foldTool(memo, update, false)
    case "usage_update": {
      const used = numberOf(update.used)
      const size = numberOf(update.size)
      if (used === undefined || size === undefined) return nothing(memo)
      const cost = isRecord(update.cost) ? numberOf(update.cost.amount) : undefined
      const currency = isRecord(update.cost) ? stringOf(update.cost.currency) : undefined
      const next: OpencodeMemo = { ...memo, facts: { ...memo.facts, usage: { used, size, ...(cost === undefined ? {} : { cost }), ...(currency === undefined ? {} : { currency }) } } }
      return { events: [chipsOf(next)], memo: next }
    }
    case "available_commands_update": {
      const commands = commandsOf(update.availableCommands)
      if (commands === undefined) return nothing(memo)
      const next: OpencodeMemo = { ...memo, facts: { ...memo.facts, commands } }
      return { events: [{ kind: "described", program: descriptionOf(next) }], memo: next }
    }
    case "config_option_update": {
      const configOptions = configOptionsOf(update.configOptions)
      if (configOptions === undefined) return nothing(memo)
      const next: OpencodeMemo = { ...memo, facts: { ...memo.facts, configOptions } }
      return { events: [{ kind: "described", program: descriptionOf(next) }], memo: next }
    }
    default:
      return nothing(memo)
  }
}

const summaryOf = (toolCall: Record<string, unknown>): string => {
  const input = isRecord(toolCall.rawInput) ? toolCall.rawInput : {}
  return stringOf(input.command) ?? stringOf(toolCall.title) ?? stringOf(input.filePath) ?? stringOf(input.filepath) ?? "a tool"
}

const OPENCODE_KINDS: Readonly<Record<string, { kind: GatedCallKind; fields: readonly string[] }>> = {
  execute: { kind: "shell", fields: ["command"] },
  edit: { kind: "edit", fields: ["filePath", "filepath", "path"] },
  read: { kind: "read", fields: ["filePath", "filepath", "path"] },
  search: { kind: "read", fields: ["path"] },
  fetch: { kind: "web", fields: ["url"] },
}

const optionOfKind = (options: readonly Record<string, unknown>[], kind: string): string | undefined =>
  stringOf(options.find((option) => option.kind === kind)?.optionId)

const gatedAskOf = (params: Record<string, unknown>): GatedAsk | undefined => {
  const toolCall = isRecord(params.toolCall) ? params.toolCall : {}
  const options = Array.isArray(params.options) ? params.options.filter(isRecord) : []
  const allow = optionOfKind(options, "allow_once")
  const refuse = optionOfKind(options, "reject_once") ?? optionOfKind(options, "reject_always")
  if (allow === undefined || refuse === undefined) return undefined
  const input = isRecord(toolCall.rawInput) ? toolCall.rawInput : {}
  const reading = OPENCODE_KINDS[stringOf(toolCall.kind) ?? ""]
  const tool = stringOf(toolCall.title) ?? stringOf(toolCall.kind) ?? "tool"
  const named = reading?.fields.map((field) => stringOf(input[field])).find((value) => value !== undefined)
  const call: ProgramCall = reading === undefined || named === undefined
    ? { kind: "other", tool, subject: `${tool} ${JSON.stringify(input)}` }
    : { kind: reading.kind, tool, subject: named }
  return { calls: [call], allow, refuse }
}

const askOf = (id: string | number, params: Record<string, unknown>): ConversationAskRequest => {
  const toolCall = isRecord(params.toolCall) ? params.toolCall : {}
  const options = (Array.isArray(params.options) ? params.options.filter(isRecord) : []).flatMap(option =>
    typeof option.optionId === "string" ? [{ value: option.optionId, label: stringOf(option.name) ?? option.optionId }] : [])
  const kind = stringOf(toolCall.kind)
  return {
    requestId: String(id),
    kind: "permission",
    title: kind === undefined ? "OpenCode asks" : `OpenCode wants to ${kind === "execute" ? "run a command" : kind === "edit" ? "edit a file" : kind}`,
    message: summaryOf(toolCall),
    options,
    detail: { id, options: options.map(option => option.value), toolCall },
  }
}

const refusal = (id: unknown, message: string): Record<string, unknown> =>
  ({ jsonrpc: "2.0", id, error: { code: -32601, message } })

const note = (text: string, detail?: unknown, kind: "system" | "aborted" | "compaction" | "error" = "system"): ConversationEvent =>
  ({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: kind }], ...(detail === undefined ? {} : { detail }) } })

const decodeRequest = (memo: OpencodeMemo, frame: Record<string, unknown>): Fold => {
  const id = frame.id
  const method = stringOf(frame.method) ?? "unknown"
  const params = isRecord(frame.params) ? frame.params : {}
  if (typeof id !== "string" && typeof id !== "number") {
    return { events: [note(`OpenCode raised a ${method} request without an id; Tend cannot answer it.`, frame)], memo }
  }
  if (method === "session/request_permission") {
    const ask = askOf(id, params)
    const gated = gatedAskOf(params)
    return { events: [{ kind: "request", ask, ...(gated === undefined ? {} : { gated }) }], memo: { ...memo, asks: { ...memo.asks, [ask.requestId]: id } } }
  }
  if (method.startsWith("fs/") || method.startsWith("terminal/")) {
    return {
      events: [note(`OpenCode raised a ${method} request Tend does not answer; it was refused.`, frame)],
      memo,
      reply: [refusal(id, `Tend does not serve ${method}`)],
    }
  }
  return { events: [{ kind: "request", ask: {
    requestId: String(id),
    kind: "permission",
    title: "OpenCode asks",
    message: `OpenCode raised "${method}", which Tend cannot show. Decline it here; OpenCode hears that you declined.`,
    options: [{ value: "decline", label: "Decline" }],
    detail: { id, options: ["decline"], unrenderable: method },
  } }], memo }
}

const cancelAsks = (memo: OpencodeMemo): Fold => {
  const pending = Object.entries(memo.asks)
  if (pending.length === 0) return nothing(memo)
  return {
    events: pending.map(([requestId]) => ({ kind: "answered", requestId })),
    memo: { ...memo, asks: {} },
    reply: pending.map(([, id]) => ({ jsonrpc: "2.0", id, result: { outcome: { outcome: "cancelled" } } })),
  }
}

const endUnheldRun = (memo: OpencodeMemo): Fold => {
  if (memo.turns.length > 0 || memo.status !== "running" || memo.busy !== undefined) return nothing(memo)
  const closed = closeOpen(memo, "agent")
  const next: OpencodeMemo = { ...closed.memo, status: "idle" }
  return { events: [...closed.events, statusEvent(next), { kind: "settled" }], memo: next }
}

const endTurn = (memo: OpencodeMemo, commandId: string, frame: Record<string, unknown>, compaction: boolean): Fold => {
  const crossed = memo.crossed.includes(commandId) ? memo.crossed.filter(candidate => candidate !== commandId) : [...memo.crossed, commandId]
  const turns = memo.turns.filter(candidate => candidate !== commandId)
  if (turns.length > 0) return { events: [], memo: { ...memo, crossed, turns } }
  const events: ConversationEvent[] = []
  const closed = closeOpen(memo, compaction ? "note" : "agent")
  events.push(...closed.events)
  const next: OpencodeMemo = { ...closed.memo, status: "idle", busy: undefined, crossed, turns }
  const result = isRecord(frame.result) ? frame.result : undefined
  const error = isRecord(frame.error) ? frame.error : undefined
  if (error !== undefined) {
    events.push(note(stringOf(error.message) ?? "OpenCode reported an error.", error, "error"))
  } else if (result?.stopReason === "cancelled") {
    events.push(note("(cancelled)", undefined, "aborted"))
  } else if (result?.stopReason === "refusal") {
    events.push(note("OpenCode refused to continue this turn.", result))
  }
  events.push(statusEvent(next), { kind: "settled" })
  const cancelled = cancelAsks(next)
  return { events: [...events, ...cancelled.events], memo: cancelled.memo, ...(cancelled.reply === undefined ? {} : { reply: cancelled.reply }) }
}

const decodeResponse = (memo: OpencodeMemo, frame: Record<string, unknown>, parsed: ParsedId): Fold => {
  const result = isRecord(frame.result) ? frame.result : undefined
  const error = isRecord(frame.error) ? frame.error : undefined
  const message = stringOf(error?.message) ?? "OpenCode refused."
  const { commandId } = parsed
  switch (parsed.verb) {
    case "init":
    case "init-load": {
      if (error !== undefined) return { events: [{ kind: "refused", commandId, message }], memo }
      const info = isRecord(result?.agentInfo) ? result.agentInfo : {}
      const next: OpencodeMemo = { ...memo, loading: parsed.verb === "init-load", facts: { ...memo.facts, ...(typeof info.version === "string" ? { version: info.version } : {}) } }
      return { events: [{ kind: "described", program: descriptionOf(next) }], memo: next }
    }
    case "new":
    case "load": {
      if (error !== undefined) {
        if (parsed.verb === "load") {
          return {
            events: [{ kind: "refused", commandId, message: `OpenCode could not load its session (${message}); the conversation was not revived and its session is kept for the next try.` }],
            memo: { ...closeOpen({ ...memo, loading: false }).memo },
          }
        }
        return { events: [{ kind: "refused", commandId, message }], memo }
      }
      const events: ConversationEvent[] = []
      let next = memo
      if (parsed.verb === "load") {
        const closed = closeOpen(next)
        events.push(...closed.events)
        next = { ...closed.memo, loading: false }
      }
      const sessionId = stringOf(result?.sessionId) ?? next.facts.sessionId
      const configOptions = configOptionsOf(result?.configOptions)
      if (configOptions === undefined && isRecord(result?.models)) {
        const version = next.facts.version
        return {
          events: [...events, { kind: "refused", commandId, message: `OpenCode ${version === undefined ? "" : `${version} `}uses the older ACP model API. Tend requires session/set_config_option and the configOptions session response (OpenCode 1.18 or newer).` }],
          memo: { ...next, loading: false },
        }
      }
      next = { ...next, status: "idle", facts: { ...next.facts, ...(sessionId === undefined ? {} : { sessionId }), ...(configOptions === undefined ? {} : { configOptions }) } }
      if (sessionId !== undefined && sessionId !== memo.facts.sessionId) events.push({ kind: "resume", resume: { sessionId } })
      events.push({ kind: "described", program: descriptionOf(next), commandId }, { kind: "accepted", commandId })
      return { events, memo: next }
    }
    case "turn":
      return endTurn(memo, commandId, frame, false)
    case "compact":
      return endTurn(memo, commandId, frame, true)
    case "set": {
      if (error !== undefined) return { events: [{ kind: "refused", commandId, message }], memo }
      const configOptions = configOptionsOf(result?.configOptions)
      const next: OpencodeMemo = configOptions === undefined ? memo : { ...memo, facts: { ...memo.facts, configOptions } }
      return { events: [...(configOptions === undefined ? [] : [{ kind: "described" as const, program: descriptionOf(next) }]), { kind: "accepted", commandId }], memo: next }
    }
    case "ack": {
      const events: ConversationEvent[] = [{ kind: "accepted", commandId }]
      let next = memo
      if ((parsed.ack === "turn" || parsed.ack === "compact") && next.crossed.includes(commandId)) {
        next = { ...next, crossed: next.crossed.filter(candidate => candidate !== commandId) }
      } else if (parsed.ack === "turn" || parsed.ack === "compact") {
        next = { ...next, crossed: [...next.crossed, commandId], turns: [...next.turns, commandId] }
        if (parsed.ack === "compact") {
          next = { ...next, status: "running", busy: "compacting" }
          events.push(statusEvent(next))
        } else if (next.status === "idle") {
          next = { ...next, status: "running" }
          events.push(statusEvent(next))
        }
      } else if (parsed.ack === "answer" && parsed.requestId !== undefined) {
        next = { ...next, asks: withoutKey(next.asks, parsed.requestId) }
      } else if (parsed.ack === "abort") {
        const cancelled = cancelAsks(next)
        const unheld = endUnheldRun(cancelled.memo)
        return { events: [...events, ...cancelled.events, ...unheld.events], memo: unheld.memo, ...(cancelled.reply === undefined ? {} : { reply: cancelled.reply }) }
      }
      return { events, memo: next }
    }
  }
}

const decode: ChildTransport["decode"] = (frame, previous) => {
  const memo = memoOf(previous)
  if (!isRecord(frame) || frame.jsonrpc !== "2.0") return nothing(memo)
  if (typeof frame.method === "string") {
    if (frame.id === undefined || frame.id === null) {
      if (frame.method !== "session/update") return nothing(memo)
      const params = isRecord(frame.params) ? frame.params : {}
      const update = isRecord(params.update) ? params.update : undefined
      if (update === undefined) return nothing(memo)
      const sessionId = stringOf(params.sessionId)
      const named = memo.facts.sessionId === undefined && sessionId !== undefined ? { ...memo, facts: { ...memo.facts, sessionId } } : memo
      return decodeUpdate(named, update)
    }
    return decodeRequest(memo, frame)
  }
  const parsed = parseId(frame.id)
  if (parsed === undefined) return nothing(memo)
  return decodeResponse(memo, frame, parsed)
}


/** OpenCode's transport, whole. Pure: the same frame and memo always
 *  answer the same events, memo and reply; no clock is read. */
export const opencodeTransport = (): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  deliveries: ["steer"] as const,
  promptLimits: { attachments: MAX_ATTACHMENTS_PER_PROMPT, images: MAX_IMAGES_PER_PROMPT },
  probe: [{ kind: "describe" as const }] as const,
  memo0: OPENCODE_MEMO0,
  liveHistory: "events" as const,
  encode,
  decode,
})
