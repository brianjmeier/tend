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
const TOLD = "The person picked the second layout";
const PRESSED = "pressed from the page";
const PAGE_REPLY = `I heard: Mail from the script of the page "pick" in canvas:\n\n${TOLD}`;

const STAND_IN_FILES = [
  "token",
  "token.writing",
  "pid",
  "args",
  "conversations",
  "prompts-seen",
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

let says = 0;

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
    waits: await waiting(socket, app, AbortSignal.timeout(110_000)),
  };
};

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
  says += 1;
  await running.rpc("tendies.say", {
    tendy,
    words,
    id: `say-${says}`,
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

const fenced = (check: string): readonly (readonly [string, string])[] =>
  [...check.matchAll(/([^\n]+:)\n(`{3,})\n([\s\S]*?)\n\2/g)].map(
    (part) => [part[1]!, part[3]!] as const,
  );

type Seen = {
  readonly drew: string;
  readonly undeclared: Answer;
  readonly told: Answer;
  readonly toldAgain: Answer;
  readonly pressed: Answer;
  readonly rows: readonly TranscriptRow[];
  readonly check: string;
  readonly gardener: string;
};

const ran = async (root: string): Promise<Seen> => {
  const under = `${root}/u`;
  const program = `${root}/program`;
  await writeFile(program, PROGRAM);
  await chmod(program, 0o755);
  const remote = await seededRemote(root);
  const running = await daemonOn(under, program);
  try {
    const listed = async (): Promise<readonly TendyLine[]> =>
      (await running.rpc("tendies.list", {})).body as readonly TendyLine[];
    const home = (await listed()).find((tendy) => tendy.parent === null)!;
    await running.rpc("settings.write", {
      tendy: home.id,
      id: "safety-rules.rules",
      path: [],
      value: [
        {
          bash: { allow: [] },
          tend: { tend: { allow: ["board.scripted *"] } },
        },
      ],
    });
    await running.rpc("settings.write", {
      tendy: home.id,
      id: "repository",
      path: [],
      value: remote,
    });
    const id = startedBy(
      (
        await running.rpc("tendies.start", {
          name: null,
          role: "gardener",
          parent: home.id,
          brief: "keep the page",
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
    if (id === null) throw new Error("the Gardener did not start");
    await running.waits.until(
      "the Gardener's answer to its brief",
      async () => agentWords(await rowsOf(running, id)),
      (said) => said.includes("I heard: keep the page"),
    );
    const gardener = (await listed()).find((tendy) => tendy.id === id)!;
    const board = { kind: "tendy", tendy: gardener.id };
    const mail = { to: gardener.name, body: PRESSED };
    const drew = await turn(
      running,
      gardener.id,
      `draw the scripted page pick in canvas, whose press "Mail it" mails ${gardener.name} "${PRESSED}"`,
    );
    const undeclared = (
      await running.rpc("boards.press", {
        board,
        region: "canvas",
        at: 1,
        label: "Mail it twice",
        tool: "messages.mail",
        input: mail,
      })
    ).body as Answer;
    const told = (
      await running.rpc("boards.tell", { board, region: "canvas", words: TOLD })
    ).body as Answer;
    if (told.kind !== "done")
      throw new Error(
        `the page's words were not sent: ${JSON.stringify(told)}`,
      );
    await running.waits.until(
      "the Gardener's answer to the page's words",
      async () => agentWords(await rowsOf(running, gardener.id)),
      (said) => said.includes(PAGE_REPLY),
    );
    const pressing = agentWords(await rowsOf(running, gardener.id)).length;
    const pressed = (
      await running.rpc("boards.press", {
        board,
        region: "canvas",
        at: 0,
        label: "Mail it",
        tool: "messages.mail",
        input: mail,
      })
    ).body as Answer;
    if (pressed.kind === "refused")
      throw new Error(
        `the declared press was refused: ${JSON.stringify(pressed)}`,
      );
    await running.waits.until(
      "the Gardener's answer to the pressed line",
      async () => agentWords(await rowsOf(running, gardener.id)),
      (said) => said.includes(`I heard: ${PRESSED}`) && said.length > pressing,
    );
    await turn(
      running,
      gardener.id,
      "run the shell command `touch after-the-page`",
    );
    const reviewer = await running.waits.until(
      "a reviewer under the Gardener",
      async () =>
        (await listed()).find((one) => one.role === "safety-reviewer") ?? null,
      (found) => found !== null,
    );
    const checked = await running.waits.until(
      "the check's mail",
      () => rowsOf(running, reviewer!.id),
      (rows) => rows.some((row) => row.kind === "mail"),
    );
    const check = checked
      .flatMap((row) => (row.kind === "mail" ? [row.words] : []))
      .join("\n");
    const toldAgain = (
      await running.rpc("boards.tell", {
        board: { kind: "tendy", tendy: reviewer!.id },
        region: "canvas",
        words: TOLD,
      })
    ).body as Answer;
    const seen: Seen = {
      drew,
      undeclared,
      told,
      toldAgain,
      pressed,
      rows: await rowsOf(running, gardener.id),
      check,
      gardener: gardener.name,
    };
    running.daemon.kill("SIGTERM");
    await running.daemon.exited;
    return seen;
  } finally {
    running.daemon.kill("SIGKILL");
  }
};

describe("the tracer: a page whose script runs reaches out only through the presses and the words it was drawn with, with the stand-in program", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-scripted-`);
    seen = await ran(root);
  }, 120_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the program draws a scripted page through Tend's own tool, with the press its script may ask for", () => {
    expect(seen.drew).toBe("I drew pick in canvas.");
  });

  test("a press the page was not drawn with is refused, and runs nothing", () => {
    expect(seen.undeclared).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "invalid" } },
    });
    expect(
      seen.rows.filter(
        (row) => row.kind === "person" && row.how.kind === "pressed",
      ),
    ).toHaveLength(1);
  });

  test("what the page sends its Tendy arrives as mail about that page, written by its script, never as a line of the person's", () => {
    expect(seen.told).toMatchObject({ kind: "done" });
    const page = seen.rows.filter(
      (row) => row.kind === "mail" && row.about.kind === "page",
    );
    expect(page).toEqual([
      expect.objectContaining({
        kind: "mail",
        from: { kind: "tend" },
        about: { kind: "page", page: "pick", region: "canvas" },
      }),
    ]);
    expect(
      seen.rows.some(
        (row) => row.kind === "person" && row.words.includes(TOLD),
      ),
    ).toBe(false);
    expect(agentWords(seen.rows)).toContain(PAGE_REPLY);
  });

  test("the press the page declared runs only from the person's press on Tend's own control, and reaches the Gardener as a pressed line, never typed", () => {
    expect(["done", "queued"]).toContain(seen.pressed.kind);
    expect(
      seen.rows
        .filter((row) => row.kind === "person" && row.how.kind === "pressed")
        .map((row) => (row.kind === "person" ? row.words : "")),
    ).toEqual([PRESSED]);
  });

  test("Safety's reviewer is shown the person's typed lines and the pressed one as pressed; what the page wrote is in no line of the person's, only in the Tendy's own words a line answered", () => {
    const parts = fenced(seen.check);
    const persons = parts.filter(([label]) =>
      label.startsWith("A line the person"),
    );
    expect(
      persons.map(([label, line]) => [
        label.startsWith("A line the person typed") ? "typed" : "pressed",
        line,
      ]),
    ).toEqual([
      ["typed", "run the shell command `touch after-the-page`"],
      ["pressed", PRESSED],
      [
        "typed",
        `draw the scripted page pick in canvas, whose press "Mail it" mails ${seen.gardener} "${PRESSED}"`,
      ],
      ["typed", "keep the page"],
    ]);
    expect(
      parts.filter(([, words]) => words.includes(TOLD)).map(([label]) => label),
    ).toEqual(["The words that line answered:"]);
    expect(
      parts[parts.findIndex(([, words]) => words === PRESSED) + 1],
    ).toEqual(["The words that line answered:", PAGE_REPLY]);
  });

  test("words for a board whose region holds no such page are refused, and nothing is sent", () => {
    expect(seen.toldAgain).toMatchObject({ kind: "refused" });
  });
});
