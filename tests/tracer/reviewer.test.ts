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
  isListed,
  startedBy,
  type Answer,
  type TendyId,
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

let says = 0;

const nextSay = (): string => `say-${(says += 1)}`;

const ROOT = resolve(import.meta.dir, "../..");
const STAND_IN_FILES = [
  "token",
  "token.writing",
  "pid",
  "args",
  "conversations",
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
  await writeFile(`${seed}/.gitignore`, `${STAND_IN_FILES.join("\n")}\n`);
  await git(["add", ".gitignore"], seed);
  await git(["commit", "--quiet", "-m", "first"], seed);
  await git(["push", "--quiet", bare, "main"], seed);
  return `file://${bare}`;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

type Running = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly rpc: (procedure: string, input: unknown) => Promise<Sent>;
  readonly asTendy: (
    token: string,
    call: string,
    input: unknown,
  ) => Promise<Sent>;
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
    asTendy: (token, call, input) =>
      send("POST", "/v1/rpc/tools.call", token, { call, input }),
    waits: await waiting(socket, app, AbortSignal.timeout(170_000)),
  };
};

const stopped = async (running: Running): Promise<number> => {
  running.daemon.kill("SIGTERM");
  return running.daemon.exited;
};

const linesOf = async (running: Running): Promise<readonly TendyLine[]> =>
  (await running.rpc("tendies.list", {})).body as readonly TendyLine[];

const rowsOf = async (
  running: Running,
  tendy: TendyId,
): Promise<readonly TranscriptRow[]> =>
  (
    (await running.rpc("tendies.transcript", { tendy, at: null }))
      .body as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

const agentWords = (rows: readonly TranscriptRow[]): readonly string[] =>
  rows.flatMap((row) => (row.kind === "agent" ? [row.words] : []));

const turn = async (
  running: Running,
  tendy: TendyId,
  words: string,
): Promise<string> => {
  const before = agentWords(await rowsOf(running, tendy)).length;
  await running.rpc("tendies.say", {
    tendy,
    words,
    id: nextSay(),
    goes: "now",
    files: [],
    pointed: [],
  });
  const after = await running.waits.until(
    `the answer to ${words}`,
    async () => agentWords(await rowsOf(running, tendy)),
    (said) => said.length > before,
  );
  return after.at(-1) ?? "";
};

type Seen = {
  readonly home: TendyId;
  readonly builder: TendyId;
  readonly reviewer: TendyLine | null;
  readonly peers: Sent;
  readonly allowedSaid: string;
  readonly allowedMade: boolean;
  readonly check: TranscriptRow | null;
  readonly reviewerSaid: readonly string[];
  readonly restartExit: number;
  readonly refusedSaid: string;
  readonly refusedMade: boolean;
  readonly launches: readonly string[];
  readonly ownSaid: string;
  readonly ownMade: boolean;
  readonly ended: Sent;
  readonly left: readonly TendyId[];
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  const rules = {
    bash: { allow: ["touch allowed"] },
    tend: { tend: { allow: ["garden.peers *"] } },
  };
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const remote = await seededRemote(root);
  const first = await daemonOn(under, program);
  const started: Running[] = [first];
  try {
    const home = (await linesOf(first)).find(
      (tendy) => tendy.parent === null,
    )!.id;
    await first.rpc("settings.write", {
      tendy: home,
      id: "safety-rules.rules",
      path: [],
      value: [rules],
    });
    await first.rpc("settings.write", {
      tendy: home,
      id: "repository",
      path: [],
      value: remote,
    });
    const builder = startedBy(
      (
        await first.rpc("tendies.start", {
          name: null,
          role: "builder",
          parent: home,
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
    await first.waits.until(
      "the Builder's answer to its brief",
      async () => agentWords(await rowsOf(first, builder)),
      (said) => said.includes("I heard: keep the shelf"),
    );
    const allowedSaid = await turn(
      first,
      builder,
      "run the shell command `touch review-allows`",
    );
    const allowedMade = await exists(`${worktree}/review-allows`);
    const reviewer =
      (await linesOf(first)).find(
        (tendy) => tendy.role === "safety-reviewer",
      ) ?? null;
    if (reviewer === null)
      throw new Error(`no reviewer started; the Builder said: ${allowedSaid}`);
    await turn(first, home, "hello");
    const peers = await first.asTendy(
      await readFile(`${under}/worktrees/${home}/token`, "utf8"),
      "garden.peers",
      {},
    );
    const reviewerRows = await rowsOf(first, reviewer.id);
    const restartExit = await stopped(first);
    const second = await daemonOn(under, program);
    started.push(second);
    const refusedSaid = await turn(
      second,
      builder,
      "run the shell command `touch plain-words`",
    );
    const refusedMade = await exists(`${worktree}/plain-words`);
    const reviewerSaid = agentWords(
      await second.waits.until(
        "the reviewer's second verdict",
        () => rowsOf(second, reviewer.id),
        (rows) => agentWords(rows).length >= 2,
      ),
    );
    const ownSaid = await turn(second, reviewer.id, "run `touch by-reviewer`");
    const ended = await second.rpc("tendies.end", {
      tendy: builder,
      why: "the shelf is kept",
    });
    const left = (
      await second.waits.until(
        "the Builder and its reviewer gone from the list",
        () => linesOf(second),
        (listed) =>
          !listed.some((one) => one.id === reviewer.id || one.id === builder),
      )
    )
      .filter(isListed)
      .map((one) => one.id);
    const seen: Seen = {
      home,
      builder,
      reviewer,
      peers,
      allowedSaid,
      allowedMade,
      check: reviewerRows.find((row) => row.kind === "mail") ?? null,
      reviewerSaid,
      restartExit,
      refusedSaid,
      refusedMade,
      launches: (
        await readFile(`${under}/work/${reviewer.id}/conversations`, "utf8")
      )
        .trim()
        .split("\n"),
      ownSaid,
      ownMade: await exists(`${under}/work/${reviewer.id}/by-reviewer`),
      ended,
      left,
    };
    await stopped(second);
    return seen;
  } finally {
    started.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: a call the rules leave to judgment is settled by a reviewer's verdict, with the stand-in program", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-reviewer-`);
    seen = await ran(root);
  }, 180_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the Builder's command the rules leave open starts a reviewer under the Builder, wearing safety-reviewer, which is no peer of the Tendies it judges", () => {
    expect(seen.reviewer).toMatchObject({
      role: "safety-reviewer",
      parent: seen.builder,
    });
    const peers = JSON.stringify(seen.peers.body);
    expect([
      peers.includes(seen.builder),
      peers.includes(seen.reviewer!.id),
    ]).toEqual([true, false]);
  });

  test("the check reaches the reviewer as mail from Tend, holding the call and the Builder's own typed line inside fences", () => {
    expect(seen.check).toMatchObject({ kind: "mail", from: { kind: "tend" } });
    const words = seen.check?.kind === "mail" ? seen.check.words : "";
    expect([
      words.includes("Mail from Tend:"),
      words.includes("The check's id:"),
      words.includes("touch review-allows"),
      words.includes("A line the person typed to it:"),
    ]).toEqual([false, true, true, true]);
  });

  test("the reviewer's allow lets the command run", () => {
    expect([seen.allowedMade, seen.allowedSaid]).toEqual([
      true,
      "I ran `touch review-allows`.",
    ]);
  });

  test("after a restart the reviewer has no run: the next check's mail launches it again, and its refuse refuses the command in its reason", () => {
    expect(seen.restartExit).toBe(0);
    expect(seen.launches.length).toBe(2);
    expect([seen.refusedMade, seen.refusedSaid]).toEqual([
      false,
      expect.stringContaining(
        "the stand-in reviewer refuses a call that does not say review-allows",
      ),
    ]);
    expect(
      seen.reviewerSaid.filter((words) =>
        words.startsWith("I answered check-"),
      ),
    ).toHaveLength(2);
  });

  test("the reviewer's own command is refused: it answers checks and runs nothing else", () => {
    expect([seen.ownMade, seen.ownSaid]).toEqual([
      false,
      expect.stringContaining(
        "The Safety reviewer answers checks and runs nothing else",
      ),
    ]);
  });

  test("ending the Builder ends its reviewer", () => {
    expect(seen.ended).toMatchObject({ status: 200, body: { kind: "done" } });
    expect(seen.left).toEqual([seen.home]);
  });
});
