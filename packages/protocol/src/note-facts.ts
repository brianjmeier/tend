import {
  dict,
  filledSince,
  isRecord,
  list,
  nullable,
  struct,
  text,
  union,
  type Shaped,
  type Json,
} from "./decode";
import { coreSourceOf } from "./garden-starter-boards";
import {
  paramWords,
  sourceKey,
  type SourceBinding,
  type SourceCatalogue,
} from "./garden-template";
import type { TendyId } from "./ids";
import type { SourceRead } from "./readings";

export type NoteFactSource =
  | {
      readonly kind: "source";
      readonly binding: SourceBinding;
      readonly field: string;
    }
  | { readonly kind: "ask"; readonly ask: string };

export type NoteFact = {
  readonly id: string;
  readonly note: string | null;
  readonly label: string;
  readonly source: NoteFactSource;
};

export type NoteCited = {
  readonly id: string;
  readonly note: string | null;
  readonly facts: readonly string[];
  readonly words: string;
};

export type NoteObserved =
  | { readonly kind: "pending" }
  | { readonly kind: "now"; readonly value: string; readonly at: string | null }
  | {
      readonly kind: "kept";
      readonly value: string;
      readonly at: string | null;
      readonly why: string;
      readonly since: string | null;
    }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly since: string | null;
    }
  | { readonly kind: "unavailable"; readonly why: string };

export type NoteFactChanged = {
  readonly fact: string;
  readonly label: string;
  readonly was: string;
  readonly now: string;
};

export type CitedCheck =
  | { readonly kind: "current" }
  | { readonly kind: "stale"; readonly changed: readonly NoteFactChanged[] }
  | { readonly kind: "gone"; readonly gone: readonly string[] }
  | { readonly kind: "unverified"; readonly unread: readonly string[] };

export type Authored = Readonly<Record<string, string | null>>;

export type WrittenAgainst = {
  readonly words: string;
  readonly facts: readonly string[];
  readonly against: Authored;
  readonly bound: Readonly<Record<string, string>>;
};

export type AuthoredWords = Readonly<Record<string, WrittenAgainst>>;

export const authoredWords: Shaped<AuthoredWords> = dict(
  text,
  struct<WrittenAgainst>({
    words: text,
    facts: list(text),
    against: dict(text, nullable(text)),
    bound: dict(text, text),
  }),
);

export const citedKey = (one: {
  readonly id: string;
  readonly note: string | null;
}): string => JSON.stringify([one.note, one.id]);

const boundOf = (fact: NoteFact): string =>
  JSON.stringify(
    fact.source.kind === "ask"
      ? [fact.source.ask]
      : [sourceKey(fact.source.binding), fact.source.field],
  );

export type NoteFactShown = {
  readonly id: string;
  readonly note: string | null;
  readonly label: string;
  readonly observed: NoteObserved;
};

export type NoteCitedShown = {
  readonly id: string;
  readonly note: string | null;
  readonly facts: readonly string[];
  readonly cited: CitedCheck;
};

export type NoteFacts = {
  readonly facts: readonly NoteFactShown[];
  readonly cited: readonly NoteCitedShown[];
};

export type SourceTakes = (source: string) => readonly string[] | null;

export const takesIn = (
  sources: SourceCatalogue,
  name: string,
): readonly string[] | null =>
  coreSourceOf(name) === null && Object.hasOwn(sources, name)
    ? sources[name]!.params
    : null;

export const factParamWords = (
  facts: readonly NoteFact[],
  takes: SourceTakes,
): readonly string[] =>
  facts.flatMap((fact) => {
    if (fact.source.kind !== "source") return [];
    const params = takes(fact.source.binding.name);
    if (params === null)
      return [
        `the Fact "${fact.id}" reads ${fact.source.binding.name}, which no toolkit in use publishes: board.sources lists the sources a Fact can read, with what each takes`,
      ];
    return paramWords(
      fact.source.binding.name,
      params,
      fact.source.binding.params,
    ).map(
      (words) =>
        `the Fact "${fact.id}" reads ${words} Give them as name=value pairs joined by &`,
    );
  });

export const takenBinding = (
  binding: SourceBinding,
  params: readonly string[],
): SourceBinding | null =>
  params.every((param) => (binding.params[param] ?? "") !== "")
    ? {
        name: binding.name,
        params: Object.fromEntries(
          params.map((param) => [param, binding.params[param]!]),
        ),
      }
    : null;

export const NO_NOTE_FACTS: NoteFacts = { facts: [], cited: [] };

const valueAt = (value: Json, field: string): Json | undefined =>
  field
    .split(".")
    .reduce<Json | undefined>(
      (at, key) =>
        at !== undefined && isRecord(at) && Object.hasOwn(at, key)
          ? (at as Readonly<Record<string, Json>>)[key]
          : undefined,
      value,
    );

type Picked =
  | { readonly kind: "value"; readonly value: string }
  | { readonly kind: "unavailable"; readonly why: string };

const picked = (value: Json, field: string): Picked => {
  const found = valueAt(value, field);
  if (found === undefined)
    return { kind: "unavailable", why: `the source carries no ${field}` };
  if (found === null || typeof found === "object")
    return { kind: "unavailable", why: `${field} is not a single value` };
  return { kind: "value", value: String(found) };
};

export const observedOf = (
  read: SourceRead | null,
  field: string,
): NoteObserved => {
  if (read === null) return { kind: "pending" };
  if (read.kind === "failed")
    return { kind: "failed", why: read.why, since: read.since };
  const one = picked(read.value, field);
  if (one.kind === "unavailable") return one;
  return read.kind === "read"
    ? { kind: "now", value: one.value, at: read.at }
    : {
        kind: "kept",
        value: one.value,
        at: read.at,
        why: read.why,
        since: read.since,
      };
};

const valueOf = (observed: NoteObserved): string | null =>
  observed.kind === "now" ? observed.value : null;

const sameWords = (was: WrittenAgainst, one: NoteCited): boolean =>
  was.words === one.words &&
  was.facts.length === one.facts.length &&
  was.facts.every((id, at) => one.facts[at] === id);

export const writtenAgainst = (
  before: AuthoredWords,
  facts: readonly NoteFact[],
  cited: readonly NoteCited[],
  rewrote: string | null,
  observe: (fact: NoteFact) => NoteObserved,
): AuthoredWords =>
  Object.fromEntries(
    cited.map((one): readonly [string, WrittenAgainst] => {
      const key = citedKey(one);
      const was = before[key];
      if (
        was !== undefined &&
        sameWords(was, one) &&
        (rewrote === null || one.note !== rewrote)
      )
        return [key, was];
      const named = one.facts.flatMap(
        (id) => facts.find((each) => each.id === id) ?? [],
      );
      const against = Object.fromEntries(
        one.facts.map((id) => {
          const fact = named.find((each) => each.id === id);
          return [id, fact === undefined ? null : valueOf(observe(fact))];
        }),
      );
      return [
        key,
        {
          words: one.words,
          facts: one.facts,
          against,
          bound: Object.fromEntries(
            named.map((fact) => [fact.id, boundOf(fact)]),
          ),
        },
      ];
    }),
  );

const NOT_WRITTEN: WrittenAgainst = {
  words: "",
  facts: [],
  against: {},
  bound: {},
};

const againstOf = (written: WrittenAgainst, fact: NoteFact): string | null =>
  written.bound[fact.id] === boundOf(fact)
    ? (written.against[fact.id] ?? null)
    : null;

export const citedOf = (
  words: NoteCited,
  facts: readonly NoteFact[],
  written: WrittenAgainst,
  observe: (fact: NoteFact) => NoteObserved,
): CitedCheck => {
  const cited = words.facts.flatMap(
    (id) => facts.find((fact) => fact.id === id) ?? [],
  );
  const gone = words.facts.filter(
    (id) => !facts.some((fact) => fact.id === id),
  );
  const unread = cited.filter(
    (fact) =>
      againstOf(written, fact) === null || valueOf(observe(fact)) === null,
  );
  const changed = cited.flatMap((fact): readonly NoteFactChanged[] => {
    const was = againstOf(written, fact);
    const now = valueOf(observe(fact));
    return was === null || now === null || was === now
      ? []
      : [{ fact: fact.id, label: fact.label, was, now }];
  });
  if (changed.length > 0) return { kind: "stale", changed };
  if (gone.length > 0) return { kind: "gone", gone };
  return unread.length > 0
    ? { kind: "unverified", unread: unread.map((fact) => fact.label) }
    : { kind: "current" };
};

const observed = union<NoteObserved>({
  pending: {},
  now: { value: text, at: nullable(text) },
  kept: { value: text, at: nullable(text), why: text, since: nullable(text) },
  failed: { why: text, since: nullable(text) },
  unavailable: { why: text },
});

const changed = struct<NoteFactChanged>({
  fact: text,
  label: text,
  was: text,
  now: text,
});

const cited = union<CitedCheck>({
  current: {},
  stale: { changed: list(changed) },
  gone: { gone: list(text) },
  unverified: { unread: list(text) },
});

const shownFact = struct<NoteFactShown>({
  id: text,
  note: nullable(text),
  label: text,
  observed,
});

const shownCited = struct<NoteCitedShown>({
  id: text,
  note: nullable(text),
  facts: list(text),
  cited,
});

export const noteFacts: Shaped<NoteFacts> = filledSince(
  { facts: [], cited: [] },
  struct<NoteFacts>({ facts: list(shownFact), cited: list(shownCited) }),
);

const whereOf = (one: {
  readonly id: string;
  readonly note: string | null;
}): string => (one.note === null ? one.id : `${one.note}/${one.id}`);

export const failingWords = (since: string | null, why: string): string =>
  `reads failing${since === null ? "" : ` since ${since}`}: ${why}`;

export const observedWords = (one: NoteObserved): string => {
  if (one.kind === "pending") return "not read yet";
  if (one.kind === "unavailable") return `unavailable: ${one.why}`;
  if (one.kind === "failed")
    return `no value: ${failingWords(one.since, one.why)}`;
  if (one.kind === "now")
    return one.at === null
      ? `${one.value}, kept current by Tend`
      : `${one.value}, read ${one.at}`;
  const last =
    one.at === null ? one.value : `${one.value}, last read ${one.at}`;
  return `${last}; ${failingWords(one.since, one.why)}`;
};

export const changedWords = (one: NoteFactChanged): string =>
  `${one.label} was ${one.was} when written, now ${one.now}`;

export const citedWords = (one: CitedCheck): string | null => {
  if (one.kind === "current") return null;
  if (one.kind === "stale")
    return `may be stale: ${one.changed.map(changedWords).join("; ")}`;
  if (one.kind === "gone")
    return `cites ${one.gone.join(", ")}, which no Fact on your board has now: write its note again citing Facts still there, or erase it`;
  return `not checked against ${one.unread.join(", ")}, which had no value when written, has none now or now reads another source: write its note again once it has one to check your words against it`;
};

export const factWords = (facts: NoteFacts): readonly string[] => [
  ...facts.facts.map(
    (one) => `${whereOf(one)}, ${one.label}: ${observedWords(one.observed)}`,
  ),
  ...facts.cited.flatMap((one) => {
    const words = citedWords(one.cited);
    return words === null ? [] : [`${whereOf(one)} ${words}`];
  }),
];

export const noteFactsOf = (facts: NoteFacts, note: string): NoteFacts => ({
  facts: facts.facts.filter((one) => one.note === note),
  cited: facts.cited.filter((one) => one.note === note),
});

export const ASK_FACT = "garden.ask";

export type AskStanding =
  | "open"
  | "answered"
  | "handed"
  | "withdrawn"
  | "closed"
  | "ended"
  | "dismissed"
  | "settled"
  | "cleared";

const ASK_WORDS: Readonly<Record<AskStanding, string>> = {
  open: "unanswered",
  answered: "answered",
  handed: "answered",
  withdrawn: "withdrawn",
  closed: "closed",
  ended: "ended with its Tendy",
  dismissed: "dismissed",
  settled: "settled",
  cleared: "cleared",
};

export type AskHeld = { readonly from: TendyId; readonly state: AskStanding };

export const askFactWords = (standing: AskStanding): string =>
  ASK_WORDS[standing];

export const askObserved = (
  held: AskHeld | null,
  ask: string,
  garden: TendyId,
): NoteObserved => {
  if (held === null)
    return { kind: "unavailable", why: `no ask ${ask} is kept here` };
  return held.from === garden
    ? { kind: "now", value: askFactWords(held.state), at: null }
    : { kind: "unavailable", why: `${ask} is not an ask of this garden` };
};

export const resolvedNoteFacts = (
  facts: readonly NoteFact[],
  cited: readonly NoteCited[],
  authored: AuthoredWords,
  observe: (fact: NoteFact) => NoteObserved,
): NoteFacts => ({
  facts: facts.map((fact) => ({
    id: fact.id,
    note: fact.note,
    label: fact.label,
    observed: observe(fact),
  })),
  cited: cited.map((one) => ({
    id: one.id,
    note: one.note,
    facts: one.facts,
    cited: citedOf(one, facts, authored[citedKey(one)] ?? NOT_WRITTEN, observe),
  })),
});
