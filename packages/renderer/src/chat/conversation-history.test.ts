import { expect, test } from "bun:test"
import { createConversationHistory } from "./conversation-history"
import type { ConversationPage } from "../../../protocol/src/conversation-pages"
const page = (start: number, end: number, mode: ConversationPage["mode"] = "recent", generation = 1): ConversationPage => ({ timeline: { sessionId: "s", incarnation: "daemon", epoch: 1, generation }, mode, start, end, total: 100, continuedTurn: false, before: start > 0 ? `before-${start}` : null, after: end < 100 ? `after-${end}` : null, entries: Array.from({ length: end - start }, (_, i) => ({ key: `k${start + i}`, entryId: `e${start + i}`, order: start + i, version: "v1" })) })
const messages = (p: ConversationPage) => p.entries.map(e => ({ role: "user", content: e.key }))
test("older ranges survive recent replacements and cannot roll back newer content", () => {
  const history = createConversationHistory(); const recent = page(90, 100); history.merge(recent, messages(recent), 1)
  const older = page(70, 90, "older"); history.merge(older, messages(older), 1)
  const replacement = page(95, 100); history.merge(replacement, messages(replacement), 3)
  expect(history.rows().map(row => row.metadata.order)).toEqual(Array.from({ length: 30 }, (_, i) => i + 70))
  history.merge({ ...replacement, mode: "older" }, messages(replacement).map(m => ({ ...m, content: "stale" })), 2)
  expect(history.rows().at(-1)!.message).toEqual({ role: "user", content: "k99" })
})
test("stale older responses refuse a changed timeline", () => {
  const history = createConversationHistory(); const old = page(90, 100); history.merge(old, messages(old), 1)
  const fresh = page(90, 100, "recent", 2); history.merge(fresh, messages(fresh), 2)
  expect(() => history.merge(page(70, 90, "older"), [], 1)).toThrow()
  expect(history.rows()).toHaveLength(10)
})
test("eviction keeps visible and recent rows and exposes a refill boundary", () => {
  const history = createConversationHistory({ maxBytes: 50000 }); const recent = page(90, 100); history.merge(recent, messages(recent), 1)
  history.pin(["k90"])
  for (let start = 80; start >= 0; start -= 10) { const older = page(start, start + 10, "older"); history.merge(older, messages(older).map(m => ({ ...m, content: "x".repeat(300) })), 1) }
  expect(history.byteLength()).toBeLessThanOrEqual(50000)
  expect(history.rows().some(row => row.metadata.key === "k90")).toBe(true)
  expect(history.navigation().gaps.length).toBeGreaterThan(0)
})

test("sliding recent pages keep advancing under the history budget while newest rows are visible", () => {
  const history = createConversationHistory()
  history.pin(["k9"])
  for (let end = 10; end < 80; end++) {
    const recent = page(end - 10, end)
    history.merge(recent, messages(recent).map(row => ({ ...row, content: "x".repeat(20000) })), end)
    expect(history.rows().at(-1)?.metadata.key).toBe(`k${end - 1}`)
    expect(history.byteLength()).toBeLessThanOrEqual(8 * 1024 * 1024)
  }
})
