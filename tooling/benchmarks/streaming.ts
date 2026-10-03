import { realTimers } from "../../packages/protocol/src/timers"
/** Synthetic fixtures only. Run: bun run tooling/benchmarks/streaming.ts > report.json */
import { createConversationPager } from "../../apps/daemon/src/conversations/conversation-pages"
import { initialConversationState, withItems, type ConversationRow } from "../../apps/daemon/src/conversations/conversation-state"
import { createObjectEncodingRuntime } from "../../apps/daemon/src/transport/object-encoding"
import { createDaemonRuntime } from "../../apps/daemon/src/runtime/daemon-runtime"
import { createStreamObjectBudget, createStreamObjectConsumer, encodeStreamObject, platformGzip, STREAM_BOARD_MAX_BYTES, STREAM_BLOCK_BYTES } from "../../packages/protocol/src/stream-objects"

let seed = 0x12345678
const randomText = (length: number) => {
  const bytes = new Uint8Array(length)
  for (let n = 0; n < length; n++) { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; bytes[n] = 33 + ((seed >>> 0) % 90) }
  return new TextDecoder().decode(bytes)
}
const repeated = (length: number) => "Synthetic tool output and ordinary conversation text. ".repeat(Math.ceil(length / 53)).slice(0, length)
const history = (random: boolean) => {
  const text = random ? randomText : repeated
  const rows: ConversationRow[] = Array.from({ length: 800 }, (_, index) => ({
    item: { role: index % 2 ? "agent" : "user", parts: [{ kind: "text", text: text(index % 2 ? 13500 : 500) }] },
    cursor: `entry-${index}`,
  }))
  return { ...withItems(initialConversationState(1), rows), status: "idle" as const }
}
const runtime = createDaemonRuntime(), codec = createObjectEncodingRuntime({ scope: runtime.scope("services") })
const measure = async (name: string, value: unknown, compressed: boolean) => {
  const stringifyStart = performance.now(), original = JSON.stringify(value), stringifyMs = performance.now() - stringifyStart
  const rawBytes = Buffer.byteLength(original)
  let result: unknown, error: Error | undefined, records = 0, encodedBytes = 0, maxRecordBytes = 0, firstRecordMs = 0
  let peakAssemblyBytes = 0, sampledPeakRssBytes = process.memoryUsage().rss, decodeMs = 0, encodeMs = 0
  const reservations = createStreamObjectBudget()
  const sample = <T,>(release: T): T => { peakAssemblyBytes = Math.max(peakAssemblyBytes, reservations.usedBytes); return release }
  const budget = {
    get usedBytes() { return reservations.usedBytes },
    reserve(bytes: number) { return sample(reservations.reserve(bytes)) },
    async reserveOrWait(bytes: number, signal?: AbortSignal) { return sample(await reservations.reserveOrWait(bytes, signal)) },
  }
  const consumer = createStreamObjectConsumer({ timers: realTimers, maxObjectBytes: STREAM_BOARD_MAX_BYTES, budget, onObject(v) { result = v }, onFailure(e) { error = e } })
  const start = performance.now(), iterator = encodeStreamObject(value, { maxObjectBytes: STREAM_BOARD_MAX_BYTES, ...(compressed ? { gzip: codec.gzip } : {}) })
  try {
    for (;;) {
      const encodingStart = performance.now(), next = await iterator.next(); encodeMs += performance.now() - encodingStart
      if (next.done) break
      if (!records) firstRecordMs = performance.now() - start
      records++; encodedBytes += next.value.length; maxRecordBytes = Math.max(maxRecordBytes, next.value.length)
      const decodingStart = performance.now(); await consumer.receive(next.value); decodeMs += performance.now() - decodingStart
      if (error) throw error
      sampledPeakRssBytes = Math.max(sampledPeakRssBytes, process.memoryUsage().rss)
    }
    await consumer.closed()
    const firstLogicalObjectMs = performance.now() - start
    if (error) throw error
    if (JSON.stringify(result) !== original) throw Error(`Round trip changed ${name}`)
    return { name, encoding: compressed ? "adaptive-gzip" : "identity", rawBytes, encodedBytes, ratio: encodedBytes / rawBytes, records, maxRecordBytes, peakAssemblyBytes, sampledPeakRssBytes, stringifyMs, encodeMs, decodeMs, firstRecordMs, firstLogicalObjectMs }
  } finally { consumer.cancel(); await iterator.return(undefined) }
}
const results: Awaited<ReturnType<typeof measure>>[] = [], pageProjection: unknown[] = []
for (const random of [false, true]) {
  const source = history(random), name = random ? "random-history" : "compressible-history"
  const pager = createConversationPager({ incarnation: "synthetic-benchmark" })
  const start = performance.now(), page = pager.snapshot(name, source), coldProjectionMs = performance.now() - start
  const warmStart = performance.now(); pager.snapshot(name, source); const warmProjectionMs = performance.now() - warmStart
  pageProjection.push({ name, sourceBytes: Buffer.byteLength(JSON.stringify(source)), pageBytes: Buffer.byteLength(JSON.stringify(page)), selectedEntries: page.items.length, coldProjectionMs, warmProjectionMs })
  for (const compressed of [false, true]) { results.push(await measure(`${name}-whole`, source, compressed)); results.push(await measure(`${name}-recent-page`, page, compressed)) }
  pager.close()
}
for (const random of [false, true]) {
  const draw = (random ? randomText : repeated)(6 * 1024 * 1024)
  const board = { protocolVersion: 1, daemonInstanceId: "synthetic", streamId: "board", sequence: 2, type: "snapshot", snapshot: { revision: 42, stations: [{ id: "station", draw: { arbitrary: { nested: [draw] } } }] } }
  for (const compressed of [false, true]) results.push(await measure(`${random ? "random" : "compressible"}-board`, board, compressed))
}
const blockComparison = []
for (const blockBytes of [64 * 1024, 128 * 1024, 256 * 1024]) {
  for (const random of [false, true]) {
    const bytes = new TextEncoder().encode((random ? randomText : repeated)(1024 * 1024)); let compressedBytes = 0, framedBytes = 0
    const start = performance.now()
    for (let offset = 0; offset < bytes.length; offset += blockBytes) {
      const block = bytes.subarray(offset, offset + blockBytes), gzip = await platformGzip(block, { maxOutputBytes: blockBytes + 4096 })
      const use = gzip.length < block.length ? gzip : block
      compressedBytes += use.length
      framedBytes += Buffer.byteLength(JSON.stringify({ streamObjectVersion: 1, transferId: "00000000-0000-0000-0000-000000000000", type: "block", index: offset / blockBytes, rawBytes: block.length, encoding: use === gzip ? "gzip" : "identity", data: Buffer.from(use).toString("base64") }) + "\n")
    }
    blockComparison.push({ blockBytes, fixture: random ? "random-ascii" : "compressible", compressedBytes, framedBytes, elapsedMs: performance.now() - start })
  }
}
const concurrentFixture = { draw: randomText(6 * 1024 * 1024) }
let maxControlDelayMs = 0, controlSamples = 0
let lastTick = performance.now()
const ticker = setInterval(() => { const now = performance.now(); maxControlDelayMs = Math.max(maxControlDelayMs, now - lastTick); lastTick = now; controlSamples++ }, 1)
await measure("concurrent-board", concurrentFixture, true)
// Observe an overdue callback even if a regression starved timers for the
// whole transfer; zero samples must not masquerade as zero latency.
await new Promise<void>(resolve => setTimeout(resolve, 1))
clearInterval(ticker)
await runtime.dispose()
console.log(JSON.stringify({ fixtureKind: "synthetic-only", platform: `${process.platform}/${process.arch}`, runtime: `Bun ${Bun.version}`, blockBytes: STREAM_BLOCK_BYTES, limitations: ["Single local run; timings are not browser or iPad paint measurements.", "RSS sampled at record boundaries across one process; not an isolated allocation peak.", "Control delay samples event-loop scheduling during board encoding, not transport/UI end-to-end latency.", "Larger-block comparisons measure gzip/base64 overhead only; 128/256 KiB blocks violate the chosen 128 KiB outer limit on incompressible data."], pageProjection, results, blockComparison, concurrency: { controlSamples, maxControlDelayMs } }, null, 2))
