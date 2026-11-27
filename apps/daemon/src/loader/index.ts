import type { At, FolderNames, FolderRefusal } from "../../../../packages/protocol/src/index"
import { nameOf, nowAt, sleep, thrownWords, type World } from "../../../../packages/world/src/index"
import type { ToolkitId } from "../../../../packages/tend/src/ids"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { entries, foldersOf, holdsCode, loadRegistry, type CameFrom, type Folder, type Registry } from "../registry/index"

export type FolderState = { readonly folder: Folder; readonly kind: "current"; readonly notes: readonly string[]; readonly refused: readonly FolderRefusal[] } | { readonly folder: Folder; readonly kind: "refused"; readonly why: string }

export type FolderLine = FolderState & { readonly holds: FolderNames; readonly toolkits: readonly ToolkitId[] }

export type CodeState = { readonly kind: "current" | "building" | "refused"; readonly since: At; readonly folders: readonly FolderLine[] }

type Kept = { readonly kind: CodeState["kind"]; readonly since: At; readonly folders: readonly FolderState[] }

type Served = { readonly registry: Registry; readonly from: CameFrom }

export type Code = {
  now(): Registry
  state(): CodeState
  watch(heard: (registry: Registry) => void, signal: AbortSignal): void
}

export type BuiltEntry = { readonly kind: "built"; readonly module: unknown; readonly needs: readonly string[] } | { readonly kind: "refused"; readonly why: string; readonly needs: readonly string[] }

type Built = { readonly kind: "built"; readonly entries: ReadonlyMap<string, BuiltEntry>; readonly notes: readonly string[] } | { readonly kind: "refused"; readonly why: string }

export type Build = (folder: Folder, entries: readonly string[], signal: AbortSignal) => Promise<Built>

export type Loaded = { readonly kind: "loaded"; readonly code: Code } | { readonly kind: "refused"; readonly why: string }

export const BEAT_MS = 1_000

type Fingerprint = ReadonlyMap<string, { readonly stamp: string; readonly hash: bigint | number }>

type Joined = { readonly served: Served; readonly alone: Served; readonly folders: readonly FolderState[] }

type Attempt = { readonly kind: "joined"; readonly joined: Joined } | { readonly kind: "refused"; readonly why: string } | { readonly kind: "cancelled" }

const SKIPPED = /^(\.|node_modules$)/

export const codeFilesIn = async (files: World["files"], folder: string): Promise<readonly string[]> => {
  const found: string[] = []
  const look = async (path: string): Promise<void> => {
    const kind = SKIPPED.test(nameOf(path)) ? "skipped" : (await files.kind(path)).kind
    if (kind === "folder") await walk(path)
    if (kind === "file" || kind === "symlink") found.push(path)
  }
  const walk = async (at: string): Promise<void> => {
    for (const path of await files.list(at)) await look(path).catch(() => {})
  }
  await walk(folder).catch(() => {})
  return found
}

const fingerprintOf = async (files: World["files"], folder: string, before: Fingerprint): Promise<Fingerprint> => {
  const found = new Map<string, { readonly stamp: string; readonly hash: bigint | number }>()
  const read = async (path: string): Promise<void> => {
    const stamp = await files.stamp(path)
    if (stamp === null) return
    const was = before.get(path)
    found.set(path, was !== undefined && was.stamp === stamp ? was : { stamp, hash: Bun.hash(await files.read(path)) })
  }
  for (const path of await codeFilesIn(files, folder)) await read(path).catch(() => {})
  return found
}

const same = (one: Fingerprint, other: Fingerprint): boolean => one.size === other.size && [...one].every(([path, { hash }]) => other.get(path)?.hash === hash)

const unwalked = async (files: World["files"], path: string): Promise<Fingerprint> => {
  const kind = await files.kind(path).then(
    (found) => found.kind,
    () => "unread",
  )
  return new Map([[path, { stamp: kind, hash: Bun.hash(kind) }]])
}

const watched = async (files: World["files"], folder: Folder, before: Fingerprint): Promise<Fingerprint> => {
  const walked = folder.kind === "shipped" || (await holdsCode(files, folder.path).catch(() => false))
  return walked ? fingerprintOf(files, folder.path, before) : unwalked(files, folder.path)
}

const fingerprintIn = async (files: World["files"], folders: readonly string[], before: Fingerprint): Promise<Fingerprint> => {
  const found = new Map<string, { readonly stamp: string; readonly hash: bigint | number }>()
  for (const folder of foldersOf(folders)) for (const [path, one] of await watched(files, folder, before)) found.set(path, one)
  return found
}

const TENDS_OWN = [".tend", "tsconfig.json"]

const holdsNothingOfYours = async (files: World["files"], path: string): Promise<boolean> =>
  (await files.kind(path)).kind === "folder" && (await files.list(path)).every((one) => TENDS_OWN.includes(nameOf(one)))

const readiedAnyway = async (files: World["files"], build: Build, folder: Folder, why: string, signal: AbortSignal): Promise<Built> => {
  if (folder.kind === "yours" && (await holdsNothingOfYours(files, folder.path))) await build(folder, [], signal)
  return { kind: "refused", why }
}

const builtIn = async (files: World["files"], build: Build, folder: Folder, signal: AbortSignal): Promise<Built> => {
  try {
    const listed = await entries(files, folder).catch((error: unknown) => thrownWords(error))
    if (typeof listed === "string") return await readiedAnyway(files, build, folder, listed, signal)
    return await build(folder, listed, signal)
  } catch (error) {
    return { kind: "refused", why: thrownWords(error) }
  }
}

type Joining = { readonly kind: "loaded"; readonly served: Served; readonly modules: ReadonlyMap<string, unknown> } | { readonly kind: "refused"; readonly why: string }

const joinedWith = async (files: World["files"], before: ReadonlyMap<string, unknown>, built: Built, folders: readonly string[], provided: readonly Toolkit[]): Promise<Joining> => {
  if (built.kind === "refused") return built
  const broken = [...built.entries].find(([, entry]) => entry.kind === "refused")
  if (broken !== undefined && broken[1].kind === "refused") return { kind: "refused", why: `${broken[0]}: ${broken[1].why}` }
  const modules = new Map([...before, ...[...built.entries].flatMap(([path, entry]) => (entry.kind === "built" ? [[path, entry.module] as const] : []))])
  try {
    const loaded = await loadRegistry(files, async (path) => modules.get(path) ?? null, folders, provided)
    return loaded.kind === "refused" ? loaded : { kind: "loaded", served: { registry: loaded.registry, from: loaded.from }, modules }
  } catch (error) {
    return { kind: "refused", why: thrownWords(error) }
  }
}

const notesOf = (built: Built): readonly string[] => (built.kind === "built" ? built.notes : [])

const attempt = async (files: World["files"], build: Build, paths: readonly string[], provided: readonly Toolkit[], signal: AbortSignal): Promise<Attempt> => {
  const builds: { readonly folder: Folder; readonly built: Built }[] = []
  for (const folder of foldersOf(paths)) {
    builds.push({ folder, built: await builtIn(files, build, folder, signal) })
    if (signal.aborted) return { kind: "cancelled" }
  }
  const [shipped, ...yours] = builds
  if (shipped === undefined) return { kind: "refused", why: "the daemon was given no code folder" }
  let joined = await joinedWith(files, new Map(), shipped.built, [shipped.folder.path], provided)
  if (joined.kind === "refused") return joined
  const alone = joined.served
  const joinedPaths = [shipped.folder.path]
  const folders: FolderState[] = [{ folder: shipped.folder, kind: "current", notes: notesOf(shipped.built), refused: [] }]
  for (const { folder, built } of yours) {
    const tried = await joinedWith(files, joined.modules, built, [...joinedPaths, folder.path], provided)
    if (tried.kind === "refused") folders.push({ folder, kind: "refused", why: tried.why })
    if (tried.kind === "loaded") {
      joined = tried
      joinedPaths.push(folder.path)
      folders.push({ folder, kind: "current", notes: notesOf(built), refused: [] })
    }
  }
  return { kind: "joined", joined: { served: joined.served, alone, folders } }
}

const kindOf = (folders: readonly FolderState[]): "current" | "refused" => (folders.every((folder) => folder.kind === "current") ? "current" : "refused")

const shippedRefused = (before: readonly FolderState[], paths: readonly string[], why: string): readonly FolderState[] =>
  foldersOf(paths).map((folder): FolderState => {
    if (folder.kind === "shipped") return { folder, kind: "refused", why }
    return before.find((one) => one.folder.path === folder.path) ?? { folder, kind: "refused", why: `${folder.path} is joined once the shipped code builds` }
  })

const sameList = (one: readonly string[], other: readonly string[]): boolean => one.length === other.length && one.every((path, at) => other[at] === path)

type Settled = { readonly paths: readonly string[]; readonly tried: Attempt }

const settled = async (files: World["files"], build: Build, asking: () => Promise<readonly string[]>, provided: readonly Toolkit[], signal: AbortSignal): Promise<Settled> => {
  let paths = await asking()
  let tried = await attempt(files, build, paths, provided, signal)
  let now = await asking()
  while (tried.kind === "joined" && !sameList(now, paths)) {
    paths = now
    tried = await attempt(files, build, paths, provided, signal)
    now = await asking()
  }
  return { paths, tried }
}

export const loadCode = async (world: Pick<World, "files" | "clock">, build: Build, asking: () => Promise<readonly string[]>, provided: readonly Toolkit[], signal: AbortSignal): Promise<Loaded> => {
  const settling = await settled(world.files, build, asking, provided, signal)
  let asked = settling.paths
  let seen = await fingerprintIn(world.files, asked, new Map())
  const first = settling.tried
  if (first.kind === "cancelled") return { kind: "refused", why: "the daemon stopped before its code was loaded" }
  if (first.kind === "refused") return first
  let current = first.joined.served
  let alone = first.joined.alone
  let running = asked
  let folders = first.joined.folders
  let state: Kept = { kind: kindOf(folders), since: nowAt(world.clock), folders }
  let stale = false
  const hearing = new Set<(registry: Registry) => void>()

  const serve = (served: Served, paths: readonly string[]): void => {
    current = served
    running = paths
    for (const heard of [...hearing]) heard(current.registry)
  }

  const rebuild = async (paths: readonly string[]): Promise<void> => {
    const was = state
    state = { kind: "building", since: nowAt(world.clock), folders }
    const next = await attempt(world.files, build, paths, provided, signal)
    if (next.kind === "cancelled") return
    if (!sameList(await asking(), paths)) {
      state = was
      stale = true
      return
    }
    if (next.kind === "refused") {
      folders = shippedRefused(folders, paths, next.why)
      state = { kind: "refused", since: nowAt(world.clock), folders }
      if (!running.every((path) => paths.includes(path))) serve(alone, running.slice(0, 1))
      return
    }
    folders = next.joined.folders
    state = { kind: kindOf(folders), since: nowAt(world.clock), folders }
    if (state.kind === "refused" && sameList(paths, running)) return
    alone = next.joined.alone
    serve(next.joined.served, paths)
  }

  const beat = (): Promise<boolean> => sleep(world.clock, BEAT_MS, signal).then(
    () => true,
    () => false,
  )

  const beats = async (): Promise<void> => {
    while (await beat()) {
      const paths = await asking()
      const now = await fingerprintIn(world.files, paths, seen)
      const changed = stale || !sameList(paths, asked) || !same(now, seen)
      stale = false
      seen = now
      asked = paths
      if (!signal.aborted && changed) await rebuild(paths)
    }
  }
  void beats().catch((error: unknown) => {
    folders = folders.map(({ folder }): FolderState => ({ folder, kind: "refused", why: `the loader stopped: ${thrownWords(error)}` }))
    state = { kind: "refused", since: nowAt(world.clock), folders }
  })

  return {
    kind: "loaded",
    code: {
      now: () => current.registry,
      state: () => ({
        ...state,
        folders: state.folders.map((line): FolderLine => {
          const came = current.from(line.folder.path)
          return { ...line, holds: came.names, toolkits: came.toolkits }
        }),
      }),
      watch: (heard, until) => {
        if (until.aborted) return
        hearing.add(heard)
        until.addEventListener("abort", () => hearing.delete(heard), { once: true })
      },
    },
  }
}
