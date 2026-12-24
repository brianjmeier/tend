import { describe, expect, test } from "bun:test";

import {
  BuildId,
  RoleId,
  TendyId,
  type Answer,
} from "../../protocol/src/index";
import { fakeWorld, type FakeWorld } from "../../world/src/fake";
import {
  FROM_UNKNOWN,
  localMachine,
  type MachineId,
} from "../../world/src/index";
import { doneAll, queued, refused } from "./answers";
import { ListenerId } from "./ids";
import {
  ACT_ENDED,
  awayActWords,
  ENDED_UNJUDGED,
  fetchPastWords,
  gatedFetch,
  gatedRun,
  notStartedWords,
  OUTPUT_AT_MOST,
  ownFetch,
  ownCommand,
  ranPastWords,
  unreachedWords,
  type OwnActs,
  type OwnJudged,
} from "./own-acts";
import type { Gated, MadeBy, RosterEntry } from "./ports";
import {
  openTend,
  RUN_AS_IS,
  TOOL_DEADLINE_MS,
  type Host,
  type Opened,
  type Store,
} from "./tend";

const TENDY = TendyId.spelled("t-fern");
const FOLDER = "/under/work/t-fern";
const URL = "https://example.com/notes";
const MADE_BY: MadeBy = {
  kind: "listener",
  listener: ListenerId.spelled("watch"),
  toolkit: null,
};

const store: Store = {
  get: async () => null,
  put: async () => ({ kind: "written" }),
  remove: async () => ({ kind: "written" }),
  keys: async () => [],
  update: async () => ({ kind: "written" }),
  transact: async () => ({ kind: "written" }),
};

const host = new Proxy({} as Host, {
  get: (_target, verb) => () => {
    throw new Error(`${String(verb)} reached the host`);
  },
});

const entryOn = (machine: MachineId): RosterEntry => ({
  id: TENDY,
  name: "Fern",
  role: RoleId.spelled("builder"),
  parent: null,
  machine,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

type Bench = {
  readonly fake: FakeWorld;
  readonly opened: Opened;
  readonly acts: OwnActs;
  readonly heard: (readonly [Gated, MadeBy])[];
  rule(judged: OwnJudged): void;
};

const bench = (machine: MachineId): Bench => {
  const fake = fakeWorld(0);
  const heard: (readonly [Gated, MadeBy])[] = [];
  let ruling: OwnJudged = { kind: "allowed" };
  const tendy = {
    kind: "tendy",
    who: { kind: "tendy", tendy: TENDY },
    role: RoleId.spelled("builder"),
    garden: TENDY,
  } as const;
  const opened = openTend({
    host,
    caller: tendy,
    madeBy: MADE_BY,
    machine: localMachine(),
    build: BuildId.spelled("test.1"),
    builtFrom: FROM_UNKNOWN,
    world: fake.world,
    folders: "/under/toolkits",
    store,
    toolkit: null,
  });
  const acts: OwnActs = {
    stopped: new AbortController().signal,
    entry: (tendy) => (tendy === TENDY ? entryOn(machine) : null),
    folder: async () => FOLDER,
    judged: async (_entry, gated, madeBy) => {
      heard.push([gated, madeBy]);
      return ruling;
    },
  };
  return {
    fake,
    opened,
    acts,
    heard,
    rule: (judged) => {
      ruling = judged;
    },
  };
};

const armed = async (fake: FakeWorld): Promise<void> => {
  for (let turn = 0; turn < 100 && fake.clock.pending().length === 0; turn += 1)
    await Promise.resolve();
};

const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

const ends = (code: number, stdout: string, stderr: string) =>
  ({
    kind: "ends",
    output: {
      exit: { kind: "code", code },
      stdout: bytes(stdout),
      stderr: bytes(stderr),
    },
  }) as const;

describe("a Tendy's own command", () => {
  test("an allowed command runs through /bin/sh in its Tendy's folder and answers its exit and output, a failing exit still done", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", "git log"],
      ends(0, "abc\n", ""),
    );
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", "git nope"],
      ends(2, "", "no such command\n"),
    );
    const answers = [
      await ownCommand(acts, opened.tend, TENDY, "git log", RUN_AS_IS),
      await ownCommand(acts, opened.tend, TENDY, "git nope", RUN_AS_IS),
    ];
    const ran = fake.processes
      .ran()
      .map((one) => [one.program, one.args, one.cwd]);
    expect([answers, ran]).toEqual([
      [
        doneAll({
          exit: { kind: "code", code: 0 },
          stdout: "abc\n",
          stderr: "",
          cut: null,
        }),
        doneAll({
          exit: { kind: "code", code: 2 },
          stdout: "",
          stderr: "no such command\n",
          cut: null,
        }),
      ],
      [
        ["/bin/sh", ["-c", "git log"], FOLDER],
        ["/bin/sh", ["-c", "git nope"], FOLDER],
      ],
    ]);
  });

  test("runs with the environment a turn's shell sees", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.env.set("GH_TOKEN", "t-1");
    fake.processes.scriptArgs("/bin/sh", ["-c", "gh pr list"], ends(0, "", ""));
    await ownCommand(acts, opened.tend, TENDY, "gh pr list", RUN_AS_IS);
    expect(fake.processes.ran()[0]?.env).toEqual([["GH_TOKEN", "t-1"]]);
  });

  test("output past OUTPUT_AT_MOST keeps its first and last halves, so the end a command says last is never lost, and cut says how much each stream was and how much is kept", async () => {
    const { fake, opened, acts } = bench(localMachine());
    const half = OUTPUT_AT_MOST / 2;
    const long = `${"a".repeat(half)}${"x".repeat(10)}${"z".repeat(half)}`;
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", "yes"],
      ends(0, long, `${"b".repeat(half + 1)}${"c".repeat(half)}`),
    );
    const answer = await ownCommand(acts, opened.tend, TENDY, "yes", RUN_AS_IS);
    expect(answer).toEqual(
      doneAll({
        exit: { kind: "code", code: 0 },
        stdout: `${"a".repeat(half)}\n…\n${"z".repeat(half)}`,
        stderr: `${"b".repeat(half)}\n…\n${"c".repeat(half)}`,
        cut: `stdout was ${OUTPUT_AT_MOST + 10} bytes and its first ${half} and last ${half} are kept; stderr was ${OUTPUT_AT_MOST + 1} bytes and its first ${half} and last ${half} are kept`,
      }),
    );
  });

  test("a character either bound splits is left out whole, not kept as a broken one", async () => {
    const { fake, opened, acts } = bench(localMachine());
    const half = OUTPUT_AT_MOST / 2;
    fake.processes.scriptArgs(
      "/bin/sh",
      ["-c", "cat notes"],
      ends(
        0,
        `${"a".repeat(half - 1)}é${"b".repeat(half - 2)}é${"c".repeat(half - 1)}`,
        "",
      ),
    );
    const answer = await ownCommand(
      acts,
      opened.tend,
      TENDY,
      "cat notes",
      RUN_AS_IS,
    );
    expect(answer).toEqual(
      doneAll({
        exit: { kind: "code", code: 0 },
        stdout: `${"a".repeat(half - 1)}\n…\n${"c".repeat(half - 1)}`,
        stderr: "",
        cut: `stdout was ${3 * half} bytes and its first ${half} and last ${half} are kept`,
      }),
    );
  });

  test("names it is asked to unset are left out of the environment, and the rest are handed on", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.env.set("GH_TOKEN", "t-1");
    fake.env.set("DATABASE_URL", "postgres://shared");
    fake.processes.scriptArgs("/bin/sh", ["-c", "bun test"], ends(0, "", ""));
    await ownCommand(acts, opened.tend, TENDY, "bun test", {
      unset: ["DATABASE_URL"],
    });
    expect(fake.processes.ran()[0]?.env).toEqual([["GH_TOKEN", "t-1"]]);
  });

  test("a command still running at its deadline is stopped and refused in words", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.processes.scriptArgs("/bin/sh", ["-c", "sleep 600"], { kind: "runs" });
    const answer = ownCommand(acts, opened.tend, TENDY, "sleep 600", RUN_AS_IS);
    await armed(fake);
    fake.clock.advance(TOOL_DEADLINE_MS);
    expect([await answer, fake.clock.pending()]).toEqual([
      refused("unreachable", ranPastWords("sleep 600")),
      [],
    ]);
  });

  test("a command whose call ends is stopped and answered gone", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.processes.scriptArgs("/bin/sh", ["-c", "sleep 600"], { kind: "runs" });
    const answer = ownCommand(acts, opened.tend, TENDY, "sleep 600", RUN_AS_IS);
    await armed(fake);
    opened.end();
    expect([await answer, fake.clock.pending()]).toEqual([
      refused("gone", ACT_ENDED),
      [],
    ]);
  });

  test("a program that does not start is refused in words", async () => {
    const { opened, acts } = bench(localMachine());
    expect(
      await ownCommand(acts, opened.tend, TENDY, "git log", RUN_AS_IS),
    ).toEqual(
      refused(
        "unreachable",
        notStartedWords("git log", "no program at /bin/sh"),
      ),
    );
  });
});

describe("a Tendy's own fetch", () => {
  test("is a GET answering status, type and body, cut past the bound", async () => {
    const { fake, opened, acts } = bench(localMachine());
    fake.http.respond("GET", URL, {
      kind: "response",
      status: 200,
      headers: [["Content-Type", "text/plain"]],
      body: bytes("hello"),
    });
    fake.http.respond("GET", URL, {
      kind: "response",
      status: 404,
      headers: [],
      body: bytes("c".repeat(OUTPUT_AT_MOST + 3)),
    });
    const answers = [
      await ownFetch(acts, opened.tend, TENDY, URL),
      await ownFetch(acts, opened.tend, TENDY, URL),
    ];
    expect([
      answers,
      fake.http.sent().map((one) => [one.method, one.url]),
    ]).toEqual([
      [
        doneAll({
          status: 200,
          type: "text/plain",
          body: "hello",
          cut: null,
          movesTo: null,
        }),
        doneAll({
          status: 404,
          type: null,
          body: "c".repeat(OUTPUT_AT_MOST),
          movesTo: null,
          cut: `the body was ${OUTPUT_AT_MOST + 3} bytes and its first ${OUTPUT_AT_MOST} are kept`,
        }),
      ],
      [
        ["GET", URL],
        ["GET", URL],
      ],
    ]);
  });

  test("a redirect is answered with where it moves to and never followed, so the next address is judged on its own fetch", async () => {
    const { fake, opened, acts } = bench(localMachine());
    const ELSEWHERE = "http://169.254.169.254/latest/meta-data";
    fake.http.respond("GET", URL, {
      kind: "response",
      status: 302,
      headers: [["Location", ELSEWHERE]],
      body: bytes(""),
    });
    const answer = await ownFetch(acts, opened.tend, TENDY, URL);
    expect([
      answer,
      fake.http.sent().map((one) => [one.url, one.redirects]),
    ]).toEqual([
      doneAll({
        status: 302,
        type: null,
        body: "",
        cut: null,
        movesTo: ELSEWHERE,
      }),
      [[URL, "answer"]],
    ]);
  });

  test("an unreachable address and one that never answers by the deadline are refused in words", async () => {
    const { fake, opened, acts } = bench(localMachine());
    const unreached = await ownFetch(acts, opened.tend, TENDY, URL);
    fake.http.respondNever("GET", URL);
    const late = ownFetch(acts, opened.tend, TENDY, URL);
    await armed(fake);
    fake.clock.advance(TOOL_DEADLINE_MS);
    expect([unreached, await late]).toEqual([
      refused("unreachable", unreachedWords(URL, `nothing answers GET ${URL}`)),
      refused("unreachable", fetchPastWords(URL)),
    ]);
  });
});

describe("the judgment before a command or a fetch", () => {
  test("decides before anything runs, judged with the Tend's own madeBy", async () => {
    const { fake, opened, acts, heard, rule } = bench(localMachine());
    const answers: Answer[] = [];
    rule({ kind: "refused", reason: "notes refused it: not on a Friday" });
    answers.push(
      await ownCommand(acts, opened.tend, TENDY, "git push", RUN_AS_IS),
    );
    rule({ kind: "pending", check: "check-7" as never });
    answers.push(await ownFetch(acts, opened.tend, TENDY, URL));
    rule({ kind: "cancelled" });
    answers.push(
      await ownCommand(acts, opened.tend, TENDY, "git push", RUN_AS_IS),
    );
    expect([answers, heard, fake.processes.ran(), fake.http.sent()]).toEqual([
      [
        refused("denied", "notes refused it: not on a Friday"),
        queued("the gate to decide check-7", "gate"),
        refused("gone", ENDED_UNJUDGED),
      ],
      [
        [gatedRun("git push", FOLDER), MADE_BY],
        [gatedFetch(URL, FOLDER), MADE_BY],
        [gatedRun("git push", FOLDER), MADE_BY],
      ],
      [],
      [],
    ]);
  });

  test("a Tendy on another machine is refused in words, unjudged", async () => {
    const away = "devbox" as MachineId;
    const { opened, acts, heard } = bench(away);
    expect([
      await ownCommand(acts, opened.tend, TENDY, "git log", RUN_AS_IS),
      heard,
    ]).toEqual([
      refused("invalid", awayActWords(entryOn(away), localMachine())),
      [],
    ]);
  });
});
