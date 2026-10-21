import "../../test-support/test-dom"

import { expect, test } from "bun:test"

import { ANSWER_EVERY_QUESTION, askSubmissionOf, QUESTION_NOT_OPEN } from "./asks-answer"

const html = '<form id="ask:1"><input type="radio" name="q0" value="Postgres"><input type="text" name="q0-own"><input type="radio" name="q1" value="Yes"><input type="text" name="q1-own"></form>'
const widget = { id: "tend-asks", html }

test("the person's own words answer a question before a chosen option does, one value per question", () => {
  expect(askSubmissionOf(widget, "ask:1", [{ name: "q0", value: "Postgres" }, { name: "q0-own", value: "SQLite, please" }, { name: "q1", value: "Yes" }])).toEqual({ ask: "ask:1", values: ["SQLite, please", "Yes"] })
})

test("a question with neither an option nor words is not sent, and the person is told to answer every one", () => {
  expect(askSubmissionOf(widget, "ask:1", [{ name: "q0", value: "Postgres" }])).toEqual({ refusal: ANSWER_EVERY_QUESTION })
  expect(askSubmissionOf(widget, "ask:1", [])).toEqual({ refusal: ANSWER_EVERY_QUESTION })
  expect(askSubmissionOf(widget, "ask:gone", [{ name: "q0", value: "Postgres" }])).toEqual({ refusal: QUESTION_NOT_OPEN })
})

test("a form on any page but the questions page is nobody's to forward", () => {
  expect(askSubmissionOf({ id: "notes", html }, "ask:1", [{ name: "q0", value: "Postgres" }, { name: "q1", value: "Yes" }])).toBeNull()
})
