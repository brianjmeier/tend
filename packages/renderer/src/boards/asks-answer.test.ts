import "../../test-support/test-dom"

import { expect, test } from "bun:test"

import { ANSWER_EVERY_QUESTION, askOpeningOf, askSubmissionOf, QUESTION_NOT_OPEN } from "./asks-answer"

const secretHtml = '<form id="ask:1"><input type="password" name="q0-own"><button type="button" id="open-ask:1">Open</button></form><button type="button" id="open-ask:2">Stray</button>'

test("a secret question's code is its one value", () => {
  expect(askSubmissionOf({ id: "tend-asks", html: secretHtml }, "ask:1", [{ name: "q0-own", value: "the-code" }])).toEqual({ ask: "ask:1", values: ["the-code"] })
})

test("only a button of type button inside an ask's form or block, named for that ask, on the questions page opens a sign-in page", () => {
  expect(askOpeningOf({ id: "tend-asks", html: secretHtml }, "open-ask:1")).toEqual({ ask: "ask:1", field: null })
  expect(askOpeningOf({ id: "tend-asks", html: secretHtml }, "open-ask:2")).toBeNull()
  expect(askOpeningOf({ id: "tend-asks", html: secretHtml }, "open-ask:9")).toBeNull()
  expect(askOpeningOf({ id: "notes", html: secretHtml }, "open-ask:1")).toBeNull()
})

test("a button inside an ask's block named for one of its fields opens that field's full text", () => {
  const block = '<div id="ask:1" class="tend-callout"><div id="asked-ask-1-q1"><button type="button" id="open-ask:1~q1.question">Open the full text</button></div></div><button type="button" id="open-ask:1~context">Stray</button>'
  expect(askOpeningOf({ id: "tend-asks", html: block }, "open-ask:1~q1.question")).toEqual({ ask: "ask:1", field: "q1.question" })
  expect(askOpeningOf({ id: "tend-asks", html: block }, "open-ask:1~context")).toBeNull()
})

test("a button inside an ask's form named for one of its fields opens that field's full text", () => {
  const long = '<form id="ask:1"><button type="button" id="open-ask:1~q1.o1.consequence">Open the full text</button><button type="button" id="open-ask:2~context">Stray</button><button type="button" id="open-ask:1~">Empty</button></form>'
  expect(askOpeningOf({ id: "tend-asks", html: long }, "open-ask:1~q1.o1.consequence")).toEqual({ ask: "ask:1", field: "q1.o1.consequence" })
  expect(askOpeningOf({ id: "tend-asks", html: long }, "open-ask:2~context")).toBeNull()
  expect(askOpeningOf({ id: "tend-asks", html: long }, "open-ask:1~")).toBeNull()
  expect(askOpeningOf({ id: "notes", html: long }, "open-ask:1~q1.o1.consequence")).toBeNull()
})

const html = '<form id="ask:1"><input type="radio" name="q0" value="Postgres"><input type="text" name="q0-own"><input type="radio" name="q1" value="Yes"><input type="text" name="q1-own"></form>'
const widget = { id: "tend-asks", html }

test("a growing field answers in several lines", () => {
  const page = { id: "tend-asks", html: '<form id="ask:1"><input type="radio" name="q0" value="Yes"><textarea name="q0-own"></textarea></form>' }
  expect(askSubmissionOf(page, "ask:1", [{ name: "q0-own", value: "line one\nline two" }])).toEqual({ ask: "ask:1", values: ["line one\nline two"] })
  expect(askSubmissionOf(page, "ask:1", [])).toEqual({ refusal: "Answer every question." })
})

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
