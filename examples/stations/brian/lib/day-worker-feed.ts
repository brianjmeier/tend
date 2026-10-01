import { join } from "node:path"

import { ensurePrivateDirectory, readPrivateJson, stateRoot, writePrivateJson } from "./private-state"
import { isRecord } from "./decode"
import { isConfirmedKind, type ConfirmedKind } from "./tidy-requests"

/** Workers publishes this narrow readout for Day. It owns the meanings of a
 * Worker's state; Day only places the row beside its own blocks. */
export type DayWorkerFact = {
  readonly slot: string
  readonly sessionId: string | null
  readonly title: string
  readonly work: "needs" | "working" | "done" | "idle"
  readonly ownNeeds: boolean
  readonly word: string
  readonly hand: string
  readonly at: string | null
  readonly children: readonly DayWorkerFact[]
}

/** V2 adds roster lifecycle truth. `unknown` covers an unrostered session,
 * legacy V1 data, and a roster entry whose session is temporarily absent. */
export type DayWorkerLifecycle = "pending" | "running" | "resting" | "dialog-waiting" | "failed" | "returned" | "retired" | "unknown"
export type DayWorkerLifecycleFact = Omit<DayWorkerFact, "children"> & {
  readonly lifecycle: DayWorkerLifecycle
  /** Session activity time supplied only from the session, never the row fallback. */
  readonly signalAt?: string
  /** Durable admission of a person-facing input, for a conditional double reply. */
  readonly inputRevision?: number
  readonly role?: "frontline" | "background"
  readonly supervisor?: string | null
  readonly root?: string
  readonly depth?: number
  readonly goal?: string
  readonly createdAt?: string
  readonly failure?: { readonly at: string; readonly message: string }
  readonly outcome?: { readonly at: string; readonly summary: string }
  readonly done?: { readonly at: string; readonly summary: string; readonly pr: number | null }
  /** Present only for an explicit roster archive or departure. */
  readonly retirement?: { readonly kind: "archived" | "departed" }
  /** Day's tidy proposals Workers holds for this Worker: pending on its page, or dismissed by Brian. A confirmed one shows as the act itself. */
  readonly tidy?: readonly DayWorkerTidy[]
  /** The name of the Workers folder this Worker is filed in; absent when unfiled. */
  readonly folder?: string
  readonly children: readonly DayWorkerLifecycleFact[]
}

/** One of Workers' folders as Day reads it: the name Brian sees, and the slots filed in it in their order. */
export type DayWorkerFolder = {
  readonly id: string
  readonly name: string
  readonly workers: readonly string[]
}

export type DayWorkerTidy = {
  readonly id: string
  readonly kind: ConfirmedKind
  readonly state: "pending" | "dismissed"
}

export type DayWorkerFeed = {
  readonly status: "missing" | "fresh" | "stale"
  readonly at: number | null
  /** Stale rows are evidence for an unknown state, never proof of liveness. */
  readonly workers: readonly DayWorkerLifecycleFact[]
  /** Absent when the feed predates published folders: unknown, not none. */
  readonly folders?: readonly DayWorkerFolder[]
}

const LEGACY_FILE = "day-workers.json"
const FEED_FILE = "day-workers-v2.json"
const ERROR = "Workers' Day readout is not private owned state."
const SHAPE = "Workers' Day readout is malformed."
const MAX_AGE = 90_000

/** Every Worker in the readout, each before the Workers under it. */
export const everyWorkerOf = (facts: readonly DayWorkerLifecycleFact[]): DayWorkerLifecycleFact[] => facts.flatMap((fact) => [fact, ...everyWorkerOf(fact.children)])

export const dayWorkerFeedRoot = (environment: Readonly<Record<string, string | undefined>> = process.env, namespace = "workers"): string => stateRoot(environment, namespace)

const baseOf = (value: unknown, depth: number): Omit<DayWorkerFact, "children"> => {
  if (!isRecord(value) || depth > 32 || typeof value.slot !== "string" || typeof value.title !== "string" ||
      !(value.sessionId === null || typeof value.sessionId === "string") ||
      !["needs", "working", "done", "idle"].includes(String(value.work)) || typeof value.ownNeeds !== "boolean" ||
      typeof value.word !== "string" || typeof value.hand !== "string" ||
      !(value.at === null || typeof value.at === "string") || !Array.isArray(value.children)) throw new Error(SHAPE)
  return { slot: value.slot, sessionId: value.sessionId as string | null, title: value.title, work: value.work as DayWorkerFact["work"], ownNeeds: value.ownNeeds, word: value.word, hand: value.hand, at: value.at as string | null }
}

const factOf = (value: unknown, depth = 0): DayWorkerFact => ({
  ...baseOf(value, depth),
  children: (value as { children: unknown[] }).children.map((child) => factOf(child, depth + 1)),
})

const optionalStamp = (value: unknown): { at: string; summary: string } | undefined => {
  if (value === undefined) return undefined
  if (!isRecord(value) || typeof value.at !== "string" || typeof value.summary !== "string") throw new Error(SHAPE)
  return { at: value.at, summary: value.summary }
}

const lifecycleOf = (value: unknown): DayWorkerLifecycle => {
  if (!["pending", "running", "resting", "dialog-waiting", "failed", "returned", "retired", "unknown"].includes(String(value))) throw new Error(SHAPE)
  return value as DayWorkerLifecycle
}

const rosterIdentityOf = (row: Record<string, unknown>) => {
  if (!(row.role === undefined || row.role === "frontline" || row.role === "background") ||
      !(row.supervisor === undefined || row.supervisor === null || typeof row.supervisor === "string") ||
      !(row.root === undefined || typeof row.root === "string") ||
      !(row.depth === undefined || Number.isSafeInteger(row.depth) && (row.depth as number) >= 0) ||
      !(row.goal === undefined || typeof row.goal === "string") ||
      !(row.createdAt === undefined || typeof row.createdAt === "string")) throw new Error(SHAPE)
  return {
    ...(row.role === undefined ? {} : { role: row.role as "frontline" | "background" }),
    ...(row.supervisor === undefined ? {} : { supervisor: row.supervisor as string | null }),
    ...(row.root === undefined ? {} : { root: row.root as string }),
    ...(row.depth === undefined ? {} : { depth: row.depth as number }),
    ...(row.goal === undefined ? {} : { goal: row.goal as string }),
    ...(row.createdAt === undefined ? {} : { createdAt: row.createdAt as string }),
  }
}

const failureOf = (value: unknown): DayWorkerLifecycleFact["failure"] => {
  if (value === undefined) return undefined
  if (!isRecord(value) || typeof value.at !== "string" || typeof value.message !== "string") throw new Error(SHAPE)
  return { at: value.at, message: value.message }
}

const doneOf = (value: unknown): DayWorkerLifecycleFact["done"] => {
  if (value === undefined) return undefined
  if (!isRecord(value) || typeof value.at !== "string" || typeof value.summary !== "string" ||
      !(value.pr === null || typeof value.pr === "number" && Number.isSafeInteger(value.pr))) throw new Error(SHAPE)
  return { at: value.at, summary: value.summary, pr: value.pr as number | null }
}

const retirementOf = (value: unknown): DayWorkerLifecycleFact["retirement"] => {
  if (value === undefined) return undefined
  if (!isRecord(value) || !(value.kind === "archived" || value.kind === "departed")) throw new Error(SHAPE)
  return { kind: value.kind }
}

const isTidy = (entry: unknown): entry is DayWorkerTidy => isRecord(entry) && typeof entry.id === "string" &&
  isConfirmedKind(entry.kind) && ["pending", "dismissed"].includes(String(entry.state))

const tidyOf = (value: unknown): readonly DayWorkerTidy[] | undefined => {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every(isTidy)) throw new Error(SHAPE)
  return value.map((entry) => ({ id: entry.id, kind: entry.kind, state: entry.state }))
}

const folderNameOf = (value: unknown): string | undefined => {
  if (value === undefined) return undefined
  if (typeof value !== "string") throw new Error(SHAPE)
  return value
}

const isFolder = (value: unknown): value is DayWorkerFolder => isRecord(value) && typeof value.id === "string" && typeof value.name === "string" &&
  Array.isArray(value.workers) && value.workers.every((slot) => typeof slot === "string")

const foldersOf = (value: unknown): DayWorkerFolder[] | undefined => {
  if (value === undefined) return undefined
  if (!Array.isArray(value) || !value.every(isFolder)) throw new Error(SHAPE)
  return value.map((folder) => ({ id: folder.id, name: folder.name, workers: [...folder.workers] }))
}

const lifecycleFactOf = (value: unknown, depth = 0): DayWorkerLifecycleFact => {
  const base = baseOf(value, depth)
  const row = value as Record<string, unknown> & { children: unknown[] }
  const lifecycle = lifecycleOf(row.lifecycle)
  if (row.signalAt !== undefined && typeof row.signalAt !== "string") throw new Error(SHAPE)
  if (row.inputRevision !== undefined && (!Number.isSafeInteger(row.inputRevision) || (row.inputRevision as number) < 0)) throw new Error(SHAPE)
  const failure = failureOf(row.failure)
  const retirement = retirementOf(row.retirement)
  if ((lifecycle === "retired") !== (retirement !== undefined) ||
      lifecycle === "pending" && base.sessionId !== null ||
      lifecycle === "failed" && failure === undefined) throw new Error(SHAPE)
  const outcome = optionalStamp(row.outcome)
  const done = doneOf(row.done)
  const tidy = tidyOf(row.tidy)
  const folder = folderNameOf(row.folder)
  return {
    ...base, lifecycle, ...rosterIdentityOf(row),
    ...(row.signalAt === undefined ? {} : { signalAt: row.signalAt }),
    ...(row.inputRevision === undefined ? {} : { inputRevision: row.inputRevision as number }),
    ...(failure === undefined ? {} : { failure }),
    ...(outcome === undefined ? {} : { outcome }),
    ...(done === undefined ? {} : { done }),
    ...(retirement === undefined ? {} : { retirement }),
    ...(tidy === undefined ? {} : { tidy }),
    ...(folder === undefined ? {} : { folder }),
    children: row.children.map((child) => lifecycleFactOf(child, depth + 1)),
  }
}

const legacyLifecycleOf = (fact: DayWorkerFact): DayWorkerLifecycleFact => ({
  ...fact, lifecycle: "unknown", children: fact.children.map(legacyLifecycleOf),
})

const legacyFactOf = (fact: DayWorkerLifecycleFact): DayWorkerFact => ({
  slot: fact.slot, sessionId: fact.sessionId, title: fact.title, work: fact.work,
  ownNeeds: fact.ownNeeds, word: fact.word, hand: fact.hand, at: fact.at,
  children: fact.children.map(legacyFactOf),
})

export const publishDayWorkers = async (root: string, facts: readonly DayWorkerFact[], at = Date.now()): Promise<void> => {
  const directory = await ensurePrivateDirectory(root, ERROR)
  await writePrivateJson(directory, LEGACY_FILE, { version: 1, at, workers: facts })
}

/** Two atomic files let old and new Day activations read the same Workers tick. */
export const publishDayWorkerFeed = async (root: string, facts: readonly DayWorkerLifecycleFact[], at = Date.now(), folders?: readonly DayWorkerFolder[]): Promise<void> => {
  const directory = await ensurePrivateDirectory(root, ERROR)
  await writePrivateJson(directory, LEGACY_FILE, { version: 1, at, workers: facts.map(legacyFactOf) })
  await writePrivateJson(directory, FEED_FILE, { version: 2, at, workers: facts, ...(folders === undefined ? {} : { folders }) })
}

type Published = { at: number; workers: DayWorkerLifecycleFact[]; folders?: DayWorkerFolder[] }

const publishedOf = (value: unknown, version: 1 | 2): Published | undefined => {
  if (value === undefined) return undefined
  if (!isRecord(value) || value.version !== version || typeof value.at !== "number" ||
      !Number.isFinite(value.at) || !Array.isArray(value.workers)) throw new Error(SHAPE)
  const workers = version === 1
    ? value.workers.map((worker) => legacyLifecycleOf(factOf(worker)))
    : value.workers.map((worker) => lifecycleFactOf(worker))
  const folders = version === 1 ? undefined : foldersOf(value.folders)
  return { at: value.at, workers, ...(folders === undefined ? {} : { folders }) }
}

export const readDayWorkerFeed = async (root: string, at = Date.now()): Promise<DayWorkerFeed> => {
  const directory = await ensurePrivateDirectory(root, ERROR)
  const read = (file: string) => readPrivateJson(join(directory, file), { maxBytes: 1_048_576, stateError: ERROR, shapeError: SHAPE })
  const legacy = publishedOf(await read(LEGACY_FILE), 1)
  const current = publishedOf(await read(FEED_FILE), 2)
  const selected = current !== undefined && (legacy === undefined || current.at >= legacy.at) ? current : legacy
  if (selected === undefined) return { status: "missing", at: null, workers: [] }
  return { status: selected.at > at + 5_000 || at - selected.at > MAX_AGE ? "stale" : "fresh", ...selected }
}

/** Compatibility reader for the original Day draw contract. */
export const readDayWorkers = async (root: string, at = Date.now()): Promise<DayWorkerFact[]> => {
  const feed = await readDayWorkerFeed(root, at)
  return feed.status === "fresh" ? feed.workers.map(legacyFactOf) : []
}
