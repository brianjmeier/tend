import { describe, expect, test } from "bun:test"

import { withPromptBlock } from "./prompt-blocks"


describe("withPromptBlock", () => {
  test("appends after a blank line and nothing for an empty block", () => {
    expect(withPromptBlock("hi", "[tend selection]\nx")).toBe("hi\n\n[tend selection]\nx")
    expect(withPromptBlock("hi", null)).toBe("hi")
    expect(withPromptBlock("hi", "")).toBe("hi")
  })
})
