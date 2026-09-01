import {
  isImmediateHomeFenceSuccessor,
  isValidHomeFence,
  sameHomeFence,
  type HomeFence,
  type HomeFenceAuthentication,
  type HomeFenceStore,
} from "./home-fence"
import type { Home, HomeSession, HomeSocket, RelayCore } from "./relay-core"

export const WORKER_HOME_FENCE_MODE = "durable-object-v1"

const MODE_KEY = "tend:relay:home-fences:mode"
const FENCE_KEY_PREFIX = "tend:relay:home-fence:"
const FORMAT_VERSION = 1
const ATTACHMENT_VERSION = 1
const CODE_DIGEST_PATTERN = /^[0-9a-f]{64}$/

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

export type WorkerHomeSocket = HomeSocket & {
  serializeAttachment(value: unknown): void
  deserializeAttachment(): unknown
}

type KnownWorkerHome = {
  readonly id: string
  readonly generation: number
  readonly secretDigest: string
  readonly codeDigest?: string
  readonly codeExpiresAt?: number
}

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

const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)

const decodeAttachment = (value: unknown): KnownWorkerHome | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const durable = hasOwn(value, "version")
  const hasCodeDigest = hasOwn(value, "codeDigest")
  const hasCodeExpiresAt = hasOwn(value, "codeExpiresAt")
  const expectedKeys = [
    ...(durable ? ["generation", "homeId", "secretDigest", "version"] : ["id", "secretDigest"]),
    ...(hasCodeDigest ? ["codeDigest"] : []),
    ...(hasCodeExpiresAt ? ["codeExpiresAt"] : []),
  ].sort()
  if (!hasExactKeys(value, expectedKeys)) return undefined

  const attachment = value as Record<string, unknown>
  if (durable && attachment.version !== ATTACHMENT_VERSION) return undefined
  if (
    hasCodeDigest &&
    (typeof attachment.codeDigest !== "string" || !CODE_DIGEST_PATTERN.test(attachment.codeDigest))
  ) return undefined
  if (
    hasCodeExpiresAt &&
    (!hasCodeDigest ||
      typeof attachment.codeExpiresAt !== "number" ||
      !Number.isSafeInteger(attachment.codeExpiresAt) ||
      attachment.codeExpiresAt < 0)
  ) return undefined

  const candidate: HomeFence = {
    homeId: durable ? attachment.homeId as string : attachment.id as string,
    generation: durable ? attachment.generation as number : 0,
    secretDigest: attachment.secretDigest as string,
  }
  if (!isValidHomeFence(candidate)) return undefined
  return {
    id: candidate.homeId,
    generation: candidate.generation,
    secretDigest: candidate.secretDigest,
    ...(hasCodeDigest ? { codeDigest: attachment.codeDigest as string } : {}),
    ...(hasCodeExpiresAt ? { codeExpiresAt: attachment.codeExpiresAt as number } : {}),
  }
}

const durableAttachment = (home: KnownWorkerHome): Record<string, unknown> => ({
  version: ATTACHMENT_VERSION,
  homeId: home.id,
  generation: home.generation,
  secretDigest: home.secretDigest,
  ...(home.codeDigest === undefined ? {} : { codeDigest: home.codeDigest }),
  ...(home.codeExpiresAt === undefined ? {} : { codeExpiresAt: home.codeExpiresAt }),
})

const legacyAttachment = (home: Home): Record<string, unknown> => ({
  id: home.id,
  secretDigest: home.secretDigest,
  ...(home.codeDigest === undefined ? {} : { codeDigest: home.codeDigest }),
  ...(home.codeExpiresAt === undefined ? {} : { codeExpiresAt: home.codeExpiresAt }),
})

export const rememberWorkerHome = (
  home: Home,
  configuration: WorkerHomeFenceConfiguration,
): void => {
  const socket = home.socket as WorkerHomeSocket
  socket.serializeAttachment(
    configuration.kind === "fenced" ? durableAttachment(home) : legacyAttachment(home),
  )
}

export const restoreWorkerHome = (
  core: RelayCore,
  socket: WorkerHomeSocket,
  configuration: WorkerHomeFenceConfiguration,
): HomeSession | undefined => {
  let attachment: unknown
  try {
    attachment = socket.deserializeAttachment()
  } catch {
    socket.close(4401, "invalid home attachment")
    return undefined
  }
  if (configuration.kind === "unfenced") {
    if (attachment === null || attachment === undefined) {
      socket.close(4401, "auth first")
      return undefined
    }
    const legacy = attachment as {
      id: string
      secretDigest: string
      codeDigest?: string
      codeExpiresAt?: number
    }
    return core.adoptHome(socket, { ...legacy, generation: 0 })
  }

  const known = decodeAttachment(attachment)
  if (known === undefined) {
    socket.close(4401, "invalid home attachment")
    return undefined
  }
  const candidate: HomeFence = {
    homeId: known.id,
    generation: known.generation,
    secretDigest: known.secretDigest,
  }
  let authenticated: HomeFenceAuthentication
  try {
    authenticated = configuration.homeFences.authenticateExisting(candidate)
  } catch (error) {
    socket.close(1011, "home authentication unavailable")
    throw error
  }
  if (authenticated.kind === "refused") {
    socket.close(4403, "stale home attachment")
    return undefined
  }
  if (!sameHomeFence(authenticated.fence, candidate)) {
    socket.close(1011, "home authentication unavailable")
    throw new Error("Worker home fence authority returned a different owner")
  }
  try {
    socket.serializeAttachment(durableAttachment(known))
  } catch {
    socket.close(1011, "home attachment unavailable")
    return undefined
  }
  return core.adoptHome(socket, known, true)
}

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
