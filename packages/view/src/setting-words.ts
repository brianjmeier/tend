import {
  appliesTo,
  isRecord,
  plainOf,
  sameJson,
  unseenEscaped,
  valueAt,
  type Control,
  type FieldControl,
  type ItemField,
  type Json,
  type ListControl,
  type ListedCritical,
  type Plain,
} from "../../protocol/src/index";
import { lengthOf, lengthPartsOf } from "./setting-kinds";

export const settingsCounted = (count: number): string =>
  `${count} setting${count === 1 ? "" : "s"}`;

type DeclaredCritical = {
  readonly why: string;
  readonly runs: ListedCritical["runs"] | "reviewed";
};

const RUNS_LATER =
  "Tend runs it later, and Safety does not review it when it runs";
const RUNS_REVIEWED =
  "Tend runs it later, and Safety reviews it before it first runs";

export const criticalWords = ({ why, runs }: DeclaredCritical): string => {
  if (runs === "never") return why;
  return `${why}. ${runs === "reviewed" ? RUNS_REVIEWED : RUNS_LATER}`;
};

// A phone paired before Safety reviewed any of these reads only later and never, so a reviewed one crosses as never with the sentence in its why.
export const criticalListed = (
  critical: DeclaredCritical | null,
): ListedCritical | null => {
  if (critical === null) return null;
  return critical.runs === "reviewed"
    ? { why: criticalWords(critical), runs: "never" }
    : { why: critical.why, runs: critical.runs };
};

export type Names = {
  readonly role: (id: string) => string | null;
  readonly toolkit: (id: string) => string | null;
  readonly component: (id: string) => string | null;
};

const ON_OFF = (value: Json): string => (value === true ? "On" : "Off");

const lengthWords = (value: Json): string => {
  const { hours, minutes } = lengthPartsOf(value);
  if (hours === 0) return `${minutes} min`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${minutes}`;
};

const SHOWN_CHARS = 120;

const coded = (text: string): string =>
  unseenEscaped(text).replaceAll("`", "\\u0060");

const quoted = (text: string): string => `\`${coded(text)}\``;

const inAll = (count: number): string => ` (${count} characters in all)`;

const asWritten = (text: string): string => {
  const chars = Array.from(text);
  if (chars.length <= SHOWN_CHARS) return quoted(text);
  return `\`${coded(chars.slice(0, SHOWN_CHARS).join(""))}…\`${inAll(chars.length)}`;
};

// A value inside a sentence of Tend's own, on one line and cut where it is long, so it never reads as more of the sentence.
export const inlineWords = (text: string): string => {
  const chars = Array.from(text);
  return chars.length <= SHOWN_CHARS
    ? unseenEscaped(text)
    : `${unseenEscaped(chars.slice(0, SHOWN_CHARS).join(""))}…${inAll(chars.length)}`;
};

type Written = (text: string) => string;

const controlWords = (
  control: Plain | FieldControl,
  value: Json,
  names: Names,
  written: Written,
): string | null => {
  if (control.kind === "toggle") return ON_OFF(value);
  if (control.kind === "select")
    return control.options.find((one) => one.value === value)?.words ?? null;
  if (control.kind === "role" && value === null) return control.none;
  if (control.kind === "role") return names.role(String(value));
  if (control.kind === "toolkit") return names.toolkit(String(value));
  if (control.kind === "component") return names.component(String(value));
  if (control.kind === "duration")
    return typeof value === "number" ? lengthWords(value) : null;
  if (control.kind === "count")
    return typeof value === "number" ? String(value) : null;
  if (control.kind === "json" || control.kind === "mcpTools")
    return quoted(JSON.stringify(value));
  if (value === "" || value === null) return "none";
  return typeof value === "string" ? written(value) : null;
};

const allWorded = (
  words: readonly (string | null)[],
): readonly string[] | null =>
  words.every((one): one is string => one !== null) ? words : null;

const itemsWords = (
  control: ListControl,
  items: readonly Json[],
  names: Names,
  written: Written,
): string | null => {
  const titled = control.fields.find(
    (field) => field.path[0] === control.titledBy,
  );
  const restOf = (item: Json): string | null =>
    allWorded(
      control.fields
        .filter((field) => field !== titled && appliesTo(field, item))
        .map((field) =>
          controlWords(
            field.control,
            valueAt(item, field.path) ?? null,
            names,
            written,
          ),
        ),
    )?.join(", ") ?? null;
  const rests = allWorded(items.map(restOf));
  if (rests === null) return null;
  if (titled === undefined) return rests.join("; ");
  const titles = allWorded(
    items.map((item) =>
      controlWords(
        titled.control,
        valueAt(item, titled.path) ?? null,
        names,
        written,
      ),
    ),
  );
  if (titles === null) return null;
  const grouped = new Map<string, string[]>();
  titles.forEach((title, at) =>
    grouped.set(title, [...(grouped.get(title) ?? []), rests[at]!]),
  );
  return [...grouped]
    .map(([title, each]) => `${title}: ${each.join(", ")}`)
    .join("; ");
};

const listed = (value: Json): readonly Json[] =>
  Array.isArray(value) ? value : [];

const carriedNames = (declared: Control, names: Names): Names =>
  declared.kind === "carried"
    ? {
        ...names,
        role: (id) => (id === "*" ? "Every role" : names.role(id)),
      }
    : names;

const wordsOf = (
  declared: Control,
  value: Json,
  names: Names,
  written: Written,
): string | null => {
  if (declared.kind === "fallbacks") return null;
  const control = plainOf(declared);
  if (control.kind !== "list")
    return controlWords(control, value, names, written);
  const items = listed(value);
  if (items.length === 0) return "none";
  return fieldsSayAll(control, items)
    ? itemsWords(control, items, carriedNames(declared, names), written)
    : null;
};

export const valueWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => wordsOf(declared, value, names, asWritten);

// A value as valueWords says it, still in its quotes and on one line, with nothing of it cut.
export const uncutWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => wordsOf(declared, value, names, quoted);

type Path = readonly string[];

const endsOf = (value: Json, path: Path): readonly Path[] =>
  isRecord(value) && Object.keys(value).length > 0
    ? Object.entries(value).flatMap(([key, held]) =>
        endsOf(held as Json, [...path, key]),
      )
    : [path];

const leadsTo = (path: Path, end: Path): boolean =>
  path.length <= end.length && path.every((key, at) => key === end[at]);

const saysAllOf = (control: ListControl, item: Json): boolean => {
  const fields = control.fields.filter((field) => appliesTo(field, item));
  return endsOf(item, []).every((end) =>
    fields.some((field) => leadsTo(field.path, end)),
  );
};

// Whether the fields of a list say every part of each of its items.
export const fieldsSayAll = (control: ListControl, value: Json): boolean =>
  Array.isArray(value) && value.every((item) => saysAllOf(control, item));

const onItsLines: Written = (text) =>
  text.split("\n").map(unseenEscaped).join("\n");

// The whole of a value in words, with nothing of it cut or left out. Null where words would not say all of it, so only the value itself does.
export const wholeWords = (
  declared: Control,
  value: Json,
  names: Names,
): string | null => {
  if (declared.kind === "json" || declared.kind === "secret") return null;
  const control = plainOf(declared);
  if (control.kind === "list")
    return fieldsSayAll(control, value)
      ? wordsOf(declared, value, names, quoted)
      : null;
  if (control.kind === "duration" && lengthOf(lengthPartsOf(value)) !== value)
    return null;
  return wordsOf(declared, value, names, onItsLines);
};

type Say = (value: Json) => string;

const codeOf = (value: Json): string => quoted(JSON.stringify(value));

const fromTo = (was: string, next: string): string => `${was} → ${next}`;

const moved = (
  was: Json | undefined,
  next: Json | undefined,
  say: Say,
): string => {
  const sayHeld = (value: Json | undefined): string => say(value ?? null);
  const coded = (value: Json | undefined): string =>
    value === undefined ? "none" : codeOf(value);
  return sayHeld(was) === sayHeld(next)
    ? fromTo(coded(was), coded(next))
    : fromTo(sayHeld(was), sayHeld(next));
};

// The items left over between the same two neighbours, as many before as after, are the same items with another title.
const pairedByPlace = (
  pairs: readonly (number | null)[],
  count: number,
): readonly (number | null)[] =>
  pairs.map((pair, at) => {
    if (pair !== null) return pair;
    const start = pairs
      .slice(0, at)
      .reduce<number>((last, one, nth) => (one === null ? last : nth), -1);
    const next = pairs.findIndex((one, nth) => nth > at && one !== null);
    const end = next === -1 ? pairs.length : next;
    const was = start === -1 ? -1 : pairs[start]!;
    const until = next === -1 ? count : pairs[next]!;
    const place = was + at - start;
    return until - was === end - start && !pairs.includes(place) ? place : null;
  });

// Where each item after a change stood before it, null for a new one: the same item, or else the one left under its title, or else the one left in its place. Two left under one title cannot be told apart, so neither is taken by its title.
const pairedWith = (
  before: readonly Json[],
  after: readonly Json[],
  titled: ItemField,
): readonly (number | null)[] => {
  const left = new Set(before.keys());
  const same = after.map((item) => {
    const at = [...left].find((one) => sameJson(before[one]!, item)) ?? null;
    if (at !== null) left.delete(at);
    return at;
  });
  const titleOf = (item: Json): string =>
    JSON.stringify(valueAt(item, titled.path) ?? null);
  const pairs = after.map((item, at) => {
    if (same[at] !== null) return same[at]!;
    const olds = [...left].filter(
      (one) => titleOf(before[one]!) === titleOf(item),
    );
    const news = after.filter(
      (one, nth) => same[nth] === null && titleOf(one) === titleOf(item),
    );
    return olds.length === 1 && news.length === 1 ? olds[0]! : null;
  });
  return pairedByPlace(pairs, before.length);
};

const itemChanges = (
  control: ListControl,
  titled: ItemField,
  before: readonly Json[],
  after: readonly Json[],
  names: Names,
): readonly string[] => {
  const sayAs =
    (field: ItemField): Say =>
    (value) =>
      controlWords(field.control, value, names, quoted) ?? codeOf(value);
  const held = (item: Json, field: ItemField): Json =>
    valueAt(item, field.path) ?? null;
  const titleOf = (item: Json): string => sayAs(titled)(held(item, titled));
  const rest = control.fields.filter((field) => field !== titled);
  const partsOf = (item: Json): string =>
    rest
      .filter((field) => appliesTo(field, item))
      .map((field) => `${field.label}: ${sayAs(field)(held(item, field))}`)
      .join(" · ");
  const whole = (did: string, item: Json): string =>
    [`${did} ${titleOf(item)}`, partsOf(item)]
      .filter((part) => part !== "")
      .join(" · ");
  const titles = [before, after].map((items) => items.map(titleOf));
  const isShared = (title: string): boolean =>
    titles.some((all) => all.filter((one) => one === title).length > 1);
  // What stays the same is said where it tells the item from another: a choice, such as which calls a rule is for, and every field where two share a title.
  const changed = (was: Json, next: Json): string => {
    const [old, title] = [titleOf(was), titleOf(next)];
    const oneOfSeveral = isShared(old) || isShared(title);
    const fields = rest
      .filter((field) => appliesTo(field, was) || appliesTo(field, next))
      .map((field) => ({
        field,
        old: valueAt(was, field.path),
        now: valueAt(next, field.path),
      }));
    const isSame = ({ old, now }: (typeof fields)[number]): boolean =>
      old === undefined || now === undefined ? old === now : sameJson(old, now);
    return [
      `Changed ${old === title ? title : fromTo(old, title)}`,
      ...fields
        .filter(isSame)
        .filter(({ field }) => field.control.kind === "select" || oneOfSeveral)
        .map(
          ({ field, now }) => `${field.label}: ${sayAs(field)(now ?? null)}`,
        ),
      ...fields
        .filter((one) => !isSame(one))
        .map(
          ({ field, old, now }) =>
            `${field.label}: ${moved(old, now, sayAs(field))}`,
        ),
    ].join(" · ");
  };

  const from = pairedWith(before, after, titled);
  const kept = after.filter((item, at) => {
    const was = from[at]!;
    return was !== null && sameJson(before[was]!, item);
  }).length;
  const lines = [
    ...after.flatMap((item, at) => {
      const was = from[at]!;
      if (was === null) return [whole("Added", item)];
      return sameJson(before[was]!, item) ? [] : [changed(before[was]!, item)];
    }),
    ...before
      .filter((_, at) => !from.includes(at))
      .map((item) => whole("Removed", item)),
  ];
  const isMoved = from.some(
    (at, nth) =>
      nth > 0 && (at ?? before.length) < (from[nth - 1] ?? before.length),
  );
  if (isMoved)
    return [
      ...lines,
      `New order: ${after
        .map((item) => {
          const title = titleOf(item);
          return isShared(title) ? `${title} (${partsOf(item)})` : title;
        })
        .join(", ")}`,
    ];
  if (lines.length > 0 && kept > 0)
    lines.push(
      kept === 1 ? "1 other stays as it is" : `${kept} others stay as they are`,
    );
  return lines;
};

// A key with a dot of its own would read as a path, so its path is said as the list it is.
const pathWords = (path: Path): string =>
  quoted(
    path.some((key) => key.includes("."))
      ? JSON.stringify(path)
      : path.join("."),
  );

const partChanges = (before: Json, after: Json): readonly string[] => {
  const ends = [...endsOf(before, []), ...endsOf(after, [])];
  const paths = new Map(ends.map((path) => [JSON.stringify(path), path]));
  // What holds parts is said by each of them, on lines of their own.
  const say = (value: Json | undefined): string =>
    value === undefined || (isRecord(value) && Object.keys(value).length > 0)
      ? "none"
      : codeOf(value);
  return [...paths.values()].flatMap((path) => {
    const [was, next] = [valueAt(before, path), valueAt(after, path)];
    const bothHold = isRecord(was) && isRecord(next);
    return bothHold || say(was) === say(next)
      ? []
      : [`${pathWords(path)}: ${fromTo(say(was), say(next))}`];
  });
};

// What a change does to a list, item by item, or to JSON, part by part: every part that changes, whole, and nothing that stays. Null where that would leave some of the change out, so only the whole value says it.
export const changeLines = (
  declared: Control,
  before: Json,
  after: Json,
  names: Names,
): readonly string[] | null => {
  if (declared.kind === "fallbacks") return null;
  const control = plainOf(declared);
  if (control.kind === "json")
    return isRecord(before) && isRecord(after)
      ? partChanges(before, after)
      : null;
  if (control.kind !== "list") return null;
  const titled = control.fields.find(
    (field) => field.path.join(".") === control.titledBy,
  );
  const [was, next] = [before ?? [], after ?? []];
  if (
    titled === undefined ||
    !fieldsSayAll(control, was) ||
    !fieldsSayAll(control, next)
  )
    return null;
  return itemChanges(
    control,
    titled,
    listed(was),
    listed(next),
    carriedNames(declared, names),
  );
};
