import { describe, expect, test } from "bun:test"

import { repliesAs } from "./reply-outcome"

const COMMIT = "abc1234".padEnd(40, "0")

describe("a fixer's thread replies open with their outcome", () => {
  test("fixed, no change and asked each render their opening, and the fixer writes only the rest", () => {
    const replies = repliesAs([
      { threadId: "T1", body: "the empty split now returns no rows.", outcome: "fixed", commit: COMMIT },
      { threadId: "T2", body: "the guard already covers this path.", outcome: "no-change" },
      { threadId: "T3", body: "should a zero-page PDF be refused or stored empty?", outcome: "asked" },
    ], { isFixer: true, me: "brian" })
    expect(replies.map((reply) => reply.body)).toEqual([
      "🌿 Fixed in abc1234: the empty split now returns no rows.",
      "🌿 No change: the guard already covers this path.",
      "☘️ Asked @brian: should a zero-page PDF be refused or stored empty?",
    ])
    expect(replies.every((reply) => !("outcome" in reply) && !("commit" in reply))).toBe(true)
  })

  test("a fixer's reply without an outcome is refused in plain words, and so is a fix without its commit", () => {
    expect(() => repliesAs([{ threadId: "T1", body: "done" }], { isFixer: true, me: "brian" })).toThrow(/outcome/)
    expect(() => repliesAs([{ threadId: "T1", body: "done", outcome: "fixed" }], { isFixer: true, me: "brian" })).toThrow(/commit/)
  })

  test("anyone else keeps free text", () => {
    expect(repliesAs([{ threadId: "T1", body: "Thanks, merged." }], { isFixer: false, me: "brian" })[0]!.body).toBe("Thanks, merged.")
  })
})
