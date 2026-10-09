import type { DaemonRuntime } from "../runtime/daemon-runtime"

import {
  lstat,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import {
  basename,
  dirname,
  extname,
  isAbsolute,
  join,
  posix,
  relative,
  resolve,
} from "node:path"

import {
  STATION_VIEW_MODULES,
  CARRIED_UI_DIRECTORY,
  DAEMON_SDK_SPECIFIERS,
  SHARED_UI_ALIAS,
  STATION_CONTROLLER_KIT_SPECIFIER,
} from "../../../../packages/protocol/src/station-view-surface"
import {
  resolveSharedUiModule,
  sharedUiProbeRootsFor,
  sharedUiRootFor,
} from "./station-view-resolution"
import { invokeStationDiscoveryWorker } from "./station-discovery-worker-dispatch"
import type { StationDiscoveryWorker } from "./station-discovery-worker-protocol"
import { digestEncodedStationTransferFiles } from "./station-transfer"
import { stationSettingsFilename } from "./station-settings"

export const STATION_ENTRY_FILENAME = "tend.station.ts"
export const STATION_VIEW_FILENAME = "tend.view.tsx"
export const LEGACY_STATION_ENTRY_FILENAME = "tend.context.ts"
export const STATION_ENTRY_FILENAMES = [STATION_ENTRY_FILENAME, LEGACY_STATION_ENTRY_FILENAME] as const
const STATION_ENTRY_EXTERNAL_SPECIFIERS = new Set([
  ...DAEMON_SDK_SPECIFIERS,
  STATION_CONTROLLER_KIT_SPECIFIER,
])
const STATION_VIEW_EXTERNAL_SPECIFIERS = new Set(
  Object.keys(STATION_VIEW_MODULES),
)

const sitsOut = (name: string): boolean =>
  name.startsWith(".") || name.toLowerCase().endsWith(".bak")

const isMissingOrLinkCycle = (error: unknown): boolean => {
  const code = (error as NodeJS.ErrnoException)?.code
  return code === "ENOENT" || code === "ELOOP"
}

const stablePath = (path: string): string => path.replaceAll("\\", "/")

export const wholeTreePathIdentity = (path: string): string => stablePath(path)

export type DiscoveredStationDirectory = {
  name: string
  directory: string
  entryPath: string
  origin: "native" | "written"
  failure?: string
  source?: string
  overlay?: string
}

export const discoverStationDirectoriesIn = async (
  stationsRoot: string,
): Promise<DiscoveredStationDirectory[]> => {
  let entries
  try {
    entries = await readdir(stationsRoot, { withFileTypes: true })
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return []
    throw error
  }
  const found: DiscoveredStationDirectory[] = []
  for (const entry of entries) {
    if (sitsOut(entry.name)) continue
    const directory = join(stationsRoot, entry.name)
    try {
      let isDirectory = entry.isDirectory()
      if (!isDirectory && entry.isSymbolicLink()) {
        isDirectory = (await stat(directory)).isDirectory()
      }
      if (!isDirectory) continue
      const entryName = await stationEntryNameInDirectory(directory)
      if (entryName === undefined) continue
      found.push({ name: entry.name, directory, entryPath: join(directory, entryName), origin: "written" })
    } catch (error) {
      if (isMissingOrLinkCycle(error)) continue
      const failure = sourceReadFailure(error)
      if (failure === undefined) throw error
      found.push({
        name: entry.name,
        directory,
        entryPath: join(directory, STATION_ENTRY_FILENAMES[0]),
        origin: "written",
        failure: failure.message,
      })
    }
  }
  found.sort((left, right) => left.name.localeCompare(right.name))
  return found
}

export const discoverStationDirectories = async (input: {
  stationsRoot: string
  nativeStationsRoot?: string
  composedStationsRoot?: string
}): Promise<DiscoveredStationDirectory[]> => {
  const written = await discoverStationDirectoriesIn(input.stationsRoot)
  const natives =
    input.nativeStationsRoot === undefined
      ? []
      : (await discoverStationDirectoriesIn(input.nativeStationsRoot)).map(
          (entry) => {
            const directory =
              input.composedStationsRoot === undefined
                ? entry.directory
                : join(input.composedStationsRoot, entry.name)
            return {
              ...entry,
              directory,
              entryPath: join(directory, basename(entry.entryPath)),
              origin: "native" as const,
              source: entry.directory,
              overlay: join(input.stationsRoot, entry.name),
            }
          },
        )
  const taken = new Set(written.map((entry) => entry.name))
  const native = natives.filter((entry) => !taken.has(entry.name))
  return [...written, ...native].sort((left, right) =>
    left.name.localeCompare(right.name),
  )
}

export const fingerprintOverlayDirectory = async (
  directory: string,
): Promise<string> => {
  const standing = await lstat(directory).then(
    () => true,
    (error) => {
      if (isMissingOrLinkCycle(error)) return false
      throw error
    },
  )
  if (!standing) return "absent"
  const hashes: Array<readonly [string, string]> = []
  const visit = async (
    current: string,
    logicalPrefix: string,
    ancestors: ReadonlySet<string>,
  ): Promise<void> => {
    let canonical: string
    try {
      canonical = await realpath(current)
    } catch {
      return
    }
    if (ancestors.has(canonical)) return
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(canonical)
    const entries = await readdir(current, { withFileTypes: true }).catch(
      () => [],
    )
    entries.sort((left, right) => left.name.localeCompare(right.name))
    const visitEntry = async (entry: (typeof entries)[number]): Promise<void> => {
      const source = join(current, entry.name)
      const logical =
        logicalPrefix.length === 0
          ? entry.name
          : `${logicalPrefix}/${entry.name}`
      const stats = await stat(source).catch((error) => {
        if (isMissingOrLinkCycle(error)) return undefined
        throw error
      })
      if (stats?.isDirectory() === true) {
        if (entry.name !== "node_modules") {
          await visit(source, logical, nextAncestors)
        }
        return
      }
      if (stats?.isFile() === true) {
        const bytes = await readFile(source).catch(() => undefined)
        if (bytes !== undefined) {
          hashes.push([stablePath(logical), String(Bun.hash(bytes))])
        }
      }
    }
    for (const entry of entries) {
      if (!sitsOut(entry.name)) await visitEntry(entry)
    }
  }
  await visit(directory, "", new Set())
  hashes.sort(([left], [right]) => left.localeCompare(right))
  return String(Bun.hash(JSON.stringify(hashes)))
}

export type DirectoryFingerprint = {
  whole: string
  activation: string
}

export class StationSourceFailure extends Error {}

const sourceReadFailure = (error: unknown): StationSourceFailure | undefined => {
  if (error instanceof StationSourceFailure) return error
  if (!(error instanceof Error)) return undefined
  const code = (error as NodeJS.ErrnoException).code
  if (code === undefined || !["ENOENT", "ENOTDIR", "EISDIR", "EACCES", "EPERM", "ELOOP"].includes(code)) return undefined
  return Object.assign(new StationSourceFailure(error.message, { cause: error }), { code })
}

const readStationSource = async <T>(read: () => Promise<T>): Promise<T> => {
  try { return await read() }
  catch (error) { throw sourceReadFailure(error) ?? error }
}

export const stationEntryNameIn = (
  holdsEntry: (filename: string) => boolean,
  subject: string,
): string | undefined => {
  const present = STATION_ENTRY_FILENAMES.filter(holdsEntry)
  if (present.length > 1) {
    throw new StationSourceFailure(
      `${subject} holds both ${STATION_ENTRY_FILENAMES[0]} and ${STATION_ENTRY_FILENAMES[1]} — keep one.`,
    )
  }
  return present[0]
}

export const stationEntryNameInDirectory = async (
  directory: string,
): Promise<string | undefined> => {
  const present = new Set<string>()
  for (const filename of STATION_ENTRY_FILENAMES) {
    const stats = await stat(join(directory, filename)).catch((error) => {
      if (isMissingOrLinkCycle(error)) return undefined
      throw error
    })
    if (stats?.isFile() === true) present.add(filename)
  }
  return stationEntryNameIn((filename) => present.has(filename), directory)
}

export type DirectoryFingerprintResult =
  | { readonly ok: true; readonly value: DirectoryFingerprint }
  | { readonly ok: false; readonly message: string }

export type DirectoryFingerprinter = (
  directory: string,
) => Promise<DirectoryFingerprint>

export type StationTransferFile = {
  readonly path: string
  readonly contents: string
}

export type StationTransferSnapshot = {
  readonly files: readonly StationTransferFile[]
  readonly fingerprint: DirectoryFingerprint
  readonly transferDigest: string
}

const maximumTransferFiles = 4_096
const maximumTransferBytes = 64 * 1024 * 1024
const transferBudgetExceeded = (): Error =>
  new StationSourceFailure("The station transfer exceeds its 4,096-file or 64 MiB limit.")
const transferChanged = (): Error =>
  new StationSourceFailure("The station changed during transfer collection.")

export type TransferFilesystem = { readonly open: typeof open }

const readStableTransferFile = async (
  path: string,
  remainingBytes: number,
  files: TransferFilesystem,
): Promise<Uint8Array> => {
  const handle = await files.open(path, "r")
  try {
    const before = await handle.stat()
    if (!before.isFile()) throw transferChanged()
    if (before.size > remainingBytes) throw transferBudgetExceeded()
    const bytes = Buffer.alloc(before.size)
    let offset = 0
    while (offset < bytes.byteLength) {
      const read = await handle.read(
        bytes,
        offset,
        bytes.byteLength - offset,
        offset,
      )
      if (read.bytesRead === 0) throw transferChanged()
      offset += read.bytesRead
    }
    const overflow = Buffer.alloc(1)
    const extra = await handle.read(overflow, 0, 1, bytes.byteLength)
    const after = await handle.stat()
    const standing = await lstat(path)
    if (
      extra.bytesRead !== 0 ||
      !after.isFile() ||
      after.dev !== before.dev ||
      after.ino !== before.ino ||
      after.size !== before.size ||
      after.mtimeMs !== before.mtimeMs ||
      after.ctimeMs !== before.ctimeMs ||
      standing.isSymbolicLink() ||
      !standing.isFile() ||
      standing.dev !== after.dev ||
      standing.ino !== after.ino ||
      standing.size !== after.size ||
      standing.mtimeMs !== after.mtimeMs ||
      standing.ctimeMs !== after.ctimeMs
    ) {
      throw transferChanged()
    }
    return bytes
  } finally {
    await handle.close()
  }
}

export const CARRY_MANIFEST_FILENAME = ".tend-carry"

type CarryRule = {
  readonly negate: boolean
  readonly directoryOnly: boolean
  readonly segments: readonly string[]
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
}

export type CarriedTree = {
  readonly digest: string
  readonly files: readonly CarriedFile[]
  readonly skipped: readonly string[]
  readonly run: readonly string[]
}

export type CarryHasher = (bytes: Uint8Array) => string

export const sha256Hex: CarryHasher = (bytes) => new Bun.CryptoHasher("sha256").update(bytes).digest("hex")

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
    rules.push({ negate, directoryOnly, segments, glob: new Bun.Glob(segments.join("/")) })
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
      if (pattern === "**") return true
      if (!new Bun.Glob(pattern).match(segment)) return false
    }
    return rule.segments.length > directory.length
  })
}

const inheritedBelow = (manifest: CarryManifest, directory: string): boolean | undefined => {
  if (directory.length === 0) return false
  const parts = directory.split("/")
  let inherited = false
  for (let index = 1; index <= parts.length; index++) {
    const ancestor = parts.slice(0, index).join("/")
    const decision = listedBy(manifest, ancestor, true, inherited)
    if (!decision.listed && (decision.excluded || !mayListBelow(manifest, ancestor))) return undefined
    inherited = decision.listed
  }
  return inherited
}

const parentOf = (path: string): string => path.split("/").slice(0, -1).join("/")

export const carryListsPath = (manifest: CarryManifest, path: string, isDirectory: boolean): boolean => {
  const inherited = inheritedBelow(manifest, parentOf(path))
  return inherited !== undefined && listedBy(manifest, path, isDirectory, inherited).listed
}

export const carryFilterOf = (manifest: CarryManifest, subtree: string) => {
  const within = (path: string) => `${subtree}/${path}`
  return {
    visits: (path: string) => inheritedBelow(manifest, within(path)) !== undefined,
    lists: (path: string) => carryListsPath(manifest, within(path), false),
    names: (path: string) => carryListsPath(manifest, within(path), true) || carryListsPath(manifest, within(path), false),
  }
}

export const CARRY_INCOMING_PREFIX = ".tend-carry-incoming-"

const maximumCarriedFiles = 4_096
const maximumCarriedBytes = 64 * 1024 * 1024

type CarriedEntry = Omit<CarriedFile, "sha256">

const walkCarriedTree = async (from: string, manifest: CarryManifest) => {
  const entries: CarriedEntry[] = []
  const skipped: string[] = []
  let bytes = 0
  const visit = async (directory: string, prefix: string, inherited: boolean): Promise<void> => {
    const names = (await readStationSource(() => readdir(directory))).sort()
    for (const name of names) {
      if (name.startsWith(CARRY_INCOMING_PREFIX)) continue
      const path = prefix.length === 0 ? name : `${prefix}/${name}`
      const stats = await lstat(join(directory, name)).catch((error) => {
        if (isMissingOrLinkCycle(error)) return undefined
        throw sourceReadFailure(error) ?? error
      })
      if (stats === undefined) continue
      if (stats.isSymbolicLink()) {
        if (listedBy(manifest, path, true, inherited).listed || listedBy(manifest, path, false, inherited).listed) skipped.push(path)
        continue
      }
      if (stats.isDirectory()) {
        const decision = listedBy(manifest, path, true, inherited)
        if (decision.listed || (!decision.excluded && mayListBelow(manifest, path))) {
          await visit(join(directory, name), path, decision.listed)
        }
        continue
      }
      if (!stats.isFile() || !listedBy(manifest, path, false, inherited).listed) continue
      bytes += stats.size
      entries.push({ path, size: stats.size, modifiedMs: stats.mtimeMs, inode: stats.ino, executable: (stats.mode & 0o111) !== 0 })
    }
  }
  await visit(from, "", false)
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
  file.inode === entry.inode && file.executable === entry.executable

export const collectCarriedTree = async (input: {
  readonly from: string
  readonly manifest: CarryManifest
  readonly previous: CarriedTree | null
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
    const contents = await readStationSource(() => readStableTransferFile(join(input.from, entry.path), maximumCarriedBytes, { open }))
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
  const digest = input.hash(Buffer.from(JSON.stringify({
    files: files.map(file => [file.path, file.sha256, file.executable]),
    run: input.manifest.run,
  })))
  return { digest, files, skipped, run: input.manifest.run }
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
  readonly hash: CarryHasher
}): Promise<CarriedTree> =>
  collectCarriedTree({ from: input.from, manifest: await readCarryManifest(input.from), previous: input.previous, hash: input.hash })

type ResolvedGraph = {
  readonly success: boolean
  readonly loadedRealPaths: ReadonlySet<string>
  readonly loadedModules: ReadonlyArray<{
    readonly path: string
    readonly realPath: string
  }>
  readonly edges: ReadonlyArray<{
    readonly importer: string
    readonly importerPath: string
    readonly resolveDir: string
    readonly specifier: string
    readonly kind: Bun.ImportKind
  }>
}

const collectResolvedGraph = async (
  entryPath: string,
  externalSpecifiers: ReadonlySet<string>,
  name: string,
  target: "bun" | "browser",
  readModule: (
    path: string,
  ) => Promise<{ readonly realPath: string; readonly bytes: Uint8Array }>,
  sharedUiProbeRoots?: readonly string[],
): Promise<ResolvedGraph> => {
  const loadedPaths = new Map<string, string>()
  let captureFailure: unknown
  const collectedEdges: Array<{
    readonly importer: string
    readonly resolveDir: string
    readonly specifier: string
    readonly kind: Bun.ImportKind
  }> = []
  const graphPlugin: Bun.BunPlugin = {
    name,
    setup(build) {
      build.onResolve({ filter: /.*/ }, async (args) => {
        if (args.importer.length > 0) {
          collectedEdges.push({
            importer: args.importer,
            resolveDir: args.resolveDir,
            specifier: args.path,
            kind: args.kind,
          })
        }
        if (externalSpecifiers.has(args.path)) {
          return { path: args.path, external: true }
        }
        if (
          sharedUiProbeRoots !== undefined &&
          args.path.startsWith(SHARED_UI_ALIAS)
        ) {
          return { path: await resolveSharedUiModule(args.path, sharedUiProbeRoots) }
        }
        return undefined
      })
      build.onLoad({ filter: /.*/ }, async ({ path }) => {
        try {
          const captured = await readModule(path)
          loadedPaths.set(path, captured.realPath)
          return { contents: captured.bytes }
        } catch (error) {
          captureFailure ??= error
          throw error
        }
      })
    },
  }
  const buildResult = await Bun.build({
    entrypoints: [entryPath],
    format: "esm",
    packages: "bundle",
    plugins: [graphPlugin],
    splitting: false,
    sourcemap: "none",
    target,
    throw: false,
  }).catch(() => undefined)
  if (captureFailure !== undefined) throw captureFailure

  const loadedRealPaths = new Set<string>()
  const loadedModules: Array<{ path: string; realPath: string }> = []
  for (const [graphPath, realPath] of loadedPaths) {
    loadedRealPaths.add(realPath)
    loadedModules.push({ path: graphPath, realPath })
  }
  loadedModules.sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  )
  const edgeByIdentity = new Map<
    string,
    {
      readonly importer: string
      readonly importerPath: string
      readonly resolveDir: string
      readonly specifier: string
      readonly kind: Bun.ImportKind
    }
  >()
  for (const edge of collectedEdges) {
    const importer = loadedPaths.get(edge.importer)
    if (importer === undefined) continue
    if (!loadedRealPaths.has(importer)) continue
    const resolved = {
      importer,
      importerPath: edge.importer,
      resolveDir: edge.resolveDir,
      specifier: edge.specifier,
      kind: edge.kind,
    }
    edgeByIdentity.set(JSON.stringify(resolved), resolved)
  }
  const edges = [...edgeByIdentity.values()]
  edges.sort((left, right) =>
    JSON.stringify(left).localeCompare(JSON.stringify(right)),
  )
  return {
    success: buildResult?.success === true,
    loadedRealPaths,
    loadedModules,
    edges,
  }
}

export const collectStationTransferSnapshotInProcess = async (
  directory: string,
  filesystem: TransferFilesystem = { open },
): Promise<StationTransferSnapshot> => {
  const canonicalDirectory = await readStationSource(() => realpath(directory))
  const entryName = await stationEntryNameInDirectory(directory)
  if (entryName === undefined) {
    throw new StationSourceFailure(
      `${directory} holds neither ${STATION_ENTRY_FILENAMES[0]} nor ${STATION_ENTRY_FILENAMES[1]}.`,
    )
  }
  const files = new Map<
    string,
    StationTransferFile & { readonly realPath: string }
  >()
  const linkedDirectories: Array<{
    readonly physicalRoot: string
    readonly logicalRoot: string
    readonly sourcePath: string
    readonly nodeModulesRoot: boolean
  }> = []
  const bytesByRealPath = new Map<string, Uint8Array>()
  let capturedBytes = 0
  let totalBytes = 0
  const capture = async (
    source: string,
  ): Promise<{ readonly realPath: string; readonly bytes: Uint8Array }> => {
    const physicalPath = await readStationSource(() => realpath(source))
    const existing = bytesByRealPath.get(physicalPath)
    if (existing !== undefined) return { realPath: physicalPath, bytes: existing }
    if (bytesByRealPath.size >= maximumTransferFiles) {
      throw transferBudgetExceeded()
    }
    const sourceStat = await readStationSource(() => stat(physicalPath))
    if (!sourceStat.isFile()) throw transferChanged()
    if (sourceStat.size > maximumTransferBytes - capturedBytes) {
      throw transferBudgetExceeded()
    }
    const bytes = await readStationSource(() => readStableTransferFile(
      physicalPath,
      maximumTransferBytes - capturedBytes,
      filesystem,
    ))
    capturedBytes += bytes.byteLength
    if (capturedBytes > maximumTransferBytes) throw transferBudgetExceeded()
    bytesByRealPath.set(physicalPath, bytes)
    return { realPath: physicalPath, bytes }
  }
  const addFile = async (path: string, source: string): Promise<void> => {
    const logicalPath = stablePath(path)
    const captured = await capture(source)
    const existing = files.get(logicalPath)
    if (existing !== undefined) {
      if (existing.realPath !== captured.realPath) {
        throw new StationSourceFailure("The station transfer layout is ambiguous.")
      }
      return
    }
    if (files.size >= maximumTransferFiles) throw transferBudgetExceeded()
    if (captured.bytes.byteLength > maximumTransferBytes - totalBytes) {
      throw transferBudgetExceeded()
    }
    totalBytes += captured.bytes.byteLength
    if (totalBytes > maximumTransferBytes) throw transferBudgetExceeded()
    files.set(logicalPath, {
      path: logicalPath,
      realPath: captured.realPath,
      contents: Buffer.from(captured.bytes).toString("base64"),
    })
  }
  const visit = async (
    current: string,
    logicalPrefix: string,
    ancestors: ReadonlySet<string>,
    linked: boolean,
  ): Promise<void> => {
    let canonical: string
    try {
      canonical = await readStationSource(() => realpath(current))
    } catch (error) {
      if (isMissingOrLinkCycle(error)) return
      throw error
    }
    if (ancestors.has(canonical)) return
    if (linked) {
      linkedDirectories.push({
        physicalRoot: stablePath(canonical),
        logicalRoot: logicalPrefix,
        sourcePath: current,
        nodeModulesRoot: false,
      })
    }
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(canonical)
    const entries = await readStationSource(() => readdir(current, { withFileTypes: true }))
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (sitsOut(entry.name)) continue
      const source = join(current, entry.name)
      const logicalPath =
        logicalPrefix.length === 0
          ? entry.name
          : `${logicalPrefix}/${entry.name}`
      let stats
      try {
        stats = await readStationSource(() => stat(source))
      } catch (error) {
        if (isMissingOrLinkCycle(error)) continue
        throw error
      }
      if (stats.isDirectory()) {
        if (entry.name === "node_modules") continue
        await visit(source, logicalPath, nextAncestors, entry.isSymbolicLink())
      } else if (stats.isFile()) {
        try {
          await addFile(logicalPath, source)
        } catch (error) {
          if (!isMissingOrLinkCycle(error)) throw error
        }
      }
    }
  }
  await visit(directory, "", new Set(), false)

  const seenNodeModulesRoots = new Set<string>()
  for (const start of [...new Set([resolve(directory), canonicalDirectory])]) {
    let current = start
    while (true) {
      const sourcePath = join(current, "node_modules")
      try {
        const standing = await readStationSource(() => lstat(sourcePath))
        if (standing.isSymbolicLink()) {
          const physicalRoot = stablePath(
            await readStationSource(() => realpath(sourcePath)),
          )
          const identity = JSON.stringify([sourcePath, physicalRoot])
          if (
            (await readStationSource(() => stat(sourcePath))).isDirectory() &&
            !seenNodeModulesRoots.has(identity)
          ) {
            seenNodeModulesRoots.add(identity)
            linkedDirectories.push({
              physicalRoot,
              logicalRoot: "node_modules",
              sourcePath,
              nodeModulesRoot: true,
            })
          }
        }
      } catch (error) {
        if (!isMissingOrLinkCycle(error)) throw error
      }
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }

  const entryGraph = await collectResolvedGraph(
    join(directory, entryName),
    STATION_ENTRY_EXTERNAL_SPECIFIERS,
    "tend-station-transfer-entry-graph",
    "bun",
    capture,
  )
  const viewPath = join(directory, STATION_VIEW_FILENAME)
  let viewGraph: ResolvedGraph | undefined
  try {
    if ((await readStationSource(() => stat(viewPath))).isFile()) {
      viewGraph = await collectResolvedGraph(
        viewPath,
        STATION_VIEW_EXTERNAL_SPECIFIERS,
        "tend-station-transfer-view-graph",
        "browser",
        capture,
        sharedUiProbeRootsFor(directory),
      )
    }
  } catch (error) {
    if (!isMissingOrLinkCycle(error)) throw error
  }

  const outsideStation = (path: string): boolean => {
    const identity = stablePath(relative(canonicalDirectory, path))
    return (
      identity === ".." ||
      identity.startsWith("../") ||
      posix.isAbsolute(identity)
    )
  }
  const authoredSharedUiRoots = await (async () => {
    const derived = stablePath(sharedUiRootFor(directory))
    try {
      const canonical = stablePath(await readStationSource(() => realpath(sharedUiRootFor(directory))))
      return canonical === derived ? [derived] : [derived, canonical]
    } catch {
      return [derived]
    }
  })()
  const inside = (root: string, path: string): boolean => {
    const identity = posix.relative(root, stablePath(path))
    return (
      identity !== ".." &&
      !identity.startsWith("../") &&
      !posix.isAbsolute(identity)
    )
  }
  const verifyLinkedDirectory = async (
    directoryLink: (typeof linkedDirectories)[number],
  ): Promise<void> => {
    const currentRoot = await readStationSource(() =>
      realpath(directoryLink.sourcePath),
    ).catch((error) => {
      if (isMissingOrLinkCycle(error)) throw transferChanged()
      throw error
    })
    const standing = await readStationSource(() => lstat(directoryLink.sourcePath))
    if (
      !standing.isSymbolicLink() ||
      stablePath(currentRoot) !== directoryLink.physicalRoot
    ) {
      throw transferChanged()
    }
  }
  const usedLinkedDirectories = new Set<(typeof linkedDirectories)[number]>()
  const reachedNodeModulesRoots = new Set<(typeof linkedDirectories)[number]>()
  for (const graph of [entryGraph, ...(viewGraph === undefined ? [] : [viewGraph])]) {
    for (const edge of graph.edges) {
      if (
        edge.specifier.startsWith("./") ||
        edge.specifier.startsWith("../") ||
        isAbsolute(edge.specifier) ||
        edge.specifier.startsWith("node:")
      ) {
        continue
      }
      const specifierParts = edge.specifier.split("/")
      const packageName = specifierParts[0]?.startsWith("@")
        ? specifierParts.slice(0, 2).join("/")
        : specifierParts[0]
      let root: (typeof linkedDirectories)[number] | undefined
      for (const candidate of linkedDirectories) {
        if (
          !candidate.nodeModulesRoot ||
          packageName === undefined
        ) {
          continue
        }
        const packagePhysicalRoot = resolve(candidate.physicalRoot, packageName)
        const importReachedGraph = graph.loadedModules.some(
          (module) => inside(packagePhysicalRoot, module.realPath),
        )
        if (!importReachedGraph) continue
        const parentPath = dirname(candidate.sourcePath)
        const canonicalParent = stablePath(
          await readStationSource(() => realpath(parentPath)),
        )
        if (
          inside(parentPath, edge.resolveDir) ||
          inside(canonicalParent, edge.resolveDir)
        ) {
          if (
            root === undefined ||
            candidate.physicalRoot.length > root.physicalRoot.length
          ) {
            root = candidate
          }
        }
      }
      if (root !== undefined) reachedNodeModulesRoots.add(root)
    }
  }
  const packageRootFor = (logicalPath: string): string => {
    const parts = logicalPath.split("/")
    let marker = -1
    for (let index = 0; index < parts.length; index += 1) {
      if (parts[index] === "node_modules") marker = index
    }
    const packageName = parts[marker + 1]
    if (marker < 0 || packageName === undefined) {
      throw new StationSourceFailure("The station transfer layout is ambiguous.")
    }
    const end = packageName.startsWith("@") ? marker + 3 : marker + 2
    if (parts.length < end) {
      throw new StationSourceFailure("The station transfer layout is ambiguous.")
    }
    return parts.slice(0, end).join("/")
  }
  const projectPackageBoundaries = async (
    loadedPath: string,
    projectedPaths: ReadonlySet<string>,
    logicalBase: string,
  ): Promise<void> => {
    for (const projectedPath of projectedPaths) {
      let current = dirname(loadedPath)
      let logicalCurrent = posix.dirname(projectedPath)
      while (true) {
        const identity = posix.relative(logicalBase, logicalCurrent)
        if (
          identity === ".." ||
          identity.startsWith("../") ||
          posix.isAbsolute(identity)
        ) {
          throw new StationSourceFailure("The station transfer layout is ambiguous.")
        }
        const manifest = join(current, "package.json")
        try {
          if ((await readStationSource(() => stat(manifest))).isFile()) {
            await addFile(
              posix.join(logicalCurrent, "package.json"),
              manifest,
            )
          }
        } catch (error) {
          if (!isMissingOrLinkCycle(error)) throw error
        }
        if (logicalCurrent === logicalBase) break
        const parent = dirname(current)
        const logicalParent = posix.dirname(logicalCurrent)
        if (parent === current || logicalParent === logicalCurrent) {
          throw new StationSourceFailure("The station transfer layout is ambiguous.")
        }
        current = parent
        logicalCurrent = logicalParent
      }
    }
  }
  const independentlyProjectedModules = new Set<string>()
  const moduleIdentity = (module: { path: string; realPath: string }): string =>
    JSON.stringify([module.path, module.realPath])
  for (const graph of [
    entryGraph,
    ...(viewGraph === undefined ? [] : [viewGraph]),
  ]) {
    for (const edge of graph.edges) {
      if (
        (edge.specifier.startsWith("./") ||
          edge.specifier.startsWith("../") ||
          isAbsolute(edge.specifier)) &&
        !outsideStation(edge.importer) &&
        outsideStation(resolve(edge.resolveDir, edge.specifier))
      ) {
        if (edge.specifier.startsWith("../")) {
          const importer = stablePath(
            relative(canonicalDirectory, edge.importerPath),
          )
          throw new StationSourceFailure(
            `The station ${JSON.stringify(basename(directory))} cannot be transferred: ${JSON.stringify(importer)} imports ${JSON.stringify(edge.specifier)}, which resolves outside that station. Use an in-station path such as "./lib/...".`,
          )
        }
        throw new StationSourceFailure("The station transfer layout is ambiguous.")
      }
    }
    for (const module of graph.loadedModules) {
      let projected: string
      let logicalBase: string
      if (outsideStation(module.path)) {
        const physicalPath = stablePath(module.path)
        const dependencyRoot = [...reachedNodeModulesRoots]
          .filter((root) => inside(root.physicalRoot, module.realPath))
          .sort((left, right) => right.physicalRoot.length - left.physicalRoot.length)[0]
        if (dependencyRoot !== undefined) {
          await verifyLinkedDirectory(dependencyRoot)
          usedLinkedDirectories.add(dependencyRoot)
          const dependencyRelative = stablePath(
            relative(dependencyRoot.physicalRoot, module.realPath),
          )
          projected = posix.join("node_modules", dependencyRelative)
          logicalBase = packageRootFor(projected)
          await addFile(projected, module.realPath)
          await projectPackageBoundaries(
            module.path,
            new Set([projected]),
            logicalBase,
          )
          independentlyProjectedModules.add(moduleIdentity(module))
          continue
        }
        const authoredSharedUiRoot = authoredSharedUiRoots.find((root) =>
          physicalPath.startsWith(`${root}/`),
        )
        if (authoredSharedUiRoot !== undefined) {
          projected = posix.join(
            CARRIED_UI_DIRECTORY,
            physicalPath.slice(authoredSharedUiRoot.length + 1),
          )
          logicalBase = CARRIED_UI_DIRECTORY
          if (
            projected === ".." ||
            projected.startsWith("../") ||
            posix.isAbsolute(projected)
          ) {
            throw new StationSourceFailure("The station transfer layout is ambiguous.")
          }
          await addFile(projected, module.realPath)
          await projectPackageBoundaries(
            module.path,
            new Set([projected]),
            logicalBase,
          )
          independentlyProjectedModules.add(moduleIdentity(module))
          continue
        }
        const marker = "/node_modules/"
        const markerIndex = physicalPath.lastIndexOf(marker)
        if (markerIndex < 0) continue
        const packageParent = physicalPath.slice(0, markerIndex) || "/"
        const stationFromPackageParent = posix.relative(
          packageParent,
          stablePath(canonicalDirectory),
        )
        if (
          stationFromPackageParent === ".." ||
          stationFromPackageParent.startsWith("../") ||
          posix.isAbsolute(stationFromPackageParent)
        ) {
          continue
        }
        projected = posix.join(
          "node_modules",
          physicalPath.slice(markerIndex + marker.length),
        )
        const parts = projected.split("/")
        logicalBase = parts[1]?.startsWith("@")
          ? parts.slice(0, 3).join("/")
          : parts.slice(0, 2).join("/")
      } else {
        projected = posix.normalize(
          stablePath(relative(canonicalDirectory, module.path)),
        )
        logicalBase = "."
      }
      if (
        projected === ".." ||
        projected.startsWith("../") ||
        posix.isAbsolute(projected)
      ) {
        throw new StationSourceFailure("The station transfer layout is ambiguous.")
      }
      await addFile(projected, module.realPath)
      await projectPackageBoundaries(
        module.path,
        new Set([projected]),
        logicalBase,
      )
      if (outsideStation(module.path)) {
        independentlyProjectedModules.add(moduleIdentity(module))
      }
    }
  }
  const anchors = [...files.values()].filter((file) =>
    outsideStation(file.realPath) && !file.path.startsWith("node_modules/"),
  )
  const linkedDirectoriesByDepth = [...linkedDirectories].sort(
    (left, right) => right.logicalRoot.length - left.logicalRoot.length,
  )
  const linkedDirectoryFor = (logicalPath: string, realPath: string) =>
    linkedDirectoriesByDepth.find(({ physicalRoot, logicalRoot }) => {
      if (!inside(physicalRoot, realPath) || !inside(logicalRoot, logicalPath)) {
        return false
      }
      const fromRoot = posix.relative(logicalRoot, logicalPath)
      return stablePath(resolve(physicalRoot, fromRoot)) === stablePath(realPath)
    })
  for (const anchor of anchors.sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  )) {
    const linkedDirectory = linkedDirectoryFor(anchor.path, anchor.realPath)
    if (linkedDirectory !== undefined) {
      await verifyLinkedDirectory(linkedDirectory)
      usedLinkedDirectories.add(linkedDirectory)
    }
    const logicalBase = linkedDirectory?.logicalRoot ?? posix.dirname(anchor.path)
    const components: ResolvedGraph[] = []
    if (entryGraph.loadedRealPaths.has(anchor.realPath)) {
      components.push(
        await collectResolvedGraph(
          anchor.realPath,
          STATION_ENTRY_EXTERNAL_SPECIFIERS,
          "tend-station-transfer-entry-component",
          "bun",
          capture,
        ),
      )
    }
    if (viewGraph?.loadedRealPaths.has(anchor.realPath)) {
      components.push(
        await collectResolvedGraph(
          anchor.realPath,
          STATION_VIEW_EXTERNAL_SPECIFIERS,
          "tend-station-transfer-view-component",
          "browser",
          capture,
          sharedUiProbeRootsFor(directory),
        ),
      )
    }

    const projectionFor = (loadedPath: string): string => {
      const projected = posix.normalize(
        posix.join(
          posix.dirname(anchor.path),
          stablePath(relative(dirname(anchor.realPath), loadedPath)),
        ),
      )
      if (
        projected === ".." ||
        projected.startsWith("../") ||
        posix.isAbsolute(projected)
      ) {
        throw new StationSourceFailure("The station transfer layout is ambiguous.")
      }
      return projected
    }
    const project = async (
      loadedPath: string,
      loadedRealPath: string,
    ): Promise<void> => {
      await addFile(projectionFor(loadedPath), loadedRealPath)
    }
    for (const component of components) {
      const projections = new Map<string, Set<string>>([
        [anchor.realPath, new Set([anchor.path])],
      ])
      const extensions = [
        ...new Set(component.loadedModules.map(({ path }) => extname(path))),
      ]
      let changed = true
      while (changed) {
        changed = false
        for (const edge of component.edges) {
          const importerPaths = projections.get(edge.importer)
          if (
            importerPaths === undefined ||
            (!edge.specifier.startsWith("./") &&
              !edge.specifier.startsWith("../"))
          ) {
            continue
          }
          const unresolved = resolve(edge.resolveDir, edge.specifier)
          const unresolvedOffset = stablePath(relative(edge.resolveDir, unresolved))
          const importerProjections = [...importerPaths].map((path) => {
            const directoryLink = linkedDirectory === undefined
              ? undefined
              : linkedDirectoryFor(path, edge.importer)
            const base = directoryLink?.logicalRoot ?? (
              linkedDirectory === undefined ? logicalBase : posix.dirname(path)
            )
            return { path, directoryLink, base }
          })
          for (const importer of importerProjections) {
            const projected = posix.normalize(
              posix.join(posix.dirname(importer.path), unresolvedOffset),
            )
            if (
              !inside(importer.base, projected) ||
              (importer.directoryLink !== undefined &&
                !inside(importer.directoryLink.physicalRoot, unresolved))
            ) {
              throw new StationSourceFailure("The station transfer layout is ambiguous.")
            }
          }
          const unresolvedExtension = extname(unresolved)
          const bases =
            unresolvedExtension.length === 0
              ? [unresolved]
              : [unresolved, unresolved.slice(0, -unresolvedExtension.length)]
          const candidates = new Set<string>()
          for (const base of bases) {
            candidates.add(base)
            for (const extension of extensions) {
              candidates.add(base + extension)
              candidates.add(join(base, "index" + extension))
            }
          }
          const targets = new Map<string, string>()
          for (const candidate of candidates) {
            try {
              const realPath = await readStationSource(() => realpath(candidate))
              if (component.loadedRealPaths.has(realPath)) {
                targets.set(realPath, candidate)
              }
            } catch (error) {
              if (
                !isMissingOrLinkCycle(error) &&
                (error as NodeJS.ErrnoException)?.code !== "ENOTDIR"
              ) {
                throw error
              }
            }
          }
          if (targets.size !== 1) {
            if (importerProjections.some(({ directoryLink }) => directoryLink !== undefined)) {
              throw new StationSourceFailure("The station transfer layout is ambiguous.")
            }
            continue
          }
          const [targetRealPath, targetPath] = targets.entries().next().value!
          const relativeTarget = stablePath(relative(edge.resolveDir, targetPath))
          const targetProjections = projections.get(targetRealPath) ?? new Set()
          for (const importer of importerProjections) {
            const projected = posix.normalize(
              posix.join(posix.dirname(importer.path), relativeTarget),
            )
            if (
              projected === ".." ||
              projected.startsWith("../") ||
              posix.isAbsolute(projected) ||
              !inside(importer.base, projected)
            ) {
              throw new StationSourceFailure("The station transfer layout is ambiguous.")
            }
            if (
              importer.directoryLink !== undefined &&
              !inside(importer.directoryLink.physicalRoot, targetRealPath)
            ) {
              const targetDirectory = linkedDirectoryFor(projected, targetRealPath)
              if (
                targetDirectory === undefined ||
                targetDirectory.logicalRoot === importer.directoryLink.logicalRoot ||
                !inside(importer.directoryLink.logicalRoot, targetDirectory.logicalRoot)
              ) {
                throw new StationSourceFailure("The station transfer layout is ambiguous.")
              }
              await verifyLinkedDirectory(targetDirectory)
              usedLinkedDirectories.add(targetDirectory)
            }
            if (targetProjections.has(projected)) continue
            await addFile(projected, targetRealPath)
            targetProjections.add(projected)
            changed = true
          }
          projections.set(targetRealPath, targetProjections)
        }
      }

      for (const module of component.loadedModules) {
        if (independentlyProjectedModules.has(moduleIdentity(module))) continue
        let moduleProjections: ReadonlySet<string>
        if (
          module.realPath !== anchor.realPath &&
          !projections.has(module.realPath)
        ) {
          if (
            linkedDirectory !== undefined &&
            !inside(linkedDirectory.physicalRoot, module.realPath)
          ) {
            throw new StationSourceFailure("The station transfer layout is ambiguous.")
          }
          await project(module.path, module.realPath)
          moduleProjections = new Set([projectionFor(module.path)])
        } else {
          moduleProjections =
            projections.get(module.realPath) ?? new Set([anchor.path])
        }
        for (const projectedPath of moduleProjections) {
          const moduleDirectory = linkedDirectory === undefined
            ? undefined
            : linkedDirectoryFor(projectedPath, module.realPath)
          if (moduleDirectory !== undefined) {
            await verifyLinkedDirectory(moduleDirectory)
            usedLinkedDirectories.add(moduleDirectory)
          }
          const moduleBase = moduleDirectory?.logicalRoot ?? (
            linkedDirectory === undefined
              ? logicalBase
              : posix.dirname(projectedPath)
          )
          await projectPackageBoundaries(
            module.path,
            new Set([projectedPath]),
            moduleBase,
          )
        }
      }
    }
  }
  for (const directoryLink of usedLinkedDirectories) {
    await verifyLinkedDirectory(directoryLink)
  }

  const collected = [...files.values()].sort((left, right) =>
    left.path < right.path ? -1 : left.path > right.path ? 1 : 0,
  )
  const hashByLogicalPath = new Map<string, string>()
  for (const file of collected) {
    hashByLogicalPath.set(
      file.path,
      String(Bun.hash(Buffer.from(file.contents, "base64"))),
    )
  }
  const targetIdentity = (path: string): string =>
    stablePath(relative(canonicalDirectory, path))
  const encoded = collected.map(({ path, contents }) =>
    Object.freeze({ path, contents }),
  )
  const fileByPath = new Map(collected.map((file) => [file.path, file]))
  const logicalPathsByRealPath = new Map<string, string[]>()
  for (const file of collected) {
    const paths = logicalPathsByRealPath.get(file.realPath) ?? []
    paths.push(file.path)
    logicalPathsByRealPath.set(file.realPath, paths)
  }
  const sourceGraphIdentities = async (
    graph: ResolvedGraph,
    entryLogicalPath: string,
  ): Promise<
    (
      graphPath: string,
      realPath: string,
    ) => ReadonlyArray<{ readonly logical: string; readonly physical: string }>
  > => {
    const selected = new Map<string, Set<string>>()
    const select = (realPath: string, logicalPath: string): boolean => {
      const logical = posix.normalize(logicalPath)
      if (
        logical === ".." ||
        logical.startsWith("../") ||
        posix.isAbsolute(logical) ||
        fileByPath.get(logical)?.realPath !== realPath
      ) {
        return false
      }
      const paths = selected.get(realPath) ?? new Set<string>()
      if (paths.has(logical)) return false
      paths.add(logical)
      selected.set(realPath, paths)
      return true
    }
    const entryRealPath = fileByPath.get(entryLogicalPath)?.realPath
    if (entryRealPath === undefined) throw transferChanged()
    select(entryRealPath, entryLogicalPath)
    const extensions = [
      ...new Set(graph.loadedModules.map(({ path }) => extname(path))),
    ]
    let changed = true
    while (changed) {
      changed = false
      for (const edge of graph.edges) {
        const importerPaths = selected.get(edge.importer)
        if (
          importerPaths === undefined ||
          (!edge.specifier.startsWith("./") &&
            !edge.specifier.startsWith("../") &&
            !isAbsolute(edge.specifier))
        ) {
          continue
        }
        const unresolved = resolve(edge.resolveDir, edge.specifier)
        const unresolvedExtension = extname(unresolved)
        const bases =
          unresolvedExtension.length === 0
            ? [unresolved]
            : [unresolved, unresolved.slice(0, -unresolvedExtension.length)]
        const targets = new Map<string, string>()
        for (const base of bases) {
          for (const candidate of [
            base,
            ...extensions.flatMap((extension) => [
              base + extension,
              join(base, "index" + extension),
            ]),
          ]) {
            try {
              const realPath = await readStationSource(() => realpath(candidate))
              if (graph.loadedRealPaths.has(realPath)) {
                targets.set(realPath, candidate)
              }
            } catch (error) {
              if (
                !isMissingOrLinkCycle(error) &&
                (error as NodeJS.ErrnoException)?.code !== "ENOTDIR"
              ) {
                throw error
              }
            }
          }
        }
        if (targets.size !== 1) continue
        const [targetRealPath, targetPath] = targets.entries().next().value!
        const relativeTarget = stablePath(relative(edge.resolveDir, targetPath))
        for (const importerPath of importerPaths) {
          if (
            select(
              targetRealPath,
              posix.join(posix.dirname(importerPath), relativeTarget),
            )
          ) {
            changed = true
          }
        }
      }
      for (const module of graph.loadedModules) {
        if (selected.has(module.realPath)) continue
        const direct = stablePath(relative(canonicalDirectory, module.path))
        if (fileByPath.get(direct)?.realPath === module.realPath) {
          changed = select(module.realPath, direct) || changed
          continue
        }
        const candidates = logicalPathsByRealPath.get(module.realPath) ?? []
        if (candidates.length === 1) {
          changed = select(module.realPath, candidates[0]!) || changed
        }
      }
    }
    return (_graphPath, realPath) => {
      const logicalPaths = [...(selected.get(realPath) ?? [])].sort()
      if (logicalPaths.length === 0) throw transferChanged()
      return logicalPaths.map((logical) => ({
        logical,
        physical: targetIdentity(realPath),
      }))
    }
  }
  const snapshotRoot = await mkdtemp(join(tmpdir(), "tend-station-snapshot-"))
  try {
    for (const file of collected) {
      const destination = join(snapshotRoot, ...file.path.split("/"))
      await mkdir(dirname(destination), { recursive: true, mode: 0o700 })
      await writeFile(destination, bytesByRealPath.get(file.realPath)!, {
        flag: "wx",
        mode: 0o600,
      })
    }
    const canonicalSnapshotRoot = await realpath(snapshotRoot)
    const snapshotIdentity = (path: string): string => {
      const identity = stablePath(relative(canonicalSnapshotRoot, path))
      if (
        identity === ".." ||
        identity.startsWith("../") ||
        posix.isAbsolute(identity) ||
        !fileByPath.has(identity)
      ) {
        throw transferChanged()
      }
      return identity
    }
    const readSnapshotModule = async (
      path: string,
    ): Promise<{ readonly realPath: string; readonly bytes: Uint8Array }> => {
      const realPath = await realpath(path)
      const identity = snapshotIdentity(realPath)
      const source = fileByPath.get(identity)!
      return { realPath, bytes: bytesByRealPath.get(source.realPath)! }
    }

    type ResolverIdentity = {
      readonly logical: string
      readonly physical: string
    }
    const resolverTranscript = (
      graph: ResolvedGraph,
      target: "bun" | "browser",
      externalSpecifiers: ReadonlySet<string>,
      identities: (
        graphPath: string,
        realPath: string,
      ) => ReadonlyArray<ResolverIdentity>,
    ): string => {
      const moduleByIdentity = new Map<string, ResolverIdentity>()
      for (const module of graph.loadedModules) {
        for (const identity of identities(module.path, module.realPath)) {
          moduleByIdentity.set(JSON.stringify(identity), identity)
        }
      }
      const edgeByIdentity = new Map<
        string,
        {
          readonly importerLogical: string
          readonly importerPhysical: string
          readonly resolveDirectory: string
          readonly specifier: string
          readonly kind: Bun.ImportKind
        }
      >()
      for (const edge of graph.edges) {
        const resolveOffset = stablePath(
          relative(dirname(edge.importerPath), edge.resolveDir),
        )
        for (const importer of identities(edge.importerPath, edge.importer)) {
          const identity = {
            importerLogical: importer.logical,
            importerPhysical: importer.physical,
            resolveDirectory: posix.normalize(
              posix.join(posix.dirname(importer.logical), resolveOffset),
            ),
            specifier: stablePath(edge.specifier),
            kind: edge.kind,
          }
          edgeByIdentity.set(JSON.stringify(identity), identity)
        }
      }
      return JSON.stringify({
        success: graph.success,
        conditions: {
          target,
          externalSpecifiers: [...externalSpecifiers].sort(),
        },
        modules: [...moduleByIdentity.values()].sort((left, right) =>
          JSON.stringify(left).localeCompare(JSON.stringify(right)),
        ),
        edges: [...edgeByIdentity.values()].sort((left, right) =>
          JSON.stringify(left).localeCompare(JSON.stringify(right)),
        ),
      })
    }
    const snapshotModuleIdentities = (
      _graphPath: string,
      realPath: string,
    ): readonly [ResolverIdentity] => {
      const logical = snapshotIdentity(realPath)
      const source = fileByPath.get(logical)!
      return [{ logical, physical: targetIdentity(source.realPath) }]
    }
    const sourceEntryIdentities = await sourceGraphIdentities(
      entryGraph,
      entryName,
    )
    const sourceViewIdentities =
      viewGraph === undefined
        ? undefined
        : await sourceGraphIdentities(viewGraph, STATION_VIEW_FILENAME)
    const snapshotEntryGraph = await collectResolvedGraph(
      join(snapshotRoot, entryName),
      STATION_ENTRY_EXTERNAL_SPECIFIERS,
      "tend-station-snapshot-entry-graph",
      "bun",
      readSnapshotModule,
    )
    let snapshotViewGraph: ResolvedGraph | undefined
    if (fileByPath.has(STATION_VIEW_FILENAME)) {
      snapshotViewGraph = await collectResolvedGraph(
        join(snapshotRoot, STATION_VIEW_FILENAME),
        STATION_VIEW_EXTERNAL_SPECIFIERS,
        "tend-station-snapshot-view-graph",
        "browser",
        readSnapshotModule,
        [join(snapshotRoot, CARRIED_UI_DIRECTORY)],
      )
    }
    if (
      resolverTranscript(
        snapshotEntryGraph,
        "bun",
        STATION_ENTRY_EXTERNAL_SPECIFIERS,
        snapshotModuleIdentities,
      ) !==
        resolverTranscript(
          entryGraph,
          "bun",
          STATION_ENTRY_EXTERNAL_SPECIFIERS,
          sourceEntryIdentities,
        ) ||
      (snapshotViewGraph === undefined) !== (viewGraph === undefined) ||
      (snapshotViewGraph !== undefined &&
        viewGraph !== undefined &&
        resolverTranscript(
          snapshotViewGraph,
          "browser",
          STATION_VIEW_EXTERNAL_SPECIFIERS,
          snapshotModuleIdentities,
        ) !==
          resolverTranscript(
            viewGraph,
            "browser",
            STATION_VIEW_EXTERNAL_SPECIFIERS,
            sourceViewIdentities!,
          ))
    ) {
      throw transferChanged()
    }

    const activationHashes: Array<readonly [string, string, string]> = []
    const entryWholeHashes: Array<readonly [string, string]> = []
    const viewWholeHashes: Array<readonly [string, string]> = []
    const recordGraph = (
      graph: ResolvedGraph,
      prefix: "entry" | "view",
      record: (
        logicalIdentity: string,
        physicalIdentity: string,
        hash: string,
      ) => void,
    ): void => {
      for (const module of graph.loadedModules) {
        const logicalPath = snapshotIdentity(module.realPath)
        const source = fileByPath.get(logicalPath)!
        const physicalIdentity = targetIdentity(source.realPath)
        record(
          `${prefix}\u0000module\u0000${logicalPath}\u0000${physicalIdentity}`,
          physicalIdentity,
          hashByLogicalPath.get(logicalPath)!,
        )
      }
      for (const edge of graph.edges) {
        record(
          `${prefix}\u0000edge\u0000${snapshotIdentity(edge.importer)}\u0000${edge.kind}:${stablePath(edge.specifier)}`,
          "",
          "",
        )
      }
    }
    recordGraph(
      snapshotEntryGraph,
      "entry",
      (logicalIdentity, physicalIdentity, hash) => {
        activationHashes.push([logicalIdentity, physicalIdentity, hash])
        entryWholeHashes.push([
          `entry\u0000${logicalIdentity}\u0000${physicalIdentity}`,
          hash,
        ])
      },
    )
    const settingsFile = fileByPath.get(stationSettingsFilename)
    activationHashes.push([
      "builtin\u0000tend/settings",
      settingsFile === undefined ? "" : targetIdentity(settingsFile.realPath),
      hashByLogicalPath.get(stationSettingsFilename) ?? "",
    ])
    if (snapshotViewGraph !== undefined) {
      recordGraph(
        snapshotViewGraph,
        "view",
        (logicalIdentity, physicalIdentity, hash) => {
          viewWholeHashes.push([
            `view\u0000${logicalIdentity}\u0000${physicalIdentity}`,
            hash,
          ])
        },
      )
    }
    activationHashes.sort((left, right) =>
      JSON.stringify(left).localeCompare(JSON.stringify(right)),
    )
    const wholeHashes: Array<readonly [string, string]> = collected.map(
      (file) => [
        `tree\u0000${file.path}\u0000${targetIdentity(file.realPath)}`,
        hashByLogicalPath.get(file.path)!,
      ],
    )
    wholeHashes.push(...entryWholeHashes, ...viewWholeHashes)
    wholeHashes.sort(([left], [right]) => left.localeCompare(right))
    const fingerprint = Object.freeze({
      whole: String(Bun.hash(JSON.stringify(wholeHashes))),
      activation: String(Bun.hash(JSON.stringify(activationHashes))),
    })
    return Object.freeze({
      files: Object.freeze(encoded),
      fingerprint,
      transferDigest: digestEncodedStationTransferFiles(encoded),
    })
  } finally {
    await rm(snapshotRoot, { recursive: true, force: true })
  }
}

const decodeFingerprint = (value: unknown): DirectoryFingerprint => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("whole" in value) ||
    typeof value.whole !== "string" ||
    !("activation" in value) ||
    typeof value.activation !== "string"
  ) {
    throw new Error(
      "The station discovery worker returned an invalid fingerprint.",
    )
  }
  return Object.freeze({
    whole: value.whole,
    activation: value.activation,
  })
}

const decodeSnapshot = (value: unknown): StationTransferSnapshot => {
  if (
    typeof value !== "object" ||
    value === null ||
    !("files" in value) ||
    !Array.isArray(value.files) ||
    !("fingerprint" in value) ||
    !("transferDigest" in value) ||
    typeof value.transferDigest !== "string"
  ) {
    throw new Error("The station discovery worker returned an invalid snapshot.")
  }
  const files = value.files.map((file) => {
    if (
      typeof file !== "object" ||
      file === null ||
      !("path" in file) ||
      typeof file.path !== "string" ||
      !("contents" in file) ||
      typeof file.contents !== "string"
    ) {
      throw new Error(
        "The station discovery worker returned an invalid snapshot.",
      )
    }
    return Object.freeze({ path: file.path, contents: file.contents })
  })
  return Object.freeze({
    files: Object.freeze(files),
    fingerprint: decodeFingerprint(value.fingerprint),
    transferDigest: value.transferDigest,
  })
}

const decodeSourceResult = <T>(
  value: unknown,
  decode: (value: unknown) => T,
): { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string } => {
  if (typeof value === "object" && value !== null && Object.keys(value).length === 2 && "ok" in value) {
    if (value.ok === true && "value" in value) return Object.freeze({ ok: true, value: decode(value.value) })
    if (value.ok === false && "message" in value && typeof value.message === "string") {
      return Object.freeze({ ok: false, message: value.message })
    }
  }
  throw new Error("The station discovery worker returned an invalid source result.")
}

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
      !isFiniteNumber(file.inode) || typeof file.executable !== "boolean" || typeof file.sha256 !== "string"
    ) return refuse()
    return Object.freeze({ path: file.path, size: file.size, modifiedMs: file.modifiedMs, inode: file.inode, executable: file.executable, sha256: file.sha256 })
  })
  return Object.freeze({ digest: tree.digest, files: Object.freeze(files), skipped: Object.freeze([...tree.skipped]), run: Object.freeze([...tree.run]) })
}

export type CarriedTreeResult = { readonly ok: true; readonly value: CarriedTree } | { readonly ok: false; readonly message: string }

export type DiscoveryJobOptions = {
  readonly runtime: DaemonRuntime
  readonly timeoutMs?: number
  readonly worker?: StationDiscoveryWorker
}

export const inspectStationDirectories = async (
  directories: readonly string[],
  options: DiscoveryJobOptions,
): Promise<readonly DirectoryFingerprintResult[]> => {
  if (directories.length === 0) return Object.freeze([])
  const { worker = invokeStationDiscoveryWorker, ...job } = options
  const value = await worker(
    {
      kind: "fingerprints",
      directories,
    },
    job,
  )
  if (!Array.isArray(value) || value.length !== directories.length) {
    throw new Error(
      "The station discovery worker returned invalid fingerprints.",
    )
  }
  return Object.freeze(value.map(result => decodeSourceResult(result, decodeFingerprint)))
}

export const fingerprintStationDirectories = async (
  directories: readonly string[],
  options: DiscoveryJobOptions,
): Promise<readonly DirectoryFingerprint[]> =>
  Object.freeze((await inspectStationDirectories(directories, options)).map(result => {
    if (!result.ok) throw new StationSourceFailure(result.message)
    return result.value
  }))

export const collectStationTransferSnapshot = async (
  directory: string,
  runtime: DaemonRuntime,
  worker: StationDiscoveryWorker = invokeStationDiscoveryWorker,
): Promise<StationTransferSnapshot> => {
  const result = decodeSourceResult(
    await worker({ kind: "snapshot", directory }, { runtime }), decodeSnapshot,
  )
  if (!result.ok) throw new StationSourceFailure(result.message)
  return result.value
}

export const collectStationTransferFiles = async (
  directory: string,
  runtime: DaemonRuntime,
  worker?: StationDiscoveryWorker,
): Promise<StationTransferFile[]> => [
  ...(await collectStationTransferSnapshot(directory, runtime, worker)).files,
]

export const makeDirectoryFingerprinter = (runtime: DaemonRuntime, worker?: StationDiscoveryWorker): DirectoryFingerprinter =>
  async (directory) =>
    (await fingerprintStationDirectories([directory], { runtime, worker }))[0]!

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
