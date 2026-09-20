/**
 * The typed question vocabulary — the seam that lets any answerer stand
 * behind a station. An LLM answers all four kinds in one JSON body; Jev
 * answers choice, score and noul one question at a time and never text.
 * Every schema below is derived from a question, so a contract is declared
 * once and validated from that declaration.
 */

import { Schema } from "effect"

export type Ask = { readonly id: string; readonly ask: string }

export type ChoiceQuestion = Ask & {
  readonly kind: "choice"
  readonly options: readonly string[]
}

export type ScoreQuestion = Ask & {
  readonly kind: "score"
  readonly levels: readonly string[]
}

export type NoulQuestion = Ask & {
  readonly kind: "noul"
}

export type TextQuestion = Ask & {
  readonly kind: "text"
  readonly maxChars: number
  readonly isLower: boolean
}

export type Question = ChoiceQuestion | ScoreQuestion | NoulQuestion | TextQuestion

export const choice = (id: string, ask: string, options: readonly string[]): ChoiceQuestion => ({
  kind: "choice",
  id,
  ask,
  options,
})

export const score = (id: string, ask: string, levels: readonly string[]): ScoreQuestion => ({
  kind: "score",
  id,
  ask,
  levels,
})

export const noul = (id: string, ask: string): NoulQuestion => ({ kind: "noul", id, ask })

export const text = (
  id: string,
  ask: string,
  maxChars: number,
  casing: { readonly isLower?: boolean } = {},
): TextQuestion => ({
  kind: "text",
  id,
  ask,
  maxChars,
  isLower: casing.isLower ?? false,
})

const isLowerCase = (value: string): boolean => value === value.toLowerCase()

const choiceSchema = (question: ChoiceQuestion) =>
  Schema.String.pipe(Schema.filter((value) => question.options.includes(value))).annotations({
    message: () => `${question.id} must be one of: ${question.options.join(", ")}`,
  })

const scoreSchema = (question: ScoreQuestion) =>
  Schema.Int.pipe(Schema.between(0, question.levels.length - 1)).annotations({
    message: () =>
      `${question.id} must be a whole number from 0 to ${question.levels.length - 1} (${question.levels.map((level, index) => `${index} ${level}`).join(", ")})`,
  })

const noulSchema = (question: NoulQuestion) =>
  Schema.Number.pipe(Schema.between(0, 1)).annotations({
    message: () => `${question.id} must be a number from 0 to 1`,
  })

const textSchema = (question: TextQuestion) => {
  const capped = Schema.String.pipe(Schema.maxLength(question.maxChars)).annotations({
    message: () => `${question.id} must be ${question.maxChars} characters or fewer`,
  })
  if (!question.isLower) return capped
  return capped.pipe(Schema.filter(isLowerCase)).annotations({
    message: () => `${question.id} must be lowercase`,
  })
}

/** The schema one question's answer must match. */
export const schemaOf = (question: Question): Schema.Schema<any> => {
  if (question.kind === "choice") return choiceSchema(question)
  if (question.kind === "score") return scoreSchema(question)
  if (question.kind === "noul") return noulSchema(question)
  return textSchema(question)
}

/** The flat answer shape for a set of questions, keyed by question id. */
export const answerSchema = (questions: readonly Question[]) =>
  Schema.Struct(Object.fromEntries(questions.map((question) => [question.id, schemaOf(question)])))

/** How a question reads to whoever answers it. */
export const wordingOf = (question: Question): string => {
  if (question.kind === "choice") return `${question.id} — ${question.ask}. One of: ${question.options.join(" | ")}.`
  if (question.kind === "score") {
    const rubric = question.levels.map((level, index) => `${index} = ${level}`).join(", ")
    return `${question.id} — ${question.ask}. A whole number: ${rubric}.`
  }
  if (question.kind === "noul") return `${question.id} — ${question.ask}. A number from 0 (no) to 1 (yes).`
  const casing = question.isLower ? ", lowercase" : ""
  return `${question.id} — ${question.ask}. Text, ${question.maxChars} characters or fewer${casing}.`
}

export const CAN_JEV_ANSWER: Readonly<Record<Question["kind"], boolean>> = {
  choice: true,
  score: true,
  noul: true,
  text: false,
}
