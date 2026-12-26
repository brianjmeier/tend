import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type ArchivedLine,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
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
const WHY = "Archived from its row's menu.";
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

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<Sent>;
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
    waits: await waiting(socket, app, AbortSignal.timeout(50_000)),
  };
};

const stopped = async (running: Running): Promise<number> => {
  running.daemon.kill("SIGTERM");
  return running.daemon.exited;
};

type Seen = {
  readonly builder: string;
  readonly name: string;
  readonly said: readonly TranscriptRow[];
  readonly ended: Sent;
  readonly archived: readonly ArchivedLine[];
  readonly firstExit: number;
  readonly archivedAgain: readonly ArchivedLine[];
  readonly rowsAgain: readonly TranscriptRow[];
  readonly listedAgain: readonly string[];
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
    const rowsOn = async (
      running: Running,
      tendy: string,
    ): Promise<readonly TranscriptRow[]> =>
      (
        (await running.rpc("tendies.transcript", { tendy, at: null }))
          .body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const listed = async (running: Running): Promise<readonly TendyLine[]> =>
      (await running.rpc("tendies.list", {})).body as readonly TendyLine[];
    const home = (await listed(first)).find((tendy) => tendy.parent === null)!;
    await first.rpc("settings.write", {
      tendy: home.id,
      id: "repository",
      path: [],
      value: `file://${bare}`,
    });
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
    const name = (await listed(first)).find(
      (tendy) => tendy.id === builder,
    )!.name;
    await first.rpc("tendies.say", {
      tendy: builder,
      words: "hello",
      id: "say-103",
      goes: "now",
      files: [],
      pointed: [],
    });
    const said = await first.waits.until(
      "the answer to hello",
      () => rowsOn(first, builder),
      (rows) =>
        rows.some(
          (row) => row.kind === "agent" && row.words === "I heard: hello",
        ),
    );
    const ended = await first.rpc("tendies.end", { tendy: builder, why: WHY });
    const archived = (await first.rpc("tendies.archived", {}))
      .body as readonly ArchivedLine[];
    const firstExit = await stopped(first);

    const second = await daemonOn(under, program);
    started.push(second);
    const archivedAgain = (await second.rpc("tendies.archived", {}))
      .body as readonly ArchivedLine[];
    const rowsAgain = await rowsOn(second, builder);
    const listedAgain = (await listed(second)).map((tendy) => tendy.id);
    await stopped(second);
    return {
      builder,
      name,
      said,
      ended,
      archived,
      firstExit,
      archivedAgain,
      rowsAgain,
      listedAgain,
    };
  } finally {
    started.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: an ended Builder is kept in the archive with why it ended, on the real code folder", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-archive-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the Builder heard its words and answered before it ended", () => {
    expect(seen.said.map((row) => row.kind)).toEqual(
      expect.arrayContaining(["person", "agent"]),
    );
    expect(seen.ended.body).toEqual({
      kind: "done",
      done: {
        ended: seen.builder,
        work: `${seen.name}'s folder is gone, and it held nothing that was not on a pushed branch.`,
      },
    });
  });

  test("tendies.archived lists it with its name, its role, the person as ender and the why it was ended with", () => {
    expect(
      seen.archived.map((one) => [
        one.id,
        one.name,
        one.role,
        one.endedBy,
        one.why,
        one.kept,
      ]),
    ).toEqual([
      [seen.builder, seen.name, "builder", { kind: "person" }, WHY, true],
    ]);
  });

  test("after the daemon is stopped and started again, the archive is the same, its transcript reads as it was, and it is not on the roster", () => {
    expect([
      seen.firstExit,
      seen.archivedAgain,
      seen.rowsAgain,
      seen.listedAgain.includes(seen.builder),
    ]).toEqual([0, seen.archived, seen.said, false]);
  });
});
