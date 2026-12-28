import { describe, expect, test } from "bun:test";

import { TendyId } from "../../../../packages/protocol/src/index";
import {
  fakeRepo,
  foldered,
  type FakeRepo,
} from "../../../../packages/repo/src/fake";
import {
  nestedWords,
  oversizedWords,
  parseRemote,
  type Remote,
  type Repo,
  type Worktree,
} from "../../../../packages/repo/src/index";
import {
  FAKE_START,
  manualClock,
  memFiles,
} from "../../../../packages/world/src/fake";
import {
  parseBranch,
  parseRefName,
  TIP,
  type Branch,
  type CommitId,
  type Files,
  type RefName,
} from "../../../../packages/world/src/index";
import {
  strays,
  SWEEP_EVERY_MS,
  sweepEvery,
  worktrees,
  type CheckedOut,
  type Held,
  type Fate,
  type Stranger,
  type Swept,
  type Worktrees,
} from "./index";

const ROOT = "/work/tendies";
const REMOVED = { kind: "removed", changes: null } as const;
const LARGEST = 1000;
const LIMITS = { bytes: LARGEST, entries: 1_000_000 } as const;
const SAVES = parseRefName("refs/tend/changes/t-ash/ash-work") as RefName;
const EMPTY = { holds: [], whole: true } as const;
const remote = parseRemote("ssh://git.example/hours.git") as Remote;
const branch = (text: string): Branch => parseBranch(text) as Branch;
const ash = TendyId.spelled("t-ash");
const birch = TendyId.spelled("t-birch");
const cedar = TendyId.spelled("t-cedar");
const keptAt = (owner: TendyId, commit: CommitId): RefName =>
  parseRefName(`refs/tend/commits/${owner}/${commit}`) as RefName;

const committed = (repo: FakeRepo, at: string): CommitId => {
  const made = repo.commit(at);
  if (made.kind !== "committed") throw new Error(`no commit at ${at}`);
  return made.commit;
};

const served = (): FakeRepo => {
  const repo = fakeRepo();
  repo.serve(remote);
  return repo;
};

const overIn = (repo: Repo, files: Files): Worktrees => {
  const made = worktrees(foldered(repo, files), files, ROOT, LIMITS);
  if ("kind" in made) throw new Error(made.why);
  return made;
};

const over = (repo: Repo): Worktrees => overIn(repo, memFiles());

const heldBy = async (kept: Worktrees): Promise<readonly Held[]> => {
  const answer = await kept.held();
  if (answer.kind !== "held")
    throw new Error(`answered ${JSON.stringify(answer)}`);
  return answer.held;
};

const endedBut =
  (live: readonly TendyId[]) =>
  (owner: TendyId): Fate =>
    live.includes(owner) ? "live" : "ended";

const sweptBy = async (
  kept: Worktrees,
  live: readonly TendyId[],
): Promise<readonly Swept[]> => {
  const answer = await kept.sweep(endedBut(live), null);
  if (answer.kind !== "swept")
    throw new Error(`answered ${JSON.stringify(answer)}`);
  return answer.swept;
};

const tree = (answer: CheckedOut): Worktree => {
  if (answer.kind !== "checked-out")
    throw new Error(`answered ${JSON.stringify(answer)}`);
  return answer.worktree;
};

const counted = (
  repo: FakeRepo,
): { readonly repo: Repo; readonly ensures: () => number } => {
  let ensures = 0;
  return {
    repo: {
      ...repo,
      ensure: (on, need, signal) => {
        ensures += 1;
        return repo.ensure(on, need, signal);
      },
    },
    ensures: () => ensures,
  };
};

describe("worktrees", () => {
  test("two Tendies on one repository share one clone, each in its own worktree, and held lists both with their owners", async () => {
    const fake = served();
    const { repo, ensures } = counted(fake);
    const kept = over(repo);

    const first = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const second = tree(
      await kept.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );

    const clones = await fake.clones();
    expect(clones.kind === "clones" ? clones.clones.length : null).toBe(1);
    expect(ensures()).toBe(2);
    expect(first).toEqual({ at: `${ROOT}/t-ash`, branch: branch("ash-work") });
    expect(await heldBy(kept)).toEqual([
      { owner: ash, remote, worktree: first },
      { owner: birch, remote, worktree: second },
    ]);
  });

  test("restore preserves an attached checkout in a merge while writes remain refused", async () => {
    const fake = served();
    const kept = over(fake);
    const spec = {
      remote,
      branch: branch("merge"),
      from: "kept-or-default",
    } as const;
    const first = tree(await kept.checkout(ash, spec, null));
    fake.begin(first.at, "merge");
    expect((await kept.checkout(ash, spec, null)).kind).toBe("checked-out");
    expect((await kept.giveUp(first, "refuse", null, () => true)).kind).toBe(
      "failed",
    );
  });

  test("restoring a Tendy cannot report success from a stale assignment after detach", async () => {
    const fake = served();
    const kept = over(fake);
    const spec = {
      remote,
      branch: branch("owned"),
      from: "kept-or-default",
    } as const;
    const first = tree(await kept.checkout(ash, spec, null));
    fake.detach(first.at);
    fake.commit(first.at);
    expect((await kept.checkout(ash, spec, null)).kind).toBe("refused");
    expect((await heldBy(kept)).length).toBe(1);
  });

  test("a branch another Tendy holds is refused naming the holder", async () => {
    const kept = over(served());
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("shared"), from: "kept-or-default" },
        null,
      ),
    );

    expect(
      await kept.checkout(
        birch,
        { remote, branch: branch("shared"), from: "kept-or-default" },
        null,
      ),
    ).toEqual({ kind: "branch-held", by: ash });
  });

  test("give up removes the worktree and keeps the clone, and held no longer lists it", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );

    expect(await kept.giveUp(held, "refuse", null, () => true)).toEqual({
      kind: "removed",
      changes: null,
    });
    expect(await heldBy(kept)).toEqual([]);
    const clones = await fake.clones();
    expect(clones.kind === "clones" ? clones.clones.length : null).toBe(1);
    expect(await fake.checkout(held.at)).toEqual({
      kind: "missing",
      path: held.at,
    });
  });

  test("give up with unpushed commits sends nothing to the remote: they are kept on a ref in the clone, and laid back once the worktree is gone", async () => {
    const fake = served();
    const pushes: RefName[] = [];
    const kept = over({
      ...fake,
      push: async (at, push, signal) => {
        pushes.push(push.to);
        return fake.push(at, push, signal);
      },
    });
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const made = fake.commit(held.at);
    if (made.kind !== "committed") throw new Error("no commit");

    const ref = keptAt(ash, made.commit);
    expect(await kept.giveUp(held, "refuse", null, () => true)).toEqual({
      kind: "archived",
      ref,
      changes: null,
    });
    expect([pushes, fake.tip(remote, ref), await heldBy(kept)]).toEqual([
      [],
      null,
      [],
    ]);

    const again = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-again"), from: "kept-or-default" },
        null,
      ),
    );
    expect([
      await kept.layBackCommits(again, ref),
      await fake.unpushed(again.at, null),
    ]).toEqual([
      { kind: "laid-back" },
      { kind: "unpushed", commits: [made.commit] },
    ]);
  });

  test("give up that cannot remove the worktree leaves no ref behind, however often it is tried", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.detach(held.at);
    const clones = await fake.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;
    const seen: unknown[] = [];
    for (let tries = 0; tries < 3; tries += 1) {
      fake.commit(held.at);
      const gave = await kept.giveUp(held, "refuse", null, () => true);
      seen.push([gave.kind, fake.commitsKept(dir!)]);
    }
    expect(seen).toEqual([
      ["failed", []],
      ["failed", []],
      ["failed", []],
    ]);
  });

  test("a leftover folder that cannot be deleted is reported once, by its path and why, and the rest of the round goes on", async () => {
    const fake = served();
    const stuck = [
      { at: `${ROOT}/t-ash.going`, why: "permission denied" },
      { at: `${ROOT}/t-birch.going`, why: "the disk is read-only" },
    ];
    const kept = over({
      ...fake,
      clearGoing: async () => ({ kind: "cleared", stuck }),
    });
    const clock = manualClock(FAKE_START);
    const reports: string[] = [];
    let rounds = 0;
    const stop = new AbortController();
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      clock,
      (what, error) => reports.push(`${what}: ${String(error)}`),
      () => {},
      () => {},
      async () => {
        rounds += 1;
      },
      stop.signal,
    );
    const settle = async (): Promise<void> => {
      for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    };
    await settle();
    clock.advance(SWEEP_EVERY_MS);
    await settle();
    stop.abort();
    await sweeping;
    expect([rounds, reports]).toEqual([
      2,
      stuck.map(
        ({ at, why }) =>
          `deleting ${at}, what is left of a removed worktree: Error: ${why}`,
      ),
    ]);
  });

  test("a new Worktrees over the same repository, as after a restart, lists every worktree with its owner", async () => {
    const fake = served();
    const before = over(fake);
    const first = tree(
      await before.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const second = tree(
      await before.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );

    expect(await heldBy(over(fake))).toEqual([
      { owner: ash, remote, worktree: first },
      { owner: birch, remote, worktree: second },
    ]);
  });

  test("held leaves out a worktree of the clone that is not under the root", async () => {
    const fake = served();
    const kept = over(fake);
    const ensured = await fake.ensure(remote, "latest", null);
    if (ensured.kind !== "ensured") throw new Error("no clone");
    await fake.addWorktree(
      ensured.dir,
      branch("by-hand"),
      "/elsewhere/by-hand",
      "kept-or-default",
    );
    await fake.addWorktree(
      ensured.dir,
      branch("deeper"),
      `${ROOT}/t-ash/deeper`,
      "kept-or-default",
    );

    expect(await heldBy(kept)).toEqual([]);
  });

  test("a root with a dot-folder segment is refused, saying why", () => {
    const made = worktrees(served(), memFiles(), "/a/.local/b", LIMITS);

    expect("kind" in made ? made.kind : null).toBe("refused");
    expect("kind" in made ? made.why : "").toContain("dot-folder");
  });

  test("a root that is not an absolute path, or has an empty segment, is refused", () => {
    expect(
      ["work/tendies", "/work//tendies", "/work/tendies/", ""].map((root) => {
        const made = worktrees(served(), memFiles(), root, LIMITS);
        return "kind" in made ? made.kind : "made";
      }),
    ).toEqual(["refused", "refused", "refused", "refused"]);
  });

  test("sweep gives up every worktree whose owner is not live, goes on past one that cannot be removed, and reports each", async () => {
    const fake = served();
    const stuck = `${ROOT}/t-birch`;
    const repo: Repo = {
      ...fake,
      removeWorktree: async (at, changes, limits, holding, signal, wanted) =>
        at === stuck
          ? { kind: "refused", why: "the folder is busy" }
          : fake.removeWorktree(at, changes, limits, holding, signal, wanted),
    };
    const kept = over(repo);
    const live = TendyId.spelled("t-live");
    for (const owner of [ash, birch, cedar, live])
      tree(
        await kept.checkout(
          owner,
          { remote, branch: branch(`${owner}-work`), from: "kept-or-default" },
          null,
        ),
      );

    expect(await sweptBy(kept, [live])).toEqual([
      { at: `${ROOT}/t-ash`, owner: ash, given: REMOVED },
      {
        at: stuck,
        owner: birch,
        given: { kind: "failed", at: stuck, why: "the folder is busy" },
      },
      { at: `${ROOT}/t-cedar`, owner: cedar, given: REMOVED },
    ]);
    expect((await heldBy(kept)).map((held) => held.owner)).toEqual([
      birch,
      live,
    ]);
  });

  test("sweep reads who is live after it has listed the worktrees, so a Tendy that checked out while it looked is not swept", async () => {
    const fake = served();
    const kept = over(fake);
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    let listed = false;
    const watched = over({
      ...fake,
      worktrees: async (dir) => {
        listed = true;
        return fake.worktrees(dir);
      },
    });

    const answer = await watched.sweep(() => (listed ? "live" : "ended"), null);
    expect(answer).toEqual({
      kind: "swept",
      swept: [],
      strangers: [],
      stuck: [],
    });
  });

  test("sweep keeps a gone owner's unpushed commits in the clone before it removes the worktree, and sends nothing to the remote", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const made = fake.commit(held.at);
    if (made.kind !== "committed") throw new Error("no commit");
    const ref = keptAt(ash, made.commit);

    expect(await sweptBy(kept, [])).toEqual([
      {
        at: held.at,
        owner: ash,
        given: { kind: "archived", ref, changes: null },
      },
    ]);
    expect(fake.tip(remote, ref)).toBeNull();
  });

  test("the sweep removes an ended Tendy's worktree with changes not committed, keeping them on a ref in this machine's clone and logging where", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.touch(held.at);
    fake.create(held.at);
    const changes = parseRefName(
      "refs/tend/changes/t-ash/ash-work/1",
    ) as RefName;
    const logged: string[] = [];
    const reports: string[] = [];
    const stop = new AbortController();
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      manualClock(FAKE_START),
      (what, error) => reports.push(`${what}: ${String(error)}`),
      (entry) => logged.push(entry.words),
      () => undefined,
      async () => {},
      stop.signal,
    );
    for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    stop.abort();
    await sweeping;
    const clones = await fake.clones();
    const dir = clones.kind === "clones" ? clones.clones[0]!.dir : null;

    expect([reports, await heldBy(kept)]).toEqual([[], []]);
    expect(dir === null ? null : fake.kept(dir, changes)).toEqual([
      "README",
      "new-1",
    ]);
    expect(logged).toEqual([
      `${held.at} removed, its Tendy ended: its uncommitted changes are kept at ${changes} in this machine's clone`,
    ]);
  });

  test("give up removes a worktree with nothing unpushed, and keeps in the clone the unpushed commits of one, the changes not committed of another, and both of a third", async () => {
    const fake = served();
    const kept = over(fake);
    const clean = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const ahead = tree(
      await kept.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );
    const dirty = tree(
      await kept.checkout(
        cedar,
        { remote, branch: branch("cedar-work"), from: "kept-or-default" },
        null,
      ),
    );
    const both = tree(
      await kept.checkout(
        TendyId.spelled("t-dock"),
        { remote, branch: branch("dock-work"), from: "kept-or-default" },
        null,
      ),
    );
    const first = committed(fake, ahead.at);
    fake.touch(dirty.at);
    const second = committed(fake, both.at);
    fake.touch(both.at);
    const ref = (text: string): RefName => parseRefName(text) as RefName;

    expect(await kept.giveUp(clean, "refuse", null, () => true)).toEqual(
      REMOVED,
    );
    expect(await kept.giveUp(ahead, "refuse", null, () => true)).toEqual({
      kind: "archived",
      ref: keptAt(birch, first),
      changes: null,
    });
    expect(await kept.giveUp(dirty, "refuse", null, () => true)).toEqual({
      kind: "removed",
      changes: ref("refs/tend/changes/t-cedar/cedar-work/1"),
    });
    expect(await kept.giveUp(both, "refuse", null, () => true)).toEqual({
      kind: "archived",
      ref: keptAt(TendyId.spelled("t-dock"), second),
      changes: ref("refs/tend/changes/t-dock/dock-work/1"),
    });
    expect(await heldBy(kept)).toEqual([]);
  });

  test("give up keeps a worktree holding a file no commit holds over the most it keeps, naming the file, and removes nothing", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.touch(held.at);
    const large = fake.large(held.at, LARGEST + 1);
    if (large.kind !== "created") throw new Error("no file");

    expect(await kept.giveUp(held, "refuse", null, () => true)).toEqual({
      kind: "oversized",
      at: held.at,
      why: oversizedWords([large.file], LARGEST),
      files: [
        { file: large.file, bytes: LARGEST + 1, stamp: `${LARGEST + 1}` },
      ],
    });
    expect((await heldBy(kept)).map((one) => one.owner)).toEqual([ash]);
  });

  test("the sweep reports a worktree kept for a file too large once, and again only when the files too large or their sizes change", async () => {
    const fake = served();
    const kept = over(fake);
    const clock = manualClock(FAKE_START);
    const reports: string[] = [];
    const stop = new AbortController();
    const settle = async (): Promise<void> => {
      for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    };
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.touch(held.at);
    const large = fake.large(held.at, LARGEST + 1);
    if (large.kind !== "created") throw new Error("no file");
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      clock,
      (what) => reports.push(what),
      () => undefined,
      () => undefined,
      async () => {},
      stop.signal,
    );
    const counts: number[] = [];
    const hour = async (change: () => void): Promise<void> => {
      change();
      clock.advance(SWEEP_EVERY_MS);
      await settle();
      counts.push(reports.length);
    };
    await settle();
    counts.push(reports.length);
    await hour(() => undefined);
    await hour(() => fake.grow(held.at, large.file, LARGEST + 2));
    await hour(() => undefined);
    await hour(() => fake.large(held.at, LARGEST + 1));
    await hour(() => undefined);
    stop.abort();
    await sweeping;

    expect(counts).toEqual([1, 1, 2, 2, 3, 3]);
    expect((await heldBy(kept)).map((one) => one.owner)).toEqual([ash]);
  });

  test("give up keeps a worktree holding a git repository of its own, naming it, and removes nothing", async () => {
    const fake = served();
    const kept = over(fake);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.touch(held.at);
    fake.nest(held.at, "vendor/lib", "worktree");
    const nested = [{ path: "vendor/lib", place: "worktree" }] as const;

    expect(await kept.giveUp(held, "refuse", null, () => true)).toEqual({
      kind: "nested",
      at: held.at,
      why: nestedWords(nested, true),
      nested,
      whole: true,
    });
    expect((await heldBy(kept)).map((one) => one.owner)).toEqual([ash]);
    expect(
      await kept.giveUp(
        held,
        { delete: nested, whole: true },
        null,
        () => true,
      ),
    ).toEqual({
      kind: "removed",
      changes: parseRefName("refs/tend/changes/t-ash/ash-work/1") as RefName,
    });
    expect(await heldBy(kept)).toEqual([]);
  });

  test("the sweep reports a worktree kept for a repository of its own once per path, and again only when another appears", async () => {
    const fake = served();
    const kept = over(fake);
    const clock = manualClock(FAKE_START);
    const reports: string[] = [];
    const stop = new AbortController();
    const settle = async (): Promise<void> => {
      for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    };
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.nest(held.at, "vendor/lib", "worktree");
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      clock,
      (what) => reports.push(what),
      () => undefined,
      () => undefined,
      async () => {},
      stop.signal,
    );
    const counts: number[] = [];
    const hour = async (change: () => void): Promise<void> => {
      change();
      clock.advance(SWEEP_EVERY_MS);
      await settle();
      counts.push(reports.length);
    };
    await settle();
    counts.push(reports.length);
    await hour(() => undefined);
    await hour(() => fake.nest(held.at, "sub", "modules"));
    await hour(() => undefined);
    stop.abort();
    await sweeping;

    expect(counts).toEqual([1, 1, 2, 2]);
  });

  test("the sweep removes nothing of a Tendy restored while it looked through its worktree", async () => {
    const fake = served();
    let fate: Fate = "ended";
    const kept = over({
      ...fake,
      removeWorktree: (at, changes, limits, holding, signal, wanted) => {
        fate = "live";
        return fake.removeWorktree(
          at,
          changes,
          limits,
          holding,
          signal,
          wanted,
        );
      },
    });
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );

    const swept = await kept.sweep(() => fate, null);

    expect(
      swept.kind === "swept" ? swept.swept.map((one) => one.given.kind) : swept,
    ).toEqual(["failed"]);
    expect((await heldBy(kept)).map((one) => one.owner)).toEqual([ash]);
  });

  test("the sweep runs at once and then every hour on the clock it is given, clears what rebuilds after each round, reports what it kept, and stops with its signal", async () => {
    const fake = served();
    const kept = over(fake);
    const clock = manualClock(FAKE_START);
    const reports: string[] = [];
    const cleared: (readonly TendyId[])[] = [];
    const stop = new AbortController();
    const settle = async (): Promise<void> => {
      for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    };
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.detach(held.at);
    fake.commit(held.at);
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      clock,
      (what, error) => reports.push(`${what}: ${String(error)}`),
      () => undefined,
      () => undefined,
      async () => {
        cleared.push((await heldBy(kept)).map((one) => one.owner));
      },
      stop.signal,
    );
    await settle();
    tree(
      await kept.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );
    const afterFirst = (await heldBy(kept)).map((one) => one.owner);
    clock.advance(SWEEP_EVERY_MS - 1);
    await settle();
    const beforeHour = (await heldBy(kept)).map((one) => one.owner);
    clock.advance(1);
    await settle();
    const afterHour = (await heldBy(kept)).map((one) => one.owner);
    stop.abort();
    await sweeping;

    expect([SWEEP_EVERY_MS, afterFirst, beforeHour, afterHour]).toEqual([
      3_600_000,
      [ash, birch],
      [ash, birch],
      [ash],
    ]);
    expect(cleared).toEqual([[ash], [ash]]);
    expect(reports.map((said) => said.includes(held.at))).toEqual([true, true]);
  });

  test("the sweep logs one line for each worktree it removes or archives, reports one it kept, and hands on, unreported, one whose Tendy it does not know", async () => {
    const fake = served();
    const kept = over(fake);
    const fern = TendyId.spelled("t-fern");
    const clean = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const ahead = tree(
      await kept.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );
    const dirty = tree(
      await kept.checkout(
        cedar,
        { remote, branch: branch("cedar-work"), from: "kept-or-default" },
        null,
      ),
    );
    const stuck = tree(
      await kept.checkout(
        TendyId.spelled("t-dock"),
        { remote, branch: branch("dock-work"), from: "kept-or-default" },
        null,
      ),
    );
    const stray = tree(
      await kept.checkout(
        fern,
        { remote, branch: branch("fern-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.commit(ahead.at);
    fake.touch(dirty.at);
    fake.detach(stuck.at);
    fake.commit(stuck.at);
    const logged: string[] = [];
    const reports: string[] = [];
    const stop = new AbortController();
    const found: (readonly Stranger[])[] = [];
    const fate = (owner: TendyId): Fate =>
      owner === fern ? "unknown" : "ended";
    const sweeping = sweepEvery(
      kept,
      fate,
      manualClock(FAKE_START),
      (what, error) => reports.push(`${what}: ${String(error)}`),
      (entry) => logged.push(`${entry.kind} ${entry.reason} ${entry.subject}`),
      (strangers) => found.push(strangers),
      async () => undefined,
      stop.signal,
    );
    for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    stop.abort();
    await sweeping;

    expect(logged).toEqual([
      `worktree removed ${clean.at}`,
      `worktree archived ${ahead.at}`,
      `worktree removed ${dirty.at}`,
    ]);
    expect(reports.map((said) => said.includes(stuck.at))).toEqual([true]);
    expect(found).toEqual([[{ at: stray.at, owner: fern, ...EMPTY }]]);
  });

  test("sweep gives up only what a record says ended; a worktree or a reader of a Tendy the roster does not know is kept and answered as a stranger", async () => {
    const kept = over(served());
    const fern = TendyId.spelled("t-fern");
    const moss = TendyId.spelled("t-moss");
    const sorrel = TendyId.spelled("t-sorrel");
    const ended = tree(
      await kept.checkout(
        fern,
        { remote, branch: branch("fern-work"), from: "kept-or-default" },
        null,
      ),
    );
    const stray = tree(
      await kept.checkout(
        moss,
        { remote, branch: branch("moss-work"), from: "kept-or-default" },
        null,
      ),
    );
    await kept.read(sorrel, remote, TIP, null);
    const fate = (owner: TendyId): Fate =>
      owner === fern ? "ended" : "unknown";

    expect(await kept.sweep(fate, null)).toEqual({
      kind: "swept",
      stuck: [],
      swept: [{ at: ended.at, owner: fern, given: REMOVED }],
      strangers: [
        { at: stray.at, owner: moss, ...EMPTY },
        { at: `${ROOT}/${sorrel}`, owner: sorrel, ...EMPTY },
      ],
    });
    expect((await heldBy(kept)).map((one) => one.owner)).toEqual([moss]);
  });

  test("a sweep whose reading checkouts cannot be listed still gives up the worktrees of owners that are not live, and answers why", async () => {
    const fake = served();
    const kept = over({
      ...fake,
      readings: async () => ({
        kind: "refused",
        why: "the record of readings cannot be read",
      }),
    });
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );

    expect([await kept.sweep(endedBut([]), null), await heldBy(kept)]).toEqual([
      { kind: "refused", why: "the record of readings cannot be read" },
      [],
    ]);
  });

  test("a sweep that cannot list the worktrees is reported, and the next one still runs", async () => {
    const fake = served();
    let broken = true;
    const kept = over({
      ...fake,
      clones: async () =>
        broken
          ? { kind: "refused", why: "the record of clones cannot be read" }
          : fake.clones(),
    });
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const clock = manualClock(FAKE_START);
    const reports: string[] = [];
    const stop = new AbortController();
    const settle = async (): Promise<void> => {
      for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    };
    const sweeping = sweepEvery(
      kept,
      endedBut([]),
      clock,
      (what, error) => reports.push(`${what}: ${String(error)}`),
      () => undefined,
      () => undefined,
      async () => undefined,
      stop.signal,
    );
    await settle();
    broken = false;
    clock.advance(SWEEP_EVERY_MS);
    await settle();
    stop.abort();
    await sweeping;

    expect(reports).toEqual([
      "sweeping worktrees: Error: the record of clones cannot be read",
    ]);
    expect(await heldBy(kept)).toEqual([]);
  });

  test("a checkout stopped after the clone is ensured leaves nothing that fails the same owner's next checkout", async () => {
    const fake = served();
    const stop = new AbortController();
    const kept = over({
      ...fake,
      ensure: async (on, need, signal) => {
        const answer = await fake.ensure(on, need, signal);
        stop.abort("stopped");
        return answer;
      },
    });

    await expect(
      kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        stop.signal,
      ),
    ).rejects.toBe("stopped");
    expect(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    ).toEqual({
      kind: "checked-out",
      worktree: { at: `${ROOT}/t-ash`, branch: branch("ash-work") },
    });
  });

  test("a checkout stopped while its worktree is added leaves nothing that fails the same owner's next checkout", async () => {
    const fake = served();
    const stop = new AbortController();
    const kept = over({
      ...fake,
      addWorktree: async (dir, on, at) => {
        stop.abort("stopped");
        return fake.addWorktree(dir, on, at, "kept-or-default");
      },
    });

    await kept.checkout(
      ash,
      { remote, branch: branch("ash-work"), from: "kept-or-default" },
      stop.signal,
    );
    expect(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    ).toEqual({
      kind: "checked-out",
      worktree: { at: `${ROOT}/t-ash`, branch: branch("ash-work") },
    });
    expect((await heldBy(kept)).length).toBe(1);
  });

  test("an owner already holding another branch is refused by the repository, not checked out twice", async () => {
    const kept = over(served());
    tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("one"), from: "kept-or-default" },
        null,
      ),
    );

    expect(
      (
        await kept.checkout(
          ash,
          { remote, branch: branch("two"), from: "kept-or-default" },
          null,
        )
      ).kind,
    ).toBe("refused");
  });

  test("a remote nothing serves answers the repository's fault", async () => {
    const kept = over(served());
    const elsewhere = parseRemote("ssh://git.example/other.git") as Remote;

    expect(
      (
        await kept.checkout(
          ash,
          { remote: elsewhere, branch: branch("x"), from: "kept-or-default" },
          null,
        )
      ).kind,
    ).toBe("unreachable");
  });

  test("a branch or remote git would read as an option is refused before it can be named", () => {
    expect(parseBranch("--upload-pack=touch /tmp/x")).toEqual({
      kind: "refused",
      name: "branch name",
      text: "--upload-pack=touch /tmp/x",
    });
    expect(parseRemote("-uupload-pack=touch /tmp/x")).toEqual({
      kind: "refused",
      name: "remote",
      text: "-uupload-pack=touch /tmp/x",
    });
    const unparsed = (kept: Worktrees): Promise<CheckedOut> =>
      kept.checkout(
        ash,
        {
          // @ts-expect-error a remote must be parsed
          remote: "--mirror",
          // @ts-expect-error a branch must be parsed
          branch: "--force",
          from: "kept-or-default",
        },
        null,
      );
    expect(typeof unparsed).toBe("function");
  });

  test("a repository that cannot list its clones answers its fault from held and sweep, never an empty list", async () => {
    const fault = {
      kind: "refused",
      why: "the record of clones cannot be read",
    } as const;
    const kept = over({ ...served(), clones: async () => fault });

    expect(await kept.held()).toEqual(fault);
    expect(await kept.sweep(endedBut([]), null)).toEqual(fault);
  });
});

describe("a worktree given up is checked out again by its owner's next checkout", () => {
  const given = async (
    repo: FakeRepo,
    kept: Worktrees,
    prepare: (at: string) => void,
  ) => {
    const at = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash"), from: "kept-or-default" },
        null,
      ),
    );
    prepare(at.at);
    const up = await kept.giveUp(at, "refuse", null, () => true);
    const again = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash"), from: "kept-or-default" },
        null,
      ),
    );
    const read = await repo.checkout(again.at);
    if (read.kind !== "checkout") throw new Error(JSON.stringify(read));
    return {
      up,
      again,
      read: read.checkout,
      held: (await heldBy(kept)).map((one) => one.owner),
    };
  };

  test("removed, with nothing to keep: the same path on the same branch, with nothing ahead", async () => {
    const repo = served();
    const seen = await given(repo, over(repo), () => {});
    expect([
      seen.up,
      seen.again,
      seen.read.ahead,
      seen.read.changed,
      seen.held,
    ]).toEqual([
      REMOVED,
      { at: `${ROOT}/${ash}`, branch: branch("ash") },
      0,
      false,
      [ash],
    ]);
  });

  test("with its commits kept in the clone: the branch they were made on comes back with its commit, still unpushed", async () => {
    const repo = served();
    const kept = over(repo);
    const made: CommitId[] = [];
    const seen = await given(repo, kept, (at) => {
      made.push(committed(repo, at));
    });
    const unpushed = await repo.unpushed(seen.again.at, null);
    expect([seen.up.kind, seen.read.ahead, unpushed, seen.held]).toEqual([
      "archived",
      1,
      { kind: "unpushed", commits: made },
      [ash],
    ]);
  });

  test("removed with its changes kept in the clone: the worktree comes back clean, and laying the changes back puts them in it", async () => {
    const repo = served();
    const kept = over(repo);
    const seen = await given(repo, kept, (at) => {
      repo.touch(at);
    });
    const changes = parseRefName("refs/tend/changes/t-ash/ash/1") as RefName;
    const laid = await kept.layBack(seen.again, changes);
    const read = await repo.checkout(seen.again.at);
    expect([seen.up, seen.read.changed, laid, read, seen.held]).toEqual([
      { kind: "removed", changes },
      false,
      { kind: "laid-back" },
      {
        kind: "checkout",
        checkout: { ...seen.read, changed: true },
      },
      [ash],
    ]);
  });
});

describe("a reader of code", () => {
  const other = parseRemote("ssh://git.example/rota.git") as Remote;
  const at = `${ROOT}/${ash}`;

  test("stands in a folder under the root until it has a repository, then in a checkout of it in that same folder, refreshed after that, and in an empty folder again once the repository is taken away", async () => {
    const repo = served();
    const files = memFiles();
    const kept = overIn(repo, files);

    expect(await kept.read(ash, null, TIP, null)).toEqual({
      kind: "folder",
      at,
      cleared: false,
    });
    expect((await files.kind(at)).kind).toBe("folder");
    const main = repo.tip(remote, parseRefName("refs/heads/main") as RefName)!;
    expect(await kept.read(ash, remote, TIP, null)).toEqual({
      kind: "placed",
      at,
      remote,
      commit: main,
    });
    expect(repo.reading(at)).toEqual({ commit: main, changed: false });
    repo.touch(at);
    const moved = repo.advance(remote, branch("main"));
    if (moved.kind !== "advanced") throw new Error(JSON.stringify(moved));
    expect(await kept.read(ash, remote, TIP, null)).toEqual({
      kind: "refreshed",
      at,
      commit: moved.commit,
    });
    expect(repo.reading(at)).toEqual({ commit: moved.commit, changed: false });
    expect(await kept.read(ash, null, TIP, null)).toEqual({
      kind: "folder",
      at,
      cleared: true,
    });
    expect(repo.reading(at)).toBeNull();
    expect((await files.kind(at)).kind).toBe("folder");
    expect(await heldBy(kept)).toEqual([]);
  });

  test("a pinned commit already in the mirror can be read without refreshing every remote branch", async () => {
    const repo = served();
    const kept = over(repo);
    const commit = repo.tip(
      remote,
      parseRefName("refs/heads/main") as RefName,
    )!;
    await kept.read(ash, remote, TIP, null);
    repo.cut(remote);
    expect(
      await kept.read(
        ash,
        remote,
        { kind: "commit", commit, base: null, from: { kind: "clone" } },
        null,
      ),
    ).toEqual({
      kind: "refreshed",
      at,
      commit,
    });
  });

  test("whose repository cannot be reached keeps what it has and says why, and is brought up to date once it can be", async () => {
    const repo = served();
    const kept = over(repo);
    await kept.read(ash, remote, TIP, null);
    repo.cut(remote);

    expect(await kept.read(ash, remote, TIP, null)).toEqual({
      kind: "kept",
      at,
      why: `${remote} cannot be reached`,
    });
    expect(repo.reading(at)?.changed).toBe(false);
    repo.mend(remote);
    expect(await kept.read(ash, remote, TIP, null)).toEqual({
      kind: "refreshed",
      at,
      commit: repo.tip(remote, parseRefName("refs/heads/main") as RefName)!,
    });
  });

  test("moves to another repository in its same folder", async () => {
    const repo = served();
    repo.serve(other);
    const kept = over(repo);
    await kept.read(ash, remote, TIP, null);

    const main = repo.tip(other, parseRefName("refs/heads/main") as RefName)!;
    expect(await kept.read(ash, other, TIP, null)).toEqual({
      kind: "placed",
      at,
      remote: other,
      commit: main,
    });
    expect(repo.reading(at)).toEqual({ commit: main, changed: false });
  });

  test("is unread with its folder at its end, and a sweep unreads one whose owner is not live", async () => {
    const repo = served();
    const files = memFiles();
    const kept = overIn(repo, files);
    await kept.read(ash, remote, TIP, null);
    await kept.read(birch, remote, TIP, null);
    tree(
      await kept.checkout(
        cedar,
        { remote, branch: branch("cedar-work"), from: "kept-or-default" },
        null,
      ),
    );

    expect(await kept.unread(ash)).toEqual({ kind: "unread" });
    expect((await files.kind(at)).kind).toBe("missing");
    expect(await sweptBy(kept, [cedar])).toEqual([
      { at: `${ROOT}/${birch}`, owner: birch, given: { kind: "unread" } },
    ]);
    expect(repo.reading(`${ROOT}/${birch}`)).toBeNull();
    expect((await heldBy(kept)).map((held) => held.owner)).toEqual([cedar]);
  });

  for (const [what, on] of [
    ["a repository", remote],
    ["no repository", null],
  ] as const)
    test(`that ends behind a read of ${what} that breaks stays gone, since the read makes its folder in its own turn`, async () => {
      const repo = served();
      const files = memFiles();
      const steps: string[] = [];
      const kept = overIn(
        {
          ...repo,
          ensure: () => Promise.reject(new Error("too many open files")),
          readsNothing: async () => false,
          unread: async (path, signal) => {
            steps.push("unread");
            if (steps.length === 1 && on === null)
              throw new Error("too many open files");
            return repo.unread(path, signal);
          },
        },
        {
          ...files,
          createDirAll: async (path) => {
            await new Promise((resolve) => setImmediate(resolve));
            await files.createDirAll(path);
            steps.push("folder made");
          },
        },
      );

      const broken = kept.read(ash, on, TIP, null);
      const ended = kept.unread(ash);

      expect([await broken, await ended]).toEqual([
        { kind: "kept", at, why: "too many open files" },
        { kind: "unread" },
      ]);
      expect(steps.slice(-2)).toEqual(["folder made", "unread"]);
      expect((await files.kind(at)).kind).toBe("missing");
    });

  test("hands the end of its turn to the clearing of its checkout, which lets the next turn go", async () => {
    const repo = served();
    const begun = Promise.withResolvers<AbortSignal | null>();
    const release = Promise.withResolvers<never>();
    let isClearing = true;
    const kept = over({
      ...repo,
      unread: (path, signal) => {
        if (!isClearing) return repo.unread(path, signal);
        isClearing = false;
        signal?.addEventListener("abort", () => release.reject(signal.reason));
        begun.resolve(signal);
        return release.promise;
      },
    });
    await kept.read(ash, remote, TIP, null);
    const limit = new AbortController();
    const clearing = kept.read(ash, null, TIP, limit.signal);
    const handed = await begun.promise;
    limit.abort(new Error("it took longer than 60 seconds"));

    expect(handed?.aborted).toBe(true);
    expect(await clearing).toEqual({
      kind: "kept",
      at,
      why: "it took longer than 60 seconds",
    });
    expect(await kept.unread(ash)).toEqual({ kind: "unread" });
  });
});

describe("giving up a worktree answers what happened, one reason for each way it ends", () => {
  const givenUp = async (
    repo: Repo,
    prepare: (fake: FakeRepo, at: string) => unknown,
    fake: FakeRepo,
  ) => {
    const kept = over(repo);
    const held = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    await prepare(fake, held.at);
    return {
      up: await kept.giveUp(held, "refuse", null, () => true),
      at: held.at,
    };
  };
  test("a folder with nothing unpushed is removed", async () => {
    const fake = served();
    expect((await givenUp(fake, () => undefined, fake)).up).toEqual(REMOVED);
  });

  test("a folder already gone is answered as missing, since nothing in it was counted", async () => {
    const fake = served();
    const seen = await givenUp(
      fake,
      (repo, at) =>
        repo.removeWorktree(at, SAVES, LIMITS, "refuse", null, () => true),
      fake,
    );
    expect(seen.up).toEqual({ kind: "missing" });
  });

  test("unpushed commits are kept in the clone, then the folder is removed", async () => {
    const fake = served();
    const made: CommitId[] = [];
    const seen = await givenUp(
      fake,
      (repo, at) => {
        made.push(committed(repo, at));
      },
      fake,
    );
    expect(seen.up).toEqual({
      kind: "archived",
      ref: keptAt(ash, made[0]!),
      changes: null,
    });
  });

  test("changes that are not committed are kept on a ref in the clone, then the folder is removed", async () => {
    const fake = served();
    const seen = await givenUp(
      fake,
      (repo, at) => {
        repo.touch(at);
      },
      fake,
    );
    expect(seen.up).toEqual({
      kind: "removed",
      changes: parseRefName("refs/tend/changes/t-ash/ash-work/1") as RefName,
    });
  });

  test("commits the clone cannot keep leave the folder as failed", async () => {
    const fake = served();
    const seen = await givenUp(
      {
        ...fake,
        keepCommit: async () => ({
          kind: "refused",
          why: "the clone is read-only",
        }),
      },
      (repo, at) => {
        repo.commit(at);
      },
      fake,
    );
    expect(seen.up).toEqual({
      kind: "failed",
      at: seen.at,
      why: "its commits could not be kept: the clone is read-only",
    });
  });

  test("any other fault, or a throw, keeps the folder as failed", async () => {
    const fake = served();
    const busy = await givenUp(
      {
        ...fake,
        removeWorktree: async () => ({
          kind: "refused",
          why: "the folder is busy",
        }),
      },
      () => undefined,
      fake,
    );
    const thrown = await givenUp(
      {
        ...fake,
        unpushed: async () => {
          throw new Error("git is gone");
        },
      },
      () => undefined,
      fake,
    );
    expect([busy.up, thrown.up]).toEqual([
      { kind: "failed", at: busy.at, why: "the folder is busy" },
      { kind: "failed", at: thrown.at, why: "git is gone" },
    ]);
  });

  test("a reading copy is given back as unread, and one that cannot be emptied is kept as failed", async () => {
    const fake = served();
    const kept = over(fake);
    await kept.read(ash, remote, TIP, null);
    const stuck = over({
      ...fake,
      unread: async () => ({ kind: "refused", why: "the folder is busy" }),
    });
    await stuck.read(birch, remote, TIP, null);
    expect([await kept.unread(ash), await stuck.unread(birch)]).toEqual([
      { kind: "unread" },
      { kind: "failed", at: `${ROOT}/${birch}`, why: "the folder is busy" },
    ]);
  });
});

describe("a worktree no Tendy owns", () => {
  const fern = TendyId.spelled("t-fern");
  const moss = TendyId.spelled("t-moss");
  const unknownBut =
    (known: readonly TendyId[]) =>
    (owner: TendyId): Fate =>
      known.includes(owner) ? "live" : "unknown";

  test("is shown once, from the first sweep that finds it through every later one, and goes when a sweep no longer finds it", () => {
    const clock = manualClock(FAKE_START);
    const kept = strays(over(served()), unknownBut([]), clock);
    const stray = { at: `${ROOT}/${fern}`, owner: fern, ...EMPTY };
    kept.found([stray], []);
    clock.advance(SWEEP_EVERY_MS);
    kept.found([stray], []);
    const shown = kept.shown();
    kept.found([], []);
    expect([shown, kept.shown()]).toEqual([
      [{ ...stray, whose: "unowned", since: FAKE_START }],
      [],
    ]);
  });

  test("is given up with what would be lost kept, commits and changes both in the clone, and once given up is no longer shown", async () => {
    const fake = served();
    const trees = over(fake);
    const kept = strays(trees, unknownBut([]), manualClock(FAKE_START));
    const ahead = tree(
      await trees.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const dirty = tree(
      await trees.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );
    const clean = tree(
      await trees.checkout(
        cedar,
        { remote, branch: branch("cedar-work"), from: "kept-or-default" },
        null,
      ),
    );
    const last = committed(fake, ahead.at);
    fake.touch(dirty.at);
    kept.found(
      [ahead, dirty, clean].map((one, at) => ({
        at: one.at,
        owner: [ash, birch, cedar][at] as TendyId,
        ...EMPTY,
      })),
      [],
    );

    const given = [
      await kept.release(ash, EMPTY, null),
      await kept.release(birch, EMPTY, null),
      await kept.release(cedar, EMPTY, null),
    ];

    const ref = (text: string): RefName => parseRefName(text) as RefName;
    expect(given).toEqual([
      {
        kind: "removed",
        at: ahead.at,
        given: {
          kind: "archived",
          ref: keptAt(ash, last),
          changes: null,
        },
        deleted: [],
      },
      {
        kind: "removed",
        at: dirty.at,
        given: {
          kind: "removed",
          changes: ref("refs/tend/changes/t-birch/birch-work/1"),
        },
        deleted: [],
      },
      { kind: "removed", at: clean.at, given: REMOVED, deleted: [] },
    ]);
    expect(await heldBy(trees)).toEqual([]);
    expect(kept.shown()).toEqual([]);
  });

  test("a worktree an ended Tendy left holding a repository of its own, which the sweep keeps, goes with that repository when the person gives it up, which says what went", async () => {
    const fake = served();
    const trees = over(fake);
    const ended = (owner: TendyId): Fate => (owner === ash ? "ended" : "live");
    const kept = strays(trees, ended, manualClock(FAKE_START));
    const held = tree(
      await trees.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    fake.nest(held.at, "sub", "worktree");
    fake.nest(held.at, "sub", "modules");
    const swept = await trees.sweep(ended, null);
    const nested = [
      { path: "sub", place: "modules" },
      { path: "sub", place: "worktree" },
    ] as const;

    expect(
      swept.kind === "swept" ? swept.swept.map((one) => one.given.kind) : swept,
    ).toEqual(["nested"]);
    expect(await kept.look(ash, null)).toEqual({
      kind: "found",
      holds: nested,
      whole: true,
    });
    expect(await kept.release(ash, { holds: [], whole: true }, null)).toEqual({
      kind: "changed",
      owner: ash,
      holds: nested,
      whole: true,
    });
    expect(
      await kept.release(ash, { holds: nested, whole: true }, null),
    ).toEqual({
      kind: "removed",
      at: held.at,
      given: REMOVED,
      deleted: nested,
    });
    expect(await heldBy(trees)).toEqual([]);
  });

  test("is refused when the roster knows its Tendy, and answers none when nothing is there", async () => {
    const trees = over(served());
    const kept = strays(trees, unknownBut([fern]), manualClock(FAKE_START));
    tree(
      await trees.checkout(
        fern,
        { remote, branch: branch("fern-work"), from: "kept-or-default" },
        null,
      ),
    );

    expect([
      (await kept.release(fern, EMPTY, null)).kind,
      (await kept.release(moss, EMPTY, null)).kind,
    ]).toEqual(["known", "none"]);
    expect((await heldBy(trees)).map((one) => one.owner)).toEqual([fern]);
  });

  test("a reading copy no Tendy owns is given back, and once given back is no longer shown", async () => {
    const trees = over(served());
    const kept = strays(trees, unknownBut([]), manualClock(FAKE_START));
    await trees.read(moss, remote, TIP, null);
    kept.found([{ at: `${ROOT}/${moss}`, owner: moss, ...EMPTY }], []);

    expect((await kept.release(moss, EMPTY, null)).kind).toBe("removed");
    expect(await trees.readers()).toEqual({ kind: "readers", readers: [] });
    expect(kept.shown()).toEqual([]);
  });
});
