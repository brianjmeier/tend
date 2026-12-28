import { describe, expect, test } from "bun:test";

import { ModelId, ProgramName, TendyId } from "../../protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type Script,
} from "../../world/src/fake";
import { programContract } from "./contract";
import {
  GUIDANCE_FILE,
  TOOLS_AT,
  fakeProgram,
  fakeTurnEvents,
  type FakeProgram,
} from "./fake";
import {
  CONVERSATION_HANDED,
  CredentialName,
  Effort,
  NONE,
  WindowName,
  prompt,
  renderGuidance,
  type Capabilities,
  type Hook,
  type ItemOutcome,
  type LaunchPlan,
  type ProgramEvent,
  type ResumeToken,
  type Route,
  type Running,
  type TendyTurnEvent,
  shellLine,
} from "./index";

const HELPER = "/opt/tend/helper";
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

const hook = (): Hook => ({ command: HELPER, args: ["hook"], env: {} });

const plan = (withHook: Hook | null): LaunchPlan => ({
  cwd: "/work/hours",
  folder: "/tend/runs/hours",
  guidance: { items: ["Your brief: read the shelf"] },
  skills: [],
  route: route("provider-a:large"),
  mcp: { command: HELPER, args: ["mcp"], env: {} },
  hook: withHook,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
});

const BLOCKING: Capabilities = { ...NONE, blockingHook: true };
const ASKING: Capabilities = { ...NONE, ownApprovalAsks: true };

const ends = (code: number): Script => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code },
    stdout: new Uint8Array(),
    stderr: new Uint8Array(),
  },
});

const fake = (w: FakeWorld, can: Capabilities): FakeProgram =>
  fakeProgram("claude-code", NAME, can, w.world);

type Opened = {
  readonly running: Running;
  readonly events: AsyncIterator<ProgramEvent>;
};

const launchedUntil = async (
  program: FakeProgram,
  of: LaunchPlan,
  signal: AbortSignal,
): Promise<Opened> => {
  const launch = await program.launch(of, signal);
  if (launch.kind !== "running")
    throw new Error(`refused: ${JSON.stringify(launch)}`);
  return {
    running: launch.running,
    events: launch.running.events()[Symbol.asyncIterator](),
  };
};

const launched = (program: FakeProgram, of: LaunchPlan): Promise<Opened> =>
  launchedUntil(program, of, new AbortController().signal);

const pull = async (
  events: AsyncIterator<ProgramEvent>,
): Promise<ProgramEvent> => {
  const got = await events.next();
  if (got.done === true) throw new Error("the events ended");
  return got.value;
};

const turn = async ({ events }: Opened): Promise<ProgramEvent[]> => {
  let event = await pull(events);
  while (event.kind !== "turn-started") event = await pull(events);
  const seen: ProgramEvent[] = [event];
  while (event.kind !== "turn-ended") {
    event = await pull(events);
    seen.push(event);
  }
  return seen;
};

const named = async ({ events }: Opened): Promise<ResumeToken> => {
  let event = await pull(events);
  while (event.kind !== "resumable") event = await pull(events);
  return event.token;
};

const ran = (
  events: readonly ProgramEvent[],
  line: string,
): ItemOutcome | null => {
  const opened = events.find(
    (event) => event.kind === "item-opened" && shellLine(event.what) === line,
  );
  const closed = events.find(
    (event) =>
      event.kind === "item-closed" &&
      opened?.kind === "item-opened" &&
      event.item === opened.item,
  );
  return closed?.kind === "item-closed" ? closed.outcome : null;
};

const settled = async (promise: Promise<unknown>): Promise<boolean> => {
  let done = false;
  void promise.then(
    () => {
      done = true;
    },
    () => {
      done = true;
    },
  );
  for (let tick = 0; tick < 10; tick += 1) await Promise.resolve();
  return done;
};

const scripted = (w: FakeWorld, can: Capabilities): FakeProgram => {
  const program = fake(w, can);
  program.play([
    { kind: "think", pieces: ["Asked to run ", "true."] },
    { kind: "run", line: "true" },
    { kind: "fail", line: "false", why: "exit 1" },
    { kind: "call", tool: "hours.now" },
    { kind: "write", pieces: ["Ran ", "it."] },
  ]);
  return program;
};

const subject = (can: Capabilities) => () => {
  const w = fakeWorld(FAKE_START);
  return {
    program: scripted(w, can),
    routes: routes(),
    world: w.world,
    base: "/tmp",
  };
};

programContract("the fake program with a blocking hook", subject(BLOCKING));
programContract("the fake program gated by its own asks", subject(ASKING));
programContract("the fake program without a hook", subject(NONE));
programContract(
  "the fake program that steers, queues, follows up and forks",
  subject({
    ...BLOCKING,
    steer: true,
    queue: true,
    followUp: true,
    fork: true,
  }),
);

describe("the fake program's launch", () => {
  test("writes the guidance its program reads into its launch folder each time it launches", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, NONE);
    const read = `/tend/runs/hours/${GUIDANCE_FILE}`;

    await launched(program, plan(null));
    const first = await w.files.read(read);
    await w.files.remove(read);
    await launched(program, plan(null));

    expect(new TextDecoder().decode(first)).toBe(
      renderGuidance(plan(null).guidance, TOOLS_AT),
    );
    expect(await w.files.read(read)).toEqual(first);
  });

  test("writes its plan's skills into the run's folder and nothing into the working folder", async () => {
    const w = fakeWorld(FAKE_START);
    await w.files.createDirAll("/work/hours");
    const skill = {
      name: "tend-contract",
      body: "---\nname: tend-contract\n---\n",
    } as LaunchPlan["skills"][number];

    await launched(fake(w, NONE), { ...plan(null), skills: [skill] });

    expect(
      new TextDecoder().decode(
        await w.files.read("/tend/runs/hours/skills/tend-contract/SKILL.md"),
      ),
    ).toBe(skill.body);
    expect(await w.files.list("/work/hours")).toEqual([]);
  });

  test("is refused when its hook does not match how the program is gated", async () => {
    const w = fakeWorld(FAKE_START);
    const signal = new AbortController().signal;

    const refused = [
      await fake(w, BLOCKING).launch(plan(null), signal),
      await fake(w, ASKING).launch(plan(null), signal),
      await fake(w, NONE).launch(plan(hook()), signal),
    ];

    expect(refused.map((launch) => launch.kind)).toEqual([
      "invalid",
      "invalid",
      "invalid",
    ]);
  });

  test("is refused when it names the helper by a relative path or puts the run's folder in the working folder", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, NONE);
    const signal = new AbortController().signal;

    const relative = await program.launch(
      {
        ...plan(null),
        mcp: { command: "tend-helper", args: ["mcp"], env: {} },
      },
      signal,
    );
    const nested = await program.launch(
      { ...plan(null), folder: "/work/hours/.tend" },
      signal,
    );

    expect([relative.kind, nested.kind]).toEqual(["invalid", "invalid"]);
    expect(program.launches()).toEqual([]);
  });

  test("is launched as a fork only for a program that forks", async () => {
    const w = fakeWorld(FAKE_START);
    const forking = fake(w, { ...BLOCKING, fork: true });
    const fork: LaunchPlan = {
      ...plan(hook()),
      resume: { kind: "fork", token: "conversation-7" as ResumeToken },
    };
    const signal = new AbortController().signal;

    const refused = await fake(w, BLOCKING).launch(fork, signal);
    const forked = await forking.launch(fork, signal);

    expect(refused).toEqual({ kind: "invalid", why: "fake does not fork" });
    expect(forked.kind).toBe("running");
    expect(forking.launches()).toEqual([fork]);
  });

  test("names its conversation, and one that continues it names the same one", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, { ...BLOCKING, fork: true });
    const resuming = (resume: LaunchPlan["resume"]): LaunchPlan => ({
      ...plan(hook()),
      resume,
    });

    const first = await named(await launched(program, resuming(null)));
    const continued = await named(
      await launched(program, resuming({ kind: "continue", token: first })),
    );
    const forked = await named(
      await launched(program, resuming({ kind: "fork", token: first })),
    );
    const fresh = await named(await launched(program, resuming(null)));

    expect(continued).toBe(first);
    expect(new Set([first, forked, fresh]).size).toBe(3);
  });

  test("says first what it launched: the guidance, where its tools are, its MCP server and its hook", async () => {
    const w = fakeWorld(FAKE_START);
    const { events } = await launched(fake(w, BLOCKING), plan(hook()));

    expect(await pull(events)).toEqual({
      kind: "launched",
      launched: {
        guidance: renderGuidance(plan(null).guidance, TOOLS_AT),
        toolsAt: TOOLS_AT,
        mcp: plan(null).mcp,
        hook: hook(),
      },
    });
  });
});

describe("the fake program's own commands", () => {
  test("a command runs only when the hook lets it", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(0));
    const program = fake(w, BLOCKING);
    program.play([{ kind: "run", line: "ls" }]);
    const opened = await launched(program, plan(hook()));

    await opened.running.deliver(prompt("List the folder."));

    expect(ran(await turn(opened), "ls")).toEqual({ kind: "done" });
  });

  test("the hook runs with its plan's environment and none of it in its arguments", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(0));
    const program = fake(w, BLOCKING);
    program.play([{ kind: "run", line: "ls" }]);
    const credential = { TEND_TENDY_TOKEN: "cccccccccccccccccccccccccccccccc" };
    const opened = await launched(
      program,
      plan({ ...hook(), env: credential }),
    );

    await opened.running.deliver(prompt("List the folder."));
    await turn(opened);

    const asked = w.processes
      .ran()
      .find((command) => command.program === HELPER);
    expect(asked?.env).toEqual(Object.entries(credential));
    expect(asked?.args).toEqual(["hook", "ls"]);
  });

  test("a command the hook refuses or cannot answer is blocked", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(2));
    const refusing = fake(w, BLOCKING);
    refusing.play([{ kind: "run", line: "rm -r /work" }]);
    const unreachable = fake(fakeWorld(FAKE_START), BLOCKING);
    unreachable.play([{ kind: "run", line: "rm -r /work" }]);
    const opened = [
      await launched(refusing, plan(hook())),
      await launched(unreachable, plan(hook())),
    ];

    for (const one of opened) await one.running.deliver(prompt("Clean up."));
    const outcomes = await Promise.all(
      opened.map(async (one) => ran(await turn(one), "rm -r /work")?.kind),
    );

    expect(outcomes).toEqual(["blocked", "blocked"]);
  });

  test("a command that runs and fails closes failed with why, and one the hook refuses is blocked though it would have failed", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(0));
    const letting = fake(w, BLOCKING);
    letting.play([{ kind: "fail", line: "false", why: "exit 1" }]);
    const refused = fakeWorld(FAKE_START);
    refused.processes.script(HELPER, ends(2));
    const refusing = fake(refused, BLOCKING);
    refusing.play([{ kind: "fail", line: "false", why: "exit 1" }]);
    const ungated = fake(fakeWorld(FAKE_START), NONE);
    ungated.play([{ kind: "fail", line: "false", why: "exit 1" }]);
    const opened = [
      await launched(letting, plan(hook())),
      await launched(refusing, plan(hook())),
      await launched(ungated, plan(null)),
    ];

    for (const one of opened) await one.running.deliver(prompt("Run false."));
    const outcomes = await Promise.all(
      opened.map(async (one) => ran(await turn(one), "false")),
    );

    expect(outcomes).toEqual([
      { kind: "failed", why: "exit 1" },
      {
        kind: "blocked",
        why: 'the hook did not let it run: {"kind":"code","code":2}',
      },
      { kind: "failed", why: "exit 1" },
    ]);
  });

  test("a command waits for as long as its hook does not answer", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, { kind: "runs" });
    const program = fake(w, BLOCKING);
    program.play([{ kind: "run", line: "ls" }]);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("List the folder."));

    let event = await pull(opened.events);
    while (event.kind !== "tool-input") event = await pull(opened.events);

    expect(await settled(opened.events.next())).toBe(false);
  });

  test("a program gated by its own asks runs a command only when the hook lets it", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(2));
    const program = fake(w, ASKING);
    program.play([{ kind: "run", line: "rm -r /work" }]);
    const opened = await launched(program, plan(hook()));

    await opened.running.deliver(prompt("Clean up."));

    expect(ran(await turn(opened), "rm -r /work")?.kind).toBe("blocked");
  });
});

describe("the fake program's tools", () => {
  test("a tool call reaches Tend only through the plan's MCP server, with its environment and none of it in its arguments", async () => {
    const w = fakeWorld(FAKE_START);
    w.processes.script(HELPER, ends(0));
    const program = fake(w, NONE);
    program.play([{ kind: "call", tool: "files.give" }]);
    const env = { TEND_TENDY_TOKEN: "cccccccccccccccccccccccccccccccc" };
    const opened = await launched(program, {
      ...plan(null),
      mcp: { command: HELPER, args: ["mcp"], env },
    });

    await opened.running.deliver(prompt("Give me the file."));
    const events = await turn(opened);

    const asked = w.processes.ran();
    expect(
      asked.map((command) => [command.program, command.args, command.env]),
    ).toEqual([[HELPER, ["mcp"], Object.entries(env)]]);
    expect(new TextDecoder().decode(asked[0]?.stdin)).toContain(
      '"name":"files.give"',
    );
    expect(
      events
        .filter((event) => event.kind === "item-closed")
        .map((event) => event.kind === "item-closed" && event.outcome.kind),
    ).toEqual(["done"]);
  });

  test("a tool call its MCP server cannot answer does not run", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, NONE);
    program.play([{ kind: "call", tool: "files.give" }]);
    const opened = await launched(program, plan(null));

    await opened.running.deliver(prompt("Give me the file."));
    const closed = (await turn(opened)).find(
      (event) => event.kind === "item-closed",
    );

    expect(closed?.kind === "item-closed" && closed.outcome.kind).toBe(
      "blocked",
    );
  });
});

describe("the fake program's turns", () => {
  test("a prompt mid-turn is busy and a mode the program lacks is unsupported", async () => {
    const w = fakeWorld(FAKE_START);
    const opened = await launched(fake(w, BLOCKING), plan(hook()));

    await opened.running.deliver(prompt("One."));

    expect(await opened.running.deliver(prompt("Two."))).toEqual({
      kind: "busy",
    });
    expect(
      await opened.running.deliver({
        text: "Also.",
        mode: "steer",
        attachments: [],
        pointed: [],
      }),
    ).toEqual({ kind: "unsupported", mode: "steer" });
  });

  test("words the program refuses come back with its why and start no turn", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.refuseDelivery("no model is set");
    const opened = await launched(program, plan(hook()));

    expect(await opened.running.deliver(prompt("Hello."))).toEqual({
      kind: "refused",
      why: "no model is set",
    });
    expect(program.deliveries()).toEqual([]);
    expect(await opened.running.deliver(prompt("Hello."))).toEqual({
      kind: "taken",
    });
  });

  test("words it was told to refuse are refused every time, whatever else is said before", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.refuseWords("again", "not now");
    const opened = await launched(program, plan(hook()));
    const said = await Promise.all(
      ["Look again.", "Hello.", "Once again."].map((text) =>
        opened.running.deliver(prompt(text)),
      ),
    );
    expect(said.map((one) => one.kind)).toEqual([
      "refused",
      "taken",
      "refused",
    ]);
  });

  test("a request the program does not advertise never reaches it", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("One."));

    for (const mode of ["steer", "queue", "followUp"] as const)
      await opened.running.deliver({
        text: "More.",
        mode,
        attachments: [],
        pointed: [],
      });

    expect(program.deliveries().map((delivery) => delivery.mode)).toEqual([
      "prompt",
    ]);
    expect(
      program.traffic().filter((traffic) => traffic.kind === "sent"),
    ).toHaveLength(1);
  });

  test("a prompt is taken again once the turn ends", async () => {
    const w = fakeWorld(FAKE_START);
    const opened = await launched(fake(w, BLOCKING), plan(hook()));

    await opened.running.deliver(prompt("One."));
    await turn(opened);

    expect(await opened.running.deliver(prompt("Two."))).toEqual({
      kind: "taken",
    });
  });

  test("a said message is an item, its text and its close", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.play([{ kind: "say", text: "Nine o'clock." }]);
    const opened = await launched(program, plan(hook()));

    await opened.running.deliver(prompt("What time is it?"));

    expect(await turn(opened)).toEqual([
      { kind: "turn-started" },
      { kind: "item-opened", item: "item-1", what: { kind: "message" } },
      { kind: "text-delta", item: "item-1", text: "Nine o'clock." },
      { kind: "item-closed", item: "item-1", outcome: { kind: "done" } },
      { kind: "turn-ended" },
    ] as ProgramEvent[]);
  });

  test("an agent started in the background stays open past its turn and reports between turns once named", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.play([{ kind: "agent", name: "explorer" }]);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Look around."));

    const events = await turn(opened);
    const waiting = opened.events.next();
    expect(await settled(waiting)).toBe(false);
    program.report("explorer");

    expect(
      events.some(
        (event) => event.kind === "item-opened" && event.what.kind === "agent",
      ),
    ).toBe(true);
    expect((await waiting).value).toEqual({
      kind: "item-closed",
      item: "item-1",
      outcome: { kind: "done" },
    });
  });

  test("a stop mid-turn is accepted, ends the turn, and the program takes the next prompt", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.play([
      { kind: "say", text: "One." },
      { kind: "say", text: "Two." },
    ]);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Count."));

    let event = await pull(opened.events);
    while (event.kind !== "turn-started") event = await pull(opened.events);
    expect(await opened.running.stop()).toEqual({ kind: "accepted" });

    expect(await pull(opened.events)).toEqual({ kind: "turn-ended" });
    expect(await opened.running.deliver(prompt("Again."))).toEqual({
      kind: "taken",
    });
  });

  test("a stop between turns says nothing was running and changes nothing", async () => {
    const w = fakeWorld(FAKE_START);
    const opened = await launched(fake(w, BLOCKING), plan(hook()));

    expect(await opened.running.stop()).toEqual({ kind: "nothing-running" });
    expect(await opened.running.deliver(prompt("Hello."))).toEqual({
      kind: "taken",
    });
  });

  test("a compaction is sent with the note of what to keep it was asked with, or none", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, { ...BLOCKING, compact: true });
    const opened = await launched(program, plan(hook()));
    await opened.running.compact("Keep the plan for Fern.");
    await opened.running.compact(null);

    expect(
      program
        .traffic()
        .filter((traffic) => traffic.kind === "sent")
        .map((traffic) => JSON.parse(traffic.message)),
    ).toEqual([
      { compact: true, keep: "Keep the plan for Fern." },
      { compact: true, keep: null },
    ]);
  });

  test("a stop the program refuses says why and the turn runs on", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.play([{ kind: "say", text: "Still going." }]);
    program.refuseStop("the compaction cannot be interrupted");
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Go."));

    expect(await opened.running.stop()).toEqual({
      kind: "refused",
      why: "the compaction cannot be interrupted",
    });
    expect(
      (await turn(opened)).some(
        (event) => event.kind === "text-delta" && event.text === "Still going.",
      ),
    ).toBe(true);
  });

  test("a program that exits reports it and takes nothing more", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    program.play([
      { kind: "exit", code: 1 },
      { kind: "say", text: "never" },
    ]);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Go."));

    let event = await pull(opened.events);
    while (event.kind !== "exited") event = await pull(opened.events);

    expect(event).toEqual({ kind: "exited", code: 1 });
    expect((await opened.events.next()).done).toBe(true);
    expect(await opened.running.deliver(prompt("Again."))).toEqual({
      kind: "gone",
      beforeSend: true,
    });
  });

  test("a launch whose signal is aborted ends, and takes nothing more", async () => {
    const w = fakeWorld(FAKE_START);
    const end = new AbortController();
    const opened = await launchedUntil(
      fake(w, BLOCKING),
      plan(hook()),
      end.signal,
    );
    await pull(opened.events);

    end.abort();

    expect((await opened.events.next()).done).toBe(true);
    expect(await opened.running.deliver(prompt("Hello."))).toEqual({
      kind: "gone",
      beforeSend: true,
    });
  });

  test("every launch the program took is kept and a refused one is not", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);

    await launched(program, plan(hook()));
    await program.launch(plan(null), new AbortController().signal);

    expect(program.launches()).toEqual([plan(hook())]);
  });

  test("a refusing model is reported with the window it spent and when that resets", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    const refusal = {
      kind: "spent",
      window: WindowName.spelled("weekly"),
      resets: "2026-01-05T09:00:00Z",
      reason: "You have hit your weekly limit",
    } as const;
    program.play([{ kind: "refused", refusal }]);
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Go."));

    expect(await turn(opened)).toContainEqual({
      kind: "model-refused",
      refusal,
      said: null,
    });
  });

  test("a turn tells the program's facts, a warning and a compaction with its summary as it is played", async () => {
    const w = fakeWorld(FAKE_START);
    const program = fake(w, BLOCKING);
    const told = [
      {
        kind: "facts",
        facts: [{ id: "context", label: "context", value: "4%", gauge: null }],
      },
      {
        kind: "limit-warning",
        window: WindowName.spelled("seven_day"),
        utilization: 0.82,
        resets: null,
      },
      { kind: "compacting" },
      { kind: "context-reset", summary: "We put the jam away." },
    ] as const;
    program.play(told.map((event) => ({ kind: "tell", event })));
    const opened = await launched(program, plan(hook()));
    await opened.running.deliver(prompt("Go."));

    expect(
      (await turn(opened)).filter((event) =>
        told.some((one) => one.kind === event.kind),
      ),
    ).toEqual([...told]);
  });
});

const TENDY = TendyId.spelled("t-hours");

const hear = (
  events: AsyncIterable<TendyTurnEvent>,
  count: number,
): Promise<TendyTurnEvent[]> =>
  (async () => {
    const heard: TendyTurnEvent[] = [];
    for await (const one of events) {
      heard.push(one);
      if (heard.length === count) return heard;
    }
    return heard;
  })();

describe("the fake turn events", () => {
  test("reach every subscriber, and a switch to another credential on the same model lands between turns at once", async () => {
    const turns = fakeTurnEvents();
    const ends = new AbortController();
    const first = hear(turns.subscribe(ends.signal), 1);
    const second = hear(turns.subscribe(ends.signal), 1);
    const other: Route = {
      ...route("provider-a:large"),
      credential: { kind: "home", name: CredentialName.spelled("personal") },
    };

    expect(
      await turns.switch(TENDY, other, CONVERSATION_HANDED, "afterToolCall"),
    ).toBeNull();

    expect(await first).toEqual([
      { tendy: TENDY, event: { kind: "switched", route: other } },
    ]);
    expect(await second).toEqual(await first);
    expect(turns.switches()).toEqual([{ tendy: TENDY, route: other }]);
  });

  test("a switch asked mid-turn answers only once it lands, after that turn ends", async () => {
    const turns = fakeTurnEvents();
    const heard = hear(turns.subscribe(new AbortController().signal), 3);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });

    const switched = turns.switch(
      TENDY,
      route("provider-b:small"),
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    expect(await settled(switched)).toBe(false);
    turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: route("provider-a:large"),
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });

    expect(await switched).toBeNull();
    expect((await heard).map((one) => one.event.kind)).toEqual([
      "started",
      "ended",
      "switched",
    ]);
  });

  test("a stop is heard as stopped by the hand that asked, and answers without waiting for the turn to end", async () => {
    const turns = fakeTurnEvents();
    const heard = hear(turns.subscribe(new AbortController().signal), 2);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });

    expect(await turns.stop(TENDY, { kind: "person" })).toBeNull();

    expect((await heard).map((one) => one.event)).toEqual([
      { kind: "started", of: "work", begun: { kind: "tend" } },
      { kind: "stopped", by: { kind: "person" } },
    ]);
  });

  test("a subscriber hears only what is sent after it subscribed, in order, until its signal is aborted", async () => {
    const turns = fakeTurnEvents();
    turns.send(TENDY, { kind: "person-said", how: "typed" });
    const ends = new AbortController();
    const events = turns.subscribe(ends.signal)[Symbol.asyncIterator]();
    const sent = [
      { kind: "resumable", token: "conversation-1" as ResumeToken },
      { kind: "stalled", silentForMs: 90_000 },
      { kind: "working" },
      {
        kind: "model-refused",
        refusal: { kind: "rate-limited", resets: null },
        said: null,
        on: {
          program: NAME,
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      },
    ] as const;
    for (const event of sent) turns.send(TENDY, event);

    const heard = [
      await events.next(),
      await events.next(),
      await events.next(),
      await events.next(),
    ].map((one) => one.value?.event);
    ends.abort();
    turns.send(TENDY, { kind: "working" });

    expect(heard).toEqual([...sent]);
    expect((await events.next()).done).toBe(true);
  });
});

describe("a pause the fake program plays, and the carry-on that ends it", () => {
  const PAUSED: readonly Parameters<FakeProgram["play"]>[0][number][] = [
    { kind: "say", text: "before" },
    { kind: "pause" },
    { kind: "say", text: "after" },
  ];

  const pulledUntil = async (
    { events }: Opened,
    kind: ProgramEvent["kind"],
  ): Promise<readonly ProgramEvent[]> => {
    const seen = [await pull(events)];
    while (seen.at(-1)!.kind !== kind) seen.push(await pull(events));
    return seen;
  };

  const said = (events: readonly ProgramEvent[]): readonly string[] =>
    events.flatMap((event) =>
      event.kind === "text-delta" ? [event.text] : [],
    );

  test("a carry-on once the turn has reached its pause lets the turn end", async () => {
    const program = fake(fakeWorld(FAKE_START), NONE);
    const opened = await launched(program, plan(null));
    program.play(PAUSED);
    await opened.running.deliver(prompt("Take your time."));
    const before = await pulledUntil(opened, "item-closed");
    const waiting = opened.events.next();
    const heldAtPause = !(await settled(waiting));
    program.carryOn();
    const first = await waiting;
    const rest = await pulledUntil(opened, "turn-ended");

    expect([said(before), heldAtPause, said([first.value!, ...rest])]).toEqual([
      ["before"],
      true,
      ["after"],
    ]);
  });

  test("a carry-on in a turn that has not reached its pause yet is kept for that pause", async () => {
    const program = fake(fakeWorld(FAKE_START), NONE);
    const opened = await launched(program, plan(null));
    program.play(PAUSED);
    await opened.running.deliver(prompt("Take your time."));
    await pulledUntil(opened, "turn-started");
    program.carryOn();

    expect(said(await pulledUntil(opened, "turn-ended"))).toEqual([
      "before",
      "after",
    ]);
  });

  test("a carry-on while a second conversation is idle leaves that conversation's later pause holding", async () => {
    const program = fake(fakeWorld(FAKE_START), NONE);
    const busy = await launched(program, plan(null));
    const idle = await launched(program, plan(null));
    await pulledUntil(idle, "resumable");
    program.play(PAUSED);
    await busy.running.deliver(prompt("Take your time."));
    await pulledUntil(busy, "turn-started");
    program.carryOn();
    const carried = said(await pulledUntil(busy, "turn-ended"));
    program.play(PAUSED);
    await idle.running.deliver(prompt("Take yours too."));
    const before = await pulledUntil(idle, "item-closed");
    const heldAtPause = !(await settled(idle.events.next()));

    expect([carried, said(before), heldAtPause]).toEqual([
      ["before", "after"],
      ["before"],
      true,
    ]);
  });

  test("a carry-on before a compaction reaches its pause is not kept for it", async () => {
    const program = fake(fakeWorld(FAKE_START), { ...NONE, compact: true });
    const opened = await launched(program, plan(null));
    await pulledUntil(opened, "resumable");
    await opened.running.compact(null);
    program.carryOn();
    await pulledUntil(opened, "compacting");

    expect(await settled(opened.events.next())).toBe(false);
  });
});
