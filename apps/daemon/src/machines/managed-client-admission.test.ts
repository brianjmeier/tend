import { expect, test } from "bun:test"

import type { DaemonChannelClient } from "../transport/daemon-channel-client"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createManagedClientAdmission } from "./managed-client-admission"

const client = (overrides: Partial<DaemonChannelClient> = {}): DaemonChannelClient => ({
  rpc: async () => ({ ok: true }),
  view: async () => "view",
  ping: async () => true,
  readSnapshots: async () => {},
  openConversationStream: async () => new ReadableStream<Uint8Array>(),
  ...overrides,
})

test("optional cutover defers without retiring or aborting an active RPC", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const reply = Promise.withResolvers<object>()
  let signal: AbortSignal | undefined
  try {
    const issued = admission.issue(client({ rpc: async (_name, _input, options) => {
      signal = options?.signal
      return reply.promise
    } }))
    const writing = issued.rpc("host.sync", {})
    expect(await admission.tryFenceWhenIdle()).toBeUndefined()
    expect(signal?.aborted).toBe(false)
    expect(await issued.view("workers", "a".repeat(64))).toBe("view")
    reply.resolve({ committed: true })
    expect(await writing).toEqual({ committed: true })
    const held = await admission.tryFenceWhenIdle()
    expect(held).toBeDefined()
    expect(() => issued.view("workers", "a".repeat(64))).toThrow(/fenced/)
    admission.release(held!)
    expect(await admission.issue(client()).rpc("host.sync", {})).toEqual({ ok: true })
  } finally { reply.resolve({}); await runtime.dispose() }
})

test("optional cutover is not held off by a long-held read: a page-capture listen or a board read is aborted and the fence succeeds", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const held = Promise.withResolvers<object>()
  const signals: AbortSignal[] = []
  try {
    const issued = admission.issue(client({ rpc: async (_name, _input, options) => {
      signals.push(options!.signal!)
      return Promise.race([held.promise, new Promise<never>((_, reject) => options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true }))])
    } }))
    const listening = issued.rpc("boards.capture.listen", { session: "s", board: "b" })
    const waiting = issued.rpc("board.read", { session: "s", board: "b" })
    const token = await admission.tryFenceWhenIdle()
    expect(token).toBeDefined()
    expect(signals.map(signal => signal.aborted)).toEqual([true, true])
    await expect(listening).rejects.toThrow(/fenced/)
    await expect(waiting).rejects.toThrow(/fenced/)
    admission.release(token!)
  } finally { held.resolve({}); await runtime.dispose() }
})

test("optional cutover defers atomically while a private forward is active", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const reply = Promise.withResolvers<void>()
  try {
    const forwarding = admission.runForward(async () => { await reply.promise; return "forwarded" })
    expect(await admission.tryFenceWhenIdle()).toBeUndefined()
    expect(await admission.issue(client()).view("workers", "a".repeat(64))).toBe("view")
    reply.resolve()
    expect(await forwarding).toBe("forwarded")
    const held = await admission.tryFenceWhenIdle()
    expect(held).toBeDefined()
    admission.release(held!)
  } finally { reply.resolve(); await runtime.dispose() }
})

test("optional cutover cannot turn a genuinely uncertain fence into a deferred open client", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const reply = Promise.withResolvers<object>()
  try {
    const issued = admission.issue(client({ rpc: () => reply.promise }))
    const writing = issued.rpc("host.sync", {})
    const held = admission.fence()
    reply.resolve({ committed: true })
    await writing.catch(() => undefined)
    await expect(held).rejects.toThrow(/uncertain write/)
    await expect(admission.tryFenceWhenIdle()).rejects.toThrow(/uncertain write/)
    expect(() => admission.issue(client())).toThrow(/fenced/)
  } finally { reply.resolve({}); await runtime.dispose() }
})

test("a retained client rejects new RPC, view, binding and streams immediately after fence, while a fresh epoch works", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  try {
    const old = admission.issue(client({ readMachineSealBinding: async request => ({ ...request, fingerprint: "a".repeat(32), daemonInstanceId: "old" }),
      readMachineGrantStatus: async () => ({ version: 1, revision: 0, digest: "a".repeat(64) }),
      replaceMachineGrants: async () => ({ version: 1, revision: 0, digest: "a".repeat(64) }),
      registerPublicationOwner: async request => ({ version: 1, ownerId: request.ownerId, machineId: request.machineId }) }))
    expect(await old.view("workers", "a".repeat(64))).toBe("view")
    const token = await admission.fence()
    expect(() => old.rpc("host.sync", {})).toThrow(/fenced/)
    expect(() => old.view("workers", "a".repeat(64))).toThrow(/fenced/)
    expect(() => old.readMachineSealBinding?.({ version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), machineRouteId: "b".repeat(26) })).toThrow(/fenced/)
    expect(() => old.readSnapshots({ onOpen: () => {}, onSnapshot: () => {}, onClosed: () => {} })).toThrow(/fenced/)
    expect(() => old.openConversationStream("session", runtime.scope("services"))).toThrow(/fenced/)
    expect(() => old.readMachineGrantStatus?.("token")).toThrow(/fenced/)
    expect(() => old.replaceMachineGrants?.({} as never, "token")).toThrow(/fenced/)
    expect(() => old.registerPublicationOwner?.({ version: 1, ownerId: "owner", machineId: "brian@dev.internal", credential: "secret" })).toThrow(/fenced/)
    expect(() => admission.release(token)).not.toThrow()
    expect(() => old.rpc("host.sync", {})).toThrow(/fenced/)
    const fresh = admission.issue(client())
    expect(await fresh.rpc("host.sync", {})).toEqual({ ok: true })
    const second = await admission.fence()
    expect(() => admission.release(token)).toThrow(/generation/)
    admission.release(second)
  } finally { await runtime.dispose() }
})

test("a forwarded deployment is admission-checked and an in-flight forward is an uncertain fenced mutation", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const release = Promise.withResolvers<void>()
  try {
    const forwarding = admission.runForward(async () => { await release.promise; return "forwarded" })
    const fencing = admission.fence()
    expect(() => admission.runForward(async () => "later")).toThrow(/fenced/)
    release.resolve()
    await forwarding.catch(() => undefined)
    await expect(fencing).rejects.toThrow(/uncertain write/)
  } finally { release.resolve(); await runtime.dispose() }
})

test("fence aborts and joins a retained read before it succeeds; an in-flight write reports uncertainty and stays fenced", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const started = Promise.withResolvers<void>()
  const finished = Promise.withResolvers<void>()
  const raw = client({ view: async (_id, _fingerprint, options) => {
    started.resolve()
    await finished.promise
    expect(options?.signal?.aborted).toBe(true)
    return "late view"
  } })
  try {
    const issued = admission.issue(raw)
    const read = issued.view("workers", "a".repeat(64))
    await started.promise
    let settled = false
    const fencing = admission.fence().then(token => { settled = true; return token })
    expect(() => issued.rpc("host.sync", {})).toThrow(/fenced/)
    await Promise.resolve()
    expect(settled).toBe(false)
    finished.resolve()
    await read.catch(() => undefined)
    const token = await fencing
    admission.release(token)

    const writing = Promise.withResolvers<object>()
    const next = admission.issue(client({ rpc: () => writing.promise }))
    const call = next.rpc("host.sync", {})
    const blocked = admission.fence()
    expect(() => next.rpc("host.activate", {})).toThrow(/fenced/)
    writing.resolve({ committed: true })
    await call.catch(() => undefined)
    await expect(blocked).rejects.toThrow(/uncertain write/)
    expect(() => next.view("workers", "a".repeat(64))).toThrow(/fenced/)
  } finally { finished.resolve(); await runtime.dispose() }
})

test("fence closes and joins an admitted conversation stream owner", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const closing = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const raw = client({ openConversationStream: async (_session, scope) => {
    scope.own(async () => { closing.resolve(); await release.promise })
    return new ReadableStream<Uint8Array>()
  } })
  try {
    const issued = admission.issue(raw)
    await issued.openConversationStream("session", runtime.scope("services"))
    const fencing = admission.fence()
    await closing.promise
    expect(() => issued.openConversationStream("session", runtime.scope("services"))).toThrow(/fenced/)
    release.resolve()
    admission.release(await fencing)
  } finally { release.resolve(); await runtime.dispose() }
})

test("fence joins a queued snapshot reader and a conversation header acquisition before returning", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const snapshotStarted = Promise.withResolvers<void>()
  const streamStarted = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  let snapshotAborted = false, streamOwnerClosed = false, lateClosed = 0
  const raw = client({
    ping: async () => true,
    readSnapshots: async handlers => {
      snapshotStarted.resolve()
      await release.promise
      snapshotAborted = handlers.signal?.aborted === true
      handlers.onClosed()
    },
    openConversationStream: async (_session, scope) => {
      scope.own(() => { streamOwnerClosed = true })
      streamStarted.resolve()
      await release.promise
      return new ReadableStream<Uint8Array>()
    },
  })
  try {
    const issued = admission.issue(raw)
    const snapshots = issued.readSnapshots({ onOpen: () => {}, onSnapshot: () => {}, onClosed: () => { lateClosed++ } })
    const stream = issued.openConversationStream("session", runtime.scope("services"))
    await Promise.all([snapshotStarted.promise, streamStarted.promise])
    let fenced = false
    const fencing = admission.fence().then(token => { fenced = true; return token })
    expect(() => issued.readSnapshots({ onOpen: () => {}, onSnapshot: () => {}, onClosed: () => {} })).toThrow(/fenced/)
    await Promise.resolve()
    expect(fenced).toBe(false)
    release.resolve()
    await Promise.all([snapshots.catch(() => undefined), stream.catch(() => undefined)])
    const token = await fencing
    expect(snapshotAborted).toBe(true)
    expect(lateClosed).toBe(0)
    expect(streamOwnerClosed).toBe(true)
    admission.release(token)
  } finally { release.resolve(); await runtime.dispose() }
})

for (const [name, input] of [["boards.present", { session: "s" }], ["boards.absent", { session: "s" }], ["sessions.await", { message: { afterRevision: 3 } }]] as const) {
  test(`optional cutover defers for ${name} ${JSON.stringify(input)}, which changes state on the machine, instead of aborting it`, async () => {
    const runtime = createDaemonRuntime()
    const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
    const reply = Promise.withResolvers<object>()
    let signal: AbortSignal | undefined
    try {
      const issued = admission.issue(client({ rpc: async (_name, _input, options) => {
        signal = options?.signal
        return reply.promise
      } }))
      const calling = issued.rpc(name, input)
      expect(await admission.tryFenceWhenIdle()).toBeUndefined()
      expect(signal?.aborted).toBe(false)
      reply.resolve({ done: true })
      expect(await calling).toEqual({ done: true })
    } finally { reply.resolve({}); await runtime.dispose() }
  })
}

test("optional cutover aborts a forwarded session-state wait and a mailbox read, which write nothing for a forwarded caller", async () => {
  const runtime = createDaemonRuntime()
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId: "brian@dev.internal" })
  const held = Promise.withResolvers<object>()
  const signals: AbortSignal[] = []
  try {
    const issued = admission.issue(client({ rpc: async (_name, _input, options) => {
      signals.push(options!.signal!)
      return Promise.race([held.promise, new Promise<never>((_, reject) => options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true }))])
    } }))
    const waiting = issued.rpc("sessions.await", { session: { id: "worker-1", until: "idle" } })
    const reading = issued.rpc("sessions.messages", { id: "worker-1" })
    const token = await admission.tryFenceWhenIdle()
    expect(token).toBeDefined()
    expect(signals.map(signal => signal.aborted)).toEqual([true, true])
    await expect(waiting).rejects.toThrow(/fenced/)
    await expect(reading).rejects.toThrow(/fenced/)
    admission.release(token!)
  } finally { held.resolve({}); await runtime.dispose() }
})
