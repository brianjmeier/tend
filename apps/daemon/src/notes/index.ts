import { askFactWords, type AskHeld, decodeWith, dict, observedOf, union, whole, readingOf, resolvedNoteFacts, sourceKey, text, type Authored, type Described, type Json, type NoteFact, type NoteFacts, type Observed, type Reading, type SourceBinding, type TendyId } from "../../../../packages/protocol/src/index"
import { keptText, NO_FACTS, type DeclaredFacts, type Describer, type Describing } from "../../../../packages/tend/src/describe"
import type { Shown } from "../boards/index"
import { partKey } from "../runtime/stores"
import type { Clock } from "../../../../packages/world/src/index"
import type { Doc, PartKey, Writer } from "../state/index"

export type NotesOptions = {
  readonly clock: Pick<Clock, "now">
  readonly describer: Describer
  readonly writer: Writer
  readonly described: (tendy: TendyId) => Described
  readonly readings: (garden: TendyId, sources: readonly SourceBinding[]) => readonly Reading[]
  readonly ask: (ask: string) => AskHeld | null
  readonly published: (source: string) => boolean
  readonly touched: () => void
}

export type Notes = {
  sources(tendy: TendyId): readonly SourceBinding[]
  facts(tendy: TendyId): NoteFacts
  written(doc: Doc, tendy: TendyId, after: Described, describing: Describing): ReadonlyMap<PartKey, Json | null>
  adopt(): Promise<void>
}

export const ADOPT_WITHIN_MS = 5 * 60_000

const PREFIX = "note-facts"

const authoredKey = (tendy: TendyId): PartKey => partKey([PREFIX, tendy])

type Evidence = { readonly kind: "value"; readonly value: string } | { readonly kind: "awaiting"; readonly since: number } | { readonly kind: "unread" }

type Kept = Readonly<Record<string, Evidence>>

const keptCodec = dict(text, union<Evidence>({ value: { value: text }, awaiting: { since: whole }, unread: {} }))

const keptIn = (doc: Doc, tendy: TendyId): Kept => {
  const part = doc.part(authoredKey(tendy))
  if (part === null) return {}
  const read = decodeWith(keptCodec, part)
  return read.kind === "decoded" ? read.value : {}
}

const authoredOf = (kept: Kept): Authored => Object.fromEntries(Object.entries(kept).map(([id, one]) => [id, one.kind === "value" ? one.value : null]))

type Adopted = { readonly kind: "kept" } | { readonly kind: "changed"; readonly evidence: Evidence }

const adoptedOf = (evidence: Evidence, observed: Observed): Adopted => {
  if (evidence.kind !== "awaiting" || observed.kind !== "now" || observed.at === null) return { kind: "kept" }
  const at = Date.parse(observed.at)
  if (at < evidence.since) return { kind: "kept" }
  return { kind: "changed", evidence: at - evidence.since <= ADOPT_WITHIN_MS ? { kind: "value", value: observed.value } : { kind: "unread" } }
}

const bindingOf = (fact: NoteFact): SourceBinding | null => (fact.source.kind === "source" ? fact.source.binding : null)

const rewrote = (describing: Describing, fact: NoteFact): boolean => {
  if (describing.kind === "statements") return true
  return describing.kind === "note" && fact.note === describing.name
}

export const notes = ({ clock, describer, writer, described, readings, ask, published, touched }: NotesOptions): Notes => {
  const declaredOf = (tendy: TendyId): DeclaredFacts => {
    const declared = describer.factsIn(keptText(described(tendy)))
    return declared.kind === "facts" ? declared : NO_FACTS
  }

  const factsOf = (tendy: TendyId): readonly NoteFact[] => {
    const declared = declaredOf(tendy)
    return declared.kind === "facts" ? declared.facts : []
  }

  const sourcesIn = (facts: readonly NoteFact[]): readonly SourceBinding[] => {
    const bound = facts.flatMap((fact) => bindingOf(fact) ?? [])
    return bound.filter((binding, at) => bound.findIndex((other) => sourceKey(other) === sourceKey(binding)) === at)
  }

  const observer = (tendy: TendyId, facts: readonly NoteFact[]): ((fact: NoteFact) => Observed) => {
    const read = readings(tendy, sourcesIn(facts).filter((binding) => published(binding.name)))
    return (fact) => {
      if (fact.source.kind === "ask") {
        const held = ask(fact.source.ask)
        if (held === null) return { kind: "unavailable", why: `no ask ${fact.source.ask} is kept here` }
        return held.from === tendy ? { kind: "now", value: askFactWords(held.state), at: null } : { kind: "unavailable", why: `${fact.source.ask} is not an ask of this garden` }
      }
      if (!published(fact.source.binding.name)) return { kind: "unavailable", why: `no toolkit in use publishes ${fact.source.binding.name}` }
      return observedOf(readingOf(read, fact.source.binding), fact.source.field)
    }
  }

  return {
    sources: (tendy) => sourcesIn(factsOf(tendy)).filter((binding) => published(binding.name)),
    facts: (tendy) => {
      const declared = declaredOf(tendy)
      if (declared.kind === "refused") return { facts: [], cited: [] }
      return resolvedNoteFacts(declared.facts, declared.cited, authoredOf(keptIn(writer.doc(), tendy)), observer(tendy, declared.facts))
    },
    written: (doc, tendy, after, describing) => {
      const declared = describer.factsIn(keptText(after))
      const facts = declared.kind === "facts" ? declared.facts : []
      const before = keptIn(doc, tendy)
      const observe = observer(tendy, facts)
      const kept: Kept = Object.fromEntries(
        facts.map((fact): readonly [string, Evidence] => {
          const was = before[fact.id]
          if (was !== undefined && !rewrote(describing, fact)) return [fact.id, was]
          const now = observe(fact)
          return [fact.id, now.kind === "now" ? { kind: "value", value: now.value } : { kind: "awaiting", since: clock.now() }]
        }),
      )
      if (JSON.stringify(kept) === JSON.stringify(before)) return new Map()
      return new Map([[authoredKey(tendy), facts.length === 0 ? null : kept]])
    },
    adopt: async () => {
      const adopting = { any: false }
      await writer.commit((doc) => {
        const changed = new Map(
          doc
            .keys()
            .filter((key) => key.startsWith(`${PREFIX}/`))
            .flatMap((key): readonly (readonly [PartKey, Json])[] => {
              const tendy = key.slice(PREFIX.length + 1) as TendyId
              const kept = keptIn(doc, tendy)
              const awaiting = Object.entries(kept).filter(([, one]) => one.kind === "awaiting")
              if (awaiting.length === 0) return []
              const declared = declaredOf(tendy)
              const facts = declared.kind === "facts" ? declared.facts : []
              const observe = observer(tendy, facts)
              const changed = awaiting.flatMap(([id, one]) => {
                const fact = facts.find((each) => each.id === id)
                const adopted = fact === undefined ? ({ kind: "kept" } as const) : adoptedOf(one, observe(fact))
                return adopted.kind === "changed" ? [[id, adopted.evidence] as const] : []
              })
              return changed.length === 0 ? [] : [[key as PartKey, { ...kept, ...Object.fromEntries(changed) }]]
            }),
        )
        adopting.any = changed.size > 0
        return changed
      })
      if (adopting.any) touched()
    },
  }
}

export const withNoteSources = (shown: readonly Shown[], noted: Pick<Notes, "sources">): readonly Shown[] =>
  shown.map(({ garden, sources }) => {
    const all = [...sources, ...noted.sources(garden)]
    return { garden, sources: all.filter((binding, at) => all.findIndex((other) => sourceKey(other) === sourceKey(binding)) === at) }
  })
