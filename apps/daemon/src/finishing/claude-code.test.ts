import { afterEach, describe, expect, test } from "bun:test";
import { sayingItsGateHolds } from "../../../../packages/programs/test-support/gate-word";
import {
  GARDENER,
  ProgramName,
  RoleId,
  TendyId,
  type Hand,
} from "../../../../packages/protocol/src/index";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import type { LaunchPlan } from "../../../../packages/programs/src/index";
import { lines } from "../../../../packages/programs/src/lines";
import { noJudge } from "../../../../packages/programs/src/fake";
import { NO_SIGNS } from "../../../../packages/programs/src/spent";
import { done } from "../../../../packages/tend/src/answers";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { localMachine } from "../../../../packages/world/src/index";
import { attached } from "../attached/index";
import {
  firstRound,
  reminderRound,
  type Finishing,
} from "../tendies/finishing";
import { BACKGROUND_WORK } from "../tendies/index";
import { restsOn } from "../tendies/rests";
import {
  BACKGROUND_RECHECK_MS,
  conversations,
  routeNamesOf,
  type Delivery,
} from "../turns/index";
import {
  finishing,
  idleReminder,
  idleTwiceWords,
  type Finished,
} from "./index";

const LEAD = TendyId.spelled("t-lead");
const FIXER = TendyId.spelled("t-fixer");
const CLAUDE_CODE = ProgramName.spelled("claude-code");
const EXECUTABLE = "/bin/claude";
const HELPER = "/tend/helper";
const TEND_HAND: Hand = { kind: "tend" };
const BY_LEAD: Hand = { kind: "tendy", tendy: LEAD };

const MINUTE = 60_000;

const REMINDER = idleReminder([], "fern");

const PLAN: LaunchPlan = {
  cwd: "/work/hours",
  folder: "/tend/runs/1",
  guidance: { items: [] },
  skills: [],
  route: {
    program: CLAUDE_CODE,
    credential: { kind: "own" },
    model: null,
    effort: null,
  },
  mcp: { command: HELPER, args: ["mcp"], env: {} },
  hook: { command: HELPER, args: ["hook"], env: {} },
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
};

const entry = (
  id: TendyId,
  name: string,
  parent: TendyId | null,
): RosterEntry => ({
  id,
  name,
  role: parent === null ? GARDENER : RoleId.spelled("fixer"),
  parent,
  machine: "local" as RosterEntry["machine"],
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 1,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
});

const letter = (
  by: Hand,
  words: string,
  reminder: number | null,
): Delivery => ({
  by,
  words,
  kind: "mail",
  id: null,
  reminder,
  goes: reminder === null ? "now" : "after",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 40; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

const system = (subtype: string, fields: object): object => ({
  type: "system",
  subtype,
  session_id: "conversation-1",
  ...fields,
});

const session = (state: "running" | "idle"): object =>
  system("session_state_changed", { state });

const listed = (...ids: readonly string[]): object =>
  system("background_tasks_changed", {
    tasks: ids.map((id) => ({ task_id: id, task_type: "local_bash" })),
  });

const startsCommand = (id: string): readonly object[] => [
  listed(id),
  system("task_started", { task_id: id, is_backgrounded: true }),
  {
    type: "user",
    tool_use_result: { backgroundTaskId: id },
    message: { role: "user", content: [] },
  },
];

const commandEnds = (id: string): readonly object[] => [
  system("task_updated", { task_id: id, patch: { status: "completed" } }),
  system("task_notification", { task_id: id, status: "completed" }),
  listed(),
];

const commandStopped = (id: string): readonly object[] => [
  system("task_updated", { task_id: id, patch: { status: "killed" } }),
  system("task_notification", { task_id: id, status: "stopped" }),
  listed(),
];

const answers = (id: string): readonly object[] => [
  {
    type: "stream_event",
    event: {
      type: "message_start",
      message: { id, usage: { input_tokens: 1, output_tokens: 0 } },
    },
  },
  {
    type: "assistant",
    message: { id, role: "assistant", content: [{ type: "text", text: id }] },
  },
];

const goesOn = [system("init", {}), system("status", { status: "requesting" })];

const RESULT = {
  type: "result",
  subtype: "success",
  usage: { input_tokens: 1, output_tokens: 1 },
};

const lives: AbortController[] = [];

afterEach(() => {
  for (const life of lives.splice(0)) life.abort();
});

const fixerOnClaudeCode = async () => {
  const w = fakeWorld(FAKE_START);
  const life = new AbortController();
  lives.push(life);
  w.processes.script(EXECUTABLE, { kind: "runs" });
  w.processes.scriptArgs(EXECUTABLE, ["--version"], {
    kind: "ends",
    output: {
      exit: { kind: "code", code: 0 },
      stdout: new TextEncoder().encode("2.1.358 (Claude Code)\n"),
      stderr: new Uint8Array(),
    },
  });
  const program = ADAPTERS["claude-code"].make(
    { world: w.world, homes: "/homes", spent: NO_SIGNS, judge: noJudge },
    {
      kind: "claude-code",
      name: CLAUDE_CODE,
      machine: localMachine(),
      executable: EXECUTABLE,
      on: true,
    },
  );
  const { launch, program: piped } = await sayingItsGateHolds(
    w,
    program.launch(PLAN, life.signal),
  );
  if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
  if (piped === null) throw new Error("nothing was started");
  const own = piped.group.pgid;
  const listing = (code: number, rows: readonly string[]): void => {
    w.processes.script("ps", {
      kind: "ends",
      output: {
        exit: { kind: "code", code },
        stdout: new TextEncoder().encode(rows.join("\n")),
        stderr: new Uint8Array(),
      },
    });
  };
  const processes = (...rows: readonly string[]): void =>
    listing(0, [
      `${own} 1 ${own} ${EXECUTABLE} -p`,
      `${own + 1} ${own} ${own} pages-server`,
      `${own + 2} ${own + 1} ${own + 2} detached-by-the-server`,
      `${own + 3} ${own} ${own + 3} /usr/bin/git fsmonitor--daemon run --detach`,
      ...rows,
    ]);
  processes();
  const prompted: string[] = [];
  let sent = "";
  void (async () => {
    for await (const line of lines(piped.sent)) {
      const frame = JSON.parse(line);
      if (frame.type !== "user") continue;
      prompted.push(JSON.stringify(frame.message));
      sent = frame.uuid;
    }
  })();

  const parts = new Map<TendyId, Finishing>([
    [FIXER, firstRound(LEAD, 1, { kind: "start", by: BY_LEAD })],
  ]);
  const reported: string[] = [];
  const report = (what: string, error: unknown): void => {
    reported.push(`${what}: ${String(error)}`);
  };
  const toLead: string[] = [];
  let finished: Finished | null = null;
  const talks = conversations(
    w.world,
    "/under",
    attached(w.world, "/under"),
    async () => null,
    {
      reminded: (tendy, round) => finished?.reminded(tendy, round) ?? false,
      forking: () => false,
      signedOut: () => false,
      paced: () => false,
      waitsFor: (tendy, why) => `${tendy} ${why}`,
    },
    (tool) => tool,
    life.signal,
    () => {},
    async () => "no move in this test",
    async () => {},
    report,
    () =>
      routeNamesOf(
        (name) => name,
        () => null,
      ),
    (_name, work) => work(),
  );
  const talk = talks.open(
    FIXER,
    launch.running,
    program.can(),
    program.limits(),
    PLAN.route,
  );
  finished = finishing({
    turns: talks.events,
    roster: () => ({
      entries: [entry(LEAD, "fern", null), entry(FIXER, "moss", LEAD)],
    }),
    rests: restsOn({
      entry: (tendy) =>
        tendy === LEAD
          ? entry(LEAD, "fern", null)
          : tendy === FIXER
            ? entry(FIXER, "moss", LEAD)
            : null,
      own: (tendy) => {
        if (tendy !== FIXER) return null;
        const now = talk.state();
        if (now.kind !== "idle") return now;
        return talk.background() === "running"
          ? { kind: "waits", forStep: BACKGROUND_WORK }
          : null;
      },
      background: (tendy) => tendy === FIXER && talk.background() === "running",
      approving: () => null,
      started: (tendy) =>
        [...parts.entries()]
          .filter(([, part]) => part.starter === tendy)
          .map(([id]) => id),
      holder: () => "held",
      when: (until) => until,
      now: () => w.world.clock.now(),
    }),
    kept: (tendy) => parts.get(tendy) ?? "none",
    keep: async (tendy, kept) => {
      parts.set(tendy, kept);
    },
    send: async (to, words, key) => {
      if (to === FIXER)
        await talk.deliver(letter(TEND_HAND, words, reminderRound(to, key)));
      else toLead.push(words);
      return done("mailed", to);
    },
    show: async (tendy) => done("shown", tendy),
    owes: () => [],
    own: (what, work) => {
      void work(life.signal).catch((error: unknown) => report(what, error));
    },
    clock: w.world.clock,
    report,
  });
  void finished.follow(life.signal);

  const says = async (...frames: readonly object[]): Promise<void> => {
    for (const frame of frames)
      await piped.says.write(
        new TextEncoder().encode(`${JSON.stringify(frame)}\n`),
      );
    await settle();
  };
  /** Claude Code begins the turn of what it was sent last. */
  const starts = (): Promise<void> =>
    says(
      session("running"),
      { type: "command_lifecycle", state: "started", command_uuid: sent },
      ...goesOn,
      { type: "user", isReplay: true, uuid: sent, message: { content: [] } },
    );
  await talk.deliver(letter(BY_LEAD, "tend the pull request", null));
  await settle();
  await starts();
  return {
    says,
    starts,
    reported,
    toLead,
    state: () => ({ turn: talk.state().kind, background: talk.background() }),
    commandRuns: () =>
      processes(
        `${own + 20} ${own} ${own + 20} /bin/zsh -c eval 'git fsmonitor--daemon status; sleep 9000'`,
        `${own + 21} ${own + 20} ${own + 20} sleep 9000`,
      ),
    lookFails: () => listing(1, []),
    commandGone: () => processes(),
    passes: async (ms: number): Promise<void> => {
      w.clock.advance(ms);
      await settle();
    },
    reminders: () => prompted.filter((said) => said.includes(REMINDER)).length,
  };
};

describe("a Tendy on Claude Code that rests on its own background commands", () => {
  test("is not reminded when one ends and the turn Claude Code starts to read it leaves another running; it is once that one ends too and nothing is left", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("a"));
    await b.says(RESULT, session("idle"));
    const whileFirstRuns = b.reminders();

    await b.says(...commandEnds("a"));
    await b.says(session("running"), ...goesOn);
    const beforeItsFirstWords = b.reminders();
    await b.says(...answers("second"), ...startsCommand("b"));
    await b.says(RESULT, session("idle"));
    const whileSecondRuns = b.reminders();

    await b.says(...commandEnds("b"));
    await b.says(session("running"), ...goesOn, ...answers("third"));
    await b.says(RESULT, session("idle"));
    expect({
      whileFirstRuns,
      beforeItsFirstWords,
      whileSecondRuns,
      withNothingLeft: b.reminders(),
      reported: b.reported,
    }).toEqual({
      whileFirstRuns: 0,
      beforeItsFirstWords: 0,
      whileSecondRuns: 0,
      withNothingLeft: 1,
      reported: [],
    });
  });

  test("is not reminded when one ends unread inside a turn, since Claude Code goes on in a turn of its own to read it", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("a"));
    await b.says(...commandEnds("a"), ...answers("a long story"));
    await b.says(RESULT, ...goesOn);
    const beforeItReadsTheEnd = b.reminders();
    await b.says(...answers("second"), ...startsCommand("b"));
    await b.says(RESULT, session("idle"));
    expect([beforeItReadsTheEnd, b.reminders()]).toEqual([0, 0]);
  });

  test("is not reminded when one is stopped between turns, as a watch that times out is, since Claude Code reads that too", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("watch"));
    await b.says(RESULT, session("idle"));
    await b.says(...commandStopped("watch"));
    await b.says(session("running"), ...goesOn);
    await b.passes(MINUTE);
    const beforeItsFirstWords = b.reminders();
    await b.says(...answers("second"), ...startsCommand("b"));
    await b.says(RESULT, session("idle"));
    expect([beforeItsFirstWords, b.reminders()]).toEqual([0, 0]);
  });

  test("is reminded a minute after one ends between turns when Claude Code starts no turn to read it", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("a"));
    await b.says(RESULT, session("idle"), ...commandStopped("a"));
    await b.passes(MINUTE - 1);
    const within = b.reminders();
    await b.passes(1);
    expect([within, b.reminders()]).toEqual([0, 1]);
  });

  test("is reminded at once when its turn ends, Claude Code lists no commands and none ran, though its session never says it is idle", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(listed(), ...answers("first"), listed(), RESULT);
    expect(b.reminders()).toBe(1);
  });

  test("is reminded at its turn's end when nothing runs", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"));
    await b.says(RESULT, session("idle"));
    expect(b.reminders()).toBe(1);
  });
});

describe("background work Claude Code never says is over", () => {
  const leftRunning = async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("a"));
    await b.says(RESULT, session("idle"));
    return b;
  };

  test("stops excusing its Tendy once it has aged and no process of it is left: reminded, then stalled", async () => {
    const b = await leftRunning();
    await b.passes(BACKGROUND_RECHECK_MS - 1);
    const young = [b.reminders(), b.state().background];
    await b.passes(1);
    const aged = [b.reminders(), b.state().background];
    await b.starts();
    await b.says(...answers("second"));
    await b.says(RESULT, session("idle"));
    expect({ young, aged, toLead: b.toLead, reported: b.reported }).toEqual({
      young: [0, "running"],
      aged: [1, "none"],
      toLead: [idleTwiceWords("moss")],
      reported: [],
    });
  });

  test("keeps its Tendy working at every recheck that finds its process, until one does not", async () => {
    const b = await leftRunning();
    b.commandRuns();
    await b.passes(BACKGROUND_RECHECK_MS);
    await b.passes(BACKGROUND_RECHECK_MS);
    const found = [b.reminders(), b.state().background];
    b.commandGone();
    await b.passes(BACKGROUND_RECHECK_MS - 1);
    const between = b.reminders();
    await b.passes(1);
    expect([found, between, b.reminders()]).toEqual([[0, "running"], 0, 1]);
  });

  test("keeps its Tendy working when the look for its process fails, and looks again the next time", async () => {
    const b = await leftRunning();
    b.lookFails();
    await b.passes(BACKGROUND_RECHECK_MS);
    const failed = [b.reminders(), b.state().background];
    b.commandGone();
    await b.passes(BACKGROUND_RECHECK_MS);
    expect([failed, b.reminders()]).toEqual([[0, "running"], 1]);
  });

  test("ends a turn whose session never says it is idle, and its Tendy is judged", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), ...startsCommand("a"));
    await b.says(...commandEnds("a"), RESULT);
    const waiting = [b.state().turn, b.reminders()];
    await b.passes(BACKGROUND_RECHECK_MS);
    expect([waiting, b.reminders()]).toEqual([["working", 0], 1]);
  });

  test("excuses its Tendy while a background agent, which has no process, was heard since the last look", async () => {
    const b = await fixerOnClaudeCode();
    await b.says(...answers("first"), listed("agent"));
    await b.says(RESULT);
    await b.passes(BACKGROUND_RECHECK_MS - 1);
    await b.says(system("task_progress", { task_id: "agent" }));
    await b.passes(1);
    const heard = b.reminders();
    await b.passes(BACKGROUND_RECHECK_MS);
    expect([heard, b.reminders()]).toEqual([0, 1]);
  });
});
