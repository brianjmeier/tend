import { list, nullable, struct, text, whole, words } from "tend"

export const OUTCOMES = ["done", "queued", "refused", "failed"] as const

export type Outcome = (typeof OUTCOMES)[number]

export const TROUBLED = ["refused", "failed"] as const

export type Troubled = (typeof TROUBLED)[number]

export type Call = { readonly call: string; readonly at: string; readonly outcome: Outcome; readonly said: string | null }

export type After = { readonly call: string; readonly outcome: Troubled }

export type Ran = { readonly program: string; readonly model: string | null; readonly effort: string | null }

export type Facts = {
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

export type Words = { readonly title: string; readonly tried: string; readonly happened: string; readonly expected: string; readonly evidence: readonly string[] }

export type Filing = Words & { readonly at: string; readonly facts: Facts }

export type Kept = {
  readonly revision: number
  readonly key: string
  readonly title: string
  readonly count: number
  readonly firstAt: string
  readonly lastAt: string
  readonly latest: Filing
  readonly earlier: readonly Filing[]
}

export type Shelf = { readonly life: string; readonly revision: number; readonly kept: readonly Kept[] }

export type Runs = { readonly program: string; readonly model: string | null }

export type Latest = { readonly name: string; readonly garden: string; readonly version: string; readonly runs: Runs | null; readonly after: After | null }

export type CrossingBefore = { readonly key: string; readonly revision: number; readonly title: string; readonly count: number; readonly firstAt: string; readonly lastAt: string; readonly latest: Latest }

export type Crossing = CrossingBefore & { readonly reporters: readonly string[] }

export type Here = { readonly life: string | null; readonly newest: number; readonly rows: readonly Crossing[] }

const call = struct<Call>({ call: text, at: text, outcome: words(OUTCOMES), said: nullable(text) })

const after = struct<After>({ call: text, outcome: words(TROUBLED) })

const ran = struct<Ran>({ program: text, model: nullable(text), effort: nullable(text) })

const facts = struct<Facts>({ tendy: text, name: text, role: text, garden: text, gardenWords: text, machine: text, build: text, runsOn: nullable(ran), calls: list(call), after: nullable(after) })

const filing = struct<Filing>({ title: text, tried: text, happened: text, expected: text, evidence: list(text), at: text, facts })

const keptOne = struct<Kept>({ revision: whole, key: text, title: text, count: whole, firstAt: text, lastAt: text, latest: filing, earlier: list(filing) })

export const shelf = struct<Shelf>({ life: text, revision: whole, kept: list(keptOne) })

const runs = struct<Runs>({ program: text, model: nullable(text) })

const latest = struct<Latest>({ name: text, garden: text, version: text, runs: nullable(runs), after: nullable(after) })

export const crossingBefore = struct<CrossingBefore>({ key: text, revision: whole, title: text, count: whole, firstAt: text, lastAt: text, latest })

export const crossing = struct<Crossing>({ key: text, revision: whole, title: text, count: whole, firstAt: text, lastAt: text, latest, reporters: list(text) })

export const here = struct<Here>({ life: nullable(text), newest: whole, rows: list(crossing) })
