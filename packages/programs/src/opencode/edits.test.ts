import { describe, expect, test } from "bun:test"

import { following } from "./translate"

describe("a file edit's diff, from OpenCode", () => {
  test("OpenCode sends the new text with no old side, so its edit carries none", () => {
    const update = JSON.stringify({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "ses_1", update: { sessionUpdate: "tool_call_update", toolCallId: "call_w", status: "completed", content: [{ type: "diff", path: "/work/app/note.txt", oldText: "", newText: "a note\n" }] } } })
    expect(following().heard(update).filter((event) => event.kind === "tool-edits")).toEqual([])
  })
})
