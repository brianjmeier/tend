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
  type Branch,
  type Command,
  type CommitId,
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

const served = async (): Promise<{
  readonly remote: Remote;
  readonly bare: string;
  readonly kept: Worktrees;
  readonly root: string;
}> => {
  const bare = join(ROOT, "remote.git");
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
