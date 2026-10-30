import { constants } from "node:fs"
import { chmod, copyFile, mkdtemp, readFile, rm } from "node:fs/promises"
import { isAbsolute, join } from "node:path"

import {
  STATE_DOCUMENT_FILENAME,
  STATE_DOCUMENT_KEPT_GENERATIONS,
  stateDocumentGenerationPath,
} from "../state/state-document-store"
import { isSplitStateDocument, joinStateDocument, STATE_PARTS_DIRECTORY } from "../state/state-document-parts"
import { migrationNote, NO_ADDED_ACCOUNTS, type restoreStateDocument } from "../state/state-document-version"

export const DAEMON_PREPARE_FLAG = "--prepare"
export const DAEMON_BUILD_ID_FLAG = "--build-id"

export const isDaemonPrepareInvocation = (argv: readonly string[]): boolean =>
  argv.includes(DAEMON_PREPARE_FLAG) || argv.includes(DAEMON_BUILD_ID_FLAG)

export type PrepareFilesystem = Readonly<{
  makePrivateDirectory(): Promise<string>
  copyPrivately(from: string, to: string): Promise<"copied" | "missing">
  readText(path: string): Promise<string>
  removeDirectory(path: string): Promise<void>
}>

export type DaemonPrepareIo = Readonly<{
  buildId: string
  now: () => number
  files: PrepareFilesystem
  restore: typeof restoreStateDocument
  stdout: (text: string) => void
  stderr: (text: string) => void
}>

export const nodePrepareFilesystem = (temporaryRoot: string): PrepareFilesystem => ({
  makePrivateDirectory: () => mkdtemp(join(temporaryRoot, "tend-prepare-")),
  copyPrivately: async (from, to) => {
    try {
      await copyFile(from, to, constants.COPYFILE_EXCL)
    } catch (error) {
      if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return "missing"
      throw error
    }
    await chmod(to, 0o600)
    return "copied"
  },
  readText: (path) => readFile(path, "utf8"),
  removeDirectory: (path) => rm(path, { recursive: true, force: true }),
})

const EXIT_PREPARED = 0
const EXIT_REFUSED = 1
const EXIT_USAGE = 2

const stateDirectoryOf = (argv: readonly string[]): string | undefined => {
  const at = argv.indexOf("--state-directory")
  const value = at === -1 ? undefined : argv[at + 1]
  return value !== undefined && isAbsolute(value) ? value : undefined
}

export const runDaemonPrepare = async (
  argv: readonly string[],
  io: DaemonPrepareIo,
): Promise<number> => {
  if (!argv.includes(DAEMON_PREPARE_FLAG)) {
    io.stdout(`${io.buildId}\n`)
    return EXIT_PREPARED
  }
  const stateDirectory = stateDirectoryOf(argv)
  if (stateDirectory === undefined) {
    io.stderr("tend-daemon --prepare needs an absolute --state-directory.\n")
    return EXIT_USAGE
  }
  let copyDirectory: string | undefined
  try {
    copyDirectory = await io.files.makePrivateDirectory()
    const copy = join(copyDirectory, STATE_DOCUMENT_FILENAME)
    let document: string | undefined
    for (let generation = 0; generation <= STATE_DOCUMENT_KEPT_GENERATIONS && document === undefined; generation += 1) {
      const path = stateDocumentGenerationPath(stateDirectory, generation)
      if ((await io.files.copyPrivately(path, copy)) === "copied") document = path
    }
    if (document === undefined) {
      io.stdout(`No state document in ${stateDirectory}; nothing to migrate.\n`)
      return EXIT_PREPARED
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(await io.files.readText(copy))
    } catch (error) {
      throw new Error(`The state document at ${document} is not valid JSON.`, { cause: error })
    }
    const joined = isSplitStateDocument(parsed)
      ? await joinStateDocument(parsed, (hash) => io.files.readText(join(stateDirectory, STATE_PARTS_DIRECTORY, `${hash}.json`)))
      : parsed
    const restored = io.restore(joined, { now: io.now(), buildId: io.buildId, homeAccounts: NO_ADDED_ACCOUNTS })
    io.stdout(
      restored.migrations.length === 0
        ? `The state document at ${document} opens under build ${io.buildId} as it is.\n`
        : `${migrationNote(document, restored)}\n`,
    )
    return EXIT_PREPARED
  } catch (error) {
    io.stderr(`${error instanceof Error ? error.message : String(error)}\n`)
    return EXIT_REFUSED
  } finally {
    if (copyDirectory !== undefined) await io.files.removeDirectory(copyDirectory)
  }
}
