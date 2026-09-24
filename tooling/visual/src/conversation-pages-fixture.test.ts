import { expect, test } from "bun:test"
import { createConversationPagesFixture } from "./conversation-pages-fixture"

test("synthetic browser fixture supplies bounded recent, older and content reads", async () => {
  const fixture = createConversationPagesFixture()
  const recent = await fixture.chat.transcript(fixture.session.id, { read: "recent" }) as any
  expect(recent.items).toHaveLength(20)
  const older = await fixture.chat.transcript(fixture.session.id, { read: "older", cursor: recent.page.before }) as any
  expect(older.items).toHaveLength(40)
  expect(older.page.end).toBe(recent.page.start)
  const reference = recent.page.entries.at(-1).content
  const content = await fixture.chat.transcript(fixture.session.id, { read: "content", contentId: reference.id }) as any
  expect(Buffer.from(content.data, "base64").length).toBe(65536)
  expect(content.nextOffset).toBe(65536)
  expect(JSON.stringify(recent).length).toBeLessThan(512 * 1024)
})

test("the fixture carries a board-attached prompt head-first, in the author's own words", async () => {
  const fixture = createConversationPagesFixture()
  const recent = await fixture.chat.transcript("synthetic-paged-session", { read: "recent" }) as {
    items: Array<{ item: { role: string; parts: Array<{ kind: string; text?: string }> }; preview?: { omitted?: { bytes: number } } }>
    page: { entries: Array<{ content?: { id: string; byteLength: number } }> }
  }
  const at = recent.items.findIndex(row => row.item.role === "user" && row.preview?.omitted !== undefined)
  expect(at).toBeGreaterThan(-1)
  const prompt = recent.items[at]!
  const text = prompt.item.parts[0]!.text!
  expect(text.startsWith("I think we should list the tickets")).toBe(true)
  expect(text).not.toContain("Content deferred")
  expect(prompt.preview!.omitted!.bytes).toBeGreaterThan(0)
  // Several boards ride it, so the trace summary is long enough to push a
  // bubble out of its column when nothing bounds it.
  expect(text).toContain("board release checklist @2")
  const reference = recent.page.entries[at]!.content!
  const answer = await fixture.chat.transcript("synthetic-paged-session", { read: "content", contentId: reference.id, offset: 0 })
  expect((answer as { byteLength: number }).byteLength).toBe(reference.byteLength)
})
