/**
 * The hostile decoder's primitives, written once. Every exact-shape decoder
 * in Tend opens with the same handful of checks — an object, exactly these
 * keys, a string here, a boolean there — and differs only in what a refusal
 * *is*: a boot-stopping Error for the state document, a `ProtocolRefusal`
 * for the channel client, a caught `Refusal` in the renderer. So the
 * primitives take the refusal as a parameter and never decide what happens
 * next; `decoderWith(refuse)` binds them once for a module that has one.
 *
 * Imports only the vocabulary; no runtime, no DOM.
 */

import {
  ASK_KINDS,
  GLANCE_LINE_MAX,
  hasExactKeys,
  isProgramIcon,
  isProgramLabel,
  isRecord,
  isWebAddress,
  PROGRAM_LABEL_MAX,
  QUESTION_KINDS,
  SESSION_REF_OPTIONAL_KEYS,
  SESSION_REF_REQUIRED_KEYS,
  SESSION_REF_TARGET_KEYS,
  type ConversationAsk,
  type WireRequestCounts,
  type ConversationAskOption,
  type ConversationQuestion,
  type WireSessionRef,
} from "./wire-vocabulary"
import type { AgentModel } from "../../tend/src/agent-model"
import { WARNING_MOVES, type AgentFallback, type FallbackRules } from "../../tend/src/handoff"

export type Refuse = (detail: string) => never

export const expectRecord = (value: unknown, where: string, refuse: Refuse): Record<string, unknown> => {
  if (!isRecord(value)) refuse(`${where} must be an object`)
  return value
}

/** Every key present is known; every required key is present. */
export const expectKeys = (
  value: Record<string, unknown>,
  required: readonly string[],
  optional: readonly string[],
  where: string,
  refuse: Refuse,
): void => {
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) {
      refuse(`${where} carries an unknown key "${key}"`)
    }
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) refuse(`${where} is missing "${key}"`)
  }
}

export const expectExactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): void => expectKeys(value, keys, [], where, refuse)

/** An object carrying exactly `keys` — the two checks most decoders open with. */
export const expectExactRecord = (
  value: unknown,
  keys: readonly string[],
  where: string,
  refuse: Refuse,
): Record<string, unknown> => {
  const record = expectRecord(value, where, refuse)
  if (!hasExactKeys(record, keys)) expectExactKeys(record, keys, where, refuse)
  return record
}

export const expectString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string") refuse(`${where} must be a string`)
  return value
}

export const expectNonEmptyString = (value: unknown, where: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.length === 0) refuse(`${where} must be a non-empty string`)
  return value
}

export const expectNullableString = (value: unknown, where: string, refuse: Refuse): string | null =>
  value === null ? null : expectString(value, where, refuse)

export const expectBoolean = (value: unknown, where: string, refuse: Refuse): boolean => {
  if (typeof value !== "boolean") refuse(`${where} must be a boolean`)
  return value
}

/** A flag that is only ever written when set: `true`, or absent. */
export const expectTrue = (value: unknown, where: string, refuse: Refuse): true =>
  value === true ? true : refuse(`${where} must be true when present`)

export const expectSafeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) refuse(`${where} must be an integer`)
  return value
}

/** A revision, a count, a sequence: a safe integer that is not negative. */
export const expectNonNegativeInteger = (value: unknown, where: string, refuse: Refuse): number => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) {
    refuse(`${where} must be a non-negative integer`)
  }
  return value
}

/** One of a closed set of words, as the wire spells them. */
export const expectOneOf = <T extends string>(
  value: unknown,
  words: readonly T[],
  where: string,
  refuse: Refuse,
): T => {
  if (!(words as readonly unknown[]).includes(value)) refuse(`${where} is unknown`)
  return value as T
}

/** The primitives bound to one module's refusal. */
export const decoderWith = (refuse: Refuse) => ({
  refuse,
  expectRecord: (value: unknown, where: string) => expectRecord(value, where, refuse),
  expectKeys: (value: Record<string, unknown>, required: readonly string[], optional: readonly string[], where: string) =>
    expectKeys(value, required, optional, where, refuse),
  expectExactKeys: (value: Record<string, unknown>, keys: readonly string[], where: string) =>
    expectExactKeys(value, keys, where, refuse),
  expectExactRecord: (value: unknown, keys: readonly string[], where: string) =>
    expectExactRecord(value, keys, where, refuse),
  expectString: (value: unknown, where: string) => expectString(value, where, refuse),
  expectNonEmptyString: (value: unknown, where: string) => expectNonEmptyString(value, where, refuse),
  expectNullableString: (value: unknown, where: string) => expectNullableString(value, where, refuse),
  expectBoolean: (value: unknown, where: string) => expectBoolean(value, where, refuse),
  expectTrue: (value: unknown, where: string) => expectTrue(value, where, refuse),
  expectSafeInteger: (value: unknown, where: string) => expectSafeInteger(value, where, refuse),
  expectNonNegativeInteger: (value: unknown, where: string) => expectNonNegativeInteger(value, where, refuse),
  expectOneOf: <T extends string>(value: unknown, words: readonly T[], where: string) => expectOneOf(value, words, where, refuse),
})

/** A model as an agent choice names it: `{ modelId }` for a program that
 *  names its models by a bare id (Claude Code, Codex), `{ provider, modelId }`
 *  for one that routes them through a provider. Neither may be empty. */
export const decodeAgentModel = (
  value: unknown,
  where: string,
  refuse: Refuse,
): AgentModel => {
  const model = expectRecord(value, where, refuse)
  expectKeys(model, ["modelId"], ["provider"], where, refuse)
  const modelId = expectNonEmptyString(model.modelId, `${where}.modelId`, refuse)
  return Object.hasOwn(model, "provider")
    ? { provider: expectNonEmptyString(model.provider, `${where}.provider`, refuse), modelId }
    : { modelId }
}

/** The fallback's rules, exactly: what a warning does, the compaction
 *  floor (a whole percent), and whether a moved conversation goes back. */
export const decodeFallbackRules = (value: unknown, where: string, refuse: Refuse): FallbackRules => {
  const rules = expectExactRecord(value, ["onWarning", "compactFromPercent", "returnOnReset"], where, refuse)
  const compactFromPercent = expectSafeInteger(rules.compactFromPercent, `${where}.compactFromPercent`, refuse)
  if (compactFromPercent < 0 || compactFromPercent > 100) refuse(`${where}.compactFromPercent must be a percent from 0 to 100`)
  return {
    onWarning: expectOneOf(rules.onWarning, WARNING_MOVES, `${where}.onWarning`, refuse),
    compactFromPercent,
    returnOnReset: expectBoolean(rules.returnOnReset, `${where}.returnOnReset`, refuse),
  }
}

/** A fallback, exactly: at least one rung, and its rules beside them. */
export const decodeAgentFallback = (value: unknown, where: string, refuse: Refuse): AgentFallback => {
  const fallback = expectExactRecord(value, ["rungs", "rules"], where, refuse)
  if (!Array.isArray(fallback.rungs) || fallback.rungs.length === 0) refuse(`${where}.rungs must be a non-empty array of agent choices`)
  return {
    rungs: (fallback.rungs as unknown[]).map((rung, index) => decodeAgentChoice(rung, `${where}.rungs[${index}]`, refuse)),
    rules: decodeFallbackRules(fallback.rules, `${where}.rules`, refuse),
  }
}

/** One layer's words about an agent choice, exactly: a program id, a
 *  model, an effort, an account — each optional, nothing else. */
export const decodeAgentOverride = (
  value: unknown,
  where: string,
  refuse: Refuse,
): { program?: string; model?: AgentModel; effort?: string; account?: string } => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, [], ["program", "model", "effort", "account"], where, refuse)
  return {
    ...(Object.hasOwn(record, "program") ? { program: expectNonEmptyString(record.program, `${where}.program`, refuse) } : {}),
    ...(Object.hasOwn(record, "model") ? { model: decodeAgentModel(record.model, `${where}.model`, refuse) } : {}),
    ...(Object.hasOwn(record, "effort") ? { effort: expectString(record.effort, `${where}.effort`, refuse) } : {}),
    ...(Object.hasOwn(record, "account") ? { account: expectString(record.account, `${where}.account`, refuse) } : {}),
  }
}

/** A whole agent choice: an override that names its program. */
export const decodeAgentChoice = (
  value: unknown,
  where: string,
  refuse: Refuse,
): { program: string; model?: AgentModel; effort?: string; account?: string } => {
  const override = decodeAgentOverride(value, where, refuse)
  return { ...override, program: expectNonEmptyString(override.program, `${where}.program`, refuse) }
}

/** The most questions one `questions` ask may carry. */
export const CONVERSATION_QUESTIONS_MAX = 32

/** One question option: the program's exact value beside its label, and the
 *  program's own description where it wrote one. The glance clips the label
 *  and the description to a line; the request does not — the value is
 *  identity and is never clipped either way. */
const decodeQuestionOption = (
  value: unknown,
  where: string,
  refuse: Refuse,
  labelLimit: number | null,
): ConversationAskOption => {
  const entry = expectRecord(value, where, refuse)
  expectKeys(entry, ["value", "label"], ["description"], where, refuse)
  const optionValue = expectNonEmptyString(entry.value, `${where}.value`, refuse)
  const label = expectString(entry.label, `${where}.label`, refuse)
  if (labelLimit !== null && label.length > labelLimit) refuse(`${where}.label must be at most ${labelLimit} characters`)
  if (!Object.hasOwn(entry, "description")) return { value: optionValue, label }
  const description = expectString(entry.description, `${where}.description`, refuse)
  if (labelLimit !== null && description.length > labelLimit) refuse(`${where}.description must be at most ${labelLimit} characters`)
  return { value: optionValue, label, description }
}

/** The optional keys one question kind carries. */
const questionOptionalKeys = (kind: ConversationQuestion["kind"]): readonly string[] => {
  const base = ["title", "message", "placeholder"]
  if (kind === "select") return [...base, "options", "allowFreeform", "multiple"]
  if (kind === "secret") return [...base, "open"]
  return base
}

/** One question inside a `questions` ask, whole. `labelLimit` is the
 *  glance's line when this reads a glance, and null when it reads the
 *  program's own request. Every kind carries its own optional keys and
 *  refuses the rest: options, `allowFreeform` and `multiple` ride a select
 *  alone, `open` rides a secret alone. */
const decodeQuestion = (value: unknown, where: string, refuse: Refuse, labelLimit: number | null): ConversationQuestion => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, QUESTION_KINDS, `${where}.kind`, refuse)
  expectKeys(record, ["id", "kind"], questionOptionalKeys(kind), where, refuse)
  const id = expectNonEmptyString(record.id, `${where}.id`, refuse)
  const title = Object.hasOwn(record, "title") ? expectString(record.title, `${where}.title`, refuse) : undefined
  const message = Object.hasOwn(record, "message") ? expectString(record.message, `${where}.message`, refuse) : undefined
  const placeholder = Object.hasOwn(record, "placeholder") ? expectString(record.placeholder, `${where}.placeholder`, refuse) : undefined
  const spread = { ...(title === undefined ? {} : { title }), ...(message === undefined ? {} : { message }), ...(placeholder === undefined ? {} : { placeholder }) }
  if (kind === "secret") {
    if (!Object.hasOwn(record, "open")) return { id, kind, ...spread }
    const open = expectNonEmptyString(record.open, `${where}.open`, refuse)
    if (!isWebAddress(open)) refuse(`${where}.open must be a web address`)
    return { id, kind, ...spread, open }
  }
  if (kind === "text") return { id, kind, ...spread }
  const allowFreeform = Object.hasOwn(record, "allowFreeform") ? expectBoolean(record.allowFreeform, `${where}.allowFreeform`, refuse) : undefined
  const multiple = Object.hasOwn(record, "multiple") ? expectBoolean(record.multiple, `${where}.multiple`, refuse) : undefined
  if (Object.hasOwn(record, "options") && !Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const options = Array.isArray(record.options)
    ? record.options.map((option, index) => decodeQuestionOption(option, `${where}.options[${index}]`, refuse, labelLimit))
    : []
  return {
    id,
    kind,
    ...spread,
    options,
    ...(allowFreeform === undefined ? {} : { allowFreeform }),
    ...(multiple === undefined ? {} : { multiple }),
  }
}

/** A `questions` ask's list, whole: between one and thirty-two questions,
 *  each id non-empty and unique inside the request. No question nests a
 *  group and none carries a permission. */
export const decodeQuestions = (value: unknown, where: string, refuse: Refuse, labelLimit: number | null): ConversationQuestion[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  if (value.length === 0 || value.length > CONVERSATION_QUESTIONS_MAX) {
    refuse(`${where} must hold between 1 and ${CONVERSATION_QUESTIONS_MAX} questions`)
  }
  const questions = value.map((entry, index) => decodeQuestion(entry, `${where}[${index}]`, refuse, labelLimit))
  const ids = new Set(questions.map(question => question.id))
  if (ids.size !== questions.length) refuse(`${where} carries duplicate question ids`)
  return questions
}

/** An optional program mark at `key`: SVG path data or refused. */
export const optionalProgramIcon = (record: Record<string, unknown>, key: string, where: string, refuse: Refuse): string | undefined => {
  if (!Object.hasOwn(record, key)) return undefined
  if (!isProgramIcon(record[key])) refuse(`${where}.${key} must be SVG path data`)
  return record[key] as string
}

/** A conversation glance's program face (`CONVERSATION_PROGRAM_FACE_KEYS`),
 *  read hostile beside its `program` id: the name one bounded line, the
 *  mark path data only. Each is optional — an older daemon's glance names
 *  neither. The three glance decoders share this, so none can drift. */
export const decodeProgramFace = (
  record: Record<string, unknown>,
  where: string,
  refuse: Refuse,
): { programLabel?: string; programIcon?: string } => {
  if (Object.hasOwn(record, "programLabel") && !isProgramLabel(record.programLabel)) {
    refuse(`${where}.programLabel must be one non-empty trimmed line of at most ${PROGRAM_LABEL_MAX} characters`)
  }
  const icon = optionalProgramIcon(record, "programIcon", where, refuse)
  return {
    ...(Object.hasOwn(record, "programLabel") ? { programLabel: record.programLabel as string } : {}),
    ...(icon === undefined ? {} : { programIcon: icon }),
  }
}

/** A station's declared agent (AG-03), the same in all three decoders:
 *  `agent`, its catalog id, one non-empty string; beside it its face
 *  (`STATION_AGENT_FACE_KEYS`), read hostile the way `decodeProgramFace`
 *  reads a glance's — the name one bounded line, the mark path data only,
 *  and neither without the id they describe. Each is optional: a station
 *  declaring no agent names none, an older daemon's snapshot no face. */
export const decodeDeclaredAgent = (
  record: Record<string, unknown>,
  where: string,
  refuse: Refuse,
): { agent?: string; agentLabel?: string; agentIcon?: string } => {
  const hasAgent = Object.hasOwn(record, "agent")
  const hasLabel = Object.hasOwn(record, "agentLabel")
  const hasIcon = Object.hasOwn(record, "agentIcon")
  if (hasAgent && (typeof record.agent !== "string" || record.agent === "")) {
    refuse(`${where}.agent must be a non-empty program id`)
  }
  if ((hasLabel || hasIcon) && !hasAgent) {
    refuse(`${where}.agentLabel and ${where}.agentIcon ride beside ${where}.agent`)
  }
  if (hasLabel && !isProgramLabel(record.agentLabel)) {
    refuse(`${where}.agentLabel must be one non-empty trimmed line of at most ${PROGRAM_LABEL_MAX} characters`)
  }
  const icon = optionalProgramIcon(record, "agentIcon", where, refuse)
  return {
    ...(hasAgent ? { agent: record.agent as string } : {}),
    ...(hasLabel ? { agentLabel: record.agentLabel as string } : {}),
    ...(icon === undefined ? {} : { agentIcon: icon }),
  }
}

/** The glance's `ask` (R10), the same in all three decoders: an exact
 *  record — requestId · kind · options for a select or a permission ·
 *  allowFreeform and multiple for a select alone · open for a secret alone ·
 *  questions for a `questions` ask — every option an exact `{value, label}`
 *  record: the value the program's own, never clipped, and the label at most
 *  a glance line. A `questions` ask keeps every question and its values;
 *  nothing is collapsed. */
export const decodeConversationAsk = (value: unknown, where: string, refuse: Refuse): ConversationAsk => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["requestId", "kind"], ["options", "allowFreeform", "multiple", "open", "questions"], where, refuse)
  const requestId = expectNonEmptyString(record.requestId, `${where}.requestId`, refuse)
  const kind = expectOneOf(record.kind, ASK_KINDS, `${where}.kind`, refuse)
  if (kind === "questions") {
    if (Object.hasOwn(record, "options") || Object.hasOwn(record, "allowFreeform") || Object.hasOwn(record, "multiple") || Object.hasOwn(record, "open")) {
      refuse(`${where}.questions rides a questions ask alone`)
    }
    if (!Object.hasOwn(record, "questions")) refuse(`${where}.questions must hold at least one question`)
    return { requestId, kind, questions: decodeQuestions(record.questions, `${where}.questions`, refuse, GLANCE_LINE_MAX) }
  }
  if (Object.hasOwn(record, "questions")) refuse(`${where}.questions rides a questions ask alone`)
  if (Object.hasOwn(record, "open")) {
    if (kind !== "secret") refuse(`${where}.open rides a secret alone`)
    if (Object.hasOwn(record, "options") || Object.hasOwn(record, "allowFreeform") || Object.hasOwn(record, "multiple")) refuse(`${where}.options ride a select or a permission alone`)
    const open = expectNonEmptyString(record.open, `${where}.open`, refuse)
    if (!isWebAddress(open)) refuse(`${where}.open must be a web address`)
    return { requestId, kind, open }
  }
  if (Object.hasOwn(record, "allowFreeform") && kind !== "select") refuse(`${where}.allowFreeform rides a select alone`)
  if (Object.hasOwn(record, "multiple") && kind !== "select") refuse(`${where}.multiple rides a select alone`)
  const allowFreeform = Object.hasOwn(record, "allowFreeform") ? expectBoolean(record.allowFreeform, `${where}.allowFreeform`, refuse) : undefined
  const multiple = Object.hasOwn(record, "multiple") ? expectBoolean(record.multiple, `${where}.multiple`, refuse) : undefined
  const spread = { ...(allowFreeform === undefined ? {} : { allowFreeform }), ...(multiple === undefined ? {} : { multiple }) }
  if (!Object.hasOwn(record, "options")) return { requestId, kind, ...spread }
  if (kind !== "select" && kind !== "permission") refuse(`${where}.options ride a select or a permission alone`)
  if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const options = record.options.map((option, index) => {
    const at = `${where}.options[${index}]`
    const entry = expectExactRecord(option, ["value", "label"], at, refuse)
    const optionValue = expectNonEmptyString(entry.value, `${at}.value`, refuse)
    const label = expectString(entry.label, `${at}.label`, refuse)
    if (label.length > GLANCE_LINE_MAX) refuse(`${at}.label must be at most ${GLANCE_LINE_MAX} characters`)
    return { value: optionValue, label }
  })
  return { requestId, kind, options, ...spread }
}

/** A session's refs, the same in all three decoders: a list of exact
 *  records — kind · id · a url · a target naming a station and a desk —
 *  every field a string. The bounds are the SDK's tool schema at the verb;
 *  a decoder refuses only a shape it cannot read. */
export const decodeSessionRefs = (value: unknown, where: string, refuse: Refuse): WireSessionRef[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => {
    const at = `${where}[${index}]`
    const record = expectRecord(entry, at, refuse)
    expectKeys(record, SESSION_REF_REQUIRED_KEYS, SESSION_REF_OPTIONAL_KEYS, at, refuse)
    const kind = expectNonEmptyString(record.kind, `${at}.kind`, refuse)
    const id = expectNonEmptyString(record.id, `${at}.id`, refuse)
    const url = Object.hasOwn(record, "url") ? { url: expectString(record.url, `${at}.url`, refuse) } : {}
    if (!Object.hasOwn(record, "target")) return { kind, id, ...url }
    const target = expectExactRecord(record.target, SESSION_REF_TARGET_KEYS, `${at}.target`, refuse)
    return {
      kind,
      id,
      ...url,
      target: {
        station: expectNonEmptyString(target.station, `${at}.target.station`, refuse),
        desk: expectNonEmptyString(target.desk, `${at}.target.desk`, refuse),
      },
    }
  })
}

/** A station's request counts, the same in both snapshot decoders: exactly
 *  `waiting` and `asked`, each a non-negative integer. */
export const decodeRequestCounts = (value: unknown, where: string, refuse: Refuse): WireRequestCounts => {
  const record = expectExactRecord(value, ["waiting", "asked"], where, refuse)
  return {
    waiting: expectNonNegativeInteger(record.waiting, `${where}.waiting`, refuse),
    asked: expectNonNegativeInteger(record.asked, `${where}.asked`, refuse),
  }
}
