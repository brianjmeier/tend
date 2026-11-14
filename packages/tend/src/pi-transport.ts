
import type {
  AgentModelInventory,
  ChildTransport,
  ConversationAskRequest,
  ConversationChip,
  ConversationEvent,
  ConversationItem,
  ConversationPart,
  ConversationRequest,
  MessageDelivery,
  ProgramDescription,
  ProgramSetting,
} from "./index"
import { PROMPT_DISPOSITIONS, type PromptDisposition } from "./machines"
import { BUDGET_WINDOW, CONTENT_FILTERED, MODEL_MISSING_WINDOW, OUTAGE_WINDOW, RATE_LIMITED_WINDOW, SIGNED_OUT_WINDOW } from "./handle"
import { secretAskOf } from "../../protocol/src/wire-vocabulary"

export const FREEFORM_SENTINEL = "\u270f\ufe0f Type custom response..."

export const isFreeformOption = (option: string): boolean =>
  option === FREEFORM_SENTINEL || /^\u270f\ufe0f?\s*type (a )?custom (response|answer)/i.test(option)
import { attachedFileLine, withAttachmentManifest } from "../../protocol/src/conversation-pages"
import { LAST_REPLY_STATUS_KEY, outputRateOf, providerReplyOf } from "../../protocol/src/provider-output-rate"
import { catalogUnavailable, isRecord, selectOf, speakably, stringOf, textBlocksOf as textOf, tokensOf, toolBodyWith, UNNAMED_LIMIT_WINDOW, usageLimitOf, withoutKey, type ToolPart } from "./transport-helpers"
import { providerReasonOf } from "./limit-words"
import { countedCallsOf, type CodeModeRun } from "../../protocol/src/code-mode-run"
import { PI_CODE_MODE } from "./agent-guidance"
import { MODEL_LISTING_STATUS_KEY, modelListingOf, type ModelListingReport } from "../../protocol/src/model-listing"

const PI_CATALOG_STATE = "tend-model-state"
const PI_CATALOG_MODELS = "tend-model-list"
const catalogText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
const price = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0
/** Pi lists USD per 1M tokens; a station's price cap reads `cost.input`. */
const catalogCost = (cost: unknown): { cost?: { input: number; output: number } } =>
  isRecord(cost) && price(cost.input) && price(cost.output) ? { cost: { input: cost.input, output: cost.output } } : {}
export const piModelInventory = (state: unknown, models: unknown): AgentModelInventory => {
  const offered = isRecord(models) ? models.models : undefined
  if (!Array.isArray(offered)) throw catalogUnavailable("Pi's model list answer carried no list of models")
  if (offered.length === 0) throw catalogUnavailable("Pi listed no models")
  if (offered.length > 512) throw catalogUnavailable(`Pi listed ${offered.length} models, more than the 512 a picker holds`)
  const seen = new Set<string>()
  const rows = offered.flatMap((raw, index) => {
    if (!isRecord(raw) || !catalogText(raw.provider, 64) || !catalogText(raw.id, 200)) throw catalogUnavailable(`Pi's model ${index + 1} has no usable provider and id`)
    const value = `${raw.provider}/${raw.id}`
    if (seen.has(value)) return []
    seen.add(value)
    return [{ value, provider: raw.provider, id: raw.id, name: catalogText(raw.name, 200) ? raw.name : raw.id, ...catalogCost(raw.cost) }]
  })
  const data = isRecord(state) ? state : undefined
  const selected = isRecord(data?.model) ? data.model : undefined
  const value = selected && catalogText(selected.provider, 64) && catalogText(selected.id, 200) ? `${selected.provider}/${selected.id}` : undefined
  const name = catalogText(selected?.name, 200) ? selected.name : rows.find(row => row.value === value)?.name
  const effort = catalogText(data?.thinkingLevel, 80) ? data.thinkingLevel : undefined
  return { rows, ...(value === undefined && effort === undefined ? {} : { nativeDefault: {
    scope: "workspace" as const,
    ...(value === undefined ? {} : { model: { value, ...(name === undefined ? {} : { name }) } }),
    ...(effort === undefined ? {} : { effort }),
  } }) }
}
const listingFailureOf = (report: ModelListingReport): NonNullable<AgentModelInventory["listingFailure"]> => {
  const cached = report.failed.flatMap(({ checkedAt }) => checkedAt === null ? [] : [checkedAt])
  return {
    cachedAt: cached.length === 0 ? null : new Date(Math.min(...cached)).toISOString(),
    reasons: report.failed.map(({ provider, error }) => `${provider}: ${error}`),
  }
}
export const piCatalogExchange = () => {
  let state: unknown
  let models: unknown
  let listing: ModelListingReport | null = null
  return {
    requests: [{ type: "get_state", id: PI_CATALOG_STATE }, { type: "get_available_models", id: PI_CATALOG_MODELS }],
    accept(frame: unknown): boolean {
      if (isRecord(frame) && frame.type === "extension_ui_request" && frame.method === "setStatus" && frame.statusKey === MODEL_LISTING_STATUS_KEY) {
        listing = modelListingOf(frame.statusText)
        return false
      }
      if (!isRecord(frame) || frame.type !== "response" || frame.id !== PI_CATALOG_STATE && frame.id !== PI_CATALOG_MODELS) return false
      if (frame.success !== true) throw catalogUnavailable(`Pi refused ${frame.id === PI_CATALOG_STATE ? "get_state" : "get_available_models"}`)
      if (frame.id === PI_CATALOG_STATE) state = frame.data
      if (frame.id === PI_CATALOG_MODELS) models = frame.data
      return state !== undefined && models !== undefined
    },
    inventory(): AgentModelInventory {
      if (state === undefined || models === undefined) throw catalogUnavailable("Pi has not answered both model requests")
      const inventory = piModelInventory(state, models)
      return listing === null ? inventory : { ...inventory, listingFailure: listingFailureOf(listing) }
    },
  }
}
const HAND_STATUS_KEY = "hand"

/** The session file pi opens for a conversation: the one it last named
 *  through `resume` — by its NAME, inside the state directory Tend hands
 *  over (a fork moved the session to a file beside the first) — else the
 *  directory's own `session.jsonl`. pi speaks the file's absolute path; only
 *  its last segment is kept, because the directory is Tend's and moves
 *  with the record (a remote-state migration, a home that changed) while
 *  the resume is persisted verbatim and never rewritten. Pure, so
 *  `command` and the resting read agree. */
export const piSessionFileOf = (stateDir: string, resume?: unknown): string => {
  const named = isRecord(resume) && typeof resume.sessionFile === "string" ? resume.sessionFile : undefined
  const name = named?.slice(named.lastIndexOf("/") + 1)
  const usable = name !== undefined && name !== "" && name !== "." && name !== ".."
  return usable ? `${stateDir}/${name}` : `${stateDir}/session.jsonl`
}

const TERMINAL_ESCAPES = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]/g
export const plainStatusText = (text: string): string => text.replace(TERMINAL_ESCAPES, "")

const outputRateOfStatus = (text: unknown): number | null | undefined => {
  if (typeof text !== "string") return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return undefined
  }
  const reply = providerReplyOf(parsed)
  return reply === null ? undefined : outputRateOf(reply)
}


const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_IMAGES_PER_PROMPT = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

const modelOf = (value: unknown): { provider: string; modelId: string } => {
  if (isRecord(value) && typeof value.provider === "string" && typeof value.modelId === "string") {
    return { provider: value.provider, modelId: value.modelId }
  }
  if (typeof value === "string") {
    const slash = value.indexOf("/")
    if (slash > 0 && slash < value.length - 1) return { provider: value.slice(0, slash), modelId: value.slice(slash + 1) }
  }
  return speakably('pi\'s "model" setting takes "provider/modelId" or {provider, modelId}.')
}

const DESCRIBE_READS = Object.freeze([
  "get_state",
  "get_session_stats",
  "get_commands",
  "get_available_models",
  "get_available_thinking_levels",
] as const)

type ReadVerb = "describe" | "configure" | "respond" | "probe"

const lone = (commandId: string, frame: Record<string, unknown>): readonly unknown[] => [{ ...frame, id: commandId }]

const fanned = (commandId: string, verb: ReadVerb, frames: readonly Record<string, unknown>[]): readonly unknown[] =>
  frames.length === 1
    ? [{ ...frames[0], id: `${commandId}#${verb}` }]
    : frames.map((frame, index) => ({ ...frame, id: `${commandId}#${verb}/${String(index + 1)}/${String(frames.length)}` }))

const FANNED_ID = /^(.*)#(describe|configure|respond|probe)(?:\/(\d+)\/(\d+))?$/

const parseCommandId = (id: string): { commandId: string; verb?: ReadVerb; index: number; total: number } => {
  const match = FANNED_ID.exec(id)
  if (match === null) return { commandId: id, index: 1, total: 1 }
  const verb = match[2] as ReadVerb
  return match[3] === undefined
    ? { commandId: match[1]!, verb, index: 1, total: 1 }
    : { commandId: match[1]!, verb, index: Number(match[3]), total: Number(match[4]) }
}

const encodePrompt = (request: Extract<ConversationRequest, { kind: "prompt" }>): Record<string, unknown> => {
  const attachments = request.attachments ?? []
  if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
    speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
  }
  const images: { type: "image"; data: string; mimeType: string }[] = []
  const manifest: string[] = []
  for (const attachment of attachments) {
    if (attachment.mimeType.startsWith("image/") && attachment.base64 !== undefined) {
      if (images.length >= MAX_IMAGES_PER_PROMPT || attachment.sizeBytes > MAX_IMAGE_BYTES) {
        speakably("A prompt can carry at most four images of at most 8 MiB each.")
      }
      images.push({ type: "image", data: attachment.base64, mimeType: attachment.mimeType })
      continue
    }
    manifest.push(attachedFileLine(attachment))
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const message = withAttachmentManifest(words, manifest)
  return {
    type: "prompt",
    message,
    streamingBehavior: request.delivery === "steer" ? "steer" : "followUp",
    ...(images.length === 0 ? {} : { images }),
  }
}

const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>): Record<string, unknown> => {
  const method = isRecord(request.detail) ? stringOf(request.detail.method) : undefined
  const answer = request.answer
  const envelope = { type: "extension_ui_response", id: request.requestId }
  if (answer.kind === "cancelled") return { ...envelope, cancelled: true }
  if (answer.kind === "choices") return speakably("pi's dialog takes one option, not several.")
  if (answer.kind === "answers") return speakably("pi's dialog asks one question, not several.")
  if (method === "confirm") {
    const verdict = answer.kind === "choice" ? answer.value : undefined
    if (verdict !== "yes" && verdict !== "no") speakably("pi's confirm takes yes or no.")
    return { ...envelope, confirmed: verdict === "yes" }
  }
  if (answer.kind === "choice") return { ...envelope, value: answer.value }
  return { ...envelope, value: method === "select" ? FREEFORM_SENTINEL : answer.text }
}

const encodeHistory = (request: { readonly cursor?: string }): Record<string, unknown> =>
  ({ type: "get_entries", ...(request.cursor === undefined ? {} : { since: request.cursor }) })

const encode: ChildTransport["encode"] = (request, { commandId }) => {
  switch (request.kind) {
    case "prompt":
      return lone(commandId, encodePrompt(request))
    case "abort":
      return lone(commandId, { type: "abort" })
    case "withdraw":
      return lone(commandId, { type: "clear_queue" })
    case "respond":
      return [encodeAnswer(request), ...fanned(commandId, "respond", [{ type: "get_state" }])]
    case "configure":
      switch (request.setting) {
        case "model":
          return fanned(commandId, "configure", [{ type: "set_model", ...modelOf(request.value) }, { type: "get_state" }])
        case "effort":
          if (typeof request.value !== "string" || request.value === "") speakably('pi\'s "effort" setting takes a thinking level.')
          return fanned(commandId, "configure", [{ type: "set_thinking_level", level: request.value }, { type: "get_state" }])
        case "compact":
          return lone(commandId, typeof request.value === "string" && request.value !== "" ? { type: "compact", customInstructions: request.value } : { type: "compact" })
        case "fork":
          if (typeof request.value !== "string" || request.value === "") speakably('pi\'s "fork" action takes the cursor of a user message.')
          return fanned(commandId, "configure", [{ type: "fork", entryId: request.value }, { type: "get_state" }])
        default:
          return speakably(`pi has no setting "${request.setting}".`)
      }
    case "describe":
      return fanned(commandId, "describe", DESCRIBE_READS.map(type => ({ type })))
    case "history":
      return lone(commandId, encodeHistory(request))
    case "probe":
      return request.probe.kind === "describe"
        ? encode(request.probe, { commandId })
        : fanned(commandId, "probe", [encodeHistory(request.probe)])
  }
}


type PartKind = "text" | "thinking" | "tool"


export type PiMemo = {
  readonly status: "idle" | "running"
  readonly compacting: boolean
  readonly parts: Readonly<Record<string, PartKind>>
  readonly tools: readonly { readonly callId: string; readonly name: string; readonly part: number; readonly input?: unknown }[]
  readonly ended: Readonly<Record<string, "done" | "failed">>
  readonly dialogs: Readonly<Record<string, string | null>>
  readonly statusLines: Readonly<Record<string, string>>
  readonly commands: Readonly<Record<string, { readonly answered: number; readonly refused: boolean }>>
  readonly facts: {
    readonly model?: { readonly provider?: string; readonly id?: string; readonly name?: string }
    readonly thinkingLevel?: string
    readonly contextPercent?: number
    readonly contextTokens?: number
    readonly contextWindow?: number
    readonly cost?: number
    readonly cacheHitPercent?: number
    readonly outputRate?: number | null
    readonly models?: readonly { readonly provider?: string; readonly id?: string; readonly name?: string }[]
    readonly levels?: readonly string[]
    readonly commands?: readonly { readonly name: string; readonly description?: string }[]
    readonly raw?: { readonly commands?: unknown; readonly models?: unknown; readonly thinkingLevels?: unknown; readonly stats?: unknown }
  }
  readonly isPromptDeclared: boolean
  readonly refusedBy: AccountRefusal
  readonly refusedSaying: string
  readonly isContentFiltered: boolean
}

export const PI_MEMO0: PiMemo = Object.freeze({
  status: "idle",
  compacting: false,
  parts: {},
  tools: [],
  ended: {},
  dialogs: {},
  statusLines: {},
  commands: {},
  facts: {},
  isPromptDeclared: false,
  refusedBy: "none",
  refusedSaying: "",
  isContentFiltered: false,
})

const memoOf = (memo: unknown): PiMemo => (isRecord(memo) && Array.isArray(memo.tools) ? (memo as PiMemo) : PI_MEMO0)

const isAskerTool = (toolName: string): boolean => /ask/i.test(toolName)

const askerOf = (tools: PiMemo["tools"]): string | null => {
  const asker = [...tools].reverse().find(tool => isAskerTool(tool.name))
  if (asker !== undefined) return asker.callId
  return tools.length === 1 ? tools[0]!.callId : null
}

const statusEvent = (memo: PiMemo): ConversationEvent =>
  ({ kind: "status", status: memo.status, ...(memo.compacting ? { busy: "compacting" } : {}) })

const contextChipOf = (facts: PiMemo["facts"]): ConversationChip | undefined => {
  const used = facts.contextTokens === undefined ? undefined : tokensOf(facts.contextTokens)
  const window = facts.contextWindow === undefined ? undefined : tokensOf(facts.contextWindow)
  const percent = facts.contextPercent === undefined ? undefined : `${String(facts.contextPercent)}%`
  const value = used !== undefined
    ? `${used}${window === undefined ? "" : ` / ${window}`}${percent === undefined ? "" : ` (${percent})`}`
    : window !== undefined
      ? `window ${window}${percent === undefined ? "" : ` (${percent})`}`
      : percent
  return value === undefined ? undefined : { id: "context", label: "context", value }
}

const paceChipOf = (rate: number | null | undefined): ConversationChip | undefined =>
  rate === undefined || rate === null
    ? undefined
    : { id: "outputRate", label: "Pace", value: `${String(Math.round(rate))} tok/s` }

const chipsOf = (memo: PiMemo): ConversationEvent => {
  const { facts } = memo
  const context = contextChipOf(facts)
  const pace = paceChipOf(facts.outputRate)
  return {
    kind: "chips",
    chips: [
      ...(context === undefined ? [] : [context]),
      ...(facts.cost === undefined ? [] : [{ label: "cost", value: facts.cost >= 10 ? `$${facts.cost.toFixed(0)}` : `$${facts.cost.toFixed(2)}` }]),
      ...(facts.cacheHitPercent === undefined ? [] : [{ label: "cache", value: `${String(facts.cacheHitPercent)}%` }]),
      ...(pace === undefined ? [] : [pace]),
      ...Object.entries(memo.statusLines).map(([label, value]) => ({ label, value })),
    ],
  }
}

const modelValue = (model: { readonly provider?: string; readonly id?: string }): string | undefined =>
  model.id === undefined ? undefined : `${model.provider ?? ""}/${model.id}`

const modelOptionOf = (
  model: { readonly provider?: string; readonly id?: string; readonly name?: string },
): { value: string; label: string; description?: string } | undefined => {
  const value = modelValue(model)
  return value === undefined
    ? undefined
    : { value, label: model.name ?? model.id!, ...(model.provider === undefined ? {} : { description: model.provider }) }
}

const descriptionOf = (memo: PiMemo): Partial<ProgramDescription> => {
  const { facts } = memo
  const settings: ProgramSetting[] = []
  const models = facts.models ?? []
  if (facts.model !== undefined || models.length > 0) {
    const value = facts.model === undefined ? undefined : modelValue(facts.model)
    const options = models.flatMap(model => modelOptionOf(model) ?? [])
    const current = facts.model !== undefined && value !== undefined && !options.some(option => option.value === value)
      ? [modelOptionOf(facts.model)!]
      : []
    settings.push({
      id: "model",
      label: "Model",
      kind: "choice",
      ...(value === undefined ? {} : { value }),
      worn: true,
      options: [...current, ...options],
    })
  }
  if (facts.thinkingLevel !== undefined || (facts.levels?.length ?? 0) > 0) {
    settings.push({
      id: "effort",
      label: "Thinking",
      kind: "choice",
      ...(facts.thinkingLevel === undefined ? {} : { value: facts.thinkingLevel }),
      worn: true,
      options: (facts.levels ?? []).map(level => ({ value: level, label: level })),
    })
  }
  settings.push({ id: "compact", label: "Compact the context", kind: "action" })
  settings.push({ id: "fork", label: "Branch before a message", kind: "action" })
  return {
    label: "pi",
    settings,
    commands: (facts.commands ?? []).map(command => ({
      id: command.name,
      label: `/${command.name}`,
      ...(command.description === undefined ? {} : { description: command.description }),
    })),
    chips: (chipsOf(memo) as Extract<ConversationEvent, { kind: "chips" }>).chips,
    ...(facts.raw === undefined ? {} : { detail: facts.raw }),
  }
}

const foldFacts = (facts: PiMemo["facts"], command: string, data: unknown): PiMemo["facts"] => {
  if (!isRecord(data)) return facts
  switch (command) {
    case "get_state": {
      const model = isRecord(data.model)
        ? {
            ...(typeof data.model.provider === "string" ? { provider: data.model.provider } : {}),
            ...(typeof data.model.id === "string" ? { id: data.model.id } : {}),
            ...(typeof data.model.name === "string" ? { name: data.model.name } : {}),
          }
        : undefined
      return {
        ...facts,
        ...(model === undefined ? {} : { model }),
        ...(typeof data.thinkingLevel === "string" ? { thinkingLevel: data.thinkingLevel } : {}),
      }
    }
    case "get_session_stats": {
      const usage = isRecord(data.contextUsage) ? data.contextUsage : {}
      const tokens = isRecord(data.tokens) ? data.tokens : {}
      const number = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined)
      const percent = number(usage.percent)
      const input = number(tokens.input) ?? 0
      const cacheRead = number(tokens.cacheRead) ?? 0
      const read = input + cacheRead
      return {
        ...facts,
        raw: { ...facts.raw, stats: data },
        ...(percent === undefined ? {} : { contextPercent: Math.max(0, Math.min(100, Math.round(percent))) }),
        ...(number(usage.tokens) === undefined ? {} : { contextTokens: number(usage.tokens)! }),
        ...(number(usage.contextWindow) === undefined ? {} : { contextWindow: number(usage.contextWindow)! }),
        ...(number(data.cost) === undefined ? {} : { cost: number(data.cost)! }),
        ...(read > 0 ? { cacheHitPercent: Math.round((cacheRead / read) * 100) } : {}),
      }
    }
    case "get_commands":
      return Array.isArray(data.commands)
        ? { ...facts, raw: { ...facts.raw, commands: data }, commands: data.commands.flatMap((command: unknown) => isRecord(command) && typeof command.name === "string"
            ? [{ name: command.name, ...(typeof command.description === "string" ? { description: command.description } : {}) }]
            : []) }
        : facts
    case "get_available_models":
      return Array.isArray(data.models)
        ? { ...facts, raw: { ...facts.raw, models: data }, models: data.models.flatMap((model: unknown) => isRecord(model)
            ? [{
                ...(typeof model.provider === "string" ? { provider: model.provider } : {}),
                ...(typeof model.id === "string" ? { id: model.id } : {}),
                ...(typeof model.name === "string" ? { name: model.name } : {}),
              }]
            : []) }
        : facts
    case "get_available_thinking_levels":
      return Array.isArray(data.levels)
        ? { ...facts, raw: { ...facts.raw, thinkingLevels: data }, levels: data.levels.filter((level: unknown): level is string => typeof level === "string") }
        : facts
    default:
      return facts
  }
}


type PiEntry = Record<string, unknown>

const timestampOf = (entry: PiEntry): string | undefined => {
  if (typeof entry.timestamp === "string") return entry.timestamp
  if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp)) return new Date(entry.timestamp).toISOString()
  return undefined
}

const SCRIPT_STATUS = /^Script (completed|failed|errored|error|timed out|aborted|cancelled)\b/i
const WALL_TIME = /^Wall time:?\s*(\d+(?:\.\d+)?)\s*(ms|milliseconds?|s|seconds?)\s*$/i
const OUTPUT_MARK = /^Output:[ \t]?/

const nestedToolsOf = (detail: unknown): string[] => {
  const nested = isRecord(detail) && isRecord(detail.nestedCalls) ? detail.nestedCalls.calls : undefined
  return Array.isArray(nested) ? nested.flatMap(call => isRecord(call) && typeof call.name === "string" ? [call.name] : []) : []
}

const scriptRunOf = ({ output: report, isFailed, detail }: { readonly output: string; readonly isFailed: boolean; readonly detail: unknown }): CodeModeRun => {
  const lines = report.split("\n")
  const status = SCRIPT_STATUS.exec(lines[0] ?? "")
  const afterStatus = status === null ? 0 : 1
  const wall = WALL_TIME.exec(lines[afterStatus] ?? "")
  const afterWall = wall === null ? afterStatus : afterStatus + 1
  const rest = lines.slice(afterWall)
  const isMarked = OUTPUT_MARK.test(rest[0] ?? "")
  const inline = isMarked ? rest[0]!.replace(OUTPUT_MARK, "") : ""
  const written = isMarked ? [...(inline === "" ? [] : [inline]), ...rest.slice(1)].join("\n") : rest.join("\n")
  const output = written.trim() === "" ? "" : written
  const isScriptFailed = isFailed || (status !== null && status[1]!.toLowerCase() !== "completed")
  return {
    outcome: isScriptFailed ? { kind: "failed", reason: output } : { kind: "returned", text: output },
    logs: [],
    calls: countedCallsOf(nestedToolsOf(detail)),
    elapsedMs: wall === null ? null : Math.round(Number(wall[1]) * (wall[2]!.toLowerCase().startsWith("m") ? 1 : 1000)),
  }
}

const piTool = toolBodyWith({ tool: PI_CODE_MODE.tool, runOf: scriptRunOf })

const toolPartOf = (call: { id: string; name: string; input?: unknown }, ended: PiMemo["ended"]): ToolPart =>
  piTool(call.id, call.name, call.input, ended[call.id] ?? "running")

const namesOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(entry => isRecord(entry) && typeof entry.name === "string" ? [entry.name] : []) : []

const systemChangeOf = (message: Record<string, unknown>): string | undefined => {
  const sections = isRecord(message.sections) ? Object.entries(message.sections) : []
  const sectionNames = (isRemoved: boolean): string[] =>
    sections.filter(([, text]) => (text === null) === isRemoved).map(([name]) => name.replace(/[_-]+/g, " "))
  const clause = (verb: string, names: readonly string[]): string[] => names.length === 0 ? [] : [`${verb} ${names.join(", ")}`]
  const tools = [...clause("added", namesOf(message.toolsAdded)), ...clause("removed", namesOf(message.toolsRemoved))]
  const hasNewInstructions = textOf(message.content) !== ""
  if (tools.length === 0 && !hasNewInstructions) return undefined
  const prompt = [
    ...(hasNewInstructions ? ["new instructions"] : []),
    ...clause("updated", sectionNames(false)),
    ...clause("removed", sectionNames(true)),
  ]
  const sentences = [
    ...(tools.length === 0 ? [] : [`Tools changed: ${tools.join("; ")}.`]),
    ...(prompt.length === 0 ? [] : [`Prompt changed: ${prompt.join("; ")}.`]),
  ]
  return sentences.join(" ")
}

const PI_SKILL_EXPANSION = /^<skill name="([^"]+)" location="([^"]+)">\n([\s\S]*?)\n<\/skill>(?:\n\n([\s\S]+))?$/

const typedOf = (text: string): string => {
  const expanded = PI_SKILL_EXPANSION.exec(text)
  if (expanded === null) return text
  const [, name, , , words] = expanded
  return words === undefined ? `/skill:${name}` : `/skill:${name} ${words}`
}

const isSystemMessage = (message: unknown): boolean => isRecord(message) && message.role === "system"

export const itemOfMessage = (message: unknown, ended: PiMemo["ended"] = {}): ConversationItem | undefined => {
  if (!isRecord(message)) return undefined
  const at = typeof message.timestamp === "number" && Number.isFinite(message.timestamp) ? new Date(message.timestamp).toISOString() : undefined
  const item = (role: ConversationItem["role"], parts: ConversationPart[]): ConversationItem =>
    ({ role, parts, ...(at === undefined ? {} : { at }), detail: message })
  switch (message.role) {
    case "user": {
      const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
      const images = blocks.flatMap((block): ConversationPart[] =>
        block.type === "image" ? [{ kind: "image", ...(typeof block.mimeType === "string" ? { mimeType: block.mimeType } : {}) }] : [])
      const text = typedOf(textOf(message.content))
      return item("user", [...(text === "" && images.length > 0 ? [] : [{ kind: "text" as const, text }]), ...images])
    }
    case "assistant": {
      const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
      const parts = blocks.flatMap((block): ConversationPart[] => {
        if (block.type === "text" && typeof block.text === "string") return [{ kind: "text", text: block.text }]
        if (block.type === "thinking" && typeof block.thinking === "string") return [{ kind: "thinking", text: block.thinking }]
        if (block.type === "toolCall" && typeof block.id === "string") {
          return [toolPartOf({ id: block.id, name: stringOf(block.name) ?? "tool", input: block.arguments }, ended)]
        }
        return []
      })
      if (message.stopReason === "aborted") {
        parts.push({ kind: "note", text: stringOf(message.errorMessage) ?? "aborted", note: "aborted" })
      } else if (typeof message.errorMessage === "string" && message.errorMessage !== "") {
        parts.push({ kind: "note", text: message.errorMessage, note: message.stopReason === "error" ? "error" : "system" })
      }
      return item("agent", parts)
    }
    case "toolResult":
      return item("tool", [piTool(stringOf(message.toolCallId) ?? "", stringOf(message.toolName) ?? "tool", undefined, message.isError === true ? "failed" : "done", {
        output: textOf(message.content),
        ...(message.details === undefined ? {} : { detail: message.details }),
      })])
    case "bashExecution":
      return item("tool", [{
        kind: "tool",
        callId: "bash",
        name: "bash",
        input: { command: stringOf(message.command) ?? "" },
        state: typeof message.exitCode === "number" && message.exitCode !== 0 ? "failed" : "done",
        output: stringOf(message.output) ?? "",
      }])
    case "compactionSummary":
      return typeof message.summary === "string" && message.summary !== ""
        ? item("note", [{ kind: "note", text: message.summary, note: "compaction" }])
        : undefined
    case "branchSummary":
      return typeof message.summary === "string" && message.summary !== ""
        ? item("note", [{ kind: "note", text: message.summary, note: "system" }])
        : undefined
    case "system": {
      const change = systemChangeOf(message)
      return change === undefined ? undefined : item("note", [{ kind: "note", text: change, note: "system" }])
    }
    default: {
      if (message.display === false) return undefined
      const text = textOf(message.content) || JSON.stringify(message)
      return item("note", [{ kind: "note", text: `${stringOf(message.customType) ?? stringOf(message.role) ?? "Unknown entry"}: ${text}` }])
    }
  }
}

const itemOfEntry = (entry: PiEntry): ConversationItem | undefined => {
  const at = timestampOf(entry)
  const withAt = (item: ConversationItem | undefined): ConversationItem | undefined =>
    item === undefined || at === undefined || item.at !== undefined ? item : { ...item, at }
  switch (entry.type) {
    case "message":
      return withAt(itemOfMessage(entry.message))
    case "compaction":
      return withAt(itemOfMessage({ role: "compactionSummary", summary: entry.summary }))
    case "branch_summary":
      return withAt(itemOfMessage({ role: "branchSummary", summary: entry.summary }))
    case "custom_message":
      return withAt(itemOfMessage({ role: "custom", customType: entry.customType, content: entry.content ?? [], display: entry.display === true }))
    default:
      return undefined
  }
}

const entryPathTo = (entries: readonly PiEntry[], leafId: unknown): PiEntry[] => {
  if (typeof leafId !== "string") return []
  const byId = new Map<string, PiEntry>()
  for (const entry of entries) if (typeof entry.id === "string") byId.set(entry.id, entry)
  const path: PiEntry[] = []
  const visited = new Set<string>()
  let cursor = byId.get(leafId)
  while (cursor !== undefined && typeof cursor.id === "string" && !visited.has(cursor.id)) {
    visited.add(cursor.id)
    path.push(cursor)
    cursor = typeof cursor.parentId === "string" ? byId.get(cursor.parentId) : undefined
  }
  return path.reverse()
}

const isSystemEntry = (entry: PiEntry): boolean => entry.type === "message" && isSystemMessage(entry.message)

const rowsOf = (entries: readonly PiEntry[]): { item: ConversationItem; cursor: string }[] => {
  let isPromptDeclared = entries.find(entry => typeof entry.id === "string")?.parentId !== null
  return entries.flatMap((entry, index) => {
    if (!isPromptDeclared && isSystemEntry(entry)) {
      isPromptDeclared = true
      return []
    }
    const item = itemOfEntry(entry)
    return item === undefined ? [] : [{ item, cursor: typeof entry.id === "string" ? entry.id : `line:${String(index)}` }]
  })
}

export const transcriptRowsOf = (lines: readonly unknown[], leafId?: unknown): { item: ConversationItem; cursor: string }[] => {
  const entries = lines.filter(isRecord)
  let leaf: PiEntry | undefined
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    if (typeof entries[index]!.id === "string") { leaf = entries[index]; break }
  }
  const walked = rowsOf(entryPathTo(entries, typeof leafId === "string" ? leafId : leaf?.id))
  return walked.length > 0 ? walked : rowsOf(entries)
}

const select = selectOf(transcriptRowsOf)


type Fold = { events: ConversationEvent[]; memo: PiMemo }

const nextPartIndex = (memo: PiMemo): number =>
  Math.max(
    Object.keys(memo.parts).reduce((max, key) => Math.max(max, Number(key) + 1), 0),
    memo.tools.reduce((max, tool) => Math.max(max, tool.part + 1), 0),
  )

const closeDialogs = (fold: Fold, ids: readonly string[]): Fold => {
  if (ids.length === 0) return fold
  let dialogs = fold.memo.dialogs
  for (const id of ids) dialogs = withoutKey(dialogs, id)
  return {
    events: [...fold.events, ...ids.map((requestId): ConversationEvent => ({ kind: "answered", requestId }))],
    memo: { ...fold.memo, dialogs },
  }
}

const decodeDelta = (memo: PiMemo, delta: Record<string, unknown>): Fold => {
  const index = typeof delta.contentIndex === "number" && Number.isSafeInteger(delta.contentIndex) && delta.contentIndex >= 0 ? delta.contentIndex : 0
  const key = String(index)
  const open = (kind: PartKind, body: ConversationPart): Fold => ({
    events: [{ kind: "delta", delta: { part: index, op: "open", body } }],
    memo: { ...memo, parts: { ...memo.parts, [key]: kind } },
  })
  const append = (kind: "text" | "thinking"): Fold => {
    const text = stringOf(delta.delta) ?? ""
    const opened = memo.parts[key] === kind ? { events: [] as ConversationEvent[], memo } : open(kind, { kind, text: "" })
    return { events: [...opened.events, { kind: "delta", delta: { part: index, op: "append", text } }], memo: opened.memo }
  }
  const close = (kind: "text" | "thinking"): Fold =>
    memo.parts[key] === kind
      ? { events: [{ kind: "delta", delta: { part: index, op: "close" } }], memo }
      : { events: [], memo }
  switch (delta.type) {
    case "text_start": return open("text", { kind: "text", text: "" })
    case "text_delta": return append("text")
    case "text_end": return close("text")
    case "thinking_start": return open("thinking", { kind: "thinking", text: "" })
    case "thinking_delta": return append("thinking")
    case "thinking_end": return close("thinking")
    case "toolcall_start":
    case "toolcall_delta": {
      const partial = isRecord(delta.partial) ? delta.partial : null
      const call = Array.isArray(partial?.content) ? partial.content[index] : undefined
      if (!isRecord(call) || call.type !== "toolCall" || typeof call.id !== "string" || typeof call.name !== "string") return { events: [], memo }
      return open("tool", { ...piTool(call.id, call.name, call.arguments, "running"), inputCompleteness: "preview" })
    }
    case "toolcall_end": {
      const call = delta.toolCall
      if (!isRecord(call) || typeof call.id !== "string") return { events: [], memo }
      const name = stringOf(call.name) ?? "tool"
      const opened = open("tool", piTool(call.id, name, call.arguments, "running"))
      const tool = { callId: call.id, name, part: index, input: call.arguments }
      const known = memo.tools.some(tool => tool.callId === call.id)
      return { ...opened, memo: { ...opened.memo, tools: known ? memo.tools.map(value => value.callId === call.id ? tool : value) : [...memo.tools, tool] } }
    }
    default:
      return { events: [], memo }
  }
}

const decodeToolExecution = (memo: PiMemo, event: Record<string, unknown>): Fold => {
  const callId = stringOf(event.toolCallId) ?? ""
  /* A call another tool made (codemode's script, a tool's ctx.executeTool)
     is part of its caller's row, never a row of its own: pi records it on
     the caller's result and never in the transcript. */
  const isNested = (stringOf(event.parentToolCallId) ?? "") !== ""
  if (callId === "" || isNested) return { events: [], memo }
  switch (event.type) {
    case "tool_execution_start": {
      if (memo.tools.some(tool => tool.callId === callId)) return { events: [], memo }
      const part = nextPartIndex(memo)
      const tool = { callId, name: stringOf(event.toolName) ?? "tool", part, ...(event.args === undefined ? {} : { input: event.args }) }
      return {
        events: [{ kind: "delta", delta: { part, op: "open", body: piTool(callId, tool.name, tool.input, "running") } }],
        memo: { ...memo, parts: { ...memo.parts, [String(part)]: "tool" }, tools: [...memo.tools, tool] },
      }
    }
    case "tool_execution_update": {
      const tool = memo.tools.find(candidate => candidate.callId === callId)
      if (tool === undefined) return { events: [], memo }
      const output = textOf(isRecord(event.partialResult) ? event.partialResult.content : undefined)
      return {
        events: [{ kind: "delta", delta: { part: tool.part, op: "open", body: piTool(callId, tool.name, tool.input, "running", { output }) } }],
        memo,
      }
    }
    case "tool_execution_end": {
      const tool = memo.tools.find(candidate => candidate.callId === callId)
      const result = isRecord(event.result) ? event.result : {}
      const state = event.isError === true ? "failed" as const : "done" as const
      const tools = memo.tools.filter(candidate => candidate.callId !== callId)
      const closing = Object.entries(memo.dialogs).flatMap(([id, asker]) =>
        (asker === null ? tools.length === 0 : asker === callId) ? [id] : [])
      const painted: Fold = {
        events: tool === undefined ? [] : [{ kind: "delta", delta: { part: tool.part, op: "close", body: piTool(callId, tool.name, tool.input, state, { output: textOf(result.content), detail: result.details }) } }],
        memo: { ...memo, tools, ended: { ...memo.ended, [callId]: state } },
      }
      return closeDialogs(painted, closing)
    }
    default:
      return { events: [], memo }
  }
}

const isTimeoutMs = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0

const askOf = (event: Record<string, unknown>, id: string): ConversationAskRequest | undefined => {
  const words = {
    ...(typeof event.title === "string" ? { title: event.title } : {}),
    ...(typeof event.message === "string" ? { message: event.message } : {}),
    ...(isTimeoutMs(event.timeout) ? { timeoutMs: event.timeout } : {}),
    detail: event,
  }
  switch (event.method) {
    case "select": {
      const options = (Array.isArray(event.options) ? event.options : []).filter((option): option is string => typeof option === "string")
      const lean = stringOf(event.default) ?? stringOf(event.recommended)
      return {
        requestId: id,
        kind: "select",
        ...words,
        options: options.filter(option => !isFreeformOption(option)).map(option => ({ value: option, label: option })),
        ...(lean === undefined ? {} : { lean }),
        ...(options.some(isFreeformOption) ? { allowFreeform: true } : {}),
      }
    }
    case "confirm":
      return { requestId: id, kind: "permission", ...words, options: [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }] }
    case "input": {
      const secret = secretAskOf(event.placeholder)
      if (secret !== undefined) return { requestId: id, kind: "secret", ...words, ...(secret.open === undefined ? {} : { open: secret.open }) }
      return { requestId: id, kind: "text", ...words, ...(typeof event.placeholder === "string" ? { placeholder: event.placeholder } : {}) }
    }
    case "editor":
      return { requestId: id, kind: "text", ...words }
    default:
      return undefined
  }
}

const decodeExtensionUi = (memo: PiMemo, event: Record<string, unknown>): Fold => {
  const id = stringOf(event.id)
  if (id !== undefined) {
    const ask = askOf(event, id)
    if (ask !== undefined) {
      const superseded = closeDialogs({ events: [], memo }, Object.keys(memo.dialogs))
      return {
        events: [...superseded.events, { kind: "request", ask }],
        memo: { ...superseded.memo, dialogs: { [id]: askerOf(memo.tools) } },
      }
    }
  }
  switch (event.method) {
    case "setStatus": {
      const key = stringOf(event.statusKey) ?? ""
      const text = typeof event.statusText === "string" ? plainStatusText(event.statusText) : null
      if (key === HAND_STATUS_KEY) return { events: [{ kind: "statusLine", text }], memo }
      if (key === MODEL_LISTING_STATUS_KEY) return { events: [], memo }
      if (key === LAST_REPLY_STATUS_KEY) {
        const rate = outputRateOfStatus(event.statusText)
        if (rate === undefined) return { events: [], memo }
        const next = { ...memo, facts: { ...memo.facts, outputRate: rate } }
        return { events: [chipsOf(next)], memo: next }
      }
      const statusLines = text === null ? withoutKey(memo.statusLines, key) : { ...memo.statusLines, [key]: text }
      const next = { ...memo, statusLines }
      return { events: [chipsOf(next)], memo: next }
    }
    case "setWidget": {
      if (typeof event.widgetKey !== "string") return { events: [], memo }
      const placement = event.widgetPlacement === "belowEditor" ? "belowEditor" : "aboveEditor"
      if (event.widgetLines === undefined) return { events: [{ kind: "widget", key: event.widgetKey, placement, lines: null }], memo }
      if (!Array.isArray(event.widgetLines) || !event.widgetLines.every(line => typeof line === "string")) return { events: [], memo }
      return { events: [{ kind: "widget", key: event.widgetKey, placement, lines: event.widgetLines.map(line => plainStatusText(line as string)) }], memo }
    }
    case "set_editor_text":
      return typeof event.text === "string" ? { events: [{ kind: "draft", text: event.text }], memo } : { events: [], memo }
    default:
      return { events: [], memo }
  }
}

const queuedOf = (value: unknown, delivery: MessageDelivery): { delivery: MessageDelivery; message: string }[] =>
  (Array.isArray(value) ? value : []).flatMap(entry => {
    const message = typeof entry === "string" ? entry : isRecord(entry) ? stringOf(entry.message) ?? stringOf(entry.text) : undefined
    return message === undefined ? [] : [{ delivery, message }]
  })

const PROMPTING_COMMANDS: readonly string[] = ["prompt", "steer", "follow_up"]

const UNLISTED_MODEL = /^Model not found: ([^/]+)\/(.+)$/

const COMPACTING_REFUSAL = /^Cannot submit a prompt while compaction is in progress\b/

const PROCESSING_REFUSAL = /^Agent is already processing\b/

const busyOf = (command: string, message: string): { readonly busy?: "compacting" | "processing" } => {
  if (!PROMPTING_COMMANDS.includes(command)) return {}
  if (COMPACTING_REFUSAL.test(message)) return { busy: "compacting" }
  if (PROCESSING_REFUSAL.test(message)) return { busy: "processing" }
  return {}
}

const refusalOf = (command: string, error: string | undefined): string => {
  if (error === undefined) return `pi refused the ${command || "command"}`
  const unlisted = command === "set_model" ? UNLISTED_MODEL.exec(error) : null
  return unlisted === null ? error : `${unlisted[1]} no longer serves ${unlisted[2]}; pick another`
}

const dispositionOf = (command: string, data: unknown): PromptDisposition | undefined => {
  if (!PROMPTING_COMMANDS.includes(command) || !isRecord(data)) return undefined
  return PROMPT_DISPOSITIONS.find(disposition => disposition === data.disposition)
}

const decodeResponse = (memo: PiMemo, frame: Record<string, unknown>): Fold => {
  const id = stringOf(frame.id)
  if (id === undefined) return { events: [], memo }
  const { commandId, verb, total } = parseCommandId(id)
  const command = stringOf(frame.command) ?? ""
  const vetoed = command === "fork" && isRecord(frame.data) && frame.data.cancelled === true
  const success = frame.success === true && !vetoed
  const events: ConversationEvent[] = []
  let next = memo
  if (frame.success === true && command === "get_state" && isRecord(frame.data) && typeof frame.data.sessionFile === "string") {
    events.push({ kind: "resume", resume: { sessionFile: frame.data.sessionFile } })
  }
  if (success && command === "get_entries" && isRecord(frame.data) && Array.isArray(frame.data.entries)) {
    next = { ...next, isPromptDeclared: next.isPromptDeclared || frame.data.entries.some(entry => isRecord(entry) && isSystemEntry(entry)) }
  }
  if (success && verb !== "respond" && verb !== "probe") {
    if (command === "get_entries" && isRecord(frame.data)) {
      const entries = Array.isArray(frame.data.entries) ? frame.data.entries.filter(isRecord) : []
      events.push({ kind: "history", items: transcriptRowsOf(entries, frame.data.leafId), commandId })
    } else if (DESCRIBE_READS.includes(command as (typeof DESCRIBE_READS)[number])) {
      next = { ...memo, facts: foldFacts(memo.facts, command, frame.data) }
      events.push({ kind: "described", program: descriptionOf(next), ...(verb === "describe" ? { commandId } : {}) })
      if (command === "get_state" || command === "get_session_stats") events.push(chipsOf(next))
    }
  }
  const standing = memo.commands[commandId] ?? { answered: 0, refused: false }
  const answered = standing.answered + 1
  const refused = standing.refused || !success
  if (success && command === "clear_queue" && isRecord(frame.data)) {
    const messages = [...queuedOf(frame.data.steering, "steer"), ...queuedOf(frame.data.followUp, "queue")].map(entry => entry.message)
    return { events: [...events, { kind: "withdrawn", commandId, messages }], memo: { ...next, commands: withoutKey(next.commands, commandId) } }
  }
  if (!success && !standing.refused) {
    const message = vetoed ? "An extension cancelled the fork." : refusalOf(command, stringOf(frame.error))
    events.push({ kind: "refused", commandId, message, ...busyOf(command, message) })
  } else if (answered >= total && !refused) {
    const disposition = dispositionOf(command, frame.data)
    events.push(disposition === undefined ? { kind: "accepted", commandId } : { kind: "accepted", commandId, disposition })
  }
  const commands = answered >= total ? withoutKey(next.commands, commandId) : { ...next.commands, [commandId]: { answered, refused } }
  return { events, memo: { ...next, commands } }
}

type AccountRefusal = "none" | "budget" | "rate-limited" | "usage-limit" | "signed-out" | "model-missing" | "outage"

const SIGNED_OUT = /^40[13]\b|^your authentication token has expired\b|^OAuth refresh failed\b/i
const SUBSCRIPTION_SPENT = /^You have hit your ChatGPT usage limit\b/
const RATE_LIMITED = /^429\b/
const CLIENT_ERROR = /^4\d\d\b/
const SERVER_ERROR = /^5\d\d\b/
const MODEL_MISSING = /^404\b|not_found_error|model[\s\S]{0,80}?(?:not found|does not exist)/i
const UNREACHABLE = /bad[ _-]?gateway|service unavailable|overloaded|ECONNREFUSED|ECONNRESET|connection (?:refused|reset)|socket hang up/i
const BUDGET_SPENT = /ExceededBudget|Budget has been exceeded|"type"\s*:\s*"budget_exceeded"/

const accountRefusalOf = (message: Record<string, unknown>): AccountRefusal => {
  const error = message.stopReason === "error" ? stringOf(message.errorMessage) ?? "" : ""
  if (SIGNED_OUT.test(error)) return "signed-out"
  if (SUBSCRIPTION_SPENT.test(error)) return "usage-limit"
  if (CLIENT_ERROR.test(error) && BUDGET_SPENT.test(error)) return "budget"
  if (RATE_LIMITED.test(error)) return "rate-limited"
  if (MODEL_MISSING.test(error)) return "model-missing"
  if (SERVER_ERROR.test(error) || (!CLIENT_ERROR.test(error) && UNREACHABLE.test(error))) return "outage"
  return "none"
}

const CONTENT_FILTER = /\bfinish_reason: content_filter$/

const isContentFiltered = (message: Record<string, unknown>): boolean =>
  message.stopReason === "error" && CONTENT_FILTER.test(stringOf(message.errorMessage) ?? "")

const REFUSED_TURN: ConversationEvent = Object.freeze({ kind: "refusal", refusal: CONTENT_FILTERED })

const SPENT_LIMIT = { exhausted: true, resetsAtSeconds: undefined, utilization: undefined } as const

const LEFT_BY: Readonly<Record<Exclude<AccountRefusal, "none">, ConversationEvent>> = Object.freeze({
  budget: { kind: "limit", limit: usageLimitOf("Pi", BUDGET_WINDOW, SPENT_LIMIT), isTurnRefused: true },
  "rate-limited": { kind: "limit", limit: { ...usageLimitOf("Pi", RATE_LIMITED_WINDOW, SPENT_LIMIT), detail: "Pi's provider is rate limiting it." }, isTurnRefused: true },
  "usage-limit": { kind: "limit", limit: { ...usageLimitOf("Pi", UNNAMED_LIMIT_WINDOW, SPENT_LIMIT), detail: "Pi's ChatGPT subscription usage limit is reached." }, isTurnRefused: true },
  "signed-out": { kind: "limit", limit: { ...usageLimitOf("Pi", SIGNED_OUT_WINDOW, SPENT_LIMIT), detail: "Pi is signed out." }, isTurnRefused: true },
  "model-missing": { kind: "limit", limit: { ...usageLimitOf("Pi", MODEL_MISSING_WINDOW, SPENT_LIMIT), detail: "Pi's model was not found." }, isTurnRefused: true },
  outage: { kind: "limit", limit: { ...usageLimitOf("Pi", OUTAGE_WINDOW, SPENT_LIMIT), detail: "Pi's provider is out." }, isTurnRefused: true },
})

const PROVIDER_MESSAGE = /"message"\s*:\s*"((?:[^"\\]|\\.)*)"/

const refusedSayingOf = (message: Record<string, unknown>): string => {
  const error = message.stopReason === "error" ? stringOf(message.errorMessage) ?? "" : ""
  return PROVIDER_MESSAGE.exec(error)?.[1] ?? error.replace(/^\d{3}:?\s*/, "")
}

const leftByOf = (refusal: AccountRefusal, saying: string): readonly ConversationEvent[] => {
  if (refusal === "none") return []
  const left = LEFT_BY[refusal]
  const reason = refusal === "signed-out" ? undefined : providerReasonOf(saying)
  return left.kind !== "limit" || reason === undefined ? [left] : [{ ...left, limit: { ...left.limit, reason } }]
}

const decode: ChildTransport["decode"] = (frame, previous) => {
  const memo = memoOf(previous)
  if (!isRecord(frame) || typeof frame.type !== "string") return { events: [], memo }
  switch (frame.type) {
    case "response":
      return decodeResponse(memo, frame)
    case "agent_start": {
      const next: PiMemo = { ...memo, status: "running", refusedBy: "none", refusedSaying: "", isContentFiltered: false }
      return { events: [statusEvent(next)], memo: next }
    }
    case "agent_settled": {
      const closed = closeDialogs({ events: [], memo }, Object.keys(memo.dialogs))
      const next: PiMemo = { ...closed.memo, status: "idle", tools: [], ended: {}, parts: {}, refusedBy: "none", refusedSaying: "", isContentFiltered: false }
      const refused = [...leftByOf(memo.refusedBy, memo.refusedSaying), ...(memo.isContentFiltered === true ? [REFUSED_TURN] : [])]
      return { events: [...closed.events, statusEvent(next), ...refused, { kind: "settled" }], memo: next }
    }
    case "compaction_start": {
      const next = { ...memo, compacting: true }
      return { events: [statusEvent(next)], memo: next }
    }
    case "compaction_end": {
      const next: PiMemo = { ...memo, compacting: false, status: frame.willRetry === true ? "running" : memo.status }
      return { events: [statusEvent(next), { kind: "settled" }], memo: next }
    }
    case "message_start":
      return isRecord(frame.message) && frame.message.role === "assistant" ? { events: [], memo: { ...memo, parts: {} } } : { events: [], memo }
    case "message_update":
      return isRecord(frame.assistantMessageEvent) ? decodeDelta(memo, frame.assistantMessageEvent) : { events: [], memo }
    case "message_end": {
      if (isSystemMessage(frame.message) && !memo.isPromptDeclared) return { events: [], memo: { ...memo, isPromptDeclared: true } }
      const item = itemOfMessage(frame.message, memo.ended)
      const next = isRecord(frame.message) && frame.message.role === "assistant"
        ? { ...memo, parts: {}, refusedBy: accountRefusalOf(frame.message), refusedSaying: refusedSayingOf(frame.message), isContentFiltered: isContentFiltered(frame.message) }
        : memo
      return { events: item === undefined ? [] : [{ kind: "item", item }], memo: next }
    }
    case "tool_execution_start":
    case "tool_execution_update":
    case "tool_execution_end":
      return decodeToolExecution(memo, frame)
    case "extension_ui_request":
      return decodeExtensionUi(memo, frame)
    case "queue_update":
      return {
        events: [{ kind: "queue", queued: [
          ...queuedOf(frame.steering ?? frame.steeringMessages, "steer"),
          ...queuedOf(frame.followUp ?? frame.followUpMessages, "queue"),
        ] }],
        memo,
      }
    default:
      return { events: [], memo }
  }
}


/** pi's transport, whole. Pure: the same frame and memo always answer the
 *  same events and memo. */
export const piTransport = (): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  deliveries: ["steer"] as const,
  promptLimits: { attachments: MAX_ATTACHMENTS_PER_PROMPT, images: MAX_IMAGES_PER_PROMPT },
  probe: [{ kind: "describe" as const }, { kind: "history" as const }] as const,
  memo0: PI_MEMO0,
  transcript: {
    file: piSessionFileOf,
    select,
  },
  encode,
  decode,
})
