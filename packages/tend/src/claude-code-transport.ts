
import type {
  AgentModelCatalogRow,
  AgentModelInventory,
  ChildTransport,
  ConversationAskRequest,
  ConversationChip,
  ConversationEvent,
  ConversationItem,
  ConversationPart,
  ConversationQuestion,
  ConversationQuestionAnswer,
  ConversationRequest,
  ProgramDescription,
  ProgramSetting,
  UsageLimit,
} from "./index"
import { CONTENT_FILTERED, MODEL_MISSING_WINDOW, OUTAGE_WINDOW, SIGNED_OUT_WINDOW } from "./handle"
import { join, resolve } from "node:path"
import { attachedFileLine, withAttachmentManifest } from "../../protocol/src/conversation-pages"
import { modelNameOf } from "./agent-model"
import { limitWordsOf } from "./limit-words"
import { CLAUDE_CODE_MODE } from "./agent-guidance"
import { catalogUnavailable, elicitationAsk, elicitationResult, isRecord, numberOf, selectOf, speakably, stringOf, textBlocksOf as textOf, partialJsonOf, tokensOf, toolBodyWith, UNNAMED_LIMIT_WINDOW, usageLimitOf, withoutKey, type ToolPart } from "./transport-helpers"
import type { CodeModeRun, CountedCall } from "../../protocol/src/code-mode-run"

const CATALOG_REQUEST_ID = "tend-model-catalog"
const CATALOG_ROWS_MAX = 512
const PREVIEWED_INPUT_MAX_CHARS = 16 * 1024
const catalogText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)

export const claudeCatalogRequest = (): Record<string, unknown> => ({
  type: "control_request", request_id: CATALOG_REQUEST_ID, request: { subtype: "initialize" },
})

const CLAUDE_CODE_PICKS = "default"

type ClaudeModel = { readonly value: string; readonly label: string; readonly description?: string; readonly resolved?: string }

const claudeModelOf = (raw: Record<string, unknown> & { readonly value: string }): ClaudeModel => {
  const resolved = stringOf(raw.resolvedModel)
  const displayName = stringOf(raw.displayName)
  const isNamed = displayName !== undefined && displayName !== "" && displayName !== raw.value && displayName !== resolved
  return {
    value: raw.value,
    label: isNamed ? displayName : modelNameOf(resolved ?? raw.value),
    ...(typeof raw.description === "string" ? { description: raw.description } : {}),
    ...(resolved === undefined ? {} : { resolved }),
  }
}

const resolvesOf = (model: ClaudeModel): { readonly resolves?: string } =>
  catalogText(model.resolved, 4096) && model.resolved !== model.value ? { resolves: model.resolved } : {}

const catalogRowOf = (model: ClaudeModel): AgentModelCatalogRow => ({ value: model.value, name: model.label, ...resolvesOf(model) })

const pickedLabelOf = (model: ClaudeModel): string =>
  model.resolved === undefined ? "Claude Code's default" : `${modelNameOf(model.resolved)} (Claude Code's default)`

const modelMenuOf = (models: readonly ClaudeModel[]): ClaudeModel[] => {
  const isOfferedElsewhere = (pick: ClaudeModel) =>
    pick.resolved !== undefined && models.some(model => model.value !== CLAUDE_CODE_PICKS && model.resolved === pick.resolved)
  return models.flatMap(model => {
    if (model.value !== CLAUDE_CODE_PICKS) return [model]
    return isOfferedElsewhere(model) ? [] : [{ ...model, label: pickedLabelOf(model) }]
  })
}

const catalogModelsOf = (models: unknown): ClaudeModel[] => {
  if (!Array.isArray(models)) throw catalogUnavailable("Claude Code's answer carried no list of models")
  if (models.length === 0) throw catalogUnavailable("Claude Code listed no models")
  if (models.length > CATALOG_ROWS_MAX) throw catalogUnavailable(`Claude Code listed ${models.length} models, more than the ${CATALOG_ROWS_MAX} a picker holds`)
  const offered: ClaudeModel[] = []
  const seen = new Set<string>()
  for (const [index, raw] of models.entries()) {
    if (!isRecord(raw) || !catalogText(raw.value, 4096) || !catalogText(raw.displayName, 200)) throw catalogUnavailable(`Claude Code's model ${index + 1} has no usable value and name`)
    if (seen.has(raw.value)) throw catalogUnavailable(`Claude Code listed ${raw.value} twice`)
    seen.add(raw.value)
    offered.push(claudeModelOf({ ...raw, value: raw.value }))
  }
  return offered
}

export const claudeModelRows = (models: unknown): AgentModelCatalogRow[] =>
  modelMenuOf(catalogModelsOf(models)).map(catalogRowOf)

export const claudeCatalogInventoryFromFrame = (frame: unknown): AgentModelInventory => {
  if (!isRecord(frame) || frame.type !== "control_response" || !isRecord(frame.response)) throw catalogUnavailable("Claude Code's first line was not the answer to Tend's model request")
  const envelope = frame.response
  if (envelope.request_id !== CATALOG_REQUEST_ID) throw catalogUnavailable("Claude Code answered a different request than Tend's model request")
  if (envelope.subtype !== "success" || !isRecord(envelope.response)) throw catalogUnavailable("Claude Code refused Tend's model request")
  const offered = catalogModelsOf(envelope.response.models)
  const rows = modelMenuOf(offered).map(catalogRowOf)
  const own = offered.find(model => model.value === CLAUDE_CODE_PICKS)
  const resolved = own?.resolved
  const alias = offered.find(model => model.value !== CLAUDE_CODE_PICKS && model.resolved === resolved)
  return {
    rows,
    ...(resolved === undefined ? {} : { aliases: { scope: "workspace" as const, rows: [{ value: CLAUDE_CODE_PICKS, name: alias?.label ?? modelNameOf(resolved) }] } }),
  }
}

export const claudeCatalogRowsFromFrame = (frame: unknown): AgentModelCatalogRow[] =>
  claudeCatalogInventoryFromFrame(frame).rows as AgentModelCatalogRow[]

export const CLAUDE_HOME = "claude"

export type ClaudeResume = { readonly sessionId: string; readonly cwd: string; readonly configDir?: string }

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const claudeResumeOf = (resume: unknown): ClaudeResume | undefined => {
  if (!isRecord(resume) || typeof resume.sessionId !== "string" || !SESSION_ID.test(resume.sessionId)) return undefined
  if (typeof resume.cwd !== "string" || resume.cwd === "") return undefined
  const configDir = typeof resume.configDir === "string" && resume.configDir !== "" ? resume.configDir : undefined
  return { sessionId: resume.sessionId, cwd: resume.cwd, ...(configDir === undefined ? {} : { configDir }) }
}

const CLAUDE_PROJECT_SLUG_MAX = 200

const claudeNameHash = (text: string): number => {
  let hash = 0
  for (let index = 0; index < text.length; index += 1) hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0
  return hash
}

/** Claude Code's project directory for a working directory, as the
 *  installed binary lays its `projects/` out (2.1.280): every character
 *  outside `[A-Za-z0-9]` becomes `-` (`/a/b.c_d e` → `-a-b-c-d-e`), and a
 *  result longer than 200 characters keeps its first 200 and gains `-` and
 *  the base-36 absolute value of the working directory's hash. */
export const claudeProjectSlug = (cwd: string): string => {
  const sanitised = cwd.replace(/[^A-Za-z0-9]/g, "-")
  if (sanitised.length <= CLAUDE_PROJECT_SLUG_MAX) return sanitised
  return `${sanitised.slice(0, CLAUDE_PROJECT_SLUG_MAX)}-${Math.abs(claudeNameHash(cwd)).toString(36)}`
}

const CLAUDE_PROJECT_DIR_NAME = /^[A-Za-z0-9_-]{1,64}$/
const RESERVED_DEVICE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i

/** The project directory the child names for a working directory under
 *  the environment it runs with: when `CLAUDE_CONFIG_DIR` is set, a valid
 *  `CLAUDE_CODE_PROJECT_DIR_NAME` replaces the name derived from the
 *  working directory; otherwise the derived name (`claudeProjectSlug`).
 *  Pure: it reads the environment it is handed, never the process's. */
export const claudeProjectDirOf = (environment: Readonly<Record<string, string>>, cwd: string): string => {
  const named = environment.CLAUDE_CODE_PROJECT_DIR_NAME
  const explicit = environment.CLAUDE_CONFIG_DIR
  if (explicit !== undefined && explicit !== "" && named !== undefined &&
    CLAUDE_PROJECT_DIR_NAME.test(named) && !RESERVED_DEVICE_NAME.test(named)) return named
  return claudeProjectSlug(cwd)
}

export const hasClaudeHome = (environment: Readonly<Record<string, string>>): boolean => {
  const explicit = environment.CLAUDE_CONFIG_DIR
  if (explicit !== undefined && explicit !== "") return true
  const home = environment.HOME
  return home !== undefined && home !== ""
}

export const claudeConfigDirOf = (environment: Readonly<Record<string, string>>, cwd: string): string => {
  const explicit = environment.CLAUDE_CONFIG_DIR
  if (explicit !== undefined && explicit !== "") return resolve(cwd, explicit)
  const home = environment.HOME
  if (home === undefined || home === "") {
    return speakably("Claude Code needs HOME or CLAUDE_CONFIG_DIR in the conversation's captured environment; Tend does not guess the user's home.")
  }
  return join(resolve(cwd, home), ".claude")
}

/** The transcript Claude Code keeps for a session. A session whose declared
 *  read roots were captured names the file under the first root — its home
 *  lives outside the state directory; a legacy conversation whose roots were
 *  never captured keeps the locator it always had, inside the state
 *  directory. Before the program has spoken a session id, a name nothing
 *  stands on, so a resting read answers empty. Pure, so `command` and the
 *  resting read agree. */
export const claudeSessionFileOf = (stateDir: string, resume?: unknown, roots?: readonly string[]): string => {
  const named = claudeResumeOf(resume)
  if (named === undefined) return `${stateDir}/${CLAUDE_HOME}/session.jsonl`
  const external = roots === undefined || roots.length === 0 ? undefined : roots[0]
  if (external === undefined) {
    return `${stateDir}/${CLAUDE_HOME}/projects/${claudeProjectSlug(named.cwd)}/${named.sessionId}.jsonl`
  }
  return `${external}/${named.sessionId}.jsonl`
}


const MAX_ATTACHMENTS_PER_PROMPT = 8
const MAX_IMAGES_PER_PROMPT = 4
const MAX_IMAGE_BYTES = 8 * 1024 * 1024

/** The permission modes Claude Code documents, with the program's own
 *  meaning. Permission policy is the program's: Tend offers what the
 *  provider offers and relays the exact value, refusing no mode. */
export const PERMISSION_MODES: readonly { readonly value: string; readonly label: string; readonly description: string }[] = Object.freeze([
  { value: "default", label: "Ask first", description: "Prompts before sensitive edits and commands." },
  { value: "acceptEdits", label: "Accept edits", description: "File edits go ahead; commands still ask." },
  { value: "plan", label: "Plan only", description: "Reads and plans; changes nothing." },
  { value: "bypassPermissions", label: "Bypass permissions", description: "The program's own mode: skips its permission prompts." },
  { value: "dontAsk", label: "Don't ask", description: "The program's own mode: never prompts." },
  { value: "auto", label: "Auto", description: "The program's own mode: decides automatically." },
])

const RESERVED = Object.freeze({ model: "model", effort: "effort", permissionMode: "permissionMode", compact: "compact", fork: "fork" })

type Verb = "describe" | "configure" | "abort" | "prompt" | "respond"
const VERBS: readonly Verb[] = ["describe", "configure", "abort", "prompt", "respond"]

const requestIdOf = (commandId: string, verb: Verb): string => `${commandId}#${verb}`

const parseRequestId = (id: string): { commandId: string; verb: Verb } | undefined => {
  const hash = id.lastIndexOf("#")
  if (hash <= 0) return undefined
  const verb = id.slice(hash + 1) as Verb
  return VERBS.includes(verb) ? { commandId: id.slice(0, hash), verb } : undefined
}

const control = (commandId: string, verb: Verb, request: Record<string, unknown>): Record<string, unknown> =>
  ({ type: "control_request", request_id: requestIdOf(commandId, verb), request })

const proof = (commandId: string, verb: Verb): Record<string, unknown> => control(commandId, verb, { subtype: "initialize" })

type ContentBlock = Record<string, unknown>

const encodePrompt = (request: Extract<ConversationRequest, { kind: "prompt" }>, commandId: string): readonly unknown[] => {
  const attachments = request.attachments ?? []
  if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
    speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
  }
  const images: ContentBlock[] = []
  const manifest: string[] = []
  for (const attachment of attachments) {
    if (attachment.mimeType.startsWith("image/") && attachment.base64 !== undefined) {
      if (images.length >= MAX_IMAGES_PER_PROMPT || attachment.sizeBytes > MAX_IMAGE_BYTES) {
        speakably("A prompt can carry at most four images of at most 8 MiB each.")
      }
      images.push({ type: "image", source: { type: "base64", media_type: attachment.mimeType, data: attachment.base64 } })
      continue
    }
    manifest.push(attachedFileLine(attachment))
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const text = withAttachmentManifest(words, manifest)
  const content = images.length === 0 ? text : [{ type: "text", text }, ...images]
  const message = { type: "user", message: { role: "user", content } }
  return [request.delivery === "steer" ? { ...message, priority: "next" } : message, proof(commandId, "prompt")]
}

type ClaudeQuestion = {
  readonly id: string
  readonly question: string
  readonly multiSelect?: boolean
}

type AskDetail = {
  readonly request_id: string
  readonly input?: unknown
  readonly questions?: readonly ClaudeQuestion[]
  readonly suggestions?: readonly unknown[]
  readonly ruleSuppressed?: true
  readonly unrenderable?: string
}

const rememberedQuestions = (value: unknown): ClaudeQuestion[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const questions = value.flatMap((entry: unknown) =>
    isRecord(entry) && typeof entry.id === "string" && typeof entry.question === "string"
      ? [{ id: entry.id, question: entry.question, ...(entry.multiSelect === true ? { multiSelect: true } : {}) }]
      : [])
  return questions.length === value.length ? questions : undefined
}

const askDetailOf = (detail: unknown): AskDetail => {
  if (!isRecord(detail) || typeof detail.request_id !== "string") {
    return speakably("Claude Code's answer needs the ask's own request; it was not remembered.")
  }
  const questions = rememberedQuestions(detail.questions)
  return {
    request_id: detail.request_id,
    input: detail.input,
    ...(questions === undefined ? {} : { questions }),
    ...(Array.isArray(detail.permission_suggestions) && detail.permission_suggestions.length > 0 ? { suggestions: detail.permission_suggestions } : {}),
    ...(detail.suppress_always_allow_rule === true ? { ruleSuppressed: true as const } : {}),
    ...(typeof detail.unrenderable === "string" ? { unrenderable: detail.unrenderable } : {}),
  }
}

const verdict = (requestId: string, response: Record<string, unknown>): Record<string, unknown> =>
  ({ type: "control_response", response: { subtype: "success", request_id: requestId, response } })

const deny = (requestId: string, message: string): Record<string, unknown> => verdict(requestId, { behavior: "deny", message })

const nativeQuestionAnswer = (question: ClaudeQuestion, answer: ConversationQuestionAnswer): string => {
  if (question.multiSelect === true) {
    if (answer.kind === "choices") return answer.values.join(", ")
    if (answer.kind === "choice") return answer.value
    return answer.text
  }
  if (answer.kind === "choices") return speakably(`Claude Code's question "${question.question}" takes one answer.`)
  if (answer.kind === "choice") return answer.value
  return answer.text
}

const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>): Record<string, unknown> => {
  const detail = askDetailOf(request.detail)
  const answer = request.answer
  const id = detail.request_id
  if (isRecord(request.detail) && request.detail.subtype === ELICITATION) {
    const result = elicitationResult(answer, request.detail)
    return verdict(id, { action: result.action, ...(result.content === undefined ? {} : { content: result.content }) })
  }
  if (detail.unrenderable !== undefined) {
    if (answer.kind === "cancelled" || (answer.kind === "choice" && answer.value === "decline")) {
      return deny(id, `The person declined a question Tend could not show them (${detail.unrenderable}).`)
    }
    return speakably("Tend cannot show this question; decline it.")
  }
  if (answer.kind === "cancelled") return deny(id, "The person dismissed the request without answering it.")
  if (detail.questions !== undefined) {
    const mapping = detail.questions
    const answers: Record<string, string> = Object.create(null)
    if (mapping.length === 1) {
      if (answer.kind === "answers") return speakably("Claude Code's single question takes one answer.")
      const only = mapping[0]!
      answers[only.question] = nativeQuestionAnswer(only, answer)
    } else {
      if (answer.kind !== "answers") return speakably("Claude Code's questions ask takes one answer for each of its questions.")
      const byId = new Map(mapping.map(question => [question.id, question]))
      const seen = new Set<string>()
      for (const entry of answer.answers) {
        const question = byId.get(entry.questionId)
        if (question === undefined) return speakably(`Claude Code's ask has no question "${entry.questionId}".`)
        if (seen.has(entry.questionId)) return speakably(`Claude Code's ask was answered twice for "${entry.questionId}".`)
        seen.add(entry.questionId)
        answers[question.question] = nativeQuestionAnswer(question, entry.answer)
      }
      if (seen.size !== mapping.length) return speakably("Claude Code's ask needs an answer for every one of its questions.")
    }
    return verdict(id, { behavior: "allow", updatedInput: { ...(isRecord(detail.input) ? detail.input : {}), answers } })
  }
  if (answer.kind === "answers") return speakably("Claude Code's answer names questions this ask did not carry.")
  if (answer.kind === "choices") return speakably("Claude Code's approval takes one verdict.")
  if (answer.kind === "text") return deny(id, answer.text)
  if ((answer.value === "allow-session" || answer.value === "allow-always") && detail.ruleSuppressed === true) {
    return speakably("Claude Code offers no rule to keep for this request; allow or deny it.")
  }
  switch (answer.value) {
    case "allow":
      return verdict(id, { behavior: "allow" })
    case "allow-session":
      return verdict(id, { behavior: "allow", ...(detail.suggestions === undefined ? {} : { updatedPermissions: detail.suggestions.map(sessionOnly) }) })
    case "allow-always":
      return verdict(id, { behavior: "allow", ...(detail.suggestions === undefined ? {} : { updatedPermissions: detail.suggestions }) })
    case "deny":
      return deny(id, "The person declined this request.")
    default:
      return speakably(`Claude Code's approval takes allow, allow-session, allow-always or deny, not "${answer.value}".`)
  }
}

const modelOf = (value: unknown): string => {
  const named = isRecord(value) ? stringOf(value.modelId) : stringOf(value)
  if (named === undefined || named === "") return speakably('Claude Code\'s "model" setting takes a model alias or name.')
  const slash = named.indexOf("/")
  return slash > 0 && slash < named.length - 1 ? named.slice(slash + 1) : named
}

const encode: ChildTransport["encode"] = (request, { commandId }) => {
  switch (request.kind) {
    case "prompt":
      return encodePrompt(request, commandId)
    case "abort":
      return [control(commandId, "abort", { subtype: "interrupt" })]
    case "withdraw":
      return speakably("Claude Code keeps no queue of its own to take back.")
    case "respond":
      return [encodeAnswer(request), proof(commandId, "respond")]
    case "configure":
      switch (request.setting) {
        case RESERVED.model:
          return [control(commandId, "configure", { subtype: "set_model", model: modelOf(request.value) })]
        case RESERVED.permissionMode: {
          const mode = stringOf(request.value)
          if (mode === undefined || mode === "") speakably('Claude Code\'s "permissionMode" setting takes a mode.')
          return [control(commandId, "configure", { subtype: "set_permission_mode", mode })]
        }
        case RESERVED.compact:
          return [{ type: "user", message: { role: "user", content: typeof request.value === "string" && request.value !== "" ? `/compact ${request.value}` : "/compact" } }, proof(commandId, "prompt")]
        case RESERVED.fork:
          return speakably("Claude Code has no fork: a branch is a new conversation.")
        default:
          return speakably(`Claude Code has no setting "${request.setting}".`)
      }
    case "describe":
      return [control(commandId, "describe", { subtype: "initialize" })]
    case "history":
      return []
    case "probe":
      return request.probe.kind === "describe"
        ? encode(request.probe, { commandId })
        : speakably("Claude Code's transcript is read from its file; there is no history read to probe.")
  }
}


/** A part the stream has opened and not yet closed; a tool's carries its
 *  input as written so far, or null once that outgrows the preview. */
type OpenPart =
  | { readonly kind: "text" | "thinking" }
  | { readonly kind: "tool"; readonly callId: string; readonly name: string; readonly json: string | null }

export type ClaudeMemo = {
  readonly status: "idle" | "running"
  readonly busy?: string
  readonly parts: Readonly<Record<string, OpenPart>>
  readonly tools: Readonly<Record<string, string>>
  readonly compacted: boolean
  readonly signedOut: boolean
  readonly statusLine: string | null
  readonly tasks: readonly string[]
  readonly spent?: UsageLimit
  readonly facts: {
    readonly sessionId?: string
    readonly cwd?: string
    readonly version?: string
    readonly model?: string
    readonly launchModel?: string
    readonly permissionMode?: string
    readonly outputStyle?: string
    readonly outputStyles?: readonly string[]
    readonly models?: readonly ClaudeModel[]
    readonly commands?: readonly { readonly id: string; readonly label: string; readonly description?: string }[]
    readonly cost?: number
    readonly contextTokens?: number
    readonly contextModel?: string
    readonly windows?: Readonly<Record<string, number>>
  }
}

export const CLAUDE_MEMO0: ClaudeMemo = Object.freeze({
  status: "idle",
  parts: {},
  tools: {},
  compacted: false,
  signedOut: false,
  statusLine: null,
  tasks: [],
  facts: {},
})

const memoOf = (memo: unknown, memo0: ClaudeMemo): ClaudeMemo => (isRecord(memo) && isRecord(memo.facts) && isRecord(memo.parts) ? (memo as ClaudeMemo) : memo0)

type Fold = { events: ConversationEvent[]; memo: ClaudeMemo; reply?: readonly unknown[] }
const nothing = (memo: ClaudeMemo): Fold => ({ events: [], memo })

const statusEvent = (memo: ClaudeMemo): ConversationEvent =>
  ({ kind: "status", status: memo.status, ...(memo.busy === undefined ? {} : { busy: memo.busy }) })

const contextChipOf = (facts: ClaudeMemo["facts"]): ConversationChip | undefined => {
  if (facts.contextTokens === undefined) return undefined
  const window = facts.contextModel === undefined ? undefined : facts.windows?.[facts.contextModel]
  const percent = window === undefined || window <= 0 ? undefined : Math.max(0, Math.min(100, Math.round((facts.contextTokens / window) * 100)))
  const value = `${tokensOf(facts.contextTokens)}${window === undefined ? "" : ` / ${tokensOf(window)}`}${percent === undefined ? "" : ` (${String(percent)}%)`}`
  return { id: "context", label: "context", value }
}

const chipsOf = (memo: ClaudeMemo): Extract<ConversationEvent, { kind: "chips" }> => {
  const { facts } = memo
  const context = contextChipOf(facts)
  return {
    kind: "chips",
    chips: [
      ...(context === undefined ? [] : [context]),
      ...(facts.cost === undefined ? [] : [{ label: "cost", value: facts.cost >= 10 ? `$${facts.cost.toFixed(0)}` : `$${facts.cost.toFixed(2)}` }]),
    ],
  }
}

const modelValueOf = (facts: ClaudeMemo["facts"]): string | undefined => {
  const named = facts.model ?? facts.launchModel
  if (named === undefined) return undefined
  const models = facts.models ?? []
  const menu = modelMenuOf(models)
  const resolved = models.find(model => model.value === named)?.resolved ?? named
  return menu.find(model => model.value === named)?.value
    ?? menu.find(model => model.resolved === resolved)?.value
    ?? named
}

const descriptionOf = (memo: ClaudeMemo): Partial<ProgramDescription> => {
  const { facts } = memo
  const settings: ProgramSetting[] = []
  const menu = modelMenuOf(facts.models ?? [])
  const modelValue = modelValueOf(facts)
  if (modelValue !== undefined || menu.length > 0) {
    const options = menu.map(model => ({ value: model.value, label: model.label, ...(model.description === undefined ? {} : { description: model.description }), ...resolvesOf(model) }))
    const current = modelValue !== undefined && !options.some(option => option.value === modelValue) ? [{ value: modelValue, label: modelNameOf(modelValue) }] : []
    settings.push({ id: RESERVED.model, label: "Model", kind: "choice", ...(modelValue === undefined ? {} : { value: modelValue }), worn: true, options: [...current, ...options] })
  }
  const mode = facts.permissionMode
  const modes = PERMISSION_MODES.map(({ value, label, description }) => ({ value, label, description }))
  const leading = mode !== undefined && !modes.some(option => option.value === mode) ? [{ value: mode, label: mode }] : []
  settings.push({ id: RESERVED.permissionMode, label: "Permissions", kind: "choice", ...(mode === undefined ? {} : { value: mode }), worn: true, options: [...leading, ...modes] })
  settings.push({ id: RESERVED.compact, label: "Compact the context", kind: "action" })
  return {
    label: "Claude Code",
    settings,
    commands: facts.commands ?? [],
    chips: chipsOf(memo).chips,
    detail: {
      ...(facts.version === undefined ? {} : { version: facts.version }),
      ...(facts.outputStyle === undefined ? {} : { outputStyle: facts.outputStyle }),
      ...(facts.outputStyles === undefined ? {} : { outputStyles: facts.outputStyles }),
      ...(facts.models === undefined ? {} : { models: menu }),
    },
  }
}

const commandsOf = (value: unknown): ClaudeMemo["facts"]["commands"] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((command: unknown) => {
    const name = typeof command === "string" ? command : isRecord(command) ? stringOf(command.name) : undefined
    if (name === undefined || name === "") return []
    const description = isRecord(command) ? stringOf(command.description) : undefined
    return [{ id: name, label: `/${name}`, ...(description === undefined || description === "" ? {} : { description }) }]
  })
}

const modelsOf = (value: unknown): ClaudeMemo["facts"]["models"] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((model: unknown) => {
    if (!isRecord(model) || typeof model.value !== "string" || model.value === "") return []
    return [claudeModelOf({ ...model, value: model.value })]
  })
}

const agentPartsOf = (content: unknown, ended: Readonly<Record<string, ToolPart["state"]>> = {}): ConversationPart[] =>
  (Array.isArray(content) ? content.filter(isRecord) : []).flatMap((block): ConversationPart[] => {
    if (block.type === "text" && typeof block.text === "string") return [{ kind: "text", text: block.text }]
    if (block.type === "thinking") return typeof block.thinking === "string" && block.thinking !== "" ? [{ kind: "thinking", text: block.thinking }] : []
    if (block.type === "tool_use" && typeof block.id === "string") {
      return [claudeTool(block.id, stringOf(block.name) ?? "tool", block.input, ended[block.id] ?? "running")]
    }
    return []
  })

const INTERRUPTED = "[Request interrupted by user]"
const isLocalCommandEcho = (text: string): boolean => /^\s*<(command-name|local-command-stdout|local-command-stderr|local-command-caveat)>/.test(text)

const userPartsOf = (message: Record<string, unknown>): { role: ConversationItem["role"]; parts: ConversationPart[] } | undefined => {
  const content = message.content
  if (typeof content === "string") {
    if (isLocalCommandEcho(content)) return undefined
    return { role: "user", parts: [{ kind: "text", text: content }] }
  }
  if (!Array.isArray(content)) return undefined
  const blocks = content.filter(isRecord)
  const results = blocks.filter(block => block.type === "tool_result")
  if (results.length > 0) return undefined
  const text = textOf(blocks)
  if (text === INTERRUPTED) return { role: "note", parts: [{ kind: "note", text: INTERRUPTED, note: "aborted" }] }
  if (isLocalCommandEcho(text)) return undefined
  const images = blocks.flatMap((block): ConversationPart[] => {
    if (block.type !== "image") return []
    const source = isRecord(block.source) ? block.source : {}
    return [{ kind: "image", ...(typeof source.media_type === "string" ? { mimeType: source.media_type } : {}) }]
  })
  if (text === "" && images.length === 0) return undefined
  return { role: "user", parts: [...(text === "" ? [] : [{ kind: "text" as const, text }]), ...images] }
}

const TOOL_ERROR = /^<tool_use_error>([\s\S]*)<\/tool_use_error>$/
const CALLS = "\n\ntool calls: "
const LOG = "\n\nlog:\n"
const FAILED = "The program failed: "
const COUNTED = /^(.+) ×(\d+)$/

const countedCallOf = (words: string): CountedCall => {
  const counted = COUNTED.exec(words)
  return counted === null ? { tool: words, count: 1 } : { tool: counted[1]!, count: Number(counted[2]) }
}

const reportRunOf = ({ output, isFailed }: { readonly output: string; readonly isFailed: boolean }): CodeModeRun => {
  const text = TOOL_ERROR.exec(output)?.[1] ?? output
  const callsAt = text.lastIndexOf(CALLS)
  const listed = text.slice(callsAt + CALLS.length)
  const hasCalls = callsAt !== -1 && !listed.includes("\n")
  const logged = hasCalls ? text.slice(0, callsAt) : text
  const logAt = logged.lastIndexOf(LOG)
  const head = logAt === -1 ? logged : logged.slice(0, logAt)
  const reason = head.startsWith(FAILED) ? head.slice(FAILED.length) : head
  return {
    outcome: isFailed ? { kind: "failed", reason } : { kind: "returned", text: head },
    logs: logAt === -1 ? [] : logged.slice(logAt + LOG.length).split("\n"),
    calls: hasCalls ? listed.split(", ").map(countedCallOf) : [],
    elapsedMs: null,
  }
}

const claudeTool = toolBodyWith({ tool: CLAUDE_CODE_MODE.tool, runOf: reportRunOf })

const toolResultsOf = (message: Record<string, unknown>, names: Readonly<Record<string, string>>, recorded: unknown): ToolPart[] => {
  const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
  return blocks.flatMap((block): ToolPart[] => {
    if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") return []
    const name = names[block.tool_use_id] ?? "tool"
    const isError = block.is_error === true
    const output = textOf(block.content)
    return [claudeTool(block.tool_use_id, name, undefined, isError ? "failed" : "done", {
      output,
      ...(recorded === undefined ? {} : { detail: recorded }),
    })]
  })
}

const at = (frame: Record<string, unknown>): { at?: string } => (typeof frame.timestamp === "string" ? { at: frame.timestamp } : {})
const cursorOf = (frame: Record<string, unknown>): { cursor?: string } => (typeof frame.uuid === "string" ? { cursor: frame.uuid } : {})

const SAVED_DESTINATIONS: Readonly<Record<string, string>> = Object.freeze({
  localSettings: ".claude/settings.local.json in the working directory",
  projectSettings: ".claude/settings.json in the working directory",
  userSettings: "your user settings (~/.claude/settings.json)",
})

const sessionOnly = (suggestion: unknown): unknown =>
  isRecord(suggestion) && typeof suggestion.destination === "string" ? { ...suggestion, destination: "session" } : suggestion

const ruleWordsOf = (rule: unknown): string | undefined => {
  if (!isRecord(rule) || typeof rule.toolName !== "string") return undefined
  return typeof rule.ruleContent === "string" && rule.ruleContent !== ""
    ? `${rule.toolName}(${rule.ruleContent})`
    : `${rule.toolName} (every use)`
}

const suggestionWordsOf = (suggestion: unknown): string | undefined => {
  if (!isRecord(suggestion) || typeof suggestion.type !== "string") return undefined
  switch (suggestion.type) {
    case "addRules":
    case "replaceRules":
    case "removeRules": {
      const rules = Array.isArray(suggestion.rules) ? suggestion.rules.flatMap(rule => ruleWordsOf(rule) ?? []) : []
      if (rules.length === 0) return undefined
      const behavior = typeof suggestion.behavior === "string" ? `${suggestion.behavior} ` : ""
      const verb = suggestion.type === "removeRules" ? "remove " : ""
      return `${verb}${behavior}${rules.join(", ")}`
    }
    case "setMode":
      return typeof suggestion.mode === "string" ? `the ${suggestion.mode} mode` : undefined
    case "addDirectories":
    case "removeDirectories": {
      const directories = Array.isArray(suggestion.directories) ? suggestion.directories.filter((entry): entry is string => typeof entry === "string") : []
      if (directories.length === 0) return undefined
      return `${suggestion.type === "removeDirectories" ? "remove access to" : "access to"} ${directories.join(", ")}`
    }
    default:
      return `a ${suggestion.type} change`
  }
}

const suggestedWords = (suggestions: readonly unknown[]): string => {
  const words = suggestions.flatMap(suggestion => suggestionWordsOf(suggestion) ?? [])
  return words.length === 0 ? "the rule Claude Code suggests" : `the rule Claude Code suggests (${words.join("; ")})`
}

const permissionOptions = (request: Record<string, unknown>): ConversationAskRequest["options"] => {
  const suggested = request.suppress_always_allow_rule === true || !Array.isArray(request.permission_suggestions)
    ? []
    : request.permission_suggestions
  const saved = [...new Set(suggested.flatMap((suggestion) => {
    const destination = isRecord(suggestion) ? suggestion.destination : undefined
    const place = typeof destination === "string" ? SAVED_DESTINATIONS[destination] : undefined
    return place === undefined ? [] : [place]
  }))]
  const rule = suggestedWords(suggested)
  return [
    { value: "allow", label: "Allow" },
    ...(suggested.length === 0 ? [] : [{
      value: "allow-session",
      label: "Allow, and stop asking this session",
      description: `Keeps ${rule} until this program exits; nothing is saved.`,
    }]),
    ...(saved.length === 0 ? [] : [{
      value: "allow-always",
      label: "Allow, and save the rule",
      description: `Saves ${rule} to ${saved.join(" and ")}.`,
    }]),
    { value: "deny", label: "Deny" },
  ]
}

const summaryOf = (tool: string, input: unknown): string => {
  if (isRecord(input)) {
    const command = stringOf(input.command)
    if (command !== undefined) return command
    const path = stringOf(input.file_path) ?? stringOf(input.path)
    if (path !== undefined) return `${tool} ${path}`
    const pattern = stringOf(input.pattern) ?? stringOf(input.query) ?? stringOf(input.url)
    if (pattern !== undefined) return `${tool} ${pattern}`
  }
  const text = JSON.stringify(input) ?? ""
  return text.length > 200 ? `${text.slice(0, 199)}…` : text
}

const QUESTIONS_MAX = 32

const questionOptionOf = (option: Record<string, unknown>): { value: string; label: string; description?: string } | undefined => {
  const label = stringOf(option.label)
  if (label === undefined || label === "") return undefined
  return { value: label, label, ...(typeof option.description === "string" ? { description: option.description } : {}) }
}

const questionsOf = (input: Record<string, unknown>):
  | { readonly questions: ClaudeQuestion[]; readonly common: ConversationQuestion[] }
  | { readonly refusal: string } => {
  if (!Array.isArray(input.questions) || input.questions.length === 0) {
    return { refusal: "AskUserQuestion carried no questions Tend can ask." }
  }
  if (input.questions.length > QUESTIONS_MAX) {
    return { refusal: `AskUserQuestion asked ${String(input.questions.length)} questions; Tend asks at most ${String(QUESTIONS_MAX)}.` }
  }
  const questions: ClaudeQuestion[] = []
  const common: ConversationQuestion[] = []
  const seen = new Set<string>()
  for (const [index, entry] of input.questions.entries()) {
    if (!isRecord(entry)) return { refusal: "AskUserQuestion carried a malformed question." }
    const text = stringOf(entry.question)
    if (text === undefined || text === "") return { refusal: "AskUserQuestion carried a question without words." }
    if (seen.has(text)) return { refusal: `AskUserQuestion asked "${text}" twice; Tend cannot tell those answers apart.` }
    seen.add(text)
    const raw = entry.options === undefined ? [] : entry.options
    if (!Array.isArray(raw)) return { refusal: `AskUserQuestion's question "${text}" carried options Tend cannot read.` }
    if (entry.multiSelect !== undefined && typeof entry.multiSelect !== "boolean") {
      return { refusal: `AskUserQuestion's question "${text}" carried a multi-select Tend cannot read.` }
    }
    const options = raw.flatMap(option => (isRecord(option) ? [questionOptionOf(option)] : [undefined]))
    if (options.some(option => option === undefined)) return { refusal: `AskUserQuestion's question "${text}" carried an option Tend cannot read.` }
    const read = options.filter((option): option is { value: string; label: string; description?: string } => option !== undefined)
    const id = `q${String(index + 1)}`
    const isMultiSelect = entry.multiSelect === true
    const header = stringOf(entry.header)
    questions.push({ id, question: text, ...(isMultiSelect ? { multiSelect: true } : {}) })
    common.push({
      id,
      kind: "select",
      ...(header === undefined ? {} : { title: header }),
      message: text,
      options: read,
      allowFreeform: true,
      ...(isMultiSelect ? { multiple: true } : {}),
    })
  }
  return { questions, common }
}

const askOf = (requestId: string, request: Record<string, unknown>): { readonly ask: ConversationAskRequest } | { readonly refusal: string } => {
  const tool = stringOf(request.tool_name) ?? "tool"
  const detail = { request_id: requestId, ...request }
  const input = isRecord(request.input) ? request.input : {}
  if (tool === "AskUserQuestion") {
    const parsed = questionsOf(input)
    if ("refusal" in parsed) return { refusal: parsed.refusal }
    const mapping = parsed.questions
    if (mapping.length === 1) {
      const only = mapping[0]!
      const leaf = parsed.common[0]!
      return { ask: {
        requestId,
        kind: "select",
        ...(leaf.title === undefined ? {} : { title: leaf.title }),
        message: only.question,
        options: leaf.options ?? [],
        allowFreeform: true,
        ...(only.multiSelect === true ? { multiple: true } : {}),
        detail: { ...detail, questions: mapping },
      } }
    }
    return { ask: {
      requestId,
      kind: "questions",
      questions: parsed.common,
      detail: { ...detail, questions: mapping },
    } }
  }
  return { ask: {
    requestId,
    kind: "permission",
    title: stringOf(request.display_name) ?? tool,
    message: stringOf(request.description) ?? summaryOf(tool, request.input),
    options: permissionOptions(request),
    detail,
  } }
}

const decodeInit = (memo: ClaudeMemo, frame: Record<string, unknown>, launched: ClaudeResume | undefined): Fold => {
  const sessionId = stringOf(frame.session_id)
  const cwd = stringOf(frame.cwd)
  const facts: ClaudeMemo["facts"] = {
    ...memo.facts,
    ...(sessionId === undefined ? {} : { sessionId }),
    ...(cwd === undefined ? {} : { cwd }),
    ...(typeof frame.claude_code_version === "string" ? { version: frame.claude_code_version } : {}),
    ...(typeof frame.model === "string" ? { model: frame.model } : {}),
    ...(typeof frame.permissionMode === "string" ? { permissionMode: frame.permissionMode } : {}),
    ...(typeof frame.output_style === "string" ? { outputStyle: frame.output_style } : {}),
    ...(memo.facts.commands === undefined && commandsOf(frame.slash_commands) !== undefined ? { commands: commandsOf(frame.slash_commands) } : {}),
  }
  const next = { ...memo, facts }
  const keptHome = launched?.configDir !== undefined && launched.sessionId === sessionId ? { configDir: launched.configDir } : {}
  const named = claudeResumeOf({ sessionId, cwd, ...keptHome })
  const moved = named !== undefined && (memo.facts.sessionId !== named.sessionId || memo.facts.cwd !== named.cwd)
  return {
    events: [
      ...(moved ? [{ kind: "resume" as const, resume: named }] : []),
      { kind: "described", program: descriptionOf(next) },
    ],
    memo: next,
  }
}

const TASK_DONE = new Set(["completed", "failed", "stopped", "killed"])

const closeTask = (memo: ClaudeMemo, taskId: string): Fold => {
  if (!memo.tasks.includes(taskId)) return nothing(memo)
  const tasks = memo.tasks.filter(task => task !== taskId)
  return { events: [{ kind: "background", tasks: tasks.length }], memo: { ...memo, tasks } }
}

const decodeSystem = (memo: ClaudeMemo, frame: Record<string, unknown>, launched: ClaudeResume | undefined): Fold => {
  switch (frame.subtype) {
    case "init":
      return decodeInit(memo, frame, launched)
    case "task_started": {
      const taskId = stringOf(frame.task_id)
      if (taskId === undefined || memo.tasks.includes(taskId)) return nothing(memo)
      const tasks = [...memo.tasks, taskId]
      return { events: [{ kind: "background", tasks: tasks.length }], memo: { ...memo, tasks } }
    }
    case "task_updated": {
      const taskId = stringOf(frame.task_id)
      const patch = isRecord(frame.patch) ? frame.patch : undefined
      const status = patch === undefined ? undefined : stringOf(patch.status)
      if (taskId === undefined || status === undefined || !TASK_DONE.has(status)) return nothing(memo)
      return closeTask(memo, taskId)
    }
    case "task_notification": {
      const taskId = stringOf(frame.task_id)
      return taskId === undefined ? nothing(memo) : closeTask(memo, taskId)
    }
    case "status": {
      const events: ConversationEvent[] = []
      let next = memo
      if (frame.status === "compacting") {
        next = { ...next, status: "running", busy: "compacting" }
        events.push(statusEvent(next))
      } else if ("compact_result" in frame) {
        next = { ...next, busy: undefined }
        events.push(statusEvent(next))
      }
      if (typeof frame.permissionMode === "string" && frame.permissionMode !== next.facts.permissionMode) {
        next = { ...next, facts: { ...next.facts, permissionMode: frame.permissionMode } }
        events.push({ kind: "described", program: descriptionOf(next) })
      }
      return { events, memo: next }
    }
    case "commands_changed": {
      const commands = commandsOf(frame.commands)
      if (commands === undefined) return nothing(memo)
      const next = { ...memo, facts: { ...memo.facts, commands } }
      return { events: [{ kind: "described", program: descriptionOf(next) }], memo: next }
    }
    case "compact_boundary":
      return nothing({ ...memo, compacted: true })
    case "task_summary":
    case "post_turn_summary": {
      const text = stringOf(frame.detail) ?? stringOf(frame.status_detail) ?? null
      if (text === memo.statusLine) return nothing(memo)
      return { events: [{ kind: "statusLine", text }], memo: { ...memo, statusLine: text } }
    }
    default:
      return nothing(memo)
  }
}

const contextOf = (usage: Record<string, unknown>): number =>
  (numberOf(usage.input_tokens) ?? 0) + (numberOf(usage.cache_creation_input_tokens) ?? 0) + (numberOf(usage.cache_read_input_tokens) ?? 0)

const inputWritten = (memo: ClaudeMemo, index: number, piece: string): Fold => {
  const key = String(index)
  const draft = memo.parts[key]
  if (draft?.kind !== "tool" || draft.json === null || piece === "") return nothing(memo)
  const written = draft.json + piece
  const json = written.length > PREVIEWED_INPUT_MAX_CHARS ? null : written
  const next = { ...memo, parts: { ...memo.parts, [key]: { ...draft, json } } }
  if (json === null) return nothing(next)
  const input = partialJsonOf(json)
  if (!isRecord(input)) return nothing(next)
  const body = { ...claudeTool(draft.callId, draft.name, input, "running"), inputCompleteness: "preview" as const }
  return { events: [{ kind: "delta", delta: { part: index, op: "open", body } }], memo: next }
}

const decodeStream = (memo: ClaudeMemo, event: Record<string, unknown>): Fold => {
  const index = numberOf(event.index)
  const key = index === undefined ? undefined : String(index)
  switch (event.type) {
    case "message_start": {
      const message = isRecord(event.message) ? event.message : {}
      const usage = isRecord(message.usage) ? message.usage : {}
      const context = contextOf(usage)
      const next: ClaudeMemo = {
        ...memo,
        status: "running",
        parts: {},
        statusLine: null,
        facts: { ...memo.facts, ...(context > 0 ? { contextTokens: context } : {}), ...(typeof message.model === "string" ? { contextModel: message.model } : {}) },
      }
      return {
        events: [
          ...(memo.status === "running" && memo.busy === undefined ? [] : [statusEvent(next)]),
          ...(memo.statusLine === null ? [] : [{ kind: "statusLine" as const, text: null }]),
        ],
        memo: next,
      }
    }
    case "content_block_start": {
      const block = isRecord(event.content_block) ? event.content_block : undefined
      if (index === undefined || key === undefined || block === undefined) return nothing(memo)
      const open = (part: OpenPart, body: ConversationPart, opened: Partial<ClaudeMemo> = {}): Fold => ({
        events: [{ kind: "delta", delta: { part: index, op: "open", body } }],
        memo: { ...memo, parts: { ...memo.parts, [key]: part }, ...opened },
      })
      if (block.type === "text") return open({ kind: "text" }, { kind: "text", text: stringOf(block.text) ?? "" })
      if (block.type === "thinking") return open({ kind: "thinking" }, { kind: "thinking", text: stringOf(block.thinking) ?? "" })
      if (block.type === "tool_use" && typeof block.id === "string") {
        const name = stringOf(block.name) ?? "tool"
        return open({ kind: "tool", callId: block.id, name, json: "" }, claudeTool(block.id, name, undefined, "running"), {
          tools: { ...memo.tools, [block.id]: name },
        })
      }
      return nothing(memo)
    }
    case "content_block_delta": {
      const delta = isRecord(event.delta) ? event.delta : undefined
      if (index === undefined || key === undefined || delta === undefined) return nothing(memo)
      if (delta.type === "input_json_delta") return inputWritten(memo, index, stringOf(delta.partial_json) ?? "")
      const kind = memo.parts[key]?.kind
      const text = delta.type === "text_delta" ? stringOf(delta.text) : delta.type === "thinking_delta" ? stringOf(delta.thinking) : undefined
      if (text === undefined || text === "" || kind === undefined || kind === "tool") return nothing(memo)
      return { events: [{ kind: "delta", delta: { part: index, op: "append", text } }], memo }
    }
    case "content_block_stop":
      if (index === undefined || key === undefined || memo.parts[key] === undefined) return nothing(memo)
      return { events: [{ kind: "delta", delta: { part: index, op: "close" } }], memo: { ...memo, parts: withoutKey(memo.parts, key) } }
    case "message_delta": {
      const usage = isRecord(event.usage) ? event.usage : {}
      const context = contextOf(usage)
      return nothing(context > 0 ? { ...memo, facts: { ...memo.facts, contextTokens: context } } : memo)
    }
    default:
      return nothing(memo)
  }
}

const SIGNED_OUT_TEXT_AT_MOST = 120

const EXPIRED_SIGN_IN = /\bNot logged in\b|\bLogin expired\b|\bOAuth (?:access )?token (?:has )?(?:been )?(?:revoked|expired)\b|\bOAuth session expired\b|\bAuthentication required · Sign in again\b|\bInvalid bearer token\b/

const isExpiredSignIn = (text: string): boolean => EXPIRED_SIGN_IN.test(text)

const signedOutLimitOf = (text: string): UsageLimit => {
  const limit = usageLimitOf("Claude Code", SIGNED_OUT_WINDOW, { resetsAtSeconds: undefined, utilization: undefined, exhausted: true })
  const own = text.trim()
  const detail = own === "" || own.length > SIGNED_OUT_TEXT_AT_MOST ? "Claude Code is signed out" : `Claude Code is signed out: ${own}`
  return { ...limit, detail }
}

const MODEL_MISSING = /API Error: 404\b|not_found_error|issue with the selected model|model[\s\S]{0,80}?(?:not found|does not exist|may not exist)/i
const UPSTREAM_DOWN = /API Error: 5\d\d\b|overloaded_error/

const troubleLimitOf = (error: unknown, text: string): UsageLimit | undefined => {
  const facts = { resetsAtSeconds: undefined, utilization: undefined, exhausted: true } as const
  if (MODEL_MISSING.test(text)) return { ...usageLimitOf("Claude Code", MODEL_MISSING_WINDOW, facts), detail: "Claude Code's model was not found." }
  if (error === "server_error" || UPSTREAM_DOWN.test(text)) return { ...usageLimitOf("Claude Code", OUTAGE_WINDOW, facts), detail: "Claude Code's provider is out." }
  return undefined
}

const decodeAssistant = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const message = isRecord(frame.message) ? frame.message : undefined
  if (message === undefined) return nothing(memo)
  const events: ConversationEvent[] = []
  let next: ClaudeMemo = memo.status === "running" ? memo : { ...memo, status: "running" }
  if (next !== memo) events.push(statusEvent(next))
  if (frame.is_api_error_message === true || typeof frame.error === "string") {
    const text = textOf(message.content) || stringOf(frame.error) || "Claude Code reported an error."
    events.push({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], ...at(frame), detail: frame }, ...cursorOf(frame) })
    if (frame.error === "authentication_failed" || isExpiredSignIn(text)) {
      events.push({ kind: "limit", limit: signedOutLimitOf(text), isTurnRefused: true })
      next = { ...next, signedOut: true }
    }
    if (frame.error === "rate_limit") {
      const spent = { ...(next.spent ?? UNNAMED_SPENT_LIMIT), ...limitWordsOf(text) }
      events.push({ kind: "limit", limit: spent, isTurnRefused: true })
      next = { ...next, spent }
    }
    const trouble = events.some(event => event.kind === "limit") ? undefined : troubleLimitOf(frame.error, text)
    if (trouble !== undefined) events.push({ kind: "limit", limit: trouble, isTurnRefused: true })
    return { events, memo: next }
  }
  const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
  const parts = agentPartsOf(message.content)
  const tools = blocks.reduce<Record<string, string>>((named, block) =>
    block.type === "tool_use" && typeof block.id === "string" ? { ...named, [block.id]: stringOf(block.name) ?? "tool" } : named, { ...next.tools })
  next = { ...next, tools, ...(blocks.length > 0 ? { parts: {} } : {}) }
  if (parts.length > 0) {
    events.push({ kind: "item", item: { role: "agent", parts, ...at(frame), detail: message }, ...cursorOf(frame) })
  }
  return { events, memo: next }
}

const decodeUser = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const message = isRecord(frame.message) ? frame.message : undefined
  if (message === undefined) return nothing(memo)
  const results = toolResultsOf(message, memo.tools, frame.tool_use_result)
  if (results.length > 0) {
    let tools = memo.tools
    for (const result of results) tools = withoutKey(tools, result.callId)
    return {
      events: [{ kind: "item", item: { role: "tool", parts: results, ...at(frame), detail: message }, ...cursorOf(frame) }],
      memo: { ...memo, tools },
    }
  }
  if (memo.compacted && typeof message.content === "string" && !isLocalCommandEcho(message.content)) {
    return {
      events: [{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: message.content, note: "compaction" }], ...at(frame), detail: message }, ...cursorOf(frame) }],
      memo: { ...memo, compacted: false },
    }
  }
  const words = userPartsOf(message)
  if (words === undefined) return nothing(memo)
  const item: ConversationItem = words.role === "user" && frame.isReplay !== true
    ? { role: "note", parts: [{ kind: "note", text: words.parts.map(part => (part.kind === "text" ? part.text : "")).join(""), note: "system" }], ...at(frame), detail: message }
    : { role: words.role, parts: words.parts, ...at(frame), detail: message }
  return { events: [{ kind: "item", item, ...cursorOf(frame) }], memo }
}

const decodeResult = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const windows: Record<string, number> = { ...memo.facts.windows }
  if (isRecord(frame.modelUsage)) {
    for (const [model, usage] of Object.entries(frame.modelUsage)) {
      const window = isRecord(usage) ? numberOf(usage.contextWindow) : undefined
      if (window !== undefined) windows[model] = window
    }
  }
  const cost = numberOf(frame.total_cost_usd)
  const { spent: _spent, ...rest } = memo
  const next: ClaudeMemo = {
    ...rest,
    status: "idle",
    busy: undefined,
    signedOut: false,
    parts: {},
    facts: { ...memo.facts, windows, ...(cost === undefined ? {} : { cost }) },
  }
  const events: ConversationEvent[] = frame.stop_reason === "refusal" ? [{ kind: "refusal", refusal: CONTENT_FILTERED }] : []
  const reason = stringOf(frame.terminal_reason) ?? ""
  if (frame.is_error === true && frame.subtype !== "success" && !reason.startsWith("aborted")) {
    const errors = Array.isArray(frame.errors) ? frame.errors.filter((error): error is string => typeof error === "string") : []
    const text = errors.length > 0 ? errors.join("\n") : stringOf(frame.result) || `Claude Code stopped: ${stringOf(frame.subtype) ?? "error"}.`
    events.push({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "error" }], detail: frame }, ...cursorOf(frame) })
    if (!memo.signedOut && isExpiredSignIn(text)) events.push({ kind: "limit", limit: signedOutLimitOf(text), isTurnRefused: true })
  }
  events.push(statusEvent(next), { kind: "settled", ...cursorOf(frame) }, chipsOf(next))
  return { events, memo: next }
}

const UNNAMED_SPENT_LIMIT: UsageLimit = usageLimitOf("Claude Code", UNNAMED_LIMIT_WINDOW, { resetsAtSeconds: undefined, utilization: undefined, exhausted: true })

const providerWordsOf = (limit: UsageLimit | undefined): Pick<UsageLimit, "kind" | "reason"> => ({
  ...(limit?.kind === undefined ? {} : { kind: limit.kind }),
  ...(limit?.reason === undefined ? {} : { reason: limit.reason }),
})

const EXHAUSTED_BY_LIMIT_STATUS = new Map<unknown, boolean>([["allowed_warning", false], ["rejected", true]])

const decodeRateLimit = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const info = isRecord(frame.rate_limit_info) ? frame.rate_limit_info : {}
  const exhausted = EXHAUSTED_BY_LIMIT_STATUS.get(info.status)
  if (exhausted === undefined) return nothing(memo)
  const window = stringOf(info.rateLimitType) ?? UNNAMED_LIMIT_WINDOW
  const facts = { resetsAtSeconds: numberOf(info.resetsAt), utilization: numberOf(info.utilization), exhausted }
  if (!exhausted) return { events: [{ kind: "limit", limit: usageLimitOf("Claude Code", window, facts) }], memo }
  const spent = { ...usageLimitOf("Claude Code", window, facts), ...providerWordsOf(memo.spent) }
  return { events: [{ kind: "limit", limit: spent, isTurnRefused: true }], memo: { ...memo, spent } }
}

const refusal = (requestId: string, error: string): Record<string, unknown> =>
  ({ type: "control_response", response: { subtype: "error", request_id: requestId, error } })

const refusedNote = (text: string, frame: Record<string, unknown>): ConversationEvent =>
  ({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], detail: frame } })

const ELICITATION = "elicitation"

const decodeControlRequest = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const requestId = stringOf(frame.request_id)
  const request = isRecord(frame.request) ? frame.request : undefined
  if (requestId === undefined) {
    return { events: [refusedNote("Claude Code raised a control request without an id; Tend cannot answer it.", frame)], memo }
  }
  if (request?.subtype === ELICITATION) {
    const mode = stringOf(request.mode) ?? "form"
    const url = stringOf(request.url)
    const title = stringOf(request.title)
    return { events: [{ kind: "request", ask: elicitationAsk({
      requestId,
      server: stringOf(request.display_name) ?? stringOf(request.mcp_server_name) ?? "An MCP server",
      message: [stringOf(request.message) ?? "", ...(stringOf(request.description) === undefined ? [] : [request.description as string])].filter(line => line !== "").join("\n\n"),
      mode,
      form: mode === "form",
      ...(request.requested_schema === undefined ? {} : { schema: request.requested_schema }),
      ...(url === undefined ? {} : { url }),
      ...(title === undefined ? {} : { title }),
      detail: { request_id: requestId, ...request },
    }) }], memo }
  }
  if (request?.subtype === "can_use_tool") {
    const parsed = askOf(requestId, request)
    if ("ask" in parsed) return { events: [{ kind: "request", ask: parsed.ask }], memo }
    return { events: [{ kind: "request", ask: {
      requestId,
      kind: "permission",
      title: "AskUserQuestion",
      message: `Claude Code asked something Tend cannot show: ${parsed.refusal} Decline it here; Claude Code hears that you declined.`,
      options: [{ value: "decline", label: "Decline" }],
      detail: { request_id: requestId, ...request, unrenderable: parsed.refusal },
    } }], memo }
  }
  const subtype = stringOf(request?.subtype) ?? "unknown"
  const error = `Tend does not serve ${subtype} control requests.`
  return {
    events: [refusedNote(`Claude Code raised a ${subtype} control request Tend does not answer; it was refused.`, frame)],
    memo,
    reply: [refusal(requestId, error)],
  }
}

const decodeControlResponse = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const response = isRecord(frame.response) ? frame.response : undefined
  const id = response === undefined ? undefined : stringOf(response.request_id)
  if (response === undefined || id === undefined) return nothing(memo)
  const parsed = parseRequestId(id)
  if (parsed === undefined) return nothing(memo)
  const { commandId, verb } = parsed
  if (response.subtype !== "success") {
    return { events: [{ kind: "refused", commandId, message: stringOf(response.error) ?? `Claude Code refused the ${verb}.` }], memo }
  }
  const answer = isRecord(response.response) ? response.response : {}
  const events: ConversationEvent[] = []
  let next = memo
  if (verb === "describe") {
    next = { ...memo, facts: {
      ...memo.facts,
      ...(commandsOf(answer.commands) === undefined ? {} : { commands: commandsOf(answer.commands) }),
      ...(modelsOf(answer.models) === undefined ? {} : { models: modelsOf(answer.models) }),
      ...(typeof answer.output_style === "string" ? { outputStyle: answer.output_style } : {}),
      ...(Array.isArray(answer.available_output_styles) ? { outputStyles: answer.available_output_styles.filter((style): style is string => typeof style === "string") } : {}),
      ...(typeof answer.current_permission_mode === "string" ? { permissionMode: answer.current_permission_mode } : {}),
    } }
    events.push({ kind: "described", program: descriptionOf(next), commandId })
  } else if (verb === "configure") {
    if (typeof answer.mode === "string") {
      next = { ...memo, facts: { ...memo.facts, permissionMode: answer.mode } }
      events.push({ kind: "described", program: descriptionOf(next) })
    } else if (memo.facts.launchModel !== undefined) {
      const { launchModel: _left, ...facts } = memo.facts
      next = { ...memo, facts }
      events.push({ kind: "described", program: descriptionOf(next) })
    }
  }
  events.push({ kind: "accepted", commandId })
  return { events, memo: next }
}

const decodeWith = (memo0: ClaudeMemo): ChildTransport["decode"] => (frame, previous, context) => {
  const memo = memoOf(previous, memo0)
  if (!isRecord(frame) || typeof frame.type !== "string") return nothing(memo)
  switch (frame.type) {
    case "control_request":
      return decodeControlRequest(memo, frame)
    case "control_response":
      return decodeControlResponse(memo, frame)
    case "control_cancel_request": {
      const requestId = stringOf(frame.request_id)
      return requestId === undefined ? nothing(memo) : { events: [{ kind: "answered", requestId }], memo }
    }
    default:
      break
  }
  if (typeof frame.parent_tool_use_id === "string") return nothing(memo)
  switch (frame.type) {
    case "system":
      return decodeSystem(memo, frame, claudeResumeOf(context?.resume))
    case "stream_event":
      return isRecord(frame.event) ? decodeStream(memo, frame.event) : nothing(memo)
    case "assistant":
      return decodeAssistant(memo, frame)
    case "user":
      return decodeUser(memo, frame)
    case "result":
      return decodeResult(memo, frame)
    case "rate_limit_event":
      return decodeRateLimit(memo, frame)
    default:
      return nothing(memo)
  }
}


type Line = Record<string, unknown>

const linePathTo = (lines: readonly Line[], leafId: string | undefined): Line[] => {
  if (leafId === undefined) return []
  const byId = new Map<string, Line>()
  for (const line of lines) if (typeof line.uuid === "string") byId.set(line.uuid, line)
  const path: Line[] = []
  const visited = new Set<string>()
  let cursor = byId.get(leafId)
  while (cursor !== undefined && typeof cursor.uuid === "string" && !visited.has(cursor.uuid)) {
    visited.add(cursor.uuid)
    path.push(cursor)
    const parent = stringOf(cursor.parentUuid) ?? stringOf(cursor.logicalParentUuid)
    cursor = parent === undefined ? undefined : byId.get(parent)
  }
  return path.reverse()
}

const itemOfLine = (line: Line, ended: Readonly<Record<string, ToolPart["state"]>>, names: Readonly<Record<string, string>>): ConversationItem | undefined => {
  if (line.isSidechain === true) return undefined
  const message = isRecord(line.message) ? line.message : undefined
  const stamp = at(line)
  if (line.type === "assistant" && message !== undefined) {
    const parts = agentPartsOf(message.content, ended)
    return parts.length === 0 ? undefined : { role: "agent", parts, ...stamp, detail: message }
  }
  if (line.type !== "user" || message === undefined || line.isMeta === true) return undefined
  if (line.isCompactSummary === true && typeof message.content === "string") {
    return { role: "note", parts: [{ kind: "note", text: message.content, note: "compaction" }], ...stamp, detail: message }
  }
  const results = toolResultsOf(message, names, line.toolUseResult)
  if (results.length > 0) return { role: "tool", parts: results, ...stamp, detail: message }
  const words = userPartsOf(message)
  return words === undefined ? undefined : { role: words.role, parts: words.parts, ...stamp, detail: message }
}

export const claudeTranscriptRowsOf = (lines: readonly unknown[]): { item: ConversationItem; cursor: string }[] => {
  const all = lines.filter(isRecord)
  let leaf: string | undefined
  for (let index = all.length - 1; index >= 0; index -= 1) {
    const uuid = all[index]!.uuid
    if (typeof uuid === "string") { leaf = uuid; break }
  }
  const rowsOf = (path: readonly Line[]): { item: ConversationItem; cursor: string }[] => {
    const ended: Record<string, ToolPart["state"]> = {}
    const names: Record<string, string> = {}
    for (const line of path) {
      const message = isRecord(line.message) ? line.message : undefined
      const blocks = message !== undefined && Array.isArray(message.content) ? message.content.filter(isRecord) : []
      for (const block of blocks) {
        if (block.type === "tool_use" && typeof block.id === "string") names[block.id] = stringOf(block.name) ?? "tool"
        if (block.type === "tool_result" && typeof block.tool_use_id === "string") ended[block.tool_use_id] = block.is_error === true ? "failed" : "done"
      }
    }
    return path.flatMap((line, index) => {
      const item = itemOfLine(line, ended, names)
      return item === undefined ? [] : [{ item, cursor: typeof line.uuid === "string" ? line.uuid : `line:${String(index)}` }]
    })
  }
  const walked = rowsOf(linePathTo(all, leaf))
  return walked.length > 0 ? walked : rowsOf(all)
}

const select = selectOf(claudeTranscriptRowsOf)


export type ClaudeLaunchFacts = { readonly model?: string }

/** Claude Code's transport, whole. Pure: the same frame and memo always
 *  answer the same events, memo and reply; no clock is read. The launch's
 *  facts seed the first memo, so the first describe already wears them. */
export const claudeCodeTransport = (launch: ClaudeLaunchFacts = {}): ChildTransport => {
  const facts: ClaudeMemo["facts"] = {
    ...(launch.model === undefined ? {} : { launchModel: launch.model }),
  }
  const memo0: ClaudeMemo = Object.keys(facts).length === 0 ? CLAUDE_MEMO0 : Object.freeze({ ...CLAUDE_MEMO0, facts })
  return claudeCodeTransportWith(memo0)
}

const claudeCodeTransportWith = (memo0: ClaudeMemo): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  deliveries: ["steer"] as const,
  promptLimits: { attachments: MAX_ATTACHMENTS_PER_PROMPT, images: MAX_IMAGES_PER_PROMPT },
  probe: [{ kind: "describe" as const }] as const,
  memo0,
  liveHistory: "transcript" as const,
  steersOutliveTurn: true,
  transcript: {
    file: claudeSessionFileOf,
    select,
  },
  encode,
  decode: decodeWith(memo0),
})
