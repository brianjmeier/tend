import { ASKS_WIDGET_SHAPE, askOpenElementOf, askTextElementOf } from "../../../protocol/src/session-ask"
import type { PageSubmitField } from "./page-bridge"

export const ANSWER_EVERY_QUESTION = "Answer every question."
export const QUESTION_NOT_OPEN = "That question is no longer open."

export type AskSubmission = { readonly ask: string; readonly values: readonly string[] } | { readonly refusal: string } | null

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
  return { ask: form, values }
}

export type AskOpening = { readonly ask: string; readonly field: string | null }

/** What an open control on the questions page opens: its question's
 *  sign-in page, or the full text of the field it names, from inside
 *  its question's form or block. */
export const askOpeningOf = (page: { readonly id: string; readonly html: string }, element: string): AskOpening | null => {
  if (page.id !== ASKS_WIDGET_SHAPE) return null
  const button = [...new window.DOMParser().parseFromString(page.html, "text/html").querySelectorAll("button[type=button]")].find((candidate) => candidate.id === element)
  const block = button?.closest("form, .tend-callout")
  if (block === null || block === undefined) return null
  if (element === askOpenElementOf(block.id)) return { ask: block.id, field: null }
  const field = element.slice(askTextElementOf(block.id, "").length)
  return field !== "" && element === askTextElementOf(block.id, field) ? { ask: block.id, field } : null
}
