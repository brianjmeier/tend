import { filledSince, isRecord, list, nullable, struct, text, union, type Decoder, type Json } from "./decode"
import type { SourceBinding } from "./garden-template"
import type { TendyId } from "./ids"
import type { SourceRead } from "./readings"

export type FactSource = { readonly kind: "source"; readonly binding: SourceBinding; readonly field: string } | { readonly kind: "ask"; readonly ask: string }

export type NoteFact = { readonly id: string; readonly note: string | null; readonly label: string; readonly source: FactSource }

export type NoteCited = { readonly id: string; readonly note: string | null; readonly facts: readonly string[] }

export type Observed =
  | { readonly kind: "pending" }
  | { readonly kind: "now"; readonly value: string; readonly at: string | null }
  | { readonly kind: "kept"; readonly value: string; readonly at: string | null; readonly why: string; readonly since: string | null }
  | { readonly kind: "failed"; readonly why: string; readonly since: string | null }
  | { readonly kind: "unavailable"; readonly why: string }

export type FactChanged = { readonly fact: string; readonly label: string; readonly was: string; readonly now: string }

export type Cited = { readonly kind: "current" } | { readonly kind: "stale"; readonly changed: readonly FactChanged[] } | { readonly kind: "unverified"; readonly unread: readonly string[] }

export type Authored = Readonly<Record<string, string | null>>

export type ShownFact = { readonly id: string; readonly note: string | null; readonly label: string; readonly observed: Observed }

export type ShownCited = { readonly id: string; readonly note: string | null; readonly facts: readonly string[]; readonly cited: Cited }

export type NoteFacts = { readonly facts: readonly ShownFact[]; readonly cited: readonly ShownCited[] }

export const NO_NOTE_FACTS: NoteFacts = { facts: [], cited: [] }

const valueAt = (value: Json, field: string): Json | undefined =>
  field.split(".").reduce<Json | undefined>((at, key) => (at !== undefined && isRecord(at) && Object.hasOwn(at, key) ? (at as Readonly<Record<string, Json>>)[key] : undefined), value)

type Picked = { readonly kind: "value"; readonly value: string } | { readonly kind: "unavailable"; readonly why: string }

const picked = (value: Json, field: string): Picked => {
  const found = valueAt(value, field)
  if (found === undefined) return { kind: "unavailable", why: `the source carries no ${field}` }
  if (found === null || typeof found === "object") return { kind: "unavailable", why: `${field} is not a single value` }
  return { kind: "value", value: String(found) }
}

export const observedOf = (read: SourceRead | null, field: string): Observed => {
  if (read === null) return { kind: "pending" }
  if (read.kind === "failed") return { kind: "failed", why: read.why, since: read.since }
  const one = picked(read.value, field)
  if (one.kind === "unavailable") return one
  return read.kind === "read" ? { kind: "now", value: one.value, at: read.at } : { kind: "kept", value: one.value, at: read.at, why: read.why, since: read.since }
}

const valueOf = (observed: Observed): string | null => (observed.kind === "now" ? observed.value : null)

export const authoredOf = (facts: readonly NoteFact[], observe: (fact: NoteFact) => Observed): Authored => Object.fromEntries(facts.map((fact) => [fact.id, valueOf(observe(fact))]))

export const citedOf = (words: NoteCited, facts: readonly NoteFact[], authored: Authored, observe: (fact: NoteFact) => Observed): Cited => {
  const cited = words.facts.flatMap((id) => facts.find((fact) => fact.id === id) ?? [])
  const unread = cited.filter((fact) => (authored[fact.id] ?? null) === null || valueOf(observe(fact)) === null)
  const changed = cited.flatMap((fact): readonly FactChanged[] => {
    const was = authored[fact.id] ?? null
    const now = valueOf(observe(fact))
    return was === null || now === null || was === now ? [] : [{ fact: fact.id, label: fact.label, was, now }]
  })
  if (changed.length > 0) return { kind: "stale", changed }
  return unread.length > 0 ? { kind: "unverified", unread: unread.map((fact) => fact.label) } : { kind: "current" }
}

const observed = union<Observed>({
  pending: {},
  now: { value: text, at: nullable(text) },
  kept: { value: text, at: nullable(text), why: text, since: nullable(text) },
  failed: { why: text, since: nullable(text) },
  unavailable: { why: text },
})

const changed = struct<FactChanged>({ fact: text, label: text, was: text, now: text })

const cited = union<Cited>({ current: {}, stale: { changed: list(changed) }, unverified: { unread: list(text) } })

const shownFact = struct<ShownFact>({ id: text, note: nullable(text), label: text, observed })

const shownCited = struct<ShownCited>({ id: text, note: nullable(text), facts: list(text), cited })

export const noteFacts: Decoder<NoteFacts> = filledSince({ facts: [], cited: [] }, struct<NoteFacts>({ facts: list(shownFact), cited: list(shownCited) }))

const whereOf = (one: { readonly id: string; readonly note: string | null }): string => (one.note === null ? one.id : `${one.note}/${one.id}`)

export const observedWords = (one: Observed): string => {
  if (one.kind === "pending") return "not read yet"
  if (one.kind === "unavailable") return `unavailable: ${one.why}`
  if (one.kind === "failed") return `no value: reads failing${one.since === null ? "" : ` since ${one.since}`}: ${one.why}`
  if (one.kind === "now") return one.at === null ? `${one.value}, kept current by Tend` : `${one.value}, read ${one.at}`
  const last = one.at === null ? one.value : `${one.value}, last read ${one.at}`
  return `${last}; reads failing${one.since === null ? "" : ` since ${one.since}`}: ${one.why}`
}

const changedWords = (one: FactChanged): string => `${one.label} was ${one.was} when written, now ${one.now}`

export const citedWords = (one: Cited): string | null => {
  if (one.kind === "current") return null
  if (one.kind === "stale") return `may be stale: ${one.changed.map(changedWords).join("; ")}`
  return `not checked against ${one.unread.join(", ")}, which had no value when written or has none now`
}

export const factWords = (facts: NoteFacts): readonly string[] => [
  ...facts.facts.map((one) => `${whereOf(one)}, ${one.label}: ${observedWords(one.observed)}`),
  ...facts.cited.flatMap((one) => {
    const words = citedWords(one.cited)
    return words === null ? [] : [`${whereOf(one)} ${words}`]
  }),
]

export const noteFactsOf = (facts: NoteFacts, note: string): NoteFacts => ({ facts: facts.facts.filter((one) => one.note === note), cited: facts.cited.filter((one) => one.note === note) })

export const ASK_FACT = "garden.ask"

export type AskStanding = "open" | "answered" | "handed" | "withdrawn" | "closed" | "ended" | "dismissed" | "settled" | "cleared"

const ASK_WORDS: Readonly<Record<AskStanding, string>> = {
  open: "waits on the person",
  answered: "answered",
  handed: "answered",
  withdrawn: "withdrawn",
  closed: "closed",
  ended: "ended with its Tendy",
  dismissed: "dismissed",
  settled: "settled",
  cleared: "cleared",
}

export type AskHeld = { readonly from: TendyId; readonly state: AskStanding }

export const askFactWords = (standing: AskStanding): string => ASK_WORDS[standing]

export const resolvedNoteFacts = (facts: readonly NoteFact[], cited: readonly NoteCited[], authored: Authored, observe: (fact: NoteFact) => Observed): NoteFacts => ({
  facts: facts.map((fact) => ({ id: fact.id, note: fact.note, label: fact.label, observed: observe(fact) })),
  cited: cited.map((one) => ({ id: one.id, note: one.note, facts: one.facts, cited: citedOf(one, facts, authored, observe) })),
})
