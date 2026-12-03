import { decodeWith, struct, text, whole, words, type Json, type Store, type Written } from "tend"

export type Start =
  | { readonly kind: "claimed"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly keeper: string }
  | { readonly kind: "started"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly tendy: string }
  | { readonly kind: "refused"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly why: string }

export type Hold = { readonly path: string; readonly blob: string; readonly tendy: string; readonly reason: string; readonly at: number }

export type First = { readonly path: string; readonly at: number }

export type Builds = { readonly starts: readonly Start[]; readonly holds: readonly Hold[]; readonly firsts: readonly First[] }

const START = "start:"

const HOLD = "hold:"

const FIRST = "first:"

export const NO_BUILDS: Builds = { starts: [], holds: [], firsts: [] }

const SEAT = "seat:"

export const SEATS = [1, 2, 3] as const

export const FACT_PREFIXES = [START, HOLD, FIRST, SEAT] as const

export type SeatOf = { readonly path: string; readonly blob: string; readonly n: number; readonly keeper: string }

const seatOf = struct<SeatOf>({ path: text, blob: text, n: whole, keeper: text })

export const seatKey = (seat: number): string => `${SEAT}${seat}`

export const seatIn = (stored: Json | null): SeatOf | null => decodedOr(decodeWith(seatOf, stored))

export const startIn = (stored: Json | null): Start | null => startOf(stored)

export const startKey = (path: string, blob: string, n: number): string => `${START}${path}@${blob}#${n}`

export const holdKey = (path: string, blob: string): string => `${HOLD}${path}@${blob}`

export const firstKey = (path: string): string => `${FIRST}${path}`

const claimed = struct<Extract<Start, { readonly kind: "claimed" }>>({ kind: words(["claimed"]), path: text, blob: text, n: whole, at: whole, keeper: text })

const started = struct<Extract<Start, { readonly kind: "started" }>>({ kind: words(["started"]), path: text, blob: text, n: whole, at: whole, tendy: text })

const refusedStart = struct<Extract<Start, { readonly kind: "refused" }>>({ kind: words(["refused"]), path: text, blob: text, n: whole, at: whole, why: text })

const hold = struct<Hold>({ path: text, blob: text, tendy: text, reason: text, at: whole })

const first = struct<First>({ path: text, at: whole })

const startOf = (stored: Json | null): Start | null => {
  const read = [decodeWith(claimed, stored), decodeWith(started, stored), decodeWith(refusedStart, stored)].find((one) => one.kind === "decoded")
  return read === undefined || read.kind !== "decoded" ? null : read.value
}

const decodedOr = <T>(read: { readonly kind: "decoded"; readonly value: T } | { readonly kind: "refused" }): T | null => (read.kind === "decoded" ? read.value : null)

const keptUnder = async <T>(store: Store, keys: readonly string[], prefix: string, of: (stored: Json | null) => T | null): Promise<readonly T[]> => {
  const read = await Promise.all(keys.filter((key) => key.startsWith(prefix)).map(async (key) => of(await store.get(key))))
  return read.flatMap((one) => (one === null ? [] : [one]))
}

export const buildsKept = async (store: Store): Promise<Builds> => {
  const keys = await store.keys()
  const [starts, holds, firsts] = await Promise.all([
    keptUnder(store, keys, START, startOf),
    keptUnder(store, keys, HOLD, (stored) => decodedOr(decodeWith(hold, stored))),
    keptUnder(store, keys, FIRST, (stored) => decodedOr(decodeWith(first, stored))),
  ])
  return { starts, holds, firsts }
}

export const madeFirst = (store: Store, path: string, at: number): Promise<Written> => store.update(firstKey(path), () => ({ path, at }))

export const firstAt = (builds: Builds, path: string): number | null => {
  const found = builds.firsts.find((one) => one.path === path)
  return found === undefined ? null : found.at
}
