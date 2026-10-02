/**
 * Codex's transport (AG-02, the third program through SDK-03): every word
 * of the `codex app-server` protocol Tend speaks or hears, written down
 * once, here, as a pure `ChildTransport`. The app server is JSON-RPC over
 * stdio, one object per line and no `"jsonrpc"` field (its own words:
 * "we do not do true JSON-RPC 2.0"), so the child arm's `ndjson` framing
 * carries it unchanged. `encode` turns Tend's verbs into the requests the
 * server reads — `thread/start`, `turn/start`, `turn/interrupt`, the
 * replies to the approvals it raises — and `decode` folds its responses,
 * notifications and server-to-client requests into Tend's events.
 *
 * Codex's shapes are typed locally, on purpose, as Claude Code's are: the
 * app-server protocol ships TypeScript, and importing it would let a vendor
 * upgrade reach into Tend's type graph. This adapter types what it sends
 * exactly and reads what arrives tolerantly; a notification it does not
 * know (`thread/status/changed`, `turn/diff/updated`, `hook/started`, the
 * `rawResponse*` family, anything a later build adds) yields no events.
 * Usage limits are read from `account/rateLimits/updated` and from a turn
 * whose error's `codexErrorInfo` is `usageLimitExceeded` (both shapes as
 * `codex app-server generate-ts` of codex-cli 0.157.1 states them).
 *
 * The lines here are pinned to the protocol as its sources state it
 * (`codex-rs/app-server-protocol`, `codex-rs/history`, `codex-rs/rollout`
 * on `openai/codex` main, read 2026-09-16) — **not to a recording**: no
 * `codex` binary was on the path of the machine this was written on. The
 * fixtures (`codex-transport.fixtures.ts`) say so, and the tape is played
 * by the deterministic Codex (`tests/acceptance/agents/fake-codex.ts`)
 * against the same reading. Recording the installed binary is the first
 * thing AG-02 owes; the conventions this adapter settles are:
 *
 * - **Ids in two directions.** Every request Tend sends carries
 *   `<commandId>#<step>` as its JSON-RPC id, so `decode` files the answer
 *   under the verb that asked; a server request (an approval, a question)
 *   carries the server's own id, which becomes the ask's `requestId` and
 *   rides in its `detail` so the reply names it exactly. A `configure`
 *   carries its setting and value in its id too — the per-turn model,
 *   effort, service tier and approval policy are `turn/start` parameters,
 *   so the proof read that acknowledges the change is what tells `decode`
 *   which value the next turn wears.
 * - **`encode` reads the fold.** A thread id in every `turn/start`, a turn
 *   id in every interrupt, the models the program listed for a `configure`
 *   to be refused against: `encode` is handed the memo `decode` last left
 *   (and the record's `resume`) as read-only context, and writes nothing.
 * - **A describe is the handshake.** `initialize` (once), `initialized`,
 *   then `thread/start` — or `thread/resume` on the thread the record's
 *   `resume` names — and `model/list`; at every later settle only the
 *   `model/list`. The describe is described and acknowledged once both the
 *   thread and the models have answered, in whichever order the server
 *   answers, and not before: a step Codex refuses after the handshake with
 *   a reason of its own (a thread it cannot find) follows the handshake's
 *   description, so it reads as Codex's own refusal — a resume as a revive
 *   refused with the thread kept — while one refused as a method or
 *   parameters the build lacks follows none, and reads as a build that
 *   does not speak the transport.
 * - **Tend's guidance adds to the person's developer instructions.** A
 *   thread's `developerInstructions` replaces the configured
 *   `developer_instructions` outright, so with guidance to hand the thread
 *   waits for a `config/read` of the server's own working directory: its
 *   answer's `developer_instructions` (user, project and command-line
 *   layers) go first and Tend's guidance after, in the one thread request
 *   the decode of that answer sends. A configuration Tend cannot read
 *   refuses the describe rather than replace the person's instructions.
 * - **Approvals ride the same pipe as Tend asks.** A command or a file
 *   change behind `item/commandExecution/requestApproval` or
 *   `item/fileChange/requestApproval` is a `permission` ask whose verdicts
 *   are the program's own decisions (accept, accept for the session,
 *   decline); a tool's `item/tool/requestUserInput` is a `select`, `text`
 *   or `secret` ask for one question, or one `questions` ask for several —
 *   every question answered on its own provider id, never one answer copied
 *   across the group; the reply is the JSON-RPC result on the server's id.
 *   Anything the program offers is offered and relayed; a group that cannot
 *   be asked whole is not filtered: it is a decline-only ask the person
 *   answers, never a refusal of Tend's. A request for more
 *   permissions (`item/permissions/requestApproval`) is a `permission` ask
 *   — allow for this turn, allow for this session, deny — whose allow
 *   grants exactly the profile the program asked for, in the scope the
 *   person chose; an MCP server's `mcpServer/elicitation/request` is the
 *   shared elicitation ask (`transport-helpers.ts`), answered with the MCP
 *   result. Tend never answers either on the person's behalf. The provider
 *   owns its own permissions: Tend states an approval policy or a sandbox
 *   only when the configuration explicitly names one, and a policy the
 *   program reports — `never` included — stands. A server request the
 *   adapter does not serve (`item/tool/call`,
 *   `account/chatgptAuthTokens/refresh`, anything later) is answered at
 *   once with a JSON-RPC error and printed on the transcript, never left
 *   blocking.
 *   `serverRequest/resolved` is the program withdrawing its own question.
 * - **Identity is a thread id and a rollout file.** `thread/started` (and
 *   the `thread/start` answer) name the thread and, when the thread is
 *   persisted, its rollout path under the program's own home (`CODEX_HOME`,
 *   else `$HOME/.codex` — Tend forces neither). The rollout is kept
 *   relative to that home and rides `resume`; the conversation declares the
 *   home's `sessions` and `archived_sessions` subtrees as its read roots,
 *   and a resting session is read from there. A standing child is re-read
 *   through `thread/read` at every settle.
 * - **The memo weighs a turn.** The streaming parts by item id, the file
 *   changes an approval will need to show, the facts `describe` folds.
 */

import { isAbsolute, join, resolve } from "node:path"
import { skillsFolderOf } from "./skills"

import type {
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
import { ATTACHMENT_MANIFEST_HEADER } from "../../protocol/src/conversation-pages"
import { elicitationAsk, elicitationResult, isRecord, limitReachedDetailOf, numberOf, selectOf, speakably, stringOf, tokensOf, toolBody, UNNAMED_LIMIT_WINDOW, usageLimitOf, withoutKey, type ToolPart } from "./transport-helpers"

// ---------------------------------------------------------------------------
// Where the program keeps its state — inside the directory Tend owns.
// ---------------------------------------------------------------------------

/** The private home inside a conversation's state directory that records
 *  written before the common transcript roots kept — `CODEX_HOME=<stateDir>/
 *  codex`. New sessions use the program's own home; this name only serves
 *  their two-argument locator. */
export const CODEX_HOME = "codex"

/** The subtrees under the program's own home a resting read is granted:
 *  where Codex keeps a live rollout and an archived one. The whole home is
 *  never granted — `auth.json`, `config.toml` and the rest of it are the
 *  program's. */
const ROLLOUT_ROOTS = ["sessions", "archived_sessions"] as const

/** What the program names as its identity, spoken through `resume`: the
 *  thread, and its rollout file relative to the program's home (absent for
 *  a thread the program did not persist). */
export type CodexResume = { readonly threadId: string; readonly rollout?: string }

const THREAD_ID = /^[A-Za-z0-9_-]{8,}$/

/** A rollout name inside the home: relative, no empty or `..` segment. */
const isInsideHome = (rollout: string): boolean =>
  rollout !== "" && !rollout.startsWith("/") && rollout.split("/").every(segment => segment !== "" && segment !== "." && segment !== "..")

export const codexResumeOf = (resume: unknown): CodexResume | undefined => {
  if (!isRecord(resume) || typeof resume.threadId !== "string" || !THREAD_ID.test(resume.threadId)) return undefined
  const rollout = stringOf(resume.rollout)
  return rollout !== undefined && isInsideHome(rollout) ? { threadId: resume.threadId, rollout } : { threadId: resume.threadId }
}

/** The program's home from the launch's captured environment: an explicit
 *  non-empty `CODEX_HOME` (a relative one resolved against the captured
 *  canonical child `cwd`), else a non-empty `HOME` under `.codex`. An
 *  explicit empty `CODEX_HOME`, or neither variable, refuses visibly: the
 *  resting read must know where the program's rollout lives and Tend
 *  guesses no home. Nothing here reads the ambient `process.env` — the
 *  snapshot handed in is the only environment. */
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

/** The directories a conversation's resting read may look inside for
 *  Codex's rollout: the program's own `sessions` and `archived_sessions`
 *  subtrees, never its whole home. Pure over the environment it is handed,
 *  so a `process.env` change after the launch capture cannot move it. */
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

// ---------------------------------------------------------------------------
// What Tend says to Codex — exact.
// ---------------------------------------------------------------------------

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

const RESERVED = Object.freeze({ model: "model", effort: "effort", serviceTier: "serviceTier", permissionMode: "permissionMode", compact: "compact", fork: "fork" })

/** The step a request serves, carried in its id: `<commandId>#<step>`. A
 *  configure's id also carries what it set: `<commandId>#configure#<setting>=<value>`. */
type Step = "initialize" | "skills" | "config" | "thread" | "describe" | "history" | "prompt" | "steer" | "abort" | "compact" | "respond" | "configure"
const STEPS: readonly Step[] = ["initialize", "skills", "config", "thread", "describe", "history", "prompt", "steer", "abort", "compact", "respond", "configure"]

const idOf = (commandId: string, step: Step, setting?: { readonly id: string; readonly value: string }): string =>
  setting === undefined ? `${commandId}#${step}` : `${commandId}#${step}#${setting.id}=${encodeURIComponent(setting.value)}`

const parseId = (id: unknown): { commandId: string; step: Step; setting?: { id: string; value: string } } | undefined => {
  if (typeof id !== "string") return undefined
  const [commandId, step, rest] = id.split("#", 3) as [string, string | undefined, string | undefined]
  if (commandId === "" || step === undefined || !STEPS.includes(step as Step)) return undefined
  if (rest === undefined) return { commandId, step: step as Step }
  const equals = rest.indexOf("=")
  if (equals <= 0) return undefined
  return { commandId, step: step as Step, setting: { id: rest.slice(0, equals), value: decodeURIComponent(rest.slice(equals + 1)) } }
}

const call = (id: string, method: string, params?: Record<string, unknown>): Record<string, unknown> =>
  ({ id, method, ...(params === undefined ? {} : { params }) })

const notify = (method: string, params?: Record<string, unknown>): Record<string, unknown> =>
  ({ method, ...(params === undefined ? {} : { params }) })

/** What the adapter is built with: the launch facts a thread is started
 *  on, which `encode` needs and `command` cannot carry. Every one is an
 *  explicit choice: omitted, it is not sent, and the provider's own
 *  configuration decides. */
export type CodexTransportOptions = {
  /** Appended to the thread's developer instructions: how Tend is reached. */
  readonly guidance?: string
  readonly model?: string
  readonly effort?: string
  readonly approvalPolicy?: string
  readonly sandbox?: string
}

/** The cheap read that proves every line before it was consumed: the
 *  thread's own record, without its turns. */
const proof = (memo: CodexMemo, commandId: string, step: Step, setting?: { readonly id: string; readonly value: string }): Record<string, unknown> =>
  call(idOf(commandId, step, setting), "thread/read", { threadId: needThread(memo), includeTurns: false })

const needThread = (memo: CodexMemo): string =>
  memo.threadId ?? speakably("Codex has no thread yet: the describe probe starts one before anything else is asked.")

/** A prompt as the turn's input: the words, images as local files the
 *  program reads itself, other files named in the manifest the person's
 *  words end with. */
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
    manifest.push(`[Attached file "${attachment.name}" (${attachment.mimeType}, ${String(attachment.sizeBytes)} bytes) is saved at: ${attachment.path}]`)
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const text = manifest.length === 0
    ? words
    : [words, `${ATTACHMENT_MANIFEST_HEADER}\n${manifest.join("\n")}`].filter(part => part !== "").join("\n\n")
  return [...(text === "" ? [] : [{ type: "text", text, textElements: [] }]), ...images]
}

/** One `requestUserInput` question as the adapter remembered it: the
 *  provider's own stable id an answer names, its common kind, the exact
 *  option values a select takes, and whether the person's own words are
 *  allowed. */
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

/** The questions a stored ask remembers, whole: one unreadable question
 *  leaves the answer's mapping unknown, so the ask cannot be answered. */
const rememberedQuestions = (value: unknown): CodexQuestion[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined
  const questions = value.flatMap(entry => {
    const question = rememberedQuestion(entry)
    return question === undefined ? [] : [question]
  })
  return questions.length === value.length ? questions : undefined
}

/** What the ask's `detail` remembered of the program's request. */
type AskDetail = {
  readonly id: unknown
  readonly method: string
  readonly questions?: readonly CodexQuestion[]
  readonly decisions?: readonly string[]
  /** Why Tend could not show the program's `requestUserInput` group: the
   *  ask is the person's to decline, never Tend's (C7). */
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

/** The verdicts a permissions request takes, in Tend's words for the
 *  protocol's two grant scopes (`PermissionGrantScope`) and its refusal. */
const PERMISSION_GRANTS: NonNullable<ConversationAskRequest["options"]> = Object.freeze([
  { value: "turn", label: "Allow for this turn" },
  { value: "session", label: "Allow for this session", description: "Codex keeps these permissions for the rest of the session." },
  { value: "deny", label: "Deny" },
])

/** The profile the program asked for, as the protocol's granted profile: a
 *  `null` part (not asked for) is left out, every asked-for part is granted
 *  exactly as asked — Tend neither widens nor narrows it. */
const grantedProfileOf = (requested: unknown): Record<string, unknown> => {
  const profile = isRecord(requested) ? requested : {}
  return {
    ...(isRecord(profile.network) ? { network: profile.network } : {}),
    ...(isRecord(profile.fileSystem) ? { fileSystem: profile.fileSystem } : {}),
  }
}

/** The person's verdict as `PermissionsRequestApprovalResponse`: allow
 *  grants the requested profile for the turn or the session; a deny, a
 *  dismissal or words grant nothing. `strictAutoReview` is never set —
 *  that is the program's policy, not Tend's. */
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

/** One file-system sandbox entry as the line it prints. */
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

/** What a permissions request asks for, one line each: the network, the
 *  paths to read and write, the sandbox entries. */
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

/** One leaf answer as the program spells it: the exact option value a
 *  select names, or the person's own words where the question takes them. */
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

/** The desk's closed answer as the program's own reply. */
const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>): Record<string, unknown> => {
  const detail = askDetailOf(request.detail)
  const answer = request.answer
  if (detail.method === PERMISSIONS_METHOD) return reply(detail.id, grantOf(answer, request.detail))
  if (detail.method === ELICITATION_METHOD) {
    const result = elicitationResult(answer, request.detail)
    return reply(detail.id, { action: result.action, content: result.content ?? null, _meta: null })
  }
  if (detail.unrenderable !== undefined) {
    /* A group Tend could not show: the person's decline, on its id. */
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
  /* An approval: the verdict is one of the program's decisions. A
     dismissal, or words where a verdict was asked for (the program's
     decline carries none), declines — `cancel` would abort the whole
     turn, which is the abort verb's to do. */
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

/** The explicit selections the lane accepted through `configure`, bounded
 *  to its few known setting ids. Provider-reported facts never move here. */
const configuredOf = (memo: CodexMemo): CodexConfigured => memo.configured ?? {}

const effectiveModelOf = (memo: CodexMemo): string | undefined => configuredOf(memo).model ?? memo.facts.model

/** The turn-level settings a `turn/start` carries: the launch's own
 *  explicit options, and the explicit selections a `configure` accepted.
 *  Nothing the program reported about itself rides here — a policy or
 *  sandbox the provider chose stands, `never` included, and an omitted
 *  approval policy or sandbox stays omitted. */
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

/** The developer instructions a thread starts with: the person's own —
 *  what the program's configuration would give the thread — followed by
 *  Tend's guidance. Codex takes a thread's `developerInstructions` in place
 *  of the configured `developer_instructions`, never beside it, so Tend
 *  hands both, the person's first. */
export const codexDeveloperInstructionsOf = (configured: string | undefined, guidance: string): string =>
  configured === undefined || configured.trim() === "" ? guidance : `${configured}\n\n${guidance}`

/** What a thread is started or resumed with, Tend's guidance aside. */
const threadFactsOf = (options: CodexTransportOptions): Record<string, unknown> => ({
  ...(options.model === undefined ? {} : { model: options.model }),
  ...(options.approvalPolicy === undefined ? {} : { approvalPolicy: options.approvalPolicy }),
  ...(options.sandbox === undefined ? {} : { sandbox: options.sandbox }),
})

/** The step that reads the configuration a thread would wear, and the
 *  thread request itself, carry the thread the record names (if any): the
 *  configuration's answer resumes it, and a resume Codex declines is
 *  refused as a revive, from what Tend wrote. */
const RESUME_SETTING = "resume"

/** The thread request itself: a resume on the thread the record names, or a
 *  fresh start. */
const threadCall = (commandId: string, threadId: string | undefined, facts: Record<string, unknown>): Record<string, unknown> =>
  threadId === undefined
    ? call(idOf(commandId, "thread"), "thread/start", facts)
    : call(idOf(commandId, "thread", { id: RESUME_SETTING, value: threadId }), "thread/resume", { threadId, ...facts })

const describeStartup = (commandId: string, threadId: string | undefined, options: CodexTransportOptions): Record<string, unknown>[] => [
  ...(options.guidance === undefined
    ? [threadCall(commandId, threadId, threadFactsOf(options))]
    : [call(idOf(commandId, "config", threadId === undefined ? undefined : { id: RESUME_SETTING, value: threadId }), "config/read", { cwd: "." })]),
  call(idOf(commandId, "describe"), "model/list", {}),
]

/** JSON-RPC's answers for a request the server did not take in at all: a
 *  line it could not parse, a method it lacks, parameters it cannot read.
 *  A step refused with one of these was not understood — the build does
 *  not speak what Tend asked. Any other error is Codex's own reason. */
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
    else if (skills !== undefined) frames.push(call(idOf(commandId, "skills", named === undefined ? undefined : { id: RESUME_SETTING, value: named.threadId }), "skills/extraRoots/set", { extraRoots: [skillsFolderOf(skills)] }))
    else frames.push(...describeStartup(commandId, named?.threadId, options))
    return frames
  }
  const encode: ChildTransport["encode"] = (request, { commandId, memo: previous, resume, skills }) => {
    const memo = memoOf(previous)
    switch (request.kind) {
      case "prompt": {
        const threadId = needThread(memo)
        if (request.mode === "steer") {
          if (memo.turnId === undefined) speakably("Codex has no running turn to steer.")
          return [call(idOf(commandId, "steer"), "turn/steer", { threadId, input: inputOf(request), expectedTurnId: memo.turnId })]
        }
        return [call(idOf(commandId, "prompt"), "turn/start", { threadId, input: inputOf(request), ...turnFactsOf(memo, options) })]
      }
      case "abort":
        /* Nothing running is nothing to interrupt: accepted as done. */
        return memo.turnId === undefined ? [] : [call(idOf(commandId, "abort"), "turn/interrupt", { threadId: needThread(memo), turnId: memo.turnId })]
      case "respond":
        return [encodeAnswer(request), proof(memo, commandId, "respond")]
      case "configure":
        switch (request.setting) {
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

// ---------------------------------------------------------------------------
// What Codex says back — read tolerantly, folded through the memo.
// ---------------------------------------------------------------------------

type PartKind = "text" | "thinking" | "tool"

/** The explicit selections a `configure` accepted, bounded to the settings
 *  Tend sends per turn. A `null` service tier is an explicit reset. */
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
  readonly status: "idle" | "running"
  readonly busy?: string
  /** A compaction was asked for; the turn that starts next is it. */
  readonly compacting: boolean
  /** The streaming parts of the open turn, by item id. */
  readonly parts: Readonly<Record<string, { readonly part: number; readonly kind: PartKind }>>
  readonly nextPart: number
  /** The file changes of a `fileChange` item that started this turn —
   *  each change's kind and path, never its diff, so the memo weighs a
   *  turn and not a patch — for the approval that will name only the item. */
  readonly changes: Readonly<Record<string, readonly ChangeName[]>>
  /** A describe whose models answered before its thread did. */
  readonly describeWaiting?: string
  /** The requests this child raised that Tend refused, by turn: printed
   *  again from every `thread/read`, because the thread does not hold
   *  Tend's line and the settle re-read would otherwise drop it. Bounded. */
  readonly refusals: readonly { readonly turnId?: string; readonly text: string }[]
  /** The explicit settings Tend accepted; separate from what the program
   *  reported about itself, which stays in `facts` read-only. */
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
    /** The usage limit the program last reported. */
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

/** How many refusals the memo keeps; past it, the oldest is forgotten. */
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
  /* The program's reported policy is the value; every known policy is an
     option, `never` included, and one Tend does not label leads under its
     own name. Tend neither grants nor limits what the provider allows. */
  const policy = configured.approvalPolicy ?? facts.approvalPolicy
  const policies = APPROVAL_POLICIES.map(({ value, label, description }) => ({ value, label, description }))
  const leading = policy !== undefined && !policies.some(option => option.value === policy) ? [{ value: policy, label: policy }] : []
  settings.push({ id: RESERVED.permissionMode, label: "Approvals (next turn)", kind: "choice", ...(policy === undefined ? {} : { value: policy }), worn: true, options: [...leading, ...policies] })
  settings.push({ id: RESERVED.compact, label: "Compact the context", kind: "action" })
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

/** A `fileChange` item's changes as their kind and path alone — what the
 *  approval's message and the tool part name; the diff stays with the
 *  program (an approval carries no diff, and the memo is bounded). */
const changeNamesOf = (changes: readonly unknown[]): ChangeName[] =>
  changes.filter(isRecord).map(change => ({
    ...(typeof change.kind === "string" ? { kind: change.kind } : {}),
    ...(typeof change.path === "string" ? { path: change.path } : {}),
  }))

/** 'update /work/app/a.ts' — one change as the line it prints. */
const changeLineOf = (change: ChangeName): string => `${change.kind ?? "update"} ${change.path ?? "?"}`

const stateOf = (status: unknown): ToolPart["state"] =>
  status === "completed" ? "done" : status === "failed" || status === "declined" ? "failed" : "running"

/** A user input list as parts: the words, and one image part per image. */
const userPartsOf = (content: unknown): ConversationPart[] =>
  (Array.isArray(content) ? content.filter(isRecord) : []).flatMap((input): ConversationPart[] => {
    if (input.type === "text" && typeof input.text === "string" && input.text !== "") return [{ kind: "text", text: input.text }]
    if (input.type === "image" || input.type === "localImage") return [{ kind: "image" }]
    return []
  })

/** The tool part a thread item is, if it is one: its name, its input, how
 *  it ended, and its output. */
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

/** A thread item as the rows it prints, whole: the person's words, the
 *  agent's words, its reasoning, a tool as the call and its result, a
 *  compaction as its note. */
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
      /* The call as the agent's row, its result as the tool's — the two
         rows a call and its output are on every transcript Tend prints. */
      const call: ConversationItem = { role: "agent", parts: [toolBody(tool.callId, tool.name, tool.input, tool.state)], detail }
      const result: ConversationItem = { role: "tool", parts: [toolBody(tool.callId, tool.name, undefined, tool.state, { output: tool.output, detail: item })], detail }
      return [{ item: call, cursor: `${cursor}/call` }, ...(tool.state === "running" ? [] : [{ item: result, cursor }])]
    }
  }
}

/** One JSON-RPC id as the ask's request id: the server's own, as text. */
const requestIdOf = (id: unknown): string | undefined =>
  typeof id === "string" ? id : typeof id === "number" && Number.isFinite(id) ? String(id) : undefined

const DEFAULT_DECISIONS: readonly string[] = ["accept", "acceptForSession", "decline"]
const DECISION_LABELS: Readonly<Record<string, { label: string; description?: string }>> = {
  accept: { label: "Allow" },
  acceptForSession: { label: "Allow for this session", description: "Codex stops asking about this for the rest of the session." },
  decline: { label: "Deny" },
}

/** A decision as an option, in the program's own order. Decisions that
 *  carry an amendment the program proposed, and `cancel` (the turn's
 *  abort, which is the abort verb's), are not offered. */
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

/** One `requestUserInput` group, validated whole: an empty, overbound,
 *  duplicate-id or malformed group is refused outright, never filtered
 *  down to the questions Tend could read. Each question keeps the
 *  provider's own stable id, its words, its exact option labels and
 *  whether the person's own words are allowed. */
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

/** A request Tend serves, as the ask it became — a `requestUserInput`
 *  group Tend cannot ask whole is a decline-only ask, the person's;
 *  `undefined` is a method Tend does not serve at all. */
type AskAnswer = { readonly ask: ConversationAskRequest }

const askOfServerRequest = (memo: CodexMemo, id: unknown, requestId: string, method: string, params: Record<string, unknown>): AskAnswer | undefined => {
  const reason = stringOf(params.reason)
  switch (method) {
    case "item/commandExecution/requestApproval": {
      const { options, decisions } = decisionOptions(params.availableDecisions)
      const command = stringOf(params.command) ?? "(a command)"
      return { ask: {
        requestId,
        kind: "permission",
        title: params.kind === "writeStdin" ? "Write to a running command" : "Run a command",
        message: reason === undefined ? command : `${command}\n\n${reason}`,
        options,
        detail: { id, method, decisions, ...params },
      } }
    }
    case "item/fileChange/requestApproval": {
      const { options, decisions } = decisionOptions(undefined)
      const itemId = stringOf(params.itemId)
      const changes = itemId === undefined ? [] : memo.changes[itemId] ?? []
      const paths = changes.map(changeLineOf)
      const message = [paths.length === 0 ? "Codex wants to change files." : paths.join("\n"), ...(reason === undefined ? [] : [reason])].join("\n\n")
      return { ask: { requestId, kind: "permission", title: "Change files", message, options, detail: { id, method, decisions, changes, ...params } } }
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
        /* A group Tend cannot show is still the person's to decline. */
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

/** The program's own error shape for a request Tend does not serve:
 *  JSON-RPC's method-not-found, on the request's id. */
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
  if (outcome !== undefined) return { events: [{ kind: "request", ask: outcome.ask }], memo }
  const text = `Codex raised a ${method} request Tend does not answer; it was refused.`
  const turnId = stringOf(params.turnId) ?? memo.turnId
  return {
    events: [refusedNote(text, frame)],
    memo: { ...memo, refusals: [...(memo.refusals ?? []), { ...(turnId === undefined ? {} : { turnId }), text }].slice(-MAX_REFUSALS) },
    reply: [refusal(frame.id, `Tend does not serve ${method} requests.`)],
  }
}

/** The thread facts a `thread/start`, `thread/resume` or `thread/started`
 *  carries, folded into the memo. */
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

/** The events a moved thread identity earns: `resume` when the id or the
 *  rollout changed, and the description that now wears the thread's facts. */
/** The resume, when the thread or its rollout moved. */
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

/** The efforts the effective model offers — the configured one when the
 *  lane has an explicit selection, else the provider's reported model. */
const effortsOf = (memo: CodexMemo): readonly string[] | undefined => effortsOfModel(memo, effectiveModelOf(memo))

const decodeResponse = (memo: CodexMemo, frame: Record<string, unknown>, options: CodexTransportOptions): Fold => {
  const parsed = parseId(frame.id)
  if (parsed === undefined) return nothing(memo)
  const { commandId, step } = parsed
  if (isRecord(frame.error)) {
    const refused = stringOf(frame.error.message) ?? `Codex refused the ${step}.`
    /* Told apart by what Codex answered, never by the order its answers
       came in: a step of the describe after the handshake, refused with an
       error of Codex's own (a thread it cannot find, a configuration it
       cannot read), was understood and declined — so the refusal follows
       the description the handshake gave, and is the refusal's own
       sentence alone. A refused handshake, or a step refused as a method
       or parameters the build does not take, speaks no description: the
       build does not speak what Tend asked. */
    const understood = step !== "initialize" && memo.initialized && typeof frame.error.code === "number" && !NOT_UNDERSTOOD.includes(frame.error.code)
    const resumed = step === "thread" && parsed.setting?.id === RESUME_SETTING ? parsed.setting.value : undefined
    /* A configuration Tend could not read is one it could not keep: no
       thread is started that would replace the person's own developer
       instructions with Tend's alone. A thread Codex could not resume is
       not replaced by a new one behind the person's back: the record keeps
       naming it for the next try. */
    const message = step === "config"
      ? `Codex could not read its configuration, so Tend did not start a thread that would replace your developer instructions: ${refused}`
      : understood && resumed !== undefined
        ? `Codex could not resume its thread (${refused}); the conversation was not revived and its thread is kept for the next try.`
        : refused
    const said: ConversationEvent[] = [
      ...(understood ? [{ kind: "described" as const, program: descriptionOf(memo), commandId }] : []),
      { kind: "refused", commandId, message },
    ]
    /* A step of a describe refuses the whole describe; a describe waiting
       on this thread is answered too. */
    if (step === "initialize" || step === "skills" || step === "config" || step === "thread") {
      const waiting = memo.describeWaiting
      return { events: [...said, ...(waiting !== undefined && waiting !== commandId ? [{ kind: "refused" as const, commandId: waiting, message }] : [])], memo: { ...memo, describeWaiting: undefined } }
    }
    return { events: said, memo }
  }
  const result = isRecord(frame.result) ? frame.result : {}
  switch (step) {
    case "skills":
      return { events: [], memo, reply: describeStartup(commandId, parsed.setting?.id === RESUME_SETTING ? parsed.setting.value : undefined, options) }
    case "initialize": {
      const agent = stringOf(result.userAgent)
      return nothing({ ...memo, initialized: true, facts: { ...memo.facts, ...(typeof result.codexHome === "string" ? { codexHome: result.codexHome } : {}), ...(agent === undefined ? {} : { version: agent }) } })
    }
    case "config": {
      /* The configuration the thread would wear: its own developer
         instructions go first, Tend's after, and the thread starts — or
         resumes the one the step named — with both. */
      const config = isRecord(result.config) ? result.config : {}
      const configured = stringOf(config.developer_instructions)
      const guidance = options.guidance ?? ""
      const threadId = parsed.setting?.id === RESUME_SETTING ? parsed.setting.value : undefined
      return {
        events: [],
        memo,
        reply: [threadCall(commandId, threadId, { developerInstructions: codexDeveloperInstructionsOf(configured, guidance), ...threadFactsOf(options) })],
      }
    }
    case "thread": {
      /* The describe speaks its description once, when it is whole: with
         the models in, now, on the describe's own id; without them, the
         models' answer will. A description spoken before a step is in
         would read as Codex having understood a step it may yet refuse. */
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
        /* The models answered before the thread: the describe is described
           and acknowledged when the thread is, and says nothing until then. */
        return { events: [], memo: { ...next, describeWaiting: commandId } }
      }
      return { events: [{ kind: "described", program: descriptionOf(next), commandId }, { kind: "accepted", commandId }], memo: next }
    }
    case "history": {
      const thread = isRecord(result.thread) ? result.thread : {}
      const turns = Array.isArray(thread.turns) ? thread.turns.filter(isRecord) : []
      /* Every turn's items as rows; a turn that was interrupted or failed
         ends on the note the live fold printed for it. */
      const items = turns.flatMap(turn => {
        const turnId = stringOf(turn.id)
        const rows = (Array.isArray(turn.items) ? turn.items.filter(isRecord) : []).flatMap(item => rowsOfItem(item, turnId))
        const ending = turnEndingOf(turn)
        /* Tend's own lines on this turn — the requests it refused — which
           the thread does not hold. */
        const refused = (memo.refusals ?? []).filter(refusal => refusal.turnId !== undefined && refusal.turnId === turnId)
          .map((refusal, index) => ({ item: { role: "note" as const, parts: [{ kind: "note" as const, text: refusal.text, note: "system" as const }] }, cursor: `${turnId ?? "turn"}/refused/${String(index)}` }))
        return [...rows, ...refused, ...(ending === undefined ? [] : [{ item: ending, cursor: `${turnId ?? "turn"}/${String(turn.status)}` }])]
      })
      return { events: [{ kind: "history", items, commandId }, { kind: "accepted", commandId }], memo }
    }
    case "configure": {
      const setting = parsed.setting
      if (setting === undefined) return { events: [{ kind: "accepted", commandId }], memo }
      /* The accepted value lives in `configured`, never in the
         provider-reported `facts`: the program still reports what it
         reports, and a blank service tier is an explicit reset to `null`. */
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
    case "prompt":
    case "steer":
    case "abort":
    case "respond":
      return { events: [{ kind: "accepted", commandId }], memo }
  }
}

const turnOf = (params: Record<string, unknown>): Record<string, unknown> => (isRecord(params.turn) ? params.turn : {})

/** The note a turn ends on when it did not complete: an interruption's
 *  mark, or the program's own error. A completed turn ends on nothing. */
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

/** A rate-limit snapshot's fullest window, as Tend's usage limit: used up
 *  at 100 percent. A sparse update naming no window reports nothing. */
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

/** A turn that failed on the usage limit, as that limit exhausted: the
 *  window and reset the program last reported, in the error's own words. */
const exhaustionOf = (memo: CodexMemo, turn: Record<string, unknown>): UsageLimit | undefined => {
  const error = isRecord(turn.error) ? turn.error : {}
  if (error.codexErrorInfo !== USAGE_LIMIT_EXCEEDED) return undefined
  const standing = memo.facts.limit ?? NO_LIMIT_REPORTED
  return {
    window: standing.window,
    ...(standing.resetsAt === undefined ? {} : { resetsAt: standing.resetsAt }),
    exhausted: true,
    detail: stringOf(error.message) ?? limitReachedDetailOf("Codex", standing.window),
  }
}

const decodeNotification = (memo: CodexMemo, method: string, params: Record<string, unknown>): Fold => {
  switch (method) {
    case "thread/started": {
      /* The first thread is the one the describe asked for, and its answer
         carries the same thread: the describe folds it from there, whole,
         so a thread in before its answer never lets the models' answer
         describe the program ahead of it. */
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
        parts: {},
        nextPart: 0,
        changes: {},
      }
      return { events: [statusEvent(next)], memo: next }
    }
    case "turn/completed": {
      const turn = turnOf(params)
      const ending = turnEndingOf(turn)
      const exhausted = exhaustionOf(memo, turn)
      const next: CodexMemo = { ...memo, status: "idle", busy: undefined, compacting: false, turnId: undefined, parts: {}, nextPart: 0, changes: {} }
      return {
        events: [
          ...(ending === undefined ? [] : [{ kind: "item" as const, item: ending }]),
          ...(exhausted === undefined ? [] : [{ kind: "limit" as const, limit: exhausted, isTurnRefused: true }]),
          statusEvent(next),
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
    /* A method with an id is the server asking (even an id it left null,
       which is a question Tend cannot answer); without one, telling. */
    if ("id" in frame) return decodeServerRequest(memo, frame)
    return decodeNotification(memo, method, isRecord(frame.params) ? frame.params : {})
  }
  if (frame.id !== undefined && ("result" in frame || "error" in frame)) return decodeResponse(memo, frame, options)
  return nothing(memo)
}

// ---------------------------------------------------------------------------
// The transcript at rest: Codex's own rollout file, in file order.
// ---------------------------------------------------------------------------

type Line = Record<string, unknown>

/** The user messages the program writes for itself, by the tag each is
 *  wrapped in (`codex-rs/core`: `environment_context.rs`,
 *  `user_instructions.rs`): a closed list, so a person's own message that
 *  happens to be one XML element still prints. A tag a later build adds is
 *  on the unrecorded list (`docs/agents/codex.md`). */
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

/** One rollout line as the rows it prints. Tool calls print running until
 *  their output line names them done, which `select` resolves. */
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

/** The rows of a rollout file, in file order; a call whose output landed
 *  prints done (or failed) rather than running. */
export const codexTranscriptRowsOf = (lines: readonly unknown[]): { item: ConversationItem; cursor: string }[] => {
  const rows = lines.filter(isRecord).flatMap((line, index) => rowsOfLine(line, index))
  /* A call names its tool and its output names how it ended; each row
     learns the other's fact. */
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

// ---------------------------------------------------------------------------

/** Codex's transport, whole. Pure: the same frame and memo always answer the
 *  same events, memo and reply; no clock is read. */
export const codexTransport = (options: CodexTransportOptions = {}): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  /* `steer` speaks into the running turn (`turn/steer`); a plain prompt
     mid-turn is the program's to refuse or queue, so mail waits for the
     settle. */
  modes: [{ id: "steer", label: "Steer" }],
  probe: [{ kind: "describe" as const }] as const,
  memo0: CODEX_MEMO0,
  transcript: {
    file: codexRolloutFileOf,
    select: selectOf(codexTranscriptRowsOf),
  },
  encode: encodeWith(options),
  decode: decodeWith(options),
})
