import { ASKS_WIDGET_SHAPE } from "../../../protocol/src/session-ask"
import type { PageSubmitField } from "./page-bridge"

export const ANSWER_EVERY_QUESTION = "Answer every question."
export const QUESTION_NOT_OPEN = "That question is no longer open."

export type AskSubmission = { readonly ask: string; readonly values: readonly string[] } | { readonly refusal: string } | null

export const askSubmissionOf = (page: { readonly id: string; readonly html: string }, form: string, fields: readonly PageSubmitField[]): AskSubmission => {
  if (page.id !== ASKS_WIDGET_SHAPE) return null
  const held = [...new window.DOMParser().parseFromString(page.html, "text/html").forms].find((candidate) => candidate.id === form)
  if (held === undefined) return { refusal: QUESTION_NOT_OPEN }
  const questions = held.querySelectorAll("input[type=text]").length
  const values: string[] = []
  for (let index = 0; index < questions; index += 1) {
    const value = fields.find((field) => field.name === `q${index}-own`) ?? fields.find((field) => field.name === `q${index}`)
    if (value === undefined) return { refusal: ANSWER_EVERY_QUESTION }
    values.push(value.value)
  }
  return { ask: form, values }
}
