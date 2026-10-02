import { expect, test } from "bun:test"
import type { TendChatPort, TendChatStreamLine } from "../../../protocol/src/client"
import type { ConversationProgressEvent } from "../../../protocol/src/conversation-wire"
import { ConversationReadFailure, type ConversationPage } from "../../../protocol/src/conversation-pages"
import type { ConversationItem } from "../../../tend/src/index"
import { createChatController, type ToolCallView } from "./chat-session"
import { testClock } from "../../../protocol/src/test-clock"

const user = (text: string): ConversationItem => ({ role: "user", parts: [{ kind: "text", text }] })
const agent = (text: string): ConversationItem => ({ role: "agent", parts: [{ kind: "text", text }] })
const snapshot = (start: number, end: number, revision: number, mode: ConversationPage["mode"] = "recent", generation = 1) => ({ epoch: 1, revision, status: "idle", draft: `draft-${revision}`, items: Array.from({ length: end - start }, (_, n) => ({ item: user(`row-${start+n}`), cursor: `e${start+n}` })), page: { timeline: { sessionId: "s", incarnation: "one", epoch: 1, generation }, mode, entries: Array.from({ length: end-start }, (_, n) => ({ key: `k${start+n}`, entryId: `e${start+n}`, version: "1", order: start+n })), before: start ? `before-${start}` : null, after: null, start, end, total: end, continuedTurn: false } })
const harness = (read: TendChatPort["transcript"], schedule: (run: () => void) => void = run => run()) => {
  let emit!: (line: TendChatStreamLine) => void; let failure!: (message: string) => void; let close!: () => void; let subscribes = 0
  const port = { transcript: read, subscribe: (_id, handlers) => { emit = handlers.onLine; failure = handlers.onProtocolFailure!; close = handlers.onClosed; subscribes++; return () => {} }, draft: async () => {}, prompt: async () => {}, fork: async () => ({ cancelled: true, text: "" }), abort: async () => {}, respond: async () => {}, configure: async () => {}, programs: async () => ({ currentProgram: "", programs: [] }) } satisfies TendChatPort
  const clock = testClock()
  const controller = createChatController(port, "s", { schedule, reconnectDelayMs: 1, timers: clock.timers, mintId: () => "invocation" })
  return { controller, clock, progress: (revision: number, event: ConversationProgressEvent) => emit({ kind: "progress", revision, event }), emit: (state: unknown) => emit({ kind: "snapshot", state }), failure: (message: string) => failure(message), close: () => close(), subscribes: () => subscribes }
}
const append = (text: string) => ({ kind: "delta" as const, delta: { part: 0, op: "append" as const, text } })
test("older page resolving after live snapshot preserves controls and stable rows", async () => {
  let resolve!: (value: unknown) => void
  const w = harness(() => new Promise(r => { resolve = r })); w.emit(snapshot(20,30,1)); const row = w.controller.getModel().entries[0]
  const pending = w.controller.loadHistory("older"); w.emit(snapshot(20,31,3)); const older = snapshot(0,20,1,"older"); resolve({ ...older, held: true }); await pending
  expect(w.controller.getModel().draft).toBe("draft-3"); expect(w.controller.getModel().entries).toHaveLength(31); expect(w.controller.getModel().entries[20]).toBe(row)
  w.emit(snapshot(25,31,4)); expect(w.controller.getModel().entries).toHaveLength(31); w.controller.stop()
})
test("generation change fences a pending older page", async () => {
  let resolve!: (value: unknown) => void; const w = harness(() => new Promise(r => { resolve = r })); w.emit(snapshot(20,30,1)); const pending = w.controller.loadHistory("older")
  w.emit(snapshot(20,30,2,"recent",2)); const older = snapshot(0,20,1,"older"); resolve({ ...older, held: true }); await pending
  expect(w.controller.getModel().entries).toHaveLength(10); w.controller.stop()
})
test("protocol failure stays visible without automatic retries", async () => {
  const w = harness(async () => ({})); w.failure("resource-limit: too large"); w.close(); await w.clock.advance(5); expect(w.subscribes()).toBe(1); expect(w.controller.getModel().notices.at(-1)?.message).toContain("resource-limit"); w.controller.stop()
})

test("detail viewer pages recover exact multibyte JSON without retaining full bodies", async () => {
  const source = Buffer.from(JSON.stringify({ strange: "😀".repeat(50000) }))
  const w = harness(async (_id, query) => {
    if (query?.read !== "content") throw Error()
    const offset = query.offset ?? 0; const end = Math.min(offset + 65536, source.length)
    return { kind: "content", contentId: "ref", data: source.subarray(offset, end).toString("base64"), offset, nextOffset: end < source.length ? end : null, byteLength: source.length }
  })
  let offset: number | null = 0; let text = ""
  while (offset !== null) { const page = await w.controller.readContent({ id: "ref", byteLength: source.length }, offset); text += page.text; offset = page.nextOffset }
  expect(text).toBe(source.toString()); w.controller.stop()
})

test("a typed stale history failure asks for one bounded recent repair", async () => {
  const queries: unknown[] = []
  const w = harness(async (_id, query) => {
    queries.push(query)
    if (query?.read === "older") throw new ConversationReadFailure("stale-cursor", "refresh")
    const recent = snapshot(20,30,2,"recent",2); return { ...recent, held: true }
  })
  w.emit(snapshot(20,30,1)); await w.controller.loadHistory("older"); await Promise.resolve(); await Promise.resolve()
  expect(queries).toEqual([{ read: "older", cursor: "before-20" }, { read: "recent" }]); w.controller.stop()
})

test("many small append deltas are bounded and cannot pretend to be complete", () => {
  const w = harness(async () => ({})); w.emit({ ...snapshot(20,30,1), status: "running" })
  for (let revision = 2; revision < 100; revision++) w.progress(revision, append("x".repeat(8192)))
  expect(w.controller.getModel().interrupted).toBe(true); expect(w.controller.getModel().live).toBeNull()
  w.emit({ ...snapshot(20,30,100), status: "running" }); expect(w.controller.getModel().interrupted).toBe(true)
  w.emit(snapshot(20,31,101)); expect(w.controller.getModel().interrupted).toBe(false); w.controller.stop()
})

test("deferred compaction and tool result entries keep visible full-content targets", () => {
  const w = harness(async () => ({})); const state = snapshot(0,2,1)
  w.emit({ ...state, items: [
    { item: { role: "note", parts: [{ kind: "note", text: "Deferred summary", note: "compaction" }] }, cursor: "e0", preview: { omitted: { bytes: 9, lines: 0 } } },
    { item: { role: "tool", parts: [{ kind: "tool", callId: "c9", name: "read", state: "done", output: "Deferred output" }] }, cursor: "e1", preview: { omitted: { bytes: 9, lines: 0 } } },
  ], page: { ...state.page, entries: state.page.entries.map(entry => ({ ...entry, content: { id: entry.key, byteLength: 100000 } })) } })
  expect(w.controller.getModel().entries).toHaveLength(2); expect(Object.keys(w.controller.getModel().contentRefs!)).toEqual(["k0","k1"]); w.controller.stop()
})

test("a deferred tool result folds under its call and its remainder reads in place", async () => {
  const whole = JSON.stringify({ role: "tool", parts: [{ kind: "tool", callId: "c1", name: "bash", state: "done", output: "line 0\nline 1\nline 2" }] })
  const w = harness(async (_id, query) => {
    if (query?.read !== "content") throw Error()
    return { kind: "content", contentId: "k1", data: Buffer.from(whole).toString("base64"), offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole) }
  })
  const state = snapshot(0,2,1)
  w.emit({ ...state, items: [
    { item: { role: "agent", parts: [{ kind: "tool", callId: "c1", name: "bash", input: { command: "ls" }, state: "running" }] }, cursor: "e0" },
    { item: { role: "tool", parts: [{ kind: "tool", callId: "c1", name: "bash", state: "done", output: "line 0" }] }, cursor: "e1", preview: { omitted: { bytes: 4096, lines: 120 } } },
  ], page: { ...state.page, entries: [state.page.entries[0]!, { ...state.page.entries[1]!, content: { id: "k1", byteLength: Buffer.byteLength(whole) } }] } })
  const entries = w.controller.getModel().entries
  // One row, not two: the result reads under the call that made it.
  expect(entries).toHaveLength(1)
  const tool = entries[0]!.kind === "assistant" ? entries[0]!.tools[0]! : undefined
  expect(tool?.resultText).toBe("line 0")
  expect(tool?.done).toBe(true)
  expect(tool?.omitted).toEqual({ bytes: 4096, lines: 120 })
  expect(tool?.content?.id).toBe("k1")
  // And what the page left behind comes back as the result itself, whole.
  expect(await w.controller.completeEntry(tool!.content!)).toEqual({ complete: true })
  const wholeTool = w.controller.getModel().entries[0]!.kind === "assistant" ? (w.controller.getModel().entries[0] as { tools: ToolCallView[] }).tools[0]! : undefined
  expect(wholeTool?.resultText).toBe("line 0\nline 1\nline 2")
  expect(wholeTool?.omitted).toBeNull()
  expect(wholeTool?.content).toBeNull()
  expect(w.controller.getModel().contentRefs).toEqual({})
  w.controller.stop()
})

test("rows asking together for the same entry share one read, and the reads go one at a time", async () => {
  const whole = (n: number) => JSON.stringify(agent(`answer ${n}`))
  let inFlight = 0, most = 0
  const reads: string[] = []
  const w = harness(async (_id, query) => {
    if (query?.read !== "content") throw Error()
    inFlight += 1; most = Math.max(most, inFlight); reads.push(query.contentId)
    await new Promise(r => setTimeout(r, 2)); inFlight -= 1
    const n = Number(query.contentId.slice(1))
    return { kind: "content", contentId: query.contentId, data: Buffer.from(whole(n)).toString("base64"), offset: 0, nextOffset: null, byteLength: Buffer.byteLength(whole(n)) }
  })
  const state = snapshot(0,6,1)
  const page = { ...state.page, entries: state.page.entries.map(entry => ({ ...entry, content: { id: entry.key, byteLength: Buffer.byteLength(whole(Number(entry.key.slice(1)))) } })) }
  w.emit({ ...state, items: state.page.entries.map(entry => ({ item: agent("answer"), cursor: entry.entryId, preview: { omitted: { bytes: 9, lines: 0 } } })), page })
  const refs = w.controller.getModel().contentRefs!
  await Promise.all([...Object.values(refs), ...Object.values(refs)].map(reference => w.controller.completeEntry(reference)))
  expect(reads).toEqual(["k0", "k1", "k2", "k3", "k4", "k5"])
  expect(most).toBe(1)
  expect(w.controller.getModel().entries.map(entry => entry.kind === "assistant" ? entry.textParts[0] : "")).toEqual(["answer 0", "answer 1", "answer 2", "answer 3", "answer 4", "answer 5"])
  expect(w.controller.getModel().contentRefs).toEqual({})
  w.controller.stop()
})

test("an entry past the renderer's budget is refused whole, never returned in part", async () => {
  const huge = 9 * 1024 * 1024
  let reads = 0
  const w = harness(async (_id, query) => { if (query?.read === "content") reads++; throw Error("no segment should be asked for") })
  const answer = await w.controller.completeEntry({ id: "ref", byteLength: huge })
  expect(answer).toEqual({ complete: false })
  expect(reads).toBe(0)
  w.controller.stop()
})

test("an interrupted paint resumes at the next whole item", () => {
  const w = harness(async () => ({})); w.emit({ ...snapshot(20,30,1), status: "running" })
  for (let revision = 2; revision < 100; revision++) w.progress(revision, append("x".repeat(8192)))
  expect(w.controller.getModel().interrupted).toBe(true)
  // An item that starts whole has no hole in it: the tail paints again.
  w.progress(100, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "text", text: "" } } })
  expect(w.controller.getModel().interrupted).toBe(false)
  w.progress(101, append("after"))
  expect(w.controller.getModel().live?.textParts[0]).toBe("after")
  w.controller.stop()
})

test("an interrupted paint ends with the interrupted item: its `item` folds it whole and the wait is over", () => {
  const w = harness(async () => ({})); w.emit({ ...snapshot(20,30,1), status: "running" })
  for (let revision = 2; revision < 100; revision++) w.progress(revision, append("x".repeat(8192)))
  expect(w.controller.getModel().interrupted).toBe(true)
  const before = w.controller.getModel().entries.length
  // Paint for the interrupted item stays dark…
  w.progress(100, append("lost"))
  expect(w.controller.getModel().live).toBeNull(); expect(w.controller.getModel().interrupted).toBe(true)
  // …until the item ends whole: it folds, and nothing is waited for any more.
  w.progress(101, { kind: "item", item: agent("the whole answer") })
  expect(w.controller.getModel().interrupted).toBe(false)
  expect(w.controller.getModel().entries).toHaveLength(before + 1)
  expect(JSON.stringify(w.controller.getModel().entries.at(-1))).toContain("the whole answer")
  expect(w.controller.getModel().live).toBeNull()
  // The next item paints live from its first delta.
  w.progress(102, { kind: "delta", delta: { part: 0, op: "open", body: { kind: "text", text: "" } } })
  w.progress(103, append("next"))
  expect(w.controller.getModel().live?.textParts[0]).toBe("next")
  w.controller.stop()
})

test("history completion waits for coalesced model publication and stop releases that wait", async () => {
  const frames: Array<() => void> = []
  const older = snapshot(0,20,1,"older")
  const w = harness(async () => ({ ...older, held: true }), run => frames.push(run))
  w.emit(snapshot(20,30,1)); frames.shift()!()
  let completed = false
  const read = w.controller.loadHistory("older").then(() => { completed = true })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(completed).toBe(false)
  expect(w.controller.getModel().entries).toHaveLength(10)
  frames.shift()!(); await read
  expect(w.controller.getModel().entries).toHaveLength(30)
  w.controller.stop()

  const ending = harness(async () => ({ ...older, held: true }), run => frames.push(run))
  ending.emit(snapshot(20,30,1)); frames.shift()!()
  const pending = ending.controller.loadHistory("older")
  await new Promise(resolve => setTimeout(resolve, 0))
  ending.controller.stop(); await pending
})


test("paged outgoing confirmation keeps its row and content target when the durable cursor arrives", async () => {
  const w = harness(async () => ({}))
  w.emit(snapshot(0, 0, 1))
  await w.controller.prompt("row-0", null)
  const key = w.controller.getModel().entries[0]!.key
  const first = snapshot(0, 1, 2)
  w.emit({ ...first, items: [{ item: first.items[0]!.item }], page: { ...first.page, entries: [{ ...first.page.entries[0]!, entryId: null }] } })
  const adopted = snapshot(0, 1, 3)
  w.emit({ ...adopted, page: { ...adopted.page, entries: [{ ...adopted.page.entries[0]!, content: { id: "full", byteLength: 100000 } }] } })
  expect(w.controller.getModel().entries).toMatchObject([{ key, entryId: "e0" }])
  expect(w.controller.getModel().contentRefs?.[key]).toEqual({ id: "full", byteLength: 100000 })
  w.controller.stop()
})

test("same-epoch history rewrite preserves in-flight delivery custody", async () => {
  const w = harness(async () => ({}))
  w.emit(snapshot(0, 2, 1))
  await w.controller.prompt("pending words", null)
  const outgoing = w.controller.getModel().entries.at(-1)!
  w.emit(snapshot(0, 1, 2, "recent", 2))
  expect(w.controller.getModel().entries.at(-1)).toEqual(outgoing)
  expect(w.controller.getModel().notices.some(notice => notice.message.includes("restarted"))).toBe(false)
  w.controller.stop()
})

test("retiring a conversation cancels an in-flight real page-client body", async () => {
  const { createPageTendClient } = await import("../client/page-client")
  let signal: AbortSignal | undefined; let cancelled = false
  let accepted!: () => void; const bodyStarted = new Promise<void>(resolve => { accepted = resolve })
  const { manualTimers } = await import("../shell/manual-timers.test-support")
  const clock = manualTimers()
  const client = createPageTendClient({ timers: clock.timers, now: clock.now, leaseId: () => "lease", fetch: async (_url, init) => {
    signal = init?.signal ?? undefined
    return new Response(new ReadableStream({ pull() { accepted() }, cancel() { cancelled = true } }), { headers: { "content-type": "application/x-tend-objects" } })
  } })
  const w = harness(client.chat.transcript)
  const result = w.controller.readContent({ id: "ref", byteLength: 1 }).catch(error => error)
  await bodyStarted; await Promise.resolve(); w.controller.stop()
  expect(signal?.aborted).toBe(true)
  expect((await result).name).toBe("AbortError")
  expect(cancelled).toBe(true)
})

test("caller cancellation and timeline replacement abort owned reads", async () => {
  const signals: AbortSignal[] = []
  const w = harness((_id, _query, signal) => new Promise((_resolve, reject) => {
    signals.push(signal!); signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
  }))
  w.emit(snapshot(20,30,1))
  const abort = new AbortController()
  const content = w.controller.readContent({ id: "ref", byteLength: 1 }, 0, abort.signal).catch(error => error)
  abort.abort(); expect(signals[0]?.aborted).toBe(true); expect((await content).name).toBe("AbortError")
  const older = w.controller.loadHistory("older")
  w.emit(snapshot(20,30,2,"recent",2)); expect(signals[1]?.aborted).toBe(true)
  await older; w.controller.stop()
})
