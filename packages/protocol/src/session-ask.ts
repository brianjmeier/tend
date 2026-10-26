import { decoderWith, type Refuse } from "./decode"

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
export type AskRaiser =
  | { readonly kind: "agent" }
  | { readonly kind: "station"; readonly stationId: string }
  | { readonly kind: "tend"; readonly purpose: SignInPurpose }
export type AskDelivery =
  | { readonly kind: "pending" }
  | { readonly kind: "delivered"; readonly at: string }
  | { readonly kind: "failed"; readonly detail: string }
export type AskAnswerer = { readonly kind: "person" } | { readonly kind: "session"; readonly sessionId: string; readonly name: string }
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
}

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
export const ASKS_WIDGET_CHANGED = "These questions changed; Tend drew them again. Answer there."
export const ASKS_WIDGET_WIDTH = 480
export const ASKS_WIDGET_ANSWERED_SHOWN = 5

export type AskCounts = { readonly waiting: number; readonly open: number }

export const ASK_QUESTIONS_MAX = 5
export const ASK_QUESTION_MAX = 1500
export const ASK_OPTIONS_MAX = 6
export const ASK_LABEL_MAX = 120
export const ASK_CONSEQUENCE_MAX = 800
export const ASK_CONTEXT_MAX = 2000
export const ASK_ASSUMPTION_MAX = 800
export const ASK_RELIES_ON_MAX = 10
export const ASK_RELIES_ON_ENTRY_MAX = 200
export const ASK_VALUE_MAX = 4000
export const ASKS_ANSWERED_KEPT = 20

export const askHoldsSecret = (ask: SessionAsk): boolean => ask.questions.some((question) => question.answer.kind === "secret")

export const isSignInOf = (ask: SessionAsk, purpose: Omit<SignInPurpose, "kind">): boolean =>
  ask.raisedBy.kind === "tend" &&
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

const decodeAnswerer = (value: unknown, where: string, refuse: Refuse): AskAnswerer => {
  const d = decoderWith(refuse)
  const record = d.expectRecord(value, where)
  if (d.expectOneOf(record.kind, ["person", "session"] as const, `${where}.kind`) === "person") {
    d.expectExactKeys(record, ["kind"], where)
    return { kind: "person" }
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
    d.expectExactKeys(record, "reliesOn" in record ? [...keys, "reliesOn"] : keys, at)
    if (!Array.isArray(record.questions)) refuse(`${at}.questions must be an array`)
    return {
      ...("reliesOn" in record ? { reliesOn: decodeReliesOn(record.reliesOn, `${at}.reliesOn`, refuse) } : {}),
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
}

const ASKED_TOO_LONG = " Nothing was asked; shorten this field."

const boundedText = (value: unknown, name: string, max: number, refuse: Refuse, tooLong: string): string => {
  if (typeof value !== "string" || value.trim() === "") refuse(`${name} must be words.`)
  if (value.length > max) refuse(`${name} is ${value.length} characters; it keeps at most ${max}.${tooLong}`)
  return value
}

export const askInputOf = (input: Record<string, unknown>, refuse: Refuse): SessionAskInput => {
  const context = boundedText(input.context, "context", ASK_CONTEXT_MAX, refuse, ASKED_TOO_LONG)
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
      question: boundedText(record.question, `${name}`, ASK_QUESTION_MAX, refuse, ASKED_TOO_LONG),
      options: options.map((option: unknown, number: number): AskOption => {
        const at = `${name} option ${number + 1}`
        if (typeof option !== "object" || option === null) refuse(`${at} must be an object with a label and a consequence.`)
        const fields = option as Record<string, unknown>
        return {
          label: boundedText(fields.label, `${at} label`, ASK_LABEL_MAX, refuse, ASKED_TOO_LONG),
          consequence: boundedText(fields.consequence, `${at} consequence`, ASK_CONSEQUENCE_MAX, refuse, ASKED_TOO_LONG),
        }
      }),
    }
  })
  if (typeof input.waits !== "boolean") refuse("waits must say whether you cannot go on without the answer.")
  const reliesOn = reliesOnOf(input.reliesOn, refuse)
  if (input.waits) {
    if (input.assumption !== undefined) refuse("An ask that waits names no assumption; give one only when waits is false.")
    return { context, questions, wait: { waits: true }, reliesOn }
  }
  return { context, questions, wait: { waits: false, assumption: boundedText(input.assumption, "assumption", ASK_ASSUMPTION_MAX, refuse, ASKED_TOO_LONG) }, reliesOn }
}

const reliesOnOf = (input: unknown, refuse: Refuse): readonly string[] => {
  if (input === undefined) return []
  if (!Array.isArray(input)) refuse("reliesOn lists the work that relies on the assumption, one short entry each.")
  if (input.length > ASK_RELIES_ON_MAX) refuse(`reliesOn names at most ${ASK_RELIES_ON_MAX} pieces of work.`)
  return input.map((entry: unknown, index: number) => boundedText(entry, `reliesOn ${index + 1}`, ASK_RELIES_ON_ENTRY_MAX, refuse, ASKED_TOO_LONG))
}

export const askAnswerValuesOf = (ask: SessionAsk, input: unknown, refuse: Refuse): readonly string[] => {
  if (!Array.isArray(input) || input.length !== ask.questions.length) {
    refuse(`That ask has ${ask.questions.length} ${ask.questions.length === 1 ? "question" : "questions"}; answer each with one value.`)
  }
  return input.map((value: unknown, index: number) => boundedText(value, `Answer ${index + 1}`, ASK_VALUE_MAX, refuse, ""))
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

export const decodeAskOpened = (value: unknown): { readonly url: string } => {
  const refuse: Refuse = (detail) => {
    throw new Error(`The daemon answered a malformed sign-in page: ${detail}`)
  }
  const d = decoderWith(refuse)
  const record = d.expectExactRecord(value, ["url"], "page")
  return { url: d.expectNonEmptyString(record.url, "page.url") }
}
