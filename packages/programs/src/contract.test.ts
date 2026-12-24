import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName } from "../../protocol/src/index";
import { FAKE_START, fakeWorld, type FakeWorld } from "../../world/src/fake";
import {
  checkProgram,
  checkTranslation,
  CONTRACT_BRIEF,
  programClauses,
  type ProgramSubject,
} from "./contract";
import { fakeProgram, type FakeProgram, type Step } from "./fake";
import {
  CredentialName,
  Effort,
  NONE,
  WindowName,
  itemRef,
  resumeToken,
  sameRoute,
  type Capabilities,
  type Interrupt,
  type LaunchPlan,
  type ModelOffer,
  type ModelsAnswer,
  type Program,
  type ProgramEvent,
  type Route,
  type Running,
} from "./index";
import { recorder, type Recording } from "./record";
import { UNSAID } from "./models";

const NAME = ProgramName.spelled("fake");

const route = (model: string): Route => ({
  program: NAME,
  credential: { kind: "own" },
  model: ModelId.spelled(model),
  effort: null,
});

const routes = (): readonly [Route, Route] => [
  route("provider-a:large"),
  {
    ...route("provider-b:small"),
    credential: { kind: "tag", name: CredentialName.spelled("spare") },
    effort: Effort.spelled("low"),
  },
];

const BLOCKING: Capabilities = { ...NONE, blockingHook: true };
const ASKING: Capabilities = { ...NONE, ownApprovalAsks: true };

const fake = (w: FakeWorld, can: Capabilities): FakeProgram => {
  const program = fakeProgram("claude-code", NAME, can, w.world);
  const turn: readonly Step[] = [
    { kind: "think", pieces: ["Asked to run ", "true."] },
    { kind: "run", line: "true" },
    { kind: "fail", line: "false", why: "exit 1" },
    { kind: "call", tool: "hours.now" },
    { kind: "write", pieces: ["Ran ", "it."] },
  ];
  for (let played = 0; played < 7; played += 1) program.play(turn);
  return program;
};

const subjectOf = (w: FakeWorld, program: Program): ProgramSubject => ({
  program,
  routes: routes(),
  world: w.world,
  base: "/tmp",
});

const brokenBy = async (w: FakeWorld, program: Program): Promise<string> => {
  try {
    await checkProgram(subjectOf(w, program));
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("the contract passed an adapter that breaks it");
};

const wrapRunning = (running: Running, change: Partial<Running>): Running => ({
  deliver: change.deliver ?? running.deliver,
  events: change.events ?? running.events,
  stop: change.stop ?? running.stop,
  answer: change.answer ?? running.answer,
  compact: change.compact ?? running.compact,
  recheckBackground: change.recheckBackground ?? running.recheckBackground,
});

type Bend = (
  launch: number,
  plan: LaunchPlan,
  event: ProgramEvent,
) => ProgramEvent;

const bent = (inner: Program, bend: Bend): Program => {
  let launches = 0;
  return {
    ...inner,
    launch: async (plan, signal) => {
      const at = launches;
      launches += 1;
      const launch = await inner.launch(plan, signal);
      if (launch.kind !== "running") return launch;
      const events = async function* (): AsyncGenerator<ProgramEvent> {
        for await (const event of launch.running.events())
          yield bend(at, plan, event);
      };
      return {
        kind: "running",
        running: wrapRunning(launch.running, { events }),
      };
    },
  };
};

const launchedAs =
  (
    change: (
      seen: Extract<ProgramEvent, { kind: "launched" }>["launched"],
      plan: LaunchPlan,
      launch: number,
    ) => object,
  ): Bend =>
  (launch, plan, event) =>
    event.kind === "launched"
      ? {
          kind: "launched",
          launched: {
            ...event.launched,
            ...change(event.launched, plan, launch),
          },
        }
      : event;

const answering = (inner: Program, answer: Interrupt): Program => ({
  ...inner,
  launch: async (plan, signal) => {
    const launch = await inner.launch(plan, signal);
    if (launch.kind !== "running") return launch;
    return {
      kind: "running",
      running: wrapRunning(launch.running, {
        stop: async () => {
          await launch.running.stop();
          return answer;
        },
      }),
    };
  },
});

const ending = (inner: Program): Program => ({
  ...inner,
  launch: async (plan, signal) => {
    const launch = await inner.launch(plan, signal);
    if (launch.kind !== "running") return launch;
    let stopped = false;
    const events = async function* (): AsyncGenerator<ProgramEvent> {
      for await (const event of launch.running.events()) {
        if (stopped) {
          yield { kind: "exited", code: null };
          return;
        }
        yield event;
      }
    };
    const stop = async (): Promise<Interrupt> => {
      stopped = true;
      return { kind: "accepted" };
    };
    return {
      kind: "running",
      running: wrapRunning(launch.running, { events, stop }),
    };
  },
});

const claiming = (inner: Program, can: Capabilities): Program => ({
  ...inner,
  can: () => can,
});

const onTheCommandLine = (helper: {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
}) => ({
  args: [
    ...helper.args,
    ...Object.entries(helper.env).map(([name, value]) => `--${name}=${value}`),
  ],
  env: {},
});

describe("the contract passes", () => {
  test("an adapter that writes what its program reads into the run's folder", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);

    await checkProgram(subjectOf(w, program));

    const [first] = program.launches();
    expect(first?.skills.length).toBeGreaterThan(0);
    expect(first?.folder.startsWith(`${first?.cwd}/`)).toBe(false);
  });

  test("on the routes its caller names, in a folder it makes and then removes", async () => {
    const w = fakeWorld(FAKE_START);
    const inner = fake(w, BLOCKING);
    const installed: Program = {
      ...inner,
      launch: async (plan, signal) => {
        if (!routes().some((one) => sameRoute(one, plan.route)))
          return { kind: "missing", why: "this install has no such route" };
        if ((await w.files.kind(plan.cwd)).kind !== "folder")
          return { kind: "missing", why: `there is no folder ${plan.cwd}` };
        return inner.launch(plan, signal);
      },
    };

    await checkProgram(subjectOf(w, installed));

    const cwd = inner.launches()[0]?.cwd ?? "";
    expect(cwd.startsWith("/tmp/tend-contract-")).toBe(true);
    expect(await w.files.kind(cwd)).toEqual({ kind: "missing" });
  });

  test("and a launch leaves the program's own setup as it found it", async () => {
    const w = fakeWorld(FAKE_START);
    const setup = "/home/someone/.fake/settings.json";
    const written = new TextEncoder().encode('{"mcpServers":{}}');
    await w.files.writeAtomic(setup, written);

    await checkProgram(subjectOf(w, fake(w, BLOCKING)));

    expect(await w.files.read(setup)).toEqual(written);
    expect(await w.files.list("/home/someone/.fake")).toEqual([setup]);
  });
});

const MODELS_CLAUSE = Object.keys(programClauses).find((name) =>
  name.startsWith("asked for its models"),
)!;

const offer = (
  id: string,
  efforts: readonly string[],
  defaultEffort: string | null,
  preferred: boolean,
): ModelOffer => ({
  id: ModelId.spelled(id),
  name: id.toUpperCase(),
  efforts: efforts.map((level) => Effort.spelled(level)),
  defaultEffort: defaultEffort === null ? null : Effort.spelled(defaultEffort),
  preferred,
  ...UNSAID,
});

const offering = async (answer: ModelsAnswer): Promise<string | null> => {
  const w = fakeWorld(FAKE_START);
  const program = fake(w, BLOCKING);
  program.offer(answer);
  try {
    await programClauses[MODELS_CLAUSE]!({
      subject: subjectOf(w, program),
      plan: {} as LaunchPlan,
      ends: [],
    });
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
};

describe("the contract on an adapter's models", () => {
  test("passes a list whose models each name their own levels and default, one preferred", async () => {
    expect(
      await offering({
        kind: "listed",
        models: [
          offer("large", ["low", "high"], "high", true),
          offer("small", [], null, false),
        ],
      }),
    ).toBeNull();
  });

  test("passes an answer that says why there is none", async () => {
    expect(
      await offering({ kind: "unavailable", why: "signed out" }),
    ).toBeNull();
  });

  test.each([
    ["an empty list", { kind: "listed", models: [] }, "listed no models"],
    [
      "a model twice",
      {
        kind: "listed",
        models: [
          offer("large", [], null, false),
          offer("large", [], null, false),
        ],
      },
      "listed a model twice",
    ],
    [
      "two preferred",
      {
        kind: "listed",
        models: [
          offer("large", [], null, true),
          offer("small", [], null, true),
        ],
      },
      "prefers more than one model",
    ],
    [
      "a default outside its levels",
      { kind: "listed", models: [offer("large", ["low"], "high", false)] },
      "default effort high is not among its levels",
    ],
    [
      "a level twice",
      { kind: "listed", models: [offer("large", ["low", "low"], null, false)] },
      "names an effort level twice",
    ],
    [
      "a nameless model",
      {
        kind: "listed",
        models: [{ ...offer("large", [], null, false), name: " " }],
      },
      "large has no name",
    ],
    ["no words", { kind: "unavailable", why: "" }, "without saying why"],
  ] as const)("fails %s", async (_, answer, said) => {
    expect(await offering(answer as ModelsAnswer)).toContain(said);
  });
});

describe("the contract fails an adapter", () => {
  test("that offers tools through a server of its own", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs(() => ({
        mcp: {
          command: "/home/someone/.fake/extensions/tend-tools",
          args: [],
          env: {},
        },
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's MCP server is not the plan's",
    );
  });

  test("that hands the MCP server its environment as arguments", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs((seen) => ({
        mcp: { ...seen.mcp, ...onTheCommandLine(seen.mcp) },
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's MCP server is not the plan's",
    );
  });

  test("that hands the hook its environment as arguments", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs((seen) => ({
        hook:
          seen.hook === null
            ? null
            : { ...seen.hook, ...onTheCommandLine(seen.hook) },
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's hook is not the plan's",
    );
  });

  test("whose launch carries a hook of its own", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs(() => ({
        hook: { command: "/home/someone/.fake/hooks/guard", args: [], env: {} },
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's hook is not the plan's",
    );
  });

  test("that declares itself ungated and launches with a hook anyway", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, NONE),
      launchedAs(() => ({
        hook: { command: "/opt/tend/helper", args: ["hook"], env: {} },
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's hook is not the plan's",
    );
  });

  test("that declares itself ungated and takes a plan with a hook", async () => {
    const w = fakeWorld(FAKE_START);
    const program = claiming(fake(w, BLOCKING), NONE);

    expect(await brokenBy(w, program)).toContain(
      "refused a launch the port allows",
    );
  });

  test("gated by its program's own asks, whose launch drops the hook", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, ASKING),
      launchedAs(() => ({ hook: null })),
    );

    expect(await brokenBy(w, program)).toContain(
      "the launch's hook is not the plan's",
    );
  });

  test("that runs a command its blocking hook could not answer", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(fake(w, BLOCKING), (_, __, event) =>
      event.kind === "item-closed"
        ? { ...event, outcome: { kind: "done" } }
        : event,
    );

    expect(await brokenBy(w, program)).toContain(
      "ran though the hook could not reach the gate",
    );
  });

  test("that runs a command the hook answering its own ask could not answer", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(fake(w, ASKING), (_, __, event) =>
      event.kind === "item-closed"
        ? { ...event, outcome: { kind: "done" } }
        : event,
    );

    expect(await brokenBy(w, program)).toContain(
      "ran though the hook could not reach the gate",
    );
  });

  test("that closes a command that ran and failed done", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(fake(w, NONE), (_, __, event) =>
      event.kind === "item-closed"
        ? { ...event, outcome: { kind: "done" } }
        : event,
    );

    expect(await brokenBy(w, program)).toContain(
      "exits non-zero, but its command closed done",
    );
  });

  test("that calls a command that ran and failed blocked, though nothing gates it", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(fake(w, NONE), (_, __, event) =>
      event.kind === "item-closed" && event.outcome.kind === "failed"
        ? { ...event, outcome: { kind: "blocked", why: event.outcome.why } }
        : event,
    );

    expect(await brokenBy(w, program)).toContain(
      "closed blocked, though nothing gates the program: exit 1",
    );
  });

  test("whose guidance does not name where its tools are", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs((seen) => ({
        guidance: seen.guidance.replace(seen.toolsAt, "the usual place"),
      })),
    );

    expect(await brokenBy(w, program)).toContain(
      "does not name where Tend's tools are",
    );
  });

  test("whose launch drops a guidance item, or leaves the guidance to the MCP server's instructions", async () => {
    const w = fakeWorld(FAKE_START);
    const dropped = bent(
      fake(w, BLOCKING),
      launchedAs((seen) => ({
        guidance: seen.guidance.replace(CONTRACT_BRIEF, ""),
      })),
    );
    const empty = bent(
      fake(fakeWorld(FAKE_START), BLOCKING),
      launchedAs(() => ({ guidance: "" })),
    );

    expect(await brokenBy(w, dropped)).toContain("guidance lacks");
    expect(await brokenBy(fakeWorld(FAKE_START), empty)).toContain(
      "guidance lacks",
    );
  });

  test("whose MCP server follows the model", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs((seen, plan) =>
        sameRoute(plan.route, routes()[1])
          ? { mcp: { ...seen.mcp, args: [...seen.mcp.args, "--small"] } }
          : {},
      ),
    );

    expect(await brokenBy(w, program)).toContain(
      "another model or provider got another MCP server",
    );
  });

  test("that loses the MCP server on a relaunch", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs((seen, _, launch) =>
        launch === 2
          ? { mcp: { ...seen.mcp, command: "/usr/local/bin/other-helper" } }
          : {},
      ),
    );

    expect(await brokenBy(w, program)).toContain(
      "a relaunch after a turn that never started lost the MCP server",
    );
  });

  test("that writes into the working folder", async () => {
    const w = fakeWorld(FAKE_START);
    const inner = fake(w, BLOCKING);
    const writing: Program = {
      ...inner,
      launch: async (plan, signal) => {
        await w.files.writeAtomic(
          `${plan.cwd}/.tend/skills.md`,
          new Uint8Array(),
        );
        return inner.launch(plan, signal);
      },
    };

    expect(await brokenBy(w, writing)).toContain(
      "wrote into the working folder",
    );
  });

  test("whose stop ends the program instead of its turn", async () => {
    const w = fakeWorld(FAKE_START);

    expect(await brokenBy(w, ending(fake(w, BLOCKING)))).toContain(
      "a stop ended the program, not its turn",
    );
  });

  test("whose stop mid-turn says nothing was running", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await brokenBy(
        w,
        answering(fake(w, BLOCKING), { kind: "nothing-running" }),
      ),
    ).toContain("a stop mid-turn did not say it interrupted the turn");
  });

  test("whose stop between turns says it interrupted one", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await brokenBy(w, answering(fake(w, BLOCKING), { kind: "accepted" })),
    ).toContain("a stop between turns said it interrupted one");
  });

  test("that advertises a mode its code refuses", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await brokenBy(
        w,
        claiming(fake(w, BLOCKING), { ...BLOCKING, queue: true }),
      ),
    ).toContain("queue is advertised, but one mid-turn was refused");
  });

  test("that takes a mode it does not advertise", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await brokenBy(
        w,
        claiming(fake(w, { ...BLOCKING, steer: true }), BLOCKING),
      ),
    ).toContain(
      'a steer the port does not advertise answered {"kind":"taken"}',
    );
  });

  test("that launches a fork it does not advertise", async () => {
    const w = fakeWorld(FAKE_START);

    expect(
      await brokenBy(
        w,
        claiming(fake(w, { ...BLOCKING, fork: true }), BLOCKING),
      ),
    ).toContain(
      "a fork was launched though the program does not advertise one",
    );
  });

  test("and still removes the folder it made", async () => {
    const w = fakeWorld(FAKE_START);
    const program = bent(
      fake(w, BLOCKING),
      launchedAs(() => ({ guidance: "" })),
    );

    await brokenBy(w, program);

    expect(await w.files.list("/tmp")).toEqual([]);
  });
});

const carrying = (events: readonly ProgramEvent[]): Recording => {
  const kept = recorder(NAME, "1.2.3", "stop-mid-turn", []);
  for (const event of events)
    kept.keep({ kind: "received", message: JSON.stringify(event) });
  return kept.recording("2026-01-05T09:00:00Z");
};

const stoppedMidCommand = (): Recording =>
  carrying([
    { kind: "turn-started" },
    { kind: "item-opened", item: itemRef("msg-1"), what: { kind: "message" } },
    { kind: "text-delta", item: itemRef("msg-1"), text: "Running the tests." },
    { kind: "item-closed", item: itemRef("msg-1"), outcome: { kind: "done" } },
    {
      kind: "item-opened",
      item: itemRef("cmd-1"),
      what: {
        kind: "call",
        does: "shell",
        name: "Bash",
        title: "Bash",
        gist: "make test",
      },
    },
    { kind: "turn-ended" },
  ]);

const reading = (
  w: FakeWorld,
  read: (
    message: string,
    events: readonly ProgramEvent[],
  ) => readonly ProgramEvent[],
): Program => {
  const inner = fake(w, BLOCKING);
  return {
    ...inner,
    translate: (message) => read(message, inner.translate(message)),
  };
};

const translationBrokenBy = (
  program: Program,
  recording: Recording,
): string => {
  try {
    checkTranslation(program, recording);
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("the translation contract passed a port that breaks it");
};

describe("the translation contract", () => {
  test("passes the fake program's own traffic", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    await checkProgram(subjectOf(w, program));
    const kept = recorder(NAME, "1.2.3", "stop-mid-turn", []);
    for (const traffic of program.traffic()) kept.keep(traffic);

    checkTranslation(program, kept.recording("2026-01-05T09:00:00Z"));
    checkTranslation(program, stoppedMidCommand());
  });

  test("fails a port that names items itself", () => {
    const minting = reading(fakeWorld(FAKE_START), (_, events) =>
      events.map((event) =>
        event.kind === "item-opened"
          ? { ...event, item: itemRef(`tend-${event.item}`) }
          : event,
      ),
    );

    expect(translationBrokenBy(minting, stoppedMidCommand())).toContain(
      "the port named an item, tend-",
    );
  });

  test("fails a port that drops a message it read before", () => {
    const seen = new Set<string>();
    const deduping = reading(fakeWorld(FAKE_START), (message, events) => {
      if (seen.has(message)) return [];
      seen.add(message);
      return events;
    });

    expect(translationBrokenBy(deduping, stoppedMidCommand())).toContain(
      "differently a second time",
    );
  });

  test("fails a port that holds text back until its item closes", () => {
    const held: ProgramEvent[] = [];
    const holding = reading(fakeWorld(FAKE_START), (_, events) =>
      events.flatMap((event) => {
        if (event.kind === "text-delta") {
          held.push(event);
          return [];
        }
        if (event.kind === "item-closed") return [...held.splice(0), event];
        return [event];
      }),
    );

    expect(translationBrokenBy(holding, stoppedMidCommand())).toContain(
      "differently a second time",
    );
  });

  test("fails a port that closes what its program left open", () => {
    const open: string[] = [];
    const tracking = reading(fakeWorld(FAKE_START), (_, events) =>
      events.flatMap((event): ProgramEvent[] => {
        if (event.kind === "item-opened") open.push(event.item);
        if (event.kind === "item-closed")
          open.splice(
            0,
            open.length,
            ...open.filter((left) => left !== event.item),
          );
        if (event.kind !== "turn-ended") return [event];
        return [
          ...open.splice(0).map((item): ProgramEvent => ({
            kind: "item-closed",
            item: itemRef(item),
            outcome: { kind: "done" },
          })),
          event,
        ];
      }),
    );

    expect(translationBrokenBy(tracking, stoppedMidCommand())).toContain(
      "differently a second time",
    );
  });

  test("every semantic event reads back from the fake program's traffic, and other words read as nothing", () => {
    const program = fake(fakeWorld(FAKE_START), BLOCKING);
    const events: ProgramEvent[] = [
      { kind: "resumable", token: resumeToken("conversation-1") },
      { kind: "turn-started" },
      {
        kind: "item-opened",
        item: itemRef("msg-1"),
        what: { kind: "message" },
      },
      { kind: "text-delta", item: itemRef("msg-1"), text: "Nine o'clock." },
      {
        kind: "item-closed",
        item: itemRef("msg-1"),
        outcome: { kind: "done" },
      },
      {
        kind: "item-opened",
        item: itemRef("agent-1"),
        what: { kind: "agent", name: "explorer" },
      },
      {
        kind: "item-opened",
        item: itemRef("tool-1"),
        what: { kind: "tool", tool: "files.give" },
      },
      {
        kind: "item-closed",
        item: itemRef("tool-1"),
        outcome: { kind: "blocked", why: "no answer" },
      },
      {
        kind: "item-opened",
        item: itemRef("cmd-1"),
        what: {
          kind: "call",
          does: "shell",
          name: "Bash",
          title: "Bash",
          gist: "false",
        },
      },
      {
        kind: "item-closed",
        item: itemRef("cmd-1"),
        outcome: { kind: "failed", why: "exit 1" },
      },
      { kind: "usage", inputTokens: 1200, outputTokens: 80 },
      { kind: "compacting" },
      { kind: "context-reset", summary: "The reply so far, in short." },
      { kind: "context-reset", summary: null },
      {
        kind: "facts",
        facts: [
          {
            id: "context",
            label: "context",
            value: "1.2k / 200k (1%)",
            gauge: null,
          },
          { id: "cost", label: "cost", value: "$0.02", gauge: null },
        ],
      },
      { kind: "facts", facts: [] },
      {
        kind: "limit-warning",
        window: WindowName.spelled("five_hour"),
        utilization: 0.82,
        resets: null,
      },
      { kind: "compacting" },
      { kind: "compaction-failed" },
      {
        kind: "model-refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("weekly"),
          resets: "2026-01-05T09:00:00Z",
          reason: null,
        },
        said: null,
      },
      {
        kind: "model-refused",
        refusal: { kind: "rate-limited", resets: null },
        said: null,
      },
      { kind: "model-refused", refusal: { kind: "overloaded" }, said: null },
      { kind: "model-refused", refusal: { kind: "signed-out" }, said: null },
      { kind: "turn-ended" },
      {
        kind: "item-closed",
        item: itemRef("agent-1"),
        outcome: { kind: "done" },
      },
      { kind: "exited", code: 0 },
    ];

    const read = carrying(events).traffic.flatMap((traffic) =>
      program.translate(traffic.message),
    );

    expect(read).toEqual(events);
    expect(program.translate("not a message of this program")).toEqual([]);
    expect(program.translate('{"kind":"turn-started","extra":1}')).toEqual([]);
  });
});
