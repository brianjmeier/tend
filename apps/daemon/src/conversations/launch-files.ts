import { createHash } from "node:crypto"
import { constants } from "node:fs"
import { lstat, mkdir, open, readdir, rm } from "node:fs/promises"
import { join } from "node:path"
import { syncOwnerDirectory, writeOwnerFile } from "../state/owner-file"
import { report } from "../runtime/report"

const digest = (source: string | Uint8Array) => createHash("sha256").update(source).digest("hex")
const filename = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,95}$/
const directoryFor = (root: string, id: string) => {
  if (!/^(?:sess|probe)-[a-zA-Z0-9-]+$/.test(id)) throw new Error("The program source identity is invalid.")
  return join(root, `${id}.launch-files`)
}
const invalid = () => new Error("Program files need simple filenames and UTF-8 source strings (at most 16 files and 256 KiB total).")

const sourceEntriesOf = (sources: Readonly<Record<string, string>> | undefined) => {
  if (sources !== undefined && (typeof sources !== "object" || sources === null || Array.isArray(sources))) throw invalid()
  const entries = Object.entries(sources ?? {})
  if (entries.length > 16 || entries.some(([name, text]) => !filename.test(name) || typeof text !== "string") ||
    entries.reduce((bytes, [, text]) => bytes + Buffer.byteLength(text), 0) > 256 * 1024) throw invalid()
  return entries
}

const writeSources = async (
  root: string,
  directory: string,
  entries: ReadonlyArray<readonly [string, string]>,
  syncParentDirectory: typeof syncOwnerDirectory,
) => {
  const files: Record<string, string> = {}
  const hashes: Record<string, string> = {}
  for (const [name, source] of entries) {
    const hash = digest(source)
    const path = join(directory, `${hash}-${name}`)
    await writeOwnerFile(path, source, 0o600)
    files[name] = path
    hashes[name] = hash
  }
  await syncParentDirectory(root)
  return { files, hashes }
}

export const prepareLaunchFiles = async (
  root: string,
  id: string,
  sources?: Readonly<Record<string, string>>,
  syncParentDirectory: typeof syncOwnerDirectory = syncOwnerDirectory,
) => {
  const entries = sourceEntriesOf(sources)
  let files: Record<string, string> = {}
  let hashes: Record<string, string> = {}
  if (entries.length) {
    const directory = directoryFor(root, id)
    await mkdir(directory, { mode: 0o700 })
    try {
      ;({ files, hashes } = await writeSources(root, directory, entries, syncParentDirectory))
    } catch (error) {
      try { await removeLaunchFiles(root, id) }
      catch (cleanup) { throw new AggregateError([error, cleanup], "Program source preparation cleanup failed.") }
      throw error
    }
  }
  return { files: Object.freeze(files), manifest: Object.freeze(hashes) }
}

export const prepareReviveFiles = async (
  root: string,
  id: string,
  recorded: Readonly<Record<string, string>> | undefined,
  declared: Readonly<Record<string, string>> | undefined,
  syncParentDirectory: typeof syncOwnerDirectory = syncOwnerDirectory,
): Promise<Readonly<Record<string, string>> | undefined> => {
  const missing = sourceEntriesOf(declared).filter(([name]) => recorded?.[name] === undefined)
  if (missing.length === 0) return recorded
  if (Object.keys(recorded ?? {}).length + missing.length > 16) throw invalid()
  const directory = directoryFor(root, id)
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const written = await writeSources(root, directory, missing, syncParentDirectory)
  return Object.freeze({ ...recorded, ...written.hashes })
}

export type ProgramFileLease = {
  readonly files: Readonly<Record<string, string>>
  close(): Promise<void>
}

export type ProgramFileLeases = {
  lease(sources: Readonly<Record<string, string>>): Promise<ProgramFileLease>
}

export const discoveryFileLeases = (root: string, newId: () => string): ProgramFileLeases => ({
  lease: async sources => {
    await mkdir(root, { recursive: true, mode: 0o700 })
    const id = `probe-${newId()}`
    const prepared = await prepareLaunchFiles(root, id, sources)
    return { files: prepared.files, close: () => removeLaunchFiles(root, id) }
  },
})

export const launchFileManifest = (
  sources: Readonly<Record<string, string>> | undefined,
): Readonly<Record<string, string>> | undefined => {
  const entries = Object.entries(sources ?? {})
  return entries.length === 0
    ? undefined
    : Object.fromEntries(entries.map(([name, source]) => [name, digest(source)]))
}

export const verifyLaunchFiles = async (root: string, id: string, manifest: Readonly<Record<string, string>> | undefined) => {
  if (manifest === undefined) return
  const hashes = manifest
  if (typeof hashes !== "object" || hashes === null || Array.isArray(hashes)) throw invalid()
  const entries = Object.entries(hashes)
  if (!entries.length) return
  if (entries.length > 16 || entries.some(([name, hash]) => !filename.test(name) || typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash))) throw invalid()
  const directory = directoryFor(root, id)
  const owned = await open(directory, constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_RDONLY)
    .catch(() => { throw new Error("The recorded program source directory is missing or unsafe; restore its original files before reviving.") })
  try {
    const status = await owned.stat()
    if (status.uid !== process.getuid?.() || (status.mode & 0o077) !== 0) throw invalid()
    for (const [name, hash] of entries) {
      const file = await open(join(directory, `${hash}-${name}`), constants.O_NOFOLLOW | constants.O_RDONLY)
        .catch(() => { throw new Error(`The recorded program source "${name}" is missing or unsafe; restore it before reviving.`) })
      try {
        const stat = await file.stat()
        if (!stat.isFile() || stat.nlink !== 1 || stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0 || stat.size > 256 * 1024 || digest(await file.readFile()) !== hash) {
          throw new Error(`The recorded program source "${name}" changed; restore its original contents before reviving.`)
        }
      } finally { await file.close() }
    }
  } finally { await owned.close() }
}

export const launchFilePaths = (root: string, id: string, manifest: Readonly<Record<string, string>> | undefined): Readonly<Record<string, string>> | undefined => {
  if (manifest === undefined || Object.keys(manifest).length === 0) return undefined
  const directory = directoryFor(root, id)
  return Object.freeze(Object.fromEntries(Object.entries(manifest).map(([name, hash]) => [name, join(directory, `${hash}-${name}`)])))
}

export const removeLaunchFiles = (root: string, id: string) => rm(directoryFor(root, id), { recursive: true, force: true })

export const reconcileLaunchFiles = async (root: string, retained: ReadonlySet<string>) => {
  const names = await readdir(root).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return []
    throw error
  })
  for (const name of names) {
    const match = /^(sess-[a-zA-Z0-9-]+)\.launch-files$/.exec(name)
    if (!match || retained.has(match[1]!)) continue
    const path = join(root, name)
    const status = await lstat(path)
    if (!status.isDirectory() || status.isSymbolicLink() || status.uid !== process.getuid?.() || (status.mode & 0o077) !== 0) {
      report(`[tend] unsafe program source cleanup candidate retained: ${name}`)
      continue
    }
    await removeLaunchFiles(root, match[1]!)
  }
}
