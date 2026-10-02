/**
 * The conversation stream's payloads (SDK-03): Tend's reading vocabulary,
 * with no program's words in it. `snapshot{state}` carries a
 * `ConversationSnapshot` — the daemon's own state plus the pager's page —
 * and `progress{event}` carries a `ConversationProgressEvent`: the paint
 * and the coarse moves, exact-decoded here the way every other wire line
 * is checked. The tolerance the old wire enjoyed existed only because its
 * payload was somebody else's protocol; that exemption is over.
 *
 * What stays opaque stays opaque: an item's `detail`, an ask's `detail`, a
 * tool part's `input` and `detail`. Tend ships them and reads nothing in
 * them; a program-supplied view may.
 */

import type {
  ConversationAskRequest,
  ConversationDelta,
  ConversationItem,
  ConversationPart,
  ConversationPreview,
  ConversationSwitch,
  ProgramFace,
  ConversationProgramsAnswer,
  ConversationTranscriptRow,
  ProgramDescription,
  ProgramSetting,
  UsageLimit,
} from "../../tend/src/index"
import type { ConversationPage, ConversationWidget } from "./conversation-pages"
import { ASK_KINDS, CONVERSATION_PROGRAM_STATES, isProgramLabel } from "./wire-vocabulary"
import {
  decodeQuestions,
  expectBoolean,
  expectKeys,
  expectNonEmptyString,
  expectNonNegativeInteger,
  expectNullableString,
  expectOneOf,
  expectRecord,
  expectSafeInteger,
  expectString,
  optionalProgramIcon,
  type Refuse,
} from "./decode"

export type { ConversationPreview, ConversationTranscriptRow }

/** The base liveness the stream carries; `waiting` is the glance's, derived
 *  from the pending asks, and `busy` carries the program's own word for an
 *  operation that refuses new words. */
export type ConversationWireStatus = "starting" | "idle" | "running" | "exited"

/** A chip as the SDK shapes it: printed words, and the optional reserved
 *  `id` (`context`) that names the one chip Tend reads. */
export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }
export type ConversationQueued = { readonly mode?: string; readonly message: string }
export type ConversationMode = { readonly id: string; readonly label: string; readonly queued?: true }
export type ConversationExit = { readonly code: number | null; readonly reason?: string }

/** The conversation snapshot as the stream carries it, whole. Every field
 *  a snapshot omits is wiped renderer-side (M0's lesson); the pager may
 *  defer an oversized control field through `page.details`. */
export type ConversationSnapshot = {
  /** The stream source's mark: this snapshot stands in for dropped paint. */
  readonly progressInterrupted?: boolean
  readonly epoch: number
  readonly revision: number
  readonly draft: string
  /** The person's sent words, oldest first: the composer's ↑ / ↓. */
  readonly sent: readonly string[]
  readonly status: ConversationWireStatus
  readonly busy: string | null
  readonly items: readonly ConversationTranscriptRow[]
  readonly pendingRequests: readonly ConversationAskRequest[]
  readonly statusLine: string | null
  readonly chips: readonly ConversationChip[]
  readonly widgets: readonly ConversationWidget[]
  readonly queue: readonly ConversationQueued[]
  readonly modes: readonly ConversationMode[]
  readonly program: ProgramDescription
  readonly exit: ConversationExit | null
  /** The usage limit the program last reported, until a turn settles
   *  without reporting one. */
  readonly limit?: UsageLimit
  readonly page?: ConversationPage
}

/** What rides `progress{event}`: the live paint (`item`, `delta`), the run
 *  pill, the coarse moves a consumer must not wait a settle for, and Tend's
 *  own `interrupted` mark. Everything else the daemon folds is snapshot
 *  truth and arrives as one. */
export type ConversationProgressEvent =
  | { readonly kind: "status"; readonly status: "idle" | "running" | "exited"; readonly busy?: string }
  | { readonly kind: "settled"; readonly cursor?: string }
  | { readonly kind: "item"; readonly item: ConversationItem; readonly cursor?: string; readonly preview?: ConversationPreview }
  | { readonly kind: "delta"; readonly delta: ConversationDelta }
  | { readonly kind: "request"; readonly ask: ConversationAskRequest }
  | { readonly kind: "answered"; readonly requestId: string }
  | { readonly kind: "statusLine"; readonly text: string | null }
  | { readonly kind: "chips"; readonly chips: readonly ConversationChip[] }
  | { readonly kind: "draft"; readonly text: string }
  | { readonly kind: "queue"; readonly queued: readonly ConversationQueued[] }
  | { readonly kind: "exited"; readonly code: number | null; readonly reason?: string }
  /** Paint past the preview budget was dropped: the transcript is dark
   *  until the next whole item or snapshot restores its footing. */
  | { readonly kind: "interrupted"; readonly reason: string }

export const CONVERSATION_PROGRESS_KINDS = Object.freeze([
  "status", "settled", "item", "delta", "request", "answered", "statusLine", "chips", "draft", "queue", "exited", "interrupted",
] as const)

const ITEM_ROLES = Object.freeze(["user", "agent", "tool", "note"] as const)
const PART_KINDS = Object.freeze(["text", "thinking", "tool", "note", "image"] as const)
const TOOL_STATES = Object.freeze(["running", "done", "failed"] as const)
const NOTE_KINDS = Object.freeze(["compaction", "system", "aborted", "error"] as const)
const DELTA_OPS = Object.freeze(["open", "append", "close"] as const)

/** The string under `key`, when the record carries one. */
export const optionalString = (record: Record<string, unknown>, key: string, where: string, refuse: Refuse): string | undefined =>
  Object.hasOwn(record, key) ? expectString(record[key], `${where}.${key}`, refuse) : undefined

/** `{ [key]: value }`, or nothing when the value is absent. */
export const spread = <Key extends string, Value>(key: Key, value: Value | undefined): { [K in Key]?: Value } =>
  (value === undefined ? {} : { [key]: value }) as { [K in Key]?: Value }

const decodeSwitchSide = (value: unknown, where: string, refuse: Refuse): ProgramFace => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["program", "label"], ["icon", "model", "effort"], where, refuse)
  if (!isProgramLabel(record.label)) refuse(`${where}.label must be one non-empty trimmed line`)
  return {
    program: expectNonEmptyString(record.program, `${where}.program`, refuse),
    label: record.label,
    ...spread("icon", optionalProgramIcon(record, "icon", where, refuse)),
    ...spread("model", optionalString(record, "model", where, refuse)),
    ...spread("effort", optionalString(record, "effort", where, refuse)),
  }
}

/** Tend's switch note's facts (`ConversationSwitch`), read hostile. */
export const decodeConversationSwitch = (value: unknown, where: string, refuse: Refuse): ConversationSwitch => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["from", "to", "caveats"], [], where, refuse)
  return {
    from: decodeSwitchSide(record.from, `${where}.from`, refuse),
    to: decodeSwitchSide(record.to, `${where}.to`, refuse),
    caveats: expectString(record.caveats, `${where}.caveats`, refuse),
  }
}

export const decodeConversationPart = (value: unknown, where: string, refuse: Refuse): ConversationPart => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, PART_KINDS, `${where}.kind`, refuse)
  switch (kind) {
    case "text":
    case "thinking":
      expectKeys(record, ["kind", "text"], [], where, refuse)
      return { kind, text: expectString(record.text, `${where}.text`, refuse) }
    case "tool": {
      expectKeys(record, ["kind", "callId", "name", "state"], ["input", "output", "detail"], where, refuse)
      const output = optionalString(record, "output", where, refuse)
      return {
        kind,
        callId: expectString(record.callId, `${where}.callId`, refuse),
        name: expectString(record.name, `${where}.name`, refuse),
        state: expectOneOf(record.state, TOOL_STATES, `${where}.state`, refuse),
        ...(Object.hasOwn(record, "input") ? { input: record.input } : {}),
        ...spread("output", output),
        ...(Object.hasOwn(record, "detail") ? { detail: record.detail } : {}),
      }
    }
    case "note": {
      expectKeys(record, ["kind", "text"], ["note", "switched"], where, refuse)
      const note = Object.hasOwn(record, "note") ? expectOneOf(record.note, NOTE_KINDS, `${where}.note`, refuse) : undefined
      const switched = Object.hasOwn(record, "switched") ? decodeConversationSwitch(record.switched, `${where}.switched`, refuse) : undefined
      return { kind, text: expectString(record.text, `${where}.text`, refuse), ...spread("note", note), ...spread("switched", switched) }
    }
    case "image": {
      expectKeys(record, ["kind"], ["mimeType"], where, refuse)
      return { kind, ...spread("mimeType", optionalString(record, "mimeType", where, refuse)) }
    }
  }
}

export const decodeConversationItem = (value: unknown, where: string, refuse: Refuse): ConversationItem => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["role", "parts"], ["at", "detail"], where, refuse)
  if (!Array.isArray(record.parts)) refuse(`${where}.parts must be an array`)
  return {
    role: expectOneOf(record.role, ITEM_ROLES, `${where}.role`, refuse),
    parts: record.parts.map((part, index) => decodeConversationPart(part, `${where}.parts[${index}]`, refuse)),
    ...spread("at", optionalString(record, "at", where, refuse)),
    ...(Object.hasOwn(record, "detail") ? { detail: record.detail } : {}),
  }
}

export const decodeConversationPreview = (value: unknown, where: string, refuse: Refuse): ConversationPreview => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, [], ["omitted", "fingerprint", "submittedFingerprint"], where, refuse)
  const preview: { -readonly [Key in keyof ConversationPreview]: ConversationPreview[Key] } = {}
  if (Object.hasOwn(record, "omitted")) {
    const omitted = expectRecord(record.omitted, `${where}.omitted`, refuse)
    expectKeys(omitted, ["bytes", "lines"], [], `${where}.omitted`, refuse)
    preview.omitted = {
      bytes: expectNonNegativeInteger(omitted.bytes, `${where}.omitted.bytes`, refuse),
      lines: expectNonNegativeInteger(omitted.lines, `${where}.omitted.lines`, refuse),
    }
  }
  const fingerprint = optionalString(record, "fingerprint", where, refuse)
  if (fingerprint !== undefined) preview.fingerprint = fingerprint
  const submitted = optionalString(record, "submittedFingerprint", where, refuse)
  if (submitted !== undefined) preview.submittedFingerprint = submitted
  return preview
}

export const decodeConversationDelta = (value: unknown, where: string, refuse: Refuse): ConversationDelta => {
  const record = expectRecord(value, where, refuse)
  const op = expectOneOf(record.op, DELTA_OPS, `${where}.op`, refuse)
  const part = expectNonNegativeInteger(record.part, `${where}.part`, refuse)
  switch (op) {
    case "open":
      expectKeys(record, ["part", "op", "body"], [], where, refuse)
      return { part, op, body: decodeConversationPart(record.body, `${where}.body`, refuse) }
    case "append":
      expectKeys(record, ["part", "op", "text"], [], where, refuse)
      return { part, op, text: expectString(record.text, `${where}.text`, refuse) }
    case "close":
      expectKeys(record, ["part", "op"], ["body"], where, refuse)
      return Object.hasOwn(record, "body")
        ? { part, op, body: decodeConversationPart(record.body, `${where}.body`, refuse) }
        : { part, op }
  }
}

/** One ask, whole — the desk's card and the composer read it; the program's
 *  `detail` rides opaque. A `questions` ask carries its questions and none
 *  of a single ask's own fields; a single ask carries no questions. */
export const decodeConversationAskRequest = (value: unknown, where: string, refuse: Refuse): ConversationAskRequest => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["requestId", "kind"], ["title", "message", "options", "lean", "placeholder", "allowFreeform", "multiple", "open", "expiresAt", "detail", "questions"], where, refuse)
  const requestId = expectString(record.requestId, `${where}.requestId`, refuse)
  if (requestId === "") refuse(`${where}.requestId must not be empty`)
  const kind = expectOneOf(record.kind, ASK_KINDS, `${where}.kind`, refuse)
  if (kind === "questions") {
    if (Object.hasOwn(record, "options") || Object.hasOwn(record, "lean") || Object.hasOwn(record, "placeholder") || Object.hasOwn(record, "allowFreeform") || Object.hasOwn(record, "multiple") || Object.hasOwn(record, "open")) {
      refuse(`${where}.questions asks its own questions; a single ask's fields ride a single ask alone`)
    }
    if (!Object.hasOwn(record, "questions")) refuse(`${where}.questions must hold at least one question`)
    return {
      requestId,
      kind,
      ...spread("title", optionalString(record, "title", where, refuse)),
      ...spread("message", optionalString(record, "message", where, refuse)),
      questions: decodeQuestions(record.questions, `${where}.questions`, refuse, null),
      ...spread("expiresAt", optionalString(record, "expiresAt", where, refuse)),
      ...(Object.hasOwn(record, "detail") ? { detail: record.detail } : {}),
    }
  }
  if (Object.hasOwn(record, "questions")) refuse(`${where}.questions rides a questions ask alone`)
  let options: ConversationAskRequest["options"]
  if (Object.hasOwn(record, "options")) {
    if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
    options = record.options.map((option, index) => {
      const at = `${where}.options[${index}]`
      const entry = expectRecord(option, at, refuse)
      expectKeys(entry, ["value", "label"], ["description"], at, refuse)
      return {
        value: expectNonEmptyString(entry.value, `${at}.value`, refuse),
        label: expectString(entry.label, `${at}.label`, refuse),
        ...spread("description", optionalString(entry, "description", at, refuse)),
      }
    })
  }
  if (Object.hasOwn(record, "multiple") && kind !== "select") refuse(`${where}.multiple rides a select alone`)
  const allowFreeform = Object.hasOwn(record, "allowFreeform") ? expectBoolean(record.allowFreeform, `${where}.allowFreeform`, refuse) : undefined
  const multiple = Object.hasOwn(record, "multiple") ? expectBoolean(record.multiple, `${where}.multiple`, refuse) : undefined
  return {
    requestId,
    kind,
    ...spread("title", optionalString(record, "title", where, refuse)),
    ...spread("message", optionalString(record, "message", where, refuse)),
    ...spread("options", options),
    ...spread("lean", optionalString(record, "lean", where, refuse)),
    ...spread("placeholder", optionalString(record, "placeholder", where, refuse)),
    ...spread("allowFreeform", allowFreeform),
    ...spread("multiple", multiple),
    ...spread("open", optionalString(record, "open", where, refuse)),
    ...spread("expiresAt", optionalString(record, "expiresAt", where, refuse)),
    ...(Object.hasOwn(record, "detail") ? { detail: record.detail } : {}),
  }
}

export const decodeChips = (value: unknown, where: string, refuse: Refuse): ConversationChip[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((chip, index) => {
    const at = `${where}[${index}]`
    const record = expectRecord(chip, at, refuse)
    expectKeys(record, ["label", "value"], ["id"], at, refuse)
    return {
      ...spread("id", optionalString(record, "id", at, refuse)),
      label: expectString(record.label, `${at}.label`, refuse),
      value: expectString(record.value, `${at}.value`, refuse),
    }
  })
}

export const decodeQueued = (value: unknown, where: string, refuse: Refuse): ConversationQueued[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => {
    const at = `${where}[${index}]`
    const record = expectRecord(entry, at, refuse)
    expectKeys(record, ["message"], ["mode"], at, refuse)
    return { message: expectString(record.message, `${at}.message`, refuse), ...spread("mode", optionalString(record, "mode", at, refuse)) }
  })
}

/** A usage limit, read hostile: a named window, a reset moment Date can
 *  read, a non-negative utilization, and the program's sentence. */
export const decodeUsageLimit = (value: unknown, where: string, refuse: Refuse): UsageLimit => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["window", "exhausted", "detail"], ["resetsAt", "utilization"], where, refuse)
  const resetsAt = optionalString(record, "resetsAt", where, refuse)
  if (resetsAt !== undefined && Number.isNaN(Date.parse(resetsAt))) refuse(`${where}.resetsAt must be a date`)
  const utilization = record.utilization
  const isUtilizationRead = typeof utilization === "number" && Number.isFinite(utilization) && utilization >= 0
  if (Object.hasOwn(record, "utilization") && !isUtilizationRead) refuse(`${where}.utilization must be a non-negative number`)
  return {
    window: expectNonEmptyString(record.window, `${where}.window`, refuse),
    ...spread("resetsAt", resetsAt),
    ...(isUtilizationRead ? { utilization } : {}),
    exhausted: expectBoolean(record.exhausted, `${where}.exhausted`, refuse),
    detail: expectString(record.detail, `${where}.detail`, refuse),
  }
}

/** One progress payload, exactly — a stranger is a protocol refusal, the
 *  same verdict a malformed envelope gets. */
export const decodeConversationProgress = (value: unknown, where: string, refuse: Refuse): ConversationProgressEvent => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, CONVERSATION_PROGRESS_KINDS, `${where}.kind`, refuse)
  switch (kind) {
    case "status": {
      expectKeys(record, ["kind", "status"], ["busy"], where, refuse)
      const status = expectOneOf(record.status, ["idle", "running", "exited"] as const, `${where}.status`, refuse)
      return { kind, status, ...spread("busy", optionalString(record, "busy", where, refuse)) }
    }
    case "settled":
      expectKeys(record, ["kind"], ["cursor"], where, refuse)
      return { kind, ...spread("cursor", optionalString(record, "cursor", where, refuse)) }
    case "item":
      expectKeys(record, ["kind", "item"], ["cursor", "preview"], where, refuse)
      return {
        kind,
        item: decodeConversationItem(record.item, `${where}.item`, refuse),
        ...spread("cursor", optionalString(record, "cursor", where, refuse)),
        ...(Object.hasOwn(record, "preview") ? { preview: decodeConversationPreview(record.preview, `${where}.preview`, refuse) } : {}),
      }
    case "delta":
      expectKeys(record, ["kind", "delta"], [], where, refuse)
      return { kind, delta: decodeConversationDelta(record.delta, `${where}.delta`, refuse) }
    case "request":
      expectKeys(record, ["kind", "ask"], [], where, refuse)
      return { kind, ask: decodeConversationAskRequest(record.ask, `${where}.ask`, refuse) }
    case "answered":
      expectKeys(record, ["kind", "requestId"], [], where, refuse)
      return { kind, requestId: expectString(record.requestId, `${where}.requestId`, refuse) }
    case "statusLine":
      expectKeys(record, ["kind", "text"], [], where, refuse)
      return { kind, text: expectNullableString(record.text, `${where}.text`, refuse) }
    case "chips":
      expectKeys(record, ["kind", "chips"], [], where, refuse)
      return { kind, chips: decodeChips(record.chips, `${where}.chips`, refuse) }
    case "draft":
      expectKeys(record, ["kind", "text"], [], where, refuse)
      return { kind, text: expectString(record.text, `${where}.text`, refuse) }
    case "queue":
      expectKeys(record, ["kind", "queued"], [], where, refuse)
      return { kind, queued: decodeQueued(record.queued, `${where}.queued`, refuse) }
    case "exited": {
      expectKeys(record, ["kind", "code"], ["reason"], where, refuse)
      const code = record.code === null ? null : expectSafeInteger(record.code, `${where}.code`, refuse)
      return { kind, code, ...spread("reason", optionalString(record, "reason", where, refuse)) }
    }
    case "interrupted":
      expectKeys(record, ["kind", "reason"], [], where, refuse)
      return { kind, reason: expectString(record.reason, `${where}.reason`, refuse) }
  }
}

/** The text of an item's text parts, joined — what a user turn says, what
 *  a witness is taken of. */
/** The program's setting with this id, when its description names one. */
export const settingOf = (program: ProgramDescription, id: string): ProgramSetting | undefined =>
  program.settings.find(setting => setting.id === id)

/** A catalog row's route: the id alone for a program that names its models
 *  by a bare id, else the provider beside it. */
export type ModelRoute = { readonly id: string } | { readonly provider: string; readonly id: string }

/** The reserved `model` setting's value is spelt `provider/id`, split at
 *  its first slash; a bare value is an id with no provider. */
export const splitModelValue = (value: string): ModelRoute => {
  const slash = value.indexOf("/")
  return slash > 0 && slash < value.length - 1
    ? { provider: value.slice(0, slash), id: value.slice(slash + 1) }
    : { id: value }
}

export const textOfItem = (item: ConversationItem): string =>
  item.parts.flatMap(part => (part.kind === "text" ? [part.text] : [])).join("")

/** A program's effort words: a list of non-empty strings. */
export const decodeEfforts = (value: unknown, where: string, refuse: Refuse): readonly string[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return (value as unknown[]).map((effort, index) => expectNonEmptyString(effort, `${where}[${index}]`, refuse))
}

/** `sessions.programs`'s answer, read hostile: the current program and
 *  every candidate row exactly — its id, label, state, whether it can be
 *  chosen, and the sentence it shows. `available` must agree with the
 *  state (only `ready` and `installed` can be chosen), so a row can never
 *  say one thing and do another. */
export const decodeConversationProgramsAnswer = (value: unknown, where: string, refuse: Refuse): ConversationProgramsAnswer => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["currentProgram", "programs"], [], where, refuse)
  const currentProgram = expectString(record.currentProgram, `${where}.currentProgram`, refuse)
  if (!Array.isArray(record.programs)) refuse(`${where}.programs must be an array`)
  const programs = (record.programs as unknown[]).map((row, index) => {
    const at = `${where}.programs[${index}]`
    const entry = expectRecord(row, at, refuse)
    expectKeys(entry, ["id", "label", "state", "available"], ["reason", "icon", "efforts"], at, refuse)
    const state = expectOneOf(entry.state, CONVERSATION_PROGRAM_STATES, `${at}.state`, refuse)
    const available = expectBoolean(entry.available, `${at}.available`, refuse)
    if (available !== (state === "ready" || state === "installed")) refuse(`${at}.available must agree with its state "${state}"`)
    return {
      id: expectNonEmptyString(entry.id, `${at}.id`, refuse),
      label: expectString(entry.label, `${at}.label`, refuse),
      ...spread("icon", optionalProgramIcon(entry, "icon", at, refuse)),
      state,
      available,
      ...(Object.hasOwn(entry, "reason") ? { reason: expectString(entry.reason, `${at}.reason`, refuse) } : {}),
      ...(Object.hasOwn(entry, "efforts") ? { efforts: decodeEfforts(entry.efforts, `${at}.efforts`, refuse) } : {}),
    }
  })
  return { currentProgram, programs }
}
