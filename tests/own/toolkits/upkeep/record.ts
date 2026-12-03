import { list, nullable, struct, text, whole, words } from "tend"

export const OUTCOMES = ["done", "queued", "refused", "failed"] as const

export type Outcome = (typeof OUTCOMES)[number]

export type Call = { readonly call: string; readonly at: string; readonly outcome: Outcome; readonly said: string | null }

export type Ran = { readonly program: string; readonly model: string | null; readonly effort: string | null }

export type Facts = {
  readonly tendy: string
  readonly name: string
  readonly role: string
  readonly garden: string
  readonly gardenName: string
  readonly machine: string
  readonly build: string
  readonly runsOn: Ran | null
  readonly calls: readonly Call[]
}

export type Words = { readonly title: string; readonly tried: string; readonly happened: string; readonly expected: string; readonly evidence: readonly string[] }

export type Filing = Words & { readonly at: string; readonly facts: Facts }

export type Kept = {
  readonly number: number
  readonly revision: number
  readonly fold: string
  readonly title: string
  readonly count: number
  readonly firstAt: string
  readonly lastAt: string
  readonly filings: readonly Filing[]
}

export type Shelf = { readonly revision: number; readonly kept: readonly Kept[] }

export type Here = { readonly machine: string; readonly build: string; readonly newest: number; readonly rows: readonly Kept[] }

const call = struct<Call>({ call: text, at: text, outcome: words(OUTCOMES), said: nullable(text) })

const ran = struct<Ran>({ program: text, model: nullable(text), effort: nullable(text) })

const facts = struct<Facts>({ tendy: text, name: text, role: text, garden: text, gardenName: text, machine: text, build: text, runsOn: nullable(ran), calls: list(call) })

const filing = struct<Filing>({ title: text, tried: text, happened: text, expected: text, evidence: list(text), at: text, facts })

export const kept = struct<Kept>({ number: whole, revision: whole, fold: text, title: text, count: whole, firstAt: text, lastAt: text, filings: list(filing) })

export const shelf = struct<Shelf>({ revision: whole, kept: list(kept) })

export const here = struct<Here>({ machine: text, build: text, newest: whole, rows: list(kept) })
