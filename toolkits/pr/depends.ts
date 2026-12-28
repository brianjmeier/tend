import {
  loopThrough,
  loopWords,
  type Json,
  type Stored,
  type Tend,
  type WaitsFor,
} from "tend";

import {
  decodeRecord,
  EMPTY,
  keyOf,
  RECORD_PREFIX,
  refOfKey,
  storedRecord,
  type PrRecord,
  sameRepository,
} from "./record";
import { carriedWrite } from "./old-trains";
import type { PrRef, Refused } from "./reads";
import { named } from "./send";

export type Repo = {
  readonly pull: PrRef;
  readonly records: ReadonlyMap<
    string,
    { readonly pull: PrRef; readonly record: PrRecord }
  >;
  readonly unreadable: readonly string[];
  readonly kept: (key: string) => Json | null;
};

const repoOf = (now: Stored, pull: PrRef): Repo => {
  const records = new Map<
    string,
    { readonly pull: PrRef; readonly record: PrRecord }
  >();
  const unreadable: string[] = [];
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
    kept: (key) => now.get(key),
  };
};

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

export type Edited<T> = {
  readonly kind: "edited";
  readonly records: readonly Rewritten[];
  readonly others: ReadonlyMap<string, Json | null>;
  readonly value: T;
};

export const unedited = <T>(value: T): Edited<T> => ({
  kind: "edited",
  records: [],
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

const writesOf = <T>(edited: Edited<T>): ReadonlyMap<string, Json | null> =>
  new Map<string, Json | null>([
    ...edited.records.map(
      (one) => [keyOf(one.pull), storedRecord(one.after)] as const,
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
  const written = await carriedWrite(tend, (stored) => {
    const edited = edit(repoOf(stored, pull));
    if (edited.kind === "refused") {
      outcome.committed = edited;
      return new Map();
    }
    outcome.committed = {
      kind: "committed",
      moved: edited.records,
      value: edited.value,
    };
    return writesOf(edited);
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
