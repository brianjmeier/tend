import { describe, expect, test } from "bun:test"

import { decodeWith } from "./decode"
import { transcriptRow } from "./transcript"

describe("a tool row", () => {
  test("closes done, failed or blocked, and no other word", () => {
    const tool = (outcome: string) => ({ kind: "tool", tool: "command", outcome })
    expect(["done", "failed", "blocked"].map((outcome) => decodeWith(transcriptRow, tool(outcome)))).toEqual([
      { kind: "decoded", value: tool("done") },
      { kind: "decoded", value: tool("failed") },
      { kind: "decoded", value: tool("blocked") },
    ] as never)
    expect(decodeWith(transcriptRow, tool("crashed")).kind).toBe("refused")
  })
})
