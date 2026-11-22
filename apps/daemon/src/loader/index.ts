import type { At } from "../../../../packages/protocol/src/index"
import { nameOf, nowAt, sleep, thrownWords, type World } from "../../../../packages/world/src/index"
import type { Toolkit } from "../../../../packages/tend/src/toolkit"
import { entries, loadRegistry, type Registry } from "../registry/index"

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
  code: string,
  entries: readonly string[],
  signal: AbortSignal,
) => Promise<{ readonly kind: "built"; readonly modules: ReadonlyMap<string, unknown> } | { readonly kind: "refused"; readonly why: string }>

export type Loaded = { readonly kind: "loaded"; readonly code: Code } | { readonly kind: "refused"; readonly why: string }

export const BEAT_MS = 1_000

type Fingerprint = ReadonlyMap<string, { readonly stamp: string; readonly hash: bigint | number }>

type Attempt = { readonly kind: "loaded"; readonly registry: Registry } | { readonly kind: "refused"; readonly why: string } | { readonly kind: "cancelled" }

const SKIPPED = /^(\.|node_modules$)/

const fingerprintOf = async (files: World["files"], folder: string, before: Fingerprint): Promise<Fingerprint> => {
  const found = new Map<string, { readonly stamp: string; readonly hash: bigint | number }>()
  const read = async (path: string): Promise<void> => {
    const stamp = await files.stamp(path)
    if (stamp === null) return
    const was = before.get(path)
    found.set(path, was !== undefined && was.stamp === stamp ? was : { stamp, hash: Bun.hash(await files.read(path)) })
  }
  const look = async (path: string): Promise<void> => {
    const kind = SKIPPED.test(nameOf(path)) ? "skipped" : (await files.kind(path)).kind
    if (kind === "folder") await walk(path)
    if (kind === "file" || kind === "symlink") await read(path)
  }
  const walk = async (at: string): Promise<void> => {
    for (const path of await files.list(at)) await look(path).catch(() => {})
  }
  await walk(folder).catch(() => {})
  return found
}

const same = (one: Fingerprint, other: Fingerprint): boolean => one.size === other.size && [...one].every(([path, { hash }]) => other.get(path)?.hash === hash)

const attempt = async (world: Pick<World, "files" | "clock">, build: Build, code: string, provided: readonly Toolkit[], signal: AbortSignal): Promise<Attempt> => {
  try {
    const built = await build(code, await entries(world.files, { kind: "shipped", path: code }), signal)
    if (signal.aborted) return { kind: "cancelled" }
    if (built.kind === "refused") return built
    return await loadRegistry(world.files, async (path) => built.modules.get(path) ?? null, [code], provided)
  } catch (error) {
    return { kind: "refused", why: thrownWords(error) }
  }
}

export const loadCode = async (world: Pick<World, "files" | "clock">, build: Build, code: string, provided: readonly Toolkit[], signal: AbortSignal): Promise<Loaded> => {
  let seen = await fingerprintOf(world.files, code, new Map())
  const first = await attempt(world, build, code, provided, signal)
  if (first.kind === "cancelled") return { kind: "refused", why: "the daemon stopped before its code was loaded" }
  if (first.kind === "refused") return first
  let current = first.registry
  let state: CodeState = { kind: "current", since: nowAt(world.clock) }
  const hearing = new Set<(registry: Registry) => void>()

  const rebuild = async (): Promise<void> => {
    state = { kind: "building", since: nowAt(world.clock) }
    const next = await attempt(world, build, code, provided, signal)
    if (next.kind === "cancelled") return
    if (next.kind === "refused") {
      state = { kind: "refused", why: next.why, since: nowAt(world.clock) }
      return
    }
    current = next.registry
    state = { kind: "current", since: nowAt(world.clock) }
    for (const heard of [...hearing]) heard(current)
  }

  const beat = (): Promise<boolean> => sleep(world.clock, BEAT_MS, signal).then(
    () => true,
    () => false,
  )

  const beats = async (): Promise<void> => {
    while (await beat()) {
      const now = await fingerprintOf(world.files, code, seen)
      const changed = !same(now, seen)
      seen = now
      if (!signal.aborted && changed) await rebuild()
    }
  }
  void beats().catch((error: unknown) => {
    state = { kind: "refused", why: `the loader stopped: ${thrownWords(error)}`, since: nowAt(world.clock) }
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
