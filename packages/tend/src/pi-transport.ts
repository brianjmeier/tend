/**
 * pi's transport (SDK-03): every pi name Tend speaks or hears, written down
 * once, here, as a pure `ChildTransport`. `encode` turns Tend's verbs into
 * `pi --mode rpc` commands; `decode` folds pi's event lines into Tend's
 * `ConversationEvent`s, carrying between frames exactly what pi never says
 * out loud — which tools are running, which dialog a tool asked, the paint
 * index of each streaming part, the status lines an extension set.
 *
 * pi's shapes are typed locally, on purpose. pi ships TypeScript libraries;
 * importing them would let a pi upgrade reach into Tend's type graph. This
 * adapter types what it sends exactly and reads what arrives tolerantly:
 * events carry fields it does not know, and that is pi's right.
 *
 * Three conventions this adapter keeps, because pi's RPC forces them:
 *
 * - A verb that needs several reads (`describe` is five of them) or a write
 *   and a read (`configure` sets, then reads back the fact it changed) is
 *   one Tend command id fanned out over ids of the form
 *   `<commandId>#<verb>/k/n`. `decode` counts the answers in its memo and
 *   speaks `accepted` once the last one lands, or `refused` at the first
 *   that fails. The verb rides in the id so the answer to a read is filed
 *   under the verb that asked it: a `describe`'s answer is `described` with
 *   the command id; a `configure`'s read-back is the program's facts moving,
 *   with none.
 * - pi never acknowledges a dialog answer (`extension_ui_response` is
 *   fire-and-forget), so `respond` writes the answer and then one cheap
 *   read carrying `<commandId>#respond`. pi reads stdin in order: its
 *   answer to the read proves the line before it was consumed, and that
 *   proof is all `decode` says of it — the read's payload is not spoken.
 * - The probe's `get_entries` carries `<commandId>#probe` for the same
 *   reason: it proves the modern surface, and its page (the whole transcript,
 *   at every spawn and revive) is not spoken either. A page is asked for by
 *   `history`, with a cursor.
 *
 * pi's identity is a file. `command` opens `<stateDir>/session.jsonl`; a
 * `/fork` — the `fork` configure action, its value the cursor of the user
 * message to branch before — makes pi write a new file beside it, and the
 * `resume` event carries that file's path (from every `get_state`) so the
 * daemon hands it back at the next launch and reads it at rest.
 *
 * The memo is a decode aid, weighed by the daemon against a bound: it keeps
 * how each tool ENDED, never what it said. Tool output rides the `close`
 * delta once and the `toolResult` item once, and is not held between frames.
 */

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
import { PROMPT_DISPOSITIONS, type PromptDisposition } from "./machines"
import { secretAskOf } from "../../protocol/src/wire-vocabulary"

/** pi-ask-user's freeform option, verbatim — pi's own word, spoken only
 *  here: a select that carries it takes free text too. The desk says "the
 *  person typed their own"; this adapter sends the sentinel, then pi's
 *  follow-up `input` takes the words (ledger 269). Never drawn as a choice. */
export const FREEFORM_SENTINEL = "\u270f\ufe0f Type custom response..."

export const isFreeformOption = (option: string): boolean =>
  option === FREEFORM_SENTINEL || /^\u270f\ufe0f?\s*type (a )?custom (response|answer)/i.test(option)
import { ATTACHMENT_MANIFEST_HEADER } from "../../protocol/src/conversation-pages"
import { LAST_REPLY_STATUS_KEY, outputRateOf, providerReplyOf } from "../../protocol/src/provider-output-rate"
import { isRecord, selectOf, speakably, stringOf, textBlocksOf as textOf, tokensOf, toolBody, withoutKey, type ToolPart } from "./transport-helpers"

/** The `setStatus` key the agent's own hand writes on; every other key is
 *  an extension's fact and rides as a chip. pi's convention, kept here. */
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

/* pi's status lines are written for its own footer, colours and all
   (`\x1b[38;5;241mLSP Inactive\x1b[39m`). Tend's surfaces are not
   terminals: the words are kept and the control sequences dropped here,
   once, so every projection reads plain text. */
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

// ---------------------------------------------------------------------------
// What Tend says to pi — exact.
// ---------------------------------------------------------------------------

const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_IMAGES_PER_PROMPT = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

/** pi's model is `{provider, modelId}`; the `model` setting's choice value
 *  spells it `provider/modelId`, split at the first slash (a provider name
 *  carries none). Either shape is taken. */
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

/** The five reads that describe pi, in the order their answers are folded. */
const DESCRIBE_READS = Object.freeze([
  "get_state",
  "get_session_stats",
  "get_commands",
  "get_available_models",
  "get_available_thinking_levels",
] as const)

/** The verb a read serves, carried in its frame id so `decode` can file the
 *  answer: the reads of a `describe`, the read-back of a `configure`, the
 *  proof read behind a `respond`, the probe's `get_entries`. */
type ReadVerb = "describe" | "configure" | "respond" | "probe"

/** One frame under the command id, bare. */
const lone = (commandId: string, frame: Record<string, unknown>): readonly unknown[] => [{ ...frame, id: commandId }]

/** One command id fanned out over `n` frames for a verb: `<commandId>#<verb>/k/n`;
 *  a single frame for a verb is `<commandId>#<verb>`. */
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
    manifest.push(`[Attached file "${attachment.name}" (${attachment.mimeType}, ${String(attachment.sizeBytes)} bytes) is saved at: ${attachment.path}]`)
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const message = manifest.length === 0
    ? words
    : [words, `${ATTACHMENT_MANIFEST_HEADER}\n${manifest.join("\n")}`].filter(part => part !== "").join("\n\n")
  /* Always `prompt`, with `streamingBehavior` naming the mode: pi decides
     against its current turn atomically, where a separate `steer` would
     enqueue into an already idle agent. */
  return {
    type: "prompt",
    message,
    ...(request.mode === undefined ? {} : { streamingBehavior: request.mode }),
    ...(images.length === 0 ? {} : { images }),
  }
}

/** The dialog answer pi takes, from the ask's own request (its `detail`)
 *  and the desk's closed answer. A select's free text is pi-ask-user's
 *  sentinel: pi then asks a follow-up `input`, which takes the words. */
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
    case "respond":
      /* The answer is fire-and-forget; the read behind it, in stdin order,
         is what pi acknowledges. `accepted` here means "pi consumed the
         answer" — the dialog itself closes on `answered`, when its asking
         tool ends or the turn settles. */
      return [encodeAnswer(request), ...fanned(commandId, "respond", [{ type: "get_state" }])]
    case "configure":
      switch (request.setting) {
        case "model":
          return fanned(commandId, "configure", [{ type: "set_model", ...modelOf(request.value) }, { type: "get_state" }])
        case "effort":
          if (typeof request.value !== "string" || request.value === "") speakably('pi\'s "effort" setting takes a thinking level.')
          return fanned(commandId, "configure", [{ type: "set_thinking_level", level: request.value }, { type: "get_state" }])
        case "compact":
          return lone(commandId, { type: "compact" })
        case "fork":
          /* pi's `/fork`: the session continues in a new file, branched
             before the user message the cursor names; the read-back names
             that file, and `resume` carries it to the next launch. */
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
      /* A describe probe IS a describe — its description is wanted. A history
         probe only proves `get_entries` exists; its page is the whole
         transcript and is not spoken. */
      return request.probe.kind === "describe"
        ? encode(request.probe, { commandId })
        : fanned(commandId, "probe", [encodeHistory(request.probe)])
  }
}

// ---------------------------------------------------------------------------
// What pi says back — read tolerantly, folded through the memo.
// ---------------------------------------------------------------------------

type PartKind = "text" | "thinking" | "tool"


export type PiMemo = {
  /** The run pill's base word; `busy` rides beside it while pi compacts. */
  readonly status: "idle" | "running"
  readonly compacting: boolean
  /** The streaming message's parts by pi's `contentIndex`. */
  readonly parts: Readonly<Record<string, PartKind>>
  /** The tools pi is executing right now, start order, each with its paint
   *  part and its call so a cumulative update can be re-painted whole. A
   *  running tool's part outlives the message that streamed its call: pi
   *  executes tools after the assistant message ends. */
  readonly tools: readonly { readonly callId: string; readonly name: string; readonly part: number; readonly input?: unknown }[]
  /** How the tools that ended this turn ended, by call id, so an item
   *  folded from `message_end` can paint their state. Only the state: a
   *  tool's output is spoken once on its `close` delta and once on its
   *  `toolResult` item, and is never held here — the memo is weighed
   *  against a bound, and one turn can read megabytes. Cleared at settle. */
  readonly ended: Readonly<Record<string, "done" | "failed">>
  /** The pending dialogs, each tied to the tool that asked it (or null). */
  readonly dialogs: Readonly<Record<string, string | null>>
  /** An extension's status lines by key — every key but the hand's. */
  readonly statusLines: Readonly<Record<string, string>>
  /** Fanned-out commands still being answered: outstanding answers, and
   *  whether one already refused. */
  readonly commands: Readonly<Record<string, { readonly answered: number; readonly refused: boolean }>>
  /** The facts `describe` folds — accumulated so every partial answer can
   *  restate the whole description. `raw` keeps pi's own palette answers
   *  whole for the description's `detail`: the command list's source
   *  metadata is what a pi-shaped view derives its guidance line from. */
  readonly facts: {
    readonly model?: { readonly provider?: string; readonly id?: string; readonly name?: string }
    readonly thinkingLevel?: string
    /** pi's session stats, as chips are cut from them. */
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
  /** Whether the session already declared its prompt: pi's first system
   *  message is the whole prompt and tool loadout, every later one a change. */
  readonly isPromptDeclared: boolean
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
})

const memoOf = (memo: unknown): PiMemo => (isRecord(memo) && Array.isArray(memo.tools) ? (memo as PiMemo) : PI_MEMO0)

/** pi-ask-user's tool, the one that asks dialogs. */
const isAskerTool = (toolName: string): boolean => /ask/i.test(toolName)

/** The running tool a fresh dialog is asked from: the asker by name (the
 *  latest, if several), else the only tool running, else unknown. */
const askerOf = (tools: PiMemo["tools"]): string | null => {
  const asker = [...tools].reverse().find(tool => isAskerTool(tool.name))
  if (asker !== undefined) return asker.callId
  return tools.length === 1 ? tools[0]!.callId : null
}

const statusEvent = (memo: PiMemo): ConversationEvent =>
  ({ kind: "status", status: memo.status, ...(memo.compacting ? { busy: "compacting" } : {}) })

/** '41.2k / 1m (4%)' — the used context, the window and the share, as one
 *  chip; the share alone when that is all pi said. The reserved `context`
 *  id is what lets the glance read the percentage out of it. */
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

/** pi's chips: the context, the cost, the cache hit rate, and an
 *  extension's status lines under their own keys. The model and the
 *  effort are the reserved settings, never chips — the composer wears
 *  them from the description. */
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

/** One model as the `model` setting's option: its value, its own name or
 *  bare id as the label, its provider as the description. Undefined when
 *  the model carries no id — there is no value to choose it by. */
const modelOptionOf = (
  model: { readonly provider?: string; readonly id?: string; readonly name?: string },
): { value: string; label: string; description?: string } | undefined => {
  const value = modelValue(model)
  return value === undefined
    ? undefined
    : { value, label: model.name ?? model.id!, ...(model.provider === undefined ? {} : { description: model.provider }) }
}

/** The description the memo's facts state — its chips the same set the
 *  `chips` event speaks, extension status lines included, so the two
 *  replace-whole sources never disagree. */
const descriptionOf = (memo: PiMemo): Partial<ProgramDescription> => {
  const { facts } = memo
  const settings: ProgramSetting[] = []
  const models = facts.models ?? []
  if (facts.model !== undefined || models.length > 0) {
    const value = facts.model === undefined ? undefined : modelValue(facts.model)
    const options = models.flatMap(model => modelOptionOf(model) ?? [])
    /* pi wears any model it is told, listed or not: the current one leads
       the options under its own name, so the picker and the glance can
       always say what it is. */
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

/** The facts one read answers, folded into the memo. */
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

// ---------------------------------------------------------------------------
// pi's session entries — the transcript's items, live and at rest.
// ---------------------------------------------------------------------------

type PiEntry = Record<string, unknown>

const timestampOf = (entry: PiEntry): string | undefined => {
  if (typeof entry.timestamp === "string") return entry.timestamp
  if (typeof entry.timestamp === "number" && Number.isFinite(entry.timestamp)) return new Date(entry.timestamp).toISOString()
  return undefined
}

/** A tool call as the assistant item paints it: the call and how it ended,
 *  if it has. Its output is the `toolResult` item's, joined by `callId`. */
const toolPartOf = (call: { id: string; name: string; input?: unknown }, ended: PiMemo["ended"]): ToolPart =>
  toolBody(call.id, call.name, call.input, ended[call.id] ?? "running")

const namesOf = (value: unknown): string[] =>
  Array.isArray(value) ? value.flatMap(entry => isRecord(entry) && typeof entry.name === "string" ? [entry.name] : []) : []

/** A system message that changes the prompt, said in plain words: which
 *  tools came and went, which prompt sections moved. Never the prompt. */
const systemChangeOf = (message: Record<string, unknown>): string | undefined => {
  const sections = isRecord(message.sections) ? Object.entries(message.sections) : []
  const sectionNames = (isRemoved: boolean): string[] =>
    sections.filter(([, text]) => (text === null) === isRemoved).map(([name]) => name.replace(/[_-]+/g, " "))
  const clause = (verb: string, names: readonly string[]): string[] => names.length === 0 ? [] : [`${verb} ${names.join(", ")}`]
  const tools = [...clause("added", namesOf(message.toolsAdded)), ...clause("removed", namesOf(message.toolsRemoved))]
  const prompt = [
    ...(textOf(message.content) === "" ? [] : ["new instructions"]),
    ...clause("updated", sectionNames(false)),
    ...clause("removed", sectionNames(true)),
  ]
  const sentences = [
    ...(tools.length === 0 ? [] : [`Tools changed: ${tools.join("; ")}.`]),
    ...(prompt.length === 0 ? [] : [`Prompt changed: ${prompt.join("; ")}.`]),
  ]
  return sentences.length === 0 ? undefined : sentences.join(" ")
}

const isSystemMessage = (message: unknown): boolean => isRecord(message) && message.role === "system"

/** One of pi's messages as a transcript item, or undefined for one that
 *  does not print (a custom message its extension hid). The message rides
 *  whole in `detail`. */
export const itemOfMessage = (message: unknown, ended: PiMemo["ended"] = {}): ConversationItem | undefined => {
  if (!isRecord(message)) return undefined
  const at = typeof message.timestamp === "number" && Number.isFinite(message.timestamp) ? new Date(message.timestamp).toISOString() : undefined
  const item = (role: ConversationItem["role"], parts: ConversationPart[]): ConversationItem =>
    ({ role, parts, ...(at === undefined ? {} : { at }), detail: message })
  switch (message.role) {
    case "user": {
      /* The words, then one `image` part per attached image — the bytes
         stay in `detail`, so a transcript of screenshots weighs its words. */
      const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
      const images = blocks.flatMap((block): ConversationPart[] =>
        block.type === "image" ? [{ kind: "image", ...(typeof block.mimeType === "string" ? { mimeType: block.mimeType } : {}) }] : [])
      const text = textOf(message.content)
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
      /* A stop is the hand's own Esc, not a failure: the turn ends with an
         `aborted` note, never pi's sentence as an error (ledger 191). */
      if (message.stopReason === "aborted") {
        parts.push({ kind: "note", text: stringOf(message.errorMessage) ?? "aborted", note: "aborted" })
      } else if (typeof message.errorMessage === "string" && message.errorMessage !== "") {
        parts.push({ kind: "note", text: message.errorMessage, note: message.stopReason === "error" ? "error" : "system" })
      }
      return item("agent", parts)
    }
    case "toolResult":
      return item("tool", [{
        kind: "tool",
        callId: stringOf(message.toolCallId) ?? "",
        name: stringOf(message.toolName) ?? "tool",
        state: message.isError === true ? "failed" : "done",
        output: textOf(message.content),
        ...(message.details === undefined ? {} : { detail: message.details }),
      }])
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

/** pi keeps compacted-away turns in its append-only path even though it
 *  replaces them in model context with a summary; every entry on the path
 *  that prints is a row, the summary a visible boundary. */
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

/** The active path: the chain from the leaf back to the root, in order. */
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

/** Entries that start at the session's root hold its declaration — the
 *  first system message, which prints nothing; a page read from a cursor
 *  starts past it, so each of its system messages is a change. */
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

/** The rows of a session's entries: the active path from the leaf — the
 *  one pi names, else the LAST id-bearing entry — or file order when the
 *  walk prints nothing (a strange trailing line must not blank the
 *  transcript). The same walk serves the file at rest and `get_entries`
 *  live, so a branch left behind by a fork prints in neither. */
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

// ---------------------------------------------------------------------------
// decode
// ---------------------------------------------------------------------------

type Fold = { events: ConversationEvent[]; memo: PiMemo }

/** The next free paint part: past every part the streaming message has
 *  opened AND past every running tool's — a tool started by `toolcall_end`
 *  keeps its part across the `message_end` that clears the message's parts,
 *  and a tool that starts after must not paint over it. */
const nextPartIndex = (memo: PiMemo): number =>
  Math.max(
    Object.keys(memo.parts).reduce((max, key) => Math.max(max, Number(key) + 1), 0),
    memo.tools.reduce((max, tool) => Math.max(max, tool.part + 1), 0),
  )

/** A dialog answered, withdrawn, or its asker gone: `answered`, and the
 *  memo forgets it. */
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
    case "toolcall_end": {
      const call = delta.toolCall
      if (!isRecord(call) || typeof call.id !== "string") return { events: [], memo }
      const name = stringOf(call.name) ?? "tool"
      const opened = open("tool", toolBody(call.id, name, call.arguments, "running"))
      const known = memo.tools.some(tool => tool.callId === call.id)
      return known ? opened : { ...opened, memo: { ...opened.memo, tools: [...memo.tools, { callId: call.id, name, part: index, input: call.arguments }] } }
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
        events: [{ kind: "delta", delta: { part, op: "open", body: toolBody(callId, tool.name, tool.input, "running") } }],
        memo: { ...memo, parts: { ...memo.parts, [String(part)]: "tool" }, tools: [...memo.tools, tool] },
      }
    }
    case "tool_execution_update": {
      const tool = memo.tools.find(candidate => candidate.callId === callId)
      if (tool === undefined) return { events: [], memo }
      /* partialResult is CUMULATIVE: the part is re-opened whole, never
         appended — and never remembered, so a chatty tool cannot grow the
         memo. */
      const output = textOf(isRecord(event.partialResult) ? event.partialResult.content : undefined)
      return {
        events: [{ kind: "delta", delta: { part: tool.part, op: "open", body: toolBody(callId, tool.name, tool.input, "running", { output }) } }],
        memo,
      }
    }
    case "tool_execution_end": {
      const tool = memo.tools.find(candidate => candidate.callId === callId)
      const result = isRecord(event.result) ? event.result : {}
      const state = event.isError === true ? "failed" as const : "done" as const
      const tools = memo.tools.filter(candidate => candidate.callId !== callId)
      /* The tool ending ends the dialog it held open — the ASKING tool's
         alone (a sibling's end leaves a live ask standing); a dialog tied
         to no tool ends with the last running one. */
      const closing = Object.entries(memo.dialogs).flatMap(([id, asker]) =>
        (asker === null ? tools.length === 0 : asker === callId) ? [id] : [])
      const painted: Fold = {
        events: tool === undefined ? [] : [{ kind: "delta", delta: { part: tool.part, op: "close", body: toolBody(callId, tool.name, tool.input, state, { output: textOf(result.content), detail: result.details }) } }],
        memo: { ...memo, tools, ended: { ...memo.ended, [callId]: state } },
      }
      return closeDialogs(painted, closing)
    }
    default:
      return { events: [], memo }
  }
}

const askOf = (event: Record<string, unknown>, id: string): ConversationAskRequest | undefined => {
  const words = {
    ...(typeof event.title === "string" ? { title: event.title } : {}),
    ...(typeof event.message === "string" ? { message: event.message } : {}),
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
      /* A blocking dialog stands alone: a new one supersedes whatever an
         earlier ask left standing. */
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

const queuedOf = (value: unknown, mode: "steer" | "followUp"): { mode: string; message: string }[] =>
  (Array.isArray(value) ? value : []).flatMap(entry => {
    const message = typeof entry === "string" ? entry : isRecord(entry) ? stringOf(entry.message) ?? stringOf(entry.text) : undefined
    return message === undefined ? [] : [{ mode, message }]
  })

const PROMPTING_COMMANDS: readonly string[] = ["prompt", "steer", "follow_up"]

/** How pi 0.99+ took a prompt, steer or follow-up; an older pi says nothing. */
const dispositionOf = (command: string, data: unknown): PromptDisposition | undefined => {
  if (!PROMPTING_COMMANDS.includes(command) || !isRecord(data)) return undefined
  return PROMPT_DISPOSITIONS.find(disposition => disposition === data.disposition)
}

const decodeResponse = (memo: PiMemo, frame: Record<string, unknown>): Fold => {
  const id = stringOf(frame.id)
  if (id === undefined) return { events: [], memo }
  const { commandId, verb, total } = parseCommandId(id)
  const command = stringOf(frame.command) ?? ""
  /* A fork an extension vetoed answers success with `cancelled`: the verb
     did not happen, which is a refusal in Tend's terms. */
  const vetoed = command === "fork" && isRecord(frame.data) && frame.data.cancelled === true
  const success = frame.success === true && !vetoed
  const events: ConversationEvent[] = []
  let next = memo
  /* pi's identity is the file it names: every `get_state` says which, and
     the daemon hands it back at the next launch. */
  if (frame.success === true && command === "get_state" && isRecord(frame.data) && typeof frame.data.sessionFile === "string") {
    events.push({ kind: "resume", resume: { sessionFile: frame.data.sessionFile } })
  }
  /* Any page of entries, the probe's included, says whether a revived
     session declared its prompt before this process spoke. */
  if (success && command === "get_entries" && isRecord(frame.data) && Array.isArray(frame.data.entries)) {
    next = { ...next, isPromptDeclared: next.isPromptDeclared || frame.data.entries.some(entry => isRecord(entry) && isSystemEntry(entry)) }
  }
  /* The payload next — a fact is a fact whether or not the verb is done.
     A proof read (the one behind a dialog answer, the probe's page) has no
     payload worth speaking: its answer IS the acknowledgement. */
  if (success && verb !== "respond" && verb !== "probe") {
    if (command === "get_entries" && isRecord(frame.data)) {
      const entries = Array.isArray(frame.data.entries) ? frame.data.entries.filter(isRecord) : []
      events.push({ kind: "history", items: transcriptRowsOf(entries, frame.data.leafId), commandId })
    } else if (DESCRIBE_READS.includes(command as (typeof DESCRIBE_READS)[number])) {
      next = { ...memo, facts: foldFacts(memo.facts, command, frame.data) }
      /* A describe's answer is filed under its command id; any other read
         (a configure's read-back) is the program's facts moving. */
      events.push({ kind: "described", program: descriptionOf(next), ...(verb === "describe" ? { commandId } : {}) })
      if (command === "get_state" || command === "get_session_stats") events.push(chipsOf(next))
    }
  }
  /* Then the verb's outcome: one `accepted` when the last frame answers,
     one `refused` at the first that fails. */
  const standing = memo.commands[commandId] ?? { answered: 0, refused: false }
  const answered = standing.answered + 1
  const refused = standing.refused || !success
  if (!success && !standing.refused) {
    events.push({ kind: "refused", commandId, message: vetoed ? "An extension cancelled the fork." : stringOf(frame.error) ?? `pi refused the ${command || "command"}` })
  } else if (answered >= total && !refused) {
    const disposition = dispositionOf(command, frame.data)
    events.push(disposition === undefined ? { kind: "accepted", commandId } : { kind: "accepted", commandId, disposition })
  }
  const commands = answered >= total ? withoutKey(next.commands, commandId) : { ...next.commands, [commandId]: { answered, refused } }
  return { events, memo: { ...next, commands } }
}

const decode: ChildTransport["decode"] = (frame, previous) => {
  const memo = memoOf(previous)
  if (!isRecord(frame) || typeof frame.type !== "string") return { events: [], memo }
  switch (frame.type) {
    case "response":
      return decodeResponse(memo, frame)
    case "agent_start": {
      const next = { ...memo, status: "running" as const }
      return { events: [statusEvent(next)], memo: next }
    }
    case "agent_settled": {
      /* A blocking dialog holds its turn open, so a settle means every
         mid-turn dialog was answered or timed out by pi. */
      const closed = closeDialogs({ events: [], memo }, Object.keys(memo.dialogs))
      const next: PiMemo = { ...closed.memo, status: "idle", tools: [], ended: {}, parts: {} }
      return { events: [...closed.events, statusEvent(next), { kind: "settled" }], memo: next }
    }
    case "compaction_start": {
      const next = { ...memo, compacting: true }
      return { events: [statusEvent(next)], memo: next }
    }
    case "compaction_end": {
      /* Manual compaction exposes idle; automatic compaction stays inside
         its turn until the agent settles. Either way the durable record
         moved, and a re-read is worthwhile. */
      const next: PiMemo = { ...memo, compacting: false, status: frame.reason === "manual" ? "idle" : "running" }
      return { events: [statusEvent(next), { kind: "settled" }], memo: next }
    }
    case "message_start":
      return isRecord(frame.message) && frame.message.role === "assistant" ? { events: [], memo: { ...memo, parts: {} } } : { events: [], memo }
    case "message_update":
      return isRecord(frame.assistantMessageEvent) ? decodeDelta(memo, frame.assistantMessageEvent) : { events: [], memo }
    case "message_end": {
      if (isSystemMessage(frame.message) && !memo.isPromptDeclared) return { events: [], memo: { ...memo, isPromptDeclared: true } }
      const item = itemOfMessage(frame.message, memo.ended)
      const next = isRecord(frame.message) && frame.message.role === "assistant" ? { ...memo, parts: {} } : memo
      return { events: item === undefined ? [] : [{ kind: "item", item }], memo: next }
    }
    case "tool_execution_start":
    case "tool_execution_update":
    case "tool_execution_end":
      return decodeToolExecution(memo, frame)
    case "extension_ui_request":
      return decodeExtensionUi(memo, frame)
    case "queue_update":
      /* pi's agent-session names the lists `steering`/`followUp`; older
         builds said `steeringMessages`/`followUpMessages`. */
      return {
        events: [{ kind: "queue", queued: [
          ...queuedOf(frame.steering ?? frame.steeringMessages, "steer"),
          ...queuedOf(frame.followUp ?? frame.followUpMessages, "followUp"),
        ] }],
        memo,
      }
    default:
      return { events: [], memo }
  }
}

// ---------------------------------------------------------------------------

/** pi's transport, whole. Pure: the same frame and memo always answer the
 *  same events and memo. */
export const piTransport = (): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  modes: [{ id: "steer", label: "Steer the current turn" }, { id: "followUp", label: "After this turn", queued: true as const }],
  /* Between them, the two reads exercise every command a Tend conversation
     depends on — `get_entries` marks the modern surface (it arrived with
     `agent_settled` and the durable cursor). Mutating commands are never
     probed: a probe must not change anything. */
  probe: [{ kind: "describe" as const }, { kind: "history" as const }] as const,
  memo0: PI_MEMO0,
  transcript: {
    file: piSessionFileOf,
    select,
  },
  encode,
  decode,
})
