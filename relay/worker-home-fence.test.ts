import { describe, expect, test } from "bun:test"

import { encodeChunk, sha256Hex, type RelayControl } from "./frames"
import type { HomeFence } from "./home-fence"
import type { MachineFence } from "./machine-fence"
import {
  configureWorkerHomeFences,
  rememberWorkerHome,
  restoreWorkerHome,
  WORKER_HOME_FENCE_MODE,
  type WorkerHomeFenceConfiguration,
  type WorkerHomeFenceStorage,
  type WorkerHomeSocket,
} from "./worker-home-fence"
import {
  createWorkerMachineFenceRegistry,
  rememberWorkerMachine,
  restoreWorkerMachine,
} from "./worker-machine-fence"
import { createRelayCore, type HomeSession, type RelayCore } from "./relay-core"
import { HOME_A, HOME_B } from "./relay-suite"

class FakeTransactionalKv implements WorkerHomeFenceStorage {
  readonly values = new Map<string, unknown>()
  failNextPut = false
  private inTransaction = false

  readonly kv = {
    get: <T>(key: string): T | undefined => structuredClone(this.values.get(key)) as T | undefined,
    put: (key: string, value: unknown): void => {
      this.values.set(key, structuredClone(value))
      if (this.failNextPut) {
        this.failNextPut = false
        throw new Error("injected durable write failure")
      }
    },
    list: <T>(options?: { prefix?: string; limit?: number }): Map<string, T> => {
      const matching = [...this.values]
        .filter(([key]) => options?.prefix === undefined || key.startsWith(options.prefix))
        .sort(([left], [right]) => left.localeCompare(right))
        .slice(0, options?.limit)
        .map(([key, value]) => [key, structuredClone(value) as T] as const)
      return new Map(matching)
    },
  }

  transactionSync<T>(callback: () => T): T {
    if (this.inTransaction) throw new Error("nested fake transaction")
    const before = structuredClone(this.values)
    this.inTransaction = true
    try {
      return callback()
    } catch (error) {
      this.values.clear()
      for (const [key, value] of before) this.values.set(key, value)
      throw error
    } finally {
      this.inTransaction = false
    }
  }
}

const fence = (homeId: string, generation: number, digest: string): HomeFence => ({
  homeId,
  generation,
  secretDigest: digest.repeat(64),
})

const entryWhoseValue = (
  storage: FakeTransactionalKv,
  predicate: (value: Record<string, unknown>) => boolean,
): [string, Record<string, unknown>] => {
  const entry = [...storage.values].find(([, value]) => (
    typeof value === "object" && value !== null && predicate(value as Record<string, unknown>)
  ))
  if (entry === undefined) throw new Error("expected matching stored value")
  return entry as [string, Record<string, unknown>]
}

class FakeWorkerHomeSocket implements WorkerHomeSocket {
  readonly sent: Array<RelayControl | Uint8Array> = []
  readonly closed: Array<{ code?: number; reason?: string }> = []
  attachment: unknown
  failSerialization = false
  failDeserialization = false

  constructor(attachment?: unknown) {
    this.attachment = structuredClone(attachment)
  }

  send(data: string | Uint8Array): void {
    this.sent.push(typeof data === "string" ? JSON.parse(data) as RelayControl : data)
  }

  close(code?: number, reason?: string): void {
    this.closed.push({ code, reason })
  }

  serializeAttachment(value: unknown): void {
    if (this.failSerialization) throw new Error("injected attachment serialization failure")
    this.attachment = structuredClone(value)
  }

  deserializeAttachment(): unknown {
    if (this.failDeserialization) throw new Error("injected attachment deserialization failure")
    return structuredClone(this.attachment)
  }
}

const workerCore = (configuration: WorkerHomeFenceConfiguration): RelayCore => createRelayCore({
  publicUrl: "https://relay.test",
  report: () => {},
  ...(configuration.kind === "fenced" ? { homeFences: configuration.homeFences } : {}),
  onHome: (home) => rememberWorkerHome(home, configuration),
  onCode: (home) => rememberWorkerHome(home, configuration),
})

const within = async <T>(promise: Promise<T>, label: string): Promise<T> => Promise.race([
  promise,
  Bun.sleep(250).then(() => { throw new Error(`${label} timed out`) }),
])

const servePhone = async (
  core: RelayCore,
  session: HomeSession,
  socket: FakeWorkerHomeSocket,
  url: string,
  body: string,
): Promise<void> => {
  const request = new Request(`${url}/v1/health`, {
    headers: { "sec-fetch-site": "same-origin" },
  })
  const route = core.routeOf(request)
  if (route === undefined) throw new Error("expected stable phone route")
  const carrying = core.carry(request, route, "192.0.2.1")
  await Promise.resolve()
  const relayed = [...socket.sent].reverse().find(
    (control): control is Extract<RelayControl, { t: "req" }> =>
      !(control instanceof Uint8Array) && control.t === "req",
  )
  if (relayed === undefined) throw new Error("home did not receive phone request")
  await within(session.control(JSON.stringify({
    t: "res",
    id: relayed.id,
    status: 200,
    headers: { "content-type": "text/plain" },
  } satisfies RelayControl)), "response head")
  session.chunk(encodeChunk(relayed.id, new TextEncoder().encode(body)))
  await within(
    session.control(JSON.stringify({ t: "end", id: relayed.id } satisfies RelayControl)),
    "response end",
  )
  const response = await within(carrying, "phone response")
  expect(response.status).toBe(200)
  expect(await within(response.text(), "phone response body")).toBe(body)
}

describe("Worker durable home fences", () => {
  test("fencing is an explicit sticky opt-in and an absent gate keeps storage untouched", async () => {
    const defaultStorage = new FakeTransactionalKv()
    expect(configureWorkerHomeFences(defaultStorage, undefined)).toEqual({ kind: "unfenced" })
    expect([...defaultStorage.values]).toEqual([])

    const enabled = configureWorkerHomeFences(defaultStorage, WORKER_HOME_FENCE_MODE)
    expect(enabled.kind).toBe("fenced")
    expect(defaultStorage.values.size).toBe(1)
    expect(() => configureWorkerHomeFences(defaultStorage, undefined)).toThrow(/cannot be disabled/)
    expect(defaultStorage.values.size).toBe(1)
    if (enabled.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const owner = fence(HOME_A, 0, "a")
    expect(await enabled.homeFences.authenticateOrRegister(owner)).toEqual({ kind: "accepted", fence: owner })
    const beforeMistypedReopen = structuredClone(defaultStorage.values)
    expect(() => configureWorkerHomeFences(defaultStorage, "durable-object-v2")).toThrow(
      /unsupported Worker home fence mode/,
    )
    expect(defaultStorage.values).toEqual(beforeMistypedReopen)
    const reopened = configureWorkerHomeFences(defaultStorage, WORKER_HOME_FENCE_MODE)
    if (reopened.kind !== "fenced") throw new Error("expected reopened fenced Worker mode")
    expect(reopened.homeFences.authenticateExisting(owner)).toEqual({ kind: "accepted", fence: owner })

    const mistypedStorage = new FakeTransactionalKv()
    expect(() => configureWorkerHomeFences(mistypedStorage, "durable-object-v2")).toThrow(
      /unsupported Worker home fence mode/,
    )
    expect([...mistypedStorage.values]).toEqual([])
  })

  test("a fence row without its mode marker cannot be reopened or silently downgraded", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")
    expect(await configured.homeFences.authenticateOrRegister(fence(HOME_A, 0, "a"))).toEqual({
      kind: "accepted",
      fence: fence(HOME_A, 0, "a"),
    })
    const [modeKey] = entryWhoseValue(storage, (value) => value.mode === WORKER_HOME_FENCE_MODE)
    storage.values.delete(modeKey)
    const orphaned = structuredClone(storage.values)

    expect(() => configureWorkerHomeFences(storage, undefined)).toThrow(/missing its mode marker/)
    expect(storage.values).toEqual(orphaned)
    expect(() => configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)).toThrow(/missing its mode marker/)
    expect(storage.values).toEqual(orphaned)
  })

  test("an unknown mode marker fails closed under either gate state without mutation", () => {
    const storage = new FakeTransactionalKv()
    configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    const [modeKey, mode] = entryWhoseValue(storage, (value) => value.mode === WORKER_HOME_FENCE_MODE)
    storage.values.set(modeKey, { ...mode, unexpected: true })
    const corrupted = structuredClone(storage.values)

    for (const configuredMode of [undefined, WORKER_HOME_FENCE_MODE]) {
      expect(() => configureWorkerHomeFences(storage, configuredMode)).toThrow(
        /corrupt Worker home fence mode marker/,
      )
      expect(storage.values).toEqual(corrupted)
    }
  })

  test("one first claimant wins and reconstruction can authenticate only an exact existing fence", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")

    const first = fence(HOME_A, 0, "a")
    const rival = fence(HOME_A, 0, "b")
    const claims = await Promise.all([
      configured.homeFences.authenticateOrRegister(first),
      configured.homeFences.authenticateOrRegister(rival),
    ])
    expect(claims).toContainEqual({ kind: "accepted", fence: first })
    expect(claims).toContainEqual({ kind: "refused" })
    const reconstructed = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (reconstructed.kind !== "fenced") throw new Error("expected reconstructed fenced Worker mode")
    expect(reconstructed.homeFences.authenticateExisting(first)).toEqual({ kind: "accepted", fence: first })
    expect(reconstructed.homeFences.authenticateExisting(rival)).toEqual({ kind: "refused" })

    const beforeMissingRestore = structuredClone(storage.values)
    expect(reconstructed.homeFences.authenticateExisting(fence(HOME_B, 0, "c"))).toEqual({ kind: "refused" })
    expect(storage.values).toEqual(beforeMissingRestore)
  })

  test("rotation accepts one exact successor and reconstruction preserves only that winner", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")

    const predecessor = fence(HOME_A, 0, "a")
    const successor = fence(HOME_A, 1, "b")
    const rivalSuccessor = fence(HOME_A, 1, "c")
    expect(await configured.homeFences.authenticateOrRegister(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })
    const rotations = await Promise.all([
      configured.homeFences.rotate(predecessor, successor),
      configured.homeFences.rotate(predecessor, rivalSuccessor),
    ])
    expect(rotations).toContainEqual({ kind: "accepted", fence: successor })
    expect(rotations).toContainEqual({ kind: "refused" })

    const reconstructed = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (reconstructed.kind !== "fenced") throw new Error("expected reconstructed fenced Worker mode")
    expect(await reconstructed.homeFences.rotate(predecessor, successor)).toEqual({
      kind: "accepted",
      fence: successor,
    })
    expect(reconstructed.homeFences.authenticateExisting(predecessor)).toEqual({ kind: "refused" })
    expect(reconstructed.homeFences.authenticateExisting(successor)).toEqual({
      kind: "accepted",
      fence: successor,
    })
    expect(reconstructed.homeFences.authenticateExisting(rivalSuccessor)).toEqual({ kind: "refused" })
  })

  test("invalid registration and rotation targets never change the standing owner", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const predecessor = fence(HOME_A, 0, "a")
    expect(await configured.homeFences.authenticateOrRegister(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })
    expect(await configured.homeFences.authenticateOrRegister(fence(HOME_B, 1, "b"))).toEqual({ kind: "refused" })
    expect(await configured.homeFences.rotate(predecessor, fence(HOME_A, 2, "b"))).toEqual({ kind: "refused" })
    expect(await configured.homeFences.rotate(predecessor, fence(HOME_A, 1, "a"))).toEqual({ kind: "refused" })
    expect(await configured.homeFences.rotate(predecessor, fence(HOME_B, 1, "b"))).toEqual({ kind: "refused" })
    expect(await configured.homeFences.rotate(fence(HOME_A, 0, "c"), fence(HOME_A, 1, "d"))).toEqual({
      kind: "refused",
    })

    const reconstructed = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (reconstructed.kind !== "fenced") throw new Error("expected reconstructed fenced Worker mode")
    expect(reconstructed.homeFences.authenticateExisting(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })
    expect(reconstructed.homeFences.authenticateExisting(fence(HOME_B, 1, "b"))).toEqual({ kind: "refused" })
  })

  test("a durable write failure rolls back and never reports an accepted owner", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const before = structuredClone(storage.values)
    storage.failNextPut = true

    await expect(configured.homeFences.authenticateOrRegister(fence(HOME_A, 0, "a"))).rejects.toThrow(
      /injected durable write failure/,
    )
    expect(storage.values).toEqual(before)
    expect(configured.homeFences.authenticateExisting(fence(HOME_A, 0, "a"))).toEqual({ kind: "refused" })
  })

  test("a valid owner under the wrong key is corruption and cannot be rewritten", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const predecessor = fence(HOME_A, 0, "a")
    expect(await configured.homeFences.authenticateOrRegister(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })
    const [ownerKey, owner] = entryWhoseValue(storage, (value) => value.homeId === HOME_A)
    storage.values.set(ownerKey, { ...owner, homeId: HOME_B })
    const corrupted = structuredClone(storage.values)

    await expect(configured.homeFences.authenticateOrRegister(predecessor)).rejects.toThrow(
      /corrupt Worker home fence/,
    )
    expect(storage.values).toEqual(corrupted)
  })

  test("a corrupt durable owner fails through a write path and remains unchanged", async () => {
    const storage = new FakeTransactionalKv()
    const configured = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configured.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const predecessor = fence(HOME_A, 0, "a")
    const successor = fence(HOME_A, 1, "b")
    expect(await configured.homeFences.authenticateOrRegister(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })

    const [ownerKey, owner] = entryWhoseValue(storage, (value) => value.homeId === HOME_A)
    storage.values.set(ownerKey, { ...owner, unexpected: true })
    const corrupted = structuredClone(storage.values)

    await expect(configured.homeFences.rotate(predecessor, successor)).rejects.toThrow(/corrupt Worker home fence/)
    expect(storage.values).toEqual(corrupted)
  })

  test("reconstruction rejects a rotated predecessor and preserves the successor at the same phone URL", async () => {
    const storage = new FakeTransactionalKv()
    const initialConfiguration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (initialConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const predecessorSecret = "predecessor-secret-long-enough"
    const successorSecret = "successor-secret-long-enough"
    const predecessorSocket = new FakeWorkerHomeSocket()
    const initialCore = workerCore(initialConfiguration)
    const predecessorSession = initialCore.homeOpened(predecessorSocket)
    await within(predecessorSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: predecessorSecret,
    } satisfies RelayControl)), "predecessor authentication")
    const initialGreeting = predecessorSocket.sent.find(
      (control): control is Extract<RelayControl, { t: "hello" }> =>
        !(control instanceof Uint8Array) && control.t === "hello",
    )
    if (initialGreeting === undefined) throw new Error("predecessor was not greeted")
    expect(predecessorSocket.attachment).toBeDefined()

    const predecessorFence: HomeFence = {
      homeId: HOME_A,
      generation: 0,
      secretDigest: await sha256Hex(predecessorSecret),
    }
    const successorFence: HomeFence = {
      homeId: HOME_A,
      generation: 1,
      secretDigest: await sha256Hex(successorSecret),
    }
    expect(await initialConfiguration.homeFences.rotate(predecessorFence, successorFence)).toEqual({
      kind: "accepted",
      fence: successorFence,
    })

    const afterRotation = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (afterRotation.kind !== "fenced") throw new Error("expected reconstructed fenced Worker mode")
    const staleSocket = new FakeWorkerHomeSocket(predecessorSocket.attachment)
    const successorCore = workerCore(afterRotation)
    expect(restoreWorkerHome(successorCore, staleSocket, afterRotation)).toBeUndefined()
    expect(staleSocket.closed).toEqual([{ code: 4403, reason: "stale home attachment" }])
    const awayRequest = new Request(`${initialGreeting.origin}/v1/health`, {
      headers: { "sec-fetch-site": "same-origin" },
    })
    const awayRoute = successorCore.routeOf(awayRequest)
    if (awayRoute === undefined) throw new Error("expected stable absent-home route")
    const away = await within(successorCore.carry(awayRequest, awayRoute, "192.0.2.1"), "home-away response")
    expect(away.status).toBe(502)
    expect(((await away.json()) as { error: { code: string } }).error.code).toBe("home-away")

    const successorSocket = new FakeWorkerHomeSocket()
    const successorSession = successorCore.homeOpened(successorSocket)
    await within(successorSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl)), "successor authentication")
    expect(successorSocket.sent).toContainEqual(initialGreeting)
    expect(successorSocket.attachment).toBeDefined()
    await servePhone(successorCore, successorSession, successorSocket, initialGreeting.origin, "successor live")

    const finalConfiguration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (finalConfiguration.kind !== "fenced") throw new Error("expected final fenced Worker mode")
    const restoredSuccessorSocket = new FakeWorkerHomeSocket(successorSocket.attachment)
    const finalCore = workerCore(finalConfiguration)
    const restoredSuccessor = restoreWorkerHome(finalCore, restoredSuccessorSocket, finalConfiguration)
    if (restoredSuccessor === undefined) throw new Error("successor did not survive reconstruction")
    expect(restoredSuccessorSocket.closed).toEqual([])
    await servePhone(finalCore, restoredSuccessor, restoredSuccessorSocket, initialGreeting.origin, "successor restored")

    const generationTwoSecret = "generation-two-secret-long-enough"
    await within(restoredSuccessor.control(JSON.stringify({
      t: "rotate",
      generation: 2,
      secret: generationTwoSecret,
    } satisfies RelayControl)), "generation-two rotation")
    expect(restoredSuccessorSocket.sent).toContainEqual({ t: "rotated", generation: 2 })
    expect(restoredSuccessorSocket.closed).toEqual([{ code: 4001, reason: "rotated" }])
    const afterSecondRotation = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (afterSecondRotation.kind !== "fenced") throw new Error("expected fenced Worker mode")
    expect(afterSecondRotation.homeFences.authenticateExisting(successorFence)).toEqual({ kind: "refused" })
    const generationTwoFence: HomeFence = {
      homeId: HOME_A,
      generation: 2,
      secretDigest: await sha256Hex(generationTwoSecret),
    }
    expect(afterSecondRotation.homeFences.authenticateExisting(generationTwoFence)).toEqual({
      kind: "accepted",
      fence: generationTwoFence,
    })

    initialCore.stop()
    successorCore.stop()
    finalCore.stop()
  })

  test("ungated A keeps the exact legacy attachment and restores without durable writes", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, undefined)
    const secret = "legacy-a-secret-long-enough"
    const socket = new FakeWorkerHomeSocket()
    const initialCore = workerCore(configuration)
    const initialSession = initialCore.homeOpened(socket)
    await within(initialSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret,
    } satisfies RelayControl)), "legacy A authentication")
    expect(socket.attachment).toEqual({
      id: HOME_A,
      secretDigest: await sha256Hex(secret),
    })
    expect([...storage.values]).toEqual([])
    const greeting = socket.sent.find(
      (control): control is Extract<RelayControl, { t: "hello" }> =>
        !(control instanceof Uint8Array) && control.t === "hello",
    )
    if (greeting === undefined) throw new Error("legacy A was not greeted")
    const code = "AAAA2222"
    const codeDigest = await sha256Hex(code)
    const codeExpiresAt = Date.now() + 60_000
    await within(initialSession.control(JSON.stringify({
      t: "code",
      digest: codeDigest,
      expiresAt: codeExpiresAt,
    } satisfies RelayControl)), "legacy A pairing code")
    expect(socket.attachment).toEqual({
      id: HOME_A,
      secretDigest: await sha256Hex(secret),
      codeDigest,
      codeExpiresAt,
    })

    const restoredConfiguration = configureWorkerHomeFences(storage, undefined)
    const restoredCore = workerCore(restoredConfiguration)
    const restoredSocket = new FakeWorkerHomeSocket(socket.attachment)
    const restored = restoreWorkerHome(restoredCore, restoredSocket, restoredConfiguration)
    if (restored === undefined) throw new Error("legacy A did not restore")
    expect(restoredSocket.attachment).toEqual(socket.attachment)
    expect([...storage.values]).toEqual([])
    await servePhone(restoredCore, restored, restoredSocket, greeting.origin, "legacy A restored")
    const lookup = await within(restoredCore.lookup(new Request("https://relay.test/pair-lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "aaaa-2222" }),
    }), "192.0.2.1"), "legacy A restored pairing lookup")
    expect(lookup.status).toBe(200)
    expect(await lookup.json()).toEqual({ home: HOME_A })

    const forgedGenerationSocket = new FakeWorkerHomeSocket({
      ...(socket.attachment as Record<string, unknown>),
      generation: 7,
    })
    const forgedGenerationCore = workerCore(restoredConfiguration)
    const forcedLegacy = restoreWorkerHome(
      forgedGenerationCore,
      forgedGenerationSocket,
      restoredConfiguration,
    )
    expect(forcedLegacy?.home?.generation).toBe(0)

    initialCore.stop()
    restoredCore.stop()
    forgedGenerationCore.stop()
  })

  test("a gated legacy attachment upgrades only when its exact generation-zero owner already exists", async () => {
    const secret = "legacy-fenced-secret-long-enough"
    const owner: HomeFence = {
      homeId: HOME_A,
      generation: 0,
      secretDigest: await sha256Hex(secret),
    }
    const legacyAttachment = { id: HOME_A, secretDigest: owner.secretDigest }

    const acceptedStorage = new FakeTransactionalKv()
    const acceptedConfiguration = configureWorkerHomeFences(acceptedStorage, WORKER_HOME_FENCE_MODE)
    if (acceptedConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    expect(await acceptedConfiguration.homeFences.authenticateOrRegister(owner)).toEqual({
      kind: "accepted",
      fence: owner,
    })
    const acceptedCore = workerCore(acceptedConfiguration)
    const acceptedSocket = new FakeWorkerHomeSocket(legacyAttachment)
    const restored = restoreWorkerHome(acceptedCore, acceptedSocket, acceptedConfiguration)
    expect(restored?.home?.generation).toBe(0)
    expect(acceptedSocket.attachment).toEqual({
      version: 1,
      homeId: HOME_A,
      generation: 0,
      secretDigest: owner.secretDigest,
    })
    expect(acceptedSocket.closed).toEqual([])

    const generationOne = fence(HOME_A, 1, "b")
    expect(await acceptedConfiguration.homeFences.rotate(owner, generationOne)).toEqual({
      kind: "accepted",
      fence: generationOne,
    })
    const staleLegacyCore = workerCore(acceptedConfiguration)
    const staleLegacySocket = new FakeWorkerHomeSocket(legacyAttachment)
    expect(restoreWorkerHome(staleLegacyCore, staleLegacySocket, acceptedConfiguration)).toBeUndefined()
    expect(staleLegacySocket.closed).toEqual([{ code: 4403, reason: "stale home attachment" }])
    expect(staleLegacyCore.connectedHomes()).toEqual([])

    const missingStorage = new FakeTransactionalKv()
    const missingConfiguration = configureWorkerHomeFences(missingStorage, WORKER_HOME_FENCE_MODE)
    if (missingConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const beforeRestore = structuredClone(missingStorage.values)
    const missingCore = workerCore(missingConfiguration)
    const missingSocket = new FakeWorkerHomeSocket(legacyAttachment)
    expect(restoreWorkerHome(missingCore, missingSocket, missingConfiguration)).toBeUndefined()
    expect(missingSocket.closed).toEqual([{ code: 4403, reason: "stale home attachment" }])
    expect(missingStorage.values).toEqual(beforeRestore)

    acceptedCore.stop()
    staleLegacyCore.stop()
    missingCore.stop()
  })

  test("malformed gated attachments close before they become a route", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configuration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const owner = fence(HOME_A, 0, "a")
    expect(await configuration.homeFences.authenticateOrRegister(owner)).toEqual({
      kind: "accepted",
      fence: owner,
    })
    const malformed: unknown[] = [
      null,
      { version: 2, homeId: HOME_A, generation: 0, secretDigest: owner.secretDigest },
      { version: 1, homeId: HOME_A, generation: 0, secretDigest: owner.secretDigest, unexpected: true },
      { version: 1, homeId: HOME_A, generation: 0, secretDigest: "not-a-digest" },
      { version: 1, homeId: HOME_A, generation: 0, secretDigest: owner.secretDigest, codeExpiresAt: 1 },
    ]

    for (const attachment of malformed) {
      const core = workerCore(configuration)
      const socket = new FakeWorkerHomeSocket(attachment)
      expect(restoreWorkerHome(core, socket, configuration)).toBeUndefined()
      expect(socket.closed).toEqual([{ code: 4401, reason: "invalid home attachment" }])
      expect(core.connectedHomes()).toEqual([])
      core.stop()
    }

    const unreadableCore = workerCore(configuration)
    const unreadableSocket = new FakeWorkerHomeSocket()
    unreadableSocket.failDeserialization = true
    expect(restoreWorkerHome(unreadableCore, unreadableSocket, configuration)).toBeUndefined()
    expect(unreadableSocket.closed).toEqual([{ code: 4401, reason: "invalid home attachment" }])
    expect(unreadableCore.connectedHomes()).toEqual([])
    unreadableCore.stop()
  })

  test("duplicate reconstructed sockets leave one routed successor", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configuration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const secret = "duplicate-home-secret-long-enough"
    const liveCore = workerCore(configuration)
    const liveSocket = new FakeWorkerHomeSocket()
    const liveSession = liveCore.homeOpened(liveSocket)
    await within(liveSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret,
    } satisfies RelayControl)), "duplicate fixture authentication")

    const reconstructedConfiguration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (reconstructedConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const reconstructedCore = workerCore(reconstructedConfiguration)
    const firstSocket = new FakeWorkerHomeSocket(liveSocket.attachment)
    const secondSocket = new FakeWorkerHomeSocket(liveSocket.attachment)
    const first = restoreWorkerHome(reconstructedCore, firstSocket, reconstructedConfiguration)
    const second = restoreWorkerHome(reconstructedCore, secondSocket, reconstructedConfiguration)
    if (first === undefined || second === undefined) throw new Error("expected exact duplicate attachments to restore")
    expect(firstSocket.closed).toEqual([{ code: 4000, reason: "replaced" }])
    expect(secondSocket.closed).toEqual([])
    expect(reconstructedCore.connectedHomes()).toEqual([HOME_A])
    first.closed()
    expect(reconstructedCore.connectedHomes()).toEqual([HOME_A])
    await servePhone(
      reconstructedCore,
      second,
      secondSocket,
      `https://relay.test/h/${HOME_A}`,
      "one reconstructed owner",
    )
    expect(firstSocket.sent.some(
      (control) => !(control instanceof Uint8Array) && control.t === "req",
    )).toBe(false)

    liveCore.stop()
    reconstructedCore.stop()
  })

  test("valid pairing-code state survives fenced attachment reconstruction", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configuration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const socket = new FakeWorkerHomeSocket()
    const initialCore = workerCore(configuration)
    const session = initialCore.homeOpened(socket)
    await within(session.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "pairing-code-secret-long-enough",
    } satisfies RelayControl)), "pairing fixture authentication")
    const code = "AAAA2222"
    const codeDigest = await sha256Hex(code)
    const codeExpiresAt = Date.now() + 60_000
    await within(session.control(JSON.stringify({
      t: "code",
      digest: codeDigest,
      expiresAt: codeExpiresAt,
    } satisfies RelayControl)), "pairing code attachment")
    expect(socket.attachment).toMatchObject({ codeDigest, codeExpiresAt })

    const restoredConfiguration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (restoredConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const restoredCore = workerCore(restoredConfiguration)
    const restoredSocket = new FakeWorkerHomeSocket(socket.attachment)
    expect(restoreWorkerHome(restoredCore, restoredSocket, restoredConfiguration)).toBeDefined()
    const lookup = await within(restoredCore.lookup(new Request("https://relay.test/pair-lookup", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "aaaa-2222" }),
    }), "192.0.2.1"), "restored pairing lookup")
    expect(lookup.status).toBe(200)
    expect(await lookup.json()).toEqual({ home: HOME_A })

    initialCore.stop()
    restoredCore.stop()
  })

  test("attachment serialization failures never leave a live route", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configuration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const failingLiveSocket = new FakeWorkerHomeSocket()
    failingLiveSocket.failSerialization = true
    const liveCore = workerCore(configuration)
    const liveSession = liveCore.homeOpened(failingLiveSocket)
    await within(liveSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "serialization-failure-secret",
    } satisfies RelayControl)), "failing live serialization")
    expect(failingLiveSocket.closed).toEqual([{
      code: 1011,
      reason: "home authentication unavailable",
    }])
    expect(liveCore.connectedHomes()).toEqual([])

    const healthySocket = new FakeWorkerHomeSocket()
    const healthyCore = workerCore(configuration)
    const healthySession = healthyCore.homeOpened(healthySocket)
    await within(healthySession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "serialization-failure-secret",
    } satisfies RelayControl)), "healthy serialization fixture")
    const failingRestoreSocket = new FakeWorkerHomeSocket(healthySocket.attachment)
    failingRestoreSocket.failSerialization = true
    const restoredCore = workerCore(configuration)
    expect(restoreWorkerHome(restoredCore, failingRestoreSocket, configuration)).toBeUndefined()
    expect(failingRestoreSocket.closed).toEqual([{
      code: 1011,
      reason: "home attachment unavailable",
    }])
    expect(restoredCore.connectedHomes()).toEqual([])

    const failingCodeSocket = new FakeWorkerHomeSocket()
    const failingCodeCore = workerCore(configuration)
    const failingCodeSession = failingCodeCore.homeOpened(failingCodeSocket)
    await within(failingCodeSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "serialization-failure-secret",
    } satisfies RelayControl)), "pairing serialization fixture")
    failingCodeSocket.failSerialization = true
    await within(failingCodeSession.control(JSON.stringify({
      t: "code",
      digest: await sha256Hex("AAAA2222"),
      expiresAt: Date.now() + 60_000,
    } satisfies RelayControl)), "failing pairing serialization")
    expect(failingCodeSocket.closed).toContainEqual({
      code: 1011,
      reason: "home attachment unavailable",
    })
    expect(failingCodeCore.connectedHomes()).toEqual([])

    liveCore.stop()
    healthyCore.stop()
    restoredCore.stop()
    failingCodeCore.stop()
  })

  test("corrupt authority encountered during restore closes without mutation or routing", async () => {
    const storage = new FakeTransactionalKv()
    const configuration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (configuration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const liveCore = workerCore(configuration)
    const liveSocket = new FakeWorkerHomeSocket()
    const liveSession = liveCore.homeOpened(liveSocket)
    await within(liveSession.control(JSON.stringify({
      t: "auth",
      hostId: HOME_A,
      secret: "corrupt-restore-secret-long-enough",
    } satisfies RelayControl)), "corrupt restore fixture")
    const [ownerKey, owner] = entryWhoseValue(storage, (value) => value.homeId === HOME_A)
    storage.values.set(ownerKey, { ...owner, unexpected: true })
    const corrupted = structuredClone(storage.values)

    const restoredConfiguration = configureWorkerHomeFences(storage, WORKER_HOME_FENCE_MODE)
    if (restoredConfiguration.kind !== "fenced") throw new Error("expected fenced Worker mode")
    const restoredCore = workerCore(restoredConfiguration)
    const restoredSocket = new FakeWorkerHomeSocket(liveSocket.attachment)
    expect(() => restoreWorkerHome(restoredCore, restoredSocket, restoredConfiguration)).toThrow(
      /corrupt Worker home fence/,
    )
    expect(restoredSocket.closed).toEqual([{
      code: 1011,
      reason: "home authentication unavailable",
    }])
    expect(restoredCore.connectedHomes()).toEqual([])
    expect(storage.values).toEqual(corrupted)

    liveCore.stop()
    restoredCore.stop()
  })
})

describe("Worker durable machine fences", () => {
  test("reconstruction rejects a rotated machine attachment and restores its successor", async () => {
    const storage = new FakeTransactionalKv()
    const machineFences = createWorkerMachineFenceRegistry(storage)
    const installationId = "bcdefghijklmnopqrstuvwxyza"
    const machineRouteId = "cdefghijklmnopqrstuvwxyzab"
    const predecessorSecret = "machine-predecessor-long-enough"
    const successorSecret = "machine-successor-long-enough"
    const predecessor: MachineFence = {
      installationId,
      machineRouteId,
      generation: 0,
      secretDigest: await sha256Hex(predecessorSecret),
    }
    const successor: MachineFence = {
      ...predecessor,
      generation: 1,
      secretDigest: await sha256Hex(successorSecret),
    }
    expect(await machineFences.enroll(predecessor)).toEqual({
      kind: "accepted",
      fence: predecessor,
    })

    const initialCore = createRelayCore({
      publicUrl: "https://relay.test",
      machineFences,
      onMachine: rememberWorkerMachine,
    })
    const predecessorSocket = new FakeWorkerHomeSocket()
    const predecessorSession = initialCore.homeOpened(predecessorSocket)
    await predecessorSession.control(JSON.stringify({
      t: "machine-auth",
      installationId,
      machineRouteId,
      generation: 0,
      secret: predecessorSecret,
    } satisfies RelayControl))
    const greeting = predecessorSocket.sent.find(
      (control): control is Extract<RelayControl, { t: "hello" }> =>
        !(control instanceof Uint8Array) && control.t === "hello",
    )
    if (greeting === undefined) throw new Error("machine predecessor was not greeted")
    expect(predecessorSocket.attachment).toBeDefined()

    await predecessorSession.control(JSON.stringify({
      t: "rotate",
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    expect(predecessorSocket.sent).toContainEqual({
      t: "rotated",
      generation: 1,
    })

    const reconstructedCore = createRelayCore({
      publicUrl: "https://relay.test",
      machineFences,
      onMachine: rememberWorkerMachine,
    })
    const staleSocket = new FakeWorkerHomeSocket(predecessorSocket.attachment)
    expect(
      restoreWorkerMachine(reconstructedCore, staleSocket, machineFences),
    ).toBeUndefined()
    expect(staleSocket.closed).toEqual([{
      code: 4403,
      reason: "stale machine attachment",
    }])

    const successorSocket = new FakeWorkerHomeSocket()
    const successorSession = reconstructedCore.homeOpened(successorSocket)
    await successorSession.control(JSON.stringify({
      t: "machine-auth",
      installationId,
      machineRouteId,
      generation: 1,
      secret: successorSecret,
    } satisfies RelayControl))
    expect(successorSocket.sent).toContainEqual(greeting)
    expect(successorSocket.attachment).toBeDefined()

    const finalCore = createRelayCore({
      publicUrl: "https://relay.test",
      machineFences,
      onMachine: rememberWorkerMachine,
    })
    const restoredSocket = new FakeWorkerHomeSocket(successorSocket.attachment)
    const restored = restoreWorkerMachine(
      finalCore,
      restoredSocket,
      machineFences,
    )
    if (restored === undefined) throw new Error("machine successor did not restore")
    expect(restoredSocket.closed).toEqual([])
    await servePhone(
      finalCore,
      restored,
      restoredSocket,
      greeting.origin,
      "restored machine successor",
    )

    initialCore.stop()
    reconstructedCore.stop()
    finalCore.stop()
  })
})
