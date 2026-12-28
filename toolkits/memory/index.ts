import {
  actsFor,
  askedOn,
  decodedOr,
  decodeWith,
  defineToolkit,
  doneAll,
  flag,
  getTendy,
  handedOn,
  hexOf,
  list,
  refused,
  standsIn,
  struct,
  tendyAbove,
  succeeded,
  text,
  union,
  whole,
  type Answer,
  type Decoder,
  type Json,
  type Roster,
  type RosterEntry,
  type Tend,
  type TendyId,
} from "tend";

import { distancesFrom, rosterById } from "./focus";

import {
  ABOUT_AT_MOST,
  PATHS_AT_MOST,
  PATH_AT_MOST,
  validPath,
  validTopic,
} from "./limits";
export { ABOUT_AT_MOST } from "./limits";
const WORDS_AT_MOST = 2000;
export const KEPT_AT_MOST = 100;
export const IN_FULL = 12;
export const LISTED_AT_MOST = 40;
const CHANGED_AT_MOST = 300;

const SHOWN_EVERY_MS = 60_000;

// Starting git holds up everything else Tend does, so a snapshot reads only so many worktrees at once.
const WORKTREES_AT_ONCE = 8;

type Memory = {
  readonly id: string;
  readonly garden: string;
  readonly keeper: string;
  readonly about: string;
  readonly words: string;
  readonly paths: readonly string[];
  readonly at: number;
};

const memory = struct<Memory>({
  id: text,
  garden: text,
  keeper: text,
  about: text,
  words: text,
  paths: list(text),
  at: whole,
});

const kept = struct<{ readonly memories: readonly Memory[] }>({
  memories: list(memory),
});

const GARDEN = "garden ";

const keyOf = (garden: string): string => `${GARDEN}${garden}`;

const decodedMemories = new WeakMap<object, readonly Memory[]>();

const memoriesIn = (raw: Json | null): readonly Memory[] => {
  if (raw === null || typeof raw !== "object") return [];
  const cached = decodedMemories.get(raw);
  if (cached !== undefined) return cached;
  const decoded = decodedOr(kept, raw, { memories: [] }).memories;
  decodedMemories.set(raw, decoded);
  return decoded;
};

const memoryJson = (one: Memory): Json => ({ ...one, paths: [...one.paths] });

const memoriesJson = (memories: readonly Memory[]): Json => ({
  memories: memories.map(memoryJson),
});

const newestKept = (memories: readonly Memory[]): readonly Memory[] =>
  [...memories].sort((one, other) => one.at - other.at).slice(-KEPT_AT_MOST);

// A garden that ended keeps its memories under its own id; a mark says which garden it rose into, and a read follows the marks to the nearest garden still on the roster. Nothing moves when a Tendy ends, so ends that run together lose nothing, and a mark written on one machine is read with the memories of every other.
const ROSE = "rose ";

type Rose = { readonly garden: string; readonly into: string };

const rose = struct<Rose>({ garden: text, into: text });

const into = struct<{ readonly into: string } | null>({ into: text });

const roseInto = (raw: Json | null): string | null =>
  decodedOr(into, raw, null)?.into ?? null;

type KeptGarden = {
  readonly key: string;
  readonly memories: readonly Memory[];
};

type GardensHere = {
  readonly gardens: readonly KeptGarden[];
  readonly roseKeys: ReadonlySet<string>;
};

const gardensHere = async (tend: Tend): Promise<GardensHere> => {
  const keys = await tend.store.keys();
  const gardenKeys: string[] = [];
  const roseKeys = new Set<string>();
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    if (key.startsWith(GARDEN)) gardenKeys.push(key);
    else if (key.startsWith(ROSE)) roseKeys.add(key);
  }
  const gardens = await Promise.all(
    gardenKeys.map(async (key) => ({
      key,
      memories: memoriesIn(await tend.store.get(key)),
    })),
  );
  return { gardens, roseKeys };
};

type KeptHere = {
  readonly gardens: readonly KeptGarden[];
  readonly rose: readonly Rose[];
};

const keptHere = async (tend: Tend): Promise<KeptHere> => {
  const { gardens, roseKeys } = await gardensHere(tend);
  const roseList = [...roseKeys];
  const risen = await Promise.all(
    roseList.map(async (key): Promise<Rose[]> => {
      const target = roseInto(await tend.store.get(key));
      return target === null
        ? []
        : [{ garden: key.slice(ROSE.length), into: target }];
    }),
  );
  return { gardens, rose: risen.flat() };
};

const lengthOf = (said: string): number => [...said].length;

const nameIn = (
  byId: ReadonlyMap<TendyId, RosterEntry>,
  garden: string,
): string => byId.get(garden as TendyId)?.name ?? garden;

const KEPT_BY_A_TENDY =
  "a memory is kept by a Tendy, in its own garden: the person, a supervisor and a toolkit's own hand keep none";

const keepRefusal = (
  about: string,
  said: string,
  paths: readonly string[],
): string | null => {
  if (!validTopic(about))
    return `about is what the memory is about, 1 to ${ABOUT_AT_MOST} characters on one line, read wherever the memory is too far to read whole`;
  if (lengthOf(said) > WORDS_AT_MOST)
    return `words are at most ${WORDS_AT_MOST} characters, and these have ${lengthOf(said)}: keep what the next reader needs`;
  if (paths.length > PATHS_AT_MOST)
    return `a memory names at most ${PATHS_AT_MOST} paths, and this one names ${paths.length}: name the folders instead`;
  const wrong = paths.find((path) => !validPath(path));
  return wrong === undefined
    ? null
    : `each path is a path in the repository, relative to its root, 1 to ${PATH_AT_MOST} characters on one line, and ${JSON.stringify(wrong)} is not one`;
};

// Opaque IDs retain their individual receipts. An ordered producer retains
// just its latest answer. The number permanently retires earlier requests.
type Receipt = {
  readonly digest: string;
  readonly kept: string;
  readonly fell: number;
};
const fields = { digest: text, kept: text, fell: whole };
const receipt = struct<Receipt>(fields);
const latest = struct<Receipt & { readonly sequence: number }>({
  ...fields,
  sequence: whole,
});

type Operation = {
  readonly key: string;
  readonly sequence: number | null;
  readonly digest: string;
};

const operationFor = async (
  tend: Tend,
  garden: TendyId,
  id: string,
  topic: string,
  words: string,
  paths: readonly string[],
): Promise<Operation | null> => {
  const ordered =
    /^seq\/([a-zA-Z0-9][a-zA-Z0-9._:-]{0,63})\/([1-9][0-9]{0,15})$/.exec(id);
  if (!ordered && !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/.test(id)) return null;
  const sequence = ordered ? Number(ordered[2]) : null;
  if (sequence !== null && !Number.isSafeInteger(sequence)) return null;
  const key = ordered
    ? JSON.stringify(["stream", 1, garden, ordered[1]])
    : JSON.stringify(["keep", 1, garden, id]);
  // Keep the original opaque ID encoding byte-for-byte.
  const bound = JSON.stringify(
    sequence === null
      ? [key, topic, words, paths]
      : [key, sequence, topic, words, paths],
  );
  const digest = await tend.world.crypto.digest(
    new TextEncoder().encode(bound),
  );
  return { key, sequence, digest: hexOf(digest) };
};

// Only a null answer permits an append. Decide inside the transaction so
// concurrent callers see earlier staged changes to the same stream.
const originalAnswer = (
  raw: Json | null,
  operation: Operation,
): Answer | null => {
  const { sequence, digest } = operation;
  if (raw === null)
    return sequence === null || sequence === 1
      ? null
      : refused("invalid", "A new memory stream must start at 1.");
  const read = decodeWith<Receipt & { readonly sequence?: number }>(
    sequence === null ? receipt : latest,
    raw,
  );
  if (
    read.kind === "refused" ||
    !read.value.kept ||
    read.value.fell > 1 ||
    !/^[a-f0-9]{64}$/.test(read.value.digest) ||
    (sequence !== null && !read.value.sequence)
  )
    return refused(
      "invalid",
      "The saved memory receipt is unreadable. Nothing was changed.",
    );
  if (sequence !== null && read.value.sequence !== undefined) {
    const last = read.value.sequence;
    if (sequence === last + 1) return null;
    if (sequence < last)
      return refused(
        "invalid",
        "This memory operation has been retired. Nothing was changed.",
      );
    if (sequence > last)
      return refused(
        "invalid",
        `The next memory operation must be ${last + 1}.`,
      );
  }
  if (read.value.digest !== digest)
    return refused(
      "invalid",
      "This operationId was already used for different memory input in this garden. Use a new ID for a new memory.",
    );
  return doneAll({ kept: read.value.kept, fell: read.value.fell });
};

const keep = async (
  tend: Tend,
  about: string,
  said: string,
  paths: readonly string[],
  operationId?: string,
): Promise<Answer> => {
  const caller = tend.caller;
  if (caller.kind !== "tendy") return refused("denied", KEPT_BY_A_TENDY);
  const wrong = keepRefusal(about, said, paths);
  if (wrong !== null) return refused("invalid", `${wrong}: nothing was kept`);
  const garden = caller.who.tendy;
  const key = keyOf(garden);
  const topic = about.trim();
  const touching = [...new Set(paths.map((path) => path.trim()))];
  const operation =
    operationId === undefined
      ? null
      : await operationFor(tend, garden, operationId, topic, said, touching);
  if (operationId !== undefined && !operation)
    return refused(
      "invalid",
      "Use an opaque operationId of 1 to 128 characters or seq/<stream>/<number> with a 1 to 64 character stream and a positive decimal integer without leading zeros. Names start with an ASCII letter or digit and may also contain dots, underscores, colons and hyphens.",
    );
  const keeper = getTendy(tend.roster(), garden)?.name ?? garden;
  const result: { answer?: Answer } = {};
  const written = await tend.store.transact((stored) => {
    const changes = new Map<string, Json>();
    if (operation) {
      const previous = originalAnswer(stored.get(operation.key), operation);
      if (previous !== null) {
        result.answer = previous;
        return changes;
      }
    }

    const raw = stored.get(key);
    const read = raw === null ? null : decodeWith(kept, raw);
    if (
      read?.kind === "refused" ||
      (read && read.value.memories.length > KEPT_AT_MOST)
    ) {
      result.answer = refused(
        "invalid",
        "The saved memories are unreadable. Nothing was changed.",
      );
      return changes;
    }
    const was = read?.value.memories ?? [];
    const one: Memory = {
      id: tend.world.ids.mint(),
      garden,
      keeper,
      about: topic,
      words: said,
      paths: touching,
      at: tend.world.clock.now(),
    };
    const now = newestKept([...was, one]);
    if (!now.includes(one)) {
      result.answer = refused(
        "invalid",
        "The garden already holds newer memories. Check the machine clock before retrying.",
      );
      return changes;
    }
    const fell = was.length + 1 - now.length;
    changes.set(key, memoriesJson(now));
    if (operation)
      changes.set(operation.key, {
        ...(operation.sequence === null
          ? {}
          : { sequence: operation.sequence }),
        digest: operation.digest,
        kept: one.id,
        fell,
      });
    result.answer = doneAll({ kept: one.id, fell });
    return changes;
  });
  if (written.kind !== "written" || !result.answer)
    return refused(
      "gone",
      "The call ended without confirming whether the memory was kept.",
    );
  return result.answer;
};

const findMemoryHere = async (
  tend: Tend,
  id: string,
  skipKey: string | null,
): Promise<{ readonly key: string; readonly one: Memory } | undefined> => {
  const keys = await tend.store.keys();
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    if (!key.startsWith(GARDEN) || key === skipKey) continue;
    const one = memoriesIn(await tend.store.get(key)).find(
      (item) => item.id === id,
    );
    if (one !== undefined) return { key, one };
  }
  return undefined;
};

const forget = async (tend: Tend, id: string): Promise<Answer> => {
  const caller = tend.caller;
  let ownKey: string | null = null;
  let found: { readonly key: string; readonly one: Memory } | undefined;
  if (caller.kind === "tendy") {
    ownKey = keyOf(caller.who.tendy);
    const own = memoriesIn(await tend.store.get(ownKey)).find(
      (item) => item.id === id,
    );
    if (own !== undefined) found = { key: ownKey, one: own };
  }
  if (found === undefined) found = await findMemoryHere(tend, id, ownKey);
  if (found === undefined)
    return refused(
      { kind: "unknown", closest: [] },
      `no memory ${id} is kept on ${tend.machine}, where this call ran: a Tendy's memories are kept where its own calls run, and nothing was forgotten`,
    );
  const may =
    caller.kind === "person" ||
    (caller.kind === "tendy" && caller.who.tendy === found.one.garden);
  if (!may)
    return refused(
      "denied",
      "a memory is forgotten by the Tendy that kept it, or by the person: nothing was forgotten",
    );
  const written = await tend.store.update(found.key, (raw) => {
    const left = memoriesIn(raw).filter((one) => one.id !== id);
    return left.length === 0 ? null : memoriesJson(left);
  });
  return written.kind === "written"
    ? doneAll({ forgotten: id })
    : refused("gone", "this call ended before the memory was forgotten");
};

const READ_HERE = "memory.readHere";

type Work =
  | {
      readonly kind: "worktree";
      readonly remote: string;
      readonly branch: string;
      readonly paths: readonly string[];
      readonly cut: boolean;
    }
  | { readonly kind: "none" }
  | { readonly kind: "unread"; readonly why: string };

type Working = { readonly tendy: string; readonly work: Work };

const work = union<Work>({
  worktree: { remote: text, branch: text, paths: list(text), cut: flag },
  none: {},
  unread: { why: text },
});

type MemoriesThere = {
  readonly memories: readonly Memory[];
  readonly rose: readonly Rose[];
};

const memoriesThere = struct<MemoriesThere>({
  memories: list(memory),
  rose: list(rose),
});

type WorkingThere = { readonly working: readonly Working[] };

const workingThere = struct<WorkingThere>({
  working: list(struct<Working>({ tendy: text, work })),
});

const lines = (bytes: Uint8Array): readonly string[] =>
  new TextDecoder()
    .decode(bytes)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

type Said =
  | { readonly kind: "said"; readonly lines: readonly string[] }
  | { readonly kind: "failed"; readonly why: string };

const saidWhy = (stderr: readonly string[]): string =>
  stderr.length === 0 ? "it said nothing" : stderr.join(" ");

const git = async (
  tend: Tend,
  folder: string,
  args: readonly string[],
): Promise<Said> => {
  const output = await tend.world.processes.run(
    {
      program: "git",
      args: ["-C", folder, ...args],
      cwd: folder,
      env: handedOn(tend.world.env, ["PATH", "HOME"]),
      stdin: new Uint8Array(),
    },
    tend.signal,
  );
  if (succeeded(output)) return { kind: "said", lines: lines(output.stdout) };
  return {
    kind: "failed",
    why: `git ${args[0]} in ${folder} failed: ${saidWhy(lines(output.stderr))}`,
  };
};

const failedOf = (said: readonly Said[]): string | null => {
  const failed = said.find((one) => one.kind === "failed");
  return failed === undefined || failed.kind !== "failed" ? null : failed.why;
};

const linesOf = (said: Said): readonly string[] =>
  said.kind === "said" ? said.lines : [];

const DEFAULT_BRANCHES = [
  "refs/remotes/origin-head",
  "refs/remotes/origin/HEAD",
];

const changedIn = async (tend: Tend, folder: string): Promise<Said> => {
  const named = await git(tend, folder, [
    "for-each-ref",
    "--format=%(refname)",
    ...DEFAULT_BRANCHES,
  ]);
  if (named.kind === "failed") return named;
  const base = named.lines[0];
  return base === undefined
    ? {
        kind: "failed",
        why: `the clone behind ${folder} names no default branch of origin, so what changed there cannot be told`,
      }
    : git(tend, folder, ["diff", "--name-only", "--merge-base", base]);
};

// What a Tendy works on is read from its worktree at the time of the read, never written by an agent: the branch, where it pushes, and the paths it changed since it left the default branch, uncommitted changes and files git does not track yet included.
const workOfPath = async (tend: Tend, worktree: string): Promise<Work> => {
  const said = await Promise.all([
    git(tend, worktree, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(tend, worktree, ["remote", "get-url", "origin"]),
    changedIn(tend, worktree),
    git(tend, worktree, ["ls-files", "--others", "--exclude-standard"]),
  ]);
  const failed = failedOf(said);
  if (failed !== null) return { kind: "unread", why: failed };
  const [branch, remote, changed, untracked] = said.map(linesOf);
  const [branchName, remoteUrl] = [branch![0], remote![0]];
  if (branchName === undefined || remoteUrl === undefined)
    return {
      kind: "unread",
      why: `git in ${worktree} named no branch or no origin`,
    };
  const paths = [...new Set([...changed!, ...untracked!])];
  return {
    kind: "worktree",
    remote: remoteUrl,
    branch: branchName,
    paths: paths.slice(0, CHANGED_AT_MOST),
    cut: paths.length > CHANGED_AT_MOST,
  };
};

const workingHere = async (
  tend: Tend,
  ids: readonly string[],
  roster: Roster = tend.roster(),
): Promise<readonly Working[]> => {
  const wanted = new Set(ids);
  const local = roster.entries.filter(
    (entry) => entry.machine === tend.machine && wanted.has(entry.id),
  );
  const results = new Array<Working>(local.length);
  const worktrees: { readonly index: number; readonly entry: RosterEntry }[] =
    [];
  for (let i = 0; i < local.length; i += 1) {
    const entry = local[i]!;
    if (entry.worktree === null)
      results[i] = { tendy: entry.id, work: { kind: "none" } };
    else worktrees.push({ index: i, entry });
  }
  const byPath = new Map<string, Promise<Work>>();
  const workFor = (path: string): Promise<Work> => {
    let pending = byPath.get(path);
    if (pending === undefined) {
      pending = workOfPath(tend, path);
      byPath.set(path, pending);
    }
    return pending;
  };
  let next = 0;
  const reads = async (): Promise<void> => {
    while (next < worktrees.length && !tend.signal.aborted) {
      const current = worktrees[next]!;
      next += 1;
      results[current.index] = {
        tendy: current.entry.id,
        work: await workFor(current.entry.worktree!),
      };
    }
  };
  await Promise.all(Array.from({ length: WORKTREES_AT_ONCE }, reads));
  return results.filter((one): one is Working => one !== undefined);
};

const workJson = (one: Work): Json =>
  one.kind === "worktree" ? { ...one, paths: [...one.paths] } : { ...one };

const PARTS = ["memories", "snapshot"] as const;

type Part = (typeof PARTS)[number];

const readHere = async (
  tend: Tend,
  part: Part,
  tendies: readonly string[],
): Promise<Answer> => {
  if (part === "snapshot")
    return doneAll({
      working: (await workingHere(tend, tendies)).map((one): Json => ({
        tendy: one.tendy,
        work: workJson(one.work),
      })),
    });
  const here = await keptHere(tend);
  return doneAll({
    memories: here.gardens.flatMap((garden) => garden.memories.map(memoryJson)),
    rose: here.rose.map((one): Json => ({ ...one })),
  });
};

type Unread = { readonly machine: string; readonly why: string };

type Far<T> = {
  readonly read: readonly T[];
  readonly unread: readonly Unread[];
  readonly empty: readonly string[];
};

const farRead = async <T>(
  tend: Tend,
  roster: Roster,
  machines: readonly string[],
  part: Part,
  shape: Decoder<T>,
  isEmpty: (there: T) => boolean,
  entries: readonly RosterEntry[] = roster.entries,
): Promise<Far<T>> => {
  const idsOn = (machine: string): string[] =>
    entries
      .filter((entry) => entry.machine === machine)
      .map((entry) => entry.id);
  const what = part === "memories" ? "memories" : "what its Tendies work on";
  const far = await Promise.all(
    machines.map(async (machine) => ({
      machine,
      asked: await askedOn(
        tend,
        machine,
        READ_HERE,
        { part, tendies: idsOn(machine) },
        what,
        shape,
      ),
    })),
  );
  return {
    read: far.flatMap((one) =>
      one.asked.kind === "read" ? [one.asked.there] : [],
    ),
    unread: far.flatMap((one) =>
      one.asked.kind === "unread"
        ? [{ machine: one.machine, why: one.asked.why }]
        : [],
    ),
    empty: far.flatMap((one) =>
      one.asked.kind === "read" && isEmpty(one.asked.there)
        ? [one.machine]
        : [],
    ),
  };
};

// A machine keeps the memories of its Tendies after the last of them ends and leaves the roster, so each machine remembers every machine it saw on the roster, and asks it for memories until it answers that it keeps none.
const MACHINES = "machines";

const machineList = struct<{ readonly machines: readonly string[] }>({
  machines: list(text),
});

const machinesIn = (raw: Json | null): readonly string[] =>
  decodedOr(machineList, raw, { machines: [] }).machines;

const rosterMachines = (entries: readonly RosterEntry[]): readonly string[] => [
  ...new Set(entries.map((entry) => String(entry.machine))),
];

const awayOf = (
  tend: Tend,
  entries: readonly RosterEntry[],
): readonly string[] =>
  rosterMachines(entries).filter((machine) => machine !== tend.machine);

const rememberedMachines = async (
  tend: Tend,
  roster: Roster,
): Promise<readonly string[]> => {
  const was = machinesIn(await tend.store.get(MACHINES));
  const seen = awayOf(tend, roster.entries);
  const isNew = seen.some((machine) => !was.includes(machine));
  if (isNew)
    await tend.store.update(MACHINES, (raw) => ({
      machines: [...new Set([...machinesIn(raw), ...seen])].sort(),
    }));
  return [...new Set([...was, ...seen])];
};

const forgetMachines = async (
  tend: Tend,
  gone: readonly string[],
): Promise<void> => {
  if (gone.length > 0)
    await tend.store.update(MACHINES, (raw) => ({
      machines: machinesIn(raw).filter((machine) => !gone.includes(machine)),
    }));
};

type Gathered = {
  readonly memories: readonly Memory[];
  readonly roseKeys: ReadonlySet<string>;
  readonly farRising: ReadonlyMap<string, string>;
  readonly unread: readonly Unread[];
};

const gatheredMemories = async (
  tend: Tend,
  roster: Roster,
): Promise<Gathered> => {
  const [here, far] = await Promise.all([
    gardensHere(tend),
    rememberedMachines(tend, roster).then((machines) =>
      farRead(
        tend,
        roster,
        machines,
        "memories",
        memoriesThere,
        (there) => there.memories.length === 0 && there.rose.length === 0,
      ),
    ),
  ]);
  const onRoster = rosterMachines(roster.entries);
  await forgetMachines(
    tend,
    far.empty.filter((machine) => !onRoster.includes(machine)),
  );
  const memories: Memory[] = [];
  for (let i = 0; i < here.gardens.length; i += 1) {
    const list = here.gardens[i]!.memories;
    for (let j = 0; j < list.length; j += 1) memories.push(list[j]!);
  }
  for (let i = 0; i < far.read.length; i += 1) {
    const list = far.read[i]!.memories;
    for (let j = 0; j < list.length; j += 1) memories.push(list[j]!);
  }
  const farRising = new Map<string, string>();
  for (let i = 0; i < far.read.length; i += 1) {
    const list = far.read[i]!.rose;
    for (let j = 0; j < list.length; j += 1) {
      const one = list[j]!;
      farRising.set(one.garden, one.into);
    }
  }
  return {
    memories,
    roseKeys: here.roseKeys,
    farRising,
    unread: far.unread,
  };
};

const gatheredWork = async (
  tend: Tend,
  roster: Roster,
): Promise<{
  readonly working: readonly Working[];
  readonly unread: readonly Unread[];
}> => {
  const visible = roster.entries.filter((entry) => entry.helping === null);
  const [near, far] = await Promise.all([
    workingHere(
      tend,
      visible.map((entry) => entry.id),
      roster,
    ),
    farRead(
      tend,
      roster,
      awayOf(tend, visible),
      "snapshot",
      workingThere,
      () => false,
      visible,
    ),
  ]);
  return {
    working: [...near, ...far.read.flatMap((there) => there.working)],
    unread: far.unread,
  };
};

const wordsOf = (about: string): readonly string[] =>
  about
    .toLowerCase()
    .split(/[^\p{L}\p{N}_./-]+/u)
    .filter((word) => word.length >= 2);

const trimSlash = (path: string): string =>
  path.endsWith("/") ? path.replace(/\/+$/, "") : path;

const isSameOrUnderTrimmed = (one: string, other: string): boolean => {
  const a = trimSlash(one);
  return a === other || a.startsWith(`${other}/`) || other.startsWith(`${a}/`);
};

const doesTouch = (one: Memory, trimmedPaths: readonly string[]): boolean =>
  trimmedPaths.length === 0 ||
  one.paths.some((path) =>
    trimmedPaths.some((other) => isSameOrUnderTrimmed(path, other)),
  );

const isAbout = (one: Memory, about: readonly string[]): boolean => {
  if (about.length === 0) return true;
  const said = [one.about, one.words, ...one.paths].join("\n").toLowerCase();
  return about.every((word) => said.includes(word));
};

const resolveLiving = async (
  tend: Tend,
  byId: ReadonlyMap<TendyId, RosterEntry>,
  roseKeys: ReadonlySet<string>,
  farRising: ReadonlyMap<string, string>,
  gardens: Iterable<string>,
): Promise<ReadonlyMap<string, TendyId | null>> => {
  const resolved = new Map<string, TendyId | null>();
  const localRose = new Map<string, string | null>();
  const nextOf = async (garden: string): Promise<string | undefined> => {
    const far = farRising.get(garden);
    if (far !== undefined) return far;
    const key = `${ROSE}${garden}`;
    if (!roseKeys.has(key)) return undefined;
    let target = localRose.get(garden);
    if (target === undefined) {
      target = roseInto(await tend.store.get(key));
      localRose.set(garden, target);
    }
    return target ?? undefined;
  };
  for (const garden of gardens) {
    if (resolved.has(garden)) continue;
    if (byId.has(garden as TendyId)) {
      resolved.set(garden, garden as TendyId);
      continue;
    }
    const trail: string[] = [];
    const seen = new Set<string>();
    let at: string | undefined = garden;
    let found: TendyId | null = null;
    while (at !== undefined && !seen.has(at)) {
      if (byId.has(at as TendyId)) {
        found = at as TendyId;
        break;
      }
      const known = resolved.get(at);
      if (known !== undefined) {
        found = known;
        break;
      }
      seen.add(at);
      trail.push(at);
      at = await nextOf(at);
    }
    for (let i = 0; i < trail.length; i += 1) resolved.set(trail[i]!, found);
  }
  return resolved;
};

type Placed = Memory & { readonly living: TendyId; readonly distance: number };

const inFocus = async (
  tend: Tend,
  roster: Roster,
  byId: ReadonlyMap<TendyId, RosterEntry>,
  reader: TendyId,
  memories: readonly Memory[],
  roseKeys: ReadonlySet<string>,
  farRising: ReadonlyMap<string, string>,
): Promise<readonly Placed[]> => {
  if (memories.length === 0) return [];
  const uniqueGardens = new Set<string>();
  for (let i = 0; i < memories.length; i += 1)
    uniqueGardens.add(memories[i]!.garden);
  const livingByGarden = await resolveLiving(
    tend,
    byId,
    roseKeys,
    farRising,
    uniqueGardens,
  );
  const distanceTo = distancesFrom(roster, reader, byId);
  const placed: Placed[] = [];
  for (let i = 0; i < memories.length; i += 1) {
    const one = memories[i]!;
    const living = livingByGarden.get(one.garden) ?? null;
    if (living === null) continue;
    const distance = distanceTo(living);
    if (distance === null) continue;
    placed.push({ ...one, living, distance });
  }
  return placed.sort(
    (one, other) => one.distance - other.distance || other.at - one.at,
  );
};

type Counted = {
  readonly garden: TendyId;
  readonly name: string;
  readonly distance: number;
  readonly count: number;
};

const countedByGarden = (
  byId: ReadonlyMap<TendyId, RosterEntry>,
  placed: readonly Placed[],
): readonly Counted[] => {
  const counts = new Map<TendyId, Counted>();
  placed.forEach((one) => {
    const was = counts.get(one.living);
    counts.set(
      one.living,
      was === undefined
        ? {
            garden: one.living,
            name: nameIn(byId, one.living),
            distance: one.distance,
            count: 1,
          }
        : { ...was, count: was.count + 1 },
    );
  });
  return [...counts.values()].sort(
    (one, other) =>
      one.distance - other.distance || one.name.localeCompare(other.name),
  );
};

const whenOf = (at: number): string =>
  new Date(at).toISOString().slice(0, 16).replace("T", " ");

const recall = async (
  tend: Tend,
  about: string,
  touching: readonly string[],
): Promise<Answer> => {
  const roster = tend.roster();
  const byId = rosterById(roster);
  const read = await gatheredMemories(tend, roster);
  const asked = wordsOf(about);
  const trimmedTouching = touching.map(trimSlash);
  const matching =
    asked.length === 0 && trimmedTouching.length === 0
      ? read.memories
      : read.memories.filter(
          (one) => isAbout(one, asked) && doesTouch(one, trimmedTouching),
        );
  const placed = await inFocus(
    tend,
    roster,
    byId,
    actsFor(tend.caller),
    matching,
    read.roseKeys,
    read.farRising,
  );
  return doneAll({
    inFull: placed.slice(0, IN_FULL).map((one): Json => ({
      id: one.id,
      garden: nameIn(byId, one.living),
      distance: one.distance,
      by: one.keeper,
      at: whenOf(one.at),
      about: one.about,
      words: one.words,
      paths: [...one.paths],
    })),
    listed: placed
      .slice(IN_FULL, IN_FULL + LISTED_AT_MOST)
      .map((one): Json => ({
        id: one.id,
        garden: nameIn(byId, one.living),
        distance: one.distance,
        at: whenOf(one.at),
        about: one.about,
      })),
    beyond: Math.max(0, placed.length - IN_FULL - LISTED_AT_MOST),
    byGarden: countedByGarden(byId, placed).map((one): Json => ({ ...one })),
    unread: read.unread.map((one): Json => ({ ...one })),
  });
};

type Seen = {
  readonly tendy: string;
  readonly name: string;
  readonly role: string;
  readonly garden: string;
  readonly distance: number;
  readonly machine: string;
  readonly state: string;
  readonly work: Work;
};

const snapshotOf = (
  roster: Roster,
  byId: ReadonlyMap<TendyId, RosterEntry>,
  reader: TendyId,
  working: readonly Working[],
): readonly Seen[] => {
  const workOfTendy = new Map(working.map((one) => [one.tendy, one.work]));
  const distanceTo = distancesFrom(roster, reader, byId);
  return roster.entries
    .filter((entry) => entry.helping === null)
    .flatMap((entry): Seen[] => {
      const distance = distanceTo(entry.id);
      const found: Work = workOfTendy.get(entry.id) ?? {
        kind: "unread",
        why: `${entry.machine} said nothing of ${entry.name}`,
      };
      return distance === null
        ? []
        : [
            {
              tendy: entry.id,
              name: entry.name,
              role: entry.role,
              garden: standsIn(entry),
              distance,
              machine: entry.machine,
              state: entry.state.kind,
              work: found,
            },
          ];
    })
    .sort(
      (one, other) =>
        one.distance - other.distance || one.name.localeCompare(other.name),
    );
};

const snapshot = async (tend: Tend): Promise<Answer> => {
  const roster = tend.roster();
  const byId = rosterById(roster);
  const read = await gatheredWork(tend, roster);
  return doneAll({
    tendies: snapshotOf(roster, byId, actsFor(tend.caller), read.working).map(
      (one): Json => ({
        ...one,
        garden: nameIn(byId, one.garden),
        work: workJson(one.work),
      }),
    ),
    unread: read.unread.map((one): Json => ({ ...one })),
  });
};

const ringWords = (distance: number): string => {
  if (distance === 0) return "Here";
  return distance === 1 ? "One step away" : `${distance} steps away`;
};

const near = async (tend: Tend): Promise<Json> => {
  const roster = tend.roster();
  const byId = rosterById(roster);
  const read = await gatheredMemories(tend, roster);
  const placed = (
    await inFocus(
      tend,
      roster,
      byId,
      tend.caller.garden,
      read.memories,
      read.roseKeys,
      read.farRising,
    )
  ).slice(0, LISTED_AT_MOST);
  const rings = [...new Set(placed.map((one) => ringWords(one.distance)))];
  return {
    from: "memory",
    groups: rings.map((name) => ({ name, waits: false })),
    items: placed.map((one) => ({
      id: one.id,
      title: one.about,
      end: `${nameIn(byId, one.living)} · ${whenOf(one.at)}`,
      word: null,
      tone: "plain",
      group: ringWords(one.distance),
      tags: [],
      progress: null,
    })),
  };
};

const aboveOf = (tend: Tend, tendy: TendyId): TendyId | null => {
  const archived = tend.archived().find((one) => one.id === tendy);
  if (archived !== undefined) return archived.parent;
  const living = getTendy(tend.roster(), tendy);
  return living === null ? null : tendyAbove(living);
};

// What a garden knew outlives it: when its Tendy ends, a mark says which garden it stood in, and its memories are read as that garden's from then on.
const rise = async (tend: Tend, tendy: TendyId): Promise<void> => {
  const above = aboveOf(tend, tendy);
  if (above !== null) await tend.store.put(`${ROSE}${tendy}`, { into: above });
};

export default defineToolkit({
  id: "memory",
  name: "Memory",
  needs: "Every role holds it; needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {
    keep: {
      says: `Keeps a memory in your own garden, for whoever works near it later: a decision and its why, a lesson, a trap, what was tried. about is one line of at most ${ABOUT_AT_MOST} characters; words at most ${WORDS_AT_MOST}; paths the repository paths it is about (at most ${PATHS_AT_MOST}), or []. Those nearest your garden read it first. When you end, your garden's memories rise into the garden you stand in. A garden keeps its newest ${KEPT_AT_MOST}. Keep what is not in the code or its history; what is, the next reader finds there.`,
      input: {
        about: "string",
        words: "string",
        paths: { type: "array", items: "string" },
        operationId: {
          type: "string",
          optional: true,
          description:
            "Reuse the ID and inputs for retries in this garden on this machine. An opaque ID retains its receipt after forgetting. For ordered writes use seq/<stream>/<number>, starting at 1 and increasing by one after each success. Only the latest number can be retried. Use a UUID for the ID or stream. Never include secrets.",
        },
      },
      onlyReads: false,
      reachesTendies: true,
      calledUnasked: true,
      calledBy: "anyone",
      call: async (tend, input) =>
        keep(tend, input.about, input.words, input.paths, input.operationId),
    },
    recall: {
      says: `Before you start on something, read what was kept about it: a decision, a trap, what was tried. Reads the memories kept in every garden, nearest yours first: your own garden, then the garden you stand in and your own Tendies' gardens, then those beside you, and so on; Home's reaches every garden. The nearest ${IN_FULL} come whole; the next ${LISTED_AT_MOST} as their about line, with their id; beyond counts the rest; byGarden counts every memory that matches by the garden it is read as, nearest first. about narrows to the memories that say every word of it ("" for all); touching narrows to those about any of these paths or the folders around them ([] for all). A machine that did not answer is listed as unread.`,
      input: { about: "string", touching: { type: "array", items: "string" } },
      onlyReads: true,
      calledUnasked: true,
      calledBy: "anyone",
      call: async (tend, input) => recall(tend, input.about, input.touching),
    },
    snapshot: {
      says: "Who works on what now: read it to see who is changing what, rather than ask the others. Nearest your garden first: each Tendy's role, the garden it stands in, its state, and, read from its worktree now, where its worktree pushes, its branch and the paths it changed since the default branch. Nobody writes it, so it is never stale.",
      input: {},
      onlyReads: true,
      calledUnasked: true,
      calledBy: "anyone",
      call: async (tend) => snapshot(tend),
    },
    forget: {
      says: "Forgets a memory you kept, by the id memory.keep or memory.recall answered. The person forgets any.",
      input: { id: "string" },
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async (tend, input) => forget(tend, input.id),
    },
    readHere: {
      says: "Answers, on the machine it runs on, the memories it keeps or what the Tendies named that it hosts work on. memory.recall and memory.snapshot run it in Tend's hand.",
      input: {
        part: { type: "string", enum: PARTS },
        tendies: { type: "array", items: "string" },
      },
      onlyReads: true,
      calledBy: "toolkits",
      call: async (tend, input) => readHere(tend, input.part, input.tendies),
    },
  },
  listens: [],
  words: {},
  publishes: {
    near: { shape: "list", every: SHOWN_EVERY_MS, params: [], read: near },
  },
  base: true,
  supervises: null,
  skills: [],
  components: {
    near: [
      {
        id: "memory",
        title: "Memory, nearest first",
        component: "bound-list",
        source: { name: "memory.near", params: {} },
      },
    ],
  },
  results: [],
  ended: async (tend, { tendy }) => rise(tend, tendy),
});
