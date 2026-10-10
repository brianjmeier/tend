
import {
  lstat,
  mkdir,
  open,
  readdir,
  rename,
  unlink,
} from "node:fs/promises"
import { constants } from "node:fs"
import { join } from "node:path"

import { hasExactKeys, isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { STREAM_BOARD_MAX_BYTES } from "../../../../packages/protocol/src/stream-objects"
import { decodeSnapshot } from "../transport/daemon-channel-client"
import type { WireSnapshot } from "../state/state-document"
import { decodeRemoteOwnershipLedger, invalidLedger, REMOTE_OWNERSHIP_FILENAME, type RemoteStationOwnership } from "./remote-ownership-format"

const MAXIMUM_LEDGER_BYTES = 512 * 1024
const MAXIMUM_INTERRUPTED_WRITES = 64
const TEMPORARY = /^\.remote-(station-ownership|machine-snapshot)-[0-9]+-[0-9a-f-]{36}\.tmp$/
const RETAINED_SNAPSHOT_ENVELOPE_BYTES = 4 * 1024

const retainedSnapshotName = (machineId: string): string =>
  `remote-machine-snapshot-${new Bun.CryptoHasher("sha256").update(machineId).digest("hex")}.retained`

export type OwnershipFilesystem = {
  readonly open: typeof open
}
const nodeFilesystem: OwnershipFilesystem = { open }

const removeIfPresent = async (path: string): Promise<void> => {
  try {
    await unlink(path)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
  }
}

const readLedgerFile = async (
  files: OwnershipFilesystem,
  path: string,
  uid: number | undefined,
  maximumBytes: number,
): Promise<string> => {
  let file: Awaited<ReturnType<typeof open>> | undefined
  try {
    file = await files.open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const before = await file.stat()
    if (
      !before.isFile() ||
      before.size > maximumBytes ||
      (before.mode & 0o077) !== 0 ||
      (uid !== undefined && before.uid !== uid)
    ) {
      invalidLedger()
    }
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.byteLength) {
      const read = await file.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      )
      if (read.bytesRead === 0) invalidLedger()
      offset += read.bytesRead
    }
    const overflow = Buffer.alloc(1)
    const extra = await file.read(overflow, 0, 1, bytes.byteLength)
    const after = await file.stat()
    const standing = await lstat(path)
    if (
      extra.bytesRead !== 0 ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.uid !== before.uid ||
      after.mode !== before.mode ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      standing.isSymbolicLink() ||
      !standing.isFile() ||
      standing.dev !== after.dev ||
      standing.ino !== after.ino ||
      standing.uid !== after.uid ||
      standing.mode !== after.mode ||
      standing.size !== after.size ||
      standing.mtimeMs !== after.mtimeMs ||
      standing.ctimeMs !== after.ctimeMs
    ) {
      invalidLedger()
    }
    return bytes.toString("utf8")
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") throw error
    return invalidLedger()
  } finally {
    await file?.close().catch(() => undefined)
  }
}

export type RemoteOwnershipLedger = {
  readonly entries: readonly RemoteStationOwnership[]
  readonly retained: ReadonlyMap<string, WireSnapshot>
  replace(entries: readonly RemoteStationOwnership[]): Promise<void>
  retain(machineId: string, snapshot: WireSnapshot): Promise<void>
}

const decodeRetainedSnapshot = (machineId: string, source: string): WireSnapshot => {
  const value: unknown = JSON.parse(source)
  if (!isRecord(value) || !hasExactKeys(value, ["version", "machineId", "snapshot"]) || value.version !== 1 || value.machineId !== machineId) {
    throw new Error("The retained machine snapshot is invalid.")
  }
  return decodeSnapshot(value.snapshot)
}

export const openRemoteOwnershipLedger = async (options: {
  readonly stateDirectory: string
  readonly randomId: () => string
  readonly filesystem?: Partial<OwnershipFilesystem>
}): Promise<RemoteOwnershipLedger> => {
  const files: OwnershipFilesystem = { ...nodeFilesystem, ...options.filesystem }
  await mkdir(options.stateDirectory, { recursive: true, mode: 0o700 })
  const directoryStats = await lstat(options.stateDirectory)
  const uid = process.getuid?.()
  if (
    !directoryStats.isDirectory() ||
    (directoryStats.mode & 0o077) !== 0 ||
    (uid !== undefined && directoryStats.uid !== uid)
  ) {
    throw new Error("The remote station ownership directory is not private.")
  }
  const syncDirectory = async (): Promise<void> => {
    const directory = await files.open(options.stateDirectory, "r")
    try {
      await directory.sync()
    } finally {
      await directory.close()
    }
  }
  const interrupted = (await readdir(options.stateDirectory))
    .filter((name) => TEMPORARY.test(name))
    .sort((left, right) => left.localeCompare(right))
  if (interrupted.length > MAXIMUM_INTERRUPTED_WRITES) {
    throw new Error("Too many interrupted remote ownership writes remain.")
  }
  await Promise.all(
    interrupted.map((name) => removeIfPresent(join(options.stateDirectory, name))),
  )
  const path = join(options.stateDirectory, REMOTE_OWNERSHIP_FILENAME)
  let entries: RemoteStationOwnership[] = []
  let ledgerPresent = true
  try {
    entries = decodeRemoteOwnershipLedger(await readLedgerFile(files, path, uid, MAXIMUM_LEDGER_BYTES))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    ledgerPresent = false
  }
  const readRetained = async (machineId: string): Promise<WireSnapshot | undefined> => {
    try {
      const path = join(options.stateDirectory, retainedSnapshotName(machineId))
      return decodeRetainedSnapshot(machineId, await readLedgerFile(files, path, uid, STREAM_BOARD_MAX_BYTES + RETAINED_SNAPSHOT_ENVELOPE_BYTES))
    } catch {
      return undefined
    }
  }
  const retained = new Map<string, WireSnapshot>()
  for (const machineId of new Set(entries.map((entry) => entry.machineId))) {
    const snapshot = await readRetained(machineId)
    if (snapshot !== undefined) retained.set(machineId, snapshot)
  }

  return {
    entries,
    retained,
    retain: async (machineId, snapshot) => {
      if (!entries.some((entry) => entry.machineId === machineId)) return
      const payload = JSON.stringify({ version: 1, machineId, snapshot })
      if (Buffer.byteLength(payload) > STREAM_BOARD_MAX_BYTES + RETAINED_SNAPSHOT_ENVELOPE_BYTES) return
      const temporary = join(
        options.stateDirectory,
        `.remote-machine-snapshot-${process.pid}-${options.randomId()}.tmp`,
      )
      let installed = false
      try {
        const file = await files.open(temporary, "wx", 0o600)
        try {
          await file.writeFile(payload, "utf8")
          await file.sync()
        } finally {
          await file.close()
        }
        await rename(temporary, join(options.stateDirectory, retainedSnapshotName(machineId)))
        installed = true
      } finally {
        if (!installed) await removeIfPresent(temporary)
      }
    },
    replace: async (nextEntries) => {
      const previousEntries = entries
      const previousLedgerPresent = ledgerPresent
      const ordered = decodeRemoteOwnershipLedger(
        JSON.stringify({ version: 1, stations: nextEntries }),
      ).sort((left, right) =>
        left.stationId.localeCompare(right.stationId),
      )
      const payload = `${JSON.stringify({ version: 1, stations: ordered })}\n`
      if (Buffer.byteLength(payload) > MAXIMUM_LEDGER_BYTES) invalidLedger()
      const temporary = join(
        options.stateDirectory,
        `.remote-station-ownership-${process.pid}-${options.randomId()}.tmp`,
      )
      let installed = false
      try {
        const file = await files.open(temporary, "wx", 0o600)
        try {
          await file.writeFile(payload, "utf8")
          await file.sync()
        } finally {
          await file.close()
        }
        await rename(temporary, path)
        installed = true
        try {
          await syncDirectory()
        } catch (error) {
          try {
            if (!previousLedgerPresent) {
              await unlink(path)
              await syncDirectory()
            } else {
              const rollbackPayload = `${JSON.stringify({
                version: 1,
                stations: previousEntries,
              })}\n`
              const rollbackTemporary = join(
                options.stateDirectory,
                `.remote-station-ownership-${process.pid}-${options.randomId()}.tmp`,
              )
              let rollbackInstalled = false
              try {
                const rollback = await files.open(rollbackTemporary, "wx", 0o600)
                try {
                  await rollback.writeFile(rollbackPayload, "utf8")
                  await rollback.sync()
                } finally {
                  await rollback.close()
                }
                await rename(rollbackTemporary, path)
                rollbackInstalled = true
                await syncDirectory()
              } finally {
                if (!rollbackInstalled) {
                  await removeIfPresent(rollbackTemporary)
                }
              }
            }
          } catch (rollbackError) {
            throw new AggregateError(
              [error, rollbackError],
              "The remote station ownership ledger could not restore its prior generation.",
            )
          }
          throw error
        }
      } finally {
        if (!installed) await removeIfPresent(temporary)
      }
      entries = ordered
      ledgerPresent = true
      const owned = new Set(ordered.map((entry) => entry.machineId))
      for (const machineId of new Set(previousEntries.map((entry) => entry.machineId))) {
        if (!owned.has(machineId)) await removeIfPresent(join(options.stateDirectory, retainedSnapshotName(machineId)))
      }
    },
  }
}
