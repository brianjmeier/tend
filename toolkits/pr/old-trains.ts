import {
  decodeWith,
  flag,
  isRecord,
  json,
  list,
  struct,
  text,
  whole,
  words,
  type Json,
  type Stored,
  type Tend,
  type Written,
} from "tend";

import { PERSON } from "./acting";
import {
  decodeAgreement,
  everyChangeCovers,
  isAgreedIn,
  withoutYes,
} from "./agreement";
import { sameBlock, withReason } from "./blocks";
import type { PrRef } from "./reads";
import {
  decodeRecord,
  keyOf,
  prBlock,
  prRef,
  same,
  sameRepository,
  storedRecord,
} from "./record";

// Versions before 0.1.0 kept merge trains, on which each pull request waited for the person to merge it. Removed on 27 December 2026. Once nobody updates from such a version, this file and old-trains-told.ts go, with carriedWrite in depends.ts, agreeing.ts and agreed-for.ts, which is a plain write of the store then, what yes.ts, landing.ts, manual-list.ts and ended.ts ask of it, how record.ts reads an arrow, the listener in index.ts, and apps/daemon/src/boards/old-trains.ts with it.
export const TRAIN = "train:";

// Everything that was on a train, in the form of a train: a person who goes back to 0.0.25 finds it held there, too.
export const CARRIED = `${TRAIN}carried`;

export const PLACED = "train-placed:";

export const NOTES = "old-trains";

const BY_TEND = "tend";

type Member = {
  readonly pull: PrRef;
  readonly by: string;
  readonly at: number;
  readonly merges: { readonly kind: "waitsForPerson" };
};

type Edge = {
  readonly from: PrRef;
  readonly to: PrRef;
  readonly kind: string;
  readonly steps: readonly Json[];
  readonly by: string;
  readonly at: number;
};

type Train = {
  readonly members: readonly Member[];
  readonly edges: readonly Edge[];
};

const train = struct<Train>({
  members: list(
    struct<Member>({
      pull: prRef,
      by: text,
      at: whole,
      merges: struct<Member["merges"]>({ kind: words(["waitsForPerson"]) }),
    }),
  ),
  edges: list(
    struct<Edge>({
      from: prRef,
      to: prRef,
      kind: text,
      steps: list(json),
      by: text,
      at: whole,
    }),
  ),
});

/** What is still to be said of one train. The note of one that did not read stays, as the train does, so it is carried over and told once. */
export type Note = {
  readonly train: string;
  readonly pulls: readonly PrRef[];
  readonly dropped: boolean;
  readonly unread: boolean;
  readonly told: boolean;
};

const notes = list(
  struct<Note>({
    train: text,
    pulls: list(prRef),
    dropped: flag,
    unread: flag,
    told: flag,
  }),
);

export const notesIn = (kept: Json | null): readonly Note[] => {
  const read = decodeWith(notes, kept);
  return read.kind === "decoded" ? read.value : [];
};

const within = (value: Json): readonly Json[] => {
  const inner = Array.isArray(value)
    ? value
    : isRecord(value)
      ? (Object.values(value) as readonly Json[])
      : [];
  return [value, ...inner.flatMap(within)];
};

const isKeptSteps = (value: Json): boolean =>
  isRecord(value) &&
  value.kind === "train" &&
  Array.isArray(value.steps) &&
  value.steps.length > 0;

export const distinct = (pulls: readonly PrRef[]): readonly PrRef[] => [
  ...new Map(pulls.map((pull) => [keyOf(pull), pull])).values(),
];

const pullsNamedIn = (value: Json): readonly PrRef[] =>
  distinct(
    within(value).flatMap((one) => {
      const read = decodeWith(prRef, one);
      return read.kind === "decoded" ? [read.value] : [];
    }),
  );

/** The members of the carried list, or null where it does not read. */
const carriedIn = (value: Json | null): readonly Member[] | null => {
  if (value === null) return [];
  const read = decodeWith(train, value);
  return read.kind === "decoded" ? read.value.members : null;
};

const trainOf = (members: Iterable<Member>): Json | null => {
  const left = [...members];
  return left.length === 0
    ? null
    : ({ members: left, edges: [] } as unknown as Json);
};

/** Whether the carried list is kept but does not read. */
export const isListUnread = (value: Json | null): boolean =>
  carriedIn(value) === null;

/** Whether a pull request was on a train: nothing lands it without the person, whatever is agreed for it now or later. A list that does not read holds every one, as nobody can tell which it names. */
export const wasOnTrain = (value: Json | null, ref: PrRef): boolean => {
  const members = carriedIn(value);
  return members === null || members.some((one) => same(one.pull, ref));
};

type Kept = (key: string) => Json | null;

type Writes = Map<string, Json | null>;

// They were put on a train after that yes, so it does not answer for it.
const dropOldYeses = (
  keys: readonly string[],
  kept: Kept,
  writes: Writes,
  pulls: readonly PrRef[],
): void => {
  for (const key of keys) {
    const covers = pulls
      .filter((pull) => isAgreedIn(key, pull))
      .map(({ number }) => everyChangeCovers(number));
    if (covers.length === 0) continue;
    const read = decodeAgreement(key, kept(key));
    if (
      read.kind === "kept" &&
      read.agreement.yes.some((yes) => covers.includes(yes.covers))
    )
      writes.set(key, withoutYes(read.agreement, covers) as unknown as Json);
  }
};

// The first versions kept an arrow on the train alone. Where the person drew one, only they lift the wait it stands for.
const keepPersonsArrow = (kept: Kept, writes: Writes, edge: Edge): void => {
  if (edge.kind !== "after" || edge.by !== PERSON) return;
  const key = keyOf(edge.to);
  const read = decodeRecord(key, kept(key));
  if (read.kind === "refused" || read.record.blocked === null) return;
  const { record } = read;
  const block = prBlock(edge.from);
  const set = record.blocked!.blocks.find((one) => sameBlock(one.block, block));
  if (
    set === undefined ||
    !sameRepository(edge.from, edge.to) ||
    set.reasons.some((one) => one.by === PERSON)
  )
    return;
  const blocked = withReason(record.blocked!, block, {
    kind: "hand",
    by: PERSON,
    at: edge.at,
  });
  writes.set(key, storedRecord({ ...record, blocked }));
};

const carriedOver = (
  stored: Stored,
  keys: readonly string[],
): ReadonlyMap<string, Json | null> => {
  const writes: Writes = new Map();
  if (!keys.some((key) => key.startsWith(TRAIN) || key.startsWith(PLACED)))
    return writes;
  const kept: Kept = (key) =>
    writes.has(key) ? writes.get(key)! : stored.get(key);
  for (const key of keys.filter((one) => one.startsWith(PLACED)))
    writes.set(key, null);
  const carried = carriedIn(stored.get(CARRIED));
  if (carried === null) return writes;
  const known = notesIn(stored.get(NOTES));
  const members = new Map(carried.map((one) => [keyOf(one.pull), one]));
  const arrived: PrRef[] = [];
  const added = keys
    .filter(
      (key) =>
        key.startsWith(TRAIN) &&
        key !== CARRIED &&
        !known.some((one) => one.train === key && one.unread),
    )
    .map((key): Note => {
      const value = stored.get(key);
      const read = decodeWith(train, value);
      const unread = read.kind !== "decoded";
      const edges = unread ? [] : read.value.edges;
      const found = unread
        ? pullsNamedIn(value).map((pull): Member => ({
            pull,
            by: BY_TEND,
            at: 0,
            merges: { kind: "waitsForPerson" },
          }))
        : read.value.members;
      const dropped =
        found.some(({ pull }) =>
          within(stored.get(keyOf(pull))).some(isKeptSteps),
        ) ||
        edges.some((edge) => edge.kind === "stacked" || edge.steps.length > 0);
      for (const edge of edges) keepPersonsArrow(kept, writes, edge);
      if (!unread) writes.set(key, null);
      for (const one of found) {
        members.set(keyOf(one.pull), one);
        arrived.push(one.pull);
      }
      // One that came back under the same name before the person was told of the first.
      const before = known.find((one) => one.train === key);
      return {
        train: key,
        pulls: distinct([
          ...(before?.pulls ?? []),
          ...found.map(({ pull }) => pull),
        ]),
        dropped: dropped || before?.dropped === true,
        unread,
        told: false,
      };
    });
  if (added.length === 0) return writes;
  dropOldYeses(keys, kept, writes, arrived);
  writes.set(CARRIED, trainOf(members.values()));
  writes.set(NOTES, [
    ...known.filter((one) => !added.some((other) => other.train === one.train)),
    ...added,
  ] as unknown as Json);
  return writes;
};

/** The one write everything goes through that a merge train may have a say in: whoever makes it finds the trains carried over already, and what it changes is kept together with that. */
export const carriedWrite = (
  tend: Pick<Tend, "store">,
  change: (now: Stored) => ReadonlyMap<string, Json | null>,
): Promise<Written> =>
  tend.store.transact((stored) => {
    const keys = stored.keys();
    const carried = carriedOver(stored, keys);
    const now: Stored = {
      get: (key) => (carried.has(key) ? carried.get(key)! : stored.get(key)),
      keys: () => keys,
    };
    return new Map([...carried, ...change(now)]);
  });

export const carryTrains = (tend: Pick<Tend, "store">): Promise<Written> =>
  carriedWrite(tend, () => new Map());

/** Whether a pull request was on a train, or where that cannot be told. */
export const isCarried = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<boolean> => {
  const seen = { on: true };
  const written = await carriedWrite(tend, (now) => {
    seen.on = wasOnTrain(now.get(CARRIED), ref);
    return new Map();
  });
  return written.kind !== "written" || seen.on;
};

/** A pull request that merged needs nobody's word any more. */
export const endOnTrain = async (
  tend: Pick<Tend, "store">,
  ref: PrRef,
): Promise<void> => {
  await carriedWrite(tend, (now) => {
    const members = carriedIn(now.get(CARRIED)) ?? [];
    const left = members.filter((one) => !same(one.pull, ref));
    return left.length === members.length
      ? new Map()
      : new Map([[CARRIED, trainOf(left)]]);
  });
};
