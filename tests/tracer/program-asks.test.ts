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
  questionsOf,
  startedBy,
  type Answer,
  type Call,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
  type WorkState,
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

const nextSay = (): string => `program-ask-say-${(says += 1)}`;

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

const appeared = (running: Running, path: string): Promise<boolean> =>
  running.waits.until(
    path,
    () => exists(path),
    (there) => there,
  );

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

const agentWords = async (
  running: Running,
  tendy: string,
): Promise<readonly string[]> =>
  (
    (await running.rpc("tendies.transcript", { tendy, at: null }))
      .body as TranscriptPage
  ).rows
    .map((one) => one.row)
    .flatMap((row: TranscriptRow) => (row.kind === "agent" ? [row.words] : []));

const nextWords = async (
  running: Running,
  tendy: string,
  before: number,
): Promise<string> => {
  const said = await running.waits.until(
    `${tendy}'s next words`,
    () => agentWords(running, tendy),
    (seen) => seen.length > before,
  );
  return said.at(-1) ?? "";
};

const programAsks = async (running: Running): Promise<readonly Call[]> =>
  ((await running.rpc("asks.list", {})).body as readonly Call[]).filter(
    (ask) => ask.askedBy === "program",
  );

const askedOf = async (running: Running): Promise<Call | null> => {
  const open = await running.waits.until(
    "the program's ask",
    () => programAsks(running),
    (seen) => seen.length > 0,
  );
  return open[0] ?? null;
};

const stateOf = async (running: Running, tendy: string): Promise<WorkState> =>
  (await running.rpc("tendies.state", { tendy })).body as WorkState;

type Asked = {
  readonly ask: Call | null;
  readonly state: WorkState;
  readonly before: number;
};

const asking = async (
  running: Running,
  tendy: string,
  words: string,
): Promise<Asked> => {
  const before = (await agentWords(running, tendy)).length;
  await running.rpc("tendies.say", {
    tendy,
    words,
    id: nextSay(),
    goes: "now",
    files: [],
    pointed: [],
  });
  const ask = await askedOf(running);
  return { ask, state: await stateOf(running, tendy), before };
};

type Seen = {
  readonly builder: string;
  readonly first: Asked;
  readonly answered: Sent;
  readonly heard: string;
  readonly after: WorkState;
  readonly second: Asked;
  readonly dismissed: Sent;
  readonly declined: string;
  readonly third: Asked;
  readonly firstExit: number;
  readonly kept: readonly Call[];
  readonly late: Sent;
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const remote = await seededRemote(root);
  const one = await daemonOn(under, program);
  const started: Running[] = [one];
  try {
    const home = (
      (await one.rpc("tendies.list", {})).body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    await one.rpc("settings.write", {
      tendy: home.id,
      id: "repository",
      path: [],
      value: remote,
    });
    const builder = startedBy(
      (
        await one.rpc("tendies.start", {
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
    await appeared(one, `${under}/worktrees/${builder}/token`);
    await nextWords(one, builder, 0);

    const first = await asking(one, builder, "ask the person whether to go on");
    const answered = await one.rpc("asks.answer", {
      ask: first.ask?.id ?? "ask-none",
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    const heard = await nextWords(one, builder, first.before);
    const after = await stateOf(one, builder);

    const second = await asking(one, builder, "ask the person again");
    const dismissed = await one.rpc("asks.dismiss", {
      ask: second.ask?.id ?? "ask-none",
    });
    const declined = await nextWords(one, builder, second.before);

    const third = await asking(one, builder, "ask the person one last time");
    const firstExit = await stopped(one);

    const two = await daemonOn(under, program);
    started.push(two);
    const kept = await programAsks(two);
    const late = await two.rpc("asks.answer", {
      ask: third.ask?.id ?? "ask-none",
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    await stopped(two);
    return {
      builder,
      first,
      answered,
      heard,
      after,
      second,
      dismissed,
      declined,
      third,
      firstExit,
      kept,
      late,
    };
  } finally {
    started.forEach((running) => running.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: Claude Code asks the person mid-turn, and the answer goes back to it", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-program-asks-`);
    seen = await ran(root);
  }, 90_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("its AskUserQuestion is listed as the Builder's ask, asked by its program, and the Builder reads waiting on you while the turn runs", () => {
    const ask = seen.first.ask;
    expect([
      ask?.from,
      ask?.askedBy,
      questionsOf(ask!).map((one) => [
        one.question,
        one.options.map((option) => option.label),
        one.several,
        one.ownWords,
      ]),
    ] as readonly unknown[]).toEqual([
      seen.builder,
      "program",
      [["Asked: Go on?", ["Yes", "No"], false, "each option"]],
    ]);
    expect(seen.first.state).toEqual({
      kind: "waitingOnYou",
      ask: ask!.id,
      since: ask!.raisedAt,
    });
  });

  test("asks.answer reaches the stand-in as the control_response Claude Code takes, the turn finishes, and the Builder works again", () => {
    expect([
      seen.answered.status,
      (seen.answered.body as { readonly by: string }).by,
      seen.heard,
    ]).toEqual([200, "person", "The person answered: Go on? → Yes."]);
    expect(seen.after.kind).not.toBe("waitingOnYou");
  });

  test("a second question is dismissed, and the program hears it declined", () => {
    expect(seen.second.ask?.id).not.toBe(seen.first.ask?.id);
    expect(seen.dismissed.status).toBe(200);
    expect(seen.declined).toStartWith("The person said no:");
  });

  test("a third question open when the daemon stops is settled when it starts again, and an answer to it is refused in words", () => {
    expect([seen.third.state.kind, seen.firstExit, seen.kept]).toEqual([
      "waitingOnYou",
      0,
      [],
    ]);
    expect([
      seen.late.status,
      (seen.late.body as { readonly error: { readonly why: string } }).error
        .why,
    ]).toEqual([
      410,
      `${seen.third.ask?.id} is closed: Tend started again, and no turn was left waiting on it.`,
    ]);
  });
});
