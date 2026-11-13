import { describe, expect, test } from "bun:test"
import { textFingerprint } from "../../../../packages/protocol/src/conversation-pages"
import type { ConversationItem } from "../../../../packages/tend/src/index"
import { createConversationPager } from "./conversation-pages"
import { initialConversationState, withItems, type ConversationRow } from "./conversation-state"

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const rowsOf = (items: readonly ConversationItem[], cursors = true): ConversationRow[] =>
  items.map((item, n) => (cursors ? { item, cursor: `id-${n}` } : { item }))
const state = (count: number) => withItems(initialConversationState(1), rowsOf(Array.from({ length: count }, (_, n) => user(`row ${n}`))))
const withRows = (base: ReturnType<typeof state>, items: readonly ConversationItem[]) => withItems(base, rowsOf(items))

describe("bounded conversation pages", () => {
  test("a stripped program still counts toward the control budget so later fields defer", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const options = Array.from({ length: 900 }, (_, n) => ({ value: `litellm/model-${n}`, label: `Model ${n} `.repeat(8) }))
    const program = {
      label: "pi", chips: [],
      settings: [{ id: "model", label: "Model", kind: "choice" as const, options }],
      commands: [{ id: "reload", label: "/reload" }],
      detail: { models: { models: options } },
    }
    const sent = Array.from({ length: 3_000 }, (_, n) => `key-${n}-`.repeat(4))
    const page = pager.snapshot("s", { ...state(1), program, sent })
    expect(page.program.commands).toEqual(program.commands)
    expect(page.program.settings).toEqual(program.settings)
    expect(page.page.details?.map(detail => detail.field)).toEqual(["program", "sent"])
  })
  test("a program whose raw detail overflows the control budget still offers its declared commands", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const models = Array.from({ length: 2_000 }, (_, n) => ({ provider: "litellm", id: `model-${n}`, name: `Model ${n} `.repeat(8) }))
    const program = {
      label: "pi", settings: [], chips: [],
      commands: [{ id: "reload", label: "/reload", description: "Reload Pi" }],
      detail: { models: { models } },
    }
    const page = pager.snapshot("s", { ...state(1), program })
    expect(page.program.commands).toEqual(program.commands)
    expect(page.program.label).toBe("pi")
  })
  test("pages beyond 500 rows without gaps and keeps cursors on append", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" }); const source = state(650)
    let page = pager.snapshot("s", source); const seen = [...page.page.entries]
    while (page.page.before) { page = pager.read("s", source, { read: "older", cursor: page.page.before }) as typeof page; seen.unshift(...page.page.entries) }
    expect(seen.map(e => e.order)).toEqual(Array.from({ length: 650 }, (_, n) => n))
    const recent = pager.snapshot("s", source)
    expect((pager.read("s", state(651), { read: "older", cursor: recent.page.before! }) as typeof page).page.end).toBe(640)
  })
  test("retains a provisional key on adoption and invalidates rewrites", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const provisional = withItems(initialConversationState(1), [{ item: user("row 0"), cursor: "id-0" }, { item: user("row 1") }])
    const first = pager.snapshot("s", provisional); const adopted = pager.snapshot("s", state(2))
    expect(adopted.page.entries[1]!.key).toBe(first.page.entries[1]!.key)
    const changed = withRows(state(2), [user("rewrite"), user("row 1")])
    expect(pager.snapshot("s", changed).page.timeline.generation).toBeGreaterThan(first.page.timeline.generation)
  })
  test("an alien huge detail is deferred and the item recovered exactly in bounded segments", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const alien: ConversationItem = { role: "note", parts: [{ kind: "note", text: "strange" }], detail: { alien: "😀".repeat(400000) } }
    const source = withRows(state(1), [alien])
    const page = pager.snapshot("s", source); expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(512 * 1024)
    expect(page.items[0]!.item.detail).toBeUndefined()
    const id = page.page.entries[0]!.content!.id; const pieces: Buffer[] = []; let offset: number | null = 0
    while (offset !== null) { const answer = pager.read("s", source, { read: "content", contentId: id, offset }); if (!("kind" in answer)) throw Error(); pieces.push(Buffer.from(answer.data, "base64")); expect(pieces.at(-1)!.length).toBeLessThanOrEqual(65536); offset = answer.nextOffset }
    expect(JSON.parse(Buffer.concat(pieces).toString())).toEqual(alien)
    pager.forget("s"); expect(() => pager.read("s", source, { read: "content", contentId: id })).toThrow()
  })
  test("an oversized tool result still reads by its head, under the call that made it", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const body = Array.from({ length: 5000 }, (_, n) => `line ${n}`).join("\n")
    const result: ConversationItem = { role: "tool", parts: [{ kind: "tool", callId: "call-1", name: "bash", state: "done", output: body, detail: { diff: "x".repeat(20000) } }] }
    const source = withRows(state(1), [result])
    const page = pager.snapshot("s", source)
    const shown = page.items[0]!
    const part = shown.item.parts[0]!
    if (part.kind !== "tool") throw new Error("a tool part")
    expect(shown.item.role).toBe("tool"); expect(part.callId).toBe("call-1"); expect(shown.preview).toBeDefined()
    expect(part.output!.startsWith("line 0\nline 1\n")).toBe(true)
    expect(part.output!.endsWith("\n")).toBe(false)
    expect(part.detail).toBeUndefined()
    expect(shown.preview!.omitted!.lines).toBeGreaterThan(4000)
    expect(shown.preview!.omitted!.bytes).toBeGreaterThan(20000)
    expect(Buffer.byteLength(JSON.stringify(shown))).toBeLessThanOrEqual(8 * 1024)
    const id = page.page.entries[0]!.content!.id
    const answer = pager.read("s", source, { read: "content", contentId: id, offset: 0 })
    if (!("kind" in answer)) throw Error()
    expect(Buffer.from(answer.data, "base64").toString()).toContain("line 0")
  })
  test("an agent's words spend the head budget before its thinking does", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const answer = Array.from({ length: 60 }, (_, n) => `answer line ${n}`).join("\n")
    const source = withRows(state(1), [{ role: "agent", parts: [
      { kind: "thinking", text: "deliberation ".repeat(800) },
      { kind: "text", text: answer },
    ] }])
    const shown = pager.snapshot("s", source).items[0]!
    expect(shown.preview).toBeDefined()
    expect(shown.item.parts[1]).toEqual({ kind: "text", text: answer })
    const thinking = shown.item.parts[0]!
    expect(thinking.kind === "thinking" && thinking.text.length).toBeLessThan(800 * 13)
  })
  test("an image's bytes step aside so the words beside it still read", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const words = "Inspect this screenshot."
    const source = withRows(state(1), [{
      role: "user",
      parts: [{ kind: "text", text: words }, { kind: "image", mimeType: "image/png" }],
      detail: { content: [{ type: "text", text: words }, { type: "image", mimeType: "image/png", data: "A".repeat(12000) }] },
    }])
    const page = pager.snapshot("s", source)
    const shown = page.items[0]!
    expect(shown.item.role).toBe("user")
    expect(shown.item.parts[0]).toEqual({ kind: "text", text: words })
    expect(shown.item.parts[1]).toEqual({ kind: "image", mimeType: "image/png" })
    expect(shown.item.detail).toBeUndefined()
    expect(Buffer.byteLength(JSON.stringify(shown))).toBeLessThanOrEqual(8 * 1024)
    expect(shown.preview!.fingerprint).toBe(textFingerprint(words))
  })
  test("an oversized progress event is shaped, and only an unshapeable one interrupts", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const body = "z".repeat(200000)
    const shaped = pager.progress({ kind: "item", item: { role: "tool", parts: [{ kind: "tool", callId: "call-2", name: "read", state: "done", output: body }] } })
    if (shaped.kind !== "item") throw new Error("an item")
    const part = shaped.item.parts[0]!
    expect(part.kind === "tool" && part.callId).toBe("call-2")
    expect(shaped.preview!.omitted!.bytes).toBeGreaterThan(100000)
    expect(part.kind === "tool" && part.output!.length).toBeGreaterThan(1000)
    expect(Buffer.byteLength(JSON.stringify(shaped))).toBeLessThanOrEqual(8 * 1024)
    expect(pager.progress({ kind: "delta", delta: { part: 0, op: "append", text: body } })).toMatchObject({ kind: "interrupted" })
    const small = { kind: "delta" as const, delta: { part: 0, op: "append" as const, text: "hi" } }
    expect(pager.progress(small)).toBe(small)
    const asked = pager.progress({ kind: "request", ask: { requestId: "r", kind: "permission", options: [{ value: "y", label: "Yes" }], detail: { diff: body } } })
    expect(asked).toEqual({ kind: "request", ask: { requestId: "r", kind: "permission", options: [{ value: "y", label: "Yes" }] } })
  })
  test("huge turns and controls remain bounded and every cursor advances", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const source = { ...withRows(state(2000), Array.from({ length: 2000 }, () => ({ role: "agent" as const, parts: [{ kind: "text" as const, text: "x".repeat(4000) }] }))), draft: "x".repeat(1000000) }
    const page = pager.snapshot("s", source); expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(512 * 1024); expect(page.page.details?.some(d => d.field === "draft")).toBe(true)
    const older = pager.read("s", source, { read: "older", cursor: page.page.before! }); expect("page" in older && older.page.end === page.page.start).toBe(true)
  })
  test("a full sent history pages out before the controls the composer needs to send", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const sent = Array.from({ length: 4 }, (_, n) => `${n}${"x".repeat(16 * 1024 - 2)}`)
    const ask = { requestId: "r", kind: "permission" as const, options: [{ value: "y", label: "Yes" }], detail: { body: "y".repeat(80 * 1024) } }
    const page = pager.snapshot("s", { ...state(0), sent, pendingRequests: [ask] })
    expect(page.page.details?.map(detail => detail.field)).toEqual(["sent"])
    expect(page.sent).toEqual([])
    expect(page.pendingRequests).toHaveLength(1)
  })
  test("defers the complete widget control value and invalidates its detail after replacement", () => {
    const pager = createConversationPager({ incarnation: "widgets" })
    const source = { ...state(0), widgets: [{ key: "long", placement: "aboveEditor" as const, lines: ["😀".repeat(40000)] }] }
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
  const pager = createConversationPager({ incarnation: "fixture-incarnation" }); const source = state(40)
  const first = pager.snapshot("first", source)
  for (let n = 0; n < 32; n++) pager.snapshot(`s${n}`, source)
  expect(() => pager.read("first", source, { read: "older", cursor: first.page.before! })).toThrow()
  pager.close(); expect(() => pager.snapshot("s", source)).toThrow()
})

test("ordinary large drafts remain complete while huge indexes refuse before allocation", () => {
  const pager = createConversationPager({ incarnation: "fixture-incarnation" }); const source = { ...state(1), draft: "draft".repeat(13000) }
  expect(pager.snapshot("s", source).draft).toBe(source.draft)
  expect(() => pager.snapshot("huge", state(30000))).toThrow("memory budget")
})

test("provider JSON property order does not replace the timeline", () => {
  const pager = createConversationPager({ incarnation: "fixture-incarnation" })
  const first = withRows(state(1), [{ role: "user", parts: [{ kind: "text", text: "hello" }], detail: { a: 1, b: 2 } }])
  const next = withRows(state(1), [{ parts: [{ kind: "text", text: "hello" }], detail: { b: 2, a: 1 }, role: "user" }])
  expect(pager.snapshot("s", next).page.timeline).toEqual(pager.snapshot("s", first).page.timeline)
})

test("content segments remain consistent across semantically identical provider reserialization", () => {
  const pager = createConversationPager({ incarnation: "fixture-incarnation" })
  const item: ConversationItem = { role: "user", parts: [{ kind: "text", text: "a".repeat(90000) }], detail: { extra: "tail" } }
  const source = withRows(state(1), [item])
  const reference = pager.snapshot("s", source).page.entries[0]!.content!
  const first = pager.read("s", source, { read: "content", contentId: reference.id })
  if (!("kind" in first)) throw Error()
  const reordered = withRows(state(1), [{ detail: item.detail, parts: item.parts, role: item.role }])
  const second = pager.read("s", reordered, { read: "content", contentId: reference.id, offset: first.nextOffset! })
  if (!("kind" in second)) throw Error()
  expect(JSON.parse(Buffer.concat([Buffer.from(first.data, "base64"), Buffer.from(second.data, "base64")]).toString())).toEqual(item)
})

describe("a page of a long conversation costs the page, not the conversation", () => {
  const ROWS = 4_000
  const serialized = { count: 0 }
  const counted = (text: string): ConversationItem["parts"][number] => {
    const part = { kind: "text" as const, text }
    return Object.defineProperty(part, "toJSON", { value: () => { serialized.count++; return { kind: part.kind, text: part.text } } })
  }
  const longItem = (n: number): ConversationItem => ({ role: n % 10 === 0 ? "user" : "agent", parts: [counted(`row ${n} ${"w".repeat(5_000)}`)] })
  const reread = (count: number) => withItems(initialConversationState(1), Array.from({ length: count }, (_, n) => ({ item: longItem(n), cursor: `id-${n}` })))

  test("a first page of a twenty-megabyte transcript serializes only the rows it ships", () => {
    serialized.count = 0
    const page = createConversationPager({ incarnation: "fixture-incarnation" }).snapshot("s", reread(ROWS))
    expect(page.page.total).toBe(ROWS)
    expect(serialized.count).toBeLessThanOrEqual(page.page.entries.length * 3)
  })

  test("a running conversation re-read from its file, with a few rows more, keeps its timeline and serializes only the new page", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const first = pager.snapshot("s", reread(ROWS))
    serialized.count = 0
    const next = pager.snapshot("s", reread(ROWS + 3))
    expect(next.page.timeline).toEqual(first.page.timeline)
    expect(next.page.entries.at(-1)!.order).toBe(ROWS + 2)
    expect(serialized.count).toBeLessThanOrEqual(next.page.entries.length * 3)
  })
})

describe("a page of a 64 MB transcript re-read from its files touches the page, not the transcript", () => {
  const ROWS = 9_000
  const words = (n: number, size: number): string => `${n} ${"lorem ipsum dolor sit amet ".repeat(Math.ceil(size / 27))}`.slice(0, size)
  const realistic = (n: number): ConversationRow => {
    const turn = n % 9
    const item: ConversationItem = turn === 0
      ? { role: "user", parts: [{ kind: "text", text: words(n, 1_600) }], detail: { role: "user", content: [{ type: "text", text: words(n, 1_600) }] } }
      : turn % 2 === 1
        ? { role: "agent", parts: [{ kind: "thinking", text: words(n, 2_200) }, { kind: "text", text: words(n, 1_400) }], detail: { role: "assistant", content: [{ type: "thinking", thinking: words(n, 2_200) }, { type: "text", text: words(n, 1_400) }] } }
        : { role: "tool", parts: [{ kind: "tool", callId: `call-${n}`, name: "bash", state: "done", input: { command: `rg -n row-${n} src` }, output: words(n, 4_300) }], detail: { role: "toolResult", toolCallId: `call-${n}`, content: [{ type: "text", text: words(n, 4_300) }] } }
    return { item, cursor: `entry-${n}` }
  }
  const touched = new Set<number>()
  const reread = (count: number) => {
    const rows = Array.from({ length: count }, (_, n) => realistic(n))
    const counted = new Proxy(rows, {
      get: (target, key, receiver) => {
        if (typeof key === "string" && /^\d+$/.test(key)) touched.add(Number(key))
        return Reflect.get(target, key, receiver)
      },
    })
    return { ...withItems(initialConversationState(1), rows), items: counted }
  }

  test("a recent page after an append reads only the appended rows, the page's own rows and the first row", () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const first = reread(ROWS)
    expect(Buffer.byteLength(JSON.stringify(first.items))).toBeGreaterThan(64 * 1024 * 1024)
    const opened = pager.snapshot("s", first)
    const appended = reread(ROWS + 3)
    touched.clear()
    const next = pager.snapshot("s", appended)
    expect(next.page.timeline).toEqual(opened.page.timeline)
    expect(next.page.end).toBe(ROWS + 3)
    const allowed = (n: number): boolean => n === 0 || n >= ROWS || (n >= next.page.start && n < next.page.end)
    expect([...touched].filter(n => !allowed(n))).toEqual([])
    expect(touched.size).toBeLessThanOrEqual(next.page.entries.length + 1)
  }, 60_000)
})

describe("a transcript page holds the main thread in short slices and measures each row once", () => {
  const ROWS = 6_000
  const measured = { count: 0 }
  const counted = (text: string): ConversationItem["parts"][number] => {
    const part = { kind: "text" as const, text }
    return Object.defineProperty(part, "toJSON", { value: () => { measured.count++; return { kind: part.kind, text: part.text } } })
  }
  const output = (n: number, size: number): string => `${n} ${"tool output line\n".repeat(Math.ceil(size / 17))}`.slice(0, size)
  const heavy = (n: number, last = ""): ConversationRow => ({
    item: n % 20 === 0
      ? { role: "user", parts: [{ kind: "text", text: `ask ${n}${last}` }] }
      : { role: "tool", parts: [counted(`${output(n, 120_000)}${last}`)] },
    cursor: `entry-${n}`,
  })
  const reread = (count: number, lastRewritten = false) => withItems(
    initialConversationState(1),
    Array.from({ length: count }, (_, n) => heavy(n, lastRewritten && n === count - 1 ? " and more" : "")),
  )
  const slicer = () => {
    const slices: number[] = [0]
    const parts = new Set<string>()
    const reads = { count: 0 }
    return {
      slices, parts, reads,
      slicing: {
        now: () => performance.now(),
        read: () => { reads.count += 1 },
        hold: <T>(part: string, work: () => T): T => {
          parts.add(part)
          const began = performance.now()
          try { return work() } finally { slices[slices.length - 1]! += performance.now() - began }
        },
        pause: async () => { slices.push(0); await Promise.resolve() },
      },
    }
  }

  test("a cold first page of a real-size transcript never holds the thread over 50 ms at once, and answers as the whole read does", async () => {
    const source = reread(ROWS)
    expect(Buffer.byteLength(JSON.stringify(source.items.slice(0, 100)))).toBeGreaterThan(10 * 1024 * 1024)
    const { slices, parts, slicing } = slicer()
    const sliced = await createConversationPager({ incarnation: "fixture-incarnation" }).readSliced("s", source, {}, slicing)
    const whole = createConversationPager({ incarnation: "fixture-incarnation" }).read("s", source)
    expect(sliced).toEqual(whole)
    expect(slices.length).toBeGreaterThan(1)
    expect(Math.max(...slices)).toBeLessThan(50)
    expect([...parts].sort()).toEqual(["a transcript index", "a transcript page"])
  }, 60_000)

  test("one page read of many rows counts as one read, however many slices hold it", async () => {
    const source = withItems(initialConversationState(1), Array.from({ length: 40 }, (_, n): ConversationRow => ({
      item: { role: "tool", parts: [{ kind: "text", text: `row ${n}` }] }, cursor: `entry-${n}`,
    })))
    const { reads, slicing } = slicer()
    let pageHolds = 0
    const answer = await createConversationPager({ incarnation: "fixture-incarnation" }).readSliced("s", source, {}, {
      ...slicing,
      hold: (part, work) => { if (part === "a transcript page") pageHolds += 1; return slicing.hold(part, work) },
    }) as ReturnType<ReturnType<typeof createConversationPager>["snapshot"]>
    expect(answer.page.entries.length).toBeGreaterThan(1)
    expect(pageHolds).toBeGreaterThan(1)
    expect(reads.count).toBe(1)
  })

  test("a read paused between slices answers for the rows it was given while another read appends", async () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const source = reread(ROWS)
    const recent = pager.read("s", source) as ReturnType<typeof pager.snapshot>
    const older = pager.read("s", source, { read: "older", cursor: recent.page.before! }) as typeof recent
    const { slicing } = slicer()
    let appended = false
    const answer = await pager.readSliced("s", source, { read: "newer", cursor: older.page.after! }, {
      ...slicing,
      now: () => 0,
      pause: async () => {},
      hold: (part, work) => {
        if (!appended && part === "a transcript page") { appended = true; pager.read("s", reread(ROWS + 40)) }
        return slicing.hold(part, work)
      },
    }) as typeof recent
    expect(appended).toBe(true)
    expect(answer.page.total).toBe(ROWS)
    expect(answer.page.end).toBeLessThanOrEqual(ROWS)
    expect(answer.items.every(item => item !== undefined)).toBe(true)
  }, 60_000)

  test("a transcript re-read from its file measures none of the rows it already measured", async () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const first = pager.read("s", reread(ROWS)) as ReturnType<typeof pager.snapshot>
    measured.count = 0
    const again = await pager.readSliced("s", reread(ROWS + 1), {}, slicer().slicing) as typeof first
    expect(again.page.timeline).toEqual(first.page.timeline)
    expect(measured.count).toBe(0)
  }, 60_000)

  test("a rewritten last row restarts the index but re-measures only that row", async () => {
    const pager = createConversationPager({ incarnation: "fixture-incarnation" })
    const first = pager.read("s", reread(ROWS)) as ReturnType<typeof pager.snapshot>
    measured.count = 0
    const again = await pager.readSliced("s", reread(ROWS, true), {}, slicer().slicing) as typeof first
    expect(again.page.timeline.generation).toBeGreaterThan(first.page.timeline.generation)
    expect(again.page.entries.map(entry => entry.version).slice(0, -1)).toEqual(first.page.entries.map(entry => entry.version).slice(0, -1))
    expect(again.page.entries.at(-1)!.version).not.toBe(first.page.entries.at(-1)!.version)
    expect(measured.count).toBeLessThanOrEqual(1)
  }, 60_000)
})
