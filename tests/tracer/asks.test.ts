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

const turn = async (
  running: Running,
  tendy: string,
  words: string,
): Promise<string> => {
  const before = (await agentWords(running, tendy)).length;
  await running.rpc("tendies.say", {
    tendy,
    words,
    id: nextSay(),
    goes: "now",
    files: [],
    pointed: [],
  });
  return nextWords(running, tendy, before);
};

const WORDS_ON_THE_CARD = "ship it tonight, and file a ticket for the cellar";

const personRows = async (
  running: Running,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await running.rpc("tendies.transcript", { tendy, at: null }))
      .body as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter(
      (row: TranscriptRow) => row.kind === "person" || row.kind === "answer",
    );

const wordsUnder = (row: TranscriptRow): readonly string[] =>
  row.kind === "answer" ? row.picks.map((pick) => pick.how.words) : [];

const stateOf = (running: Running, tendy: string): Promise<WorkState> =>
  running.waits.until(
    `${tendy} waiting on the person`,
    async () =>
      (await running.rpc("tendies.state", { tendy })).body as WorkState,
    (state) => state.kind === "waitingOnYou",
  );

type Seen = {
  readonly builder: string;
  readonly asked: string;
  readonly listed: readonly Call[];
  readonly state: WorkState;
  readonly firstExit: number;
  readonly kept: readonly Call[];
  readonly answered: Sent;
  readonly heard: string;
  readonly left: readonly Call[];
  readonly conversations: readonly string[];
  readonly answers: readonly TranscriptRow[];
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  const rules = { tend: { tend: { allow: ["messages.ask *"] } } };
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const remote = await seededRemote(root);
  const first = await daemonOn(under, program);
  const started: Running[] = [first];
  try {
    const home = (
      (await first.rpc("tendies.list", {})).body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    await first.rpc("settings.write", {
      tendy: home.id,
      id: "repository",
      path: [],
      value: remote,
    });
    await first.rpc("settings.write", {
      tendy: home.id,
      id: "safety-rules.rules",
      path: [],
      value: [rules],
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
    const worktree = `${under}/worktrees/${builder}`;
    await appeared(first, `${worktree}/token`);
    await nextWords(first, builder, 0);
    const asked = await turn(
      first,
      builder,
      'ask through Tend "Ship the shelf tonight?"',
    );
    const listed = (await first.rpc("asks.list", {})).body as readonly Call[];
    const state = await stateOf(first, builder);
    const firstExit = await stopped(first);

    const second = await daemonOn(under, program);
    started.push(second);
    const kept = (await second.rpc("asks.list", {})).body as readonly Call[];
    const before = (await agentWords(second, builder)).length;
    const answered = await second.rpc("asks.answer", {
      ask: kept[0]?.id ?? "ask-none",
      version: 1,
      replies: [{ kind: "picked", labels: ["Yes"], words: "" }],
    });
    const heard = await nextWords(second, builder, before);
    const left = (await second.rpc("asks.list", {})).body as readonly Call[];
    const conversations = (await readFile(`${worktree}/conversations`, "utf8"))
      .trim()
      .split("\n");
    const question = "Anything to add before the shelf ships?";
    await turn(second, builder, `ask through Tend "${question}"`);
    const followUp = await second.waits.until(
      "the Builder's follow-up question",
      async () =>
        ((await second.rpc("asks.list", {})).body as readonly Call[]).find(
          (ask) =>
            ask.from === builder &&
            questionsOf(ask).some((one) => one.question === question),
        ),
      (ask) => ask !== undefined,
    );
    const picked = await second.rpc("asks.answer", {
      ask: followUp!.id,
      version: followUp!.version,
      replies: [{ kind: "picked", labels: ["Yes"], words: WORDS_ON_THE_CARD }],
    });
    if (picked.status !== 200)
      throw new Error(
        `The follow-up answer was refused: ${JSON.stringify(picked.body)}`,
      );
    const answers = await second.waits.until(
      "the person's words on the card in the Builder's transcript",
      () => personRows(second, builder),
      (rows) => rows.some((row) => wordsUnder(row).includes(WORDS_ON_THE_CARD)),
    );
    await stopped(second);
    return {
      builder,
      asked,
      listed,
      state,
      firstExit,
      kept,
      answered,
      heard,
      left,
      conversations,
      answers,
    };
  } finally {
    started.forEach((one) => one.daemon.kill("SIGKILL"));
  }
};

describe("the tracer: a Builder asks the person through Tend, and hears the answer after a restart", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-asks-`);
    seen = await ran(root);
  }, 60_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("its ask through Tend is raised with an id Tend minted, and listed with the Builder as asker", () => {
    const id = seen.listed[0]?.id ?? "";
    expect([
      seen.asked,
      seen.listed.map((ask): readonly unknown[] => [
        ask.from,
        questionsOf(ask).map((one) => one.question),
      ]),
    ]).toEqual([
      `I asked through Tend (${id}).`,
      [[seen.builder, ["Ship the shelf tonight?"]]],
    ]);
  });

  test("idle with the ask open, the Builder reads waitingOnYou on it", () => {
    expect(seen.state).toEqual({
      kind: "waitingOnYou",
      ask: seen.listed[0]!.id,
      since: seen.listed[0]!.raisedAt,
    });
  });

  test("the daemon is stopped and started again, and the ask is still listed", () => {
    expect([seen.firstExit, seen.kept]).toEqual([0, seen.listed]);
  });

  test("the person's answer reaches the relaunched Builder, whose next words name it, and the ask leaves the list", () => {
    expect([
      seen.answered.status,
      (seen.answered.body as { readonly by: string }).by,
      seen.heard,
      seen.left,
    ]).toEqual([200, "person", "I heard the answer: Yes.", []]);
    expect([seen.conversations.length, seen.conversations[1]]).toEqual([
      2,
      seen.conversations[0],
    ]);
  });

  test("words the person writes under an option of the Builder's question are kept in its conversation with the pick, in the answer's one row, and as no typed line", () => {
    expect([
      seen.answers.filter((row) => row.kind === "answer").map(wordsUnder),
      seen.answers.filter(
        (row) => row.kind === "person" && row.words === WORDS_ON_THE_CARD,
      ).length,
    ]).toEqual([[[""], [WORDS_ON_THE_CARD]], 0]);
  });
});
