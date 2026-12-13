import { decodedOr, filledSince, nullable, dict, list, struct, text, whole, type Json } from "tend"

import { MINUTE } from "./lease"
import { SEED_LIMIT_MS, START_LIMIT_MS } from "./supabase"

export const SWEEP_LOOK_MS = 5 * MINUTE

export const SWEEP_GRACE_MS = START_LIMIT_MS + SEED_LIMIT_MS

const SWEPT_KEPT = 10

export type Swept = { readonly project: string; readonly machine: string; readonly at: number; readonly unnamedFor: number }

export type Watch = { readonly removing: string | null; readonly lookedAt: number; readonly unnamed: { readonly [project: string]: number } }

export type Sweeps = { readonly machines: { readonly [machine: string]: Watch }; readonly swept: readonly Swept[] }

const NONE: Sweeps = { machines: {}, swept: [] }

const UNWATCHED: Watch = { removing: null, lookedAt: 0, unnamed: {} }

const watchCodec = filledSince({ removing: null }, struct<Watch>({ removing: nullable(text), lookedAt: whole, unnamed: dict(text, whole) }))

const sweepsCodec = struct<Sweeps>({ machines: dict(text, watchCodec), swept: list(struct<Swept>({ project: text, machine: text, at: whole, unnamedFor: whole })) })

export const sweepsOf = (kept: Json | null): Sweeps => decodedOr(sweepsCodec, kept, NONE)

export const sweepsJson = (sweeps: Sweeps): Json => JSON.parse(JSON.stringify(sweeps)) as Json

export const watchOf = (sweeps: Sweeps, machine: string): Watch => sweeps.machines[machine] ?? UNWATCHED

export const isDue = (watch: Watch, now: number): boolean => now - watch.lookedAt >= SWEEP_LOOK_MS

export type Sighted = { readonly unnamed: { readonly [project: string]: number }; readonly due: readonly string[] }

export const sighted = (listed: readonly string[], named: ReadonlySet<string>, before: Watch["unnamed"], now: number): Sighted => {
  const unnamed = Object.fromEntries([...new Set(listed)].filter((project) => !named.has(project)).map((project) => [project, before[project] ?? now] as const))
  return { unnamed, due: Object.keys(unnamed).filter((project) => now - unnamed[project]! >= SWEEP_GRACE_MS) }
}

export const withWatch = (sweeps: Sweeps, machine: string, watch: Watch): Sweeps => ({ ...sweeps, machines: { ...sweeps.machines, [machine]: watch } })

export const recorded = (sweeps: Sweeps, machine: string, unnamed: Watch["unnamed"], swept: readonly Swept[]): Sweeps => {
  const watch = watchOf(sweeps, machine)
  const left = Object.fromEntries(Object.entries(unnamed).filter(([project]) => !swept.some((one) => one.project === project)))
  return { machines: { ...sweeps.machines, [machine]: { ...watch, removing: null, unnamed: left } }, swept: [...swept, ...sweeps.swept].slice(0, SWEPT_KEPT) }
}
