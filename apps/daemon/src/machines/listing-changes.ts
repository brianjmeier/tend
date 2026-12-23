import {
  decodeWith,
  isRecord,
  json,
  lazy,
  list,
  nullable,
  struct,
  text,
  union,
  type Decoded,
  type Json,
  type Shaped,
} from "../../../../packages/protocol/src/index";
import type { MachineId } from "../../../../packages/world/src/index";

type JsonRecord = { readonly [key: string]: Json };

type Entry = { readonly key: string; readonly to: Change };

type Change =
  | { readonly kind: "set"; readonly value: Json }
  | {
      readonly kind: "fields";
      readonly gone: readonly string[];
      readonly changed: readonly Entry[];
    }
  | {
      readonly kind: "rows";
      readonly order: readonly string[] | null;
      readonly changed: readonly Entry[];
    };

type Sent =
  | { readonly kind: "whole"; readonly at: string; readonly listing: Json }
  | {
      readonly kind: "changed";
      readonly from: string;
      readonly at: string;
      readonly change: Change;
    };

const entries = list(
  struct<Entry>({ key: text, to: lazy("change", () => change) }),
);

const change: Shaped<Change> = union<Change>({
  set: { value: json },
  fields: { gone: list(text), changed: entries },
  rows: { order: nullable(list(text)), changed: entries },
});

const sent: Shaped<Sent> = union<Sent>({
  whole: { at: text, listing: json },
  changed: { from: text, at: text, change },
});

const KEYS = ["id", "garden", "tendy", "by", "region", "page"] as const;

// Both ends name a row alike, so a daemon that names rows otherwise cannot read these changes.
const keyOf = (row: Json): string | null => {
  if (!isRecord(row)) return null;
  const { ask } = row;
  if (isRecord(ask) && typeof ask.id === "string") return ask.id;
  const named = KEYS.map((key) => row[key]).filter(
    (value) => typeof value === "string",
  );
  return named.length === 0 ? null : named.join("/");
};

export const rowsOf = (value: Json): ReadonlyMap<string, Json> | null => {
  if (!Array.isArray(value)) return null;
  const rows = new Map<string, Json>();
  for (const row of value as readonly Json[]) {
    const key = keyOf(row);
    if (key === null || rows.has(key)) return null;
    rows.set(key, row);
  }
  return rows;
};

export const sameOrder = (
  was: ReadonlyMap<string, unknown>,
  now: ReadonlyMap<string, unknown>,
): boolean => {
  if (was.size !== now.size) return false;
  const before = was.keys();
  for (const key of now.keys()) if (before.next().value !== key) return false;
  return true;
};

type Between<T> = (was: T | undefined, now: T) => Change | null;

const changedIn = <T>(
  was: ReadonlyMap<string, T>,
  now: ReadonlyMap<string, T>,
  between: Between<T>,
): readonly Entry[] =>
  [...now].flatMap(([key, value]) => {
    const to = between(was.get(key), value);
    return to === null ? [] : [{ key, to }];
  });

const rowsBetween = <T>(
  was: ReadonlyMap<string, T>,
  now: ReadonlyMap<string, T>,
  between: Between<T>,
): Change | null => {
  const order = sameOrder(was, now) ? null : [...now.keys()];
  const changed = changedIn(was, now, between);
  return order === null && changed.length === 0
    ? null
    : { kind: "rows", order, changed };
};

const fieldsOf = (record: JsonRecord): ReadonlyMap<string, Json> =>
  new Map(Object.entries(record));

const changeBetween: Between<Json> = (was, now) => {
  if (was === undefined) return { kind: "set", value: now };
  const rowsWere = rowsOf(was);
  const rowsAre = rowsOf(now);
  if (rowsWere !== null && rowsAre !== null)
    return rowsBetween(rowsWere, rowsAre, changeBetween);
  if (isRecord(was) && isRecord(now)) {
    const before = Object.keys(was);
    const after = Object.keys(now);
    const gone = before.filter((key) => !Object.hasOwn(now, key));
    const kept = before.filter((key) => Object.hasOwn(now, key));
    // Fields land in the order they were held, new ones last.
    if (kept.some((key, at) => after[at] !== key))
      return { kind: "set", value: now };
    const changed = changedIn(fieldsOf(was), fieldsOf(now), changeBetween);
    return gone.length === 0 && changed.length === 0
      ? null
      : { kind: "fields", gone, changed };
  }
  return JSON.stringify(was) === JSON.stringify(now)
    ? null
    : { kind: "set", value: now };
};

class Unfit extends Error {}

const unfit = (why: string): never => {
  throw new Unfit(why);
};

const mergedWith = (
  held: ReadonlyMap<string, Json>,
  changed: readonly Entry[],
): Map<string, Json> => {
  const next = new Map(held);
  for (const { key, to } of changed)
    next.set(key, appliedOver(held.get(key), to));
  return next;
};

const appliedOver = (was: Json | undefined, to: Change): Json => {
  if (to.kind === "set") return to.value;
  if (was === undefined) return unfit("it changes what is not held");
  if (to.kind === "fields") {
    if (!isRecord(was)) return unfit("it changes fields of what has none");
    const next = mergedWith(fieldsOf(was), to.changed);
    to.gone.forEach((key) => next.delete(key));
    return Object.fromEntries(next);
  }
  const rows = rowsOf(was);
  if (rows === null) return unfit("it changes rows of what has none");
  const next = mergedWith(rows, to.changed);
  return (to.order ?? [...rows.keys()]).map(
    (key) => next.get(key) ?? unfit(`it orders ${key}, which is not held`),
  );
};

type Part =
  | { readonly kind: "one"; readonly text: string }
  | { readonly kind: "rows"; readonly texts: ReadonlyMap<string, string> };

type Kept = { readonly at: string; readonly parts: ReadonlyMap<string, Part> };

const partOf = (value: Json): Part => {
  const rows = rowsOf(value);
  return rows === null
    ? { kind: "one", text: JSON.stringify(value) }
    : {
        kind: "rows",
        texts: new Map(
          [...rows].map(([key, row]) => [key, JSON.stringify(row)]),
        ),
      };
};

const partsOf = (listing: JsonRecord): ReadonlyMap<string, Part> =>
  new Map(
    Object.entries(listing).map(([part, value]) => [part, partOf(value)]),
  );

const parsed = (words: string): Json => JSON.parse(words) as Json;

const valueOf = (part: Part): Json =>
  part.kind === "one"
    ? parsed(part.text)
    : [...part.texts.values()].map(parsed);

const textBetween: Between<string> = (was, now) =>
  was === now
    ? null
    : changeBetween(was === undefined ? was : parsed(was), parsed(now));

const partBetween: Between<Part> = (was, now) => {
  if (was?.kind === "rows" && now.kind === "rows")
    return rowsBetween(was.texts, now.texts, textBetween);
  if (was?.kind === "one" && now.kind === "one")
    return textBetween(was.text, now.text);
  return changeBetween(was === undefined ? was : valueOf(was), valueOf(now));
};

const listingBetween = (was: Kept, now: Kept): Change => ({
  kind: "fields",
  gone: [...was.parts.keys()].filter((part) => !now.parts.has(part)),
  changed: changedIn(was.parts, now.parts, partBetween),
});

// A reader that asks again before an answer lands still names the listing it holds.
const KEPT_AT_MOST = 3;

export type ListingsSent = {
  answer(to: MachineId, asked: Json, listing: JsonRecord): Json;
};

export const listingsSent = (instance: string): ListingsSent => {
  const readers = new Map<MachineId, readonly Kept[]>();
  let answered = 0;
  return {
    answer: (to, asked, listing) => {
      if (!isRecord(asked) || !Object.hasOwn(asked, "since")) return listing;
      answered += 1;
      const now: Kept = {
        at: `${instance}/${answered}`,
        parts: partsOf(listing),
      };
      const held = readers.get(to) ?? [];
      const from = held.findIndex((one) => one.at === asked.since);
      const base = held[from];
      readers.set(
        to,
        base === undefined
          ? [now]
          : [...held.slice(from), now].slice(-KEPT_AT_MOST),
      );
      const line: Sent =
        base === undefined
          ? { kind: "whole", at: now.at, listing }
          : {
              kind: "changed",
              from: base.at,
              at: now.at,
              change: listingBetween(base, now),
            };
      return line as unknown as Json;
    },
  };
};

export type ListingHeld = {
  readonly at: string | null;
  readonly listing: Json;
};

export const askedSince = (
  reads: JsonRecord,
  held: ListingHeld | null,
): Json => ({
  ...reads,
  since: held?.at ?? null,
});

export const listingRead = (
  held: ListingHeld | null,
  answer: Json,
): Decoded<ListingHeld> => {
  // A daemon from before changes were sent answers with the listing itself.
  if (!isRecord(answer) || !Object.hasOwn(answer, "kind"))
    return { kind: "decoded", value: { at: null, listing: answer } };
  const read = decodeWith(sent, answer);
  if (read.kind === "refused") return read;
  const line = read.value;
  if (line.kind === "whole")
    return { kind: "decoded", value: { at: line.at, listing: line.listing } };
  if (held === null || held.at !== line.from)
    return {
      kind: "refused",
      why: `it changes the listing at ${line.from}, which is not the one held`,
    };
  try {
    return {
      kind: "decoded",
      value: { at: line.at, listing: appliedOver(held.listing, line.change) },
    };
  } catch (error) {
    if (error instanceof Unfit) return { kind: "refused", why: error.message };
    throw error;
  }
};
