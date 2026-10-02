/**
 * Claude Code's transport (AG-01, the second program through SDK-03): every
 * word of Claude Code's stream-json protocol Tend speaks or hears, written
 * down once, here, as a pure `ChildTransport`. `encode` turns Tend's verbs
 * into the lines `claude -p --input-format stream-json` reads — user
 * messages and `control_request`s — and `decode` folds the lines it prints
 * into Tend's `ConversationEvent`s.
 *
 * Claude Code's shapes are typed locally, on purpose. `@anthropic-ai/claude-
 * agent-sdk` ships TypeScript for this very wire; importing it would let a
 * vendor upgrade reach into Tend's type graph (`bun run check-deps` exists
 * to stop exactly that closure). This adapter types what it sends exactly
 * and reads what arrives tolerantly: the program volunteers frames in no
 * published schema (`active_goal`, `autocompact_state`, `thinking_tokens`,
 * the `task_*` family), and those yield no events. `rate_limit_event` is
 * the one volunteered frame read: its `status` is a usage limit's.
 *
 * Every line here is pinned to recordings of the installed binary (claude
 * 2.1.273, `claude-code-transport.fixtures.ts`, tested in
 * `claude-code-transport.test.ts`), which settled these conventions:
 *
 * - **Approvals ride the same pipe.** `--permission-prompt-tool stdio` (and
 *   `--permission-prompts host`, its default) makes a tool approval a
 *   `control_request {subtype: "can_use_tool"}` on stdout, blocking the tool
 *   with no timeout of its own. It becomes a Tend `request` of kind
 *   `permission` whose verdicts are the program's own — allow; when the
 *   program suggests a rule, allow and stop asking this session (the rule
 *   goes back as `updatedPermissions` with every destination rewritten to
 *   `session`, so nothing is saved) and, when a suggestion names a settings
 *   file, allow and save the rule (sent back as suggested: the program
 *   writes it where it said, the working directory's
 *   `.claude/settings.local.json` for `localSettings`, and the option says
 *   which rule and which file). An ask the program marks
 *   `suppress_always_allow_rule` (its suggestion would allow the whole
 *   tool) offers neither rule verdict, as the program asks of its hosts;
 *   deny (a `deny` with the person's words, which the model reads as the
 *   tool's error) — and the desk's answer goes back as the `control_response`
 *   verdict. `AskUserQuestion` is the one tool whose approval IS the
 *   question: one question is a `select` (its options, the person's own
 *   words allowed); several are one `questions` ask, each carrying its own
 *   id, options, freeform and multi-select, and a malformed, duplicate or
 *   overbound group is never filtered: it is a decline-only ask the person
 *   answers, never a refusal of Tend's. The answer rides the tool's
 *   `updatedInput.answers`, keyed by the question's own words exactly once
 *   each, one string per question (a multi-select's labels joined with
 *   ", ", the program's own schema), which the program hands the model as
 *   the tool's result. A subagent's approval
 *   arrives on the same pipe with no `parent_tool_use_id` on the frame (the
 *   request carries the subagent's `agent_id`) and is the same ask. The
 *   program's permission policy is its own: Tend offers the modes the
 *   program documents — a bypass mode included — and relays the exact value
 *   it is given. An MCP server's `elicitation` control request is the
 *   shared elicitation ask (`transport-helpers.ts`) and its answer the MCP
 *   result — the person's, never Tend's. A control request this adapter
 *   does not serve (`hook_callback`, `mcp_message`, anything the program
 *   adds later) is
 *   answered at once with
 *   the program's own error-shaped `control_response` — which it treats as
 *   "no opinion" — and printed on the transcript, never left blocking in
 *   silence. `request_user_dialog` is not among them by the program's own
 *   rule: it is sent only to a host that declared `supportedDialogKinds` at
 *   `initialize`, which Tend never does.
 * - **A request is proven, never assumed.** Claude Code acknowledges a
 *   `control_request` by its `request_id` and a user message not at all, so
 *   a prompt, and the answer to an ask, are followed by one cheap
 *   `initialize` control request carrying `<commandId>#<verb>`: stdin is
 *   read in order, its answer proves the line before it was consumed, and
 *   that proof is all `decode` says of it (pi's convention, kept). Every
 *   control request Tend sends carries `<commandId>#<verb>` so `decode`
 *   files the answer under the verb that asked — a `describe`'s answer is
 *   `described` with the command id; a `configure`'s success is the
 *   program's facts moving.
 * - **Identity is a session id and a working directory.** `command` mints a
 *   session id for a first launch (`--session-id`) and resumes the one the
 *   program last named (`--resume`, recorded: the resumed process speaks
 *   the same id at `init`, appends to the same file, and its first line
 *   chains on the leaf the earlier process left); `system/init` speaks both
 *   the id and the cwd, which ride `resume`. The program keeps its home
 *   where the captured environment names it — an explicit
 *   `CLAUDE_CONFIG_DIR`, else `HOME/.claude` — and its own transcript lands
 *   at `<config>/projects/<cwd slug>/<session id>.jsonl`, declared as the
 *   session's one read root and read there: at rest, and at every settle of
 *   a standing child, because the program has no read command. A legacy
 *   conversation that kept its home inside the state directory before that
 *   root was declared is still read from `<stateDir>/claude/...`.
 * - **The memo weighs a turn, never a transcript.** It keeps the streaming
 *   parts by block index, the running tools by id, the facts `describe`
 *   folds, and whether a compaction boundary just passed; never a tool's
 *   output or the program's words.
 */

import type {
  AgentModelCatalogRow,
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
} from "./index"
import { join, resolve } from "node:path"
import { ATTACHMENT_MANIFEST_HEADER } from "../../protocol/src/conversation-pages"
import { elicitationAsk, elicitationResult, isRecord, numberOf, selectOf, speakably, stringOf, textBlocksOf as textOf, tokensOf, toolBody, UNNAMED_LIMIT_WINDOW, usageLimitOf, withoutKey, type ToolPart } from "./transport-helpers"

// A no-prompt catalog connection uses the same initialization control frame
// as `describe`, but it belongs to no conversation and carries no session id.
const CATALOG_REQUEST_ID = "tend-model-catalog"
const CATALOG_ROWS_MAX = 512
const catalogUnavailable = () => new Error("The model catalog is unavailable; retry shortly.")
const catalogText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.length > 0 && value.length <= max && !/[\x00-\x1f\x7f]/.test(value)

export const claudeCatalogRequest = (): Record<string, unknown> => ({
  type: "control_request", request_id: CATALOG_REQUEST_ID, request: { subtype: "initialize" },
})

/** Claude Code's alias for whatever model Claude Code picks itself. */
const CLAUDE_CODE_PICKS = "default"

type ClaudeModel = { readonly value: string; readonly label: string; readonly description?: string; readonly resolved?: string }

/** A Claude model id in words: `claude-opus-4-8` is `Opus 4.8`,
 *  `claude-haiku-4-5-20251001` is `Haiku 4.5`. Any other spelling is its
 *  own name. */
const modelNameOf = (id: string): string => {
  const parts = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (parts === null) return id
  const [, family = "", major = "", minor] = parts
  const version = minor === undefined ? major : `${major}.${minor}`
  return `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version}`
}

/** One offered model, named in words: the program's display name, unless
 *  that name is only the id again — then the name its id spells. */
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

/** Claude Code's own pick, named by the model it resolves to. */
const pickedLabelOf = (model: ClaudeModel): string =>
  model.resolved === undefined ? "Claude Code's default" : `${modelNameOf(model.resolved)} (Claude Code's default)`

/** The models as a menu offers them, in the program's order. Claude Code's
 *  own pick reads as the model it resolves to, and leaves the menu when
 *  another row already offers that model. */
const modelMenuOf = (models: readonly ClaudeModel[]): ClaudeModel[] => {
  const isOfferedElsewhere = (pick: ClaudeModel) =>
    pick.resolved !== undefined && models.some(model => model.value !== CLAUDE_CODE_PICKS && model.resolved === pick.resolved)
  return models.flatMap(model => {
    if (model.value !== CLAUDE_CODE_PICKS) return [model]
    return isOfferedElsewhere(model) ? [] : [{ ...model, label: pickedLabelOf(model) }]
  })
}

/** The offered models from one matching initialize answer, named as a menu
 *  names them. Claude can list them before sign-in, so this makes no
 *  account-entitlement assertion. */
export const claudeModelRows = (models: unknown): AgentModelCatalogRow[] => {
  if (!Array.isArray(models) || models.length === 0 || models.length > CATALOG_ROWS_MAX) throw catalogUnavailable()
  const offered: ClaudeModel[] = []
  const seen = new Set<string>()
  for (const raw of models) {
    if (!isRecord(raw) || !catalogText(raw.value, 4096) ||
      !catalogText(raw.displayName, 200) || seen.has(raw.value)) throw catalogUnavailable()
    seen.add(raw.value)
    offered.push(claudeModelOf({ ...raw, value: raw.value }))
  }
  return modelMenuOf(offered).map(model => ({ value: model.value, name: model.label }))
}

export const claudeCatalogRowsFromFrame = (frame: unknown): AgentModelCatalogRow[] => {
  if (!isRecord(frame) || frame.type !== "control_response" || !isRecord(frame.response)) throw catalogUnavailable()
  const envelope = frame.response
  if (envelope.request_id !== CATALOG_REQUEST_ID || envelope.subtype !== "success" || !isRecord(envelope.response)) throw catalogUnavailable()
  return claudeModelRows(envelope.response.models)
}

// ---------------------------------------------------------------------------
// Where the program keeps its state — its captured home, and the state
// directory Tend owns.
// ---------------------------------------------------------------------------

/** The program's home a legacy conversation kept inside its state directory.
 *  A session written since keeps its home where its captured environment
 *  names it: an explicit `CLAUDE_CONFIG_DIR`, else `HOME/.claude`. */
export const CLAUDE_HOME = "claude"

/** What the program names as its identity, spoken through `resume`. A record
 *  written while the home was private carries `configDir`: the exact
 *  `CLAUDE_CONFIG_DIR` that incarnation ran with, so a revive points the
 *  child back at the home its transcript lives under. */
export type ClaudeResume = { readonly sessionId: string; readonly cwd: string; readonly configDir?: string }

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const claudeResumeOf = (resume: unknown): ClaudeResume | undefined => {
  if (!isRecord(resume) || typeof resume.sessionId !== "string" || !SESSION_ID.test(resume.sessionId)) return undefined
  if (typeof resume.cwd !== "string" || resume.cwd === "") return undefined
  const configDir = typeof resume.configDir === "string" && resume.configDir !== "" ? resume.configDir : undefined
  return { sessionId: resume.sessionId, cwd: resume.cwd, ...(configDir === undefined ? {} : { configDir }) }
}

/** The longest sanitised working directory Claude Code names a project
 *  directory by whole; a longer one is cut here and suffixed with a hash. */
const CLAUDE_PROJECT_SLUG_MAX = 200

/** The 32-bit string hash Claude Code suffixes a cut project name with:
 *  `(h << 5) - h + charCode`, over UTF-16 code units, wrapped to 32 bits. */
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

/** A project directory name Claude Code takes from
 *  `CLAUDE_CODE_PROJECT_DIR_NAME`: a plain name that is not a reserved
 *  device name. */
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

/** Whether a captured environment names a home at all — an explicit
 *  `CLAUDE_CONFIG_DIR`, else `HOME`. Nothing else is read. */
export const hasClaudeHome = (environment: Readonly<Record<string, string>>): boolean => {
  const explicit = environment.CLAUDE_CONFIG_DIR
  if (explicit !== undefined && explicit !== "") return true
  const home = environment.HOME
  return home !== undefined && home !== ""
}

/** The directory `CLAUDE_CONFIG_DIR` names for a child, resolved the way the
 *  child resolves it: an explicit non-empty `CLAUDE_CONFIG_DIR` wins, else
 *  `HOME/.claude`, each relative value against the canonical working
 *  directory. Pure: it reads the environment it is handed, never the
 *  process's. */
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

// ---------------------------------------------------------------------------
// What Tend says to Claude Code — exact.
// ---------------------------------------------------------------------------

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

/** The verb a control request serves, carried in its `request_id` so
 *  `decode` can file the answer: `<commandId>#<verb>`. */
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

/** The cheap read that proves every line before it was consumed. */
const proof = (commandId: string, verb: Verb): Record<string, unknown> => control(commandId, verb, { subtype: "initialize" })

type ContentBlock = Record<string, unknown>

/** A prompt as one stream-json user message: the words, images inlined as
 *  base64 blocks, other files named in the manifest the person's words end
 *  with. */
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
    manifest.push(`[Attached file "${attachment.name}" (${attachment.mimeType}, ${String(attachment.sizeBytes)} bytes) is saved at: ${attachment.path}]`)
  }
  const words = request.message === "" && images.length > 0 ? "Please inspect the attached files." : request.message
  const text = manifest.length === 0
    ? words
    : [words, `${ATTACHMENT_MANIFEST_HEADER}\n${manifest.join("\n")}`].filter(part => part !== "").join("\n\n")
  const content = images.length === 0 ? text : [{ type: "text", text }, ...images]
  return [{ type: "user", message: { role: "user", content } }, proof(commandId, "prompt")]
}

/** One AskUserQuestion question as the adapter remembers it: the
 *  adapter-local id an answer names, the provider's own words (the native
 *  `answers` key), and whether it takes several labels. */
type ClaudeQuestion = {
  readonly id: string
  readonly question: string
  readonly multiSelect?: boolean
}

/** What the ask's `detail` remembered of the program's request. */
type AskDetail = {
  readonly request_id: string
  readonly input?: unknown
  readonly questions?: readonly ClaudeQuestion[]
  readonly suggestions?: readonly unknown[]
  /** The program said this ask offers no rule to keep or save
   *  (`suppress_always_allow_rule`): only allow and deny answer it. */
  readonly ruleSuppressed?: true
  /** Why Tend could not show the program's AskUserQuestion: the ask is
   *  the person's to decline, never Tend's (C7). */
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

/** One leaf answer as the provider spells it: always one string. The
 *  program's `answers` map takes a string per question, and a question
 *  that takes several has them joined with ", " — the program's own
 *  convention, so a label with a comma in it reads as the program reads it. */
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

/** The desk's closed answer as the program's own verdict. */
const encodeAnswer = (request: Extract<ConversationRequest, { kind: "respond" }>): Record<string, unknown> => {
  const detail = askDetailOf(request.detail)
  const answer = request.answer
  const id = detail.request_id
  /* An MCP server's elicitation: the MCP result, which the program hands
     the server unchanged. */
  if (isRecord(request.detail) && request.detail.subtype === ELICITATION) {
    const result = elicitationResult(answer, request.detail)
    return verdict(id, { action: result.action, ...(result.content === undefined ? {} : { content: result.content }) })
  }
  if (detail.unrenderable !== undefined) {
    /* A question Tend could not show: the person's decline, in words the
       model reads as the tool's answer. */
    if (answer.kind === "cancelled" || (answer.kind === "choice" && answer.value === "decline")) {
      return deny(id, `The person declined a question Tend could not show them (${detail.unrenderable}).`)
    }
    return speakably("Tend cannot show this question; decline it.")
  }
  if (answer.kind === "cancelled") return deny(id, "The person dismissed the request without answering it.")
  if (detail.questions !== undefined) {
    /* AskUserQuestion: the approval carries the answers, one per question,
       under the question's own words. One question is a leaf answer; a
       group names each question's id exactly once — no replication, no
       missing or unknown id. */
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
      /* The rule the program suggested, kept to this session: every
         destination is rewritten to "session", so no settings file changes. */
      return verdict(id, { behavior: "allow", ...(detail.suggestions === undefined ? {} : { updatedPermissions: detail.suggestions.map(sessionOnly) }) })
    case "allow-always":
      /* The rule the program itself suggested, saved where it said — the
         option's own words named the file. */
      return verdict(id, { behavior: "allow", ...(detail.suggestions === undefined ? {} : { updatedPermissions: detail.suggestions }) })
    case "deny":
      return deny(id, "The person declined this request.")
    default:
      return speakably(`Claude Code's approval takes allow, allow-session, allow-always or deny, not "${answer.value}".`)
  }
}

/** A model as the `model` setting's value: Claude Code takes an alias or a
 *  full name; a provider prefix (`anthropic/sonnet`, the spawn's own
 *  spelling) is dropped. */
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
          /* The program's own slash command, sent as the person would type
             it; the prompt's proof read acknowledges it. */
          return [{ type: "user", message: { role: "user", content: "/compact" } }, proof(commandId, "prompt")]
        case RESERVED.effort:
          return speakably("Claude Code takes its effort at launch (claudeCode({ effort })), not mid-conversation.")
        case RESERVED.fork:
          return speakably("Claude Code has no fork: a branch is a new conversation.")
        default:
          return speakably(`Claude Code has no setting "${request.setting}".`)
      }
    case "describe":
      return [control(commandId, "describe", { subtype: "initialize" })]
    case "history":
      /* No live read: the standing child's transcript is its own file,
         read by the daemon (`liveHistory: "transcript"`). */
      return []
    case "probe":
      return request.probe.kind === "describe"
        ? encode(request.probe, { commandId })
        : speakably("Claude Code's transcript is read from its file; there is no history read to probe.")
  }
}

// ---------------------------------------------------------------------------
// What Claude Code says back — read tolerantly, folded through the memo.
// ---------------------------------------------------------------------------

type PartKind = "text" | "thinking" | "tool"

export type ClaudeMemo = {
  readonly status: "idle" | "running"
  readonly busy?: string
  /** The streaming message's parts by content block index — forgotten once
   *  the block's own `assistant` frame spoke it whole. */
  readonly parts: Readonly<Record<string, PartKind>>
  /** Tools called and not yet resulted, by tool-use id: their names, for
   *  the result item. */
  readonly tools: Readonly<Record<string, string>>
  /** A compaction boundary passed; the next user text is its summary. */
  readonly compacted: boolean
  /** The hand line, so a settle does not repeat it. */
  readonly statusLine: string | null
  readonly facts: {
    readonly sessionId?: string
    readonly cwd?: string
    readonly version?: string
    readonly model?: string
    /** The model the child was launched on (`--model`): a fact of the argv
     *  until the program names what runs (its next init) or accepts a
     *  `set_model` — the worn model a revive re-applies over the launch's,
     *  which answers nothing, so the fact leaves and the init names the
     *  next. Seeded into the first memo by `claudeCodeTransport({ model })`,
     *  so the description wears it from the first describe. */
    readonly launchModel?: string
    /** The effort the child was launched at (`--effort`): a fact of the
     *  argv, which no frame ever names — seeded into the first memo by
     *  `claudeCodeTransport({ effort })`, so the description wears it from
     *  the first describe. Absent when the launch named none: nothing is
     *  guessed for it. */
    readonly effort?: string
    readonly permissionMode?: string
    readonly outputStyle?: string
    readonly outputStyles?: readonly string[]
    readonly models?: readonly ClaudeModel[]
    readonly commands?: readonly { readonly id: string; readonly label: string; readonly description?: string }[]
    readonly cost?: number
    /** The context the last message carried, and the window of the model
     *  that carried it. */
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
  statusLine: null,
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

/** The `model` setting's value for what the program says it runs — else
 *  what it was launched on: the option whose value or resolved name it is,
 *  else the name itself. */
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
    const options = menu.map(model => ({ value: model.value, label: model.label, ...(model.description === undefined ? {} : { description: model.description }) }))
    const current = modelValue !== undefined && !options.some(option => option.value === modelValue) ? [{ value: modelValue, label: modelNameOf(modelValue) }] : []
    settings.push({ id: RESERVED.model, label: "Model", kind: "choice", ...(modelValue === undefined ? {} : { value: modelValue }), worn: true, options: [...current, ...options] })
  }
  /* The launch's effort, as a fact the line reads and no picker offers: a
     change is refused at `configure` (the program takes it at launch). */
  if (facts.effort !== undefined) settings.push({ id: RESERVED.effort, label: "Effort", kind: "text", value: facts.effort })
  const mode = facts.permissionMode
  const modes = PERMISSION_MODES.map(({ value, label, description }) => ({ value, label, description }))
  /* A current mode the documented list does not carry leads under its own
     name: the provider's reported mode stays visible and selectable. */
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

/** The parts of an assistant message's content blocks. A thinking block
 *  the program redacted to nothing is not a part. */
const agentPartsOf = (content: unknown, ended: Readonly<Record<string, ToolPart["state"]>> = {}): ConversationPart[] =>
  (Array.isArray(content) ? content.filter(isRecord) : []).flatMap((block): ConversationPart[] => {
    if (block.type === "text" && typeof block.text === "string") return [{ kind: "text", text: block.text }]
    if (block.type === "thinking") return typeof block.thinking === "string" && block.thinking !== "" ? [{ kind: "thinking", text: block.thinking }] : []
    if (block.type === "tool_use" && typeof block.id === "string") {
      return [toolBody(block.id, stringOf(block.name) ?? "tool", block.input, ended[block.id] ?? "running")]
    }
    return []
  })

const INTERRUPTED = "[Request interrupted by user]"
/** The program's own local-command echoes, never a person's words. */
const isLocalCommandEcho = (text: string): boolean => /^\s*<(command-name|local-command-stdout|local-command-stderr|local-command-caveat)>/.test(text)

/** A user message as items: the person's words (with their images), or
 *  the tool results the program fed itself, or an interruption's mark. */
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

const toolResultsOf = (message: Record<string, unknown>, names: Readonly<Record<string, string>>, detail: unknown): ToolPart[] => {
  const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
  return blocks.flatMap((block): ToolPart[] => {
    if (block.type !== "tool_result" || typeof block.tool_use_id !== "string") return []
    return [toolBody(block.tool_use_id, names[block.tool_use_id] ?? "tool", undefined, block.is_error === true ? "failed" : "done", {
      output: textOf(block.content),
      ...(detail === undefined ? {} : { detail }),
    })]
  })
}

const at = (frame: Record<string, unknown>): { at?: string } => (typeof frame.timestamp === "string" ? { at: frame.timestamp } : {})
const cursorOf = (frame: Record<string, unknown>): { cursor?: string } => (typeof frame.uuid === "string" ? { cursor: frame.uuid } : {})

/** Where Claude Code saves a suggested rule, by the destination it names
 *  (its `PermissionUpdateDestination`); `session` and `cliArg` save
 *  nothing. */
const SAVED_DESTINATIONS: Readonly<Record<string, string>> = Object.freeze({
  localSettings: ".claude/settings.local.json in the working directory",
  projectSettings: ".claude/settings.json in the working directory",
  userSettings: "your user settings (~/.claude/settings.json)",
})

/** A suggestion kept to this session: its destination rewritten. */
const sessionOnly = (suggestion: unknown): unknown =>
  isRecord(suggestion) && typeof suggestion.destination === "string" ? { ...suggestion, destination: "session" } : suggestion

/** One permission rule as Claude Code spells it: `Tool(content)`, or the
 *  bare tool name when the rule covers every use of the tool. */
const ruleWordsOf = (rule: unknown): string | undefined => {
  if (!isRecord(rule) || typeof rule.toolName !== "string") return undefined
  return typeof rule.ruleContent === "string" && rule.ruleContent !== ""
    ? `${rule.toolName}(${rule.ruleContent})`
    : `${rule.toolName} (every use)`
}

/** What one suggested update does, in words the card can show whole: the
 *  rules it adds, the mode it sets, the directories it opens. */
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

/** The suggested rules as the option names them, so the person sees what
 *  one press keeps or saves. */
const suggestedWords = (suggestions: readonly unknown[]): string => {
  const words = suggestions.flatMap(suggestion => suggestionWordsOf(suggestion) ?? [])
  return words.length === 0 ? "the rule Claude Code suggests" : `the rule Claude Code suggests (${words.join("; ")})`
}

/** A verdict as an option: the program's suggestions decide whether
 *  "allow and stop asking" is one of them, and the files they name
 *  whether "allow and save the rule" is — labelled with the rule and where
 *  it goes. When the program marks the ask `suppress_always_allow_rule`
 *  (its suggested rule would allow the whole tool, broader than this one
 *  use) neither is offered: the program's own policy says so, and Tend
 *  keeps it. */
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

/** One line about the tool's input, for the card. */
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

/** One provider question group, validated whole: a malformed, duplicate or
 *  overbound group is not asked (the person declines it), never filtered down to the
 *  questions Tend could read. Each question gets a stable adapter-local id
 *  and keeps its header, words, options, descriptions, freeform and
 *  multi-select. */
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

/** An AskUserQuestion is Tend's common ask, or — when the group cannot be
 *  asked whole — the reason, which becomes a decline-only ask for the
 *  person. Everything else is a permission. */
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
  /* A legacy record's private home rides its resume as `configDir`, which
     the program's init never names: the same session keeps it, so the next
     revive still points the child at the home its transcript lives under. */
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

const decodeSystem = (memo: ClaudeMemo, frame: Record<string, unknown>, launched: ClaudeResume | undefined): Fold => {
  switch (frame.subtype) {
    case "init":
      return decodeInit(memo, frame, launched)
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

/** The context a message carried: every input token, cached or not. */
const contextOf = (usage: Record<string, unknown>): number =>
  (numberOf(usage.input_tokens) ?? 0) + (numberOf(usage.cache_creation_input_tokens) ?? 0) + (numberOf(usage.cache_read_input_tokens) ?? 0)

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
      const open = (kind: PartKind, body: ConversationPart, tools = memo.tools): Fold => ({
        events: [{ kind: "delta", delta: { part: index, op: "open", body } }],
        memo: { ...memo, parts: { ...memo.parts, [key]: kind }, tools },
      })
      if (block.type === "text") return open("text", { kind: "text", text: stringOf(block.text) ?? "" })
      if (block.type === "thinking") return open("thinking", { kind: "thinking", text: stringOf(block.thinking) ?? "" })
      if (block.type === "tool_use" && typeof block.id === "string") {
        const name = stringOf(block.name) ?? "tool"
        return open("tool", toolBody(block.id, name, undefined, "running"), { ...memo.tools, [block.id]: name })
      }
      return nothing(memo)
    }
    case "content_block_delta": {
      const delta = isRecord(event.delta) ? event.delta : undefined
      if (index === undefined || key === undefined || delta === undefined) return nothing(memo)
      const kind = memo.parts[key]
      const text = delta.type === "text_delta" ? stringOf(delta.text) : delta.type === "thinking_delta" ? stringOf(delta.thinking) : undefined
      /* A tool's input streams as JSON fragments and lands whole on the
         block's own `assistant` frame; a paint on nothing is not an event. */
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

/** One `assistant` frame: one content block, spoken whole. Its streaming
 *  part is forgotten, so the block's `content_block_stop` paints nothing
 *  over an item the transcript already owns. */
const decodeAssistant = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const message = isRecord(frame.message) ? frame.message : undefined
  if (message === undefined) return nothing(memo)
  const events: ConversationEvent[] = []
  let next: ClaudeMemo = memo.status === "running" ? memo : { ...memo, status: "running" }
  if (next !== memo) events.push(statusEvent(next))
  if (frame.is_api_error_message === true || typeof frame.error === "string") {
    const text = textOf(message.content) || stringOf(frame.error) || "Claude Code reported an error."
    events.push({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], ...at(frame), detail: frame }, ...cursorOf(frame) })
    return { events, memo: next }
  }
  const blocks = Array.isArray(message.content) ? message.content.filter(isRecord) : []
  const parts = agentPartsOf(message.content)
  const tools = blocks.reduce<Record<string, string>>((named, block) =>
    block.type === "tool_use" && typeof block.id === "string" ? { ...named, [block.id]: stringOf(block.name) ?? "tool" } : named, { ...next.tools })
  /* Blocks stream one at a time, and the frame speaks the one streaming
     now: whatever part is open is the one it made whole. */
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
  /* The person's own message comes back as a replay; any other user text
     is the program's own doing, and prints as a note. */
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
  const next: ClaudeMemo = {
    ...memo,
    status: "idle",
    busy: undefined,
    parts: {},
    facts: { ...memo.facts, windows, ...(cost === undefined ? {} : { cost }) },
  }
  const events: ConversationEvent[] = []
  const reason = stringOf(frame.terminal_reason) ?? ""
  if (frame.is_error === true && frame.subtype !== "success" && !reason.startsWith("aborted")) {
    const errors = Array.isArray(frame.errors) ? frame.errors.filter((error): error is string => typeof error === "string") : []
    const text = errors.length > 0 ? errors.join("\n") : stringOf(frame.result) || `Claude Code stopped: ${stringOf(frame.subtype) ?? "error"}.`
    events.push({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "error" }], detail: frame }, ...cursorOf(frame) })
  }
  events.push(statusEvent(next), { kind: "settled", ...cursorOf(frame) }, chipsOf(next))
  return { events, memo: next }
}

/** Whether each `rate_limit_info.status` Claude Code prints means the
 *  program refuses turns. `allowed_warning` is recorded (claude 2.1.273);
 *  `rejected` is the Agent SDK's published value for an exhausted limit
 *  and is UNVERIFIED against a recording. `allowed` reports nothing. */
const EXHAUSTED_BY_LIMIT_STATUS = new Map<unknown, boolean>([["allowed_warning", false], ["rejected", true]])

const decodeRateLimit = (memo: ClaudeMemo, frame: Record<string, unknown>): Fold => {
  const info = isRecord(frame.rate_limit_info) ? frame.rate_limit_info : {}
  const exhausted = EXHAUSTED_BY_LIMIT_STATUS.get(info.status)
  if (exhausted === undefined) return nothing(memo)
  const limit = usageLimitOf("Claude Code", stringOf(info.rateLimitType) ?? UNNAMED_LIMIT_WINDOW, {
    resetsAtSeconds: numberOf(info.resetsAt),
    utilization: numberOf(info.utilization),
    exhausted,
  })
  return { events: [{ kind: "limit", limit, ...(exhausted ? { isTurnRefused: true } : {}) }], memo }
}

/** The program's own error-shaped answer to a control request: what it
 *  prints for a subtype it does not serve, and what it takes from a host
 *  for one the host does not — a `hook_callback` so answered is "no
 *  opinion" (its words). */
const refusal = (requestId: string, error: string): Record<string, unknown> =>
  ({ type: "control_response", response: { subtype: "error", request_id: requestId, error } })

const refusedNote = (text: string, frame: Record<string, unknown>): ConversationEvent =>
  ({ kind: "item", item: { role: "note", parts: [{ kind: "note", text, note: "system" }], detail: frame } })

/** The control request an MCP server's elicitation rides
 *  (`SDKControlElicitationRequest` in the Agent SDK's published typings,
 *  read 2026-09-23 — not recorded from a binary). */
const ELICITATION = "elicitation"

/** A control request the program raised. `can_use_tool` is a Tend ask, and
 *  so is an MCP server's `elicitation` (C7: the person answers it, never
 *  Tend); everything else — a hook the host would have registered, an MCP server
 *  it would have served, a subtype a later binary adds — is refused at once
 *  in the program's own error shape and printed, so nothing the program
 *  waits on is ever waited on in silence. Tend registers no hook and no
 *  server (they are named nowhere in `initialize`), so in practice only a
 *  future binary reaches the refusal. */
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
    /* A group Tend cannot show is still the person's: they decline it,
       Tend never answers it for them (C7). */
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
    /* `set_permission_mode` answers the mode; `set_model` answers nothing,
       and the next turn's init names what runs — the facts move then. The
       launch's model is no longer what runs, though: it leaves at once, so
       the description lists the models and names none until the init. */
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
  /* A request is a request wherever it was raised: control frames are read
     before the subagent gate, so an approval a Task's agent needs (recorded
     with no `parent_tool_use_id` on the frame, but not trusted to stay so)
     is an ask like any other. */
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
  /* A subagent's frames (forwarded under a parent tool use) are its own. */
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

// ---------------------------------------------------------------------------
// The transcript at rest: Claude Code's own session file, walked to its leaf.
// ---------------------------------------------------------------------------

type Line = Record<string, unknown>

/** The active path: the chain from the leaf back to the root, in order —
 *  the file holds attachments and bookkeeping on the same chain, and they
 *  ride along without printing. A compaction boundary starts a new chain
 *  and names the old one as its logical parent: the turns it summarised
 *  stay on the transcript, the way pi keeps its compacted-away path. */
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

/** The rows of a session file: the active path from its leaf — the last
 *  line carrying an id — or file order when the walk prints nothing. Tool
 *  calls carry how their results ended, wherever on the path those landed. */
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

// ---------------------------------------------------------------------------

/** What the launch fixed that the wire does not say before a turn: the
 *  model (`claudeCode({ model })`, `--model`) and the effort
 *  (`claudeCode({ effort })`, `--effort`). */
export type ClaudeLaunchFacts = { readonly model?: string; readonly effort?: string }

/** Claude Code's transport, whole. Pure: the same frame and memo always
 *  answer the same events, memo and reply; no clock is read. The launch's
 *  facts seed the first memo, so the first describe already wears them. */
export const claudeCodeTransport = (launch: ClaudeLaunchFacts = {}): ChildTransport => {
  const facts: ClaudeMemo["facts"] = {
    ...(launch.model === undefined ? {} : { launchModel: launch.model }),
    ...(launch.effort === undefined ? {} : { effort: launch.effort }),
  }
  const memo0: ClaudeMemo = Object.keys(facts).length === 0 ? CLAUDE_MEMO0 : Object.freeze({ ...CLAUDE_MEMO0, facts })
  return claudeCodeTransportWith(memo0)
}

const claudeCodeTransportWith = (memo0: ClaudeMemo): ChildTransport => Object.freeze({
  kind: "child" as const,
  framing: "ndjson" as const,
  /* No delivery modes: a message sent mid-turn is queued by the program
     itself and runs when the turn ends. */
  modes: [],
  probe: [{ kind: "describe" as const }] as const,
  memo0,
  liveHistory: "transcript" as const,
  launchOnly: [RESERVED.effort],
  transcript: {
    file: claudeSessionFileOf,
    select,
  },
  encode,
  decode: decodeWith(memo0),
})
