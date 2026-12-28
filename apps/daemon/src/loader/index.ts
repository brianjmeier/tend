import type {
  At,
  FolderNames,
  FolderRefusal,
} from "../../../../packages/protocol/src/index";
import {
  folderOf,
  nameOf,
  nowAt,
  sleep,
  thrownWords,
  type World,
} from "../../../../packages/world/src/index";
import type { ToolkitId } from "../../../../packages/tend/src/ids";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import {
  entries,
  entryName,
  foldersOf,
  holdsCode,
  loadRegistry,
  type CameFrom,
  type Folder,
  type Registry,
} from "../registry/index";
import { serially } from "../scope/serial";
import { POINTER_TEXT } from "./sdk";

export type FolderState =
  | {
      readonly folder: Folder;
      readonly kind: "current";
      readonly notes: readonly string[];
      readonly refused: readonly FolderRefusal[];
    }
  | { readonly folder: Folder; readonly kind: "refused"; readonly why: string };

export type FolderLine = FolderState & {
  readonly holds: FolderNames;
  readonly toolkits: readonly ToolkitId[];
};

export type CodeState = {
  readonly kind: "current" | "building" | "refused";
  readonly since: At;
  readonly folders: readonly FolderLine[];
};

type Kept = {
  readonly kind: CodeState["kind"];
  readonly since: At;
  readonly folders: readonly FolderState[];
};

type Served = {
  readonly registry: Registry;
  readonly from: CameFrom;
  readonly modules: ReadonlyMap<string, unknown>;
};

export type LoadReport = {
  readonly folders: readonly FolderState[];
  hash(path: string): string | null;
};

export type Code = {
  now(): Registry;
  shipped(): Registry;
  state(): CodeState;
  watch(heard: (registry: Registry) => void, signal: AbortSignal): void;
  watchLoads(heard: (load: LoadReport) => void, signal: AbortSignal): void;
  reread(): Promise<void>;
};

export type BuiltEntry =
  | {
      readonly kind: "built";
      readonly module: unknown;
      readonly needs: readonly string[];
    }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly needs: readonly string[];
    };

type Built =
  | {
      readonly kind: "built";
      readonly entries: ReadonlyMap<string, BuiltEntry>;
      readonly dependencies?: readonly string[];
      // Every path in the folder the build read, when it knows them all.
      readonly reads?: readonly string[];
      readonly notes: readonly string[];
    }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly dependencies?: readonly string[];
    };

export type Build = (
  folder: Folder,
  entries: readonly string[],
  signal: AbortSignal,
) => Promise<Built>;

export type Loaded =
  | { readonly kind: "loaded"; readonly code: Code }
  | { readonly kind: "refused"; readonly why: string };

export const BEAT_MS = 1_000;

export const WHOLE_BEATS = 10;

type FingerprintEntry = {
  readonly stamp: string;
  readonly hash: bigint | number | null;
};

type Fingerprint = ReadonlyMap<string, FingerprintEntry>;

type Watched = (path: string) => boolean;

type Joined = {
  readonly watched: Watched;
  readonly dependencies: readonly string[];
  readonly served: Served;
  readonly alone: Served;
  readonly folders: readonly FolderState[];
};

type Attempt =
  | { readonly kind: "joined"; readonly joined: Joined }
  | {
      readonly kind: "refused";
      readonly why: string;
      readonly dependencies?: readonly string[];
    }
  | { readonly kind: "cancelled" };

const SKIPPED = /^(\.|node_modules$|target$|dist$)/;

const READ_BATCH = 64;

export const codeFilesIn = async (
  files: World["files"],
  folder: string,
  links?: Set<string>,
  watched?: Watched,
): Promise<readonly string[]> => {
  const walk = async (at: string): Promise<readonly string[]> => {
    if (watched?.(at) === false) return [];
    const listed = await files.list(at).catch(() => [] as readonly string[]);
    const nested = await Promise.all(
      listed.map(async (path): Promise<readonly string[]> => {
        if (SKIPPED.test(nameOf(path))) return [];
        const kind = await files.kind(path).then(
          (one) => one.kind,
          () => "missing" as const,
        );
        if (kind === "folder") return walk(path);
        if (kind === "symlink") links?.add(path);
        return kind === "file" || kind === "symlink" ? [path] : [];
      }),
    );
    return nested.flat();
  };
  return walk(folder);
};

const needsEagerHash = (folder: string, path: string): boolean => {
  if (!path.startsWith(`${folder}/`)) return true;
  const rel = path.slice(folder.length + 1);
  return (
    rel === "tsconfig.json" ||
    rel.startsWith("toolkits/") ||
    rel.startsWith("roles/") ||
    rel.startsWith("tools/")
  );
};

const fingerprintOf = async (
  files: World["files"],
  folder: string,
  before: Fingerprint,
  dependencies: readonly string[],
  watched: Watched | undefined,
  eagerHashAll = true,
): Promise<Fingerprint> => {
  const found = new Map<string, FingerprintEntry>();
  const links = new Set(dependencies);
  const paths = [
    ...(await codeFilesIn(files, folder, links, watched)),
    ...dependencies,
  ];
  const read = async (path: string): Promise<void> => {
    const modified = await files.stamp(path);
    if (modified === null) return;
    // Retargeting a link can change relative imports even for identical bytes.
    const target = links.has(path) ? await files.canonicalize(path) : null;
    const stamp =
      target === null ? modified : JSON.stringify([modified, target]);
    const was = before.get(path);
    if (was !== undefined && was.stamp === stamp) {
      found.set(path, was);
      return;
    }
    if (!eagerHashAll && was === undefined && !needsEagerHash(folder, path)) {
      found.set(path, { stamp, hash: null });
      return;
    }
    found.set(path, {
      stamp,
      hash: Bun.hash(
        await files.read(path),
        target === null ? 0 : Bun.hash(target),
      ),
    });
  };
  for (let start = 0; start < paths.length; start += READ_BATCH) {
    await Promise.all(
      paths
        .slice(start, start + READ_BATCH)
        .map((path) => read(path).catch(() => {})),
    );
  }
  return found;
};

const fingerprintPaths = async (
  files: World["files"],
  paths: readonly string[],
  before: Fingerprint,
): Promise<Fingerprint> => {
  const found = new Map<string, FingerprintEntry>();
  const read = async (path: string): Promise<void> => {
    const modified = await files.stamp(path);
    if (modified === null) return;
    const target = await files.canonicalize(path);
    const stamp = JSON.stringify([modified, target]);
    const was = before.get(path);
    found.set(
      path,
      was !== undefined && was.stamp === stamp
        ? was
        : {
            stamp,
            hash: Bun.hash(await files.read(path), Bun.hash(target)),
          },
    );
  };
  for (let start = 0; start < paths.length; start += READ_BATCH) {
    await Promise.all(
      paths
        .slice(start, start + READ_BATCH)
        .map((path) => read(path).catch(() => {})),
    );
  }
  return found;
};

const sameEntry = (
  one: FingerprintEntry,
  other: FingerprintEntry | undefined,
): boolean => {
  if (other === undefined) return false;
  if (one.hash !== null && other.hash !== null) return one.hash === other.hash;
  return one.hash === other.hash && one.stamp === other.stamp;
};

const same = (one: Fingerprint, other: Fingerprint): boolean => {
  if (one.size !== other.size) return false;
  for (const [path, entry] of one)
    if (!sameEntry(entry, other.get(path))) return false;
  return true;
};

const untouched = (one: Fingerprint, other: Fingerprint): boolean => {
  if (one.size !== other.size) return false;
  for (const [path, { stamp }] of one)
    if (other.get(path)?.stamp !== stamp) return false;
  return true;
};

const unwalked = async (
  files: World["files"],
  path: string,
): Promise<Fingerprint> => {
  const kind = await files.kind(path).then(
    (found) => found.kind,
    () => "unread",
  );
  return new Map([[path, { stamp: kind, hash: Bun.hash(kind) }]]);
};

const readIn = async (
  files: World["files"],
  folder: Folder,
  before: Fingerprint,
  dependencies: readonly string[],
  watched: Watched | undefined,
  eagerHashAll = true,
): Promise<Fingerprint> => {
  const walked =
    folder.kind === "shipped" ||
    (await holdsCode(files, folder.path).catch(() => false));
  return walked
    ? fingerprintOf(
        files,
        folder.path,
        before,
        folder.kind === "shipped" ? dependencies : [],
        watched,
        eagerHashAll,
      )
    : unwalked(files, folder.path);
};

const fingerprintIn = async (
  files: World["files"],
  folders: readonly string[],
  before: Fingerprint,
  dependencies: readonly string[],
  watched?: Watched,
  eagerHashAll = true,
): Promise<Fingerprint> => {
  const found = new Map<string, FingerprintEntry>();
  const parts = await Promise.all(
    foldersOf(folders).map((folder) =>
      readIn(files, folder, before, dependencies, watched, eagerHashAll),
    ),
  );
  for (const part of parts)
    for (const [path, one] of part) found.set(path, one);
  return found;
};

const POINTER_HASH = Bun.hash(new TextEncoder().encode(POINTER_TEXT));

const withPlacedPointers = (
  before: Fingerprint,
  after: Fingerprint,
  folders: readonly string[],
): Fingerprint => {
  const placed = foldersOf(folders).flatMap((folder) => {
    const path = `${folder.path}/tsconfig.json`;
    const one = after.get(path);
    return folder.kind === "yours" &&
      !before.has(path) &&
      one?.hash === POINTER_HASH
      ? [[path, one] as const]
      : [];
  });
  return new Map([...before, ...placed]);
};

const TENDS_OWN = [".tend", "tsconfig.json"];

const holdsNothingOfYours = async (
  files: World["files"],
  path: string,
): Promise<boolean> =>
  (await files.kind(path)).kind === "folder" &&
  (await files.list(path)).every((one) => TENDS_OWN.includes(nameOf(one)));

const readiedAnyway = async (
  files: World["files"],
  build: Build,
  folder: Folder,
  why: string,
  signal: AbortSignal,
): Promise<Built> => {
  if (
    folder.kind === "yours" &&
    (await holdsNothingOfYours(files, folder.path))
  )
    await build(folder, [], signal);
  return { kind: "refused", why };
};

const builtIn = async (
  files: World["files"],
  build: Build,
  folder: Folder,
  signal: AbortSignal,
): Promise<Built> => {
  try {
    const listed = await entries(files, folder).catch((error: unknown) =>
      thrownWords(error),
    );
    if (typeof listed === "string")
      return await readiedAnyway(files, build, folder, listed, signal);
    return await build(folder, listed, signal);
  } catch (error) {
    return { kind: "refused", why: thrownWords(error) };
  }
};

type Joining =
  | {
      readonly kind: "loaded";
      readonly served: Served;
      readonly refused: readonly FolderRefusal[];
    }
  | { readonly kind: "refused"; readonly why: string };

export const KEPT = "the last version that loaded runs until this one does";

const brokenIn = (
  built: Extract<Built, { readonly kind: "built" }>,
): string | null => {
  const broken = [...built.entries].find(
    ([, entry]) => entry.kind === "refused",
  );
  return broken === undefined || broken[1].kind !== "refused"
    ? null
    : `${broken[0]}: ${broken[1].why}`;
};

const buildRefusals = (
  folder: Folder,
  built: Extract<Built, { readonly kind: "built" }>,
): Map<string, string> => {
  const refused = new Map(
    [...built.entries].flatMap(([path, entry]) =>
      entry.kind === "refused" ? [[path, entry] as const] : [],
    ),
  );
  return new Map(
    [...refused].map(([path, entry]) => {
      const needed = entry.needs.find((one) => refused.has(one));
      return [
        path,
        needed === undefined
          ? entry.why
          : `imports ${entryName(folder.path, needed)}, which is refused`,
      ];
    }),
  );
};

const joinedWith = async (
  files: World["files"],
  before: ReadonlyMap<string, unknown>,
  folder: Folder,
  built: Built,
  folders: readonly string[],
  provided: readonly Toolkit[],
  kept: ReadonlyMap<string, unknown>,
): Promise<Joining> => {
  if (built.kind === "refused") return built;
  const broken = folder.kind === "shipped" ? brokenIn(built) : null;
  if (broken !== null) return { kind: "refused", why: broken };
  const modules = new Map([
    ...before,
    ...[...built.entries].flatMap(([path, entry]) =>
      entry.kind === "built" ? [[path, entry.module] as const] : [],
    ),
  ]);
  const failing = buildRefusals(folder, built);
  const swapped = new Map<string, string>();
  const held = new Set<string>();
  const settle = async (): Promise<Joining> => {
    const load = async (path: string): Promise<unknown> => {
      const why = failing.get(path);
      if (why !== undefined) throw new Error(why);
      return modules.get(path) ?? null;
    };
    const loaded = await loadRegistry(files, load, folders, provided);
    if (loaded.kind === "refused") return loaded;
    const refused = new Map(loaded.refused.map((one) => [one.entry, one]));
    const own = loaded.refused.filter(
      (one) =>
        one.needs === null &&
        !held.has(one.entry) &&
        kept.has(one.entry) &&
        !swapped.has(one.entry),
    );
    const toolkits = own.filter((one) => one.name.startsWith("toolkits/"));
    const swaps = toolkits.length > 0 ? toolkits : own;
    for (const one of swaps) {
      swapped.set(one.entry, one.why);
      failing.delete(one.entry);
      modules.set(one.entry, kept.get(one.entry));
    }
    const needing = [...built.entries].flatMap(([path, entry]) => {
      const needed = entry.needs
        .map((one) => refused.get(one))
        .find((one) => one !== undefined);
      return refused.has(path) || held.has(path) || needed === undefined
        ? []
        : [[path, `imports ${needed.name}, which is refused`] as const];
    });
    for (const [path, why] of needing) {
      failing.set(path, why);
      held.add(path);
    }
    if (swaps.length > 0 || needing.length > 0) return settle();
    const running = [...swapped]
      .filter(([path]) => !refused.has(path))
      .map(([path, why]) => ({
        entry: path,
        name: entryName(folder.path, path),
        why: `${why.replace(/\.$/, "")}; ${KEPT}`,
      }));
    const listed = [
      ...loaded.refused.map((one) => ({
        ...one,
        why: swapped.get(one.entry) ?? one.why,
      })),
      ...running,
    ]
      .filter((one) => one.entry.startsWith(`${folder.path}/`))
      .sort((a, b) => a.entry.localeCompare(b.entry));
    const served = new Map([...modules].filter(([path]) => !refused.has(path)));
    return {
      kind: "loaded",
      served: { registry: loaded.registry, from: loaded.from, modules: served },
      refused: listed.map(({ name, why }) => ({ name, why })),
    };
  };
  try {
    return await settle();
  } catch (error) {
    return { kind: "refused", why: thrownWords(error) };
  }
};

const notesOf = (built: Built): readonly string[] =>
  built.kind === "built" ? built.notes : [];

const ENTRY_FOLDERS = ["toolkits", "roles", "tools"];

const NON_ASCII = /[^\x00-\x7f]/;

// A disk may answer to another spelling of a name than the one it lists.
const spelled = (path: string): string =>
  NON_ASCII.test(path)
    ? path.normalize("NFC").toLowerCase()
    : path.toLowerCase();

const watchedOf = (
  builds: readonly { readonly folder: Folder; readonly built: Built }[],
  folders: readonly FolderState[],
): Watched => {
  const whole: string[] = [];
  const alone = new Set<string>();
  for (const [at, { folder, built }] of builds.entries()) {
    const state = folders[at];
    const reads =
      built.kind === "built" &&
      state?.kind === "current" &&
      state.refused.length === 0
        ? built.reads
        : undefined;
    const root = spelled(folder.path);
    if (reads === undefined) whole.push(root);
    else if (folder.kind === "yours" || reads.length > 0) {
      alone.add(root);
      whole.push(...ENTRY_FOLDERS.map((name) => `${root}/${name}`));
      for (const path of reads.map(spelled))
        for (
          let up = folderOf(path);
          up.startsWith(`${root}/`);
          up = folderOf(up)
        )
          alone.add(up);
    }
  }
  return (path) => {
    const at = spelled(path);
    return (
      alone.has(at) ||
      whole.some((one) => at === one || at.startsWith(`${one}/`))
    );
  };
};

const attempt = async (
  files: World["files"],
  build: Build,
  paths: readonly string[],
  provided: readonly Toolkit[],
  kept: ReadonlyMap<string, unknown>,
  signal: AbortSignal,
): Promise<Attempt> => {
  const builds: { readonly folder: Folder; readonly built: Built }[] = [];
  for (const folder of foldersOf(paths)) {
    builds.push({ folder, built: await builtIn(files, build, folder, signal) });
    if (signal.aborted) return { kind: "cancelled" };
  }
  const [shipped, ...yours] = builds;
  if (shipped === undefined)
    return { kind: "refused", why: "the daemon was given no code folder" };
  let joined = await joinedWith(
    files,
    new Map(),
    shipped.folder,
    shipped.built,
    [shipped.folder.path],
    provided,
    kept,
  );
  if (joined.kind === "refused")
    return { ...joined, dependencies: shipped.built.dependencies };
  const alone = joined.served;
  const joinedPaths = [shipped.folder.path];
  const folders: FolderState[] = [
    {
      folder: shipped.folder,
      kind: "current",
      notes: notesOf(shipped.built),
      refused: [],
    },
  ];
  for (const { folder, built } of yours) {
    const tried = await joinedWith(
      files,
      joined.served.modules,
      folder,
      built,
      [...joinedPaths, folder.path],
      provided,
      kept,
    );
    if (tried.kind === "refused")
      folders.push({ folder, kind: "refused", why: tried.why });
    if (tried.kind === "loaded") {
      joined = tried;
      joinedPaths.push(folder.path);
      folders.push({
        folder,
        kind: "current",
        notes: notesOf(built),
        refused: tried.refused,
      });
    }
  }
  return {
    kind: "joined",
    joined: {
      served: joined.served,
      alone,
      folders,
      watched: watchedOf(builds, folders),
      dependencies: shipped.built.dependencies ?? [],
    },
  };
};

const kindOf = (folders: readonly FolderState[]): "current" | "refused" =>
  folders.every((folder) => folder.kind === "current") ? "current" : "refused";

const shippedRefused = (
  before: readonly FolderState[],
  paths: readonly string[],
  why: string,
): readonly FolderState[] =>
  foldersOf(paths).map((folder): FolderState => {
    if (folder.kind === "shipped") return { folder, kind: "refused", why };
    return (
      before.find((one) => one.folder.path === folder.path) ?? {
        folder,
        kind: "refused",
        why: `${folder.path} is joined once the shipped code builds`,
      }
    );
  });

const sameList = (one: readonly string[], other: readonly string[]): boolean =>
  one.length === other.length && one.every((path, at) => other[at] === path);

type Settled = {
  readonly paths: readonly string[];
  readonly tried: Attempt;
  readonly read: Fingerprint;
};

const settled = async (
  files: World["files"],
  build: Build,
  asking: () => Promise<readonly string[]>,
  provided: readonly Toolkit[],
  signal: AbortSignal,
): Promise<Settled> => {
  let paths = await asking();
  let read = await fingerprintIn(files, paths, new Map(), [], undefined, false);
  let tried = await attempt(files, build, paths, provided, new Map(), signal);
  let now = await asking();
  while (tried.kind === "joined" && !sameList(now, paths)) {
    paths = now;
    read = await fingerprintIn(files, paths, read, [], undefined, false);
    tried = await attempt(files, build, paths, provided, new Map(), signal);
    now = await asking();
  }
  return { paths, tried, read };
};

export const loadCode = async (
  world: Pick<World, "files" | "clock">,
  build: Build,
  asking: () => Promise<readonly string[]>,
  provided: readonly Toolkit[],
  signal: AbortSignal,
): Promise<Loaded> => {
  const settling = await settled(world.files, build, asking, provided, signal);
  const first = settling.tried;
  if (first.kind === "cancelled")
    return {
      kind: "refused",
      why: "the daemon stopped before its code was loaded",
    };
  if (first.kind === "refused") return first;
  let asked = settling.paths;
  let dependencies = first.joined.dependencies;
  let watched: Watched | null = first.joined.watched;
  const after = await fingerprintIn(
    world.files,
    asked,
    settling.read,
    [],
    watched,
    false,
  );
  const nearBefore = new Map(
    [...settling.read].filter(
      ([path]) => watched!(folderOf(path)) || watched!(path),
    ),
  );
  const depEntries =
    dependencies.length === 0
      ? new Map<string, FingerprintEntry>()
      : await fingerprintPaths(world.files, dependencies, after);
  const initialSeen = new Map<string, FingerprintEntry>([
    ...settling.read,
    ...after,
    ...depEntries,
  ]);
  for (const [path] of nearBefore) {
    if (!after.has(path) && !depEntries.has(path)) initialSeen.delete(path);
  }
  let seen: Fingerprint = initialSeen;
  let current = first.joined.served;
  let alone = first.joined.alone;
  let running = asked;
  let folders = first.joined.folders;
  let state: Kept = {
    kind: kindOf(folders),
    since: nowAt(world.clock),
    folders,
  };
  let near: Fingerprint | null = null;
  let stale = !same(after, withPlacedPointers(nearBefore, after, asked));
  const hearing = new Set<(registry: Registry) => void>();
  const loads = new Set<(load: LoadReport) => void>();
  const report = (files: Fingerprint): LoadReport => ({
    folders,
    hash: (path) => files.get(path)?.hash?.toString() ?? null,
  });
  let last = report(seen);

  const announce = (files: Fingerprint): void => {
    last = report(files);
    for (const heard of loads) heard(last);
  };

  const serve = (served: Served, paths: readonly string[]): void => {
    current = served;
    running = paths;
    for (const heard of [...hearing]) heard(current.registry);
  };

  const rebuild = async (
    paths: readonly string[],
    files: Fingerprint,
  ): Promise<void> => {
    const was = state;
    state = { kind: "building", since: nowAt(world.clock), folders };
    const next = await attempt(
      world.files,
      build,
      paths,
      provided,
      current.modules,
      signal,
    );
    if (next.kind === "cancelled") return;
    const after = await fingerprintIn(world.files, paths, files, dependencies);
    seen = withPlacedPointers(files, after, paths);
    if (!untouched(after, seen)) stale = true;
    if (!sameList(await asking(), paths)) {
      state = was;
      stale = true;
      return;
    }
    if (next.kind === "refused") {
      // A failed build may have discovered a previously missing import.
      // Watch it while the last successful registry keeps serving.
      dependencies = next.dependencies ?? dependencies;
      watched = null;
      folders = shippedRefused(folders, paths, next.why);
      state = { kind: "refused", since: nowAt(world.clock), folders };
      announce(seen);
      if (!running.every((path) => paths.includes(path)))
        serve(alone, running.slice(0, 1));
      return;
    }
    if (!sameList(dependencies, next.joined.dependencies)) {
      dependencies = next.joined.dependencies;
      stale = true;
    }
    watched = next.joined.watched;
    folders = next.joined.folders;
    state = { kind: kindOf(folders), since: nowAt(world.clock), folders };
    announce(seen);
    if (state.kind === "refused" && sameList(paths, running)) return;
    alone = next.joined.alone;
    serve(next.joined.served, paths);
  };

  const looking = serially();

  const beat = (): Promise<boolean> =>
    sleep(world.clock, BEAT_MS, signal).then(
      () => true,
      () => false,
    );

  const nearIn = (all: Fingerprint, of: Watched): Fingerprint => {
    const outside = new Set(dependencies);
    return new Map(
      [...all].filter(
        ([path]) => of(folderOf(path)) || of(path) || outside.has(path),
      ),
    );
  };

  const look = async (whole: boolean): Promise<void> => {
    const paths = await asking();
    let before = seen;
    if (!whole && !stale && watched !== null && sameList(paths, asked)) {
      near ??= nearIn(seen, watched);
      const now = await fingerprintIn(
        world.files,
        paths,
        near,
        dependencies,
        watched,
      );
      if (same(now, near)) {
        near = now;
        return;
      }
      before = new Map([...seen, ...now]);
    }
    near = null;
    const now = await fingerprintIn(world.files, paths, before, dependencies);
    const changed = stale || !sameList(paths, asked) || !same(now, seen);
    stale = false;
    seen = now;
    asked = paths;
    if (!signal.aborted && changed) await rebuild(paths, now);
  };

  // A look begun before a save must not end after the save's own look and bring the old files back.
  const fresh = (): Promise<void> => looking(() => look(true));

  const beats = async (): Promise<void> => {
    for (let at = 1; await beat(); at += 1)
      await looking(() => look(at % WHOLE_BEATS === 0));
  };
  void beats().catch((error: unknown) => {
    folders = folders.map(({ folder }): FolderState => ({
      folder,
      kind: "refused",
      why: `the loader stopped: ${thrownWords(error)}`,
    }));
    state = { kind: "refused", since: nowAt(world.clock), folders };
    announce(seen);
  });

  return {
    kind: "loaded",
    code: {
      now: () => current.registry,
      shipped: () => alone.registry,
      state: () => ({
        ...state,
        folders: state.folders.map((line): FolderLine => {
          const came = current.from(line.folder.path);
          const noted =
            line.kind === "current"
              ? { ...line, notes: [...line.notes, ...came.notes] }
              : line;
          return { ...noted, holds: came.names, toolkits: came.toolkits };
        }),
      }),
      reread: fresh,
      watchLoads: (heard, until) => {
        if (until.aborted) return;
        loads.add(heard);
        until.addEventListener("abort", () => loads.delete(heard), {
          once: true,
        });
        heard(last);
      },
      watch: (heard, until) => {
        if (until.aborted) return;
        hearing.add(heard);
        until.addEventListener("abort", () => hearing.delete(heard), {
          once: true,
        });
      },
    },
  };
};
