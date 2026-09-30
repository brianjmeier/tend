import { describe, expect, test } from "bun:test"

import type { ChatEntry } from "../chat/chat-session"
import { historyStep, sentOf } from "./composer-history"

describe("the composer's sent history", () => {
  test("the history is the person's own messages in the transcript, whole and without repeats", () => {
    const user = (text: string, omitted: { bytes: number; lines: number } | null = null): ChatEntry =>
      ({ kind: "user", key: text, text, imageCount: 0, local: false, entryId: null, omitted })
    const reply: ChatEntry = { kind: "assistant", key: "r", textParts: ["ok"], thinkingParts: [], tools: [], aborted: false, errorMessage: null }
    expect(sentOf([user(" first "), reply, user("first"), user("  "), user("cut", { bytes: 9, lines: 1 }), user("second")])).toEqual(["first", "second"])
  })

  test("↑ walks back from the draft, ↓ walks forward, and past the newest the draft returns", () => {
    const history = ["first", "second"]
    const up = historyStep(history, null, "typing", -1)!
    expect(up).toEqual({ draft: "second", browse: { index: 1, held: "typing" } })
    const upAgain = historyStep(history, up.browse, up.draft, -1)!
    expect(upAgain.draft).toBe("first")
    expect(historyStep(history, upAgain.browse, upAgain.draft, -1)).toBeNull()
    const down = historyStep(history, upAgain.browse, upAgain.draft, 1)!
    expect(down.draft).toBe("second")
    expect(historyStep(history, down.browse, down.draft, 1)).toEqual({ draft: "typing", browse: null })
  })

  test("↓ with nothing recalled, or ↑ with no history, leaves the caret its own", () => {
    expect(historyStep(["a"], null, "typing", 1)).toBeNull()
    expect(historyStep([], null, "typing", -1)).toBeNull()
  })

  test("editing a recalled entry makes it the draft", () => {
    const history = ["first", "second"]
    const up = historyStep(history, null, "typing", -1)!
    expect(historyStep(history, up.browse, "second, edited", -1)).toEqual({ draft: "second", browse: { index: 1, held: "second, edited" } })
  })
})
