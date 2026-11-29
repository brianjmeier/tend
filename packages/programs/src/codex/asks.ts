import { wordsOf } from "../asking"
import { elicitationAsked, elicitationResult, type Remembered } from "../elicitation"
import { fieldsOf, isFields, type Fields } from "../fields"
import { ASK_QUESTIONS_AT_MOST, askedId, headedBy, nothingToPick, type AskAnswer, type Asked, type AskedQuestion } from "../index"

export type Reply = { readonly kind: "reply"; readonly result: Fields } | { readonly kind: "refuse"; readonly why: string } | { readonly kind: "refused"; readonly why: string }

export type Spelling =
  | { readonly kind: "questions"; readonly rpc: unknown; readonly ids: readonly string[] }
  | { readonly kind: "elicitation"; readonly rpc: unknown; readonly remembered: Remembered }
  | { readonly kind: "unreadable"; readonly rpc: unknown; readonly why: string }

export type Raised = { readonly asked: Asked; readonly spelling: Spelling }

const textOf = (value: unknown): string | null => (typeof value === "string" && value !== "" ? value : null)

type Read = { readonly kind: "read"; readonly questions: readonly AskedQuestion[]; readonly ids: readonly string[]; readonly header: string | null } | { readonly kind: "unread"; readonly why: string }

const flagOf = (value: unknown): boolean | null => (value === undefined || value === null || typeof value === "boolean" ? value === true : null)

const ownWordsOf = (secret: boolean, other: boolean, options: number): AskedQuestion["ownWords"] => {
  if (secret) return "masked"
  if (options === 0 || other) return "shown"
  return "none"
}

const questionsOf = (raw: unknown): Read => {
  if (!Array.isArray(raw) || raw.length === 0) return { kind: "unread", why: "requestUserInput carried no questions Tend can ask." }
  if (raw.length > ASK_QUESTIONS_AT_MOST) return { kind: "unread", why: `requestUserInput asked ${raw.length} questions; Tend asks at most ${ASK_QUESTIONS_AT_MOST}.` }
  const questions: AskedQuestion[] = []
  const ids: string[] = []
  for (const entry of raw) {
    if (!isFields(entry)) return { kind: "unread", why: "requestUserInput carried a malformed question." }
    const id = textOf(entry.id)
    if (id === null) return { kind: "unread", why: "requestUserInput carried a question without an id." }
    if (ids.includes(id)) return { kind: "unread", why: `requestUserInput asked the question "${id}" twice; Tend cannot tell those answers apart.` }
    const words = textOf(entry.question)
    if (words === null) return { kind: "unread", why: `requestUserInput's question "${id}" carried no words.` }
    const secret = flagOf(entry.isSecret)
    if (secret === null) return { kind: "unread", why: `requestUserInput's question "${id}" carried a secret marker Tend cannot read.` }
    const other = flagOf(entry.isOther)
    if (other === null) return { kind: "unread", why: `requestUserInput's question "${id}" carried a freeform marker Tend cannot read.` }
    const offered = entry.options === undefined || entry.options === null ? [] : entry.options
    if (!Array.isArray(offered)) return { kind: "unread", why: `requestUserInput's question "${id}" carried options Tend cannot read.` }
    const labels = offered.map((option) => (isFields(option) ? textOf(option.label) : null))
    if (labels.some((label) => label === null)) return { kind: "unread", why: `requestUserInput's question "${id}" carried an option without a label.` }
    const options = offered.map((option, at) => ({ label: labels[at]!, description: textOf(fieldsOf(option).description) ?? "", recommended: false }))
    ids.push(id)
    questions.push({ words, options: secret ? [] : options, several: false, ownWords: ownWordsOf(secret, other, options.length) })
  }
  return { kind: "read", questions, ids, header: raw.length === 1 ? textOf(fieldsOf(raw[0]).header) : null }
}

export const questionsAsked = (rpc: unknown, params: Fields): Raised => {
  const id = askedId(String(rpc))
  const read = questionsOf(params.questions)
  if (read.kind === "unread") {
    const title = `Codex asked something Tend cannot show: ${read.why} Dismiss it here; Codex hears that you declined.`
    return { asked: nothingToPick(id, title), spelling: { kind: "unreadable", rpc, why: read.why } }
  }
  return { asked: { id, title: read.header ?? "Codex asks", questions: read.header === null ? read.questions : headedBy(read.header, read.questions), deadlineMs: null }, spelling: { kind: "questions", rpc, ids: read.ids } }
}

export const elicitationOf = (rpc: unknown, params: Fields): Raised => {
  const mode = textOf(params.mode) ?? "form"
  const { asked, remembered } = elicitationAsked({
    id: askedId(String(rpc)),
    server: textOf(params.serverName) ?? "An MCP server",
    message: textOf(params.message) ?? "",
    mode,
    form: mode === "form" || mode === "openai/form" || mode === "openaiForm",
    schema: params.requestedSchema,
    url: textOf(params.url),
    title: null,
  })
  return { asked, spelling: { kind: "elicitation", rpc, remembered } }
}

export const spelled = (spelling: Spelling, answer: AskAnswer): Reply => {
  if (spelling.kind === "unreadable") return { kind: "refuse", why: `The person declined questions Tend could not show them (${spelling.why}).` }
  if (spelling.kind === "elicitation") {
    const result = elicitationResult(spelling.remembered, answer)
    if (result.kind === "refused") return result
    return { kind: "reply", result: { action: result.action, content: result.content, _meta: null } }
  }
  const values = (at: number): readonly string[] => (answer.kind === "dismissed" ? [] : [wordsOf(answer.replies[at]!)])
  return { kind: "reply", result: { answers: Object.fromEntries(spelling.ids.map((id, at) => [id, { answers: values(at) }])) } }
}
