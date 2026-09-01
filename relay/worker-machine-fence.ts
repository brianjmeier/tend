/** Durable Object machine tuple authority and hibernation attachments. */

import {
  isValidMachineFence,
  machineFenceKey,
  type MachineFence,
  type MachineFenceAuthentication,
  type MachineFenceRegistry,
} from "./machine-fence"
import { sameOwnershipFence } from "./ownership-fence"
import {
  createWorkerOwnershipFenceRegistry,
  type WorkerFenceStorage,
} from "./ownership-fence-worker"
import type { Home, HomeSession, RelayCore } from "./relay-core"
import type { WorkerHomeSocket } from "./worker-home-fence"

const FENCE_KEY_PREFIX = "tend:relay:machine-fence:"
const FORMAT_VERSION = 1
const ATTACHMENT_VERSION = 1
const READ_ATTACHMENT = Symbol("read machine attachment")

type StoredMachineFence = MachineFence & {
  readonly version: typeof FORMAT_VERSION
}

type KnownWorkerMachine = MachineFence & {
  readonly kind: "machine"
  readonly version: typeof ATTACHMENT_VERSION
}

export type WorkerMachineFenceRegistry = MachineFenceRegistry & {
  authenticateExistingSync(
    candidate: MachineFence,
  ): MachineFenceAuthentication
}

const hasExactKeys = (value: object, expected: readonly string[]): boolean => {
  const actual = Object.keys(value).sort()
  return actual.length === expected.length &&
    actual.every((key, index) => key === expected[index])
}

const storageKey = (fence: Pick<
  MachineFence,
  "installationId" | "machineRouteId"
>): string =>
  `${FENCE_KEY_PREFIX}${fence.installationId}:${fence.machineRouteId}`

const encodeFence = (fence: MachineFence): StoredMachineFence => ({
  version: FORMAT_VERSION,
  installationId: fence.installationId,
  machineRouteId: fence.machineRouteId,
  generation: fence.generation,
  secretDigest: fence.secretDigest,
})

const decodeFence = (
  value: unknown,
  candidate: MachineFence,
): MachineFence => {
  if (
    typeof value !== "object" ||
    value === null ||
    !hasExactKeys(value, [
      "generation",
      "installationId",
      "machineRouteId",
      "secretDigest",
      "version",
    ]) ||
    (value as Partial<StoredMachineFence>).version !== FORMAT_VERSION
  ) {
    throw new Error("corrupt Worker machine fence")
  }
  const stored = value as StoredMachineFence
  const fence: MachineFence = {
    installationId: stored.installationId,
    machineRouteId: stored.machineRouteId,
    generation: stored.generation,
    secretDigest: stored.secretDigest,
  }
  if (
    !isValidMachineFence(fence) ||
    machineFenceKey(fence) !== machineFenceKey(candidate)
  ) {
    throw new Error("corrupt Worker machine fence")
  }
  return fence
}

export const createWorkerMachineFenceRegistry = (
  storage: WorkerFenceStorage,
): WorkerMachineFenceRegistry => {
  const registry = createWorkerOwnershipFenceRegistry<MachineFence>({
    storage,
    storageKey,
    keyOf: machineFenceKey,
    isValid: isValidMachineFence,
    encode: encodeFence,
    decode: decodeFence,
  })
  return {
    enroll: registry.enroll,
    authenticateExisting: registry.authenticateExisting,
    authenticateExistingSync: registry.authenticateExistingSync,
    rotate: registry.rotate,
  }
}

const attachment = (machine: Home): KnownWorkerMachine => {
  if (machine.identity.kind !== "machine") {
    throw new Error("legacy home cannot use a machine attachment")
  }
  return {
    version: ATTACHMENT_VERSION,
    kind: "machine",
    installationId: machine.identity.installationId,
    machineRouteId: machine.identity.machineRouteId,
    generation: machine.generation,
    secretDigest: machine.secretDigest,
  }
}

const decodeAttachment = (value: unknown): KnownWorkerMachine | undefined => {
  if (
    typeof value !== "object" ||
    value === null ||
    !hasExactKeys(value, [
      "generation",
      "installationId",
      "kind",
      "machineRouteId",
      "secretDigest",
      "version",
    ])
  ) return undefined
  const candidate = value as Partial<KnownWorkerMachine>
  if (
    candidate.version !== ATTACHMENT_VERSION ||
    candidate.kind !== "machine"
  ) return undefined
  const fence: MachineFence = {
    installationId: candidate.installationId as string,
    machineRouteId: candidate.machineRouteId as string,
    generation: candidate.generation as number,
    secretDigest: candidate.secretDigest as string,
  }
  return isValidMachineFence(fence)
    ? { version: ATTACHMENT_VERSION, kind: "machine", ...fence }
    : undefined
}

/** Classify by claimed endpoint kind before validation. This intentionally
 * catches malformed machine data so it cannot fall through to legacy restore. */
export const claimsWorkerMachineAttachment = (value: unknown): boolean =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "machine"

export const rememberWorkerMachine = (machine: Home): void => {
  const socket = machine.socket as WorkerHomeSocket
  socket.serializeAttachment(attachment(machine))
}

export const restoreWorkerMachine = (
  core: RelayCore,
  socket: WorkerHomeSocket,
  registry: WorkerMachineFenceRegistry,
  providedAttachment: unknown | typeof READ_ATTACHMENT = READ_ATTACHMENT,
): HomeSession | undefined => {
  let value: unknown
  try {
    value = providedAttachment === READ_ATTACHMENT
      ? socket.deserializeAttachment()
      : providedAttachment
  } catch {
    socket.close(4401, "invalid machine attachment")
    return undefined
  }
  const known = decodeAttachment(value)
  if (known === undefined) {
    socket.close(4401, "invalid machine attachment")
    return undefined
  }
  const candidate: MachineFence = {
    installationId: known.installationId,
    machineRouteId: known.machineRouteId,
    generation: known.generation,
    secretDigest: known.secretDigest,
  }
  let authenticated: MachineFenceAuthentication
  try {
    authenticated = registry.authenticateExistingSync(candidate)
  } catch (error) {
    socket.close(1011, "machine authentication unavailable")
    throw error
  }
  if (authenticated.kind === "refused") {
    socket.close(4403, "stale machine attachment")
    return undefined
  }
  if (!sameOwnershipFence(authenticated.fence, candidate, machineFenceKey)) {
    socket.close(1011, "machine authentication unavailable")
    throw new Error("Worker machine authority returned a different owner")
  }
  try {
    socket.serializeAttachment(known)
  } catch {
    socket.close(1011, "machine attachment unavailable")
    return undefined
  }
  return core.adoptMachine(socket, candidate, true)
}
