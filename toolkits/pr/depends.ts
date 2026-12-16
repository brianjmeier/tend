import { decodeWith, json, list, loopThrough, loopWords, struct, text, whole, words, type Decoder, type Json, type Stored, type Tend, type WaitsFor } from "tend"

import { decodeRecord, EMPTY, keyOf, RECORD_PREFIX, refOfKey, storedRecord, type PrRecord, type Reason } from "./record"
import type { PrRef, Refused } from "./reads"
import { named } from "./send"

export const TRAIN_PREFIX = "train:"

export type Merges = { readonly kind: "waitsForPerson" }

export type Member = { readonly pull: PrRef; readonly by: string; readonly at: number; readonly merges: Merges }

export type Step = { readonly call: string; readonly input: Json }

export type EdgeKind = "after" | "stacked"

export type Edge = { readonly from: PrRef; readonly to: PrRef; readonly kind: EdgeKind; readonly steps: readonly Step[]; readonly by: string; readonly at: number }

export type Train = { readonly members: readonly Member[]; readonly edges: readonly Edge[] }

export const EMPTY_TRAIN: Train = { members: [], edges: [] }

const prRef: Decoder<PrRef> = struct<PrRef>({ owner: text, repo: text, number: whole })

const trainDecoder: Decoder<Train> = struct<Train>({
  members: list(struct<Member>({ pull: prRef, by: text, at: whole, merges: struct<Merges>({ kind: words(["waitsForPerson"]) }) })),
  edges: list(struct<Edge>({ from: prRef, to: prRef, kind: words<EdgeKind>(["after", "stacked"]), steps: list(struct<Step>({ call: text, input: json })), by: text, at: whole })),
})

export type TrainRead = { readonly kind: "train"; readonly train: Train } | Refused

export const unreadableTrain = (key: string, why: string): Refused => ({ kind: "refused", refusing: "invalid", why: `what pr keeps under ${key} does not read as this version's train (${why}), so it is left as it is` })

export const decodeTrain = (key: string, value: Json | null): TrainRead => {
  if (value === null) return { kind: "train", train: EMPTY_TRAIN }
  const read = decodeWith(trainDecoder, value)
  return read.kind === "decoded" ? { kind: "train", train: read.value } : unreadableTrain(key, read.why)
}

export const same = (one: PrRef, other: PrRef): boolean => keyOf(one) === keyOf(other)

export const sameRepository = (one: PrRef, other: PrRef): boolean => one.owner.toLowerCase() === other.owner.toLowerCase() && one.repo.toLowerCase() === other.repo.toLowerCase()

export type Repo = {
  readonly pull: PrRef
  readonly records: ReadonlyMap<string, { readonly pull: PrRef; readonly record: PrRecord }>
  readonly unreadable: readonly string[]
  readonly trains: ReadonlyMap<string, Train>
  readonly unreadableTrains: ReadonlyMap<string, Refused>
  readonly kept: (key: string) => Json | null
}

const repoOf = (now: Stored, pull: PrRef): Repo => {
  const records = new Map<string, { readonly pull: PrRef; readonly record: PrRecord }>()
  const unreadable: string[] = []
  const trains = new Map<string, Train>()
  const unreadableTrains = new Map<string, Refused>()
  for (const key of now.keys()) {
    if (key.startsWith(TRAIN_PREFIX)) {
      const read = decodeTrain(key, now.get(key))
      if (read.kind === "refused") unreadableTrains.set(key, read)
      else trains.set(key, read.train)
    }
    const ref = key.startsWith(RECORD_PREFIX) ? refOfKey(key) : null
    if (ref === null || !sameRepository(ref, pull)) continue
    const read = decodeRecord(key, now.get(key))
    if (read.kind === "kept") records.set(key, { pull: ref, record: read.record })
    else unreadable.push(key)
  }
  return { pull, records, unreadable, trains, unreadableTrains, kept: (key) => now.get(key) }
}

export const trainOf = (repo: Repo, key: string): TrainRead => repo.unreadableTrains.get(key) ?? { kind: "train", train: repo.trains.get(key) ?? EMPTY_TRAIN }

export const trainsUnread = (repo: Repo): Refused | null => [...repo.unreadableTrains.values()][0] ?? null

export type RecordRead = { readonly kind: "record"; readonly record: PrRecord } | Refused

export const recordOf = (repo: Repo, pull: PrRef): RecordRead => {
  if (repo.unreadable.includes(keyOf(pull))) return { kind: "refused", refusing: "invalid", why: `what pr keeps for ${named(pull)} does not read as this version's record, so it is left as it is` }
  return { kind: "record", record: repo.records.get(keyOf(pull))?.record ?? EMPTY }
}

export const waitsIn = (repo: Repo): readonly WaitsFor<PrRef>[] =>
  [...repo.records.values()].flatMap(({ pull, record }) => (record.blocked?.blocks ?? []).flatMap((set) => (set.block.kind === "pr" ? [{ waits: pull, on: { ...pull, number: set.block.pr } }] : [])))

export const loopRefusal = (repo: Repo, added: WaitsFor<PrRef>, more: readonly WaitsFor<PrRef>[]): string | null => {
  if (repo.unreadable.length > 0) return `Tend cannot tell whether ${named(added.waits)} waiting for ${named(added.on)} closes a loop, because what pr keeps for ${repo.unreadable.join(", ")} does not read, so nothing was changed`
  const path = loopThrough([...waitsIn(repo), ...more], added, keyOf)
  return path === null ? null : loopWords(added, path, named)
}

export const afterEdgesInto = (repo: Repo, to: PrRef, from: number): readonly Edge[] =>
  [...repo.trains.values()].flatMap((one) => one.edges.filter((edge) => edge.kind === "after" && same(edge.to, to) && edge.from.number === from && sameRepository(edge.from, to)))

export const edgeReason = (edge: Edge): Reason => ({ kind: "train", by: edge.by, at: edge.at })

export type Rewritten = { readonly pull: PrRef; readonly before: PrRecord; readonly after: PrRecord }

export type Edited<T> = { readonly kind: "edited"; readonly records: readonly Rewritten[]; readonly trains: ReadonlyMap<string, Train>; readonly others: ReadonlyMap<string, Json | null>; readonly value: T }

export const unedited = <T>(value: T): Edited<T> => ({ kind: "edited", records: [], trains: new Map(), others: new Map(), value })

export type Committed<T> = { readonly kind: "committed"; readonly moved: readonly Rewritten[]; readonly value: T } | Refused

const trainValue = (train: Train): Json | null => (train.members.length === 0 && train.edges.length === 0 ? null : (train as unknown as Json))

export const commitWaits = async <T>(tend: Pick<Tend, "store">, pull: PrRef, edit: (repo: Repo) => Edited<T> | Refused): Promise<Committed<T>> => {
  const outcome: { committed: Committed<T> | null } = { committed: null }
  const written = await tend.store.transact((now) => {
    const edited = edit(repoOf(now, pull))
    if (edited.kind === "refused") {
      outcome.committed = edited
      return new Map()
    }
    outcome.committed = { kind: "committed", moved: edited.records, value: edited.value }
    return new Map<string, Json | null>([...edited.records.map((one) => [keyOf(one.pull), storedRecord(one.after)] as const), ...[...edited.trains].map(([key, train]) => [key, trainValue(train)] as const), ...edited.others])
  })
  if (written.kind === "closed") return { kind: "refused", refusing: "unreachable", why: `the call ended before pr could keep ${named(pull)}; nothing was kept` }
  return outcome.committed ?? { kind: "refused", refusing: "unreachable", why: `the store did not change ${named(pull)}` }
}
