import { describe, expect, test } from "bun:test"

import type { HomeFence } from "./home-fence"
import {
  configureWorkerHomeFences,
  WORKER_HOME_FENCE_MODE,
  type WorkerHomeFenceStorage,
} from "./worker-home-fence"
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
})
