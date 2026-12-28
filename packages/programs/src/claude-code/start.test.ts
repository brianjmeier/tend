import { expect, test } from "bun:test";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type PipedProgram,
} from "../../../world/src/fake";
import { fieldsOf } from "../fields";
import { resumeToken, type Launch, type LaunchPlan } from "../index";
import { lineBytes, lines } from "../lines";
import { WITHOUT } from "../project-settings";
import { NO_SIGNS } from "../spent";
import { CLAUDE_CODE, claudeCode } from "./index";
import { OPENS_WITHIN_MS, TAKES_WITHIN_MS } from "./opening";
import { readsClaudeProject } from "./project/index";
import { SILENT_AT_MOST_MS } from "./project/reading";

const EXECUTABLE = "/bin/claude";
const REPO = "/work/tendy";

/** What one start of Claude Code does: hears its gate and takes what it is handed, or only what forbids, or answers nothing more, says nothing, or ends saying this. */
type Does =
  | "takes"
  | "takes what forbids"
  | "hears"
  | "silent"
  | { readonly ends: string };

const worldWith = async (): Promise<FakeWorld> => {
  const w = fakeWorld(FAKE_START);
  w.env.set("HOME", "/Users/person");
  w.processes.script(EXECUTABLE, { kind: "runs" });
  const printed = (program: string, args: readonly string[], text: string) =>
    w.processes.scriptArgs(program, args, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new TextEncoder().encode(text),
        stderr: new Uint8Array(),
      },
    });
  printed(EXECUTABLE, ["--version"], "2.1.358 (Claude Code)\n");
  await w.files.createDirAll(`${REPO}/.claude`);
  await w.files.writeAtomic(
    `${REPO}/.claude/settings.json`,
    new TextEncoder().encode(
      JSON.stringify({
        language: "nl",
        permissions: { deny: ["Read(.env)"] },
      }),
    ),
  );
  return w;
};

const says = (program: PipedProgram, frame: object): Promise<void> =>
  program.says.write(lineBytes(JSON.stringify(frame)));

const does = async (
  w: FakeWorld,
  program: PipedProgram,
  what: Does,
  taken: string[],
): Promise<void> => {
  if (what === "silent") return;
  if (typeof what === "object") {
    await program.errors.write(new TextEncoder().encode(what.ends));
    w.processes.end(program.group, { kind: "code", code: 1 });
    return;
  }
  const { args } = w.processes.ran().at(-1)!;
  const own = JSON.parse(args[args.indexOf("--settings") + 1]!);
  await says(program, {
    type: "system",
    subtype: "hook_response",
    output: own.hooks.SessionStart[0].hooks[0].args.at(-1),
  });
  for await (const line of lines(program.sent)) {
    const { request_id: id, request } = JSON.parse(line);
    const settings = fieldsOf(request.settings);
    taken.push(...Object.keys(settings));
    if (
      what === "takes" ||
      (what === "takes what forbids" && !Object.hasOwn(settings, "language"))
    )
      await says(program, {
        type: "control_response",
        response: {
          subtype: "success",
          request_id: id,
          response: { effective: own },
        },
      });
  }
};

const programIn = (w: FakeWorld) =>
  claudeCode(w.world, {
    name: CLAUDE_CODE,
    executable: EXECUTABLE,
    homes: "/homes",
    spent: NO_SIGNS,
  });

const starting = (w: FakeWorld) => {
  const program = programIn(w);
  let run = 0;
  return async (
    does_: readonly Does[],
    given: {
      readonly resume: LaunchPlan["resume"];
      readonly passes: number;
      readonly stops: boolean;
    } = { resume: null, passes: 0, stops: false },
  ): Promise<{
    readonly launch: Launch;
    readonly starts: number;
    /** The settings each start was handed. */
    readonly taken: readonly (readonly string[])[];
    readonly missed: readonly string[];
    readonly live: number;
  }> => {
    run += 1;
    const missed: string[] = [];
    const taken: string[][] = [];
    const before = w.processes.ran().length;
    const lived = w.processes.live().length;
    const read = await readsClaudeProject(w.world, {
      cwd: REPO,
      account: null,
    });
    w.clock.advance(given.passes);
    const stop = new AbortController();
    let isDone = false;
    const env = { TEND_TENDY_TOKEN: "made-up" };
    const launching = program
      .launch(
        {
          cwd: REPO,
          folder: `/runs/run-${run}`,
          guidance: { items: [] },
          skills: [],
          route: {
            program: CLAUDE_CODE,
            model: null,
            effort: null,
            credential: { kind: "own" },
          },
          mcp: {
            command: "/tend/bin/bun",
            args: ["mcp", "--socket", "/under/tend.sock"],
            env,
          },
          hook: { command: "/tend/bin/bun", args: ["hook"], env },
          resume: given.resume,
          server: "tend_0123456789abcdef",
          withoutMcp: [],
          valuesAt: `/secrets/run-${run}.env`,
          programTools: "all",
          project: { read, use: WITHOUT, missed: (why) => missed.push(why) },
        },
        stop.signal,
      )
      .finally(() => {
        isDone = true;
      });
    for (const what of does_) {
      const piped = await w.processes.piped();
      const mine: string[] = [];
      taken.push(mine);
      void does(w, piped, what, mine);
      if (given.stops) stop.abort();
      if (what === "takes" || typeof what === "object") continue;
      const waits = { silent: 0, hears: 1, "takes what forbids": 2 }[what];
      while (!isDone && (w.clock.pending().length === 0 || mine.length < waits))
        await new Promise<void>((resolve) => setImmediate(resolve));
      w.clock.advance(what === "silent" ? OPENS_WITHIN_MS : TAKES_WITHIN_MS);
    }
    const launch = await launching;
    return {
      launch,
      starts: w.processes
        .ran()
        .slice(before)
        .filter((one) => one.args[0] === "-p").length,
      taken,
      missed,
      live: w.processes.live().length - lived,
    };
  };
};

const ALL = ["permissions", "language"];
const HELD = ["permissions"];

test("a project that keeps Claude Code from starting is left out at a second start, but for what it wants denied, and the conversation says so", async () => {
  const start = starting(await worldWith());
  const got = await start(["silent", "takes"]);
  expect([
    got.launch.kind,
    got.starts,
    got.taken,
    got.missed,
    got.live,
  ]).toEqual([
    "running",
    2,
    [[], HELD],
    [expect.stringContaining("did not start")],
    1,
  ]);
});

test("one that is silent without the project too is not started, says why, and leaves nothing running", async () => {
  const start = starting(await worldWith());
  const got = await start(["silent", "silent"]);
  expect([got.launch, got.starts, got.live]).toEqual([
    { kind: "missing", why: expect.stringContaining("Tend's gate") },
    2,
    0,
  ]);
});

test("each start is handed the project by its own right, whatever became of the one before", async () => {
  const start = starting(await worldWith());
  const stopped = await start(["silent"], {
    resume: null,
    passes: 0,
    stops: true,
  });
  expect([stopped.starts, stopped.live]).toEqual([1, 0]);
  await start(["silent", "silent"]);
  const next = await start(["takes"]);
  expect([next.starts, next.taken, next.missed]).toEqual([1, [ALL], []]);
});

test("one that has taken what forbids and then stops answering goes on without the rest of the project, and says so", async () => {
  const start = starting(await worldWith());
  const got = await start(["takes what forbids"]);
  expect([got.launch.kind, got.starts, got.taken, got.missed]).toEqual([
    "running",
    1,
    [ALL],
    [
      "Claude Code did not say in time whether it took these settings of it: language",
    ],
  ]);
});

test("one that never says whether it took what the project forbids is not started, says why, and leaves nothing running", async () => {
  const start = starting(await worldWith());
  const got = await start(["hears"]);
  expect([got.launch, got.starts, got.taken, got.live]).toEqual([
    {
      kind: "missing",
      why: "Claude Code was not started: it did not say in time whether it took what the project denies or wants asked",
    },
    1,
    [HELD],
    0,
  ]);
});

test("one that says the conversation it was to carry on is not there is not started again", async () => {
  const w = await worldWith();
  const start = starting(w);
  const said = "No conversation found with session ID: 6f0c1f0e";
  const got = await start([{ ends: `${said}\n` }], {
    resume: { kind: "continue", token: resumeToken("6f0c1f0e") },
    passes: 0,
    stops: false,
  });
  const { tellsLost } = programIn(w).can();
  expect([got.launch, got.starts, tellsLost]).toEqual([
    { kind: "lost", why: said },
    1,
    true,
  ]);
});

test("one that ends by itself, without the project too, has lost the conversation it was to carry on, and one that Tend gives up has not", async () => {
  const start = starting(await worldWith());
  const resume = {
    resume: { kind: "continue", token: resumeToken("6f0c1f0e") },
    passes: 0,
    stops: false,
  } as const;
  const ends = { ends: "a file of yours cannot be read\n" };
  const launches = [
    await start([ends, ends], resume),
    await start(["silent", "silent"], resume),
    await start(["hears"], resume),
    await start(["silent"], { ...resume, stops: true }),
  ];
  expect(launches.map((got) => [got.launch.kind, got.starts])).toEqual([
    ["lost", 2],
    ["missing", 2],
    ["missing", 1],
    ["missing", 1],
  ]);
  expect(launches[0]!.launch).toMatchObject({
    why: "a file of yours cannot be read",
  });
});

test("the time a start waits for others is not counted against its project", async () => {
  const start = starting(await worldWith());
  const got = await start(["takes"], {
    resume: null,
    passes: SILENT_AT_MOST_MS * 10,
    stops: false,
  });
  expect([got.taken, got.missed]).toEqual([[ALL], []]);
});
