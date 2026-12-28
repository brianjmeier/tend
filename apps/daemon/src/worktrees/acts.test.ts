import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake";
import {
  parseRemote,
  type Remote,
  type Repo,
} from "../../../../packages/repo/src/index";
import { done, doneAll } from "../../../../packages/tend/src/answers";
import { landedAnswer, movedAnswer } from "../../../../packages/tend/src/land";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import {
  localMachine,
  parseBranch,
  parseRefName,
  type Branch,
  type BranchAt,
  type CommitId,
  type Push,
  type RefName,
} from "../../../../packages/world/src/index";
import { worktreeActs, type WorktreeActs } from "./acts";
import type { BranchUse } from "../../../../packages/tend/src/branch";

const ORIGIN = parseRemote("git@example.com:tend/garden.git") as Remote;
const OWN = parseBranch("builder-1") as Branch;
const AT = "/work/tendies/builder-1";
const BUILDER = TendyId.spelled("t-builder");
const ref = (text: string): RefName => parseRefName(text) as RefName;

const entry = (worktree: string | null): RosterEntry => ({
  id: BUILDER,
  name: "builder 1",
  role: RoleId.spelled("builder"),
  parent: null,
  machine: localMachine(),
  worktree,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

type Bench = {
  readonly repo: FakeRepo;
  readonly acts: WorktreeActs;
  readonly put: (one: RosterEntry | null) => void;
};

const bench = async (
  over: (repo: FakeRepo) => Repo = (repo) => repo,
): Promise<Bench> => {
  const repo = fakeRepo();
  repo.serve(ORIGIN);
  const ensured = await repo.ensure(ORIGIN, "latest", null);
  if (ensured.kind !== "ensured")
    throw new Error("the fake remote did not clone");
  await repo.addWorktree(ensured.dir, OWN, AT, "kept-or-default");
  repo.commit(AT);
  let held: RosterEntry | null = entry(AT);
  return {
    repo,
    acts: worktreeActs(
      { get: (id) => (held !== null && held.id === id ? held : null) },
      over(repo),
    ),
    put: (one) => {
      held = one;
    },
  };
};

const live = (): AbortSignal => new AbortController().signal;
const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;
const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : "";

describe("a push from a Tendy's worktree", () => {
  test("an origin whose GitHub CLI is not signed in refuses the push and the move as unreachable, naming the machine and the command to run there", async () => {
    const out = {
      kind: "signed-out",
      remote: parseRemote("https://github.com/o/shed.git") as Remote,
      cli: "gh",
      state: "unconfirmed",
      where: "Moss's bench",
    } as const;
    const b = await bench((repo) => ({
      ...repo,
      push: async () => out,
      move: async () => out,
    }));
    const answers = [
      await b.acts.push(
        BUILDER,
        { to: ref("refs/heads/builder-1"), lease: null },
        live(),
      ),
      await b.acts.move(
        BUILDER,
        { kind: "branch", branch: parseBranch("fix-gate") as Branch },
        "open",
        live(),
      ),
    ];
    const words =
      "https://github.com/o/shed.git could not be reached: Tend signs in to GitHub through GitHub's CLI, gh, and gh could not confirm that it is signed in to GitHub on Moss's bench (it is not signed in there, or GitHub cannot be reached from there). To sign in, run this on Moss's bench, then try again:\ngh auth login";
    expect(answers.map((one) => [kindOf(one), whyOf(one)])).toEqual([
      ["unreachable", words],
      ["unreachable", words],
    ]);
  });

  test("a fast-forward push of a branch the remote lacks goes leased on its absence and is checked as making it; once the remote has it, a push is checked as a write", async () => {
    const b = await bench();
    const uses: BranchUse[] = [];
    const leases: Push["lease"][] = [];
    const acts = worktreeActs(
      { get: (id) => (id === BUILDER ? entry(AT) : null) },
      {
        ...b.repo,
        push: (at, push, signal) => {
          leases.push(push.lease);
          return b.repo.push(at, push, signal);
        },
      },
      async (_by, _remote, _branch, use) => {
        uses.push(use);
        return null;
      },
    );
    const plain = { to: ref("refs/heads/builder-1"), lease: null };
    const first = await acts.push(BUILDER, plain, live());
    b.repo.commit(AT);
    const again = await acts.push(BUILDER, plain, live());
    expect([first.kind, again.kind, uses, leases]).toEqual([
      "done",
      "done",
      ["creates", "writes"],
      ["absent", null],
    ]);
  });

  test("a remote whose tip cannot be read is taken as having the branch: the push asks the other machines and goes no further while one does not answer, never leased on absence", async () => {
    const silent = "mac did not answer within 15 s, so it is not read";
    const cases: readonly ((repo: FakeRepo) => Repo)[] = [
      (repo) => {
        repo.cut(ORIGIN);
        return repo;
      },
      (repo) => ({
        ...repo,
        remoteTip: async () => ({
          kind: "refused",
          why: "ls-remote timed out",
        }),
      }),
    ];
    const seen = [];
    for (const over of cases) {
      const b = await bench();
      const uses: BranchUse[] = [];
      const leases: Push["lease"][] = [];
      const repo = over(b.repo);
      const acts = worktreeActs(
        { get: (id) => (id === BUILDER ? entry(AT) : null) },
        {
          ...repo,
          push: (at, push, signal) => {
            leases.push(push.lease);
            return repo.push(at, push, signal);
          },
        },
        async (_by, _remote, _branch, use) => {
          uses.push(use);
          return silent;
        },
      );
      const pushed = await acts.push(
        BUILDER,
        { to: ref("refs/heads/builder-1"), lease: null },
        live(),
      );
      seen.push([kindOf(pushed), whyOf(pushed), uses, leases]);
    }
    expect(seen).toEqual([
      ["denied", silent, ["writes"], []],
      ["denied", silent, ["writes"], []],
    ]);
  });

  test("the branch the worktree holds lands on the remote", async () => {
    const b = await bench();
    const answer = await b.acts.push(
      BUILDER,
      { to: ref("refs/heads/builder-1"), lease: null },
      live(),
    );
    expect([
      answer,
      b.repo.tip(ORIGIN, ref("refs/heads/builder-1")) !== null,
    ]).toEqual([done("pushed", "refs/heads/builder-1"), true]);
  });

  test("any other ref is refused naming the branch it may push, and nothing lands", async () => {
    const b = await bench();
    const main = b.repo.tip(ORIGIN, ref("refs/heads/main"));
    const others = await Promise.all(
      ["refs/heads/main", "refs/tend/builder-1", "refs/tags/v1"].map((to) =>
        b.acts.push(BUILDER, { to: ref(to), lease: null }, live()),
      ),
    );
    expect(others.map(kindOf)).toEqual(["denied", "denied", "denied"]);
    expect(whyOf(others[0]!)).toBe(
      "this worktree may push only refs/heads/builder-1, the branch it holds, not refs/heads/main: put the worktree on that branch with branch.stand first, then push again",
    );
    expect([
      b.repo.tip(ORIGIN, ref("refs/heads/main")),
      b.repo.tip(ORIGIN, ref("refs/tend/builder-1")),
      b.repo.tip(ORIGIN, ref("refs/tags/v1")),
    ]).toEqual([main, null, null]);
  });

  test("a lease that no longer holds is refused in the repository's words", async () => {
    const b = await bench();
    await b.acts.push(
      BUILDER,
      { to: ref("refs/heads/builder-1"), lease: null },
      live(),
    );
    b.repo.advance(ORIGIN, OWN);
    const stale = "0".repeat(40) as CommitId;
    const answer = await b.acts.push(
      BUILDER,
      { to: ref("refs/heads/builder-1"), lease: stale },
      live(),
    );
    expect([kindOf(answer), whyOf(answer)]).toEqual([
      "invalid",
      "refs/heads/builder-1 was rejected: the ref has moved off the lease",
    ]);
  });

  test("the call's signal reaches the repository", async () => {
    const seen: (AbortSignal | null)[] = [];
    const b = await bench((repo) => ({
      ...repo,
      push: (at, push, signal) => {
        seen.push(signal);
        return repo.push(at, push, signal);
      },
    }));
    const signal = live();
    await b.acts.push(
      BUILDER,
      { to: ref("refs/heads/builder-1"), lease: null },
      signal,
    );
    expect(seen).toEqual([signal]);
  });
});

const SOME_HEAD: BranchAt = {
  branch: OWN,
  head: "00000000000000000000000000000000000000a1" as CommitId,
};

const tipOf = async (b: { readonly repo: FakeRepo }): Promise<BranchAt> => {
  const left = await b.repo.unpushed(AT, null);
  if (left.kind !== "unpushed") throw new Error(`no head at ${AT}`);
  return { branch: OWN, head: left.commits[0]! };
};

describe("a squash in a Tendy's worktree", () => {
  test("answers the one commit it made", async () => {
    const b = await bench();
    const answer = await b.acts.squash(
      BUILDER,
      "main" as Branch,
      "one commit",
      await tipOf(b),
      live(),
    );
    expect(kindOf(answer)).toBe("done");
    const after = await b.repo.checkout(AT);
    expect(after.kind === "checkout" ? after.checkout.ahead : after).toBe(1);
  });

  test("a cancelled call never reaches the repository", async () => {
    const squashes: string[] = [];
    const b = await bench((repo) => ({
      ...repo,
      squash: (at, base, message, head) => {
        squashes.push(at);
        return repo.squash(at, base, message, head);
      },
    }));
    const stop = new AbortController();
    stop.abort(new Error("the person cancelled it"));
    const answer = await b.acts.squash(
      BUILDER,
      "main" as Branch,
      "one commit",
      SOME_HEAD,
      stop.signal,
    );
    expect([kindOf(answer), whyOf(answer), squashes]).toEqual([
      "gone",
      "the call was cancelled: the person cancelled it",
      [],
    ]);
  });
});

describe("a landing from a Tendy's worktree", () => {
  const MAIN = ref("refs/heads/main");
  const MOSS = TendyId.spelled("t-moss");
  const MOSS_AT = "/work/tendies/moss";
  const branchOf = (text: string): Branch => {
    const parsed = parseBranch(text);
    if (typeof parsed !== "string") throw new Error(`${text} is no branch`);
    return parsed;
  };

  const shared = async (): Promise<{
    readonly repo: FakeRepo;
    readonly acts: WorktreeActs;
  }> => {
    const b = await bench();
    const ensured = await b.repo.ensure(ORIGIN, "latest", null);
    if (ensured.kind !== "ensured")
      throw new Error("the fake remote did not clone");
    await b.repo.addWorktree(
      ensured.dir,
      branchOf("moss"),
      MOSS_AT,
      "kept-or-default",
    );
    b.repo.commit(MOSS_AT);
    const moss: RosterEntry = { ...entry(MOSS_AT), id: MOSS, name: "Moss" };
    const fern = entry(AT);
    return {
      repo: b.repo,
      acts: worktreeActs(
        { get: (id) => [fern, moss].find((one) => one.id === id) ?? null },
        b.repo,
      ),
    };
  };

  test("the caller's own worktree's head lands on the default branch and the answer names both; once there it is already there, and another Tendy's head never goes with it", async () => {
    const { repo, acts } = await shared();
    const fern = repo.commit(AT);
    if (fern.kind !== "committed") throw new Error("no commit");
    const landed = await acts.land(BUILDER, live());
    const again = await acts.land(BUILDER, live());
    expect([landed, again, repo.tip(ORIGIN, MAIN)]).toEqual([
      landedAnswer(branchOf("main"), fern.commit),
      doneAll({
        already: `main already holds ${fern.commit}, this worktree's HEAD, so nothing new landed`,
        commit: fern.commit,
      }),
      fern.commit,
    ]);
  });

  test("a default branch that moved on refuses the landing in words that say to rebase, check and land again, and the remote stays as it was", async () => {
    const { repo, acts } = await shared();
    const moved = repo.advance(ORIGIN, branchOf("main"));
    const refusedLanding = await acts.land(MOSS, live());
    expect([refusedLanding, repo.tip(ORIGIN, MAIN)]).toEqual([
      movedAnswer(branchOf("main")),
      moved.kind === "advanced" ? moved.commit : null,
    ]);
    expect(whyOf(refusedLanding)).toBe(
      "main moved on since this worktree's branch left it, so its head is not a fast-forward of main and nothing landed: rebase on main, run your checks again and land again",
    );
  });

  test("a push to the default branch is still refused in the words it had before, after a landing too", async () => {
    const { acts } = await shared();
    await acts.land(BUILDER, live());
    const pushed = await acts.push(BUILDER, { to: MAIN, lease: null }, live());
    expect([kindOf(pushed), whyOf(pushed)]).toEqual([
      "denied",
      "this worktree may push only refs/heads/builder-1, the branch it holds, not refs/heads/main: put the worktree on that branch with branch.stand first, then push again",
    ]);
  });

  test("a Tendy with no worktree, one not on the roster, and a remote cut off are refused as a push is, and nothing lands", async () => {
    const b = await bench();
    const before = b.repo.tip(ORIGIN, MAIN);
    const landing = async (): Promise<readonly string[]> => {
      const landed = await b.acts.land(BUILDER, live());
      return [kindOf(landed), whyOf(landed)];
    };
    b.put(entry(null));
    const none = await landing();
    b.put(null);
    const unknown = await landing();
    b.put(entry(AT));
    b.repo.cut(ORIGIN);
    const cut = await landing();
    expect([none, unknown, cut]).toEqual([
      ["invalid", "builder 1 has no worktree"],
      ["unknown", `no Tendy ${BUILDER} is on the roster`],
      ["unreachable", `${ORIGIN} cannot be reached`],
    ]);
    expect(b.repo.tip(ORIGIN, MAIN)).toBe(before);
  });
});

describe("a rebase in a Tendy's worktree", () => {
  test("answers the commit the branch then stands at", async () => {
    const b = await bench();
    const before = await tipOf(b);
    const answer = await b.acts.rebase(
      BUILDER,
      "main" as Branch,
      before,
      live(),
    );
    expect([kindOf(answer), await tipOf(b)]).toEqual([
      "done",
      answer.kind === "done"
        ? { branch: OWN, head: answer.done.rebased as CommitId }
        : before,
    ]);
  });

  test("a cancelled call never reaches the repository", async () => {
    const rebases: string[] = [];
    const b = await bench((repo) => ({
      ...repo,
      rebase: (at, base, head, signal) => {
        rebases.push(at);
        return repo.rebase(at, base, head, signal);
      },
    }));
    const stop = new AbortController();
    stop.abort(new Error("the person cancelled it"));
    const answer = await b.acts.rebase(
      BUILDER,
      "main" as Branch,
      SOME_HEAD,
      stop.signal,
    );
    expect([kindOf(answer), rebases]).toEqual(["gone", []]);
  });
});

describe("whose worktree", () => {
  test("a Tendy with no worktree, one not on the roster, and one whose worktree the repository does not list are refused naming why, for a push and a squash alike", async () => {
    const b = await bench();
    const both = async (): Promise<readonly string[]> => {
      const pushed = await b.acts.push(
        BUILDER,
        { to: ref("refs/heads/builder-1"), lease: null },
        live(),
      );
      const squashed = await b.acts.squash(
        BUILDER,
        "main" as Branch,
        "one commit",
        SOME_HEAD,
        live(),
      );
      return [kindOf(pushed), whyOf(pushed), kindOf(squashed), whyOf(squashed)];
    };
    b.put(entry(null));
    const none = await both();
    b.put(null);
    const unknown = await both();
    b.put(entry("/work/tendies/elsewhere"));
    const unlisted = await both();
    expect([none, unknown, unlisted]).toEqual([
      [
        "invalid",
        "builder 1 has no worktree",
        "invalid",
        "builder 1 has no worktree",
      ],
      [
        "unknown",
        "no Tendy t-builder is on the roster",
        "unknown",
        "no Tendy t-builder is on the roster",
      ],
      [
        "gone",
        "the repository lists no worktree at /work/tendies/elsewhere, where builder 1's should be",
        "gone",
        "the repository lists no worktree at /work/tendies/elsewhere, where builder 1's should be",
      ],
    ]);
    expect(b.repo.tip(ORIGIN, ref("refs/heads/builder-1"))).toBeNull();
  });
});

const FIXER = TendyId.spelled("t-fixer");
const HOLDER = TendyId.spelled("t-holder");
const HEAD = parseBranch("fix/shelf-7") as Branch;
const FIXER_AT = "/work/tendies/t-fixer";
const HOLDER_AT = "/work/tendies/t-holder";

const tendyAt = (
  id: TendyId,
  name: string,
  worktree: string | null,
): RosterEntry => ({ ...entry(worktree), id, name });

type Moves = {
  readonly repo: FakeRepo;
  readonly acts: WorktreeActs;
  readonly head: CommitId;
  readonly put: (one: RosterEntry) => void;
};

const moves = async (): Promise<Moves> => {
  const repo = fakeRepo();
  repo.serve(ORIGIN);
  const made = repo.advance(ORIGIN, HEAD);
  if (made.kind !== "advanced")
    throw new Error("the fake remote did not take the pull request's branch");
  const ensured = await repo.ensure(ORIGIN, "latest", null);
  if (ensured.kind !== "ensured")
    throw new Error("the fake remote did not clone");
  await repo.addWorktree(
    ensured.dir,
    parseBranch("t-fixer") as Branch,
    FIXER_AT,
    "kept-or-default",
  );
  const held = new Map<TendyId, RosterEntry>([
    [FIXER, tendyAt(FIXER, "Fennel", FIXER_AT)],
    [HOLDER, tendyAt(HOLDER, "Sorrel", HOLDER_AT)],
  ]);
  const acts = worktreeActs({ get: (id) => held.get(id) ?? null }, repo);
  return { repo, acts, head: made.commit, put: (one) => held.set(one.id, one) };
};

const onHead = { kind: "branch", branch: HEAD } as const;

describe("a Tendy's worktree moved onto a branch", () => {
  test("a detached checkout cannot report the former branch as its own", async () => {
    const m = await moves();
    m.repo.detach(FIXER_AT);
    expect((await m.acts.here(FIXER)).kind).toBe("none");
  });

  test("a checkout switched by hand says which branch it is on, and branch.stand on that branch makes it the one it holds", async () => {
    const m = await moves();
    m.repo.byHand(FIXER_AT, HEAD);
    const before = await m.acts.here(FIXER);
    const moved = await m.acts.move(
      FIXER,
      { kind: "make", branch: HEAD },
      "open",
      live(),
    );
    expect([before, kindOf(moved), await m.acts.here(FIXER)]).toEqual([
      {
        kind: "none",
        why: `the worktree's HEAD is on ${HEAD}, not on t-fixer, the branch it holds, so nothing lands: switch back to t-fixer first, or keep ${HEAD} by naming it to branch.stand`,
      },
      "done",
      { kind: "worktree", remote: ORIGIN, branch: HEAD },
    ]);
  });

  test("pushes that branch under a lease from then on, and no longer its own", async () => {
    const m = await moves();
    const moved = await m.acts.move(FIXER, onHead, "open", live());
    m.repo.commit(FIXER_AT);
    const pushed = await m.acts.push(
      FIXER,
      { to: ref("refs/heads/fix/shelf-7"), lease: m.head },
      live(),
    );
    const own = await m.acts.push(
      FIXER,
      { to: ref("refs/heads/t-fixer"), lease: null },
      live(),
    );
    expect([kindOf(moved), pushed, kindOf(own), whyOf(own)]).toEqual([
      "done",
      done("pushed", "refs/heads/fix/shelf-7"),
      "denied",
      "this worktree may push only refs/heads/fix/shelf-7, the branch it holds, not refs/heads/t-fixer: put the worktree on that branch with branch.stand first, then push again",
    ]);
    expect(m.repo.tip(ORIGIN, ref("refs/heads/fix/shelf-7"))).not.toBe(m.head);
  });

  test("moved back onto its own branch, it pushes that one again and the other is refused", async () => {
    const m = await moves();
    await m.acts.move(FIXER, onHead, "open", live());
    const back = await m.acts.move(FIXER, { kind: "own" }, "open", live());
    const other = await m.acts.push(
      FIXER,
      { to: ref("refs/heads/fix/shelf-7"), lease: m.head },
      live(),
    );
    const own = await m.acts.push(
      FIXER,
      { to: ref("refs/heads/t-fixer"), lease: null },
      live(),
    );
    expect([kindOf(back), kindOf(other), whyOf(other), own]).toEqual([
      "done",
      "denied",
      "this worktree may push only refs/heads/t-fixer, the branch it holds, not refs/heads/fix/shelf-7: put the worktree on that branch with branch.stand first, then push again",
      done("pushed", "refs/heads/t-fixer"),
    ]);
  });

  test("answers where the worktree stands, and that a Tendy with none has none", async () => {
    const m = await moves();
    const before = await m.acts.here(FIXER);
    await m.acts.move(FIXER, onHead, "open", live());
    const after = await m.acts.here(FIXER);
    m.put(tendyAt(FIXER, "Fennel", null));
    expect([before, after, await m.acts.here(FIXER)]).toEqual([
      {
        kind: "worktree",
        remote: ORIGIN,
        branch: parseBranch("t-fixer") as Branch,
      },
      { kind: "worktree", remote: ORIGIN, branch: HEAD },
      { kind: "none", why: "Fennel has no worktree" },
    ]);
  });

  test("a Tendy with no worktree is put on its own branch with nothing to move, and is refused any other", async () => {
    const m = await moves();
    m.put(tendyAt(FIXER, "Fennel", null));
    const own = await m.acts.move(FIXER, { kind: "own" }, "open", live());
    const other = await m.acts.move(FIXER, onHead, "open", live());
    expect([kindOf(own), kindOf(other), whyOf(other)]).toEqual([
      "done",
      "invalid",
      "Fennel has no worktree",
    ]);
  });

  test("is refused in words a Tendy acts on, the worktree staying where it was: changes, stranded commits, the default branch, a branch another Tendy's worktree holds, a branch the remote lacks", async () => {
    const m = await moves();
    m.repo.touch(FIXER_AT);
    const dirty = await m.acts.move(FIXER, onHead, "open", live());
    m.repo.commit(FIXER_AT);
    const stranded = await m.acts.move(FIXER, onHead, "open", live());
    await m.acts.push(
      FIXER,
      { to: ref("refs/heads/t-fixer"), lease: null },
      live(),
    );
    const main = await m.acts.move(
      FIXER,
      { kind: "branch", branch: parseBranch("main") as Branch },
      "open",
      live(),
    );
    const absent = await m.acts.move(
      FIXER,
      { kind: "branch", branch: parseBranch("fix/nowhere") as Branch },
      "open",
      live(),
    );
    const ensured = await m.repo.ensure(ORIGIN, "latest", null);
    if (ensured.kind !== "ensured")
      throw new Error("the fake remote did not clone");
    await m.repo.addWorktree(ensured.dir, HEAD, HOLDER_AT, "kept-or-default");
    const taken = await m.acts.move(FIXER, onHead, "open", live());
    expect(
      [dirty, stranded, main, absent, taken].map((one) => [
        kindOf(one),
        whyOf(one),
      ]),
    ).toEqual([
      [
        "invalid",
        "Fennel's worktree has changes that are not committed, so it stays on t-fixer: commit them or drop them first",
      ],
      [
        "denied",
        "t-fixer has 1 commit that is on no remote branch, so the worktree stays on t-fixer, and so does the commit",
      ],
      [
        "denied",
        `main is the default branch of ${ORIGIN}, and a worktree is never moved onto it`,
      ],
      ["denied", `${ORIGIN} has no branch fix/nowhere`],
      [
        "denied",
        "Tend reserves fix/shelf-7 for Sorrel's worktree while it is checked out there or a Git operation is in progress.",
      ],
    ]);
    expect(await m.acts.here(FIXER)).toEqual({
      kind: "worktree",
      remote: ORIGIN,
      branch: parseBranch("t-fixer") as Branch,
    });
    m.repo.detach(HOLDER_AT);
    expect(await m.acts.move(FIXER, onHead, "open", live())).toEqual(
      done("on", HEAD),
    );
    expect(
      kindOf(
        await m.acts.push(
          HOLDER,
          { to: ref("refs/heads/fix/shelf-7"), lease: null },
          live(),
        ),
      ),
    ).toBe("denied");
  });
});

describe("a Tendy's worktree let go of a branch", () => {
  test("standing on it, the worktree goes back to its own branch; standing elsewhere, it stays where it is", async () => {
    const m = await moves();
    const other = parseBranch("fix/shelf-8") as Branch;
    m.repo.advance(ORIGIN, other);
    await m.acts.move(FIXER, onHead, "open", live());
    const elsewhere = await m.acts.move(
      FIXER,
      { kind: "off", branch: other },
      "open",
      live(),
    );
    const stayed = await m.acts.here(FIXER);
    const off = await m.acts.move(
      FIXER,
      { kind: "off", branch: HEAD },
      "open",
      live(),
    );
    expect([
      kindOf(elsewhere),
      stayed,
      kindOf(off),
      await m.acts.here(FIXER),
    ]).toEqual([
      "done",
      { kind: "worktree", remote: ORIGIN, branch: HEAD },
      "done",
      {
        kind: "worktree",
        remote: ORIGIN,
        branch: parseBranch("t-fixer") as Branch,
      },
    ]);
  });

  test("off a branch the remote squashed and deleted, the worktree goes home when the branch landed, and stays in words that ask for no push when not said", async () => {
    const m = await moves();
    await m.acts.move(FIXER, onHead, "open", live());
    m.repo.commit(FIXER_AT);
    await m.acts.push(
      FIXER,
      { to: ref("refs/heads/fix/shelf-7"), lease: m.head },
      live(),
    );
    m.repo.land(ORIGIN, HEAD);
    const kept = await m.acts.move(
      FIXER,
      { kind: "off", branch: HEAD },
      "open",
      live(),
    );
    const landed = await m.acts.move(
      FIXER,
      { kind: "off", branch: HEAD },
      "landed",
      live(),
    );
    expect([
      kindOf(kept),
      /push/i.test(whyOf(kept)),
      kindOf(landed),
      await m.acts.here(FIXER),
    ]).toEqual([
      "denied",
      false,
      "done",
      {
        kind: "worktree",
        remote: ORIGIN,
        branch: parseBranch("t-fixer") as Branch,
      },
    ]);
  });

  test("a Tendy with no worktree lets go of any branch with nothing to move", async () => {
    const m = await moves();
    m.put(tendyAt(FIXER, "Fennel", null));
    expect(
      kindOf(
        await m.acts.move(FIXER, { kind: "off", branch: HEAD }, "open", live()),
      ),
    ).toBe("done");
  });
});
