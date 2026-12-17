import { at, filledSince, flag, json, list, nullable, refined, struct, text, union, whole, words, type At, type Shaped, type Json } from "./decode"
import type { Hand } from "./answer"
import { CallId, RegionId, SettingId, TendyId } from "./ids"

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

export type AskField =
  | { readonly kind: "choice" }
  | { readonly kind: "secret"; readonly signIn: string | null }
  | { readonly kind: "signIn"; readonly url: string }

export const askField = union<AskField>({ choice: {}, secret: { signIn: nullable(text) }, signIn: { url: text } })

export const askPage = (field: AskField): string | null => {
  if (field.kind === "secret") return field.signIn
  if (field.kind === "signIn") return field.url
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

export type AskedBy = "tendy" | "program" | "safety" | "reminder" | "proposal"

export const askedByCodec = words<AskedBy>(["tendy", "program", "safety", "reminder", "proposal"])

export type RaisedInName = Extract<AskedBy, "safety" | "reminder" | "proposal">

export const raisedInName = (askedBy: AskedBy): RaisedInName | null => (askedBy === "tendy" || askedBy === "program" ? null : askedBy)

export type RaisedAs = Exclude<AskedBy, "program">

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
  readonly questions: readonly Question[]
  readonly wait: Wait
  readonly raisedAt: At
  readonly answerBy: At
  readonly field: AskField
}

const askFields = struct<Call>({ id: CallId, from: TendyId, askedBy: askedByCodec, key: nullable(text), holdsUp: nullable(text), version: whole, changes: list(askChange), overdue: flag, argument: askArgument, context: text, questions: list(question), wait, raisedAt: at, answerBy: at, field: askField })

export const ask: Shaped<Call> = filledSince({ key: null, holdsUp: null, version: 1, changes: [], overdue: false }, askFields)

export type StatedQuestion = Omit<Question, "ownWords">

export const statedQuestion = (one: StatedQuestion): Question => ({ ...one, ownWords: "each option" })

export type RaisedQuestion = Omit<StatedQuestion, "settings">

export const raisedQuestion = (one: RaisedQuestion): Question => statedQuestion({ ...one, settings: null })

export type Raising = Pick<Call, "context" | "holdsUp" | "wait" | "answerBy" | "argument" | "field"> & { readonly key: string; readonly questions: readonly RaisedQuestion[] }

export type Revision = Omit<Raising, "field"> & { readonly change: string }

export const NO_OPTIONS = "every question needs at least one option, under which the person picks and writes: give each question its options and ask again"

export const lacksOptions = (questions: readonly RaisedQuestion[]): boolean => questions.some((one) => one.options.length === 0)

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

export const restated = (ask: Call, revision: Restating, at: At): Call => ({
  ...ask,
  context: revision.context,
  questions: revision.questions,
  wait: revision.wait,
  holdsUp: revision.holdsUp,
  answerBy: revision.answerBy,
  argument: revision.argument,
  overdue: false,
  version: ask.version + 1,
  changes: [...ask.changes, { at, why: revision.change, options: labelsOf(ask.questions) === labelsOf(revision.questions) ? "kept" : "changed" }],
})
