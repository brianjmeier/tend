import { testClock } from "../../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createObjectEncodingRuntime, createLatestObjectStream } from "./object-encoding"
import { createStreamObjectConsumer, platformGzip } from "../../../../packages/protocol/src/stream-objects"

test("compression admission bounds active and pending jobs, cancellation removes waiters, shutdown joins", async () => {
  const runtime = createDaemonRuntime(); const scope = runtime.scope("services")
  let running = 0, peak = 0
  const codec = createObjectEncodingRuntime({ scope, gzip: async (_bytes, { signal }) => {
    running++; peak = Math.max(peak, running)
    await new Promise<void>(resolve => { signal!.addEventListener("abort", () => resolve(), { once: true }); if (signal!.aborted) resolve() })
    running--; throw new DOMException("Aborted", "AbortError")
  } })
  const jobs = Array.from({ length: 34 }, () => codec.gzip(new Uint8Array(10), { maxOutputBytes: 100 }).catch(e => e))
  const extra = await codec.gzip(new Uint8Array(10), { maxOutputBytes: 100 }).catch(e => e)
  expect(extra.code).toBe("resource-busy"); expect(codec.pendingJobs).toBe(32)
  await new Promise<void>(resolve => setImmediate(resolve))
  await codec.close(); await Promise.all(jobs); expect(peak).toBe(2); expect(running).toBe(0); expect(codec.pendingJobs).toBe(0)
  await runtime.dispose()
})

test("a board stream queues through a full pool and finishes its whole transfer once the pool drains, where the refusal used to cut it short; the overload is spoken once", async () => {
  const runtime = createDaemonRuntime(); const releases: (() => void)[] = []; const spoken: string[] = []; let held = true
  const codec = createObjectEncodingRuntime({ scope: runtime.scope("services"), report: message => { spoken.push(message) },
    gzip: async (bytes, codecOptions) => { if (held) await new Promise<void>(r => releases.push(r)); return platformGzip(bytes, codecOptions) } })
  const filling = Array.from({ length: 34 }, () => codec.gzip(new Uint8Array(10), { maxOutputBytes: 100 }))
  const source = createLatestObjectStream({ transferId: () => "fixture-transfer", gzip: codec.patient, maxObjectBytes: 100000 })
  source.publish({ revision: 1, text: "x".repeat(70000) })
  const reader = source.stream.getReader(); await reader.read()
  const block = reader.read(); let settled = false; void block.then(() => { settled = true })
  await Bun.sleep(20)
  expect(settled).toBe(false); expect(codec.pendingJobs).toBe(33)
  expect(spoken).toEqual(["[tend] object compression is full (2 running, 32 queued)."])
  held = false; releases.forEach(r => r()); await Promise.all(filling)
  await block; expect(settled).toBe(true)
  const rest = [await reader.read(), await reader.read()]
  expect(rest.every(read => read.value !== undefined)).toBe(true)
  expect(JSON.parse(new TextDecoder().decode(rest[1]!.value))).toMatchObject({ type: "end", blocks: 2 })
  expect(spoken).toHaveLength(1)
  await reader.cancel(); await runtime.dispose()
})

test("a queued patient block leaves the moment its stream cancels", async () => {
  const runtime = createDaemonRuntime(); const releases: (() => void)[] = []; let held = true
  const codec = createObjectEncodingRuntime({ scope: runtime.scope("services"), gzip: async bytes => { if (held) await new Promise<void>(r => releases.push(r)); return bytes } })
  const filling = Array.from({ length: 34 }, () => codec.gzip(new Uint8Array(10), { maxOutputBytes: 100 }))
  const abort = new AbortController()
  const waiting = codec.patient(new Uint8Array(10), { maxOutputBytes: 100, signal: abort.signal }).catch(e => e)
  expect(codec.pendingJobs).toBe(33); abort.abort()
  expect((await waiting).name).toBe("AbortError"); expect(codec.pendingJobs).toBe(32)
  held = false; releases.forEach(r => r()); await Promise.all(filling); await runtime.dispose()
})

test("lazy board source finishes active revision and retains only newest pending object", async () => {
  const source = createLatestObjectStream({ transferId: () => "fixture-transfer", maxObjectBytes: 100000 })
  source.publish({ revision: 1, text: "x".repeat(70000) })
  const reader = source.stream.getReader(); const first = await reader.read()
  source.publish({ revision: 2 }); source.publish({ revision: 3 }); source.publish({ revision: 4 })
  expect(source.pendingObjects).toBe(1)
  const seen: unknown[] = []; const decoder = createStreamObjectConsumer({ timers: testClock({ startsAt: 0 }).timers, maxObjectBytes: 100000, onObject: v => { seen.push(v) }, onFailure: e => { throw e } })
  await decoder.receive(first.value!); while (seen.length < 2) { const chunk = await reader.read(); await decoder.receive(chunk.value!) }
  expect(seen.map(v => (v as { revision: number }).revision)).toEqual([1, 4])
  await reader.cancel(); expect(source.pendingObjects).toBe(0)
})

test("cancelling queued compression releases admission without starting that job", async () => {
  const runtime = createDaemonRuntime(); const releases: (() => void)[] = []; let started = 0
  const codec = createObjectEncodingRuntime({ scope: runtime.scope("services"), gzip: async () => { started++; await new Promise<void>(r => releases.push(r)); return new Uint8Array(1) } })
  const a = codec.gzip(new Uint8Array(1), { maxOutputBytes: 10 }), b = codec.gzip(new Uint8Array(1), { maxOutputBytes: 10 })
  const abort = new AbortController(); const c = codec.gzip(new Uint8Array(1), { maxOutputBytes: 10, signal: abort.signal }).catch(e => e)
  expect(codec.pendingJobs).toBe(1); abort.abort(); expect(codec.pendingJobs).toBe(0)
  await c; await new Promise<void>(resolve => setImmediate(resolve)); releases.forEach(r => r()); await Promise.all([a, b]); expect(started).toBe(2); await runtime.dispose()
})

test("cancel wakes a pending source pull and joins cleanup once", async () => {
  let cleaned = 0; const source = createLatestObjectStream({ transferId: () => "fixture-transfer", onCancel: async () => { cleaned++ } })
  const reader = source.stream.getReader(); const read = reader.read(); await reader.cancel(); await read; await source.cancel(); expect(cleaned).toBe(1)
})

test("sequence mapping happens only for the retained revision when it begins transferring", async () => {
  let sequence = 0
  const source = createLatestObjectStream({ transferId: () => "fixture-transfer", mapObject: value => ({ sequence: sequence++, value }) })
  source.publish(1); source.publish(2); expect(sequence).toBe(0)
  const reader = source.stream.getReader(); const first = await reader.read()
  expect(JSON.parse(new TextDecoder().decode(first.value)).value).toBe(2); expect(sequence).toBe(1)
  source.publish(3); source.publish(4); const next = await reader.read()
  expect(JSON.parse(new TextDecoder().decode(next.value))).toEqual({ sequence: 1, value: 4 }); await reader.cancel()
})

test("oversized board emits a typed producer refusal before clean stream completion", async () => {
  const source = createLatestObjectStream({ transferId: () => "fixture-transfer", maxObjectBytes: 100 }); source.publish({ draw: "x".repeat(101) })
  const reader = source.stream.getReader(); const first = await reader.read()
  expect(JSON.parse(new TextDecoder().decode(first.value))).toMatchObject({ type: "failure", code: "resource-limit" })
  expect((await reader.read()).done).toBe(true)
})

test("source cancellation aborts and joins an in-flight block before retiring its object", async () => {
  let entered!: () => void; const started = new Promise<void>(r => { entered = r }); let cleaned = 0, aborted = false
  const source = createLatestObjectStream({ transferId: () => "fixture-transfer", gzip: async (_bytes, { signal }) => { entered(); await new Promise<void>(resolve => signal!.addEventListener("abort", () => { aborted = true; resolve() }, { once: true })); throw new DOMException("Aborted", "AbortError") }, onCancel() { cleaned++ } })
  source.publish({ draw: "x".repeat(10000) }); const reader = source.stream.getReader(); await reader.read()
  const reading = reader.read(); await started; await reader.cancel(); await reading
  expect(aborted).toBe(true); expect(cleaned).toBe(1); expect(source.pendingObjects).toBe(0)
})

test("successive compression jobs yield to control and I/O callbacks", async () => {
  const runtime = createDaemonRuntime(); let controlRan = false; const observations: boolean[] = []
  const codec = createObjectEncodingRuntime({ scope: runtime.scope("services"), gzip: async bytes => { observations.push(controlRan); return bytes } })
  const jobs = Array.from({ length: 4 }, () => codec.gzip(new Uint8Array(1), { maxOutputBytes: 100 }))
  const control = new Promise<void>(resolve => setImmediate(() => { controlRan = true; resolve() }))
  try { await Promise.all(jobs); expect(observations.slice(2)).toContain(true) }
  finally { await control; await runtime.dispose() }
})
