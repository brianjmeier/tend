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
import { isPartKey, parsePartKey, type PartKey } from "./key";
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
  buildThatWrote,
  inspected,
  land,
  readiedThrough,
  standingThrough,
  STEPS,
  type Readied,
  type Standing,
  type Step,
  type Stored,
} from "./store";

export { isPartKey, isSegment, parsePartKey, type PartKey } from "./key";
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

type Held = {
  readonly doc: Doc;
  readonly values: ReadonlyMap<PartKey, Json>;
  readonly texts: ReadonlyMap<PartKey, string>;
  readonly listing: Listing;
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

type Listing = {
  known: readonly PartKey[] | null;
  readonly list: () => readonly PartKey[];
};

const listed = (listing: Listing): readonly PartKey[] => {
  listing.known ??= listing.list();
  return listing.known;
};

const sortedOf = (values: ReadonlyMap<PartKey, Json>): Listing => ({
  known: null,
  list: () => [...values.keys()].sort(),
});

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

const listingAfter = (
  held: Held,
  values: ReadonlyMap<PartKey, Json>,
  added: readonly PartKey[],
  gone: ReadonlySet<PartKey>,
): Listing => {
  if (added.length === 0 && gone.size === 0) return held.listing;
  const before = held.listing.known;
  return before === null
    ? sortedOf(values)
    : { known: null, list: () => merged(before, added, gone) };
};

const docOf = (
  revision: number,
  values: ReadonlyMap<PartKey, Json>,
  listing: Listing,
): Doc => ({
  revision,
  part: (key) => values.get(key) ?? null,
  keys: () => listed(listing),
});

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

const initialTexts = (
  values: ReadonlyMap<PartKey, Json>,
): ReadonlyMap<PartKey, string> => {
  const texts = new Map<PartKey, string>();
  for (const [key, value] of values) texts.set(key, JSON.stringify(value));
  return texts;
};

const writerOn = (
  database: Database,
  dir: string,
  lock: Lock,
  first: State,
  build: BuildId | null,
): Writer => {
  const firstListing = sortedOf(first.values);
  let held: Held = {
    doc: docOf(first.revision, first.values, firstListing),
    values: first.values,
    texts: initialTexts(first.values),
    listing: firstListing,
  };
  let working: Doc | null = null;
  let pending: Pending[] = [];
  let flushing: Promise<void> | null = null;
  let closing: Promise<void> | null = null;
  const watchers = new Set<(doc: Doc) => void>();

  const flush = (): void => {
    flushing = null;
    const batch = pending;
    pending = [];
    let values: Map<PartKey, Json> | null = null;
    let texts: Map<PartKey, string> | null = null;
    const ensureMutable = (): {
      readonly values: Map<PartKey, Json>;
      readonly texts: Map<PartKey, string>;
    } => {
      if (values === null || texts === null) {
        values = new Map(held.values);
        texts = new Map(held.texts);
      }
      return { values, texts };
    };
    const upserts = new Map<PartKey, string>();
    const deletes = new Set<PartKey>();
    const answered: Pending[] = [];
    working = {
      revision: held.doc.revision,
      part: (key) => (values ?? held.values).get(key) ?? null,
      keys: () =>
        values === null ? listed(held.listing) : [...values.keys()].sort(),
    };
    for (const one of batch) {
      let staged:
        readonly (readonly [PartKey, Json | null, string | null])[] | null =
        null;
      try {
        const changes = one.change(working);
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
            const current = values ?? held.values;
            if (current.has(key)) {
              const mutable = ensureMutable();
              mutable.values.delete(key);
              mutable.texts.delete(key);
            }
            upserts.delete(key);
            if (held.values.has(key)) deletes.add(key);
          } else {
            const currentTexts = texts ?? held.texts;
            if (currentTexts.get(key) !== text) {
              const mutable = ensureMutable();
              mutable.values.set(key, value);
              mutable.texts.set(key, text);
              upserts.set(key, text);
              deletes.delete(key);
            }
          }
        }
        answered.push(one);
      }
    }
    working = null;
    if (upserts.size === 0 && deletes.size === 0) {
      for (const one of answered) one.resolve(held.doc);
      return;
    }
    const revision = held.doc.revision + 1;
    try {
      land(database, { revision, build, upserts, deletes });
    } catch (error) {
      for (const one of answered) one.reject(error);
      return;
    }
    const nextValues = values ?? held.values;
    const nextTexts = texts ?? held.texts;
    const added: PartKey[] = [];
    for (const key of upserts.keys()) {
      if (!held.values.has(key)) added.push(key);
    }
    const listing = listingAfter(held, nextValues, added, deletes);
    held = {
      doc: docOf(revision, nextValues, listing),
      values: nextValues,
      texts: nextTexts,
      listing,
    };
    const broken: unknown[] = [];
    if (watchers.size > 0) {
      for (const heard of [...watchers]) {
        try {
          heard(held.doc);
        } catch (error) {
          broken.push(error);
        }
      }
    }
    for (const one of answered) {
      if (broken.length === 0) one.resolve(held.doc);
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
    doc: () => working ?? held.doc,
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
    const key = parsePartKey(part.key);
    if (!isPartKey(key))
      throw unreadable(
        path,
        `it holds a part named ${JSON.stringify(part.key)}, which is no part key`,
      );
    try {
      values.set(key, JSON.parse(part.value) as Json);
    } catch {
      throw unreadable(path, `its part ${key} is not JSON`);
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

const standingOf = (
  databases: Databases,
  path: string,
  climbing: Climbing,
): Standing | null => {
  const database = databases.open(path);
  try {
    return climbing.standing(database);
  } catch (error) {
    if (isUnreadable(error)) return null;
    throw error;
  } finally {
    database.close();
  }
};

const copiedIn = (
  databases: Databases,
  slot: string,
  dir: string,
  climbing: Climbing,
): Standing | null => {
  const database = databases.open(databasePath(slot));
  try {
    const standing = climbing.standing(database);
    if (standing.kind !== "newer") database.copyTo(databasePath(dir));
    return standing;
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
    const standing = copiedIn(place.databases, slot, dir, climbing);
    if (standing?.kind === "newer") return standing;
    const copied =
      standing === null
        ? null
        : loaded(place.databases, databasePath(dir), climbing.read);
    if (copied?.kind === "loaded")
      return {
        kind: "fallen",
        started: { kind: "before", build, slot },
        live: copied.live,
      };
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

const KEEPING = "keeping-";

const landingOf = (dir: string, build: BuildId): string =>
  `${dir}/${KEEPING}${BEFORE_SLOT}${build}`;

// A copy is made before its database climbs, so once the climb has committed the copy is whole.
const settledLandings = async (
  place: Place,
  dir: string,
  climbing: Climbing,
): Promise<void> => {
  if ((await place.files.kind(dir)).kind !== "folder") return;
  const landings = (await place.files.list(dir)).filter((one) =>
    one.slice(dir.length + 1).startsWith(KEEPING),
  );
  if (landings.length === 0) return;
  const recorded = await recordedBuild(place, dir);
  const climbedFrom =
    recorded.kind === "read" &&
    standingOf(place.databases, databasePath(dir), climbing)?.kind === "current"
      ? recorded.build
      : null;
  for (const landing of landings) {
    const build = BuildId.parse(
      landing.slice(dir.length + 1 + KEEPING.length + BEFORE_SLOT.length),
    );
    const slot =
      build.kind === "id" && build.id === climbedFrom
        ? beforeSlotOf(dir, build.id)
        : null;
    if (slot !== null && !(await isFile(place.files, databasePath(slot))))
      await place.files.rename(landing, slot);
    else await place.files.remove(landing);
  }
  await place.files.flushFolder(dir);
};

// The copy an older build can return to is taken before its database climbs to this build's state version.
const keptFirst =
  (dir: string, writing: Writing) =>
  (database: Database): void => {
    if (writing.kind !== "build") return;
    const wrote = BuildId.parse(buildThatWrote(database) ?? "");
    if (wrote.kind === "id" && newerBuild(writing.build, wrote.id))
      database.copyTo(databasePath(landingOf(dir, wrote.id)));
  };

const keptBefore = async (
  files: Files,
  dir: string,
  writing: Writing,
  live: Live,
): Promise<Kept | null> => {
  const before = live.state.build;
  if (
    writing.kind !== "build" ||
    before === null ||
    !newerBuild(writing.build, before)
  )
    return null;
  const slot = beforeSlotOf(dir, before);
  const isKeptAlready = await isFile(files, databasePath(slot));
  if (!isKeptAlready) {
    const landing = landingOf(dir, before);
    if (!(await isFile(files, databasePath(landing))))
      live.database.copyTo(databasePath(landing));
    await files.remove(slot);
    await files.rename(landing, slot);
    await files.flushFolder(dir);
  }
  for (const other of await files.list(dir)) {
    if (other !== slot && other.slice(dir.length + 1).startsWith(BEFORE_SLOT))
      await files.remove(other);
  }
  return isKeptAlready ? null : { build: before, slot };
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

const begun = async (
  place: Place,
  dir: string,
  writing: Writing,
  climbing: Climbing,
): Promise<Begun> => {
  const path = databasePath(dir);
  if (!(await isFile(place.files, path)))
    return withoutDatabase(place, dir, writing, climbing);
  const found = loaded(place.databases, path, climbing.read);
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
    return { kind: "read", build: buildThatWrote(database) };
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
  const climbing: Climbing = {
    read: readiedThrough(steps, keptFirst(dir, writing)),
    standing: standingThrough(steps),
  };
  await settledLandings(place, dir, climbing);
  try {
    const start = await begun(place, dir, writing, climbing);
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
    const kept = await keptBefore(place.files, dir, writing, live);
    return {
      kind: "opened",
      writer: writerOn(
        live.database,
        dir,
        lock,
        live.state,
        writtenAs(writing),
      ),
      fellBack: start.fellBack,
      kept,
      imported: start.imported,
    };
  } finally {
    await settledLandings(place, dir, climbing);
  }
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

export const openersThrough = (steps: readonly Step[]) => ({
  openWriter: (place: Place, dir: string, holder: string): Promise<Opened> =>
    openAs(place, dir, holder, { kind: "unnamed" }, steps),
  openBuildWriter: (
    place: Place,
    dir: string,
    holder: string,
    build: BuildId,
  ): Promise<Opened> =>
    openAs(place, dir, holder, { kind: "build", build, over: "older" }, steps),
  // The machine you sit at chooses a linked daemon's build, so there an older one may follow a newer one.
  openLinkedWriter: (
    place: Place,
    dir: string,
    holder: string,
    build: BuildId,
  ): Promise<Opened> =>
    openAs(place, dir, holder, { kind: "build", build, over: "any" }, steps),
});

export const { openWriter, openBuildWriter, openLinkedWriter } =
  openersThrough(STEPS);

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
