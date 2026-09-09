import { expect, test } from "bun:test"
import { createConversationPager } from "./conversation-pages"
import { initialConversationState } from "./conversation-state"
import { createChatController } from "../../../../packages/renderer/src/chat/chat-session"
import type { TendChatPort } from "../../../../packages/protocol/src/client"

const world = (messages: unknown[]) => {
  const pager = createConversationPager()
  const state = { ...initialConversationState(1), revision: 1, messages, messageEntryIds: messages.map((_, index) => `id-${index}`) }
  const port: TendChatPort = {
    subscribe: (_id, handlers) => {
      handlers.onLine({ kind: "hello", epoch: 1 })
      handlers.onLine({ kind: "snapshot", state: pager.snapshot("s", state) })
      return () => {}
    },
    transcript: async (_id, query) => {
      const answer = pager.read("s", state, query)
      return "kind" in answer ? answer : { ...answer, held: true, items: answer.messages }
    },
    prompt: async () => {}, draft: async () => {}, fork: async () => ({ cancelled: true, text: "" }),
    abort: async () => {}, respond: async () => {}, configure: async () => {}, agentInfo: async () => ({}),
  }
  const controller = createChatController(port, "s", { schedule: run => run() })
  return { controller, close: () => { controller.stop(); pager.close() } }
}

test("a result remains readable when its assistant is deferred by the real pager", () => {
  const w = world([
    { role: "user", content: "run" },
    { role: "assistant", content: [{ type: "text", text: "x".repeat(9000) }, { type: "toolCall", id: "tool-1", name: "read", arguments: {} }] },
    { role: "toolResult", toolCallId: "tool-1", content: [{ type: "text", text: "IMPORTANT_RESULT" }] },
  ])
  try { expect(JSON.stringify(w.controller.getModel().entries)).toContain("IMPORTANT_RESULT") }
  finally { w.close() }
})

test("results outside their owner's page remain readable and reconcile once when the owner loads", async () => {
  const w = world([
    { role: "user", content: "run" },
    { role: "assistant", content: [{ type: "toolCall", id: "tool-1", name: "read", arguments: {} }] },
    ...Array.from({ length: 350 }, (_, index) => ({ role: "toolResult", toolCallId: index === 349 ? "tool-1" : `other-${index}`, content: [{ type: "text", text: index === 349 ? "IMPORTANT_RESULT" : `result-${index}` }] })),
  ])
  try {
    const before = w.controller.getModel().entries
    expect(before.length).toBeGreaterThan(0)
    const orphan = before.find(entry => entry.kind === "receipt" && entry.body === "IMPORTANT_RESULT")
    expect(orphan).toBeDefined()
    await w.controller.loadHistory("older")
    const after = w.controller.getModel().entries
    expect(JSON.stringify(after).split("IMPORTANT_RESULT")).toHaveLength(2)
    expect(after.some(entry => entry.kind === "assistant" && entry.tools.some(tool => tool.resultText === "IMPORTANT_RESULT"))).toBe(true)
    expect(after.some(entry => entry.key === orphan!.key)).toBe(false)
  } finally { w.close() }
})
