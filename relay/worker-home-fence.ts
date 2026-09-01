import {
  isImmediateHomeFenceSuccessor,
  isValidHomeFence,
  sameHomeFence,
  type HomeFence,
  type HomeFenceAuthentication,
  type HomeFenceStore,
} from "./home-fence"

export const WORKER_HOME_FENCE_MODE = "durable-object-v1"

const MODE_KEY = "tend:relay:home-fences:mode"
const FENCE_KEY_PREFIX = "tend:relay:home-fence:"
const FORMAT_VERSION = 1

export type WorkerHomeFenceStorage = {
  readonly kv: {
    get<T = unknown>(key: string): T | undefined
    put(key: string, value: unknown): void
    list<T = unknown>(options?: { prefix?: string; limit?: number }): Iterable<readonly [string, T]>
  }
  transactionSync<T>(callback: () => T): T
}

export type WorkerHomeFenceAuthority = HomeFenceStore & {
  authenticateExisting(candidate: HomeFence): HomeFenceAuthentication
}

export type WorkerHomeFenceConfiguration =
  | { readonly kind: "unfenced" }
  | { readonly kind: "fenced"; readonly homeFences: WorkerHomeFenceAuthority }

type StoredMode = {
  readonly version: typeof FORMAT_VERSION
  readonly mode: typeof WORKER_HOME_FENCE_MODE
}

type StoredHomeFence = HomeFence & {
  readonly version: typeof FORMAT_VERSION
}

const hasExactKeys = (value: object, expected: readonly string[]): boolean => {
  const actual = Object.keys(value).sort()
  return actual.length === expected.length && actual.every((key, index) => key === expected[index])
}

const decodeMode = (value: unknown): StoredMode => {
  if (
    typeof value !== "object" ||
    value === null ||
    !hasExactKeys(value, ["mode", "version"]) ||
    (value as Partial<StoredMode>).version !== FORMAT_VERSION ||
    (value as Partial<StoredMode>).mode !== WORKER_HOME_FENCE_MODE
  ) {
    throw new Error("corrupt Worker home fence mode marker")
  }
  return value as StoredMode
}

const decodeFence = (value: unknown, expectedHomeId: string): HomeFence => {
  if (
    typeof value !== "object" ||
    value === null ||
    !hasExactKeys(value, ["generation", "homeId", "secretDigest", "version"]) ||
    (value as Partial<StoredHomeFence>).version !== FORMAT_VERSION
  ) {
    throw new Error("corrupt Worker home fence")
  }
  const stored = value as StoredHomeFence
  const fence = {
    homeId: stored.homeId,
    generation: stored.generation,
    secretDigest: stored.secretDigest,
  }
  if (!isValidHomeFence(fence) || fence.homeId !== expectedHomeId) {
    throw new Error("corrupt Worker home fence")
  }
  return fence
}

const encodeFence = (fence: HomeFence): StoredHomeFence => ({
  version: FORMAT_VERSION,
  homeId: fence.homeId,
  generation: fence.generation,
  secretDigest: fence.secretDigest,
})

const fenceKey = (homeId: string): string => `${FENCE_KEY_PREFIX}${homeId}`

const createWorkerHomeFenceAuthority = (
  storage: WorkerHomeFenceStorage,
): WorkerHomeFenceAuthority => {
  const authenticateExisting = (candidate: HomeFence): HomeFenceAuthentication => {
    if (!isValidHomeFence(candidate)) return { kind: "refused" }
    const stored = storage.kv.get<unknown>(fenceKey(candidate.homeId))
    if (stored === undefined) return { kind: "refused" }
    const standing = decodeFence(stored, candidate.homeId)
    return sameHomeFence(standing, candidate)
      ? { kind: "accepted", fence: standing }
      : { kind: "refused" }
  }

  return {
    authenticateOrRegister: async (candidate) => {
      if (!isValidHomeFence(candidate)) return { kind: "refused" }
      return storage.transactionSync(() => {
        const key = fenceKey(candidate.homeId)
        const stored = storage.kv.get<unknown>(key)
        if (stored === undefined) {
          if (candidate.generation !== 0) return { kind: "refused" }
          storage.kv.put(key, encodeFence(candidate))
          return { kind: "accepted", fence: { ...candidate } }
        }
        const standing = decodeFence(stored, candidate.homeId)
        return sameHomeFence(standing, candidate)
          ? { kind: "accepted", fence: standing }
          : { kind: "refused" }
      })
    },
    rotate: async (current, successor) => {
      if (
        !isValidHomeFence(current) ||
        !isValidHomeFence(successor) ||
        !isImmediateHomeFenceSuccessor(current, successor)
      ) {
        return { kind: "refused" }
      }
      return storage.transactionSync(() => {
        const key = fenceKey(current.homeId)
        const stored = storage.kv.get<unknown>(key)
        if (stored === undefined) return { kind: "refused" }
        const standing = decodeFence(stored, current.homeId)
        if (sameHomeFence(standing, successor)) {
          return { kind: "accepted", fence: standing }
        }
        if (!sameHomeFence(standing, current)) return { kind: "refused" }
        storage.kv.put(key, encodeFence(successor))
        return { kind: "accepted", fence: { ...successor } }
      })
    },
    authenticateExisting,
  }
}

export const configureWorkerHomeFences = (
  storage: WorkerHomeFenceStorage,
  configuredMode: string | undefined,
): WorkerHomeFenceConfiguration => {
  if (configuredMode !== undefined && configuredMode !== WORKER_HOME_FENCE_MODE) {
    throw new Error("unsupported Worker home fence mode")
  }

  const fenced = storage.transactionSync(() => {
    const stored = storage.kv.get<unknown>(MODE_KEY)
    if (stored === undefined) {
      const existingFence = storage.kv
        .list({ prefix: FENCE_KEY_PREFIX, limit: 1 })
        [Symbol.iterator]()
        .next()
      if (!existingFence.done) {
        throw new Error("Worker home fence authority is missing its mode marker")
      }
      if (configuredMode === undefined) return false
      storage.kv.put(MODE_KEY, {
        version: FORMAT_VERSION,
        mode: WORKER_HOME_FENCE_MODE,
      } satisfies StoredMode)
      return true
    }
    decodeMode(stored)
    if (configuredMode === undefined) {
      throw new Error("durable Worker home fencing cannot be disabled")
    }
    return true
  })

  return fenced
    ? { kind: "fenced", homeFences: createWorkerHomeFenceAuthority(storage) }
    : { kind: "unfenced" }
}
