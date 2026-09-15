import { describe, expect, test } from "bun:test"
import { textFingerprint } from "../../../../packages/protocol/src/conversation-pages"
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
  test("an oversized tool result still reads by its head, under the call that made it", () => {
    const pager = createConversationPager(); const source = state(1)
    const body = Array.from({ length: 5000 }, (_, n) => `line ${n}`).join("\n")
    source.messages = [{ role: "toolResult", toolCallId: "call-1", isError: false, content: [{ type: "text", text: body }], details: { diff: "x".repeat(20000) } }] as never
    const page = pager.snapshot("s", source)
    const shown = page.messages[0] as { role: string; toolCallId: string; deferred: boolean; content: { text: string }[]; omitted: { bytes: number; lines: number }; details?: unknown }
    // Folding identity survives: the renderer still knows whose result this is.
    expect(shown.role).toBe("toolResult"); expect(shown.toolCallId).toBe("call-1"); expect(shown.deferred).toBe(true)
    expect(shown.content[0]!.text.startsWith("line 0\nline 1\n")).toBe(true)
    expect(shown.content[0]!.text.endsWith("\n")).toBe(false)
    expect(shown.details).toBeUndefined()
    expect(shown.omitted.lines).toBeGreaterThan(4000)
    expect(shown.omitted.bytes).toBeGreaterThan(20000)
    expect(Buffer.byteLength(JSON.stringify(shown))).toBeLessThanOrEqual(8 * 1024)
    // And the remainder is reachable, exactly, from the entry's own reference.
    const id = page.page.entries[0]!.content!.id
    const answer = pager.read("s", source, { read: "content", contentId: id, offset: 0 })
    if (!("kind" in answer)) throw Error()
    expect(Buffer.from(answer.data, "base64").toString()).toContain("line 0")
  })
  test("an assistant's words spend the head budget before its thinking does", () => {
    const pager = createConversationPager(); const source = state(1)
    const answer = Array.from({ length: 60 }, (_, n) => `answer line ${n}`).join("\n")
    source.messages = [{ role: "assistant", content: [
      { type: "thinking", thinking: "deliberation ".repeat(800) },
      { type: "text", text: answer },
    ] }] as never
    const shown = pager.snapshot("s", source).messages[0] as { deferred: boolean; content: Array<{ type: string; text?: string; thinking?: string }> }
    expect(shown.deferred).toBe(true)
    expect(shown.content[1]!.text).toBe(answer)
    expect(shown.content[0]!.thinking!.length).toBeLessThan(800 * 13)
  })
  test("an image's bytes step aside so the words beside it still read", () => {
    const pager = createConversationPager(); const source = state(1)
    const words = "Inspect this screenshot."
    source.messages = [{ role: "user", content: [
      { type: "text", text: words },
      { type: "image", mimeType: "image/png", data: "A".repeat(12000) },
    ] }] as never
    const page = pager.snapshot("s", source)
    const shown = page.messages[0] as { role: string; deferred: boolean; fingerprint: string; content: Array<{ type: string; text?: string; data?: string }> }
    expect(shown.role).toBe("user")
    // The author's words survive whole; the payload does not.
    expect(shown.content[0]!.text).toBe(words)
    expect(shown.content[1]!.type).toBe("image")
    expect(shown.content[1]!.data).toBeUndefined()
    expect(Buffer.byteLength(JSON.stringify(shown))).toBeLessThanOrEqual(8 * 1024)
    // And the witness names the whole payload's words, so a pending send
    // is still claimed by exactly this message.
    expect(shown.fingerprint).toBe(textFingerprint(words))
  })
  test("an oversized progress event is shaped, and only an unshapeable one interrupts", () => {
    const pager = createConversationPager()
    const body = "z".repeat(200000)
    const shaped = pager.progress({ type: "message_end", message: { role: "toolResult", toolCallId: "call-2", content: [{ type: "text", text: body }] } }) as { type: string; message: { toolCallId: string; deferred: boolean; content: { text: string }[] } }
    expect(shaped.type).toBe("message_end")
    expect(shaped.message.toolCallId).toBe("call-2")
    expect(shaped.message.deferred).toBe(true)
    expect(shaped.message.content[0]!.text.length).toBeGreaterThan(1000)
    expect(Buffer.byteLength(JSON.stringify(shaped))).toBeLessThanOrEqual(8 * 1024)
    expect(pager.progress({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: body } }))
      .toMatchObject({ type: "tend_progress_interrupted" })
    // A small delta beside a redundant accumulated message keeps the delta.
    const beside = pager.progress({ type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "hi" }, message: { role: "assistant", content: [{ type: "text", text: body }] } }) as { assistantMessageEvent: { delta: string } }
    expect(beside.assistantMessageEvent.delta).toBe("hi")
    const small = { type: "message_update", assistantMessageEvent: { type: "text_delta", delta: "hi" } }
    expect(pager.progress(small)).toBe(small)
    const widgetPaint = { type: "extension_ui_request", method: "setWidget" }
    /* Accepted and refused large values have the same harmless paint. The
       authoritative snapshot alone carries widget identity and content. */
    expect(pager.progress({ type: "extension_ui_request", method: "setWidget", widgetKey: "accepted", widgetLines: ["x".repeat(60 * 1024)] }))
      .toEqual(widgetPaint)
    expect(pager.progress({ type: "extension_ui_request", method: "setWidget", widgetKey: "refused", widgetLines: ["x".repeat(70 * 1024)] }))
      .toEqual(widgetPaint)
    expect(Buffer.byteLength(JSON.stringify(widgetPaint))).toBeLessThanOrEqual(8 * 1024)
  })
  test("huge turns and controls remain bounded and every cursor advances", () => {
    const pager = createConversationPager(); const source = state(2000); source.messages = source.messages.map(m => ({ ...m, role: "assistant", content: "x".repeat(4000) })); source.draft = "x".repeat(1000000)
    const page = pager.snapshot("s", source); expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(512 * 1024); expect(page.page.details?.some(d => d.field === "draft")).toBe(true)
    const older = pager.read("s", source, { read: "older", cursor: page.page.before! }); expect("page" in older && older.page.end === page.page.start).toBe(true)
  })
  test("defers the complete widget control value and invalidates its detail after replacement", () => {
    const pager = createConversationPager({ incarnation: "widgets" }); const source = state(0)
    source.widgets = [{ key: "long", placement: "aboveEditor", lines: ["😀".repeat(40000)] }]
    const page = pager.snapshot("s", source)
    expect(page.widgets).toEqual([])
    const reference = page.page.details?.find(detail => detail.field === "widgets")?.content
    expect(reference).toBeDefined()
    const parts: Buffer[] = []; let offset: number | null = 0
    while (offset !== null) {
      const answer = pager.read("s", source, { read: "content", contentId: reference!.id, offset })
      if (!("kind" in answer)) throw Error()
      parts.push(Buffer.from(answer.data, "base64")); offset = answer.nextOffset
    }
    expect(JSON.parse(Buffer.concat(parts).toString())).toEqual(source.widgets)
    const replaced = { ...source, widgets: [{ key: "long", placement: "belowEditor" as const, lines: ["changed"] }] }
    expect(() => pager.read("s", replaced, { read: "content", contentId: reference!.id })).toThrow("referenced content changed")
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
