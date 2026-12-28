import { describe, expect, test } from "bun:test";

import {
  branchRef,
  parseBranch,
  parseRefName,
  type Branch,
  type Push,
  type RefName,
} from "../../world/src/index";
import {
  repoClauses,
  repoContract,
  type Bench,
  type RepoSubject,
} from "./contract";
import { fakeRepo, type FakeRepo } from "./fake";
import {
  parseRemote,
  type Ensured,
  type Nested,
  type Remote,
  type Repo,
  type RepoFault,
} from "./index";

const remote = parseRemote("ssh://git.example/hours.git") as Remote;
const branch = (text: string): Branch => parseBranch(text) as Branch;
const ref = (text: string): RefName => parseRefName(text) as RefName;

const answered = <A extends { readonly kind: string }, K extends A["kind"]>(
  answer: A,
  kind: K,
): Extract<A, { readonly kind: K }> => {
  if (answer.kind !== kind)
    throw new Error(`answered ${JSON.stringify(answer)}, not ${kind}`);
  return answer as Extract<A, { readonly kind: K }>;
};

const BOTH = ["worktree", "modules"] as const;

const placed = (
  repo: FakeRepo,
  at: string,
  path: string,
  places: readonly Nested["place"][],
): string => {
  for (const place of places) answered(repo.nest(at, path, place), "put");
  return path;
};

const benchOf = (repo: FakeRepo): Bench => ({
  remote,
  base: "/work",
  touch: async (at) => answered(repo.touch(at), "touched").file,
  create: async (at) => answered(repo.create(at), "created").file,
  ignore: async (at, folder) => {
    answered(repo.ignore(at, folder, "folder"), "ignoring");
  },
  ignoreFile: async (at, name) => {
    answered(repo.ignore(at, name, "file"), "ignoring");
  },
  nest: async (at, folder) => {
    answered(repo.ignore(at, folder, "repository"), "ignoring");
  },
  track: async (at, folder) => {
    answered(repo.ignore(at, folder, "tracked"), "ignoring");
  },
  link: async (at, name) => {
    answered(repo.ignore(at, name, "link"), "ignoring");
  },
  fill: async () => {},
  ignoreNew: async (at) => answered(repo.ignoreNew(at), "ignored").file,
  large: async (at, bytes) => answered(repo.large(at, bytes), "created").file,
  nestedClone: async (at) => placed(repo, at, "vendor/lib", ["worktree"]),
  trackedClone: async (at) => placed(repo, at, "src", ["worktree"]),
  submodule: async (at) => placed(repo, at, "sub", BOTH),
  submoduleCommitted: async (at) => placed(repo, at, "sub", BOTH),
  nestedSubmoduleTagged: async (at) =>
    `${placed(repo, at, "outer", BOTH)}/inner`,
  submoduleRemoved: async (at) => placed(repo, at, "sub", ["modules"]),
  submoduleGitRm: async (at) => placed(repo, at, "sub", ["modules"]),
  submoduleElsewhere: async (at) => placed(repo, at, "sub", BOTH),
  cloneInSubmodule: async (at) => `${placed(repo, at, "sub", BOTH)}/vendor/lib`,
  ownGitSubmodule: async (at) => placed(repo, at, "own", ["worktree"]),
  filesInUninitialisedSubmodule: async (at) =>
    placed(repo, at, "blank", ["worktree"]),
  gitBelowTrackedInSubmodule: async (at) => placed(repo, at, "deep", BOTH),
  bareRepository: async (at) =>
    placed(repo, at, "vendor/store.git", ["worktree"]),
  otherCaseGitFolder: async (at) => placed(repo, at, "cased", ["worktree"]),
  ignoredClone: async (at) => placed(repo, at, "vendor/lib", ["worktree"]),
  bracketedClone: async (at) => {
    placed(repo, at, "app/[id]", ["worktree"]);
    return ["app/i", "app/d"].map(
      (file) => answered(repo.write(at, file), "written").file,
    );
  },
  kept: async (dir, changes) => repo.kept(dir, changes),
  commit: async (at) => {
    const made = repo.commit(at);
    if (made.kind !== "committed")
      throw new Error(`no commit at ${at}: ${JSON.stringify(made)}`);
    return made.commit;
  },
  advance: async (on) => {
    const made = repo.advance(remote, on);
    if (made.kind !== "advanced")
      throw new Error(`the remote did not move: ${JSON.stringify(made)}`);
    return made.commit;
  },
  offer: async (to, on) => {
    const made = repo.offer(remote, to, on);
    if (made.kind !== "offered")
      throw new Error(
        `the remote did not take the offer: ${JSON.stringify(made)}`,
      );
    return made.commit;
  },
  cut: async () => {
    repo.cut(remote);
  },
  mend: async () => {
    repo.mend(remote);
  },
  byHand: async (at, on) => {
    answered(repo.byHand(at, on), "switched");
  },
  detach: async (at) => {
    answered(repo.detach(at), "detached");
  },
  vanish: async (at) => {
    answered(repo.vanish(at), "vanished");
  },
  begin: async (at, underway) => {
    answered(repo.begin(at, underway), "begun");
  },
  land: async (on) => {
    answered(repo.land(remote, on), "landed");
  },
  tip: async (on) => repo.tip(remote, branchRef(on)),
  head: async (at) => {
    const read = repo.reading(at);
    if (read === null) throw new Error(`no reading checkout at ${at}`);
    return read;
  },
});

const served = (): FakeRepo => {
  const repo = fakeRepo();
  repo.serve(remote);
  return repo;
};

repoContract("fake", async () => {
  const repo = served();
  return { repo, bench: benchOf(repo) };
});

type Bend =
  | "forces-pushes"
  | "refuses-a-repeated-lease"
  | "clones-again"
  | "falls-back-to-its-clone"
  | "lists-clones-online"
  | "answers-unpushed-unfetched"
  | "forces-removals"
  | "canonicalises-holders"
  | "fetches-once"
  | "answers-the-old-head"
  | "squashes-onto-main"
  | "checks-out-online"
  | "counts-unpushed-from-the-default"
  | "misses-new-files"
  | "keeps-any-size"
  | "deletes-repositories";

const bent = (bend: Bend): RepoSubject => {
  const fake = served();
  const created = new Set<string>();
  let ensured = 0;
  const firstClone = async (): Promise<Ensured | RepoFault> => {
    const listed = await fake.clones();
    if (listed.kind !== "clones" || listed.clones[0] === undefined)
      return { kind: "refused", why: "no clone" };
    return { kind: "ensured", dir: listed.clones[0].dir, fetched: true };
  };
  const repo: Repo = {
    ...fake,
    fetchHeld: (on, signal, started) => fake.fetchHeld(on, signal, started),
    ensure: async (on, need, signal) => {
      ensured += 1;
      if (bend === "fetches-once" && ensured > 1) return firstClone();
      const answer = await fake.ensure(on, need, signal);
      if (answer.kind === "ensured" && bend === "clones-again")
        return {
          ...answer,
          dir: { path: `${answer.dir.path}/${ensured}` },
        };
      if (answer.kind === "unreachable" && bend === "falls-back-to-its-clone")
        return firstClone();
      return answer;
    },
    clones: async () => {
      if (bend === "lists-clones-online") {
        const fetched = await fake.ensure(remote, "latest", null);
        if (fetched.kind !== "ensured") return fetched;
      }
      return fake.clones();
    },
    addWorktree: async (dir, on, at) => {
      const answer = await fake.addWorktree(dir, on, at, "kept-or-default");
      if (answer.kind === "taken" && bend === "canonicalises-holders")
        return { ...answer, at: `/private${answer.at}` };
      return answer;
    },
    worktrees: (dir) => fake.worktrees(dir),
    checkout: async (at) => {
      if (bend === "checks-out-online") {
        const fetched = await fake.ensure(remote, "latest", null);
        if (fetched.kind !== "ensured") return fetched;
      }
      const answer = await fake.checkout(at);
      if (answer.kind !== "checkout") return answer;
      if (bend === "counts-unpushed-from-the-default")
        return {
          kind: "checkout",
          checkout: { ...answer.checkout, unpushed: answer.checkout.ahead },
        };
      if (bend === "misses-new-files" && created.has(at))
        return {
          kind: "checkout",
          checkout: { ...answer.checkout, changed: false },
        };
      return answer;
    },
    removeWorktree: async (at, changes, limits, holding, signal, wanted) => {
      if (bend === "forces-removals") fake.commit(at);
      if (bend === "keeps-any-size")
        return fake.removeWorktree(
          at,
          changes,
          { ...limits, bytes: Number.MAX_SAFE_INTEGER },
          holding,
          signal,
          wanted,
        );
      if (bend === "deletes-repositories") {
        const held = await fake.repositoriesIn(at, limits.entries, signal);
        return held.kind === "repositories"
          ? fake.removeWorktree(
              at,
              changes,
              limits,
              { delete: held.nested, whole: held.whole },
              signal,
              wanted,
            )
          : held;
      }
      return fake.removeWorktree(at, changes, limits, holding, signal, wanted);
    },
    unpushed: async (at, signal) => {
      const answer = await fake.unpushed(at, signal);
      if (
        answer.kind === "unreachable" &&
        bend === "answers-unpushed-unfetched"
      )
        return { kind: "unpushed", commits: [] };
      return answer;
    },
    push: async (at, sent, signal) => {
      const held = fake.tip(remote, sent.to);
      if (
        bend === "refuses-a-repeated-lease" &&
        sent.lease !== null &&
        held !== (sent.lease === "absent" ? null : sent.lease)
      ) {
        return {
          kind: "rejected",
          to: sent.to,
          why: "the ref has moved off the lease",
        };
      }
      const forced: Push =
        bend === "forces-pushes" ? { to: sent.to, lease: held } : sent;
      return fake.push(at, forced, signal);
    },
    landHead: (at, signal) => fake.landHead(at, signal),
    squash: async (at, base, message, head) => {
      const before = await fake.unpushed(at, null);
      const answer = await fake.squash(at, base, message, head);
      if (
        answer.kind === "squashed" &&
        bend === "answers-the-old-head" &&
        before.kind === "unpushed" &&
        before.commits[0] !== undefined
      ) {
        return { kind: "squashed", commit: before.commits[0] };
      }
      if (answer.kind === "refused" && bend === "squashes-onto-main")
        return fake.squash(at, branch("main"), message, head);
      return answer;
    },
    move: (at, to, absent, leaving, signal) =>
      fake.move(at, to, absent, leaving, signal),
    read: (dir, at, pin, signal) => fake.read(dir, at, pin, signal),
    readings: (dir) => fake.readings(dir),
    unread: (at, signal) => fake.unread(at, signal),
  };
  const bench = benchOf(fake);
  return {
    repo,
    bench: {
      ...bench,
      create: async (at) => {
        created.add(at);
        return bench.create(at);
      },
    },
  };
};

const clause = (starts: string): ((subject: RepoSubject) => Promise<void>) => {
  const found = Object.entries(repoClauses).find(([named]) =>
    named.startsWith(starts),
  );
  if (found === undefined) throw new Error(`no clause starts "${starts}"`);
  return found[1];
};

const brokenBy = async (bend: Bend, starts: string): Promise<string> => {
  try {
    await clause(starts)(bent(bend));
  } catch (error) {
    return (error as Error).message;
  }
  throw new Error(`the contract passed a repo that ${bend}`);
};

describe("the repo contract fails a repo that", () => {
  const cases: readonly (readonly [Bend, string, string])[] = [
    [
      "forces-pushes",
      "a push goes",
      "a push that is not a fast-forward went without a lease",
    ],
    [
      "refuses-a-repeated-lease",
      "a push goes",
      "a leased push repeated once it landed failed",
    ],
    [
      "clones-again",
      "a remote has one clone",
      "a second ensure made a second clone",
    ],
    [
      "falls-back-to-its-clone",
      "a remote has one clone",
      "an ensure of a remote that was cut off did not answer unreachable",
    ],
    ["lists-clones-online", "a remote has one clone", "clones failed"],
    [
      "answers-unpushed-unfetched",
      "a worktree's new commits",
      "unpushed did not answer unreachable with the remote cut off",
    ],
    [
      "forces-removals",
      "a worktree with uncommitted changes",
      "a worktree with uncommitted changes was not removed with them kept",
    ],
    [
      "canonicalises-holders",
      "a branch is checked out",
      "a held branch was not refused naming where it is held",
    ],
    [
      "fetches-once",
      "a branch is checked out",
      "a fast-forward push from a branch the remote has failed",
    ],
    [
      "answers-the-old-head",
      "a squash",
      "the branch is not the one commit the squash answered",
    ],
    [
      "squashes-onto-main",
      "a squash",
      "a squash onto a branch the clone does not have went",
    ],
    ["checks-out-online", "a checkout reads", "checkout failed"],
    [
      "counts-unpushed-from-the-default",
      "a checkout reads",
      "commits an archive ref holds still read as unpushed",
    ],
    [
      "deletes-repositories",
      "a worktree holding a clone of its own",
      "a worktree holding a repository of its own was not kept naming it",
    ],
    [
      "keeps-any-size",
      "an untracked file over the most",
      "a worktree holding an untracked file over the most was not refused naming it",
    ],
    [
      "misses-new-files",
      "a checkout reads",
      "a new file no commit holds does not read as changed",
    ],
  ];
  for (const [bend, starts, says] of cases) {
    test(bend, async () => {
      expect(await brokenBy(bend, starts)).toContain(says);
    });
  }
});

describe("the fake repo", () => {
  test("rejects a push under a lease on a ref the remote lacks, and the ref stays absent", async () => {
    const repo = served();
    const dir = answered(
      await repo.ensure(remote, "latest", null),
      "ensured",
    ).dir;
    answered(
      await repo.addWorktree(
        dir,
        branch("hours"),
        "/work/hours",
        "kept-or-default",
      ),
      "added",
    );
    const head = repo.commit("/work/hours");
    if (head.kind !== "committed") throw new Error("no commit");
    const archive = ref("refs/tend/archive/hours");

    const leased = await repo.push(
      "/work/hours",
      { to: archive, lease: head.commit },
      null,
    );

    expect(leased.kind).toBe("rejected");
    expect(repo.tip(remote, archive)).toBeNull();
  });

  test("starts a branch neither the clone nor the remote has at the remote's default branch, and refuses a remote with neither", async () => {
    const repo = served();
    const dir = answered(
      await repo.ensure(remote, "latest", null),
      "ensured",
    ).dir;
    answered(
      await repo.addWorktree(
        dir,
        branch("fresh"),
        "/work/fresh",
        "kept-or-default",
      ),
      "added",
    );
    expect(await repo.unpushed("/work/fresh", null)).toEqual({
      kind: "unpushed",
      commits: [],
    });
    expect(
      (
        await repo.addWorktree(
          dir,
          branch("again"),
          "/work/fresh",
          "kept-or-default",
        )
      ).kind,
    ).toBe("refused");
    expect(
      (
        await repo.addWorktree(
          { path: "/repos/none" },
          branch("x"),
          "/work/x",
          "kept-or-default",
        )
      ).kind,
    ).toBe("missing");
  });

  test("answers unreachable for a remote nothing serves, and moves the remote on while it is cut off", async () => {
    const repo = served();
    const elsewhere = parseRemote("ssh://git.example/other.git") as Remote;
    expect((await repo.ensure(elsewhere, "latest", null)).kind).toBe(
      "unreachable",
    );
    repo.cut(remote);
    expect(repo.advance(remote, branch("main")).kind).toBe("advanced");
    expect(repo.advance(elsewhere, branch("main")).kind).toBe("unreachable");
  });

  test("rejects a call whose caller already gave up, with its reason", async () => {
    const repo = served();
    const gone = new AbortController();
    gone.abort("no longer wanted");
    await expect(repo.ensure(remote, "latest", gone.signal)).rejects.toBe(
      "no longer wanted",
    );
    await expect(repo.unpushed("/work/x", gone.signal)).rejects.toBe(
      "no longer wanted",
    );
    await expect(
      repo.push(
        "/work/x",
        { to: ref("refs/heads/x"), lease: null },
        gone.signal,
      ),
    ).rejects.toBe("no longer wanted");
  });
});
