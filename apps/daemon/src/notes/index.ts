import { askObserved, authoredWords, decodeWith, eachSourceOnce, observedOf, readingOf, resolvedNoteFacts, writtenAgainst, type AskHeld, type AuthoredWords, type Described, type Json, type NoteFact, type NoteFacts, type Observed, type Reading, type SourceBinding, type TendyId } from "../../../../packages/protocol/src/index"
import { keptText, NO_FACTS, type FactsDeclared, type Describer, type Describing } from "../../../../packages/tend/src/describe"
import type { Shown } from "../boards/index"
import { partKey } from "../runtime/stores"
import type { Doc, PartKey, Writer } from "../state/index"

export type NotesOptions = {
  readonly describer: Describer
  readonly writer: Writer
  readonly described: (tendy: TendyId) => Described
  readonly readings: (garden: TendyId, sources: readonly SourceBinding[]) => readonly Reading[]
  readonly ask: (ask: string) => AskHeld | null
  readonly published: (source: string) => boolean
}

export type Notes = {
  sources(tendy: TendyId): readonly SourceBinding[]
  facts(tendy: TendyId): NoteFacts
  written(doc: Doc, tendy: TendyId, after: Described, describing: Describing): ReadonlyMap<PartKey, Json | null>
}

const authoredKey = (tendy: TendyId): PartKey => partKey(["note-facts", tendy])

const authoredIn = (doc: Doc, tendy: TendyId): AuthoredWords => {
  const part = doc.part(authoredKey(tendy))
  if (part === null) return {}
  const read = decodeWith(authoredWords, part)
  return read.kind === "decoded" ? read.value : {}
}

const bindingOf = (fact: NoteFact): SourceBinding | null => (fact.source.kind === "source" ? fact.source.binding : null)

export const notes = ({ describer, writer, described, readings, ask, published }: NotesOptions): Notes => {
  const declaredOf = (text: string): FactsDeclared => {
    const declared = describer.factsIn(text)
    return declared.kind === "facts" ? declared : NO_FACTS
  }

  const sourcesIn = (facts: readonly NoteFact[]): readonly SourceBinding[] => eachSourceOnce(facts.flatMap((fact) => bindingOf(fact) ?? [])).filter((binding) => published(binding.name))

  const observer = (tendy: TendyId, facts: readonly NoteFact[]): ((fact: NoteFact) => Observed) => {
    const read = readings(tendy, sourcesIn(facts))
    return (fact) => {
      if (fact.source.kind === "ask") return askObserved(ask(fact.source.ask), fact.source.ask, tendy)
      if (!published(fact.source.binding.name)) return { kind: "unavailable", why: `no toolkit in use publishes ${fact.source.binding.name}` }
      return observedOf(readingOf(read, fact.source.binding), fact.source.field)
    }
  }

  return {
    sources: (tendy) => sourcesIn(declaredOf(keptText(described(tendy))).facts),
    facts: (tendy) => {
      const declared = declaredOf(keptText(described(tendy)))
      return resolvedNoteFacts(declared.facts, declared.cited, authoredIn(writer.doc(), tendy), observer(tendy, declared.facts))
    },
    written: (doc, tendy, after, describing) => {
      const declared = declaredOf(keptText(after))
      const before = authoredIn(doc, tendy)
      const kept = writtenAgainst(before, declared.facts, declared.cited, describing.kind === "note" ? describing.name : null, observer(tendy, declared.facts))
      if (JSON.stringify(kept) === JSON.stringify(before)) return new Map()
      return new Map([[authoredKey(tendy), Object.keys(kept).length === 0 ? null : kept]])
    },
  }
}

export const withNoteSources = (shown: readonly Shown[], noted: Pick<Notes, "sources">): readonly Shown[] =>
  shown.map(({ garden, sources }) => ({ garden, sources: eachSourceOnce([...sources, ...noted.sources(garden)]) }))
