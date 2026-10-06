import { isHomeId } from "../../../../packages/protocol/src/home-id"

import { lstat, mkdir, readdir, unlink } from "node:fs/promises"
import { dirname, join } from "node:path"

import { isRemoteMachineId } from "./machine-id"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import {
  mintRelayIdentity,
  RELAY_ROUTING_ID_PATTERN,
  RELAY_SECRET_PATTERN,
  type RelayIdentity,
} from "../phone/relay-identity"
import { readStableRegularFile } from "../state/stable-regular-file"
import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { decodeMachineSealBinding, type MachineSealBinding } from "./machine-endpoint"

const DIRECTORY_NAME = "machine-endpoints"
const DOCUMENT_NAME = "ledger-v1.json"
const MAXIMUM_DOCUMENT_BYTES = 256 * 1024
const MAXIMUM_MACHINES = 1_024
const MAXIMUM_INTERRUPTED_WRITES = 64
const TEMPORARY_DOCUMENT =
  /^ledger-v1[.]json[.][0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.]tmp$/

export type MachineEndpointIntent = Readonly<{
  machineId: string
  installationId: string
  machineRouteId: string
  generation: 0
  secret: string
  enrolled: boolean
  /** Last seal observed over the managed channel, retained for an offline phone route. */
  fingerprint?: string
  /** Suppress the saved pin until the ordinary daemon is reproved after a phone cutover. */
  phoneActivationPending?: true
}>

type MachineEndpointDocument = Readonly<{
  version: 1
  installationId: string
  machines: readonly MachineEndpointIntent[]
}>

export type MachineEndpointLedger = {
  entries(): readonly MachineEndpointIntent[]
  ensure(machineId: string): Promise<MachineEndpointIntent>
  confirmEnrollment(
    intent: MachineEndpointIntent,
  ): Promise<MachineEndpointIntent>
  confirmBinding(binding: MachineSealBinding): Promise<MachineEndpointIntent>
  markPhoneActivationPending(machineId: string): Promise<MachineEndpointIntent>
  confirmPhoneActivationReady(binding: MachineSealBinding): Promise<MachineEndpointIntent>
  /** Only the exact inert SSH retreat may call this after proving no marker,
   *  phone files or pin. It cannot erase a verified or unpublished pin. */
  clearPhoneActivationPendingWithoutPin(machineId: string): Promise<MachineEndpointIntent>
}

const refused = (): Error =>
  new Error("The machine endpoint ledger is invalid.")

export const machineEndpointLedgerPath = (stateDirectory: string): string =>
  join(stateDirectory, DIRECTORY_NAME, DOCUMENT_NAME)

const compareCodeUnits = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0

const decodeIntent = (
  value: unknown,
  installationId: string,
): MachineEndpointIntent => {
  if (
    !isRecord(value) ||
    !(hasExactKeys(value, [
      "machineId",
      "installationId",
      "machineRouteId",
      "generation",
      "secret",
      "enrolled",
    ]) || hasExactKeys(value, [
      "machineId", "installationId", "machineRouteId", "generation", "secret", "enrolled", "fingerprint",
    ]) || hasExactKeys(value, [
      "machineId", "installationId", "machineRouteId", "generation", "secret", "enrolled", "phoneActivationPending",
    ]) || hasExactKeys(value, [
      "machineId", "installationId", "machineRouteId", "generation", "secret", "enrolled", "fingerprint", "phoneActivationPending",
    ])) ||
    !isRemoteMachineId(value.machineId) ||
    value.installationId !== installationId ||
    typeof value.machineRouteId !== "string" ||
    !RELAY_ROUTING_ID_PATTERN.test(value.machineRouteId) ||
    value.generation !== 0 ||
    typeof value.secret !== "string" ||
    !RELAY_SECRET_PATTERN.test(value.secret) ||
    typeof value.enrolled !== "boolean" ||
    (value.fingerprint !== undefined && (value.enrolled !== true || typeof value.fingerprint !== "string" || !/^[a-z2-7]{32}$/.test(value.fingerprint))) ||
    (value.phoneActivationPending !== undefined && (value.enrolled !== true || value.phoneActivationPending !== true))
  ) {
    throw refused()
  }
  return value as MachineEndpointIntent
}

const decodeDocument = (
  source: string,
  installationId: string,
): MachineEndpointDocument => {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    throw refused()
  }
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ["version", "installationId", "machines"]) ||
    value.version !== 1 ||
    value.installationId !== installationId ||
    !Array.isArray(value.machines) ||
    value.machines.length > MAXIMUM_MACHINES
  ) {
    throw refused()
  }
  const machines = value.machines.map((entry) =>
    decodeIntent(entry, installationId),
  )
  if (
    new Set(machines.map(({ machineId }) => machineId)).size !==
      machines.length ||
    new Set(machines.map(({ machineRouteId }) => machineRouteId)).size !==
      machines.length
  ) {
    throw refused()
  }
  const ordered = [...machines].sort((left, right) =>
    compareCodeUnits(left.machineId, right.machineId),
  )
  if (
    machines.some(
      (entry, index) => entry.machineId !== ordered[index]!.machineId,
    )
  ) {
    throw refused()
  }
  return { version: 1, installationId, machines: ordered }
}

const encodeDocument = (document: MachineEndpointDocument): string =>
  `${JSON.stringify(document)}\n`

const sameIntent = (
  left: MachineEndpointIntent,
  right: MachineEndpointIntent,
): boolean =>
  left.machineId === right.machineId &&
  left.installationId === right.installationId &&
  left.machineRouteId === right.machineRouteId &&
  left.generation === right.generation &&
  left.secret === right.secret

const cloneIntent = (intent: MachineEndpointIntent): MachineEndpointIntent => ({
  ...intent,
})

export type MachineEndpointLedgerOptions = {
  readonly stateDirectory: string
  readonly installationId: string
  readonly mintIdentity?: () => RelayIdentity
  readonly syncDirectory?: typeof syncOwnerDirectory
  readonly writeDocument?: typeof writeOwnerFile
}

export type MachineEndpointLedgerOwner = Readonly<{
  forInstallation(installationId: string): Promise<MachineEndpointLedger>
}>

/** Create once in the owning daemon and pass this getter to enrollment,
 * activation, recovery and catalog readers. Reopening per call creates
 * independent write queues and can retire another caller's live atomic stage.
 * A refused open stays refused for this owner's lifetime. */
export const createMachineEndpointLedgerOwner = (
  options: Omit<MachineEndpointLedgerOptions, "installationId">,
): MachineEndpointLedgerOwner => {
  const installations = new Map<string, Promise<MachineEndpointLedger>>()
  return {
    forInstallation: installationId => {
      if (!isHomeId(installationId)) return Promise.reject(refused())
      let ledger = installations.get(installationId)
      if (ledger === undefined) {
        ledger = openMachineEndpointLedger({ ...options, installationId })
        installations.set(installationId, ledger)
      }
      return ledger
    },
  }
}

export const openMachineEndpointLedger = async (
  options: MachineEndpointLedgerOptions,
): Promise<MachineEndpointLedger> => {
  if (!isHomeId(options.installationId)) throw refused()
  const path = machineEndpointLedgerPath(options.stateDirectory)
  const directory = dirname(path)
  try {
    await mkdir(directory, { mode: 0o700 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw refused()
  }
  const directoryMetadata = await lstat(directory)
  const uid = process.getuid?.()
  if (
    !directoryMetadata.isDirectory() ||
    directoryMetadata.isSymbolicLink() ||
    (directoryMetadata.mode & 0o777) !== 0o700 ||
    (uid !== undefined && directoryMetadata.uid !== uid)
  ) {
    throw refused()
  }
  const syncDirectory = options.syncDirectory ?? syncOwnerDirectory
  try {
    await syncDirectory(dirname(directory))
  } catch {
    throw refused()
  }

  const names = await readdir(directory)
  const unexpected = names.filter(
    (name) => name !== DOCUMENT_NAME && !TEMPORARY_DOCUMENT.test(name),
  )
  const interrupted = names.filter((name) => TEMPORARY_DOCUMENT.test(name))
  if (
    unexpected.length > 0 ||
    interrupted.length > MAXIMUM_INTERRUPTED_WRITES
  ) {
    throw refused()
  }
  if (interrupted.length > 0) {
    try {
      for (const name of interrupted) await unlink(join(directory, name))
      await syncDirectory(directory)
    } catch {
      throw refused()
    }
  }

  const readDocument = async (): Promise<MachineEndpointDocument | undefined> => {
    try {
      await lstat(path)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined
      throw refused()
    }
    const bytes = await readStableRegularFile({
      path,
      maximumSize: MAXIMUM_DOCUMENT_BYTES,
      accepts: (metadata) =>
        (metadata.mode & 0o777) === 0o600 &&
        metadata.nlink === 1 &&
        (uid === undefined || metadata.uid === uid),
      refused,
    })
    return decodeDocument(
      new TextDecoder().decode(bytes),
      options.installationId,
    )
  }

  let document =
    (await readDocument()) ?? {
      version: 1 as const,
      installationId: options.installationId,
      machines: [],
    }
  let poisoned = false
  const assertUsable = (): void => {
    if (poisoned) throw refused()
  }
  let writes: Promise<void> = Promise.resolve()
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const running = writes.then(operation)
    writes = running.then(
      () => undefined,
      () => undefined,
    )
    return running
  }
  const persist = async (next: MachineEndpointDocument): Promise<void> => {
    const contents = encodeDocument(next)
    if (Buffer.byteLength(contents) > MAXIMUM_DOCUMENT_BYTES) throw refused()
    try {
      await (options.writeDocument ?? writeOwnerFile)(path, contents, 0o600)
    } catch (error) {
      let standing: MachineEndpointDocument | undefined
      try {
        standing = await readDocument()
      } catch {
        poisoned = true
        throw error
      }
      if (standing === undefined || encodeDocument(standing) !== contents) {
        poisoned = true
        throw error
      }
      try {
        await syncDirectory(directory)
      } catch {
        poisoned = true
        throw error
      }
    }
    document = next
  }

  return {
    entries: () => document.machines.map(cloneIntent),
    ensure: (machineId) => serialize(async () => {
      assertUsable()
      if (!isRemoteMachineId(machineId)) throw refused()
      const existing = document.machines.find(
        (candidate) => candidate.machineId === machineId,
      )
      if (existing !== undefined) return cloneIntent(existing)
      if (document.machines.length >= MAXIMUM_MACHINES) throw refused()
      const identity = (options.mintIdentity ?? mintRelayIdentity)()
      if (
        !RELAY_ROUTING_ID_PATTERN.test(identity.id) ||
        !RELAY_SECRET_PATTERN.test(identity.secret) ||
        document.machines.some(
          (candidate) => candidate.machineRouteId === identity.id,
        )
      ) {
        throw refused()
      }
      const created: MachineEndpointIntent = {
        machineId,
        installationId: options.installationId,
        machineRouteId: identity.id,
        generation: 0,
        secret: identity.secret,
        enrolled: false,
      }
      const next: MachineEndpointDocument = {
        ...document,
        machines: [...document.machines, created].sort((left, right) =>
          compareCodeUnits(left.machineId, right.machineId),
        ),
      }
      await persist(next)
      return cloneIntent(created)
    }),
    confirmEnrollment: (intent) => serialize(async () => {
      assertUsable()
      const existing = document.machines.find(
        (candidate) => candidate.machineId === intent.machineId,
      )
      if (existing === undefined || !sameIntent(existing, intent)) {
        throw refused()
      }
      if (existing.enrolled) return cloneIntent(existing)
      const enrolled: MachineEndpointIntent = { ...existing, enrolled: true }
      await persist({
        ...document,
        machines: document.machines.map((candidate) =>
          candidate.machineId === enrolled.machineId ? enrolled : candidate,
        ),
      })
      return cloneIntent(enrolled)
    }),
    confirmBinding: (binding) => serialize(async () => {
      assertUsable()
      const existing = document.machines.find(candidate => candidate.machineId === binding.machineId)
      if (existing === undefined || !existing.enrolled || binding.installationId !== options.installationId ||
          binding.machineRouteId !== existing.machineRouteId || decodeMachineSealBinding(binding, {
            version: 1, machineId: existing.machineId, installationId: existing.installationId, machineRouteId: existing.machineRouteId,
          }) === undefined) throw refused()
      if (existing.fingerprint === binding.fingerprint) return cloneIntent(existing)
      const updated: MachineEndpointIntent = { ...existing, fingerprint: binding.fingerprint }
      await persist({ ...document, machines: document.machines.map(candidate => candidate.machineId === updated.machineId ? updated : candidate) })
      return cloneIntent(updated)
    }),
    markPhoneActivationPending: machineId => serialize(async () => {
      assertUsable()
      const existing = document.machines.find(candidate => candidate.machineId === machineId)
      if (existing === undefined || !existing.enrolled || !isRemoteMachineId(machineId)) throw refused()
      if (existing.phoneActivationPending === true) return cloneIntent(existing)
      const pending: MachineEndpointIntent = { ...existing, phoneActivationPending: true }
      await persist({ ...document, machines: document.machines.map(candidate => candidate.machineId === machineId ? pending : candidate) })
      return cloneIntent(pending)
    }),
    confirmPhoneActivationReady: binding => serialize(async () => {
      assertUsable()
      const existing = document.machines.find(candidate => candidate.machineId === binding.machineId)
      if (existing === undefined || existing.phoneActivationPending !== true || !existing.enrolled ||
          existing.fingerprint !== binding.fingerprint ||
          decodeMachineSealBinding(binding, { version: 1, machineId: existing.machineId,
            installationId: existing.installationId, machineRouteId: existing.machineRouteId }) === undefined) throw refused()
      const { phoneActivationPending: _pending, ...ready } = existing
      await persist({ ...document, machines: document.machines.map(candidate => candidate.machineId === ready.machineId ? ready : candidate) })
      return cloneIntent(ready)
    }),
    clearPhoneActivationPendingWithoutPin: machineId => serialize(async () => {
      assertUsable()
      const existing = document.machines.find(candidate => candidate.machineId === machineId)
      if (existing === undefined || !existing.enrolled || existing.phoneActivationPending !== true ||
          existing.fingerprint !== undefined || !isRemoteMachineId(machineId)) throw refused()
      const { phoneActivationPending: _pending, ...retreated } = existing
      await persist({ ...document, machines: document.machines.map(candidate => candidate.machineId === machineId ? retreated : candidate) })
      return cloneIntent(retreated)
    }),
  }
}
