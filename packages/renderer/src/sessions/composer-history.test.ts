import { describe, expect, test } from "bun:test"

import { HISTORY_LIMIT, historyRecord, historyStep } from "./composer-history"

describe("the composer's sent history", () => {
  test("a send appends its words; blanks and a repeat of the newest are not new entries", () => {
    expect(historyRecord(["a"], " b ")).toEqual(["a", "b"])
    expect(historyRecord(["a", "b"], "b")).toEqual(["a", "b"])
    expect(historyRecord(["a"], "  ")).toEqual(["a"])
    const full = Array.from({ length: HISTORY_LIMIT }, (_, at) => `m${at}`)
    expect(historyRecord(full, "next")).toEqual([...full.slice(1), "next"])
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
