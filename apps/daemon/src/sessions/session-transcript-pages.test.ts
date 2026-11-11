import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { keptTurn } from "../state/session-files"
import { afterEach, expect, test } from "bun:test"
import { readdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { initialConversationState, withItems } from "../conversations/conversation-state"
import { createConversationPager } from "../conversations/conversation-pages"
import { createSessionHost, type ConversationCustody } from "./session-host"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { sentTurnKey } from "../../../../packages/protocol/src/conversation-pages"
import { NO_ATTACHMENTS, TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { UNWATCHED, type MainThreadWatch, type PageReader } from "../runtime/main-thread-watch"

const temporary = temporaryDirectories()

const cleanup: Array<() => Promise<void>> = []
afterEach(async () => { for (const close of cleanup.splice(0).reverse()) await close() })

const world = async (warnings: string[] = [], fileStamp?: (path: string) => Promise<string>, mainThread: MainThreadWatch = UNWATCHED) => {
  const directory = await temporary.create("tend-paged-read-")
  const runtime = createDaemonRuntime()
  cleanup.push(async () => { await runtime.dispose(); await rm(directory, { recursive: true, force: true }) })
  const log = { info: () => {}, warn: (message: string) => { warnings.push(message) }, error: () => {} }
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log })
  await writer.write(document => ({ ...document, stations: [{
    id: "c", title: "C", updatedRevision: 0, draw: null, view: null,
    conditions: [], sessions: [{
      id: "conversation", callsign: "called-conversation", identityRevision: 0, displayName: "Conversation", alive: true, machine: "local",
      terminal: "conversation", terminalSessionId: null, token: "test-token",
      launch: { executable: "test" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: { kind: "conversation", keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: join(directory, "history.jsonl"),
        summary: { status: "idle", revision: 7, epoch: 1, pendingRequests: 0 } },
    }],
  }] }))
  const rows = Array.from({ length: 260 }, (_, n) => {
    const message = { role: "user", content: `${n}: ${"x".repeat(21_000)}` }
    return { item: { role: "user" as const, parts: [{ kind: "text" as const, text: message.content }], detail: message }, cursor: `entry-${n}` }
  })
  const state = { ...withItems(initialConversationState(1), rows), revision: 7 }
  const snapshot = state
  const pager = createConversationPager({ incarnation: "test-daemon" })
  const paged: unknown[] = []
  const watchedPager: typeof pager = { ...pager, readSliced: (sessionId, pagerState, query, slicing) => { paged.push(pagerState.items); return pager.readSliced(sessionId, pagerState, query, slicing) } }
  const host = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/unused", conversationPager: watchedPager, mainThread,
    ...(fileStamp === undefined ? {} : { fileStamp }) })
  host.wireConversations({ transcript: () => state } as unknown as ConversationCustody)
  return { host, state, snapshot, rows, pager, paged, writer, runtime, directory }
}

const restedAgain = (writer: Awaited<ReturnType<typeof world>>["writer"]) =>
  writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, sessions: station.sessions.map(session => session.run?.kind !== "conversation" ? session : {
    ...session, run: { ...session.run, summary: { ...session.run.summary, revision: session.run.summary.revision + 1 } },
  } as typeof session) })) }))

test("catalogued session reads share stream cursors and keep a 5.3MB history bounded", async () => {
  const { host, snapshot, pager, rows } = await world()
  expect(Buffer.byteLength(JSON.stringify(snapshot))).toBeGreaterThan(5_300_000)
  const streamed = pager.snapshot("conversation", snapshot)
  const recent = await host.userVerbs().transcript({ id: "conversation" })
  expect(recent.page?.timeline).toEqual(streamed.page.timeline)
  expect(Buffer.byteLength(JSON.stringify(recent))).toBeLessThan(512 * 1024)
  expect(recent.items).toHaveLength(10)
  const older = await host.userVerbs().transcript({ id: "conversation", read: "older", cursor: streamed.page.before! })
  expect(older.page?.end).toBe(streamed.page.start)
  const ref = recent.page!.entries[0]!.content!
  const detail = await host.userVerbs().transcript({ id: "conversation", read: "content", contentId: ref.id })
  expect(detail.kind).toBe("content")
  expect(JSON.parse(Buffer.from(detail.data, "base64").toString())).toEqual(rows[250]!.item)
})

test("history/detail reads retain station ownership and fail after removal", async () => {
  const { host, writer } = await world()
  const recent = await host.userVerbs().transcript({ id: "conversation" })
  const input = { id: "conversation", read: "content" as const, contentId: recent.page!.entries[0]!.content!.id }
  await expect(host.verbsFor("another-station").transcript(input)).rejects.toThrow(/own sessions/)
  await writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, sessions: [] })) }))
  await expect(host.userVerbs().transcript(input)).rejects.toThrow()
})


test("the actual stream and encoded RPC share a bounded baseline and its older cursor", async () => {
  const { startDaemonServer, objectProcedure } = await import("../transport/daemon-server")
  const { createStreamObjectConsumer, decodeStreamObjectText, STREAM_OBJECT_CONTENT_TYPE, STREAM_CHAT_MAX_BYTES } = await import("../../../../packages/protocol/src/stream-objects")
  const { host, state, pager, writer, runtime, directory } = await world()
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer,
    socketPath: join(directory, "server.sock"), conversationPager: pager,
    procedures: { "sessions.transcript": objectProcedure(input => host.userVerbs().transcript(input as { id: string })) },
    conversations: { transcript: () => state, subscribe(_id, listener) {
      listener({ type: "hello", epoch: 1 }); listener({ type: "snapshot", state }); return () => {}
    } },
  })
  const path = "/v1/sessions/conversation/conversation/stream"
  const response = await server.arm.wire(new Request(`http://tend.local${path}`), path, { deviceId: "test", name: "Test" })
  const reader = response.body!.getReader()
  let baseline: any
  let wireBytes = 0
  const consumer = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, maxObjectBytes: STREAM_CHAT_MAX_BYTES,
    onObject: value => { if ((value as any).type === "snapshot") baseline = (value as any).state }, onFailure: error => { throw error } })
  try {
    while (!baseline) {
      const next = await reader.read(); expect(next.done).toBe(false)
      wireBytes += next.value!.byteLength; await consumer.receive(next.value!)
    }
    expect(baseline.items).toHaveLength(10)
    expect(wireBytes).toBeLessThan(512 * 1024)
    const result = await server.arm.wire(new Request("http://tend.local/v1/rpc/sessions.transcript", {
      method: "POST", headers: { "content-type": "application/json", accept: STREAM_OBJECT_CONTENT_TYPE },
      body: JSON.stringify({ id: "conversation", read: "older", cursor: baseline.page.before }),
    }), "/v1/rpc/sessions.transcript", { deviceId: "test", name: "Test" })
    expect(result.status).toBe(200)
    const page = await decodeStreamObjectText(await result.text(), { timers: testClock({ startsAt: 0 }).timers }) as any
    expect(page.page.timeline).toEqual(baseline.page.timeline)
    expect(page.page.end).toBe(baseline.page.start)
    expect(page.items).toHaveLength(20)
  } finally { consumer.cancel(); await reader.cancel(); await server.stop() }
})

test("a fifth resting read waits for capacity and completes from the history the first four read, without a resource refusal", async () => {
  const { host, rows } = await world()
  const release = Promise.withResolvers<void>()
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => {
    started++; await release.promise
    return rows
  } } as unknown as ConversationCustody)
  const reads = Array.from({ length: 5 }, () => host.userVerbs().transcript({ id: "conversation" }))
  await Promise.resolve()
  expect(started).toBe(4)
  release.resolve()
  const answers = await Promise.all(reads)
  expect(answers.every(answer => answer.items.length > 0)).toBe(true)
  expect(started).toBe(4)
})

test("a resting read and a live page carry each sent turn the daemon kept, and a row it kept none for reads bare", async () => {
  const { host, writer } = await world()
  const typed = "what does\n\n[tend note]\nmean?"
  const message = `${typed}\n\n[tend selection]\nshape 1`
  const turn = { words: typed, blocks: [{ name: "selection", text: "[tend selection]\nshape 1" }], board: null, files: [] }
  await writer.change(document => ({ document, keeps: [keptTurn("conversation", sentTurnKey(message), turn)] }))
  const said = (text: string) => ({ item: { role: "user" as const, parts: [{ kind: "text" as const, text }] }, cursor: text })
  const rows = [said(message), said("from before")]
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => rows } as unknown as ConversationCustody)
  expect((await host.userVerbs().transcript({ id: "conversation" })).items.map(row => row.turn ?? null)).toEqual([turn, null])

  const live = withItems(initialConversationState(1), [{ ...rows[0]!, turn }, rows[1]!])
  host.wireConversations({ transcript: () => live } as unknown as ConversationCustody)
  expect((await host.userVerbs().transcript({ id: "conversation" })).items.map(row => row.turn ?? null)).toEqual([turn, null])
})

test("a corrupt sent turn on disk is reported once with its session, key and reason, and its message reads from its text", async () => {
  const warnings: string[] = []
  const { host, writer, directory } = await world(warnings)
  const message = "what changed?\n\n[tend selection]\nshape 1"
  const key = sentTurnKey(message)
  await writer.change(document => ({ document, keeps: [keptTurn("conversation", key, { words: "what changed?", blocks: [], board: null, files: [] })] }))
  const shelf = join(directory, "sent-turns", "conversation")
  const [kept] = await readdir(shelf)
  await writeFile(join(shelf, kept!), "{ not json")
  const said = { item: { role: "user" as const, parts: [{ kind: "text" as const, text: message }] }, cursor: "said" }
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => [said] } as unknown as ConversationCustody)

  const first = await host.userVerbs().transcript({ id: "conversation" })
  const second = await host.userVerbs().transcript({ id: "conversation" })

  for (const read of [first, second]) {
    expect(read.items.map(row => ({ turn: row.turn ?? null, text: row.item.parts }))).toEqual([{ turn: null, text: [{ kind: "text", text: message }] }])
  }
  expect(warnings).toHaveLength(1)
  expect(warnings[0]).toContain('session "conversation"')
  expect(warnings[0]).toContain(`"${key}"`)
  expect(warnings[0]).toContain("JSON")
})

test("an aborted resting read rejects at once, frees its slot, and the queued read starts", async () => {
  const { host, rows } = await world()
  const release = Promise.withResolvers<void>()
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => {
    started++; await release.promise
    return rows
  } } as unknown as ConversationCustody)
  const stopped = new AbortController()
  const first = host.userVerbs().transcript({ id: "conversation" }, stopped.signal).then(() => "answered", (error: unknown) => error)
  const others = Array.from({ length: 4 }, () => host.userVerbs().transcript({ id: "conversation" }))
  await Promise.resolve()
  expect(started).toBe(4)

  stopped.abort(new Error("stopped"))
  expect(await first).toEqual(new Error("stopped"))
  await Promise.resolve()
  expect(started).toBe(5)
  release.resolve()
  expect((await Promise.all(others)).every(answer => answer.items.length > 0)).toBe(true)
})

test("a read aborted while waiting for admission leaves the queue, and the next waiter takes the freed slot once", async () => {
  const { host, rows, writer } = await world()
  const releases: Array<() => void> = []
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => {
    started++
    await new Promise<void>(resolve => releases.push(resolve))
    return rows
  } } as unknown as ConversationCustody)
  const active = Array.from({ length: 4 }, () => host.userVerbs().transcript({ id: "conversation" }))
  const stopped = new AbortController()
  const abandoned = host.userVerbs().transcript({ id: "conversation" }, stopped.signal).then(() => "answered", (error: unknown) => error)
  const waiting = host.userVerbs().transcript({ id: "conversation" })
  await Promise.resolve()
  expect(started).toBe(4)

  stopped.abort(new Error("stopped"))
  expect(await abandoned).toEqual(new Error("stopped"))
  expect(started).toBe(4)

  releases.shift()!()
  await active[0]
  for (const release of releases.splice(0)) release()
  await Promise.all([...active, waiting])
  expect(started).toBe(4)

  await restedAgain(writer)
  const fresh = Array.from({ length: 4 }, () => host.userVerbs().transcript({ id: "conversation" }))
  while (releases.length < 4) await Promise.resolve()
  expect(started).toBe(8)
  for (const release of releases.splice(0)) release()
  await Promise.all(fresh)
})

test("a read already aborted never takes a slot", async () => {
  const { host, rows } = await world()
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => { started++; return rows } } as unknown as ConversationCustody)
  const stopped = new AbortController()
  stopped.abort(new Error("stopped"))
  expect(await host.userVerbs().transcript({ id: "conversation" }, stopped.signal).then(() => "answered", (error: unknown) => error)).toEqual(new Error("stopped"))
  expect(started).toBe(0)
  expect((await host.userVerbs().transcript({ id: "conversation" })).items.length).toBeGreaterThan(0)
})

test("a resting conversation read again while nothing about it changed is neither re-read nor re-indexed", async () => {
  const { host, rows, paged } = await world()
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => { started++; return rows.map(row => ({ ...row })) } } as unknown as ConversationCustody)
  const first = await host.userVerbs().transcript({ id: "conversation" })
  const second = await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(1)
  expect(paged).toHaveLength(2)
  expect(paged[1]).toBe(paged[0])
  expect(second).toEqual(first)
})

test("a resting read is read afresh once its run, its sent turns or its transcript file change", async () => {
  let stamp = "size 10"
  const { host, rows, writer } = await world([], async () => stamp)
  let started = 0
  host.wireConversations({ transcript: () => undefined, readRestingTranscript: async () => { started++; return rows.slice(0, 3) } } as unknown as ConversationCustody)
  await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(1)
  await restedAgain(writer)
  await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(2)
  await writer.change(document => ({ document, keeps: [keptTurn("conversation", sentTurnKey("again"), { words: "again", blocks: [], board: null, files: [] })] }))
  await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(3)
  stamp = "size 11"
  await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(4)
  await host.userVerbs().transcript({ id: "conversation" })
  expect(started).toBe(4)
})

test("each page read is counted once, by the session read and who asked for it, however many rows it carries", async () => {
  const reads: Array<[string, PageReader]> = []
  const holds: string[] = []
  const mainThread: MainThreadWatch = {
    ...UNWATCHED,
    pageRead: (sessionId, by) => { reads.push([sessionId, by]) },
    slice: (operation, work) => { holds.push(operation); return work() },
  }
  const { host } = await world([], undefined, mainThread)
  const recent = await host.userVerbs().transcript({ id: "conversation" })
  await host.verbsFor("c").transcript({ id: "conversation" })
  await host.userVerbs().transcript({ id: "conversation" }, undefined, "relay")
  expect(recent.items.length).toBeGreaterThan(1)
  expect(holds.filter(part => part === "a transcript page").length).toBeGreaterThan(3)
  expect(reads).toEqual([["conversation", "app"], ["conversation", "station"], ["conversation", "relay"]])
})
