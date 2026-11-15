import { decodeWith, json, nullable, struct, text, whole, words, type Json, type Store } from "tend"

export const FILINGS = "filings"

export const TITLE_AT_MOST = 200

const FOLLOWS_FROM = "[Follow-up from "

export type FilingKind = "flake" | "followUp"

export type Filing = {
  readonly key: string
  readonly kind: FilingKind
  readonly team: string
  readonly title: string
  readonly description: string
  readonly follows: string | null
}

export type Filed = {
  readonly key: string
  readonly kind: FilingKind
  readonly team: string
  readonly title: string
  readonly description: string
  readonly follows: string | null
  readonly generation: number
  readonly ticket: string | null
  readonly sending: number | null
}

type SetAside = { readonly unreadable: Json; readonly why: string }

const filed = struct<Filed>({
  key: text,
  kind: words<FilingKind>(["flake", "followUp"]),
  team: text,
  title: text,
  description: text,
  follows: nullable(text),
  generation: whole,
  ticket: nullable(text),
  sending: nullable(whole),
})

const setAside = struct<SetAside>({ unreadable: json, why: text })

export const clipped = (title: string): string => {
  const letters = [...title]
  return letters.length > TITLE_AT_MOST ? `${letters.slice(0, TITLE_AT_MOST - 1).join("")}…` : title
}

const footer = (kind: FilingKind): string => `Filed by Tend as a ${kind === "flake" ? "flake" : "follow-up"}.`

export const generationOf = (all: readonly Filed[], ticket: string): number => all.find((one) => one.ticket === ticket)?.generation ?? 0

export const filedOf = (filing: Filing, all: readonly Filed[]): Filed => {
  const titled = filing.follows !== null && !filing.title.startsWith(FOLLOWS_FROM) ? `${FOLLOWS_FROM}${filing.follows}] ${filing.title}` : filing.title
  const generation = filing.kind === "flake" ? 0 : (filing.follows === null ? 0 : generationOf(all, filing.follows)) + 1
  return {
    ...filing,
    title: clipped(titled),
    description: `${filing.description}\n\n${footer(filing.kind)}`,
    generation,
    ticket: null,
    sending: null,
  }
}

export type Healed = { readonly filings: readonly Filed[]; readonly asides: readonly Json[]; readonly warnings: readonly string[] }

const nameOf = (raw: Json, at: number): string => {
  const key = typeof raw === "object" && raw !== null && !Array.isArray(raw) ? (raw as { readonly [field: string]: Json }).key : null
  return typeof key === "string" ? key : `filing ${at + 1}`
}

export const healed = (stored: Json | null): Healed => {
  const raws = Array.isArray(stored) ? stored : []
  return raws.reduce<Healed>(
    (seen, raw, at) => {
      if (decodeWith(setAside, raw).kind === "decoded") return { ...seen, asides: [...seen.asides, raw] }
      const read = decodeWith(filed, raw)
      if (read.kind === "decoded") return { ...seen, filings: [...seen.filings, { ...read.value, title: clipped(read.value.title) }] }
      const name = nameOf(raw, at)
      return {
        ...seen,
        asides: [...seen.asides, { unreadable: raw, why: read.why }],
        warnings: [...seen.warnings, `the stored filing ${name} could not be read and was set aside: ${read.why}`],
      }
    },
    { filings: [], asides: [], warnings: [] },
  )
}

export type Changed<T> = { readonly kind: "changed"; readonly value: T; readonly warnings: readonly string[] } | { readonly kind: "closed" }

export const changeFilings = async <T>(store: Store, change: (filings: readonly Filed[]) => { readonly filings: readonly Filed[]; readonly value: T }): Promise<Changed<T>> => {
  const out: { result: { readonly value: T; readonly warnings: readonly string[] } | null } = { result: null }
  const written = await store.update(FILINGS, (stored) => {
    const heal = healed(stored)
    const changed = change(heal.filings)
    out.result = { value: changed.value, warnings: heal.warnings }
    return [...heal.asides, ...changed.filings]
  })
  if (written.kind === "closed" || out.result === null) return { kind: "closed" }
  return { kind: "changed", value: out.result.value, warnings: out.result.warnings }
}

export const filingsIn = async (store: Store): Promise<Changed<readonly Filed[]>> => changeFilings(store, (filings) => ({ filings, value: filings }))
