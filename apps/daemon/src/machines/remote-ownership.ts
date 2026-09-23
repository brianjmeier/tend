/** Private reading-daemon custody for contexts activated on SSH machines. */

import { randomUUID } from "node:crypto"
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
import { isRemoteMachineId } from "./machine-id"

const OWNERSHIP_FILENAME = "remote-context-ownership-v1.json"
const MAXIMUM_LEDGER_BYTES = 512 * 1024
const MAXIMUM_OWNERSHIPS = 1_024
const MAXIMUM_INTERRUPTED_WRITES = 64
const NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/
const TEMPORARY = /^\.remote-context-ownership-[0-9]+-[0-9a-f-]{36}\.tmp$/

export type RemoteContextOwnership = {
  readonly contextId: string
  readonly machineId: string
  readonly host: string
  readonly sourceDirectory: string
  readonly sourceName: string
  readonly fingerprint: string
  readonly title: string
  readonly terminalId: string
  /** The declared fingerprint was observed active, so an unchanged restart
   *  may reconnect without re-sending its source tree. */
  readonly confirmed: boolean
  /** A local profile temporarily owns this id. The remote daemon and its
   * sessions remain untouched; this is not an active routing claim. */
  readonly suspended?: true
}

const invalidLedger = (): never => {
  throw new Error("The remote context ownership ledger is invalid.")
}

const decodeEntry = (value: unknown): RemoteContextOwnership => {
  if (!isRecord(value)) invalidLedger()
  const entry = value as Record<string, unknown>
  const keys = [
      "contextId",
      "machineId",
      "host",
      "sourceDirectory",
      "sourceName",
      "fingerprint",
      "title",
      "terminalId",
      "confirmed",
      ...(entry.suspended === undefined ? [] : ["suspended"]),
    ]
  if (
    !hasExactKeys(entry, keys) ||
    typeof entry.contextId !== "string" ||
    !NAME.test(entry.contextId) ||
    !isRemoteMachineId(entry.machineId) ||
    typeof entry.host !== "string" ||
    entry.host.length === 0 ||
    entry.host.length > 512 ||
    /[\0\r\n]/.test(entry.host) ||
    typeof entry.sourceDirectory !== "string" ||
    !entry.sourceDirectory.startsWith("/") ||
    entry.sourceDirectory.length > 4_096 ||
    /[\0\r\n]/.test(entry.sourceDirectory) ||
    typeof entry.sourceName !== "string" ||
    entry.sourceName.length === 0 ||
    entry.sourceName.length > 255 ||
    entry.sourceName === "." ||
    entry.sourceName === ".." ||
    /[\/\0\r\n]/.test(entry.sourceName) ||
    typeof entry.fingerprint !== "string" ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(entry.fingerprint) ||
    typeof entry.title !== "string" ||
    entry.title.length === 0 ||
    entry.title.length > 80 ||
    entry.title !== entry.title.trim() ||
    /[\r\n]/.test(entry.title) ||
    typeof entry.terminalId !== "string" ||
    !NAME.test(entry.terminalId) ||
    typeof entry.confirmed !== "boolean" ||
    (entry.suspended !== undefined && entry.suspended !== true)
  ) {
    invalidLedger()
  }
  return entry as unknown as RemoteContextOwnership
}

const decodeLedger = (source: string): RemoteContextOwnership[] => {
  let value: unknown
  try {
    value = JSON.parse(source)
  } catch {
    invalidLedger()
  }
  if (!isRecord(value)) invalidLedger()
  const document = value as Record<string, unknown>
  if (
    !hasExactKeys(document, ["version", "contexts"]) ||
    document.version !== 1 ||
    !Array.isArray(document.contexts) ||
    document.contexts.length > MAXIMUM_OWNERSHIPS
  ) invalidLedger()
  const contexts = (document.contexts as unknown[]).map(decodeEntry)
  if (
    new Set(contexts.map(({ contextId }) => contextId)).size !== contexts.length ||
    new Set(contexts.map(({ sourceName }) => sourceName)).size !== contexts.length
  ) {
    invalidLedger()
  }
  return contexts
}

/** The one filesystem call the ledger's custody rests on — every open of
 *  the ledger, its temporaries and its directory goes through it. Absent,
 *  Node's own; a test interposes on exactly this call. */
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
): Promise<string> => {
  let file: Awaited<ReturnType<typeof open>> | undefined
  try {
    file = await files.open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const before = await file.stat()
    if (
      !before.isFile() ||
      before.size > MAXIMUM_LEDGER_BYTES ||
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
  readonly entries: readonly RemoteContextOwnership[]
  replace(entries: readonly RemoteContextOwnership[]): Promise<void>
}

export const openRemoteOwnershipLedger = async (options: {
  readonly stateDirectory: string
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
    throw new Error("The remote context ownership directory is not private.")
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
  const path = join(options.stateDirectory, OWNERSHIP_FILENAME)
  let entries: RemoteContextOwnership[] = []
  let ledgerPresent = true
  try {
    entries = decodeLedger(await readLedgerFile(files, path, uid))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    ledgerPresent = false
  }

  return {
    entries,
    replace: async (nextEntries) => {
      const previousEntries = entries
      const previousLedgerPresent = ledgerPresent
      const ordered = decodeLedger(
        JSON.stringify({ version: 1, contexts: nextEntries }),
      ).sort((left, right) =>
        left.contextId.localeCompare(right.contextId),
      )
      const payload = `${JSON.stringify({ version: 1, contexts: ordered })}\n`
      if (Buffer.byteLength(payload) > MAXIMUM_LEDGER_BYTES) invalidLedger()
      const temporary = join(
        options.stateDirectory,
        `.remote-context-ownership-${process.pid}-${randomUUID()}.tmp`,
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
                contexts: previousEntries,
              })}\n`
              const rollbackTemporary = join(
                options.stateDirectory,
                `.remote-context-ownership-${process.pid}-${randomUUID()}.tmp`,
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
              "The remote context ownership ledger could not restore its prior generation.",
            )
          }
          throw error
        }
      } finally {
        if (!installed) await removeIfPresent(temporary)
      }
      entries = ordered
      ledgerPresent = true
    },
  }
}
