/** Performance contracts at the page-client boundary. No codec, cache,
 * scheduler, frame-size or private state assertions belong in this suite. */
import { expect, test } from "bun:test"
import { createMobileStreamingWorld, type MobileLink } from "./test-support/mobile-streaming-world"
import type { ConversationTranscriptAnswer } from "../../packages/tend/src/index"

const local: MobileLink = { latencyMs: 0, bytesPerSecond: 100_000_000, fragmentBytes: 4096 }
const cellular: MobileLink = { latencyMs: 120, bytesPerSecond: 128 * 1024, fragmentBytes: 1024 }
const eventually = async (condition: () => boolean) => {
  while (!condition()) await Bun.sleep(5)
  expect(condition()).toBe(true)
}

test("opening a ten-times-longer conversation stays within the same mobile download budget", async () => {
  const downloads: number[] = []
  for (const turns of [200, 2000]) {
    const world = await createMobileStreamingWorld(turns, local)
    try {
      expect(world.sourceBytes()).toBeGreaterThan(2_000_000)
      const answer = await world.client.chat.transcript("chat") as ConversationTranscriptAnswer
      expect(JSON.stringify(answer.items)).toContain(`${turns * 2 - 2}:`)
      // A usable recent view, not an empty response that happens to be cheap.
      expect(answer.items.length).toBeGreaterThan(1)
      expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThan(96 * 1024)
      expect(JSON.stringify(answer)).not.toContain('"content":"0:')
      const bytes = world.traffic.reduce((sum, request) => sum + request.bytes, 0)
      expect(bytes).toBeLessThan(32 * 1024)
      downloads.push(bytes)
    } finally { await world.close() }
  }
  expect(downloads[1]!).toBeLessThan(downloads[0]! * 1.25)
})

test("a cold recent view is usable within 1.5s on a 120ms, 128KiB/s fragmented mobile link", async () => {
  const world = await createMobileStreamingWorld(2000, cellular)
  try {
    const start = performance.now()
    const answer = await world.client.chat.transcript("chat") as ConversationTranscriptAnswer
    expect(JSON.stringify(answer.items)).toContain("3998:")
    expect(performance.now() - start).toBeLessThan(1500)
    expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0)).toBeLessThan(32 * 1024)
  } finally { await world.close() }
})

test("a large board on a slow link does not block a conversation read or replace the last complete board", async () => {
  const world = await createMobileStreamingWorld(200, cellular)
  try {
    await world.client.start()
    await eventually(() => world.client.getState().status === "ready")
    const initial = world.client.getState().snapshot
    // Deterministic high-entropy authored content: compression cannot turn the
    // ongoing multi-megabyte download into a tiny special-case fixture.
    let seed = 12345
    const text = Array.from({ length: 2 * 1024 * 1024 }, () => {
      seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5
      return String.fromCharCode(33 + ((seed >>> 0) % 90))
    }).join("")
    await world.publishBoard({ text })
    await eventually(() => world.traffic.some(request => request.path === "/v1/board/stream" && request.bytes > 24 * 1024))
    const start = performance.now()
    const answer = await world.client.chat.transcript("chat") as ConversationTranscriptAnswer
    expect(answer.items.length).toBeGreaterThan(1)
    expect(performance.now() - start).toBeLessThan(1500)
    expect(world.client.getState().snapshot).toEqual(initial)
    await eventually(() => world.client.getState().snapshot?.revision !== initial?.revision)
    expect(world.client.getState().snapshot?.stations[0]?.draw).toEqual({ text })
    expect(world.client.getState().status).toBe("ready")
  } finally { await world.close() }
}, 35000)

test("repeated mobile view close/reopen cycles stop downloads and recover useful content without replaying history", async () => {
  const world = await createMobileStreamingWorld(2000, { ...cellular, latencyMs: 10 })
  try {
    for (let cycle = 0; cycle < 6; cycle++) {
      const previousRequests = world.traffic.length
      let arrived = false, retired = false, late = 0
      const stop = world.client.chat.subscribe("chat", {
        onLine: line => { if (retired) late++; if (line.kind === "snapshot") arrived = true },
        onClosed: () => {}, onProtocolFailure: detail => { throw new Error(detail) },
      })
      try {
        if (cycle % 2) await eventually(() => arrived)
        else await eventually(() => world.traffic.length > previousRequests && (world.traffic.at(-1)?.bytes ?? 0) > 0)
      } finally { retired = true; stop() }
      await Bun.sleep(20)
      const bytesAfterRetirement = world.traffic.reduce((sum, request) => sum + request.bytes, 0)
      await Bun.sleep(20)
      expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0)).toBe(bytesAfterRetirement)
      expect(late).toBe(0)
    }
    expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0)).toBeLessThan(6 * 32 * 1024)
  } finally { await world.close() }
})

test("opening part of a huge result fits a mobile interaction budget without downloading the whole result", async () => {
  const world = await createMobileStreamingWorld(20, cellular, 4 * 1024 * 1024)
  try {
    const recent = await world.client.chat.transcript("chat") as ConversationTranscriptAnswer
    const reference = recent.page?.entries.flatMap(entry => entry.content ? [entry.content] : []).at(-1)
    expect(reference?.byteLength).toBeGreaterThan(3 * 1024 * 1024)
    const before = world.traffic.reduce((sum, request) => sum + request.bytes, 0)
    const start = performance.now()
    const answer = await world.client.chat.transcript("chat", { read: "content", contentId: reference!.id }) as { data: string }
    const visibleContent = Buffer.from(answer.data, "base64")
    expect(visibleContent.toString()).toContain("Large synthetic result.")
    expect(visibleContent.byteLength).toBeLessThan(128 * 1024)
    expect(performance.now() - start).toBeLessThan(1500)
    expect(world.traffic.reduce((sum, request) => sum + request.bytes, 0) - before).toBeLessThan(128 * 1024)
  } finally { await world.close() }
})

test("retiring mobile history and content reads stops their download", async () => {
  const { createChatController } = await import("../../packages/renderer/src/chat/chat-session")
  const { realTimers } = await import("../../packages/protocol/src/timers")
  const world = await createMobileStreamingWorld(200, { ...cellular, fragmentBytes: 32 }, 4 * 1024 * 1024)
  try {
    const recent = await world.client.chat.transcript("chat") as ConversationTranscriptAnswer
    const reference = recent.page!.entries.flatMap(entry => entry.content ? [entry.content] : []).at(-1)!
    for (const kind of ["older", "content", "older", "content"] as const) {
      const controller = createChatController({ ...world.client.chat, subscribe: (_id, handlers) => {
        handlers.onLine({ kind: "snapshot", state: { ...recent, messages: recent.items } }); return () => {}
      } }, "chat", { timers: realTimers, mintId: () => crypto.randomUUID() })
      try {
        const index = world.traffic.length
        const result = (kind === "older" ? controller.loadHistory("older") : controller.readContent(reference)).catch(error => error)
        await eventually(() => (world.traffic[index]?.bytes ?? 0) > 0)
        controller.stop(); await result
        const bytes = world.traffic[index]!.bytes
        await Bun.sleep(40)
        expect(world.traffic[index]!.bytes).toBe(bytes)
      } finally { controller.stop() }
    }
  } finally { await world.close() }
})
