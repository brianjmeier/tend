import { lstat, open, readdir, readFile, readlink, realpath } from "node:fs/promises"
import { isAbsolute, join, posix, relative, resolve } from "node:path"
import {
  decodeSourceResult,
  isMissingOrLinkCycle,
  readStableTransferFile,
  readStationSource,
  sourceReadFailure,
  StationSourceFailure,
  type DiscoveryJobOptions,
  type TransferFilesystem,
} from "./station-discovery"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-dispatch"
import type { CarriedRemoval, CarriedWrite } from "./station-source-filesystem"

export const CARRY_MANIFEST_FILENAME = ".tend-carry"

export const CARRY_INCOMING_PREFIX = ".tend-carry-incoming-"

type CarryRule = {
  readonly negate: boolean
  readonly directoryOnly: boolean
  readonly segments: readonly Bun.Glob[]
  readonly anyDepth: readonly boolean[]
  readonly glob: Bun.Glob
}

export type CarryManifest = { readonly rules: readonly CarryRule[]; readonly run: readonly string[] }

export type CarriedFile = {
  readonly path: string
  readonly size: number
  readonly modifiedMs: number
  readonly inode: number
  readonly executable: boolean
  readonly sha256: string
  readonly link: string | null
}

export type CarriedTree = {
  readonly digest: string
  readonly files: readonly CarriedFile[]
  readonly skipped: readonly string[]
  readonly run: readonly string[]
}

export type CarryHasher = (bytes: Uint8Array) => string

export const sha256Hex: CarryHasher = (bytes) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

type DigestedFile = { readonly path: string; readonly sha256: string; readonly executable: boolean; readonly link: string | null }

const digestedEntry = (file: DigestedFile): readonly (string | boolean)[] =>
  file.link === null ? [file.path, file.sha256, file.executable] : [file.path, file.sha256, file.executable, file.link]

export const carriedTreeDigest = (files: readonly DigestedFile[], run: readonly string[], hash: CarryHasher): string =>
  hash(Buffer.from(JSON.stringify({ files: files.map(digestedEntry), run })))

const directoriesOf = (path: string): readonly string[] =>
  path.split("/").slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join("/"))

const byPath = (left: DigestedFile, right: DigestedFile): number => left.path < right.path ? -1 : left.path > right.path ? 1 : 0

export const carriedSubtreeDigest = (files: readonly DigestedFile[]): string =>
  sha256Hex(Buffer.from(JSON.stringify({ files: [...files].sort(byPath).map(digestedEntry) })))

export type CarriedSubtreeFile = DigestedFile & { readonly byteLength: number }

export type CarriedProposalFile = Omit<DigestedFile, "link"> & { readonly byteLength: number }

export type StandingSubtree = { readonly digest: string; readonly files: readonly CarriedSubtreeFile[] }

export const standingSubtreeOf = (tree: CarriedTree, subtree: string): StandingSubtree => {
  const prefix = `${subtree}/`
  const files = tree.files.filter(file => file.path.startsWith(prefix))
    .map(file => ({ path: file.path.slice(prefix.length), byteLength: file.size, sha256: file.sha256, executable: file.executable, link: file.link }))
  return { digest: carriedSubtreeDigest(files.filter(file => file.link === null)), files }
}

export type CarriedProposal = {
  readonly manifest: { readonly files: readonly CarriedProposalFile[] }
  readonly files: readonly { readonly path: string; readonly contents: string }[]
}

export type CarriedReplacePlan =
  | { readonly kind: "shadowed"; readonly paths: readonly string[] }
  | { readonly kind: "unseen"; readonly paths: readonly string[] }
  | { readonly kind: "replace"; readonly write: readonly CarriedWrite[]; readonly remove: readonly CarriedRemoval[] }

export const planCarriedReplace = (standing: StandingSubtree, proposal: CarriedProposal, skipped: readonly string[]): CarriedReplacePlan => {
  const shadowed = standing.files
    .filter(file => file.link === null && skipped.some(link => file.path === link || file.path.startsWith(`${link}/`)))
    .map(file => file.path)
  const linked = new Set(standing.files.filter(file => file.link !== null).map(file => file.path))
  const overLink = proposal.manifest.files.filter(file => linked.has(file.path)).map(file => file.path)
  if (shadowed.length > 0 || overLink.length > 0) return { kind: "shadowed", paths: [...shadowed, ...overLink] }
  const before = new Map(standing.files.map(file => [file.path, file]))
  const proposed = new Set(proposal.manifest.files.map(file => file.path))
  const contents = new Map(proposal.files.map(file => [file.path, file.contents]))
  const write = proposal.manifest.files.filter(file => before.get(file.path)?.sha256 !== file.sha256 || before.get(file.path)?.executable !== file.executable)
    .map(file => ({ path: file.path, bytes: Buffer.from(contents.get(file.path)!, "base64"), executable: file.executable, standing: before.get(file.path)?.sha256 ?? null }))
  const removed = standing.files.filter(file => file.link === null && !proposed.has(file.path))
  const shown = new Set(["", ...proposal.manifest.files.flatMap(file => directoriesOf(file.path))])
  const unseen = removed.filter(file => !shown.has(parentOf(file.path))).map(file => file.path)
  if (unseen.length > 0) return { kind: "unseen", paths: unseen }
  return { kind: "replace", write, remove: removed.map(file => ({ path: file.path, standing: file.sha256 })) }
}

const manifestRefusal = (line: number, why: string): StationSourceFailure =>
  new StationSourceFailure(`${CARRY_MANIFEST_FILENAME} line ${line} ${why}.`)

export const parseCarryManifest = (text: string): CarryManifest => {
  const rules: CarryRule[] = []
  const run: string[] = []
  for (const [index, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (line.length === 0 || line.startsWith("#")) continue
    if (line.startsWith("run:")) {
      const command = line.slice("run:".length).trim()
      if (command.length === 0) throw manifestRefusal(index + 1, "names no command after run:")
      run.push(command)
      continue
    }
    const negate = line.startsWith("!")
    const unnegated = negate ? line.slice(1) : line
    const directoryOnly = unnegated.endsWith("/")
    const trimmed = unnegated.replace(/\/+$/, "")
    const anchored = trimmed.startsWith("/") || trimmed.includes("/")
    const pattern = trimmed.replace(/^\/+/, "")
    const segments = (anchored ? pattern : `**/${pattern}`).split("/")
    if (pattern.length === 0 || segments.some(segment => segment.length === 0 || segment === "." || segment === "..")) {
      throw manifestRefusal(index + 1, `is not a path under the carried tree: ${JSON.stringify(line)}`)
    }
    rules.push({ negate, directoryOnly, segments: segments.map(segment => new Bun.Glob(segment)), anyDepth: segments.map(segment => segment === "**"), glob: new Bun.Glob(segments.join("/")) })
  }
  return { rules, run }
}

const listedBy = (manifest: CarryManifest, path: string, isDirectory: boolean, inherited: boolean): { readonly listed: boolean; readonly excluded: boolean } => {
  let listed = inherited
  let excluded = false
  for (const rule of manifest.rules) {
    if (rule.directoryOnly && !isDirectory) continue
    if (!rule.glob.match(path)) continue
    listed = !rule.negate
    excluded = rule.negate
  }
  return { listed, excluded }
}

const mayListBelow = (manifest: CarryManifest, path: string): boolean => {
  const directory = path.split("/")
  return manifest.rules.some(rule => {
    if (rule.negate) return false
    for (const [index, segment] of directory.entries()) {
      const pattern = rule.segments[index]
      if (pattern === undefined) return false
      if (rule.anyDepth[index]) return true
      if (!pattern.match(segment)) return false
    }
    return rule.segments.length > directory.length
  })
}

const parentOf = (path: string): string => path.split("/").slice(0, -1).join("/")

const carryReading = (manifest: CarryManifest) => {
  const below = new Map<string, boolean | undefined>([["", false]])
  const inheritedBelow = (directory: string): boolean | undefined => {
    if (below.has(directory)) return below.get(directory)
    const parent = inheritedBelow(parentOf(directory))
    const decision = parent === undefined ? undefined : listedBy(manifest, directory, true, parent)
    const inherited = decision === undefined || (!decision.listed && (decision.excluded || !mayListBelow(manifest, directory))) ? undefined : decision.listed
    below.set(directory, inherited)
    return inherited
  }
  const lists = (path: string, isDirectory: boolean): boolean => {
    const inherited = inheritedBelow(parentOf(path))
    return inherited !== undefined && listedBy(manifest, path, isDirectory, inherited).listed
  }
  return { inheritedBelow, lists }
}

export const carryListsPath = (manifest: CarryManifest, path: string, isDirectory: boolean): boolean =>
  carryReading(manifest).lists(path, isDirectory)

export type CarriedTreeFilter = {
  readonly visits: (directory: string) => boolean
  readonly lists: (file: string) => boolean
  readonly names: (symlink: string) => boolean
}

const isStaged = (path: string): boolean => path.split("/").at(-1)!.startsWith(CARRY_INCOMING_PREFIX)

const unlessStaged = (filter: CarriedTreeFilter): CarriedTreeFilter => ({
  visits: path => !isStaged(path) && filter.visits(path),
  lists: path => !isStaged(path) && filter.lists(path),
  names: path => !isStaged(path) && filter.names(path),
})

export const carryFilterOf = (manifest: CarryManifest, subtree: string): CarriedTreeFilter => {
  const within = (path: string) => subtree.length === 0 ? path : `${subtree}/${path}`
  const reading = carryReading(manifest)
  return unlessStaged({
    visits: path => reading.inheritedBelow(within(path)) !== undefined,
    lists: path => reading.lists(within(path), false),
    names: path => reading.lists(within(path), true) || reading.lists(within(path), false),
  })
}

export const listedFilesFilter = (files: readonly { readonly path: string }[]): CarriedTreeFilter => {
  const listed = new Set(files.map(file => file.path))
  const directories = new Set(files.flatMap(file => directoriesOf(file.path)))
  return unlessStaged({ visits: path => directories.has(path), lists: path => listed.has(path), names: () => true })
}

const maximumCarriedFiles = 4_096
const maximumCarriedBytes = 64 * 1024 * 1024

type CarriedEntry = Omit<CarriedFile, "sha256">

const walkCarriedTree = async (from: string, manifest: CarryManifest) => {
  const filter = carryFilterOf(manifest, "")
  const entries: CarriedEntry[] = []
  const skipped: string[] = []
  const roots = [from, await readStationSource(() => realpath(from))]
  const insideRoot = (resolved: string): string | null => {
    for (const root of roots) {
      const within = relative(root, resolved)
      if (!isAbsolute(within) && within !== "" && within !== ".." && !within.startsWith("../")) return within
    }
    return null
  }
  let bytes = 0
  const visit = async (directory: string, prefix: string): Promise<void> => {
    const names = (await readStationSource(() => readdir(directory))).sort()
    for (const name of names) {
      const path = prefix.length === 0 ? name : `${prefix}/${name}`
      const stats = await lstat(join(directory, name)).catch((error) => {
        if (isMissingOrLinkCycle(error)) return undefined
        throw sourceReadFailure(error) ?? error
      })
      if (stats === undefined) continue
      if (stats.isSymbolicLink()) {
        if (!filter.names(path)) continue
        const target = await readStationSource(() => readlink(join(directory, name)))
        const within = insideRoot(resolve(directory, target))
        if (within === null) { skipped.push(path); continue }
        const link = posix.relative(prefix, within)
        entries.push({ path, size: Buffer.byteLength(link), modifiedMs: stats.mtimeMs, inode: stats.ino, executable: false, link })
        continue
      }
      if (stats.isDirectory()) {
        if (filter.visits(path)) await visit(join(directory, name), path)
        continue
      }
      if (!stats.isFile() || !filter.lists(path)) continue
      bytes += stats.size
      entries.push({ path, size: stats.size, modifiedMs: stats.mtimeMs, inode: stats.ino, executable: (stats.mode & 0o111) !== 0, link: null })
    }
  }
  await visit(from, "")
  if (entries.length > maximumCarriedFiles) {
    throw new StationSourceFailure(`${from} lists ${entries.length.toLocaleString("en-US")} files to carry; a carried tree holds at most 4,096.`)
  }
  if (bytes > maximumCarriedBytes) {
    throw new StationSourceFailure(`${from} lists ${(bytes / 1024 / 1024).toFixed(1)} MiB to carry; a carried tree holds at most 64 MiB.`)
  }
  return { entries, skipped }
}

const sameEntry = (entry: CarriedEntry, file: CarriedFile | undefined): file is CarriedFile =>
  file !== undefined && file.size === entry.size && file.modifiedMs === entry.modifiedMs &&
  file.inode === entry.inode && file.executable === entry.executable && file.link === entry.link

export const collectCarriedTree = async (input: {
  readonly from: string
  readonly manifest: CarryManifest
  readonly previous: CarriedTree | null
  readonly files: TransferFilesystem
  readonly hash: CarryHasher
}): Promise<CarriedTree> => {
  const { entries, skipped } = await walkCarriedTree(input.from, input.manifest)
  const before = new Map(input.previous?.files.map(file => [file.path, file]))
  const files: CarriedFile[] = []
  for (const entry of entries) {
    const known = before.get(entry.path)
    if (sameEntry(entry, known)) {
      files.push(known)
      continue
    }
    if (entry.link !== null) {
      files.push({ ...entry, sha256: input.hash(Buffer.from(entry.link)) })
      continue
    }
    const path = join(input.from, entry.path)
    const contents = await readStableTransferFile(path, maximumCarriedBytes, input.files).catch((error: unknown) => {
      const code = (error as NodeJS.ErrnoException).code
      throw new StationSourceFailure(`${path} could not be read for the carry${typeof code === "string" ? ` (${code})` : `: ${error instanceof Error ? error.message : String(error)}`}`, { cause: error })
    })
    files.push({ ...entry, sha256: input.hash(contents) })
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  const previous = input.previous
  if (
    previous !== null &&
    files.length === previous.files.length &&
    files.every((file, index) => file === previous.files[index]) &&
    sameList(skipped, previous.skipped) &&
    sameList(input.manifest.run, previous.run)
  ) {
    return previous
  }
  return { digest: carriedTreeDigest(files, input.manifest.run, input.hash), files, skipped, run: input.manifest.run }
}

const sameList = (left: readonly string[], right: readonly string[]): boolean =>
  left.length === right.length && left.every((entry, index) => entry === right[index])

export const readCarryManifest = async (from: string): Promise<CarryManifest> => {
  const manifestPath = join(from, CARRY_MANIFEST_FILENAME)
  const missingManifest = (error: unknown): never => {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") {
      throw new StationSourceFailure(`${from} has no ${CARRY_MANIFEST_FILENAME} listing what to carry.`)
    }
    throw sourceReadFailure(error) ?? error
  }
  if ((await lstat(manifestPath).catch(missingManifest)).isSymbolicLink()) {
    throw new StationSourceFailure(`${manifestPath} is a symlink; the manifest must be a file in the carried tree.`)
  }
  return parseCarryManifest(await readFile(manifestPath, "utf8").catch(missingManifest))
}

export const fingerprintCarriedTree = async (input: {
  readonly from: string
  readonly previous: CarriedTree | null
  readonly files: TransferFilesystem
  readonly hash: CarryHasher
}): Promise<CarriedTree> =>
  collectCarriedTree({ ...input, manifest: await readCarryManifest(input.from) })

export const nodeCarriedFiles: TransferFilesystem = { open }

const isFiniteNumber = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value)
const isStringList = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === "string")

export const decodeCarriedTree = (value: unknown): CarriedTree => {
  const refuse = (): never => { throw new Error("The station discovery worker returned an invalid carried tree.") }
  if (typeof value !== "object" || value === null) return refuse()
  const tree = value as Record<string, unknown>
  if (typeof tree.digest !== "string" || !Array.isArray(tree.files) || !isStringList(tree.skipped) || !isStringList(tree.run)) return refuse()
  const files = tree.files.map((candidate: unknown): CarriedFile => {
    if (typeof candidate !== "object" || candidate === null) return refuse()
    const file = candidate as Record<string, unknown>
    if (
      typeof file.path !== "string" || !isFiniteNumber(file.size) || !isFiniteNumber(file.modifiedMs) ||
      !isFiniteNumber(file.inode) || typeof file.executable !== "boolean" || typeof file.sha256 !== "string" ||
      !(file.link === null || typeof file.link === "string")
    ) return refuse()
    return Object.freeze({ path: file.path, size: file.size, modifiedMs: file.modifiedMs, inode: file.inode, executable: file.executable, sha256: file.sha256, link: file.link })
  })
  return Object.freeze({ digest: tree.digest, files: Object.freeze(files), skipped: Object.freeze([...tree.skipped]), run: Object.freeze([...tree.run]) })
}

export type CarriedTreeResult = { readonly ok: true; readonly value: CarriedTree } | { readonly ok: false; readonly message: string }

export const inspectCarriedTrees = async (
  trees: readonly { readonly from: string; readonly previous: CarriedTree | null }[],
  options: DiscoveryJobOptions,
): Promise<readonly CarriedTreeResult[]> => {
  if (trees.length === 0) return Object.freeze([])
  const { worker = invokeStationDiscoveryWorker, ...job } = options
  const value = await worker({ kind: "carried", trees }, job)
  if (!Array.isArray(value) || value.length !== trees.length) {
    throw new Error("The station discovery worker returned invalid carried trees.")
  }
  return Object.freeze(value.map(result => decodeSourceResult(result, decodeCarriedTree)))
}
