import {
  at,
  decodeWith,
  dict,
  hand,
  list,
  nullable,
  struct,
  text,
  TendyId,
  whole,
  words,
  type After,
  type At,
  type GardenSnooze,
  type Hand,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc } from "../state/index";

export type SnoozePlace = {
  readonly parent: TendyId;
  readonly earlier: readonly TendyId[];
  readonly above: readonly TendyId[];
};

export type Snoozed = {
  readonly id: string;
  readonly until: At;
  readonly at: At;
  readonly by: Hand;
  readonly why: string;
  readonly place: SnoozePlace;
};

export type Snoozes = ReadonlyMap<TendyId, Snoozed>;

const place = struct<SnoozePlace>({
  parent: TendyId,
  earlier: list(TendyId),
  above: list(TendyId),
});

const snoozed = struct<Snoozed>({
  id: text,
  until: at,
  at,
  by: hand,
  why: text,
  place,
});

const snoozesCodec = dict(TendyId, snoozed);

export const SNOOZES = partKey(["roster", "snoozes"]);

export const BACKYARD = partKey(["roster", "backyard"]);

export const WOKEN = partKey(["roster", "woken"]);

export type WakeWhy = "asked" | "clock" | "start";

/** Only the person at this computer puts a garden elsewhere while the one it grew in is not listed. */
export type WokenBy = "personHere" | "anyoneElse";

export type Awoke = {
  readonly grown: TendyId;
  readonly id: string;
  readonly until: At;
  readonly woke: At;
  readonly why: WakeWhy;
  readonly alone: number;
  readonly waiting: number;
  readonly parent: TendyId;
  readonly after: TendyId | null;
  readonly grewIn: TendyId;
};

export type WakeTold = Pick<Awoke, "why" | "alone" | "waiting">;

const wokenCodec = list(
  struct<Awoke>({
    grown: TendyId,
    id: text,
    until: at,
    woke: at,
    why: words<WakeWhy>(["asked", "clock", "start"]),
    alone: whole,
    waiting: whole,
    parent: TendyId,
    after: nullable(TendyId),
    grewIn: TendyId,
  }),
);

export const wokenIn = (doc: Doc): readonly Awoke[] => {
  const raw = doc.part(WOKEN);
  const read = raw === null ? null : decodeWith(wokenCodec, raw);
  return read?.kind === "decoded" ? read.value : [];
};

export const wokenPart = (woken: readonly Awoke[]): Json =>
  woken as unknown as Json;

export const BACKYARD_NAME = "Backyard";

export const snoozesIn = (doc: Doc): Map<TendyId, Snoozed> => {
  const raw = doc.part(SNOOZES);
  const read = raw === null ? null : decodeWith(snoozesCodec, raw);
  return new Map(
    read?.kind === "decoded"
      ? (Object.entries(read.value) as [TendyId, Snoozed][])
      : [],
  );
};

export const backyardIn = (doc: Doc): TendyId | null => {
  const read = decodeWith(TendyId, doc.part(BACKYARD));
  return read.kind === "decoded" ? read.value : null;
};

export const snoozesShown = (snoozes: Snoozes): readonly GardenSnooze[] =>
  [...snoozes].map(([garden, one]) => ({ garden, until: one.until }));

export const snoozesPart = (snoozes: Snoozes): Json =>
  Object.fromEntries(
    [...snoozes].map(([garden, one]) => [garden, one as unknown as Json]),
  );

export const earlierOf = (
  order: readonly TendyId[],
  tendy: TendyId,
  parent: TendyId,
  parentOf: (id: TendyId) => TendyId | null,
): readonly TendyId[] =>
  order
    .slice(0, Math.max(0, order.indexOf(tendy)))
    .filter((id) => parentOf(id) === parent)
    .reverse();

export type Replanted = {
  readonly parent: TendyId;
  readonly after: After | "last";
};

export type Grounds = {
  readonly ended: (id: TendyId) => boolean;
  readonly backyard: (id: TendyId) => boolean;
  readonly parentOf: (id: TendyId) => TendyId | null;
  readonly home: TendyId;
};

/** The garden it grew in, or the next one up past those that ended on this machine. What another machine says of its own gardens moves none of these. */
export const placeBack = (where: SnoozePlace, grounds: Grounds): Replanted => {
  const parent =
    [where.parent, ...where.above].find(
      (id) => !grounds.ended(id) && !grounds.backyard(id),
    ) ?? grounds.home;
  if (parent !== where.parent) return { parent, after: "last" };
  return {
    parent,
    after:
      where.earlier.find((id) => grounds.parentOf(id) === parent) ?? "first",
  };
};

/** A garden deleted for good reads like one that is not listed, so no place is kept in it. */
export const placeWithout = (
  where: SnoozePlace,
  gone: TendyId,
  home: TendyId,
  inside: (parent: TendyId) => readonly TendyId[],
): SnoozePlace => {
  const above = where.above.filter((id) => id !== gone);
  if (where.parent !== gone) return { ...where, above };
  const [parent = home, ...rest] = above;
  return { parent, earlier: inside(parent), above: rest };
};
