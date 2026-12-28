import {
  askObserved,
  authoredWords,
  NO_NOTE_FACTS,
  noteFactsOf,
  takenBinding,
  type SourceTakes,
  decodeWith,
  eachSourceOnce,
  observedOf,
  readingOf,
  resolvedNoteFacts,
  writtenAgainst,
  type AskHeld,
  type AuthoredWords,
  type Described,
  type Json,
  type NoteFact,
  type NoteFacts,
  type NoteObserved,
  type Reading,
  type SourceBinding,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  keptText,
  type DeclaredFacts,
  type Describer,
  type Describing,
} from "../../../../packages/tend/src/describe";
import type { Shown } from "../boards/index";
import { partKey } from "../runtime/stores";
import {
  directKeysUnderIfIndexed,
  type Doc,
  type PartKey,
  type Writer,
} from "../state/index";

export type NotesOptions = {
  readonly describer: Describer;
  readonly writer: Writer;
  readonly described: (tendy: TendyId) => Described;
  readonly readings: (
    garden: TendyId,
    sources: readonly SourceBinding[],
  ) => readonly Reading[];
  readonly ask: (ask: string) => AskHeld | null;
  readonly takes: SourceTakes;
};

export type Notes = {
  sources(tendy: TendyId): readonly SourceBinding[];
  withSources(shown: readonly Shown[]): readonly Shown[];
  facts(tendy: TendyId): NoteFacts;
  about(tendy: TendyId, name: string): NoteFacts;
  written(
    doc: Doc,
    tendy: TendyId,
    after: Described,
    describing: Describing,
  ): ReadonlyMap<PartKey, Json | null>;
};

const NOTE_FACTS_PREFIX = "note-facts/";
const authoredKeys = new Map<TendyId, PartKey>();

const authoredKey = (tendy: TendyId): PartKey => {
  let key = authoredKeys.get(tendy);
  if (key === undefined) {
    key = partKey(["note-facts", tendy]);
    if (authoredKeys.size > 4096) authoredKeys.clear();
    authoredKeys.set(tendy, key);
  }
  return key;
};

const authoredIn = (doc: Doc, tendy: TendyId): AuthoredWords => {
  const existing = directKeysUnderIfIndexed(doc, NOTE_FACTS_PREFIX);
  if (existing !== null && existing.length === 0) return {};
  const part = doc.part(authoredKey(tendy));
  if (part === null) return {};
  const read = decodeWith(authoredWords, part);
  return read.kind === "decoded" ? read.value : {};
};

export const notes = ({
  describer,
  writer,
  described,
  readings,
  ask,
  takes,
}: NotesOptions): Notes => {
  // Parsing depends only on the text. Many gardens share the same template.
  // Resolve toolkit bindings, readings and asks anew on every observation.
  let parsed = new Map<string, DeclaredFacts>();
  const declaredIn = (text: string): DeclaredFacts => {
    const previous = parsed.get(text);
    if (previous !== undefined) return previous;
    const declared = describer.factsIn(text);
    parsed.set(text, declared);
    return declared;
  };

  const bindingOf = (fact: NoteFact): SourceBinding | null => {
    if (fact.source.kind !== "source") return null;
    const params = takes(fact.source.binding.name);
    return params === null ? null : takenBinding(fact.source.binding, params);
  };

  const sourcesIn = (facts: readonly NoteFact[]): readonly SourceBinding[] =>
    eachSourceOnce(facts.flatMap((fact) => bindingOf(fact) ?? []));

  const observer = (
    tendy: TendyId,
    facts: readonly NoteFact[],
  ): ((fact: NoteFact) => NoteObserved) => {
    const read = readings(tendy, sourcesIn(facts));
    return (fact) => {
      if (fact.source.kind === "ask")
        return askObserved(ask(fact.source.ask), fact.source.ask, tendy);
      if (takes(fact.source.binding.name) === null)
        return {
          kind: "unavailable",
          why: `no toolkit in use publishes ${fact.source.binding.name}`,
        };
      const binding = bindingOf(fact);
      if (binding === null)
        return {
          kind: "unavailable",
          why: `${fact.source.binding.name} is not given all it needs`,
        };
      return observedOf(readingOf(read, binding), fact.source.field);
    };
  };

  const facts = (tendy: TendyId): NoteFacts => {
    const declared = declaredIn(keptText(described(tendy)));
    if (declared.facts.length === 0 && declared.cited.length === 0)
      return NO_NOTE_FACTS;
    return resolvedNoteFacts(
      declared.facts,
      declared.cited,
      authoredIn(writer.doc(), tendy),
      observer(tendy, declared.facts),
    );
  };

  return {
    sources: (tendy) => sourcesIn(declaredIn(keptText(described(tendy))).facts),
    withSources: (shown) => {
      // Retain exactly the distinct texts in this roster. An eviction limit
      // smaller than the roster would reparse every board on every pass.
      const active = new Map<string, DeclaredFacts>();
      const result = shown.map(({ garden, sources }) => {
        const text = keptText(described(garden));
        const declared = declaredIn(text);
        active.set(text, declared);
        return {
          garden,
          sources: eachSourceOnce([...sources, ...sourcesIn(declared.facts)]),
        };
      });
      parsed = active;
      return result;
    },
    facts,
    about: (tendy, name) => {
      const note = describer.noteHolding(keptText(described(tendy)), name);
      return note === null ? NO_NOTE_FACTS : noteFactsOf(facts(tendy), note);
    },
    written: (doc, tendy, after, describing) => {
      const declared = declaredIn(keptText(after));
      const before = authoredIn(doc, tendy);
      const kept = writtenAgainst(
        before,
        declared.facts,
        declared.cited,
        describing.kind === "note" ? describing.name : null,
        observer(tendy, declared.facts),
      );
      if (JSON.stringify(kept) === JSON.stringify(before)) return new Map();
      return new Map([
        [authoredKey(tendy), Object.keys(kept).length === 0 ? null : kept],
      ]);
    },
  };
};

export const withNoteSources = (
  shown: readonly Shown[],
  noted: Pick<Notes, "withSources">,
): readonly Shown[] => noted.withSources(shown);
