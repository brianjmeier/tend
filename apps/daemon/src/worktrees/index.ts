import type { CheckBranch } from "../../../../packages/tend/src/branch";
import { serially } from "../scope/serial";
import {
  refPlaceWords,
  TendyId,
  THIS_MACHINE,
} from "../../../../packages/protocol/src/index";
import {
  nestedWords,
  oversizedWords,
  sameHeld,
  signedOutWords,
  type BranchFrom,
  type Holding,
  type Limits,
  type Nested,
  type Oversized,
  type Remote,
  type Repo,
  type RepoDir,
  type RepoFault,
  type Saved,
  type Stuck,
  type Worktree,
} from "../../../../packages/repo/src/index";
import {
  commitsRead,
  parseRefName,
  sleep,
  thrownWords,
  type Branch,
  type Clock,
  type CommitId,
  type Files,
  type ReadingAt,
  type RefName,
  type Timers,
} from "../../../../packages/world/src/index";
import type { Diagnostics } from "../diagnostics/index";
import type { Report } from "../scope/task";

export type CheckoutSpec = {
  readonly remote: Remote;
  readonly branch: Branch;
  readonly from: BranchFrom;
};

export type Held = {
  readonly owner: TendyId;
  readonly remote: Remote;
  readonly worktree: Worktree;
};

export type CheckedOut =
  | { readonly kind: "checked-out"; readonly worktree: Worktree }
  | { readonly kind: "branch-held"; readonly by: TendyId }
  | RepoFault;

type Removed = { readonly kind: "removed"; readonly changes: RefName | null };

type Archived = {
  readonly kind: "archived";
  readonly ref: RefName;
  readonly changes: RefName | null;
};

export type GivenUp =
  | Removed
  | Archived
  | { readonly kind: "kept"; readonly at: string; readonly why: string };

/** Asked last, once what the worktree held is kept, with what giving it up will answer. */
export type Wanted = (going: Removed | Archived) => boolean | Promise<boolean>;

export type GaveUp =
  | Removed
  | Archived
  | { readonly kind: "missing" }
  | { readonly kind: "unread" }
  | { readonly kind: "failed"; readonly at: string; readonly why: string }
  | {
      readonly kind: "oversized";
      readonly at: string;
      readonly why: string;
      readonly files: readonly Oversized[];
    }
  | {
      readonly kind: "nested";
      readonly at: string;
      readonly why: string;
      readonly nested: readonly Nested[];
      readonly whole: boolean;
    };

export type SavedChanges = {
  readonly tendy: TendyId;
  readonly branch: string;
  readonly save: number;
  readonly remote: Remote;
  readonly ref: RefName;
  readonly commit: CommitId;
  readonly files: number;
  readonly bytes: number;
  readonly when: number;
};

export type Repositories = {
  readonly kind: "repositories";
  readonly nested: readonly Nested[];
  readonly whole: boolean;
};

export type Dropped =
  | { readonly kind: "dropped"; readonly saved: SavedChanges }
  | { readonly kind: "none" }
  | RepoFault;

export type Swept = {
  readonly at: string;
  readonly owner: TendyId;
  readonly given: GaveUp;
};

export type Fate = "live" | "ended" | "unknown";

export type Shown = {
  readonly holds: readonly Nested[];
  readonly whole: boolean;
};

export type Stranger = Shown & {
  readonly at: string;
  readonly owner: TendyId;
};

export type Sweep = {
  readonly kind: "swept";
  readonly swept: readonly Swept[];
  readonly strangers: readonly Stranger[];
  readonly stuck: readonly Stuck[];
};

export type Reading =
  | {
      readonly kind: "placed";
      readonly at: string;
      readonly remote: Remote;
      readonly commit: CommitId;
    }
  | {
      readonly kind: "refreshed";
      readonly at: string;
      readonly commit: CommitId;
    }
  | { readonly kind: "folder"; readonly at: string; readonly cleared: boolean }
  | { readonly kind: "kept"; readonly at: string; readonly why: string }
  | { readonly kind: "emptied"; readonly at: string; readonly why: string };

export type Worktrees = {
  checkout(
    owner: TendyId,
    spec: CheckoutSpec,
    signal: AbortSignal | null,
  ): Promise<CheckedOut>;
  giveUp(
    worktree: Worktree,
    holding: Holding,
    signal: AbortSignal | null,
    wanted: Wanted,
  ): Promise<GaveUp>;
  repositories(
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<Repositories | RepoFault>;
  layBack(
    worktree: Worktree,
    changes: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault>;
  layBackCommits(
    worktree: Worktree,
    commits: RefName,
  ): Promise<{ readonly kind: "laid-back" } | RepoFault>;
  saved(): Promise<
    | { readonly kind: "saved"; readonly saved: readonly SavedChanges[] }
    | RepoFault
  >;
  dropSaved(
    tendy: TendyId,
    branch: string,
    save: number,
    commit: CommitId,
  ): Promise<Dropped>;
  held(): Promise<
    { readonly kind: "held"; readonly held: readonly Held[] } | RepoFault
  >;
  sweep(
    fate: (owner: TendyId) => Fate,
    signal: AbortSignal | null,
  ): Promise<Sweep | RepoFault>;
  read(
    owner: TendyId,
    remote: Remote | null,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading>;
  unread(owner: TendyId): Promise<GaveUp>;
  readers(): Promise<
    | {
        readonly kind: "readers";
        readonly readers: readonly {
          readonly at: string;
          readonly owner: TendyId;
        }[];
      }
    | RepoFault
  >;
  standing(at: string): Promise<boolean>;
  holds(at: string): boolean;
};

export const SWEEP_EVERY_MS = 60 * 60 * 1000;

export const WORKTREES_FLAG = "--worktrees";

const CHANGES = "refs/tend/changes/";

export const givenOf = (gave: GaveUp): GivenUp => {
  if (gave.kind === "archived" || gave.kind === "removed") return gave;
  if (gave.kind === "missing" || gave.kind === "unread")
    return { kind: "removed", changes: null };
  return { kind: "kept", at: gave.at, why: gave.why };
};

export const changesWords = (changes: RefName): string =>
  `its uncommitted changes are kept ${refPlaceWords(changes, THIS_MACHINE)}`;

export const commitsWords = (ref: RefName): string =>
  `its commits that were on no pushed branch are kept ${refPlaceWords(ref, THIS_MACHINE)}`;

export const keptWords = (
  given: Exclude<GivenUp, { readonly kind: "kept" }>,
): readonly string[] => [
  ...(given.kind === "archived" ? [commitsWords(given.ref)] : []),
  ...(given.changes === null ? [] : [changesWords(given.changes)]),
];

export const faultWords = (fault: RepoFault): string => {
  if (fault.kind === "missing") return `${fault.path} is missing`;
  if (fault.kind === "taken")
    return `the branch ${fault.branch} is checked out at ${fault.at}`;
  if (fault.kind === "dirty")
    return `${fault.path} has changes that are not committed`;
  if (fault.kind === "rejected")
    return `the remote refused ${fault.to}: ${fault.why}`;
  if (fault.kind === "no-branch")
    return `the branch ${fault.branch} is no longer in this machine's clone, so nothing was checked out`;
  if (fault.kind === "signed-out") return signedOutWords(fault);
  if (fault.kind === "nested") return nestedWords(fault.nested, fault.whole);
  if (fault.kind === "oversized")
    return oversizedWords(
      fault.files.map((one) => one.file),
      fault.most,
    );
  return fault.why;
};

const rootRefusal = (root: string): string | null => {
  const segments = root.split("/").slice(1);
  if (!root.startsWith("/"))
    return `the worktree root ${JSON.stringify(root)} is not an absolute path`;
  if (segments.some((segment) => segment === ""))
    return `the worktree root ${JSON.stringify(root)} has an empty segment`;
  if (segments.some((segment) => segment.startsWith("."))) {
    return `the worktree root ${JSON.stringify(root)} has a dot-folder segment, so ignore rules a repository writes for its own tree (.local/, .cache/) would match its worktrees' paths`;
  }
  return null;
};

const given = (signal: AbortSignal | null): void => {
  if (signal !== null && signal.aborted) throw signal.reason;
};

export const worktrees = (
  repo: Repo,
  files: Files,
  root: string,
  limits: Limits,
  check?: CheckBranch,
): Worktrees | { readonly kind: "refused"; readonly why: string } => {
  const why = rootRefusal(root);
  if (why !== null) return { kind: "refused", why };

  const pathOf = (owner: TendyId): string => `${root}/${owner}`;

  const standing = async (at: string): Promise<boolean> =>
    (await files.kind(at)).kind !== "missing";

  const holds = (at: string): boolean =>
    at === root || at.startsWith(`${root}/`);

  const ownerOf = (at: string): TendyId | null => {
    if (!at.startsWith(`${root}/`)) return null;
    const parsed = TendyId.parse(at.slice(root.length + 1));
    return parsed.kind === "id" ? parsed.id : null;
  };

  const held = async (): Promise<
    { readonly kind: "held"; readonly held: readonly Held[] } | RepoFault
  > => {
    const clones = await repo.clones();
    if (clones.kind !== "clones") return clones;
    const found: Held[] = [];
    for (const clone of clones.clones) {
      const listed = await repo.worktrees(clone.dir);
      if (listed.kind !== "worktrees") return listed;
      for (const worktree of listed.worktrees) {
        const owner = ownerOf(worktree.at);
        if (owner !== null)
          found.push({ owner, remote: clone.remote, worktree });
      }
    }
    return { kind: "held", held: found };
  };

  const checkout = async (
    owner: TendyId,
    spec: CheckoutSpec,
    signal: AbortSignal | null,
  ): Promise<CheckedOut> => {
    const conflict = await check?.(
      owner,
      spec.remote,
      spec.branch,
      "moves",
      signal,
    );
    if (conflict) return { kind: "refused", why: conflict };
    const ensured = await repo.ensure(spec.remote, "latest", signal);
    if (ensured.kind !== "ensured") return ensured;
    given(signal);
    const worktree = { at: pathOf(owner), branch: spec.branch };
    const listed = await repo.worktrees(ensured.dir);
    if (listed.kind !== "worktrees") return listed;
    if (
      listed.worktrees.some(
        (each) => each.at === worktree.at && each.branch === worktree.branch,
      ) &&
      (await standing(worktree.at))
    ) {
      const checked = await repo.attached(worktree.at);
      if (checked.kind === "elsewhere")
        return { kind: "refused", why: checked.why };
      if (checked.kind !== "attached") return checked;
      if (checked.branch !== worktree.branch)
        return {
          kind: "refused",
          why: `The branch at ${worktree.at} changed while restoring it.`,
        };
      return { kind: "checked-out", worktree };
    }
    const added = await repo.addWorktree(
      ensured.dir,
      spec.branch,
      worktree.at,
      spec.from,
    );
    if (added.kind === "added") return { kind: "checked-out", worktree };
    const by = added.kind === "taken" ? ownerOf(added.at) : null;
    return by === null ? added : { kind: "branch-held", by };
  };

  const refOf = (
    kind: "commits" | "changes",
    worktree: Worktree,
    last: Branch | CommitId,
  ): RefName | RepoFault => {
    const owner = ownerOf(worktree.at);
    if (owner === null)
      return {
        kind: "refused",
        why: `${worktree.at} is not a worktree under ${root}, so no Tendy owns it`,
      };
    const ref = parseRefName(`refs/tend/${kind}/${owner}/${last}`);
    return typeof ref === "string"
      ? ref
      : { kind: "refused", why: `${ref.text} is not a ${ref.name}` };
  };

  const keep = async (
    worktree: Worktree,
    commit: CommitId,
  ): Promise<
    | {
        readonly kind: "kept";
        readonly ref: RefName;
        readonly commit: CommitId;
      }
    | RepoFault
  > => {
    const ref = refOf("commits", worktree, commit);
    if (typeof ref !== "string") return ref;
    const kept = await repo.keepCommit(worktree.at, ref, commit);
    return kept.kind === "kept" ? { kind: "kept", ref, commit } : kept;
  };

  const repositories = (
    worktree: Worktree,
    signal: AbortSignal | null,
  ): Promise<Repositories | RepoFault> =>
    repo.repositoriesIn(worktree.at, limits.entries, signal);

  const givingUp = async (
    worktree: Worktree,
    holding: Holding,
    signal: AbortSignal | null,
    wanted: Wanted,
  ): Promise<GaveUp> => {
    const failed = (why: string): GaveUp => ({
      kind: "failed",
      at: worktree.at,
      why,
    });
    const changes = refOf("changes", worktree, worktree.branch);
    if (typeof changes !== "string") return failed(faultWords(changes));
    const unpushed = await repo.unpushed(worktree.at, signal);
    if (unpushed.kind !== "unpushed" && unpushed.kind !== "missing")
      return failed(faultWords(unpushed));
    const newest =
      unpushed.kind === "unpushed" ? unpushed.commits[0] : undefined;
    const commits = newest === undefined ? null : await keep(worktree, newest);
    if (commits !== null && commits.kind !== "kept")
      return failed(`its commits could not be kept: ${faultWords(commits)}`);
    const goneWith = (saved: RefName | null): Removed | Archived =>
      commits === null
        ? { kind: "removed", changes: saved }
        : { kind: "archived", ref: commits.ref, changes: saved };
    const removed = await repo.removeWorktree(
      worktree.at,
      changes,
      limits,
      holding,
      signal,
      (saved) => wanted(goneWith(saved)),
    );
    if (
      commits !== null &&
      removed.kind !== "removed" &&
      removed.kind !== "missing"
    )
      await repo.dropCommit(worktree.at, commits.ref, commits.commit);
    if (removed.kind === "nested") return nestedOf(worktree, removed);
    if (removed.kind === "oversized")
      return {
        kind: "oversized",
        at: worktree.at,
        why: faultWords(removed),
        files: removed.files,
      };
    if (removed.kind !== "removed" && removed.kind !== "missing")
      return failed(faultWords(removed));
    if (removed.kind === "missing" && commits === null)
      return { kind: "missing" };
    return goneWith(removed.kind === "removed" ? removed.changes : null);
  };

  const savedOf = (remote: Remote, saved: Saved): SavedChanges | null => {
    const rest = saved.ref.slice(CHANGES.length);
    const cut = rest.indexOf("/");
    const last = rest.lastIndexOf("/");
    const tendy = TendyId.parse(rest.slice(0, cut));
    const save = Number(rest.slice(last + 1));
    if (
      !saved.ref.startsWith(CHANGES) ||
      cut < 1 ||
      last <= cut + 1 ||
      tendy.kind !== "id" ||
      !Number.isSafeInteger(save) ||
      save < 1
    )
      return null;
    return {
      tendy: tendy.id,
      branch: rest.slice(cut + 1, last),
      save,
      remote,
      ref: saved.ref,
      commit: saved.commit,
      files: saved.files,
      bytes: saved.bytes,
      when: saved.when,
    };
  };

  const savedIn = async (): Promise<
    | {
        readonly kind: "saved";
        readonly saved: readonly (SavedChanges & { readonly dir: RepoDir })[];
      }
    | RepoFault
  > => {
    const clones = await repo.clones();
    if (clones.kind !== "clones") return clones;
    const found: (SavedChanges & { readonly dir: RepoDir })[] = [];
    for (const clone of clones.clones) {
      const listed = await repo.saved(clone.dir);
      if (listed.kind !== "saved") return listed;
      for (const one of listed.saved) {
        const saved = savedOf(clone.remote, one);
        if (saved !== null) found.push({ ...saved, dir: clone.dir });
      }
    }
    return { kind: "saved", saved: found };
  };

  const saved = async (): Promise<
    | { readonly kind: "saved"; readonly saved: readonly SavedChanges[] }
    | RepoFault
  > => {
    const listed = await savedIn();
    return listed.kind === "saved"
      ? {
          kind: "saved",
          saved: listed.saved.map(({ dir: _dir, ...one }) => one),
        }
      : listed;
  };

  const dropSaved = async (
    tendy: TendyId,
    branch: string,
    save: number,
    commit: CommitId,
  ): Promise<Dropped> => {
    const listed = await savedIn();
    if (listed.kind !== "saved") return listed;
    const found = listed.saved.find(
      (one) =>
        one.tendy === tendy && one.branch === branch && one.save === save,
    );
    if (found === undefined) return { kind: "none" };
    const dropped = await repo.dropChanges(found.dir, found.ref, commit);
    if (dropped.kind !== "dropped") return dropped;
    const { dir: _dir, ...one } = found;
    return { kind: "dropped", saved: one };
  };

  const nestedOf = (
    worktree: Worktree,
    held: Extract<RepoFault, { readonly kind: "nested" }>,
  ): GaveUp => ({
    kind: "nested",
    at: worktree.at,
    why: faultWords(held),
    nested: held.nested,
    whole: held.whole,
  });

  const giveUp = (
    worktree: Worktree,
    holding: Holding,
    signal: AbortSignal | null,
    wanted: Wanted,
  ): Promise<GaveUp> =>
    givingUp(worktree, holding, signal, wanted).catch((error: unknown) => ({
      kind: "failed",
      at: worktree.at,
      why: thrownWords(error),
    }));

  const sweep = async (
    fate: (owner: TendyId) => Fate,
    signal: AbortSignal | null,
  ): Promise<Sweep | RepoFault> => {
    const all = await held();
    if (all.kind !== "held") return all;
    const swept: Swept[] = [];
    const strangers: Stranger[] = [];
    for (const each of all.held) {
      const owned = fate(each.owner);
      if (owned === "ended")
        swept.push({
          at: each.worktree.at,
          owner: each.owner,
          given: await giveUp(
            each.worktree,
            "refuse",
            signal,
            () => fate(each.owner) === "ended",
          ),
        });
      if (owned === "unknown") {
        const inside = await repositories(each.worktree, signal);
        strangers.push({
          at: each.worktree.at,
          owner: each.owner,
          holds: inside.kind === "repositories" ? inside.nested : [],
          whole: inside.kind === "repositories" && inside.whole,
        });
      }
    }
    const reading = await readers();
    if (reading.kind !== "readers") return reading;
    for (const each of reading.readers) {
      const owned = fate(each.owner);
      if (owned === "ended")
        swept.push({
          at: each.at,
          owner: each.owner,
          given: await unread(each.owner),
        });
      if (owned === "unknown")
        strangers.push({
          at: each.at,
          owner: each.owner,
          holds: [],
          whole: true,
        });
    }
    const cleared = await repo.clearGoing(root, limits.entries, signal);
    return {
      kind: "swept",
      swept,
      strangers,
      stuck:
        cleared.kind === "cleared"
          ? cleared.stuck
          : [{ at: root, why: faultWords(cleared) }],
    };
  };

  const folder = async (at: string, read: Reading): Promise<Reading> => {
    await files.createDirAll(at);
    return read;
  };

  // What is done to one folder is done in the order it was asked for: a read that
  // fails makes its folder again, and an ending that came after it must not be first.
  const folders = serially<string>();

  // Only a read of this folder can give it a checkout, and none is under way here,
  // so a turn that finds nothing recorded need not wait for other git work.
  const clearing = async (
    at: string,
    signal: AbortSignal | null,
  ): ReturnType<Repo["unread"]> =>
    (await repo.readsNothing(at).catch(() => false))
      ? { kind: "missing", path: at }
      : repo.unread(at, signal);

  const cleared = async (
    at: string,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const unread = await clearing(at, signal);
    if (unread.kind !== "unread" && unread.kind !== "missing")
      return folder(at, { kind: "kept", at, why: faultWords(unread) });
    return folder(at, {
      kind: "folder",
      at,
      cleared: unread.kind === "unread",
    });
  };

  const reading = async (
    at: string,
    remote: Remote,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const ensured = await repo.ensure(
      remote,
      pin.kind === "commit" ? commitsRead(pin) : "latest",
      signal,
    );
    if (ensured.kind !== "ensured")
      return folder(at, { kind: "kept", at, why: faultWords(ensured) });
    const read = await repo.read(ensured.dir, at, pin, signal);
    if (read.kind === "placed")
      return { kind: "placed", at, remote, commit: read.commit };
    if (read.kind === "refreshed")
      return { kind: "refreshed", at, commit: read.commit };
    if (read.kind === "emptied")
      return folder(at, { kind: "emptied", at, why: faultWords(read.fault) });
    return folder(at, { kind: "kept", at, why: faultWords(read) });
  };

  const givenUp = (at: string, signal: AbortSignal): Promise<Reading> => {
    const ended = Promise.withResolvers<Reading>();
    const stop = (): void =>
      ended.resolve({ kind: "kept", at, why: thrownWords(signal.reason) });
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    return ended.promise;
  };

  const read = (
    owner: TendyId,
    remote: Remote | null,
    pin: ReadingAt,
    signal: AbortSignal | null,
  ): Promise<Reading> => {
    const at = pathOf(owner);
    const answer = folders.on(at, () =>
      (remote === null
        ? cleared(at, signal)
        : reading(at, remote, pin, signal)
      ).catch((error: unknown) =>
        folder(at, { kind: "kept", at, why: thrownWords(error) }),
      ),
    );
    return signal === null
      ? answer
      : Promise.race([answer, givenUp(at, signal)]);
  };

  const unreading = async (at: string): Promise<GaveUp> => {
    const unread = await repo.unread(at, null);
    if (unread.kind !== "unread" && unread.kind !== "missing")
      return { kind: "failed", at, why: faultWords(unread) };
    if ((await files.kind(at)).kind !== "missing") await files.remove(at);
    return { kind: "unread" };
  };

  const unread = (owner: TendyId): Promise<GaveUp> => {
    const at = pathOf(owner);
    return folders.on(at, () =>
      unreading(at).catch((error: unknown) => ({
        kind: "failed",
        at,
        why: thrownWords(error),
      })),
    );
  };

  const readers = async (): Promise<
    | {
        readonly kind: "readers";
        readonly readers: readonly {
          readonly at: string;
          readonly owner: TendyId;
        }[];
      }
    | RepoFault
  > => {
    const clones = await repo.clones();
    if (clones.kind !== "clones") return clones;
    const found: { readonly at: string; readonly owner: TendyId }[] = [];
    for (const clone of clones.clones) {
      const listed = await repo.readings(clone.dir);
      if (listed.kind !== "readings") return listed;
      for (const at of listed.readings) {
        const owner = ownerOf(at);
        if (owner !== null) found.push({ at, owner });
      }
    }
    return { kind: "readers", readers: found };
  };

  return {
    checkout,
    giveUp,
    repositories,
    layBack: (worktree, changes) => repo.layBack(worktree.at, changes),
    layBackCommits: (worktree, commits) =>
      repo.layBackCommits(worktree.at, commits),
    saved,
    dropSaved,
    held,
    sweep,
    read,
    unread,
    readers,
    standing,
    holds,
  };
};

export const sweepEvery = async (
  kept: Pick<Worktrees, "sweep">,
  fate: (owner: TendyId) => Fate,
  clock: Timers,
  report: Report,
  log: Diagnostics["log"],
  found: Strays["found"],
  clear: (signal: AbortSignal) => Promise<void>,
  signal: AbortSignal,
): Promise<void> => {
  let reported = new Map<string, string>();
  while (!signal.aborted) {
    const answer = await kept
      .sweep(fate, signal)
      .catch(
        (error: unknown) =>
          ({ kind: "refused", why: thrownWords(error) }) as const,
      );
    if (answer.kind !== "swept")
      report("sweeping worktrees", new Error(faultWords(answer)));
    const swept = answer.kind === "swept" ? answer.swept : [];
    const before = reported;
    reported = new Map();
    for (const one of swept) {
      const given = givenOf(one.given);
      const seen =
        one.given.kind === "oversized"
          ? JSON.stringify(one.given.files)
          : one.given.kind === "nested"
            ? JSON.stringify([one.given.nested, one.given.whole])
            : null;
      if (seen !== null) reported.set(one.at, seen);
      if (
        given.kind === "kept" &&
        (seen === null || before.get(one.at) !== seen)
      )
        report(
          `the worktree ${one.at} of ${one.owner} was kept`,
          new Error(given.why),
        );
      else if (given.kind !== "kept")
        log({
          kind: "worktree",
          reason: given.kind,
          subject: one.at,
          words: [
            `${one.at} removed, its Tendy ended`,
            ...keptWords(given),
          ].join(": "),
        });
    }
    for (const { at, why } of answer.kind === "swept" ? answer.stuck : []) {
      reported.set(at, why);
      if (before.get(at) !== why)
        report(
          `deleting ${at}, what is left of a removed worktree`,
          new Error(why),
        );
    }
    if (answer.kind === "swept")
      found(answer.strangers, keptBack(answer.swept));
    await clear(signal);
    await sleep(clock, SWEEP_EVERY_MS, signal).catch(() => undefined);
  }
};

export type Stray = Stranger & {
  readonly whose: "unowned" | "kept";
  readonly since: number;
};

export const keptBack = (swept: readonly Swept[]): readonly Stranger[] =>
  swept.flatMap((one) =>
    one.given.kind === "nested"
      ? [
          {
            at: one.at,
            owner: one.owner,
            holds: one.given.nested,
            whole: one.given.whole,
          },
        ]
      : [],
  );

export type StrayGiven =
  | {
      readonly kind: "removed";
      readonly at: string;
      readonly given: Removed | Archived;
      readonly deleted: readonly Nested[];
    }
  | { readonly kind: "known"; readonly owner: TendyId }
  | { readonly kind: "none"; readonly owner: TendyId }
  | ({ readonly kind: "changed"; readonly owner: TendyId } & Shown)
  | { readonly kind: "failed"; readonly owner: TendyId; readonly why: string };

export type StrayLook =
  | ({ readonly kind: "found" } & Shown)
  | Exclude<StrayGiven, { readonly kind: "removed" | "changed" }>;

export type Strays = {
  found(strangers: readonly Stranger[], kept: readonly Stranger[]): void;
  shown(): readonly Stray[];
  look(owner: TendyId, signal: AbortSignal | null): Promise<StrayLook>;
  release(
    owner: TendyId,
    shown: Shown,
    signal: AbortSignal | null,
  ): Promise<StrayGiven>;
};

const heldOf = (shown: Shown) => ({ nested: shown.holds, whole: shown.whole });

export const strays = (
  kept: Pick<
    Worktrees,
    "held" | "readers" | "giveUp" | "repositories" | "unread"
  >,
  fate: (owner: TendyId) => Fate,
  clock: Pick<Clock, "now">,
): Strays => {
  let seen = new Map<string, Stray>();

  const removed = (
    owner: TendyId,
    at: string,
    gave: GaveUp,
    deleted: readonly Nested[],
  ): StrayGiven => {
    const given = givenOf(gave);
    if (given.kind === "kept") return { kind: "failed", owner, why: given.why };
    seen.delete(at);
    return { kind: "removed", at, given, deleted };
  };

  type Place =
    | { readonly kind: "tree"; readonly worktree: Worktree }
    | { readonly kind: "reader"; readonly at: string }
    | Exclude<StrayGiven, { readonly kind: "removed" | "changed" }>;

  const placed = async (owner: TendyId): Promise<Place> => {
    if (fate(owner) === "live") return { kind: "known", owner };
    const held = await kept.held();
    if (held.kind !== "held")
      return { kind: "failed", owner, why: faultWords(held) };
    const tree = held.held.find((one) => one.owner === owner);
    if (tree !== undefined) return { kind: "tree", worktree: tree.worktree };
    const reading = await kept.readers();
    if (reading.kind !== "readers")
      return { kind: "failed", owner, why: faultWords(reading) };
    const reader = reading.readers.find((one) => one.owner === owner);
    return reader === undefined
      ? { kind: "none", owner }
      : { kind: "reader", at: reader.at };
  };

  const looking = async (
    owner: TendyId,
    signal: AbortSignal | null,
  ): Promise<StrayLook> => {
    const place = await placed(owner);
    if (place.kind === "reader")
      return { kind: "found", holds: [], whole: true };
    if (place.kind !== "tree") return place;
    const held = await kept.repositories(place.worktree, signal);
    return held.kind === "repositories"
      ? { kind: "found", holds: held.nested, whole: held.whole }
      : { kind: "failed", owner, why: faultWords(held) };
  };

  const changedAt = (at: string, owner: TendyId, now: Shown): StrayGiven => {
    const row = seen.get(at);
    if (row !== undefined)
      seen.set(at, { ...row, holds: now.holds, whole: now.whole });
    return { kind: "changed", owner, holds: now.holds, whole: now.whole };
  };

  const giving = async (
    owner: TendyId,
    shown: Shown,
    signal: AbortSignal | null,
  ): Promise<StrayGiven> => {
    const look = await looking(owner, signal);
    if (look.kind !== "found") return look;
    const place = await placed(owner);
    if (place.kind !== "tree" && place.kind !== "reader") return place;
    const at = place.kind === "tree" ? place.worktree.at : place.at;
    if (!sameHeld(heldOf(look), heldOf(shown)))
      return changedAt(at, owner, look);
    if (place.kind === "reader")
      return removed(owner, at, await kept.unread(owner), []);
    const gave = await kept.giveUp(
      place.worktree,
      { delete: shown.holds, whole: shown.whole },
      signal,
      () => fate(owner) !== "live",
    );
    return gave.kind === "nested"
      ? changedAt(at, owner, { holds: gave.nested, whole: gave.whole })
      : removed(owner, at, gave, shown.holds);
  };

  return {
    found: (strangers, kept) => {
      const now = clock.now();
      const row =
        (whose: Stray["whose"]) =>
        (one: Stranger): [string, Stray] => [
          one.at,
          { ...one, whose, since: seen.get(one.at)?.since ?? now },
        ];
      seen = new Map<string, Stray>([
        ...strangers.map(row("unowned")),
        ...kept.map(row("kept")),
      ]);
    },
    shown: () => [...seen.values()].filter((one) => fate(one.owner) !== "live"),
    look: (owner, signal) =>
      looking(owner, signal).catch((error: unknown) => ({
        kind: "failed",
        owner,
        why: thrownWords(error),
      })),
    release: (owner, shown, signal) =>
      giving(owner, shown, signal).catch((error: unknown) => ({
        kind: "failed",
        owner,
        why: thrownWords(error),
      })),
  };
};
