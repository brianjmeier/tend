import type { At } from "../../../../packages/protocol/src/index"
import { sleep, type World } from "../../../../packages/world/src/index"
import { loadRegistry, type Registry } from "../registry/index"

export type CodeState =
  | { readonly kind: "current"; readonly since: At }
  | { readonly kind: "building"; readonly since: At }
  | { readonly kind: "refused"; readonly why: string; readonly since: At }

export type Code = {
  now(): Registry
  state(): CodeState
  watch(heard: (registry: Registry) => void, signal: AbortSignal): void
}

export type Build = (
  entries: readonly string[],
  signal: AbortSignal,
) => Promise<{ readonly kind: "built"; readonly modules: ReadonlyMap<string, unknown> } | { readonly kind: "refused"; readonly why: string }>

export type Loaded = { readonly kind: "loaded"; readonly code: Code } | { readonly kind: "refused"; readonly why: string }

export const BEAT_MS = 1_000

type Fingerprint = ReadonlyMap<string, bigint | number>

type Attempt = { readonly kind: "loaded"; readonly registry: Registry } | { readonly kind: "refused"; readonly why: string } | { readonly kind: "cancelled" }

const SKIPPED = /^(\.|node_modules$)/
const CODE = /\.ts$/
const TEST = /\.test\.ts$/

const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1)

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/"))

const fingerprintOf = async (files: World["files"], folder: string): Promise<Fingerprint> => {
  const found = new Map<string, bigint | number>()
  const look = async (path: string): Promise<void> => {
    const kind = SKIPPED.test(nameOf(path)) ? "skipped" : (await files.kind(path)).kind
    if (kind === "folder") await walk(path)
    if (kind === "file" || kind === "symlink") found.set(path, Bun.hash(await files.read(path)))
  }
  const walk = async (at: string): Promise<void> => {
    for (const path of await files.list(at)) await look(path).catch(() => {})
  }
  await walk(folder).catch(() => {})
  return found
}

const same = (one: Fingerprint, other: Fingerprint): boolean => one.size === other.size && [...one].every(([path, hash]) => other.get(path) === hash)

const entriesOf = (fingerprint: Fingerprint, code: string): readonly string[] => {
  const folders = [`${code}/tools`, `${code}/roles`]
  return [...fingerprint.keys()].filter((path) => folders.includes(parentOf(path)) && CODE.test(path) && !TEST.test(path)).sort()
}

const attempt = async (world: Pick<World, "files" | "clock">, build: Build, code: string, fingerprint: Fingerprint, signal: AbortSignal): Promise<Attempt> => {
  try {
    const built = await build(entriesOf(fingerprint, code), signal)
    if (signal.aborted) return { kind: "cancelled" }
    if (built.kind === "refused") return built
    return await loadRegistry(world.files, async (path) => built.modules.get(path) ?? null, code)
  } catch (error) {
    return { kind: "refused", why: error instanceof Error ? error.message : String(error) }
  }
}

export const loadCode = async (world: Pick<World, "files" | "clock">, build: Build, code: string, signal: AbortSignal): Promise<Loaded> => {
  const at = (): At => new Date(world.clock.now()).toISOString()
  let seen = await fingerprintOf(world.files, code)
  const first = await attempt(world, build, code, seen, signal)
  if (first.kind === "cancelled") return { kind: "refused", why: "the daemon stopped before its code was loaded" }
  if (first.kind === "refused") return first
  let current = first.registry
  let state: CodeState = { kind: "current", since: at() }
  const hearing = new Set<(registry: Registry) => void>()

  const rebuild = async (fingerprint: Fingerprint): Promise<void> => {
    state = { kind: "building", since: at() }
    const next = await attempt(world, build, code, fingerprint, signal)
    if (next.kind === "cancelled") return
    if (next.kind === "refused") {
      state = { kind: "refused", why: next.why, since: at() }
      return
    }
    current = next.registry
    state = { kind: "current", since: at() }
    for (const heard of [...hearing]) heard(current)
  }

  const beat = (): Promise<boolean> => sleep(world.clock, BEAT_MS, signal).then(
    () => true,
    () => false,
  )

  const beats = async (): Promise<void> => {
    while (await beat()) {
      const now = await fingerprintOf(world.files, code)
      if (!signal.aborted && !same(now, seen)) {
        seen = now
        await rebuild(now)
      }
    }
  }
  void beats().catch((error: unknown) => {
    state = { kind: "refused", why: `the loader stopped: ${error instanceof Error ? error.message : String(error)}`, since: at() }
  })

  return {
    kind: "loaded",
    code: {
      now: () => current,
      state: () => state,
      watch: (heard, until) => {
        if (until.aborted) return
        hearing.add(heard)
        until.addEventListener("abort", () => hearing.delete(heard), { once: true })
      },
    },
  }
}
