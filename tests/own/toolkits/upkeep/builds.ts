import { decodeWith, struct, text, whole, words, type Json, type Store, type Written } from "tend"

export type Start =
  | { readonly kind: "claimed"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly keeper: string }
  | { readonly kind: "started"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly tendy: string }
  | { readonly kind: "refused"; readonly path: string; readonly blob: string; readonly n: number; readonly at: number; readonly why: string; readonly by: RefusedBy }

export type RefusedBy = "upkeep" | "tend"

export type BuilderHold = { readonly path: string; readonly blob: string; readonly briefed: string; readonly tendy: string; readonly reason: string; readonly at: number }

export const BOUNDS = ["reviewers", "changes asked"] as const

export type Bound = (typeof BOUNDS)[number]

export type UpkeepHold = { readonly by: "upkeep"; readonly path: string; readonly blob: string; readonly briefed: string; readonly tendy: string; readonly bound: Bound; readonly at: number }

export type Hold = ({ readonly by: "builder" } & BuilderHold) | UpkeepHold

export type HandIn = { readonly builder: string; readonly path: string; readonly briefed: string; readonly commit: string; readonly base: string; readonly patch: string; readonly round: number; readonly at: number }

export type Review =
  | { readonly kind: "claimed"; readonly builder: string; readonly round: number; readonly n: number; readonly at: number; readonly keeper: string }
  | { readonly kind: "started"; readonly builder: string; readonly round: number; readonly n: number; readonly at: number; readonly tendy: string }
  | { readonly kind: "refused"; readonly builder: string; readonly round: number; readonly n: number; readonly at: number; readonly why: string }

export const VERDICT_KINDS = ["approved", "changes asked"] as const

export type VerdictKind = (typeof VERDICT_KINDS)[number]

export type Verdict = { readonly builder: string; readonly round: number; readonly verdict: VerdictKind; readonly words: string; readonly reviewer: string; readonly reviewerName: string; readonly commit: string; readonly patch: string; readonly at: number }

export type Told = { readonly builder: string; readonly round: number; readonly at: number }

export type First = { readonly path: string; readonly at: number }

export type Builds = {
  readonly starts: readonly Start[]
  readonly holds: readonly Hold[]
  readonly firsts: readonly First[]
  readonly handIns: readonly HandIn[]
  readonly reviews: readonly Review[]
  readonly verdicts: readonly Verdict[]
  readonly told: readonly Told[]
}

const START = "start:"

const HOLD = "hold:"

const FIRST = "first:"

const HAND_IN = "handin:"

const REVIEW = "review:"

const VERDICT = "verdict:"

const TOLD = "told:"

export const NO_BUILDS: Builds = { starts: [], holds: [], firsts: [], handIns: [], reviews: [], verdicts: [], told: [] }

export const FACT_PREFIXES = [START, HOLD, FIRST, HAND_IN, REVIEW, VERDICT, TOLD] as const

export const handInKey = (builder: string, round: number): string => `${HAND_IN}${builder}#${round}`

export const reviewKey = (builder: string, round: number, n: number): string => `${REVIEW}${builder}#${round}#${n}`

export const verdictKey = (builder: string, round: number): string => `${VERDICT}${builder}#${round}`

export const toldKey = (builder: string, round: number): string => `${TOLD}${builder}#${round}`

export const startKey = (path: string, blob: string, n: number): string => `${START}${path}@${blob}#${n}`

export const holdKey = (path: string, blob: string): string => `${HOLD}${path}@${blob}`

export const firstKey = (path: string): string => `${FIRST}${path}`

const claimed = struct<Extract<Start, { readonly kind: "claimed" }>>({ kind: words(["claimed"]), path: text, blob: text, n: whole, at: whole, keeper: text })

const started = struct<Extract<Start, { readonly kind: "started" }>>({ kind: words(["started"]), path: text, blob: text, n: whole, at: whole, tendy: text })

const refusedStart = struct<Extract<Start, { readonly kind: "refused" }>>({ kind: words(["refused"]), path: text, blob: text, n: whole, at: whole, why: text, by: words(["upkeep", "tend"]) })

const builderHold = struct<BuilderHold>({ path: text, blob: text, briefed: text, tendy: text, reason: text, at: whole })

const upkeepHold = struct<UpkeepHold>({ by: words(["upkeep"]), path: text, blob: text, briefed: text, tendy: text, bound: words(BOUNDS), at: whole })

const holdOf = (stored: Json | null): Hold | null => {
  const byUpkeep = decodeWith(upkeepHold, stored)
  if (byUpkeep.kind === "decoded") return byUpkeep.value
  const byBuilder = decodeWith(builderHold, stored)
  return byBuilder.kind === "decoded" ? { by: "builder", ...byBuilder.value } : null
}

const handIn = struct<HandIn>({ builder: text, path: text, briefed: text, commit: text, base: text, patch: text, round: whole, at: whole })

const reviewClaimed = struct<Extract<Review, { readonly kind: "claimed" }>>({ kind: words(["claimed"]), builder: text, round: whole, n: whole, at: whole, keeper: text })

const reviewStarted = struct<Extract<Review, { readonly kind: "started" }>>({ kind: words(["started"]), builder: text, round: whole, n: whole, at: whole, tendy: text })

const reviewRefused = struct<Extract<Review, { readonly kind: "refused" }>>({ kind: words(["refused"]), builder: text, round: whole, n: whole, at: whole, why: text })

const reviewOf = (stored: Json | null): Review | null => {
  const read = [decodeWith(reviewClaimed, stored), decodeWith(reviewStarted, stored), decodeWith(reviewRefused, stored)].find((one) => one.kind === "decoded")
  return read === undefined || read.kind !== "decoded" ? null : read.value
}

const verdict = struct<Verdict>({ builder: text, round: whole, verdict: words(VERDICT_KINDS), words: text, reviewer: text, reviewerName: text, commit: text, patch: text, at: whole })

const told = struct<Told>({ builder: text, round: whole, at: whole })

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
  const [starts, holds, firsts, handIns, reviews, verdicts, tolds] = await Promise.all([
    keptUnder(store, keys, START, startOf),
    keptUnder(store, keys, HOLD, holdOf),
    keptUnder(store, keys, FIRST, (stored) => decodedOr(decodeWith(first, stored))),
    keptUnder(store, keys, HAND_IN, (stored) => decodedOr(decodeWith(handIn, stored))),
    keptUnder(store, keys, REVIEW, reviewOf),
    keptUnder(store, keys, VERDICT, (stored) => decodedOr(decodeWith(verdict, stored))),
    keptUnder(store, keys, TOLD, (stored) => decodedOr(decodeWith(told, stored))),
  ])
  return { starts, holds, firsts, handIns, reviews, verdicts, told: tolds }
}

export const madeFirst = (store: Store, path: string, at: number): Promise<Written> => store.update(firstKey(path), () => ({ path, at }))

export type Starting = "Builder" | "Reviewer"

export type TendRefused = { readonly at: number; readonly why: string; readonly whom: Starting }

const refusalsByTend = (builds: Builds): readonly TendRefused[] => [
  ...builds.starts.flatMap((one): readonly TendRefused[] => (one.kind === "refused" && one.by === "tend" ? [{ at: one.at, why: one.why, whom: "Builder" }] : [])),
  ...builds.reviews.flatMap((one): readonly TendRefused[] => (one.kind === "refused" ? [{ at: one.at, why: one.why, whom: "Reviewer" }] : [])),
]

export const tendRefused = (builds: Builds): TendRefused | null => refusalsByTend(builds).reduce<TendRefused | null>((newest, one) => (newest === null || one.at > newest.at ? one : newest), null)

export const firstAt = (builds: Builds, path: string): number | null => {
  const found = builds.firsts.find((one) => one.path === path)
  return found === undefined ? null : found.at
}
