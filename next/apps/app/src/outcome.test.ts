import { describe, expect, test } from "bun:test"

import { refusal, waits } from "../../../packages/client/src/index"
import { done, type Answer } from "../../../packages/protocol/src/index"
import { noticeOf, outcomeOf } from "./outcome"

const DONE: Answer = { kind: "done", done: done("said", true) }

const QUEUED: Answer = { kind: "queued", condition: { waitsFor: "reed's turn running now to end", on: { kind: "delivery" } } }

const REFUSED: Answer = { kind: "refused", refusal: { kind: { kind: "gone" }, why: "reed has ended" } }

describe("what a call answered, read in one place", () => {
  test("an answer is the procedure's answer, untouched, whatever it says", () => {
    expect([outcomeOf(DONE), outcomeOf(QUEUED), outcomeOf(REFUSED), outcomeOf([1, 2])]).toEqual([
      { kind: "answer", answer: DONE },
      { kind: "answer", answer: QUEUED },
      { kind: "answer", answer: REFUSED },
      { kind: "answer", answer: [1, 2] },
    ])
  })

  test("a refusal is its words", () => {
    expect(outcomeOf(refusal("invalid", "words must not be empty"))).toEqual({ kind: "refused", cause: "invalid", why: "words must not be empty" })
  })

  test("a call that waits says in words that it waits for the link to its machine", () => {
    expect(outcomeOf(waits("call-7", "devbox"))).toEqual({ kind: "waits", waitsFor: "the link to devbox", why: "It waits for the link to devbox." })
  })

  test("a notice is a refusal's words, an answer's refusal, an answer that is queued or a call that waits, and nothing for one that is done", () => {
    expect([noticeOf(refusal("invalid", "words must not be empty")), noticeOf(REFUSED), noticeOf(QUEUED), noticeOf(waits("call-7", "devbox")), noticeOf(DONE)]).toEqual([
      "words must not be empty",
      "reed has ended",
      "It waits for reed's turn running now to end.",
      "It waits for the link to devbox.",
      null,
    ])
  })
})
