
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
import { CODE_MODE_RUNNING, type CodeModeRun } from "../../protocol/src/code-mode-run"

export const speakably: (message: string) => never = (message) => {
  throw new Error(message)
}

export class ModelCatalogUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`The model catalog is unavailable: ${reason}.`)
    this.name = "ModelCatalogUnavailable"
  }
}

export const catalogUnavailable = (reason: string): ModelCatalogUnavailable => new ModelCatalogUnavailable(reason)

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

export const stringOf = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

export const numberOf = (value: unknown): number | undefined => (typeof value === "number" && Number.isFinite(value) ? value : undefined)

export const UNNAMED_LIMIT_WINDOW = "usage"

const LATEST_EPOCH_SECONDS = 8_640_000_000_000

export const limitReachedDetailOf = (program: string, window: string): string => `${program}'s ${window} limit is reached.`

type UsageLimitFacts = {
  readonly resetsAtSeconds: number | undefined
  readonly utilization: number | undefined
  readonly exhausted: boolean
}

const limitDetailOf = (program: string, window: string, facts: UsageLimitFacts): string => {
  if (facts.exhausted) return limitReachedDetailOf(program, window)
  if (facts.utilization === undefined) return `${program} reported its ${window} limit.`
  return `${program}'s ${window} limit is ${Math.round(facts.utilization * 100)}% used.`
}

export const usageLimitOf = (program: string, window: string, facts: UsageLimitFacts): UsageLimit => {
  const seconds = facts.resetsAtSeconds
  const isResetKnown = seconds !== undefined && Math.abs(seconds) <= LATEST_EPOCH_SECONDS
  return {
    window,
    ...(isResetKnown ? { resetsAt: new Date(seconds * 1000).toISOString() } : {}),
    ...(facts.utilization === undefined ? {} : { utilization: facts.utilization }),
    exhausted: facts.exhausted,
    detail: limitDetailOf(program, window, facts),
  }
}

export const withoutKey = <Value>(record: Readonly<Record<string, Value>>, key: string): Record<string, Value> =>
  Object.fromEntries(Object.entries(record).filter(([candidate]) => candidate !== key))

export const textBlocksOf = (content: unknown): string => {
  if (typeof content === "string") return content
  if (!Array.isArray(content)) return ""
  return content.map(block => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? block.text : "")).join("")
}

const compactNumber = (value: number): string =>
  Number.isInteger(value) ? String(value) : value.toFixed(1).replace(/\.0$/, "")

export const tokensOf = (count: number): string => {
  if (count >= 1_000_000) return `${compactNumber(Math.round(count / 100_000) / 10)}m`
  if (count >= 1000) return `${compactNumber(Math.round(count / 100) / 10)}k`
  return String(count)
}

export type ToolPart = Extract<ConversationPart, { kind: "tool" }>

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

/** A program's code mode tool, and how a finished call's result reads as its run. */
export type CodeModeReading = {
  readonly tool: string
  readonly runOf: (result: { readonly output: string; readonly isFailed: boolean; readonly detail: unknown }) => CodeModeRun
}

/** `toolBody` for a program with a code mode: a call to its code mode tool
 *  carries `detail.codeMode` beside the program's own detail, running until
 *  its result reads as the run. */
export const toolBodyWith = (codeMode: CodeModeReading): typeof toolBody => (callId, name, input, state, rest = {}) => {
  const part = toolBody(callId, name, input, state, rest)
  const withRun = (run: CodeModeRun): ToolPart => ({ ...part, detail: { ...(isRecord(rest.detail) ? rest.detail : {}), codeMode: run } })
  if (name !== codeMode.tool) return part
  if (state === "running") return withRun(CODE_MODE_RUNNING)
  if (rest.output === undefined) return part
  return withRun(codeMode.runOf({ output: rest.output, isFailed: state === "failed", detail: rest.detail }))
}

const parsedOrUndefined = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The value a JSON text has so far while it is still being written: a string
 *  reads as far as it stands, complete members stay, and a member not yet
 *  readable is left out. Undefined when nothing is readable yet. */
export const partialJsonOf = (text: string): unknown => {
  let closing = ""
  let cut: { readonly at: number; readonly closing: string } | undefined
  let isInString = false
  let isEscaped = false
  let escapeAt = 0
  let hexLeft = 0
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index]
    if (isInString) {
      if (hexLeft > 0) hexLeft -= 1
      else if (isEscaped) {
        isEscaped = false
        hexLeft = char === "u" ? 4 : 0
      } else if (char === "\\") {
        isEscaped = true
        escapeAt = index
      } else if (char === '"') isInString = false
    } else if (char === '"') {
      isInString = true
    } else if (char === "{" || char === "[") {
      closing = `${char === "{" ? "}" : "]"}${closing}`
      cut = { at: index + 1, closing }
    } else if (char === "}" || char === "]") {
      closing = closing.slice(1)
      cut = { at: index + 1, closing }
    } else if (char === ",") {
      cut = { at: index, closing }
    }
  }
  const standing = isInString ? `${isEscaped || hexLeft > 0 ? text.slice(0, escapeAt) : text}"` : text
  const read = parsedOrUndefined(`${standing}${closing}`)
  if (read !== undefined || cut === undefined) return read
  return parsedOrUndefined(`${text.slice(0, cut.at)}${cut.closing}`)
}

type TranscriptSelect = NonNullable<ChildTransport["transcript"]>["select"]

type TranscriptRows = readonly { item: ConversationItem; cursor: string }[]

export const selectOf = (rowsOf: (lines: readonly unknown[]) => TranscriptRows): TranscriptSelect => {
  const decoded = new WeakMap<readonly unknown[], { readonly length: number; readonly rows: TranscriptRows; readonly at: ReadonlyMap<string, number> }>()
  const rowsRead = (lines: readonly unknown[]) => {
    const standing = decoded.get(lines)
    if (standing !== undefined && standing.length === lines.length) return standing
    const rows = rowsOf(lines)
    const at = new Map<string, number>()
    rows.forEach((row, index) => { if (!at.has(row.cursor)) at.set(row.cursor, index) })
    const read = { length: lines.length, rows, at }
    decoded.set(lines, read)
    return read
  }
  return (lines, page) => {
    const { rows, at } = rowsRead(lines)
    const from = page.cursor === undefined ? 0 : (at.get(page.cursor) ?? -1) + 1
    const items = rows.slice(from, from + page.limit)
    return { items, ...(rows.length > from + items.length && items.length > 0 ? { next: items[items.length - 1]!.cursor } : {}) }
  }
}


type ElicitedField = {
  readonly key: string
  readonly type: "string" | "number" | "integer" | "boolean" | "enum" | "enums"
  readonly required: boolean
  readonly options?: readonly string[]
}

type ElicitationMemory =
  | { readonly mode: "form"; readonly fields: readonly ElicitedField[] }
  | { readonly mode: "url" }
  | { readonly mode: "unrenderable" }

export type Elicitation = {
  readonly requestId: string
  readonly server: string
  readonly message: string
  readonly mode: string
  readonly form: boolean
  readonly schema?: unknown
  readonly url?: string
  readonly title?: string
  readonly detail: Record<string, unknown>
}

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

const formOf = (schema: unknown): FieldAsk[] | undefined => {
  if (!isRecord(schema) || (schema.type !== undefined && schema.type !== "object") || !isRecord(schema.properties)) return undefined
  const required = Array.isArray(schema.required) ? schema.required.filter((key): key is string => typeof key === "string") : []
  const entries = Object.entries(schema.properties)
  if (entries.length > ELICITATION_FIELDS_MAX) return undefined
  const fields = entries.map(([key, property]) => fieldAskOf(key, property, required.includes(key)))
  return fields.every((field): field is FieldAsk => field !== undefined) ? fields : undefined
}

const headOf = (elicitation: Elicitation): string => elicitation.title ?? `${elicitation.server} asks`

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
