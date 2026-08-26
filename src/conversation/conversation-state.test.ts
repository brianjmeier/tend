import { describe, expect, test } from "bun:test"

import {
  initialConversationState,
  plainStatusText,
  reduceConversationEvent,
  summarizeConversation,
} from "./conversation-state"

type Event = Parameters<typeof reduceConversationEvent>[1]

describe("an extension's status line", () => {
  test("keeps its words and loses its terminal colours", () => {
    expect(plainStatusText("\x1b[38;5;241mLSP Inactive\x1b[39m")).toBe("LSP Inactive")
    expect(plainStatusText("\x1b[38;5;109m🔌 MCP: 3 servers enabled\x1b[39m")).toBe(
      "🔌 MCP: 3 servers enabled",
    )
    expect(plainStatusText("\x1b]777;notify;pi;done\x07reading the diff")).toBe(
      "reading the diff",
    )
    expect(plainStatusText("tending the garden")).toBe("tending the garden")
  })

  test("lands on the state — and on the glance — as plain text", () => {
    const { state } = reduceConversationEvent(initialConversationState(1), {
      type: "extension_ui_request",
      method: "setStatus",
      statusKey: "pi-lens-lsp",
      statusText: "\x1b[38;5;241mLSP Inactive\x1b[39m",
    } as unknown as Event)
    expect(state.statusLines).toEqual({ "pi-lens-lsp": "LSP Inactive" })
    expect(summarizeConversation(state).statusLine).toBe("LSP Inactive")
  })
})
