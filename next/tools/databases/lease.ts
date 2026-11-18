import { decodedOr, dict, nullable, struct, text, whole, words, type Decoder, type Json } from "tend"

import { BLOCKS, NEEDS, type Connect, type Needs } from "./supabase"

export type Built = { readonly digest: string; readonly needs: Needs }

export type State =
  | { readonly kind: "asked"; readonly building: boolean }
  | { readonly kind: "ready"; readonly connect: Connect; readonly counted: number | null }
  | { readonly kind: "stopped"; readonly unusedFor: number }
  | { readonly kind: "failed"; readonly why: string }
  | { readonly kind: "leaving" }

export type Lease = {
  readonly tendy: string
  readonly needs: Needs
  readonly wanted: string
  readonly built: Built | null
  readonly block: number | null
  readonly workdir: string
  readonly usedAt: number
  readonly state: State
}

export type Leases = { readonly [tendy: string]: Lease }

export type Waits = { readonly running: number; readonly most: number }

export type Held =
  | { readonly kind: "none" }
  | { readonly kind: "building"; readonly needs: Needs; readonly waits: Waits | null }
  | { readonly kind: "ready"; readonly needs: Needs; readonly connect: Connect }
  | { readonly kind: "stopped"; readonly needs: Needs; readonly unusedFor: number }
  | { readonly kind: "failed"; readonly needs: Needs; readonly why: string }
  | { readonly kind: "leaving"; readonly needs: Needs }

export type Ask = { readonly tendy: string; readonly needs: Needs; readonly wanted: string; readonly workdir: string; readonly at: number }

const needs = words<Needs>(NEEDS)

const kinded = <T extends { readonly kind: string }>(variants: { readonly [K in T["kind"]]: Decoder<Extract<T, { readonly kind: K }>> }): Decoder<T> => ({
  decode: (value, where, refuse) => {
    const kind = typeof value === "object" && value !== null && !Array.isArray(value) ? (value as { readonly kind?: unknown }).kind : undefined
    const variant = typeof kind === "string" && Object.hasOwn(variants, kind) ? variants[kind as T["kind"]] : undefined
    if (variant === undefined) return refuse(`${where}.kind is none of ${Object.keys(variants).join(", ")}`)
    return variant.decode(value, where, refuse)
  },
})

const dbOnly = struct<Extract<Connect, { readonly needs: "db" }>>({ needs: words(["db"]), dbUrl: text })

const withApi = struct<Extract<Connect, { readonly needs: "auth" | "full" }>>({ needs: words(["auth", "full"]), dbUrl: text, apiUrl: text, anonKey: text, serviceRoleKey: text })

const connectCodec: Decoder<Connect> = {
  decode: (value, where, refuse) => ((value as { readonly needs?: unknown } | null)?.needs === "db" ? dbOnly.decode(value, where, refuse) : withApi.decode(value, where, refuse)),
}

const state = kinded<State>({
  asked: struct({ kind: words(["asked"]), building: { decode: (value, where, refuse) => (typeof value === "boolean" ? value : refuse(`${where} must be true or false`)) } }),
  ready: struct({ kind: words(["ready"]), connect: connectCodec, counted: nullable(whole) }),
  stopped: struct({ kind: words(["stopped"]), unusedFor: whole }),
  failed: struct({ kind: words(["failed"]), why: text }),
  leaving: struct({ kind: words(["leaving"]) }),
})

const lease = struct<Lease>({
  tendy: text,
  needs,
  wanted: text,
  built: nullable(struct<Built>({ digest: text, needs })),
  block: nullable(whole),
  workdir: text,
  usedAt: whole,
  state,
})

export const leasesOf = (kept: Json | null): Leases => decodedOr(dict(text, lease), kept, {})

export const asJson = (leases: Leases): Json => JSON.parse(JSON.stringify(leases)) as Json

export const isBuilding = (held: Lease): boolean => held.state.kind === "asked" && held.state.building

export const isRunning = (held: Lease): boolean => held.state.kind === "ready" || isBuilding(held)

export const runningBesides = (leases: Leases, tendy: string): number => Object.values(leases).filter((one) => one.tendy !== tendy && isRunning(one)).length

export const freeBlock = (leases: Leases, tendy: string, tried: readonly number[]): number | null => {
  const held = new Set(Object.values(leases).flatMap((one) => (one.tendy === tendy || one.block === null ? [] : [one.block])))
  const free = Array.from({ length: BLOCKS }, (_, block) => block).find((block) => !held.has(block) && !tried.includes(block))
  return free === undefined ? null : free
}

export const sameBuild = (built: Built | null, held: Lease): boolean => built !== null && built.digest === held.wanted && built.needs === held.needs

export const asked = (before: Lease | null, ask: Ask): Lease => {
  const fresh: Lease = { tendy: ask.tendy, needs: ask.needs, wanted: ask.wanted, built: null, block: null, workdir: ask.workdir, usedAt: ask.at, state: { kind: "asked", building: false } }
  if (before === null) return fresh
  if (before.state.kind === "failed" || before.state.kind === "leaving") return { ...fresh, built: before.built, block: before.block, workdir: before.workdir }
  const same = before.wanted === ask.wanted && before.needs === ask.needs
  if (same && before.state.kind === "stopped") return { ...before, usedAt: ask.at, state: { kind: "asked", building: false } }
  if (same) return before
  const building = before.state.kind === "asked" && before.state.building
  return { ...before, needs: ask.needs, wanted: ask.wanted, usedAt: ask.at, state: { kind: "asked", building } }
}

export const heldOf = (held: Lease | null, leases: Leases, most: number): Held => {
  if (held === null) return { kind: "none" }
  const state = held.state
  if (state.kind === "ready") return { kind: "ready", needs: held.needs, connect: state.connect }
  if (state.kind === "stopped") return { kind: "stopped", needs: held.needs, unusedFor: state.unusedFor }
  if (state.kind === "failed") return { kind: "failed", needs: held.needs, why: state.why }
  if (state.kind === "leaving") return { kind: "leaving", needs: held.needs }
  const running = runningBesides(leases, held.tendy)
  return { kind: "building", needs: held.needs, waits: !state.building && running >= most ? { running, most } : null }
}

const HOUR = 3_600_000

const MINUTE = 60_000

export const durationWords = (ms: number): string => (ms >= HOUR ? `${Math.round(ms / HOUR)} h` : `${Math.max(1, Math.round(ms / MINUTE))} min`)

export const heldWords = (held: Held): string => {
  if (held.kind === "none") return "no database"
  if (held.kind === "building") return held.waits === null ? "being built" : `waiting for room: ${held.waits.running} of ${held.waits.most} are running`
  if (held.kind === "ready") return "ready"
  if (held.kind === "stopped") return `stopped after ${durationWords(held.unusedFor)} unused`
  if (held.kind === "failed") return held.why
  return "being removed"
}

export const connectWords = (connect: Connect): string => {
  if (connect.needs === "db") return `Database: ${connect.dbUrl}`
  return [`Database: ${connect.dbUrl}`, `API: ${connect.apiUrl}`, `Anon key: ${connect.anonKey}`, `Service role key: ${connect.serviceRoleKey}`].join("\n")
}

export const readyLetter = (connect: Connect): string => `Your ${connect.needs} database is ready.\n${connectWords(connect)}\n\ndatabases.held answers it again whenever you need it.`

export const failedLetter = (why: string): string => `Your database could not be built: ${why}\n\nFix what it says, then ask again with databases.lease.`
