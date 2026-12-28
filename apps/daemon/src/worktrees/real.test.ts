import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TendyId } from "../../../../packages/protocol/src/index";
import { parseRemote, type Remote } from "../../../../packages/repo/src/index";
import { GITHUB } from "../../../../packages/world/src/github";
import { gitRepo } from "../../../../packages/repo/src/real";
import {
  parseBranch,
  parseRefName,
  TIP,
  type Branch,
  type Command,
  type CommitId,
  type Files,
  type RefName,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { worktrees, type CheckedOut, type Worktrees } from "./index";

const world = realWorld();
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-worktrees-")));
const ash = TendyId.spelled("t-ash");
const birch = TendyId.spelled("t-birch");
const cedar = TendyId.spelled("t-cedar");

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

const ENV: readonly (readonly [string, string])[] = [
  [
    "PATH",
    process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  ],
  ["GIT_CONFIG_NOSYSTEM", "1"],
  ["GIT_CONFIG_GLOBAL", "/dev/null"],
  ["GIT_AUTHOR_NAME", "Bench"],
  ["GIT_AUTHOR_EMAIL", "bench@example.invalid"],
  ["GIT_COMMITTER_NAME", "Bench"],
  ["GIT_COMMITTER_EMAIL", "bench@example.invalid"],
];

const git = async (
  args: readonly string[],
  cwd: string,
  stdin: string,
): Promise<string> => {
  const cmd: Command = {
    program: "git",
    args: ["-c", "core.hooksPath=/dev/null", ...args],
    cwd,
    env: ENV,
    stdin: encoder.encode(stdin),
  };
  const output = await world.processes.run(cmd, null);
  if (output.exit.kind !== "code" || output.exit.code !== 0)
    throw new Error(
      `git ${args.join(" ")} failed: ${decoder.decode(output.stderr)}`,
    );
  return decoder.decode(output.stdout).trim();
};

const branch = (text: string): Branch => parseBranch(text) as Branch;

const bared = async (name: string): Promise<string> => {
  const bare = join(ROOT, name);
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    ROOT,
    "",
  );
  const blob = await git(
    ["--git-dir", bare, "hash-object", "-w", "--stdin"],
    ROOT,
    "hours\n",
  );
  const tree = await git(
    ["--git-dir", bare, "mktree"],
    ROOT,
    `100644 blob ${blob}\tREADME\n`,
  );
  const first = await git(
    ["--git-dir", bare, "commit-tree", tree, "-m", "first"],
    ROOT,
    "",
  );
  await git(
    ["--git-dir", bare, "update-ref", "refs/heads/main", first],
    ROOT,
    "",
  );
  return bare;
};

const served = async (): Promise<{
  readonly remote: Remote;
  readonly bare: string;
  readonly kept: Worktrees;
  readonly root: string;
}> => {
  const bare = await bared("remote.git");
  const root = join(ROOT, "tendies");
  const made = worktrees(
    gitRepo(
      world,
      join(ROOT, "tend"),
      () => [
        [
          "PATH",
          process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
        ],
      ],
      GITHUB,
      "the bench machine",
    ),
    world.files,
    root,
    { bytes: 100_000_000, entries: 1_000_000 },
  );
  if ("kind" in made) throw new Error(made.why);
  return {
    remote: parseRemote(`file://${bare}`) as Remote,
    bare,
    kept: made,
    root,
  };
};

const tree = (
  answer: CheckedOut,
): { readonly at: string; readonly branch: Branch } => {
  if (answer.kind !== "checked-out")
    throw new Error(`answered ${JSON.stringify(answer)}`);
  return answer.worktree;
};

describe("worktrees over real git", () => {
  test("a Tendy's worktree reads the remote's default branch at refs/remotes/origin-head, and has no origin/HEAD", async () => {
    const { remote, bare, kept } = await served();
    const { at } = tree(
      await kept.checkout(
        cedar,
        { remote, branch: branch("cedar-work"), from: "kept-or-default" },
        null,
      ),
    );
    expect(
      await git(
        [
          "for-each-ref",
          "--format=%(refname) %(objectname)",
          "refs/remotes/origin-head",
          "refs/remotes/origin/HEAD",
        ],
        at,
        "",
      ),
    ).toBe(
      `refs/remotes/origin-head ${await git(["--git-dir", bare, "rev-parse", "refs/heads/main"], ROOT, "")}`,
    );
    expect(
      await kept.giveUp(
        { at, branch: branch("cedar-work") },
        "refuse",
        null,
        () => true,
      ),
    ).toEqual({ kind: "removed", changes: null });
  });

  test("two Tendies share one clone, see each other's commits with no fetch, hold a branch one at a time, and giving them up keeps unpushed commits and uncommitted changes on refs in the clone, and none on the remote", async () => {
    const { remote, bare, kept, root } = await served();
    const mine = tree(
      await kept.checkout(
        ash,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    );
    const theirs = tree(
      await kept.checkout(
        birch,
        { remote, branch: branch("birch-work"), from: "kept-or-default" },
        null,
      ),
    );
    await git(
      ["commit", "--quiet", "--allow-empty", "-m", "ash's"],
      mine.at,
      "",
    );
    const made = (await git(["rev-parse", "HEAD"], mine.at, "")) as CommitId;

    expect(
      (await world.files.list(join(ROOT, "tend"))).filter((path) =>
        path.endsWith(".git"),
      ),
    ).toHaveLength(1);
    expect(await git(["rev-parse", "ash-work"], theirs.at, "")).toBe(made);
    expect(
      await kept.checkout(
        cedar,
        { remote, branch: branch("ash-work"), from: "kept-or-default" },
        null,
      ),
    ).toEqual({ kind: "branch-held", by: ash });
    const held = await kept.held();
    expect(
      held.kind === "held" ? held.held.map((each) => each.owner) : held,
    ).toEqual([ash, birch]);

    const commits = parseRefName(`refs/tend/commits/t-ash/${made}`) as RefName;
    expect(await kept.giveUp(mine, "refuse", null, () => true)).toEqual({
      kind: "archived",
      ref: commits,
      changes: null,
    });
    const [clone = ""] = (await world.files.list(join(ROOT, "tend"))).filter(
      (path) => path.endsWith(".git"),
    );
    expect([
      await git(["--git-dir", clone, "rev-parse", commits], ROOT, ""),
      await git(
        ["--git-dir", bare, "for-each-ref", "--format=%(refname)"],
        ROOT,
        "",
      ),
    ]).toEqual([made, "refs/heads/main"]);
    expect((await world.files.kind(mine.at)).kind).toBe("missing");
    expect(mine.at).toBe(join(root, "t-ash"));

    await world.files.writeAtomic(
      join(theirs.at, "notes"),
      encoder.encode("birch's notes\n"),
    );
    const changes = parseRefName(
      "refs/tend/changes/t-birch/birch-work/1",
    ) as RefName;
    expect(await kept.giveUp(theirs, "refuse", null, () => true)).toEqual({
      kind: "removed",
      changes,
    });
    expect((await world.files.kind(theirs.at)).kind).toBe("missing");
    expect(
      await git(["--git-dir", clone, "show", `${changes}:notes`], ROOT, ""),
    ).toBe("birch's notes");
  });
});

describe("the folder of a Tendy that reads, while a fetch of another repository hangs", () => {
  let benches = 0;
  const hanging = async (
    filesOf: (files: Files) => Files,
    hangs: (args: readonly string[], other: Remote) => boolean = (
      args,
      other,
    ) => args.includes("fetch") && args.includes(other),
  ) => {
    benches += 1;
    const name = `reads-${benches}`;
    const remoteOf = (bare: string): Remote =>
      parseRemote(`file://${bare}`) as Remote;
    const mine = remoteOf(await bared(`${name}-mine.git`));
    const other = remoteOf(await bared(`${name}-other.git`));
    const freed = Promise.withResolvers<void>();
    const fetching = Promise.withResolvers<void>();
    const making: Promise<void>[] = [];
    const files = filesOf(world.files);
    const repo = gitRepo(
      {
        files,
        processes: {
          ...world.processes,
          run: async (cmd, signal) => {
            if (hangs(cmd.args, other)) {
              fetching.resolve();
              await freed.promise;
            }
            return world.processes.run(cmd, signal);
          },
        },
      },
      join(ROOT, name, "tend"),
      () => ENV.slice(0, 1),
      GITHUB,
      "the bench machine",
    );
    const root = join(ROOT, name, "tendies");
    const kept = worktrees(
      repo,
      {
        ...files,
        createDirAll: (path) => {
          const made = files.createDirAll(path);
          making.push(made);
          return made;
        },
      },
      root,
      { bytes: 100_000_000, entries: 1_000_000 },
    );
    if ("kind" in kept) throw new Error(kept.why);
    const at = (owner: TendyId): string => join(root, owner);
    const kindAt = async (path: string): Promise<string> =>
      (await world.files.kind(path)).kind;
    return {
      mine,
      nowhere: remoteOf(join(ROOT, `${name}-nowhere.git`)),
      kept,
      at,
      kindAt,
      hung: fetching.promise,
      hang: async (): Promise<Promise<unknown>> => {
        const fetched = kept.read(birch, other, TIP, null);
        await fetching.promise;
        return fetched;
      },
      // Answers once every read asked for so far has done all it does.
      free: async (): Promise<void> => {
        freed.resolve();
        await repo.ensure(mine, "latest", null);
        await Promise.all(making);
      },
    };
  };
  const asIs = (files: Files): Files => files;

  /** Does `first` at the next look at what a folder holds, and says when that look came. */
  const atNextLook = () => {
    let first: (() => Promise<void>) | null = null;
    let came = (): void => {};
    return {
      over: (files: Files): Files => ({
        ...files,
        kind: async (path) => {
          const now = first;
          first = null;
          if (now !== null) {
            came();
            await now();
          }
          return files.kind(path);
        },
      }),
      next: (work: () => Promise<void>): Promise<void> => {
        const reached = Promise.withResolvers<void>();
        first = work;
        came = reached.resolve;
        return reached.promise;
      },
    };
  };
  const fails = (): Promise<never> =>
    Promise.reject(new Error("too many open files"));

  // A slow disk: the folder a failed read makes again comes well after the queue moved on.
  const slowFolders = (files: Files): Files => ({
    ...files,
    createDirAll: async (path) => {
      for (let step = 0; step < 50; step += 1) await files.kind(path);
      return files.createDirAll(path);
    },
  });

  for (const [how, cut] of [
    ["whose repository cannot be reached", false],
    ["that was cut off by its time limit", true],
  ] as const)
    test(`stays gone once its Tendy ended behind a queued read ${how}`, async () => {
      const b = await hanging(slowFolders);
      void b.hang();
      const limit = new AbortController();
      const reading = b.kept.read(
        ash,
        cut ? b.mine : b.nowhere,
        TIP,
        limit.signal,
      );
      if (cut) limit.abort(new Error("it took longer than 60 seconds"));
      const ended = b.kept.unread(ash);
      const other = await Promise.race([
        ended,
        b.kept.read(cedar, null, TIP, null),
      ]);
      await b.free();

      expect([
        other.kind,
        (await reading).kind,
        await ended,
        await b.kindAt(b.at(ash)),
      ]).toEqual(["folder", "kept", { kind: "unread" }, "missing"]);
    });

  test("is answered at once when it holds no checkout, though another folder's read waits, and again once its own read is over", async () => {
    const b = await hanging(asIs);
    const own = [
      (await b.kept.read(ash, b.mine, TIP, null)).kind,
      await b.kept.read(ash, null, TIP, null),
    ];
    void b.hang();
    const waiting = b.kept.read(cedar, b.mine, TIP, null);
    const plain = { kind: "folder", at: b.at(ash), cleared: false } as const;

    expect([...own, await b.kept.read(ash, null, TIP, null)]).toEqual([
      "placed",
      { ...plain, cleared: true },
      plain,
    ]);
    expect(await b.kindAt(b.at(ash))).toBe("folder");
    await b.free();
    expect((await waiting).kind).toBe("placed");
  });

  test("is cleared of its checkout only in its turn, also when the look at what it holds fails", async () => {
    const look = atNextLook();
    const b = await hanging(look.over);
    await b.kept.read(ash, b.mine, TIP, null);
    await b.kept.read(cedar, b.mine, TIP, null);
    void b.hang();
    const failed = look.next(fails);
    const unlooked = b.kept.read(cedar, null, TIP, null);
    await failed;
    const cleared = b.kept.read(ash, null, TIP, null);
    await b.kept.read(TendyId.spelled("t-moss"), null, TIP, null);
    const during = await b.kindAt(join(b.at(ash), ".git"));
    await b.free();

    expect([
      during,
      await cleared,
      await unlooked,
      await b.kindAt(join(b.at(ash), ".git")),
      await b.kindAt(join(b.at(cedar), ".git")),
    ]).toEqual([
      "file",
      { kind: "folder", at: b.at(ash), cleared: true },
      { kind: "folder", at: b.at(cedar), cleared: true },
      "missing",
      "missing",
    ]);
  });

  test("keeps the checkout of a repository given while the look at what it holds is still under way", async () => {
    const looked = Promise.withResolvers<void>();
    const look = atNextLook();
    const b = await hanging(look.over);
    await b.kept.read(cedar, b.mine, TIP, null);
    const looks = look.next(() => looked.promise);
    const cleared = b.kept.read(ash, null, TIP, null);
    await looks;
    const given = b.kept.read(ash, b.mine, TIP, null);
    looked.resolve();
    await b.free();

    expect([
      (await given).kind,
      (await cleared).kind,
      await b.kindAt(join(b.at(ash), ".git")),
    ]).toEqual(["placed", "folder", "file"]);
  });

  test("is cleared of the first checkout it is given when its repository is taken away while that is being placed", async () => {
    const b = await hanging(
      asIs,
      (args) => args.includes("worktree") && args.includes("add"),
    );
    const placing = b.kept.read(ash, b.mine, TIP, null);
    await b.hung;
    let over = false;
    const cleared = b.kept.read(ash, null, TIP, null).finally(() => {
      over = true;
    });
    await b.kept.read(cedar, null, TIP, null);
    const early = over;
    await b.free();

    expect([early, (await placing).kind, await cleared]).toEqual([
      false,
      "placed",
      { kind: "folder", at: b.at(ash), cleared: true },
    ]);
    expect(await b.kindAt(join(b.at(ash), ".git"))).toBe("missing");
  });

  test("is not given to a turn ahead of an ending of its Tendy that still waits", async () => {
    const gone = Promise.withResolvers<void>();
    let ending = false;
    let made = false;
    const b = await hanging((files) => ({
      ...files,
      createDirAll: async (path) => {
        if (ending && path.endsWith(ash)) {
          made = true;
          await gone.promise;
        }
        return files.createDirAll(path);
      },
    }));
    await b.kept.read(ash, null, TIP, null);
    void b.hang();
    ending = true;
    const ended = b.kept.unread(ash);
    const again = b.kept.read(ash, null, TIP, null);
    await b.kept.read(cedar, null, TIP, null);
    const early = made;
    const freed = b.free();
    const gave = await ended;
    gone.resolve();
    await freed;

    expect([early, gave, (await again).kind]).toEqual([
      false,
      { kind: "unread" },
      "folder",
    ]);
  });

  test("stays gone once its Tendy ended behind a turn with no repository that was cut off while it waited", async () => {
    const look = atNextLook();
    const b = await hanging((files) => look.over(slowFolders(files)));
    void b.hang();
    const limit = new AbortController();
    const failed = look.next(fails);
    const waiting = b.kept.read(ash, null, TIP, limit.signal);
    await failed;
    await b.kept.read(cedar, null, TIP, null);
    limit.abort(new Error("it took longer than 60 seconds"));
    const ended = b.kept.unread(ash);
    await b.kept.read(cedar, null, TIP, null);
    await b.free();

    expect([(await waiting).kind, await ended]).toEqual([
      "kept",
      { kind: "unread" },
    ]);
    expect(await b.kindAt(b.at(ash))).toBe("missing");
  });

  for (const when of ["asked", "looking", "waiting", "making"] as const)
    test(`gives a turn with no repository the reason it was cut off, cut while ${when}`, async () => {
      const [reached, go] = [
        Promise.withResolvers<void>(),
        Promise.withResolvers<void>(),
      ];
      const look = atNextLook();
      const b = await hanging((files) => ({
        ...look.over(files),
        createDirAll: async (path) => {
          if (when === "making" && path.endsWith(ash)) {
            reached.resolve();
            await go.promise;
          }
          return files.createDirAll(path);
        },
      }));
      void b.hang();
      const limit = new AbortController();
      const cut = (): void => limit.abort(new Error("cut off"));
      if (when === "asked") cut();
      const looks =
        when === "looking"
          ? look.next(() => go.promise)
          : when === "waiting"
            ? look.next(fails)
            : null;
      const read = b.kept.read(ash, null, TIP, limit.signal);
      await looks;
      if (when === "making") await reached.promise;
      if (when === "waiting") await b.kept.read(cedar, null, TIP, null);
      cut();
      go.resolve();

      expect(await read).toEqual({
        kind: "kept",
        at: b.at(ash),
        why: "cut off",
      });
      await b.free();
    });
});
