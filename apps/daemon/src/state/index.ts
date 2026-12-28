import {
  BuildId,
  newerBuild,
  buildCalled,
  type Json,
  type TendyId,
} from "../../../../packages/protocol/src/index";
import {
  DatabaseError,
  type Database,
  type Databases,
  type Files,
  type Lock,
  type World,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import { isValidPartKey, type PartKey } from "./key";
import { readOld } from "./old";
import {
  BEFORE_SLOT,
  DATABASE,
  DATABASE_FILES,
  asideFolder,
  beforeSlotOf,
  databasePath,
  lockPath,
} from "./paths";
import {
  storedIn,
  writtenIn,
  inspected,
  land,
  preparedThrough,
  readiedThrough,
  standingThrough,
  STEPS,
  type Readied,
  type Standing,
  type Step,
  type Stored,
} from "./store";

export {
  isPartKey,
  isSegment,
  isValidPartKey,
  parsePartKey,
  type PartKey,
} from "./key";
export { OLD_DOCUMENT } from "./old";
export { BEFORE_SLOT, beforeSlotOf, databasePath } from "./paths";

export type Doc = {
  readonly revision: number;
  part(key: PartKey): Json | null;
  keys(): readonly PartKey[];
};

export type Change = ReadonlyMap<PartKey, Json | null>;

export type Claim = (tendy: TendyId) => readonly [PartKey, Json];

export type Writer = {
  doc(): Doc;
  commit(change: (doc: Doc) => Change): Promise<Doc>;
  watch(heard: (doc: Doc) => void, signal: AbortSignal): void;
  close(): Promise<void>;
};

export type Kept = { readonly build: BuildId; readonly slot: string };

export type Started =
  | { readonly kind: "before"; readonly build: BuildId; readonly slot: string }
  | { readonly kind: "empty" };

export type Lost =
  | {
      readonly kind: "unreadable";
      readonly folder: string;
      readonly documents: readonly string[];
    }
  | { readonly kind: "missing"; readonly folder: string };

export type FellBack = { readonly lost: Lost; readonly started: Started };

export type Imported =
  | {
      readonly kind: "imported";
      readonly document: string;
      readonly revision: number;
      readonly parts: number;
    }
  | { readonly kind: "unreadable"; readonly documents: readonly string[] };

export type Opened =
  | {
      readonly kind: "opened";
      readonly writer: Writer;
      readonly fellBack: FellBack | null;
      readonly kept: Kept | null;
      readonly imported: Imported | null;
    }
  | { readonly kind: "held"; readonly holder: string }
  | { readonly kind: "newer"; readonly version: number }
  | { readonly kind: "newer-build"; readonly build: BuildId };

export type State = {
  readonly revision: number;
  readonly build: BuildId | null;
  readonly values: ReadonlyMap<PartKey, Json>;
};

type Place = Pick<World, "files" | "clock" | "databases">;

const SHARD_COUNT = 128;
const SHARD_MASK = SHARD_COUNT - 1;

type Shards = readonly ReadonlyMap<PartKey, Json>[];

const shardOf = (key: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash & SHARD_MASK;
};

type PrefixLookup = (prefix: string) => readonly PartKey[];
type SectionLookup = (section: string) => number | null;

const prefixLookups = new WeakMap<Doc, PrefixLookup>();
const prefixTreeLookups = new WeakMap<Doc, PrefixLookup>();
const sectionLookups = new WeakMap<Doc, SectionLookup>();

const parentPrefixOf = (key: PartKey): string => {
  const slash = key.lastIndexOf("/");
  return slash < 0 ? "" : key.slice(0, slash + 1);
};

const bumpSections = (versions: Map<string, number>, key: PartKey): void => {
  const first = key.indexOf("/");
  if (first < 0) return;
  const s1 = key.slice(0, first + 1);
  versions.set(s1, (versions.get(s1) ?? 0) + 1);
  const second = key.indexOf("/", first + 1);
  if (second >= 0) {
    const s2 = key.slice(0, second + 1);
    versions.set(s2, (versions.get(s2) ?? 0) + 1);
  }
};

/** Returns a monotonic version for a 1- or 2-segment prefix (e.g. "settings/" or "listeners/written/") on the current head doc, or null for older/mock docs. */
export const sectionVersion = (doc: Doc, section: string): number | null => {
  const lookup = sectionLookups.get(doc);
  return lookup === undefined ? null : lookup(section);
};

export const directKeysUnderIfIndexed = (
  doc: Doc,
  prefix: string,
): readonly PartKey[] | null => {
  const fast = prefixLookups.get(doc);
  return fast === undefined ? null : fast(prefix);
};

export const directKeysUnder = (doc: Doc, prefix: string): readonly PartKey[] =>
  directKeysUnderIfIndexed(doc, prefix) ??
  doc
    .keys()
    .filter(
      (part) => part.startsWith(prefix) && !part.includes("/", prefix.length),
    );

export const keysWithPrefix = (
  doc: Doc,
  prefix: string,
): readonly PartKey[] => {
  const fast = prefixTreeLookups.get(doc);
  return fast !== undefined
    ? fast(prefix)
    : doc.keys().filter((part) => part.startsWith(prefix));
};

type Live = { readonly database: Database; readonly state: State };

type Climbing = {
  readonly read: (database: Database) => Readied;
  readonly standing: (database: Database) => Standing;
};

type Load =
  | { readonly kind: "loaded"; readonly live: Live }
  | { readonly kind: "newer"; readonly version: number }
  | { readonly kind: "unreadable" };

type Pending = {
  readonly change: (doc: Doc) => Change;
  readonly resolve: (doc: Doc) => void;
  readonly reject: (error: unknown) => void;
};

type Writing =
  | { readonly kind: "unnamed" }
  | {
      readonly kind: "build";
      readonly build: BuildId;
      readonly over: "older" | "any";
    };

const UNNAMED = "a writer that has not named itself yet";

const IMPORTING = ".importing";

const writtenAs = (writing: Writing): BuildId | null =>
  writing.kind === "build" ? writing.build : null;

// Revisions with the same keys share a listing, so it must never keep a revision's values.
type Listing = {
  known: readonly PartKey[] | null;
  merge?: () => readonly PartKey[];
};

const sortedKeysOf = (shards: Shards): readonly PartKey[] => {
  const keys: PartKey[] = [];
  for (let i = 0; i < shards.length; i += 1) {
    const shard = shards[i]!;
    if (shard.size === 0) continue;
    for (const key of shard.keys()) keys.push(key);
  }
  return keys.sort();
};

const merged = (
  before: readonly PartKey[],
  added: readonly PartKey[],
  gone: ReadonlySet<PartKey>,
): readonly PartKey[] => {
  const adding = [...added].sort();
  const keys: PartKey[] = [];
  let next = 0;
  for (const key of before) {
    if (!gone.has(key)) {
      for (; next < adding.length && adding[next]! < key; next += 1)
        keys.push(adding[next]!);
      keys.push(key);
    }
  }
  return next < adding.length ? keys.concat(adding.slice(next)) : keys;
};

const resolveListing = (
  listing: Listing,
  shards: Shards,
): readonly PartKey[] => {
  if (listing.known !== null) return listing.known;
  if (listing.merge !== undefined) {
    const resolved = listing.merge();
    listing.known = resolved;
    listing.merge = undefined;
    return resolved;
  }
  const resolved = sortedKeysOf(shards);
  listing.known = resolved;
  return resolved;
};

const listingAfter = (
  listing: Listing,
  added: readonly PartKey[],
  gone: ReadonlySet<PartKey>,
): Listing => {
  if (added.length === 0 && gone.size === 0) return listing;
  const before = listing.known;
  if (before === null) {
    // Drop any unresolved merge closure so superseded listings retain no prior key arrays.
    listing.merge = undefined;
    return { known: null };
  }
  return { known: null, merge: () => merged(before, added, gone) };
};

const STATE_LANDING = "the state landing";

export const namedLandings = (
  databases: Databases,
  held: Diagnostics["held"],
): Databases => ({
  open: (path) => {
    const database = databases.open(path);
    return {
      ...database,
      atomically: (work) => {
        held(STATE_LANDING, () => {
          database.atomically(work);
        });
      },
    };
  },
});

const take = async (
  files: Files,
  dir: string,
  holder: string,
): Promise<
  | { readonly kind: "locked"; readonly lock: Lock }
  | { readonly kind: "held"; readonly holder: string }
> => {
  const locking = await files.lock(lockPath(dir), holder);
  if (locking.kind === "locked") return locking;
  return { kind: "held", holder: locking.by === "" ? UNNAMED : locking.by };
};

const EMPTY_KEYS: readonly PartKey[] = [];

const writerOn = (
  database: Database,
  dir: string,
  lock: Lock,
  first: State,
  build: BuildId | null,
): Writer => {
  // Partition values into fixed copy-on-write shards so commits clone only
  // touched shards (~1/128th of keys) and old Docs never retain later values.
  const initialShards: Map<PartKey, Json>[] = Array.from(
    { length: SHARD_COUNT },
    () => new Map<PartKey, Json>(),
  );
  // Populated lazily per key on write, avoiding a full 20+ MB JSON.stringify pass at startup.
  const liveTexts = new Map<PartKey, string>();
  const byPrefix = new Map<string, Set<PartKey>>();
  const sortedByPrefix = new Map<string, readonly PartKey[]>();
  const sectionVersions = new Map<string, number>();
  for (const [key, value] of first.values) {
    initialShards[shardOf(key)]!.set(key, value);
    const prefix = parentPrefixOf(key);
    let bucket = byPrefix.get(prefix);
    if (bucket === undefined) {
      bucket = new Set<PartKey>();
      byPrefix.set(prefix, bucket);
    }
    bucket.add(key);
    bumpSections(sectionVersions, key);
  }
  let headShards: Shards = initialShards;

  const liveDirectKeys = (prefix: string): readonly PartKey[] => {
    const cached = sortedByPrefix.get(prefix);
    if (cached !== undefined) return cached;
    const bucket = byPrefix.get(prefix);
    if (bucket === undefined || bucket.size === 0) return EMPTY_KEYS;
    const sorted = [...bucket].sort();
    sortedByPrefix.set(prefix, sorted);
    return sorted;
  };

  const liveKeysWithPrefix = (prefix: string): readonly PartKey[] => {
    const slash = prefix.indexOf("/");
    if (
      slash >= 0 &&
      (sectionVersions.get(prefix.slice(0, slash + 1)) ?? 0) === 0
    )
      return EMPTY_KEYS;
    const out: PartKey[] = [];
    for (const [bucketPrefix, bucket] of byPrefix) {
      if (bucket.size === 0) continue;
      if (bucketPrefix.startsWith(prefix)) {
        for (const key of bucket) out.push(key);
      } else if (prefix.startsWith(bucketPrefix)) {
        for (const key of bucket) if (key.startsWith(prefix)) out.push(key);
      }
    }
    return out.length === 0 ? EMPTY_KEYS : out.sort();
  };

  let headDoc: Doc = null as unknown as Doc;
  const makeDoc = (revision: number, shards: Shards, listing: Listing): Doc => {
    const doc: Doc = {
      revision,
      part: (key) => shards[shardOf(key)]!.get(key) ?? null,
      keys: () => resolveListing(listing, shards),
    };
    prefixLookups.set(doc, (prefix) =>
      doc === headDoc
        ? liveDirectKeys(prefix)
        : doc
            .keys()
            .filter(
              (part) =>
                part.startsWith(prefix) && !part.includes("/", prefix.length),
            ),
    );
    prefixTreeLookups.set(doc, (prefix) =>
      doc === headDoc
        ? liveKeysWithPrefix(prefix)
        : doc.keys().filter((part) => part.startsWith(prefix)),
    );
    sectionLookups.set(doc, (section) =>
      doc === headDoc ? (sectionVersions.get(section) ?? 0) : null,
    );
    return doc;
  };

  let headListing: Listing = { known: null };
  headDoc = makeDoc(first.revision, headShards, headListing);
  let working: Doc | null = null;
  let pending: Pending[] = [];
  let flushing: Promise<void> | null = null;
  let closing: Promise<void> | null = null;
  const watchers = new Set<(doc: Doc) => void>();

  const headHas = (key: PartKey): boolean => headShards[shardOf(key)]!.has(key);

  const headGet = (key: PartKey): Json | undefined =>
    headShards[shardOf(key)]!.get(key);

  const existingText = (key: PartKey): string | undefined => {
    const known = liveTexts.get(key);
    if (known !== undefined) return known;
    const value = headGet(key);
    if (value === undefined) return undefined;
    const text = JSON.stringify(value);
    liveTexts.set(key, text);
    return text;
  };

  const flush = (): void => {
    flushing = null;
    const batch = pending;
    pending = [];
    const stagedValues = new Map<PartKey, Json | null>();
    const stagedTexts = new Map<PartKey, string | null>();
    const upserts = new Map<PartKey, string>();
    const deletes = new Set<PartKey>();
    const answered: Pending[] = [];

    const workingHas = (key: PartKey): boolean =>
      stagedValues.has(key) ? stagedValues.get(key) !== null : headHas(key);

    const workingText = (key: PartKey): string | undefined => {
      if (stagedTexts.has(key)) return stagedTexts.get(key) ?? undefined;
      return existingText(key);
    };

    const workingDoc: Doc = {
      revision: headDoc.revision,
      part: (key) =>
        stagedValues.has(key)
          ? (stagedValues.get(key) ?? null)
          : (headGet(key) ?? null),
      keys: () => {
        if (stagedValues.size === 0) return headDoc.keys();
        const added: PartKey[] = [];
        const gone = new Set<PartKey>();
        for (const [key, value] of stagedValues) {
          const had = headHas(key);
          if (value === null) {
            if (had) gone.add(key);
          } else if (!had) {
            added.push(key);
          }
        }
        return added.length === 0 && gone.size === 0
          ? headDoc.keys()
          : merged(headDoc.keys(), added, gone);
      },
    };
    prefixLookups.set(workingDoc, (prefix) => {
      const base = liveDirectKeys(prefix);
      if (stagedValues.size === 0) return base;
      const added: PartKey[] = [];
      const gone = new Set<PartKey>();
      for (const [key, value] of stagedValues) {
        if (parentPrefixOf(key) !== prefix) continue;
        const had = headHas(key);
        if (value === null) {
          if (had) gone.add(key);
        } else if (!had) {
          added.push(key);
        }
      }
      return added.length === 0 && gone.size === 0
        ? base
        : merged(base, added, gone);
    });
    working = workingDoc;
    for (const one of batch) {
      let staged:
        readonly (readonly [PartKey, Json | null, string | null])[] | null =
        null;
      try {
        const changes = one.change(workingDoc);
        const list: (readonly [PartKey, Json | null, string | null])[] = [];
        for (const [key, value] of changes)
          list.push([
            key,
            value,
            value === null ? null : JSON.stringify(value),
          ] as const);
        staged = list;
      } catch (error) {
        one.reject(error);
      }
      if (staged !== null) {
        for (const [key, value, text] of staged) {
          if (value === null || text === null) {
            if (workingHas(key)) {
              stagedValues.set(key, null);
              stagedTexts.set(key, null);
            }
            upserts.delete(key);
            if (headHas(key)) deletes.add(key);
          } else if (workingText(key) !== text) {
            stagedValues.set(key, value);
            stagedTexts.set(key, text);
            upserts.set(key, text);
            deletes.delete(key);
          }
        }
        answered.push(one);
      }
    }
    working = null;
    if (upserts.size === 0 && deletes.size === 0) {
      for (const one of answered) one.resolve(headDoc);
      return;
    }
    const revision = headDoc.revision + 1;
    try {
      land(database, { revision, build, upserts, deletes });
    } catch (error) {
      for (const one of answered) one.reject(error);
      return;
    }
    const added: PartKey[] = [];
    const nextShards: ReadonlyMap<PartKey, Json>[] = headShards.slice();
    const cloned = new Set<number>();
    const mutableShard = (idx: number): Map<PartKey, Json> => {
      if (!cloned.has(idx)) {
        const copy = new Map(headShards[idx]);
        nextShards[idx] = copy;
        cloned.add(idx);
        return copy;
      }
      return nextShards[idx] as Map<PartKey, Json>;
    };
    for (const [key, value] of stagedValues) {
      const idx = shardOf(key);
      const had = headShards[idx]!.has(key);
      bumpSections(sectionVersions, key);
      if (value === null) {
        if (had) {
          mutableShard(idx).delete(key);
          liveTexts.delete(key);
          const prefix = parentPrefixOf(key);
          const bucket = byPrefix.get(prefix);
          if (bucket !== undefined) {
            bucket.delete(key);
            if (bucket.size === 0) byPrefix.delete(prefix);
            sortedByPrefix.delete(prefix);
          }
        }
      } else {
        if (!had) {
          added.push(key);
          const prefix = parentPrefixOf(key);
          let bucket = byPrefix.get(prefix);
          if (bucket === undefined) {
            bucket = new Set<PartKey>();
            byPrefix.set(prefix, bucket);
          }
          bucket.add(key);
          sortedByPrefix.delete(prefix);
        }
        mutableShard(idx).set(key, value);
        const text = stagedTexts.get(key);
        if (text !== null && text !== undefined) liveTexts.set(key, text);
      }
    }
    const nextListing = listingAfter(headListing, added, deletes);
    const nextDoc = makeDoc(revision, nextShards, nextListing);
    headShards = nextShards;
    headListing = nextListing;
    headDoc = nextDoc;
    const broken: unknown[] = [];
    if (watchers.size > 0) {
      for (const heard of [...watchers]) {
        try {
          heard(headDoc);
        } catch (error) {
          broken.push(error);
        }
      }
    }
    for (const one of answered) {
      if (broken.length === 0) one.resolve(headDoc);
      else one.reject(broken[0]);
    }
  };

  const letGo = async (): Promise<void> => {
    while (flushing !== null) await flushing;
    watchers.clear();
    database.close();
    await lock.release();
  };

  return {
    doc: () => working ?? headDoc,
    commit: (change) => {
      if (closing !== null)
        return Promise.reject(new Error(`the writer of ${dir} let go of it`));
      return new Promise<Doc>((resolve, reject) => {
        pending.push({ change, resolve, reject });
        flushing ??= Promise.resolve().then(flush);
      });
    },
    watch: (heard, signal) => {
      if (signal.aborted) return;
      watchers.add(heard);
      signal.addEventListener(
        "abort",
        () => {
          watchers.delete(heard);
        },
        { once: true },
      );
    },
    close: () => {
      closing ??= letGo();
      return closing;
    },
  };
};

const unreadable = (path: string, why: string): DatabaseError =>
  new DatabaseError("unreadable", path, why);

const decoded = (path: string, stored: Stored): State => {
  const values = new Map<PartKey, Json>();
  for (const part of stored.parts) {
    const rawKey = part.key;
    if (!isValidPartKey(rawKey))
      throw unreadable(
        path,
        `it holds a part named ${JSON.stringify(rawKey)}, which is no part key`,
      );
    try {
      values.set(rawKey, JSON.parse(part.value) as Json);
    } catch {
      throw unreadable(path, `its part ${rawKey} is not JSON`);
    }
  }
  if (stored.build === null)
    return { revision: stored.revision, build: null, values };
  const build = BuildId.parse(stored.build);
  if (build.kind !== "id")
    throw unreadable(
      path,
      `it names ${JSON.stringify(stored.build)} as the build that wrote it`,
    );
  return { revision: stored.revision, build: build.id, values };
};

const isUnreadable = (error: unknown): boolean =>
  error instanceof DatabaseError && error.kind === "unreadable";

const loaded = (
  databases: Databases,
  path: string,
  read: (database: Database) => Readied,
): Load => {
  const database = databases.open(path);
  try {
    const found = read(database);
    if (found.kind === "newer") {
      database.close();
      return found;
    }
    return {
      kind: "loaded",
      live: { database, state: decoded(path, found.stored) },
    };
  } catch (error) {
    database.close();
    if (isUnreadable(error)) return { kind: "unreadable" };
    throw error;
  }
};

const isFile = async (files: Files, path: string): Promise<boolean> =>
  (await files.kind(path)).kind === "file";

type KeptCopy = { readonly slot: string; readonly build: BuildId };

const newestFirst = (one: KeptCopy, other: KeptCopy): number => {
  if (newerBuild(one.build, other.build)) return -1;
  return newerBuild(other.build, one.build) ? 1 : 0;
};

const keptCopies = async (
  files: Files,
  dir: string,
): Promise<readonly KeptCopy[]> => {
  const found: KeptCopy[] = [];
  for (const slot of await files.list(dir)) {
    const name = slot.slice(dir.length + 1);
    const parsed = BuildId.parse(name.slice(BEFORE_SLOT.length));
    if (
      name.startsWith(BEFORE_SLOT) &&
      parsed.kind === "id" &&
      (await isFile(files, databasePath(slot)))
    )
      found.push({ slot, build: parsed.id });
  }
  return found.sort(newestFirst);
};

type Fallen =
  | {
      readonly kind: "fallen";
      readonly started: Started;
      readonly live: Live | null;
    }
  | { readonly kind: "newer"; readonly version: number };

const readOpened = <T>(
  databases: Databases,
  path: string,
  read: (database: Database) => T,
): T | null => {
  const database = databases.open(path);
  try {
    return read(database);
  } catch (error) {
    if (isUnreadable(error)) return null;
    throw error;
  } finally {
    database.close();
  }
};

const removedDatabase = async (files: Files, dir: string): Promise<void> => {
  for (const name of DATABASE_FILES) await files.remove(`${dir}/${name}`);
};

const fallenBack = async (
  place: Place,
  dir: string,
  kept: readonly KeptCopy[],
  climbing: Climbing,
): Promise<Fallen> => {
  for (const { slot, build } of kept) {
    const standing = readOpened(
      place.databases,
      databasePath(slot),
      (database) => {
        const found = climbing.standing(database);
        if (found.kind !== "newer") database.copyTo(databasePath(dir));
        return found;
      },
    );
    if (standing?.kind === "newer") return standing;
    if (standing !== null) {
      const copied = loaded(place.databases, databasePath(dir), climbing.read);
      if (copied.kind === "loaded")
        return {
          kind: "fallen",
          started: { kind: "before", build, slot },
          live: copied.live,
        };
    }
    await removedDatabase(place.files, dir);
  }
  return { kind: "fallen", started: { kind: "empty" }, live: null };
};

export const moveDatabase = async (
  files: Files,
  from: string,
  to: string,
): Promise<readonly string[]> => {
  const names: string[] = [];
  for (const name of DATABASE_FILES)
    if ((await files.kind(`${from}/${name}`)).kind !== "missing")
      names.push(name);
  await files.writePrivate(databasePath(to), new Uint8Array());
  const moved: string[] = [];
  try {
    for (const name of names) {
      await files.rename(`${from}/${name}`, `${to}/${name}`);
      moved.push(name);
    }
  } catch (error) {
    for (const name of moved.reverse())
      await files.rename(`${to}/${name}`, `${from}/${name}`);
    throw error;
  }
  return names;
};

const setAside = async (
  place: Place,
  dir: string,
): Promise<{
  readonly folder: string;
  readonly documents: readonly string[];
}> => {
  const folder = await asideFolder(place.files, dir, place.clock.now());
  const documents = await moveDatabase(place.files, dir, folder);
  await place.files.flushFolder(dir);
  return { folder, documents };
};

const LANDING = "keeping-before";

type Before = { readonly build: BuildId; readonly revision: number };

const beforeIn = (database: Database, writing: Writing): Before | null => {
  const written = writtenIn(database);
  const wrote = BuildId.parse(written?.build ?? "");
  return writing.kind === "build" &&
    written !== null &&
    wrote.kind === "id" &&
    newerBuild(writing.build, wrote.id)
    ? { build: wrote.id, revision: written.revision }
    : null;
};

type KeptResult = {
  readonly kept: Kept;
  readonly state: State;
};

const decodedIn =
  (path: string) =>
  (database: Database): State =>
    decoded(path, storedIn(database));

const KEEPING = "keeping-";

const clearedLandings = async (files: Files, dir: string): Promise<void> => {
  for (const one of await files.list(dir))
    if (one.slice(dir.length + 1).startsWith(KEEPING)) await files.remove(one);
};

const keptBefore = async (
  place: Place,
  dir: string,
  writing: Writing,
): Promise<KeptResult | null> => {
  const path = databasePath(dir);
  if (!(await isFile(place.files, path))) return null;
  await clearedLandings(place.files, dir);
  const slotCheck = readOpened(place.databases, path, (database) =>
    beforeIn(database, writing),
  );
  if (slotCheck === null) return null;
  const before = slotCheck;
  const slot = beforeSlotOf(dir, before.build);
  const kept = (await isFile(place.files, databasePath(slot)))
    ? readOpened(place.databases, databasePath(slot), writtenIn)
    : null;
  if (kept !== null && kept.revision >= before.revision) return null;
  const landing = `${dir}/${LANDING}`;
  const copied = readOpened(place.databases, path, (database) => {
    database.copyTo(databasePath(landing));
    return true;
  });
  const landed =
    copied === null
      ? null
      : readOpened(
          place.databases,
          databasePath(landing),
          decodedIn(databasePath(landing)),
        );
  if (landed === null) {
    await place.files.remove(landing);
    if (readOpened(place.databases, path, decodedIn(path)) === null)
      return null;
  }
  if (landed?.build !== before.build || landed.revision !== before.revision) {
    await place.files.remove(landing);
    throw new Error(
      `the copy of ${path} kept for build ${before.build} does not read back as it was written, so this build does not start over it`,
    );
  }
  await place.files.flushFolder(landing);
  await place.files.remove(slot);
  await place.files.rename(landing, slot);
  await place.files.flushFolder(dir);
  return { kept: { build: before.build, slot }, state: landed };
};

const prunedBefore = async (
  files: Files,
  dir: string,
  writing: Writing,
  live: Live,
): Promise<void> => {
  const before = live.state.build;
  if (
    writing.kind !== "build" ||
    before === null ||
    !newerBuild(writing.build, before)
  )
    return;
  const slot = beforeSlotOf(dir, before);
  for (const other of await files.list(dir))
    if (other !== slot && other.slice(dir.length + 1).startsWith(BEFORE_SLOT))
      await files.remove(other);
};

type Begun =
  | {
      readonly kind: "begun";
      readonly live: Live | null;
      readonly fellBack: FellBack | null;
      readonly imported: Imported | null;
    }
  | { readonly kind: "newer"; readonly version: number };

const hasJournal = async (files: Files, dir: string): Promise<boolean> => {
  for (const name of DATABASE_FILES)
    if (
      name !== DATABASE &&
      (await files.kind(`${dir}/${name}`)).kind !== "missing"
    )
      return true;
  return false;
};

const withoutDatabase = async (
  place: Place,
  dir: string,
  writing: Writing,
  climbing: Climbing,
): Promise<Begun> => {
  if (await hasJournal(place.files, dir)) await setAside(place, dir);
  const kept = await keptCopies(place.files, dir);
  if (kept.length > 0) {
    const fallen = await fallenBack(place, dir, kept, climbing);
    if (fallen.kind === "newer") return fallen;
    return {
      kind: "begun",
      live: fallen.live,
      fellBack: {
        lost: { kind: "missing", folder: dir },
        started: fallen.started,
      },
      imported: null,
    };
  }
  const old = await readOld(place.files, dir);
  if (old.kind === "unreadable")
    return {
      kind: "begun",
      live: null,
      fellBack: null,
      imported: { kind: "unreadable", documents: old.documents },
    };
  if (old.kind === "read") {
    const importing = `${databasePath(dir)}${IMPORTING}`;
    for (const name of DATABASE_FILES)
      await place.files.remove(
        `${dir}/${name.replace(DATABASE, `${DATABASE}${IMPORTING}`)}`,
      );
    const made = loaded(place.databases, importing, climbing.read);
    if (made.kind !== "loaded")
      throw new Error(`${importing} was made new and does not read`);
    land(made.live.database, {
      revision: old.old.revision,
      build: writtenAs(writing),
      upserts: new Map(
        [...old.old.values].map(([key, value]) => [key, JSON.stringify(value)]),
      ),
      deletes: new Set(),
    });
    made.live.database.close();
    await place.files.rename(importing, databasePath(dir));
    await place.files.flushFolder(dir);
    const found = loaded(place.databases, databasePath(dir), climbing.read);
    if (found.kind !== "loaded")
      throw new Error(`${databasePath(dir)} does not read after the import`);
    return {
      kind: "begun",
      live: found.live,
      fellBack: null,
      imported: {
        kind: "imported",
        document: old.old.document,
        revision: found.live.state.revision,
        parts: found.live.state.values.size,
      },
    };
  }
  return { kind: "begun", live: null, fellBack: null, imported: null };
};

const loadedWithReuse = (
  databases: Databases,
  path: string,
  read: (database: Database) => Readied,
  prepare: ((database: Database) => Standing) | null,
  reused: State | null,
): Load => {
  const database = databases.open(path);
  try {
    if (prepare !== null && reused !== null) {
      const standing = prepare(database);
      if (standing.kind === "newer") {
        database.close();
        return standing;
      }
      if (standing.kind === "current") {
        const doc = writtenIn(database);
        if (
          doc !== null &&
          doc.revision === reused.revision &&
          doc.build === reused.build
        ) {
          return { kind: "loaded", live: { database, state: reused } };
        }
      }
    }
    const found = read(database);
    if (found.kind === "newer") {
      database.close();
      return found;
    }
    return {
      kind: "loaded",
      live: { database, state: decoded(path, found.stored) },
    };
  } catch (error) {
    database.close();
    if (isUnreadable(error)) return { kind: "unreadable" };
    throw error;
  }
};

const begun = async (
  place: Place,
  dir: string,
  writing: Writing,
  climbing: Climbing,
  prepare: ((database: Database) => Standing) | null,
  reused: State | null,
): Promise<Begun> => {
  const path = databasePath(dir);
  if (!(await isFile(place.files, path)))
    return withoutDatabase(place, dir, writing, climbing);
  const found = loadedWithReuse(
    place.databases,
    path,
    climbing.read,
    prepare,
    reused,
  );
  if (found.kind === "newer") return found;
  if (found.kind === "loaded")
    return { kind: "begun", live: found.live, fellBack: null, imported: null };
  const aside = await setAside(place, dir);
  const fallen = await fallenBack(
    place,
    dir,
    await keptCopies(place.files, dir),
    climbing,
  );
  if (fallen.kind === "newer") return fallen;
  return {
    kind: "begun",
    live: fallen.live,
    fellBack: {
      lost: { kind: "unreadable", ...aside },
      started: fallen.started,
    },
    imported: null,
  };
};

type Recorded =
  | { readonly kind: "read"; readonly build: string | null }
  | { readonly kind: "unread" };

const recordedBuild = async (
  place: Pick<World, "files" | "databases">,
  dir: string,
): Promise<Recorded> => {
  const path = databasePath(dir);
  if (!(await isFile(place.files, path))) return { kind: "unread" };
  const database = place.databases.open(path);
  try {
    return { kind: "read", build: writtenIn(database)?.build ?? null };
  } catch (error) {
    if (error instanceof DatabaseError) return { kind: "unread" };
    throw error;
  } finally {
    database.close();
  }
};

const newerBuildIn = async (
  place: Place,
  dir: string,
  writing: Writing,
): Promise<BuildId | null> => {
  if (writing.kind !== "build" || writing.over === "any") return null;
  const recorded = await recordedBuild(place, dir);
  if (recorded.kind === "unread") {
    const [newest] = await keptCopies(place.files, dir);
    return newest !== undefined && newerBuild(newest.build, writing.build)
      ? newest.build
      : null;
  }
  const wrote = BuildId.parse(recorded.build ?? "");
  return wrote.kind === "id" && newerBuild(wrote.id, writing.build)
    ? wrote.id
    : null;
};

const opening = async (
  place: Place,
  dir: string,
  lock: Lock,
  writing: Writing,
  steps: readonly Step[],
): Promise<Opened> => {
  // Recovery sets aside what this build cannot read, so a newer build's data is refused before it.
  const ahead = await newerBuildIn(place, dir, writing);
  if (ahead !== null) return { kind: "newer-build", build: ahead };
  const keeping = await keptBefore(place, dir, writing);
  const climbing: Climbing = {
    read: readiedThrough(steps),
    standing: standingThrough(steps),
  };
  const start = await begun(
    place,
    dir,
    writing,
    climbing,
    keeping === null ? null : preparedThrough(steps),
    keeping?.state ?? null,
  );
  if (start.kind === "newer") return start;
  let live = start.live;
  if (live === null) {
    const found = loaded(place.databases, databasePath(dir), climbing.read);
    if (found.kind !== "loaded")
      throw new Error(
        `${databasePath(dir)} was made new and still does not read`,
      );
    live = found.live;
  }
  await place.files.flushFolder(dir);
  await prunedBefore(place.files, dir, writing, live);
  return {
    kind: "opened",
    writer: writerOn(live.database, dir, lock, live.state, writtenAs(writing)),
    fellBack: start.fellBack,
    kept: keeping?.kept.build === live.state.build ? keeping.kept : null,
    imported: start.imported,
  };
};

export const writtenByNewer = (state: string, version: number): string =>
  `${state} was written by a newer daemon (state version ${version})`;

export const lastUsedWith = (data: BuildId, ours: BuildId): string =>
  `your gardens were last used with Tend ${buildCalled(data)}, and this copy is the older ${buildCalled(ours)}. Update Tend to open them`;

const openAs = async (
  place: Place,
  dir: string,
  holder: string,
  writing: Writing,
  steps: readonly Step[],
): Promise<Opened> => {
  const taken = await take(place.files, dir, holder);
  if (taken.kind === "held") return taken;
  try {
    const answer = await opening(place, dir, taken.lock, writing, steps);
    if (answer.kind !== "opened") await taken.lock.release();
    return answer;
  } catch (error) {
    await taken.lock.release();
    throw error;
  }
};

export const openWriter = (
  place: Place,
  dir: string,
  holder: string,
): Promise<Opened> => openAs(place, dir, holder, { kind: "unnamed" }, STEPS);

export const openBuildWriterThrough =
  (steps: readonly Step[]) =>
  (
    place: Place,
    dir: string,
    holder: string,
    build: BuildId,
  ): Promise<Opened> =>
    openAs(place, dir, holder, { kind: "build", build, over: "older" }, steps);

export const openBuildWriter = openBuildWriterThrough(STEPS);

// The machine you sit at chooses a linked daemon's build, so there an older one may follow a newer one.
export const openLinkedWriter = (
  place: Place,
  dir: string,
  holder: string,
  build: BuildId,
): Promise<Opened> =>
  openAs(place, dir, holder, { kind: "build", build, over: "any" }, STEPS);

export const readState = async (
  place: Pick<World, "files" | "databases">,
  dir: string,
): Promise<State | null> => {
  if (!(await isFile(place.files, databasePath(dir)))) return null;
  const found = loaded(place.databases, databasePath(dir), inspected);
  if (found.kind !== "loaded") return null;
  found.live.database.close();
  return found.live.state;
};

// Also reads a database in a later format, as long as it still names its build.
export const dataBuild = async (
  place: Pick<World, "files" | "databases">,
  dir: string,
): Promise<string | null> => {
  const recorded = await recordedBuild(place, dir);
  return recorded.kind === "read" ? recorded.build : null;
};

export type Copied =
  | { readonly kind: "copied"; readonly files: number }
  | { readonly kind: "unreadable" };

const MOST_BYTES = 1 << 30;

const copiedFiles = async (
  files: Files,
  from: string,
  to: string,
  skipped: ReadonlySet<string>,
): Promise<number> => {
  const kind = await files.kind(from);
  if (kind.kind === "folder") {
    let copied = 0;
    for (const one of await files.list(from))
      copied += await copiedFiles(
        files,
        one,
        `${to}/${one.slice(from.length + 1)}`,
        skipped,
      );
    return copied;
  }
  if (kind.kind !== "file" || skipped.has(from)) return 0;
  const copied = await files.copyPrivate(from, to, MOST_BYTES);
  if (copied.kind === "over")
    throw new Error(`${from} is over ${copied.most} bytes`);
  return 1;
};

export const copiedState = async (
  place: Pick<World, "files" | "databases">,
  from: string,
  to: string,
): Promise<Copied> => {
  const skipped = new Set([
    lockPath(from),
    ...DATABASE_FILES.map((name) => `${from}/${name}`),
  ]);
  const copied = await copiedFiles(place.files, from, to, skipped);
  if (!(await isFile(place.files, databasePath(from))))
    return { kind: "copied", files: copied };
  const live = place.databases.open(databasePath(from));
  try {
    live.copyTo(databasePath(to));
  } catch (error) {
    if (isUnreadable(error)) return { kind: "unreadable" };
    throw error;
  } finally {
    live.close();
  }
  return { kind: "copied", files: copied + 1 };
};

export const keptWords = (kept: Kept): string =>
  `Kept the state document written by build ${kept.build} as ${kept.slot}; bun run rollback:local returns to it.`;

const startedWords = (started: Started): string => {
  if (started.kind === "before")
    return `started on the copy written by build ${started.build}, kept in ${started.slot}, instead; everything done after that copy was made is gone`;
  return "started on an empty document instead, as no older copy could be read";
};

const lostWords = (lost: Lost): string => {
  if (lost.kind === "unreadable")
    return `Set aside the state that could not be read (${lost.documents.join(", ")}) in ${lost.folder}`;
  return `Found no state document in ${lost.folder}, though it has held one before`;
};

export const fellBackWords = (fell: FellBack): string =>
  `${lostWords(fell.lost)}, and ${startedWords(fell.started)}.`;

export const importedWords = (imported: Imported, dir: string): string => {
  if (imported.kind === "imported")
    return `Brought ${imported.document} (revision ${imported.revision}, ${imported.parts} parts) into ${databasePath(dir)}; the old files stay beside it, untouched, as the backup.`;
  return `Found ${imported.documents.join(", ")} in ${dir} but could not read any of them, so nothing was brought into ${DATABASE}; they stay where they are, and the state starts empty.`;
};
