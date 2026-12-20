import {
  decodeWith,
  list,
  loopThrough,
  loopWords,
  struct,
  text,
  whole,
  words,
  type Decoder,
  type Json,
  type Stored,
  type Tend,
  type WaitsFor,
} from "tend";

import { sameBlock, withSet } from "./blocks";
import {
  decodeRecord,
  EMPTY,
  isTrain,
  keyOf,
  RECORD_PREFIX,
  refOfKey,
  steps,
  storedRecord,
  type Block,
  type PrRecord,
  type Step,
  type TrainReason,
} from "./record";
import type { PrRef, Refused } from "./reads";
import { named } from "./send";

export const TRAIN_PREFIX = "train:";

export type Merges = { readonly kind: "waitsForPerson" };

export type Member = {
  readonly pull: PrRef;
  readonly by: string;
  readonly at: number;
  readonly merges: Merges;
};

export type { Step } from "./record";

export type EdgeKind = "after" | "stacked";

export type Edge = {
  readonly from: PrRef;
  readonly to: PrRef;
  readonly kind: EdgeKind;
  readonly steps: readonly Step[];
  readonly by: string;
  readonly at: number;
};

export type Train = {
  readonly members: readonly Member[];
  readonly edges: readonly Edge[];
};

export const EMPTY_TRAIN: Train = { members: [], edges: [] };

export const prRef: Decoder<PrRef> = struct<PrRef>({
  owner: text,
  repo: text,
  number: whole,
});

const trainDecoder: Decoder<Train> = struct<Train>({
  members: list(
    struct<Member>({
      pull: prRef,
      by: text,
      at: whole,
      merges: struct<Merges>({ kind: words(["waitsForPerson"]) }),
    }),
  ),
  edges: list(
    struct<Edge>({
      from: prRef,
      to: prRef,
      kind: words<EdgeKind>(["after", "stacked"]),
      steps,
      by: text,
      at: whole,
    }),
  ),
});

export type TrainRead =
  { readonly kind: "train"; readonly train: Train } | Refused;

export const unreadableTrain = (key: string, why: string): Refused => ({
  kind: "refused",
  missingPull: false,
  refusing: "invalid",
  why: `what pr keeps under ${key} does not read as this version's train (${why}), so it is left as it is`,
});

export const decodeTrain = (key: string, value: Json | null): TrainRead => {
  if (value === null) return { kind: "train", train: EMPTY_TRAIN };
  const read = decodeWith(trainDecoder, value);
  return read.kind === "decoded"
    ? { kind: "train", train: read.value }
    : unreadableTrain(key, read.why);
};

export const same = (one: PrRef, other: PrRef): boolean =>
  keyOf(one) === keyOf(other);

export const sameRepository = (one: PrRef, other: PrRef): boolean =>
  one.owner.toLowerCase() === other.owner.toLowerCase() &&
  one.repo.toLowerCase() === other.repo.toLowerCase();

export type Repo = {
  readonly pull: PrRef;
  readonly records: ReadonlyMap<
    string,
    { readonly pull: PrRef; readonly record: PrRecord }
  >;
  readonly unreadable: readonly string[];
  readonly trains: ReadonlyMap<string, Train>;
  readonly unreadableTrains: ReadonlyMap<string, Refused>;
  readonly kept: (key: string) => Json | null;
  readonly recordAt: RecordAt;
};

export type RecordAt = (pull: PrRef) => PrRecord | null;

export const recordAtOf =
  (now: Pick<Stored, "get">): RecordAt =>
  (pull) => {
    const read = decodeRecord(keyOf(pull), now.get(keyOf(pull)));
    return read.kind === "kept" ? read.record : null;
  };

const repoOf = (
  now: Stored,
  pull: PrRef,
  trainReads: ReadonlyMap<string, TrainRead>,
): Repo => {
  const records = new Map<
    string,
    { readonly pull: PrRef; readonly record: PrRecord }
  >();
  const unreadable: string[] = [];
  const trains = new Map<string, Train>();
  const unreadableTrains = new Map<string, Refused>();
  for (const [key, read] of trainReads) {
    if (read.kind === "refused") unreadableTrains.set(key, read);
    else trains.set(key, read.train);
  }
  for (const key of now.keys()) {
    const ref = key.startsWith(RECORD_PREFIX) ? refOfKey(key) : null;
    if (ref === null || !sameRepository(ref, pull)) continue;
    const read = decodeRecord(key, now.get(key));
    if (read.kind === "kept")
      records.set(key, { pull: ref, record: read.record });
    else unreadable.push(key);
  }
  return {
    pull,
    records,
    unreadable,
    trains,
    unreadableTrains,
    kept: (key) => now.get(key),
    recordAt: recordAtOf(now),
  };
};

export const trainOf = (repo: Repo, key: string): TrainRead =>
  repo.unreadableTrains.get(key) ?? {
    kind: "train",
    train: repo.trains.get(key) ?? EMPTY_TRAIN,
  };

export const trainsUnread = (repo: Repo): Refused | null =>
  [...repo.unreadableTrains.values()][0] ?? null;

export type RecordRead =
  { readonly kind: "record"; readonly record: PrRecord } | Refused;

export const recordOf = (repo: Repo, pull: PrRef): RecordRead => {
  if (repo.unreadable.includes(keyOf(pull)))
    return {
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: `what pr keeps for ${named(pull)} does not read as this version's record, so it is left as it is`,
    };
  return {
    kind: "record",
    record: repo.records.get(keyOf(pull))?.record ?? EMPTY,
  };
};

export const waitsIn = (repo: Repo): readonly WaitsFor<PrRef>[] =>
  [...repo.records.values()].flatMap(({ pull, record }) =>
    (record.blocked?.blocks ?? []).flatMap((set) =>
      set.block.kind === "pr"
        ? [{ waits: pull, on: { ...pull, number: set.block.pr } }]
        : [],
    ),
  );

export type Far =
  | { readonly kind: "read"; readonly waits: readonly WaitsFor<PrRef>[] }
  | { readonly kind: "unread"; readonly why: string };

export const NO_FAR: Far = { kind: "read", waits: [] };

export const loopRefusal = (
  repo: Repo,
  added: WaitsFor<PrRef>,
  far: Far,
): string | null => {
  if (far.kind === "unread")
    return `Tend cannot tell whether ${named(added.waits)} waiting for ${named(added.on)} closes a loop, so nothing was changed: ${far.why}`;
  if (repo.unreadable.length > 0)
    return `Tend cannot tell whether ${named(added.waits)} waiting for ${named(added.on)} closes a loop, because what pr keeps for ${repo.unreadable.join(", ")} does not read, so nothing was changed`;
  const path = loopThrough([...waitsIn(repo), ...far.waits], added, keyOf);
  return path === null ? null : loopWords(added, path, named);
};

export type Rewritten = {
  readonly pull: PrRef;
  readonly before: PrRecord;
  readonly after: PrRecord;
};

export const trainReason = (edge: Edge): TrainReason => ({
  kind: "train",
  by: edge.by,
  at: edge.at,
  steps: edge.steps,
});

export const prBlock = (from: PrRef): Block => ({
  kind: "pr",
  pr: from.number,
});

const drawnOn = (record: PrRecord, edge: Edge): PrRecord | null => {
  const block = prBlock(edge.from);
  const book = record.blocked;
  const set = book?.blocks.find((one) => sameBlock(one.block, block));
  if (book === null || set === undefined || !sameRepository(edge.from, edge.to))
    return null;
  return {
    ...record,
    blocked: withSet(book, block, [
      ...set.reasons.filter((one) => !isTrain(one)),
      trainReason(edge),
    ]),
  };
};

export type Unfolded = {
  readonly train: Train;
  readonly records: readonly Rewritten[];
};

export const unfolded = (train: Train, recordAt: RecordAt): Unfolded => {
  const records = new Map<string, Rewritten>();
  const edges: Edge[] = [];
  for (const edge of train.edges) {
    const touched = records.get(keyOf(edge.to));
    const before =
      touched?.before ?? (edge.kind === "after" ? recordAt(edge.to) : null);
    if (edge.kind !== "after" || before === null) {
      edges.push(edge);
      continue;
    }
    const after = drawnOn(touched?.after ?? before, edge);
    if (after !== null)
      records.set(keyOf(edge.to), { pull: edge.to, before, after });
  }
  return { train: { ...train, edges }, records: [...records.values()] };
};

const drawnInto = (
  train: Train,
  member: Member,
  record: PrRecord | null,
): readonly Edge[] =>
  (record?.blocked?.blocks ?? []).flatMap((set) => {
    const block = set.block;
    const reason = set.reasons.find(isTrain);
    if (block.kind !== "pr" || reason === undefined) return [];
    const from = train.members.find(
      (one) =>
        sameRepository(one.pull, member.pull) && one.pull.number === block.pr,
    );
    return from === undefined
      ? []
      : [
          {
            from: from.pull,
            to: member.pull,
            kind: "after" as const,
            steps: reason.steps,
            by: reason.by,
            at: reason.at,
          },
        ];
  });

export const arrowsOf = (train: Train, recordAt: RecordAt): readonly Edge[] => {
  const moved = unfolded(train, recordAt);
  const at = (pull: PrRef): PrRecord | null =>
    moved.records.find((one) => same(one.pull, pull))?.after ?? recordAt(pull);
  const drawn = moved.train.members.flatMap((member) =>
    drawnInto(moved.train, member, at(member.pull)),
  );
  return [...moved.train.edges, ...drawn].sort(
    (one, other) => one.at - other.at,
  );
};

export const arrowsIn = (
  repo: Repo,
  key: string,
):
  | {
      readonly kind: "arrows";
      readonly train: Train;
      readonly arrows: readonly Edge[];
    }
  | Refused => {
  const read = trainOf(repo, key);
  return read.kind === "refused"
    ? read
    : {
        kind: "arrows",
        train: read.train,
        arrows: arrowsOf(read.train, repo.recordAt),
      };
};

export type Edited<T> = {
  readonly kind: "edited";
  readonly records: readonly Rewritten[];
  readonly trains: ReadonlyMap<string, Train>;
  readonly others: ReadonlyMap<string, Json | null>;
  readonly value: T;
};

export const unedited = <T>(value: T): Edited<T> => ({
  kind: "edited",
  records: [],
  trains: new Map(),
  others: new Map(),
  value,
});

export type Committed<T> =
  | {
      readonly kind: "committed";
      readonly moved: readonly Rewritten[];
      readonly value: T;
    }
  | Refused;

const trainValue = (train: Train): Json | null =>
  train.members.length === 0 && train.edges.length === 0
    ? null
    : (train as unknown as Json);

type Converted = {
  readonly now: Stored;
  readonly writes: ReadonlyMap<string, Json | null>;
  readonly trains: ReadonlyMap<string, TrainRead>;
};

const converted = (stored: Stored): Converted => {
  const keys = stored.keys();
  const writes = new Map<string, Json | null>();
  const trains = new Map<string, TrainRead>();
  const now: Stored = {
    get: (key) =>
      writes.has(key) ? (writes.get(key) ?? null) : stored.get(key),
    keys: () => keys,
  };
  for (const key of keys.filter((one) => one.startsWith(TRAIN_PREFIX))) {
    const read = decodeTrain(key, stored.get(key));
    trains.set(key, read);
    if (
      read.kind === "refused" ||
      !read.train.edges.some((edge) => edge.kind === "after")
    )
      continue;
    const moved = unfolded(read.train, recordAtOf(now));
    for (const one of moved.records)
      writes.set(keyOf(one.pull), storedRecord(one.after));
    if (moved.train.edges.length !== read.train.edges.length)
      writes.set(key, trainValue(moved.train));
    trains.set(key, { kind: "train", train: moved.train });
  }
  return { now, writes, trains };
};

const writesOf = <T>(edited: Edited<T>): ReadonlyMap<string, Json | null> =>
  new Map<string, Json | null>([
    ...edited.records.map(
      (one) => [keyOf(one.pull), storedRecord(one.after)] as const,
    ),
    ...[...edited.trains].map(
      ([key, train]) => [key, trainValue(train)] as const,
    ),
    ...edited.others,
  ]);

export const commitWaits = async <T>(
  tend: Pick<Tend, "store">,
  pull: PrRef,
  edit: (repo: Repo) => Edited<T> | Refused,
  closed = `the call ended before pr could keep ${named(pull)}; nothing was kept`,
): Promise<Committed<T>> => {
  const outcome: { committed: Committed<T> | null } = { committed: null };
  const written = await tend.store.transact((stored) => {
    const unfolding = converted(stored);
    const edited = edit(repoOf(unfolding.now, pull, unfolding.trains));
    if (edited.kind === "refused") {
      outcome.committed = edited;
      return new Map();
    }
    outcome.committed = {
      kind: "committed",
      moved: edited.records,
      value: edited.value,
    };
    const writes = writesOf(edited);
    return writes.size === 0
      ? writes
      : new Map([...unfolding.writes, ...writes]);
  });
  if (written.kind === "closed")
    return {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: closed,
    };
  return (
    outcome.committed ?? {
      kind: "refused",
      missingPull: false,
      refusing: "unreachable",
      why: `the store did not change ${named(pull)}`,
    }
  );
};
