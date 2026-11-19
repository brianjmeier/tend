import { at, flag, list, nullable, refined, struct, text, union, words, type At } from "./decode"
import type { Hand } from "./answer"
import { AskId, TendyId } from "./ids"

export const askerOf = (by: Hand): TendyId | null => (by.kind === "tendy" ? by.tendy : null)

export type Whole = { readonly label: string; readonly consequence: string }

export type AskOption = { readonly label: string; readonly consequence: string; readonly lean: boolean; readonly whole: Whole | null }

const askOption = struct<AskOption>({ label: text, consequence: text, lean: flag, whole: nullable(struct<Whole>({ label: text, consequence: text })) })

export type OwnWords = "none" | "shown" | "masked"

export const ownWordsCodec = words<OwnWords>(["none", "shown", "masked"])

export type Question = { readonly question: string; readonly options: readonly AskOption[]; readonly several: boolean; readonly ownWords: OwnWords }

export const question = refined(struct<Question>({ question: text, options: list(askOption), several: flag, ownWords: ownWordsCodec }), ({ question, options }) => {
  const leans = options.filter((option) => option.lean).length
  return leans > 1 ? `${leans} options lean in ${JSON.stringify(question)}; at most one may` : null
})

export const singlePick = (asked: string, options: readonly AskOption[]): Question => ({ question: asked, options, several: false, ownWords: "none" })

export type Wait = { readonly kind: "blocks" } | { readonly kind: "assumption"; readonly assumption: string }

export const wait = union<Wait>({ blocks: {}, assumption: { assumption: text } })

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

export type AskedBy = "tendy" | "program"

export const askedByCodec = words<AskedBy>(["tendy", "program"])

export type Ask = {
  readonly id: AskId
  readonly from: TendyId
  readonly askedBy: AskedBy
  readonly context: string
  readonly questions: readonly Question[]
  readonly wait: Wait
  readonly raisedAt: At
  readonly answerBy: At
  readonly field: AskField
}

export const ask = struct<Ask>({ id: AskId, from: TendyId, askedBy: askedByCodec, context: text, questions: list(question), wait, raisedAt: at, answerBy: at, field: askField })

export type AnsweredBy = "person" | "tendy"

export type AskReply = { readonly kind: "picked"; readonly labels: readonly string[] } | { readonly kind: "words"; readonly words: string }

export const askReply = union<AskReply>({ picked: { labels: list(text) }, words: { words: text } })

export type KeptReply = AskReply | { readonly kind: "withheld" }

export const keptReply = union<KeptReply>({ picked: { labels: list(text) }, words: { words: text }, withheld: {} })

export const pickedReply = (label: string): AskReply => ({ kind: "picked", labels: [label] })

export type Answered = { readonly ask: AskId; readonly by: AnsweredBy; readonly at: At; readonly replies: readonly KeptReply[]; readonly undoUntil: At }

export const answered = struct<Answered>({ ask: AskId, by: words<AnsweredBy>(["person", "tendy"]), at, replies: list(keptReply), undoUntil: at })

export type Answering = { readonly ask: AskId; readonly replies: readonly AskReply[] }

export const answering = struct<Answering>({ ask: AskId, replies: list(askReply) })

export type Dismissing = { readonly ask: AskId }

export const dismissing = struct<Dismissing>({ ask: AskId })
