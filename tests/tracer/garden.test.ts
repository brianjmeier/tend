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
  type ArchivedLine,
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

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env: GIT_ENV,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
  const [err, code] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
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

const there = async (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

type Seen = {
  readonly builder: string;
  readonly child: string;
  readonly started: Answer;
  readonly renamed: Answer;
  readonly ended: Answer;
  readonly proposed: Answer;
  readonly proposal: ArchivedLine | undefined;
  readonly byTendy: number;
  readonly forgotten: Sent;
  readonly archivedAfter: readonly string[];
  readonly checkoutAfter: boolean;
  readonly exit: number;
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const bare = await seededRemote(root);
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
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(program, ["local"]));
    const waits = await waiting(socket, app, AbortSignal.timeout(50_000));
    const rpc = (
      procedure: string,
      by: string,
      input: unknown,
    ): Promise<Sent> => send("POST", `/v1/rpc/${procedure}`, by, input);
    const listed = async (): Promise<readonly TendyLine[]> =>
      (await rpc("tendies.list", app, {})).body as readonly TendyLine[];
    const archived = async (): Promise<readonly ArchivedLine[]> =>
      (await rpc("tendies.archived", app, {})).body as readonly ArchivedLine[];
    const home = (await listed()).find((tendy) => tendy.parent === null)!;
    await rpc("settings.write", app, {
      tendy: home.id,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
    await rpc("settings.write", app, {
      tendy: home.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
    });
    const builder = startedBy(
      (
        await rpc("tendies.start", app, {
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
    const work = `${under}/worktrees/${builder}`;
    await waits.until(
      "the Builder's token",
      () => there(`${work}/token`),
      (seen) => seen,
    );
    const token = await readFile(`${work}/token`, "utf8");
    const called = async (call: string, input: unknown): Promise<Answer> =>
      (await rpc("tools.call", token, { call, input })).body as Answer;
    const started = await called("garden.start", {
      role: "builder",
      parent: builder,
      name: "Check the second shelf",
      brief: "check the second shelf",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
    });
    const child = startedBy(started) ?? "";
    const renamed = await called("garden.rename", {
      of: child,
      name: "second shelf",
    });
    const ended = await called("garden.end", {
      of: "second shelf",
      why: "the second shelf is checked",
    });
    const proposed = await called("garden.proposeDeletion", {
      of: "second shelf",
      why: "nothing in it is needed again",
    });
    const proposal = (await archived()).find((line) => line.id === child);
    const byTendy = (await rpc("tendies.forget", token, { tendy: child }))
      .status;
    const forgotten = await rpc("tendies.forget", app, { tendy: child });
    const archivedAfter = (await archived()).map((line) => line.id);
    const checkoutAfter = await there(`${under}/worktrees/${child}`);
    daemon.kill("SIGTERM");
    const exit = await daemon.exited;
    return {
      builder,
      child,
      started,
      renamed,
      ended,
      proposed,
      proposal,
      byTendy,
      forgotten,
      archivedAfter,
      checkoutAfter,
      exit,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: a Builder grows a Tendy in its own garden, renames, ends and proposes deleting it, and the person deletes it, on the real code folder", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-garden-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the Builder starts a Tendy inside its garden, renames it, ends it and proposes deleting it, each through the garden toolkit it holds without picking it", () => {
    expect([
      seen.started.kind,
      seen.renamed,
      seen.ended,
      seen.proposed,
    ]).toEqual([
      "done",
      { kind: "done", done: { name: "second shelf" } },
      {
        kind: "done",
        done: {
          ended: seen.child,
          work: "second shelf's folder is gone, and it held nothing that was not on a pushed branch.",
        },
      },
      { kind: "done", done: { proposed: seen.child } },
    ] as never);
  });

  test("the archive carries the proposal, who made it and why, and that nothing of the ended Tendy stays", () => {
    expect([
      seen.proposal?.name,
      seen.proposal?.deletion?.by,
      seen.proposal?.deletion?.why,
      seen.proposal?.leaves,
    ]).toEqual([
      "second shelf",
      seen.builder,
      "nothing in it is needed again",
      { kind: "nothing" },
    ] as never);
  });

  test("the Builder's own credential cannot delete it; the person's deletes it, it leaves the archive and its checkout is gone, and the daemon stops cleanly", () => {
    expect([
      seen.byTendy,
      seen.forgotten.body,
      seen.archivedAfter.includes(seen.child),
      seen.checkoutAfter,
      seen.exit,
    ]).toEqual([
      401,
      { kind: "done", done: { forgotten: seen.child } },
      false,
      false,
      0,
    ] as never);
  });
});
