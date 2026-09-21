import { describe, expect, test } from "bun:test"
import { REFUSAL_SENTENCE_MAX_CHARS, refusalSentenceOf } from "./refusal-sentence"

describe("refusalSentenceOf", () => {
  test("a short one-line sentence passes unchanged", () => {
    expect(refusalSentenceOf("The action could not complete.")).toBe("The action could not complete.")
  })

  test("a build error's lines become one line", () => {
    expect(refusalSentenceOf("These nodes did not build \u2014 a: error: x\n  at file.ts:3:1\r\n\tdetail")).toBe(
      "These nodes did not build \u2014 a: error: x at file.ts:3:1 detail",
    )
  })

  test("a sentence past the bound ends within it with an ellipsis", () => {
    const sentence = refusalSentenceOf("x".repeat(600))
    expect(sentence.length).toBe(REFUSAL_SENTENCE_MAX_CHARS)
    expect(sentence.endsWith("\u2026")).toBe(true)
  })

  test("silence gets a sentence", () => {
    expect(refusalSentenceOf("\n")).toBe("The procedure failed without saying why.")
  })
})
