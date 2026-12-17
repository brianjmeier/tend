import { isRecord, list, nullable, struct, text, whole, words, type Decoder } from "tend"

export const OUTCOMES = ["done", "queued", "refused", "failed"] as const

export type Outcome = (typeof OUTCOMES)[number]

export const TROUBLED = ["refused", "failed"] as const

export type Troubled = (typeof TROUBLED)[number]

export type Call = { readonly call: string; readonly at: string; readonly outcome: Outcome; readonly said: string | null }

export type After = { readonly call: string; readonly outcome: Troubled }

export type Ran = { readonly program: string; readonly model: string | null; readonly effort: string | null }

export type FactsBefore = {
  readonly tendy: string
  readonly name: string
  readonly role: string
  readonly garden: string
  readonly gardenWords: string
  readonly machine: string
  readonly build: string
  readonly runsOn: Ran | null
  readonly calls: readonly Call[]
  readonly after: After | null
}

export type Facts = FactsBefore & { readonly builtFrom: string | null }

export type Words = { readonly title: string; readonly tried: string; readonly happened: string; readonly expected: string; readonly evidence: readonly string[] }

export type Filing = Words & { readonly at: string; readonly facts: Facts }

export type FilingBefore = Words & { readonly at: string; readonly facts: FactsBefore }

type KeptOf<F> = {
  readonly revision: number
  readonly key: string
  readonly title: string
  readonly count: number
  readonly firstAt: string
  readonly lastAt: string
  readonly latest: F
  readonly earlier: readonly F[]
}

export type Kept = KeptOf<Filing>

export type Shelf = { readonly life: string; readonly revision: number; readonly kept: readonly Kept[] }

export type ShelfBefore = { readonly life: string; readonly revision: number; readonly kept: readonly KeptOf<FilingBefore>[] }

export type Runs = { readonly program: string; readonly model: string | null }

export type Latest = { readonly name: string; readonly garden: string; readonly version: string; readonly runs: Runs | null; readonly after: After | null }

export type CrossingBefore = { readonly key: string; readonly revision: number; readonly title: string; readonly count: number; readonly firstAt: string; readonly lastAt: string; readonly latest: Latest }

export type CrossingUnbuilt = CrossingBefore & { readonly reporters: readonly string[] }

export type Crossing = CrossingUnbuilt & { readonly builtFrom: readonly string[] }

export type Here = { readonly life: string | null; readonly newest: number; readonly rows: readonly Crossing[] }

const call = struct<Call>({ call: text, at: text, outcome: words(OUTCOMES), said: nullable(text) })

const after = struct<After>({ call: text, outcome: words(TROUBLED) })

const ranOnly = struct<Ran>({ program: text, model: nullable(text), effort: nullable(text) })

const ran: Decoder<Ran> = {
  shape: { droppedSince: ["credential"], of: ranOnly.shape },
  decode: (value, where, refuse) => ranOnly.decode(isRecord(value) ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "credential")) : value, where, refuse),
}

const factsBeforeFields = { tendy: text, name: text, role: text, garden: text, gardenWords: text, machine: text, build: text, runsOn: nullable(ran), calls: list(call), after: nullable(after) }

const facts = struct<Facts>({ ...factsBeforeFields, builtFrom: nullable(text) })

const factsBefore = struct<FactsBefore>(factsBeforeFields)

const wordsFields = { title: text, tried: text, happened: text, expected: text, evidence: list(text), at: text }

const filing = struct<Filing>({ ...wordsFields, facts })

const filingBefore = struct<FilingBefore>({ ...wordsFields, facts: factsBefore })

const keptFields = { revision: whole, key: text, title: text, count: whole, firstAt: text, lastAt: text }

export const shelf = struct<Shelf>({ life: text, revision: whole, kept: list(struct<Kept>({ ...keptFields, latest: filing, earlier: list(filing) })) })

export const shelfBefore = struct<ShelfBefore>({ life: text, revision: whole, kept: list(struct<KeptOf<FilingBefore>>({ ...keptFields, latest: filingBefore, earlier: list(filingBefore) })) })

const runs = struct<Runs>({ program: text, model: nullable(text) })

const latest = struct<Latest>({ name: text, garden: text, version: text, runs: nullable(runs), after: nullable(after) })

const crossingFields = { key: text, revision: whole, title: text, count: whole, firstAt: text, lastAt: text, latest }

export const crossingBefore = struct<CrossingBefore>(crossingFields)

export const crossingUnbuilt = struct<CrossingUnbuilt>({ ...crossingFields, reporters: list(text) })

export const crossing = struct<Crossing>({ ...crossingFields, reporters: list(text), builtFrom: list(text) })

export const here = struct<Here>({ life: nullable(text), newest: whole, rows: list(crossing) })
