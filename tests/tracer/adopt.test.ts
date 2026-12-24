import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type TendyId,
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
} from "./daemon";
import { installUnder } from "../../packages/world/src/install";

const ROOT = resolve(import.meta.dir, "../..");

type Seen = {
  readonly home: TendyId;
  readonly lead: TendyId | null;
  readonly builder: TendyId | null;
  readonly before: TendyId | null;
  readonly moved: Sent;
  readonly after: TendyId | null;
  readonly restarted: TendyId | null;
};

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const env = {
    PATH: process.env.PATH ?? "/usr/bin:/bin:/usr/local/bin:/opt/homebrew/bin",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Bench",
    GIT_AUTHOR_EMAIL: "bench@example.invalid",
    GIT_COMMITTER_NAME: "Bench",
    GIT_COMMITTER_EMAIL: "bench@example.invalid",
  };
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env,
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

const madeRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    root,
  );
  await git(
    ["init", "--quiet", "--initial-branch=main", "--", `${root}/seed`],
    root,
  );
  await git(
    ["commit", "--quiet", "--allow-empty", "-m", "first"],
    `${root}/seed`,
  );
  await git(["push", "--quiet", bare, "main"], `${root}/seed`);
  return `file://${bare}`;
};

type Running = {
  readonly rpc: (procedure: string, input: unknown) => Promise<Sent>;
  stop(): Promise<void>;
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
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
  } catch (error) {
    daemon.kill("SIGKILL");
    throw error;
  }
  const send = sender(socket);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(socket, app, standingIn(program, ["local"]));
  return {
    rpc: (procedure, input) => send("POST", `/v1/rpc/${procedure}`, app, input),
    stop: async () => {
      daemon.kill("SIGTERM");
      await daemon.exited;
    },
  };
};

const parentOf = async (
  daemon: Running,
  tendy: TendyId | null,
): Promise<TendyId | null> =>
  ((await daemon.rpc("tendies.list", {})).body as readonly TendyLine[]).find(
    (one) => one.id === tendy,
  )?.parent ?? null;

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const first = await daemonOn(under, program);
  let second: Running | null = null;
  try {
    const home = (
      (await first.rpc("tendies.list", {})).body as readonly TendyLine[]
    ).find((one) => one.parent === null)!.id;
    await first.rpc("settings.write", {
      tendy: home,
      id: "repository",
      path: [],
      value: await madeRemote(root),
    });
    const lead = startedBy(
      (
        await first.rpc("tendies.start", {
          name: null,
          role: "builder",
          parent: home,
          brief: "lead the shelf",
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
    const builder = startedBy(
      (
        await first.rpc("tendies.start", {
          name: null,
          role: "builder",
          parent: lead,
          brief: "build the shelf",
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
    const before = await parentOf(first, builder);
    await first.rpc("tendies.move", {
      tendy: builder,
      parent: home,
      why: "Home takes the shelf",
    });
    await first.rpc("tendies.answerMove", {
      tendy: builder,
      head: lead,
      answer: "agree",
      words: "it goes",
    });
    const moved = await first.rpc("tendies.answerMove", {
      tendy: builder,
      head: home,
      answer: "agree",
      words: "Home has room",
    });
    const after = await parentOf(first, builder);
    await first.stop();
    second = await daemonOn(under, program);
    const restarted = await parentOf(second, builder);
    return { home, lead, builder, before, moved, after, restarted };
  } finally {
    await first.stop();
    await second?.stop();
  }
};

describe("the tracer: the person gives a Builder a new parent on a real daemon", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-adopt-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("a Builder started under another Builder is given Home as its parent once its lead and Home agree, and tendies.list shows it under Home", () => {
    expect([seen.lead !== null, seen.before, seen.moved, seen.after]).toEqual([
      true,
      seen.lead,
      { status: 200, body: { kind: "done", done: { move: "landed" } } },
      seen.home,
    ]);
  });

  test("after the daemon is stopped and started again, tendies.list still shows it under Home", () => {
    expect(seen.restarted).toBe(seen.home);
  });
});
