import { describe, expect, test } from "bun:test"

import type { ChatEntry } from "../chat/chat-session"
import { turnTimesOf, turnTimeWords } from "./turn-time"

const user = (key: string, at?: string): ChatEntry => ({ kind: "user", key, text: "hi", imageCount: 0, turn: { words: "hi", blocks: [], board: null, files: [] }, local: false, entryId: null, ...(at === undefined ? {} : { at }) })
const agent = (key: string, at: string): ChatEntry => ({ kind: "assistant", key, textParts: ["ok"], thinkingParts: [], tools: [], aborted: false, errorMessage: null, at })

describe("turnTimesOf", () => {
  test("each turn is stamped once where it opens: the person's words, then the agent's first answer", () => {
    const times = turnTimesOf([
      user("u1", "2026-10-08T09:00:00Z"),
      agent("a1", "2026-10-08T09:00:05Z"),
      agent("a2", "2026-10-08T09:00:20Z"),
      { kind: "said", key: "m1", said: { letters: [{ from: { kind: "user" }, mail: { via: null, press: null, tags: [], revision: 1 }, content: { kind: "words" as const, body: "hi" } }] }, entryId: null, at: "2026-10-08T09:05:00Z" },
      agent("a3", "2026-10-08T09:05:02Z"),
    ])
    expect([...times.keys()]).toEqual(["u1", "a1", "m1", "a3"])
  })

  test("a turn the program has not recorded yet carries no time", () => {
    expect(turnTimesOf([user("u1")]).size).toBe(0)
  })
})

describe("turnTimeWords", () => {
  const NOW = Date.parse("2026-10-08T15:00:00Z")

  test("today's turn prints the hour in the viewer's own zone, not the daemon's", () => {
    expect(turnTimeWords("2026-10-08T14:32:00Z", NOW, { timeZone: "UTC", locale: "en-US" })).toBe("2:32 PM")
    expect(turnTimeWords("2026-10-08T14:32:00Z", NOW, { timeZone: "America/New_York", locale: "en-US" })).toBe("10:32 AM")
  })

  test("an earlier day's turn carries its day", () => {
    expect(turnTimeWords("2026-10-06T14:32:00Z", NOW, { timeZone: "UTC", locale: "en-US" })).toBe("Oct 6 2:32 PM")
  })
})
