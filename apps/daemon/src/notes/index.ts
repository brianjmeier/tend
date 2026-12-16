import { askFactWords, type AskHeld, decodeWith, dict, nullable, observedOf, readingOf, resolvedNoteFacts, sourceKey, text, type Authored, type Described, type Json, type NoteFact, type NoteFacts, type Observed, type Reading, type SourceBinding, type TendyId } from "../../../../packages/protocol/src/index"
import { keptText, NO_FACTS, type DeclaredFacts, type Describer, type Describing } from "../../../../packages/tend/src/describe"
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

const authoredCodec = dict(text, nullable(text))

const authoredIn = (doc: Doc, tendy: TendyId): Authored => {
  const part = doc.part(authoredKey(tendy))
  if (part === null) return {}
  const read = decodeWith(authoredCodec, part)
  return read.kind === "decoded" ? read.value : {}
}

const bindingOf = (fact: NoteFact): SourceBinding | null => (fact.source.kind === "source" ? fact.source.binding : null)

const rewrote = (describing: Describing, fact: NoteFact): boolean => {
  if (describing.kind === "statements") return true
  return describing.kind === "note" && fact.note === describing.name
}

export const notes = ({ describer, writer, described, readings, ask, published }: NotesOptions): Notes => {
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
      return resolvedNoteFacts(declared.facts, declared.cited, authoredIn(writer.doc(), tendy), observer(tendy, declared.facts))
    },
    written: (doc, tendy, after, describing) => {
      const declared = describer.factsIn(keptText(after))
      const facts = declared.kind === "facts" ? declared.facts : []
      const before = authoredIn(doc, tendy)
      const observe = observer(tendy, facts)
      const authored = Object.fromEntries(
        facts.map((fact) => {
          const kept = before[fact.id]
          if (kept !== undefined && !rewrote(describing, fact)) return [fact.id, kept]
          const now = observe(fact)
          return [fact.id, now.kind === "now" ? now.value : null]
        }),
      )
      if (JSON.stringify(authored) === JSON.stringify(before)) return new Map()
      return new Map([[authoredKey(tendy), facts.length === 0 ? null : authored]])
    },
  }
}

export const withNoteSources = (shown: readonly Shown[], noted: Pick<Notes, "sources">): readonly Shown[] =>
  shown.map(({ garden, sources }) => {
    const all = [...sources, ...noted.sources(garden)]
    return { garden, sources: all.filter((binding, at) => all.findIndex((other) => sourceKey(other) === sourceKey(binding)) === at) }
  })
