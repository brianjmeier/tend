import { decodeWith, versionOfBuild, type Json, type Store } from "tend"

import { FILINGS_KEPT, TROUBLES_KEPT } from "./bounds"
import { shelf, shelfBefore, type Crossing, type Filing, type FilingBefore, type Here, type Kept, type Latest, type Shelf } from "./record"

const REPORTS = "reports"

const filingOf = (before: FilingBefore): Filing => ({ ...before, facts: { ...before.facts, builtFrom: null } })

const shelfOf = (stored: Json | null): Shelf | null => {
  if (stored === null) return null
  const read = decodeWith(shelf, stored)
  if (read.kind === "decoded") return read.value
  const before = decodeWith(shelfBefore, stored)
  if (before.kind === "refused") throw new Error(`Upkeep's reports on this machine are unreadable: ${read.why}`)
  return { ...before.value, kept: before.value.kept.map((one) => ({ ...one, latest: filingOf(one.latest), earlier: one.earlier.map(filingOf) })) }
}

export type Filed = { readonly kind: "filed"; readonly joined: number } | { readonly kind: "closed" }

const joinedTo = (one: Kept, filing: Filing, revision: number): Kept => ({
  ...one,
  revision,
  count: one.count + 1,
  lastAt: filing.at,
  latest: filing,
  earlier: [...one.earlier, one.latest].slice(1 - FILINGS_KEPT),
})

const keptFirst = (key: string, filing: Filing, revision: number): Kept => ({ revision, key, title: filing.title, count: 1, firstAt: filing.at, lastAt: filing.at, latest: filing, earlier: [] })

const newerFirst = (one: { readonly key: string; readonly lastAt: string }, other: { readonly key: string; readonly lastAt: string }): number => other.lastAt.localeCompare(one.lastAt) || one.key.localeCompare(other.key)

export const newestKept = <T extends { readonly key: string; readonly lastAt: string }>(rows: readonly T[]): readonly T[] => (rows.length <= TROUBLES_KEPT ? rows : [...rows].sort(newerFirst).slice(0, TROUBLES_KEPT))

const filedIn = (now: Shelf, key: string, filing: Filing): { readonly shelf: Shelf; readonly joined: number } => {
  const revision = now.revision + 1
  const same = now.kept.find((one) => one.key === key)
  if (same !== undefined) return { shelf: { life: now.life, revision, kept: now.kept.map((one) => (one === same ? joinedTo(one, filing, revision) : one)) }, joined: same.count }
  return { shelf: { life: now.life, revision, kept: newestKept([...now.kept, keptFirst(key, filing, revision)]) }, joined: 0 }
}

const begun = (mint: () => string): Shelf => ({ life: mint(), revision: 0, kept: [] })

export const file = async (store: Store, key: string, filing: Filing, mint: () => string): Promise<Filed> => {
  const out: { filed: Filed } = { filed: { kind: "closed" } }
  const written = await store.update(REPORTS, (stored) => {
    const next = filedIn(shelfOf(stored) ?? begun(mint), key, filing)
    out.filed = { kind: "filed", joined: next.joined }
    return next.shelf
  })
  return written.kind === "closed" ? { kind: "closed" } : out.filed
}

const latestOf = (filing: Filing): Latest => {
  const facts = filing.facts
  return { name: facts.name, garden: facts.gardenWords, version: versionOfBuild(facts.build), runs: facts.runsOn === null ? null : { program: facts.runsOn.program, model: facts.runsOn.model }, after: facts.after }
}

const crossingOf = (one: Kept): Crossing => {
  const filings = [...one.earlier, one.latest]
  return {
    key: one.key,
    revision: one.revision,
    title: one.title,
    count: one.count,
    firstAt: one.firstAt,
    lastAt: one.lastAt,
    latest: latestOf(one.latest),
    reporters: [...new Set(filings.map((filing) => filing.facts.tendy))],
    builtFrom: [...new Set(filings.flatMap((filing) => (filing.facts.builtFrom === null ? [] : [filing.facts.builtFrom])))],
  }
}

export const since = async (store: Store, revision: number): Promise<Here> => {
  const now = shelfOf(await store.get(REPORTS))
  if (now === null) return { life: null, newest: 0, rows: [] }
  return { life: now.life, newest: now.revision, rows: now.kept.filter((one) => one.revision > revision).map(crossingOf) }
}
