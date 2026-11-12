
import { lstat, readdir, readFile, rename, unlink } from "node:fs/promises"
import { join } from "node:path"

import type { DaemonLog } from "../runtime/daemon-log"
import type { MainThreadWatch } from "../runtime/main-thread-watch"
import { keptBoard, type SessionFiles } from "./session-files"
import { writeOwnerFile } from "./owner-file"
import type { StateDocument } from "./state-document"
import {
  archiveIndexHashOf,
  archiveRecordsIn,
  createStatePartEncoder,
  isSplitStateDocument,
  joinStateDocument,
  openStatePartShelf,
  partsNamedBy,
  STATE_PARTS_DIRECTORY,
  STATE_PARTS_LAYOUT,
  type StatePartShelf,
} from "./state-document-parts"
import {
  encodeStateDocumentFile,
  migrationNote,
  NO_ADDED_ACCOUNTS,
  restoreStateDocument,
  STATE_DOCUMENT_SCHEMA_VERSION,
  StateDocumentNewerError,
  type RestoredStateDocument,
} from "./state-document-version"
import { homeAccountsIn } from "../conversations/agent-accounts"

export const STATE_DOCUMENT_FILENAME = "state-document.json"

export const STATE_DOCUMENT_KEPT_GENERATIONS = 3

const BEFORE_SLOT_PREFIX = `${STATE_DOCUMENT_FILENAME}.before-`

export const stateDocumentBeforeSlotPath = (stateDirectory: string, writtenBy: string): string =>
  join(stateDirectory, `${BEFORE_SLOT_PREFIX}${writtenBy}`)

export const stateDocumentBeforeSlotBuild = (name: string): string | undefined =>
  name.startsWith(BEFORE_SLOT_PREFIX) ? name.slice(BEFORE_SLOT_PREFIX.length) : undefined

export const stateDocumentRolledBackPath = (stateDirectory: string, writtenBy: string): string =>
  join(stateDirectory, `${STATE_DOCUMENT_FILENAME}.rolled-back-${writtenBy}`)

export type StateDocumentLog = Pick<DaemonLog, "info" | "warn" | "error">

export const stateDocumentGenerationPath = (stateDirectory: string, generation: number): string =>
  generation === 0
    ? join(stateDirectory, STATE_DOCUMENT_FILENAME)
    : join(stateDirectory, `${STATE_DOCUMENT_FILENAME}.${generation}`)

const isMissing = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && error.code === "ENOENT"

const ignoringMissing = async (work: Promise<void>): Promise<void> => {
  try {
    await work
  } catch (error) {
    if (!isMissing(error)) throw error
  }
}

const TEMPORARY_FILE = /\.[0-9a-f-]{36}\.tmp$/

const commitStateDocumentText = async (options: {
  stateDirectory: string
  text: string
  log: StateDocumentLog
}): Promise<void> => {
  const current = stateDocumentGenerationPath(options.stateDirectory, 0)
  const keepGenerations = async (): Promise<void> => {
    try {
      let standing: Awaited<ReturnType<typeof lstat>>
      try {
        standing = await lstat(current)
      } catch (error) {
        if (isMissing(error)) return
        throw error
      }
      if (!standing.isFile()) {
        options.log.warn(
          `${current} is not a regular file; committing without keeping it as a generation.`,
        )
        return
      }
      const standingContents = await readFile(current, "utf8")
      for (let generation = STATE_DOCUMENT_KEPT_GENERATIONS; generation > 1; generation -= 1) {
        await ignoringMissing(rename(
          stateDocumentGenerationPath(options.stateDirectory, generation - 1),
          stateDocumentGenerationPath(options.stateDirectory, generation),
        ))
      }
      await writeOwnerFile(
        stateDocumentGenerationPath(options.stateDirectory, 1),
        standingContents,
        0o600,
      )
    } catch (error) {
      options.log.warn(
        `The previous state document could not be kept beside ${current}; committing without it.`,
        error,
      )
    }
  }
  await writeOwnerFile(current, options.text, 0o600, undefined, keepGenerations)
}

export const saveStateDocumentFile = (options: {
  stateDirectory: string
  document: StateDocument
  buildId: string
  log: StateDocumentLog
}): Promise<void> =>
  commitStateDocumentText({
    stateDirectory: options.stateDirectory,
    text: encodeStateDocumentFile(options.document, options.buildId),
    log: options.log,
  })

const encodeStateSpineFile = (spine: Record<string, unknown>, buildId: string): string =>
  `${JSON.stringify(
    { schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId, layout: STATE_PARTS_LAYOUT, ...spine },
    null,
    2,
  )}\n`

const parsedSpine = (text: string): Record<string, unknown> | undefined => {
  try {
    const raw: unknown = JSON.parse(text)
    return isSplitStateDocument(raw) ? raw : undefined
  } catch {
    return undefined
  }
}

const isStateDocumentFile = (name: string): boolean =>
  name.startsWith(STATE_DOCUMENT_FILENAME) && !TEMPORARY_FILE.test(name)

const createSpineIndex = (stateDirectory: string): (() => Promise<ReadonlySet<string>>) => {
  const read = new Map<string, { readonly stamp: string; readonly named: ReadonlySet<string> }>()
  const archives = new Map<string, readonly string[]>()
  const archiveRecordsOf = async (hash: string): Promise<readonly string[]> => {
    const known = archives.get(hash)
    if (known !== undefined) return known
    const records = archiveRecordsIn(await readFile(join(stateDirectory, STATE_PARTS_DIRECTORY, `${hash}.json`), "utf8"))
    archives.set(hash, records)
    return records
  }
  const partsNamedIn = async (text: string): Promise<ReadonlySet<string>> => {
    const raw = parsedSpine(text)
    if (raw === undefined) return new Set()
    try {
      const index = archiveIndexHashOf(raw)
      return partsNamedBy(raw, index === undefined ? [] : await archiveRecordsOf(index))
    } catch {
      return new Set()
    }
  }
  const namedBy = async (name: string): Promise<ReadonlySet<string>> => {
    const path = join(stateDirectory, name)
    let standing: Awaited<ReturnType<typeof lstat>>
    try {
      standing = await lstat(path)
    } catch (error) {
      if (isMissing(error)) return new Set()
      throw error
    }
    if (!standing.isFile()) return new Set()
    const stamp = `${standing.ino}:${standing.size}:${standing.mtimeMs}`
    const known = read.get(name)
    if (known?.stamp === stamp) return known.named
    const named = await partsNamedIn(await readFile(path, "utf8"))
    read.set(name, { stamp, named })
    return named
  }
  return async () => {
    const names = (await readdir(stateDirectory)).filter(isStateDocumentFile)
    const named = await Promise.all(names.map(namedBy))
    for (const name of [...read.keys()].filter((known) => !names.includes(known))) read.delete(name)
    const all = new Set(named.flatMap((set) => [...set]))
    for (const hash of [...archives.keys()].filter((known) => !all.has(known))) archives.delete(hash)
    return all
  }
}

const sweepTemporaries = async (stateDirectory: string): Promise<void> => {
  const names = (await readdir(stateDirectory)).filter((name) =>
    name.startsWith(STATE_DOCUMENT_FILENAME) && TEMPORARY_FILE.test(name))
  await Promise.all(names.map((name) => ignoringMissing(unlink(join(stateDirectory, name)))))
}

export const readJoinedStateDocument = async (stateDirectory: string, generation: number): Promise<unknown> => {
  const raw: unknown = JSON.parse(await readFile(stateDocumentGenerationPath(stateDirectory, generation), "utf8"))
  return isSplitStateDocument(raw)
    ? joinStateDocument(raw, (hash) => readFile(join(stateDirectory, STATE_PARTS_DIRECTORY, `${hash}.json`), "utf8"))
    : raw
}

export type OpenedStateDocument = {
  document: StateDocument
  generation: number
  migrations: RestoredStateDocument["migrations"]
  quarantined: readonly string[]
  fresh: boolean
}

const keepBeforeSlot = async (options: {
  stateDirectory: string
  writtenBy: string
  contents: string
  log: StateDocumentLog
}): Promise<void> => {
  const slot = stateDocumentBeforeSlotPath(options.stateDirectory, options.writtenBy)
  await writeOwnerFile(slot, options.contents, 0o600)
  const kept = `${BEFORE_SLOT_PREFIX}${options.writtenBy}`
  for (const name of await readdir(options.stateDirectory)) {
    if (name.startsWith(BEFORE_SLOT_PREFIX) && name !== kept) {
      await ignoringMissing(unlink(join(options.stateDirectory, name)))
    }
  }
  options.log.info(
    `Kept the state document written by build ${options.writtenBy} as ${slot}; tend rollback returns to it.`,
  )
}

const rejectedNameFor = (path: string, now: number): string =>
  `${path}.rejected-${new Date(now).toISOString().replaceAll(":", "-")}`

export const openStateDocumentFile = async (options: {
  stateDirectory: string
  buildId: string
  now: () => number
  log: StateDocumentLog
  emptyDocument: () => StateDocument
  files: SessionFiles
  parts: Pick<StatePartShelf, "read">
}): Promise<OpenedStateDocument> => {
  const quarantined: string[] = []
  let sawAFile = false
  const homeAccounts = await homeAccountsIn(options.stateDirectory, new Date(options.now())).catch((error: unknown) => {
    options.log.warn(`The agent accounts in ${options.stateDirectory} could not be read; stored Claude Code and Codex choices on no account keep it, and take the machine's added account when they launch.`, error)
    return NO_ADDED_ACCOUNTS
  })
  for (let generation = 0; generation <= STATE_DOCUMENT_KEPT_GENERATIONS; generation += 1) {
    const path = stateDocumentGenerationPath(options.stateDirectory, generation)
    let contents: string
    try {
      contents = await readFile(path, "utf8")
    } catch (error) {
      if (isMissing(error)) continue
      throw new Error(
        `The state document at ${path} could not be read: ${(error as Error)?.message}`,
        { cause: error },
      )
    }
    sawAFile = true
    let restored: RestoredStateDocument
    try {
      let parsed: unknown
      try {
        parsed = JSON.parse(contents)
      } catch (error) {
        throw new Error(`The state document at ${path} is not valid JSON.`, { cause: error })
      }
      const joined = isSplitStateDocument(parsed) ? await joinStateDocument(parsed, options.parts.read) : parsed
      restored = restoreStateDocument(joined, { now: options.now(), buildId: options.buildId, homeAccounts })
    } catch (error) {
      if (error instanceof StateDocumentNewerError) {
        options.log.error(`The state document at ${path} was refused; it stays in place.`, error)
        throw new Error(`The state document at ${path} was refused: ${error.message}`, { cause: error })
      }
      const rejected = rejectedNameFor(path, options.now())
      options.log.error(
        `The state document at ${path} was refused and set aside as ${rejected}.`,
        error,
      )
      try {
        await rename(path, rejected)
      } catch (renameError) {
        throw new Error(
          `The state document at ${path} was refused (${(error as Error)?.message}) ` +
            `and could not be set aside as ${rejected}: ${(renameError as Error)?.message}`,
          { cause: renameError },
        )
      }
      quarantined.push(rejected)
      continue
    }
    await Promise.all(restored.closedBoards.map(({ sessionId, boardId, board }) =>
      options.files.keep(keptBoard(sessionId, boardId, board))))
    await options.files.sweep(restored.document)
    if (restored.migrations.length > 0) {
      options.log.info(migrationNote(path, restored))
    }
    if (restored.writtenBy !== undefined && restored.writtenBy !== options.buildId) {
      await keepBeforeSlot({
        stateDirectory: options.stateDirectory,
        writtenBy: restored.writtenBy,
        contents,
        log: options.log,
      })
    }
    if (generation > 0) {
      options.log.warn(
        `Booting from the kept state document ${path} (revision ${restored.document.revision}); ` +
          `set aside: ${quarantined.length === 0 ? "nothing" : quarantined.join(", ")}.`,
      )
    }
    return {
      document: restored.document,
      generation,
      migrations: restored.migrations,
      quarantined,
      fresh: false,
    }
  }
  if (sawAFile) {
    options.log.warn(
      `No decodable state document remains in ${options.stateDirectory}; starting empty. ` +
        `Set aside: ${quarantined.join(", ")}.`,
    )
  }
  return {
    document: options.emptyDocument(),
    generation: 0,
    migrations: [],
    quarantined,
    fresh: !sawAFile,
  }
}

export type StateDocumentStore = {
  readonly opened: OpenedStateDocument
  save(document: StateDocument): Promise<void>
}

export const openStateDocumentStore = async (options: {
  stateDirectory: string
  buildId: string
  now: () => number
  log: StateDocumentLog
  emptyDocument: () => StateDocument
  files: SessionFiles
  mainThread: Pick<MainThreadWatch, "sliced">
}): Promise<StateDocumentStore> => {
  await sweepTemporaries(options.stateDirectory)
  const parts = await openStatePartShelf(options.stateDirectory)
  const opened = await openStateDocumentFile({ ...options, parts })
  const encoder = createStatePartEncoder()
  const spines = createSpineIndex(options.stateDirectory)
  return {
    opened,
    save: async (document) => {
      const uncached = encoder.uncached(document)
      let encoded = 0
      await options.mainThread.sliced("the state document parts", () => {
        const value = uncached[encoded]
        if (value !== undefined) encoder.encode(value)
        encoded += 1
        return encoded >= uncached.length
      })
      const { spine, parts: written } = encoder.split(document)
      const text = encodeStateSpineFile(spine, options.buildId)
      await parts.keep(written)
      await commitStateDocumentText({
        stateDirectory: options.stateDirectory,
        text,
        log: options.log,
      })
      try {
        await parts.collect(await spines())
      } catch (error) {
        options.log.warn(`State document parts no kept document names could not be removed from ${options.stateDirectory}; the next commit tries again.`, error)
      }
    },
  }
}
