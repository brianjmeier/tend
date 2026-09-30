/**
 * The state directory as a build before the station rename left it, moved to
 * the station names once, under the daemon lock and before any store opens.
 *
 * Directories and pin bundles are renamed in place (same inode, so recorded
 * identities still hold); the two ownership ledgers are rewritten under their
 * new names with the station spelling; the change log, the load journals and
 * the remote host manifests read their old spelling where they are opened.
 * Every step is idempotent: a step whose old name is gone is done, and a
 * ledger rewrite interrupted before its old file was removed finishes. A step
 * that finds two different records under the old and the new name refuses by
 * name and moves nothing, because choosing between them is not this daemon's
 * call.
 */

import { lstat, readdir, readFile, rename, unlink } from "node:fs/promises"
import { join } from "node:path"

import { syncOwnerDirectory, writeOwnerFile } from "./owner-file"
import { fromPreRenameSpelling } from "./pre-rename-spelling"

export const RENAMED_DIRECTORIES = Object.freeze([
  ["context-pins", "station-pins"],
  ["context-changes", "station-changes"],
  ["context-builds", "station-builds"],
  ["context-loads", "station-loads"],
  /* A remote daemon's hosted sources; `stations/` is the composed native
     tree, so the hosted ones take a name of their own. */
  ["contexts", "hosted-stations"],
] as const)

const OWNED_RECORDS = ["owned-contexts-v1.json", "owned-stations-v1.json"] as const
const REMOTE_OWNERSHIP = ["remote-context-ownership-v1.json", "remote-station-ownership-v1.json"] as const
const PIN_BUNDLE = ["context.mjs", "station.mjs"] as const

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

/** Old name gone: done. New name also standing: refuse. Else the move runs. */
const pending = async (legacy: string, current: string): Promise<boolean> => {
  if (!(await exists(legacy))) return false
  if (await exists(current)) throw new StationLayoutConflictError(legacy, current)
  return true
}

const renamePinBundles = async (pins: string, moved: string[]): Promise<void> => {
  if (!(await exists(pins))) return
  for (const entry of await readdir(pins, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue
    const legacy = join(pins, entry.name, PIN_BUNDLE[0])
    const current = join(pins, entry.name, PIN_BUNDLE[1])
    if (!(await pending(legacy, current))) continue
    await rename(legacy, current)
    moved.push(legacy)
  }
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

/** Moves what it finds and answers the old paths it moved, for the log. */
export const migratePreRenameLayout = async (stateDirectory: string): Promise<readonly string[]> => {
  const moved: string[] = []
  for (const [legacyName, currentName] of RENAMED_DIRECTORIES) {
    const legacy = join(stateDirectory, legacyName)
    if (!(await pending(legacy, join(stateDirectory, currentName)))) continue
    await rename(legacy, join(stateDirectory, currentName))
    moved.push(legacy)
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
  if (moved.length > 0) await syncOwnerDirectory(stateDirectory)
  return moved
}
