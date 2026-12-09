import { GRAMMAR, idKind, passes, type At, type Fact, type FileEdit, type GateAnswer, type Hand, type Id, type Json, type ModelId, type ProgramCall, type ProgramCommand, type ProgramName, type ProgramTools, type Refusal, type TendyId, type Skill, type ToolKind, type WidgetPlacement } from "../../protocol/src/index"
import type { KINDS } from "./entries"
import { countOf, fieldsOf, textOf, type Fields } from "./fields"

export type CredentialName = Id<"CredentialName">
export type Effort = Id<"Effort">
export type WindowName = Id<"WindowName">

export const CredentialName = idKind<CredentialName>("CredentialName", GRAMMAR, passes)
export const Effort = idKind<Effort>("Effort", GRAMMAR, passes)
export const WindowName = idKind<WindowName>("WindowName", GRAMMAR, passes)

export type Capabilities = {
  readonly steer: boolean
  readonly queue: boolean
  readonly followUp: boolean
  readonly fork: boolean
  readonly ownApprovalAsks: boolean
  readonly blockingHook: boolean
  readonly toolsListChanged: boolean
  readonly compact: boolean
  readonly holdsNone: boolean
}

export const NONE: Capabilities = {
  steer: false,
  queue: false,
  followUp: false,
  fork: false,
  ownApprovalAsks: false,
  blockingHook: false,
  toolsListChanged: false,
  compact: false,
  holdsNone: false,
}

export const holdsNoneRefusal = (program: string): string =>
  `${program} cannot run a Tendy whose role holds none of its program's own tools: not every one of its own tools waits on Tend's gate, and it has no launch that leaves them all out`

export const programToolsRefusal = (programTools: ProgramTools, program: Pick<Program, "name" | "can">): string | null =>
  programTools === "none" && !program.can().holdsNone ? holdsNoneRefusal(program.name) : null

export const gated = (can: Capabilities): boolean => can.blockingHook || can.ownApprovalAsks

export const FILES_GIVE =
  "Whenever you would point the person at a path on your machine, give them the file with `files.give` instead: the person is not on your machine."

export type Opening = { readonly kind: "open" } | { readonly kind: "inline"; readonly body: string } | { readonly kind: "none" }

export type SkillLine = { readonly name: string; readonly description: string }

export type Tending = { readonly tools: readonly string[]; readonly opening: Opening; readonly skills: readonly SkillLine[] }

const YOU_ARE = "You are a Tendy: one of the agents a person directs in Tend."

const OPEN_YOUR_ROLE = "Before your first action, open your skill `role`: it says what your role is for and how you work, even when your program's list shows its name alone."

const BOARDS_AND_ABOUT = "The person follows your work on Tend's boards, not in this chat: keep your replies here short. `garden.about` with \"you\" answers your name, your role and the garden you stand in; with a word of Tend, what that word asks of you. A mail from the Tendy above you that quotes the person is the person's ask."

const skillsWords = (tending: Tending): readonly string[] => {
  if (tending.skills.length === 0) return []
  const lead = tending.opening.kind === "none" ? "Your skills" : "Your other skills"
  return [`${lead}, each to open before the act it names: ${tending.skills.map((skill) => `\`${skill.name}\`: ${skill.description}`).join(" ")}`]
}

const firstWords = (tending: Tending): readonly string[] => {
  const { opening } = tending
  if (opening.kind === "open") return [[`${YOU_ARE} ${OPEN_YOUR_ROLE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n")]
  if (opening.kind === "inline") return [[`${YOU_ARE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n"), opening.body]
  return [[`${YOU_ARE} ${BOARDS_AND_ABOUT}`, ...skillsWords(tending)].join("\n")]
}

export type Guidance = { readonly items: readonly string[] }

export const BOARD_IS_FOR =
  'Your board is your primary communication surface — visual first by default, without waiting to be asked. Whenever you explain a software system, data model, code flow, diff, competing options or trade-offs, or report what is going on with work (Tendies, PRs, tickets), compose it on your board with `board.note` first, then reply in chat in 1 or 2 short lines naming what you put on the board and what you need from the person, repeating nothing. Use chat alone only for trivial 1-line answers or quick clarifications. Compose with Tend\'s OpenUI kit (open your `visual-kit` skill or call `board.kit` for exact recipes): `Diagram` with `Group`, `Node`, `Entity`, `TendyNode`, `Edge` and `Pin` annotations for ERDs, data flows, code modules, semantic maps and live agentic/PR flows; `Code` (beside a `Diagram` in `Split`) for pseudocode and diffs; `Compare` for before/after of one system; `Branches` when weighing competing options, trade-offs ("should we do X or Y?"), or design versions (not `Explain`); `Board`/`Column` or folded `Table` for queues and lists; `Reading`/`Meter` for progress; and `Explain` only for a single change or finding brief. Never draw ASCII box-and-arrow diagrams or long structured essays in chat. Hand over a file only when the person asked for the file itself. An html page, on the board or as a file, is the last resort for what no part of Tend\'s kit can draw.'

const DRAWS_PARTS: readonly string[] = ["board.note", "board.describe"]

const draws = (tending: Tending): readonly string[] => (tending.tools.some((tool) => DRAWS_PARTS.includes(tool)) ? [BOARD_IS_FOR] : [])

const gives = (tending: Tending): readonly string[] => (tending.tools.includes("files.give") ? [FILES_GIVE] : [])

export const tendGuidance = (tending: Tending): Guidance => ({ items: [...firstWords(tending), ...draws(tending), ...gives(tending)] })

export const renderGuidance = (guidance: Guidance, toolsAt: string): string => `${guidance.items.join("\n\n")}\n\nTend's tools are at ${toolsAt}.\n`

export type Credential =
  | { readonly kind: "home"; readonly name: CredentialName }
  | { readonly kind: "tag"; readonly name: CredentialName }
  | { readonly kind: "own" }

export type Route = {
  readonly program: ProgramName
  readonly credential: Credential
  readonly model: ModelId | null
  readonly effort: Effort | null
}

const credentialName = (credential: Credential): CredentialName | null => (credential.kind === "own" ? null : credential.name)

export const sameRoute = (a: Route, b: Route): boolean =>
  a.program === b.program
  && a.model === b.model
  && a.effort === b.effort
  && a.credential.kind === b.credential.kind
  && credentialName(a.credential) === credentialName(b.credential)

export type Helper = {
  readonly command: string
  readonly args: readonly string[]
  readonly env: Readonly<Record<string, string>>
}

export type McpServer = Helper
export type Hook = Helper

export const sameHelper = (a: Helper, b: Helper): boolean => {
  const names = Object.keys(a.env).sort()
  return a.command === b.command
    && a.args.length === b.args.length
    && a.args.every((arg, at) => b.args[at] === arg)
    && names.join("\n") === Object.keys(b.env).sort().join("\n")
    && names.every((name) => a.env[name] === b.env[name])
}

declare const resumeBrand: unique symbol

export type ResumeToken = string & { readonly [resumeBrand]: "ResumeToken" }

export const resumeToken = (text: string): ResumeToken => text as ResumeToken

export type Resume =
  | { readonly kind: "continue"; readonly token: ResumeToken }
  | { readonly kind: "fork"; readonly token: ResumeToken }

export type LaunchPlan = {
  readonly cwd: string
  readonly folder: string
  readonly guidance: Guidance
  readonly skills: readonly Skill[]
  readonly route: Route
  readonly mcp: McpServer
  readonly hook: Hook | null
  readonly resume: Resume | null
  readonly server: string
  readonly programTools: ProgramTools
}

export type LaunchRefusal =
  | { readonly kind: "missing"; readonly why: string }
  | { readonly kind: "invalid"; readonly why: string }

export type Launch = { readonly kind: "running"; readonly running: Running } | LaunchRefusal

export type Mode = "prompt" | "steer" | "queue" | "followUp"

export type Attachment = {
  readonly name: string
  readonly mimeType: string
  readonly sizeBytes: number
  readonly path: string
  readonly base64: string | null
}

export type Delivery = {
  readonly text: string
  readonly mode: Mode
  readonly attachments: readonly Attachment[]
  readonly pointed: readonly string[]
}

export type TurnLimits = { readonly attachments: number; readonly images: number }

export const prompt = (text: string): Delivery => ({ text, mode: "prompt", attachments: [], pointed: [] })

export type DeliveryFault =
  | { readonly kind: "busy" }
  | { readonly kind: "unsupported"; readonly mode: Mode }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "gone" }

export type Delivered = { readonly kind: "taken" } | DeliveryFault

export type Interrupt =
  | { readonly kind: "accepted" }
  | { readonly kind: "nothing-running" }
  | { readonly kind: "refused"; readonly why: string }

declare const itemBrand: unique symbol

export type ItemRef = string & { readonly [itemBrand]: "ItemRef" }

export const itemRef = (text: string): ItemRef => text as ItemRef

export type ItemKind =
  | { readonly kind: "message" }
  | { readonly kind: "thinking" }
  | { readonly kind: "tool"; readonly tool: string }
  | { readonly kind: "call"; readonly does: ToolKind; readonly name: string; readonly title: string; readonly gist: string }
  | { readonly kind: "agent"; readonly name: string }
  | { readonly kind: "asked" }

export const shellLine = (what: ItemKind): string | null => (what.kind === "call" && what.does === "shell" ? what.gist : null)

export type ItemOutcome =
  | { readonly kind: "done" }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "blocked"; readonly why: string }
  | { readonly kind: "stopped" }

export type MadeCall = { readonly tool: string; readonly given: Json }

export type CallsFrom = "code" | "ran"

export const CALLS_FROM: readonly CallsFrom[] = ["code", "ran"]

export type ToolOutput = { readonly kind: "grew"; readonly text: string } | { readonly kind: "whole"; readonly text: string }

export type ModelRefusal =
  | { readonly kind: "spent"; readonly window: WindowName; readonly resets: At | null; readonly reason: string | null }
  | { readonly kind: "spend-limit" }
  | { readonly kind: "rate-limited"; readonly resets: At | null }
  | { readonly kind: "overloaded" }
  | { readonly kind: "server-error" }
  | { readonly kind: "signed-out" }
  | { readonly kind: "content-refused" }

export type Launched = {
  readonly guidance: string
  readonly toolsAt: string
  readonly mcp: McpServer
  readonly hook: Hook | null
}

declare const askedBrand: unique symbol

export type AskedId = string & { readonly [askedBrand]: "AskedId" }

export const askedId = (text: string): AskedId => text as AskedId

export type OwnWords = "none" | "shown" | "masked"

export type AskedOption = { readonly label: string; readonly description: string; readonly recommended: boolean }

export type AskedQuestion = {
  readonly words: string
  readonly options: readonly AskedOption[]
  readonly several: boolean
  readonly ownWords: OwnWords
}

export type Asked = {
  readonly id: AskedId
  readonly title: string
  readonly questions: readonly AskedQuestion[]
  readonly deadlineMs: number | null
}

export type Reply = { readonly kind: "picked"; readonly labels: readonly string[] } | { readonly kind: "words"; readonly words: string }

export type AskAnswer = { readonly kind: "replies"; readonly replies: readonly Reply[] } | { readonly kind: "dismissed" }

export type AskTaken =
  | { readonly kind: "taken" }
  | { readonly kind: "refused"; readonly why: string }
  | { readonly kind: "not-waiting"; readonly why: string }

export type TakenBack = "program" | "turn-ended" | "exited" | "stopped"

export const ASK_QUESTIONS_AT_MOST = 32

export const nothingToPick = (id: AskedId, title: string): Asked => ({ id, title, questions: [], deadlineMs: null })

const ledBy = (head: string, words: string): string => (/[.?!:]$/.test(head) ? `${head} ${words}` : `${head}: ${words}`)

export const headedBy = (head: string, questions: readonly AskedQuestion[]): readonly AskedQuestion[] => questions.map((one, at) => (at === 0 ? { ...one, words: ledBy(head, one.words) } : one))

export const STOP_GRACE_MS = 5_000

export type ProgramEvent =
  | { readonly kind: "launched"; readonly launched: Launched }
  | { readonly kind: "resumable"; readonly token: ResumeToken }
  | { readonly kind: "turn-started" }
  | { readonly kind: "steered-in" }
  | { readonly kind: "item-opened"; readonly item: ItemRef; readonly what: ItemKind }
  | { readonly kind: "text-delta"; readonly item: ItemRef; readonly text: string }
  | { readonly kind: "tool-input"; readonly item: ItemRef; readonly input: Json }
  | { readonly kind: "tool-output"; readonly item: ItemRef; readonly output: ToolOutput }
  | { readonly kind: "tool-edits"; readonly item: ItemRef; readonly edits: readonly FileEdit[] }
  | { readonly kind: "inner-calls"; readonly item: ItemRef; readonly calls: readonly MadeCall[]; readonly from: CallsFrom }
  | { readonly kind: "item-closed"; readonly item: ItemRef; readonly outcome: ItemOutcome }
  | { readonly kind: "usage"; readonly inputTokens: number; readonly outputTokens: number }
  | { readonly kind: "facts"; readonly facts: readonly Fact[] }
  | { readonly kind: "limit-warning"; readonly window: WindowName; readonly utilization: number }
  | { readonly kind: "compacting" }
  | { readonly kind: "compaction-failed" }
  | { readonly kind: "context-reset"; readonly summary: string | null }
  | { readonly kind: "commands"; readonly commands: readonly ProgramCommand[] }
  | { readonly kind: "widget"; readonly key: string; readonly placement: WidgetPlacement; readonly lines: readonly string[] | null }
  | { readonly kind: "model-refused"; readonly refusal: ModelRefusal }
  | { readonly kind: "turn-ended" }
  | { readonly kind: "background"; readonly work: BackgroundWork }
  | { readonly kind: "exited"; readonly code: number | null }
  | { readonly kind: "asked"; readonly asked: Asked }
  | { readonly kind: "ask-taken-back"; readonly id: AskedId; readonly because: TakenBack }

export const itemOf = (event: ProgramEvent): ItemRef | null => {
  if (event.kind === "item-opened" || event.kind === "text-delta" || event.kind === "tool-input" || event.kind === "tool-output" || event.kind === "tool-edits" || event.kind === "inner-calls" || event.kind === "item-closed") return event.item
  return null
}

export const usageIn = (usage: Fields, input: string, output: string): readonly ProgramEvent[] => {
  const inputTokens = countOf(usage[input])
  const outputTokens = countOf(usage[output])
  return inputTokens === null || outputTokens === null ? [] : [{ kind: "usage", inputTokens, outputTokens }]
}

export type Running = {
  deliver(delivery: Delivery): Promise<Delivered>
  events(): AsyncIterable<ProgramEvent>
  stop(): Promise<Interrupt>
  answer(id: AskedId, answer: AskAnswer): Promise<AskTaken>
  compact(keep: string | null): Promise<Delivered>
}

export type CallKind = "edit" | "read" | "mcp" | "web" | "other"

export type OwnCall =
  | { readonly kind: "command"; readonly line: string }
  | { readonly kind: "tool"; readonly call: CallKind; readonly subject: string | null }

export type Reading = { readonly does: ToolKind; readonly gist: string; readonly gated: string; readonly absent: string | null }

export type CallTable = readonly (readonly [string, Reading])[]

export const GATED_AS: Readonly<Record<ToolKind, CallKind | "command">> = { shell: "command", read: "read", search: "read", write: "edit", edit: "edit", web: "web", mcp: "mcp", codemode: "other", skill: "other", other: "other" }

const fieldOf = (input: Json, field: string): Json | undefined =>
  typeof input === "object" && input !== null && !Array.isArray(input) && Object.hasOwn(input, field) ? (input as { readonly [key: string]: Json })[field] : undefined

const readingOf = (table: CallTable, tool: string): Reading | null => table.find(([name]) => name === tool)?.[1] ?? null

const GIST_WORDS = 2

export const givenWords = (input: Json): string =>
  typeof input === "object" && input !== null && !Array.isArray(input)
    ? Object.values(input).filter((value): value is string => typeof value === "string" && value !== "").slice(0, GIST_WORDS).join(" · ")
    : ""

const SKILL_FILE = /(?:^|[\\/])([^\\/]+)[\\/]SKILL\.md$/

export const readCall = (name: string, path: string): ItemKind => {
  const skill = SKILL_FILE.exec(path)?.[1]
  return skill === undefined || skill === "." || skill === ".." ? { kind: "call", does: "read", name, title: name, gist: path } : { kind: "call", does: "skill", name, title: name, gist: skill }
}

const SERVED = /^mcp__(.+?)__(.+)$/

export const servedTitle = (tool: string): string => {
  const [, server, name] = SERVED.exec(tool) ?? []
  if (server === undefined || name === undefined || server === "codemode" || server.startsWith("tend_")) return tool
  return `${server} · ${name}`
}

export const shownCall = (table: CallTable, tool: string, input: Json): ItemKind => {
  const reading = readingOf(table, tool)
  if (reading !== null) {
    const named = fieldOf(input, reading.gist)
    const gist = typeof named === "string" ? named : ""
    return reading.does === "read" ? readCall(tool, gist) : { kind: "call", does: reading.does, name: tool, title: tool, gist }
  }
  if (SERVED.test(tool)) return { kind: "call", does: "mcp", name: tool, title: servedTitle(tool), gist: givenWords(input) }
  return { kind: "call", does: "other", name: tool, title: tool, gist: givenWords(input) }
}

const CODE_CALL = /\btool\s*\(\s*(["'`])([^"'`\n]+)\1|\btools\.([A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)\s*\(|\btools\[\s*(["'`])([^"'`\n]+)\4\s*\]\s*\(/g

const QUOTES = "\"'`"

const OPENS = "{[("

const CLOSES = "}])"

const templatePart = (code: string, from: number): number | null => {
  let depth = 0
  for (let at = from; at < code.length; at += 1) {
    if (code[at] === "{") depth += 1
    if (code[at] === "}") depth -= 1
    if (depth === 0) return at
  }
  return null
}

const quoteEnd = (code: string, from: number): number | null => {
  const quote = code[from]
  for (let at = from + 1; at < code.length; at += 1) {
    if (code[at] === "\\") at += 1
    else if (quote === "`" && code[at] === "$" && code[at + 1] === "{") {
      const end = templatePart(code, at + 1)
      if (end === null) return null
      at = end
    } else if (code[at] === quote) return at
    else if (quote !== "`" && code[at] === "\n") return null
  }
  return null
}

const objectAfter = (code: string, from: number): string | null => {
  const start = /^\s*,?\s*\{/.exec(code.slice(from))
  if (start === null) return null
  let depth = 0
  let flat = ""
  for (let at = from + start[0].length - 1; at < code.length; at += 1) {
    const char = code[at]!
    if (QUOTES.includes(char)) {
      const end = quoteEnd(code, at)
      if (end === null) return null
      if (depth === 1) flat += code.slice(at, end + 1)
      at = end
    } else if (OPENS.includes(char)) {
      depth += 1
      if (depth === 1) flat += char
    } else if (CLOSES.includes(char)) {
      depth -= 1
      if (depth === 0) return `${flat}${char}`
    } else if (depth === 1) flat += char
  }
  return null
}

const LITERAL = /(?:"((?:[^"\\\n]|\\.)*)"|'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\$]|\\.|\$(?!\{))*)`)/.source

const FIELD = new RegExp(String.raw`[{,]\s*(?:([A-Za-z_$][\w$]*)|"([^"\\]+)"|'([^'\\]+)')\s*:\s*${LITERAL}\s*(?=[,}])`, "g")

const ESCAPED: Readonly<Record<string, string>> = { n: "\n", t: "\t", r: "\r" }

const unescaped = (said: string): string => said.replace(/\\(.)/gs, (_, char: string) => ESCAPED[char] ?? char)

const literalsIn = (object: string | null): Json => {
  if (object === null) return null
  const fields = [...object.matchAll(FIELD)].map((found) => [found[1] ?? found[2] ?? found[3] ?? "", unescaped(found[4] ?? found[5] ?? found[6] ?? "")] as const)
  return Object.fromEntries(fields)
}

export const callsInCode = (code: string): readonly MadeCall[] =>
  [...code.matchAll(CODE_CALL)].map((found) => ({ tool: servedTitle(found[2] ?? found[3] ?? found[5] ?? ""), given: literalsIn(objectAfter(code, found.index + found[0].length)) }))

export const codeCalls = (item: ItemRef, what: ItemKind, input: unknown): readonly ProgramEvent[] => {
  const code = what.kind === "call" && what.does === "codemode" ? textOf(fieldsOf(input).code) : null
  return code === null ? [] : [{ kind: "inner-calls", item, calls: callsInCode(code), from: "code" }]
}

export const readOwnCall = (table: CallTable, tool: string, input: Json): OwnCall => {
  const whole = `${tool} ${JSON.stringify(input)}`
  if (tool.startsWith("mcp__")) return { kind: "tool", call: "mcp", subject: whole }
  const reading = readingOf(table, tool)
  const gated = reading === null ? "other" : GATED_AS[reading.does]
  if (reading === null || gated === "other") return { kind: "tool", call: "other", subject: whole }
  const named = fieldOf(input, reading.gated)
  if (gated === "command") return typeof named === "string" ? { kind: "command", line: named } : { kind: "tool", call: "other", subject: null }
  if (named === undefined) return { kind: "tool", call: gated, subject: reading.absent }
  return { kind: "tool", call: gated, subject: typeof named === "string" ? named : null }
}

export const callFor = (own: OwnCall, tool: string, input: Json, cwd: string): ProgramCall =>
  own.kind === "command" ? { tool, input, call: "command", subject: own.line, cwd } : { tool, input, call: own.call, subject: own.subject, cwd }

const matches = (name: string, entry: string): boolean => new RegExp(`^${name.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`).test(entry)

export const sharedTakes = (unshared: readonly string[], entry: string): boolean => !unshared.some((name) => matches(name, entry))

export type SignIn = {
  readonly login: readonly string[]
  readonly device: boolean
}

export type SignedInFile = { readonly file: string; readonly elsewhere: { readonly file: string; readonly key: string } | null }

export type Merged = { readonly file: string; readonly keys: readonly string[] }

export type HomeKind = {
  readonly variable: string
  readonly under: string
  readonly unshared: readonly string[]
  readonly threads: readonly string[]
  readonly merged: Merged | null
  readonly signIn: SignIn | null
  readonly signedIn: SignedInFile
}

export type Takes = { readonly kind: "home"; readonly home: HomeKind } | { readonly kind: "tag" } | { readonly kind: "none" }

export type HookSaid = { readonly code: number; readonly stdout: string; readonly stderr: string }

export type HookCall = { readonly kind: "call"; readonly call: ProgramCall } | { readonly kind: "unread"; readonly why: string }

export type HookDoor = {
  readonly call: (stdin: string) => HookCall
  readonly answer: (answer: GateAnswer) => HookSaid
  readonly blocked: (why: string) => HookSaid
}

export type AdapterKind = (typeof KINDS)[number]

export type ModelPrice = { readonly input: number; readonly output: number }

export type ModelDetails = {
  readonly route: string | null
  readonly price: ModelPrice | null
  readonly context: number | null
  readonly output: number | null
  readonly reasoning: boolean | null
  readonly images: boolean | null
}

export type ModelOffer = {
  readonly id: ModelId
  readonly name: string
  readonly efforts: readonly Effort[]
  readonly defaultEffort: Effort | null
  readonly preferred: boolean
} & ModelDetails

export type ModelsAnswer =
  | { readonly kind: "listed"; readonly models: readonly ModelOffer[] }
  | { readonly kind: "unavailable"; readonly why: string }

export type Program = {
  readonly name: ProgramName
  readonly kind: AdapterKind
  can(): Capabilities
  limits(): TurnLimits
  launch(plan: LaunchPlan, signal: AbortSignal): Promise<Launch>
  translate(message: string): readonly ProgramEvent[]
  ownCall(tool: string, input: Json): OwnCall | null
  models(signal: AbortSignal): Promise<ModelsAnswer>
}

const REASON_AT_MOST = 120
const STOPS = [" · ", ". ", "! ", "? ", "\n", "; "]

export const providerReason = (text: string): string | null => {
  const trimmed = text.trim()
  const cut = Math.min(trimmed.length, ...STOPS.map((stop) => trimmed.indexOf(stop)).filter((at) => at >= 0))
  const clause = trimmed.slice(0, cut).replace(/[.!?:,]+$/, "").trim()
  if (!/^\p{L}/u.test(clause)) return null
  const chars = [...clause]
  if (chars.length <= REASON_AT_MOST) return clause
  const head = chars.slice(0, REASON_AT_MOST).join("")
  const space = head.lastIndexOf(" ")
  return `${space >= 0 ? head.slice(0, space) : head}…`
}

export type TurnOf = "work" | "compaction"

export type TurnEnding = "itself" | "stopped"

export type Begun = Hand | { readonly kind: "program" }

export type After = "nothing" | "queued" | "background"

export type BackgroundWork = "none" | "running"

export type TurnEvent =
  | { readonly kind: "started" }
  | { readonly kind: "ended"; readonly of: TurnOf; readonly how: TurnEnding; readonly on: Route; readonly begun: Begun; readonly after: After }
  | { readonly kind: "background"; readonly work: BackgroundWork }
  | { readonly kind: "person-said"; readonly how: "typed" | "pressed" }
  | { readonly kind: "words-held" }
  | { readonly kind: "stalled"; readonly silentForMs: number }
  | { readonly kind: "working" }
  | { readonly kind: "compacting" }
  | { readonly kind: "switched"; readonly route: Route }
  | { readonly kind: "stopped"; readonly by: Hand }
  | { readonly kind: "resumable"; readonly token: ResumeToken }
  | { readonly kind: "model-refused"; readonly refusal: ModelRefusal; readonly on: Route }
  | { readonly kind: "asked"; readonly asked: Asked }
  | { readonly kind: "ask-taken-back"; readonly id: AskedId; readonly because: TakenBack }

export type TendyTurnEvent = { readonly tendy: TendyId; readonly event: TurnEvent }

export type Handover = { readonly kind: "conversation" } | { readonly kind: "written"; readonly words: string }

export const CONVERSATION_HANDED: Handover = { kind: "conversation" }

export type TurnEvents = {
  subscribe(signal: AbortSignal): AsyncIterable<TendyTurnEvent>
  switch(tendy: TendyId, to: Route, handover: Handover): Promise<Refusal | null>
  stop(tendy: TendyId, by: Hand): Promise<Refusal | null>
}
