/**
 * What the shipped transport adapters share (`pi-transport.ts`,
 * `claude-code-transport.ts`, `codex-transport.ts`, `opencode-transport.ts`):
 * the tolerant readers of a program's frames, the one tool-part builder,
 * the token formatting a station chip prints, and the transcript pager
 * every adapter's `select` is. No program's word lives here — an adapter
 * owns its vocabulary, this module owns only the shapes Tend reads into.
 */

import type {
  ChildTransport,
  ConversationAnswer,
  ConversationAskRequest,
  ConversationItem,
  ConversationPart,
  ConversationQuestion,
  ConversationQuestionAnswer,
  UsageLimit,
} from "./index"

export const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const stringOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

export const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

/** The window a limit names when the program's frame names none. */
export const UNNAMED_LIMIT_WINDOW = "usage"

const LATEST_EPOCH_SECONDS = 8_640_000_000_000

export const limitReachedDetailOf = (program: string, window: string): string => `${program}'s ${window} limit is reached.`

const limitDetailOf = (program: string, window: string, facts: UsageLimitFacts): string => {
  if (facts.exhausted) return limitReachedDetailOf(program, window)
  if (facts.utilization === undefined) return `${program} reported its ${window} limit.`
  return `${program}'s ${window} limit is ${Math.round(facts.utilization * 100)}% used.`
}

export type UsageLimitFacts = {
  readonly resetsAtSeconds: number | undefined
  readonly utilization: number | undefined
  readonly exhausted: boolean
  readonly detail?: string
}

/** A usage limit as Tend carries it, from the facts a program's frame
 *  states: the reset moment in epoch seconds becomes an ISO string. */
export const usageLimitOf = (program: string, window: string, facts: UsageLimitFacts): UsageLimit => {
  const seconds = facts.resetsAtSeconds
  const isResetKnown = seconds !== undefined && Math.abs(seconds) <= LATEST_EPOCH_SECONDS
  return {
    window,
    ...(isResetKnown ? { resetsAt: new Date(seconds * 1000).toISOString() } : {}),
    ...(facts.utilization === undefined ? {} : { utilization: facts.utilization }),
    exhausted: facts.exhausted,
    detail: facts.detail ?? limitDetailOf(program, window, facts),
  }
}

export const withoutKey = <Value>(record: Readonly<Record<string, Value>>, key: string): Record<string, Value> =>
  Object.fromEntries(Object.entries(record).filter(([candidate]) => candidate !== key))

/** The text of a content block list (its `text` blocks, joined), or of a string. */
export const textBlocksOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content.map(block => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : "")).join("")
}

const compactNumber = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "")

/** '41.2k', '1m' — a token count as a status line prints it. */
export const tokensOf = (count: number): string => {
  if (count >= 1_000_000) return `${compactNumber(Math.round(count / 100_000) / 10)}m`
  if (count >= 1000) return `${compactNumber(Math.round(count / 100) / 10)}k`
  return String(count)
}

export type ToolPart = Extract<ConversationPart, { kind: "tool" }>

/** One tool part, however much of it is known yet: paint-time (no output),
 *  a cumulative partial (output, no detail), or the tool's close (both). */
export const toolBody = (
  callId: string,
  name: string,
  input: unknown,
  state: ToolPart["state"],
  rest: { readonly output?: string; readonly detail?: unknown } = {},
): ToolPart => ({
  kind: "tool",
  callId,
  name,
  ...(input === undefined ? {} : { input }),
  state,
  ...(rest.output === undefined ? {} : { output: rest.output }),
  ...(rest.detail === undefined ? {} : { detail: rest.detail }),
})

type TranscriptSelect = NonNullable<ChildTransport["transcript"]>["select"]

/** The transcript pager over a reading of the file's lines as rows: the
 *  page after the cursor (the start without one), and the next cursor when
 *  rows remain. */
export const selectOf = (rowsOf: (lines: readonly unknown[]) => readonly { item: ConversationItem; cursor: string }[]): TranscriptSelect =>
  (lines, page) => {
    const rows = rowsOf(lines)
    const from = page.cursor === undefined ? 0 : rows.findIndex(row => row.cursor === page.cursor) + 1
    const items = rows.slice(from, from + page.limit)
    return { items, ...(rows.length > from + items.length && items.length > 0 ? { next: items[items.length - 1]!.cursor } : {}) }
  }

// ---------------------------------------------------------------------------
// MCP elicitations — one reading for every program that relays them.
// ---------------------------------------------------------------------------

/** One field of an elicitation form, as the answer needs it back: its key
 *  in the content object, the value's type, and whether the server needs
 *  it. `options` are the exact values an enum takes. */
type ElicitedField = {
  readonly key: string
  readonly type: "string" | "number" | "integer" | "boolean" | "enum" | "enums"
  readonly required: boolean
  readonly options?: readonly string[]
}

/** What an elicitation ask remembers in its `detail`, under `elicitation`,
 *  so an answer given after a restart or from a phone encodes exactly as
 *  one given live. */
type ElicitationMemory =
  | { readonly mode: "form"; readonly fields: readonly ElicitedField[] }
  | { readonly mode: "url" }
  | { readonly mode: "unrenderable" }

/** An MCP elicitation as its program relays it: which server asks, its
 *  words, and either a form's JSON Schema or an address to open. `mode` is
 *  the program's own word — `form` (and the variants a program marks as
 *  forms), `url`, or one a later protocol adds. */
export type Elicitation = {
  readonly requestId: string
  readonly server: string
  readonly message: string
  readonly mode: string
  readonly form: boolean
  readonly schema?: unknown
  readonly url?: string
  readonly title?: string
  /** The adapter's own request memory, kept whole in the ask's `detail`. */
  readonly detail: Record<string, unknown>
}

/** The MCP answer: the program relays it to the server unchanged. */
export type ElicitationResult = {
  readonly action: "accept" | "decline" | "cancel"
  readonly content?: Readonly<Record<string, unknown>>
}

const ELICITATION_FIELDS_MAX = 32

const YES_NO = Object.freeze([
  { value: "true", label: "Yes" },
  { value: "false", label: "No" },
])

type FieldAsk = {
  readonly field: ElicitedField
  readonly question: ConversationQuestion
}

/** An enum's options: `oneOf`/`anyOf` const-and-title pairs, else `enum`
 *  with the legacy `enumNames` as its labels. */
const enumOptionsOf = (schema: Record<string, unknown>): { value: string; label: string }[] | undefined => {
  const titled = Array.isArray(schema.oneOf) ? schema.oneOf : Array.isArray(schema.anyOf) ? schema.anyOf : undefined
  if (titled !== undefined) {
    const options = titled.flatMap(option => (isRecord(option) && typeof option.const === "string" && option.const !== ""
      ? [{ value: option.const, label: stringOf(option.title) ?? option.const }]
      : []))
    return options.length === titled.length && options.length > 0 ? options : undefined
  }
  if (!Array.isArray(schema.enum)) return undefined
  const names = Array.isArray(schema.enumNames) ? schema.enumNames : []
  const options = schema.enum.flatMap((value, index) => (typeof value === "string" && value !== ""
    ? [{ value, label: stringOf(names[index]) ?? value }]
    : []))
  return options.length === schema.enum.length && options.length > 0 ? options : undefined
}

/** One property of a form as the question it becomes, or `undefined` for a
 *  property Tend cannot render faithfully (then the whole form is). */
const fieldAskOf = (key: string, schema: unknown, required: boolean): FieldAsk | undefined => {
  if (key === "" || !isRecord(schema)) return undefined
  const title = stringOf(schema.title)
  const description = stringOf(schema.description)
  const display = { title: title ?? key, message: description ?? title ?? key }
  const optional = required ? {} : { placeholder: "Optional" }
  switch (schema.type) {
    case "string": {
      if (schema.enum !== undefined || schema.oneOf !== undefined || schema.anyOf !== undefined) {
        const options = enumOptionsOf(schema)
        if (options === undefined) return undefined
        return { field: { key, type: "enum", required, options: options.map(option => option.value) }, question: { id: key, kind: "select", ...display, options } }
      }
      return { field: { key, type: "string", required }, question: { id: key, kind: "text", ...display, ...optional } }
    }
    case "number":
    case "integer":
      return { field: { key, type: schema.type, required }, question: { id: key, kind: "text", ...display, placeholder: schema.type === "integer" ? "A whole number" : "A number" } }
    case "boolean":
      return { field: { key, type: "boolean", required }, question: { id: key, kind: "select", ...display, options: YES_NO } }
    case "array": {
      const items = isRecord(schema.items) ? schema.items : undefined
      const options = items === undefined ? undefined : enumOptionsOf(items)
      if (options === undefined) return undefined
      return { field: { key, type: "enums", required, options: options.map(option => option.value) }, question: { id: key, kind: "select", ...display, options, multiple: true } }
    }
    default:
      return undefined
  }
}

/** A form's properties as questions, in the schema's own order, or
 *  `undefined` when any part of it is not one Tend renders whole. */
const formOf = (schema: unknown): FieldAsk[] | undefined => {
  if (!isRecord(schema) || (schema.type !== undefined && schema.type !== "object") || !isRecord(schema.properties)) return undefined
  const required = Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === "string") : []
  const entries = Object.entries(schema.properties)
  if (entries.length > ELICITATION_FIELDS_MAX) return undefined
  const fields = entries.map(([key, property]) => fieldAskOf(key, property, required.includes(key)))
  return fields.every((field): field is FieldAsk => field !== undefined) ? fields : undefined
}

const headOf = (elicitation: Elicitation): string => elicitation.title ?? `${elicitation.server} asks`

/**
 * An MCP elicitation as a Tend ask — never answered by Tend, always the
 * person's (C7). A form of one field is that field's own ask; several
 * fields are one `questions` ask, each answered on its own key; a form
 * with no fields is a confirmation. A URL elicitation is a permission
 * carrying the address as `open`, pressed by the person, never opened on
 * its own. A form Tend cannot render whole is still asked: a permission
 * carrying the server's words whose only answer is to decline — the
 * server hears the person's decline, not Tend's.
 */
export const elicitationAsk = (elicitation: Elicitation): ConversationAskRequest => {
  const { requestId, message } = elicitation
  const remember = (memory: ElicitationMemory): Record<string, unknown> => ({ ...elicitation.detail, elicitation: memory })
  if (!elicitation.form) {
    if (elicitation.mode === "url" && elicitation.url !== undefined && elicitation.url !== "") {
      return {
        requestId,
        kind: "permission",
        title: headOf(elicitation),
        message: `${message}\n\n${elicitation.url}`,
        open: elicitation.url,
        options: [
          { value: "accept", label: "I've completed it", description: "Tell the server the page is done." },
          { value: "decline", label: "Decline" },
        ],
        detail: remember({ mode: "url" }),
      }
    }
  } else {
    const fields = formOf(elicitation.schema)
    if (fields !== undefined) {
      const memory: ElicitationMemory = { mode: "form", fields: fields.map(field => field.field) }
      if (fields.length === 0) {
        return {
          requestId,
          kind: "permission",
          title: headOf(elicitation),
          message,
          options: [{ value: "accept", label: "Accept" }, { value: "decline", label: "Decline" }],
          detail: remember(memory),
        }
      }
      if (fields.length === 1) {
        const { question } = fields[0]!
        const { id: _id, title: _title, message: said, ...shape } = question
        return {
          requestId,
          ...shape,
          title: headOf(elicitation),
          message: said === undefined || said === message ? message : `${message}\n\n${said}`,
          detail: remember(memory),
        }
      }
      return { requestId, kind: "questions", title: headOf(elicitation), message, questions: fields.map(field => field.question), detail: remember(memory) }
    }
  }
  return {
    requestId,
    kind: "permission",
    title: headOf(elicitation),
    message: `${message}\n\nTend cannot show this request's ${elicitation.form ? "form" : `"${elicitation.mode}" mode`}; decline it here and answer it in the program itself.`,
    options: [{ value: "decline", label: "Decline" }],
    detail: remember({ mode: "unrenderable" }),
  }
}

const memoryOf = (detail: unknown): ElicitationMemory => {
  const memory = isRecord(detail) ? detail.elicitation : undefined
  if (!isRecord(memory)) return speakably("The elicitation's answer needs the ask's own form; it was not remembered.")
  if (memory.mode === "url" || memory.mode === "unrenderable") return { mode: memory.mode }
  if (memory.mode !== "form" || !Array.isArray(memory.fields)) return speakably("The elicitation's answer needs the ask's own form; it was not remembered.")
  const fields = memory.fields.flatMap((field: unknown): ElicitedField[] => {
    if (!isRecord(field) || typeof field.key !== "string" || typeof field.required !== "boolean") return []
    if (!["string", "number", "integer", "boolean", "enum", "enums"].includes(stringOf(field.type) ?? "")) return []
    const options = Array.isArray(field.options) ? field.options.filter((option): option is string => typeof option === "string") : undefined
    return [{ key: field.key, type: field.type as ElicitedField["type"], required: field.required, ...(options === undefined ? {} : { options }) }]
  })
  if (fields.length !== memory.fields.length) speakably("The elicitation's answer needs the ask's own form; it was not remembered.")
  return { mode: "form", fields }
}

/** One field's answer as the JSON value the server's schema names, or
 *  `undefined` for an optional field left blank. */
const fieldValueOf = (field: ElicitedField, answer: ConversationQuestionAnswer): unknown => {
  const named = `The field "${field.key}"`
  switch (field.type) {
    case "string": {
      if (answer.kind !== "text") return speakably(`${named} takes words.`)
      if (answer.text === "") return field.required ? speakably(`${named} is required.`) : undefined
      return answer.text
    }
    case "number":
    case "integer": {
      if (answer.kind !== "text") return speakably(`${named} takes a number.`)
      const text = answer.text.trim()
      if (text === "") return field.required ? speakably(`${named} is required.`) : undefined
      const value = Number(text)
      const wanted = field.type === "integer" ? "a whole number" : "a number"
      if (!Number.isFinite(value) || (field.type === "integer" && !Number.isInteger(value))) return speakably(`${named} takes ${wanted}, not "${answer.text}".`)
      return value
    }
    case "boolean":
      if (answer.kind !== "choice" || (answer.value !== "true" && answer.value !== "false")) return speakably(`${named} takes Yes or No.`)
      return answer.value === "true"
    case "enum":
      if (answer.kind !== "choice" || !(field.options ?? []).includes(answer.value)) return speakably(`${named} takes one of its options.`)
      return answer.value
    case "enums": {
      if (answer.kind !== "choices" || answer.values.some(value => !(field.options ?? []).includes(value))) return speakably(`${named} takes some of its options.`)
      return [...answer.values]
    }
  }
}

/** The person's answer to an elicitation ask as the MCP result: a whole
 *  cancel is `cancel`, an explicit decline `decline`, and a form's answers
 *  `accept` with content keyed by the schema's own property names. */
export const elicitationResult = (answer: ConversationAnswer, detail: unknown): ElicitationResult => {
  const memory = memoryOf(detail)
  if (answer.kind === "cancelled") return { action: "cancel" }
  if (memory.mode !== "form" || memory.fields.length === 0) {
    if (answer.kind !== "choice") return speakably("The elicitation takes one of its options.")
    if (answer.value === "decline") return { action: "decline" }
    if (answer.value === "accept" && memory.mode !== "unrenderable") return memory.mode === "form" ? { action: "accept", content: {} } : { action: "accept" }
    return speakably(`The elicitation takes one of its options, not "${answer.value}".`)
  }
  const content: Record<string, unknown> = Object.create(null) as Record<string, unknown>
  const put = (field: ElicitedField, leaf: ConversationQuestionAnswer): void => {
    const value = fieldValueOf(field, leaf)
    if (value !== undefined) Object.defineProperty(content, field.key, { value, enumerable: true, writable: true, configurable: true })
  }
  if (memory.fields.length === 1) {
    if (answer.kind === "answers") return speakably("The elicitation asks one field; answer it alone.")
    put(memory.fields[0]!, answer)
  } else {
    if (answer.kind !== "answers") return speakably("The elicitation asks several fields; answer each one.")
    const byKey = new Map(memory.fields.map(field => [field.key, field]))
    const seen = new Set<string>()
    for (const entry of answer.answers) {
      const field = byKey.get(entry.questionId)
      if (field === undefined) return speakably(`The elicitation asks no field "${entry.questionId}".`)
      if (seen.has(entry.questionId)) return speakably(`The elicitation's field "${entry.questionId}" was answered twice.`)
      seen.add(entry.questionId)
      put(field, entry.answer)
    }
    if (seen.size !== memory.fields.length) speakably("The elicitation needs an answer for every one of its fields.")
  }
  return { action: "accept", content: { ...content } }
}
