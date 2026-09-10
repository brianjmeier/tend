/**
 * The state document on disk (CS-05): kept generations, quarantine, and
 * the walk that finds the newest decodable document at boot.
 *
 * Beside `state-document.json` the writer keeps the last
 * `STATE_DOCUMENT_KEPT_GENERATIONS` accepted documents as `.1` (newest)
 * through `.3`. Each commit writes and syncs the replacement in its temp,
 * then shifts the generations by rename and *copies* the standing document
 * to `.1` (its own temp, synced, renamed into the slot), then renames the
 * replacement over the current name. The current name is therefore never
 * absent — the remote user service's `ExecStartPre` requires
 * `state-document.json` itself before the daemon can run any recovery, so
 * a crash between keeping and replacing must leave the name standing —
 * and every file has exactly one link: a generation is a copy under its
 * own inode, never a hard link, because that same preflight and the state
 * migration refuse a document with more than one link. Only a standing
 * regular file is kept: an absent one shifts nothing (the generations
 * already are the previous accepted documents), and anything that is not
 * a file is left where it is for the replacement to refuse. A shift that
 * fails is logged and the commit proceeds: the generations are a safety
 * net, never a reason to refuse an accepted write.
 *
 * Opening reads the current document, then each generation newest-first.
 * A file that cannot be parsed or decoded is renamed aside as
 * `<name>.rejected-<stamp>` and the reason and both names go to the daemon
 * log; the first document that decodes is the one the daemon boots from,
 * and none at all means empty. A document a newer build wrote is the one
 * exception: it is refused with both versions named, left exactly where it
 * is, and nothing older is consulted — booting from an older generation
 * would silently fork what the newer build recorded.
 */

import { lstat, readFile, rename } from "node:fs/promises"
import { join } from "node:path"

import type { DaemonLog } from "../runtime/daemon-log"
import { writeOwnerFile } from "./owner-file"
import type { StateDocument } from "./state-document"
import {
  encodeStateDocumentFile,
  restoreStateDocument,
  StateDocumentNewerError,
  type RestoredStateDocument,
} from "./state-document-version"

export const STATE_DOCUMENT_FILENAME = "state-document.json"

/** How many accepted documents stay beside the current one. Three, like
 *  the daemon log: enough to step back past a bad write and its retry,
 *  small enough that a hot draw loop never notices the shift. */
export const STATE_DOCUMENT_KEPT_GENERATIONS = 3

export type StateDocumentLog = Pick<DaemonLog, "info" | "warn" | "error">

/** `state-document.json` for 0, `state-document.json.<n>` for a kept one. */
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

/** Write the replacement durably, then shift the kept generations by one
 *  and keep a copy of the standing document as `.1`, then take the
 *  current name. The standing file itself is never renamed: its name is
 *  the one the remote service preflight looks for, and it stays until the
 *  replacement takes it in one rename.
 *
 *  Only a standing regular file is a document to keep. Nothing at the name
 *  (a commit after a missing document, which opening recovers from `.1`)
 *  means the kept ones already are the previous accepted documents, so
 *  nothing shifts and no hole is pushed through them. Anything else there
 *  (a directory, a symlink) was not written by this daemon and is not
 *  copied into a generation slot: it is left for the replacement's rename
 *  to refuse, loudly, as it always has. */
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
      /* The standing document's bytes, read before any slot moves: the
         copy is exactly what stood at the name when this commit began. */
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
  /** The generation the document came from: 0 for the current file. */
  generation: number
  /** The rungs the ladder applied to it, oldest first. */
  migrations: RestoredStateDocument["migrations"]
  /** The files set aside on the way, in the order they were refused. */
  quarantined: readonly string[]
  /** True when no file at all was found — the daemon starts empty. */
  fresh: boolean
}

const rejectedNameFor = (path: string, now: number): string =>
  `${path}.rejected-${new Date(now).toISOString().replaceAll(":", "-")}`

/** The newest decodable document, with everything undecodable set aside. */
export const openStateDocumentFile = async (options: {
  stateDirectory: string
  buildId: string
  now: () => number
  log: StateDocumentLog
  emptyDocument: () => StateDocument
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
      /* The reason is spoken before the file moves: a rename that fails
         must not take the refusal with it. */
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
    if (restored.migrations.length > 0) {
      options.log.info(
        `Migrated the state document at ${path} from schema version ${restored.schemaVersion} ` +
          `to ${restored.schemaVersion + restored.migrations.length}` +
          (restored.writtenBy === undefined ? "" : ` (written by build ${restored.writtenBy})`) +
          `: ${restored.migrations.map((step) => `${step.from} → ${step.from + 1}: ${step.summary}`).join("; ")}.`,
      )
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
