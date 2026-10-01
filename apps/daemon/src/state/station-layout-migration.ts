/**
 * The state directory as a build before the station rename left it, moved to
 * the station names once, under the daemon lock and before any store opens.
 *
 * Directories and pin bundles are renamed in place (same inode, so recorded
 * identities still hold); the two ownership ledgers are rewritten under their
 * new names, and the change log and the hosted source manifests in place, all
 * in the station spelling, so their readers know only it. Load journals and
 * publication custody keep the pre-rename spelling by design
 * (`pre-rename-spelling.ts`).
 *
 * Every step is idempotent: a step whose old name is gone is done, a ledger
 * rewrite interrupted before its old file was removed finishes, and an
 * in-place rewrite replaces its file atomically from a temporary outside the
 * trees it touches. A step that finds two different records under the old and
 * the new name refuses by name and moves nothing, because choosing between
 * them is not this daemon's call. A marker records a finished pass, so later
 * boots cost one lstat.
 */

import { randomUUID } from "node:crypto"
import { lstat, open, readdir, readFile, rename, unlink } from "node:fs/promises"
import { join } from "node:path"

import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"
import { fromPreRenameSpelling, renameKey } from "./pre-rename-spelling"

const RENAMED_DIRECTORIES = [
  ["context-pins", "station-pins"],
  ["context-changes", "station-changes"],
  ["context-builds", "station-builds"],
  ["context-loads", "station-loads"],
  /* A remote daemon's hosted sources; `stations/` is the composed native
     tree, so the hosted ones take a name of their own. */
  ["contexts", "hosted-stations"],
] as const

/** A launch written before the rename still names the hosted root by its old
 *  name; the boot move put it under the new one. */
export const stationsRootAfterRename = (root: string, stateDirectory: string): string =>
  root === join(stateDirectory, "contexts") ? join(stateDirectory, "hosted-stations") : root

const OWNED_RECORDS = ["owned-contexts-v1.json", "owned-stations-v1.json"] as const
const REMOTE_OWNERSHIP = ["remote-context-ownership-v1.json", "remote-station-ownership-v1.json"] as const
const PIN_BUNDLE = ["context.mjs", "station.mjs"] as const
const CHANGE_LOGS = "station-changes"
/** Hosted source trees: the promoted ones and the staged ones. */
const HOSTED_TREES = ["hosted-stations", "hosted-staging"] as const
const HOST_MANIFEST = ".tend-host.json"
const FINISHED = "station-layout-v1"
const TEMPORARY_PREFIX = ".station-layout-"

export class StationLayoutConflictError extends Error {
  constructor(readonly legacy: string, readonly current: string) {
    super(
      `The state directory holds both ${legacy} (written before the station rename) and ${current}. ` +
        `Tend moved neither. Keep the one you want and remove the other, then start Tend again.`,
    )
    this.name = "StationLayoutConflictError"
  }
}

const exists = async (path: string): Promise<boolean> =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false
      throw error
    },
  )

/** Old name gone: done. New name also standing: refuse. Else it moves. */
const renameOnce = async (legacy: string, current: string, moved: string[]): Promise<void> => {
  if (!(await exists(legacy))) return
  if (await exists(current)) throw new StationLayoutConflictError(legacy, current)
  await rename(legacy, current)
  moved.push(legacy)
}

const renamePinBundles = async (pins: string, moved: string[]): Promise<void> => {
  if (!(await exists(pins))) return
  const directories = (await readdir(pins, { withFileTypes: true })).filter((entry) => entry.isDirectory())
  for (const { name } of directories) await renameOnce(join(pins, name, PIN_BUNDLE[0]), join(pins, name, PIN_BUNDLE[1]), moved)
}

const rewriteLedger = async (
  stateDirectory: string,
  [legacyName, currentName]: readonly [string, string],
  respell: (value: unknown) => string,
  moved: string[],
): Promise<void> => {
  const legacy = join(stateDirectory, legacyName)
  const current = join(stateDirectory, currentName)
  if (!(await exists(legacy))) return
  const text = await readFile(legacy, "utf8")
  /* A record this step cannot read moves as it is: the store's own reader
     judges it exactly as the build that wrote it would have. */
  const rewritten = (() => {
    try { return respell(JSON.parse(text)) } catch { return text }
  })()
  if (await exists(current)) {
    /* A rewrite interrupted after its write and before its unlink left the
       same record twice; finishing it is the only reading of both. */
    if ((await readFile(current, "utf8")) !== rewritten) throw new StationLayoutConflictError(legacy, current)
  } else {
    await writeOwnerFile(current, rewritten, 0o600)
  }
  await unlink(legacy)
  moved.push(legacy)
}

const readJson = async (path: string): Promise<unknown> => {
  try { return JSON.parse(await readFile(path, "utf8")) } catch { return undefined }
}

/** A file rewritten in the station spelling, replaced atomically from a
 *  temporary in the state directory's root, where no reader scans. A file
 *  that does not parse, or has nothing to respell, is left as it is. */
const respellInPlace = async (
  stateDirectory: string,
  path: string,
  respell: (value: unknown) => unknown,
  moved: string[],
): Promise<void> => {
  const value = await readJson(path)
  const respelled = value === undefined ? value : respell(value)
  if (respelled === value) return
  const temporary = join(stateDirectory, `${TEMPORARY_PREFIX}${randomUUID()}`)
  const handle = await open(temporary, "wx", 0o600)
  try {
    await handle.writeFile(JSON.stringify(respelled))
    await handle.sync()
  } finally {
    await handle.close()
  }
  await rename(temporary, path)
  moved.push(path)
}

const entriesOf = async (directory: string) =>
  (await exists(directory)) ? await readdir(directory, { withFileTypes: true }) : []

const respellChangeLogs = async (stateDirectory: string, moved: string[]): Promise<void> => {
  const directory = join(stateDirectory, CHANGE_LOGS)
  const logs = (await entriesOf(directory)).filter((entry) => entry.isFile() && entry.name.endsWith(".json"))
  for (const { name } of logs) await respellInPlace(stateDirectory, join(directory, name), fromPreRenameSpelling, moved)
}

/** A hosted tree's manifest and any interrupted incoming copy of it. */
const respellHostManifests = async (stateDirectory: string, moved: string[]): Promise<void> => {
  const isManifest = (name: string) => name === HOST_MANIFEST || name.startsWith(`${HOST_MANIFEST}.incoming-`)
  const stationKeyed = (value: unknown) =>
    typeof value === "object" && value !== null && !Array.isArray(value)
      ? renameKey(value as Record<string, unknown>, "contextId", "stationId")
      : value
  for (const tree of HOSTED_TREES) {
    const root = join(stateDirectory, tree)
    const hosted = (await entriesOf(root)).filter((entry) => entry.isDirectory())
    for (const { name } of hosted) {
      const manifests = (await entriesOf(join(root, name))).filter((entry) => entry.isFile() && isManifest(entry.name))
      for (const manifest of manifests) await respellInPlace(stateDirectory, join(root, name, manifest.name), stationKeyed, moved)
    }
  }
}

/** A temporary a pass left when it was interrupted before its rename. */
const removeTemporaries = async (stateDirectory: string): Promise<void> => {
  const leftovers = (await entriesOf(stateDirectory)).filter((entry) => entry.name.startsWith(TEMPORARY_PREFIX))
  for (const { name } of leftovers) await unlink(join(stateDirectory, name))
}

/** Moves what it finds and answers the old paths it moved, for the log. */
export const migratePreRenameLayout = async (stateDirectory: string): Promise<readonly string[]> => {
  if (await exists(join(stateDirectory, FINISHED))) return []
  await removeTemporaries(stateDirectory)
  const moved: string[] = []
  for (const [legacyName, currentName] of RENAMED_DIRECTORIES) {
    await renameOnce(join(stateDirectory, legacyName), join(stateDirectory, currentName), moved)
  }
  await renamePinBundles(join(stateDirectory, "station-pins"), moved)
  await rewriteLedger(stateDirectory, OWNED_RECORDS, (value) => JSON.stringify(fromPreRenameSpelling(value), null, 2), moved)
  await rewriteLedger(
    stateDirectory,
    REMOTE_OWNERSHIP,
    (value) => {
      const { version, contexts } = value as { version: unknown; contexts: unknown }
      if (!Array.isArray(contexts)) throw new Error("not a pre-rename ownership ledger")
      return `${JSON.stringify({ version, stations: fromPreRenameSpelling(contexts) })}\n`
    },
    moved,
  )
  await respellChangeLogs(stateDirectory, moved)
  await respellHostManifests(stateDirectory, moved)
  if (moved.length > 0) await syncOwnerDirectory(stateDirectory)
  await writeOwnerFile(join(stateDirectory, FINISHED), "", 0o600)
  return moved
}
