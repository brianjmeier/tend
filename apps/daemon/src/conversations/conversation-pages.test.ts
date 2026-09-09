import { describe, expect, test } from "bun:test"
import { createConversationPager } from "./conversation-pages"
import { initialConversationState } from "./conversation-state"

const state = (count: number) => ({ ...initialConversationState(1), messages: Array.from({ length: count }, (_, n) => ({ role: "user", content: `row ${n}` })), messageEntryIds: Array.from({ length: count }, (_, n) => `id-${n}`) })
describe("bounded conversation pages", () => {
  test("pages beyond 500 rows without gaps and keeps cursors on append", () => {
    const pager = createConversationPager(); const source = state(650)
    let page = pager.snapshot("s", source); const seen = [...page.page.entries]
    while (page.page.before) { page = pager.read("s", source, { read: "older", cursor: page.page.before }) as typeof page; seen.unshift(...page.page.entries) }
    expect(seen.map(e => e.order)).toEqual(Array.from({ length: 650 }, (_, n) => n))
    const recent = pager.snapshot("s", source)
    expect((pager.read("s", state(651), { read: "older", cursor: recent.page.before! }) as typeof page).page.end).toBe(640)
  })
  test("retains a provisional key on adoption and invalidates rewrites", () => {
    const pager = createConversationPager(); const source = state(2); source.messageEntryIds[1] = null as never
    const first = pager.snapshot("s", source); const adopted = pager.snapshot("s", state(2))
    expect(adopted.page.entries[1]!.key).toBe(first.page.entries[1]!.key)
    const changed = state(2); changed.messages[0]!.content = "rewrite"
    expect(pager.snapshot("s", changed).page.timeline.generation).toBeGreaterThan(first.page.timeline.generation)
  })
  test("unknown huge JSON is deferred and recovered exactly in bounded segments", () => {
    const pager = createConversationPager(); const source = state(1); source.messages = [{ alien: "😀".repeat(400000) }] as never
    const page = pager.snapshot("s", source); expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(512 * 1024)
    const id = page.page.entries[0]!.content!.id; const pieces: Buffer[] = []; let offset: number | null = 0
    while (offset !== null) { const answer = pager.read("s", source, { read: "content", contentId: id, offset }); if (!("kind" in answer)) throw Error(); pieces.push(Buffer.from(answer.data, "base64")); expect(pieces.at(-1)!.length).toBeLessThanOrEqual(65536); offset = answer.nextOffset }
    expect(JSON.parse(Buffer.concat(pieces).toString())).toEqual(source.messages[0])
    pager.forget("s"); expect(() => pager.read("s", source, { read: "content", contentId: id })).toThrow()
  })
  test("huge turns and controls remain bounded and every cursor advances", () => {
    const pager = createConversationPager(); const source = state(2000); source.messages = source.messages.map(m => ({ ...m, role: "assistant", content: "x".repeat(4000) })); source.draft = "x".repeat(1000000)
    const page = pager.snapshot("s", source); expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(512 * 1024); expect(page.page.details?.some(d => d.field === "draft")).toBe(true)
    const older = pager.read("s", source, { read: "older", cursor: page.page.before! }); expect("page" in older && older.page.end === page.page.start).toBe(true)
  })
})

test("newer pages recover evicted ranges and timeline changes refuse stale cursors", () => {
  const pager = createConversationPager({ incarnation: "one" }); const source = state(60)
  const recent = pager.snapshot("s", source)
  const older = pager.read("s", source, { read: "older", cursor: recent.page.before! })
  if (!("page" in older)) throw Error()
  const newer = pager.read("s", source, { read: "newer", cursor: older.page.after! })
  expect("page" in newer && newer.page.start).toBe(50)
  expect(() => pager.read("other", source, { read: "older", cursor: recent.page.before! })).toThrow()
  expect(() => pager.read("s", { ...source, epoch: 2 }, { read: "older", cursor: recent.page.before! })).toThrow()
  const restarted = createConversationPager({ incarnation: "two" })
  expect(() => restarted.read("s", source, { read: "older", cursor: recent.page.before! })).toThrow()
})

test("session index LRU and shutdown invalidate references", () => {
  const pager = createConversationPager(); const source = state(40)
  const first = pager.snapshot("first", source)
  for (let n = 0; n < 32; n++) pager.snapshot(`s${n}`, source)
  expect(() => pager.read("first", source, { read: "older", cursor: first.page.before! })).toThrow()
  pager.close(); expect(() => pager.snapshot("s", source)).toThrow()
})

test("ordinary large drafts remain complete while huge indexes refuse before allocation", () => {
  const pager = createConversationPager(); const source = { ...state(1), draft: "draft".repeat(13000) }
  expect(pager.snapshot("s", source).draft).toBe(source.draft)
  expect(() => pager.snapshot("huge", state(30000))).toThrow("memory budget")
})

test("provider JSON property order does not replace the timeline", () => {
  const pager = createConversationPager()
  const first = { ...state(1), messages: [{ role: "user", content: "hello", extra: { a: 1, b: 2 } }] }
  const next = { ...first, messages: [{ extra: { b: 2, a: 1 }, content: "hello", role: "user" }] }
  expect(pager.snapshot("s", next).page.timeline).toEqual(pager.snapshot("s", first).page.timeline)
})

test("content segments remain consistent across semantically identical provider reserialization", () => {
  const pager = createConversationPager()
  const message = { role: "user", content: "a".repeat(90000), extra: "tail" }
  const source = { ...state(1), messages: [message] }
  const reference = pager.snapshot("s", source).page.entries[0]!.content!
  const first = pager.read("s", source, { read: "content", contentId: reference.id })
  if (!("kind" in first)) throw Error()
  const reordered = { ...source, messages: [{ extra: message.extra, content: message.content, role: message.role }] }
  const second = pager.read("s", reordered, { read: "content", contentId: reference.id, offset: first.nextOffset! })
  if (!("kind" in second)) throw Error()
  expect(JSON.parse(Buffer.concat([Buffer.from(first.data, "base64"), Buffer.from(second.data, "base64")]).toString())).toEqual(message)
})
