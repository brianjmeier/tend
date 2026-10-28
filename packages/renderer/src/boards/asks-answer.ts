import { ASKS_WIDGET_SHAPE, askOpenElementOf, askTextElementOf } from "../../../protocol/src/session-ask"
import type { PageSubmitField } from "./page-bridge"

export const ANSWER_EVERY_QUESTION = "Answer every question."
export const QUESTION_NOT_OPEN = "That question is no longer open."

export type AskSubmission = { readonly ask: string; readonly values: readonly string[]; readonly secret: boolean } | { readonly refusal: string } | null

export const askSubmissionOf = (page: { readonly id: string; readonly html: string }, form: string, fields: readonly PageSubmitField[]): AskSubmission => {
  if (page.id !== ASKS_WIDGET_SHAPE) return null
  const held = [...new window.DOMParser().parseFromString(page.html, "text/html").forms].find((candidate) => candidate.id === form)
  if (held === undefined) return { refusal: QUESTION_NOT_OPEN }
  const questions = held.querySelectorAll("textarea, input[type=text], input[type=password]").length
  const values: string[] = []
  for (let index = 0; index < questions; index += 1) {
    const value = fields.find((field) => field.name === `q${index}-own`) ?? fields.find((field) => field.name === `q${index}`)
    if (value === undefined) return { refusal: ANSWER_EVERY_QUESTION }
    values.push(value.value)
  }
  return { ask: form, values, secret: held.querySelector("input[type=password]") !== null }
}

export type AskOpening = { readonly ask: string; readonly field: string | null }

/** What an open control on the questions page opens: its question's
 *  sign-in page, or the full text of the field it names. */
export const askOpeningOf = (page: { readonly id: string; readonly html: string }, element: string): AskOpening | null => {
  if (page.id !== ASKS_WIDGET_SHAPE) return null
  const button = [...new window.DOMParser().parseFromString(page.html, "text/html").querySelectorAll("form button[type=button]")].find((candidate) => candidate.id === element)
  const form = button?.closest("form")
  if (form === null || form === undefined) return null
  if (element === askOpenElementOf(form.id)) return { ask: form.id, field: null }
  const field = element.slice(askTextElementOf(form.id, "").length)
  return field !== "" && element === askTextElementOf(form.id, field) ? { ask: form.id, field } : null
}
