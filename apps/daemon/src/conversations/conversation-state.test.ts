import { describe, expect, test } from "bun:test"

import {
  initialConversationState,
  plainStatusText,
  reduceConversationEvent,
  summarizeConversation,
  withCompactionFinished,
  withCompactionStarted,
  withConversationDraft,
  withReconciled,
  withRequestAnswered,
} from "./conversation-state"
import { secretAskPlaceholder } from "../../../../packages/protocol/src/wire-vocabulary"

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

  test("an RPC extension can restore a swallowed prompt to the composer", () => {
    const { state, coarse } = reduceConversationEvent(initialConversationState(1), {
      type: "extension_ui_request",
      method: "set_editor_text",
      text: "my precious draft",
    } as unknown as Event)

    expect(state.draft).toBe("my precious draft")
    expect(state.revision).toBe(1)
    expect(coarse).toBe(true)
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

describe("the provider's last rated reply", () => {
  const reported = (statusText: unknown) => ({
    type: "extension_ui_request", method: "setStatus", statusKey: "tend:last-reply", statusText,
  }) as unknown as Event
  const reply = (outputTokens: number, responseStartedAt: number, endedAt: number) =>
    JSON.stringify({ outputTokens, responseStartedAt, endedAt })

  test("a finished reply the extension clocked becomes the conversation's last reply, and never a status line", () => {
    const { state, coarse } = reduceConversationEvent(initialConversationState(1), reported(reply(480, 1_000, 11_000)))
    expect(state.lastReply).toEqual({ outputTokens: 480, responseStartedAt: 1_000, endedAt: 11_000 })
    expect(state.statusLines).toEqual({})
    expect(coarse).toBe(false)
  })

  test("a reply too short to rate, or a malformed report, leaves the last one standing", () => {
    const { state: rated } = reduceConversationEvent(initialConversationState(1), reported(reply(480, 1_000, 11_000)))
    const standing = [
      reported(reply(12, 20_000, 22_000)),
      reported(reply(900, 30_000, 30_400)),
      reported("{not json"),
      reported(JSON.stringify({ outputTokens: 900 })),
      reported(undefined),
    ].reduce((state, event) => reduceConversationEvent(state, event).state, rated)
    expect(standing.lastReply).toEqual(rated.lastReply)
    expect(standing.statusLines).toEqual({})
  })

  test("the settle reconcile keeps it and a new incarnation starts without one", () => {
    const { state } = reduceConversationEvent(initialConversationState(1), reported(reply(480, 1_000, 11_000)))
    expect(withReconciled(state, { messages: [], stats: { cost: 1 } }).lastReply).toEqual(state.lastReply)
    expect(initialConversationState(2).lastReply).toBeNull()
  })
})

describe("an extension's editor widgets", () => {
  const widget = (widgetKey: unknown, widgetLines: unknown, widgetPlacement?: unknown) => ({
    type: "extension_ui_request", method: "setWidget", widgetKey, widgetLines,
    ...(widgetPlacement === undefined ? {} : { widgetPlacement }),
  }) as unknown as Event

  test("uses global opaque keys, defaults above, and replaces or moves in place", () => {
    let reduction = reduceConversationEvent(initialConversationState(1), widget("", []))
    expect(reduction.state.widgets).toEqual([{ key: "", placement: "aboveEditor", lines: [] }])
    reduction = reduceConversationEvent(reduction.state, widget("other", ["two"], "belowEditor"))
    reduction = reduceConversationEvent(reduction.state, widget("", ["\x1b[31mplain\x1b[0m"], "belowEditor"))
    expect(reduction.state.widgets).toEqual([
      { key: "", placement: "belowEditor", lines: ["plain"] },
      { key: "other", placement: "belowEditor", lines: ["two"] },
    ])
    expect(reduction.coarse).toBe(true)
  })

  test("undefined removes while an empty array stands and exact changes are no-ops", () => {
    const standing = reduceConversationEvent(initialConversationState(1), widget("clock", [])).state
    expect(reduceConversationEvent(standing, widget("clock", [])).state).toBe(standing)
    const removed = reduceConversationEvent(standing, widget("clock", undefined))
    expect(removed.state.widgets).toEqual([])
    expect(reduceConversationEvent(removed.state, widget("missing", undefined)).state).toBe(removed.state)
  })

  test("refuses malformed and over-limit replacements with bounded diagnostics", () => {
    const standing = reduceConversationEvent(initialConversationState(1), widget("clock", ["kept"])).state
    for (const event of [
      widget(7, ["bad"]),
      widget("clock", ["ok", 7]),
      widget("é".repeat(65), ["bad"]),
      widget("clock", ["x".repeat(64 * 1024 + 1)]),
    ]) {
      const refused = reduceConversationEvent(standing, event)
      expect(refused.state).toBe(standing)
      expect(refused.diagnostic?.length).toBeGreaterThan(0)
      expect(refused.diagnostic?.length).toBeLessThanOrEqual(160)
    }
  })

  test("bounds the standing set and its complete canonical JSON", () => {
    let held = initialConversationState(1)
    for (let n = 0; n < 64; n++) held = reduceConversationEvent(held, widget(`w${n}`, ["x"])).state
    expect(reduceConversationEvent(held, widget("overflow", ["x"]))).toMatchObject({ state: held, diagnostic: expect.any(String) })
    const huge = reduceConversationEvent(initialConversationState(1), widget("huge", Array.from({ length: 17 }, () => "x".repeat(64 * 1024))))
    expect(huge.state.widgets).toEqual([])
    expect(huge.diagnostic).toBeDefined()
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

describe("a dialog's life (ledger 269)", () => {
  const dialog = (id: string) => ({ type: "extension_ui_request", id, method: "select", message: "Which?", options: ["a", "b"] })

  test("ends with the tool that asked it — an aborted ask cannot outlive its tool", () => {
    const asked = reduceConversationEvent(initialConversationState(1), dialog("r1")).state
    expect(asked.pendingRequests.map((request) => request.id)).toEqual(["r1"])
    const ended = reduceConversationEvent(asked, { type: "tool_execution_end", toolCallId: "call-1", toolName: "ask_user", isError: true })
    expect(ended.state.pendingRequests).toEqual([])
    expect(ended.coarse).toBe(true)
    /* Nothing pending: the event stays transient paint. */
    expect(reduceConversationEvent(ended.state, { type: "tool_execution_end", toolCallId: "call-2", toolName: "read" }).coarse).toBe(false)
  })

  test("a sibling tool's end leaves a live ask standing: the dialog ends with the tool that asked it (ledger 285 #18)", () => {
    const started = (state: ReturnType<typeof initialConversationState>, toolCallId: string, toolName: string) =>
      reduceConversationEvent(state, { type: "tool_execution_start", toolCallId, toolName, args: {} }).state
    /* pi batches the turn's tool calls: the ask and a read run side by side. */
    const running = started(started(initialConversationState(1), "call-ask", "ask_user"), "call-read", "read")
    const asked = reduceConversationEvent(running, dialog("r1")).state
    const siblingEnded = reduceConversationEvent(asked, { type: "tool_execution_end", toolCallId: "call-read", toolName: "read" })
    expect(siblingEnded.state.pendingRequests.map((request) => request.id)).toEqual(["r1"])
    expect(siblingEnded.coarse).toBe(false)
    const askEnded = reduceConversationEvent(siblingEnded.state, { type: "tool_execution_end", toolCallId: "call-ask", toolName: "ask_user", isError: true })
    expect(askEnded.state.pendingRequests).toEqual([])
    expect(askEnded.coarse).toBe(true)
  })

  test("a dialog no tool can be tied to lives until the last running tool ends", () => {
    const started = (state: ReturnType<typeof initialConversationState>, toolCallId: string, toolName: string) =>
      reduceConversationEvent(state, { type: "tool_execution_start", toolCallId, toolName, args: {} }).state
    const running = started(started(initialConversationState(1), "call-a", "plan"), "call-b", "read")
    const asked = reduceConversationEvent(running, dialog("r1")).state
    const oneEnded = reduceConversationEvent(asked, { type: "tool_execution_end", toolCallId: "call-b", toolName: "read" }).state
    expect(oneEnded.pendingRequests.map((request) => request.id)).toEqual(["r1"])
    const allEnded = reduceConversationEvent(oneEnded, { type: "tool_execution_end", toolCallId: "call-a", toolName: "plan" }).state
    expect(allEnded.pendingRequests).toEqual([])
  })

  test("a blocking dialog stands alone: the next supersedes a stale one", () => {
    const first = reduceConversationEvent(initialConversationState(1), dialog("r1")).state
    const second = reduceConversationEvent(first, dialog("r2")).state
    expect(second.pendingRequests.map((request) => request.id)).toEqual(["r2"])
  })
})

describe("Pi compaction events", () => {
  test.each(["manual", "threshold", "overflow"])("%s compaction is visible and resumes the correct activity", (reason) => {
    const before = { ...initialConversationState(1), status: "idle" as const }
    const started = reduceConversationEvent(before, { type: "compaction_start", reason })
    expect(started.coarse).toBe(true)
    expect(started.state.status).toBe("compacting")
    const ended = reduceConversationEvent(started.state, { type: "compaction_end", reason, aborted: false, willRetry: reason === "overflow" })
    expect(ended.coarse).toBe(true)
    expect(ended.state.status).toBe(reason === "manual" ? "idle" : "running")
  })

  test("failed or aborted extension compaction releases the composer", () => {
    for (const outcome of [{ aborted: true }, { aborted: false, errorMessage: "failed" }]) {
      const started = reduceConversationEvent(initialConversationState(1), { type: "compaction_start", reason: "manual" }).state
      const ended = reduceConversationEvent(started, { type: "compaction_end", reason: "manual", ...outcome })
      expect(ended.state.status).toBe("idle")
      expect(ended.coarse).toBe(true)
    }
  })
})

describe("what the glance carries at rest (ledger 223, 127)", () => {
  const asked = (request: Record<string, unknown>) =>
    reduceConversationEvent(initialConversationState(1), {
      type: "extension_ui_request",
      ...request,
    } as unknown as Event).state

  test("the child's thinking effort rides the summary beside its model", () => {
    const plain = initialConversationState(1)
    expect(Object.hasOwn(summarizeConversation(plain), "thinkingLevel")).toBe(false)
    expect(summarizeConversation(withReconciled(plain, { thinkingLevel: "xhigh" })).thinkingLevel).toBe("xhigh")
  })

  test("a waiting child's QUESTION rides the summary — the title, else the message's first line", () => {
    const titled = asked({
      id: "r1",
      method: "select",
      title: "two scopes for THE-4335 — which one?",
      message: "two scopes for THE-4335 — which one?\n\nContext:\nfor the proof",
      options: ["a", "b"],
    })
    expect(summarizeConversation(titled).question).toBe("two scopes for THE-4335 — which one?")

    const messaged = asked({ id: "r2", method: "select", message: "Which scope?\nboth are cheap", options: ["a", "b"] })
    expect(summarizeConversation(messaged).question).toBe("Which scope?")

    /* Nothing pending, nothing asked: the key stays off the wire. */
    expect(Object.hasOwn(summarizeConversation(initialConversationState(1)), "question")).toBe(false)
    /* A wordless ask says nothing rather than something untrue (h3). */
    expect(Object.hasOwn(summarizeConversation(asked({ id: "r3", method: "confirm" })), "question")).toBe(false)
  })

  test("the ASK's shape rides beside its words (R10): the request id, Tend's kind for pi's method, and a select's options clipped", () => {
    const select = asked({ id: "r1", method: "select", title: "Which scope?", options: ["dashboard-only", "shared", 7, "x".repeat(200)] })
    expect(summarizeConversation(select).ask).toEqual({
      requestId: "r1",
      kind: "select",
      options: ["dashboard-only", "shared", `${"x".repeat(139)}…`],
    })
    /* A confirm is a permission — yes or no; an input or an editor takes
       words. Neither carries options. */
    expect(summarizeConversation(asked({ id: "r2", method: "confirm", title: "Run bun install?" })).ask).toEqual({ requestId: "r2", kind: "permission" })
    expect(summarizeConversation(asked({ id: "r3", method: "input", title: "Which voice?" })).ask).toEqual({ requestId: "r3", kind: "text" })
    expect(summarizeConversation(asked({ id: "r4", method: "editor", title: "Draft it" })).ask).toEqual({ requestId: "r4", kind: "text" })
    /* An input wearing the secret envelope is a secret, its address beside
       it; a placeholder in any other words is an ordinary text ask. */
    expect(summarizeConversation(asked({ id: "r6", method: "input", title: "Paste the code", placeholder: secretAskPlaceholder({ open: "https://accounts.google.com/o/oauth2/auth?x=1" }) })).ask).toEqual({ requestId: "r6", kind: "secret", open: "https://accounts.google.com/o/oauth2/auth?x=1" })
    expect(summarizeConversation(asked({ id: "r7", method: "input", title: "Paste the code", placeholder: secretAskPlaceholder() })).ask).toEqual({ requestId: "r7", kind: "secret" })
    expect(summarizeConversation(asked({ id: "r8", method: "input", title: "Name?", placeholder: "e.g. Ada" })).ask).toEqual({ requestId: "r8", kind: "text" })
    expect(summarizeConversation(asked({ id: "r9", method: "editor", title: "Draft", placeholder: secretAskPlaceholder() })).ask).toEqual({ requestId: "r9", kind: "text" })
    /* A select that named no options still answers by one — an empty list,
       so the row sends the person to the desk rather than inventing words. */
    expect(summarizeConversation(asked({ id: "r5", method: "select", title: "Pick" })).ask).toEqual({ requestId: "r5", kind: "select", options: [] })
    /* Nothing pending: no ask on the wire. */
    expect(Object.hasOwn(summarizeConversation(initialConversationState(1)), "ask")).toBe(false)
    /* Answered: the ask leaves with the question. */
    expect(Object.hasOwn(summarizeConversation(withRequestAnswered(select, "r1")), "ask")).toBe(false)
  })
})
