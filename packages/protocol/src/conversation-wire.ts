
import type {
  ConversationAskRequest,
  ConversationDelta,
  ConversationItem,
  ConversationPart,
  ConversationPreview,
  ConversationSwitch,
  ProgramFace,
  ConversationProgramsAnswer,
  ConversationRecallAnswer,
  ConversationTranscriptRow,
  ConversationWithdrawAnswer,
  MessageDelivery,
  ProgramDescription,
  ProgramSetting,
  UploadedFile,
  UsageLimit,
  UsageLimitMeanwhile,
} from "../../tend/src/index"
import { MESSAGE_DELIVERIES } from "../../tend/src/catalogue"
import type { CommentBoard, LetterComment } from "./board-comment-letters"
import { recordedTurnOf, stampedLetter, type ConversationPage, type Letter, type LetterContent, type LetterSender, type MailPress, type Presser, type Said, type Speaker, type TurnSpeaker, type ConversationWidget, type SentBlock, type SentBoard, type SentTurn } from "./conversation-pages"
import { ASK_KINDS, CONVERSATION_PROGRAM_STATES, isProgramLabel } from "./wire-vocabulary"
import {
  decodeQuestions,
  expectBoolean,
  expectKeys,
  expectList,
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

export type ConversationWireStatus = "starting" | "idle" | "running" | "exited"

export type ConversationChip = { readonly id?: string; readonly label: string; readonly value: string }
export type ConversationQueued = { readonly delivery: MessageDelivery; readonly message: string; readonly said?: Said }
export type ConversationExit = { readonly code: number | null; readonly reason?: string }

export type ConversationSnapshot = {
  readonly progressInterrupted?: boolean
  readonly epoch: number
  readonly revision: number
  readonly draft: string
  readonly sent: readonly string[]
  readonly status: ConversationWireStatus
  readonly busy: string | null
  readonly items: readonly ConversationTranscriptRow[]
  readonly pendingRequests: readonly ConversationAskRequest[]
  readonly statusLine: string | null
  readonly chips: readonly ConversationChip[]
  readonly widgets: readonly ConversationWidget[]
  readonly queue: readonly ConversationQueued[]
  readonly deliveries: readonly MessageDelivery[]
  readonly program: ProgramDescription
  readonly exit: ConversationExit | null
  readonly limit?: UsageLimit
  readonly page?: ConversationPage
}

export type ConversationProgressEvent =
  | { readonly kind: "status"; readonly status: "idle" | "running" | "exited"; readonly busy?: string }
  | { readonly kind: "settled"; readonly cursor?: string }
  | { readonly kind: "item"; readonly item: ConversationItem; readonly cursor?: string; readonly preview?: ConversationPreview; readonly turn?: SentTurn; readonly said?: Said }
  | { readonly kind: "delta"; readonly delta: ConversationDelta }
  | { readonly kind: "request"; readonly ask: ConversationAskRequest }
  | { readonly kind: "answered"; readonly requestId: string }
  | { readonly kind: "statusLine"; readonly text: string | null }
  | { readonly kind: "chips"; readonly chips: readonly ConversationChip[] }
  | { readonly kind: "draft"; readonly text: string }
  | { readonly kind: "queue"; readonly queued: readonly ConversationQueued[] }
  | { readonly kind: "exited"; readonly code: number | null; readonly reason?: string }
  | { readonly kind: "interrupted"; readonly reason: string }

export const CONVERSATION_PROGRESS_KINDS = Object.freeze([
  "status", "settled", "item", "delta", "request", "answered", "statusLine", "chips", "draft", "queue", "exited", "interrupted",
] as const)

const ITEM_ROLES = Object.freeze(["user", "agent", "tool", "note"] as const)
const PART_KINDS = Object.freeze(["text", "thinking", "tool", "note", "image"] as const)
const TOOL_STATES = Object.freeze(["running", "done", "failed"] as const)
const NOTE_KINDS = Object.freeze(["compaction", "system", "aborted", "error", "restart"] as const)
const DELTA_OPS = Object.freeze(["open", "append", "close"] as const)

export const optionalString = (record: Record<string, unknown>, key: string, where: string, refuse: Refuse): string | undefined =>
  Object.hasOwn(record, key) ? expectString(record[key], `${where}.${key}`, refuse) : undefined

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
      expectKeys(record, ["kind", "callId", "name", "state"], ["input", "inputCompleteness", "output", "detail"], where, refuse)
      const output = optionalString(record, "output", where, refuse)
      return {
        kind,
        callId: expectString(record.callId, `${where}.callId`, refuse),
        name: expectString(record.name, `${where}.name`, refuse),
        state: expectOneOf(record.state, TOOL_STATES, `${where}.state`, refuse),
        ...(Object.hasOwn(record, "input") ? { input: record.input } : {}),
        ...(Object.hasOwn(record, "inputCompleteness") ? { inputCompleteness: expectOneOf(record.inputCompleteness, ["preview", "complete"] as const, `${where}.inputCompleteness`, refuse) } : {}),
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

const decodeSentBlock = (value: unknown, where: string, refuse: Refuse): SentBlock => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["name", "text"], [], where, refuse)
  return { name: expectNonEmptyString(record.name, `${where}.name`, refuse), text: expectString(record.text, `${where}.text`, refuse) }
}

const decodeSentBoard = (value: unknown, where: string, refuse: Refuse): SentBoard | null => {
  if (value === null) return null
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["inline", "file"] as const, `${where}.kind`, refuse)
  if (kind === "file") {
    expectKeys(record, ["kind"], [], where, refuse)
    return { kind }
  }
  expectKeys(record, ["kind", "text"], [], where, refuse)
  return { kind, text: expectString(record.text, `${where}.text`, refuse) }
}

export const decodeSentTurn = (value: unknown, where: string, refuse: Refuse): SentTurn => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["words", "blocks", "board", "files"], [], where, refuse)
  return {
    words: expectString(record.words, `${where}.words`, refuse),
    blocks: expectList(record.blocks, `${where}.blocks`, refuse, decodeSentBlock),
    board: decodeSentBoard(record.board, `${where}.board`, refuse),
    files: expectList(record.files, `${where}.files`, refuse, (entry, at) => {
      const file = expectRecord(entry, at, refuse)
      expectKeys(file, ["name"], [], at, refuse)
      return { name: expectString(file.name, `${at}.name`, refuse) }
    }),
  }
}

const decodeSpeaker = (value: unknown, where: string, refuse: Refuse): Speaker => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["session", "station", "user", "tend"] as const, `${where}.kind`, refuse)
  switch (kind) {
    case "session":
      expectKeys(record, ["kind", "name"], [], where, refuse)
      return { kind, name: expectNonEmptyString(record.name, `${where}.name`, refuse) }
    case "station":
      expectKeys(record, ["kind", "stationId", "title"], [], where, refuse)
      return { kind, stationId: expectNonEmptyString(record.stationId, `${where}.stationId`, refuse), title: expectNonEmptyString(record.title, `${where}.title`, refuse) }
    case "user":
    case "tend":
      expectKeys(record, ["kind"], [], where, refuse)
      return { kind }
  }
}

/** Who spoke one kept turn: a station by its id, Tend, or the person. */
export const decodeTurnSpeaker = (value: unknown, where: string, refuse: Refuse): TurnSpeaker => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["station", "tend", "person"] as const, `${where}.kind`, refuse)
  if (kind !== "station") {
    expectKeys(record, ["kind"], [], where, refuse)
    return { kind }
  }
  expectKeys(record, ["kind", "stationId"], [], where, refuse)
  return { kind, stationId: expectNonEmptyString(record.stationId, `${where}.stationId`, refuse) }
}

const decodeCommentBoard = (value: unknown, where: string, refuse: Refuse): CommentBoard => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["id", "name", "holder", "revision"], [], where, refuse)
  const holder = expectRecord(record.holder, `${where}.holder`, refuse)
  expectKeys(holder, ["kind", "id"], [], `${where}.holder`, refuse)
  return {
    id: expectString(record.id, `${where}.id`, refuse),
    name: expectNullableString(record.name, `${where}.name`, refuse),
    holder: { kind: expectOneOf(holder.kind, ["session", "station"] as const, `${where}.holder.kind`, refuse), id: expectString(holder.id, `${where}.holder.id`, refuse) },
    revision: expectNonNegativeInteger(record.revision, `${where}.revision`, refuse),
  }
}

const decodeLetterComment = (value: unknown, where: string, refuse: Refuse): LetterComment => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["id", "shape", "element", "body"], [], where, refuse)
  const element = record.element === null ? null : expectRecord(record.element, `${where}.element`, refuse)
  if (element !== null) expectKeys(element, ["selector", "text"], [], `${where}.element`, refuse)
  return {
    id: expectString(record.id, `${where}.id`, refuse),
    shape: expectString(record.shape, `${where}.shape`, refuse),
    element: element === null ? null : { selector: expectString(element.selector, `${where}.element.selector`, refuse), text: expectString(element.text, `${where}.element.text`, refuse) },
    body: expectString(record.body, `${where}.body`, refuse),
  }
}

const decodeLetterContent = (value: unknown, where: string, refuse: Refuse): LetterContent => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["words", "board-comments", "board-reply"] as const, `${where}.kind`, refuse)
  switch (kind) {
    case "words":
      expectKeys(record, ["kind", "body"], [], where, refuse)
      return { kind, body: expectString(record.body, `${where}.body`, refuse) }
    case "board-comments":
      expectKeys(record, ["kind", "board", "comments"], [], where, refuse)
      return {
        kind,
        board: decodeCommentBoard(record.board, `${where}.board`, refuse),
        comments: expectList(record.comments, `${where}.comments`, refuse, (comment, at) => decodeLetterComment(comment, at, refuse)),
      }
    case "board-reply":
      expectKeys(record, ["kind", "board", "comment", "body"], [], where, refuse)
      return {
        kind,
        board: decodeCommentBoard(record.board, `${where}.board`, refuse),
        comment: decodeLetterComment(record.comment, `${where}.comment`, refuse),
        body: expectString(record.body, `${where}.body`, refuse),
      }
  }
}

const decodePresser = (value: unknown, where: string, refuse: Refuse): Presser => {
  const speaker = decodeSpeaker(value, where, refuse)
  if (speaker.kind === "user" || speaker.kind === "session") return speaker
  return refuse(`${where}.kind must be "user" or "session"`)
}

const decodeMailPress = (value: unknown, where: string, refuse: Refuse): MailPress => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["action", "by"], [], where, refuse)
  return { action: expectNonEmptyString(record.action, `${where}.action`, refuse), by: decodePresser(record.by, `${where}.by`, refuse) }
}

const decodeLetterSender = (value: unknown, where: string, refuse: Refuse): LetterSender => {
  const record = expectRecord(value, where, refuse)
  if (record.kind !== "press") return decodeSpeaker(record, where, refuse)
  expectKeys(record, ["kind", "stationId", "title", "action", "by"], [], where, refuse)
  return {
    kind: "press",
    stationId: expectNonEmptyString(record.stationId, `${where}.stationId`, refuse),
    title: expectNonEmptyString(record.title, `${where}.title`, refuse),
    action: expectNonEmptyString(record.action, `${where}.action`, refuse),
    by: decodePresser(record.by, `${where}.by`, refuse),
  }
}

/** A letter carried in a handoff file from before its sender was resolved
 *  keeps its press on the stamp, or none when presses were not stamped. */
const decodeLetter = (value: unknown, where: string, refuse: Refuse): Letter => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["from", "mail", "content"], [], where, refuse)
  const from = decodeLetterSender(record.from, `${where}.from`, refuse)
  const content = decodeLetterContent(record.content, `${where}.content`, refuse)
  if (record.mail === null) return { from, mail: null, content }
  const mail = expectRecord(record.mail, `${where}.mail`, refuse)
  expectKeys(mail, ["via", "tags", "revision"], ["press"], `${where}.mail`, refuse)
  const stamp = {
    via: expectNullableString(mail.via, `${where}.mail.via`, refuse),
    tags: expectList(mail.tags, `${where}.mail.tags`, refuse, (tag, at) => expectString(tag, at, refuse)),
    revision: expectNonNegativeInteger(mail.revision, `${where}.mail.revision`, refuse),
  }
  const press = mail.press === undefined || mail.press === null ? null : decodeMailPress(mail.press, `${where}.mail.press`, refuse)
  return stampedLetter(from, press, stamp, content)
}

export const decodeSaid = (value: unknown, where: string, refuse: Refuse): Said => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["letters"], [], where, refuse)
  return { letters: expectList(record.letters, `${where}.letters`, refuse, (letter, at) => decodeLetter(letter, at, refuse)) }
}

export const turnOfRow = (row: { readonly item: ConversationItem; readonly turn?: SentTurn }): SentTurn =>
  row.turn ?? recordedTurnOf(textOfItem(row.item))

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

const optionalTimeoutMs = (record: Record<string, unknown>, where: string, refuse: Refuse): number | undefined => {
  if (!Object.hasOwn(record, "timeoutMs")) return undefined
  const value = record.timeoutMs
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) refuse(`${where}.timeoutMs must be a positive whole number of milliseconds`)
  return value
}

export const decodeConversationAskRequest = (value: unknown, where: string, refuse: Refuse): ConversationAskRequest => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["requestId", "kind"], ["title", "message", "options", "lean", "placeholder", "allowFreeform", "multiple", "open", "timeoutMs", "expiresAt", "detail", "questions"], where, refuse)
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
      ...spread("timeoutMs", optionalTimeoutMs(record, where, refuse)),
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
    ...spread("timeoutMs", optionalTimeoutMs(record, where, refuse)),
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
    expectKeys(record, ["delivery", "message"], ["said"], at, refuse)
    return {
      delivery: expectOneOf(record.delivery, MESSAGE_DELIVERIES, `${at}.delivery`, refuse),
      message: expectString(record.message, `${at}.message`, refuse),
      ...(Object.hasOwn(record, "said") ? { said: decodeSaid(record.said, `${at}.said`, refuse) } : {}),
    }
  })
}

export const decodeUsageLimit = (value: unknown, where: string, refuse: Refuse): UsageLimit => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["window", "exhausted", "detail"], ["resetsAt", "utilization", "kind", "reason", "account", "meanwhile"], where, refuse)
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
    ...spread("kind", optionalString(record, "kind", where, refuse)),
    ...spread("reason", optionalString(record, "reason", where, refuse)),
    ...spread("account", optionalString(record, "account", where, refuse)),
    ...spread("meanwhile", Object.hasOwn(record, "meanwhile") ? decodeMeanwhile(record.meanwhile, `${where}.meanwhile`, refuse) : undefined),
  }
}

const decodeMeanwhile = (value: unknown, where: string, refuse: Refuse): UsageLimitMeanwhile => {
  const record = expectRecord(value, where, refuse)
  const kind = expectOneOf(record.kind, ["held", "moved"] as const, `${where}.kind`, refuse)
  if (kind === "moved") {
    expectKeys(record, ["kind", "to"], [], where, refuse)
    return { kind, to: expectNonEmptyString(record.to, `${where}.to`, refuse) }
  }
  expectKeys(record, ["kind", "until"], [], where, refuse)
  if (record.until !== null && (typeof record.until !== "string" || Number.isNaN(Date.parse(record.until)))) refuse(`${where}.until must be a date or null`)
  return { kind, until: record.until as string | null }
}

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
      expectKeys(record, ["kind", "item"], ["cursor", "preview", "turn", "said"], where, refuse)
      return {
        kind,
        item: decodeConversationItem(record.item, `${where}.item`, refuse),
        ...spread("cursor", optionalString(record, "cursor", where, refuse)),
        ...(Object.hasOwn(record, "preview") ? { preview: decodeConversationPreview(record.preview, `${where}.preview`, refuse) } : {}),
        ...(Object.hasOwn(record, "turn") ? { turn: decodeSentTurn(record.turn, `${where}.turn`, refuse) } : {}),
        ...(Object.hasOwn(record, "said") ? { said: decodeSaid(record.said, `${where}.said`, refuse) } : {}),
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

export const settingOf = (program: ProgramDescription, id: string): ProgramSetting | undefined =>
  program.settings.find(setting => setting.id === id)

export type ModelRoute = { readonly id: string } | { readonly provider: string; readonly id: string }

export const splitModelValue = (value: string): ModelRoute => {
  const slash = value.indexOf("/")
  return slash > 0 && slash < value.length - 1
    ? { provider: value.slice(0, slash), id: value.slice(slash + 1) }
    : { id: value }
}

export const textOfItem = (item: ConversationItem): string =>
  item.parts.flatMap(part => (part.kind === "text" ? [part.text] : [])).join("")

export const decodeEfforts = (value: unknown, where: string, refuse: Refuse): readonly string[] => {
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return (value as unknown[]).map((effort, index) => expectNonEmptyString(effort, `${where}[${index}]`, refuse))
}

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

export const decodeUploadedFileOf = (value: unknown, where: string, refuse: Refuse): UploadedFile => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["type", "machine", "id", "name", "mimeType", "sizeBytes"], [], where, refuse)
  if (record.type !== "file") refuse(`${where}.type must be "file"`)
  return {
    type: "file",
    machine: expectNonEmptyString(record.machine, `${where}.machine`, refuse),
    id: expectNonEmptyString(record.id, `${where}.id`, refuse),
    name: expectString(record.name, `${where}.name`, refuse),
    mimeType: expectString(record.mimeType, `${where}.mimeType`, refuse),
    sizeBytes: expectNonNegativeInteger(record.sizeBytes, `${where}.sizeBytes`, refuse),
  }
}

export const decodeConversationWithdrawAnswer = (value: unknown, where: string, refuse: Refuse): ConversationWithdrawAnswer => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["withdrawn"], [], where, refuse)
  return { withdrawn: decodeWithdrawnOf(record, where, refuse) }
}

export const decodeConversationRecallAnswer = (value: unknown, where: string, refuse: Refuse): ConversationRecallAnswer => {
  const record = expectRecord(value, where, refuse)
  expectKeys(record, ["stopping", "withdrawn"], [], where, refuse)
  if (typeof record.stopping !== "boolean") refuse(`${where}.stopping must be a boolean`)
  return { stopping: record.stopping as boolean, withdrawn: decodeWithdrawnOf(record, where, refuse) }
}

const decodeWithdrawnOf = (record: Record<string, unknown>, where: string, refuse: Refuse): ConversationWithdrawAnswer["withdrawn"] => {
  if (!Array.isArray(record.withdrawn)) refuse(`${where}.withdrawn must be an array`)
  return (record.withdrawn as unknown[]).map((row, index) => {
    const at = `${where}.withdrawn[${index}]`
    const entry = expectRecord(row, at, refuse)
    expectKeys(entry, ["message", "recall", "attachments"], [], at, refuse)
    if (!Array.isArray(entry.attachments)) refuse(`${at}.attachments must be an array`)
    return {
      message: expectString(entry.message, `${at}.message`, refuse),
      recall: expectNullableString(entry.recall, `${at}.recall`, refuse),
      attachments: (entry.attachments as unknown[]).map((file, fileIndex) => decodeUploadedFileOf(file, `${at}.attachments[${fileIndex}]`, refuse)),
    }
  })
}
