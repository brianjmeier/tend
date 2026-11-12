import { realClock } from "../runtime/timers"
import { afterAll, expect, test } from "bun:test"
import { mkdtemp as createTemporaryDirectory, rm, rmdir, unlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createServer } from "node:net"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}
afterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

import {
  createDaemonChannelClient,
  DaemonStreamCleanupError,
  BULK_TRANSFER_BYTES,
} from "./daemon-channel-client"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { ForwardNotListening, MachineUnavailable } from "../machines/machine-failures"
import { MACHINE_GRANT_PATH, machineGrantDigest, type MachineGrantProjection } from "../machines/machine-device-grants"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"

const encodeNdjson = (lines: readonly unknown[]) =>
  new TextEncoder().encode(
    `${lines.map((line) => JSON.stringify(line)).join("\n")}\n`,
  )

const ndjson = (lines: readonly unknown[]) =>
  new Response(encodeNdjson(lines), {
    headers: { "content-type": "application/x-ndjson" },
  })

const envelope = (sequence: number, body: Record<string, unknown>) => ({
  protocolVersion: 1,
  daemonInstanceId: "daemon-1",
  streamId: "stream-1",
  sequence,
  ...body,
})

const forwardedConversation = (
  fetch: NonNullable<Parameters<typeof createDaemonChannelClient>[0]["fetch"]>,
  options: Partial<Pick<Parameters<typeof createDaemonChannelClient>[0], "transportFailure" | "requestTimeoutMs" | "idleReadTimeoutMs" | "timers" | "now">> = {},
) => {
  const runtime = createDaemonRuntime()
  const owner = runtime.scope("services")
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/owned-conversation.sock", machineId: "brian@dev.internal", fetch, ...options,
  })
  return { runtime, owner, client }
}

test("forwarded conversation cancellation joins the actual reader and releases its lock", async () => {
  const entered = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let cancellations = 0
  const body = new ReadableStream<Uint8Array>({
    async cancel() { cancellations++; entered.resolve(); await release.promise },
  })
  const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
    headers: { "content-type": "application/x-ndjson" },
  }))
  const stream = await client.openConversationStream("remote", owner)
  let finished = false
  const cancelling = stream.cancel().then(() => { finished = true })
  try {
    await entered.promise
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(finished).toBe(false)
    expect(body.locked).toBe(true)
    release.resolve()
    await cancelling
    expect(cancellations).toBe(1)
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally {
    release.resolve()
    await cancelling
    await runtime.dispose()
  }
})

test("forwarded conversation root shutdown joins an idle reader without an explicit consumer cancel", async () => {
  const release = Promise.withResolvers<void>()
  let cancellations = 0
  const body = new ReadableStream<Uint8Array>({
    async cancel() { cancellations++; await release.promise },
  })
  const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
    headers: { "content-type": "application/x-ndjson" },
  }))
  const stream = await client.openConversationStream("remote", owner)
  const reader = stream.getReader()
  const reading = reader.read()
  let finished = false
  const disposing = runtime.dispose().then(() => { finished = true })
  try {
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancellations).toBe(1)
    expect(finished).toBe(false)
    release.resolve()
    await disposing
    expect(await reading).toEqual({ value: undefined, done: true })
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally {
    release.resolve()
    await reader.cancel()
    await reading
    reader.releaseLock()
    await disposing
  }
})

for (const invalid of ["status", "content type"] as const) {
  test(`forwarded conversation invalid ${invalid} joins its response body before refusing`, async () => {
    const release = Promise.withResolvers<void>()
    let cancellations = 0
    const body = new ReadableStream<Uint8Array>({
      async cancel() { cancellations++; await release.promise },
    })
    const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
      status: invalid === "status" ? 403 : 200,
      headers: { "content-type": invalid === "content type" ? "application/json" : "application/x-ndjson" },
    }))
    let finished = false
    const opening = client.openConversationStream("remote", owner)
      .catch((error: unknown) => error).finally(() => { finished = true })
    try {
      await new Promise(resolve => setTimeout(resolve, 0))
      expect(cancellations).toBe(1)
      expect(finished).toBe(false)
      release.resolve()
      expect(await opening).toBeInstanceOf(MachineUnavailable)
      expect(body.locked).toBe(false)
      expect(owner.activeChildren).toBe(0)
    } finally {
      release.resolve()
      await opening
      if (!body.locked) await body.cancel()
      await runtime.dispose()
    }
  })
}

test("forwarded conversation EOF preserves opaque bytes and releases its reader", async () => {
  const chunks = [new Uint8Array([0, 27, 255]), new TextEncoder().encode('{"uninterpreted":"λ"}\n')]
  const body = new ReadableStream<Uint8Array>({
    start(controller) { chunks.forEach(chunk => controller.enqueue(chunk)); controller.close() },
  })
  const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
    headers: { "content-type": "application/x-ndjson" },
  }))
  try {
    const stream = await client.openConversationStream("remote", owner)
    expect([...new Uint8Array(await new Response(stream).arrayBuffer())]).toEqual(chunks.flatMap(chunk => [...chunk]))
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally { await runtime.dispose() }
})

test("forwarded conversation shutdown aborts header acquisition and joins a late response", async () => {
  const late = Promise.withResolvers<Response>()
  const release = Promise.withResolvers<void>()
  let signal: AbortSignal | undefined
  let cancellations = 0
  const body = new ReadableStream<Uint8Array>({
    async cancel() { cancellations++; await release.promise },
  })
  const response = new Response(body, { headers: { "content-type": "application/x-ndjson" } })
  const { runtime, owner, client } = forwardedConversation(async (_url, init) => {
    signal = init.signal ?? undefined
    return late.promise
  })
  let opened = false
  const opening = client.openConversationStream("remote", owner).then(
    stream => ({ stream }), error => ({ error }),
  ).finally(() => { opened = true })
  let disposed = false
  const disposing = runtime.dispose().then(() => { disposed = true })
  try {
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(signal?.aborted).toBe(true)
    expect(disposed).toBe(false)
    late.resolve(response)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(cancellations).toBe(1)
    expect(opened).toBe(false)
    expect(disposed).toBe(false)
    release.resolve()
    const outcome = await opening
    expect("error" in outcome && outcome.error).toBeInstanceOf(MachineUnavailable)
    await disposing
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally {
    late.resolve(response)
    release.resolve()
    const outcome = await opening
    if ("stream" in outcome) await outcome.stream.cancel()
    await disposing
  }
})

for (const failed of [new Error("upstream cancellation could not finish"), undefined]) {
  test(`forwarded conversation cancellation failure${failed === undefined ? " with undefined" : ""} rejects every owner and still unlocks the reader`, async () => {
    let cancellations = 0
    const body = new ReadableStream<Uint8Array>({ cancel() { cancellations++; throw failed } })
    const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
      headers: { "content-type": "application/x-ndjson" },
    }))
    const stream = await client.openConversationStream("remote", owner)
    try {
      await expect(stream.cancel()).rejects.toBe(failed)
      expect(body.locked).toBe(false)
      await expect(owner.close()).rejects.toBe(failed)
      await expect(runtime.dispose()).rejects.toThrow("Daemon cleanup did not finish cleanly")
      expect(cancellations).toBe(1)
    } finally { await Promise.allSettled([stream.cancel(), owner.close(), runtime.dispose()]) }
  })
}

test("forwarded conversation source failure retires the captured transport generation and unlocks", async () => {
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  let generation = 7
  const reports: number[] = []
  const { runtime, owner, client } = forwardedConversation(async () => new Response(body, {
    headers: { "content-type": "application/x-ndjson" },
  }), { transportFailure: { restoreForward: async () => false, snapshot: () => generation, report: value => { reports.push(value) }, failure: () => undefined } })
  const stream = await client.openConversationStream("remote", owner)
  const reader = stream.getReader()
  try {
    const reading = reader.read()
    generation = 8
    source.error(new Error("the old transport failed"))
    expect(await reading).toEqual({ value: undefined, done: true })
    expect(reports).toEqual([7])
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally {
    reader.releaseLock()
    await runtime.dispose()
  }
})

test("forwarded conversation root cancellation does not diagnose its shared read abort as transport failure", async () => {
  let signal: AbortSignal | undefined
  let source!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(controller) { source = controller } })
  const reports: number[] = []
  const { runtime, owner, client } = forwardedConversation(async (_url, init) => {
    signal = init.signal ?? undefined
    signal?.addEventListener("abort", () => source.error(new DOMException("read aborted", "AbortError")), { once: true })
    return new Response(body, { headers: { "content-type": "application/x-ndjson" } })
  }, { transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: value => { reports.push(value) }, failure: () => undefined } })
  const stream = await client.openConversationStream("remote", owner)
  const reader = stream.getReader()
  const reading = reader.read()
  try {
    await runtime.dispose()
    expect(signal?.aborted).toBe(true)
    expect(await reading).toEqual({ value: undefined, done: true })
    expect(body.locked).toBe(false)
    expect(reports).toEqual([])
  } finally {
    await reader.cancel()
    await reading
    reader.releaseLock()
    await runtime.dispose()
  }
})

test("forwarded conversation repeated cancellation leaves no reader locks or child registrations", async () => {
  const bodies: ReadableStream<Uint8Array>[] = []
  let cancellations = 0
  const { runtime, owner, client } = forwardedConversation(async () => {
    const body = new ReadableStream<Uint8Array>({ cancel() { cancellations++ } })
    bodies.push(body)
    return new Response(body, { headers: { "content-type": "application/x-ndjson" } })
  })
  try {
    for (let index = 0; index < 40; index++) {
      await (await client.openConversationStream("remote", owner)).cancel()
    }
    expect(cancellations).toBe(40)
    expect(bodies.every(body => !body.locked)).toBe(true)
    expect(owner.activeChildren).toBe(0)
  } finally { await runtime.dispose() }
})

test("forwarded conversation header acquisition retains the five-second abort budget", async () => {
  let signal: AbortSignal | undefined
  const reports: number[] = []
  const clock = testClock({ startsAt: 0 })
  const { runtime, owner, client } = forwardedConversation(async (_url, init) => {
    signal = init.signal ?? undefined
    return new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener("abort", () => reject(signal?.reason), { once: true })
    })
  }, { transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: value => { reports.push(value) }, failure: () => undefined }, timers: clock.timers })
  try {
    let settled = false
    const opening = client.openConversationStream("remote", owner).finally(() => { settled = true })
    void opening.catch(() => undefined)
    await new Promise(resolve => setImmediate(resolve))
    expect(clock.pending()).toEqual([5_000])
    await clock.advance(4_999)
    expect(settled).toBe(false)
    expect(signal?.aborted).toBe(false)
    await clock.advance(1)
    await expect(opening).rejects.toBeInstanceOf(MachineUnavailable)
    expect(signal?.aborted).toBe(true)
    expect(reports).toEqual([])
    expect(owner.activeChildren).toBe(0)
  } finally { await runtime.dispose() }
})

test("RPC and immutable views ride the one tunneled Unix socket", async () => {
  const calls: Array<{ url: string; init: RequestInit & { unix: string } }> = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/tend-ssh-501/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async (url, init) => {
      calls.push({ url: String(url), init })
      if (String(url).includes("/v1/views/")) {
        return new Response("export default 42", {
          headers: { "content-type": "text/javascript; charset=utf-8" },
        })
      }
      return Response.json({ fingerprint: "fp-1", activeFingerprint: null })
    },
  })

  await expect(
    client.rpc("host.sync", { stationId: "workers" }),
  ).resolves.toEqual({ fingerprint: "fp-1", activeFingerprint: null })
  await expect(client.view("workers", "fp-1")).resolves.toBe(
    "export default 42",
  )
  expect(calls.map(({ init }) => init.unix)).toEqual([
    "/tmp/tend-ssh-501/remote.sock",
    "/tmp/tend-ssh-501/remote.sock",
  ])
  expect(calls[0]?.init.body).toBe(JSON.stringify({ stationId: "workers" }))
})

test("a speakable remote RPC refusal crosses intact while transport and malformed faults are sanitized", async () => {
  let response: "refusal" | "transport" | "malformed" | "invalid-json" = "refusal"
  const transportFailures: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false,
      failure: () => undefined,
      snapshot: () => 7,
      report: (generation) => {
        transportFailures.push(generation)
      },
    },
    fetch: async () => {
      if (response === "transport") throw new Error("secret /remote/path")
      if (response === "invalid-json") {
        return new Response("{not json", {
          headers: { "content-type": "application/json" },
        })
      }
      if (response === "malformed") {
        return Response.json(
          {
            error: {
              message: "hostile /remote/path",
              secret: "must not cross",
            },
          },
          { status: 400 },
        )
      }
      return Response.json(
        { error: { message: "The requested station fingerprint has not been synced." } },
        { status: 400 },
      )
    },
  })

  await expect(client.rpc("host.activate", {})).rejects.toThrow(
    "The requested station fingerprint has not been synced.",
  )
  response = "transport"
  await expect(client.rpc("host.activate", {})).rejects.toThrow(
    'The machine "brian@dev.internal" is unreachable.',
  )
  response = "malformed"
  await expect(client.rpc("host.activate", {})).rejects.toThrow(
    'The machine "brian@dev.internal" is unreachable.',
  )
  response = "invalid-json"
  await expect(client.rpc("host.activate", {})).rejects.toThrow(
    'The machine "brian@dev.internal" is unreachable.',
  )
  expect(transportFailures).toEqual([7])
})

test("a slow RPC times out without dropping a concurrent conversation or the next request", async () => {
  const clock = testClock({ startsAt: 0 })
  const runtime = createDaemonRuntime()
  const owner = runtime.scope("services")
  const rpcStarted = Promise.withResolvers<void>()
  const reports: number[] = []
  let conversation!: ReadableStreamDefaultController<Uint8Array>
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    timers: clock.timers,
    transportFailure: { restoreForward: async () => false,
      failure: () => undefined,
      snapshot: () => 7,
      report: generation => {
        reports.push(generation)
        conversation.error(new Error("the shared SSH master was retired"))
      },
    },
    fetch: async (url, init) => {
      const path = String(url)
      if (path.includes("/conversation/stream")) {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { conversation = controller },
        }), { headers: { "content-type": "application/x-ndjson" } })
      }
      if (path.endsWith("/v1/rpc/host.sync")) {
        rpcStarted.resolve()
        return new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
        })
      }
      return Response.json({ healthy: true })
    },
  })
  const stream = await client.openConversationStream("remote", owner)
  const reader = stream.getReader()
  try {
    conversation.enqueue(new TextEncoder().encode("first"))
    expect((await reader.read()).value).toEqual(new TextEncoder().encode("first"))
    const slow = client.rpc("host.sync", {}).catch(error => error)
    await rpcStarted.promise
    expect(clock.pending()).toContain(5_000)
    await clock.advance(5_000)
    const failure = await slow
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect((failure as MachineUnavailable).reason).toBe("deadline")
    expect(reports).toEqual([])
    conversation.enqueue(new TextEncoder().encode("second"))
    expect((await reader.read()).value).toEqual(new TextEncoder().encode("second"))
    expect(await client.rpc("tools", {})).toEqual({ healthy: true })
  } finally {
    await reader.cancel()
    reader.releaseLock()
    await runtime.dispose()
  }
})

test("ordinary RPC and view deadlines do not retire an accepted silent channel", async () => {
  const clock = testClock({ startsAt: 0 })
  const accepted = Promise.withResolvers<void>()
  let readers = 0
  const transportFailures: number[] = []
  const client = createDaemonChannelClient({ now: clock.now, timers: clock,
    socketPath: "/tmp/silent-channel.sock", machineId: "brian@dev.internal", requestTimeoutMs: 20,
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: generation => { transportFailures.push(generation) }, failure: () => undefined },
    fetch: async url => new Response(new ReadableStream({
      pull() { if (++readers === 2) accepted.resolve() },
    }, { highWaterMark: 0 }), { headers: { "content-type": String(url).includes("/views/") ? "text/javascript" : "application/json" } }),
  })
  const outcome = (request: Promise<unknown>) => request.then(() => "resolved", error => error)
  const results = Promise.all([outcome(client.rpc("host.sync", {})), outcome(client.view("workers", "fp-1"))])
  await accepted.promise
  await clock.advance(20)
  expect(await results).toEqual([
    expect.objectContaining({ message: "brian@dev.internal didn't answer host.sync within 0.02 s; it may have been done — retry with the same requestId" }),
    expect.objectContaining({ message: 'The machine "brian@dev.internal" is unreachable.' }),
  ])
  expect(transportFailures).toEqual([])
})

test("a long forwarded call is ended by its own deadline, never by the runtime's five-minute fetch clock", async () => {
  const clock = testClock({ startsAt: 0 })
  const runtimeClocks: unknown[] = []
  const transportFailures: number[] = []
  const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
    socketPath: "/tmp/long-call.sock", machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: generation => { transportFailures.push(generation) }, failure: () => undefined },
    fetch: (_url, init) => {
      runtimeClocks.push(init.timeout)
      return new Promise((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
      })
    },
  })
  let isSettled = false
  const refresh = client.rpc("actions.prs.refresh", {}, { deadlineMs: 12 * 60_000 }).finally(() => { isSettled = true })
  void refresh.catch(() => undefined)
  await clock.advance(6 * 60_000)
  expect(isSettled).toBe(false)
  await clock.advance(6 * 60_000)
  expect(await refresh.catch((error: unknown) => error)).toBeInstanceOf(MachineUnavailable)
  expect(runtimeClocks).toEqual([false])
  expect(transportFailures).toEqual([])
})

test("a real Unix socket reset still reports transport failure", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-channel-reset-"))
  const socketPath = join(directory, "tend.sock")
  const server = createServer(socket => socket.destroy())
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(socketPath, resolve)
  })
  const reports: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath,
    machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: generation => { reports.push(generation) }, failure: () => undefined },
  })
  try {
    await expect(client.rpc("host.sync", {})).rejects.toBeInstanceOf(MachineUnavailable)
    expect(reports).toEqual([7])
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await unlink(socketPath).catch(() => undefined)
    await rmdir(directory)
  }
})

test("a forward with nothing listening says so while its master redials, and a forward that accepts and resets does not", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-channel-listening-"))
  const socketPath = join(directory, "tend.sock")
  const reports: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath,
    machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: generation => { reports.push(generation) }, failure: () => undefined },
  })
  const handlers = { onOpen: () => {}, onSnapshot: async () => {}, onClosed: () => {} }
  await expect(client.readSnapshots(handlers)).rejects.toBeInstanceOf(ForwardNotListening)
  expect(reports).toEqual([7])
  const unowned = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath, machineId: "brian@dev.internal" })
  const nobodyRedials = await unowned.readSnapshots(handlers).catch((error: unknown) => error)
  expect(nobodyRedials).toBeInstanceOf(MachineUnavailable)
  expect(nobodyRedials).not.toBeInstanceOf(ForwardNotListening)

  const server = createServer(socket => socket.destroy())
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject)
    server.listen(socketPath, resolve)
  })
  try {
    const reset = await client.readSnapshots(handlers).catch((error: unknown) => error)
    expect(reset).toBeInstanceOf(MachineUnavailable)
    expect(reset).not.toBeInstanceOf(ForwardNotListening)
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    await unlink(socketPath).catch(() => undefined)
  }
})

for (const code of ["ECONNREFUSED", "ENOENT"]) {
  test(`a missing forward (${code}) asks for the forward back and retries once, without retiring the link`, async () => {
    const clock = testClock({ startsAt: 0 })
    const reports: number[] = []
    const restores: number[] = []
    let attempts = 0
    const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
      socketPath: "/tmp/missing-forward.sock", machineId: "brian@dev.internal",
      fetch: (async () => {
        attempts += 1
        if (attempts === 1) throw Object.assign(new TypeError("Was there a typo in the url or port?"), { code })
        return Response.json({ healthy: true })
      }) as never,
      transportFailure: {
        snapshot: () => 7, failure: () => undefined,
        report: generation => { reports.push(generation) },
        restoreForward: async generation => { restores.push(generation); return true },
      },
      report: () => {},
    })
    expect(await client.rpc("stations.health", {})).toEqual({ healthy: true })
    expect(restores).toEqual([7])
    expect(reports).toEqual([])
    expect(attempts).toBe(2)
  })
}

test("a missing forward whose master is gone retires the link as before", async () => {
  const clock = testClock({ startsAt: 0 })
  const reports: number[] = []
  let attempts = 0
  const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
    socketPath: "/tmp/missing-forward.sock", machineId: "brian@dev.internal",
    fetch: (async () => {
      attempts += 1
      throw Object.assign(new TypeError("Was there a typo in the url or port?"), { code: "ECONNREFUSED" })
    }) as never,
    transportFailure: {
      snapshot: () => 7, failure: () => undefined,
      report: generation => { reports.push(generation) },
      restoreForward: async () => false,
    },
    report: () => {},
  })
  expect(await client.rpc("stations.health", {}).catch((error: unknown) => error)).toBeInstanceOf(ForwardNotListening)
  expect(reports).toEqual([7])
  expect(attempts).toBe(1)
})

test("a forward still missing after it was put back retires the link", async () => {
  const clock = testClock({ startsAt: 0 })
  const reports: number[] = []
  let attempts = 0
  const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
    socketPath: "/tmp/missing-forward.sock", machineId: "brian@dev.internal",
    fetch: (async () => {
      attempts += 1
      throw Object.assign(new TypeError("Was there a typo in the url or port?"), { code: "ENOENT" })
    }) as never,
    transportFailure: {
      snapshot: () => 7, failure: () => undefined,
      report: generation => { reports.push(generation) },
      restoreForward: async () => true,
    },
    report: () => {},
  })
  expect(await client.rpc("stations.health", {}).catch((error: unknown) => error)).toBeInstanceOf(ForwardNotListening)
  expect(reports).toEqual([7])
  expect(attempts).toBe(2)
})

test("a forward that is down because its link needs sign-in names that reason, not a dropped connection", async () => {
  const clock = testClock({ startsAt: 0 })
  let failure: "auth-required" | undefined = "auth-required"
  const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
    socketPath: "/tmp/signed-out-link.sock", machineId: "brian@dev.internal",
    fetch: (() => Promise.reject(Object.assign(new TypeError("Was there a typo in the url or port?"), { code: "FailedToOpenSocket" }))) as never,
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: () => {}, failure: () => failure },
    report: () => {},
  })
  const signedOut = await client.rpc("boards.present", {}).catch((error: unknown) => error)
  expect(signedOut).toBeInstanceOf(ForwardNotListening)
  expect(signedOut).toMatchObject({ reason: "auth-required" })
  failure = undefined
  expect(await client.rpc("boards.present", {}).catch((error: unknown) => error)).toMatchObject({ reason: "transport" })
})

test("a failing link is logged once per kind of failure until a request gets through, without a stack", async () => {
  const lines: unknown[][] = []
  let answer: () => Promise<Response> = () => Promise.reject(Object.assign(new TypeError("Was there a typo in the url or port?"), { code: "FailedToOpenSocket" }))
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/owned-link.sock", machineId: "brian@dev.internal",
    fetch: (() => answer()) as never,
    report: (...line) => { lines.push(line) },
  })
  for (const name of ["boards.present", "sessions.archived", "boards.present"]) {
    await expect(client.rpc(name, {})).rejects.toBeInstanceOf(MachineUnavailable)
  }
  answer = () => Promise.reject(new Error("The connection was closed."))
  await expect(client.rpc("sessions.agentInfo", {})).rejects.toBeInstanceOf(MachineUnavailable)
  answer = async () => Response.json({ ok: true })
  await client.rpc("sessions.agentInfo", {}).catch(() => undefined)
  answer = () => Promise.reject(new Error("The connection was closed."))
  await expect(client.rpc("boards.present", {})).rejects.toBeInstanceOf(MachineUnavailable)

  expect(lines).toEqual([
    ["[tend] machine brian@dev.internal request to /v1/rpc/boards.present failed: Was there a typo in the url or port?"],
    ["[tend] machine brian@dev.internal request to /v1/rpc/sessions.agentInfo failed: The connection was closed."],
    ["[tend] machine brian@dev.internal request to /v1/rpc/boards.present failed: The connection was closed."],
  ])
})

test("only a parked call may name a deadline past the flat unary one", async () => {
  const clock = testClock({ startsAt: 0 })
  const client = createDaemonChannelClient({ now: clock.now, timers: clock,
    socketPath: "/tmp/remote.sock", machineId: "brian@dev.internal", requestTimeoutMs: 20,
    fetch: async (_url, init) => new Promise<Response>((resolve, reject) => {
      const handle = clock.setTimeout(() => {
        init.signal?.removeEventListener("abort", aborted)
        resolve(Response.json({ kind: "timeout" }))
      }, 60)
      const aborted = () => { clock.clearTimeout(handle); reject(new DOMException("aborted", "AbortError")) }
      init.signal?.addEventListener("abort", aborted, { once: true })
    }),
  })
  const ordinary = client.rpc("sessions.await", {}).catch(error => error)
  await clock.advance(20)
  expect(await ordinary).toMatchObject({ reason: "deadline", waited: { procedure: "sessions.await", ms: 20 } })
  const parked = client.rpc("sessions.await", {}, { deadlineMs: 5_000 })
  await clock.advance(60)
  expect(await parked).toEqual({ kind: "timeout" })
  await expect(client.rpc("sessions.await", {}, { deadlineMs: -1 })).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
})

test("caller cancellation aborts an ordinary request before its internal deadline", async () => {
  const controller = new AbortController()
  let requestSignal: AbortSignal | null | undefined
  const transportFailures: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    requestTimeoutMs: 10_000,
    transportFailure: { restoreForward: async () => false,
      failure: () => undefined,
      snapshot: () => 7,
      report: (generation) => {
        transportFailures.push(generation)
      },
    },
    fetch: async (_url, init) => {
      requestSignal = init.signal
      return await new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener(
          "abort",
          () => reject(new DOMException("aborted", "AbortError")),
          { once: true },
        )
      })
    },
  })

  const pending = client.rpc("host.sync", {}, { signal: controller.signal })
  controller.abort()
  const result = await pending.catch((error: unknown) => error)

  expect(requestSignal?.aborted).toBe(true)
  expect(result).toEqual(
    expect.objectContaining({
      message: 'The machine "brian@dev.internal" is unreachable.',
    }),
  )
  expect(transportFailures).toEqual([])
})

test("RPC and view body-read failures retire the exact transport generation", async () => {
  const transportFailures: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false,
      failure: () => undefined,
      snapshot: () => 7,
      report: (generation) => {
        transportFailures.push(generation)
      },
    },
    fetch: async (url) => {
      const view = String(url).includes("/v1/views/")
      return new Response(new ReadableStream<Uint8Array>({
        pull(controller) { controller.error(new Error(`forward reset during ${view ? "view" : "RPC"} body`)) },
      }), {
        headers: { "content-type": view ? "text/javascript" : "application/json" },
      })
    },
  })

  await expect(client.rpc("host.sync", {})).rejects.toThrow(/unreachable/)
  await expect(client.view("workers", "fp-1")).rejects.toThrow(/unreachable/)
  expect(transportFailures).toEqual([7, 7])
})

test("caller cancellation during an RPC body read does not retire the transport", async () => {
  const caller = new AbortController()
  const transportFailures: number[] = []
  let bodyStarted!: () => void
  const bodyDidStart = new Promise<void>((resolve) => {
    bodyStarted = resolve
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    transportFailure: { restoreForward: async () => false,
      failure: () => undefined,
      snapshot: () => 7,
      report: (generation) => {
        transportFailures.push(generation)
      },
    },
    fetch: async (_url, init) => {
      return new Response(new ReadableStream<Uint8Array>({
        pull() { bodyStarted() },
      }), { headers: { "content-type": "application/json" } })
    },
  })

  const reading = client.rpc("host.sync", {}, { signal: caller.signal })
  await bodyDidStart
  caller.abort()

  await expect(reading).rejects.toThrow(/unreachable/)
  expect(transportFailures).toEqual([])
})

test("the strict remote stream opens once, ignores old revisions, and delivers current snapshots", async () => {
  const snapshots: number[] = []
  const opened: string[] = []
  let closed = 0
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      ndjson([
        envelope(0, {
          type: "hello",
          buildId: TEND_BUILD_ID,
          artifactGeneration: "a".repeat(64),
        }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, {
          type: "snapshot",
          snapshot: { revision: 7, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
        }),
        envelope(3, {
          type: "snapshot",
          snapshot: { revision: 7, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
        }),
        envelope(4, {
          type: "snapshot",
          snapshot: { revision: 8, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
        }),
      ]),
  })

  await client.readSnapshots({
    onOpen: ({ daemonInstanceId, streamId }) =>
      opened.push(`${daemonInstanceId}/${streamId}`),
    onSnapshot: (snapshot) => {
      snapshots.push(snapshot.revision)
    },
    onClosed: () => {
      closed += 1
    },
  })

  expect(opened).toEqual(["daemon-1/stream-1"])
  expect(snapshots).toEqual([7, 8])
  expect(closed).toBe(1)
})

test("an older remote daemon's retired Inbox feed is dropped unread, never a refused snapshot", async () => {
  const seen: unknown[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, {
          type: "snapshot",
          snapshot: { revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [], inbox: { items: [{ id: "ask", kind: "needs" }], unread: 1 } },
        }),
      ]),
  })
  await client.readSnapshots({ onOpen: () => {}, onSnapshot: (snapshot) => { seen.push(snapshot) }, onClosed: () => {} })
  expect(seen).toEqual([{ revision: 3, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] }])
})

test("a remote daemon's Tendy gardens, each session's parent and Home's Tendy ride the wire; a snapshot missing its tree refuses the stream", async () => {
  const lead = { id: "sess-lead", name: "Lead", parent: { kind: "home" }, machine: "brian@dev.internal", board: { template: { id: "garden", regions: [] }, proposals: [] }, roles: ["workers"] }
  const worker = { ...lead, id: "sess-1", name: "Worker", parent: { kind: "garden", id: "sess-lead" } }
  const read = async (snapshot: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot }),
      ]),
    })
    const outcome = await client.readSnapshots({ onOpen: () => {}, onSnapshot: (each) => { seen.push(each) }, onClosed: () => {} }).then(() => "read", (error: unknown) => error)
    return { seen, outcome }
  }
  const session = { id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "Worker", alive: true, machine: "brian@dev.internal", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null }, parentId: "sess-lead" }
  const home = { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "tendy", id: "sess-lead" } }
  const grown = await read({ revision: 1, homeGarden: home, gardens: [lead, worker], stations: [{ id: "workers", title: "Workers", childRoles: [], updatedRevision: 1, draw: null, view: null, sessions: [session], frame: null }] })
  expect(grown.seen).toMatchObject([{ homeGarden: home, gardens: [lead, worker], stations: [{ sessions: [{ id: "sess-1", parentId: "sess-lead" }] }] }])
  const treeless = await read({ revision: 1, stations: [] })
  expect(treeless.seen).toEqual([])
  expect((treeless.outcome as MachineUnavailable).reason).toBe("refused")
})

test("a station's defaults ride the wire exactly, and a stray key inside them refuses the stream", async () => {
  const station = (defaults: unknown) => ({
    id: "workers",
    title: "Workers",
    childRoles: [],
    updatedRevision: 1,
    draw: null,
    view: null,
    sessions: [],
    frame: null,
    defaults,
  })
  const stream = (defaults: unknown) => [
    envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
    envelope(1, { type: "status", status: "ready" }),
    envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station(defaults)] } }),
  ]
  const read = async (defaults: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson(stream(defaults)),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => {
        seen.push(snapshot.stations[0]?.defaults)
      },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ model: { provider: "litellm", modelId: "gpt-5.6" } })).toEqual([
    { model: { provider: "litellm", modelId: "gpt-5.6" } },
  ])
  expect(await read({})).toEqual([{}])
  await expect(read({ model: { provider: "litellm" } })).rejects.toThrow(/unreachable/)
  await expect(read({ thinking: "high" })).rejects.toThrow(/unreachable/)
})

test("a remote station's action schema fingerprint rides the wire beside its actions, and refuses as anything but a string", async () => {
  const read = async (fingerprint: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
          id: "prs", title: "PRs", childRoles: [], updatedRevision: 1, draw: null, view: null, sessions: [], frame: null,
          actions: [{ name: "refresh", title: "Refresh", takesInput: false }], actionsFingerprint: fingerprint,
        }] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => { seen.push(snapshot.stations[0]?.actionsFingerprint) },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read("schemas-b")).toEqual(["schemas-b"])
  await expect(read(7)).rejects.toThrow()
})

test("a remote station's declared agent rides the wire as a program id with its face beside it, and refuses as anything else (AG-03)", async () => {
  const station = (declared: Record<string, unknown>) => ({
    id: "chats",
    title: "Chats",
    childRoles: [],
    updatedRevision: 1,
    draw: null,
    view: null,
    sessions: [],
    frame: null,
    ...declared,
  })
  const read = async (declared: Record<string, unknown>) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station(declared)] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => {
        const station = snapshot.stations[0] ?? {}
        const { agent, agentLabel, agentIcon, launchPreview } = station
        if ("launchPreview" in station) seen.push({ launchPreview })
        else if ("agent" in station) seen.push({ agent, agentLabel, agentIcon })
        else seen.push("absent")
      },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ agent: "codex" })).toEqual([{ agent: "codex", agentLabel: undefined, agentIcon: undefined }])
  expect(await read({ agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" })).toEqual([
    { agent: "acme-agent", agentLabel: "Acme agent", agentIcon: "M12 3 L22 20 L2 20 Z" },
  ])
  const preview = { program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-policy", name: "GPT Policy" }, effort: { kind: "named", name: "high" } }
  expect(await read({ launchPreview: preview })).toEqual([{ launchPreview: preview }])
  await expect(read({ launchPreview: { ...preview, model: { kind: "named", value: "bad\nmodel", name: "Bad" } } })).rejects.toThrow()
  expect(await read({})).toEqual(["absent"])
  await expect(read({ agent: 7 })).rejects.toThrow()
  await expect(read({ agent: "" })).rejects.toThrow()
  await expect(read({ agentLabel: "Acme agent" })).rejects.toThrow()
  await expect(read({ agent: "acme-agent", agentLabel: "Acme\nagent" })).rejects.toThrow()
  await expect(read({ agent: "acme-agent", agentIcon: "<svg/>" })).rejects.toThrow()
})

test("a remote station's owner session rides the wire as a string and refuses as anything else", async () => {
  const station = (ownerSessionId: unknown) => ({
    id: "wf-review",
    title: "Review",
    childRoles: [],
    updatedRevision: 1,
    draw: null,
    view: null,
    sessions: [],
    frame: null,
    ownerSessionId,
  })
  const read = async (ownerSessionId: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station(ownerSessionId)] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => {
        seen.push(snapshot.stations[0]?.ownerSessionId)
      },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read("workers-session")).toEqual(["workers-session"])
  await expect(read(7)).rejects.toThrow(/unreachable/)
})

test("a remote station that still carries a pending version refuses the stream", async () => {
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () => ndjson([
      envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
      envelope(1, { type: "status", status: "ready" }),
      envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
        id: "workers", title: "Workers", childRoles: [], updatedRevision: 1, draw: null, view: null, pendingVersion: { fingerprint: "ready456" }, sessions: [], frame: null,
      }] } }),
    ]),
  })
  const seen: unknown[] = []
  await expect(client.readSnapshots({ onOpen: () => {}, onSnapshot: (snapshot) => { seen.push(snapshot) }, onClosed: () => {} })).rejects.toThrow(/unreachable/)
  expect(seen).toEqual([])
})

test("a remote session carries its input revision through the board stream", async () => {
  const read = async (inputRevision: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
          id: "workers", title: "Workers", childRoles: [], updatedRevision: 1, draw: null, view: null, frame: null,
          sessions: [{ id: "worker-1", callsign: "called-worker-1", identityRevision: 0, displayName: "Worker", alive: true, machine: "brian@dev.internal", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null }, inputRevision }],
        }] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: snapshot => { seen.push(snapshot.stations[0]?.sessions[0]?.inputRevision) },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read(4)).toEqual([4])
  await expect(read(-1)).rejects.toThrow(/unreachable/)
})

test("a remote station's request counts ride the wire as two counts and refuse as anything else", async () => {
  const read = async (requests: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
          id: "prs", title: "PRs", childRoles: [], updatedRevision: 1, draw: null, view: null, sessions: [], frame: null, requests,
        }] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => { seen.push(snapshot.stations[0]?.requests) },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ waiting: 3, asked: 1 })).toEqual([{ waiting: 3, asked: 1 }])
  await expect(read({ waiting: "3", asked: 1 })).rejects.toThrow(/unreachable/)
  await expect(read({ waiting: 3 })).rejects.toThrow(/unreachable/)
})

test("a conversation's boards ride the wire exactly, and a stray key inside a shape refuses the stream", async () => {
  const session = (conversation: unknown) => ({
    id: "sess-plan",
    callsign: "called-sess-plan",
    identityRevision: 0,
    displayName: "Planner",
    alive: true,
    machine: "brian@dev.internal",
    terminal: "zellij",
    mail: { revision: 0, count: 0 },
    board: { template: { id: "garden", regions: [] }, proposals: [] },
    card: { station: null, agent: null },
    conversation,
  })
  const station = (conversation: unknown) => ({
    id: "planner",
    title: "Planner",
    childRoles: [],
    updatedRevision: 1,
    draw: null,
    view: null,
    sessions: [session(conversation)],
    frame: null,
  })
  const summary = { program: "pi", status: "idle", revision: 0, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } }
  const board = {
    revision: 1,
    shapes: [
      { id: "a", kind: "rect", x: 0, y: 0, w: 100, h: 40, text: "parser", link: { session: "sess-w" } },
      { id: "p", kind: "path", points: [{ x: 0, y: 0 }, { x: 5, y: 5 }] },
    ],
  }
  const read = async (conversation: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () =>
        ndjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station(conversation)] } }),
        ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => {
        seen.push(snapshot.stations[0]?.sessions[0]?.conversation)
      },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ ...summary, boards: { plan: board } })).toEqual([
    { ...summary, boards: { plan: board } },
  ])
  expect(await read(summary)).toEqual([summary])
  const viewers = { plan: [{ kind: "phone", name: "Brian's phone", since: "2026-08-28T00:00:00.000Z" }] }
  expect(await read({ ...summary, boards: { plan: board }, boardViewers: viewers })).toEqual([
    { ...summary, boards: { plan: board }, boardViewers: viewers },
  ])
  await expect(
    read({ ...summary, boardViewers: { plan: [{ kind: "toaster", name: "x", since: "now" }] } }),
  ).rejects.toThrow(/unreachable/)
  await expect(
    read({ ...summary, boards: { plan: { ...board, shapes: [{ ...board.shapes[0], stroke: "red" }] } } }),
  ).rejects.toThrow(/unreachable/)
  await expect(read({ ...summary, boards: {} })).rejects.toThrow(/unreachable/)
})

test("a remote conversation's reboot interruption crosses the board stream and malformed notices are refused", async () => {
  const summary = { program: "pi", status: "idle", revision: 0, epoch: 4, pendingRequests: 0, asks: { waiting: 0, open: 0 } }
  const read = async (interruptedTurn: unknown, present = true) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
          id: "workers", title: "Workers", childRoles: [], updatedRevision: 1, draw: null, view: null, frame: null,
          sessions: [{ id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "Worker", alive: false, machine: "brian@dev.internal", terminal: "zellij",
            mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null },
            conversation: { ...summary, ...(present ? { interruptedTurn } : {}) } }],
        }] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => { seen.push(snapshot.stations[0]?.sessions[0]?.conversation) },
      onClosed: () => {},
    })
    return seen
  }
  const lost = { kind: "lost-host", epoch: 3, observedAt: "2026-09-28T15:45:12.633Z" }
  const shutdown = { kind: "shutdown", epoch: 3, observedAt: "2026-09-28T15:45:12.633Z" }
  expect(await read(lost)).toEqual([{ ...summary, interruptedTurn: lost }])
  expect(await read(shutdown)).toEqual([{ ...summary, interruptedTurn: shutdown }])
  expect(await read(undefined, false)).toEqual([summary])
  for (const invalid of [null, { ...lost, kind: "unknown" }, { ...lost, epoch: -1 },
    { ...lost, observedAt: "yesterday" }, { ...lost, extra: true }, { kind: "lost-host", epoch: 3 }]) {
    await expect(read(invalid)).rejects.toThrow(/unreachable/)
  }
})

test("a remote conversation waiting for an agent says so across the board stream, and a malformed wait is refused", async () => {
  const summary = { program: "pi", status: "idle", revision: 0, epoch: 4, pendingRequests: 0, asks: { waiting: 0, open: 0 } }
  const read = async (waitingForAgent: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
          id: "workers", title: "Workers", childRoles: [], updatedRevision: 1, draw: null, view: null, frame: null,
          sessions: [{ id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "Worker", alive: true, machine: "brian@dev.internal", terminal: "zellij",
            mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null },
            conversation: { ...summary, waitingForAgent } }],
        }] } }),
      ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => { seen.push(snapshot.stations[0]?.sessions[0]?.conversation) },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ until: null })).toEqual([{ ...summary, waitingForAgent: { until: null } }])
  expect(await read({ until: "2026-10-08T19:00:00.000Z" })).toEqual([{ ...summary, waitingForAgent: { until: "2026-10-08T19:00:00.000Z" } }])
  for (const invalid of [null, {}, { until: "soon" }, { until: null, extra: 1 }]) {
    await expect(read(invalid)).rejects.toThrow(/unreachable/)
  }
})

test("a hosting daemon's glance names its conversation's program by id and name, with an authored mark, and a malformed face refuses the stream", async () => {
  const summary = { program: "house-agent", status: "idle", revision: 0, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 } }
  const read = async (conversation: unknown) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () =>
        ndjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{
            id: "planner", title: "Planner", childRoles: [], updatedRevision: 1, draw: null, view: null, frame: null,
            sessions: [{ id: "sess-plan", callsign: "called-sess-plan", identityRevision: 0, displayName: "Planner", alive: true, machine: "brian@dev.internal", terminal: "zellij",
              mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null }, conversation }],
          }] } }),
        ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => { seen.push(snapshot.stations[0]?.sessions[0]?.conversation) },
      onClosed: () => {},
    })
    return seen
  }
  const face = { programLabel: "House Agent", programIcon: "M4 4h16v16H4z" }
  expect(await read({ ...summary, ...face })).toEqual([{ ...summary, ...face }])
  expect(await read(summary)).toEqual([summary])
  await expect(read({ ...summary, programLabel: "" })).rejects.toThrow(/unreachable/)
  await expect(read({ ...summary, programIcon: "javascript:alert(1)" })).rejects.toThrow(/unreachable/)
})

test("a remote snapshot carries an optional string subtitle and refuses null or another type", async () => {
  const read = async (subtitle: unknown, present = true) => {
    let seen: unknown
    const session = {
      id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "Name", ...(present ? { subtitle } : {}), alive: true,
      machine: "remote", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null },
    }
    const station = { id: "work", title: "Work", childRoles: [], updatedRevision: 1, draw: null, view: null, sessions: [session], frame: null }
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock", machineId: "remote",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station] } }),
      ]),
    })
    await client.readSnapshots({ onOpen: () => {}, onSnapshot: (snapshot) => { seen = snapshot.stations[0]?.sessions[0] }, onClosed: () => {} })
    return seen
  }
  await expect(read("Second line")).resolves.toMatchObject({ subtitle: "Second line" })
  await expect(read(undefined, false)).resolves.not.toHaveProperty("subtitle")
  await expect(read(null)).rejects.toThrow(/unreachable/)
  await expect(read(1)).rejects.toThrow(/unreachable/)
})

test("a remote session carrying refs is accepted whole; a ref it cannot read makes the machine unreachable", async () => {
  const read = async (refs: unknown, present = true) => {
    let seen: unknown
    const session = {
      id: "sess-1", callsign: "called-sess-1", identityRevision: 0, displayName: "Name", ...(present ? { refs } : {}), alive: true,
      machine: "remote", terminal: "zellij", mail: { revision: 0, count: 0 }, board: { template: { id: "garden", regions: [] }, proposals: [] }, card: { station: null, agent: null },
    }
    const station = { id: "work", title: "Work", childRoles: [], updatedRevision: 1, draw: null, view: null, sessions: [session], frame: null }
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock", machineId: "remote",
      fetch: async () => ndjson([
        envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station] } }),
      ]),
    })
    await client.readSnapshots({ onOpen: () => {}, onSnapshot: (snapshot) => { seen = snapshot.stations[0]?.sessions[0] }, onClosed: () => {} })
    return seen
  }
  const onTicket = { kind: "ticket", id: "TEN-12", url: "https://linear.app/t/TEN-12", target: { station: "backlog", desk: "TEN-12" } }
  await expect(read([onTicket, { kind: "pr", id: "41" }])).resolves.toMatchObject({ refs: [onTicket, { kind: "pr", id: "41" }] })
  await expect(read([])).resolves.toMatchObject({ refs: [] })
  await expect(read(undefined, false)).resolves.not.toHaveProperty("refs")
  await expect(read(null)).rejects.toThrow(/unreachable/)
  await expect(read([{ kind: "pr" }])).rejects.toThrow(/unreachable/)
  await expect(read([{ kind: "pr", id: "41", target: { station: "prs" } }])).rejects.toThrow(/unreachable/)
})

test("the remote hello rejects a malformed artifact generation while retaining legacy absence", async () => {
  for (const [artifactGeneration, accepted] of [
    [undefined, true],
    ["a".repeat(64), true],
    ["not-a-generation", false],
  ] as const) {
    const hello = {
      type: "hello",
      buildId: TEND_BUILD_ID,
      ...(artifactGeneration === undefined ? {} : { artifactGeneration }),
    }
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () =>
        ndjson([
          envelope(0, hello),
          envelope(1, { type: "status", status: "ready" }),
        ]),
    })
    const reading = client.readSnapshots({
      onOpen: () => {},
      onSnapshot: () => {},
      onClosed: () => {},
    })
    if (accepted) await expect(reading).resolves.toBeUndefined()
    else {
      await expect(reading).rejects.toThrow(
        'The machine "brian@dev.internal" is unreachable.',
      )
    }
  }
})

test("caller abort accepts a response body's shared read and cancel AbortError", async () => {
  const controller = new AbortController()
  const abortError = new DOMException("aborted", "AbortError")
  let opened!: () => void
  const didOpen = new Promise<void>((resolve) => {
    opened = resolve
  })
  let closed = 0
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async (_url, init) => {
      const body = new ReadableStream<Uint8Array>({
        start(stream) {
          stream.enqueue(
            encodeNdjson([
              envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
              envelope(1, { type: "status", status: "ready" }),
            ]),
          )
          init.signal?.addEventListener(
            "abort",
            () => stream.error(abortError),
            { once: true },
          )
        },
      })
      return new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      })
    },
  })

  const reading = client.readSnapshots({
    signal: controller.signal,
    onOpen: opened,
    onSnapshot: () => {},
    onClosed: () => {
      closed += 1
    },
  })
  await didOpen
  controller.abort()

  await expect(reading).resolves.toBeUndefined()
  expect(closed).toBe(1)
})

test("caller abort preserves an independent cancellation AbortError as cleanup failure", async () => {
  const controller = new AbortController()
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(
        encodeNdjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, {
            type: "snapshot",
            snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
          }),
        ]),
      )
    },
    cancel() {
      throw new DOMException("independent cancellation", "AbortError")
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      }),
  })

  await expect(
    client.readSnapshots({
      signal: controller.signal,
      onOpen: () => {},
      onSnapshot: () => {
        controller.abort()
        throw new DOMException("read aborted", "AbortError")
      },
      onClosed: () => {},
    }),
  ).rejects.toBeInstanceOf(DaemonStreamCleanupError)
})

test("a newer remote build is accepted on hello; the wire shape still decides", async () => {
  const opened: string[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      ndjson([
        envelope(0, { type: "hello", buildId: "9.9.9" }),
        envelope(1, { type: "status", status: "ready" }),
        envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] } }),
      ]),
  })
  const snapshots: number[] = []
  await client.readSnapshots({
    onOpen: ({ daemonInstanceId }) => { opened.push(daemonInstanceId) },
    onSnapshot: (snapshot) => { snapshots.push(snapshot.revision) },
    onClosed: () => {},
  })
  expect(opened).toEqual(["daemon-1"])
  expect(snapshots).toEqual([1])
})

test("sequence, build, and snapshot shape violations fail closed without hostile detail", async () => {
  for (const lines of [
    [
      envelope(0, { type: "hello", buildId: "0.0.0-alpha.1" }),
      envelope(1, { type: "status", status: "ready" }),
    ],
    [
      envelope(0, { type: "hello", buildId: "not-a-version" }),
      envelope(1, { type: "status", status: "ready" }),
    ],
    [
      envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
      envelope(3, { type: "status", status: "ready" }),
    ],
    [
      envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
      envelope(1, { type: "status", status: "ready" }),
      envelope(2, {
        type: "snapshot",
        snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [], secret: "/remote/path" },
      }),
    ],
    [
      envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
      envelope(1, { type: "status", status: "ready" }),
      envelope(2, {
        type: "snapshot",
        snapshot: {
          revision: 1,
          homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [],
          stations: [
            {
              id: "workers",
              title: "Workers",
              childRoles: [],
              updatedRevision: -1,
              draw: null,
              view: null,
              sessions: [],
              frame: null,
            },
          ],
        },
      }),
    ],
  ]) {
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () => ndjson(lines),
    })
    await expect(
      client.readSnapshots({
        onOpen: () => {},
        onSnapshot: () => {},
        onClosed: () => {},
      }),
    ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
  }
})

test("a refused remote stream cancels its response body", async () => {
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("not-json\n"))
    },
    cancel() {
      cancelled = true
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      }),
  })

  await expect(
    client.readSnapshots({
      onOpen: () => {},
      onSnapshot: () => {},
      onClosed: () => {},
    }),
  ).rejects.toMatchObject({ code: "malformed-transfer", message: "The remote daemon refused the stream object." })
  expect(cancelled).toBe(true)
  expect(body.locked).toBe(false)
})

test("a refused remote stream stays owned until response cancellation settles", async () => {
  let cancelStarted!: () => void
  const cancelling = new Promise<void>((resolve) => {
    cancelStarted = resolve
  })
  let releaseCancellation!: () => void
  const cancellationReleased = new Promise<void>((resolve) => {
    releaseCancellation = resolve
  })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode("not-json\n"))
    },
    async cancel() {
      cancelStarted()
      await cancellationReleased
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      }),
  })

  let settled = false
  const reading = client
    .readSnapshots({
      onOpen: () => {},
      onSnapshot: () => {},
      onClosed: () => {},
    })
    .finally(() => {
      settled = true
    })
  await cancelling
  await Bun.sleep(0)
  expect(settled).toBe(false)

  releaseCancellation()
  await expect(reading).rejects.toMatchObject({ code: "malformed-transfer", message: "The remote daemon refused the stream object." })
})

test("response cancellation failure cannot mask the primary stream failure", async () => {
  const primary = new MachineUnavailable({ machineId: "brian@dev.internal" })
  let cancelStarted!: () => void
  const cancelling = new Promise<void>((resolve) => {
    cancelStarted = resolve
  })
  let releaseCancellation!: () => void
  const cancellationReleased = new Promise<void>((resolve) => {
    releaseCancellation = resolve
  })
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(
        encodeNdjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, {
            type: "snapshot",
            snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
          }),
        ]),
      )
    },
    async cancel() {
      cancelStarted()
      await cancellationReleased
      throw new Error("private cancellation failure")
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      }),
  })

  const reading = client.readSnapshots({
    onOpen: () => {},
    onSnapshot: () => {
      throw primary
    },
    onClosed: () => {},
  })
  await cancelling
  releaseCancellation()

  await expect(reading).rejects.toBe(primary)
})

test("caller abort does not hide failure to cancel an accepted response body", async () => {
  const controller = new AbortController()
  let cancelCalls = 0
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(
        encodeNdjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, {
            type: "snapshot",
            snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [] },
          }),
        ]),
      )
    },
    cancel() {
      cancelCalls += 1
      throw new Error("private response cancellation failure")
    },
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () =>
      new Response(body, {
        headers: { "content-type": "application/x-ndjson" },
      }),
  })

  await expect(
    client.readSnapshots({
      signal: controller.signal,
      onOpen: () => {},
      onSnapshot: () => {
        controller.abort()
        throw new DOMException("aborted", "AbortError")
      },
      onClosed: () => {},
    }),
  ).rejects.toThrow('The machine "brian@dev.internal" is unreachable.')
  expect(cancelCalls).toBe(1)
})

test("a station's own boards ride the wire exactly, and a stray key inside them refuses the stream", async () => {
  const station = (extra: Record<string, unknown>) => ({
    id: "prs",
    title: "Pull requests",
    childRoles: [],
    updatedRevision: 1,
    draw: null,
    view: null,
    sessions: [],
    frame: null,
    ...extra,
  })
  const board = {
    revision: 3,
    shapes: [{ id: "registry", kind: "rect", x: 0, y: 0, w: 160, h: 56, text: "registry" }],
    selection: ["registry"],
    selectedBy: { station: "prs" },
  }
  const read = async (extra: Record<string, unknown>) => {
    const seen: unknown[] = []
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
      socketPath: "/tmp/remote.sock",
      machineId: "brian@dev.internal",
      fetch: async () =>
        ndjson([
          envelope(0, { type: "hello", buildId: TEND_BUILD_ID, daemonInstanceId: "daemon-1", streamId: "stream-1" }),
          envelope(1, { type: "status", status: "ready" }),
          envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station(extra)] } }),
        ]),
    })
    await client.readSnapshots({
      onOpen: () => {},
      onSnapshot: (snapshot) => {
        seen.push(snapshot.stations[0]?.boards)
      },
      onClosed: () => {},
    })
    return seen
  }
  expect(await read({ boards: { "pr:3075": board } })).toEqual([{ "pr:3075": board }])
  expect(await read({})).toEqual([undefined])
  await expect(read({ boards: { "pr:3075": { ...board, extra: 1 } } })).rejects.toThrow(/unreachable/)
})

test("publication reads bound streamed source bytes and keep the owner secret out of SDK requests", async () => {
  const credential = "b".repeat(64)
  let canceled = false, calls = 0
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/publication.sock", machineId: "brian@devbox", fetch: async (_url, init) => {
    calls++
    expect(new Headers(init.headers).get("authorization")).toBe(`Tend-Publication ${credential}`)
    return new Response(new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode('"' + "x".repeat(100))); }, cancel() { canceled = true } }), { headers: { "content-type": "application/json" } })
  }, requestTimeoutMs: 100 })
  await expect(client.rpc("source-publications.read", { key: "a".repeat(64) }, { publicationCredential: credential, maximumResponseBytes: 32 })).rejects.toThrow()
  expect(canceled).toBe(true)
  await expect(client.rpc("stations.load", {}, { publicationCredential: credential, maximumResponseBytes: 32 })).rejects.toThrow()
  expect(calls).toBe(1)
})

test("publication owner registration uses its dedicated managed route without an authorization header", async () => {
  const input = { version: 1 as const, ownerId: "owner", machineId: "remote", credential: "d".repeat(64) }
  let calls = 0
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/publication-registration.sock", machineId: "remote", fetch: async (url, init) => {
    calls++
    expect(new URL(url instanceof Request ? url.url : url).pathname).toBe("/v1/source-publications/register-owner")
    expect(init.method).toBe("POST")
    expect(new Headers(init.headers).has("authorization")).toBe(false)
    expect(JSON.parse(String(init.body))).toEqual(input)
    return Response.json({ version: 1, ownerId: input.ownerId, machineId: input.machineId })
  } })
  expect(await client.registerPublicationOwner?.(input)).toEqual({ version: 1, ownerId: "owner", machineId: "remote" })
  expect(calls).toBe(1)
})


for (const method of ["rpc", "view", "snapshots"] as const) {
  test(`${method} disposes a response refused at its headers`, async () => {
    let cancelled = false
    const body = new ReadableStream<Uint8Array>({ cancel() { cancelled = true } })
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/header-refusal.sock", machineId: "remote", fetch: async () => new Response(body, { status: 503, headers: { "content-type": "text/plain" } }) })
    const result = method === "rpc" ? client.rpc("tools", {}) : method === "view" ? client.view("ctx", "fingerprint") : client.readSnapshots({ onOpen() {}, onSnapshot() {}, onClosed() {} })
    await expect(result).rejects.toThrow()
    const ownedCancellation = cancelled
    if (!body.locked) await body.cancel()
    expect(ownedCancellation).toBe(true)
    expect(body.locked).toBe(false)
  })
}

test("a unary deadline cancels and unlocks an accepted body that ignores the fetch signal", async () => {
  const clock = testClock({ startsAt: 0 })
  const accepted = Promise.withResolvers<void>()
  let cancelled = false
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"held":')) },
    pull() { accepted.resolve() },
    cancel() { cancelled = true },
  }, { highWaterMark: 0 })
  const holding = createDaemonChannelClient({ now: clock.now, timers: clock, socketPath: "/tmp/held-unary.sock", machineId: "remote", requestTimeoutMs: 5, fetch: async () => new Response(body, { headers: { "content-type": "application/json" } }) })
  const reading = holding.rpc("tools", {}).catch(error => error)
  await accepted.promise
  await clock.advance(5)
  expect(await reading).toBeInstanceOf(Error)
  expect(cancelled).toBe(true)
  expect(body.locked).toBe(false)
})

test("remote board decodes a compressed opaque revision beyond the old 4 MiB line bound", async () => {
  const { encodeStreamObject, platformGzip, STREAM_BOARD_MAX_BYTES } = await import("../../../../packages/protocol/src/stream-objects")
  const snapshot = { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "opaque", title: "Opaque", childRoles: [], updatedRevision: 1, draw: { arbitrary: ["🦋".repeat(1_400_000)] }, view: null, sessions: [], frame: null }] }
  const values = [envelope(0, { type: "hello", buildId: TEND_BUILD_ID }), envelope(1, { type: "status", status: "ready" }), envelope(2, { type: "snapshot", snapshot })]
  async function* encoded() { for (const value of values) yield* encodeStreamObject(value, { transferId: () => "fixture-transfer", gzip: platformGzip, maxObjectBytes: STREAM_BOARD_MAX_BYTES }) }
  const iterator = encoded(); const source = new ReadableStream<Uint8Array>({ async pull(c) { const next = await iterator.next(); if (next.done) c.close(); else c.enqueue(next.value) } })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/large-board.sock", machineId: "remote", fetch: async () => new Response(source, { headers: { "content-type": "application/x-ndjson" } }) })
  const seen: unknown[] = []; await client.readSnapshots({ onOpen() {}, async onSnapshot(v) { await Promise.resolve(); seen.push(v) }, onClosed() {} })
  expect(seen).toEqual([snapshot]); expect(source.locked).toBe(false)
})

test("remote transcript negotiates and decodes one bounded compressed page", async () => {
  const { encodeStreamObject, platformGzip, STREAM_OBJECT_CONTENT_TYPE } = await import("../../../../packages/protocol/src/stream-objects")
  const value = { items: ["x".repeat(200000)] }; const chunks: Uint8Array[] = []
  for await (const chunk of encodeStreamObject(value, { transferId: () => "fixture-transfer", gzip: platformGzip })) chunks.push(chunk)
  const accepts: (string | null)[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/page.sock", machineId: "remote", fetch: async (_url, init) => { accepts.push(new Headers(init.headers).get("accept")); return new Response(Buffer.concat(chunks), { headers: { "content-type": STREAM_OBJECT_CONTENT_TYPE } }) } })
  expect(await client.rpc("sessions.transcript", { id: "s", read: "recent" })).toEqual(value); expect(accepts).toEqual([`application/json, ${STREAM_OBJECT_CONTENT_TYPE}`])
})

test("remote transcript preserves recognized cursor failures but refuses unknown error codes", async () => {
  const { ConversationReadFailure } = await import("../../../../packages/protocol/src/conversation-pages")
  const make = (code: string) => createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/page.sock", machineId: "remote", fetch: async () => Response.json({ error: { code, message: "Refresh the current history." } }, { status: 400 }) })
  const failure = await make("stale-cursor").rpc("sessions.transcript", { id: "s" }).catch(e => e)
  expect(failure).toBeInstanceOf(ConversationReadFailure); if (!(failure instanceof ConversationReadFailure)) throw failure; expect(failure.code).toBe("stale-cursor")
  await expect(make("anything").rpc("sessions.transcript", { id: "s" })).rejects.toThrow(/unreachable/)
})

test("a host's not-held refusal arrives as the coded TransferNotHeld", async () => {
  const { TransferNotHeld } = await import("../../../../packages/protocol/src/station-refusals")
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/sync.sock", machineId: "remote", fetch: async () => Response.json({ error: { code: "transfer-not-held", message: "The hosted station transfer is not held." } }, { status: 400 }) })
  expect(await client.rpc("host.sync", { stationId: "workers" }).catch(e => e)).toBeInstanceOf(TransferNotHeld)
})

test("a remote's moved-identity refusal arrives whole, with the identity that stands", async () => {
  const { isIdentityRevisionMoved } = await import("../../../../packages/tend/src/identity-revision")
  const current = { identityRevision: 3, displayName: "Theirs", subtitle: null, refs: [] }
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/rename.sock", machineId: "remote", fetch: async () => Response.json({ error: { code: "identity-revision-moved", message: "moved", moved: { sessionId: "s1", expected: 2, current } } }, { status: 400 }) })
  const refusal = await client.rpc("sessions.rename", { id: "s1", displayName: "Mine", expectedIdentityRevision: 2 }).catch(e => e)
  expect(isIdentityRevisionMoved(refusal) ? refusal.current : refusal).toEqual(current)
})

test("remote transcript refuses oversized encoded bodies and cancels the source", async () => {
  const { STREAM_OBJECT_CONTENT_TYPE } = await import("../../../../packages/protocol/src/stream-objects")
  let cancelled = false
  const source = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(1024 * 1024 + 1)) }, cancel() { cancelled = true } })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/page.sock", machineId: "remote", fetch: async () => new Response(source, { headers: { "content-type": STREAM_OBJECT_CONTENT_TYPE } }) })
  await expect(client.rpc("sessions.transcript", { id: "s" }, { maximumResponseBytes: 2 * 1024 * 1024 })).rejects.toThrow(/unreachable/)
  expect(cancelled).toBe(true); expect(source.locked).toBe(false)
})

test("remote producer size refusal keeps its deterministic code without exposing remote detail", async () => {
  const { encodeStreamObjectFailure, StreamObjectError } = await import("../../../../packages/protocol/src/stream-objects")
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/board.sock", machineId: "remote", fetch: async () => new Response(Buffer.from(encodeStreamObjectFailure(new StreamObjectError("resource-limit", "secret /remote/path"))), { headers: { "content-type": "application/x-ndjson" } }) })
  const failure = await client.readSnapshots({ onOpen() {}, onSnapshot() {}, onClosed() {} }).catch(e => e)
  expect(failure).toBeInstanceOf(StreamObjectError)
  if (!(failure instanceof StreamObjectError)) throw failure
  expect(failure.code).toBe("resource-limit"); expect(failure.message).not.toContain("/remote/path")
})

test("resource-busy on the remote board stream closes with backpressure and logs once; EOF remains transport", async () => {
  const { encodeStreamObjectFailure, StreamObjectError } = await import("../../../../packages/protocol/src/stream-objects")
  const reports: string[] = []
  const closes: Array<string | undefined> = []
  let busy = true
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/board.sock", machineId: "remote",
    report: line => { reports.push(line) },
    fetch: async () => busy
      ? new Response(Buffer.from(encodeStreamObjectFailure(new StreamObjectError("resource-busy", "private peer detail"))), { headers: { "content-type": "application/x-ndjson" } })
      : ndjson([]),
  })
  const read = () => client.readSnapshots({ onOpen() {}, onSnapshot() {}, onClosed: reason => { closes.push(reason) } })
  await read()
  await read()
  expect(closes).toEqual(["backpressure", "backpressure"])
  expect(reports.filter(line => line.includes("resource-busy"))).toHaveLength(1)
  expect(reports.join(" ")).not.toContain("private peer detail")
  busy = false
  await read()
  expect(closes.at(-1)).toBeUndefined()
})

test("local decode-budget contention on a remote board stream also reports backpressure", async () => {
  const { createStreamObjectBudget, encodeStreamObject } = await import("../../../../packages/protocol/src/stream-objects")
  const budget = createStreamObjectBudget(5000)
  const release = budget.reserve(1000)
  const pieces: Uint8Array[] = [encodeNdjson([
    envelope(0, { type: "hello", buildId: TEND_BUILD_ID }),
    envelope(1, { type: "status", status: "ready" }),
  ])]
  const station = { id: "work", title: "Work", childRoles: [], updatedRevision: 1, draw: { text: "x".repeat(4400) }, view: null, sessions: [], frame: null }
  for await (const piece of encodeStreamObject(envelope(2, { type: "snapshot", snapshot: { revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [station] } }), { transferId: () => "fixture-transfer" })) pieces.push(piece)
  const closes: Array<string | undefined> = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/busy-local.sock", machineId: "remote",
    streamObjectBudget: budget,
    fetch: async () => new Response(Buffer.concat(pieces.map(piece => Buffer.from(piece))), { headers: { "content-type": "application/x-ndjson" } }),
    report: () => {},
  })
  try {
    await client.readSnapshots({ onOpen() {}, onSnapshot() { throw new Error("a busy object must not publish") }, onClosed: reason => { closes.push(reason) } })
    expect(closes).toEqual(["backpressure"])
  } finally { release() }
  const seen: number[] = []
  await client.readSnapshots({ onOpen() {}, onSnapshot: snapshot => { seen.push(snapshot.revision) }, onClosed: reason => { closes.push(reason) } })
  expect(seen).toEqual([1])
  expect(closes).toEqual(["backpressure", undefined])
  expect(budget.usedBytes).toBe(0)
})

test("remote EOF during a board transfer closes transiently and never publishes a partial revision", async () => {
  const { encodeStreamObject } = await import("../../../../packages/protocol/src/stream-objects")
  const iterator = encodeStreamObject({ draw: "x".repeat(10000) }, { transferId: () => "fixture-transfer" }); const begin = await iterator.next(); await iterator.return(undefined)
  let closed = 0; const seen: unknown[] = []
  const body = Buffer.concat([encodeNdjson([envelope(0, { type: "hello", buildId: TEND_BUILD_ID }), envelope(1, { type: "status", status: "ready" })]), Buffer.from(begin.value!)])
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/board.sock", machineId: "remote", fetch: async () => new Response(body, { headers: { "content-type": "application/x-ndjson" } }) })
  await client.readSnapshots({ onOpen() {}, onSnapshot: v => { seen.push(v) }, onClosed() { closed++ } })
  expect(closed).toBe(1); expect(seen).toEqual([])
})


test("the board stream's header fetch is bounded without retiring the transport on its own deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const reports: number[] = []
  let signal: AbortSignal | undefined
  const client = createDaemonChannelClient({ now: clock.now, timers: clock,
    socketPath: "/tmp/remote.sock", machineId: "brian@dev.internal", requestTimeoutMs: 20,
    transportFailure: { restoreForward: async () => false, snapshot: () => 3, report: value => { reports.push(value) }, failure: () => undefined },
    fetch: async (_url, init) => new Promise<Response>((_resolve, reject) => {
      signal = init.signal ?? undefined
      signal?.addEventListener("abort", () => reject(signal?.reason), { once: true })
    }),
  })
  let closed = 0
  const reading = client.readSnapshots({ onOpen() {}, onSnapshot() {}, onClosed() { closed++ } }).catch(error => error)
  await clock.whenPending(pending => pending.includes(20))
  await clock.advance(20)
  const failure = await reading
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect(failure).toMatchObject({ reason: "deadline" })
  expect(signal?.aborted).toBe(true)
  expect(reports).toEqual([])
  expect(closed).toBe(1)
})

test("the forwarded conversation stream's silence is bounded: the idle bound ends it and retires the transport", async () => {
  const clock = testClock({ startsAt: 0 })
  const body = new ReadableStream<Uint8Array>({ start() {} })
  const reports: number[] = []
  const { runtime, owner, client } = forwardedConversation(async () => new Response(body, { headers: { "content-type": "application/x-ndjson" } }), {
    timers: clock, now: clock.now,
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, report: value => { reports.push(value) }, failure: () => undefined }, idleReadTimeoutMs: 20,
  })
  const stream = await client.openConversationStream("remote", owner)
  const reader = stream.getReader()
  try {
    const reading = reader.read()
    await clock.whenPending(pending => pending.includes(20))
    await clock.advance(20)
    expect(await reading).toEqual({ value: undefined, done: true })
    expect(reports).toEqual([7])
    expect(body.locked).toBe(false)
    expect(owner.activeChildren).toBe(0)
  } finally { reader.releaseLock(); await runtime.dispose() }
})

test("a protocol refusal says refused and is logged once per streak; a hello of another build says skew", async () => {
  const seen: string[] = []
  let answer: () => Response = () => ndjson([envelope(0, { type: "hello", buildId: TEND_BUILD_ID }), envelope(1, { type: "status", status: "ready" }), { nonsense: true }])
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/remote.sock",
    machineId: "brian@dev.internal",
    fetch: async () => answer(),
    report: (message) => { seen.push(message) },
  })
  const read = () => client.readSnapshots({ onOpen: () => {}, onSnapshot: () => {}, onClosed: () => {} }).catch((error: unknown) => error)
  const refused = await read()
  expect(refused).toBeInstanceOf(MachineUnavailable)
  expect((refused as MachineUnavailable).reason).toBe("refused")
  expect((refused as MachineUnavailable).cause).toBeInstanceOf(Error)
  await read()
  expect(seen.filter((line) => line.includes("refused"))).toHaveLength(1)

  answer = () => ndjson([envelope(0, { type: "hello", buildId: "0.0.0-other" }), envelope(1, { type: "status", status: "ready" })])
  const skewed = await read()
  expect(skewed).toBeInstanceOf(MachineUnavailable)
  expect((skewed as MachineUnavailable).reason).toBe("skew")
  expect(seen.filter((line) => line.includes("another build"))).toHaveLength(1)
  await read()
  expect(seen.filter((line) => line.includes("another build"))).toHaveLength(1)
})

test("a machine failure carries its reason and cause behind the unchanged speakable sentence", () => {
  const cause = new Error("the artifact descriptor is unreadable")
  const failure = new MachineUnavailable({ machineId: "brian@dev.internal", reason: "local", cause })
  expect(failure.message).toBe('The machine "brian@dev.internal" is unreachable.')
  expect(failure.reason).toBe("local")
  expect(failure.cause).toBe(cause)
  expect(new MachineUnavailable({ machineId: "brian@dev.internal" }).cause).toBeUndefined()
})

const machineSealRequest = { version: 1 as const, machineId: "brian@dev.internal", installationId: "a".repeat(26), machineRouteId: "b".repeat(26) }
const machineSealReply = { ...machineSealRequest, fingerprint: "c".repeat(32), daemonInstanceId: "remote-instance" }
test("machine seal read uses the dedicated private route and carries no bearer", async () => {
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/private-machine.sock", machineId: machineSealRequest.machineId, fetch: async (url, init) => {
    expect(String(url)).toBe("http://tend.local/v1/machines/seal-binding")
    expect(init.unix).toBe("/tmp/private-machine.sock")
    expect(new Headers(init.headers).has("authorization")).toBe(false)
    expect(JSON.parse(String(init.body))).toEqual(machineSealRequest)
    return Response.json(machineSealReply)
  } })
  expect(await client.readMachineSealBinding!(machineSealRequest)).toEqual(machineSealReply)
})
test("machine seal read refuses mismatched, malformed, oversized, or non-JSON replies", async () => {
  const replies = [
    { ...machineSealReply, machineId: "wrong@host.internal" }, { ...machineSealReply, installationId: "d".repeat(26) },
    { ...machineSealReply, machineRouteId: "d".repeat(26) }, { ...machineSealReply, daemonInstanceId: "" },
    { ...machineSealReply, fingerprint: "bad" }, { ...machineSealReply, secret: "extra" },
  ]
  for (const reply of [...replies, " ".repeat(2049), "<html>"]) {
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: "/tmp/private-machine.sock", machineId: machineSealRequest.machineId, fetch: async () =>
      typeof reply === "string" ? new Response(reply, { headers: { "content-type": reply === "<html>" ? "text/html" : "application/json" } }) : Response.json(reply) })
    await expect(client.readMachineSealBinding!(machineSealRequest)).rejects.toBeInstanceOf(MachineUnavailable)
  }
})
test("machine seal read deadline drains the response body without retiring the transport", async () => {
  const clock = testClock({ startsAt: 0 })
  const accepted = Promise.withResolvers<void>()
  let cancelled = 0
  const reported: number[] = []
  const client = createDaemonChannelClient({ now: clock.now, timers: clock, socketPath: "/tmp/private-machine.sock", machineId: machineSealRequest.machineId, requestTimeoutMs: 5,
    transportFailure: { restoreForward: async () => false, snapshot: () => 17, report: generation => { reported.push(generation) }, failure: () => undefined },
    fetch: async () => new Response(new ReadableStream({ pull() { accepted.resolve() }, cancel() { cancelled++ } }, { highWaterMark: 0 }), { headers: { "content-type": "application/json" } }),
  })
  const reading = client.readMachineSealBinding!(machineSealRequest).catch(error => error)
  await accepted.promise
  await clock.advance(5)
  expect(await reading).toBeInstanceOf(MachineUnavailable)
  expect(cancelled).toBe(1)
  expect(reported).toEqual([])
})
const deadlineFixture = () => {
  const clock = testClock({ startsAt: 0 })
  const reports: number[] = []
  const logged: string[] = []
  const paths: string[] = []
  const pings: number[] = []
  const healthyPaths = new Set<string>()
  const partialPaths = new Set<string>()
  const feeds: ReadableStreamDefaultController<Uint8Array>[] = []
  let generation = 7
  let ping: "silent" | "answered" | "failed" = "silent"
  const hang = (signal: AbortSignal | undefined) => new Promise<Response>((_resolve, reject) => {
    if (signal?.aborted) reject(signal.reason)
    else signal?.addEventListener("abort", () => reject(signal.reason), { once: true })
  })
  const client = createDaemonChannelClient({
    socketPath: "/tmp/deadline-recovery.sock", machineId: "brian@dev.internal",
    requestTimeoutMs: 20, timers: clock.timers, now: clock.now,
    report: line => { logged.push(line) },
    transportFailure: { restoreForward: async () => false,
      snapshot: () => generation,
      failure: () => undefined,
      report: value => { reports.push(value) },
    },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      paths.push(path)
      const signal = init.signal ?? undefined
      if (path === "/v1/health") {
        pings.push(clock.now())
        if (ping === "answered") return Response.json({ status: "ready" })
        if (ping === "failed") throw new Error("The connection was closed.")
        return hang(signal)
      }
      if (path === "/v1/rpc/stream.feed") {
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { feeds.push(controller) } }), { headers: { "content-type": "application/json" } })
      }
      if (healthyPaths.has(path)) return Response.json({ ok: true })
      if (partialPaths.has(path)) return new Response(new ReadableStream(), { headers: { "content-type": path === "/v1/board/stream" ? "application/x-ndjson" : "application/json" } })
      return hang(signal)
    },
  })
  const start = (name: string, signal?: AbortSignal) => client.rpc(name, {}, { signal }).catch(error => error)
  const fail = async (names: string[]) => {
    const pending = names.map(name => start(name))
    await clock.advance(80)
    const failures = await Promise.all(pending)
    for (const failure of failures) {
      expect(failure).toBeInstanceOf(MachineUnavailable)
      expect((failure as MachineUnavailable).reason).toBe("deadline")
    }
    return failures
  }
  const feed = async () => {
    const reading = client.rpc("stream.feed", {}, { deadlineMs: 10_000_000 }).catch(error => error)
    await new Promise(resolve => setImmediate(resolve))
    const controller = feeds.at(-1)!
    return {
      push: async () => {
        controller.enqueue(new TextEncoder().encode(" "))
        await new Promise(resolve => setImmediate(resolve))
      },
      end: async () => { controller.close(); await reading },
    }
  }
  return { clock, client, reports, logged, paths, pings, healthyPaths, partialPaths, start, fail, feed,
    ping: (value: typeof ping) => { ping = value }, generation: (value: number) => { generation = value } }
}

test("a remote daemon that misses independent deadlines while its forward answers a ping keeps its transport", async () => {
  const world = deadlineFixture()
  world.ping("answered")
  await world.fail(["sessions.archived", "boards.present", "sessions.agentInfo"])
  expect(world.pings).toEqual([20])
  expect(world.reports).toEqual([])
  expect(world.logged.filter(line => line.includes("the remote daemon is slow"))).toHaveLength(1)
  await world.fail(["sessions.archived", "boards.present"])
  expect(world.pings).toHaveLength(1)
  await world.fail(["reports.list"])
  expect(world.pings).toHaveLength(2)
  expect(world.reports).toEqual([])
  expect(world.logged.filter(line => line.includes("the remote daemon is slow"))).toHaveLength(1)
  expect(world.clock.pending()).toEqual([])
})

test("three distinct deadline misses while bytes keep arriving on the forward neither ping nor retire it", async () => {
  const world = deadlineFixture()
  const feed = await world.feed()
  for (let round = 0; round < 3; round += 1) {
    const pending = ["sessions.archived", "boards.present", "tools"].map(name => world.start(name))
    await world.clock.advance(10)
    await feed.push()
    await world.clock.advance(10)
    expect((await Promise.all(pending)).every(error => (error as MachineUnavailable).reason === "deadline")).toBe(true)
  }
  expect(world.pings).toEqual([])
  expect(world.reports).toEqual([])
  await feed.end()
  expect(world.clock.pending()).toEqual([])
})

for (const ping of ["silent", "failed"] as const) {
  test(`a quiet forward whose pings go ${ping === "silent" ? "unanswered" : "refused"} twice, 30 s apart, is retired once with its evidence`, async () => {
    const world = deadlineFixture()
    world.ping(ping)
    await world.fail(["sessions.archived", "boards.present", "source-publications.references"])
    expect(world.pings).toEqual([20])
    expect(world.reports).toEqual([])
    await world.clock.advance(29_939)
    expect(world.pings).toEqual([20])
    await world.clock.advance(1)
    expect(world.pings).toEqual([20, 30_020])
    await world.clock.advance(20)
    expect(world.reports).toEqual([7])
    const retired = world.logged.filter(line => line.includes("retiring transport generation 7"))
    expect(retired).toHaveLength(1)
    expect(retired[0]).toContain("last bytes never on this generation")
    expect(retired[0]).toContain("pings at 1970-01-01T00:00:00.020Z and 1970-01-01T00:00:30.020Z")
    expect(retired[0]).toContain(`over a ${ping === "silent" ? 30_020 : 30_000} ms window`)
    await world.fail(["host.sync", "sessions.send", "source-publications.references"])
    expect(world.pings).toHaveLength(2)
    expect(world.reports).toEqual([7])
    expect(world.clock.pending()).toEqual([])
  })
}

test("bytes that arrive between the two pings keep the generation", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.archived", "boards.present", "tools"])
  expect(world.pings).toEqual([20])
  const feed = await world.feed()
  feed.push()
  await world.clock.advance(30_000)
  expect(world.pings).toEqual([20])
  expect(world.reports).toEqual([])
  await feed.end()
  expect(world.clock.pending()).toEqual([])
})

test("partial unary replies are bytes on the forward, never deadline evidence", async () => {
  const world = deadlineFixture()
  const pending: Promise<unknown>[] = []
  for (const name of ["sessions.archived", "boards.present", "tools"]) {
    world.partialPaths.add(`/v1/rpc/${name}`)
    pending.push(world.start(name))
    await world.clock.advance(20)
  }
  await world.clock.advance(60)
  expect((await Promise.all(pending)).every(error => error instanceof MachineUnavailable)).toBe(true)
  expect(world.pings).toEqual([])
  expect(world.reports).toEqual([])
  expect(world.clock.pending()).toEqual([])
})

test("one slow call and repeated deadlines on one endpoint do not ping or retire a healthy master", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.await"])
  await world.fail(["sessions.await", "sessions.await", "sessions.await"])
  expect(world.pings).toEqual([])
  expect(world.reports).toEqual([])
})

test("a successful ordinary request resets unary deadline suspicion", async () => {
  const world = deadlineFixture()
  world.healthyPaths.add("/v1/rpc/tools")
  await world.fail(["sessions.archived", "boards.present"])
  expect(await world.client.rpc("tools", {})).toEqual({ ok: true })
  await world.fail(["source-publications.references"])
  expect(world.pings).toEqual([])
  expect(world.reports).toEqual([])
})

test("caller cancellation contributes no unary deadline evidence", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.archived", "boards.present"])
  const caller = new AbortController()
  const cancelled = world.start("tools", caller.signal)
  caller.abort()
  expect(await cancelled).toBeInstanceOf(MachineUnavailable)
  expect(world.pings).toEqual([])
  expect(world.reports).toEqual([])
})

test("concurrent independent deadlines join one forward probe and keep their own deadline errors", async () => {
  const world = deadlineFixture()
  world.ping("failed")
  const failures = await world.fail(["sessions.archived", "boards.present", "tools", "source-publications.references", "host.sync"])
  expect(failures.every(error => !String(error).includes("The connection was closed."))).toBe(true)
  expect(world.pings).toEqual([20])
  await world.clock.advance(30_000)
  expect(world.pings).toEqual([20, 30_020])
  expect(world.reports).toEqual([7])
  expect(world.clock.pending()).toEqual([])
})

test("a stale probe never retires the replacement generation", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.archived", "boards.present", "tools"])
  expect(world.pings).toEqual([20])
  world.generation(8)
  await world.clock.advance(30_000)
  expect(world.pings).toEqual([20])
  expect(world.reports).toEqual([])
  await world.fail(["sessions.archived", "boards.present", "tools"])
  await world.clock.advance(30_000)
  expect(world.reports).toEqual([8])
  expect(world.clock.pending()).toEqual([])
})

test("ordinary progress while a probe waits cancels that suspicion", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.archived", "boards.present", "tools"])
  world.healthyPaths.add("/v1/rpc/sessions.attach")
  expect(await world.client.rpc("sessions.attach", {})).toEqual({ ok: true })
  await new Promise(resolve => setImmediate(resolve))
  expect(world.clock.pending()).toEqual([])
  await world.clock.advance(30_000)
  expect(world.pings).toEqual([20])
  expect(world.reports).toEqual([])
})

test("expired unary deadline evidence does not trigger a forward probe", async () => {
  const world = deadlineFixture()
  await world.fail(["sessions.archived", "boards.present"])
  await world.clock.advance(121)
  await world.fail(["tools"])
  expect(world.pings).toEqual([])
})

const retirementFixture = () => {
  const clock = testClock({ startsAt: 0 })
  let generation = 7
  const calls: Array<{ path: string; generation: number }> = []
  const dropped: Array<() => void> = []
  const hangingPaths = new Set<string>()
  const client = createDaemonChannelClient({
    socketPath: "/tmp/retired-reads.sock", machineId: "brian@dev.internal",
    requestTimeoutMs: 1_000, timers: clock.timers, now: clock.now, report: () => {},
    transportFailure: { restoreForward: async () => false, snapshot: () => generation, failure: () => undefined, report: () => {} },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      calls.push({ path, generation })
      if (path === "/v1/rpc/drop") throw new Error("The connection was closed.")
      if (generation > 7 && !hangingPaths.has(path)) return Response.json({ path, generation })
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
        if (generation === 7) dropped.push(() => reject(new Error("The connection was closed.")))
      })
    },
  })
  const settle = () => new Promise(resolve => setImmediate(resolve))
  const retire = async () => {
    await client.rpc("drop", {}).catch(() => undefined)
    for (const drop of dropped.splice(0)) drop()
    await settle()
  }
  const callsTo = (name: string) => calls.filter(call => call.path === `/v1/rpc/${name}`).map(call => call.generation)
  return { clock, client, retire, settle, callsTo, hangingPaths, generation: (value: number) => { generation = value } }
}

test("a read in flight when its generation retires is retried once on the next generation; a write fails as today", async () => {
  const world = retirementFixture()
  const read = world.client.rpc("tools", {}).then(value => ({ value }), error => ({ error }))
  const present = world.client.rpc("boards.present", { session: "s" }).then(value => ({ value }), error => ({ error }))
  const write = world.client.rpc("sessions.send", {}).catch(error => error)
  await world.settle()
  await world.retire()
  expect(await write).toBeInstanceOf(MachineUnavailable)
  await world.clock.advance(250)
  world.generation(8)
  await world.clock.advance(250)
  expect(await read).toEqual({ value: { path: "/v1/rpc/tools", generation: 8 } })
  expect(await present).toEqual({ value: { path: "/v1/rpc/boards.present", generation: 8 } })
  expect(world.callsTo("tools")).toEqual([7, 8])
  expect(world.callsTo("sessions.send")).toEqual([7])
  expect(world.clock.pending()).toEqual([])
})

test("a retried read is retried only once", async () => {
  const world = retirementFixture()
  const read = world.client.rpc("reports.list", {}).catch(error => error)
  await world.settle()
  await world.retire()
  world.generation(8)
  world.hangingPaths.add("/v1/rpc/reports.list")
  await world.clock.advance(250)
  await world.clock.advance(1_000)
  expect(await read).toBeInstanceOf(MachineUnavailable)
  expect(world.callsTo("reports.list")).toEqual([7, 8])
  expect(world.clock.pending()).toEqual([])
})

const slowRemoteFixture = (answersOnAttempt: number) => {
  const clock = testClock({ startsAt: 0 })
  const sent: unknown[] = []
  const delivered = new Set<string>()
  const client = createDaemonChannelClient({
    socketPath: "/tmp/slow-remote.sock", machineId: "brian_theoai_ai@dev-brian",
    requestTimeoutMs: 5_000, timers: clock.timers, now: clock.now, report: () => {},
    transportFailure: { restoreForward: async () => false, snapshot: () => 7, failure: () => undefined, report: () => {} },
    fetch: async (_url, init) => {
      const body = JSON.parse(String(init.body)) as { requestId?: string }
      sent.push(body)
      if (body.requestId !== undefined) delivered.add(body.requestId)
      if (sent.length >= answersOnAttempt) return Response.json({ delivery: "queue" })
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
      })
    },
  })
  return { clock, client, sent, delivered }
}

test("a send that misses its deadline once is retried with the same requestId and answers success, delivered once", async () => {
  const world = slowRemoteFixture(2)
  const send = world.client.rpc("sessions.send", { id: "s", body: "resume", requestId: "r-1" })
  await world.clock.advance(5_000)
  expect(await send).toEqual({ delivery: "queue" })
  expect(world.sent).toEqual([{ id: "s", body: "resume", requestId: "r-1" }, { id: "s", body: "resume", requestId: "r-1" }])
  expect([...world.delivered]).toEqual(["r-1"])
  expect(world.clock.pending()).toEqual([])
})

test("a send the remote never answers fails as that machine's deadline, naming the procedure and the wait", async () => {
  const world = slowRemoteFixture(Number.POSITIVE_INFINITY)
  const send = world.client.rpc("sessions.send", { id: "s", body: "resume", requestId: "r-1" }).catch((error: unknown) => error)
  await world.clock.advance(5_000)
  await world.clock.advance(5_000)
  const failure = await send
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect(failure).toMatchObject({
    machineId: "brian_theoai_ai@dev-brian",
    reason: "deadline",
    message: "brian_theoai_ai@dev-brian didn't answer sessions.send within 5 s; it may have been done — retry with the same requestId",
  })
  expect(world.sent).toHaveLength(2)
  expect(world.clock.pending()).toEqual([])
})

test("a send without a requestId is not retried across a deadline", async () => {
  const world = slowRemoteFixture(2)
  const send = world.client.rpc("sessions.send", { id: "s", body: "resume" }).catch((error: unknown) => error)
  await world.clock.advance(5_000)
  expect(await send).toBeInstanceOf(MachineUnavailable)
  expect(world.sent).toHaveLength(1)
})

test("the caller's abort still cancels a read waiting for, or riding, its retry", async () => {
  const waiting = retirementFixture()
  const caller = new AbortController()
  const read = waiting.client.rpc("sessions.archived", {}, { signal: caller.signal }).catch(error => error)
  await waiting.settle()
  await waiting.retire()
  caller.abort()
  expect(await read).toBeInstanceOf(MachineUnavailable)
  expect(waiting.callsTo("sessions.archived")).toEqual([7])
  expect(waiting.clock.pending()).toEqual([])

  const riding = retirementFixture()
  const rider = new AbortController()
  riding.hangingPaths.add("/v1/rpc/sessions.agentInfo")
  const retried = riding.client.rpc("sessions.agentInfo", {}, { signal: rider.signal }).catch(error => error)
  await riding.settle()
  await riding.retire()
  riding.generation(8)
  await riding.clock.advance(250)
  expect(riding.callsTo("sessions.agentInfo")).toEqual([7, 8])
  rider.abort()
  expect(await retried).toBeInstanceOf(MachineUnavailable)
  expect(riding.clock.pending()).toEqual([])
})

test("a hosted activation has time to build its station and view beyond a control deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const reply = Promise.withResolvers<Response>()
  let signal: AbortSignal | undefined
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now,
    socketPath: "/tmp/host-activation.sock", machineId: "brian@dev.internal", timers: clock.timers, report: () => {},
    fetch: async (_url, init) => {
      signal = init.signal ?? undefined
      signal?.addEventListener("abort", () => reply.reject(signal?.reason), { once: true })
      return reply.promise
    },
  })
  const pending = client.rpc("host.activate", {}).then(value => ({ value }), error => ({ error }))
  await clock.advance(8_000)
  reply.resolve(Response.json({ fingerprint: "fp", revision: 1 }))
  expect(await pending).toEqual({ value: { fingerprint: "fp", revision: 1 } })
  expect(signal?.aborted).toBe(false)
  expect(clock.pending()).toEqual([])
})

test("hosted activation remains bounded and honors a caller's shorter deadline", async () => {
  for (const deadlineMs of [undefined, 20]) {
    const clock = testClock({ startsAt: 0 })
    const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now,
      socketPath: "/tmp/activation-bound.sock", machineId: "remote", timers: clock.timers, report: () => {},
      fetch: async (_url, init) => new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
      }),
    })
    const pending = client.rpc("host.activate", {}, { deadlineMs }).catch(error => error)
    expect(clock.pending()).toEqual([deadlineMs ?? 300_000])
    await clock.advance(deadlineMs ?? 300_000)
    const failure = await pending
    expect(failure).toBeInstanceOf(MachineUnavailable)
    expect((failure as MachineUnavailable).reason).toBe("deadline")
    expect(clock.pending()).toEqual([])
  }
})


test("a bulk-lane call opens its own forward and a reset there retires only the bulk generation", async () => {
  const sockets: Array<{ socket: string; path: string }> = []
  const interactiveReports: number[] = []
  const bulkReports: number[] = []
  let opens = 0
  let bulkResets = true
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    transportFailure: { restoreForward: async () => false, snapshot: () => 3, report: generation => { interactiveReports.push(generation) }, failure: () => undefined },
    bulk: {
      socketPath: "/tmp/interactive.bulk.sock",
      open: async () => { opens += 1; return () => {} },
      transportFailure: { restoreForward: async () => false, snapshot: () => 11, report: generation => { bulkReports.push(generation) }, failure: () => undefined },
    },
    fetch: async (url, init) => {
      sockets.push({ socket: init.unix, path: new URL(String(url)).pathname })
      if (init.unix === "/tmp/interactive.bulk.sock" && bulkResets) throw new Error("The socket connection was closed unexpectedly.")
      return Response.json({ ok: true })
    },
  })

  const reset = await client.rpc("host.sync", { files: [] }, { lane: "bulk" }).catch(error => error)
  expect(reset).toBeInstanceOf(MachineUnavailable)
  expect(bulkReports).toEqual([11])
  expect(interactiveReports).toEqual([])

  expect(await client.rpc("boards.present", {})).toEqual({ ok: true })
  bulkResets = false
  expect(await client.rpc("host.sync", { files: [] }, { lane: "bulk" })).toEqual({ ok: true })
  expect(opens).toBe(2)
  expect(sockets).toEqual([
    { socket: "/tmp/interactive.bulk.sock", path: "/v1/rpc/host.sync" },
    { socket: "/tmp/interactive.sock", path: "/v1/rpc/boards.present" },
    { socket: "/tmp/interactive.bulk.sock", path: "/v1/rpc/host.sync" },
  ])
})

test("a bulk call holds its lane until the call settles, answered or refused", async () => {
  const held: string[] = []
  let refuses = false
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    bulk: {
      socketPath: "/tmp/interactive.bulk.sock",
      open: async () => { held.push("open"); return () => { held.push("release") } },
    },
    fetch: async () => {
      held.push("call")
      if (refuses) throw new Error("The socket connection was closed unexpectedly.")
      return Response.json({ ok: true })
    },
  })
  await client.rpc("host.sync", { files: [] }, { lane: "bulk" })
  refuses = true
  await client.rpc("host.sync", { files: [] }, { lane: "bulk" }).catch(() => undefined)
  expect(held).toEqual(["open", "call", "release", "open", "call", "release"])
})

test("a bulk lane that cannot open refuses the call without touching the interactive forward", async () => {
  const sockets: string[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    bulk: { socketPath: "/tmp/interactive.bulk.sock", open: async () => { throw new Error("no master") } },
    fetch: async (_url, init) => { sockets.push(init.unix); return Response.json({ ok: true }) },
  })

  const refused = await client.rpc("host.sync", { files: [] }, { lane: "bulk" }).catch(error => error)
  expect(refused).toBeInstanceOf(MachineUnavailable)
  expect(sockets).toEqual([])
})

test("without a bulk lane a bulk call rides the one forward", async () => {
  const sockets: string[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/local.sock", machineId: "local", report: () => {},
    fetch: async (_url, init) => { sockets.push(init.unix); return Response.json({ ok: true }) },
  })
  expect(await client.rpc("host.sync", { files: [] }, { lane: "bulk" })).toEqual({ ok: true })
  expect(sockets).toEqual(["/tmp/local.sock"])
})

const headOfLineFetch = (log: string[]) => {
  const busy = new Map<string, Promise<void>>()
  const held: Array<ReadableStreamDefaultController<Uint8Array>> = []
  const fetch = async (url: string | URL | Request, init: RequestInit & { readonly unix: string }): Promise<Response> => {
    const path = new URL(String(url)).pathname
    await busy.get(init.unix)
    log.push(`${init.unix} ${path}`)
    if (path.startsWith("/v1/rpc/")) return Response.json({ ok: true })
    const freed = Promise.withResolvers<void>()
    busy.set(init.unix, freed.promise)
    let own: ReadableStreamDefaultController<Uint8Array> | undefined
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        own = controller
        if (path === "/v1/board/stream") controller.enqueue(encodeNdjson([envelope(0, { type: "hello", buildId: TEND_BUILD_ID }), envelope(1, { type: "status", status: "ready" })]))
        else controller.enqueue(new TextEncoder().encode("export default 1"))
        held.push(controller)
      },
      cancel() { held.splice(held.indexOf(own!), 1); freed.resolve() },
    })
    const contentType = path === "/v1/board/stream" ? "application/x-ndjson" : "text/javascript"
    return new Response(body, { headers: { "content-type": contentType } })
  }
  const finish = () => { for (const controller of held.splice(0)) controller.close() }
  return { fetch, finish }
}

test("board streams and views ride the bulk forward, so a unary call on the interactive forward answers while they are held open", async () => {
  const clock = testClock({ startsAt: 0 })
  const log: string[] = []
  const transport = headOfLineFetch(log)
  let held = 0
  const client = createDaemonChannelClient({ now: clock.now, timers: clock.timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    bulk: { socketPath: "/tmp/interactive.bulk.sock", open: async () => { held += 1; return () => { held -= 1 } } },
    fetch: transport.fetch,
  })
  const controller = new AbortController()
  let opened = false
  const streaming = client.readSnapshots({ signal: controller.signal, onOpen: () => { opened = true }, onSnapshot: () => {}, onClosed: () => {} })
  const viewing = client.view("workers", "fp-1")
  while (!opened) await new Promise(resolve => setImmediate(resolve))
  expect(held).toBe(2)

  const unary = client.rpc("requests.list", {}).catch(error => error)
  await new Promise(resolve => setImmediate(resolve))
  expect(await unary).toEqual({ ok: true })
  expect(log).toContain("/tmp/interactive.sock /v1/rpc/requests.list")
  expect(log.filter(line => !line.endsWith("requests.list")).every(line => line.startsWith("/tmp/interactive.bulk.sock"))).toBe(true)

  controller.abort()
  await streaming
  for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => setImmediate(resolve))
  transport.finish()
  expect(await viewing).toBe("export default 1")
  expect(held).toBe(0)
})

test("a board stream reset on the bulk forward retires only the bulk generation", async () => {
  const interactiveReports: number[] = []
  const bulkReports: number[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    transportFailure: { restoreForward: async () => false, snapshot: () => 3, report: generation => { interactiveReports.push(generation) }, failure: () => undefined },
    bulk: {
      socketPath: "/tmp/interactive.bulk.sock",
      open: async () => () => {},
      transportFailure: { restoreForward: async () => false, snapshot: () => 11, report: generation => { bulkReports.push(generation) }, failure: () => undefined },
    },
    fetch: async () => { throw new Error("The socket connection was closed unexpectedly.") },
  })
  const reset = await client.readSnapshots({ onOpen: () => {}, onSnapshot: () => {}, onClosed: () => {} }).catch(error => error)
  expect(reset).toBeInstanceOf(MachineUnavailable)
  expect(bulkReports).toEqual([11])
  expect(interactiveReports).toEqual([])
})

test("an rpc whose body is bulk-sized rides the bulk forward; small ones stay interactive", async () => {
  const sockets: string[] = []
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    bulk: { socketPath: "/tmp/interactive.bulk.sock", open: async () => () => {} },
    fetch: async (_url, init) => { sockets.push(init.unix); return Response.json({ ok: true }) },
  })
  await client.rpc("boards.capture.answer", { pages: "x".repeat(BULK_TRANSFER_BYTES) })
  await client.rpc("boards.capture.answer", { pages: "x" })
  expect(sockets).toEqual(["/tmp/interactive.bulk.sock", "/tmp/interactive.sock"])
})

test("with the bulk forward down a view falls back to the interactive forward and pauses between chunks while a unary call is answered", async () => {
  const events: string[] = []
  const encoder = new TextEncoder()
  const chunks = ["export ", "default ", "1"]
  const unaryAnswer = Promise.withResolvers<Response>()
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    bulk: { socketPath: "/tmp/interactive.bulk.sock", open: async () => { throw new Error("no master") } },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      events.push(`${init.unix} ${path}`)
      if (path.startsWith("/v1/rpc/")) return unaryAnswer.promise
      return new Response(new ReadableStream<Uint8Array>({
        pull(controller) {
          const next = chunks.shift()
          if (next === undefined) { controller.close(); return }
          events.push(`chunk ${next.trim()}`)
          controller.enqueue(encoder.encode(next))
        },
      }, { highWaterMark: 0 }), { headers: { "content-type": "text/javascript" } })
    },
  })
  const unary = client.rpc("requests.list", {})
  await new Promise(resolve => setImmediate(resolve))
  const viewing = client.view("workers", "fp-1")
  for (let turn = 0; turn < 20; turn += 1) await new Promise(resolve => setImmediate(resolve))
  expect(events.filter(event => event.startsWith("chunk"))).toHaveLength(1)
  unaryAnswer.resolve(Response.json({ ok: true }))
  expect(await unary).toEqual({ ok: true })
  expect(await viewing).toBe("export default 1")
  expect(events).toEqual([
    "/tmp/interactive.sock /v1/rpc/requests.list",
    "/tmp/interactive.sock /v1/views/workers/fp-1",
    "chunk export",
    "chunk default",
    "chunk 1",
  ])
})

test("with the bulk forward down a bulk-sized rpc is sent to the interactive forward in chunks a unary call interleaves between", async () => {
  const events: string[] = []
  const unaryAnswer = Promise.withResolvers<Response>()
  let unary: Promise<unknown> | undefined
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", report: () => {},
    requestTimeoutMs: 60_000,
    bulk: { socketPath: "/tmp/interactive.bulk.sock", open: async () => { throw new Error("no master") } },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      events.push(`${init.unix} ${path}`)
      if (path === "/v1/rpc/requests.list") return unaryAnswer.promise
      const reader = (init.body as ReadableStream<Uint8Array>).getReader()
      const parts: Uint8Array[] = []
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        parts.push(value)
        events.push(`sent ${parts.length}`)
        if (parts.length === 1) {
          unary = client.rpc("requests.list", {})
          void unary.then(() => events.push("unary answered"))
          await new Promise(resolve => setImmediate(resolve))
          setImmediate(() => unaryAnswer.resolve(Response.json({ ok: true })))
        }
      }
      expect(JSON.parse(Buffer.concat(parts).toString()).pages).toHaveLength(BULK_TRANSFER_BYTES)
      return Response.json({ ok: true })
    },
  })
  expect(await client.rpc("boards.capture.answer", { pages: "x".repeat(BULK_TRANSFER_BYTES) })).toEqual({ ok: true })
  expect(await unary).toEqual({ ok: true })
  expect(events.slice(0, 4)).toEqual([
    "/tmp/interactive.sock /v1/rpc/boards.capture.answer",
    "sent 1",
    "/tmp/interactive.sock /v1/rpc/requests.list",
    "unary answered",
  ])
  expect(events.filter(event => event.startsWith("sent")).length).toBeGreaterThan(2)
})

test("bulk upload deadlines while the bulk forward carries bytes never retire it; a quiet bulk forward retires after two unanswered pings", async () => {
  const clock = testClock({ startsAt: 0 })
  const bulkReports: number[] = []
  const interactiveReports: number[] = []
  const bulkPings: number[] = []
  let feed: ReadableStreamDefaultController<Uint8Array> | undefined
  let held = 0
  const client = createDaemonChannelClient({
    socketPath: "/tmp/interactive.sock", machineId: "brian@dev.internal", timers: clock.timers, now: clock.now, report: () => {},
    transportFailure: { restoreForward: async () => false, snapshot: () => 3, report: generation => { interactiveReports.push(generation) }, failure: () => undefined },
    bulk: {
      socketPath: "/tmp/interactive.bulk.sock",
      open: async () => { held += 1; return () => { held -= 1 } },
      transportFailure: { restoreForward: async () => false, snapshot: () => 11, report: generation => { bulkReports.push(generation) }, failure: () => undefined },
    },
    fetch: async (url, init) => {
      const path = new URL(String(url)).pathname
      if (path === "/v1/health") {
        expect(init.unix).toBe("/tmp/interactive.bulk.sock")
        expect(held).toBeGreaterThan(0)
        bulkPings.push(clock.now())
      }
      if (path === "/v1/rpc/stream.feed") {
        return new Response(new ReadableStream<Uint8Array>({ start(controller) { feed = controller } }), { headers: { "content-type": "application/json" } })
      }
      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true })
      })
    },
  })
  const upload = async (bytes: boolean) => {
    const pending = client.rpc("host.sync", { files: [] }, { lane: "bulk", deadlineMs: 60_000 }).catch(error => error)
    await new Promise(resolve => setImmediate(resolve))
    await clock.advance(30_000)
    if (bytes) feed?.enqueue(new TextEncoder().encode(" "))
    await new Promise(resolve => setImmediate(resolve))
    await clock.advance(30_000)
    return pending
  }

  const feeding = client.rpc("stream.feed", {}, { lane: "bulk", deadlineMs: 10_000_000 }).catch(error => error)
  await new Promise(resolve => setImmediate(resolve))
  expect((await upload(true) as MachineUnavailable).reason).toBe("deadline")
  expect((await upload(true) as MachineUnavailable).reason).toBe("deadline")
  expect(bulkPings).toEqual([])
  expect(bulkReports).toEqual([])
  feed?.close()
  await feeding

  expect((await upload(false) as MachineUnavailable).reason).toBe("deadline")
  expect((await upload(false) as MachineUnavailable).reason).toBe("deadline")
  await clock.advance(35_000)
  expect(bulkPings).toHaveLength(2)
  expect(bulkPings[1]! - bulkPings[0]!).toBe(30_000)
  expect(bulkReports).toEqual([11])
  expect(interactiveReports).toEqual([])
  expect(held).toBe(0)
  expect(clock.pending()).toEqual([])
})

test("home grant transport uses the private machine route and accepts only an exact revision and digest ACK", async () => {
  const token = "b".repeat(64)
  const projection: MachineGrantProjection = { version: 1, machineId: machineSealRequest.machineId, installationId: machineSealRequest.installationId, revision: 8, grants: [] }
  const receipt = { version: 1 as const, revision: 8, digest: machineGrantDigest(projection) }
  const calls: string[] = []
  const client = createDaemonChannelClient({ timers: realClock, now: realClock.now,  socketPath: "/tmp/private-machine.sock", machineId: projection.machineId, fetch: async (url, init) => {
    calls.push(init.method ?? "")
    expect(String(url)).toBe(`http://tend.local${MACHINE_GRANT_PATH}`)
    expect(init.unix).toBe("/tmp/private-machine.sock")
    expect(new Headers(init.headers).get("x-tend-home-grant")).toBe(token)
    expect(new Headers(init.headers).has("authorization")).toBe(false)
    if (init.method === "POST") expect(JSON.parse(String(init.body))).toEqual(projection)
    return Response.json(receipt)
  } })
  expect(await client.replaceMachineGrants!(projection, token)).toEqual(receipt)
  expect(await client.readMachineGrantStatus!(token)).toEqual(receipt)
  expect(calls).toEqual(["POST", "GET"])
  const bad = createDaemonChannelClient({ timers: realClock, now: realClock.now,  socketPath: "/tmp/private-machine.sock", machineId: projection.machineId, fetch: async () => Response.json({ ...receipt, digest: "0".repeat(64) }) })
  await expect(bad.replaceMachineGrants!(projection, token)).rejects.toBeInstanceOf(MachineUnavailable)
})

test("a ping says whether the remote daemon's forward answers its health check", async () => {
  const world = deadlineFixture()
  world.ping("answered")
  expect(await world.client.ping()).toBe(true)
  world.ping("failed")
  expect(await world.client.ping()).toBe(false)
  world.ping("silent")
  const silent = world.client.ping()
  await new Promise(resolve => setImmediate(resolve))
  await world.clock.advance(20)
  expect(await silent).toBe(false)
  expect(world.paths).toEqual(["/v1/health", "/v1/health", "/v1/health"])
})
