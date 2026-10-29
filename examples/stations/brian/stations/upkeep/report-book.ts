import type { Report, ReportListing } from "tend"

export type Since = Readonly<Record<string, number>>

export type ReportLister = { list(input: { since: Since }): Promise<ReportListing> }

type Answered = ReportListing["hosts"][number] & { newest?: number }

type Shelf = { local: boolean; newest: number | null; reports: readonly Report[] }

export type Outage = { machine: string; since: number; detail: string }

export type ReportBook = { shelves: ReadonlyMap<string, Shelf>; outages: readonly Outage[] }

export const EMPTY_BOOK: ReportBook = { shelves: new Map(), outages: [] }

export const sinceOf = (book: ReportBook): Since =>
  Object.fromEntries([...book.shelves].flatMap(([machine, shelf]) => shelf.newest === null ? [] : [[machine, shelf.newest]]))

const merged = (kept: readonly Report[], changed: readonly Report[]): readonly Report[] => {
  const byNumber = new Map(kept.map((report) => [report.number, report]))
  for (const report of changed) byNumber.set(report.number, report)
  return [...byNumber.values()].sort((left, right) => left.number - right.number)
}

const shelfOf = (held: Shelf | undefined, host: Answered): Shelf => {
  const { local, newest, reports } = host
  if (newest === undefined) return { local, newest: null, reports }
  const asked = held !== undefined && held.newest !== null
  if (asked && newest >= held.newest!) return { local, newest, reports: merged(held.reports, reports) }
  return { local, newest: asked ? null : newest, reports }
}

export const readInto = (book: ReportBook, listing: ReportListing, at: number): { book: ReportBook; began: readonly Outage[] } => {
  const shelves = new Map(book.shelves)
  for (const host of listing.hosts as readonly Answered[]) shelves.set(host.machine, shelfOf(book.shelves.get(host.machine), host))
  const outages = listing.unreachable.map(({ machineId, detail }): Outage =>
    ({ machine: machineId, since: book.outages.find((outage) => outage.machine === machineId)?.since ?? at, detail }))
  const began = outages.filter((outage) => !book.outages.some((held) => held.machine === outage.machine))
  return { book: { shelves, outages }, began }
}

export const listingOf = (book: ReportBook): ReportListing => ({
  hosts: [...book.shelves].map(([machine, shelf]) => ({ machine, local: shelf.local, reports: shelf.reports })),
  unreachable: book.outages.map(({ machine, detail }) => ({ machineId: machine, detail })),
})

export const isUnread = (book: ReportBook, machine: string): boolean => book.outages.some((outage) => outage.machine === machine)
