import { isLegacyHomeId } from "../../packages/protocol/src/home-id"
import {
  isValidHomeFence,
  sameHomeFence,
  type HomeFence,
  type HomeFenceAuthentication,
  type HomeFenceStore,
} from "./home-fence"
import type { Home, HomeSession, HomeSocket, RelayCore } from "./relay-core"
import {
  createWorkerOwnershipFenceRegistry,
  type WorkerFenceStorage,
} from "./ownership-fence-worker"

export const WORKER_HOME_FENCE_MODE = "durable-object-v1"

const MODE_KEY = "tend:relay:home-fences:mode"
const FENCE_KEY_PREFIX = "tend:relay:home-fence:"
const MIGRATION_KEY = "tend:relay:home-fences:owner-first-v1"
const MIGRATION_BATCH_PREFIX = "tend:relay:home-fences:legacy-batch:v2:"
const MIGRATION_MAX_BYTES = 16 * 1024
const MIGRATION_MAX_OWNERS = 32
const FORMAT_VERSION = 1
const ATTACHMENT_VERSION = 1
const READ_HOME_ATTACHMENT = Symbol("read home attachment")
const CODE_DIGEST_PATTERN = /^[0-9a-f]{64}$/

export type WorkerHomeFenceStorage = WorkerFenceStorage

export type WorkerHomeFenceAuthority = HomeFenceStore & {
  authenticateExisting(candidate: HomeFence): HomeFenceAuthentication
  lookupSync(homeId: string): HomeFence | undefined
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

type HomeFenceMigration =
  | { readonly version: 1; readonly owners: readonly HomeFence[] }
  | { readonly version: 2; readonly batchId: string; readonly owners: readonly HomeFence[] }

const migrationError = (detail: string): Error => new Error(`Worker home migration ${detail}`)

const decodeMigration = (value: unknown): HomeFenceMigration => {
  if (typeof value !== "object" || value === null ||
      !((value as { version?: unknown }).version === 1 ? hasExactKeys(value, ["owners", "version"]) :
        (value as { version?: unknown }).version === 2 && hasExactKeys(value, ["batchId", "owners", "version"]) && typeof (value as { batchId?: unknown }).batchId === "string" && /^[a-z0-9_-]{1,64}$/.test((value as { batchId: string }).batchId)) ||
      !Array.isArray((value as Partial<HomeFenceMigration>).owners)) {
    throw migrationError("manifest is invalid")
  }
  const owners = (value as HomeFenceMigration).owners
  if (owners.length < 1 || owners.length > MIGRATION_MAX_OWNERS) throw migrationError("manifest exceeds its owner bound")
  const ids = new Set<string>()
  const checked = owners.map(owner => {
    if (!isValidHomeFence(owner) || !isLegacyHomeId(owner.homeId) || !hasExactKeys(owner, ["generation", "homeId", "secretDigest"]) || ids.has(owner.homeId)) {
      throw migrationError("manifest has an invalid or duplicate owner")
    }
    ids.add(owner.homeId)
    return { homeId: owner.homeId, generation: owner.generation, secretDigest: owner.secretDigest }
  }).sort((left, right) => left.homeId < right.homeId ? -1 : left.homeId > right.homeId ? 1 : 0)
  return (value as { version: unknown }).version === 1 ? { version: 1, owners: checked } : { version: 2, batchId: (value as { batchId: string }).batchId, owners: checked }
}

const parseMigration = (raw: string): HomeFenceMigration => {
  if (typeof raw !== "string" || raw.length > MIGRATION_MAX_BYTES || new TextEncoder().encode(raw).byteLength > MIGRATION_MAX_BYTES) {
    throw migrationError("manifest exceeds its byte bound")
  }
  let value: unknown
  try { value = JSON.parse(raw) } catch { throw migrationError("manifest is not JSON") }
  return decodeMigration(value)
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

const legacyAttachment = (home: Pick<Home, "id" | "secretDigest" | "codeDigest" | "codeExpiresAt">): Record<string, unknown> => ({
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
    configuration.kind === "fenced" && home.ownerVerified ? durableAttachment(home) : legacyAttachment(home),
  )
}

export const restoreWorkerHome = (
  core: RelayCore,
  socket: WorkerHomeSocket,
  configuration: WorkerHomeFenceConfiguration,
  providedAttachment: unknown | typeof READ_HOME_ATTACHMENT = READ_HOME_ATTACHMENT,
): HomeSession | undefined => {
  let attachment: unknown
  try {
    attachment = providedAttachment === READ_HOME_ATTACHMENT
      ? socket.deserializeAttachment()
      : providedAttachment
  } catch {
    socket.close(4401, "invalid home attachment")
    return undefined
  }
  if (configuration.kind === "unfenced") {
    const legacy = decodeAttachment(attachment)
    if (legacy === undefined || !isLegacyHomeId(legacy.id) || legacy.generation !== 0) {
      socket.close(4401, "auth first")
      return undefined
    }
    return core.adoptHome(socket, legacy)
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
    if (isLegacyHomeId(known.id) && known.generation === 0 && configuration.homeFences.lookupSync(known.id) === undefined) {
      try { socket.serializeAttachment(legacyAttachment(known)) } catch { socket.close(1011, "home attachment unavailable"); return undefined }
      return core.adoptHome(socket, known)
    }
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
  return core.adoptHome(socket, { ...known, ownerVerified: true }, true)
}

const createWorkerHomeFenceAuthority = (
  storage: WorkerHomeFenceStorage,
): WorkerHomeFenceAuthority => {
  const registry = createWorkerOwnershipFenceRegistry<HomeFence>({
    storage,
    storageKey: (fence) => fenceKey(fence.homeId),
    keyOf: (fence) => `home:${fence.homeId}`,
    isValid: isValidHomeFence,
    encode: encodeFence,
    decode: (value, candidate) => decodeFence(value, candidate.homeId),
  })

  return {
    authenticateOrRegister: registry.authenticateOrRegister,
    lookup: homeId => registry.lookup({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
    lookupSync: homeId => registry.lookupSync({ homeId, generation: 0, secretDigest: "0".repeat(64) }),
    rotate: registry.rotate,
    authenticateExisting: registry.authenticateExistingSync,
  }
}

export const configureWorkerHomeFences = (
  storage: WorkerHomeFenceStorage,
  configuredMode: string | undefined,
  configuredMigration?: string,
): WorkerHomeFenceConfiguration => {
  if (configuredMode !== undefined && configuredMode !== WORKER_HOME_FENCE_MODE) {
    throw new Error("unsupported Worker home fence mode")
  }
  const migration = configuredMigration === undefined ? undefined : parseMigration(configuredMigration)
  if (migration !== undefined && configuredMode !== WORKER_HOME_FENCE_MODE) throw migrationError("requires its explicit durable mode")

  const fenced = storage.transactionSync(() => {
    const stored = storage.kv.get<unknown>(MODE_KEY)
    const savedMigration = storage.kv.get<unknown>(MIGRATION_KEY)
    if (stored === undefined) {
      if (savedMigration !== undefined) throw migrationError("manifest has no sticky mode marker")
      if (!storage.kv.list({ prefix: MIGRATION_BATCH_PREFIX, limit: 1 })[Symbol.iterator]().next().done) throw migrationError("batch receipt has no sticky mode marker")
      const existingFence = storage.kv
        .list({ prefix: FENCE_KEY_PREFIX, limit: 1 })
        [Symbol.iterator]()
        .next()
      if (!existingFence.done) {
        throw new Error("Worker home fence authority is missing its mode marker")
      }
      if (configuredMode === undefined) return false
    } else {
      decodeMode(stored)
      if (configuredMode === undefined) throw new Error("durable Worker home fencing cannot be disabled")
    }
    const checkReceipt = (manifest: HomeFenceMigration) => {
      for (const initial of manifest.owners) {
        const row = storage.kv.get<unknown>(fenceKey(initial.homeId))
        if (row === undefined) throw migrationError("owner is missing from its committed receipt")
        let current: HomeFence
        try { current = decodeFence(row, initial.homeId) } catch { throw migrationError("owner evidence is corrupt") }
        if (current.generation < initial.generation || (current.generation === initial.generation && !sameHomeFence(current, initial))) throw migrationError("owner contradicts its committed receipt")
      }
    }
    if (savedMigration !== undefined) {
      const old = decodeMigration(savedMigration)
      if (old.version !== 1) throw migrationError("legacy receipt version is invalid")
      checkReceipt(old)
    }
    for (const [key, value] of storage.kv.list({ prefix: MIGRATION_BATCH_PREFIX })) {
      const batch = decodeMigration(value)
      if (batch.version !== 2 || key !== `${MIGRATION_BATCH_PREFIX}${batch.batchId}`) throw migrationError("batch receipt is corrupt")
      checkReceipt(batch)
    }
    if (migration !== undefined) {
      const receiptKey = migration.version === 1 ? MIGRATION_KEY : `${MIGRATION_BATCH_PREFIX}${migration.batchId}`
      const receipt = storage.kv.get<unknown>(receiptKey)
      if (receipt !== undefined) {
        const committed = decodeMigration(receipt)
        if (JSON.stringify(committed) !== JSON.stringify(migration)) throw migrationError("manifest differs from its committed receipt")
        checkReceipt(committed)
        return true
      }
      // This trusted control-plane import is add-only. Requests and socket
      // attachments never supply owners, and existing authority cannot change.
      const missing: HomeFence[] = []
      for (const owner of migration.owners) {
        const row = storage.kv.get<unknown>(fenceKey(owner.homeId))
        if (row === undefined) { missing.push(owner); continue }
        let current: HomeFence
        try { current = decodeFence(row, owner.homeId) } catch { throw migrationError("owner evidence is corrupt") }
        if (!sameHomeFence(current, owner)) throw migrationError("owner differs from the existing authority")
      }
      for (const owner of missing) storage.kv.put(fenceKey(owner.homeId), encodeFence(owner))
      if (stored === undefined) storage.kv.put(MODE_KEY, { version: FORMAT_VERSION, mode: WORKER_HOME_FENCE_MODE } satisfies StoredMode)
      storage.kv.put(receiptKey, migration)
    } else if (stored === undefined) {
      storage.kv.put(MODE_KEY, { version: FORMAT_VERSION, mode: WORKER_HOME_FENCE_MODE } satisfies StoredMode)
    }
    return true
  })

  return fenced
    ? { kind: "fenced", homeFences: createWorkerHomeFenceAuthority(storage) }
    : { kind: "unfenced" }
}

/** Trusted owner evidence only. It never supplies an admission allowlist. */
export const initializeWorkerHomeFenceMigration = (
  storage: WorkerHomeFenceStorage,
  configuredMode: string | undefined,
  configuredMigration: string,
  allowedHomes: string | undefined,
): string | undefined => {
  configureWorkerHomeFences(storage, configuredMode, configuredMigration)
  return allowedHomes
}
