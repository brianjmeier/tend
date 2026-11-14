import { at, external, fields, flag, inner, list, nullable, refined, struct, text, unit, words, type At } from "./decode"
import type { Hand } from "./answer"
import { AskId, SessionId, TendyId } from "./ids"

export type Asker = { readonly kind: "session"; readonly session: SessionId } | { readonly kind: "tendy"; readonly tendy: TendyId }

export const asker = external<Asker>({ session: inner("session", SessionId), tendy: inner("tendy", TendyId) })

export const askerOf = (by: Hand): Asker | null => {
  if (by.kind === "session") return { kind: "session", session: by.session }
  if (by.kind === "tendy") return { kind: "tendy", tendy: by.tendy }
  return null
}

export type Whole = { readonly label: string; readonly consequence: string }

export type AskOption = { readonly label: string; readonly consequence: string; readonly lean: boolean; readonly whole: Whole | null }

const askOption = struct<AskOption>({ label: text, consequence: text, lean: flag, whole: nullable(struct<Whole>({ label: text, consequence: text })) })

export type Question = { readonly question: string; readonly options: readonly AskOption[] }

export const question = refined(struct<Question>({ question: text, options: list(askOption) }), ({ question, options }) => {
  const leans = options.filter((option) => option.lean).length
  return leans > 1 ? `${leans} options lean in ${JSON.stringify(question)}; at most one may` : null
})

export type Wait = { readonly kind: "blocks" } | { readonly kind: "assumption"; readonly assumption: string }

export const wait = external<Wait>({ blocks: unit, assumption: inner("assumption", text) })

export type AskField =
  | { readonly kind: "choice" }
  | { readonly kind: "secret"; readonly signIn: string | null }
  | { readonly kind: "signIn"; readonly url: string }

export const askField = external<AskField>({ choice: unit, secret: fields({ signIn: nullable(text) }), signIn: fields({ url: text }) })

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

export type Ask = {
  readonly id: AskId
  readonly from: Asker
  readonly context: string
  readonly questions: readonly Question[]
  readonly wait: Wait
  readonly raisedAt: At
  readonly answerBy: At
  readonly field: AskField
}

export const ask = struct<Ask>({ id: AskId, from: asker, context: text, questions: list(question), wait, raisedAt: at, answerBy: at, field: askField })

export type AnsweredBy = "person" | "tendy"

export type Answered = { readonly ask: AskId; readonly by: AnsweredBy; readonly at: At; readonly values: readonly string[]; readonly undoUntil: At }

export const answered = struct<Answered>({ ask: AskId, by: words<AnsweredBy>(["person", "tendy"]), at, values: list(text), undoUntil: at })

export type Answering = { readonly ask: AskId; readonly values: readonly string[] }

export const answering = struct<Answering>({ ask: AskId, values: list(text) })
