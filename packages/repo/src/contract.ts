import { describe, test } from "bun:test";

import {
  branchRef,
  parseBranch,
  parseRefName,
  TIP,
  type Branch,
  type CommitId,
  type NameRefusal,
  type Push,
  type ReadingAt,
  type RefName,
} from "../../world/src/index";
import {
  detachedWords,
  savedElsewhereWords,
  strandedOntoWords,
  underwayWords,
  type Checkout,
  type Limits,
  type Nested,
  type Remote,
  type Repo,
  type RepoDir,
  type RepoFault,
  type Underway,
} from "./index";

export type Bench = {
  readonly remote: Remote;
  readonly base: string;
  touch(at: string): Promise<string>;
  create(at: string): Promise<string>;
  ignore(at: string, folder: string): Promise<void>;
  ignoreFile(at: string, name: string): Promise<void>;
  nest(at: string, folder: string): Promise<void>;
  track(at: string, folder: string): Promise<void>;
  link(at: string, name: string): Promise<void>;
  fill(path: string): Promise<void>;
  ignoreNew(at: string): Promise<string>;
  large(at: string, bytes: number): Promise<string>;
  nestedClone(at: string): Promise<string>;
  submodule(at: string): Promise<string>;
  submoduleCommitted(at: string): Promise<string>;
  trackedClone(at: string): Promise<string>;
  nestedSubmoduleTagged(at: string): Promise<string>;
  submoduleGitRm(at: string): Promise<string>;
  ownGitSubmodule(at: string): Promise<string>;
  filesInUninitialisedSubmodule(at: string): Promise<string>;
  gitBelowTrackedInSubmodule(at: string): Promise<string>;
  bareRepository(at: string): Promise<string>;
  otherCaseGitFolder(at: string): Promise<string>;
  ignoredClone(at: string): Promise<string>;
  bracketedClone(at: string): Promise<readonly string[]>;
  submoduleRemoved(at: string): Promise<string>;
  submoduleElsewhere(at: string, elsewhere: string): Promise<string>;
  cloneInSubmodule(at: string): Promise<string>;
  kept(dir: RepoDir, ref: RefName): Promise<readonly string[] | null>;
  commit(at: string): Promise<CommitId>;
  advance(branch: Branch): Promise<CommitId>;
  offer(ref: RefName, on: Branch): Promise<CommitId>;
  cut(): Promise<void>;
  mend(): Promise<void>;
  head(
    at: string,
  ): Promise<{ readonly commit: CommitId; readonly changed: boolean }>;
  byHand(at: string, on: Branch): Promise<void>;
  detach(at: string): Promise<void>;
  vanish(at: string): Promise<void>;
  begin(at: string, underway: Underway): Promise<void>;
  land(branch: Branch): Promise<void>;
  tip(branch: Branch): Promise<CommitId | null>;
};

export type RepoSubject = {
  readonly repo: Repo;
  readonly bench: Bench;
  readonly more?: () => Promise<RepoSubject>;
};

const shown = (value: unknown): string => JSON.stringify(value);

const fail = (why: string): never => {
  throw new Error(why);
};

const FAULTS: ReadonlySet<string> = new Set<RepoFault["kind"]>([
  "unreachable",
  "missing",
  "taken",
  "rejected",
  "dirty",
  "refused",
  "signed-out",
]);

const done = <A extends { readonly kind: string }>(
  call: string,
  answer: A,
): Exclude<A, RepoFault> => {
  if (FAULTS.has(answer.kind)) return fail(`${call} failed: ${shown(answer)}`);
  return answer as Exclude<A, RepoFault>;
};

const same = (
  call: string,
  got: unknown,
  wanted: unknown,
  why: string,
): void => {
  if (shown(got) !== shown(wanted))
    fail(`${why}: ${call} answered ${shown(got)}, not ${shown(wanted)}`);
};

const faulted = (
  got: { readonly kind: string },
  kind: RepoFault["kind"],
  why: string,
): void => {
  if (got.kind !== kind) fail(`${why}: ${shown(got)}`);
};

const name = <T extends string>(parsed: T | NameRefusal): T => {
  if (typeof parsed !== "string")
    return fail(`${parsed.text} is not a ${parsed.name}`);
  return parsed;
};

const branch = (text: string): Branch => name(parseBranch(text));
const ref = (text: string): RefName => name(parseRefName(text));
const push = (to: RefName, lease: Push["lease"]): Push => ({ to, lease });

const WORK = "tend-contract";
const KEEP = ref(`refs/tend/changes/${WORK}-kept`);
const MOST = 1000;
const LIMITS: Limits = { bytes: MOST, entries: 100_000 };
const always = (): boolean => true;

const everything = (): boolean => true;
const first = (base: RefName): RefName => ref(`${base}/1`);

const MAIN = "main";

const ensured = async ({ repo, bench }: RepoSubject): Promise<RepoDir> =>
  done("ensure", await repo.ensure(bench.remote, "latest", null)).dir;

const worktree = async (
  subject: RepoSubject,
  at: string,
  of: Branch,
): Promise<RepoDir> => {
  const dir = await ensured(subject);
  done(
    "addWorktree",
    await subject.repo.addWorktree(dir, of, at, "kept-or-default"),
  );
  return dir;
};

const unpushed = async (
  { repo }: RepoSubject,
  at: string,
): Promise<readonly CommitId[]> =>
  done("unpushed", await repo.unpushed(at, null)).commits;

const checkedOut = async (
  { repo }: RepoSubject,
  at: string,
): Promise<Checkout> => done("checkout", await repo.checkout(at)).checkout;

const inTree = (path: string): Nested => ({ path, place: "worktree" });
const inModules = (path: string): Nested => ({ path, place: "modules" });
const both = (path: string): readonly Nested[] => [
  inTree(path),
  inModules(path),
];

const ordered = (nested: readonly Nested[]): readonly Nested[] =>
  [...nested].sort(
    (one, other) =>
      one.path.localeCompare(other.path) ||
      one.place.localeCompare(other.place),
  );

const heldOne = async (
  subject: RepoSubject,
  group: string,
  name: string,
  layout: (bench: Bench, at: string) => Promise<readonly Nested[]>,
): Promise<void> => {
  const { repo, bench } = subject;
  const at = `${bench.base}/${group}-${name}`;
  const base = ref(`refs/tend/changes/${WORK}-${group}`);
  const dir = await worktree(subject, at, branch(`${WORK}-${group}-${name}`));
  const wanted = ordered(await layout(bench, at));
  same(
    "removeWorktree",
    await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
    {
      kind: "nested",
      nested: wanted,
      whole: true,
    },
    "a worktree holding a repository of its own was not kept naming it",
  );
  same(
    "repositoriesIn",
    await repo.repositoriesIn(at, 100_000, null),
    {
      kind: "repositories",
      nested: wanted,
      whole: true,
    },
    "the repositories a worktree holds are not the ones its removal names",
  );
  same(
    "worktrees",
    done("worktrees", await repo.worktrees(dir)).worktrees.map((one) => one.at),
    [at],
    "a worktree holding a repository of its own was removed by itself",
  );
  same(
    "removeWorktree",
    (
      await repo.removeWorktree(
        at,
        base,
        LIMITS,
        { delete: wanted, whole: true },
        null,
        always,
      )
    ).kind,
    "removed",
    "a worktree given up holding repositories was not removed",
  );
  same(
    "worktrees",
    done("worktrees", await repo.worktrees(dir)).worktrees,
    [],
    "a worktree given up holding repositories is still listed",
  );
};

const heldLayouts = async (
  subject: RepoSubject,
  group: string,
  layouts: Readonly<
    Record<string, (bench: Bench, at: string) => Promise<readonly Nested[]>>
  >,
): Promise<void> => {
  const entries = Object.entries(layouts);
  const more = subject.more;
  if (entries.length === 1 || more === undefined) {
    for (const [name, layout] of entries)
      await heldOne(subject, group, name, layout);
    return;
  }
  await Promise.all(
    entries.map(async ([name, layout], at) =>
      heldOne(at === 0 ? subject : await more(), group, name, layout),
    ),
  );
};

export const repoClauses: Readonly<
  Record<string, (subject: RepoSubject) => Promise<void>>
> = {
  "a remote has one clone, listed without reaching it, and a remote cut off is unreachable to a fetch, clone or no clone, until it mends":
    async (subject) => {
      const { repo, bench } = subject;
      const dir = await ensured(subject);
      same(
        "a second ensure",
        await ensured(subject),
        dir,
        "a second ensure made a second clone",
      );
      await bench.cut();
      faulted(
        await repo.ensure(bench.remote, "latest", null),
        "unreachable",
        "an ensure of a remote that was cut off did not answer unreachable",
      );
      const clones = done("clones", await repo.clones()).clones;
      same(
        "clones",
        clones,
        [{ remote: bench.remote, dir }],
        "the clones listed while the remote was cut off are not the one ensure made",
      );
      await bench.mend();
      same(
        "an ensure after a mend",
        await ensured(subject),
        dir,
        "an ensure after a mend made another clone",
      );
    },

  "a commit the clone holds is ensured without a fetch, and one it does not hold with one":
    async (subject) => {
      const { repo, bench } = subject;
      const dir = await ensured(subject);
      const held = await bench.tip(branch(MAIN));
      if (held === null) return fail("the remote has no main");
      const beyond = await bench.advance(branch(MAIN));
      same(
        "an ensure of a commit only the remote has",
        await repo.ensure(bench.remote, [beyond], null),
        { kind: "ensured", dir, fetched: true },
        "a commit the clone did not hold was not fetched",
      );
      await bench.cut();
      for (const commit of [held, beyond])
        same(
          "an ensure of a commit the clone holds",
          await repo.ensure(bench.remote, [commit], null),
          { kind: "ensured", dir, fetched: false },
          "a commit the clone holds was not ensured by itself while the remote was cut off",
        );
    },

  "a commit made here is read against a base only the remote has: both are held after, and with the remote cut off a base the clone lacks is refused and the reading stays":
    async (subject) => {
      const { repo, bench } = subject;
      const [at, work] = [`${bench.base}/against`, `${bench.base}/work`];
      const dir = await worktree(subject, work, branch(WORK));
      const made = await bench.commit(work);
      const against = (base: CommitId): ReadingAt => ({
        kind: "commit",
        commit: made,
        base,
        from: { kind: "remote", refs: [branchRef(branch(MAIN))] },
      });
      const base = await bench.advance(branch(MAIN));
      same(
        "read",
        await repo.read(dir, at, against(base), null),
        { kind: "placed", commit: made },
        "a commit made here was not read against a base the remote has",
      );
      const beyond = await bench.advance(branch(MAIN));
      await bench.cut();
      same(
        "ensure",
        await repo.ensure(bench.remote, [made, base], null),
        { kind: "ensured", dir, fetched: false },
        "the base was not brought in beside the commit read",
      );
      for (const answer of [
        await repo.read(dir, at, against(beyond), null),
        await repo.ensure(bench.remote, [made, beyond], null),
      ])
        faulted(
          answer,
          "unreachable",
          "a base the clone lacks was taken as held",
        );
      same(
        "head",
        await bench.head(at),
        { commit: made, changed: false },
        "a refused base moved the reading",
      );
      await bench.mend();
      done("unread", await repo.unread(at, null));
      done(
        "removeWorktree",
        await repo.removeWorktree(work, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a worktree asked for on a kept branch is made only from the clone's own branch: one only the remote has, or nobody has, is refused as no longer in the clone and nothing is added, where a new one starts from the remote's copy":
    async (subject) => {
      const { repo, bench } = subject;
      await bench.advance(branch(MAIN));
      const remote = branch(`${WORK}-remote`);
      await bench.advance(remote);
      const dir = await ensured(subject);
      const gone = branch(`${WORK}-gone`);
      same(
        "addWorktree",
        await repo.addWorktree(dir, gone, `${bench.base}/gone`, "kept"),
        { kind: "no-branch", branch: gone },
        "a kept branch nobody has was not refused as no longer in the clone",
      );
      same(
        "addWorktree",
        await repo.addWorktree(dir, remote, `${bench.base}/remote`, "kept"),
        { kind: "no-branch", branch: remote },
        "a kept branch only the remote has was taken from the remote's copy",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [],
        "a worktree was added for a kept branch the clone does not have",
      );
      done(
        "addWorktree",
        await repo.addWorktree(
          dir,
          remote,
          `${bench.base}/fresh`,
          "kept-or-default",
        ),
      );
    },

  "a fetch of what a remote holds asks no clone into being, and once the remote has one it brings in what the remote gained while a reading checkout stays where it was":
    async (subject) => {
      const { repo, bench } = subject;
      const started = { times: 0 };
      const starts = (): void => {
        started.times += 1;
      };
      same(
        "fetchHeld before any ensure",
        await repo.fetchHeld(
          bench.remote,
          new AbortController().signal,
          starts,
        ),
        { kind: "uncloned" },
        "a fetch of a remote with no clone did not answer uncloned",
      );
      same(
        "clones",
        done("clones", await repo.clones()).clones,
        [],
        "a fetch of a remote with no clone made one",
      );
      const at = `${bench.base}/kept`;
      const held = await repo.holdsCopy(bench.remote);
      const dir = await ensured(subject);
      same(
        "holdsCopy before and after the first ensure",
        [held, await repo.holdsCopy(bench.remote)],
        [false, true],
        "a remote's copy was not held from its first ensure on",
      );
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "placed", commit: await bench.tip(branch(MAIN)) },
        "a first reading checkout was not placed",
      );
      const before = await bench.head(at);
      const moved = await bench.advance(branch(MAIN));
      same(
        "fetchHeld",
        await repo.fetchHeld(
          bench.remote,
          new AbortController().signal,
          starts,
        ),
        { kind: "fetched" },
        "a fetch of a cloned remote did not answer fetched",
      );
      same(
        "started",
        started.times,
        2,
        "a fetch did not say when it started, once each time",
      );
      same(
        "head",
        await bench.head(at),
        before,
        "a fetch moved a reading checkout",
      );
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "refreshed", commit: moved },
        "a reading checkout was not refreshed",
      );
      same(
        "head after a read",
        (await bench.head(at)).commit,
        moved,
        "what the remote gained was not fetched",
      );
    },

  "a branch is checked out in one worktree at a time, and a worktree of a branch the remote has starts at the remote's tip":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, other] = [
        branch(WORK),
        `${subject.bench.base}/work`,
        `${subject.bench.base}/other`,
      ];
      const dir = await worktree(subject, at, work);
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: work }],
        "the clone does not list just the worktree it added",
      );
      same(
        "addWorktree",
        await repo.addWorktree(dir, work, other, "kept-or-default"),
        { kind: "taken", branch: work, at },
        "a held branch was not refused naming where it is held",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "a fresh worktree has commits to send",
      );
      const theirs = branch(`${WORK}-theirs`);
      await bench.advance(theirs);
      const tracking = `${bench.base}/theirs`;
      await worktree(subject, tracking, theirs);
      await bench.commit(tracking);
      done(
        "a fast-forward push from a branch the remote has",
        await repo.push(tracking, push(branchRef(theirs), null), null),
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(
          tracking,
          KEEP,
          LIMITS,
          "refuse",
          null,
          always,
        ),
      );
    },

  "a hand switch onto another target is reported as taken": async (subject) => {
    const { repo, bench } = subject;
    const target = branch(WORK + "-other");
    const old = bench.base + "/old";
    await bench.advance(target);
    const dir = await worktree(subject, old, branch(WORK));
    await bench.byHand(old, target);
    same(
      "addWorktree",
      await repo.addWorktree(
        dir,
        target,
        bench.base + "/new",
        "kept-or-default",
      ),
      { kind: "taken", branch: target, at: old },
      "manual holder was missed",
    );
  },

  "a clean detached checkout at a published commit can be retired without using its former branch":
    async (subject) => {
      const { repo, bench } = subject;
      const at = bench.base + "/retire";
      const target = branch(WORK + "-retire");
      await bench.advance(target);
      await worktree(subject, at, target);
      await bench.detach(at);
      await worktree(subject, bench.base + "/new", target);
      await bench.commit(bench.base + "/new");
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "counted someone else's work",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      );
      const left = await unpushed(subject, bench.base + "/new");
      same(
        "unpushed",
        left.length,
        1,
        "removing the old checkout changed its successor",
      );
    },

  "a private detached tip cannot be lost or published by cleanup": async (
    subject,
  ) => {
    const { repo, bench } = subject;
    const at = bench.base + "/private";
    await worktree(subject, at, branch(WORK));
    await bench.detach(at);
    const tip = await bench.commit(at);
    same(
      "unpushed",
      await unpushed(subject, at),
      [tip],
      "missed the private commit",
    );
    faulted(
      await repo.push(at, push(ref("refs/tend/archive/private"), null), null),
      "refused",
      "private commit was published",
    );
    faulted(
      await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      "refused",
      "private commit was removed",
    );
    same(
      "unpushed",
      await unpushed(subject, at),
      [tip],
      "private commit was lost",
    );
  },

  "a detached checkout frees the branch for a take without authorizing writes from the old checkout":
    async (subject) => {
      const { repo, bench } = subject;
      const target = branch(`${WORK}-target`);
      const old = `${bench.base}/old`;
      const next = `${bench.base}/next`;
      await bench.advance(target);
      const dir = await worktree(subject, old, target);
      await worktree(subject, next, branch(WORK));
      await bench.detach(old);
      await bench.commit(old);
      done("move", await repo.move(next, target, "refuse", "open", null));
      same(
        "addWorktree",
        await repo.addWorktree(dir, target, `${bench.base}/third`, "kept"),
        { kind: "taken", branch: target, at: next },
        "the branch was not held by its current checkout",
      );
      faulted(
        await repo.push(old, push(branchRef(target), null), null),
        "refused",
        "a detached checkout pushed the new holder's branch",
      );
      faulted(
        await repo.squash(old, branch(MAIN), "Old", {
          branch: branch(WORK),
          head: (await bench.tip(branch(MAIN)))!,
        }),
        "refused",
        "a detached checkout squashed the new holder's branch",
      );
      faulted(
        await repo.removeWorktree(old, KEEP, LIMITS, "refuse", null, always),
        "refused",
        "the detached checkout lost its private commit",
      );
    },

  "a detached checkout that is rebasing keeps its branch": async (subject) => {
    const { repo, bench } = subject;
    const target = branch(`${WORK}-rebasing`);
    const old = `${bench.base}/old`;
    const dir = await worktree(subject, old, target);
    await bench.detach(old);
    await bench.begin(old, "rebase");
    same(
      "addWorktree",
      await repo.addWorktree(dir, target, `${bench.base}/next`, "kept"),
      { kind: "taken", branch: target, at: old },
      "an active rebase lost its branch",
    );
  },

  "a branch is free again once the worktree that held it is gone, for a move and for a new worktree":
    async (subject) => {
      const { repo, bench } = subject;
      const moved = branch(`${WORK}-moved`);
      const added = branch(`${WORK}-added`);
      const here = `${bench.base}/here`;
      await bench.advance(moved);
      await bench.advance(added);
      const dir = await worktree(subject, `${bench.base}/first`, moved);
      await worktree(subject, `${bench.base}/second`, added);
      await worktree(subject, here, branch(WORK));
      await bench.vanish(`${bench.base}/first`);
      await bench.vanish(`${bench.base}/second`);
      done("move", await repo.move(here, moved, "refuse", "open", null));
      done(
        "addWorktree",
        await repo.addWorktree(dir, added, `${bench.base}/third`, "kept"),
      );
    },

  "a branch left by switching the detached checkout to a rescue branch stays free":
    async (subject) => {
      const { repo, bench } = subject;
      const target = branch(`${WORK}-target`);
      const rescue = branch(`${WORK}-rescue`);
      const old = `${bench.base}/old`;
      await bench.advance(target);
      await bench.advance(rescue);
      const dir = await worktree(subject, old, target);
      await bench.detach(old);
      await bench.byHand(old, rescue);
      done(
        "addWorktree",
        await repo.addWorktree(dir, target, `${bench.base}/new`, "kept"),
      );
      faulted(
        await repo.push(old, push(branchRef(target), null), null),
        "refused",
        "the rescue checkout could publish the reclaimed branch",
      );
    },

  "a worktree's new commits are unpushed, newest first, until a ref holds them, archive refs included, and a remote cut off is unreachable to unpushed and to a push":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/work`;
      await worktree(subject, at, branch(WORK));
      const first = await bench.commit(at);
      const second = await bench.commit(at);
      same(
        "unpushed",
        await unpushed(subject, at),
        [second, first],
        "the worktree's new commits, newest first, are not what is unpushed",
      );
      const archive = push(ref(`refs/tend/archive/${WORK}`), null);
      await bench.cut();
      faulted(
        await repo.push(at, archive, null),
        "unreachable",
        "a push to a remote that was cut off did not answer unreachable",
      );
      faulted(
        await repo.unpushed(at, null),
        "unreachable",
        "unpushed did not answer unreachable with the remote cut off",
      );
      await bench.mend();
      done("a push to an archive ref", await repo.push(at, archive, null));
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "commits an archive ref holds still read as unpushed",
      );
    },

  "a commit kept on a ref in the clone never reaches the remote and still reads as unpushed, and once its worktree is gone it is laid back on a branch that holds nothing else unpushed":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, other] = [
        branch(`${WORK}-commits`),
        `${bench.base}/commits`,
        `${bench.base}/commits-again`,
      ];
      const dir = await worktree(subject, at, work);
      const first = await bench.commit(at);
      const last = await bench.commit(at);
      const kept = ref(`refs/tend/commits/${WORK}/${last}`);
      done("keepCommit", await repo.keepCommit(at, kept, last));
      done("keepCommit again", await repo.keepCommit(at, kept, last));
      done("dropCommit", await repo.dropCommit(at, kept, last));
      faulted(
        await repo.layBackCommits(at, kept),
        "refused",
        "a commit dropped from its ref is still kept on it",
      );
      done("keepCommit", await repo.keepCommit(at, kept, last));
      same(
        "remoteTip",
        done("remoteTip", await repo.remoteTip(at, kept, null)).commit,
        null,
        "a commit kept in the clone reached the remote",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [last, first],
        "commits kept in the clone no longer read as unpushed",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      );
      const fresh = branch(`${WORK}-commits-fresh`);
      done(
        "addWorktree",
        await repo.addWorktree(dir, fresh, other, "kept-or-default"),
      );
      await bench.touch(other);
      faulted(
        await repo.layBackCommits(other, kept),
        "dirty",
        "commits were laid back under changes that are not committed",
      );
      await bench.commit(other);
      faulted(
        await repo.layBackCommits(other, kept),
        "refused",
        "commits were laid back over one the branch alone held",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(other, KEEP, LIMITS, "refuse", null, always),
      );
      const third = branch(`${WORK}-commits-third`);
      done(
        "addWorktree",
        await repo.addWorktree(dir, third, other, "kept-or-default"),
      );
      done("layBackCommits", await repo.layBackCommits(other, kept));
      same(
        "unpushed",
        await unpushed(subject, other),
        [last, first],
        "the branch does not hold the commits laid back",
      );
      same(
        "checkout",
        (await checkedOut(subject, other)).changed,
        false,
        "the worktree changed when commits were laid back",
      );
      faulted(
        await repo.layBackCommits(other, kept),
        "refused",
        "commits laid back are still kept on their ref",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(other, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "commits an earlier version pushed to a ref of Tend's are laid back from it, and the remote keeps the ref":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, other] = [
        branch(`${WORK}-earlier`),
        `${bench.base}/earlier`,
        `${bench.base}/earlier-again`,
      ];
      const dir = await worktree(subject, at, work);
      const last = await bench.commit(at);
      const { ahead } = await checkedOut(subject, at);
      const pushed = ref(`refs/tend/archive/${WORK}/${work}`);
      done("push", await repo.push(at, push(pushed, null), null));
      done(
        "addWorktree",
        await repo.addWorktree(
          dir,
          branch(`${WORK}-earlier-fresh`),
          other,
          "kept-or-default",
        ),
      );
      done("layBackCommits", await repo.layBackCommits(other, pushed));
      same(
        "checkout",
        (await checkedOut(subject, other)).ahead,
        ahead,
        "the branch does not hold the commit the remote's ref holds",
      );
      same(
        "remoteTip",
        done("remoteTip", await repo.remoteTip(at, pushed, null)).commit,
        last,
        "laying the commits back took the ref from the remote",
      );
      for (const one of [at, other])
        done(
          "removeWorktree",
          await repo.removeWorktree(one, KEEP, LIMITS, "refuse", null, always),
        );
    },

  "a push goes as a fast-forward or under a lease that still holds, and goes again once the ref holds what it sends, lease or none":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at] = [branch(WORK), `${bench.base}/work`];
      await worktree(subject, at, work);
      await bench.commit(at);
      const left = await bench.advance(work);
      const moved = await bench.advance(work);
      const ours = branchRef(work);
      faulted(
        await repo.push(at, push(ours, null), null),
        "rejected",
        "a push that is not a fast-forward went without a lease",
      );
      faulted(
        await repo.push(at, push(ours, left), null),
        "rejected",
        "a push under a lease that no longer holds went",
      );
      faulted(
        await repo.push(
          at,
          { to: ours, lease: moved, standing: { branch: work, head: left } },
          null,
        ),
        "refused",
        "a push under a valid remote lease sent a different local commit",
      );
      done(
        "a push under a lease that holds",
        await repo.push(at, push(ours, moved), null),
      );
      done(
        "a leased push repeated once it landed",
        await repo.push(at, push(ours, moved), null),
      );
      done(
        "a push repeated once it landed",
        await repo.push(at, push(ours, null), null),
      );
      await bench.commit(at);
      done("a fast-forward push", await repo.push(at, push(ours, null), null));
      await bench.commit(at);
      same(
        "remoteTip",
        await repo.remoteTip(at, ours, null),
        { kind: "tip", commit: await bench.tip(work) },
        "the remote's tip of a branch it has",
      );
      faulted(
        await repo.push(at, push(ours, "absent"), null),
        "rejected",
        "a push leased on the branch being absent went over a branch the remote has",
      );
      const fresh = branchRef(branch(`${WORK}-new`));
      same(
        "remoteTip",
        await repo.remoteTip(at, fresh, null),
        { kind: "tip", commit: null },
        "the remote's tip of a branch it lacks",
      );
      done(
        "a push leased on the branch being absent, to a branch the remote lacks",
        await repo.push(at, push(fresh, "absent"), null),
      );
    },

  "a worktree's committed head lands on the default branch as a fast-forward, its uncommitted changes left behind; once the default branch holds it, it is already there; a default branch that moved on refuses it and stays as it was; and a remote cut off is unreachable":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, main] = [
        branch(WORK),
        `${bench.base}/work`,
        branch(MAIN),
      ];
      await worktree(subject, at, work);
      const made = await bench.commit(at);
      await bench.touch(at);
      same(
        "landHead",
        await repo.landHead(at, null),
        { kind: "landed", branch: main, commit: made },
        "a head ahead of the default branch did not land",
      );
      same(
        "tip",
        await bench.tip(main),
        made,
        "the default branch does not hold the landed head",
      );
      same(
        "checkout",
        (await checkedOut(subject, at)).changed,
        true,
        "a landing threw away the worktree's uncommitted changes",
      );
      const past = await bench.advance(main);
      same(
        "landHead",
        await repo.landHead(at, null),
        { kind: "already", branch: main, commit: made },
        "a head the default branch holds did not answer already there",
      );
      same(
        "tip",
        await bench.tip(main),
        past,
        "a head already there moved the default branch",
      );
      await bench.commit(at);
      same(
        "landHead",
        await repo.landHead(at, null),
        { kind: "moved", branch: main },
        "a head the default branch moved past did not answer moved",
      );
      same(
        "tip",
        await bench.tip(main),
        past,
        "a refused landing changed the default branch",
      );
      await bench.cut();
      faulted(
        await repo.landHead(at, null),
        "unreachable",
        "a landing on a remote that was cut off did not answer unreachable",
      );
      await bench.mend();
      same(
        "tip",
        await bench.tip(main),
        past,
        "a landing on a remote that was cut off changed the default branch",
      );
    },

  "a landing is refused, nothing landed, from a HEAD on no branch, from a branch checked out by hand and while a rebase, a merge or a cherry-pick is under way, in words that say what to do first":
    async (subject) => {
      const { repo, bench } = subject;
      const [main, head] = [branch(MAIN), branch(`${WORK}-head`)];
      await bench.advance(head);
      const before = await bench.tip(main);
      const dir = await ensured(subject);
      const refusedOn = async (
        name: string,
        ready: (at: string) => Promise<void>,
        why: (from: Branch) => string,
      ): Promise<void> => {
        const [own, at] = [branch(`${WORK}-${name}`), `${bench.base}/${name}`];
        done(
          "addWorktree",
          await repo.addWorktree(dir, own, at, "kept-or-default"),
        );
        await bench.commit(at);
        await ready(at);
        same(
          "landHead",
          await repo.landHead(at, null),
          { kind: "refused", why: why(own) },
          `a landing ${name} was not refused in words that say what to do first`,
        );
        same(
          "tip",
          await bench.tip(main),
          before,
          `a landing refused ${name} moved the default branch`,
        );
      };
      await refusedOn(
        "detached",
        async (at) => {
          await bench.detach(at);
          await bench.commit(at);
        },
        (from) => `${detachedWords(from)}; nothing landed`,
      );
      await refusedOn(
        "by-hand",
        async (at) => {
          await bench.byHand(at, head);
          await bench.commit(at);
        },
        (from) =>
          `the worktree's HEAD is on ${head}, not on ${from}, the branch it holds, so nothing lands: switch back to ${from} first, or keep ${head} by naming it to branch.stand`,
      );
      for (const underway of ["rebase", "merge", "cherry-pick"] as const)
        await refusedOn(
          underway,
          (at) => bench.begin(at, underway),
          (from) => `${underwayWords(underway, from)}; nothing landed`,
        );
    },

  "a worktree with uncommitted changes is removed with them kept on a ref in the clone that moves no branch, the tracked change and the new file but never an ignored one, and laid back on a worktree of the branch they are there again; a clean one keeps nothing, and a removed worktree is gone with its branch kept":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, other] = [
        branch(WORK),
        `${bench.base}/work`,
        `${bench.base}/other`,
      ];
      const [base, againBase, noneBase] = [
        ref(`refs/tend/changes/${WORK}`),
        ref(`refs/tend/changes/${WORK}-again`),
        ref(`refs/tend/changes/${WORK}-none`),
      ];
      const [changes, again, none] = [
        first(base),
        first(againBase),
        first(noneBase),
      ];
      const dir = await worktree(subject, at, work);
      await bench.ignoreNew(at);
      const last = await bench.commit(at);
      const held = [await bench.touch(at), await bench.create(at)].sort();
      same(
        "removeWorktree",
        await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
        { kind: "removed", changes },
        "a worktree with uncommitted changes was not removed with them kept",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [],
        "a removed worktree is still listed",
      );
      same(
        "kept",
        await bench.kept(dir, changes),
        held,
        "the kept ref does not hold the tracked change and the new file alone",
      );
      const listed = done("saved", await repo.saved(dir)).saved;
      same(
        "saved",
        listed.map((one) => ({
          ref: one.ref,
          files: one.files,
          weighed: one.bytes > 0,
          dated: Number.isFinite(one.when),
        })),
        [{ ref: changes, files: 2, weighed: true, dated: true }],
        "the saved changes listed are not the one ref with its two files",
      );
      faulted(
        await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
        "missing",
        "a worktree was removed twice",
      );
      done(
        "addWorktree after a remove",
        await repo.addWorktree(dir, work, other, "kept"),
      );
      same(
        "unpushed",
        await unpushed(subject, other),
        [last],
        "keeping the changes moved the branch, or the branch lost the commit it had not sent",
      );
      same(
        "checkout",
        (await checkedOut(subject, other)).changed,
        false,
        "a worktree added again holds changes before they were laid back",
      );
      done("layBack", await repo.layBack(other, changes));
      same(
        "saved",
        done("saved", await repo.saved(dir)).saved,
        [],
        "changes laid back are still listed as saved",
      );
      same(
        "checkout",
        (await checkedOut(subject, other)).changed,
        true,
        "changes laid back do not read as changed",
      );
      same(
        "kept",
        await bench.kept(dir, changes),
        null,
        "changes laid back are still kept on their ref",
      );
      same(
        "removeWorktree",
        await repo.removeWorktree(
          other,
          againBase,
          LIMITS,
          "refuse",
          null,
          always,
        ),
        { kind: "removed", changes: again },
        "a worktree with changes laid back was not removed with them kept",
      );
      same(
        "kept",
        await bench.kept(dir, again),
        held,
        "the changes laid back are not the ones kept",
      );
      const ofAgain = done("saved", await repo.saved(dir)).saved.find(
        (each) => each.ref === again,
      )!.commit;
      done("dropChanges", await repo.dropChanges(dir, again, ofAgain));
      same(
        "kept",
        await bench.kept(dir, again),
        null,
        "dropped changes are still kept on their ref",
      );
      same(
        "dropChanges",
        await repo.dropChanges(dir, again, ofAgain),
        { kind: "missing", path: again },
        "changes dropped twice did not answer missing",
      );
      done("addWorktree", await repo.addWorktree(dir, work, at, "kept"));
      faulted(
        await repo.layBack(at, none),
        "refused",
        "changes a ref the clone lacks were laid back",
      );
      same(
        "removeWorktree",
        await repo.removeWorktree(at, noneBase, LIMITS, "refuse", null, always),
        { kind: "removed", changes: null },
        "a clean worktree was not removed, or kept changes",
      );
      same(
        "kept",
        await bench.kept(dir, none),
        null,
        "a clean worktree left a ref of changes",
      );
    },

  "an untracked file over the most a worktree's changes may hold keeps the worktree, refused naming the file, with nothing kept; one at the most is kept with the rest":
    async (subject) => {
      const { repo, bench } = subject;
      const [at, other] = [`${bench.base}/large`, `${bench.base}/most`];
      const [overBase, mostBase] = [
        ref(`refs/tend/changes/${WORK}-over`),
        ref(`refs/tend/changes/${WORK}-most`),
      ];
      const [over, atMost] = [first(overBase), first(mostBase)];
      const dir = await worktree(subject, at, branch(`${WORK}-large`));
      await bench.touch(at);
      const large = await bench.large(at, MOST + 1);
      const refused = await repo.removeWorktree(
        at,
        overBase,
        LIMITS,
        "refuse",
        null,
        always,
      );
      same(
        "removeWorktree",
        refused.kind === "oversized"
          ? {
              ...refused,
              files: refused.files.map((one) => ({
                file: one.file,
                bytes: one.bytes,
                stamped: one.stamp !== null,
              })),
            }
          : refused,
        {
          kind: "oversized",
          files: [{ file: large, bytes: MOST + 1, stamped: true }],
          most: MOST,
        },
        "a worktree holding an untracked file over the most was not refused naming it",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees.map(
          (one) => one.at,
        ),
        [at],
        "a worktree refused for an untracked file over the most was removed",
      );
      same(
        "kept",
        await bench.kept(dir, over),
        null,
        "a worktree refused for an untracked file over the most kept a ref",
      );
      await worktree(subject, other, branch(`${WORK}-most`));
      const most = await bench.large(other, MOST);
      same(
        "removeWorktree",
        await repo.removeWorktree(
          other,
          mostBase,
          LIMITS,
          "refuse",
          null,
          always,
        ),
        { kind: "removed", changes: atMost },
        "a worktree holding an untracked file at the most was not removed with it kept",
      );
      same(
        "kept",
        await bench.kept(dir, atMost),
        [most],
        "an untracked file at the most was not kept",
      );
    },

  "a save of a branch's changes never replaces another and never takes a number used before, even one dropped or laid back; a drop names the save's commit and is refused once the ref holds another":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at] = [branch(`${WORK}-twice`), `${bench.base}/twice`];
      const base = ref(`refs/tend/changes/${WORK}-twice`);
      const [one, two, three] = [1, 2, 3].map((n) => ref(`${base}/${n}`)) as [
        RefName,
        RefName,
        RefName,
      ];
      const dir = await worktree(subject, at, work);
      const touched = await bench.touch(at);
      same(
        "removeWorktree",
        await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
        { kind: "removed", changes: one },
        "a first save was not numbered 1",
      );
      done("addWorktree", await repo.addWorktree(dir, work, at, "kept"));
      const created = await bench.create(at);
      same(
        "removeWorktree",
        await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
        { kind: "removed", changes: two },
        "a second save on the same branch did not take the next number",
      );
      same(
        "kept",
        [await bench.kept(dir, one), await bench.kept(dir, two)],
        [[touched], [created]],
        "a second save replaced the first, or holds the wrong changes",
      );
      const listed = done("saved", await repo.saved(dir)).saved;
      same(
        "saved",
        listed.map((each) => each.ref),
        [one, two],
        "both saves are not listed",
      );
      const [ofOne, ofTwo] = [one, two].map(
        (saved) => listed.find((each) => each.ref === saved)!.commit,
      ) as [CommitId, CommitId];
      same(
        "dropChanges",
        await repo.dropChanges(dir, two, ofOne),
        { kind: "refused", why: savedElsewhereWords(two) },
        "a drop naming another save's commit dropped the ref",
      );
      done("dropChanges", await repo.dropChanges(dir, two, ofTwo));
      done("addWorktree", await repo.addWorktree(dir, work, at, "kept"));
      await bench.touch(at);
      same(
        "removeWorktree",
        await repo.removeWorktree(at, base, LIMITS, "refuse", null, always),
        { kind: "removed", changes: three },
        "a save after a drop took a number used before",
      );
    },

  "a worktree holding a clone of its own, a git folder in a folder with tracked files, or a submodule with a git folder of its own and its own submodules stays, named, until it is given up holding them, which deletes them with it":
    (subject) =>
      heldLayouts(subject, "clones", {
        cloned: async (bench, at) => [inTree(await bench.nestedClone(at))],
        tracked: async (bench, at) => [inTree(await bench.trackedClone(at))],
        owned: async (bench, at) => [inTree(await bench.ownGitSubmodule(at))],
      }),

  "a worktree holding a submodule with edits, with commits no remote has, or with a git folder below a tracked folder inside it stays, named, until it is given up holding them, which deletes them with it":
    (subject) =>
      heldLayouts(subject, "edits", {
        edited: async (bench, at) => both(await bench.submodule(at)),
        committed: async (bench, at) =>
          both(await bench.submoduleCommitted(at)),
        deep: async (bench, at) =>
          both(await bench.gitBelowTrackedInSubmodule(at)),
      }),

  "a worktree whose submodule holds work only a tag, another worktree or an ignored clone holds stays, named, until it is given up holding them, which deletes them with it":
    (subject) =>
      heldLayouts(subject, "hidden", {
        tagged: async (bench, at) => {
          const path = await bench.nestedSubmoduleTagged(at);
          return both(path.slice(0, path.indexOf("/")));
        },
        elsewhere: async (bench, at) =>
          both(await bench.submoduleElsewhere(at, `${at}-worktree`)),
        ignored: async (bench, at) => {
          const path = await bench.cloneInSubmodule(at);
          return both(path.slice(0, path.indexOf("/")));
        },
      }),

  "a worktree whose submodule was removed with deinit, or with git rm alone, keeps its git folder under modules: each stays, named, until it is given up holding it, which deletes it with it":
    (subject) =>
      heldLayouts(subject, "removed", {
        deinited: async (bench, at) => [
          inModules(await bench.submoduleRemoved(at)),
        ],
        removed: async (bench, at) => [
          inModules(await bench.submoduleGitRm(at)),
        ],
      }),

  "a worktree whose submodule folder was never initialised but holds files stays, named, until it is given up holding it, which deletes it with it":
    (subject) =>
      heldLayouts(subject, "blank", {
        uninitialised: async (bench, at) => [
          inTree(await bench.filesInUninitialisedSubmodule(at)),
        ],
      }),

  "a worktree holding a bare repository, or a git folder named in another case, stays, named, until it is given up holding it":
    (subject) =>
      heldLayouts(subject, "odd", {
        bare: async (bench, at) => [inTree(await bench.bareRepository(at))],
        cased: async (bench, at) => [
          inTree(await bench.otherCaseGitFolder(at)),
        ],
      }),

  "a worktree given up holding a repository git ignores saves its changes all the same, and one beside a repository whose path holds brackets saves the files the brackets would match":
    async (subject) => {
      const { repo, bench } = subject;
      const [ignored, bracketed] = [
        `${bench.base}/ignored-held`,
        `${bench.base}/bracketed-held`,
      ];
      const dir = await worktree(
        subject,
        ignored,
        branch(`${WORK}-ignored-held`),
      );
      await worktree(subject, bracketed, branch(`${WORK}-bracketed-held`));
      const ignoredClone = await bench.ignoredClone(ignored);
      const touched = await bench.touch(ignored);
      const besides = await bench.bracketedClone(bracketed);
      const [one, two] = [
        ref(`refs/tend/changes/${WORK}-ignored-held`),
        ref(`refs/tend/changes/${WORK}-bracketed-held`),
      ];
      same(
        "removeWorktree",
        [
          await repo.removeWorktree(
            ignored,
            one,
            LIMITS,
            { delete: [inTree(ignoredClone)], whole: true },
            null,
            always,
          ),
          await repo.removeWorktree(
            bracketed,
            two,
            LIMITS,
            { delete: [inTree("app/[id]")], whole: true },
            null,
            always,
          ),
        ],
        [
          { kind: "removed", changes: first(one) },
          { kind: "removed", changes: first(two) },
        ],
        "a worktree given up holding a repository git ignores, or one with brackets in its path, did not save its changes",
      );
      same(
        "kept",
        [await bench.kept(dir, first(one)), await bench.kept(dir, first(two))],
        [[touched], [...besides].sort()],
        "the changes saved beside an ignored or bracketed repository are not all of them",
      );
    },

  "a give-up holding what it was shown is refused, naming what the worktree holds now, when a repository appeared since, and removes nothing":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/appeared`;
      const dir = await worktree(subject, at, branch(`${WORK}-appeared`));
      const clone = await bench.nestedClone(at);
      same(
        "removeWorktree",
        await repo.removeWorktree(
          at,
          ref(`refs/tend/changes/${WORK}-appeared`),
          LIMITS,
          { delete: [], whole: true },
          null,
          always,
        ),
        { kind: "nested", nested: [inTree(clone)], whole: true },
        "a give-up holding what it was shown removed a repository that appeared since",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees.map(
          (one) => one.at,
        ),
        [at],
        "a give-up holding what it was shown removed the worktree",
      );
    },

  "a removal its caller no longer wants, asked right before anything goes, removes nothing and keeps no save":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/unwanted`;
      const base = ref(`refs/tend/changes/${WORK}-unwanted`);
      const dir = await worktree(subject, at, branch(`${WORK}-unwanted`));
      await bench.touch(at);
      const asked: (RefName | null)[] = [];
      const answer = await repo.removeWorktree(
        at,
        base,
        LIMITS,
        "refuse",
        null,
        async (changes) => {
          asked.push(changes);
          return false;
        },
      );
      same(
        "removeWorktree",
        [answer.kind, asked],
        ["refused", [first(base)]],
        "a removal its caller no longer wanted went on, or never asked with the save it had made",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees.map(
          (one) => one.at,
        ),
        [at],
        "a removal its caller no longer wanted removed the worktree",
      );
      same(
        "kept",
        await bench.kept(dir, first(base)),
        null,
        "a removal its caller no longer wanted kept a save",
      );
    },

  "a worktree whose remote only gained a release tag holds no repository of its own, and is given up by itself":
    async (subject) => {
      const { repo, bench } = subject;
      const plain = `${bench.base}/released`;
      await worktree(subject, plain, branch(`${WORK}-released`));
      await bench.offer(ref("refs/tags/v1.0.0"), branch(MAIN));
      done("ensure", await repo.ensure(bench.remote, "latest", null));
      same(
        "removeWorktree",
        await repo.removeWorktree(
          plain,
          ref(`refs/tend/changes/${WORK}-released`),
          LIMITS,
          "refuse",
          null,
          always,
        ),
        { kind: "removed", changes: null },
        "a worktree whose remote only gained a release tag was not given up by itself",
      );
    },

  "a worktree with more entries than the walk may read stays, said to be looked through only in part, until it is given up holding what it may hold":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/crowded`;
      const base = ref(`refs/tend/changes/${WORK}-crowded`);
      const dir = await worktree(subject, at, branch(`${WORK}-crowded`));
      for (let one = 0; one < 3; one += 1) await bench.create(at);
      await bench.commit(at);
      same(
        "removeWorktree",
        await repo.removeWorktree(
          at,
          base,
          { bytes: MOST, entries: 2 },
          "refuse",
          null,
          always,
        ),
        { kind: "nested", nested: [], whole: false },
        "a worktree the walk could not finish was given up by itself",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees.map(
          (one) => one.at,
        ),
        [at],
        "a worktree the walk could not finish was removed",
      );
      same(
        "removeWorktree",
        await repo.removeWorktree(
          at,
          base,
          { bytes: MOST, entries: 2 },
          { delete: [], whole: false },
          null,
          always,
        ),
        { kind: "removed", changes: null },
        "a worktree the walk could not finish was not removed when given up",
      );
    },

  "a walk for repositories stops when its caller gives up, and removes nothing":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/stopped`;
      const dir = await worktree(subject, at, branch(`${WORK}-stopped`));
      const stop = new AbortController();
      stop.abort("no longer wanted");
      same(
        "removeWorktree",
        await repo
          .removeWorktree(at, KEEP, LIMITS, "refuse", stop.signal, always)
          .then(
            () => "went on",
            (error: unknown) => error,
          ),
        "no longer wanted",
        "a removal handed a cancelled signal went on",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees.map(
          (one) => one.at,
        ),
        [at],
        "a removal handed a cancelled signal removed the worktree",
      );
    },

  "a checkout reads its remote, branch, changes, unpushed commits and commits ahead of the default branch from what the clone last fetched, the remote cut off or not, and a path that is no worktree is missing":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, at, fresh] = [
        branch(WORK),
        `${bench.base}/read`,
        `${bench.base}/fresh`,
      ];
      const dir = await worktree(subject, at, work);
      const clean = {
        remote: bench.remote,
        branch: work,
        changed: false,
        unpushed: 0,
        ahead: 0,
      };
      same(
        "checkout",
        await checkedOut(subject, at),
        clean,
        "a fresh worktree does not read clean",
      );
      await bench.touch(at);
      same(
        "checkout",
        await checkedOut(subject, at),
        { ...clean, changed: true },
        "a changed file does not read as changed",
      );
      await bench.commit(at);
      await bench.commit(at);
      same(
        "checkout",
        await checkedOut(subject, at),
        { ...clean, unpushed: 2, ahead: 2 },
        "two commits the remote lacks do not read as unpushed and ahead",
      );
      await bench.cut();
      same(
        "checkout",
        await checkedOut(subject, at),
        { ...clean, unpushed: 2, ahead: 2 },
        "a checkout reached for the remote while it was cut off",
      );
      await bench.mend();
      done(
        "a push to an archive ref",
        await repo.push(
          at,
          push(ref(`refs/tend/archive/${WORK}-read`), null),
          null,
        ),
      );
      same(
        "checkout",
        await checkedOut(subject, at),
        { ...clean, ahead: 2 },
        "commits an archive ref holds still read as unpushed, or no longer as ahead of the default branch",
      );
      const other = branch(`${WORK}-fresh`);
      done(
        "addWorktree",
        await repo.addWorktree(dir, other, fresh, "kept-or-default"),
      );
      await bench.create(fresh);
      same(
        "checkout",
        await checkedOut(subject, fresh),
        { ...clean, branch: other, changed: true },
        "a new file no commit holds does not read as changed",
      );
      same(
        "checkout",
        await repo.checkout(`${bench.base}/nowhere`),
        { kind: "missing", path: `${bench.base}/nowhere` },
        "a path that is no worktree did not answer missing",
      );
      await bench.commit(fresh);
      done(
        "removeWorktree",
        await repo.removeWorktree(fresh, KEEP, LIMITS, "refuse", null, always),
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a rebase puts the branch's own commits on its base as the remote has it now, and is refused, changing nothing, with uncommitted changes or a base the remote lacks":
    async (subject) => {
      const { repo, bench } = subject;
      const [main, at] = [branch(MAIN), `${bench.base}/rebase`];
      const mineOn = branch(`${WORK}-rebase`);
      const on = (head: CommitId) => ({ branch: mineOn, head });
      await worktree(subject, at, mineOn);
      await bench.commit(at);
      await bench.commit(at);
      const moved = await bench.advance(main);
      await bench.touch(at);
      same(
        "rebase",
        await repo.rebase(
          at,
          main,
          on((await unpushed(subject, at))[0]!),
          null,
        ),
        { kind: "dirty", path: at },
        "a rebase with uncommitted changes went",
      );
      const mine = await bench.commit(at);
      faulted(
        await repo.rebase(at, branch(`${WORK}-nowhere`), on(mine), null),
        "refused",
        "a rebase onto a branch the remote does not have went",
      );
      faulted(
        await repo.rebase(at, main, on(moved), null),
        "refused",
        "a rebase asked at a head the branch does not stand at went",
      );
      faulted(
        await repo.rebase(at, main, { branch: main, head: mine }, null),
        "refused",
        "a rebase asked on a branch the worktree does not stand on went, though the head matched",
      );
      same(
        "unpushed",
        (await unpushed(subject, at))[0],
        mine,
        "a refused rebase changed the branch",
      );
      const rebased = done(
        "rebase",
        await repo.rebase(at, main, on(mine), null),
      ).commit;
      const now = await unpushed(subject, at);
      same(
        "unpushed",
        [now.length, now[0]],
        [3, rebased],
        "the branch is not its three commits ending at the one the rebase answered",
      );
      done(
        "a fast-forward of main onto the rebase",
        await repo.push(at, push(branchRef(main), moved), null),
      );
      same(
        "tip",
        await bench.tip(main),
        rebased,
        "the rebase does not sit on main as it was after it moved",
      );
      faulted(
        await repo.rebase(`${bench.base}/nowhere`, main, on(mine), null),
        "missing",
        "a rebase where no worktree is did not answer missing",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a squash is one commit on where the branch left its base, leaving uncommitted changes, and is refused, changing nothing, with no commits since or a base the clone lacks":
    async (subject) => {
      const { repo, bench } = subject;
      const [main, at] = [branch(MAIN), `${bench.base}/squash`];
      const on = (head: CommitId) => ({
        branch: branch(`${WORK}-squash`),
        head,
      });
      await worktree(subject, at, branch(`${WORK}-squash`));
      faulted(
        await repo.squash(at, main, "Squashed", on((await bench.tip(main))!)),
        "refused",
        "a branch with no commits since it left main was squashed",
      );
      const first = await bench.commit(at);
      const second = await bench.commit(at);
      await bench.advance(main);
      done(
        "an ensure after main moved",
        await repo.ensure(bench.remote, "latest", null),
      );
      faulted(
        await repo.squash(
          at,
          branch(`${WORK}-nowhere`),
          "Squashed",
          on(second),
        ),
        "refused",
        "a squash onto a branch the clone does not have went",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [second, first],
        "a refused squash changed the branch",
      );
      faulted(
        await repo.squash(at, main, "Squashed", on(first)),
        "refused",
        "a squash asked at a head the branch does not stand at went",
      );
      await bench.touch(at);
      const squashed = done(
        "squash",
        await repo.squash(at, main, "Squashed", on(second)),
      ).commit;
      same(
        "unpushed",
        await unpushed(subject, at),
        [squashed],
        "the branch is not the one commit the squash answered",
      );
      faulted(
        await repo.push(at, push(branchRef(main), null), null),
        "rejected",
        "the squash sits on main as it is now, not where the branch left it",
      );
      same(
        "checkout",
        (await checkedOut(subject, at)).changed,
        true,
        "the squash did not leave the uncommitted changes as they were",
      );
      faulted(
        await repo.squash(
          `${bench.base}/nowhere`,
          main,
          "Squashed",
          on(second),
        ),
        "missing",
        "a squash where no worktree is did not answer missing",
      );
      await bench.commit(at);
      done(
        "removeWorktree",
        await repo.removeWorktree(at, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a worktree moved onto a branch the remote has stands at its tip and pushes it under a lease from then on, and moved back stands on its own branch again":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, head, at] = [
        branch(WORK),
        branch(`${WORK}-head`),
        `${bench.base}/move`,
      ];
      const dir = await worktree(subject, at, work);
      const tip = await bench.advance(head);
      same(
        "move",
        await repo.move(at, head, "refuse", "open", null),
        { kind: "moved", from: work },
        "a move onto a branch the remote has did not answer the branch it left",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: head }],
        "a moved worktree is not listed on the branch it was moved onto",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "a worktree moved onto the remote's branch does not stand at its tip",
      );
      await bench.commit(at);
      done(
        "a push under the lease of the tip it was moved onto",
        await repo.push(at, push(branchRef(head), tip), null),
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "the commit made after the move did not land on the branch it was moved onto",
      );
      same(
        "move",
        await repo.move(at, head, "refuse", "open", null),
        { kind: "moved", from: head },
        "a move onto the branch it stands on did not answer that branch",
      );
      same(
        "move",
        await repo.move(at, work, "refuse", "open", null),
        { kind: "moved", from: head },
        "a move back onto its own branch did not answer the branch it left",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: work }],
        "a worktree moved back is not listed on its own branch",
      );
    },

  "a move that makes a branch nobody has makes it where the worktree stands, its commits not yet pushed coming along, and pushes it; onto a branch that exists, commits nowhere else keep it where it was in words that name the way that brings them":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, head, made, at] = [
        branch(WORK),
        branch(`${WORK}-head`),
        branch(`${WORK}-made`),
        `${bench.base}/made`,
      ];
      const dir = await worktree(subject, at, work);
      await bench.advance(head);
      const commit = await bench.commit(at);
      same(
        "move",
        await repo.move(at, head, "make", "open", null),
        { kind: "refused", why: strandedOntoWords(work, head, 1) },
        "a move that makes a branch, onto one that exists, left a commit that is nowhere else",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: work }],
        "a refused move that makes a branch moved the worktree",
      );
      same(
        "move",
        await repo.move(at, made, "make", "open", null),
        { kind: "moved", from: work },
        "a move onto a branch nobody has did not make it",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: made }],
        "a worktree moved onto a branch it made is not listed on it",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [commit],
        "the branch made does not carry the commit the worktree stood on",
      );
      done(
        "a push of the branch made",
        await repo.push(at, push(branchRef(made), null), null),
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [],
        "the push of the branch made left commits unpushed",
      );
    },

  "a move is refused, the worktree staying where it was, with uncommitted changes, with commits on its branch that are nowhere else, onto the default branch, onto a branch another worktree holds, or onto one the remote lacks":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, head, at, other] = [
        branch(WORK),
        branch(`${WORK}-head`),
        `${bench.base}/stay`,
        `${bench.base}/holder`,
      ];
      const dir = await worktree(subject, at, work);
      await bench.advance(head);
      const stays = async (why: string): Promise<void> => {
        same(
          "worktrees",
          done("worktrees", await repo.worktrees(dir)).worktrees.filter(
            (one) => one.at === at,
          ),
          [{ at, branch: work }],
          why,
        );
      };
      await bench.touch(at);
      same(
        "move",
        await repo.move(at, head, "refuse", "open", null),
        { kind: "dirty", path: at },
        "a worktree with uncommitted changes was moved",
      );
      await stays("a refused dirty move moved the worktree");
      await bench.commit(at);
      const nowhere = await repo.move(at, head, "refuse", "open", null);
      faulted(
        nowhere,
        "refused",
        "a worktree with a commit that is nowhere else was moved off its branch",
      );
      if (nowhere.kind === "refused" && !nowhere.why.includes("1 commit"))
        fail(
          `a move refused for commits nowhere else did not say how many: ${nowhere.why}`,
        );
      await stays("a move refused for commits nowhere else moved the worktree");
      done(
        "a push of the worktree's own branch",
        await repo.push(at, push(branchRef(work), null), null),
      );
      faulted(
        await repo.move(at, branch(MAIN), "refuse", "open", null),
        "refused",
        "a worktree was moved onto the default branch",
      );
      faulted(
        await repo.move(at, branch(`${WORK}-nowhere`), "refuse", "open", null),
        "refused",
        "a worktree was moved onto a branch the remote lacks",
      );
      done(
        "addWorktree",
        await repo.addWorktree(dir, head, other, "kept-or-default"),
      );
      same(
        "move",
        await repo.move(at, head, "refuse", "open", null),
        { kind: "taken", branch: head, at: other },
        "a move onto a branch another worktree holds was not refused naming where it is held",
      );
      await stays("a refused move onto a held branch moved the worktree");
    },

  "upstream gone after merge: once the remote squashed the head branch into its default branch and deleted it, a move off it whose commits landed goes, and one that does not say so stays in words that never ask for a push":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, head, next, at] = [
        branch(WORK),
        branch(`${WORK}-landed`),
        branch(`${WORK}-next`),
        `${bench.base}/landed`,
      ];
      const dir = await worktree(subject, at, work);
      const tip = await bench.advance(head);
      await bench.advance(next);
      done(
        "a move onto the head branch",
        await repo.move(at, head, "refuse", "open", null),
      );
      await bench.commit(at);
      done(
        "a push of the head branch",
        await repo.push(at, push(branchRef(head), tip), null),
      );
      await bench.land(head);
      const kept = await repo.move(at, next, "refuse", "open", null);
      faulted(
        kept,
        "refused",
        "a move off a branch the remote deleted, not said to have landed, counted none of its commits as nowhere else",
      );
      if (kept.kind === "refused" && /push/i.test(kept.why))
        fail(
          `a move refused off a branch the remote deleted asks for a push: ${kept.why}`,
        );
      same(
        "move",
        await repo.move(at, next, "refuse", "landed", null),
        { kind: "moved", from: head },
        "a move off a branch that landed and was deleted was refused",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: next }],
        "a worktree moved off a landed branch is not listed on the branch it was moved onto",
      );
      same(
        "move",
        await repo.move(at, work, "refuse", "open", null),
        { kind: "moved", from: next },
        "a worktree moved off a landed branch did not go back onto its own",
      );
    },

  "a move is refused, nothing moved, from a HEAD on no branch and while a rebase, a merge or a cherry-pick is under way, in words that say what to finish or drop first":
    async (subject) => {
      const { repo, bench } = subject;
      const head = branch(`${WORK}-head`);
      await bench.advance(head);
      const dir = await ensured(subject);
      const refusedOn = async (
        name: string,
        ready: (at: string) => Promise<void>,
        why: (from: Branch) => string,
      ): Promise<void> => {
        const [own, at] = [branch(`${WORK}-${name}`), `${bench.base}/${name}`];
        done(
          "addWorktree",
          await repo.addWorktree(dir, own, at, "kept-or-default"),
        );
        await ready(at);
        same(
          "move",
          await repo.move(at, head, "refuse", "open", null),
          { kind: "refused", why: why(own) },
          `a move ${name} was not refused in words that say what to do first`,
        );
        same(
          "worktrees",
          done("worktrees", await repo.worktrees(dir)).worktrees.filter(
            (one) => one.at === at,
          ),
          [{ at, branch: own }],
          `a move refused ${name} moved the worktree`,
        );
      };
      await refusedOn(
        "detached",
        async (at) => {
          await bench.detach(at);
          await bench.commit(at);
        },
        detachedWords,
      );
      for (const underway of ["rebase", "merge", "cherry-pick"] as const)
        await refusedOn(
          underway,
          (at) => bench.begin(at, underway),
          (from) => underwayWords(underway, from),
        );
    },

  "a worktree whose branch was checked out by hand is moved onto that branch keeping the commits made there":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, head, at] = [
        branch(WORK),
        branch(`${WORK}-head`),
        `${bench.base}/hand`,
      ];
      const dir = await worktree(subject, at, work);
      await bench.advance(head);
      done(
        "an ensure after the head moved",
        await repo.ensure(bench.remote, "latest", null),
      );
      await bench.byHand(at, head);
      const made = await bench.commit(at);
      same(
        "move",
        await repo.move(at, head, "refuse", "open", null),
        { kind: "moved", from: work },
        "a worktree on a branch checked out by hand was not moved onto it",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: head }],
        "a worktree on a branch checked out by hand is not listed on it after the move",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [made],
        "the commit made by hand is not the worktree's one unpushed commit after the move",
      );
      same(
        "move",
        await repo.move(at, work, "refuse", "open", null),
        {
          kind: "refused",
          why: `${head} has 1 commit that is on no remote branch, so the worktree stays on ${head}, and so does the commit`,
        },
        "a worktree with a commit nowhere else was moved off the branch checked out by hand",
      );
      done(
        "a push of the commit made by hand",
        await repo.push(at, push(branchRef(head), null), null),
      );
      same(
        "move",
        await repo.move(at, work, "refuse", "open", null),
        { kind: "moved", from: head },
        "a worktree whose commits are pushed was not moved back",
      );
    },

  "a worktree whose own unpushed commits are on the branch checked out by hand is moved onto that branch, and one whose commits are not there stays":
    async (subject) => {
      const { repo, bench } = subject;
      const [work, made, head, at] = [
        branch(WORK),
        branch(`${WORK}-made`),
        branch(`${WORK}-head`),
        `${bench.base}/along`,
      ];
      const dir = await worktree(subject, at, work);
      await bench.advance(head);
      const commit = await bench.commit(at);
      await bench.byHand(at, made);
      same(
        "move",
        await repo.move(at, made, "make", "open", null),
        { kind: "moved", from: work },
        "a worktree on a branch made by hand from its own commits was not moved onto it",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at, branch: made }],
        "a worktree moved onto the branch made by hand is not listed on it",
      );
      same(
        "unpushed",
        await unpushed(subject, at),
        [commit],
        "the commit that came along is not the worktree's one unpushed commit",
      );
      await bench.byHand(at, head);
      same(
        "move",
        await repo.move(at, head, "make", "open", null),
        { kind: "refused", why: strandedOntoWords(made, head, 1) },
        "a worktree on a branch without its unpushed commit let go of the branch that holds it",
      );
    },

  "of two worktrees moved onto one branch at once exactly one is": async (
    subject,
  ) => {
    const { repo, bench } = subject;
    const [head, at, second] = [
      branch(`${WORK}-head`),
      `${bench.base}/hand`,
      `${bench.base}/second`,
    ];
    await bench.advance(head);
    const dir = await worktree(subject, at, branch(WORK));
    done(
      "addWorktree",
      await repo.addWorktree(
        dir,
        branch(`${WORK}-second`),
        second,
        "kept-or-default",
      ),
    );
    const both = await Promise.all([
      repo.move(at, head, "refuse", "open", null),
      repo.move(second, head, "refuse", "open", null),
    ]);
    same(
      "moves",
      both.map((one) => one.kind).sort(),
      ["moved", "taken"],
      "two worktrees moved onto one branch at once did not end with exactly one on it",
    );
  },

  "a reading checkout stands on no branch at the default branch the clone last fetched, is brought to it again with what was written in it thrown away, the remote cut off or not, and is listed until it is unread":
    async (subject) => {
      const { repo, bench } = subject;
      const [at, work] = [`${bench.base}/reads`, `${bench.base}/work`];
      const main = await bench.advance(branch(MAIN));
      const dir = await ensured(subject);
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "placed", commit: main },
        "a first reading checkout was not placed",
      );
      same(
        "head",
        await bench.head(at),
        { commit: main, changed: false },
        "a reading checkout does not stand at the default branch",
      );
      same(
        "readings",
        done("readings", await repo.readings(dir)).readings,
        [at],
        "the clone does not list just the reading checkout it placed",
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [],
        "a reading checkout is listed as a worktree on a branch",
      );
      faulted(
        await repo.addWorktree(dir, branch(WORK), at, "kept-or-default"),
        "refused",
        "a worktree was added where a reading checkout stands",
      );
      await bench.touch(at);
      await bench.create(at);
      const moved = await bench.advance(branch(MAIN));
      await bench.cut();
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "refreshed", commit: main },
        "a reading checkout was not brought back with the remote cut off",
      );
      same(
        "head",
        await bench.head(at),
        { commit: main, changed: false },
        "a refresh with the remote cut off did not throw away what was written, or moved past what the clone fetched",
      );
      await bench.mend();
      done(
        "an ensure after main moved",
        await repo.ensure(bench.remote, "latest", null),
      );
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "refreshed", commit: moved },
        "a reading checkout was placed again instead of refreshed",
      );
      same(
        "head",
        await bench.head(at),
        { commit: moved, changed: false },
        "a refresh did not move to the default branch as fetched",
      );
      done(
        "addWorktree",
        await repo.addWorktree(dir, branch(WORK), work, "kept-or-default"),
      );
      same(
        "worktrees",
        done("worktrees", await repo.worktrees(dir)).worktrees,
        [{ at: work, branch: branch(WORK) }],
        "a worktree beside a reading checkout is not listed alone",
      );
      done("unread", await repo.unread(at, null));
      same(
        "readings",
        done("readings", await repo.readings(dir)).readings,
        [],
        "an unread checkout is still listed",
      );
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "placed", commit: moved },
        "a checkout read again after an unread was not placed",
      );
      const before = await repo.readsNothing(at);
      done("unread", await repo.unread(at, null));
      same(
        "readsNothing before and after an unread",
        [before, await repo.readsNothing(at)],
        [false, true],
        "a folder reads nothing while it holds a checkout, or something once it is unread",
      );
      faulted(
        await repo.unread(at, null),
        "missing",
        "a reading checkout was unread twice",
      );
      done(
        "removeWorktree",
        await repo.removeWorktree(work, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a reading checkout pinned at a commit stands on no branch there, fetched by the refs the pin names with the base beside it, is put back there with what was written thrown away, is refused a commit it cannot reach, reads a commit the clone holds with the remote cut off, and goes back to the default branch when pinned at the tip":
    async (subject) => {
      const { repo, bench } = subject;
      const [at, work] = [`${bench.base}/pinned`, `${bench.base}/work`];
      const [base, pull, missing] = [
        branch(`${WORK}-base`),
        ref("refs/pull/7/head"),
        "e".repeat(40) as CommitId,
      ];
      const main = await bench.advance(branch(MAIN));
      await bench.advance(base);
      const head = await bench.offer(pull, base);
      const dir = await ensured(subject);
      const moved = await bench.advance(base);
      const fetched = (commit: CommitId): ReadingAt => ({
        kind: "commit",
        commit,
        base: null,
        from: { kind: "remote", refs: [pull, branchRef(base)] },
      });
      const held = (commit: CommitId): ReadingAt => ({
        kind: "commit",
        commit,
        base: null,
        from: { kind: "clone" },
      });
      same(
        "read",
        await repo.read(dir, at, fetched(head), null),
        { kind: "placed", commit: head },
        "a reading pinned at a pull request's head was not placed there",
      );
      same(
        "head",
        await bench.head(at),
        { commit: head, changed: false },
        "a pinned reading does not stand at its commit",
      );
      await bench.touch(at);
      await bench.create(at);
      same(
        "read",
        await repo.read(dir, at, fetched(head), null),
        { kind: "refreshed", commit: head },
        "a pinned reading was not put back at its commit",
      );
      same(
        "head",
        await bench.head(at),
        { commit: head, changed: false },
        "what was written in a pinned reading was not thrown away",
      );
      faulted(
        await repo.read(dir, at, fetched(missing), null),
        "refused",
        "a commit the refs named do not bring was read",
      );
      faulted(
        await repo.read(dir, at, held(missing), null),
        "refused",
        "a commit the clone does not hold was read",
      );
      same(
        "head",
        await bench.head(at),
        { commit: head, changed: false },
        "a refused pin moved the reading",
      );
      done(
        "addWorktree",
        await repo.addWorktree(dir, branch(WORK), work, "kept-or-default"),
      );
      const made = await bench.commit(work);
      await bench.cut();
      same(
        "read",
        await repo.read(dir, at, held(moved), null),
        { kind: "refreshed", commit: moved },
        "the base fetched beside the head is not in the clone, or a pin on the clone reached the remote",
      );
      same(
        "read",
        await repo.read(dir, at, held(made), null),
        { kind: "refreshed", commit: made },
        "a commit made in a worktree of the clone was not read with the remote cut off",
      );
      await bench.mend();
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "refreshed", commit: main },
        "a reading pinned at the tip did not go back to the default branch the clone fetched",
      );
      same(
        "head",
        await bench.head(at),
        { commit: main, changed: false },
        "a reading pinned at the tip does not stand at the default branch",
      );
      done("unread", await repo.unread(at, null));
      done(
        "removeWorktree",
        await repo.removeWorktree(work, KEEP, LIMITS, "refuse", null, always),
      );
    },

  "a reading pinned by refs on the remote at a commit the clone already holds is put back there with the remote cut off":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/pinned`;
      const [base, pull] = [branch(`${WORK}-base`), ref("refs/pull/8/head")];
      await bench.advance(base);
      const head = await bench.offer(pull, base);
      const dir = await ensured(subject);
      const pin: ReadingAt = {
        kind: "commit",
        commit: head,
        base: null,
        from: { kind: "remote", refs: [pull, branchRef(base)] },
      };
      same(
        "read",
        await repo.read(dir, at, pin, null),
        { kind: "placed", commit: head },
        "a reading pinned at a pull request's head was not placed there",
      );
      await bench.touch(at);
      await bench.cut();
      same(
        "read",
        await repo.read(dir, at, pin, null),
        { kind: "refreshed", commit: head },
        "a remote pin whose commit the clone holds was not put back with the remote cut off",
      );
      same(
        "head",
        await bench.head(at),
        { commit: head, changed: false },
        "what was written in a pinned reading was not thrown away with the remote cut off",
      );
      await bench.mend();
      done("unread", await repo.unread(at, null));
    },

  "a worktree's ignored folders are the folders git ignores in it, each named whole, and never a file, a link, a folder holding a tracked file or a repository of its own, or anything untracked; what is put aside is never listed; a missing worktree is missing":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/ignoring`;
      await worktree(subject, at, branch(`${WORK}-ignoring`));
      await bench.ignore(at, ".next");
      await bench.ignore(at, "apps/web/.next");
      await bench.ignore(at, "out");
      await bench.link(at, "out/elsewhere");
      await bench.link(at, "cache");
      await bench.ignoreFile(at, ".env");
      await bench.nest(at, "data");
      await bench.track(at, "dist");
      await bench.create(at);
      const wanted = [".next", "apps/web/.next", "out"];
      const first = done("ignored", await repo.ignored(at, everything, null));
      same(
        "ignored",
        first.folders,
        wanted,
        "the ignored folders are not the three folders git ignores whole",
      );
      await bench.fill(`${first.aside}/half`);
      same(
        "ignored",
        done("ignored", await repo.ignored(at, everything, null)).folders,
        wanted,
        "what was put aside is listed as ignored",
      );
      same(
        "ignored",
        done(
          "ignored",
          await repo.ignored(at, (path) => path.endsWith(".next"), null),
        ).folders,
        [".next", "apps/web/.next"],
        "the ignored folders were not only those asked for",
      );
      faulted(
        await repo.ignored(`${bench.base}/nowhere`, everything, null),
        "missing",
        "the ignored folders of a worktree that is not there were not missing",
      );
    },

  "a read or an unread handed a cancelled signal throws its reason and leaves the folder as it was":
    async (subject) => {
      const { repo, bench } = subject;
      const at = `${bench.base}/reads`;
      const main = await bench.advance(branch(MAIN));
      const dir = await ensured(subject);
      const stop = new AbortController();
      stop.abort("no longer wanted");
      const thrown = (work: Promise<unknown>): Promise<unknown> =>
        work.then(
          () => "answered",
          (error: unknown) => error,
        );
      same(
        "read",
        await thrown(repo.read(dir, at, TIP, stop.signal)),
        "no longer wanted",
        "a read handed a cancelled signal ran",
      );
      same(
        "readings",
        done("readings", await repo.readings(dir)).readings,
        [],
        "a read handed a cancelled signal placed a checkout",
      );
      same(
        "read",
        await repo.read(dir, at, TIP, null),
        { kind: "placed", commit: main },
        "a first reading checkout was not placed",
      );
      await bench.touch(at);
      same(
        "unread",
        await thrown(repo.unread(at, stop.signal)),
        "no longer wanted",
        "an unread handed a cancelled signal ran",
      );
      same(
        "head",
        await bench.head(at),
        { commit: main, changed: true },
        "an unread handed a cancelled signal emptied the checkout",
      );
      done("unread", await repo.unread(at, null));
    },
};

export const repoContract = (
  adapter: string,
  make: () => Promise<RepoSubject>,
): void => {
  const next = async (): Promise<RepoSubject> => ({
    ...(await make()),
    more: next,
  });
  describe(`${adapter} repo`, () => {
    for (const [clause, check] of Object.entries(repoClauses)) {
      test(clause, async () => {
        await check(await next());
      });
    }
  });
};
