import {
  dict,
  eitherShape,
  filledSince,
  flag,
  isRecord,
  json,
  keptSince,
  kindFilledSince,
  list,
  nullable,
  refined,
  shaped,
  struct,
  text,
  union,
  whole,
  words,
  type Shaped,
  type Json,
} from "./decode";
import { shownRegions, troublesOf, type GardenBoard } from "./garden-board";
import { coreSourceOf } from "./garden-starter-boards";
import { TendyId } from "./ids";
import { press, subject, type Press, type Subject } from "./view";
import {
  bindsSource,
  declaredComponentOf,
  expandedBoard,
  givenIn,
  givenTo,
  sourceKey,
  type Catalogue,
  type Params,
  type Region,
  type SourceBinding,
} from "./garden-template";

export type TimedRead =
  | { readonly kind: "read"; readonly value: Json; readonly at: string }
  | {
      readonly kind: "kept";
      readonly value: Json;
      readonly at: string;
      readonly why: string;
      readonly since: string;
      readonly rests: string | null;
    }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly since: string;
      readonly rests: string | null;
    };

export type SourceRead =
  | TimedRead
  | { readonly kind: "read"; readonly value: Json; readonly at: null }
  | {
      readonly kind: "kept";
      readonly value: Json;
      readonly at: null;
      readonly why: string;
      readonly since: null;
      readonly rests: null;
    }
  | {
      readonly kind: "failed";
      readonly why: string;
      readonly since: null;
      readonly rests: null;
    };

export type Reading = {
  readonly source: SourceBinding;
  readonly every: number | null;
  readonly read: SourceRead;
};

export type AgainAnswer =
  | { readonly kind: "read" }
  | { readonly kind: "resting"; readonly until: string }
  | { readonly kind: "soon"; readonly tried: string }
  | { readonly kind: "refused"; readonly words: string };

export const againAnswer = union<AgainAnswer>({
  read: {},
  resting: { until: text },
  soon: { tried: text },
  refused: { words: text },
});

export type BoardAgain = {
  readonly board: Subject;
  readonly source: SourceBinding;
};

const sourceBinding = struct<SourceBinding>({
  name: text,
  params: dict(text, text),
});

export const boardAgain = struct<BoardAgain>({
  board: subject,
  source: sourceBinding,
});

const timesIn = union<SourceRead>({
  read: { value: json, at: nullable(text) },
  kept: {
    value: json,
    at: nullable(text),
    why: text,
    since: nullable(text),
    rests: nullable(text),
  },
  failed: { why: text, since: nullable(text), rests: nullable(text) },
});

const sourceRead: Shaped<SourceRead> = kindFilledSince(
  "read",
  { at: null },
  kindFilledSince(
    "kept",
    { at: null, since: null, rests: null },
    kindFilledSince("failed", { since: null, rests: null }, timesIn),
  ),
);

export const reading = filledSince(
  { every: null },
  struct<Reading>({
    source: sourceBinding,
    every: nullable(whole),
    read: sourceRead,
  }),
);

const boundIn = (
  regions: readonly Region[],
  given: Params,
  catalogue: Catalogue,
  path: readonly string[],
): readonly SourceBinding[] =>
  regions.flatMap((region) => {
    if (bindsSource(region))
      return coreSourceOf(region.source.name) === null
        ? [
            {
              name: region.source.name,
              params: givenTo(region.source.params, given),
            },
          ]
        : [];
    if (path.includes(region.component)) return [];
    return boundIn(
      declaredComponentOf(catalogue, region.component)?.regions ?? [],
      givenTo(givenIn(region), given),
      catalogue,
      [...path, region.component],
    );
  });

export const readsOf = (
  board: GardenBoard,
  catalogue: Catalogue,
): readonly SourceBinding[] => {
  const troubled = new Set(
    troublesOf(board, catalogue).map((one) => one.region),
  );
  const drawn = expandedBoard(
    shownRegions(board),
    catalogue.components,
  ).regions.flatMap(({ region }) => (troubled.has(region.id) ? [] : [region]));
  return eachSourceOnce(boundIn(drawn, {}, catalogue, []));
};

export const eachSourceOnce = (
  bound: readonly SourceBinding[],
): readonly SourceBinding[] =>
  bound.filter(
    (binding, index) =>
      bound.findIndex((other) => sourceKey(other) === sourceKey(binding)) ===
      index,
  );

export const readingOf = (
  readings: readonly Reading[],
  source: SourceBinding,
): SourceRead | null =>
  readings.find((one) => sourceKey(one.source) === sourceKey(source))?.read ??
  null;

export type RowTone = "plain" | "ok" | "warn" | "waits";

export type RowAsks = { readonly question: string; readonly says: string };

export type RowTag = { readonly word: string; readonly tone: RowTone };

export type RowProgress = {
  readonly done: number;
  readonly of: number;
  readonly words: string;
};

export type RowGroup = { readonly name: string; readonly waits: boolean };

export type ListedRow = {
  readonly id: string;
  readonly reference: string | null;
  readonly title: string;
  readonly end: string;
  readonly word: string | null;
  readonly tone: RowTone;
  readonly press: Press | null;
  readonly also: Press | null;
  readonly address: string | null;
  readonly opens: TendyId | null;
  readonly asks: RowAsks | null;
  readonly group: string | null;
  readonly tags: readonly RowTag[];
  readonly progress: RowProgress | null;
};

export type ListedRows = {
  readonly from: string;
  readonly groups: readonly RowGroup[];
  readonly items: readonly ListedRow[];
};

export type Listed =
  ListedRows | { readonly from: string; readonly kind: "not here" };

const rowAsks = struct<RowAsks>({ question: text, says: text });

export const ROW_TONES: readonly RowTone[] = ["plain", "ok", "warn", "waits"];

const rowTag = struct<RowTag>({ word: text, tone: words(ROW_TONES) });

const rowProgress = refined(
  struct<RowProgress>({ done: whole, of: whole, words: text }),
  (one) => {
    if (one.of === 0) return "a progress is of at least 1";
    return one.done > one.of
      ? `a progress of ${one.of} cannot have ${one.done} done`
      : null;
  },
);

const rowGroup = struct<RowGroup>({ name: text, waits: flag });

const rowStruct = struct<ListedRow>({
  id: text,
  reference: nullable(text),
  title: text,
  end: text,
  word: nullable(text),
  tone: words(ROW_TONES),
  press: nullable(press),
  also: nullable(press),
  address: nullable(text),
  opens: nullable(TendyId),
  asks: nullable(rowAsks),
  group: nullable(text),
  tags: list(rowTag),
  progress: nullable(rowProgress),
});

const LEFT_OUT = {
  press: null,
  also: null,
  address: null,
  opens: null,
  asks: null,
} as const;

const BEFORE_ROW = { group: null, tags: [], progress: null } as const;

const referencedSince = (decoder: Shaped<ListedRow>): Shaped<ListedRow> =>
  keptSince("reference read from id", decoder, (value, where, refuse) =>
    decoder.decode(
      isRecord(value) && !Object.hasOwn(value, "reference")
        ? { ...value, reference: value.id }
        : value,
      where,
      refuse,
    ),
  );

const listedRow: Shaped<ListedRow> = referencedSince(
  filledSince(LEFT_OUT, rowStruct),
);

const beforeRow: Shaped<ListedRow> = referencedSince(
  filledSince({ ...LEFT_OUT, ...BEFORE_ROW }, rowStruct),
);

const twiceIn = (names: readonly string[]): string | null =>
  names.find((name, index) => names.indexOf(name) !== index) ?? null;

const groupsWrong = (rows: ListedRows): string | null => {
  const names = rows.groups.map((one) => one.name);
  const twice = twiceIn(names);
  if (twice !== null) return `two groups are named "${twice}"`;
  if (rows.groups.filter((one) => one.waits).length > 1)
    return "only one group waits on the person";
  if (rows.groups.length === 0) {
    const stray = rows.items.find((row) => row.group !== null);
    return stray === undefined
      ? null
      : `the row "${stray.title}" is in the group "${stray.group}", which the groups do not name`;
  }
  const stray = rows.items.find(
    (row) => row.group === null || !names.includes(row.group),
  );
  if (stray === undefined) return null;
  return stray.group === null
    ? `the row "${stray.title}" names no group`
    : `the row "${stray.title}" is in the group "${stray.group}", which the groups do not name`;
};

const listedRows = refined(
  struct<ListedRows>({
    from: text,
    groups: list(rowGroup),
    items: list(listedRow),
  }),
  groupsWrong,
);

const beforeListedRows = filledSince(
  { groups: [] },
  refined(
    struct<ListedRows>({
      from: text,
      groups: list(rowGroup),
      items: list(beforeRow),
    }),
    groupsWrong,
  ),
);

const notHere = struct<Extract<Listed, { readonly kind: "not here" }>>({
  from: text,
  kind: words(["not here"]),
});

export const listed: Shaped<Listed> = shaped(
  eitherShape([notHere, beforeListedRows, listedRows]),
  (value, where, refuse) => {
    if (isRecord(value) && value.kind === "not here")
      return notHere.decode(value, where, refuse);
    if (isRecord(value) && !Object.hasOwn(value, "groups"))
      return beforeListedRows.decode(value, where, refuse);
    return listedRows.decode(value, where, refuse);
  },
);

export const rowsOf = (value: Listed): readonly ListedRow[] | null =>
  "items" in value ? value.items : null;
