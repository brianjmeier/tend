import { decodeWith, type Json, type Store } from "tend"

import { shelf, type Filing, type Kept, type Shelf } from "./record"

const REPORTS = "reports"

export const FILINGS_KEPT = 10

const EMPTY: Shelf = { revision: 0, kept: [] }

const shelfOf = (stored: Json | null): Shelf => {
  if (stored === null) return EMPTY
  const read = decodeWith(shelf, stored)
  if (read.kind === "refused") throw new Error(`Upkeep's reports on this machine are unreadable: ${read.why}`)
  return read.value
}

export type Filed = { readonly kind: "filed"; readonly number: number; readonly joined: number } | { readonly kind: "closed" }

const joinedTo = (one: Kept, filing: Filing, revision: number): Kept => ({
  ...one,
  revision,
  count: one.count + 1,
  lastAt: filing.at,
  filings: [...one.filings, filing].slice(-FILINGS_KEPT),
})

const keptFirst = (number: number, fold: string, filing: Filing, revision: number): Kept => ({ number, revision, fold, title: filing.title, count: 1, firstAt: filing.at, lastAt: filing.at, filings: [filing] })

const filedIn = (now: Shelf, fold: string, filing: Filing): { readonly shelf: Shelf; readonly number: number; readonly joined: number } => {
  const revision = now.revision + 1
  const same = now.kept.find((one) => one.fold === fold)
  if (same !== undefined) return { shelf: { revision, kept: now.kept.map((one) => (one === same ? joinedTo(one, filing, revision) : one)) }, number: same.number, joined: same.count }
  const number = now.kept.length + 1
  return { shelf: { revision, kept: [...now.kept, keptFirst(number, fold, filing, revision)] }, number, joined: 0 }
}

export const file = async (store: Store, fold: string, filing: Filing): Promise<Filed> => {
  const out: { filed: Filed } = { filed: { kind: "closed" } }
  const written = await store.update(REPORTS, (stored) => {
    const next = filedIn(shelfOf(stored), fold, filing)
    out.filed = { kind: "filed", number: next.number, joined: next.joined }
    return next.shelf as unknown as Json
  })
  return written.kind === "closed" ? { kind: "closed" } : out.filed
}

export const since = async (store: Store, revision: number): Promise<Shelf> => {
  const now = shelfOf(await store.get(REPORTS))
  return { revision: now.revision, kept: now.kept.filter((one) => one.revision > revision) }
}
