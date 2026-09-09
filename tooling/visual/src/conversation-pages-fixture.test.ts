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
