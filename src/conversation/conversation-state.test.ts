import { describe, expect, test } from "bun:test"

import {
  initialConversationState,
  plainStatusText,
  reduceConversationEvent,
  summarizeConversation,
  withCompactionFinished,
  withCompactionStarted,
  withConversationDraft,
} from "./conversation-state"

type Event = Parameters<typeof reduceConversationEvent>[1]

describe("the daemon-owned draft", () => {
  test("is snapshot state with a monotonic revision", () => {
    const initial = initialConversationState(1, "from the record")
    const edited = withConversationDraft(initial, "from another device")

    expect(initial.draft).toBe("from the record")
    expect(edited.draft).toBe("from another device")
    expect(edited.revision).toBe(initial.revision + 1)
    expect(withConversationDraft(edited, edited.draft)).toBe(edited)
  })
})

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

  test("lands on the state as plain text; only the agent's own hand reaches the glance", () => {
    const { state } = reduceConversationEvent(initialConversationState(1), {
      type: "extension_ui_request",
      method: "setStatus",
      statusKey: "pi-lens-lsp",
      statusText: "\x1b[38;5;241mLSP Inactive\x1b[39m",
    } as unknown as Event)
    expect(state.statusLines).toEqual({ "pi-lens-lsp": "LSP Inactive" })
    /* An extension's fact is the print line's, never the Caveat hand. */
    expect(summarizeConversation(state).statusLine).toBeUndefined()
    const { state: narrated } = reduceConversationEvent(state, {
      type: "extension_ui_request",
      method: "setStatus",
      statusKey: "hand",
      statusText: "ranking by project now",
    } as unknown as Event)
    expect(summarizeConversation(narrated).statusLine).toBe("ranking by project now")
  })
})

describe("the steer and follow-up queues", () => {
  test("land from pi's queue_update as the snapshot queue — coarsely", () => {
    /* pi 0.84 names the lists `steering`/`followUp` (agent-session.d.ts);
       a queue that never reaches the snapshot leaves a sent-but-unread
       message looking delivered. */
    const { state, coarse } = reduceConversationEvent(initialConversationState(1), {
      type: "queue_update",
      steering: ["also check the tests"],
      followUp: ["then bump the version"],
    } as unknown as Event)
    expect(coarse).toBe(true)
    expect(state.queue).toEqual({
      steering: ["also check the tests"],
      followUp: ["then bump the version"],
    })
  })

  test("still read the older field names", () => {
    const { state } = reduceConversationEvent(initialConversationState(1), {
      type: "queue_update",
      steeringMessages: ["old name"],
      followUpMessages: [],
    } as unknown as Event)
    expect(state.queue).toEqual({ steering: ["old name"], followUp: [] })
  })
})

describe("manual compaction", () => {
  test("is an explicit coarse state until the compact request finishes", () => {
    const idle = {
      ...initialConversationState(1),
      status: "idle" as const,
    }
    const compacting = withCompactionStarted(idle)

    expect(compacting.status).toBe("compacting")
    expect(summarizeConversation(compacting).status).toBe("compacting")
    expect(
      reduceConversationEvent(compacting, { type: "agent_settled" }).state
        .status,
    ).toBe("compacting")
    expect(withCompactionFinished(compacting).status).toBe("idle")
  })
})
