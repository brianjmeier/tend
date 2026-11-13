import type { TendUploadedFile } from "./client"
import { decoderWith, type Refuse } from "./decode"
import { isLongField, longPreviewOf } from "./long-message"

export type AskOption = { readonly label: string; readonly consequence: string }
export type AskQuestionAnswer = { readonly kind: "words" } | { readonly kind: "secret" }
export type AskQuestion = {
  readonly question: string
  readonly options: readonly AskOption[]
  readonly answer: AskQuestionAnswer
}
export type AskWait = { readonly waits: true } | { readonly waits: false; readonly assumption: string }
export type SignInPurpose = {
  readonly kind: "sign-in"
  readonly machine: string
  readonly program: string
  readonly account: string
}
/** Tend telling the person a conversation stopped starting on its own. */
export type StartFailedPurpose = { readonly kind: "start-failed" }
export type AskRaiser =
  | { readonly kind: "agent" }
  | { readonly kind: "station"; readonly stationId: string }
  | { readonly kind: "tend"; readonly purpose: SignInPurpose | StartFailedPurpose }
export type AskDelivery =
  | { readonly kind: "pending" }
  | { readonly kind: "delivered"; readonly at: string }
  | { readonly kind: "failed"; readonly detail: string }
export type AskCloser = { readonly sessionId: string; readonly callsign: string }
export type AskAnswerer =
  | { readonly kind: "person" }
  | { readonly kind: "session"; readonly sessionId: string; readonly name: string }
  | { readonly kind: "asker" }
  | { readonly kind: "closed"; readonly closedBy: AskCloser | null; readonly why: string; readonly elsewhere: boolean }

export const ASK_ARCHIVED_WHY = "its session was archived"

/** The asks with every open one closed because their session was archived. */
export const asksClosedOnArchive = (asks: readonly SessionAsk[], at: string): readonly SessionAsk[] => {
  if (asks.every((ask) => ask.answer !== null)) return asks
  return asks.map((ask) => ask.answer !== null ? ask : {
    ...ask,
    answer: {
      at,
      by: { kind: "closed", closedBy: null, why: ASK_ARCHIVED_WHY, elsewhere: false },
      values: ask.questions.map(() => ASK_ARCHIVED_WHY),
      delivery: { kind: "delivered", at },
    },
  })
}
export type AskAnswer = {
  readonly at: string
  readonly by: AskAnswerer
  readonly values: readonly string[]
  readonly delivery: AskDelivery
}
export type SessionAsk = {
  readonly id: string
  readonly askedAt: string
  readonly raisedBy: AskRaiser
  readonly context: string
  readonly questions: readonly AskQuestion[]
  readonly wait: AskWait
  readonly reliesOn?: readonly string[]
  readonly answer: AskAnswer | null
  readonly files?: AskFiles
  readonly about?: AskAbout
}

export type AskAbout = { readonly board: string; readonly shape: string; readonly element: string | null }

/** The full text of a field kept as a preview, by the field it fills:
 *  `context`, `assumption`, `q1.question`, `q1.o2.consequence`, `answer.1`. */
export type AskFiles = { readonly [field: string]: TendUploadedFile }

export const askAnswererOf = (input: unknown, refuse: Refuse): AskAnswerer => decodeAnswerer(input, "by", refuse)

export type AskAnswerSource =
  | { readonly kind: "verb" }
  | { readonly kind: "widget"; readonly board: string; readonly revision: number }

export const ASKS_WIDGET_SHAPE = "tend-asks"
export const ASK_SIGNED_IN_WORDS = "Signed in"
export const ASK_ACCOUNT_REMOVED_WORDS = "Closed: the account was removed."
export const ASK_NOTHING_SIGNED_OUT_WORDS = "Closed: nothing was signed out any more."
export const ASK_PERSON_ONLY = "Only the person answers this question."
export const ASK_NO_PAGE = "That question has no page to open."
export const askOpenElementOf = (askId: string): string => `open-${askId}`
export const askTextElementOf = (askId: string, field: string): string => `${askOpenElementOf(askId)}~${field}`
const askAnchorOf = (askId: string): string => `asked-${askId.replace(/[^A-Za-z0-9_-]/g, "-")}`
export const askBlockElementOf = (askId: string): string => askAnchorOf(askId)
export const askQuestionElementOf = (askId: string, index: number): string => `${askAnchorOf(askId)}-q${index + 1}`

export type AskCommentAim = { readonly ask: SessionAsk; readonly question: number }

/** The open question a comment's picked element sits in on the questions page: its whole block when the ask has one question, or one question of it. */
export const askCommentAimOf = (asks: readonly SessionAsk[], selector: string): AskCommentAim | null => {
  const head = /^#([A-Za-z][\w-]*)(?=$|[\s>:.[])/.exec(selector.trim())?.[1]
  if (head === undefined) return null
  for (const ask of asks.filter((candidate) => candidate.answer === null && !askHoldsSecret(candidate))) {
    if (head === askBlockElementOf(ask.id)) return ask.questions.length === 1 ? { ask, question: 0 } : null
    const question = ask.questions.findIndex((_, index) => head === askQuestionElementOf(ask.id, index))
    if (question >= 0) return { ask, question }
  }
  return null
}

/** A comment's words as an answer: the option whose label they name, or the words themselves. */
export const askCommentValueOf = (question: AskQuestion, words: string): string => {
  const said = words.trim().toLowerCase()
  return question.options.find((option) => option.label.trim().toLowerCase() === said)?.label ?? words.trim()
}

export const ASK_NO_TEXT = "That question keeps no longer text there."
export const ASK_OPEN_TEXT_WORDS = "Open the full text"
export const ASKS_WIDGET_CHANGED = "These questions changed; Tend drew them again. Answer there."
export const ASKS_WIDGET_WIDTH = 480
export const ASKS_WIDGET_ANSWERED_SHOWN = 5

export type AskCounts = { readonly waiting: number; readonly open: number }

export const ASK_QUESTIONS_MAX = 5
export const ASK_OPTIONS_MAX = 6
export const ASK_RELIES_ON_MAX = 10
export const ASKS_ANSWERED_KEPT = 20

export type AskText = { readonly field: string; readonly text: string }

const answeredTexts = (ask: SessionAsk, change: (field: string, text: string) => string): AskAnswer | null =>
  ask.answer === null ? null : { ...ask.answer, values: ask.answer.values.map((value, index) => change(`answer.${index + 1}`, value)) }

/** The ask with each field that can grow long passed through `change`, by
 *  the field's name in `files`. Labels and reliesOn entries stay as written. */
export const askWithTexts = (ask: SessionAsk, change: (field: string, text: string) => string): SessionAsk => ({
  ...ask,
  context: change("context", ask.context),
  wait: ask.wait.waits ? ask.wait : { waits: false, assumption: change("assumption", ask.wait.assumption) },
  questions: ask.questions.map((question, index) => ({
    ...question,
    question: change(`q${index + 1}.question`, question.question),
    options: question.options.map((option, at) => ({ ...option, consequence: change(`q${index + 1}.o${at + 1}.consequence`, option.consequence) })),
  })),
  answer: answeredTexts(ask, change),
})

/** The fields of an ask too long to show whole. */
export const longAskTexts = (ask: SessionAsk): readonly AskText[] => {
  const long: AskText[] = []
  askWithTexts(ask, (field, text) => {
    if (isLongField(text) && ask.files?.[field] === undefined) long.push({ field, text })
    return text
  })
  return long
}

/** The ask with each field `files` now holds shown by its preview. */
export const askFolded = (ask: SessionAsk, files: AskFiles): SessionAsk => {
  const kept = askWithTexts(ask, (field, text) => (files[field] === undefined ? text : longPreviewOf(text)))
  const all = { ...ask.files, ...files }
  return Object.keys(all).length === 0 ? kept : { ...kept, files: all }
}

/** The ask with each previewed field given back its full text. */
export const askUnfolded = (ask: SessionAsk, whole: ReadonlyMap<string, string>): SessionAsk => {
  const { files: _files, ...plain } = askWithTexts(ask, (field, text) => whole.get(field) ?? text)
  return plain
}

export const askHoldsSecret = (ask: SessionAsk): boolean => ask.questions.some((question) => question.answer.kind === "secret")

export const isSignInOf = (ask: SessionAsk, purpose: Omit<SignInPurpose, "kind">): boolean =>
  ask.raisedBy.kind === "tend" &&
  ask.raisedBy.purpose.kind === "sign-in" &&
  ask.raisedBy.purpose.machine === purpose.machine &&
  ask.raisedBy.purpose.program === purpose.program &&
  ask.raisedBy.purpose.account === purpose.account

export const askCountsOf = (asks: readonly SessionAsk[]): AskCounts => {
  const open = asks.filter((ask) => ask.answer === null)
  return { waiting: open.filter((ask) => ask.wait.waits).length, open: open.length }
}

export const keptAsks = (asks: readonly SessionAsk[]): readonly SessionAsk[] => {
  const settled = asks
    .filter((ask) => ask.answer !== null && ask.answer.delivery.kind === "delivered")
    .sort((left, right) => right.answer!.at.localeCompare(left.answer!.at))
  const dropped = new Set(settled.slice(ASKS_ANSWERED_KEPT).map((ask) => ask.id))
  return asks.filter((ask) => !dropped.has(ask.id))
}

export const decodeAskCounts = (value: unknown, where: string, refuse: Refuse): AskCounts => {
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["waiting", "open"], where)
  const waiting = d.expectNonNegativeInteger(record.waiting, `${where}.waiting`)
  const open = d.expectNonNegativeInteger(record.open, `${where}.open`)
  if (waiting > open) refuse(`${where} waits on more asks than are open`)
  return { waiting, open }
}

const decodeRaiser = (value: unknown, where: string, refuse: Refuse): AskRaiser => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["agent", "station", "tend"] as const, `${where}.kind`)
  if (kind === "agent") {
    d.expectExactKeys(record, ["kind"], where)
    return { kind }
  }
  if (kind === "station") {
    d.expectExactKeys(record, ["kind", "stationId"], where)
    return { kind, stationId: d.expectNonEmptyString(record.stationId, `${where}.stationId`) }
  }
  d.expectExactKeys(record, ["kind", "purpose"], where)
  if (d.expectRecord(record.purpose, `${where}.purpose`).kind === "start-failed") {
    d.expectExactRecord(record.purpose, ["kind"], `${where}.purpose`)
    return { kind, purpose: { kind: "start-failed" } }
  }
  const purpose = d.expectExactRecord(record.purpose, ["kind", "machine", "program", "account"], `${where}.purpose`)
  return {
    kind,
    purpose: {
      kind: d.expectOneOf(purpose.kind, ["sign-in"] as const, `${where}.purpose.kind`),
      machine: d.expectNonEmptyString(purpose.machine, `${where}.purpose.machine`),
      program: d.expectNonEmptyString(purpose.program, `${where}.purpose.program`),
      account: d.expectNonEmptyString(purpose.account, `${where}.purpose.account`),
    },
  }
}

const decodeQuestionAnswer = (value: unknown, where: string, refuse: Refuse): AskQuestionAnswer => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  d.expectExactKeys(record, ["kind"], where)
  return { kind: d.expectOneOf(record.kind, ["words", "secret"] as const, `${where}.kind`) }
}

const decodeWait = (value: unknown, where: string, refuse: Refuse): AskWait => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  if (d.expectBoolean(record.waits, `${where}.waits`)) {
    d.expectExactKeys(record, ["waits"], where)
    return { waits: true }
  }
  d.expectExactKeys(record, ["waits", "assumption"], where)
  return { waits: false, assumption: d.expectNonEmptyString(record.assumption, `${where}.assumption`) }
}

const decodeDelivery = (value: unknown, where: string, refuse: Refuse): AskDelivery => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["pending", "delivered", "failed"] as const, `${where}.kind`)
  if (kind === "pending") {
    d.expectExactKeys(record, ["kind"], where)
    return { kind }
  }
  if (kind === "delivered") {
    d.expectExactKeys(record, ["kind", "at"], where)
    return { kind, at: d.expectNonEmptyString(record.at, `${where}.at`) }
  }
  d.expectExactKeys(record, ["kind", "detail"], where)
  return { kind, detail: d.expectString(record.detail, `${where}.detail`) }
}

const decodeCloser = (value: unknown, where: string, refuse: Refuse): AskCloser | null => {
  if (value === null) return null
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["sessionId", "callsign"], where)
  return { sessionId: d.expectNonEmptyString(record.sessionId, `${where}.sessionId`), callsign: d.expectNonEmptyString(record.callsign, `${where}.callsign`) }
}

const decodeAnswerer = (value: unknown, where: string, refuse: Refuse): AskAnswerer => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  const kind = d.expectOneOf(record.kind, ["person", "session", "asker", "closed"] as const, `${where}.kind`)
  if (kind === "closed") {
    d.expectExactKeys(record, ["kind", "closedBy", "why", "elsewhere"], where)
    if (typeof record.elsewhere !== "boolean") refuse(`${where}.elsewhere must be a boolean`)
    return { kind, closedBy: decodeCloser(record.closedBy, `${where}.closedBy`, refuse), why: d.expectNonEmptyString(record.why, `${where}.why`), elsewhere: record.elsewhere as boolean }
  }
  if (kind !== "session") {
    d.expectExactKeys(record, ["kind"], where)
    return { kind }
  }
  d.expectExactKeys(record, "name" in record ? ["kind", "sessionId", "name"] : ["kind", "sessionId"], where)
  const sessionId = d.expectNonEmptyString(record.sessionId, `${where}.sessionId`)
  return { kind: "session", sessionId, name: "name" in record ? d.expectNonEmptyString(record.name, `${where}.name`) : sessionId }
}

const decodeAnswer = (value: unknown, where: string, refuse: Refuse): AskAnswer | null => {
  if (value === null) return null
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  d.expectExactKeys(record, "by" in record ? ["at", "by", "values", "delivery"] : ["at", "values", "delivery"], where)
  if (!Array.isArray(record.values)) refuse(`${where}.values must be an array`)
  return {
    at: d.expectNonEmptyString(record.at, `${where}.at`),
    by: "by" in record ? decodeAnswerer(record.by, `${where}.by`, refuse) : { kind: "person" },
    values: record.values.map((entry, index) => d.expectNonEmptyString(entry, `${where}.values[${index}]`)),
    delivery: decodeDelivery(record.delivery, `${where}.delivery`, refuse),
  }
}

const decodeQuestion = (value: unknown, where: string, refuse: Refuse): AskQuestion => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  d.expectExactKeys(record, "answer" in record ? ["question", "options", "answer"] : ["question", "options"], where)
  if (!Array.isArray(record.options)) refuse(`${where}.options must be an array`)
  const answer: AskQuestionAnswer = "answer" in record ? decodeQuestionAnswer(record.answer, `${where}.answer`, refuse) : { kind: "words" }
  if (answer.kind === "secret" && record.options.length > 0) refuse(`${where} is a secret question and offers no options`)
  return {
    question: d.expectNonEmptyString(record.question, `${where}.question`),
    answer,
    options: record.options.map((entry, index) => {
      const option = d.expectExactRecord(entry, ["label", "consequence"], `${where}.options[${index}]`)
      return {
        label: d.expectNonEmptyString(option.label, `${where}.options[${index}].label`),
        consequence: d.expectString(option.consequence, `${where}.options[${index}].consequence`),
      }
    }),
  }
}

const decodeAskFile = (value: unknown, where: string, refuse: Refuse): TendUploadedFile => {
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["type", "machine", "id", "name", "mimeType", "sizeBytes"], where)
  return {
    type: d.expectOneOf(record.type, ["file"] as const, `${where}.type`),
    machine: d.expectNonEmptyString(record.machine, `${where}.machine`),
    id: d.expectNonEmptyString(record.id, `${where}.id`),
    name: d.expectString(record.name, `${where}.name`),
    mimeType: d.expectString(record.mimeType, `${where}.mimeType`),
    sizeBytes: d.expectNonNegativeInteger(record.sizeBytes, `${where}.sizeBytes`),
  }
}

const decodeAskFiles = (value: unknown, where: string, refuse: Refuse): AskFiles => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  return Object.fromEntries(Object.entries(record).map(([field, file]) => [field, decodeAskFile(file, `${where}.${field}`, refuse)]))
}

const decodeAbout = (value: unknown, where: string, refuse: Refuse): AskAbout => {
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["board", "shape", "element"], where)
  return {
    board: d.expectNonEmptyString(record.board, `${where}.board`),
    shape: d.expectNonEmptyString(record.shape, `${where}.shape`),
    element: record.element === null ? null : d.expectNonEmptyString(record.element, `${where}.element`),
  }
}

const decodeReliesOn = (value: unknown, where: string, refuse: Refuse): readonly string[] => {
  const d = decoderWith(refuse)
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => d.expectNonEmptyString(entry, `${where}[${index}]`))
}

export const decodeSessionAsks = (value: unknown, where: string, refuse: Refuse): readonly SessionAsk[] => {
  const d = decoderWith(refuse)
  if (!Array.isArray(value)) refuse(`${where} must be an array`)
  return value.map((entry, index) => {
    const at = `${where}[${index}]`
    const record = d.expectRecord(entry, at)
    const keys = ["id", "askedAt", "raisedBy", "context", "questions", "wait", "answer"]
    d.expectExactKeys(record, [...keys, ...("reliesOn" in record ? ["reliesOn"] : []), ...("files" in record ? ["files"] : []), ...("about" in record ? ["about"] : [])], at)
    if (!Array.isArray(record.questions)) refuse(`${at}.questions must be an array`)
    return {
      ...("reliesOn" in record ? { reliesOn: decodeReliesOn(record.reliesOn, `${at}.reliesOn`, refuse) } : {}),
      ...("files" in record ? { files: decodeAskFiles(record.files, `${at}.files`, refuse) } : {}),
      ...("about" in record ? { about: decodeAbout(record.about, `${at}.about`, refuse) } : {}),
      id: d.expectNonEmptyString(record.id, `${at}.id`),
      askedAt: d.expectNonEmptyString(record.askedAt, `${at}.askedAt`),
      raisedBy: decodeRaiser(record.raisedBy, `${at}.raisedBy`, refuse),
      context: d.expectString(record.context, `${at}.context`),
      questions: record.questions.map((question, number) => decodeQuestion(question, `${at}.questions[${number}]`, refuse)),
      wait: decodeWait(record.wait, `${at}.wait`, refuse),
      answer: decodeAnswer(record.answer, `${at}.answer`, refuse),
    }
  })
}

export type SessionAskInput = {
  readonly context: string
  readonly questions: readonly AskQuestion[]
  readonly wait: AskWait
  readonly reliesOn: readonly string[]
  readonly about: AskAbout | null
}

const wordsOf = (value: unknown, name: string, refuse: Refuse): string => {
  if (typeof value !== "string" || value.trim() === "") refuse(`${name} must be words.`)
  return value
}

export const askInputOf = (input: Record<string, unknown>, refuse: Refuse): SessionAskInput => {
  const context = wordsOf(input.context, "context", refuse)
  if (!Array.isArray(input.questions) || input.questions.length < 1 || input.questions.length > ASK_QUESTIONS_MAX) {
    refuse(`An ask holds 1 to ${ASK_QUESTIONS_MAX} questions.`)
  }
  const questions = input.questions.map((entry: unknown, index: number): AskQuestion => {
    const name = `Question ${index + 1}`
    if (typeof entry !== "object" || entry === null) refuse(`${name} must be an object with a question and its options.`)
    const record = entry as Record<string, unknown>
    if ("answer" in record) refuse(`${name} is answered in words; leave out answer.`)
    const options = record.options
    if (!Array.isArray(options) || options.length > ASK_OPTIONS_MAX) refuse(`${name} lists its options (none is []), at most ${ASK_OPTIONS_MAX}.`)
    return {
      answer: { kind: "words" },
      question: wordsOf(record.question, `${name}`, refuse),
      options: options.map((option: unknown, number: number): AskOption => {
        const at = `${name} option ${number + 1}`
        if (typeof option !== "object" || option === null) refuse(`${at} must be an object with a label and a consequence.`)
        const fields = option as Record<string, unknown>
        return {
          label: wordsOf(fields.label, `${at} label`, refuse),
          consequence: wordsOf(fields.consequence, `${at} consequence`, refuse),
        }
      }),
    }
  })
  if (typeof input.waits !== "boolean") refuse("waits must say whether you cannot go on without the answer.")
  const reliesOn = reliesOnOf(input.reliesOn, refuse)
  const about = aboutOf(input.about, refuse)
  if (input.waits) {
    if (input.assumption !== undefined) refuse("An ask that waits names no assumption; give one only when waits is false.")
    return { context, questions, wait: { waits: true }, reliesOn, about }
  }
  return { context, questions, wait: { waits: false, assumption: wordsOf(input.assumption, "assumption", refuse) }, reliesOn, about }
}

const ABOUT_NAMES = "about names one of your boards and a shape on it: {board, shape, element?}."

const aboutOf = (input: unknown, refuse: Refuse): AskAbout | null => {
  if (input === undefined) return null
  if (typeof input !== "object" || input === null || Array.isArray(input)) refuse(ABOUT_NAMES)
  const record = input as Record<string, unknown>
  if (Object.keys(record).some((key) => key !== "board" && key !== "shape" && key !== "element")) refuse(ABOUT_NAMES)
  if (typeof record.board !== "string" || record.board === "" || typeof record.shape !== "string" || record.shape === "") refuse(ABOUT_NAMES)
  if (record.element === undefined) return { board: record.board, shape: record.shape, element: null }
  if (typeof record.element !== "string" || record.element === "" || record.element.includes("#")) refuse("about element is an element id inside the shape's doc, without #.")
  return { board: record.board, shape: record.shape, element: record.element }
}

const reliesOnOf = (input: unknown, refuse: Refuse): readonly string[] => {
  if (input === undefined) return []
  if (!Array.isArray(input)) refuse("reliesOn lists the work that relies on the assumption, one short entry each.")
  if (input.length > ASK_RELIES_ON_MAX) refuse(`reliesOn names at most ${ASK_RELIES_ON_MAX} pieces of work.`)
  return input.map((entry: unknown, index: number) => wordsOf(entry, `reliesOn ${index + 1}`, refuse))
}

export const askAnswerValuesOf = (ask: SessionAsk, input: unknown, refuse: Refuse): readonly string[] => {
  if (!Array.isArray(input) || input.length !== ask.questions.length) {
    refuse(`That ask has ${ask.questions.length} ${ask.questions.length === 1 ? "question" : "questions"}; answer each with one value.`)
  }
  return input.map((value: unknown, index: number) => wordsOf(value, `Answer ${index + 1}`, refuse))
}

export const askAnswerSourceOf = (input: unknown, refuse: Refuse): AskAnswerSource => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(input, "source")
  const kind = d.expectOneOf(record.kind, ["verb", "widget"] as const, "source.kind")
  if (kind === "verb") {
    d.expectExactKeys(record, ["kind"], "source")
    return { kind }
  }
  d.expectExactKeys(record, ["kind", "board", "revision"], "source")
  return {
    kind,
    board: d.expectNonEmptyString(record.board, "source.board"),
    revision: d.expectNonNegativeInteger(record.revision, "source.revision"),
  }
}

export type AskOpened = { readonly url: string } | { readonly file: { readonly machine: string; readonly path: string } }

export const decodeAskOpened = (value: unknown): AskOpened => {
  const refuse: Refuse = (detail) => {
    throw new Error(`The daemon answered a malformed page to open: ${detail}`)
  }
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, "page")
  if ("url" in record) {
    d.expectExactKeys(record, ["url"], "page")
    return { url: d.expectNonEmptyString(record.url, "page.url") }
  }
  d.expectExactKeys(record, ["file"], "page")
  const file = d.expectExactRecord(record.file, ["machine", "path"], "page.file")
  return { file: { machine: d.expectNonEmptyString(file.machine, "page.file.machine"), path: d.expectNonEmptyString(file.path, "page.file.path") } }
}
