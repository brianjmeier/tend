import { describe, expect, test } from "bun:test"

import { repliesAs } from "./reply-outcome"

const COMMIT = "abc1234".padEnd(40, "0")

describe("a fixer's thread replies open with their outcome", () => {
  test("fixed, no change and asked each render their opening, and the fixer writes only the rest", () => {
    const replies = repliesAs([
      { threadId: "T1", body: "the empty split now returns no rows.", outcome: "fixed", commit: COMMIT },
      { threadId: "T2", body: "the guard already covers this path.", outcome: "no-change" },
      { threadId: "T3", body: "should a zero-page PDF be refused or stored empty?", outcome: "asked" },
    ], { isFixer: true, isCommitsOnly: false, me: "brian" })
    expect(replies.map((reply) => reply.body)).toEqual([
      "🌿 Fixed in abc1234: the empty split now returns no rows.",
      "🌿 No change: the guard already covers this path.",
      "☘️ Asked @brian: should a zero-page PDF be refused or stored empty?",
    ])
    expect(replies.every((reply) => !("outcome" in reply) && !("commit" in reply))).toBe(true)
  })

  test("a fixer's reply without an outcome is refused in plain words, and so is a fix without its commit", () => {
    expect(() => repliesAs([{ threadId: "T1", body: "done" }], { isFixer: true, isCommitsOnly: false, me: "brian" })).toThrow(/outcome/)
    expect(() => repliesAs([{ threadId: "T1", body: "done", outcome: "fixed" }], { isFixer: true, isCommitsOnly: false, me: "brian" })).toThrow(/commit/)
  })

  test("anyone else keeps free text", () => {
    expect(repliesAs([{ threadId: "T1", body: "Thanks, merged." }], { isFixer: false, isCommitsOnly: false, me: "brian" })[0]!.body).toBe("Thanks, merged.")
  })
  test("a fixer that wears commits-only replies fixed only through the station, after the push; its no-change and asked go at once", () => {
    expect(() => repliesAs([{ threadId: "T1", body: "guarded", outcome: "fixed", commit: "a".repeat(40) }], { isFixer: true, isCommitsOnly: true, me: "brian" })).toThrow("the station posts it after the push")
    expect(repliesAs([{ threadId: "T1", body: "as designed", outcome: "no-change" }, { threadId: "T2", body: "which?", outcome: "asked" }], { isFixer: true, isCommitsOnly: true, me: "brian" }).map((reply) => reply.body)).toEqual(["🌿 No change: as designed", "☘️ Asked @brian: which?"])
  })
})
