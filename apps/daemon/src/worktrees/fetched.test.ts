import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { TendyId } from "../../../../packages/protocol/src/index";
import { fakeRepo } from "../../../../packages/repo/src/fake";
import { parseRemote, type Remote } from "../../../../packages/repo/src/index";
import { gitRepo } from "../../../../packages/repo/src/real";
import {
  FETCHED_KEPT_MS,
  UNREACHED_WORDS,
} from "../../../../packages/tend/src/fetched";
import { GITHUB } from "../../../../packages/world/src/github";
import {
  FAKE_START,
  manualClock,
  memFiles,
} from "../../../../packages/world/src/fake";
import {
  parseRefName,
  TIP,
  type Command,
  type CommitId,
  type RefName,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { fetchedRepo } from "./fetched";
import { worktrees } from "./index";

const world = realWorld();
const decoder = new TextDecoder();
const encoder = new TextEncoder();
const ROOT = await realpath(await mkdtemp(join(tmpdir(), "tend-fetched-")));
const fern = TendyId.spelled("t-fern");
const PATH: readonly (readonly [string, string])[] = [
  [
    "PATH",
    process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  ],
];

afterAll(async () => {
  await rm(ROOT, { recursive: true, force: true });
});

const ENV: readonly (readonly [string, string])[] = [
  ...PATH,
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

const committed = async (
  bare: string,
  words: string,
  parent: string | null,
): Promise<string> => {
  const blob = await git(
    ["--git-dir", bare, "hash-object", "-w", "--stdin"],
    ROOT,
    words,
  );
  const tree = await git(
    ["--git-dir", bare, "mktree"],
    ROOT,
    `100644 blob ${blob}\tREADME\n`,
  );
  const commit = await git(
    [
      "--git-dir",
      bare,
      "commit-tree",
      tree,
      ...(parent === null ? [] : ["-p", parent]),
      "-m",
      words.trim(),
    ],
    ROOT,
    "",
  );
  await git(
    ["--git-dir", bare, "update-ref", "refs/heads/main", commit],
    ROOT,
    "",
  );
  return commit;
};

/** A bare repository holding one commit, the clone Tend keeps of it, and Fern's checkout of its default branch. */
const reading = async (name: string) => {
  const bare = join(ROOT, `${name}.git`);
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    ROOT,
    "",
  );
  const first = await committed(bare, "hours\n", null);
  const remote = parseRemote(`file://${bare}`) as Remote;
  const { repo } = fetchedRepo(
    gitRepo(
      world,
      join(ROOT, `${name}-clones`),
      () => PATH,
      GITHUB,
      "the bench machine",
    ),
    manualClock(FAKE_START),
    () => undefined,
  );
  const kept = worktrees(repo, world.files, join(ROOT, `${name}-tendies`), {
    bytes: 100_000_000,
    entries: 1_000_000,
  });
  if ("kind" in kept) throw new Error(kept.why);
  const { at } = await kept.read(fern, remote, TIP, null);
  const clones = await repo.clones();
  if (clones.kind !== "clones") throw new Error(clones.kind);
  const readAt = (commit: string, base: string | null) =>
    kept.read(
      fern,
      remote,
      {
        kind: "commit",
        commit: commit as CommitId,
        base: base as CommitId | null,
        from: {
          kind: "remote",
          refs: [parseRefName("refs/heads/main") as RefName],
        },
      },
      null,
    );
  return { bare, first, at, clone: clones.clones[0]!.dir.path, readAt };
};

describe("a garden's repository fetched over real git", () => {
  test("a change made on this machine is read against a base that only the remote has, and its diff from that base can be taken", async () => {
    const { bare, first, at, clone, readAt } = await reading("based");
    const made = await git(
      [
        "--git-dir",
        clone,
        "commit-tree",
        `${first}^{tree}`,
        "-p",
        first,
        "-m",
        "made here",
      ],
      ROOT,
      "",
    );
    await git(
      ["--git-dir", clone, "update-ref", "refs/heads/t-ash", made],
      ROOT,
      "",
    );
    const base = await committed(bare, "moss\n", first);
    expect(await readAt(made, base)).toEqual({
      kind: "refreshed",
      at,
      commit: made as CommitId,
    });
    expect(await git(["log", "--format=%H", `${base}..HEAD`], at, "")).toBe(
      made,
    );
    expect(await git(["diff", `${base}...HEAD`], at, "")).toBe("");
  });

  test("a commit the clone holds is read without its remote though another ref of the clone names a commit that is gone", async () => {
    const { bare, first, at, clone, readAt } = await reading("broken-ref");
    await world.files.createDirAll(join(clone, "refs", "heads"));
    await world.files.writePrivate(
      join(clone, "refs", "heads", "t-gone"),
      encoder.encode(`${"e".repeat(40)}\n`),
    );
    await rm(bare, { recursive: true });
    expect(await readAt(first, null)).toEqual({
      kind: "refreshed",
      at,
      commit: first as CommitId,
    });
  });

  test("a commit whose files never arrived is fetched and read", async () => {
    const { bare, first, at, clone, readAt } = await reading("cut-off");
    const next = await committed(bare, "moss\n", first);
    const object = join("objects", next.slice(0, 2), next.slice(2));
    await world.files.createDirAll(join(clone, "objects", next.slice(0, 2)));
    await world.files.writePrivate(
      join(clone, object),
      await world.files.read(join(bare, object)),
    );
    expect(await readAt(next, null)).toEqual({
      kind: "refreshed",
      at,
      commit: next as CommitId,
    });
    expect(await readFile(join(at, "README"), "utf8")).toBe("moss\n");
  });

  test("a commit pushed to the remote is seen in the clone after the call and not before, and the reading checkout's files stay as they were", async () => {
    const bare = join(ROOT, "shed.git");
    await git(
      ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
      ROOT,
      "",
    );
    const first = await committed(bare, "hours\n", null);
    const remote = parseRemote(`file://${bare}`) as Remote;
    const clock = manualClock(FAKE_START);
    const { repo, fetches } = fetchedRepo(
      gitRepo(
        world,
        join(ROOT, "tend"),
        () => PATH,
        GITHUB,
        "the bench machine",
      ),
      clock,
      () => undefined,
    );
    const kept = worktrees(repo, world.files, join(ROOT, "tendies"), {
      bytes: 100_000_000,
      entries: 1_000_000,
    });
    if ("kind" in kept) throw new Error(kept.why);
    const reading = await kept.read(fern, remote, TIP, null);
    expect(reading).toEqual({
      kind: "placed",
      at: join(ROOT, "tendies", "t-fern"),
      remote,
      commit: first as CommitId,
    });
    const clones = await repo.clones();
    const clone = clones.kind === "clones" ? clones.clones[0]!.dir.path : "";
    const main = () =>
      git(
        ["--git-dir", clone, "rev-parse", "refs/remotes/origin/main"],
        ROOT,
        "",
      );

    const pushed = await committed(bare, "moss\n", first);
    expect(await fetches.fetched(remote)).toEqual({
      kind: "fetched",
      at: FAKE_START,
    });
    expect(await main()).toBe(first);

    clock.advance(FETCHED_KEPT_MS);
    expect(await fetches.fetched(remote)).toEqual({
      kind: "fetched",
      at: FAKE_START + FETCHED_KEPT_MS,
    });
    expect(await main()).toBe(pushed);
    expect(await git(["rev-parse", "origin/main"], reading.at, "")).toBe(
      pushed,
    );
    expect(await git(["rev-parse", "HEAD"], reading.at, "")).toBe(first);
    expect(await readFile(join(reading.at, "README"), "utf8")).toBe("hours\n");
    expect(await git(["status", "--porcelain"], reading.at, "")).toBe("");
  });

  test("a toolkit's fetch takes its turn in the daemon's one queue: asked while the daemon clones another repository, it runs only once that is done", async () => {
    const moss = join(ROOT, "moss.git");
    const fern = join(ROOT, "fern.git");
    await git(
      ["init", "--quiet", "--bare", "--initial-branch=main", "--", moss],
      ROOT,
      "",
    );
    await git(
      ["init", "--quiet", "--bare", "--initial-branch=main", "--", fern],
      ROOT,
      "",
    );
    await committed(moss, "moss\n", null);
    await committed(fern, "fern\n", null);
    const ran: Command[] = [];
    const watched = {
      ...world.processes,
      run: (cmd: Command, signal: AbortSignal | null) => {
        ran.push(cmd);
        return world.processes.run(cmd, signal);
      },
    };
    const clock = manualClock(FAKE_START);
    const { repo, fetches } = fetchedRepo(
      gitRepo(
        { processes: watched, files: world.files },
        join(ROOT, "queued"),
        () => PATH,
        GITHUB,
        "the bench machine",
      ),
      clock,
      () => undefined,
    );
    const mossRemote = parseRemote(`file://${moss}`) as Remote;
    const fernRemote = parseRemote(`file://${fern}`) as Remote;
    await repo.ensure(mossRemote, "latest", null);
    clock.advance(FETCHED_KEPT_MS);
    const cloning = repo.ensure(fernRemote, "latest", null);
    const fetching = fetches.fetched(mossRemote);
    const [cloned, fetched] = await Promise.all([cloning, fetching]);
    const fetchesOf = (remote: string) =>
      ran.flatMap((cmd, at) =>
        cmd.args.includes("fetch") && cmd.args.includes(remote) ? [at] : [],
      );
    expect([cloned.kind, fetched.kind]).toEqual(["ensured", "fetched"]);
    expect(fetchesOf(mossRemote).at(-1)! > fetchesOf(fernRemote).at(-1)!).toBe(
      true,
    );
  });
  test("a garden whose repository is spelled as a folder that checks out the remote is fetched from that remote, though the clone's origin is spelled otherwise", async () => {
    const served = join(ROOT, "served");
    const bare = join(served, "o", "wren.git");
    const folder = join(ROOT, "wren");
    await git(
      ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
      ROOT,
      "",
    );
    const first = await committed(bare, "wren\n", null);
    await git(["clone", "--quiet", "--", `file://${bare}`, folder], ROOT, "");
    const asked = parseRemote(folder);
    if (typeof asked !== "string")
      throw new Error(`${asked.text} is not a remote`);
    const clock = manualClock(FAKE_START);
    const { repo, fetches } = fetchedRepo(
      gitRepo(
        world,
        join(ROOT, "spelled"),
        () => PATH,
        { web: `file://${served}`, ssh: "github.invalid", cli: "gh" },
        "the bench machine",
      ),
      clock,
      () => undefined,
    );
    await repo.ensure(asked, "latest", null);
    clock.advance(FETCHED_KEPT_MS);
    const pushed = await committed(bare, "shelf\n", first);
    const clones = await repo.clones();
    const clone =
      clones.kind === "clones"
        ? clones.clones.map((one) => one.dir.path).join("")
        : "";
    const origin = await git(
      ["--git-dir", clone, "remote", "get-url", "origin"],
      ROOT,
      "",
    );
    expect([
      origin,
      await fetches.fetched(asked),
      await git(
        ["--git-dir", clone, "rev-parse", "refs/remotes/origin/main"],
        ROOT,
        "",
      ),
    ]).toEqual([
      `file://${served}/o/wren.git`,
      { kind: "fetched", at: FAKE_START + FETCHED_KEPT_MS },
      pushed,
    ]);
  });
});

const SHELF = parseRemote("ssh://git.example/shelf.git") as Remote;

test("a commit the clone holds is read with its remote out of reach, and only a real fetch counts as one", async () => {
  const held = fakeRepo();
  held.serve(SHELF);
  const commit = held.tip(SHELF, parseRefName("refs/heads/main") as RefName)!;
  const clock = manualClock(FAKE_START);
  const { repo, fetches } = fetchedRepo(held, clock, () => undefined);
  const kept = worktrees(repo, memFiles(), "/tendies", {
    bytes: 1_000,
    entries: 1_000,
  });
  if ("kind" in kept) throw new Error(kept.why);
  await kept.read(fern, SHELF, TIP, null);
  held.cut(SHELF);
  clock.advance(FETCHED_KEPT_MS);

  expect(
    await kept.read(
      fern,
      SHELF,
      { kind: "commit", commit, base: null, from: { kind: "clone" } },
      null,
    ),
  ).toEqual({ kind: "refreshed", at: "/tendies/t-fern", commit });
  expect(await fetches.fetched(SHELF)).toEqual({
    kind: "not fetched",
    why: UNREACHED_WORDS,
    last: FAKE_START,
  });
});

describe("what the log says of a repository's first copy", () => {
  const copying = () => {
    const held = fakeRepo();
    held.serve(SHELF);
    const clock = manualClock(FAKE_START);
    const lines: string[] = [];
    const { repo } = fetchedRepo(held, clock, (entry) => {
      lines.push(entry.words);
    });
    return { held, clock, lines, repo };
  };

  const settle = (): Promise<void> =>
    new Promise((resolve) => {
      setImmediate(resolve);
    });

  test("one line when it starts and one when it ends, with the time it took, however many wait for it, and none for a later fetch", async () => {
    const { held, clock, lines, repo } = copying();
    held.stall(SHELF);
    const first = repo.ensure(SHELF, "latest", null);
    await settle();
    const second = repo.ensure(SHELF, "latest", null);
    await settle();
    expect(lines).toEqual([
      "preparing ssh://git.example/shelf.git: Tend makes its own copy",
    ]);
    clock.advance(4_100);
    held.mend(SHELF);
    await Promise.all([first, second]);
    await repo.ensure(SHELF, "latest", null);
    expect(lines.slice(1)).toEqual([
      "prepared ssh://git.example/shelf.git in 4.1 s",
    ]);
  });

  test("a copy that could not be made says why", async () => {
    const { held, lines, repo } = copying();
    held.cut(SHELF);
    await repo.ensure(SHELF, "latest", null);
    expect(lines.slice(1)).toEqual([
      "could not prepare ssh://git.example/shelf.git, after 0 ms: ssh://git.example/shelf.git cannot be reached",
    ]);
  });
});
