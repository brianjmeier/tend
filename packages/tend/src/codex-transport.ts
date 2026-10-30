
import type { GatedAsk, ProgramCall } from "./program-calls"
import { isAbsolute, join, resolve } from "node:path"
import { skillsFolderOf } from "./skills"

import type {
  AgentModelCatalogRow,
  AgentModelInventory,
  AgentWear,
  ChildTransport,
  ConversationAnswer,
  ConversationAskRequest,
  ConversationChip,
  ConversationEvent,
  ConversationItem,
  ConversationPart,
  ConversationQuestion,
  ConversationQuestionAnswer,
  ConversationRequest,
  LaunchSkills,
  ProgramDescription,
  ProgramSetting,
  UsageLimit,
} from "./index"
import { attachedFileLine, withAttachmentManifest } from "../../protocol/src/conversation-pages"
import { catalogUnavailable, elicitationAsk, elicitationResult, isRecord, limitReachedDetailOf, numberOf, selectOf, speakably, stringOf, tokensOf, toolBody, UNNAMED_LIMIT_WINDOW, usageLimitOf, withoutKey, type ToolPart } from "./transport-helpers"
import { limitWordsOf } from "./limit-words"

const catalogText = (value: unknown, max = 200): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)
export const codexEffectiveChoiceOf = (answer: unknown): AgentWear => {
  const config = isRecord(answer) && isRecord(answer.config) ? answer.config : undefined
  const model = catalogText(config?.model, 4096) ? config.model : undefined
  const effort = catalogText(config?.model_reasoning_effort, 80) ? config.model_reasoning_effort : undefined
  return { ...(model === undefined ? {} : { model }), ...(effort === undefined ? {} : { effort }) }
}
export const codexModelRows = (pages: readonly unknown[]): AgentModelCatalogRow[] => {
  const rows: AgentModelCatalogRow[] = []
  const seen = new Set<string>()
  for (const page of pages) {
    const data = isRecord(page) ? page.data : undefined
    if (!Array.isArray(data)) throw catalogUnavailable("a Codex model/list page carried no list of models")
    for (const raw of data) {
      if (!isRecord(raw) || raw.hidden === true) continue
      if (!catalogText(raw.id, 4096) || !catalogText(raw.displayName)) throw catalogUnavailable(`Codex's model ${rows.length + 1} has no usable id and name`)
      if (seen.has(raw.id)) throw catalogUnavailable(`Codex listed ${raw.id} twice`)
      seen.add(raw.id)
      const input = Array.isArray(raw.inputModalities) ? raw.inputModalities.filter(kind => kind === "text" || kind === "image") : []
      rows.push({ value: raw.id, name: raw.displayName,
        ...(catalogText(raw.upgrade, 4096) || isRecord(raw.upgradeInfo) ? { legacy: true } : {}),
        ...(input.includes("text") ? { input: [...new Set(input)] as ("text" | "image")[] } : {}) })
      if (rows.length > 512) throw catalogUnavailable("Codex listed more than the 512 models a picker holds")
    }
  }
  if (rows.length === 0) throw catalogUnavailable("Codex listed no visible models")
  return rows
}
export const codexModelInventory = (pages: readonly unknown[], config: unknown): AgentModelInventory => {
  const rows = codexModelRows(pages)
  const choice = codexEffectiveChoiceOf(config)
  const selected = choice.model
  const offered = pages.flatMap(page => isRecord(page) && Array.isArray(page.data) ? page.data : [])
  const raw = offered.find(model => isRecord(model) && model.hidden !== true && (model.id === selected || model.model === selected))
  const name = isRecord(raw) && catalogText(raw.displayName) ? raw.displayName : rows.find(row => row.value === selected)?.name
  return { rows, ...(selected === undefined && choice.effort === undefined ? {} : { nativeDefault: {
    scope: "workspace" as const,
    ...(selected === undefined ? {} : { model: { value: selected, ...(name === undefined ? {} : { name }) } }),
    ...(choice.effort === undefined ? {} : { effort: choice.effort }),
  } }) }
}

export const CODEX_HOME = "codex"

const ROLLOUT_ROOTS = ["sessions", "archived_sessions"] as const

export type CodexResume = { readonly threadId: string; readonly rollout?: string }

const THREAD_ID = /^[A-Za-z0-9_-]{8,}$/

const isInsideHome = (rollout: string): boolean =>
  rollout !== "" && !rollout.startsWith("/") && rollout.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..")

export const codexResumeOf = (resume: unknown): CodexResume | undefined => {
  if (!isRecord(resume) || typeof resume.threadId !== "string" || !THREAD_ID.test(resume.threadId)) return undefined
  const rollout = stringOf(resume.rollout)
  return rollout !== undefined && isInsideHome(rollout) ? { threadId: resume.threadId, rollout } : { threadId: resume.threadId }
}

const capturedCwdOf = (variable: string, cwd: string | undefined): string => {
  if (cwd !== undefined) return cwd
  return speakably(`Codex's ${variable} is relative but the launch has no captured working directory; Tend cannot resolve the home its rollout lives under.`)
}

const codexHomeOf = (environment: Readonly<Record<string, string>>, cwd: string | undefined): string => {
  const explicit = environment.CODEX_HOME
  if (explicit !== undefined) {
    if (explicit === "") speakably("Codex's CODEX_HOME is set but empty; Tend cannot find the home its rollout lives under.")
    return isAbsolute(explicit) ? explicit : resolve(capturedCwdOf("CODEX_HOME", cwd), explicit)
  }
  const home = environment.HOME
  if (home === undefined || home === "") speakably("Codex's home is not set: the launch environment carries neither CODEX_HOME nor HOME.")
  return isAbsolute(home) ? join(home, ".codex") : join(resolve(capturedCwdOf("HOME", cwd), home), ".codex")
}

export const codexTranscriptRootsOf = (environment: Readonly<Record<string, string>>, cwd?: string): readonly string[] => {
  const home = codexHomeOf(environment, cwd)
  return ROLLOUT_ROOTS.map(segment => join(home, segment))
}

/** The transcript Codex keeps for a conversation: the rollout its thread
 *  named, relative to the program's own home. With captured roots, the
 *  rollout is opened under the subtree it names and nowhere else — a
 *  rollout those roots do not carry reads as missing under the directory
 *  Tend owns, never a guessed path. Without roots (a record from before
 *  the common transcript roots), the private home inside the state
 *  directory is still where the file is. Pure. */
export const codexRolloutFileOf = (stateDir: string, resume?: unknown, roots?: readonly string[]): string => {
  const named = codexResumeOf(resume)
  if (named === undefined || named.rollout === undefined) return `${stateDir}/${CODEX_HOME}/rollout.jsonl`
  const { rollout } = named
  if (roots === undefined || roots.length === 0) return `${stateDir}/${CODEX_HOME}/${rollout}`
  const head = rollout.split("/")[0]!
  const index = (ROLLOUT_ROOTS as readonly string[]).indexOf(head)
  const root = index === -1 ? undefined : roots[index]
  return root === undefined ? `${stateDir}/${CODEX_HOME}/rollout.jsonl` : join(root, rollout.slice(head.length + 1))
}


const MAX_ATTACHMENTS_PER_PROMPT = 8

/** The approval policies Codex names, Tend's labels for the program's own
 *  policy values. Every one is offered and relayed exactly; the provider
 *  owns what its policies allow, and Tend neither grants nor limits the
 *  program's shell or file access. */
export const APPROVAL_POLICIES: readonly { readonly value: string; readonly label: string; readonly description: string }[] = Object.freeze([
  { value: "on-request", label: "Ask when needed", description: "Codex asks before a command or a change its sandbox would not allow." },
  { value: "untrusted", label: "Ask for every command", description: "Every command that is not a known-safe read is a request on the card." },
  { value: "never", label: "Never ask", description: "Codex does not raise approval requests." },
])

/** The reasoning efforts the program takes, its own spelling. */
export const REASONING_EFFORTS: readonly string[] = Object.freeze(["minimal", "low", "medium", "high", "xhigh"])

const RESERVED = Object.freeze({ model: "model", effort: "effort", serviceTier: "serviceTier", permissionMode: "permissionMode", compact: "compact", fork: "fork", continue: "continue" })

type Step = "initialize" | "skills" | "config" | "thread" | "describe" | "history" | "prompt" | "steer" | "abort" | "continue" | "compact" | "respond" | "configure"
const STEPS: readonly Step[] = ["initialize", "skills", "config", "thread", "describe", "history", "prompt", "steer", "abort", "continue", "compact", "respond", "configure"]

type RequestCorrelation =
  | { readonly kind: "setting"; readonly id: string; readonly value: string }
  | { readonly kind: "stopped-turn"; readonly turnId: string }

const idOf = (commandId: string, step: Step, correlation?: RequestCorrelation): string => {
  const base = `${commandId}#${step}`
  if (correlation === undefined) return base
  return correlation.kind === "stopped-turn"
    ? `${base}#turn=${encodeURIComponent(correlation.turnId)}`
    : `${base}#${correlation.id}=${encodeURIComponent(correlation.value)}`
}

const parseId = (id: unknown): { commandId: string; step: Step; correlation?: RequestCorrelation } | undefined => {
  if (typeof id !== "string") return undefined
  const [commandId, step, rest] = id.split("#", 3) as [string, string | undefined, string | undefined]
  if (commandId === "" || step === undefined || !STEPS.includes(step as Step)) return undefined
  if (rest === undefined) return { commandId, step: step as Step }
  const equals = rest.indexOf("=")
  if (equals <= 0) return undefined
  const key = rest.slice(0, equals)
  const value = decodeURIComponent(rest.slice(equals + 1))
  const correlation: RequestCorrelation = key === "turn" && (step === "abort" || step === "continue")
    ? { kind: "stopped-turn", turnId: value }
    : { kind: "setting", id: key, value }
  return { commandId, step: step as Step, correlation }
}

const call = (id: string, method: string, params?: Record<string, unknown>): Record<string, unknown> =>
  ({ id, method, ...(params === undefined ? {} : { params }) })

const notify = (method: string, params?: Record<string, unknown>): Record<string, unknown> =>
  ({ method, ...(params === undefined ? {} : { params }) })

export type CodexTransportOptions = {
  readonly guidance?: string
  readonly model?: string
  readonly effort?: string
  readonly approvalPolicy?: string
  readonly sandbox?: string
}

const proof = (memo: CodexMemo, commandId: string, step: Step, setting?: { readonly id: string; readonly value: string }): Record<string, unknown> =>
  call(idOf(commandId, step, setting === undefined ? undefined : { kind: "setting", ...setting }), "thread/read", { threadId: needThread(memo), includeTurns: false })

const needThread = (memo: CodexMemo): string =>
  memo.threadId ?? speakably("Codex has no thread yet: the describe probe starts one before anything else is asked.")

const inputOf = (request: Extract<ConversationRequest, { kind: "prompt" }>): Record<string, unknown>[] => {
  const attachments = request.attachments ?? []
  if (attachments.length > MAX_ATTACHMENTS_PER_PROMPT) {
    speakably(`A prompt can carry at most ${String(MAX_ATTACHMENTS_PER_PROMPT)} attachments.`)
  }
  const images: Record<string, unknown>[] = []
  const manifest: string[] = []
  for (const attachment of attachments) {
    if (attachment.mimeType.startsWith("image/")) {
      images.push({ type: "localImage", path: attachment.path })
      continue
    }
    manifest.push(attachedFileLine(attachment))
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const text = withAttachmentManifest(words, manifest)
  return [...(text === "" ? [] : [{ type: "text", text, textElements: [] }]), ...images]
}

type CodexQuestion = {
  readonly id: string
  readonly kind: ConversationQuestion["kind"]
  readonly options?: readonly { readonly value: string; readonly label: string }[]
  readonly allowFreeform: boolean
}

const rememberedQuestion = (value: unknown): CodexQuestion | undefined => {
  if (!isRecord(value) || typeof value.id !== "string" || value.id === "") return undefined
  if (value.kind !== "select" && value.kind !== "text" && value.kind !== "secret") return undefined
  const rawOptions = value.options === undefined ? [] : value.options
  if (!Array.isArray(rawOptions)) return undefined
  const options = rawOptions.flatMap((option: unknown) =>
    isRecord(option) && typeof option.value === "string" && option.value !== "" && typeof option.label === "string" && option.label !== ""
      ? [{ value: option.value, label: option.label }]
      : [])
  if (options.length !== rawOptions.length) return undefined
  return { id: value.id, kind: value.kind, ...(options.length === 0 ? {} : { options }), allowFreeform: value.allowFreeform === true }
}

const rememberedQuestions = (value: unknown): CodexQuestion[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const questions = value.flatMap(entry => {
    const question = rememberedQuestion(entry)
    return question === undefined ? [] : [question]
  })
  return questions.length === value.length ? questions : undefined
}

type AskDetail = {
  readonly id: unknown
  readonly method: string
  readonly questions?: readonly CodexQuestion[]
  readonly decisions?: readonly string[]
  readonly unrenderable?: string
}

const askDetailOf = (detail: unknown): AskDetail => {
  if (!isRecord(detail) || (typeof detail.id !== "string" && typeof detail.id !== "number") || typeof detail.method !== "string") {
    return speakably("Codex's answer needs the ask's own request; it was not remembered.")
  }
  const questions = rememberedQuestions(detail.questions)
  const decisions = Array.isArray(detail.decisions) ? detail.decisions.filter((decision): decision is string => typeof decision === "string") : undefined
  return {
    id: detail.id,
    method: detail.method,
    ...(questions === undefined ? {} : { questions }),
    ...(decisions === undefined ? {} : { decisions }),
    ...(typeof detail.unrenderable === "string" ? { unrenderable: detail.unrenderable } : {}),
  }
}

const reply = (id: unknown, result: Record<string, unknown>): Record<string, unknown> => ({ id, result })

const PERMISSIONS_METHOD = "item/permissions/requestApproval"
const ELICITATION_METHOD = "mcpServer/elicitation/request"

const PERMISSION_GRANTS: NonNullable<ConversationAskRequest["options"]> = Object.freeze([
  { value: "turn", label: "Allow for this turn" },
  { value: "session", label: "Allow for this session", description: "Codex keeps these permissions for the rest of the session." },
  { value: "deny", label: "Deny" },
])

const grantedProfileOf = (requested: unknown): Record<string, unknown> => {
  const profile = isRecord(requested) ? requested : {}
  return {
    ...(isRecord(profile.network) ? { network: profile.network } : {}),
    ...(isRecord(profile.fileSystem) ? { fileSystem: profile.fileSystem } : {}),
  }
}

const grantOf = (answer: ConversationAnswer, detail: unknown): Record<string, unknown> => {
  if (answer.kind === "cancelled" || answer.kind === "text") return { permissions: {}, scope: "turn" }
  if (answer.kind !== "choice") return speakably("Codex's permissions request takes one verdict.")
  switch (answer.value) {
    case "turn":
    case "session":
      return { permissions: grantedProfileOf(isRecord(detail) ? detail.permissions : undefined), scope: answer.value }
    case "deny":
      return { permissions: {}, scope: "turn" }
    default:
      return speakably(`Codex's permissions request takes "turn", "session" or "deny", not "${answer.value}".`)
  }
}

const entryLineOf = (entry: unknown): string | undefined => {
  if (!isRecord(entry) || !isRecord(entry.path)) return undefined
  const access = stringOf(entry.access) ?? "access"
  const path = entry.path
  const where = path.type === "path" ? stringOf(path.path)
    : path.type === "glob_pattern" ? stringOf(path.pattern)
    : path.type === "special" && isRecord(path.value) ? `(${stringOf(path.value.kind) ?? "special"}${typeof path.value.subpath === "string" ? ` ${path.value.subpath}` : ""})`
    : undefined
  return where === undefined ? undefined : `${access} ${where}`
}

const permissionLinesOf = (requested: unknown): string[] => {
  const profile = isRecord(requested) ? requested : {}
  const lines: string[] = []
  const network = isRecord(profile.network) ? profile.network.enabled : undefined
  if (network === true) lines.push("Network access")
  if (network === false) lines.push("No network access")
  const files = isRecord(profile.fileSystem) ? profile.fileSystem : {}
  const paths = (value: unknown): string[] => (Array.isArray(value) ? value.filter((path): path is string => typeof path === "string") : [])
  for (const path of paths(files.read)) lines.push(`read ${path}`)
  for (const path of paths(files.write)) lines.push(`write ${path}`)
  for (const entry of Array.isArray(files.entries) ? files.entries : []) {
    const line = entryLineOf(entry)
    if (line !== undefined) lines.push(line)
  }
  return lines
}

const nativeQuestionAnswer = (question: CodexQuestion, answer: ConversationQuestionAnswer): string => {
  if (question.kind !== "select") {
    if (answer.kind !== "text") speakably(`Codex's question "${question.id}" takes words.`)
    return answer.text
  }
  if (answer.kind === "choices") speakably(`Codex's question "${question.id}" takes one answer.`)
  if (answer.kind === "choice") {
    const options = question.options ?? []
    if (!options.some(option => option.value === answer.value)) speakably(`Codex's question "${question.id}" takes one of its options.`)
    return answer.value
  }
  if (question.allowFreeform !== true) speakably(`Codex's question "${question.id}" takes one of its options.`)
  return answer.text
}

const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>): Record<string, unknown> => {
  const detail = askDetailOf(request.detail)
  const answer = request.answer
  if (detail.method === PERMISSIONS_METHOD) return reply(detail.id, grantOf(answer, request.detail))
  if (detail.method === ELICITATION_METHOD) {
    const result = elicitationResult(answer, request.detail)
    return reply(detail.id, { action: result.action, content: result.content ?? null, _meta: null })
  }
  if (detail.unrenderable !== undefined) {
    if (answer.kind === "cancelled" || (answer.kind === "choice" && answer.value === "decline")) {
      return refusal(detail.id, `The person declined questions Tend could not show them (${detail.unrenderable}).`)
    }
    return speakably("Tend cannot show these questions; decline them.")
  }
  if (detail.questions !== undefined) {
    const questions = detail.questions
    if (questions.length === 1) {
      if (answer.kind === "answers") speakably("Codex's single question takes one answer.")
      const only = questions[0]!
      const values = answer.kind === "cancelled" ? [] : [nativeQuestionAnswer(only, answer)]
      return reply(detail.id, { answers: { [only.id]: { answers: values } } })
    }
    if (answer.kind === "cancelled") {
      return reply(detail.id, { answers: Object.fromEntries(questions.map(question => [question.id, { answers: [] }])) })
    }
    if (answer.kind !== "answers") speakably("Codex's questions ask takes one answer for each of its questions.")
    const byId = new Map(questions.map(question => [question.id, question]))
    const seen = new Set<string>()
    const answers = new Map<string, { answers: string[] }>()
    for (const entry of answer.answers) {
      const question = byId.get(entry.questionId)
      if (question === undefined) speakably(`Codex's ask has no question "${entry.questionId}".`)
      if (seen.has(entry.questionId)) speakably(`Codex's ask was answered twice for "${entry.questionId}".`)
      seen.add(entry.questionId)
      answers.set(question.id, { answers: [nativeQuestionAnswer(question, entry.answer)] })
    }
    if (seen.size !== questions.length) speakably("Codex's ask needs an answer for every one of its questions.")
    return reply(detail.id, { answers: Object.fromEntries(answers) })
  }
  if (answer.kind === "cancelled" || answer.kind === "text") return reply(detail.id, { decision: "decline" })
  if (answer.kind !== "choice") speakably("Codex's approval takes one of its decisions.")
  const decisions = detail.decisions ?? DEFAULT_DECISIONS
  if (!decisions.includes(answer.value)) {
    return speakably(`Codex's approval takes ${decisions.map(decision => `"${decision}"`).join(", ")}, not "${answer.value}".`)
  }
  return reply(detail.id, { decision: answer.value })
}

const modelOf = (memo: CodexMemo, value: unknown): string => {
  const named = isRecord(value) ? stringOf(value.modelId) : stringOf(value)
  if (named === undefined || named === "") return speakably('Codex\'s "model" setting takes a model id.')
  const slash = named.indexOf("/")
  const id = slash > 0 && slash < named.length - 1 ? named.slice(slash + 1) : named
  const models = memo.facts.models ?? []
  if (models.length > 0 && !models.some(model => model.value === id || model.model === id)) {
    return speakably(`Codex lists no model "${id}".`)
  }
  return id
}

const configuredOf = (memo: CodexMemo): CodexConfigured => memo.configured ?? {}

const effectiveModelOf = (memo: CodexMemo): string | undefined => configuredOf(memo).model ?? memo.facts.model

const turnFactsOf = (memo: CodexMemo, options: CodexTransportOptions): Record<string, unknown> => {
  const { model, effort, serviceTier, approvalPolicy } = configuredOf(memo)
  const wantedModel = model ?? options.model
  const wantedEffort = effort ?? options.effort
  const wantedPolicy = approvalPolicy ?? options.approvalPolicy
  return {
    ...(wantedModel === undefined ? {} : { model: wantedModel }),
    ...(wantedEffort === undefined ? {} : { effort: wantedEffort }),
    ...(serviceTier === undefined ? {} : { serviceTier }),
    ...(wantedPolicy === undefined ? {} : { approvalPolicy: wantedPolicy }),
  }
}

export const codexDeveloperInstructionsOf = (configured: string | undefined, guidance: string): string =>
  configured === undefined || configured.trim() === "" ? guidance : `${configured}\n\n${guidance}`

const threadFactsOf = (options: CodexTransportOptions): Record<string, unknown> => ({
  ...(options.model === undefined ? {} : { model: options.model }),
  ...(options.approvalPolicy === undefined ? {} : { approvalPolicy: options.approvalPolicy }),
  ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
})

const RESUME_SETTING = "resume"

const threadCall = (commandId: string, threadId: string | undefined, facts: Record<string, unknown>): Record<string, unknown> =>
  threadId === undefined
    ? call(idOf(commandId, "thread"), "thread/start", facts)
    : call(idOf(commandId, "thread", { kind: "setting", id: RESUME_SETTING, value: threadId }), "thread/resume", { threadId, ...facts })

const describeStartup = (commandId: string, threadId: string | undefined, options: CodexTransportOptions): Record<string, unknown>[] => [
  ...(options.guidance === undefined
    ? [threadCall(commandId, threadId, threadFactsOf(options))]
    : [call(idOf(commandId, "config", threadId === undefined ? undefined : { kind: "setting", id: RESUME_SETTING, value: threadId }), "config/read", { cwd: "." })]),
  call(idOf(commandId, "describe"), "model/list", {}),
]

const NOT_UNDERSTOOD = Object.freeze([-32700, -32601, -32602])

const encodeWith = (options: CodexTransportOptions): ChildTransport["encode"] => {
  const describe = (memo: CodexMemo, commandId: string, resume: unknown, skills: LaunchSkills | undefined): readonly unknown[] => {
    const named = codexResumeOf(resume)
    const frames: Record<string, unknown>[] = [
      ...(memo.initialized ? [] : [
        call(idOf(commandId, "initialize"), "initialize", { clientInfo: { name: "tend", title: "Tend", version: "0" }, capabilities: {} }),
        notify("initialized"),
      ]),
    ]
    if (memo.threadId !== undefined) frames.push(call(idOf(commandId, "describe"), "model/list", {}))
    else if (skills !== undefined) frames.push(call(idOf(commandId, "skills", named === undefined ? undefined : { kind: "setting", id: RESUME_SETTING, value: named.threadId }), "skills/extraRoots/set", { extraRoots: [skillsFolderOf(skills)] }))
    else frames.push(...describeStartup(commandId, named?.threadId, options))
    return frames
  }
  const encode: ChildTransport["encode"] = (request, { commandId, memo: previous, resume, skills }) => {
    const memo = memoOf(previous)
    switch (request.kind) {
      case "prompt": {
        const threadId = needThread(memo)
        if (request.delivery === "steer") {
          if (memo.turnId === undefined) speakably("Codex has no running turn to steer.")
          return [call(idOf(commandId, "steer"), "turn/steer", { threadId, input: inputOf(request), expectedTurnId: memo.turnId })]
        }
        return [call(idOf(commandId, "prompt"), "turn/start", { threadId, input: inputOf(request), ...turnFactsOf(memo, options) })]
      }
      case "abort":
        return memo.turnId === undefined ? [] : [call(idOf(commandId, "abort", { kind: "stopped-turn", turnId: memo.turnId }), "turn/interrupt", { threadId: needThread(memo), turnId: memo.turnId })]
      case "withdraw":
        return speakably("Codex keeps no queue of its own to take back.")
      case "respond":
        return [encodeAnswer(request), proof(memo, commandId, "respond")]
      case "configure":
        switch (request.setting) {
          case RESERVED.continue:
            if (memo.canContinue !== true || memo.status !== "idle" || memo.busy !== undefined || memo.interruptedTurnId === undefined) {
              speakably("Codex has no manually interrupted turn to continue.")
            }
            if (request.value !== null) speakably("Continue takes no value.")
            /* An empty turn starts the agent again from its existing history;
               no user message is invented or replayed. */
            return [call(idOf(commandId, "continue", { kind: "stopped-turn", turnId: memo.interruptedTurnId! }), "turn/start", { threadId: needThread(memo), input: [], ...turnFactsOf(memo, options) })]
          case RESERVED.model:
            return [proof(memo, commandId, "configure", { id: RESERVED.model, value: modelOf(memo, request.value) })]
          case RESERVED.effort: {
            const effort = stringOf(request.value)
            const offered = effortsOf(memo) ?? memo.facts.efforts ?? REASONING_EFFORTS
            if (effort === undefined || !offered.includes(effort)) {
              speakably(`Codex's "effort" setting takes ${offered.map(level => `"${level}"`).join(", ")}.`)
            }
            return [proof(memo, commandId, "configure", { id: RESERVED.effort, value: effort! })]
          }
          case RESERVED.permissionMode: {
            const policy = stringOf(request.value)
            if (policy === undefined || policy === "") speakably('Codex\'s "permissionMode" setting takes a non-empty approval policy.')
            return [proof(memo, commandId, "configure", { id: RESERVED.permissionMode, value: policy! })]
          }
          case RESERVED.serviceTier: {
            const named = request.value === undefined || request.value === null ? "" : stringOf(request.value)
            if (named === undefined) speakably('Codex\'s "serviceTier" setting takes a string, or blank to reset it.')
            return [proof(memo, commandId, "configure", { id: RESERVED.serviceTier, value: named! })]
          }
          case RESERVED.compact:
            return [call(idOf(commandId, "compact"), "thread/compact/start", { threadId: needThread(memo) })]
          case RESERVED.fork:
            return speakably("Codex has no fork in Tend yet: a branch is a new conversation.")
          default:
            return speakably(`Codex has no setting "${request.setting}".`)
        }
      case "describe":
        return describe(memo, commandId, resume, skills)
      case "history":
        return [call(idOf(commandId, "history"), "thread/read", { threadId: needThread(memo), includeTurns: memo.hasTurns })]
      case "probe":
        return request.probe.kind === "describe"
          ? describe(memo, commandId, resume, skills)
          : speakably("Codex's history read needs a thread, which the describe probe starts; probe describe first.")
    }
  }
  return encode
}


type PartKind = "text" | "thinking" | "tool"

export type CodexConfigured = {
  readonly model?: string
  readonly effort?: string
  readonly serviceTier?: string | null
  readonly approvalPolicy?: string
}

export type CodexMemo = {
  readonly initialized: boolean
  readonly threadId?: string
  readonly turnId?: string
  /** The thread holds a turn: a thread answer carried one, or one started.
   *  A build that writes its rollout lazily (0.157) refuses to list the
   *  turns of a thread that holds none, so its history is read without. */
  readonly hasTurns: boolean
  readonly abortTurnId?: string
  readonly interruptedTurnId?: string
  readonly canContinue?: true
  readonly status: "idle" | "running"
  readonly busy?: string
  readonly compacting: boolean
  readonly parts: Readonly<Record<string, { readonly part: number; readonly kind: PartKind }>>
  readonly nextPart: number
  readonly changes: Readonly<Record<string, readonly ChangeName[]>>
  readonly describeWaiting?: string
  readonly refusals: readonly { readonly turnId?: string; readonly text: string }[]
  readonly configured: CodexConfigured
  readonly facts: {
    readonly codexHome?: string
    readonly version?: string
    readonly cwd?: string
    readonly rollout?: string
    readonly model?: string
    readonly effort?: string
    readonly efforts?: readonly string[]
    readonly approvalPolicy?: string
    readonly sandbox?: string
    readonly serviceTier?: string
    readonly models?: readonly { readonly value: string; readonly model: string; readonly label: string; readonly description?: string; readonly efforts?: readonly string[]; readonly defaultEffort?: string; readonly legacy?: boolean }[]
    readonly contextTokens?: number
    readonly contextWindow?: number
    readonly limit?: UsageLimit
  }
}

export const CODEX_MEMO0: CodexMemo = Object.freeze({
  initialized: false,
  hasTurns: false,
  status: "idle",
  compacting: false,
  parts: {},
  nextPart: 0,
  changes: {},
  refusals: [],
  configured: {},
  facts: {},
})

const MAX_REFUSALS = 32

const memoOf = (memo: unknown): CodexMemo => (isRecord(memo) && isRecord(memo.facts) && isRecord(memo.parts) ? (memo as CodexMemo) : CODEX_MEMO0)

type Fold = { events: ConversationEvent[]; memo: CodexMemo; reply?: readonly unknown[] }
const nothing = (memo: CodexMemo): Fold => ({ events: [], memo })

const statusEvent = (memo: CodexMemo): ConversationEvent =>
  ({ kind: "status", status: memo.status, ...(memo.busy === undefined ? {} : { busy: memo.busy }) })

const chipsOf = (memo: CodexMemo): Extract<ConversationEvent, { kind: "chips" }> => {
  const { facts } = memo
  const chips: ConversationChip[] = []
  if (facts.contextTokens !== undefined) {
    const window = facts.contextWindow
    const percent = window === undefined || window <= 0 ? undefined : Math.max(0, Math.min(100, Math.round((facts.contextTokens / window) * 100)))
    chips.push({ id: "context", label: "context", value: `${tokensOf(facts.contextTokens)}${window === undefined ? "" : ` / ${tokensOf(window)}`}${percent === undefined ? "" : ` (${String(percent)}%)`}` })
  }
  if (facts.sandbox !== undefined) chips.push({ label: "sandbox", value: facts.sandbox })
  return { kind: "chips", chips }
}

const descriptionOf = (memo: CodexMemo): Partial<ProgramDescription> => {
  const { facts } = memo
  const configured = configuredOf(memo)
  const settings: ProgramSetting[] = []
  const models = facts.models ?? []
  const wantedModel = configured.model ?? facts.model
  const modelValue = wantedModel === undefined ? undefined : (models.find(model => model.value === wantedModel || model.model === wantedModel)?.value ?? wantedModel)
  if (modelValue !== undefined || models.length > 0) {
    const options = models.map(model => ({ value: model.value, label: model.label, ...(model.description === undefined ? {} : { description: model.description }) }))
    const current = modelValue !== undefined && !options.some(option => option.value === modelValue) ? [{ value: modelValue, label: modelValue }] : []
    settings.push({ id: RESERVED.model, label: "Model (next turn)", kind: "choice", ...(modelValue === undefined ? {} : { value: modelValue }), worn: true, options: [...current, ...options] })
  }
  const efforts = effortsOf(memo) ?? facts.efforts ?? REASONING_EFFORTS
  const wantedEffort = configured.effort ?? facts.effort
  settings.push({ id: RESERVED.effort, label: "Reasoning (next turn)", kind: "choice", ...(wantedEffort === undefined ? {} : { value: wantedEffort }), worn: true, options: efforts.map(level => ({ value: level, label: level })) })
  const wantedTier = configured.serviceTier === undefined ? facts.serviceTier : configured.serviceTier ?? undefined
  settings.push({ id: RESERVED.serviceTier, label: "Service tier (next turn)", kind: "text", ...(wantedTier === undefined ? {} : { value: wantedTier }), worn: true })
  const policy = configured.approvalPolicy ?? facts.approvalPolicy
  const policies = APPROVAL_POLICIES.map(({ value, label, description }) => ({ value, label, description }))
  const leading = policy !== undefined && !policies.some(option => option.value === policy) ? [{ value: policy, label: policy }] : []
  settings.push({ id: RESERVED.permissionMode, label: "Approvals (next turn)", kind: "choice", ...(policy === undefined ? {} : { value: policy }), worn: true, options: [...leading, ...policies] })
  settings.push({ id: RESERVED.compact, label: "Compact the context", kind: "action" })
  if (memo.canContinue === true) settings.push({ id: RESERVED.continue, label: "Continue", kind: "action" })
  return {
    label: "Codex",
    settings,
    commands: [],
    chips: chipsOf(memo).chips,
    detail: {
      ...(facts.version === undefined ? {} : { version: facts.version }),
      ...(facts.sandbox === undefined ? {} : { sandbox: facts.sandbox }),
      ...(facts.models === undefined ? {} : { models: facts.models }),
    },
  }
}

const modelsOf = (value: unknown): CodexMemo["facts"]["models"] | undefined => {
  if (!Array.isArray(value)) return undefined
  return value.flatMap((model: unknown) => {
    if (!isRecord(model) || typeof model.id !== "string" || model.id === "" || model.hidden === true) return []
    const upgradeInfo = isRecord(model.upgradeInfo) ? model.upgradeInfo : undefined
    const legacy = typeof model.upgrade === "string" && model.upgrade !== "" ||
      upgradeInfo !== undefined && typeof upgradeInfo.retirementAt === "number" && Number.isFinite(upgradeInfo.retirementAt)
    const efforts = Array.isArray(model.supportedReasoningEfforts)
      ? model.supportedReasoningEfforts.flatMap((option: unknown) => (isRecord(option) && typeof option.reasoningEffort === "string" ? [option.reasoningEffort] : []))
      : []
    return [{
      value: model.id,
      model: stringOf(model.model) ?? model.id,
      label: stringOf(model.displayName) ?? model.id,
      ...(legacy ? { legacy: true } : {}),
      ...(typeof model.description === "string" && model.description !== "" ? { description: model.description } : {}),
      ...(efforts.length === 0 ? {} : { efforts }),
      ...(typeof model.defaultReasoningEffort === "string" ? { defaultEffort: model.defaultReasoningEffort } : {}),
    }]
  })
}

type ChangeName = { readonly kind?: string; readonly path?: string }

const changeNamesOf = (changes: readonly unknown[]): ChangeName[] =>
  changes.filter(isRecord).map(change => ({
    ...(typeof change.kind === "string" ? { kind: change.kind } : {}),
    ...(typeof change.path === "string" ? { path: change.path } : {}),
  }))

const changeLineOf = (change: ChangeName): string => `${change.kind ?? "update"} ${change.path ?? "?"}`

const stateOf = (status: unknown): ToolPart["state"] =>
  status === "completed" ? "done" : status === "failed" || status === "declined" ? "failed" : "running"

const userPartsOf = (content: unknown): ConversationPart[] =>
  (Array.isArray(content) ? content.filter(isRecord) : []).flatMap((input): ConversationPart[] => {
    if (input.type === "text" && typeof input.text === "string" && input.text !== "") return [{ kind: "text", text: input.text }]
    if (input.type === "image" || input.type === "localImage") return [{ kind: "image" }]
    return []
  })

const toolOf = (item: Record<string, unknown>): ToolPart | undefined => {
  const id = stringOf(item.id)
  if (id === undefined) return undefined
  switch (item.type) {
    case "commandExecution": {
      const exit = numberOf(item.exitCode)
      const state = item.status === "completed" && exit !== undefined && exit !== 0 ? "failed" : stateOf(item.status)
      return toolBody(id, "shell", { command: item.command, ...(typeof item.cwd === "string" ? { cwd: item.cwd } : {}) }, state, { output: stringOf(item.aggregatedOutput) ?? "", detail: item })
    }
    case "fileChange": {
      const changes = Array.isArray(item.changes) ? item.changes.filter(isRecord) : []
      return toolBody(id, "apply_patch", { paths: changes.map(change => stringOf(change.path) ?? "?") }, stateOf(item.status),
        { output: changes.map(change => `${changeLineOf(change)}\n${stringOf(change.diff) ?? ""}`).join("\n"), detail: item })
    }
    case "mcpToolCall": {
      const error = isRecord(item.error) ? stringOf(item.error.message) : undefined
      return toolBody(id, `${stringOf(item.server) ?? "mcp"}/${stringOf(item.tool) ?? "tool"}`, item.arguments, stateOf(item.status),
        { output: error ?? (item.result === undefined || item.result === null ? "" : JSON.stringify(item.result)), detail: item })
    }
    case "dynamicToolCall":
      return toolBody(id, stringOf(item.tool) ?? "tool", item.arguments, item.success === false ? "failed" : stateOf(item.status), { detail: item })
    case "webSearch":
      return toolBody(id, "web_search", { query: item.query }, "done", { detail: item })
    case "imageView":
      return toolBody(id, "view_image", { path: item.path }, "done", { detail: item })
    default:
      return undefined
  }
}

const rowsOfItem = (item: Record<string, unknown>, turnId: string | undefined): { item: ConversationItem; cursor: string }[] => {
  const id = stringOf(item.id)
  if (id === undefined) return []
  const cursor = id
  const detail = turnId === undefined ? item : { turnId, ...item }
  switch (item.type) {
    case "userMessage": {
      const parts = userPartsOf(item.content)
      return parts.length === 0 ? [] : [{ item: { role: "user", parts, detail }, cursor }]
    }
    case "agentMessage":
    case "plan": {
      const text = stringOf(item.text) ?? ""
      return text === "" ? [] : [{ item: { role: "agent", parts: [{ kind: "text", text }], detail }, cursor }]
    }
    case "reasoning": {
      const summary = Array.isArray(item.summary) ? item.summary.filter((line): line is string => typeof line === "string") : []
      const content = Array.isArray(item.content) ? item.content.filter((line): line is string => typeof line === "string") : []
      const text = (summary.length > 0 ? summary : content).join("\n\n")
      return text === "" ? [] : [{ item: { role: "agent", parts: [{ kind: "thinking", text }], detail }, cursor }]
    }
    case "contextCompaction":
      return [{ item: { role: "note", parts: [{ kind: "note", text: "Codex compacted its context.", note: "compaction" }], detail }, cursor }]
    default: {
      const tool = toolOf(item)
      if (tool === undefined) return []
      const call: ConversationItem = { role: "agent", parts: [toolBody(tool.callId, tool.name, tool.input, tool.state)], detail }
      const result: ConversationItem = { role: "tool", parts: [toolBody(tool.callId, tool.name, undefined, tool.state, { output: tool.output, detail: item })], detail }
      return [{ item: call, cursor: `${cursor}/call` }, ...(tool.state === "running" ? [] : [{ item: result, cursor }])]
    }
  }
}

const requestIdOf = (id: unknown): string | undefined =>
  typeof id === "string" ? id : typeof id === "number" && Number.isFinite(id) ? String(id) : undefined

const DEFAULT_DECISIONS: readonly string[] = ["accept", "acceptForSession", "decline"]
const DECISION_LABELS: Readonly<Record<string, { label: string; description?: string }>> = {
  accept: { label: "Allow" },
  acceptForSession: { label: "Allow for this session", description: "Codex stops asking about this for the rest of the session." },
  decline: { label: "Deny" },
}

const decisionOptions = (available: unknown): { options: ConversationAskRequest["options"]; decisions: string[] } => {
  const named = Array.isArray(available)
    ? available.flatMap((decision: unknown) => (typeof decision === "string" ? [decision] : []))
    : [...DEFAULT_DECISIONS]
  const decisions = named.filter(decision => decision !== "cancel")
  const offered = decisions.length === 0 ? [...DEFAULT_DECISIONS] : decisions
  return { decisions: offered, options: offered.map(decision => ({ value: decision, label: DECISION_LABELS[decision]?.label ?? decision, ...(DECISION_LABELS[decision]?.description === undefined ? {} : { description: DECISION_LABELS[decision]!.description! }) })) }
}

const QUESTIONS_MAX = 32

const questionKindOf = (secret: unknown, optionCount: number): ConversationQuestion["kind"] => {
  if (secret === true) return "secret"
  if (optionCount > 0) return "select"
  return "text"
}

type ParsedCodexQuestions = {
  readonly questions: readonly ConversationQuestion[]
  readonly remembered: readonly CodexQuestion[]
}

const codexQuestionsOf = (raw: unknown): ParsedCodexQuestions | { readonly refusal: string } => {
  if (!Array.isArray(raw) || raw.length === 0) return { refusal: "requestUserInput carried no questions Tend can ask." }
  if (raw.length > QUESTIONS_MAX) return { refusal: `requestUserInput asked ${String(raw.length)} questions; Tend asks at most ${String(QUESTIONS_MAX)}.` }
  const questions: ConversationQuestion[] = []
  const remembered: CodexQuestion[] = []
  const seen = new Set<string>()
  for (const entry of raw) {
    if (!isRecord(entry)) return { refusal: "requestUserInput carried a malformed question." }
    const id = stringOf(entry.id)
    if (id === undefined || id === "") return { refusal: "requestUserInput carried a question without an id." }
    if (seen.has(id)) return { refusal: `requestUserInput asked the question "${id}" twice; Tend cannot tell those answers apart.` }
    seen.add(id)
    const message = stringOf(entry.question)
    if (message === undefined || message === "") return { refusal: `requestUserInput's question "${id}" carried no words.` }
    if (entry.isSecret !== undefined && typeof entry.isSecret !== "boolean") return { refusal: `requestUserInput's question "${id}" carried a secret marker Tend cannot read.` }
    if (entry.isOther !== undefined && typeof entry.isOther !== "boolean") return { refusal: `requestUserInput's question "${id}" carried a freeform marker Tend cannot read.` }
    const rawOptions = entry.options === undefined || entry.options === null ? [] : entry.options
    if (!Array.isArray(rawOptions)) return { refusal: `requestUserInput's question "${id}" carried options Tend cannot read.` }
    const options: { value: string; label: string; description?: string }[] = []
    for (const option of rawOptions) {
      if (!isRecord(option)) return { refusal: `requestUserInput's question "${id}" carried an option Tend cannot read.` }
      const label = stringOf(option.label)
      if (label === undefined || label === "") return { refusal: `requestUserInput's question "${id}" carried an option without a label.` }
      options.push({ value: label, label, ...(typeof option.description === "string" && option.description !== "" ? { description: option.description } : {}) })
    }
    const kind = questionKindOf(entry.isSecret, options.length)
    const title = stringOf(entry.header)
    const takesFreeform = kind === "select" && entry.isOther === true
    questions.push({
      id,
      kind,
      ...(title === undefined ? {} : { title }),
      message,
      ...(options.length === 0 ? {} : { options }),
      ...(takesFreeform ? { allowFreeform: true } : {}),
    })
    remembered.push({ id, kind, ...(options.length === 0 ? {} : { options: options.map(({ value, label }) => ({ value, label })) }), allowFreeform: takesFreeform })
  }
  return { questions, remembered }
}

type AskAnswer = { readonly ask: ConversationAskRequest; readonly gated?: GatedAsk }

const gatedOf = (decisions: readonly string[], calls: readonly ProgramCall[]): { gated?: GatedAsk } =>
  calls.length > 0 && decisions.includes("accept") && decisions.includes("decline") ? { gated: { calls, allow: "accept", refuse: "decline" } } : {}

const askOfServerRequest = (memo: CodexMemo, id: unknown, requestId: string, method: string, params: Record<string, unknown>): AskAnswer | undefined => {
  const reason = stringOf(params.reason)
  switch (method) {
    case "item/commandExecution/requestApproval": {
      const { options, decisions } = decisionOptions(params.availableDecisions)
      const command = stringOf(params.command) ?? "(a command)"
      const named = stringOf(params.command)
      return { ask: {
        requestId,
        kind: "permission",
        title: params.kind === "writeStdin" ? "Write to a running command" : "Run a command",
        message: reason === undefined ? command : `${command}\n\n${reason}`,
        options,
        detail: { id, method, decisions, ...params },
      }, ...gatedOf(decisions, named === undefined || params.kind === "writeStdin" ? [] : [{ kind: "shell", tool: "shell", subject: named }]) }
    }
    case "item/fileChange/requestApproval": {
      const { options, decisions } = decisionOptions(undefined)
      const itemId = stringOf(params.itemId)
      const changes = itemId === undefined ? [] : memo.changes[itemId] ?? []
      const paths = changes.map(changeLineOf)
      const message = [paths.length === 0 ? "Codex wants to change files." : paths.join("\n"), ...(reason === undefined ? [] : [reason])].join("\n\n")
      const edits = changes.flatMap((change): ProgramCall[] => change.path === undefined ? [] : [{ kind: "edit", tool: "apply_patch", subject: change.path }])
      return { ask: { requestId, kind: "permission", title: "Change files", message, options, detail: { id, method, decisions, changes, ...params } }, ...gatedOf(decisions, edits.length === changes.length ? edits : []) }
    }
    case PERMISSIONS_METHOD: {
      const asked = permissionLinesOf(params.permissions)
      const cwd = stringOf(params.cwd)
      const message = [
        asked.length === 0 ? "Codex asks for more permissions." : asked.join("\n"),
        ...(reason === undefined ? [] : [reason]),
        ...(cwd === undefined ? [] : [`In ${cwd}`]),
      ].join("\n\n")
      return { ask: { requestId, kind: "permission", title: "Grant more permissions", message, options: PERMISSION_GRANTS, detail: { id, method, ...params } } }
    }
    case ELICITATION_METHOD: {
      const mode = stringOf(params.mode) ?? "form"
      const url = stringOf(params.url)
      return { ask: elicitationAsk({
        requestId,
        server: stringOf(params.serverName) ?? "An MCP server",
        message: stringOf(params.message) ?? "",
        mode,
        form: mode === "form" || mode === "openai/form" || mode === "openaiForm",
        ...(params.requestedSchema === undefined ? {} : { schema: params.requestedSchema }),
        ...(url === undefined ? {} : { url }),
        detail: { id, method, ...params },
      }) }
    }
    case "item/tool/requestUserInput": {
      const parsed = codexQuestionsOf(params.questions)
      if ("refusal" in parsed) {
        return { ask: {
          requestId,
          kind: "permission",
          title: "Codex asks",
          message: `Codex asked something Tend cannot show: ${parsed.refusal} Decline it here; Codex hears that you declined.`,
          options: [{ value: "decline", label: "Decline" }],
          detail: { id, method, unrenderable: parsed.refusal },
        } }
      }
      const detail = { id, method, ...params, questions: parsed.remembered }
      const [first, ...others] = parsed.questions
      if (others.length === 0) {
        const question = first!
        return { ask: {
          requestId,
          kind: question.kind,
          ...(question.title === undefined ? {} : { title: question.title }),
          message: question.message ?? "",
          ...(question.options === undefined ? {} : { options: question.options }),
          ...(question.allowFreeform === true ? { allowFreeform: true } : {}),
          detail,
        } }
      }
      return { ask: { requestId, kind: "questions", questions: parsed.questions, detail } }
    }
    default:
      return undefined
  }
}

const refusal = (id: unknown, message: string): Record<string, unknown> => ({ id, error: { code: -32601, message } })

const refusedNote = (text: string, frame: Record<string, unknown>): ConversationEvent =>
  ({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], detail: frame } })

const decodeServerRequest = (memo: CodexMemo, frame: Record<string, unknown>): Fold => {
  const method = stringOf(frame.method) ?? "unknown"
  const requestId = requestIdOf(frame.id)
  if (requestId === undefined) {
    return { events: [refusedNote(`Codex raised a ${method} request without an id; Tend cannot answer it.`, frame)], memo }
  }
  const params = isRecord(frame.params) ? frame.params : {}
  const outcome = askOfServerRequest(memo, frame.id, requestId, method, params)
  if (outcome !== undefined) return { events: [{ kind: "request", ask: outcome.ask, ...(outcome.gated === undefined ? {} : { gated: outcome.gated }) }], memo }
  const text = `Codex raised a ${method} request Tend does not answer; it was refused.`
  const turnId = stringOf(params.turnId) ?? memo.turnId
  return {
    events: [refusedNote(text, frame)],
    memo: { ...memo, refusals: [...(memo.refusals ?? []), { ...(turnId === undefined ? {} : { turnId }), text }].slice(-MAX_REFUSALS) },
    reply: [refusal(frame.id, `Tend does not serve ${method} requests.`)],
  }
}

const threadFactsFromAnswer = (memo: CodexMemo, thread: Record<string, unknown>, answer: Record<string, unknown>): CodexMemo => {
  const threadId = stringOf(thread.id)
  const path = stringOf(thread.path)
  const home = memo.facts.codexHome
  const rollout = path !== undefined && home !== undefined && path.startsWith(`${home}/`) ? path.slice(home.length + 1) : undefined
  const policy = stringOf(answer.approvalPolicy) ?? stringOf(memo.facts.approvalPolicy)
  const sandbox = isRecord(answer.sandbox) ? stringOf(answer.sandbox.type) : stringOf(answer.sandbox)
  const serviceTier = stringOf(answer.serviceTier) ?? stringOf(thread.serviceTier)
  return {
    ...memo,
    ...(threadId === undefined ? {} : { threadId }),
    hasTurns: memo.hasTurns || (Array.isArray(thread.turns) && thread.turns.length > 0),
    facts: {
      ...memo.facts,
      ...(typeof thread.cwd === "string" ? { cwd: thread.cwd } : {}),
      ...(rollout === undefined || !isInsideHome(rollout) ? {} : { rollout }),
      ...(typeof answer.model === "string" ? { model: answer.model } : typeof thread.model === "string" ? { model: thread.model } : {}),
      ...(typeof answer.reasoningEffort === "string" ? { effort: answer.reasoningEffort } : typeof thread.reasoningEffort === "string" ? { effort: thread.reasoningEffort } : {}),
      ...(policy === undefined ? {} : { approvalPolicy: policy }),
      ...(sandbox === undefined ? {} : { sandbox }),
      ...(serviceTier === undefined ? {} : { serviceTier }),
    },
  }
}

const resumeOf = (memo: CodexMemo): CodexResume | undefined =>
  memo.threadId === undefined ? undefined : { threadId: memo.threadId, ...(memo.facts.rollout === undefined ? {} : { rollout: memo.facts.rollout }) }

const resumeMoved = (before: CodexMemo, after: CodexMemo): ConversationEvent[] => {
  const was = resumeOf(before)
  const now = resumeOf(after)
  return now !== undefined && (was?.threadId !== now.threadId || was?.rollout !== now.rollout) ? [{ kind: "resume", resume: now }] : []
}

const threadMoved = (before: CodexMemo, after: CodexMemo, commandId?: string): ConversationEvent[] => [
  ...resumeMoved(before, after),
  { kind: "described", program: descriptionOf(after), ...(commandId === undefined ? {} : { commandId }) },
]

const effortsOfModel = (memo: CodexMemo, model: string | undefined): readonly string[] | undefined => {
  const listed = (memo.facts.models ?? []).find(candidate => candidate.value === model || candidate.model === model)
  return listed?.efforts
}

const effortsOf = (memo: CodexMemo): readonly string[] | undefined => effortsOfModel(memo, effectiveModelOf(memo))

const decodeResponse = (memo: CodexMemo, frame: Record<string, unknown>, options: CodexTransportOptions): Fold => {
  const parsed = parseId(frame.id)
  if (parsed === undefined) return nothing(memo)
  const { commandId, step } = parsed
  if (isRecord(frame.error)) {
    const refused = stringOf(frame.error.message) ?? `Codex refused the ${step}.`
    const understood = step !== "initialize" && memo.initialized && typeof frame.error.code === "number" && !NOT_UNDERSTOOD.includes(frame.error.code)
    const resumed = step === "thread" && parsed.correlation?.kind === "setting" && parsed.correlation.id === RESUME_SETTING ? parsed.correlation.value : undefined
    const message = step === "config"
      ? `Codex could not read its configuration, so Tend did not start a thread that would replace your developer instructions: ${refused}`
      : understood && resumed !== undefined
        ? `Codex could not resume its thread (${refused}); the conversation was not revived and its thread is kept for the next try.`
        : refused
    const said: ConversationEvent[] = [
      ...(understood ? [{ kind: "described" as const, program: descriptionOf(memo), commandId }] : []),
      { kind: "refused", commandId, message },
    ]
    if (step === "initialize" || step === "skills" || step === "config" || step === "thread") {
      const waiting = memo.describeWaiting
      return { events: [...said, ...(waiting !== undefined && waiting !== commandId ? [{ kind: "refused" as const, commandId: waiting, message }] : [])], memo: { ...memo, describeWaiting: undefined } }
    }
    return { events: said, memo }
  }
  const result = isRecord(frame.result) ? frame.result : {}
  switch (step) {
    case "skills":
      return { events: [], memo, reply: describeStartup(commandId, parsed.correlation?.kind === "setting" && parsed.correlation.id === RESUME_SETTING ? parsed.correlation.value : undefined, options) }
    case "initialize": {
      const agent = stringOf(result.userAgent)
      return nothing({ ...memo, initialized: true, facts: { ...memo.facts, ...(typeof result.codexHome === "string" ? { codexHome: result.codexHome } : {}), ...(agent === undefined ? {} : { version: agent }) } })
    }
    case "config": {
      const config = isRecord(result.config) ? result.config : {}
      const configured = stringOf(config.developer_instructions)
      const effective = codexEffectiveChoiceOf(result)
      const guidance = options.guidance ?? ""
      const threadId = parsed.correlation?.kind === "setting" && parsed.correlation.id === RESUME_SETTING ? parsed.correlation.value : undefined
      return {
        events: [],
        memo: { ...memo, facts: { ...memo.facts,
          ...(effective.model === undefined ? {} : { model: effective.model }),
          ...(effective.effort === undefined ? {} : { effort: effective.effort }),
        } },
        reply: [threadCall(commandId, threadId, { developerInstructions: codexDeveloperInstructionsOf(configured, guidance), ...threadFactsOf(options) })],
      }
    }
    case "thread": {
      const thread = isRecord(result.thread) ? result.thread : {}
      const next = threadFactsFromAnswer(memo, thread, result)
      const waiting = memo.describeWaiting
      return {
        events: waiting === undefined ? resumeMoved(memo, next) : [...threadMoved(memo, next, waiting), { kind: "accepted" as const, commandId: waiting }],
        memo: { ...next, describeWaiting: undefined },
      }
    }
    case "describe": {
      const models = modelsOf(result.data)
      const withModels: CodexMemo = { ...memo, facts: { ...memo.facts, ...(models === undefined ? {} : { models }) } }
      const efforts = effortsOfModel(withModels, withModels.facts.model)
      const next: CodexMemo = { ...withModels, facts: { ...withModels.facts, ...(efforts === undefined ? {} : { efforts }) } }
      if (next.threadId === undefined) {
        return { events: [], memo: { ...next, describeWaiting: commandId } }
      }
      return { events: [{ kind: "described", program: descriptionOf(next), commandId }, { kind: "accepted", commandId }], memo: next }
    }
    case "history": {
      const thread = isRecord(result.thread) ? result.thread : {}
      const turns = Array.isArray(thread.turns) ? thread.turns.filter(isRecord) : []
      const items = turns.flatMap(turn => {
        const turnId = stringOf(turn.id)
        const rows = (Array.isArray(turn.items) ? turn.items.filter(isRecord) : []).flatMap(item => rowsOfItem(item, turnId))
        const ending = turnEndingOf(turn)
        const refused = (memo.refusals ?? []).filter(refusal => refusal.turnId !== undefined && refusal.turnId === turnId)
          .map((refusal, index) => ({ item: { role: "note" as const, parts: [{ kind: "note" as const, text: refusal.text, note: "system" as const }] }, cursor: `${turnId ?? "turn"}/refused/${String(index)}` }))
        return [...rows, ...refused, ...(ending === undefined ? [] : [{ item: ending, cursor: `${turnId ?? "turn"}/${String(turn.status)}` }])]
      })
      return { events: [{ kind: "history", items, commandId }, { kind: "accepted", commandId }], memo }
    }
    case "configure": {
      const setting = parsed.correlation?.kind === "setting" ? parsed.correlation : undefined
      if (setting === undefined) return { events: [{ kind: "accepted", commandId }], memo }
      const configured: CodexConfigured = {
        ...configuredOf(memo),
        ...(setting.id === RESERVED.model ? { model: setting.value } : {}),
        ...(setting.id === RESERVED.effort ? { effort: setting.value } : {}),
        ...(setting.id === RESERVED.permissionMode ? { approvalPolicy: setting.value } : {}),
        ...(setting.id === RESERVED.serviceTier ? { serviceTier: setting.value === "" ? null : setting.value } : {}),
      }
      const next: CodexMemo = { ...memo, configured }
      return { events: [{ kind: "described", program: descriptionOf(next) }, { kind: "accepted", commandId }], memo: next }
    }
    case "compact":
      return { events: [{ kind: "accepted", commandId }], memo: { ...memo, compacting: true } }
    case "abort": {
      const turnId = parsed.correlation?.kind === "stopped-turn" ? parsed.correlation.turnId : undefined
      const matches = turnId !== undefined && (turnId === memo.turnId || turnId === memo.interruptedTurnId)
      const next: CodexMemo = matches ? {
        ...memo,
        abortTurnId: turnId,
        ...(memo.status === "idle" && turnId === memo.interruptedTurnId ? { canContinue: true } : {}),
      } : memo
      return { events: [
        ...(next.canContinue === true && memo.canContinue !== true ? [{ kind: "described" as const, program: descriptionOf(next) }] : []),
        { kind: "accepted", commandId },
      ], memo: next }
    }
    case "continue": {
      const consumed = parsed.correlation?.kind === "stopped-turn" && parsed.correlation.turnId === memo.interruptedTurnId
      const next: CodexMemo = consumed ? { ...memo, canContinue: undefined, abortTurnId: undefined, interruptedTurnId: undefined } : memo
      return { events: [
        ...(consumed ? [{ kind: "described" as const, program: descriptionOf(next) }] : []),
        { kind: "accepted", commandId },
      ], memo: next }
    }
    case "prompt":
    case "steer":
    case "respond":
      return { events: [{ kind: "accepted", commandId }], memo }
  }
}

const turnOf = (params: Record<string, unknown>): Record<string, unknown> => (isRecord(params.turn) ? params.turn : {})

const turnEndingOf = (turn: Record<string, unknown>): ConversationItem | undefined => {
  const error = isRecord(turn.error) ? stringOf(turn.error.message) : undefined
  if (turn.status === "interrupted") return { role: "note", parts: [{ kind: "note", text: "Turn interrupted.", note: "aborted" }], detail: turn }
  if (turn.status === "failed" || error !== undefined) return { role: "note", parts: [{ kind: "note", text: error ?? "Codex's turn failed.", note: "error" }], detail: turn }
  return undefined
}

const RATE_LIMIT_SLOTS = ["primary", "secondary"] as const
const USAGE_LIMIT_EXCEEDED = "usageLimitExceeded"
const NO_LIMIT_REPORTED: UsageLimit = Object.freeze({ window: UNNAMED_LIMIT_WINDOW, exhausted: false, detail: "" })

const windowNameOf = (minutes: number | undefined, slot: string): string => {
  if (minutes === undefined || minutes <= 0) return slot
  if (minutes % 1440 === 0) return `${minutes / 1440}_day`
  if (minutes % 60 === 0) return `${minutes / 60}_hour`
  return `${minutes}_minute`
}

const rateLimitOf = (snapshot: unknown): UsageLimit | undefined => {
  const record = isRecord(snapshot) ? snapshot : {}
  const windows = RATE_LIMIT_SLOTS.flatMap((slot) => {
    const window = isRecord(record[slot]) ? record[slot] : {}
    const used = numberOf(window.usedPercent)
    return used === undefined ? [] : [{ slot, used, window }]
  })
  const fullest = windows.reduce<(typeof windows)[number] | undefined>((most, window) => (most === undefined || window.used > most.used ? window : most), undefined)
  if (fullest === undefined) return undefined
  return usageLimitOf("Codex", windowNameOf(numberOf(fullest.window.windowDurationMins), fullest.slot), {
    resetsAtSeconds: numberOf(fullest.window.resetsAt),
    utilization: fullest.used / 100,
    exhausted: fullest.used >= 100,
  })
}

const exhaustionOf = (memo: CodexMemo, turn: Record<string, unknown>): UsageLimit | undefined => {
  const error = isRecord(turn.error) ? turn.error : {}
  if (error.codexErrorInfo !== USAGE_LIMIT_EXCEEDED) return undefined
  const standing = memo.facts.limit ?? NO_LIMIT_REPORTED
  return {
    window: standing.window,
    ...(standing.resetsAt === undefined ? {} : { resetsAt: standing.resetsAt }),
    exhausted: true,
    detail: stringOf(error.message) ?? limitReachedDetailOf("Codex", standing.window),
    ...limitWordsOf(stringOf(error.message) ?? ""),
  }
}

const decodeNotification = (memo: CodexMemo, method: string, params: Record<string, unknown>): Fold => {
  switch (method) {
    case "thread/started": {
      if (memo.threadId === undefined) return nothing(memo)
      const thread = isRecord(params.thread) ? params.thread : {}
      const next = threadFactsFromAnswer(memo, thread, {})
      return { events: threadMoved(memo, next), memo: next }
    }
    case "turn/started": {
      const turn = turnOf(params)
      const next: CodexMemo = {
        ...memo,
        status: "running",
        hasTurns: true,
        ...(memo.compacting ? { busy: "compacting" } : {}),
        turnId: stringOf(turn.id),
        canContinue: undefined,
        abortTurnId: undefined,
        interruptedTurnId: undefined,
        parts: {},
        nextPart: 0,
        changes: {},
      }
      return { events: [...(memo.canContinue === true ? [{ kind: "described" as const, program: descriptionOf(next) }] : []), statusEvent(next)], memo: next }
    }
    case "turn/completed": {
      const turn = turnOf(params)
      const ending = turnEndingOf(turn)
      const exhausted = exhaustionOf(memo, turn)
      const interruptedTurnId = turn.status === "interrupted" ? stringOf(turn.id) : undefined
      const canContinue = interruptedTurnId !== undefined && memo.abortTurnId === interruptedTurnId
      const next: CodexMemo = { ...memo, status: "idle", busy: undefined, compacting: false, turnId: undefined, interruptedTurnId, canContinue: canContinue ? true : undefined, parts: {}, nextPart: 0, changes: {} }
      return {
        events: [
          ...(ending === undefined ? [] : [{ kind: "item" as const, item: ending }]),
          ...(exhausted === undefined ? [] : [{ kind: "limit" as const, limit: exhausted, isTurnRefused: true }]),
          statusEvent(next),
          ...(canContinue ? [{ kind: "described" as const, program: descriptionOf(next) }] : []),
          { kind: "settled", ...(typeof turn.id === "string" ? { cursor: turn.id } : {}) },
          chipsOf(next),
        ],
        memo: next,
      }
    }
    case "item/started": {
      const item = isRecord(params.item) ? params.item : {}
      const id = stringOf(item.id)
      if (id === undefined) return nothing(memo)
      const open = (kind: PartKind, body: ConversationPart): Fold => ({
        events: [{ kind: "delta", delta: { part: memo.nextPart, op: "open", body } }],
        memo: { ...memo, parts: { ...memo.parts, [id]: { part: memo.nextPart, kind } }, nextPart: memo.nextPart + 1 },
      })
      switch (item.type) {
        case "userMessage": {
          const rows = rowsOfItem(item, memo.turnId)
          return { events: rows.map(row => ({ kind: "item" as const, item: row.item, cursor: row.cursor })), memo }
        }
        case "agentMessage":
          return open("text", { kind: "text", text: stringOf(item.text) ?? "" })
        case "plan":
          return open("text", { kind: "text", text: stringOf(item.text) ?? "" })
        case "reasoning":
          return open("thinking", { kind: "thinking", text: "" })
        default: {
          const tool = toolOf(item)
          if (tool === undefined) return nothing(memo)
          const changes = item.type === "fileChange" && Array.isArray(item.changes) ? { [id]: changeNamesOf(item.changes) } : {}
          const opened = open("tool", toolBody(tool.callId, tool.name, tool.input, "running"))
          return { ...opened, memo: { ...opened.memo, changes: { ...memo.changes, ...changes } } }
        }
      }
    }
    case "item/agentMessage/delta":
    case "item/reasoning/textDelta":
    case "item/reasoning/summaryTextDelta": {
      const id = stringOf(params.itemId)
      const text = stringOf(params.delta)
      const part = id === undefined ? undefined : memo.parts[id]
      if (part === undefined || text === undefined || text === "" || part.kind === "tool") return nothing(memo)
      return { events: [{ kind: "delta", delta: { part: part.part, op: "append", text } }], memo }
    }
    case "item/reasoning/summaryPartAdded": {
      const id = stringOf(params.itemId)
      const part = id === undefined ? undefined : memo.parts[id]
      if (part === undefined || part.kind !== "thinking") return nothing(memo)
      return { events: [{ kind: "delta", delta: { part: part.part, op: "append", text: "\n\n" } }], memo }
    }
    case "item/completed": {
      const item = isRecord(params.item) ? params.item : {}
      const id = stringOf(item.id)
      if (id === undefined) return nothing(memo)
      const open = memo.parts[id]
      const rows = item.type === "userMessage" ? [] : rowsOfItem(item, memo.turnId)
      return {
        events: [
          ...(open === undefined ? [] : [{ kind: "delta" as const, delta: { part: open.part, op: "close" as const } }]),
          ...rows.map(row => ({ kind: "item" as const, item: row.item, cursor: row.cursor })),
        ],
        memo: { ...memo, parts: withoutKey(memo.parts, id), changes: withoutKey(memo.changes, id) },
      }
    }
    case "serverRequest/resolved": {
      const requestId = requestIdOf(params.requestId)
      return requestId === undefined ? nothing(memo) : { events: [{ kind: "answered", requestId }], memo }
    }
    case "thread/tokenUsage/updated": {
      const usage = isRecord(params.tokenUsage) ? params.tokenUsage : {}
      const last = isRecord(usage.last) ? usage.last : {}
      const total = numberOf(last.totalTokens)
      const reasoning = numberOf(last.reasoningOutputTokens) ?? 0
      const window = numberOf(usage.modelContextWindow)
      if (total === undefined) return nothing(memo)
      const next: CodexMemo = { ...memo, facts: { ...memo.facts, contextTokens: Math.max(0, total - reasoning), ...(window === undefined ? {} : { contextWindow: window }) } }
      return { events: [chipsOf(next)], memo: next }
    }
    case "account/rateLimits/updated": {
      const limit = rateLimitOf(params.rateLimits)
      if (limit === undefined) return nothing(memo)
      return { events: [{ kind: "limit", limit }], memo: { ...memo, facts: { ...memo.facts, limit } } }
    }
    case "thread/compacted":
      return { events: [{ kind: "item", item: { role: "note", parts: [{ kind: "note", text: "Codex compacted its context.", note: "compaction" }], detail: params } }], memo }
    case "model/rerouted": {
      const to = stringOf(params.toModel)
      if (to === undefined) return nothing(memo)
      const next: CodexMemo = { ...memo, facts: { ...memo.facts, model: to } }
      return { events: [{ kind: "described", program: descriptionOf(next) }], memo: next }
    }
    case "warning": {
      const text = stringOf(params.message)
      return text === undefined ? nothing(memo) : { events: [{ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], detail: params } }], memo }
    }
    default:
      return nothing(memo)
  }
}

const decodeWith = (options: CodexTransportOptions): ChildTransport["decode"] => (frame, previous) => {
  const memo = memoOf(previous)
  if (!isRecord(frame)) return nothing(memo)
  const method = stringOf(frame.method)
  if (method !== undefined) {
    if ("id" in frame) return decodeServerRequest(memo, frame)
    return decodeNotification(memo, method, isRecord(frame.params) ? frame.params : {})
  }
  if (frame.id !== undefined && ("result" in frame || "error" in frame)) return decodeResponse(memo, frame, options)
  return nothing(memo)
}


type Line = Record<string, unknown>

const PROGRAM_CONTEXT_TAGS = ["environment_context", "user_instructions"].map(tag => ({ opens: new RegExp(`^\\s*<${tag}[\\s>]`), close: `</${tag}>` }))
const isProgramContext = (text: string): boolean =>
  PROGRAM_CONTEXT_TAGS.some(tag => tag.opens.test(text) && text.trimEnd().endsWith(tag.close))

const contentTextOf = (content: unknown, kinds: readonly string[]): string =>
  (Array.isArray(content) ? content.filter(isRecord) : []).map(block => (kinds.includes(stringOf(block.type) ?? "") && typeof block.text === "string" ? block.text : "")).join("")

const outputTextOf = (output: unknown): string => {
  if (typeof output === "string") return output
  if (isRecord(output)) return stringOf(output.content) ?? contentTextOf(output.content_items ?? output.content, ["input_text", "output_text", "text"])
  return contentTextOf(output, ["input_text", "output_text", "text"])
}

const argumentsOf = (value: unknown): unknown => {
  if (typeof value !== "string") return value
  try { return JSON.parse(value) as unknown } catch { return value }
}

const rowsOfLine = (line: Line, index: number): { item: ConversationItem; cursor: string; callId?: string; outputOf?: string }[] => {
  const cursor = typeof line.ordinal === "number" ? `ordinal:${String(line.ordinal)}` : `line:${String(index)}`
  const at = typeof line.timestamp === "string" ? { at: line.timestamp } : {}
  const payload = isRecord(line.payload) ? line.payload : {}
  if (line.type === "compacted") {
    const text = stringOf(payload.message)
    return [{ item: { role: "note", parts: [{ kind: "note", text: text === undefined || text === "" ? "Codex compacted its context." : text, note: "compaction" }], ...at, detail: payload }, cursor }]
  }
  if (line.type === "event_msg") {
    if (payload.type === "turn_aborted") return [{ item: { role: "note", parts: [{ kind: "note", text: "Turn interrupted.", note: "aborted" }], ...at, detail: payload }, cursor }]
    return []
  }
  if (line.type !== "response_item") return []
  switch (payload.type) {
    case "message": {
      const role = stringOf(payload.role)
      if (role === "user") {
        const text = contentTextOf(payload.content, ["input_text"])
        const images = (Array.isArray(payload.content) ? payload.content.filter(isRecord) : []).filter(block => block.type === "input_image").map((): ConversationPart => ({ kind: "image" }))
        if ((text === "" || isProgramContext(text)) && images.length === 0) return []
        return [{ item: { role: "user", parts: [...(text === "" || isProgramContext(text) ? [] : [{ kind: "text" as const, text }]), ...images], ...at, detail: payload }, cursor }]
      }
      if (role === "assistant") {
        const text = contentTextOf(payload.content, ["output_text"])
        return text === "" ? [] : [{ item: { role: "agent", parts: [{ kind: "text", text }], ...at, detail: payload }, cursor }]
      }
      return []
    }
    case "reasoning": {
      const summary = (Array.isArray(payload.summary) ? payload.summary.filter(isRecord) : []).map(block => stringOf(block.text) ?? "").filter(text => text !== "")
      return summary.length === 0 ? [] : [{ item: { role: "agent", parts: [{ kind: "thinking", text: summary.join("\n\n") }], ...at, detail: payload }, cursor }]
    }
    case "function_call":
    case "custom_tool_call": {
      const callId = stringOf(payload.call_id) ?? cursor
      const name = stringOf(payload.name) ?? "tool"
      const input = payload.type === "function_call" ? argumentsOf(payload.arguments) : payload.input
      return [{ item: { role: "agent", parts: [toolBody(callId, name, input, "running")], ...at, detail: payload }, cursor, callId }]
    }
    case "local_shell_call": {
      const callId = stringOf(payload.call_id) ?? stringOf(payload.id) ?? cursor
      const action = isRecord(payload.action) ? payload.action : {}
      const command = Array.isArray(action.command) ? action.command.filter((word): word is string => typeof word === "string").join(" ") : undefined
      return [{ item: { role: "agent", parts: [toolBody(callId, "shell", { command }, "running")], ...at, detail: payload }, cursor, callId }]
    }
    case "function_call_output":
    case "custom_tool_call_output": {
      const callId = stringOf(payload.call_id) ?? cursor
      const output = payload.output
      const failed = isRecord(output) && output.success === false
      return [{ item: { role: "tool", parts: [toolBody(callId, stringOf(payload.name) ?? "tool", undefined, failed ? "failed" : "done", { output: outputTextOf(output) })], ...at, detail: payload }, cursor, outputOf: callId }]
    }
    default:
      return []
  }
}

export const codexTranscriptRowsOf = (lines: readonly unknown[]): { item: ConversationItem; cursor: string }[] => {
  const rows = lines.filter(isRecord).flatMap((line, index) => rowsOfLine(line, index))
  const ended = new Map<string, ToolPart["state"]>()
  const names = new Map<string, string>()
  for (const row of rows) {
    const part = row.item.parts[0]
    if (part?.kind !== "tool") continue
    if (row.outputOf !== undefined) ended.set(row.outputOf, part.state)
    if (row.callId !== undefined) names.set(row.callId, part.name)
  }
  return rows.map(row => {
    const state = row.callId === undefined ? undefined : ended.get(row.callId)
    const name = row.outputOf === undefined ? undefined : names.get(row.outputOf)
    if (state === undefined && name === undefined) return { item: row.item, cursor: row.cursor }
    return {
      item: { ...row.item, parts: row.item.parts.map(part => (part.kind === "tool" ? { ...part, ...(state === undefined ? {} : { state }), ...(name === undefined ? {} : { name }) } : part)) },
      cursor: row.cursor,
    }
  })
}


/** Codex's transport, whole. Pure: the same frame and memo always answer the
 *  same events, memo and reply; no clock is read. */
export const codexTransport = (options: CodexTransportOptions = {}): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  deliveries: ["steer"] as const,
  promptLimits: { attachments: MAX_ATTACHMENTS_PER_PROMPT, images: MAX_ATTACHMENTS_PER_PROMPT },
  probe: [{ kind: "describe" as const }] as const,
  memo0: CODEX_MEMO0,
  transcript: {
    file: codexRolloutFileOf,
    select: selectOf(codexTranscriptRowsOf),
  },
  encode: encodeWith(options),
  decode: decodeWith(options),
})
