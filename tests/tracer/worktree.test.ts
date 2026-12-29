import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type TendyLine,
} from "../../packages/protocol/src/index";
import {
  DAEMON_ENV,
  MAIN,
  PROGRAM,
  programmed,
  sender,
  type Sent,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const ROOT = resolve(import.meta.dir, "../..");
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

const appeared = (running: Running, path: string): Promise<boolean> =>
  running.waits.until(
    path,
    () => exists(path),
    (there) => there,
  );

const said = (running: Running, path: string): Promise<string> =>
  running.waits.until(
    `words in ${path}`,
    () =>
      readFile(path, "utf8").then(
        (text) => text.trim(),
        () => "",
      ),
    (text) => text !== "",
  );

const gone = async (running: Running, path: string): Promise<boolean> =>
  !(await running.waits.until(
    `${path} removed`,
    () => exists(path),
    (there) => !there,
  ));

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<Sent>;
  readonly asTendy: (token: string, input: unknown) => Promise<Sent>;
  readonly waits: Waiting;
};

const daemonOn = async (under: string, program: string): Promise<Running> => {
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      under,
      "--code",
      ROOT,
      "--build",
      "tracer",
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "inherit" },
  );
  const first = await lines(daemon.stdout).next();
  if (first.done || !first.value.includes(socket)) {
    daemon.kill("SIGKILL");
    throw new Error(
      `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
    );
  }
  const send = sender(socket);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  return {
    daemon,
    rpc: (procedure, input) => send("POST", `/v1/rpc/${procedure}`, app, input),
    asTendy: (token, input) => send("POST", "/v1/rpc/tools.call", token, input),
    waits: await waiting(socket, app, AbortSignal.timeout(50_000)),
  };
};

const stopped = async (running: Running): Promise<number> => {
  running.daemon.kill("SIGTERM");
  return running.daemon.exited;
};

type Seen = {
  readonly chosen: readonly Sent[];
  readonly builder: string;
  readonly worktree: string;
  readonly line: TendyLine | null;
  readonly head: string;
  readonly pushed: Sent;
  readonly committed: string;
  readonly onRemote: string;
  readonly firstExit: number;
  readonly again: string;
  readonly conversations: readonly string[];
  readonly ended: Sent;
  readonly removed: boolean;
  readonly workFolder: boolean;
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const bare = await seededRemote(root);
  const first = await daemonOn(under, program);
  const started: Running[] = [first];
  try {
    const home = (
      (await first.rpc("tendies.list", {})).body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const chosen = [
      await first.rpc("settings.write", {
        tendy: home.id,
        id: "repository",
        path: [],
        value: `file://${bare}`,
      }),
      await first.rpc("settings.write", {
        tendy: home.id,
        id: "gate.safety",
        path: [],
        value: "yolo",
        typed: "let every call through",
      }),
    ];
    const builder = startedBy(
      (
        await first.rpc("tendies.start", {
          name: null,
          role: "builder",
          parent: home.id,
          brief: "keep the shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    );
    if (builder === null) throw new Error("the Builder did not start");
    const worktree = `${under}/worktrees/${builder}`;
    await appeared(first, `${worktree}/token`);
    await first.rpc("tendies.say", {
      tendy: builder,
      words: "run `git rev-parse --abbrev-ref HEAD > head-seen`",
      id: "say-119",
      goes: "now",
      files: [],
      pointed: [],
    });
    const head = await said(first, `${worktree}/head-seen`);
    const line =
      ((await first.rpc("tendies.list", {})).body as readonly TendyLine[]).find(
        (tendy) => tendy.id === builder,
      ) ?? null;
    await writeFile(`${worktree}/shelf.txt`, "jam\n");
    await git(["add", "shelf.txt"], worktree);
    await git(["commit", "--quiet", "-m", "jam on the shelf"], worktree);
    const committed = await git(["rev-parse", "HEAD"], worktree);
    const pushed = await first.asTendy(
      await readFile(`${worktree}/token`, "utf8"),
      {
        call: "branch.push",
        input: { branch: builder, lease: { kind: "fastForward" } },
      },
    );
    const onRemote = await git(
      ["--git-dir", bare, "rev-parse", `refs/heads/${builder}`],
      root,
    );
    const firstExit = await stopped(first);

    const second = await daemonOn(under, program);
    started.push(second);
    await second.rpc("tendies.say", {
      tendy: builder,
      words: "run `git rev-parse --abbrev-ref HEAD > again-seen`",
      id: "say-132",
      goes: "now",
      files: [],
      pointed: [],
    });
    const again = await said(second, `${worktree}/again-seen`);
    const conversations = (await readFile(`${worktree}/conversations`, "utf8"))
      .trim()
      .split("\n");
    const ended = await second.rpc("tendies.end", {
      tendy: builder,
      why: "done",
    });
    const removed = await gone(second, worktree);
    const workFolder = await exists(`${under}/work/${builder}`);
    await stopped(second);
    return {
      chosen,
      builder,
      worktree,
      line,
      head,
      pushed,
      committed,
      onRemote,
      firstExit,
      again,
      conversations,
      ended,
      removed,
      workFolder,
    };
  } finally {
    started.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: a Builder works in a worktree of the repository chosen at Home", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-worktree-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the repository is chosen at Home, and a Builder started from Home is listed under Home's Tendy", () => {
    expect(seen.chosen.map((one) => one.body)).toEqual([
      { kind: "done", done: { written: "repository" } },
      { kind: "done", done: { written: "gate.safety" } },
    ]);
    expect(seen.line).toMatchObject({ id: seen.builder, role: "builder" });
  });

  test("its program runs in its worktree, on the branch named for it", () => {
    expect(seen.head).toBe(seen.builder);
    expect(seen.workFolder).toBe(false);
  });

  test("a commit made in its worktree is pushed to its own branch on the local remote", () => {
    expect([seen.pushed.body, seen.onRemote]).toEqual([
      { kind: "done", done: { pushed: `refs/heads/${seen.builder}` } },
      seen.committed,
    ]);
  });

  test("after the daemon is stopped and started again, its next words run in the same worktree, resuming its conversation", () => {
    expect([
      seen.firstExit,
      seen.again,
      seen.conversations.length,
      seen.conversations[1],
    ]).toEqual([0, seen.builder, 2, seen.conversations[0]]);
  });

  test("ended, its worktree is gone", () => {
    expect([seen.ended.body, seen.removed]).toEqual([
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
