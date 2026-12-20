import {
  ASK_FACT,
  citedKey,
  type NoteCited,
  type NoteFact,
} from "../../protocol/src/index";
import type { DeclaredFacts } from "../../tend/src/describe";
import { noteOfStatement, notesIn } from "../../tend/src/describe";
import { KIT_LANGUAGE } from "./kit";
import { placedIn } from "./language";

type Found = {
  readonly facts: readonly NoteFact[];
  readonly cited: readonly NoteCited[];
  readonly reasons: readonly string[];
};

const NOTHING: Found = { facts: [], cited: [], reasons: [] };

const joined = (one: Found, other: Found): Found => ({
  facts: [...one.facts, ...other.facts],
  cited: [...one.cited, ...other.cited],
  reasons: [...one.reasons, ...other.reasons],
});

export const noteOf = (
  part: string,
  statement: string | null,
  note: string | null,
): string | null =>
  part === "Card" ? (noteOfStatement(statement) ?? note) : note;

export const askOfFact = (source: string, params: string): string | null =>
  source === ASK_FACT ? (new URLSearchParams(params).get("ask") ?? "") : null;

const factOf = (
  props: Readonly<Record<string, unknown>>,
  note: string | null,
): Found => {
  const [id, label, source, params, field] = [
    props.id,
    props.label,
    props.source,
    props.params,
    props.field,
  ].map(String) as [string, string, string, string, string];
  const pairs = [...new URLSearchParams(params)];
  const names = pairs.map(([name]) => name);
  const twice = names.find((name, at) => names.indexOf(name) !== at);
  if (twice !== undefined)
    return {
      ...NOTHING,
      reasons: [
        `the Fact "${id}" gives ${twice} twice: give each parameter once, as name=value pairs joined by &`,
      ],
    };
  const given = Object.fromEntries(pairs);
  const ask = askOfFact(source, params);
  const from =
    ask !== null
      ? ({ kind: "ask", ask } as const)
      : ({
          kind: "source",
          binding: { name: source, params: given },
          field,
        } as const);
  return { ...NOTHING, facts: [{ id, note, label, source: from }] };
};

const foundIn = (value: unknown, note: string | null): Found => {
  if (Array.isArray(value))
    return value.map((one) => foundIn(one, note)).reduce(joined, NOTHING);
  const placed = placedIn(value);
  if (placed === null) return NOTHING;
  const within = noteOf(placed.part, placed.statement, note);
  const here =
    placed.part === "Fact"
      ? factOf(placed.props, within)
      : placed.part === "Cited"
        ? {
            ...NOTHING,
            cited: [
              {
                id: String(placed.props.id),
                note: within,
                facts: (placed.props.facts as readonly unknown[]).map(String),
                words: String(placed.props.text),
              },
            ],
          }
        : NOTHING;
  return Object.values(placed.props)
    .map((one) => foundIn(one, within))
    .reduce(joined, here);
};

const twiceWords = (facts: readonly NoteFact[]): readonly string[] => {
  const ids = facts.map((one) => one.id);
  return [...new Set(ids.filter((id, at) => ids.indexOf(id) !== at))].map(
    (id) =>
      `two Facts have the id "${id}": give each Fact on your board its own id`,
  );
};

const citedTwiceWords = (cited: readonly NoteCited[]): readonly string[] => {
  const keys = cited.map(citedKey);
  return [
    ...new Set(
      cited
        .filter((one, at) => keys.indexOf(citedKey(one)) !== at)
        .map(
          (one) =>
            `two Cited passages ${one.note === null ? "outside your notes" : `in the note ${one.note}`} have the id "${one.id}": give each Cited in a note its own id`,
        ),
    ),
  ];
};

const strayWords = (found: Found): readonly string[] =>
  found.cited.flatMap((one) =>
    one.facts
      .filter((id) => !found.facts.some((fact) => fact.id === id))
      .map(
        (id) =>
          `Cited "${one.id}" names the Fact "${id}", and no Fact on your board has that id`,
      ),
  );

export const factsIn = (text: string): DeclaredFacts => {
  const found = foundIn(KIT_LANGUAGE.parse(text).root, null);
  return {
    facts: found.facts,
    cited: found.cited,
    refusals: [
      ...found.reasons,
      ...twiceWords(found.facts),
      ...citedTwiceWords(found.cited),
      ...strayWords(found),
    ],
  };
};

type Named = { readonly name: string; readonly note: string };

const namedIn = (value: unknown, note: string | null): readonly Named[] => {
  if (Array.isArray(value)) return value.flatMap((one) => namedIn(one, note));
  const placed = placedIn(value);
  if (placed === null) return [];
  const within = noteOf(placed.part, placed.statement, note);
  const own =
    within === null
      ? []
      : [placed.props.name, placed.props.title].flatMap((name) =>
          typeof name === "string" ? [{ name, note: within }] : [],
        );
  return [
    ...own,
    ...Object.values(placed.props).flatMap((one) => namedIn(one, within)),
  ];
};

export const noteHolding = (text: string, about: string): string | null => {
  if (notesIn(text).includes(about)) return about;
  return (
    namedIn(KIT_LANGUAGE.parse(text).root, null).find(
      (one) => about === one.name || about.endsWith(` in ${one.name}`),
    )?.note ?? null
  );
};
