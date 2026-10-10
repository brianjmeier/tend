
import { lstat, readdir, readFile, rename, unlink } from "node:fs/promises"
import { join } from "node:path"

import type { DaemonLog } from "../runtime/daemon-log"
import { keptBoard, type SessionFiles } from "./session-files"
import { writeOwnerFile } from "./owner-file"
import type { StateDocument } from "./state-document"
import {
  encodeStateDocumentFile,
  migrationNote,
  restoreStateDocument,
  StateDocumentNewerError,
  type RestoredStateDocument,
} from "./state-document-version"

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

export const saveStateDocumentFile = async (options: {
  stateDirectory: string
  document: StateDocument
  buildId: string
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
  await writeOwnerFile(
    current,
    encodeStateDocumentFile(options.document, options.buildId),
    0o600,
    undefined,
    keepGenerations,
  )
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
}): Promise<OpenedStateDocument> => {
  const quarantined: string[] = []
  let sawAFile = false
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
      restored = restoreStateDocument(parsed, { now: options.now(), buildId: options.buildId })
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
