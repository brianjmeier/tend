import { at, filledSince, flag, isRecord, json, keptSince, list, nullable, refined, struct, text, union, whole, words, type At, type Shaped, type Json } from "./decode"
import type { Hand } from "./answer"
import { CallId, RegionId, SettingId, TendyId } from "./ids"
import type { WaitingCall } from "./procedures"
import type { WorkState } from "./state"

export const askerOf = (by: Hand): TendyId | null => (by.kind === "tendy" ? by.tendy : null)

export type Whole = { readonly label: string; readonly consequence: string }

export type CallOption = { readonly label: string; readonly consequence: string; readonly lean: boolean; readonly whole: Whole | null }

const askOption = struct<CallOption>({ label: text, consequence: text, lean: flag, whole: nullable(struct<Whole>({ label: text, consequence: text })) })

export type OwnWords = "none" | "shown" | "masked" | "each option"

export const ownWordsCodec = words<OwnWords>(["none", "shown", "masked", "each option"])

export type ProposedRow =
  | { readonly kind: "setting"; readonly id: SettingId; readonly value: Json; readonly now: string }
  | { readonly kind: "secret"; readonly id: SettingId; readonly label: string; readonly why: string | null }

export type ProposedSettings = { readonly garden: TendyId; readonly rows: readonly ProposedRow[] }

export const proposedSettings = struct<ProposedSettings>({ garden: TendyId, rows: list(union<ProposedRow>({ setting: { id: SettingId, value: json, now: text }, secret: { id: SettingId, label: text, why: nullable(text) } })) })

export type SettingEdit = { readonly id: SettingId; readonly value: Json }

const settingEdit = struct<SettingEdit>({ id: SettingId, value: json })

export type Question = { readonly question: string; readonly options: readonly CallOption[]; readonly several: boolean; readonly ownWords: OwnWords; readonly settings: ProposedSettings | null }

export const question = filledSince(
  { settings: null },
  refined(struct<Question>({ question: text, options: list(askOption), several: flag, ownWords: ownWordsCodec, settings: nullable(proposedSettings) }), ({ question, options }) => {
    const leans = options.filter((option) => option.lean).length
    return leans > 1 ? `${leans} options lean in ${JSON.stringify(question)}; at most one may` : null
  }),
)

export type Wait = { readonly kind: "blocks" } | { readonly kind: "assumption"; readonly assumption: string } | { readonly kind: "nothing" }

export const wait = union<Wait>({ blocks: {}, assumption: { assumption: text }, nothing: {} })

type AskField =
  | { readonly kind: "choice" }
  | { readonly kind: "secret"; readonly signIn: string | null }
  | { readonly kind: "signIn"; readonly url: string }

export type LookAt = { readonly kind: "page"; readonly region: RegionId } | { readonly kind: "link"; readonly url: string } | { readonly kind: "file"; readonly path: string } | { readonly kind: "none" }

export const lookAt = union<LookAt>({ page: { region: RegionId }, link: { url: text }, file: { path: text }, none: {} })

export type Showing = { readonly key: string; readonly what: string; readonly context: string; readonly at: LookAt }

export const plainShowing = (key: string, what: string, context: string): Showing => ({ key, what, context, at: { kind: "none" } })

export type CallTrouble =
  | { readonly kind: "refused"; readonly call: WaitingCall; readonly why: string }
  | { readonly kind: "unrevived"; readonly why: string }
  | { readonly kind: "chooses"; readonly to: string }
  | { readonly kind: "stalled"; readonly state: Extract<WorkState, { readonly kind: "missed" }> }

export type Wants =
  | { readonly kind: "answer"; readonly questions: readonly Question[]; readonly wait: Wait }
  | { readonly kind: "secret"; readonly signIn: string | null; readonly questions: readonly Question[]; readonly wait: Wait }
  | { readonly kind: "signIn"; readonly url: string; readonly questions: readonly Question[]; readonly wait: Wait }
  | { readonly kind: "look"; readonly what: string; readonly at: LookAt }
  | { readonly kind: "trouble"; readonly trouble: CallTrouble }

export type Answers = Extract<Wants, { readonly kind: "answer" | "secret" | "signIn" }>

export type KeptWants = Exclude<Wants, { readonly kind: "trouble" }>

const keptWants = union<KeptWants>({
  answer: { questions: list(question), wait },
  secret: { signIn: nullable(text), questions: list(question), wait },
  signIn: { url: text, questions: list(question), wait },
  look: { what: text, at: lookAt },
})

export const answersOf = (wants: Wants): Answers | null => (wants.kind === "answer" || wants.kind === "secret" || wants.kind === "signIn" ? wants : null)

export const questionsOf = (call: Pick<Call, "wants">): readonly Question[] => answersOf(call.wants)?.questions ?? []

export const withQuestions = <W extends Wants>(wants: W, questions: readonly Question[]): W => (answersOf(wants) === null ? wants : { ...wants, questions })

const NOTHING: Wait = { kind: "nothing" }

export const waitOf = (call: Pick<Call, "wants">): Wait => answersOf(call.wants)?.wait ?? NOTHING

export const askPage = (wants: Wants): string | null => {
  if (wants.kind === "secret") return wants.signIn
  if (wants.kind === "signIn") return wants.url
  return null
}

export const signInHost = (url: string): string | null => {
  try {
    const parsed = new URL(url)
    const plain = parsed.protocol === "https:" && parsed.username === "" && parsed.password === ""
    return plain && parsed.hostname !== "" ? parsed.hostname : null
  } catch {
    return null
  }
}

export type AskedBy = "tendy" | "program" | "safety" | "reminder" | "proposal" | "tend"

export const askedByCodec = words<AskedBy>(["tendy", "program", "safety", "reminder", "proposal"])

export type RaisedInName = Extract<AskedBy, "safety" | "reminder" | "proposal">

export const raisedInName = (askedBy: AskedBy): RaisedInName | null => (askedBy === "tendy" || askedBy === "program" || askedBy === "tend" ? null : askedBy)

export type RaisedAs = Exclude<AskedBy, "program" | "tend">

export type OptionsChanged = "changed" | "kept"

export type CallChange = { readonly at: At; readonly why: string; readonly options: OptionsChanged }

const askChange = struct<CallChange>({ at, why: text, options: words<OptionsChanged>(["changed", "kept"]) })

export type CallArgument = { readonly kind: "none" } | { readonly kind: "page"; readonly region: RegionId }

export const askArgument = union<CallArgument>({ none: {}, page: { region: RegionId } })

export const ARGUMENT_WITHOUT_PAGE = (region: string): string =>
  `the argument names the region ${JSON.stringify(region)} of your board, which holds no page of yours: put the page up there with board.page first, or give the argument kind none`

export type Call = {
  readonly id: CallId
  readonly from: TendyId
  readonly askedBy: AskedBy
  readonly key: string | null
  readonly holdsUp: string | null
  readonly version: number
  readonly changes: readonly CallChange[]
  readonly overdue: boolean
  readonly argument: CallArgument
  readonly context: string
  readonly raisedAt: At
  readonly answerBy: At
  readonly wants: Wants
}

export type KeptCall = Omit<Call, "wants"> & { readonly wants: KeptWants }

export const isKept = (call: Call): call is KeptCall => call.wants.kind !== "trouble"

const askFields = struct<Call>({ id: CallId, from: TendyId, askedBy: askedByCodec, key: nullable(text), holdsUp: nullable(text), version: whole, changes: list(askChange), overdue: flag, argument: askArgument, context: text, raisedAt: at, answerBy: at, wants: keptWants })

const wantedNow = (value: unknown): unknown => {
  if (!isRecord(value) || Object.hasOwn(value, "wants") || !isRecord(value.field)) return value
  const { field, questions, wait: waited, ...rest } = value
  return { ...rest, wants: { ...field, kind: field.kind === "choice" ? "answer" : field.kind, questions, wait: waited } }
}

const askNow = filledSince({ key: null, holdsUp: null, version: 1, changes: [], overdue: false }, askFields)

export const ask: Shaped<Call> = keptSince("a field, questions and wait read as what a call wants", askNow, (value, where, refuse) => askNow.decode(wantedNow(value), where, refuse))

const lookAtWords = (at: LookAt): string => {
  if (at.kind === "link") return at.url
  if (at.kind === "file") return at.path
  return ""
}

export const beforeWants = (call: Call): unknown => {
  const { wants, ...rest } = call
  if (wants.kind === "trouble") return call
  if (wants.kind === "look") {
    const context = [wants.what, rest.context, lookAtWords(wants.at)].filter((part) => part !== "").join("\n\n")
    return { ...rest, askedBy: rest.askedBy === "tendy" ? "reminder" : rest.askedBy, context, questions: [], wait: NOTHING, field: { kind: "choice" } }
  }
  const { questions, wait: waited } = wants
  const field: AskField = wants.kind === "secret" ? { kind: "secret", signIn: wants.signIn } : wants.kind === "signIn" ? { kind: "signIn", url: wants.url } : { kind: "choice" }
  return { ...rest, questions, wait: waited, field }
}

export type StatedQuestion = Omit<Question, "ownWords">

export const statedQuestion = (one: StatedQuestion): Question => ({ ...one, ownWords: "each option" })

export type RaisedQuestion = Omit<StatedQuestion, "settings">

export const raisedQuestion = (one: RaisedQuestion): Question => statedQuestion({ ...one, settings: null })

export type Raising = Pick<Call, "context" | "holdsUp" | "answerBy" | "argument"> & { readonly key: string; readonly questions: readonly RaisedQuestion[]; readonly wait: Wait }

export type Revision = Raising & { readonly change: string }

export const NO_OPTIONS = "every question needs at least one option, under which the person picks and writes: give each question its options and ask again"

export const lacksOptions = (questions: readonly RaisedQuestion[]): boolean => questions.some((one) => one.options.length === 0)

export const NO_QUESTIONS = "an ask needs at least one question, with the options the person picks from: give it its questions and ask again"

export const questionsRefusal = (questions: readonly RaisedQuestion[]): string | null => {
  if (questions.length === 0) return NO_QUESTIONS
  return lacksOptions(questions) ? NO_OPTIONS : null
}

export type AnsweredBy = "person" | "tendy"

export type CallReply =
  | { readonly kind: "picked"; readonly labels: readonly string[]; readonly words: string }
  | { readonly kind: "edited"; readonly labels: readonly string[]; readonly words: string; readonly edits: readonly SettingEdit[] }
  | { readonly kind: "words"; readonly words: string }
  | { readonly kind: "skipped"; readonly words: string }

export const askReply = union<CallReply>({ picked: { labels: list(text), words: text }, edited: { labels: list(text), words: text, edits: list(settingEdit) }, words: { words: text }, skipped: { words: text } })

export type Asides = "offered" | "none"

export const asidesOf = (askedBy: AskedBy, question: Question): Asides => (raisedInName(askedBy) === null && question.ownWords === "each option" && question.options.length > 0 ? "offered" : "none")

export type KeptReply = CallReply | { readonly kind: "withheld" }

export const keptReply = union<KeptReply>({ picked: { labels: list(text), words: text }, edited: { labels: list(text), words: text, edits: list(settingEdit) }, words: { words: text }, skipped: { words: text }, withheld: {} })

export const keptReplyOf = (ownWords: OwnWords, reply: CallReply): KeptReply => (ownWords === "masked" && reply.kind === "words" ? { kind: "withheld" } : reply)

export const pickedReply = (label: string, words: string): CallReply => ({ kind: "picked", labels: [label], words })

export type Answered = { readonly ask: CallId; readonly by: AnsweredBy; readonly at: At; readonly replies: readonly KeptReply[]; readonly undoUntil: At }

export const answered = struct<Answered>({ ask: CallId, by: words<AnsweredBy>(["person", "tendy"]), at, replies: list(keptReply), undoUntil: at })

export type CallClosed = "answered" | "cleared" | "wrote" | "ran"

export const askClosed = words<CallClosed>(["answered", "cleared", "wrote", "ran"])

export type AnsweredCall = { readonly ask: Call; readonly at: At; readonly replies: readonly KeptReply[]; readonly closed: CallClosed }

export const answeredAsk: Shaped<AnsweredCall> = filledSince({ closed: "answered" }, struct<AnsweredCall>({ ask, at, replies: list(keptReply), closed: askClosed }))

export type Answering = { readonly ask: CallId; readonly version: number; readonly replies: readonly CallReply[] }

export const answering = struct<Answering>({ ask: CallId, version: whole, replies: list(askReply) })

export type Dismissing = { readonly ask: CallId }

export const dismissing = struct<Dismissing>({ ask: CallId })

export const REVISE_THE_ASK = (key: string, id: CallId): string =>
  `you already have an open ask keyed ${JSON.stringify(key)}, ${id}: change it in place with messages.revise, giving what changed and why, or withdraw it before you ask again`

export const NO_ASK_KEYED = (key: string): string => `you have no open ask keyed ${JSON.stringify(key)} to change: raise it with messages.ask, or revise one of your own open asks by its key`

const labelsOf = (questions: readonly Pick<Question, "options">[]): string => JSON.stringify(questions.map((one) => one.options.map((option) => option.label)))

export type Restating = Omit<Revision, "questions"> & { readonly questions: readonly Question[] }

export const revised = (ask: Call, revision: Revision, at: At): Call => restated(ask, { ...revision, questions: revision.questions.map(raisedQuestion) }, at)

const answersRestated = (wants: Wants, questions: readonly Question[], wait: Wait): Answers => {
  const answers = answersOf(wants)
  return answers === null ? { kind: "answer", questions, wait } : { ...answers, questions, wait }
}

export const restated = (ask: Call, revision: Restating, at: At): Call => ({
  ...ask,
  context: revision.context,
  wants: answersRestated(ask.wants, revision.questions, revision.wait),
  holdsUp: revision.holdsUp,
  answerBy: revision.answerBy,
  argument: revision.argument,
  overdue: false,
  version: ask.version + 1,
  changes: [...ask.changes, { at, why: revision.change, options: labelsOf(questionsOf(ask)) === labelsOf(revision.questions) ? "kept" : "changed" }],
})
