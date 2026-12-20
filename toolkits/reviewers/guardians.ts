import { flag, list, text, union, whole, type Decoder } from "tend";

import { shape } from "./intake";
import {
  awayWords,
  endedFirstWords,
  keptWords,
  NO_SHARED_PATHS,
  notTakingWords,
  noWorktreeWords,
  sharedFilesWords,
  sharedFoldersWords,
  staleWords,
  uncarriedWords,
  untakenWords,
  type Uncarried,
} from "./words";

export type Work =
  | {
      readonly kind: "worktree";
      readonly remote: string;
      readonly branch: string;
      readonly paths: readonly string[];
      readonly cut: boolean;
    }
  | { readonly kind: "none" }
  | { readonly kind: "unread"; readonly why: string };

export type Seen = {
  readonly tendy: string;
  readonly name: string;
  readonly distance: number;
  readonly machine: string;
  readonly work: Work;
};

export const seen: Decoder<Seen> = shape<Seen>({
  tendy: text,
  name: text,
  distance: whole,
  machine: text,
  work: union<Work>({
    worktree: { remote: text, branch: text, paths: list(text), cut: flag },
    none: {},
    unread: { why: text },
  }),
});

export type Repository = { readonly owner: string; readonly repo: string };

export type Head =
  | { readonly kind: "here"; readonly branch: string }
  | { readonly kind: "fork" };

export type Pull = {
  readonly lookout: string;
  readonly machine: string;
  readonly repository: Repository;
  readonly head: Head;
  readonly paths: readonly string[];
};

export type Known = {
  readonly seen: readonly Seen[];
  readonly taking: readonly string[];
  readonly uncarried: Readonly<Record<string, readonly Uncarried[]>>;
  readonly kept: Readonly<Record<string, number>>;
};

export type Pick =
  | {
      readonly kind: "guardian";
      readonly tendy: string;
      readonly name: string;
      readonly reason: string;
    }
  | { readonly kind: "none"; readonly why: string };

type Working = Seen & {
  readonly work: Extract<Work, { readonly kind: "worktree" }>;
};

type Ranked = {
  readonly one: Working;
  readonly files: readonly string[];
  readonly folders: readonly string[];
  readonly kept: number;
};

type Changing = {
  readonly one: Working;
  readonly paths: ReadonlySet<string>;
  readonly folders: ReadonlySet<string>;
};

const FOLDER_DEPTH = 3;

const GITHUB_REPOSITORY = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i;

export const repositoryIn = (address: string): Repository | null => {
  const found = GITHUB_REPOSITORY.exec(address.trim());
  return found === null ? null : { owner: found[1]!, repo: found[2]! };
};

export const isSameRepository = (
  one: Repository | null,
  other: Repository,
): boolean =>
  one !== null &&
  one.owner.toLowerCase() === other.owner.toLowerCase() &&
  one.repo.toLowerCase() === other.repo.toLowerCase();

const isWorking = (one: Seen): one is Working => one.work.kind === "worktree";

// The Tendy on the pull request's own branch is its author: it never guards its own work. A fork's branch is in another repository, so no worktree here is on it.
const isAuthor = (pull: Pull, one: Working): boolean =>
  pull.head.kind === "here" && one.work.branch === pull.head.branch;

export const eligibleOf = (
  pull: Pull,
  all: readonly Seen[],
): readonly Working[] =>
  all
    .filter(isWorking)
    .filter(
      (one) =>
        one.tendy !== pull.lookout &&
        isSameRepository(repositoryIn(one.work.remote), pull.repository) &&
        !isAuthor(pull, one),
    );

const foldersOf = (path: string): readonly string[] => {
  const parts = path.split("/").slice(0, -1);
  return parts
    .slice(FOLDER_DEPTH - 1)
    .map((_, at) => parts.slice(0, at + FOLDER_DEPTH).join("/"));
};

const deepFolders = (paths: readonly string[]): readonly string[] => [
  ...new Set(paths.flatMap(foldersOf)),
];

const changingOf = (one: Working): Changing => ({
  one,
  paths: new Set(one.work.paths),
  folders: new Set(deepFolders(one.work.paths)),
});

// A path or folder most Tendies change, a lockfile or a package's source root, says nothing about who knows this change: more than half the candidates, and at least three, leave it out.
const crowdedOf = (
  names: readonly string[],
  candidates: readonly Changing[],
  theirs: (one: Changing) => ReadonlySet<string>,
): ReadonlySet<string> =>
  new Set(
    names.filter((name) => {
      const changing = candidates.filter((one) => theirs(one).has(name)).length;
      return changing >= 3 && changing * 2 > candidates.length;
    }),
  );

const rankedOf = (
  pull: Pull,
  candidates: readonly Changing[],
  kept: Known["kept"],
) => {
  const crowdedFiles = crowdedOf(pull.paths, candidates, (one) => one.paths);
  const folders = deepFolders(pull.paths);
  const crowdedFolders = crowdedOf(folders, candidates, (one) => one.folders);
  return ({ one, paths, folders: theirFolders }: Changing): Ranked => ({
    one,
    files: pull.paths.filter(
      (path) => !crowdedFiles.has(path) && paths.has(path),
    ),
    folders: folders.filter(
      (folder) => !crowdedFolders.has(folder) && theirFolders.has(folder),
    ),
    kept: kept[one.tendy] ?? 0,
  });
};

const before = (one: Ranked, other: Ranked): number =>
  other.files.length - one.files.length ||
  other.folders.length - one.folders.length ||
  other.kept - one.kept ||
  one.one.distance - other.one.distance ||
  one.one.name.localeCompare(other.one.name);

const doesShareAny = (one: Ranked): boolean =>
  one.files.length > 0 || one.folders.length > 0;

const bestOf = (all: readonly Ranked[]): Ranked | null =>
  [...all].filter(doesShareAny).sort(before)[0] ?? null;

const reasonOf = (best: Ranked): string => {
  const basis =
    best.files.length > 0
      ? sharedFilesWords(best.files)
      : sharedFoldersWords(best.folders);
  return best.kept > 0 ? `${basis}; ${keptWords(best.kept)}` : basis;
};

const leftOutWhy = (
  pull: Pull,
  left: Ranked | null,
  uncarried: Known["uncarried"],
): string => {
  if (left === null) return NO_SHARED_PATHS;
  if (left.one.machine !== pull.machine)
    return awayWords(left.one.name, left.one.machine);
  const missing = uncarried[left.one.tendy] ?? [];
  return missing.length > 0
    ? uncarriedWords(left.one.name, missing)
    : notTakingWords(left.one.name);
};

export const guardianOf = (pull: Pull, known: Known): Pick => {
  const eligible = eligibleOf(pull, known.seen).map(changingOf);
  if (eligible.length === 0)
    return {
      kind: "none",
      why: noWorktreeWords(`${pull.repository.owner}/${pull.repository.repo}`),
    };
  const isCandidate = ({ one }: Changing): boolean =>
    one.machine === pull.machine && known.taking.includes(one.tendy);
  const candidates = eligible.filter(isCandidate);
  const rank = rankedOf(pull, candidates, known.kept);
  const best = bestOf(candidates.map(rank));
  if (best !== null)
    return {
      kind: "guardian",
      tendy: best.one.tendy,
      name: best.one.name,
      reason: reasonOf(best),
    };
  return {
    kind: "none",
    why: leftOutWhy(
      pull,
      bestOf(eligible.filter((one) => !isCandidate(one)).map(rank)),
      known.uncarried,
    ),
  };
};

export type At = { readonly head: string; readonly round: number };

type Picked = At & {
  readonly tendy: string;
  readonly name: string;
  readonly reason: string;
};

export type Guard =
  | (Picked & { readonly kind: "would" })
  | (Picked & { readonly kind: "asked"; readonly since: number })
  | (Picked & { readonly kind: "taking"; readonly since: number })
  | (Picked & { readonly kind: "refused"; readonly why: string })
  | (Picked & { readonly kind: "taken"; readonly reviewer: string })
  | (At & { readonly kind: "here"; readonly why: string });

const AT = { head: text, round: whole };

const PICKED = { ...AT, tendy: text, name: text, reason: text };

export const guard: Decoder<Guard> = union<Guard>({
  would: PICKED,
  asked: { ...PICKED, since: whole },
  taking: { ...PICKED, since: whole },
  refused: { ...PICKED, why: text },
  taken: { ...PICKED, reviewer: text },
  here: { ...AT, why: text },
});

export type Waiting = Extract<Guard, { readonly kind: "asked" | "taking" }>;

export type Guardian = {
  readonly alive: boolean;
  readonly taking: boolean;
  readonly uncarried: readonly Uncarried[];
};

export type Waited =
  { readonly kind: "wait" } | { readonly kind: "back"; readonly why: string };

const UNTAKEN_MINUTES = 15;

const UNTAKEN_MS = UNTAKEN_MINUTES * 60_000;

// A guardian that claimed the ask is starting its Reviewer: only its end or the timeout takes the review back, so a take that resumes after a pause never races the Lookout on a stale mark.
export const waitedOn = (
  waiting: Waiting,
  guardian: Guardian,
  now: number,
): Waited => {
  if (!guardian.alive)
    return { kind: "back", why: endedFirstWords(waiting.name) };
  if (now - waiting.since >= UNTAKEN_MS)
    return { kind: "back", why: untakenWords(waiting.name, UNTAKEN_MINUTES) };
  if (waiting.kind === "asked" && !guardian.taking)
    return {
      kind: "back",
      why:
        guardian.uncarried.length > 0
          ? uncarriedWords(waiting.name, guardian.uncarried)
          : staleWords(waiting.name),
    };
  return { kind: "wait" };
};

type PickedGuard = Exclude<Guard, { readonly kind: "here" }>;

const isOn = <K extends PickedGuard["kind"]>(
  was: Guard | null,
  kind: K,
  tendy: string,
  at: At,
): was is Extract<PickedGuard, { readonly kind: K }> =>
  was !== null &&
  was.kind === kind &&
  "tendy" in was &&
  was.tendy === tendy &&
  was.head === at.head &&
  was.round === at.round;

const pickedOf = (was: PickedGuard): Picked => ({
  head: was.head,
  round: was.round,
  tendy: was.tendy,
  name: was.name,
  reason: was.reason,
});

// Each change below is made in one conditional store update on the guard: the guardian's claim and the Lookout's fallback cannot both win, so a Reviewer that lost is never started.
export const claimOf = (
  was: Guard | null,
  tendy: string,
  at: At,
  now: number,
): Guard | null => {
  if (isOn(was, "taking", tendy, at)) return was;
  return isOn(was, "asked", tendy, at)
    ? { kind: "taking", ...pickedOf(was), since: now }
    : null;
};

export const takenOf = (
  was: Guard | null,
  tendy: string,
  at: At,
  reviewer: string,
): Guard | null =>
  isOn(was, "taking", tendy, at)
    ? { kind: "taken", ...pickedOf(was), reviewer }
    : null;

export const refusedOf = (
  was: Guard | null,
  tendy: string,
  at: At,
  why: string,
): Guard | null =>
  isOn(was, "taking", tendy, at)
    ? { kind: "refused", ...pickedOf(was), why }
    : null;

const spelled = (one: Guard | null): string =>
  JSON.stringify(
    one === null
      ? null
      : Object.entries(one).sort(([name], [other]) =>
          name.localeCompare(other),
        ),
  );

export const hereOf = (
  was: Guard | null,
  read: Guard,
  why: string,
): Guard | null =>
  spelled(was) === spelled(read)
    ? { kind: "here", head: read.head, round: read.round, why }
    : null;
