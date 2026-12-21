import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import { RUNS_HERE, standInSsh } from "../../packages/pipe/src/stand-in-ssh";
import {
  startedBy,
  type Answer,
  type MachineLink,
  type TendyLine,
} from "../../packages/protocol/src/index";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  standingIn,
  type Sent,
  waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const ROOT = resolve(import.meta.dir, "../..");
const ALIAS = "devbox-host";
const STAND_IN_FILES = [
  "token",
  "token.writing",
  "pid",
  "args",
  "conversations",
  "*-seen",
];

const GIT_ENV = {
  PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_AUTHOR_NAME: "Bench",
  GIT_AUTHOR_EMAIL: "bench@example.invalid",
  GIT_COMMITTER_NAME: "Bench",
  GIT_COMMITTER_EMAIL: "bench@example.invalid",
};

const git = async (args: readonly string[], cwd: string): Promise<string> => {
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env: GIT_ENV,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
  return out.trim();
};

const seededRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`;
  const seed = `${root}/seed`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    root,
  );
  await git(["init", "--quiet", "--initial-branch=main", "--", seed], root);
  await writeFile(`${seed}/README`, "the shelf\n");
  await writeFile(`${seed}/.gitignore`, `${STAND_IN_FILES.join("\n")}\n`);
  await git(["add", "README", ".gitignore"], seed);
  await git(["commit", "--quiet", "-m", "first"], seed);
  await git(["push", "--quiet", bare, "main"], seed);
  return bare;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const clonesIn = async (under: string): Promise<readonly string[]> =>
  (await readdir(`${under}/repos`).catch(() => [])).filter((name) =>
    name.endsWith(".git"),
  );

type Seen = {
  readonly unchosen: unknown;
  readonly builder: string;
  readonly line: TendyLine | null;
  readonly worktree: boolean;
  readonly head: string;
  readonly pushed: Sent;
  readonly committed: string;
  readonly onRemote: string;
  readonly other: Sent;
  readonly clones: readonly (readonly string[])[];
  readonly ended: unknown;
  readonly removed: boolean;
};

const ran = async (root: string): Promise<Seen> => {
  const homeUnder = `${root}/home`;
  const farUnder = `${root}/far`;
  await mkdir(`${root}/bin`);
  await writeFile(`${root}/bin/ssh`, standInSsh({ [ALIAS]: RUNS_HERE }));
  await chmod(`${root}/bin/ssh`, 0o755);
  await writeFile(`${root}/program`, PROGRAM);
  await chmod(`${root}/program`, 0o755);
  await writeFile(
    `${root}/far.json`,
    JSON.stringify({
      helper: [process.execPath, MAIN, "helper"],
      daemon: [
        process.execPath,
        MAIN,
        "--under",
        farUnder,
        "--code",
        ROOT,
        "--build",
        "tracer",
      ],
      log: `${root}/far.log`,
      socket: installUnder(farUnder).linkSocket,
    }),
  );
  const bare = await seededRemote(root);
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      homeUnder,
      "--code",
      ROOT,
      "--build",
      "tracer",
      "--far",
      `${root}/far.json`,
    ],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
      env: {
        ...DAEMON_ENV,
        PATH: `${root}/bin:${process.env.PATH ?? "/usr/bin:/bin"}`,
      },
    },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(installUnder(homeUnder).socket))
      throw new Error(
        `Home did not say it listens: ${first.value ?? "it ended"}`,
      );
    const app = await readFile(`${homeUnder}/credentials/app`, "utf8");
    await programmed(
      installUnder(homeUnder).socket,
      app,
      standingIn(`${root}/program`, ["local", "devbox"]),
    );
    const send = sender(installUnder(homeUnder).socket);
    const { until } = await waiting(
      installUnder(homeUnder).socket,
      app,
      AbortSignal.timeout(110_000),
    );
    const rpc = async (procedure: string, input: unknown): Promise<unknown> =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body;
    const listed = async (): Promise<readonly TendyLine[]> =>
      (await rpc("tendies.list", {})) as readonly TendyLine[];
    const home = (await listed()).find((tendy) => tendy.parent === null)!;
    await rpc("settings.writeHere", {
      id: "machines.linked",
      path: [],
      value: { devbox: ALIAS },
    });
    await until(
      "devbox connected",
      async () => (await rpc("machines.links", {})) as readonly MachineLink[],
      (links) =>
        links.find((one) => one.machine === "devbox")?.link.kind ===
        "connected",
    );
    const start = (): Promise<unknown> =>
      rpc("tendies.start", {
        name: null,
        role: "builder",
        parent: home.id,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
      });
    const unchosen = await until(
      "the start refused for no repository chosen",
      start,
      (seen) => JSON.stringify(seen).includes("has no repository chosen"),
    );
    await rpc("settings.write", {
      tendy: home.id,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    await rpc("settings.write", {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const answer = (await start()) as Answer;
    const builder = startedBy(answer);
    if (builder === null)
      throw new Error(
        `the Builder did not start on devbox: ${JSON.stringify(answer)}`,
      );
    const worktree = `${farUnder}/worktrees/${builder}`;
    const there = await until(
      "the far Builder's token",
      () => exists(`${worktree}/token`),
      (seen) => seen,
    );
    const line =
      (
        await until("the far Builder listed at Home", listed, (seen) =>
          seen.some((tendy) => tendy.id === builder),
        )
      ).find((tendy) => tendy.id === builder) ?? null;
    const head = await git(["rev-parse", "--abbrev-ref", "HEAD"], worktree);
    await writeFile(`${worktree}/shelf.txt`, "jam\n");
    await git(["add", "shelf.txt"], worktree);
    await git(["commit", "--quiet", "-m", "jam on the shelf"], worktree);
    const committed = await git(["rev-parse", "HEAD"], worktree);
    const asBuilder = (input: unknown): Promise<Sent> =>
      readFile(`${worktree}/token`, "utf8").then((token) =>
        sender(installUnder(farUnder).socket)(
          "POST",
          "/v1/rpc/tools.call",
          token,
          input,
        ),
      );
    const pushed = await asBuilder({
      call: "branch.push",
      input: { branch: builder, lease: { kind: "fastForward" } },
    });
    const onRemote = await git(
      ["--git-dir", bare, "rev-parse", `refs/heads/${builder}`],
      root,
    ).catch((error: unknown) => String(error));
    const other = await asBuilder({
      call: "branch.push",
      input: { branch: "main", lease: { kind: "fastForward" } },
    });
    const clones = [await clonesIn(homeUnder), await clonesIn(farUnder)];
    const ended = await rpc("tendies.end", { tendy: builder, why: "done" });
    const removed = await until(
      "the far worktree removed",
      () => exists(worktree),
      (seen) => !seen,
    );
    return {
      unchosen,
      builder,
      line,
      worktree: there,
      head,
      pushed,
      committed,
      onRemote,
      other,
      clones,
      ended,
      removed: !removed,
    };
  } finally {
    daemon.kill("SIGTERM");
    await daemon.exited;
    const left = Bun.spawnSync([
      Bun.which("ps") ?? "/bin/ps",
      "-ax",
      "-o",
      "pgid=,command=",
    ])
      .stdout.toString()
      .split("\n")
      .flatMap((one) => {
        const found = /^\s*(\d+)\s+(.*)$/.exec(one);
        return found !== null && found[2]!.includes(root)
          ? [Number(found[1])]
          : [];
      });
    for (const group of new Set(left)) {
      try {
        process.kill(-group, "SIGKILL");
      } catch {
        expect(group).toBeGreaterThan(0);
      }
    }
  }
};

describe("the tracer: a Builder on devbox works in a worktree of the repository chosen at Home, on two real daemons", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-far-worktree-`);
    seen = await ran(root);
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("before the repository is chosen at Home the start is refused in words that name Home's board", () => {
    expect(seen.unchosen).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "Home has no repository chosen, and a builder works in a worktree of one: choose the repository on Home's board, then start it again",
      },
    });
  });

  test("chosen at Home only, a Builder started on devbox runs in a worktree under devbox's folder, on the branch named for it, and Home lists it on devbox", () => {
    expect([seen.worktree, seen.head]).toEqual([true, seen.builder]);
    expect(seen.line).toMatchObject({
      id: seen.builder,
      role: "builder",
      machine: "devbox",
    });
  });

  test("its push, called at devbox with its own token, is run by devbox and done by its git: its branch lands on the remote, and another branch is refused", () => {
    expect([seen.pushed.body, seen.onRemote]).toEqual([
      { kind: "done", done: { pushed: `refs/heads/${seen.builder}` } },
      seen.committed,
    ]);
    expect(seen.other.body).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "denied" },
        why: `this worktree may push only refs/heads/${seen.builder}, the branch it holds, not refs/heads/main: put the worktree on that branch with branch.stand first, then push again`,
      },
    });
  });

  test("only devbox cloned the repository, and ended through Home its worktree is gone", () => {
    expect(seen.clones.map((one) => one.length)).toEqual([0, 1]);
    expect([seen.ended, seen.removed]).toEqual([
      {
        kind: "done",
        done: {
          ended: seen.builder,
          work: `${seen.line?.name}'s folder is gone, and it held nothing that was not on a pushed branch.`,
        },
      },
      true,
    ]);
  });
});
