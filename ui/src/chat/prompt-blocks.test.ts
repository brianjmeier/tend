import { describe, expect, test } from "bun:test"

import { splitPromptBlocks, withPromptBlock } from "./prompt-blocks"

/**
 * Blocks ride after the words, each under a `[tend …]` header after a blank
 * line; the renderer takes them back apart in order.
 */

describe("splitPromptBlocks", () => {
  test("plain words carry no block", () => {
    expect(splitPromptBlocks("just words")).toEqual({ words: "just words", blocks: [] })
  })

  test("a selection and a board come apart in the order they rode", () => {
    const text = [
      "soften 2 to a concern",
      "",
      "[tend selection]",
      "#3237 finding 2 · major · registry.ts:58 — Dependency lookups fall back.",
      "",
      "[tend board]",
      "board pipeline @2 unchanged",
    ].join("\n")
    expect(splitPromptBlocks(text)).toEqual({
      words: "soften 2 to a concern",
      blocks: [
        {
          name: "selection",
          text: "[tend selection]\n#3237 finding 2 · major · registry.ts:58 — Dependency lookups fall back.",
        },
        { name: "board", text: "[tend board]\nboard pipeline @2 unchanged" },
      ],
    })
  })

  test("a block alone has no words; a header inside the words is the user's own", () => {
    expect(splitPromptBlocks("[tend board]\nboard p @1").words).toBe("")
    expect(splitPromptBlocks("what does [tend board]\nmean?")).toEqual({
      words: "what does [tend board]\nmean?",
      blocks: [],
    })
  })

  test("withPromptBlock appends after a blank line and nothing for an empty block", () => {
    expect(withPromptBlock("hi", "[tend selection]\nx")).toBe("hi\n\n[tend selection]\nx")
    expect(withPromptBlock("hi", null)).toBe("hi")
    expect(withPromptBlock("hi", "")).toBe("hi")
  })
})
