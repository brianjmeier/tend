import { describe, expect, test } from "bun:test";
import { done, refused } from "../../../../packages/tend/src/answers";
import { NO_SIGNS } from "../../../../packages/programs/src/spent";
import { FOUR_IMAGES } from "../../../../packages/programs/src/attachments";
import { attached, type Attached } from "../attached/index";

import {
  TEND_HAND,
  CallId,
  type AnswerPick,
  isParkedSay,
  ModelId,
  ProgramName,
  RegionId,
  SayId,
  TendyId,
  UploadId,
  type Hand,
  type KeptFile,
  type LiveLine,
  type QueuedSay,
  type SayWaits,
  type TurnEdge,
} from "../../../../packages/protocol/src/index";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import {
  fakeProgram,
  type FakeProgram,
  noJudge,
} from "../../../../packages/programs/src/fake";
import {
  askedId,
  CONVERSATION_HANDED,
  CredentialName,
  gated,
  itemRef,
  NONE,
  nothingToPick,
  STOP_GRACE_MS,
  type Capabilities,
  type LaunchPlan,
  type ProgramEvent,
  type Route,
  type Running,
  type TurnEvent,
} from "../../../../packages/programs/src/index";
import { localMachine, type Files } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type Script,
} from "../../../../packages/world/src/fake";
import {
  CLOSES,
  HISTORY_FILE,
  NO_NOTICE,
  OPENS,
  type HandOffWhy,
} from "./hand-off";
import { readHeld, writeHeld } from "./held";
import {
  handoffs,
  handoffExpected,
  type Handoff,
} from "./test-support/handoff";
import { explore, initial, step, type Input } from "./test-support/stop-model";
import {
  BACK_CUT,
  BACK_NOT_YOURS,
  CARRY_ON_AFTER_MOVE,
  CONTINUE_WORDS,
  BACK_UNSETTLED,
  BACK_WORDS_WAIT,
  HANDED_BEFORE_RESTART,
  NEVER_READ,
  NO_LONGER_QUEUED,
  NOT_SAID_THERE,
  SAYS_KEPT,
  STALL_SILENCE_MS,
  noLongerAsked,
  conversations,
  routeNamesOf,
  type Conversation,
  type Conversations,
  type Delivery,
  type Ender,
  type Launcher,
  type TurnRow,
} from "./index";
import { DRAFT_FILE, SENT_BYTES, SENT_KEPT } from "./draft";
import { followed } from "./live";
import { KEPT_BYTES } from "./caps";
import { RESTS_AFTER_MS } from "./resting";
import { rowLine, type WholeRead } from "./transcript";

const BUILDER = TendyId.spelled("t-builder");
const UNDER = "/tend/turns";
const HELPER = "/opt/tend/helper";
const PERSON: Hand = { kind: "person" };
const PEER: Hand = { kind: "tendy", tendy: TendyId.spelled("t-peer") };
const STEERS: Capabilities = { ...NONE, steer: true };
const COMPACTS: Capabilities = { ...NONE, compact: true };
const QUEUES: Capabilities = { ...NONE, queue: true };
const ON_FAKE: Route = {
  program: ProgramName.spelled("fake"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const CLAUDE_CODE = ADAPTERS["claude-code"]
  .make(
    {
      world: fakeWorld(FAKE_START).world,
      homes: "/homes",
      spent: NO_SIGNS,
      judge: noJudge,
    },
    {
      kind: "claude-code",
      name: ProgramName.spelled("claude-code"),
      machine: localMachine(),
      executable: "/bin/claude",
      on: true,
    },
  )
  .can();

const callOf = (tool: string): string =>
  tool === "mcp__tend_00__shelf_put" ? "shelf.put" : tool;

const ends = (code: number): Script => ({
  kind: "ends",
  output: {
    exit: { kind: "code", code },
    stdout: new Uint8Array(),
    stderr: new Uint8Array(),
  },
});

const person = (words: string): Delivery => ({
  by: PERSON,
  words,
  kind: "words",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});
const mail = (words: string): Delivery => ({
  by: PEER,
  words,
  kind: "mail",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});
const wake = (words: string): Delivery => ({
  by: TEND_HAND,
  words,
  kind: "wake",
  id: null,
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});
const say = (words: string, id: string): Delivery => ({
  reminder: null,
  by: PERSON,
  words,
  kind: "words",
  id: SayId.spelled(id),
  goes: "now",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});
const letter = (words: string, id: string): Delivery => ({
  by: PEER,
  words: `Mail from peer (t-peer):\n\n${words}`,
  kind: "mail",
  id: SayId.spelled(id),
  goes: "now",
  files: [],
  pointed: [],
  letter: { words, about: { kind: "nothing" } },
  pressed: null,
  from: "here",
  seen: null,
});
const sayAfter = (words: string, id: string): Delivery => ({
  reminder: null,
  by: PERSON,
  words,
  kind: "words",
  id: SayId.spelled(id),
  goes: "after",
  files: [],
  pointed: [],
  letter: null,
  pressed: null,
  from: "here",
  seen: null,
});

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const until = async (done: () => boolean): Promise<void> => {
  for (let tick = 0; tick < 100 && !done(); tick += 1) await settle();
};

const plan = (n: number, can: Capabilities): LaunchPlan => ({
  cwd: "/work/hours",
  folder: `/tend/runs/${n}`,
  guidance: { items: [] },
  skills: [],
  route: {
    program: ProgramName.spelled("fake"),
    credential: { kind: "own" },
    model: null,
    effort: null,
  },
  mcp: { command: HELPER, args: ["mcp"], env: {} },
  hook: gated(can) ? { command: HELPER, args: ["hook"], env: {} } : null,
  resume: null,
  server: "tend_0123456789abcdef",
  withoutMcp: [],
  valuesAt: "/secrets/run-1.env",
  programTools: "all",
  project: null,
});

type Counted = {
  readonly running: Running;
  stops(): number;
  readonly end: AbortController;
};

let runs = 0;

const launched = async (program: FakeProgram): Promise<Counted> => {
  runs += 1;
  const end = new AbortController();
  const launch = await program.launch(plan(runs, program.can()), end.signal);
  if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
  let stops = 0;
  const inner = launch.running;
  return {
    running: {
      deliver: (delivery) => inner.deliver(delivery),
      events: () => inner.events(),
      stop: () => {
        stops += 1;
        return inner.stop();
      },
      answer: (asked, answer) => inner.answer(asked, answer),
      compact: (keep) => inner.compact(keep),
      recheckBackground: () => inner.recheckBackground(),
    },
    stops: () => stops,
    end,
  };
};

type Bench = {
  readonly w: FakeWorld;
  readonly program: FakeProgram;
  readonly kept: Conversations;
  readonly uploads: Attached;
  readonly told: TurnEvent[];
  readonly reported: string[];
  readonly helds: readonly string[];
  readonly endings: (readonly Delivery[])[];
  shutdown(): Promise<void>;
  touches(): number;
  open(
    program: FakeProgram,
  ): Promise<Counted & { readonly conversation: Conversation }>;
  again(): Conversations;
  rows(): Promise<readonly TurnRow[]>;
  edges(): Promise<readonly TurnEdge[]>;
  holdCalls(): void;
  freeCalls(): void;
  launching(launcher: Launcher): void;
};

const bench = (can: Capabilities, files: Files | null): Bench => {
  const w = fakeWorld(FAKE_START);
  const world = files === null ? w.world : { ...w.world, files };
  const life = new AbortController();
  let touches = 0;
  const touched = (): void => {
    touches += 1;
  };
  let launcher: Launcher = async () => "no launcher in this test";
  const launch: Launcher = (tendy, to, handover) =>
    launcher(tendy, to, handover);
  const reported: string[] = [];
  const report = (what: string, error: unknown): void => {
    reported.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  const helds: string[] = [];
  const held = <A>(name: string, work: () => A): A => {
    helds.push(name);
    return work();
  };
  const endings: (readonly Delivery[])[] = [];
  const end: Ender = async (_tendy, waiting) => {
    endings.push(waiting);
  };
  const uploads = attached(world, UNDER);
  const kept = conversations(
    world,
    UNDER,
    uploads,
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: () => false,
      paced: () => false,
      waitsFor: (tendy, why) => `${tendy} ${why}`,
    },
    callOf,
    life.signal,
    touched,
    launch,
    end,
    report,
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    held,
  );
  const told: TurnEvent[] = [];
  void (async () => {
    for await (const { event } of kept.events.subscribe(life.signal))
      told.push(event);
  })();
  w.processes.script(HELPER, ends(0));
  return {
    w,
    program: fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      can,
      w.world,
    ),
    kept,
    uploads,
    told,
    reported,
    helds,
    endings,
    shutdown: () => {
      life.abort();
      return kept.drain();
    },
    touches: () => touches,
    open: async (program) => {
      const counted = await launched(program);
      const conversation = kept.open(
        BUILDER,
        counted.running,
        program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      await settle();
      return { ...counted, conversation };
    },
    again: () =>
      conversations(
        world,
        UNDER,
        attached(world, UNDER),
        async () => null,
        {
          reminded: () => true,
          forking: () => false,
          signedOut: () => false,
          paced: () => false,
          waitsFor: (tendy, why) => `${tendy} ${why}`,
        },
        callOf,
        life.signal,
        touched,
        launch,
        end,
        report,
        () =>
          routeNamesOf(
            (program) => program,
            () => null,
          ),
        held,
      ),
    rows: async () =>
      (await kept.pages(BUILDER).page(null)).rows.flatMap((row) =>
        row.row.kind === "turn" ? [] : [row.row],
      ),
    edges: async () =>
      (await kept.pages(BUILDER).page(null)).rows.flatMap((row) =>
        row.row.kind === "turn" ? [row.row.edge] : [],
      ),
    holdCalls: () => {
      w.processes.script(HELPER, { kind: "runs" });
    },
    freeCalls: () => {
      w.processes.scriptArgs(HELPER, [], ends(0));
    },
    launching: (given) => {
      launcher = given;
    },
  };
};

const modes = (program: FakeProgram) =>
  program.deliveries().map((delivery) => [delivery.mode, delivery.text]);

describe("a conversation's rows come from the one assembler", () => {
  test("the person's words once, a done tool row and the agent's words once", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "call", tool: "mcp__tend_00__shelf_put" },
      { kind: "say", text: "jam is on the shelf" },
    ]);
    expect(await conversation.deliver(person("put jam on the shelf"))).toEqual({
      kind: "started",
    });
    await settle();
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "shelf.put",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "agent", words: "jam is on the shelf", ended: { kind: "whole" } },
    ]);
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("a newer run for the same Tendy closes only what the older one left open, and the older one's end changes nothing", async () => {
    const b = bench(NONE, null);
    const first = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await first.conversation.deliver(person("peek"));
    await settle();
    const second = await b.open(b.program);
    b.program.play([{ kind: "say", text: "still here" }]);
    expect(await second.conversation.deliver(person("again"))).toEqual({
      kind: "started",
    });
    first.end.abort();
    await settle();
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "peek",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "shelf_peek",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "stopped" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "person",
        words: "again",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "still here", ended: { kind: "whole" } },
    ]);
    expect(b.kept.of(BUILDER)).toBe(second.conversation);
    expect(await first.conversation.deliver(person("late"))).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "gone" } },
    });
  });
});

describe("what holds the main thread", () => {
  test("every event a program sends is read inside a span named a program's events", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    await conversation.deliver(person("put jam on the shelf"));
    await settle();
    expect([b.helds.length > 0, [...new Set(b.helds)]]).toEqual([
      true,
      ["a program's events"],
    ]);
  });
});

describe("what the roster reads", () => {
  test("said is the newest closed agent row's words, empty before any, and a new reader on the same folder has seen none", async () => {
    const b = bench(NONE, null);
    const before = b.kept.said(BUILDER);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "say", text: "first words" },
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "last words" },
    ]);
    await conversation.deliver(person("talk"));
    await settle();
    expect([before, b.kept.said(BUILDER), b.again().said(BUILDER)]).toEqual([
      "",
      "last words",
      "",
    ]);
  });

  test("every row written and every change of state is told, so the data stream moves", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    const quiet = b.touches();
    await conversation.deliver(person("start"));
    await settle();
    const working = b.touches();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "working",
      silentFor: null,
    });
    b.freeCalls();
    await settle();
    const idle = b.touches();
    expect(conversation.state()).toEqual({ kind: "idle" });
    await conversation.note("a note", null);
    expect([working > quiet, idle > working, b.touches() > idle]).toEqual([
      true,
      true,
      true,
    ]);
  });
});

describe("deliveries go in the way the program can take them", () => {
  const during = async (can: Capabilities) => {
    const b = bench(can, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    expect(await conversation.deliver(person("first"))).toEqual({
      kind: "started",
    });
    await settle();
    return {
      b,
      conversation,
      answer: await conversation.deliver(person("and also this")),
    };
  };

  test("during a turn, words steer a program that steers, and show once (R-664)", async () => {
    const { b, answer } = await during(STEERS);
    expect(answer).toEqual({ kind: "steered" });
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["steer", "and also this"],
    ]);
    expect((await b.rows()).filter((row) => row.kind === "person")).toEqual([
      {
        kind: "person",
        words: "first",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "and also this",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("during a turn, words queue in a program that only queues", async () => {
    const { b, answer } = await during(QUEUES);
    expect(answer).toEqual({ kind: "queued" });
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["queue", "and also this"],
    ]);
  });

  const sight = (title: string): Delivery => ({
    by: TEND_HAND,
    words: `screen ${title}`,
    kind: "mail",
    id: null,
    goes: "after",
    files: [],
    pointed: [],
    letter: null,
    pressed: null,
    from: "here",
    seen: { app: "Terminal", title, text: "error" },
  });

  test("a newer sight of the screen replaces one still waiting, so the program never works through stale sights, and the person's words waiting stay", async () => {
    const { b } = await during(NONE);
    const conversation = b.kept.of(BUILDER)!;
    await conversation.deliver(sight("one"));
    await conversation.deliver(sight("two"));
    b.freeCalls();
    await until(() => b.program.deliveries().length === 3);
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["prompt", "and also this"],
      ["prompt", "screen two"],
    ]);
  });

  const spokenAt = (id: string, said: string, title: string): Delivery => ({
    ...person(`${said} beside ${title}`),
    id: SayId.spelled(id),
    letter: { words: said, about: { kind: "nothing" } },
    seen: { app: "Terminal", title, text: "error" },
  });

  test("once the person takes an app back, what waits of the screen goes: a sight leaves the queue, and their words stay without what was beside them", async () => {
    const { b } = await during(NONE);
    const conversation = b.kept.of(BUILDER)!;
    await conversation.deliver(spokenAt("say-one", "why?", "one"));
    await conversation.deliver(sight("two"));
    await conversation.forgetScreen();
    b.freeCalls();
    await until(() => b.program.deliveries().length === 3);
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["prompt", "and also this"],
      ["prompt", "why?"],
    ]);
    expect(JSON.stringify(await b.rows())).not.toContain('"screen"');
  });

  test("the person's spoken words waiting with what their screen showed are never dropped for a newer sight, show as their words alone, and come back as them", async () => {
    const { b } = await during(NONE);
    const conversation = b.kept.of(BUILDER)!;
    const stop = new AbortController();
    const shown = following(b.kept, stop.signal);
    await conversation.deliver(sight("before"));
    await conversation.deliver(spokenAt("say-one", "why?", "one"));
    await conversation.deliver(spokenAt("say-two", "and that?", "two"));
    await conversation.deliver(sight("after"));
    await settle();
    stop.abort();
    expect(
      queuesIn(shown)
        .at(-1)
        ?.map(({ from, words }) => [from.kind, words]),
    ).toEqual([
      ["person", "why?"],
      ["person", "and that?"],
    ]);
    expect(
      await conversation.withdraw(SayId.spelled("say-two"), "here"),
    ).toMatchObject({ kind: "taken", words: "and that?" });
    b.freeCalls();
    await until(() => b.program.deliveries().length === 4);
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["prompt", "and also this"],
      ["prompt", "why? beside one"],
      ["prompt", "screen after"],
    ]);
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person" || row.kind === "screen")
        .slice(-3, -1),
    ).toEqual([
      expect.objectContaining({ kind: "person", words: "why?" }),
      {
        kind: "screen",
        app: "Terminal",
        title: "one",
        text: "error",
        files: [],
      },
    ]);
  });

  test("spoken words that steer a turn show with their screen once the program reads them", async () => {
    const { b } = await during(STEERS);
    const conversation = b.kept.of(BUILDER)!;
    await conversation.deliver(spokenAt("say-one", "why?", "one"));
    b.freeCalls();
    await settle();
    expect(
      (await b.rows()).flatMap((row) =>
        row.kind === "person"
          ? [row.words]
          : row.kind === "screen"
            ? [row.title]
            : [],
      ),
    ).toEqual(["first", "and also this", "why?", "one"]);
  });

  test("during a turn, a program that does neither gets the words as its next turn, shown once", async () => {
    const { b, answer, conversation } = await during(NONE);
    expect(answer).toEqual({ kind: "queued" });
    expect(modes(b.program)).toEqual([["prompt", "first"]]);
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["prompt", "and also this"],
    ]);
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "first",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "shelf_peek",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      {
        kind: "person",
        words: "and also this",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("A Claude Code turn with a background agent running stays open, and a message sent meanwhile goes in as a steer", async () => {
    const b = bench(CLAUDE_CODE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "agent", name: "helper" }]);
    await conversation.deliver(person("look into it"));
    await settle();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "working",
      silentFor: null,
    });
    expect(await conversation.deliver(person("meanwhile"))).toEqual({
      kind: "steered",
    });
    await settle();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "working",
      silentFor: null,
    });
    b.program.report("helper");
    await settle();
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "look into it",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "person",
        words: "meanwhile",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "helper",
        called: { kind: "agent" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "done" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
    ]);
  });
});

describe("a turn gone quiet", () => {
  test("takes whoever's words reach it, words already waiting first, and a turn the person stopped holds them for the person", async () => {
    const b = bench(NONE, null);
    b.holdCalls();
    const first = await b.open(b.program);
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await first.conversation.deliver(person("start"));
    expect(await first.conversation.deliver(mail("waiting one"))).toEqual({
      kind: "queued",
    });
    expect(await first.conversation.rest(TEND_HAND)).toEqual([
      mail("waiting one"),
    ]);

    const steering = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    const { conversation } = await b.open(steering);
    steering.play([{ kind: "call", tool: "shelf_peek" }]);
    expect(await conversation.deliver(person("waiting two"))).toEqual({
      kind: "queued",
    });
    const told = ["prompt", "waiting one"];
    expect(modes(steering)).toEqual([told]);
    await settle();
    b.w.clock.advance(STALL_SILENCE_MS);
    await settle();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "working",
      silentFor: STALL_SILENCE_MS,
    });
    expect(modes(steering)).toEqual([told, ["steer", "waiting two"]]);
    expect(await conversation.deliver(mail("over to you"))).toEqual({
      kind: "steered",
    });
    const stopped = conversation.stop(PERSON);
    b.freeCalls();
    expect(await stopped).toEqual({
      withdrawn: [{ words: "waiting two", files: [] }],
    });
    expect(await conversation.deliver(mail("too late"))).toEqual({
      kind: "held",
      why: "stopped",
    });
    expect(steering.deliveries().length).toBe(3);
  });
});

describe("stop", () => {
  test("sends the interrupt before any other await and answers at once with the person's words taken back", async () => {
    const b = bench(NONE, null);
    const { conversation, stops } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    await conversation.deliver(person("taken back"));
    await conversation.deliver(mail("kept"));
    const answer = conversation.stop(PERSON);
    expect(stops()).toBe(1);
    expect(await answer).toEqual({
      withdrawn: [{ words: "taken back", files: [] }],
    });
    b.freeCalls();
    await settle();
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect((await b.rows()).at(-1)).toEqual({
      kind: "note",
      words: "Stopped.",
      detail: null,
    });
    expect(modes(b.program)).toEqual([["prompt", "start"]]);
    await conversation.resume(PERSON);
    expect(modes(b.program)).toEqual([
      ["prompt", "start"],
      ["prompt", "kept"],
    ]);
  });

  test("a stopped turn reads as working until its Stopped note is written, so whoever sees it idle reads the note", async () => {
    const base = fakeWorld(FAKE_START);
    const whileWriting: string[] = [];
    let read: () => string = () => "not open";
    const files: Files = {
      ...base.files,
      appendPrivate: async (path, bytes) => {
        if (new TextDecoder().decode(bytes).includes("Stopped."))
          whileWriting.push(read());
        await base.files.appendPrivate(path, bytes);
      },
    };
    const b = bench(NONE, files);
    const { conversation } = await b.open(b.program);
    read = () => conversation.state().kind;
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    await conversation.stop(PERSON);
    b.freeCalls();
    await settle();
    expect([whileWriting, conversation.state()]).toEqual([
      ["working"],
      { kind: "idle" },
    ]);
  });

  test("Stop before delivery takes back the words without starting a turn", async () => {
    const b = bench(NONE, null);
    const { conversation, stops } = await b.open(b.program);
    const delivered = conversation.deliver(person("start"));
    const stopped = conversation.stop(PERSON);
    expect(await stopped).toEqual({
      withdrawn: [{ words: "start", files: [] }],
    });
    expect(await delivered).toEqual({ kind: "queued" });
    expect(stops()).toBe(1);
    expect(modes(b.program)).toEqual([]);
    expect(await b.edges()).toEqual([]);
    expect(await b.rows()).toEqual([]);
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("a stop during word delivery stops the turn those words start", async () => {
    const b = bench(NONE, null);
    const { running, stops } = await launched(b.program);
    const accepted = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const conversation = b.kept.open(
      BUILDER,
      {
        ...running,
        deliver: async (input) => {
          const answer = await running.deliver(input);
          accepted.resolve();
          await release.promise;
          return answer;
        },
      },
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    b.program.play([{ kind: "say", text: "never said" }]);
    const delivered = conversation.deliver(person("start"));
    await accepted.promise;
    const stopped = conversation.stop(PERSON);
    release.resolve();
    expect(await stopped).toEqual({ withdrawn: [] });
    expect(await delivered).toEqual({ kind: "started" });
    await settle();
    expect(stops()).toBe(2);
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "start",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "note", words: "Stopped.", detail: null },
    ]);
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("a conversation opens at once while its program has yet to accept the words given to it", async () => {
    const b = bench(NONE, null);
    const { running } = await launched(b.program);
    const accepted = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const conversation = b.kept.open(
      BUILDER,
      {
        ...running,
        deliver: async (input) => {
          accepted.resolve();
          await release.promise;
          return running.deliver(input);
        },
      },
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    const delivered = conversation.deliver(person("start"));
    await accepted.promise;
    const seen: string[] = [];
    const life = new AbortController();
    const opening = b.kept
      .live(BUILDER)(null, life.signal)
      .then(([stand]) => seen.push(stand?.kind ?? "nothing"));
    await settle();
    const shown = [...seen];
    release.resolve();
    await delivered;
    await opening;
    life.abort();
    expect(shown).toEqual(["stand"]);
  });

  test("a stop of a turn its program has ended, held open only by a helper agent, puts it to rest at once and not after the grace", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await conversation.deliver(person("start"));
    await settle();
    const before = conversation.state().kind;
    expect(await conversation.stop(PERSON)).toEqual({ withdrawn: [] });
    await settle();
    expect([before, conversation.state(), (await b.rows()).at(-1)]).toEqual([
      "working",
      { kind: "idle" },
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("a stop of a turn still running with a helper agent open puts it to rest when its program ends the turn, not after the grace", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([
      { kind: "agent", name: "helper" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await conversation.deliver(person("start"));
    await settle();
    expect(await conversation.stop(PERSON)).toEqual({ withdrawn: [] });
    b.freeCalls();
    await settle();
    expect([conversation.state(), (await b.rows()).at(-1)]).toEqual([
      { kind: "idle" },
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("words sent into a turn held open only by a helper begin a turn of the program again: the person's Stop that its program missed ends the turn at once with Stopped once, and Tend ends the program at the grace", async () => {
    const b = bench(NONE, null);
    const counted = await launched(b.program);
    let missed = false;
    let stops = 0;
    const running: Running = {
      ...counted.running,
      stop: () => {
        stops += 1;
        if (!missed) return counted.running.stop();
        missed = false;
        return Promise.resolve({ kind: "nothing-running" });
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      running,
      b.program.can(),
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await conversation.deliver(person("start"));
    await settle();
    b.holdCalls();
    b.program.play([
      { kind: "say", text: "more of it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    await conversation.deliver(mail("more"));
    await settle();
    missed = true;
    await conversation.stop(PERSON);
    const atThePress = [conversation.state().kind, stops, b.endings.length];
    b.w.clock.advance(STOP_GRACE_MS);
    for (let turns = 0; turns < 5; turns += 1) await settle();
    const rows = await b.rows();
    expect([
      atThePress,
      conversation.state(),
      stops,
      b.endings.length,
      rows.filter((row) => row.kind === "note").length,
      rows.at(-1),
    ]).toEqual([
      ["idle", 1, 0],
      { kind: "idle" },
      1,
      1,
      1,
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("words sent into a turn held open only by a helper begin a turn of the program again: a stop by Tend that its program missed waits for the grace, stops it again and writes Stopped once", async () => {
    const b = bench(NONE, null);
    const counted = await launched(b.program);
    let reading = true;
    let missed = false;
    let stops = 0;
    const freed: (() => void)[] = [];
    const running: Running = {
      ...counted.running,
      stop: () => {
        stops += 1;
        if (!missed) return counted.running.stop();
        missed = false;
        return Promise.resolve({ kind: "nothing-running" });
      },
      events: async function* () {
        for await (const event of counted.running.events()) {
          while (!reading)
            await new Promise<void>((free) => {
              freed.push(free);
            });
          yield event;
        }
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      running,
      b.program.can(),
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await conversation.deliver(person("start"));
    await settle();
    b.holdCalls();
    b.program.play([
      { kind: "say", text: "more of it" },
      { kind: "call", tool: "shelf_peek" },
    ]);
    reading = false;
    await conversation.deliver(mail("more"));
    missed = true;
    await conversation.stop(TEND_HAND);
    await settle();
    reading = true;
    for (const free of freed.splice(0)) free();
    for (let turns = 0; turns < 5; turns += 1) await settle();
    const before = [conversation.state().kind, stops];
    b.w.clock.advance(STOP_GRACE_MS);
    for (let turns = 0; turns < 5; turns += 1) await settle();
    const rows = await b.rows();
    expect([
      before,
      conversation.state(),
      stops,
      rows.filter((row) => row.kind === "note").length,
      rows.at(-1),
    ]).toEqual([
      ["working", 1],
      { kind: "idle" },
      2,
      1,
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("a failed interrupt acknowledgement still ends the turn for the person at once, and the program is ended at the grace, with nothing waiting", async () => {
    const b = bench(NONE, null);
    const { conversation, stops } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    b.program.refuseStop("busy elsewhere");
    expect(await conversation.stop(PERSON)).toEqual({ withdrawn: [] });
    expect([conversation.state(), b.endings.length]).toEqual([
      { kind: "idle" },
      0,
    ]);
    b.w.clock.advance(STOP_GRACE_MS);
    await settle();
    expect([stops(), b.endings]).toEqual([1, [[]]]);
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "start",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "tool",
        tool: "shelf_peek",
        called: { kind: "tend" },
        input: { kind: "unsaid" },
        output: "",
        outcome: { kind: "stopped" },
        cut: { kind: "whole" },
        edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
      },
      { kind: "note", words: "Stopped.", detail: null },
    ]);
  });

  test("the person's Stop while the program compacts by itself leaves the Tendy idle and not compacting, the cost line counts the stopped turn, and the next words run", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    for (const event of [
      { kind: "turn-started" },
      { kind: "compacting" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    await conversation.stop(PERSON);
    const atThePress = conversation.state();
    const COST = [{ id: "cost", label: "cost", value: "$0.04", gauge: null }];
    for (const event of [
      { kind: "context-reset", summary: null },
      { kind: "facts", facts: COST },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    expect([
      atThePress,
      conversation.state(),
      b.kept.facts(BUILDER, ON_FAKE),
      await conversation.deliver(person("go on")),
    ]).toEqual([{ kind: "idle" }, { kind: "idle" }, COST, { kind: "started" }]);
  });

  test("an ask open at the person's Stop is taken back from the person's asks", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const id = askedId("ask-1");
    for (const event of [
      { kind: "turn-started" },
      { kind: "asked", asked: nothingToPick(id, "Go on?") },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    await conversation.stop(PERSON);
    fed.feed({ kind: "ask-taken-back", id, because: "stopped" });
    await settle();
    await settle();
    expect(
      b.told
        .filter(
          (event) => event.kind === "asked" || event.kind === "ask-taken-back",
        )
        .map((event) => event.kind),
    ).toEqual(["asked", "ask-taken-back"]);
  });

  test("a helper agent at work inside the run the person stopped draws nothing after Stopped., and the turn ends at the press", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const helper = itemRef("helper");
    const found = itemRef("found");
    for (const event of [
      { kind: "turn-started" },
      {
        kind: "item-opened",
        item: helper,
        what: { kind: "agent", name: "helper" },
      },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    await conversation.stop(PERSON);
    const atThePress = conversation.state();
    const late: readonly ProgramEvent[] = [
      { kind: "item-opened", item: found, what: { kind: "message" } },
      { kind: "text-delta", item: found, text: "the helper's finding" },
      { kind: "item-closed", item: found, outcome: { kind: "done" } },
      { kind: "item-closed", item: helper, outcome: { kind: "done" } },
      { kind: "turn-ended" },
    ];
    for (const event of late) fed.feed(event);
    await settle();
    await settle();
    const rows = await b.rows();
    expect([
      atThePress,
      rows.at(-1),
      rows.some((row) => JSON.stringify(row).includes("the helper's finding")),
    ]).toEqual([
      { kind: "idle" },
      { kind: "note", words: "Stopped.", detail: null },
      false,
    ]);
  });

  test("only the person's Stop holds later turns; Tend's stop ends the turn and holds nothing", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    expect(await b.kept.events.stop(BUILDER, TEND_HAND)).toBeNull();
    b.freeCalls();
    await settle();
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect(await conversation.deliver(mail("after Tend's stop"))).toEqual({
      kind: "started",
    });
    await settle();
    await conversation.stop(PERSON);
    expect(await conversation.deliver(mail("after the person's Stop"))).toEqual(
      { kind: "held", why: "stopped" },
    );
    expect(await conversation.deliver(person("go on"))).toEqual({
      kind: "queued",
    });
    expect(modes(b.program).map(([, text]) => text)).toEqual([
      "start",
      "after Tend's stop",
      "after the person's Stop",
    ]);
  });
});

describe("rest and restart", () => {
  test("rest hands back every word oldest first, refuses later words, and a restart takes on the words, the Stop and the notice", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    await conversation.stop(PERSON);
    await conversation.notify("the brief moved");
    expect(await conversation.deliver(mail("two"))).toEqual({
      kind: "held",
      why: "stopped",
    });
    expect(await conversation.deliver(mail("three"))).toEqual({
      kind: "held",
      why: "stopped",
    });
    expect(await conversation.rest(PERSON)).toEqual([
      mail("two"),
      mail("three"),
    ]);
    expect(await conversation.deliver(mail("four"))).toMatchObject({
      kind: "refused",
      refusal: { kind: { kind: "gone" } },
    });
    expect(b.kept.of(BUILDER)).toBeNull();

    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    expect(await next.deliver(wake("wake up"))).toEqual({
      kind: "held",
      why: "stopped",
    });
    expect(await next.deliver(person("go"))).toEqual({ kind: "queued" });
    expect(modes(program)).toEqual([["prompt", "the brief moved\n\ntwo"]]);
  });
});

describe("notices, wakes and notes", () => {
  test("a change before launch survives a restart and a refused change adds no notice", async () => {
    const b = bench(NONE, null);
    await b.kept.whileReleased(BUILDER, "on tea", async () =>
      done("on", "tea"),
    );
    await b.kept.whileReleased(BUILDER, "on jam", async () =>
      refused("denied", "not moved"),
    );
    const restarted = b.again();
    const { running } = await launched(b.program);
    const next = restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    await next.deliver(person("carry on"));
    expect(modes(b.program)).toEqual([["prompt", "on tea\n\ncarry on"]]);
  });

  test("a role notice and a worktree change both reach the next prompt", async () => {
    const b = bench(NONE, null);
    await b.kept.whileReleased(BUILDER, "now on tea", async () =>
      done("on", "tea"),
    );
    await b.kept.notify(BUILDER, "Your role changed.");
    const { conversation } = await b.open(b.program);
    await conversation.deliver(person("continue"));
    expect(modes(b.program)).toEqual([
      ["prompt", "Your role changed.\n\nnow on tea\n\ncontinue"],
    ]);
  });

  test("a change between turns is refused while the program has background work", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await conversation.deliver(person("watch the oven"));
    fed.feed({ kind: "turn-started" });
    fed.feed({ kind: "background", work: "running" });
    fed.feed({ kind: "turn-ended" });
    await settle();
    expect(conversation.background()).toBe("running");
    const answer = await b.kept.whileReleased(BUILDER, "on tea", async () =>
      done("on", "tea"),
    );
    expect(answer.kind).toBe("refused");
  });

  test("a notice never starts a turn or steers, goes first in the next turn as Tend's row, and a later one replaces it", async () => {
    const b = bench(STEERS, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await conversation.notify("first notice");
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([["prompt", "start"]]);
    await conversation.notify("second notice");
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect(await conversation.deliver(person("next"))).toEqual({
      kind: "started",
    });
    expect(modes(b.program)[1]).toEqual(["prompt", "second notice\n\nnext"]);
    expect((await b.rows()).slice(-2)).toEqual([
      {
        kind: "mail",
        from: TEND_HAND,
        words: "second notice",
        about: { kind: "nothing" },
      },
      {
        kind: "person",
        words: "next",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("a wake starts a resting conversation's turn on Tend's words, and a later wake never replaces one not yet read", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    expect(await conversation.deliver(wake("wake one"))).toEqual({
      kind: "started",
    });
    expect(await conversation.deliver(wake("wake two"))).toEqual({
      kind: "queued",
    });
    expect(await conversation.deliver(wake("wake three"))).toEqual({
      kind: "queued",
    });
    b.freeCalls();
    await settle();
    expect(modes(b.program).map(([, text]) => text)).toEqual([
      "wake one",
      "wake two",
      "wake three",
    ]);
    expect((await b.rows())[0]).toEqual({
      kind: "mail",
      from: TEND_HAND,
      words: "wake one",
      about: { kind: "nothing" },
    });
  });

  test("a note is a system row at once and reaches no program", async () => {
    const b = bench(STEERS, null);
    const { conversation } = await b.open(b.program);
    await conversation.note("checked out the branch", { branch: "ferns/jam" });
    expect(await b.rows()).toEqual([
      {
        kind: "note",
        words: "checked out the branch",
        detail: { branch: "ferns/jam" },
      },
    ]);
    expect(b.program.deliveries()).toEqual([]);
  });

  test("a note written to a Tendy with no conversation open lands after what its resting conversation wrote, and is told", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    const resting = conversation.rest(PERSON);
    const touches = b.touches();
    await b.kept.note(BUILDER, "Started over.");
    await resting;
    expect([
      b.kept.of(BUILDER),
      (await b.rows()).slice(-2),
      b.touches() > touches,
    ]).toEqual([
      null,
      [
        { kind: "note", words: "Stopped.", detail: null },
        { kind: "note", words: "Started over.", detail: null },
      ],
      true,
    ]);
    expect(
      (await b.again().pages(BUILDER).page(null)).rows.map((one) => [
        one.n,
        one.row.kind,
      ]),
    ).toEqual([
      [0, "turn"],
      [1, "person"],
      [2, "tool"],
      [3, "note"],
      [4, "turn"],
      [5, "note"],
    ]);
  });
});

describe("replaying answers", () => {
  const PATH = `${UNDER}/${BUILDER}/rows.ndjson`;
  const at = new Date(FAKE_START).toISOString();
  const earlier = new Date(FAKE_START - 1).toISOString();
  const pick = (ask: string): AnswerPick => ({
    line: "yes",
    how: {
      kind: "answered",
      from: "here",
      ask: CallId.spelled(ask),
      context: "Review",
      question: "Ready?",
      options: [],
      picked: ["yes"],
      words: "",
      page: { kind: "none" },
    },
  });

  test("a hidden answer to any one question still covers the whole group, even on older person rows", async () => {
    const b = bench(NONE, null);
    const first = pick("ask-1");
    const second = pick("ask-2");
    const fresh = pick("ask-3");
    const old = rowLine(at, {
      kind: "person",
      words: first.line,
      id: null,
      files: [],
      pointed: [],
      how: first.how,
    }).replace('"answered"', '"\\u0061nswered"');
    const answer = rowLine(at, { kind: "answer", picks: [second] });
    const back = rowLine(at, { kind: "wentBack", before: 0 });
    await b.w.files.writePrivate(
      PATH,
      new TextEncoder().encode(old + answer + back),
    );
    const pages = b.kept.pages(BUILDER);
    await b.kept.picked(BUILDER, [fresh, first], at);
    await b.kept.picked(BUILDER, [fresh, second], at);
    await b.kept.picked(BUILDER, [fresh], earlier);
    expect(await pages.mark()).toBe(3);
    await Promise.all([
      b.kept.picked(BUILDER, [fresh], at),
      b.kept.picked(BUILDER, [fresh], at),
    ]);
    b.w.clock.advance(RESTS_AFTER_MS);
    await b.kept.picked(BUILDER, [fresh], at);
    await b.again().picked(BUILDER, [fresh], at);
    expect(new TextDecoder().decode(await b.w.files.read(PATH))).toBe(
      old + answer + back + rowLine(at, { kind: "answer", picks: [fresh] }),
    );
  });

  test("only a valid, strictly newer mark prevents a fresh answer", async () => {
    for (const mark of ["wentBack", "startedOver"] as const) {
      const b = bench(NONE, null);
      const saved = rowLine(
        at,
        mark === "wentBack" ? { kind: mark, before: 0 } : { kind: mark },
      ).replace('"kind":', '"kind" : ');
      const escaped = saved.replace(mark, mark.replace("t", "\\u0074"));
      await b.w.files.writePrivate(
        PATH,
        new TextEncoder().encode(
          escaped +
            rowLine("invalid", { kind: "startedOver" }) +
            rowLine(new Date(FAKE_START + 1).toISOString(), {
              kind: "note",
              words: '"startedOver"',
              detail: { kind: "wentBack" },
            }),
        ),
      );
      await b.kept.picked(BUILDER, [pick("ask-1")], earlier);
      expect(await b.kept.pages(BUILDER).mark()).toBe(3);
      await b.kept.picked(BUILDER, [pick("ask-2")], at);
      expect(await b.kept.pages(BUILDER).mark()).toBe(4);
    }
  });
});

describe("pages", () => {
  test("a resting Tendy's 5,000 rows page newest first with no conversation open, reading the file once", async () => {
    const at = new Date(FAKE_START).toISOString();
    const seeding = fakeWorld(FAKE_START);
    await seeding.files.writePrivate(
      `${UNDER}/${BUILDER}/rows.ndjson`,
      new TextEncoder().encode(
        Array.from({ length: 5000 }, (_, n) =>
          rowLine(at, {
            kind: "agent",
            words: `row ${n}`,
            ended: { kind: "whole" },
          }),
        ).join(""),
      ),
    );
    let reads = 0;
    const files: Files = {
      ...seeding.files,
      read: (path) => {
        reads += 1;
        return seeding.files.read(path);
      },
    };
    const b = bench(NONE, files);
    const pages = b.kept.pages(BUILDER);
    const newest = await pages.page(null);
    expect(newest.rows.at(-1)?.row).toEqual({
      kind: "agent",
      words: "row 4999",
      ended: { kind: "whole" },
    });
    if (newest.older === null) throw new Error("no older page");
    expect((await pages.page(newest.older)).rows[0]?.n).toBe(4900);
    expect(reads).toBe(1);
  });

  const seededRows = async () => {
    const seeding = fakeWorld(FAKE_START);
    await seeding.files.writePrivate(
      `${UNDER}/${BUILDER}/rows.ndjson`,
      new TextEncoder().encode(
        rowLine(new Date(FAKE_START).toISOString(), {
          kind: "note",
          words: "seeded",
          detail: null,
        }),
      ),
    );
    let reads = 0;
    const b = bench(NONE, {
      ...seeding.files,
      read: (path) => {
        if (path.endsWith("rows.ndjson")) reads += 1;
        return seeding.files.read(path);
      },
    });
    return { b, reads: () => reads };
  };

  test("rows nobody used for a while are let go and read again at the next use, and an idle daemon keeps no timer for them", async () => {
    const { b, reads } = await seededRows();
    const pages = b.kept.pages(BUILDER);
    const page = await pages.page(null);
    b.w.clock.advance(RESTS_AFTER_MS);
    expect([b.w.clock.pending(), reads()]).toEqual([[], 1]);
    expect(await pages.page(null)).toEqual(page);
    expect(reads()).toBe(2);
  });

  test("a conversation written every few minutes for a day is read from its file once", async () => {
    const { b, reads } = await seededRows();
    const everyMs = 9 * 60_000;
    const day = (24 * 60 * 60_000) / everyMs;
    for (let note = 0; note < day; note += 1) {
      await b.kept.note(BUILDER, `note ${note}`);
      b.w.clock.advance(everyMs);
    }
    expect(await b.kept.pages(BUILDER).mark()).toBe(day + 1);
    expect(reads()).toBe(1);
  });

  test("a window left open on a quiet conversation does not keep its rows, and still hears the next one", async () => {
    const { b, reads } = await seededRows();
    const life = new AbortController();
    const next = b.kept.live(BUILDER);
    const [stand] = await next(null, life.signal);
    if (stand?.kind !== "stand") throw new Error("no stand");
    const waiting = next({ epoch: stand.epoch, n: stand.n }, life.signal);
    b.w.clock.advance(RESTS_AFTER_MS);
    expect([b.w.clock.pending(), reads()]).toEqual([[], 1]);
    await b.kept.note(BUILDER, "said later");
    expect(await waiting).toMatchObject([
      { kind: "change", change: { kind: "row", row: { n: 1 } } },
    ]);
    expect(reads()).toBe(2);
  });

  test("a forgotten conversation and a stopped daemon leave no timer behind", async () => {
    const { b } = await seededRows();
    await b.kept.pages(BUILDER).page(null);
    expect(b.w.clock.pending()).toHaveLength(1);
    await b.kept.forget(BUILDER);
    expect(b.w.clock.pending()).toEqual([]);
    await b.kept.note(BUILDER, "a new one");
    expect(b.w.clock.pending()).toHaveLength(1);
    await b.shutdown();
    expect(b.w.clock.pending()).toEqual([]);
  });

  test("a page read during a burst of 1,000 rows answers without waiting for the burst", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play(
      Array.from(
        { length: 1000 },
        (_, n) => ({ kind: "say", text: `said ${n}` }) as const,
      ),
    );
    await conversation.deliver(person("talk"));
    const page = await conversation.page(null);
    expect(b.told.some((event) => event.kind === "ended")).toBe(false);
    expect(page.rows.length).toBeLessThan(50);
    while (!b.told.some((event) => event.kind === "ended")) await settle();
    expect(
      (await conversation.page(null)).rows
        .filter((row) => row.row.kind !== "turn")
        .at(-1)?.row,
    ).toEqual({ kind: "agent", words: "said 999", ended: { kind: "whole" } });
  });

  test("a long conversation keeps one folder across runs (R-633), and a new reader pages them all", async () => {
    const b = bench(NONE, null);
    const first = await b.open(b.program);
    b.program.play([{ kind: "say", text: "one" }]);
    await first.conversation.deliver(person("a"));
    await settle();
    await first.conversation.rest(TEND_HAND);
    const second = await b.open(b.program);
    b.program.play([{ kind: "say", text: "two" }]);
    await second.conversation.deliver(person("b"));
    await settle();
    expect(
      (await b.again().pages(BUILDER).page(null)).rows.flatMap((row) =>
        row.row.kind === "turn" ? [] : [row.row],
      ),
    ).toEqual([
      {
        kind: "person",
        words: "a",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "one", ended: { kind: "whole" } },
      {
        kind: "person",
        words: "b",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "two", ended: { kind: "whole" } },
    ]);
    expect(await b.again().pages(BUILDER).personLines()).toEqual([
      {
        line: "a",
        answered: null,
        at: new Date(FAKE_START).toISOString(),
        how: { kind: "typed", from: "here" },
      },
      {
        line: "b",
        answered: "one",
        at: new Date(FAKE_START).toISOString(),
        how: { kind: "typed", from: "here" },
      },
    ]);
  });
});

describe("a question its program asks", () => {
  test("is told with its id, an answer goes to the running program once, and once the conversation rests an answer is refused in words and never reaches a program", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    await conversation.deliver(person("ask the person whether to go on"));
    await settle();
    const asked = b.told.flatMap((event) =>
      event.kind === "asked" ? [event.asked.id] : [],
    );
    const taken = await b.kept.answer(BUILDER, asked[0]!, {
      kind: "replies",
      replies: [{ kind: "picked", labels: ["Yes"] }],
    });
    await conversation.deliver(person("ask the person again"));
    await settle();
    const again = b.told.flatMap((event) =>
      event.kind === "asked" ? [event.asked.id] : [],
    )[1]!;
    await conversation.rest(PERSON);
    const rested = await conversation.answer(again, { kind: "dismissed" });
    expect([asked.length, taken, rested]).toEqual([
      1,
      { kind: "taken" },
      noLongerAsked(BUILDER, again),
    ]);
    expect(b.program.answers().map((one) => [one.id, one.answer.kind])).toEqual(
      [[asked[0]!, "replies"]],
    );
  });
});

describe("turn events", () => {
  test("report person-said, started, stalled, working, stopped and ended for the conversation", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("start"));
    await settle();
    b.w.clock.advance(STALL_SILENCE_MS);
    await settle();
    b.freeCalls();
    await settle();
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(mail("again"));
    await b.kept.events.stop(BUILDER, TEND_HAND);
    b.freeCalls();
    await settle();
    expect(
      b.told.map((event) => event.kind).filter((kind) => kind !== "resumable"),
    ).toEqual([
      "person-said",
      "started",
      "stalled",
      "working",
      "ended",
      "started",
      "stopped",
      "ended",
    ]);
    expect(b.told).toContainEqual({ kind: "stopped", by: TEND_HAND });
  });

  test("a turn that ends by itself is told as ended by itself, and one Tend or the person stops is told as stopped", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    await conversation.deliver(person("start"));
    await settle();
    for (const by of [TEND_HAND, PERSON]) {
      b.holdCalls();
      b.program.play([{ kind: "call", tool: "shelf_peek" }]);
      await conversation.deliver(person(`again, until ${by.kind} stops it`));
      await settle();
      await b.kept.events.stop(BUILDER, by);
      b.freeCalls();
      await settle();
    }
    expect(b.told.filter((event) => event.kind === "ended")).toEqual([
      {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ON_FAKE,
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
      {
        kind: "ended",
        of: "work",
        how: "stopped",
        on: ON_FAKE,
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
      {
        kind: "ended",
        of: "work",
        how: "stopped",
        on: ON_FAKE,
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
    ]);
  });

  test("a turn the daemon's stop cuts off is not told as ended: its program dies with the daemon, and the turn was never finished", async () => {
    const w = fakeWorld(FAKE_START);
    const life = new AbortController();
    const kept = conversations(
      w.world,
      UNDER,
      attached(w.world, UNDER),
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      callOf,
      life.signal,
      () => {},
      async () => "no launcher in this test",
      async () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    const told: string[] = [];
    const watching = new AbortController();
    const heard = (async () => {
      for await (const { event } of kept.events.subscribe(watching.signal))
        told.push(event.kind);
    })();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      w.world,
    );
    const run = await launched(program);
    const conversation = kept.open(
      BUILDER,
      run.running,
      program.can(),
      FOUR_IMAGES,
      ON_FAKE,
    );
    program.play([
      { kind: "say", text: "on it" },
      { kind: "agent", name: "helper" },
    ]);
    await conversation.deliver(person("build it"));
    await settle();
    life.abort();
    run.end.abort();
    for (let tries = 0; tries < 20; tries += 1) await settle();
    watching.abort();
    await heard;
    expect(told.filter((kind) => kind !== "resumable")).toEqual([
      "person-said",
      "started",
    ]);
  });
});

describe("stopping conversations", () => {
  test("a failed reply append and its recovery note finish before shutdown, alongside an outstanding draft", async () => {
    const { files } = fakeWorld(FAKE_START).world;
    const reply = Promise.withResolvers<void>();
    const fail = Promise.withResolvers<void>();
    const note = Promise.withResolvers<void>();
    const saveNote = Promise.withResolvers<void>();
    const saveDraft = Promise.withResolvers<void>();
    const b = bench(NONE, {
      ...files,
      appendPrivate: async (path, bytes) => {
        const text = new TextDecoder().decode(bytes);
        if (text.includes('"kind":"agent"')) {
          reply.resolve();
          await fail.promise;
          throw new Error("the disk refused the reply");
        }
        if (text.includes("Tend could not keep part")) {
          note.resolve();
          await saveNote.promise;
        }
        await files.appendPrivate(path, bytes);
      },
      writePrivate: async (path, bytes) => {
        if (path.endsWith(DRAFT_FILE)) await saveDraft.promise;
        await files.writePrivate(path, bytes);
      },
    });
    const { conversation, end } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "on it" }]);
    await conversation.deliver(person("build it"));
    await reply.promise;
    const draft = b.kept.keepDraft(BUILDER, "still typing");
    let done = false;
    const closing = b.shutdown().then(() => {
      done = true;
    });
    await settle();
    expect(done).toBe(false);
    fail.resolve();
    await note.promise;
    await settle();
    expect(done).toBe(false);
    saveNote.resolve();
    await settle();
    expect(done).toBe(false);
    saveDraft.resolve();
    await Promise.all([draft, closing]);
    end.abort();
    const again = b.again();
    expect(await again.draft(BUILDER)).toBe("still typing");
    expect(
      (await again.pages(BUILDER).page(null)).rows.at(-1)?.row,
    ).toMatchObject({
      kind: "note",
      detail: "Error: the disk refused the reply",
    });
  });

  test("a reply being saved keeps shutdown waiting, while a late end of the stream writes nothing", async () => {
    const { files } = fakeWorld(FAKE_START).world;
    const writing = Promise.withResolvers<void>();
    const save = Promise.withResolvers<void>();
    const b = bench(NONE, {
      ...files,
      appendPrivate: async (path, bytes) => {
        if (new TextDecoder().decode(bytes).includes('"kind":"agent"')) {
          writing.resolve();
          await save.promise;
        }
        await files.appendPrivate(path, bytes);
      },
    });
    const { conversation, end } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "ready" }]);
    await conversation.deliver(person("go"));
    await writing.promise;
    const order: string[] = [];
    const stopping = b.shutdown().then(() => order.push("closed"));
    await settle();
    order.push("writing");
    save.resolve();
    await stopping;
    end.abort();
    await settle();
    expect(order).toEqual(["writing", "closed"]);
    expect(
      (await b.again().pages(BUILDER).page(null)).rows.at(-1)?.row,
    ).toMatchObject({ kind: "agent", words: "ready" });
  });

  test("an unresponsive program can neither block shutdown nor append after it", async () => {
    const b = bench(NONE, null);
    const { running, end } = await launched(b.program);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const conversation = b.kept.open(
      BUILDER,
      {
        ...running,
        deliver: async () => {
          started.resolve();
          await finish.promise;
          return { kind: "taken" };
        },
        answer: async () => {
          await finish.promise;
          return { kind: "taken" };
        },
        events: async function* () {
          yield { kind: "commands", commands: [] };
          await finish.promise;
          throw new Error("late program exit");
        },
      },
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    const delivery = conversation.deliver(person("go"));
    await started.promise;
    const id = askedId("ask-frozen");
    const answer = conversation.answer(id, { kind: "dismissed" });
    await b.shutdown();
    expect(await answer).toEqual(noLongerAsked(BUILDER, id));
    expect((await delivery).kind).toBe("refused");
    finish.resolve();
    await settle();
    end.abort();
    expect(await b.rows()).toEqual([]);
  });
});

describe("a switch moves the conversation to another route between turns", () => {
  const ELSEWHERE: Route = {
    program: ProgramName.spelled("fake"),
    credential: { kind: "home", name: CredentialName.spelled("two") },
    model: null,
    effort: null,
  };

  test("a switch still launching is answered when the daemon stops, even if the program never reports back", async () => {
    const b = bench(NONE, null);
    const { end } = await b.open(b.program);
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<string>();
    b.launching(() => {
      started.resolve();
      return finish.promise;
    });
    const move = () =>
      b.kept.events.switch(
        BUILDER,
        ELSEWHERE,
        CONVERSATION_HANDED,
        "afterTurn",
      );
    const moving = move();
    await started.promise;
    await b.shutdown();
    const [before, after] = await Promise.all([moving, move()]);
    finish.resolve("the new program never started");
    await settle();
    end.abort();
    expect([before?.kind.kind, after?.kind.kind, await b.rows()]).toEqual([
      "gone",
      "gone",
      [],
    ]);
  });

  const switchable = async () => {
    const b = bench(NONE, null);
    const first = await b.open(b.program);
    const asked: Route[] = [];
    const next: Counted[] = [];
    b.launching(async (tendy, to) => {
      asked.push(to);
      const counted = await launched(b.program);
      b.kept.open(
        tendy,
        counted.running,
        b.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      next.push(counted);
      return null;
    });
    return { b, first, asked, next };
  };

  test("asked between turns, it launches on the new route at once, tells switched, answers once landed, and the next words reach the new run", async () => {
    const { b, first, asked } = await switchable();
    expect(
      await b.kept.events.switch(
        BUILDER,
        ELSEWHERE,
        CONVERSATION_HANDED,
        "afterToolCall",
      ),
    ).toBeNull();
    b.program.play([{ kind: "say", text: "on two" }]);
    const said = await b.kept.of(BUILDER)!.deliver(person("hello"));
    await settle();
    expect([
      asked,
      b.told.filter((event) => event.kind === "switched"),
      said,
    ]).toEqual([
      [ELSEWHERE],
      [{ kind: "switched", route: ELSEWHERE }],
      { kind: "started" },
    ]);
    expect([
      b.kept.of(BUILDER) === first.conversation,
      await first.conversation.deliver(person("late")),
    ]).toEqual([false, expect.objectContaining({ kind: "refused" })]);
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "hello",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "on two", ended: { kind: "whole" } },
    ]);
  });

  test("a hand-off made while it moves is folded into the switch row: no note of its own, the row says whether the new program gets the whole history or the handoff, in the note's own words; one that is not a move keeps its note, after that row", async () => {
    const handed = async (why: HandOffWhy) => {
      const b = bench(NONE, null);
      const first = await b.open(b.program);
      b.program.play([{ kind: "say", text: "on one" }]);
      await first.conversation.deliver(person("hello"));
      await settle();
      b.launching(async (tendy) => {
        const counted = await launched(b.program);
        b.kept.open(
          tendy,
          counted.running,
          b.program.can(),
          FOUR_IMAGES,
          ON_FAKE,
        );
        await b.kept.handOff(tendy, why, "/tend/runs/moved");
        return null;
      });
      await b.kept.events.switch(
        BUILDER,
        ELSEWHERE,
        CONVERSATION_HANDED,
        "afterToolCall",
      );
      await b.kept.of(BUILDER)!.switched({
        from: ELSEWHERE,
        to: ELSEWHERE,
        why: "pinned",
        frees: null,
        said: null,
        caveats: ["Tend moved this conversation."],
      });
      return (await b.rows())
        .filter((row) => row.kind === "note" || row.kind === "switched")
        .map((row) =>
          row.kind === "switched" ? [row.handed, row.caveats] : row.kind,
        );
    };
    const from = ProgramName.spelled("work-claude");
    const to = ProgramName.spelled("fake");
    expect(
      await Promise.all([
        handed({ kind: "moved", from, to }),
        handed({ kind: "written", from, to, words: "the plan" }),
        handed({ kind: "unreopened", on: to, why: "no conversation found" }),
      ]),
    ).toEqual([
      [
        [
          "Moved from work-claude to fake. fake gets this conversation's history with the next message.",
          ["Tend moved this conversation."],
        ],
      ],
      [
        [
          "Moved from work-claude to fake. fake gets the handoff work-claude wrote, not the whole history, with the next message.",
          ["Tend moved this conversation."],
        ],
      ],
      [[null, ["Tend moved this conversation."]], "note"],
    ]);
  });

  test("a pick asked during a turn moves once the running tool call closes: the old run says nothing more, ends on its own, and the new run carries on before the words that waited", async () => {
    const { b, first, asked } = await switchable();
    b.holdCalls();
    b.program.play([
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "never said on the old run" },
    ]);
    await first.conversation.deliver(person("peek"));
    await settle();
    const moved = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    const during = [...asked];
    const held = await first.conversation.deliver(person("then this"));
    b.program.play([{ kind: "say", text: "carried on" }]);
    b.program.play([{ kind: "say", text: "after the move" }]);
    b.freeCalls();
    expect([during, held, await moved]).toEqual([[], { kind: "queued" }, null]);
    await until(
      () =>
        b.program.deliveries().length === 3 &&
        b.kept.of(BUILDER)?.state().kind === "idle",
    );
    expect([asked, b.program.launches().length]).toEqual([[ELSEWHERE], 2]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "peek",
      CARRY_ON_AFTER_MOVE,
      "then this",
    ]);
    expect(
      b.told
        .filter((event) => event.kind === "ended")
        .map((event) => event.kind === "ended" && event.how),
    ).toEqual(["itself", "itself", "itself"]);
    const rows = (await b.rows()).filter((row) => row.kind !== "tool");
    expect(
      rows.some((row) => row.kind === "note" && row.words === "Stopped."),
    ).toBe(false);
    expect(
      rows
        .filter((row) => row.kind === "agent")
        .map((row) => row.kind === "agent" && row.words),
    ).toEqual(["carried on", "after the move"]);
  });

  test("a change of model alone, the program and account the same, also moves once the tool call closes: no program switches its model in place", async () => {
    const { b, first, asked } = await switchable();
    const otherModel: Route = {
      program: ProgramName.spelled("fake"),
      credential: { kind: "own" },
      model: ModelId.spelled("other-model"),
      effort: null,
    };
    b.holdCalls();
    b.program.play([
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "done" },
    ]);
    await first.conversation.deliver(person("peek"));
    await settle();
    const moved = b.kept.events.switch(
      BUILDER,
      otherModel,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    const during = [...asked, ...b.program.launches().slice(1)];
    b.freeCalls();
    expect([during, await moved]).toEqual([[], null]);
    await until(() => b.program.launches().length === 2);
    expect([
      asked,
      (await b.rows()).some(
        (row) => row.kind === "agent" && row.words === "done",
      ),
    ]).toEqual([[otherModel], false]);
  });

  test("a move Tend makes itself, asked during a turn, waits for that turn to end and adds nothing to it", async () => {
    const { b, first, asked } = await switchable();
    b.holdCalls();
    b.program.play([
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "finished on the old run" },
    ]);
    await first.conversation.deliver(person("peek"));
    await settle();
    const moved = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterTurn",
    );
    b.freeCalls();
    expect(await moved).toBeNull();
    await until(() => b.program.launches().length === 2);
    expect([asked, b.program.deliveries().map((one) => one.text)]).toEqual([
      [ELSEWHERE],
      ["peek"],
    ]);
    expect(
      (await b.rows()).some(
        (row) =>
          row.kind === "agent" && row.words === "finished on the old run",
      ),
    ).toBe(true);
  });

  test("a person who stops while a pick's move is still landing keeps their stop: the new run is not told to carry on", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const landing = Promise.withResolvers<void>();
    b.launching(async (tendy) => {
      await landing.promise;
      const next = await launched(b.program);
      b.kept.open(tendy, next.running, b.program.can(), FOUR_IMAGES, ON_FAKE);
      return null;
    });
    b.holdCalls();
    b.program.play([
      { kind: "call", tool: "shelf_peek" },
      { kind: "say", text: "never said" },
    ]);
    await conversation.deliver(person("peek"));
    await settle();
    const moved = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    b.freeCalls();
    await until(() => b.told.some((event) => event.kind === "ended"));
    expect((await conversation.carryOn(CONTINUE_WORDS)).kind).toBe("refused");
    expect(await b.kept.events.stop(BUILDER, PERSON)).toBeNull();
    landing.resolve();
    expect(await moved).toBeNull();
    await until(() => b.program.launches().length === 2);
    await settle();
    expect(b.program.deliveries().map((one) => one.text)).toEqual(["peek"]);
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.kept.of(BUILDER)!.deliver(person("do this instead"));
    await until(() => b.program.deliveries().length > 1);
    await settle();
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "peek",
      "do this instead",
    ]);
  });

  test("words said while a switch lands are held for it, and go in on the new run once it has", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const landing = Promise.withResolvers<void>();
    b.launching(async (tendy) => {
      await landing.promise;
      const counted = await launched(b.program);
      b.kept.open(
        tendy,
        counted.running,
        b.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      return null;
    });
    const moved = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    const said = await conversation.deliver(person("while it moves"));
    b.program.play([{ kind: "say", text: "heard on the new run" }]);
    landing.resolve();
    expect([said, await moved]).toEqual([
      { kind: "held", why: "switching" },
      null,
    ]);
    await settle();
    await settle();
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "while it moves",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      {
        kind: "agent",
        words: "heard on the new run",
        ended: { kind: "whole" },
      },
    ]);
  });

  test("a switch whose launch is refused leaves the conversation where it was, says so in one note, and answers the refusal", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.launching(async () => "the account two is not on this machine");
    const answer = await b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    b.program.play([{ kind: "say", text: "still here" }]);
    await conversation.deliver(person("hello"));
    await settle();
    expect(answer).toEqual({
      kind: { kind: "unreachable" },
      why: "the account two is not on this machine",
    });
    expect([
      b.kept.of(BUILDER) === conversation,
      b.told.some((event) => event.kind === "switched"),
    ]).toEqual([true, false]);
    expect(await b.rows()).toEqual([
      {
        kind: "note",
        words:
          "Tend could not move this conversation to fake on the provider two, so it stays where it was: the account two is not on this machine.",
        detail: null,
      },
      {
        kind: "person",
        words: "hello",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "still here", ended: { kind: "whole" } },
    ]);
  });

  test("a second switch asked while one waits is refused, and one asked of a Tendy with no conversation is gone", async () => {
    const { b, first } = await switchable();
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await first.conversation.deliver(person("peek"));
    await settle();
    const one = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    const two = await b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    const nobody = await b.kept.events.switch(
      TendyId.spelled("t-nobody"),
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    b.freeCalls();
    expect([two?.kind, nobody?.kind, await one]).toEqual([
      { kind: "invalid" },
      { kind: "gone" },
      null,
    ]);
  });
});

describe("a conversation retired for a new program", () => {
  const ELSEWHERE: Route = {
    program: ProgramName.spelled("fake"),
    credential: { kind: "home", name: CredentialName.spelled("two") },
    model: null,
    effort: null,
  };

  test("retired between turns it rests at once with nothing held, and no turn begins on it again", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const held = await conversation.retire();
    const late = await conversation.deliver(person("late"));
    expect([
      held,
      b.kept.of(BUILDER),
      late.kind,
      b.program.deliveries().length,
    ]).toEqual([[], null, "refused", 0]);
  });

  test("a conversation already put to rest retires at once with nothing held", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    await conversation.rest(PERSON);
    expect(await conversation.retire()).toEqual([]);
  });

  test("retired during a turn, the turn finishes on it; words said meanwhile wait, are handed back when it ends, and the conversation opened next takes them on, the notice first, once carried", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("peek"));
    await settle();
    await conversation.notify("your role changed");
    const retiring = conversation.retire();
    const said = await conversation.deliver(person("then this"));
    const during = b.kept.of(BUILDER) === conversation;
    b.freeCalls();
    const held = await retiring;
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = b.kept.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    const before = program.deliveries().length;
    await next.carry();
    await settle();
    expect([said, during, held, before]).toEqual([
      { kind: "queued" },
      true,
      [person("then this")],
      0,
    ]);
    expect([
      b.program.deliveries().map((one) => one.text),
      modes(program),
    ]).toEqual([["peek"], [["prompt", "your role changed\n\nthen this"]]]);
  });

  test("a rest settles a retire that waits for its turn, handing the words to the rest alone", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("peek"));
    await settle();
    const retiring = conversation.retire();
    await conversation.deliver(person("then this"));
    const rested = await conversation.rest(PERSON);
    expect([await retiring, rested]).toEqual([[], [person("then this")]]);
  });

  test("a switch still waiting for its turn is answered gone and never launches; one already launching lands first, and only its new conversation settles the retire", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const asked: Route[] = [];
    const landing = Promise.withResolvers<void>();
    b.launching(async (tendy, to) => {
      asked.push(to);
      await landing.promise;
      const counted = await launched(b.program);
      b.kept.open(
        tendy,
        counted.running,
        b.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      return null;
    });
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("peek"));
    await settle();
    const waiting = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    const retiring = conversation.retire();
    b.freeCalls();
    expect([(await waiting)?.kind, await retiring, asked]).toEqual([
      { kind: "gone" },
      [],
      [],
    ]);

    const again = bench(NONE, null);
    const first = await again.open(again.program);
    again.launching(async (tendy) => {
      await landing.promise;
      const counted = await launched(again.program);
      again.kept.open(
        tendy,
        counted.running,
        again.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      return null;
    });
    const moving = again.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    const late = first.conversation.retire();
    let settled = false;
    void late.then(() => {
      settled = true;
    });
    await settle();
    const beforeLanding = settled;
    landing.resolve();
    expect([
      beforeLanding,
      await moving,
      await late,
      again.kept.of(BUILDER) === first.conversation,
    ]).toEqual([false, null, [], false]);
  });

  test("a notice for a Tendy with no conversation waits for the next one and goes first in its next turn; with one open it goes to that one", async () => {
    const b = bench(NONE, null);
    await b.kept.notify(BUILDER, "your role changed");
    const { conversation } = await b.open(b.program);
    await conversation.deliver(person("hello"));
    await settle();
    await b.kept.notify(BUILDER, "and again");
    await conversation.deliver(person("next"));
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "your role changed\n\nhello"],
      ["prompt", "and again\n\nnext"],
    ]);
  });

  test("a notice for a Tendy whose held words cannot be read is kept all the same, and the transcript says what was lost", async () => {
    const b = bench(NONE, null);
    await b.w.world.files.createDirAll(`${UNDER}/${BUILDER}`);
    await b.w.world.files.writePrivate(
      `${UNDER}/${BUILDER}/held.json`,
      new TextEncoder().encode("{ not json"),
    );
    await b.kept.notify(BUILDER, "your role changed");
    const { conversation } = await b.open(b.program);
    await conversation.deliver(person("hello"));
    await settle();
    expect([
      modes(b.program),
      (await b.rows())
        .filter((row) => row.kind === "note")
        .map((row) => row.words),
    ]).toEqual([
      [["prompt", "your role changed\n\nhello"]],
      ["What this conversation held could not be read."],
    ]);
  });
});

describe("asking a turn again", () => {
  test("delivers the words that started the refused turn once more, also after the conversation moved, and writes no row: the person's words stand once, as theirs", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const none = await conversation.again();
    b.program.play([{ kind: "refused", refusal: { kind: "overloaded" } }]);
    await conversation.deliver(person("build it"));
    await settle();
    b.launching(async (tendy) => {
      const counted = await launched(b.program);
      b.kept.open(
        tendy,
        counted.running,
        b.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      return null;
    });
    await b.kept.events.switch(
      BUILDER,
      {
        program: ProgramName.spelled("fake"),
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    b.program.play([{ kind: "say", text: "built" }]);
    const again = await b.kept.of(BUILDER)!.again();
    await settle();
    expect([
      none,
      again,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([null, { kind: "started" }, ["build it", "build it"]]);
    expect(
      (await b.rows()).filter(
        (row) =>
          row.kind === "person" || row.kind === "mail" || row.kind === "agent",
      ),
    ).toEqual([
      {
        kind: "person",
        words: "build it",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "built", ended: { kind: "whole" } },
    ]);
  });

  test("a compaction the limit cuts off asks nothing again, also when the program runs it with no turn", async () => {
    const REFUSED = {
      kind: "model-refused",
      refusal: { kind: "overloaded" },
      said: null,
    } as const;
    const FAILED = { kind: "compaction-failed" } as const;
    const turned = [
      { kind: "turn-started" },
      REFUSED,
      FAILED,
      { kind: "turn-ended" },
    ] as const;
    for (const events of [turned, [REFUSED, FAILED]] as const) {
      const b = bench(COMPACTS, null);
      const fed = fedRunning();
      const conversation = b.kept.open(
        BUILDER,
        fed.running,
        COMPACTS,
        FOUR_IMAGES,
        ON_FAKE,
      );
      await settle();
      await conversation.deliver(mail("send the letter"));
      for (const event of [{ kind: "turn-started" }, REFUSED] as const)
        fed.feed(event);
      fed.feed({ kind: "turn-ended" });
      await until(() => conversation.settled());
      expect(await conversation.again()).toEqual({ kind: "started" });
      fed.feed({ kind: "turn-started" });
      fed.feed({ kind: "turn-ended" });
      await until(() => conversation.settled());
      expect(await conversation.compact()).toBeNull();
      for (const event of events) fed.feed(event);
      await until(() => false);
      expect(await conversation.again()).toBeNull();
      expect((await b.rows()).some((row) => row.kind === "note")).toBe(false);
    }
  });
});

describe("forgetting a Tendy's conversation", () => {
  test("removes its transcript and held words, a row still being written included, and its pages and line read empty after", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    await conversation.deliver(person("put jam on the shelf"));
    await settle();
    await conversation.rest(PERSON);
    await b.kept.notify(BUILDER, "held for its next turn");
    const kept = [
      (await b.w.world.files.kind(`${UNDER}/${BUILDER}/rows.ndjson`)).kind,
      (await b.w.world.files.kind(`${UNDER}/${BUILDER}/held.json`)).kind,
      b.kept.said(BUILDER),
    ];
    const noted = b.kept.note(BUILDER, "a note still being written");
    await b.kept.forget(BUILDER);
    await noted;
    expect([
      kept,
      (await b.w.world.files.kind(`${UNDER}/${BUILDER}`)).kind,
      await b.rows(),
      b.kept.said(BUILDER),
      b.kept.of(BUILDER),
    ]).toEqual([
      ["file", "file", "jam is on the shelf"],
      "missing",
      [],
      "",
      null,
    ]);
  });
});

describe("a hand-off: the conversation's history owed to a fresh program as its first words", () => {
  const MOVED: HandOffWhy = {
    kind: "moved",
    from: ProgramName.spelled("work-claude"),
    to: ProgramName.spelled("fake"),
  };
  const FOLDER = "/tend/runs/fresh";

  const talked = async (b: Bench) => {
    const opened = await b.open(b.program);
    b.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    await opened.conversation.deliver(person("put jam on the shelf"));
    await settle();
    return opened;
  };

  const sent = (program: FakeProgram): readonly string[] =>
    program.deliveries().map((one) => one.text);

  test("goes ahead of the next turn's words once, is not shown in the person's row, and a note says what happened", async () => {
    const b = bench(NONE, null);
    await talked(b);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    const fresh = await b.open(b.program);
    b.program.play([{ kind: "say", text: "carried on" }]);
    expect(await fresh.conversation.deliver(person("and now?"))).toEqual({
      kind: "started",
    });
    await settle();
    b.program.play([{ kind: "say", text: "still here" }]);
    await fresh.conversation.deliver(person("again"));
    await settle();
    const [first, second] = sent(b.program).slice(1);
    expect(first).toBe(
      [
        OPENS,
        "This conversation moved from the program work-claude to the program fake, and fake starts it fresh. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: put jam on the shelf",
        "You: jam is on the shelf",
        "Note: Moved from work-claude to fake. fake gets this conversation's history with the next message.",
        CLOSES,
        "and now?",
      ].join("\n\n"),
    );
    expect(second).toBe("again");
    expect((await b.rows()).slice(2)).toEqual([
      {
        kind: "note",
        words:
          "Moved from work-claude to fake. fake gets this conversation's history with the next message.",
        detail: null,
      },
      {
        kind: "person",
        words: "and now?",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "carried on", ended: { kind: "whole" } },
      {
        kind: "person",
        words: "again",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "still here", ended: { kind: "whole" } },
    ]);
  });

  test("owed while the Tendy rests, it survives a daemon restart before it is sent, and is sent once", async () => {
    const b = bench(NONE, null);
    const { conversation } = await talked(b);
    await conversation.rest(PERSON);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    program.play([{ kind: "say", text: "ok" }]);
    await next.deliver(person("hello"));
    await settle();
    program.play([{ kind: "say", text: "ok" }]);
    await next.deliver(person("hello again"));
    await settle();
    expect(sent(program).map((text) => text.startsWith(OPENS))).toEqual([
      true,
      false,
    ]);
    expect(sent(program)[0]?.endsWith(`${CLOSES}\n\nhello`)).toBe(true);
  });

  test("owed to an open conversation, it is kept on disk at once: a restart before the next words still sends it, once", async () => {
    const b = bench(NONE, null);
    await talked(b);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    program.play([{ kind: "say", text: "ok" }]);
    await next.deliver(person("hello"));
    await settle();
    const again = b.again();
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running: laterRun } = await launched(later);
    const reopened = again.open(BUILDER, laterRun, NONE, FOUR_IMAGES, ON_FAKE);
    later.play([{ kind: "say", text: "ok" }]);
    await reopened.deliver(person("after another restart"));
    await settle();
    expect([
      sent(program).map((text) => text.startsWith(OPENS)),
      sent(later),
    ]).toEqual([[true], ["after another restart"]]);
  });

  test("a role change's notice owed beside it is kept: the history goes first, then the notice, then the words, and only the notice shows as Tend's row", async () => {
    const b = bench(NONE, null);
    await talked(b);
    await b.kept.notify(BUILDER, "your role changed");
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    await b.kept.notify(BUILDER, "your role changed again");
    const fresh = await b.open(b.program);
    b.program.play([{ kind: "say", text: "ok" }]);
    await fresh.conversation.deliver(person("go"));
    await settle();
    const text = sent(b.program).at(-1)!;
    expect([
      text.startsWith(OPENS),
      text.endsWith(`${CLOSES}\n\nyour role changed again\n\ngo`),
    ]).toEqual([true, true]);
    expect((await b.rows()).slice(-3)).toEqual([
      {
        kind: "mail",
        from: TEND_HAND,
        words: "your role changed again",
        about: { kind: "nothing" },
      },
      {
        kind: "person",
        words: "go",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "ok", ended: { kind: "whole" } },
    ]);
  });

  test("a later hand-off replaces one not yet sent, so the history goes once and says the latest why", async () => {
    const b = bench(NONE, null);
    await talked(b);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    await b.kept.handOff(
      BUILDER,
      {
        kind: "unreopened",
        on: ProgramName.spelled("fake"),
        why: "no conversation found",
      },
      FOLDER,
    );
    const fresh = await b.open(b.program);
    b.program.play([{ kind: "say", text: "ok" }]);
    await fresh.conversation.deliver(person("go"));
    await settle();
    const text = sent(b.program).at(-1)!;
    expect([
      text.split(OPENS).length,
      text.includes(
        "The program fake could not reopen this conversation (no conversation found)",
      ),
    ]).toEqual([2, true]);
  });

  test("nothing since the last start over is nothing to carry: no hand-off is owed and no note written", async () => {
    const b = bench(NONE, null);
    const { conversation } = await talked(b);
    await b.kept.startedOver(BUILDER);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    b.program.play([{ kind: "say", text: "ok" }]);
    await conversation.deliver(person("fresh start"));
    await settle();
    expect([
      sent(b.program).at(-1),
      (await b.rows())
        .filter((row) => row.kind === "note" || row.kind === "startedOver")
        .map((row) => row.kind),
    ]).toEqual(["fresh start", ["startedOver"]]);
  });

  test("a history past the budget is cut to the newest rows, and the file it names in the run's folder holds every row", async () => {
    const at = new Date(FAKE_START).toISOString();
    const seeding = fakeWorld(FAKE_START);
    const rows: TurnRow[] = Array.from({ length: 400 }, (_, n) => ({
      kind: "agent",
      words: `${n} ${"w".repeat(1_000)}`,
      ended: { kind: "whole" },
    }));
    await seeding.files.writePrivate(
      `${UNDER}/${BUILDER}/rows.ndjson`,
      new TextEncoder().encode(rows.map((row) => rowLine(at, row)).join("")),
    );
    const b = bench(NONE, seeding.files);
    await b.kept.handOff(BUILDER, MOVED, FOLDER);
    const fresh = await b.open(b.program);
    b.program.play([{ kind: "say", text: "ok" }]);
    await fresh.conversation.deliver(person("go"));
    await settle();
    const text = sent(b.program).at(-1)!;
    const left =
      /The (\d+) oldest rows are left out here: the file (\S+) holds/.exec(
        text,
      );
    const whole = new TextDecoder()
      .decode(await seeding.files.read(`${FOLDER}/${HISTORY_FILE}`))
      .split("\n\n");
    expect([
      left?.[2],
      Number(left?.[1]) > 0,
      whole.length,
      whole[0]?.startsWith("You: 0 "),
      whole.at(-1),
    ]).toEqual([
      `${FOLDER}/${HISTORY_FILE}`,
      true,
      401,
      true,
      "Note: Moved from work-claude to fake. fake gets this conversation's history with the next message.",
    ]);
    expect(text.includes(`You: 399 `)).toBe(true);
  });
});

const following = (kept: Conversations, signal: AbortSignal): LiveLine[] => {
  const seen: LiveLine[] = [];
  void (async () => {
    for await (const line of followed(kept.live(BUILDER), null, signal))
      seen.push(line);
  })();
  return seen;
};

const changesIn = (seen: readonly LiveLine[]): readonly string[] =>
  seen.flatMap((line) => {
    if (line.kind === "stand") return ["stand"];
    const change = line.change;
    if (change.kind === "row") return [`row ${change.row.row.kind}`];
    if (change.kind === "grew") return [`grew ${change.grown.kind}`];
    if (change.kind === "opened") return [`opened ${change.open.kind}`];
    return [change.kind];
  });

describe("a conversation's line of changes", () => {
  test("the person's words, thinking, words and a tool reach the line as they grow, each item's row just before it closes", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    b.program.play([
      { kind: "think", pieces: ["Reading", " the ask"] },
      {
        kind: "use",
        tool: "Bash",
        input: { command: "ls" },
        output: [
          { kind: "grew", text: "a\n" },
          { kind: "whole", text: "a\nb\n" },
        ],
        outcome: { kind: "done" },
      },
      { kind: "write", pieces: ["jam is", " on the shelf"] },
    ]);
    expect(await conversation.deliver(person("put jam on the shelf"))).toEqual({
      kind: "started",
    });
    await settle();
    stop.abort();
    expect(changesIn(seen)).toEqual([
      "stand",
      "row turn",
      "row person",
      "opened thinking",
      "grew words",
      "grew words",
      "row thinking",
      "closed",
      "opened tool",
      "grew input",
      "grew output",
      "grew replaced",
      "row tool",
      "closed",
      "opened message",
      "grew words",
      "grew words",
      "row agent",
      "closed",
      "row turn",
    ]);
    expect(seen.map((line) => line.n)).toEqual(
      Array.from({ length: seen.length }, (_, n) => n),
    );
  });

  test("a follower that comes while a call runs finds it open where things stand, and sees it close", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([
      { kind: "call", tool: "mcp__tend_00__shelf_put" },
      { kind: "say", text: "done" },
    ]);
    expect(await conversation.deliver(person("put jam on the shelf"))).toEqual({
      kind: "started",
    });
    await settle();
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    expect(
      seen[0]?.kind === "stand"
        ? [seen[0].open, seen[0].page.rows.map((row) => row.row.kind)]
        : null,
    ).toEqual([
      [
        {
          kind: "tool",
          item: expect.any(String),
          tool: "shelf.put",
          called: { kind: "tend" },
          input: { kind: "unsaid" },
          output: "",
        },
      ],
      ["turn", "person"],
    ]);
    b.freeCalls();
    await settle();
    stop.abort();
    expect(changesIn(seen).slice(0, 4)).toEqual([
      "stand",
      "grew replaced",
      "row tool",
      "closed",
    ]);
  });

  test("a conversation started anew tells its follower where things stand again, with nothing left open", async () => {
    const b = bench(NONE, null);
    await b.open(b.program);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    await b.open(b.program);
    await settle();
    stop.abort();
    const stands = seen.filter((line) => line.kind === "stand");
    expect(stands.length).toBe(2);
    expect(
      stands[0]?.kind === "stand" && stands[1]?.kind === "stand"
        ? [stands[0].epoch !== stands[1].epoch, stands[1].open]
        : null,
    ).toEqual([true, []]);
  });
});

const queuesIn = (
  seen: readonly LiveLine[],
): readonly (readonly QueuedSay[])[] =>
  seen.flatMap((line) => {
    if (line.kind === "stand") return [line.queued];
    return line.change.kind === "queued" ? [line.change.queued] : [];
  });

const busy = async (can: Capabilities) => {
  const b = bench(can, null);
  const opened = await b.open(b.program);
  b.holdCalls();
  b.program.play([{ kind: "call", tool: "shelf_peek" }]);
  await opened.conversation.deliver(person("start"));
  await settle();
  return { b, ...opened };
};

const steerable = async () => {
  const { b, conversation } = await busy(NONE);
  await conversation.deliver(say("and the honey", "say-honey"));
  await conversation.deliver(say("and the bread", "say-bread"));
  const steering = fakeProgram(
    "claude-code",
    ProgramName.spelled("fake"),
    STEERS,
    b.w.world,
  );
  steering.play([{ kind: "call", tool: "shelf_peek" }]);
  const next = await b.open(steering);
  await next.conversation.deliver(say("go on", "say-go"));
  await settle();
  return { b, steering, conversation: next.conversation };
};

describe("one id per send", () => {
  test("the same id said twice, even at once, is delivered once and answers as the first did", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "jam is on the shelf" }]);
    const both = await Promise.all([
      conversation.deliver(say("put jam on the shelf", "say-1")),
      conversation.deliver(say("put jam on the shelf", "say-1")),
    ]);
    await settle();
    expect(
      await conversation.deliver(say("put jam on the shelf", "say-1")),
    ).toEqual({ kind: "started" });
    expect([both, modes(b.program)]).toEqual([
      [{ kind: "started" }, { kind: "started" }],
      [["prompt", "put jam on the shelf"]],
    ]);
    expect((await b.rows()).filter((row) => row.kind === "person")).toEqual([
      {
        kind: "person",
        words: "put jam on the shelf",
        id: SayId.spelled("say-1"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
    ]);
  });

  test("two sends with the same words and two ids are two deliveries, each row with its own id", async () => {
    const { b, conversation } = await busy(NONE);
    expect([
      await conversation.deliver(say("again", "say-a")),
      await conversation.deliver(say("again", "say-b")),
    ]).toEqual([{ kind: "queued" }, { kind: "queued" }]);
    b.freeCalls();
    await settle();
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => (row.kind === "person" ? row.id : null)),
    ).toEqual([null, SayId.spelled("say-a"), SayId.spelled("say-b")]);
  });

  test("an id still queued, or already in the transcript, is not delivered again by a daemon started anew on the same folder", async () => {
    const { b, conversation } = await busy(NONE);
    await conversation.deliver(say("and the honey", "say-honey"));
    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    program.play([{ kind: "say", text: "ok" }]);
    const { running } = await launched(program);
    const next = restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    expect(await next.deliver(say("and the honey", "say-honey"))).toEqual({
      kind: "queued",
    });
    expect(await next.deliver(say("and more", "say-more"))).toEqual({
      kind: "queued",
    });
    await settle();
    expect(await next.deliver(say("and the honey", "say-honey"))).toEqual({
      kind: "queued",
    });
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const reopened = b
      .again()
      .open(
        BUILDER,
        (await launched(later)).running,
        NONE,
        FOUR_IMAGES,
        ON_FAKE,
      );
    expect(await reopened.deliver(say("and the honey", "say-honey"))).toEqual({
      kind: "started",
    });
    expect([modes(program), modes(later)]).toEqual([
      [
        ["prompt", "and the honey"],
        ["prompt", "and more"],
      ],
      [],
    ]);
  });

  test("an id whose words were refused is not kept, so the same id sent again is delivered", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.refuseDelivery("not now");
    expect(await conversation.deliver(say("hello", "say-1"))).toMatchObject({
      kind: "refused",
    });
    b.program.play([{ kind: "say", text: "hi" }]);
    expect(await conversation.deliver(say("hello", "say-1"))).toEqual({
      kind: "started",
    });
  });
});

describe("what waits queued is on the line", () => {
  test("the person's queued messages are told by id as they queue and leave, and a follower that comes later finds them where things stand; mail is not among them", async () => {
    const { b, conversation } = await busy(NONE);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    await conversation.deliver(say("and the honey", "say-honey"));
    await conversation.deliver(mail("from a peer"));
    const later = new AbortController();
    const late = following(b.kept, later.signal);
    await settle();
    b.freeCalls();
    await settle();
    stop.abort();
    later.abort();
    const honey: QueuedSay = {
      id: SayId.spelled("say-honey"),
      words: "and the honey",
      files: [],
      pointed: [],
      waits: { kind: "queued" },
      from: { kind: "person" },
      about: { kind: "nothing" },
    };
    expect(queuesIn(seen)).toEqual([[], [honey], []]);
    expect(late[0]?.kind === "stand" ? late[0].queued : null).toEqual([honey]);
  });

  test("a screen saying waiting in the queue shows what the screen showed, not the words written for the program", async () => {
    const { b, conversation } = await busy(NONE);
    const stop = new AbortController();
    const seen: LiveLine[] = [];
    void (async () => {
      for await (const line of followed(
        b.kept.live(BUILDER),
        null,
        stop.signal,
      ))
        seen.push(line);
    })();
    const screen = {
      app: "Terminal",
      title: "bun test",
      text: "error: expected 2",
    };
    await conversation.deliver({
      by: TEND_HAND,
      words: "What the screen showed at noon: nobody spoke.",
      kind: "mail",
      id: SayId.spelled("say-screen"),
      goes: "after",
      files: [],
      pointed: [],
      letter: null,
      pressed: null,
      from: "here",
      seen: screen,
    });
    await settle();
    stop.abort();
    expect(
      queuesIn(seen)
        .at(-1)
        ?.map((one) => one.words),
    ).toEqual(["App: Terminal\nWindow: bun test\n\nerror: expected 2"]);
  });

  test("a queue read back after a restart stands on the new line", async () => {
    const { b, conversation } = await busy(NONE);
    await conversation.deliver(say("and the honey", "say-honey"));
    const restarted = b.again();
    const { running } = await launched(
      fakeProgram("claude-code", ProgramName.spelled("fake"), NONE, b.w.world),
    );
    restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    const stop = new AbortController();
    const seen: LiveLine[] = [];
    void (async () => {
      for await (const line of followed(
        restarted.live(BUILDER),
        null,
        stop.signal,
      ))
        seen.push(line);
    })();
    await settle();
    stop.abort();
    expect(queuesIn(seen).at(-1)).toEqual([
      {
        id: SayId.spelled("say-honey"),
        words: "and the honey",
        files: [],
        pointed: [],
        waits: { kind: "queued" },
        from: { kind: "person" },
        about: { kind: "nothing" },
      },
    ]);
  });
});

const shelfAfterRestart = async (b: Bench): Promise<readonly string[]> => {
  const program = fakeProgram(
    "claude-code",
    ProgramName.spelled("fake"),
    NONE,
    b.w.world,
  );
  const { running } = await launched(program);
  const next = b.again().open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
  await settle();
  await next.carry();
  await settle();
  return modes(program)
    .map(([, text]) => String(text))
    .filter((text) => text.includes("the shelf is ready"));
};

const markedBeforeRestart = (texts: readonly string[]): readonly boolean[] =>
  texts.map((text) => text.startsWith(HANDED_BEFORE_RESTART));

describe("a queued letter", () => {
  test("kept across a restart, is handed to the next run once and unmarked, and a second restart hands it to none", async () => {
    const { b, conversation } = await busy(NONE);
    const queued = await conversation.deliver(
      letter("the shelf is ready", "mail-1"),
    );
    const first = await shelfAfterRestart(b);
    const second = await shelfAfterRestart(b);
    expect([queued.kind, markedBeforeRestart(first), second]).toEqual([
      "queued",
      [false],
      [],
    ]);
  });

  test("steered into a turn and not yet read by its program when the daemon stopped, is handed to the next run once, marked as handed before the restart, and a second restart hands it to none", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.deliver(say("put jam on the shelf", "say-jam"));
    fed.feed({ kind: "turn-started" });
    await settle();
    const steered = await conversation.deliver(
      letter("the shelf is ready", "mail-1"),
    );
    await settle();
    const first = await shelfAfterRestart(b);
    const second = await shelfAfterRestart(b);
    expect([steered.kind, markedBeforeRestart(first), second]).toEqual([
      "steered",
      [true],
      [],
    ]);
  });

  test("still unread at two restarts in a row, it is marked once", async () => {
    const b = bench(STEERS, null);
    const busyWith = async (kept: Conversations): Promise<Conversation> => {
      const fed = fedRunning();
      const conversation = kept.open(
        BUILDER,
        fed.running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
      await settle();
      await conversation.deliver(say("put jam on the shelf", "say-jam"));
      fed.feed({ kind: "turn-started" });
      await settle();
      return conversation;
    };
    const steered = await (
      await busyWith(b.kept)
    ).deliver(letter("the shelf is ready", "mail-1"));
    await settle();
    const steeredAgain = await (
      await busyWith(b.again())
    ).deliver(letter("the shelf is ready", "mail-1"));
    await settle();
    const marks = (await shelfAfterRestart(b)).map(
      (text) => text.split(HANDED_BEFORE_RESTART).length - 1,
    );
    expect([steered.kind, steeredAgain.kind, [...new Set(marks)]]).toEqual([
      "steered",
      "steered",
      [1],
    ]);
  });

  test("is on the line with who it is from and its own words, beside the person's, and a letter is not taken back", async () => {
    const { b, conversation } = await busy(NONE);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    await conversation.deliver(letter("the shelf is ready", "mail-1"));
    await conversation.deliver(say("and the honey", "say-honey"));
    await settle();
    stop.abort();
    const shelf: QueuedSay = {
      id: SayId.spelled("mail-1"),
      words: "the shelf is ready",
      files: [],
      pointed: [],
      waits: { kind: "queued" },
      from: PEER,
      about: { kind: "nothing" },
    };
    const honey: QueuedSay = {
      id: SayId.spelled("say-honey"),
      words: "and the honey",
      files: [],
      pointed: [],
      waits: { kind: "queued" },
      from: { kind: "person" },
      about: { kind: "nothing" },
    };
    expect(queuesIn(seen).at(-1)).toEqual([shelf, honey]);
    expect(
      await conversation.withdraw(SayId.spelled("mail-1"), "here"),
    ).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: NO_LONGER_QUEUED },
    });
    expect((await conversation.stop(PERSON)).withdrawn).toEqual([
      { words: "and the honey", files: [] },
    ]);
  });

  test("steered, it goes into the live run whole, framing and all, and its row keeps the letter's own words", async () => {
    const { b, conversation: first } = await busy(NONE);
    await first.deliver(say("and the honey", "say-honey"));
    const steering = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    steering.play([{ kind: "call", tool: "shelf_peek" }]);
    const { conversation } = await b.open(steering);
    expect(
      await conversation.deliver(letter("the shelf is ready", "mail-1")),
    ).toEqual({ kind: "queued" });
    await settle();
    expect(await conversation.steer(SayId.spelled("mail-1"))).toEqual({
      kind: "steered",
    });
    await settle();
    expect(modes(steering).at(-1)).toEqual([
      "steer",
      "Mail from peer (t-peer):\n\nthe shelf is ready",
    ]);
    b.freeCalls();
    await settle();
    expect((await b.rows()).filter((row) => row.kind === "mail")).toEqual([
      {
        kind: "mail",
        from: PEER,
        words: "the shelf is ready",
        about: { kind: "nothing" },
      },
    ]);
  });
});

describe("taking back one queued message", () => {
  test("from a linked machine takes back only what was said there; from here takes back either", async () => {
    const { conversation } = await busy(NONE);
    const said = async (id: string, from: "here" | "linked" | "unknown") => {
      await conversation.deliver({ ...say(`the ${id}`, id), from });
      return SayId.spelled(id);
    };
    const [here, linked, before, both] = [
      await said("say-here", "here"),
      await said("say-linked", "linked"),
      await said("say-before", "unknown"),
      await said("say-both", "linked"),
    ];
    expect([
      await conversation.withdraw(here, "linked"),
      await conversation.withdraw(before, "linked"),
      (await conversation.withdraw(linked, "linked")).kind,
      (await conversation.withdraw(both, "here")).kind,
      (await conversation.withdraw(here, "here")).kind,
    ]).toEqual([
      {
        kind: "refused",
        refusal: { kind: { kind: "denied" }, why: NOT_SAID_THERE },
      },
      {
        kind: "refused",
        refusal: { kind: { kind: "denied" }, why: NOT_SAID_THERE },
      },
      "taken",
      "taken",
      "taken",
    ]);
  });

  test("takes back only that message by its id and hands back its words; the rest still go, and one not queued is refused", async () => {
    const { b, conversation } = await busy(NONE);
    await conversation.deliver(say("and the honey", "say-honey"));
    await conversation.deliver(say("and the bread", "say-bread"));
    expect(
      await conversation.withdraw(SayId.spelled("say-honey"), "here"),
    ).toEqual({
      kind: "taken",
      words: "and the honey",
      files: [],
    });
    expect(
      await conversation.withdraw(SayId.spelled("say-honey"), "here"),
    ).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: NO_LONGER_QUEUED },
    });
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "start"],
      ["prompt", "and the bread"],
    ]);
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["start", "and the bread"]);
  });

  test("Stop still takes back every message of the person's at once", async () => {
    const { conversation } = await busy(NONE);
    await conversation.deliver(say("and the honey", "say-honey"));
    await conversation.deliver(say("and the bread", "say-bread"));
    expect((await conversation.stop(PERSON)).withdrawn).toEqual([
      { words: "and the honey", files: [] },
      { words: "and the bread", files: [] },
    ]);
    expect(
      await conversation.withdraw(SayId.spelled("say-bread"), "here"),
    ).toMatchObject({ kind: "refused" });
  });
});

describe("steering one queued message", () => {
  test("pushes it into the live run as a steer, shows it steering on the line until the run reads it, then writes its row, and leaves the rest queued", async () => {
    const { b, steering, conversation } = await steerable();
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    expect(await conversation.steer(SayId.spelled("say-go"))).toEqual({
      kind: "steered",
    });
    await settle();
    for (const queue of queuesIn(seen))
      expect(
        queue.filter((message) => message.id === "say-go").length,
      ).toBeLessThanOrEqual(1);
    const whileUnread = queuesIn(seen).at(-1);
    const rowsWhileUnread = (await b.rows())
      .filter((row) => row.kind === "person")
      .map((row) => row.words);
    b.freeCalls();
    await settle();
    stop.abort();
    expect(modes(steering).slice(0, 2)).toEqual([
      ["prompt", "and the honey"],
      ["steer", "go on"],
    ]);
    const bread = {
      id: SayId.spelled("say-bread"),
      words: "and the bread",
      files: [],
      pointed: [],
      waits: { kind: "queued" },
      from: { kind: "person" },
      about: { kind: "nothing" },
    } as const;
    const go = {
      id: SayId.spelled("say-go"),
      words: "go on",
      files: [],
      pointed: [],
      waits: { kind: "steering" },
      from: { kind: "person" },
      about: { kind: "nothing" },
    } as const;
    expect([whileUnread, rowsWhileUnread]).toEqual([
      [go, bread],
      ["start", "and the honey"],
    ]);
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["start", "and the honey", "go on", "and the bread"]);
  });

  test("is refused in words when nothing is live, the program cannot be steered, the turn is stopping, or the message is no longer queued", async () => {
    const why = async (
      conversation: Conversation,
      id: string,
    ): Promise<string> => {
      const answer = await conversation.steer(SayId.spelled(id));
      return answer.kind === "refused" ? answer.refusal.why : answer.kind;
    };
    const cannot = await busy(NONE);
    await cannot.conversation.deliver(say("and the honey", "say-honey"));
    const stopping = await steerable();
    await stopping.conversation.stop(TEND_HAND);
    expect([
      await why(cannot.conversation, "say-honey"),
      await why(stopping.conversation, "say-go"),
      await why(cannot.conversation, "say-none"),
    ]).toEqual([
      "This program cannot take a message mid-turn; it goes when the turn ends.",
      "The turn is stopping; it goes when the next turn starts.",
      NO_LONGER_QUEUED,
    ]);
    const left = await busy(STEERS);
    expect(await why(left.conversation, "say-none")).toBe(NO_LONGER_QUEUED);
    const idle = await busy(NONE);
    const stopped = idle.conversation.stop(PERSON);
    const pressed = idle.conversation.deliver({
      ...mail("later"),
      id: SayId.spelled("say-later"),
    });
    await stopped;
    expect(await pressed).toEqual({ kind: "held", why: "stopped" });
    idle.b.freeCalls();
    await settle();
    expect(await why(idle.conversation, "say-later")).toBe(
      "No turn is running; it goes as the next turn.",
    );
  });

  test("a steer the program refuses is answered with its why and the message stays queued", async () => {
    const { steering, conversation } = await steerable();
    steering.refuseDelivery("the program is busy compacting");
    const answer = await conversation.steer(SayId.spelled("say-go"));
    expect(answer.kind).toBe("refused");
    expect(
      await conversation.withdraw(SayId.spelled("say-go"), "here"),
    ).toEqual({
      kind: "taken",
      words: "go on",
      files: [],
    });
  });
});

describe("a message steered into a live run", () => {
  const PEARS = {
    id: SayId.spelled("say-pears"),
    words: "and the pears",
    files: [],
    pointed: [],
    waits: { kind: "steering" },
    from: { kind: "person" },
    about: { kind: "nothing" },
  } as const;

  const steeredInto = async (steer = say("and the pears", "say-pears")) => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    expect(
      await conversation.deliver(say("put jam on the shelf", "say-jam")),
    ).toEqual({ kind: "started" });
    fed.feed({ kind: "turn-started" });
    await settle();
    expect(await conversation.deliver(steer)).toEqual({ kind: "steered" });
    await settle();
    return { b, fed, conversation, seen, stop };
  };

  const tool = (item: string): readonly ProgramEvent[] => [
    {
      kind: "item-opened",
      item: itemRef(item),
      what: { kind: "tool", tool: "shelf_peek" },
    },
    { kind: "item-closed", item: itemRef(item), outcome: { kind: "done" } },
  ];

  test("stands on the line as steering until the program says it read it, and its row is written where it was read", async () => {
    const { b, fed, seen, stop } = await steeredInto();
    const whileSteering = queuesIn(seen).at(-1);
    const rowsWhileSteering = (await b.rows()).map((row) => row.kind);
    for (const event of [
      ...tool("item-1"),
      { kind: "steered-in" },
      ...tool("item-2"),
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    stop.abort();
    expect([whileSteering, rowsWhileSteering, queuesIn(seen).at(-1)]).toEqual([
      [PEARS],
      ["person"],
      [],
    ]);
    expect(
      (await b.rows()).map((row) =>
        row.kind === "person" ? row.words : row.kind,
      ),
    ).toEqual(["put jam on the shelf", "tool", "and the pears", "tool"]);
  });

  test("a stop by the person gives back what the program had not read once its run has ended, and writes no row for it", async () => {
    const { b, fed, conversation, stop } = await steeredInto();
    for (const event of tool("item-1")) fed.feed(event);
    await settle();
    const stopping = conversation.stop(PERSON);
    fed.feed({ kind: "turn-ended" });
    const answer = await stopping;
    stop.abort();
    expect(answer).toEqual({
      withdrawn: [{ words: "and the pears", files: [] }],
    });
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf"]);
  });

  test("a run that ends by itself before saying it read it has it all the same: its row is written at the end, and it is never sent again", async () => {
    const { b, fed, conversation, seen, stop } = await steeredInto();
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    stop.abort();
    expect(queuesIn(seen).at(-1)).toEqual([]);
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf", "and the pears"]);
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("a stop by Tend puts words without an ID first in line for the next turn", async () => {
    const { b, fed, conversation, stop } = await steeredInto(
      person("and the pears"),
    );
    for (const event of tool("item-1")) fed.feed(event);
    await settle();
    await conversation.stop(TEND_HAND);
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    stop.abort();
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf", "and the pears"]);
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "working",
      silentFor: null,
    });
  });

  test("a stop by Tend cannot retry an identified steer without a receipt", async () => {
    const { b, fed, conversation, stop } = await steeredInto();
    await b.kept.events.stop(BUILDER, TEND_HAND);
    fed.feed({ kind: "turn-ended" });
    await settle();
    await b.kept.drain();
    stop.abort();
    expect(await b.edges()).toEqual(["opened", "stopped"]);
    expect(await b.rows()).toContainEqual({
      kind: "note",
      words: expect.stringContaining("Delivery unconfirmed."),
      detail: { deliveryUnconfirmed: "say-pears" },
    });
    expect(
      (await conversation.deliver(say("and the pears", "say-pears"))).kind,
    ).toBe("refused");
    expect((await conversation.deliver(say("fresh", "say-fresh"))).kind).toBe(
      "started",
    );
  });

  test("an exit before the steer receipt records the message and leaves only fresh words for a replacement program", async () => {
    const { b, fed, seen, stop } = await steeredInto();
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    const persons = (await b.rows())
      .filter((row) => row.kind === "person")
      .map((row) => row.words);
    const kept = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "pears are on" }]);
    const reopened = b
      .again()
      .open(
        BUILDER,
        (await launched(later)).running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
    await settle();
    await reopened.carry();
    expect(modes(later)).toEqual([]);
    expect(
      (await reopened.deliver(say("and the pears", "say-pears"))).kind,
    ).toBe("refused");
    await reopened.deliver(say("and the figs", "say-figs"));
    await settle();
    stop.abort();
    expect([
      persons,
      kept.kind === "read" ? kept.held.words.map((one) => one.words) : kept,
      queuesIn(seen)
        .at(-1)
        ?.map((one) => [String(one.id), one.waits]),
    ]).toEqual([["put jam on the shelf", "and the pears"], [], []]);
    expect(modes(later)).toEqual([["prompt", "and the figs"]]);
  });

  test("words without an ID given as a turn its program never started before it died go first in line, kept on disk, and the next conversation runs them first without saying them twice", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(await conversation.deliver(person("put jam on the shelf"))).toEqual({
      kind: "started",
    });
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    const kept = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "jam is on" }]);
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      (await launched(later)).running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await reopened.carry();
    for (
      let turn = 0;
      turn < 20 &&
      (later.deliveries().length === 0 || reopened.state().kind !== "idle");
      turn += 1
    )
      await settle();
    const rows = (await after.pages(BUILDER).page(null)).rows.map(
      (one) => one.row,
    );
    expect([
      kept.kind === "read" ? kept.held.words.map((one) => one.words) : kept,
      modes(later),
      rows.flatMap((row) =>
        row.kind === "person" || row.kind === "agent" ? [row.words] : [],
      ),
    ]).toEqual([
      ["put jam on the shelf"],
      [["prompt", "put jam on the shelf"]],
      ["put jam on the shelf", "jam is on"],
    ]);
  });

  const diesUnread = async (
    conversation: Conversation,
    fed: ReturnType<typeof fedRunning>,
    delivery: Delivery,
  ): Promise<void> => {
    expect(await conversation.deliver(delivery)).toEqual({ kind: "started" });
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
  };

  const heldWords = async (b: Bench): Promise<readonly string[]> => {
    const kept = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    return kept.kind === "read"
      ? kept.held.words.map((one) => one.words)
      : [kept.why];
  };

  test("Tend's own ask for a hand-off that a program dies before starting is not put back in line", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const written = conversation.handOffTurn("write your hand-off");
    await settle();
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    expect([await written, await heldWords(b)]).toEqual([
      { kind: "wrote", words: "" },
      [],
    ]);
  });

  test("the notice and the FYIs a turn carried go again with its anonymous words when its program dies before starting it, and none of their rows is written twice", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.notify("the board moved");
    await conversation.fyi({
      by: PEER,
      words: "FYI from peer (t-peer):\n\npears are low",
      kind: "fyi",
      id: SayId.spelled("fyi-pears"),
      goes: "now",
      files: [],
      pointed: [],
      letter: { words: "pears are low", about: { kind: "fyi" } },
      pressed: null,
      from: "here",
      seen: null,
    });
    await diesUnread(conversation, fed, person("put jam on the shelf"));
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "jam is on" }]);
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      (await launched(later)).running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await reopened.carry();
    for (
      let turn = 0;
      turn < 20 &&
      (later.deliveries().length === 0 || reopened.state().kind !== "idle");
      turn += 1
    )
      await settle();
    const rows = (await after.pages(BUILDER).page(null)).rows.map(
      (one) => one.row,
    );
    expect(modes(later)).toEqual([
      [
        "prompt",
        "the board moved\n\nFYI from peer (t-peer):\n\npears are low\n\nput jam on the shelf",
      ],
    ]);
    expect(
      rows.flatMap((row) =>
        row.kind === "person" || row.kind === "agent" || row.kind === "mail"
          ? [row.words]
          : [],
      ),
    ).toEqual([
      "the board moved",
      "pears are low",
      "put jam on the shelf",
      "jam is on",
    ]);
  });

  test("an uncertain prompt after a failed reopen is handed over only as history when the person starts fresh", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await diesUnread(conversation, fed, say("put jam on the shelf", "say-jam"));
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "jam is on" }]);
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      (await launched(later)).running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await b.w.world.files.createDirAll("/tend/runs/reopened");
    await after.handOff(
      BUILDER,
      {
        kind: "unreopened",
        on: ProgramName.spelled("fake"),
        why: "it ended before its first turn",
      },
      "/tend/runs/reopened",
    );
    await reopened.carry();
    expect(modes(later)).toEqual([]);
    await reopened.deliver(say("check the shelf", "say-check"));
    for (let turn = 0; turn < 20 && later.deliveries().length === 0; turn += 1)
      await settle();
    const prompt = later.deliveries()[0]?.text ?? "";
    expect(prompt.split("put jam on the shelf")).toHaveLength(2);
    expect(prompt.split(CLOSES)[0]).toContain(
      "The person: put jam on the shelf",
    );
    expect(prompt.split(CLOSES)[0]).toContain("Delivery unconfirmed.");
    expect(prompt.split(CLOSES)[1]).toBe("\n\ncheck the shelf");
  });

  const PEARS_LOW: Delivery = {
    by: PEER,
    words: "FYI from peer (t-peer):\n\npears are low",
    kind: "fyi",
    id: SayId.spelled("fyi-pears"),
    goes: "now",
    files: [],
    pointed: [],
    letter: { words: "pears are low", about: { kind: "fyi" } },
    pressed: null,
    from: "here",
    seen: null,
  };

  test("a Continue pressed while a put-back letter waits behind a stop takes none of what the letter carried, and the letter's row is written once", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.fyi(PEARS_LOW);
    await diesUnread(conversation, fed, letter("stock the jam", "say-letter"));
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "carrying on" }]);
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      (await launched(later)).running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await reopened.stop(PERSON);
    await reopened.carryOn("Carry on.");
    for (let turn = 0; turn < 20 && reopened.state().kind !== "idle"; turn += 1)
      await settle();
    later.play([{ kind: "say", text: "jam stocked" }]);
    for (
      let turn = 0;
      turn < 20 &&
      (later.deliveries().length < 2 || reopened.state().kind !== "idle");
      turn += 1
    )
      await settle();
    const rows = (await after.pages(BUILDER).page(null)).rows.map(
      (one) => one.row,
    );
    expect(modes(later)).toEqual([
      ["prompt", "Carry on."],
      [
        "prompt",
        "FYI from peer (t-peer):\n\npears are low\n\nMail from peer (t-peer):\n\nstock the jam",
      ],
    ]);
    expect(
      rows.filter((row) => row.kind === "mail" && row.words === "stock the jam")
        .length,
    ).toBe(1);
  });

  test("going back to an earlier message clears FYIs left by an uncertain prompt that can no longer be withdrawn", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.fyi(PEARS_LOW);
    await diesUnread(conversation, fed, say("one", "s-1"));
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      fedRunning().running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const withdrawn = await reopened.withdraw(SayId.spelled("s-1"), "here");
    const one = (await after.pages(BUILDER).page(null)).rows.find(
      (row) => row.row.kind === "person" && row.row.words === "one",
    )!.n;
    const gone = await after.goBack(BUILDER, one, async () => null);
    const next = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    next.play([{ kind: "say", text: "two it is" }]);
    const third = b
      .again()
      .open(
        BUILDER,
        (await launched(next)).running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
    await settle();
    await third.deliver(say("two", "s-2"));
    for (let turn = 0; turn < 20 && next.deliveries().length === 0; turn += 1)
      await settle();
    expect([withdrawn.kind, gone.kind, modes(next)]).toEqual([
      "refused",
      "wentBack",
      [["prompt", "two"]],
    ]);
  });

  test("anonymous words that a second program also dies before starting are dropped with a note saying Tend could not get them to a program", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await diesUnread(conversation, fed, person("put jam on the shelf"));
    const again = fedRunning();
    const after = b.again();
    const reopened = after.open(
      BUILDER,
      again.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await reopened.carry();
    again.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    const rows = (await after.pages(BUILDER).page(null)).rows.map(
      (one) => one.row,
    );
    expect(rows.filter((row) => row.kind === "note")).toEqual([
      { kind: "note", words: NEVER_READ, detail: "put jam on the shelf" },
    ]);
  });

  test("anonymous words put back once are not put back again when the next program also dies before starting them", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await diesUnread(conversation, fed, person("put jam on the shelf"));
    const once = await heldWords(b);
    const again = fedRunning();
    const reopened = b
      .again()
      .open(BUILDER, again.running, STEERS, FOUR_IMAGES, ON_FAKE);
    await settle();
    await reopened.carry();
    again.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    expect([once, await heldWords(b)]).toEqual([["put jam on the shelf"], []]);
  });

  test("a replacement reconciles the on-disk steer before accepting fresh words", async () => {
    const { b, stop } = await steeredInto();
    stop.abort();
    const kept = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "pears are on" }]);
    const reopened = b
      .again()
      .open(
        BUILDER,
        (await launched(later)).running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
    await settle();
    await reopened.deliver(say("and the figs", "say-figs"));
    await settle();
    expect([
      kept.kind === "read" ? kept.held.words.map((one) => one.words) : kept,
      modes(later),
    ]).toEqual([["and the pears"], [["prompt", "and the figs"]]]);
  });

  test("a person's stop pressed while it is still being handed over takes its place in order: the stop gives it back once the program has stopped, and it never runs after", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const gate = Promise.withResolvers<void>();
    const gated: Running = {
      ...fed.running,
      deliver: async (delivery) => {
        if (delivery.mode === "steer") await gate.promise;
        return fed.running.deliver(delivery);
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      gated,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(
      await conversation.deliver(say("put jam on the shelf", "say-jam")),
    ).toEqual({ kind: "started" });
    for (const event of [{ kind: "turn-started" }, ...tool("item-1")] as const)
      fed.feed(event);
    await settle();
    const steering = conversation.deliver(say("and the pears", "say-pears"));
    await settle();
    const stopping = conversation.stop(PERSON);
    gate.resolve();
    expect(await steering).toEqual({ kind: "steered" });
    fed.feed({ kind: "turn-ended" });
    expect(await stopping).toEqual({
      withdrawn: [{ words: "and the pears", files: [] }],
    });
    expect(await conversation.deliver(say("next thing", "say-next"))).toEqual({
      kind: "started",
    });
    fed.feed({ kind: "turn-started" });
    await settle();
    await settle();
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf", "next thing"]);
  });

  test("sent again with its id once the conversation has forgotten the first send, it is answered as steering and not steered twice", async () => {
    const { conversation, seen, stop } = await steeredInto();
    for (const n of Array.from({ length: SAYS_KEPT }, (_, at) => at))
      await conversation.deliver(say(`and more ${n}`, `say-more-${n}`));
    const again = await conversation.deliver(say("and the pears", "say-pears"));
    await settle();
    stop.abort();
    expect([
      again,
      (queuesIn(seen).at(-1) ?? []).filter(
        (one) => String(one.id) === "say-pears",
      ).length,
    ]).toEqual([{ kind: "steered" }, 1]);
  });

  test("said read by the program only after the person's stop has ended its run and given it back, it is said all the same", async () => {
    const { b, fed, conversation, stop } = await steeredInto();
    for (const event of tool("item-1")) fed.feed(event);
    await settle();
    const stopping = conversation.stop(PERSON);
    fed.feed({ kind: "turn-ended" });
    const answer = await stopping;
    fed.feed({ kind: "steered-in" });
    await settle();
    await settle();
    stop.abort();
    expect(answer).toEqual({
      withdrawn: [{ words: "and the pears", files: [] }],
    });
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf", "and the pears"]);
  });

  test("read by the program while the person's stop is ending its run, it is said where it was read and not given back", async () => {
    const { b, fed, conversation, stop } = await steeredInto();
    for (const event of tool("item-1")) fed.feed(event);
    await settle();
    const stopping = conversation.stop(PERSON);
    await settle();
    fed.feed({ kind: "steered-in" });
    fed.feed({ kind: "turn-ended" });
    const answer = await stopping;
    stop.abort();
    expect(answer).toEqual({ withdrawn: [] });
    expect(
      (await b.rows())
        .filter((row) => row.kind === "person")
        .map((row) => row.words),
    ).toEqual(["put jam on the shelf", "and the pears"]);
  });
});

const fedRunning = (): {
  readonly running: Running;
  feed(event: ProgramEvent): void;
} => {
  const queue: ProgramEvent[] = [];
  const wakes: (() => void)[] = [];
  const running: Running = {
    deliver: async () => ({ kind: "taken" }),
    events: () =>
      (async function* () {
        for (;;) {
          const next = queue.shift();
          if (next === undefined)
            await new Promise<void>((resolve) => {
              wakes.push(resolve);
            });
          else yield next;
        }
      })(),
    stop: async () => ({ kind: "nothing-running" }),
    answer: async () => ({
      kind: "not-waiting",
      why: "fed program asks nothing",
    }),
    recheckBackground: async () => {},
    compact: async () => ({ kind: "taken" }),
  };
  return {
    running,
    feed: (event) => {
      queue.push(event);
      for (const woken of wakes.splice(0)) woken();
    },
  };
};

describe("a turn's end tells who began it and what follows it", () => {
  const ended = (told: readonly TurnEvent[]) =>
    told.flatMap((event) =>
      event.kind === "ended"
        ? [{ begun: event.begun, after: event.after }]
        : [],
    );

  const turnOf = async (fed: ReturnType<typeof fedRunning>): Promise<void> => {
    fed.feed({ kind: "turn-started" });
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
  };

  test("a turn begun by the person, by a Tendy's mail, by Tend or by the program itself is told so when it ends, and nothing follows it", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    for (const delivery of [
      person("put jam on the shelf"),
      mail("the shelf is yours"),
      wake("Tend wakes you"),
    ]) {
      await conversation.deliver(delivery);
      await turnOf(fed);
    }
    await turnOf(fed);
    expect(ended(b.told)).toEqual([
      { begun: PERSON, after: "nothing" },
      { begun: PEER, after: "nothing" },
      { begun: TEND_HAND, after: "nothing" },
      { begun: { kind: "program" }, after: "nothing" },
    ]);
  });

  test("a turn that ends with words waiting for the next is told as followed by them", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.deliver(person("put jam on the shelf"));
    fed.feed({ kind: "turn-started" });
    await settle();
    await conversation.deliver(mail("and the honey"));
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    expect(ended(b.told)).toEqual([{ begun: PERSON, after: "queued" }]);
  });

  for (const end of [
    { kind: "context-reset", summary: null },
    { kind: "compaction-failed" },
  ] as const) {
    test(`after ${end.kind} mid-turn, Send reaches that turn and Queue waits`, async () => {
      const b = bench(STEERS, null);
      const fed = fedRunning();
      const conversation = b.kept.open(
        BUILDER,
        fed.running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
      await settle();
      await conversation.deliver(say("start", "say-start"));
      fed.feed({ kind: "turn-started" });
      fed.feed({ kind: "compacting" });
      await settle();
      await conversation.deliver(sayAfter("later", "say-later"));
      expect(await conversation.deliver(say("now", "say-now"))).toEqual({
        kind: "held",
        why: "compacting",
      });
      fed.feed(end);
      fed.feed({ kind: "steered-in" });
      await settle();
      const words = async () =>
        (await b.rows()).flatMap((row) =>
          row.kind === "person" ? [row.words] : [],
        );
      expect(await words()).toEqual(["start", "now"]);
      fed.feed({ kind: "turn-ended" });
      await settle();
      expect(await words()).toEqual(["start", "now", "later"]);
    });
  }

  test("a turn's end names who sent the mail it held: not what waits for the next turn, nor what a stop put back, and an ask to compact carries it to the turn after", async () => {
    const b = bench({ ...COMPACTS, steer: true }, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      { ...COMPACTS, steer: true },
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const from = (name: string): Delivery => ({
      ...letter(name, `mail-${name}`),
      by: { kind: "tendy", tendy: TendyId.spelled(`t-${name}`) },
    });
    const over = async (): Promise<void> => {
      fed.feed({ kind: "turn-ended" });
      await until(() => false);
    };
    await conversation.deliver(from("begins"));
    fed.feed({ kind: "turn-started" });
    await conversation.deliver(from("steered"));
    fed.feed({ kind: "steered-in" });
    await conversation.deliver({
      ...from("waits"),
      goes: "after",
    });
    await over();
    fed.feed({ kind: "turn-started" });
    await until(() => false);
    await conversation.compactWhenSettled("the jam");
    await over();
    fed.feed({ kind: "context-reset", summary: null });
    await until(() => false);
    fed.feed({ kind: "turn-started" });
    await over();
    await conversation.deliver(person("hello"));
    fed.feed({ kind: "turn-started" });
    await conversation.deliver(from("unread"));
    await conversation.stop(TEND_HAND);
    await over();
    expect(
      b.told.flatMap((event) =>
        event.kind === "ended"
          ? [
              [
                event.mail.map((one) => one.kind === "tendy" && one.tendy),
                event.goesOn,
              ],
            ]
          : [],
      ),
    ).toEqual([
      [["t-begins", "t-steered"], false],
      [["t-waits"], true],
      [["t-waits"], false],
      [[], false],
    ] as never);
  });

  test("a turn a restart cut off leaves the mail it held to the turn that carries it on, also when other mail goes first", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const opening = (kept: Conversations, running: Running): Conversation =>
      kept.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    const before = opening(b.kept, fed.running);
    await settle();
    await before.deliver(letter("the ask", "mail-1"));
    fed.feed({ kind: "turn-started" });
    await settle();
    await before.deliver({ ...letter("later", "mail-2"), by: TEND_HAND });
    await settle();
    const later = b.again();
    const told: TurnEvent[] = [];
    const watching = new AbortController();
    void (async () => {
      for await (const { event } of later.events.subscribe(watching.signal))
        told.push(event);
    })();
    const next = fedRunning();
    const after = opening(later, next.running);
    await after.deliver(wake("Continue the interrupted work."));
    for (const _ of [1, 2]) {
      next.feed({ kind: "turn-started" });
      next.feed({ kind: "turn-ended" });
      await until(() => false);
    }
    watching.abort();
    expect(
      told.flatMap((event) =>
        event.kind === "ended" ? [[event.mail, event.goesOn]] : [],
      ),
    ).toEqual([
      [[PEER, TEND_HAND], true],
      [[PEER, TEND_HAND], false],
    ]);
  });

  test("background work the program runs is told as it starts and stops, a turn that ends while it runs is followed by it, and the program's exit tells it is over", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.deliver(person("watch the oven"));
    fed.feed({ kind: "turn-started" });
    fed.feed({ kind: "background", work: "running" });
    fed.feed({ kind: "background", work: "running" });
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    fed.feed({ kind: "exited", code: 0 });
    await settle();
    await settle();
    expect(
      b.told.flatMap((event) =>
        event.kind === "background"
          ? [event.work]
          : event.kind === "ended"
            ? [event.after]
            : [],
      ),
    ).toEqual(["running", "background", "none"]);
  });
});

describe("a compaction, a switch and a start over are rows of their own", () => {
  test("when the program says its context was reset, a compaction row is written where the compaction was, with no summary said", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    for (const event of [
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "compacting" },
      { kind: "compaction-failed" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    expect(await b.rows()).toEqual([
      { kind: "compacted", summary: { kind: "unsaid" } },
    ]);
  });

  test("a compaction the program summed up is a row with its summary said, and the summary's whole is read back when the row cut it", async () => {
    const LONG = Array.from(
      { length: KEPT_BYTES },
      (_, n) => `point ${n}`,
    ).join("\n");
    const b = bench(NONE, null);
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    for (const event of [
      { kind: "compacting" },
      { kind: "context-reset", summary: "We read the plan." },
      { kind: "compacting" },
      { kind: "context-reset", summary: LONG },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    const rows = (await b.kept.pages(BUILDER).page(null)).rows;
    const [short, long] = rows.map((one) => one.row);
    const whole = await b.kept.pages(BUILDER).whole(rows[1]!.n, "summary", 0);
    expect([
      short,
      long?.kind === "compacted" && long.summary.kind === "said"
        ? long.summary.cut.kind
        : null,
      whole.kind === "read" ? whole.segment.text.slice(0, 7) : whole,
    ]).toEqual([
      {
        kind: "compacted",
        summary: {
          kind: "said",
          words: "We read the plan.",
          cut: { kind: "whole" },
        },
      },
      "cut",
      "point 0",
    ]);
  });

  test("while the program compacts, the conversation works on compacting, and it is idle again once the context is reset or the compaction failed", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    const states = [];
    for (const event of [
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "compacting" },
      { kind: "compaction-failed" },
    ] as const) {
      const before = b.touches();
      fed.feed(event);
      await settle();
      await settle();
      states.push([conversation.state(), b.touches() > before]);
    }
    expect(states).toEqual([
      [{ kind: "working", verb: "compacting", silentFor: null }, true],
      [{ kind: "idle" }, true],
      [{ kind: "working", verb: "compacting", silentFor: null }, true],
      [{ kind: "idle" }, true],
    ]);
  });

  test("a switch names the route it left and the route it took, as the person listed the program, its model and its effort, why it moved, when the route it left frees, what the provider said, and its caveats; with no hand-off the program keeps its own conversation", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const from: Route = {
      program: ProgramName.spelled("pi"),
      credential: { kind: "own" },
      model: "deepseek" as never,
      effort: "low" as never,
    };
    const to: Route = {
      program: ProgramName.spelled("codex"),
      credential: { kind: "own" },
      model: null,
      effort: null,
    };
    await conversation.switched({
      from,
      to,
      why: "spent",
      frees: "2026-11-11T16:30:00.000Z",
      said: "You've hit your limit · resets 4:30pm",
      caveats: ["pi is spent."],
    });
    expect(await b.rows()).toEqual([
      {
        kind: "switched",
        from: {
          program: "pi",
          credential: { kind: "own" },
          model: "deepseek",
          modelShown: "deepseek",
          effort: "low",
        },
        to: {
          program: "codex",
          credential: { kind: "own" },
          model: null,
          modelShown: null,
          effort: null,
        },
        why: "spent",
        frees: "2026-11-11T16:30:00.000Z",
        said: "You've hit your limit · resets 4:30pm",
        handed: null,
        caveats: ["pi is spent."],
      } as never,
    ]);
  });

  test("a start over is a row of its own", async () => {
    const b = bench(NONE, null);
    await b.kept.startedOver(BUILDER);
    expect(await b.rows()).toEqual([{ kind: "startedOver" }]);
  });
});

describe("a compaction the Tendy asks for itself, with a note of what to keep (from the old daemon's sessions.compact)", () => {
  const KEEP = "The plan for Fern is in plan.md; the branch is fern/shelf.";
  const ASKED_ROW = {
    kind: "note" as const,
    words: `Asked to compact its conversation once the turn ends, keeping: ${KEEP}`,
    detail: null,
  };
  const CARRY_ON = `Tend compacted your conversation as you asked. What you asked to keep:\n${KEEP}\n\nCarry on.`;
  const keptNotes = (program: FakeProgram): readonly unknown[] =>
    program
      .traffic()
      .flatMap((traffic) =>
        traffic.kind === "sent" && traffic.message.startsWith('{"compact"')
          ? [JSON.parse(traffic.message).keep]
          : [],
      );

  test("asked inside a turn, it waits for the turn to end, compacts with the note, then tells the Tendy to carry on from the note before the mail that waited", async () => {
    const { b, conversation } = await busy(COMPACTS);
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    expect(await conversation.deliver(mail("from Moss"))).toEqual({
      kind: "queued",
    });
    expect(keptNotes(b.program)).toEqual([]);
    b.freeCalls();
    await settle();
    await settle();
    expect([keptNotes(b.program), conversation.state()]).toEqual([
      [KEEP],
      { kind: "working", verb: "compacting", silentFor: null },
    ]);
    b.program.carryOn();
    await settle();
    await settle();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "start"],
      ["prompt", CARRY_ON],
      ["prompt", "from Moss"],
    ]);
    expect(
      (await b.rows()).filter(
        (row) => row.kind === "note" || row.kind === "compacted",
      ),
    ).toEqual([ASKED_ROW, { kind: "compacted", summary: { kind: "unsaid" } }]);
  });

  test("a second ask before it runs replaces the note, an ask while the program compacts is refused, and a program that cannot compact refuses in words", async () => {
    const { b, conversation } = await busy(COMPACTS);
    expect(await conversation.compactWhenSettled("an older note")).toBeNull();
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    b.freeCalls();
    await settle();
    await settle();
    expect(await conversation.compactWhenSettled("while it compacts")).toEqual({
      kind: { kind: "invalid" },
      why: "The conversation is compacting now; ask again once it has finished.",
    });
    expect(keptNotes(b.program)).toEqual([KEEP]);
    const cannot = await busy(NONE);
    expect(await cannot.conversation.compactWhenSettled(KEEP)).toEqual({
      kind: { kind: "invalid" },
      why: "This conversation's program cannot compact it.",
    });
  });

  test("a compaction that fails tells the Tendy so with its note, and the conversation is as it was", async () => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    const taken: string[] = [];
    const conversation = b.kept.open(
      BUILDER,
      {
        ...fed.running,
        deliver: async (delivery) => {
          taken.push(delivery.text);
          return { kind: "taken" };
        },
      },
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    fed.feed({ kind: "turn-started" });
    await settle();
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    fed.feed({ kind: "compacting" });
    fed.feed({ kind: "compaction-failed" });
    await settle();
    await settle();
    expect(taken).toEqual([
      `The compaction you asked for did not run: the program said it failed. Your conversation is as it was. What you asked to keep:\n${KEEP}\n\nCarry on.`,
    ]);
  });

  const restartedWith = async (b: Bench) => {
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      COMPACTS,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = b
      .again()
      .open(BUILDER, running, COMPACTS, FOUR_IMAGES, ON_FAKE);
    await settle();
    await next.deliver(person("from Moss"));
    await settle();
    await settle();
    return program;
  };

  const keptKeep = async (b: Bench): Promise<string | null> => {
    const read = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    return read.kind === "read" ? read.held.keep : `unreadable: ${read.why}`;
  };

  test("a start over clears the ask with the conversation it was asked for: the kept record reads no note, and after a restart nothing compacts and no carry-on is sent", async () => {
    const { b, conversation } = await busy(COMPACTS);
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    await conversation.rest(PERSON);
    await b.kept.startedOver(BUILDER);
    const kept = await keptKeep(b);
    const program = await restartedWith(b);
    expect([kept, keptNotes(program), modes(program)]).toEqual([
      null,
      [],
      [["prompt", "from Moss"]],
    ]);
  });

  test("going back to an earlier message clears the ask: the kept record reads no note, and after a restart nothing compacts and no carry-on is sent", async () => {
    const { b, conversation } = await busy(COMPACTS);
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    await conversation.stop(PERSON);
    b.freeCalls();
    await settle();
    await settle();
    const start = (await b.kept.pages(BUILDER).page(null)).rows.find(
      (one) => one.row.kind === "person" && one.row.words === "start",
    )!.n;
    expect(await b.kept.goBack(BUILDER, start, async () => null)).toEqual({
      kind: "wentBack",
      words: "start",
      replaced: "",
    });
    const kept = await keptKeep(b);
    const program = await restartedWith(b);
    expect([kept, keptNotes(program), modes(program)]).toEqual([
      null,
      [],
      [["prompt", "from Moss"]],
    ]);
  });

  test("the ask is kept on disk: after a daemon restart the conversation compacts with the note before it takes the words that wake it", async () => {
    const { b, conversation } = await busy(COMPACTS);
    expect(await conversation.compactWhenSettled(KEEP)).toBeNull();
    await conversation.rest(PERSON);
    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      COMPACTS,
      b.w.world,
    );
    const { running } = await launched(program);
    const next = restarted.open(
      BUILDER,
      running,
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(await next.deliver(mail("from Moss"))).toEqual({
      kind: "held",
      why: "compacting",
    });
    expect(keptNotes(program)).toEqual([KEEP]);
    await settle();
    program.carryOn();
    await settle();
    await settle();
    expect(modes(program)).toEqual([
      ["prompt", CARRY_ON],
      ["prompt", "from Moss"],
    ]);
  });
});

describe("which turns end as work and which as a compaction", () => {
  const COMPACTIONS: readonly (readonly [string, readonly ProgramEvent[]])[] = [
    [
      "Claude Code, which resets the context and then runs a turn of its own for the compaction",
      [
        { kind: "compacting" },
        { kind: "context-reset", summary: null },
        { kind: "turn-started" },
        { kind: "turn-ended" },
      ],
    ],
    [
      "Codex, which runs the compaction inside a turn of its own",
      [
        { kind: "turn-started" },
        { kind: "compacting" },
        { kind: "context-reset", summary: null },
        { kind: "turn-ended" },
      ],
    ],
    [
      "Pi, which compacts with no turn",
      [
        { kind: "compacting" },
        { kind: "context-reset", summary: "Kept the plan." },
      ],
    ],
    [
      "OpenCode, which compacts with no turn",
      [{ kind: "compacting" }, { kind: "context-reset", summary: null }],
    ],
    [
      "a compaction that fails",
      [{ kind: "compacting" }, { kind: "compaction-failed" }],
    ],
    [
      "Claude Code, whose compaction fails inside a turn of its own",
      [
        { kind: "compacting" },
        { kind: "turn-started" },
        { kind: "compaction-failed" },
        { kind: "turn-ended" },
      ],
    ],
  ];

  const endsOf = (told: readonly TurnEvent[]): readonly TurnEvent[] =>
    told.filter((event) => event.kind === "ended");

  test.each(COMPACTIONS.map(([named, events]) => [named, events] as const))(
    "a compaction the person asks of %s ends no turn of work, and the next turn the words start ends as work, as does one the program then begins by itself",
    async (_named, events) => {
      const b = bench(COMPACTS, null);
      const fed = fedRunning();
      const conversation = b.kept.open(
        BUILDER,
        fed.running,
        COMPACTS,
        FOUR_IMAGES,
        ON_FAKE,
      );
      await settle();
      expect(await conversation.compact()).toBeNull();
      for (const event of events) fed.feed(event);
      await settle();
      await settle();
      const afterCompaction = endsOf(b.told);
      expect(await conversation.deliver(person("go on"))).toEqual({
        kind: "started",
      });
      for (const event of [
        { kind: "turn-started" },
        { kind: "turn-ended" },
        { kind: "turn-started" },
        { kind: "turn-ended" },
      ] as const)
        fed.feed(event);
      await settle();
      await settle();
      expect([
        afterCompaction.filter(
          (event) => event.kind === "ended" && event.of === "work",
        ),
        endsOf(b.told).slice(afterCompaction.length),
      ]).toEqual([
        [],
        [
          {
            kind: "ended",
            of: "work",
            how: "itself",
            on: ON_FAKE,
            begun: { kind: "person" },
            after: "nothing",
            mail: [],
            goesOn: false,
          },
          {
            kind: "ended",
            of: "work",
            how: "itself",
            on: ON_FAKE,
            begun: { kind: "program" },
            after: "nothing",
            mail: [],
            goesOn: false,
          },
        ],
      ]);
    },
  );

  test("after a compaction that failed, a turn the program begins by itself ends as work", async () => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(await conversation.compact()).toBeNull();
    for (const event of [
      { kind: "compacting" },
      { kind: "compaction-failed" },
      { kind: "turn-started" },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    expect(endsOf(b.told)).toEqual([
      {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ON_FAKE,
        begun: { kind: "program" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
    ]);
  });

  test("a turn the program begins by itself, with no compaction asked, ends as work, and so does a compaction the program runs inside a turn of work", async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    for (const event of [
      { kind: "turn-started" },
      { kind: "turn-ended" },
      { kind: "turn-started" },
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await settle();
    await settle();
    expect(endsOf(b.told)).toEqual([
      {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ON_FAKE,
        begun: { kind: "program" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
      {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ON_FAKE,
        begun: { kind: "program" },
        after: "nothing",
        mail: [],
        goesOn: false,
      },
    ]);
  });
});

describe("a conversation left idle compacts before its prompt cache expires (from T3 Code's idle compaction)", () => {
  const HOUR = 3_600_000;
  const LARGE_HOUR = (): readonly ProgramEvent[] => [
    { kind: "cache-kept", forMs: HOUR },
    contextOf(250_000),
  ];
  const contextOf = (used: number): ProgramEvent => ({
    kind: "facts",
    facts: [
      {
        id: "context",
        label: "context",
        value: "",
        gauge: { used, size: 1_000_000, percent: 25 },
      },
    ],
  });

  test("finishing an idle turn's last write after shutdown cannot rearm its idle timer", async () => {
    const { files } = fakeWorld(FAKE_START).world;
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const b = bench(COMPACTS, {
      ...files,
      appendPrivate: async (path, bytes) => {
        if (new TextDecoder().decode(bytes).includes('"edge":"ended"')) {
          started.resolve();
          await finish.promise;
        }
        await files.appendPrivate(path, bytes);
      },
    });
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, COMPACTS, FOUR_IMAGES, ON_FAKE);
    fed.feed({ kind: "turn-started" });
    for (const event of LARGE_HOUR()) fed.feed(event);
    fed.feed({ kind: "turn-ended" });
    await started.promise;
    const closing = b.shutdown();
    finish.resolve();
    await closing;
    expect(b.w.clock.pending()).toEqual([]);
  });

  test("a turn that ends with a message the program never said it read is at work until that message is written, so its compaction is due the moment it rests", async () => {
    const { files } = fakeWorld(FAKE_START).world;
    const started = Promise.withResolvers<void>();
    const finish = Promise.withResolvers<void>();
    const can: Capabilities = { ...COMPACTS, steer: true };
    const b = bench(can, {
      ...files,
      appendPrivate: async (path, bytes) => {
        if (new TextDecoder().decode(bytes).includes("one more thing")) {
          started.resolve();
          await finish.promise;
        }
        await files.appendPrivate(path, bytes);
      },
    });
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      can,
      FOUR_IMAGES,
      ON_FAKE,
    );
    fed.feed({ kind: "turn-started" });
    await until(() => conversation.state().kind === "working");
    await conversation.deliver(person("one more thing"));
    for (const event of LARGE_HOUR()) fed.feed(event);
    fed.feed({ kind: "turn-ended" });
    await started.promise;
    expect(conversation.state().kind).toBe("working");
    finish.resolve();
    await until(() => conversation.state().kind === "idle");
    conversation.hastenCompaction();
    expect(conversation.state().kind).toBe("working");
  });

  const afterIdleTurnAnswering = async (
    answer: Awaited<ReturnType<Running["compact"]>>,
    events: readonly ProgramEvent[],
  ) => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    let compactions = 0;
    const running: Running = {
      ...fed.running,
      recheckBackground: async () => {},
      compact: async () => {
        compactions += 1;
        return answer;
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      running,
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    for (const event of [
      { kind: "turn-started" } as const,
      ...events,
      { kind: "turn-ended" } as const,
    ])
      fed.feed(event);
    await until(() => conversation.settled());
    await settle();
    const after = async (ms: number): Promise<number> => {
      b.w.clock.advance(ms);
      await settle();
      await settle();
      return compactions;
    };
    return { b, fed, conversation, after };
  };

  const afterIdleTurn = (events: readonly ProgramEvent[]) =>
    afterIdleTurnAnswering({ kind: "taken" }, events);

  test("a large conversation compacts two minutes before its hour-long cache expires, not sooner, shows why while it compacts, and writes no row of its own", async () => {
    const { b, fed, conversation, after } = await afterIdleTurn(LARGE_HOUR());
    expect(await after(HOUR - 2 * 60_000 - 1)).toBe(0);
    expect(await after(1)).toBe(1);
    const rows = (await b.rows()).length;
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "compacting before the cache expires",
      silentFor: null,
    });
    for (const event of [
      { kind: "turn-started" },
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await until(() => conversation.state().kind === "idle");
    expect(await conversation.compact()).toBeNull();
    expect([
      conversation.state(),
      (await b.rows()).slice(rows).map((row) => row.kind),
    ]).toEqual([
      { kind: "working", verb: "compacting", silentFor: null },
      ["compacted"],
    ]);
  });

  test("a compaction that fails is not tried again on the same cache, though the program then runs a turn of its own", async () => {
    const { fed, conversation, after } = await afterIdleTurn(LARGE_HOUR());
    expect(await after(HOUR - 2 * 60_000)).toBe(1);
    for (const event of [
      { kind: "compacting" },
      { kind: "compaction-failed" },
      { kind: "turn-started" },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await until(() => conversation.settled());
    await settle();
    expect(await after(60_000)).toBe(1);
  });

  test("a five-minute cache compacts at three minutes", async () => {
    const { after } = await afterIdleTurn([
      { kind: "cache-kept", forMs: 300_000 },
      contextOf(250_000),
    ]);
    expect(await after(3 * 60_000 - 1)).toBe(0);
    expect(await after(1)).toBe(1);
  });

  test("a conversation under 200K tokens, or whose last request kept no cache it could name, is left alone", async () => {
    const small = await afterIdleTurn([
      { kind: "cache-kept", forMs: HOUR },
      contextOf(199_999),
    ]);
    const unknown = await afterIdleTurn([
      { kind: "cache-kept", forMs: HOUR },
      { kind: "cache-kept", forMs: null },
      contextOf(250_000),
    ]);
    expect([await small.after(HOUR), await unknown.after(HOUR)]).toEqual([
      0, 0,
    ]);
  });

  test("a turn that starts before the time cancels the compaction, and the next idle spell times it from that turn's cache", async () => {
    const { fed, conversation, after } = await afterIdleTurn(LARGE_HOUR());
    expect(await after(30 * 60_000)).toBe(0);
    expect(await conversation.deliver(person("one more thing"))).toEqual({
      kind: "started",
    });
    for (const event of [
      { kind: "turn-started" },
      { kind: "cache-kept", forMs: HOUR },
      contextOf(260_000),
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await until(() => conversation.settled());
    await settle();
    expect(await after(30 * 60_000)).toBe(0);
    expect(await after(28 * 60_000)).toBe(1);
  });

  test("a conversation the person stopped, or whose background work still runs, is not compacted", async () => {
    const stopped = await afterIdleTurn(LARGE_HOUR());
    await stopped.conversation.stop(PERSON);
    const working = await afterIdleTurn([
      ...LARGE_HOUR(),
      { kind: "background", work: "running" },
    ]);
    expect([await stopped.after(HOUR), await working.after(HOUR)]).toEqual([
      0, 0,
    ]);
  });

  test("a compaction counts as work from the moment its own time comes, before the program has taken it", async () => {
    const { b, conversation } = await afterIdleTurn(LARGE_HOUR());
    b.w.clock.advance(HOUR - 2 * 60_000);
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "compacting before the cache expires",
      silentFor: null,
    });
  });

  test("hastened, a compaction that is due runs at once, counts as work from that moment, and does not run again at its own time", async () => {
    const { fed, conversation, after } = await afterIdleTurn(LARGE_HOUR());
    conversation.hastenCompaction();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "compacting before the cache expires",
      silentFor: null,
    });
    conversation.hastenCompaction();
    expect(await after(0)).toBe(1);
    expect(conversation.state().kind).toBe("working");
    for (const event of [
      { kind: "turn-started" },
      { kind: "compacting" },
      { kind: "context-reset", summary: null },
      { kind: "turn-ended" },
    ] as const)
      fed.feed(event);
    await until(() => conversation.state().kind === "idle");
    conversation.hastenCompaction();
    expect(conversation.state()).toEqual({ kind: "idle" });
    expect(await after(HOUR)).toBe(1);
  });

  test("hastened with nothing due, or due but stopped, or due while the machine slept past its cache, a conversation stays idle and is not compacted", async () => {
    const small = await afterIdleTurn([
      { kind: "cache-kept", forMs: HOUR },
      contextOf(199_999),
    ]);
    const stopped = await afterIdleTurn(LARGE_HOUR());
    await stopped.conversation.stop(PERSON);
    const working = await afterIdleTurn([
      ...LARGE_HOUR(),
      { kind: "background", work: "running" },
    ]);
    const slept = await afterIdleTurn(LARGE_HOUR());
    slept.b.w.clock.hold(HOUR);
    const states: string[] = [];
    const compactions: number[] = [];
    for (const { conversation, after } of [small, stopped, working, slept]) {
      conversation.hastenCompaction();
      states.push(conversation.state().kind);
      compactions.push(await after(0));
    }
    expect([states, compactions]).toEqual([
      ["idle", "idle", "idle", "idle"],
      [0, 0, 0, 0],
    ]);
  });

  test("a hastened compaction the program refuses leaves the conversation idle, and is not asked again", async () => {
    const { conversation, after } = await afterIdleTurnAnswering(
      { kind: "refused", why: "it cannot now" },
      LARGE_HOUR(),
    );
    conversation.hastenCompaction();
    expect(await after(0)).toBe(1);
    expect(conversation.state()).toEqual({ kind: "idle" });
    conversation.hastenCompaction();
    expect(await after(HOUR)).toBe(1);
  });

  test("a conversation that is still busy when the time comes is not compacted", async () => {
    const { fed, conversation, after } = await afterIdleTurn(LARGE_HOUR());
    expect(await conversation.deliver(person("keep going"))).toEqual({
      kind: "started",
    });
    fed.feed({ kind: "turn-started" });
    expect(await after(HOUR)).toBe(0);
  });
});

describe("a compaction the person asks for (from the old daemon's compact)", () => {
  const why = (
    refusal: Awaited<ReturnType<Conversation["compact"]>>,
  ): string | null => refusal?.why ?? null;

  test("asked between turns, the program is told to compact, words said meanwhile wait for it, and they go once the context is reset", async () => {
    const b = bench(COMPACTS, null);
    const { conversation } = await b.open(b.program);
    expect(await conversation.compact()).toBeNull();
    expect(b.program.compactions()).toBe(1);
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "compacting",
      silentFor: null,
    });
    expect(await conversation.deliver(say("and then", "say-then"))).toEqual({
      kind: "held",
      why: "compacting",
    });
    await settle();
    expect(modes(b.program)).toEqual([]);
    b.program.carryOn();
    await settle();
    await settle();
    expect(modes(b.program)).toEqual([["prompt", "and then"]]);
    expect((await b.rows()).map((row) => row.kind)).toEqual([
      "compacted",
      "person",
    ]);
  });

  test("is refused in words while a turn runs, while it compacts already, and when the program cannot compact", async () => {
    const running = await busy(COMPACTS);
    const settling =
      "Wait for the conversation to settle before compacting it.";
    expect(why(await running.conversation.compact())).toBe(settling);
    const b = bench(COMPACTS, null);
    const twice = await b.open(b.program);
    await twice.conversation.compact();
    expect(why(await twice.conversation.compact())).toBe(settling);
    expect(b.program.compactions()).toBe(1);
    const cannot = bench(NONE, null);
    const plain = await cannot.open(cannot.program);
    expect(await plain.conversation.compact()).toEqual({
      kind: { kind: "invalid" },
      why: "This conversation's program cannot compact it.",
    });
    expect(running.b.program.compactions() + cannot.program.compactions()).toBe(
      0,
    );
  });

  test("while a turn runs the program is not asked at all, even one that would take it", async () => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    let asked = 0;
    const conversation = b.kept.open(
      BUILDER,
      {
        ...fed.running,
        recheckBackground: async () => {},
        compact: async () => {
          asked += 1;
          return { kind: "taken" };
        },
      },
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    fed.feed({ kind: "turn-started" });
    await settle();
    expect(why(await conversation.compact())).toBe(
      "Wait for the conversation to settle before compacting it.",
    );
    expect(asked).toBe(0);
  });

  test("a compaction the program ends without saying its context was reset is over when its turn ends: words that waited go, and the next compaction is taken", async () => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    const taken: string[] = [];
    const conversation = b.kept.open(
      BUILDER,
      {
        ...fed.running,
        deliver: async (delivery) => {
          taken.push(delivery.text);
          return { kind: "taken" };
        },
      },
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(await conversation.compact()).toBeNull();
    expect(await conversation.deliver(say("and then", "say-then"))).toEqual({
      kind: "held",
      why: "compacting",
    });
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    expect(taken).toEqual(["and then"]);
    fed.feed({ kind: "turn-started" });
    fed.feed({ kind: "turn-ended" });
    await settle();
    await settle();
    expect([conversation.state(), await conversation.compact()]).toEqual([
      { kind: "idle" },
      null,
    ]);
  });

  test("a program that exits while it compacts is not compacting any more", async () => {
    const b = bench(COMPACTS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      COMPACTS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    await conversation.compact();
    expect(conversation.state()).toEqual({
      kind: "working",
      verb: "compacting",
      silentFor: null,
    });
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    expect(conversation.state()).toEqual({ kind: "idle" });
  });

  test("a compaction asked of an ended program is refused as gone, and once a compaction resets the context the conversation is idle and takes words again", async () => {
    const b = bench(COMPACTS, null);
    const gone = await b.open(b.program);
    gone.end.abort();
    await settle();
    await settle();
    expect(await gone.conversation.compact()).toEqual({
      kind: { kind: "gone" },
      why: "the conversation's program has ended",
    });
    expect(gone.conversation.state()).toEqual({ kind: "idle" });
    const after = bench(COMPACTS, null);
    const compacted = await after.open(after.program);
    await compacted.conversation.compact();
    await settle();
    after.program.carryOn();
    await settle();
    await settle();
    expect(compacted.conversation.state()).toEqual({ kind: "idle" });
    expect(await compacted.conversation.deliver(person("still here"))).toEqual({
      kind: "started",
    });
  });
});

describe("the commands a program offers", () => {
  test("are the latest list it announced, replaced when it announces another, touching the roster each time, and gone with the run", async () => {
    const b = bench(COMPACTS, null);
    const { conversation } = await b.open(b.program);
    expect(conversation.offers()).toEqual({
      can: { steer: false, compact: true },
      commands: [],
    });
    const before = b.touches();
    b.program.announce([
      { name: "reload", description: "Reload the extensions", kind: "command" },
      { name: "review", description: null, kind: "command" },
    ]);
    await settle();
    expect(conversation.offers().commands).toEqual([
      { name: "reload", description: "Reload the extensions", kind: "command" },
      { name: "review", description: null, kind: "command" },
    ]);
    b.program.announce([
      { name: "review", description: null, kind: "command" },
    ]);
    await settle();
    expect(conversation.offers().commands).toEqual([
      { name: "review", description: null, kind: "command" },
    ]);
    expect(b.touches()).toBeGreaterThanOrEqual(before + 2);
    const next = await b.open(
      fakeProgram(
        "claude-code",
        ProgramName.spelled("fake"),
        STEERS,
        b.w.world,
      ),
    );
    expect(next.conversation.offers()).toEqual({
      can: { steer: true, compact: false },
      commands: [],
    });
  });
});

describe("the whole of a tool's output the row cut", () => {
  const LONG = Array.from({ length: KEPT_BYTES }, (_, n) => `line ${n}`).join(
    "\n",
  );

  const readAll = async (
    read: (from: number) => Promise<WholeRead>,
  ): Promise<string> => {
    let text = "";
    let from: number | null = 0;
    while (from !== null) {
      const one = await read(from);
      if (one.kind === "refused") throw new Error(one.why);
      text += one.segment.text;
      from = one.segment.next;
    }
    return text;
  };

  const used = async (b: Bench): Promise<number> => {
    const { conversation } = await b.open(b.program);
    b.program.play([
      {
        kind: "use",
        tool: "read",
        input: { path: "big.log" },
        output: [{ kind: "whole", text: LONG }],
        outcome: { kind: "done" },
      },
      { kind: "say", text: "read it" },
    ]);
    await conversation.deliver(person("read big.log"));
    await settle();
    const rows = (await b.kept.pages(BUILDER).page(null)).rows;
    const tool = rows.find((one) => one.row.kind === "tool");
    if (tool === undefined) throw new Error("no tool row");
    return tool.n;
  };

  test("is read back through the conversation's pages to the last byte, and again after a restart", async () => {
    const b = bench(NONE, null);
    const n = await used(b);
    expect(
      await readAll((from) => b.kept.pages(BUILDER).whole(n, "output", from)),
    ).toBe(LONG);
    expect(
      await readAll((from) =>
        b.again().pages(BUILDER).whole(n, "output", from),
      ),
    ).toBe(LONG);
  });

  test("goes when the conversation is forgotten", async () => {
    const b = bench(NONE, null);
    const n = await used(b);
    await b.kept.forget(BUILDER);
    expect([
      await b.again().pages(BUILDER).whole(n, "output", 0),
      await b.w.world.files.kind(`${UNDER}/${BUILDER}`),
    ]).toEqual([
      { kind: "refused", why: `this conversation has no row ${n}` },
      { kind: "missing" },
    ]);
  });

  test("goes when the conversation is started over, and its row then says so", async () => {
    const b = bench(NONE, null);
    const n = await used(b);
    await b.kept.startedOver(BUILDER);
    expect(await b.kept.pages(BUILDER).whole(n, "output", 0)).toEqual({
      kind: "refused",
      why: `the whole of row ${n}'s output is no longer kept: Tend lets the oldest go when a conversation holds more than it keeps of them, and all of them when it is started over`,
    });
  });
});

describe("words the person says after the run", () => {
  const liveOn = async (can: Capabilities) => {
    const b = bench(can, null);
    const opened = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "call", tool: "shelf_peek" }]);
    expect(
      await opened.conversation.deliver(say("first", "say-first")),
    ).toEqual({ kind: "started" });
    await settle();
    return { b, ...opened };
  };

  test("are never steered into a program that can steer: the turn hears nothing of them, and they start the next one, while words said now steer in past them", async () => {
    const { b, conversation } = await liveOn(STEERS);
    expect(
      await conversation.deliver(sayAfter("then the honey", "say-honey")),
    ).toEqual({ kind: "queued" });
    expect(
      await conversation.deliver(say("and the jam now", "say-jam")),
    ).toEqual({ kind: "steered" });
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["steer", "and the jam now"],
    ]);
    expect(conversation.coming()).toBeNull();
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["steer", "and the jam now"],
      ["prompt", "then the honey"],
    ]);
    expect((await b.rows()).filter((row) => row.kind === "mail")).toEqual([]);
  });

  test("are not steered in when the turn goes silent either, and the turn still hears nothing of them", async () => {
    const { b, conversation } = await liveOn(STEERS);
    await conversation.deliver(sayAfter("then the honey", "say-honey"));
    b.w.clock.advance(STALL_SILENCE_MS);
    await settle();
    expect([conversation.state(), modes(b.program)]).toEqual([
      { kind: "working", verb: "working", silentFor: STALL_SILENCE_MS },
      [["prompt", "first"]],
    ]);
  });

  test("are steered in by Steer now", async () => {
    const { b, conversation } = await liveOn(STEERS);
    await conversation.deliver(sayAfter("then the honey", "say-honey"));
    expect(await conversation.steer(SayId.spelled("say-honey"))).toEqual({
      kind: "steered",
    });
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["steer", "then the honey"],
    ]);
  });

  test("with no run live, words said after start a turn as words said now do", async () => {
    const b = bench(STEERS, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "on it" }]);
    expect(
      await conversation.deliver(sayAfter("stock the shelf", "say-stock")),
    ).toEqual({ kind: "started" });
    expect(modes(b.program)).toEqual([["prompt", "stock the shelf"]]);
  });

  test("the same id said twice is delivered once, said now or after", async () => {
    const { b, conversation } = await liveOn(STEERS);
    const after = await Promise.all([
      conversation.deliver(sayAfter("then the honey", "say-honey")),
      conversation.deliver(sayAfter("then the honey", "say-honey")),
    ]);
    const now = await Promise.all([
      conversation.deliver(say("and the jam", "say-jam")),
      conversation.deliver(say("and the jam", "say-jam")),
    ]);
    expect([after, now]).toEqual([
      [{ kind: "queued" }, { kind: "queued" }],
      [{ kind: "steered" }, { kind: "steered" }],
    ]);
    b.freeCalls();
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "first"],
      ["steer", "and the jam"],
      ["prompt", "then the honey"],
    ]);
  });

  test("are kept as words said after in what a conversation holds, so a daemon started anew still waits with them", async () => {
    const b = bench(NONE, null);
    const kept = {
      stopped: false,
      words: [
        sayAfter("then the honey", "say-honey"),
        say("and the jam", "say-jam"),
      ],
      notice: NO_NOTICE,
      keep: null,
      fyis: [],
      reading: [],
      unseen: null,
      putBack: null,
    };
    await writeHeld(b.w.world.files, "/tend/held.json", kept);
    expect(await readHeld(b.w.world.files, "/tend/held.json")).toEqual({
      kind: "read",
      held: kept,
    });
  });

  test("a line a press said is held with its press, and words held before presses were kept read as no press's", async () => {
    const b = bench(NONE, null);
    const pressed = {
      label: "Approve",
      tool: "messages.mail",
      input: {},
      region: RegionId.spelled("canvas"),
      drawnBy: { kind: "unknown" } as const,
      at: "2026-01-05T09:00:00.000Z",
    };
    const kept = {
      stopped: true,
      words: [{ ...sayAfter("ship it", "say-ship"), pressed }],
      notice: NO_NOTICE,
      keep: null,
      fyis: [],
      reading: [],
      unseen: null,
      putBack: null,
    };
    await writeHeld(b.w.world.files, "/tend/held.json", kept);
    const fromPress = await readHeld(b.w.world.files, "/tend/held.json");
    const { pressed: _dropped, ...before } = sayAfter(
      "then the honey",
      "say-honey",
    );
    await b.w.world.files.writePrivate(
      "/tend/held.json",
      new TextEncoder().encode(
        JSON.stringify({ stopped: false, words: [before], notice: NO_NOTICE }),
      ),
    );
    expect([
      fromPress,
      await readHeld(b.w.world.files, "/tend/held.json"),
    ]).toEqual([
      { kind: "read", held: kept },
      {
        kind: "read",
        held: {
          stopped: false,
          words: [sayAfter("then the honey", "say-honey")],
          notice: NO_NOTICE,
          keep: null,
          fyis: [],
          reading: [],
          unseen: null,
          putBack: null,
        },
      },
    ]);
  });

  test("words held with the cards they pointed at keep them, and words held before cards were pointed at read as pointing at none", async () => {
    const b = bench(NONE, null);
    const kept = {
      stopped: true,
      words: [
        {
          ...sayAfter("these", "say-these"),
          pointed: ["Plan", "Notes, drawn by Moss"],
        },
      ],
      notice: NO_NOTICE,
      keep: null,
      fyis: [],
      reading: [],
      unseen: null,
      putBack: null,
    };
    await writeHeld(b.w.world.files, "/tend/held.json", kept);
    const pointing = await readHeld(b.w.world.files, "/tend/held.json");
    const { pointed: _dropped, ...before } = sayAfter(
      "then the honey",
      "say-honey",
    );
    await b.w.world.files.writePrivate(
      "/tend/held.json",
      new TextEncoder().encode(
        JSON.stringify({ stopped: false, words: [before], notice: NO_NOTICE }),
      ),
    );
    expect([
      pointing,
      await readHeld(b.w.world.files, "/tend/held.json"),
    ]).toEqual([
      { kind: "read", held: kept },
      {
        kind: "read",
        held: {
          stopped: false,
          words: [sayAfter("then the honey", "say-honey")],
          notice: NO_NOTICE,
          keep: null,
          fyis: [],
          reading: [],
          unseen: null,
          putBack: null,
        },
      },
    ]);
  });
});

describe("a Tendy's draft", () => {
  test("is kept by the daemon, read back by a daemon started anew on the same folder, and an empty draft leaves no file", async () => {
    const b = bench(NONE, null);
    expect(await b.kept.draft(BUILDER)).toBe("");
    await b.kept.keepDraft(BUILDER, "half a thought");
    expect([
      await b.kept.draft(BUILDER),
      await b.again().draft(BUILDER),
    ]).toEqual(["half a thought", "half a thought"]);
    await b.kept.keepDraft(BUILDER, "");
    expect([
      await b.again().draft(BUILDER),
      await b.w.world.files.kind(`${UNDER}/${BUILDER}/${DRAFT_FILE}`),
    ]).toEqual(["", { kind: "missing" }]);
  });

  test("is replaced only over the version that was named, and the answer is always what is kept now", async () => {
    const b = bench(NONE, null);
    const first = await b.kept.heldDraft(BUILDER);
    const half = await b.kept.replaceDraft(BUILDER, first.version, "half");
    const refused = await b.kept.replaceDraft(BUILDER, first.version, "other");
    expect([first.draft, half.draft, refused]).toEqual(["", "half", half]);
    expect(await b.kept.heldDraft(BUILDER)).toEqual(half);
  });

  test("the same words written again are a new version, so a save that comes late finds its own gone", async () => {
    const b = bench(NONE, null);
    const { version } = await b.kept.heldDraft(BUILDER);
    const again = await b.kept.replaceDraft(BUILDER, version, "");
    const late = await b.kept.replaceDraft(BUILDER, version, "sent already");
    expect([again.draft, again.version === version, late]).toEqual([
      "",
      false,
      again,
    ]);
  });

  test("an older Tend's save and a daemon started anew make a new version too", async () => {
    const b = bench(NONE, null);
    const { version } = await b.kept.heldDraft(BUILDER);
    await b.kept.keepDraft(BUILDER, "kept");
    const taken = await b.kept.replaceDraft(BUILDER, version, "lost");
    const anew = await b.again().replaceDraft(BUILDER, taken.version, "lost");
    const one = await b.again().heldDraft(BUILDER);
    const other = await b.again().heldDraft(BUILDER);
    expect([taken.draft, anew.draft]).toEqual(["kept", "kept"]);
    expect(one.version).not.toBe(other.version);
  });

  test("two screens replacing the same draft at once never both do", async () => {
    const b = bench(NONE, null);
    const { version } = await b.kept.heldDraft(BUILDER);
    const said = await Promise.all([
      b.kept.replaceDraft(BUILDER, version, "mine"),
      b.kept.replaceDraft(BUILDER, version, "theirs"),
      b.kept.heldDraft(BUILDER),
    ]);
    expect(said.map(({ draft }) => draft)).toEqual(["mine", "mine", "mine"]);
  });

  test("writes land in the order they were asked, and a read waits for the writes before it", async () => {
    const b = bench(NONE, null);
    const writes = [
      b.kept.keepDraft(BUILDER, "a"),
      b.kept.keepDraft(BUILDER, "ab"),
      b.kept.keepDraft(BUILDER, "abc"),
    ];
    expect(await b.kept.draft(BUILDER)).toBe("abc");
    await Promise.all(writes);
  });

  test("is gone when the Tendy is forgotten", async () => {
    const b = bench(NONE, null);
    await b.kept.keepDraft(BUILDER, "half a thought");
    await b.kept.forget(BUILDER);
    expect(await b.again().draft(BUILDER)).toBe("");
  });

  test("a write still on its way when the Tendy is forgotten lands before the folder goes, so nothing is left behind", async () => {
    const b = bench(NONE, null);
    const writing = b.kept.keepDraft(BUILDER, "half a thought");
    await b.kept.forget(BUILDER);
    await writing;
    expect(await b.again().draft(BUILDER)).toBe("");
  });
});

describe("what the person sent, for ↑", () => {
  const sentAfterSaying = async (words: readonly string[]) => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    for (const [at, each] of words.entries()) {
      b.program.play([{ kind: "say", text: "ok" }]);
      await conversation.deliver(say(each, `say-${at}`));
      await settle();
    }
    return b;
  };

  test("is the person's own words, trimmed and newest last, with a word sent twice in a row kept once, and no letter or wake among them", async () => {
    const b = await sentAfterSaying([
      "first",
      "  second  ",
      "second",
      "",
      "third",
    ]);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "ok" }]);
    await conversation.deliver(mail("from a peer"));
    await settle();
    expect(await b.kept.sent(BUILDER)).toEqual(["first", "second", "third"]);
    expect(await b.again().sent(BUILDER)).toEqual(["first", "second", "third"]);
  });

  test("stops decoding older rows as soon as the count or byte limit is reached", async () => {
    const many = Array.from({ length: SENT_KEPT }, (_, n) => `line ${n}`);
    const full = "🌱".repeat(SENT_BYTES / 4);
    for (const [lines, expected] of [
      [many, many],
      [[`  ${full}  `], [full]],
      [[`${full}x`], []],
      [[full, "latest"], ["latest"]],
    ] as const) {
      const b = bench(NONE, null);
      const rows = lines.map((words) =>
        rowLine(new Date(FAKE_START).toISOString(), {
          kind: "person",
          words,
          id: null,
          files: [],
          pointed: [],
          how: { kind: "typed", from: "here" },
        }),
      );
      await b.w.files.writePrivate(
        `${UNDER}/${BUILDER}/rows.ndjson`,
        new TextEncoder().encode(`not json\n${rows.join("")}`),
      );
      expect(await b.kept.sent(BUILDER)).toEqual(expected);
      b.w.clock.advance(1000);
      const oldest = await b.kept
        .pages(BUILDER)
        .page({ kind: "before", row: 1 });
      expect(oldest.rows[0]?.at).toBe(
        new Date(FAKE_START + 1000).toISOString(),
      );
    }
  });

  test(`keeps the newest ${SENT_KEPT} and no more than ${SENT_BYTES} bytes, dropping the oldest`, async () => {
    const many = Array.from(
      { length: SENT_KEPT + 3 },
      (_, at) => `message ${at}`,
    );
    const b = await sentAfterSaying(many);
    expect(await b.kept.sent(BUILDER)).toEqual(many.slice(3));
    const large = "x".repeat(SENT_BYTES / 2);
    const big = await sentAfterSaying([`a${large}`, `b${large}`, "c"]);
    expect(
      (await big.kept.sent(BUILDER)).map((one) => one.slice(0, 1)),
    ).toEqual(["b", "c"]);
  });
});

const begunUpload = async (
  store: Attached,
  name: string,
  mimeType: string,
  sizeBytes: number,
): Promise<UploadId> => {
  const upload = UploadId.spelled(`upload-of-${name.replaceAll(".", "-")}`);
  const begun = await store.begin(BUILDER, upload, {
    name,
    mimeType,
    sizeBytes,
  });
  if (begun.kind !== "begun") throw new Error(begun.refusal.why);
  return upload;
};

test("a file on its way is not told again by a call answered while the program is still taking the line that tells of it", async () => {
  const b = bench(STEERS, null);
  const { running } = await launched(b.program);
  const taken = Promise.withResolvers<void>();
  const steers: string[] = [];
  const conversation = b.kept.open(
    BUILDER,
    {
      ...running,
      deliver: async (delivery) => {
        if (delivery.mode === "steer") {
          steers.push(delivery.text);
          await taken.promise;
        }
        return running.deliver(delivery);
      },
    },
    STEERS,
    FOUR_IMAGES,
    ON_FAKE,
  );
  b.program.play([{ kind: "pause" }]);
  await conversation.deliver(say("first", "say-first"));
  await settle();
  const upload = await begunUpload(b.uploads, "fern.png", "image/png", 3);
  await b.uploads.sending(BUILDER, upload, 0);
  const telling = conversation.tellComing();
  await until(() => steers.length === 1);
  expect(conversation.coming()).toBeNull();
  taken.resolve();
  await telling;
  expect([steers, conversation.coming()]).toEqual([
    [expect.stringContaining('"fern.png"')],
    null,
  ]);
});

const keptFile = async (
  w: FakeWorld,
  name: string,
  mimeType: string,
  body: string,
): Promise<KeptFile> => {
  const store = attached(w.world, UNDER);
  const bytes = new TextEncoder().encode(body);
  const upload = await begunUpload(store, name, mimeType, bytes.byteLength);
  await store.append(BUILDER, upload, 0, bytes);
  const done = await store.complete(BUILDER, upload);
  if (done.kind !== "kept") throw new Error(done.refusal.why);
  return done.file;
};

const withFiles = (
  words: string,
  id: string,
  files: readonly KeptFile[],
): Delivery => ({ ...say(words, id), files });

describe("files said with words", () => {
  test("Stop during attachment preparation returns the unsent prompt and file once, even with a fresh send waiting", async () => {
    const base = fakeWorld(FAKE_START);
    const image = await keptFile(base, "dot.png", "image/png", "dot");
    const reading = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const b = bench(NONE, {
      ...base.files,
      read: async (path) => {
        if (path.endsWith("/" + image.id)) {
          reading.resolve();
          await release.promise;
        }
        return base.files.read(path);
      },
    });
    const { conversation } = await b.open(b.program);
    const old = conversation.deliver(withFiles("old", "say-old", [image]));
    await reading.promise;
    const first = conversation.stop(PERSON);
    const second = conversation.stop(PERSON);
    const fresh = conversation.deliver(say("fresh", "say-fresh"));
    release.resolve();
    expect(await first).toEqual({
      withdrawn: [{ words: "old", files: [image] }],
    });
    expect(await second).toEqual({ withdrawn: [] });
    expect(await old).toEqual({ kind: "queued" });
    expect(await fresh).toEqual({ kind: "started" });
    await settle();
    expect(modes(b.program)).toEqual([["prompt", "fresh"]]);
    expect(await b.edges()).toEqual(["opened", "ended"]);
  });

  test("reach the program by their paths, an image inline, and the person's row names each file", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const notes = await keptFile(b.w, "notes.txt", "text/plain", "jam");
    const image = await keptFile(
      b.w,
      "dot.png",
      "image/png",
      "\u0001\u0002\u0003",
    );
    b.program.play([{ kind: "say", text: "seen" }]);
    expect(
      await conversation.deliver(withFiles("look", "say-look", [notes, image])),
    ).toEqual({ kind: "started" });
    await settle();
    expect(b.program.deliveries().at(-1)!.attachments).toEqual([
      {
        name: "notes.txt",
        mimeType: "text/plain",
        sizeBytes: 3,
        path: `${UNDER}/t-builder/files/${notes.id}`,
        base64: null,
      },
      {
        name: "dot.png",
        mimeType: "image/png",
        sizeBytes: 3,
        path: `${UNDER}/t-builder/files/${image.id}`,
        base64: "AQID",
      },
    ]);
    expect((await b.rows())[0]).toEqual({
      kind: "person",
      words: "look",
      id: SayId.spelled("say-look"),
      files: [
        { name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 },
        { name: "dot.png", mimeType: "image/png", sizeBytes: 3 },
      ],
      pointed: [],
      how: { kind: "typed", from: "here" },
    });
  });

  test("more files or images than the program takes in a turn are refused in words before anything is queued", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const image = await keptFile(b.w, "dot.png", "image/png", "x");
    const nine = Array.from({ length: 9 }, () => image);
    expect(
      await conversation.deliver(withFiles("many", "say-many", nine)),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "A prompt can carry at most 8 attachments.",
      },
    });
    expect(
      await conversation.deliver(
        withFiles("images", "say-images", nine.slice(0, 5)),
      ),
    ).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "A prompt to this program can carry at most 4 images.",
      },
    });
    expect(b.program.deliveries()).toEqual([]);
  });

  test("a file gone before its turn refuses that delivery in words", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const notes = await keptFile(b.w, "notes.txt", "text/plain", "jam");
    await attached(b.w.world, UNDER).discard(BUILDER, notes.id);
    const answer = await conversation.deliver(
      withFiles("look", "say-gone", [notes]),
    );
    expect(answer).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: `the program refused the words: Tend keeps no file ${notes.id} for t-builder.`,
      },
    });
  });

  test("a queued message shows its files, Take back and Stop hand the files back with the words, and the queue keeps them across a restart", async () => {
    const { b, conversation } = await busy(NONE);
    const notes = await keptFile(b.w, "notes.txt", "text/plain", "jam");
    const plan = await keptFile(b.w, "plan.md", "text/markdown", "# plan");
    await conversation.deliver(withFiles("and these", "say-these", [notes]));
    await conversation.deliver(withFiles("and the plan", "say-plan", [plan]));
    const restarted = b.again();
    const { running } = await launched(
      fakeProgram("claude-code", ProgramName.spelled("fake"), NONE, b.w.world),
    );
    restarted.open(BUILDER, running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    const stop = new AbortController();
    const seen: LiveLine[] = [];
    void (async () => {
      for await (const line of followed(
        restarted.live(BUILDER),
        null,
        stop.signal,
      ))
        seen.push(line);
    })();
    await settle();
    stop.abort();
    expect(
      queuesIn(seen)
        .at(-1)
        ?.map((one) => [one.words, one.files]),
    ).toEqual([
      [
        "and these",
        [{ name: "notes.txt", mimeType: "text/plain", sizeBytes: 3 }],
      ],
      [
        "and the plan",
        [{ name: "plan.md", mimeType: "text/markdown", sizeBytes: 6 }],
      ],
    ]);
    expect(
      await conversation.withdraw(SayId.spelled("say-these"), "here"),
    ).toEqual({
      kind: "taken",
      words: "and these",
      files: [notes],
    });
    expect((await conversation.stop(PERSON)).withdrawn).toEqual([
      { words: "and the plan", files: [plan] },
    ]);
  });

  test("Stop on a turn nothing has answered yet hands its words and files back", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.holdCalls();
    b.program.play([{ kind: "pause" }]);
    const notes = await keptFile(b.w, "notes.txt", "text/plain", "jam");
    await conversation.deliver(withFiles("read it", "say-read", [notes]));
    await settle();
    expect((await conversation.stop(PERSON)).withdrawn).toEqual([
      { words: "read it", files: [notes] },
    ]);
  });
});

describe("the program's facts and its usage warning", () => {
  const CONTEXT = [
    { id: "context", label: "context", value: "1k / 200k (1%)", gauge: null },
  ];
  const COST = [
    { id: "context", label: "context", value: "2k / 200k (1%)", gauge: null },
    { id: "cost", label: "cost", value: "$0.04", gauge: null },
  ];
  const WARNED = {
    kind: "limit-warning",
    window: "five_hour",
    utilization: 0.82,
    resets: "2026-11-11T16:30:00.000Z",
  } as ProgramEvent;

  const fedOn = async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    const feed = async (events: readonly ProgramEvent[]): Promise<void> => {
      for (const event of events) fed.feed(event);
      await settle();
      await settle();
    };
    return { b, feed };
  };

  test("are none before the program says any, and the newest set it says replaces the last", async () => {
    const { b, feed } = await fedOn();
    const before = b.kept.facts(BUILDER, ON_FAKE);
    await feed([{ kind: "facts", facts: CONTEXT }]);
    const first = b.kept.facts(BUILDER, ON_FAKE);
    const touched = b.touches();
    await feed([{ kind: "facts", facts: COST }]);
    expect([
      before,
      first,
      b.kept.facts(BUILDER, ON_FAKE),
      b.touches() > touched,
    ]).toEqual([[], CONTEXT, COST, true]);
  });

  test("an empty set keeps the last facts", async () => {
    const { b, feed } = await fedOn();
    await feed([
      { kind: "facts", facts: CONTEXT },
      { kind: "facts", facts: [] },
    ]);
    expect(b.kept.facts(BUILDER, ON_FAKE)).toEqual(CONTEXT);
  });

  test("a start over and the Tendy's end clear them, and they are not kept for a new reader", async () => {
    const { b, feed } = await fedOn();
    await feed([{ kind: "facts", facts: CONTEXT }]);
    const fresh = b.again().facts(BUILDER, ON_FAKE);
    await b.kept.startedOver(BUILDER);
    const over = b.kept.facts(BUILDER, ON_FAKE);
    await feed([{ kind: "facts", facts: CONTEXT }]);
    await b.kept.forget(BUILDER);
    expect([fresh, over, b.kept.facts(BUILDER, ON_FAKE)]).toEqual([[], [], []]);
  });

  test("the model among them is given only for the route it was said on: on another route, or with none, the rest are given without it", async () => {
    const { b, feed } = await fedOn();
    const model = {
      id: "model",
      label: "model",
      value: "fake-large",
      gauge: null,
    };
    await feed([
      { kind: "facts", facts: [{ ...model, value: "fake-small" }, ...COST] },
      { kind: "facts", facts: [model] },
    ]);
    const other: Route = { ...ON_FAKE, model: "small" as never };
    expect([
      b.kept.facts(BUILDER, ON_FAKE),
      b.kept.facts(BUILDER, other),
      b.kept.facts(BUILDER, null),
    ]).toEqual([[model, ...COST], COST, COST]);
  });

  test("a warning is heard by this Tendy alone, with when its window resets, stays through the turn that heard it and the next, and is gone after the second settle", async () => {
    const { b, feed } = await fedOn();
    await feed([{ kind: "turn-started" }, WARNED]);
    const heard = [
      b.kept.warning(BUILDER),
      b.kept.warning(TendyId.spelled("t-other")),
    ];
    await feed([{ kind: "turn-ended" }]);
    const first = b.kept.warning(BUILDER);
    await feed([{ kind: "turn-started" }]);
    const next = b.kept.warning(BUILDER);
    await feed([{ kind: "turn-ended" }]);
    expect([...heard, first, next, b.kept.warning(BUILDER)]).toEqual([
      {
        window: "five_hour",
        utilization: 0.82,
        resets: "2026-11-11T16:30:00.000Z",
      },
      null,
      {
        window: "five_hour",
        utilization: 0.82,
        resets: "2026-11-11T16:30:00.000Z",
      },
      {
        window: "five_hour",
        utilization: 0.82,
        resets: "2026-11-11T16:30:00.000Z",
      },
      null,
    ]);
  });

  test("a warning heard again is new again", async () => {
    const { b, feed } = await fedOn();
    await feed([
      { kind: "turn-started" },
      WARNED,
      { kind: "turn-ended" },
      { kind: "turn-started" },
      { ...WARNED, utilization: 0.9 } as ProgramEvent,
      { kind: "turn-ended" },
    ]);
    expect(b.kept.warning(BUILDER)).toEqual({
      window: "five_hour",
      utilization: 0.9,
      resets: "2026-11-11T16:30:00.000Z",
    });
  });
});

describe("the program's widgets", () => {
  const WIDGET = (
    key: string,
    lines: readonly string[] | null,
    placement: "above" | "below",
  ): ProgramEvent => ({ kind: "widget", key, placement, lines });

  const fedOn = async () => {
    const b = bench(NONE, null);
    const fed = fedRunning();
    b.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    const feed = async (events: readonly ProgramEvent[]): Promise<void> => {
      for (const event of events) fed.feed(event);
      await settle();
      await settle();
    };
    return { b, feed };
  };

  test("are kept in the order they first came, a replaced one in its place and one said with no lines gone, each change touching the data", async () => {
    const { b, feed } = await fedOn();
    const before = b.kept.widgets(BUILDER);
    await feed([
      WIDGET("plan", ["one"], "above"),
      WIDGET("clock", ["09:00"], "below"),
    ]);
    const touched = b.touches();
    await feed([
      WIDGET("plan", ["two"], "above"),
      WIDGET("clock", null, "below"),
    ]);
    expect([
      before,
      b.kept.widgets(BUILDER),
      b.touches() > touched,
      b.kept.widgets(TendyId.spelled("t-other")),
    ]).toEqual([
      [],
      [{ key: "plan", placement: "above", lines: ["two"] }],
      true,
      [],
    ]);
  });

  test("one past a bound is refused with one report, and what was kept stays", async () => {
    const { b, feed } = await fedOn();
    await feed([
      WIDGET("plan", ["one"], "above"),
      WIDGET("k".repeat(129), ["x"], "above"),
      WIDGET("big", ["x".repeat(65 * 1024)], "above"),
    ]);
    expect([b.kept.widgets(BUILDER), b.reported]).toEqual([
      [{ key: "plan", placement: "above", lines: ["one"] }],
      [
        "keeping a widget of t-builder's program: A program widget was ignored because its key exceeded 128 UTF-8 bytes.",
        "keeping a widget of t-builder's program: A program widget was ignored because a line exceeded 64 KiB.",
      ],
    ]);
  });

  test("as facts do, they outlast the run that said them, and a start over and the Tendy's end clear them; a new reader has none", async () => {
    const { b, feed } = await fedOn();
    await feed([WIDGET("plan", ["one"], "above"), { kind: "exited", code: 0 }]);
    const afterRun = b.kept.widgets(BUILDER);
    const fresh = b.again().widgets(BUILDER);
    await b.kept.startedOver(BUILDER);
    const over = b.kept.widgets(BUILDER);
    const again = fedRunning();
    b.kept.open(BUILDER, again.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    again.feed(WIDGET("plan", ["one"], "above"));
    await settle();
    await settle();
    const told = b.kept.widgets(BUILDER).length;
    await b.kept.forget(BUILDER);
    expect([afterRun, fresh, over, told, b.kept.widgets(BUILDER)]).toEqual([
      [{ key: "plan", placement: "above", lines: ["one"] }],
      [],
      [],
      1,
      [],
    ]);
  });
});

describe("a turn's edges in its conversation", () => {
  test("a person's Stop of a running turn ends it as stopped once it has settled", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await conversation.deliver(person("go"));
    await settle();
    const before = await b.edges();
    await conversation.stop(PERSON);
    while (conversation.state().kind !== "idle") await settle();
    await settle();
    expect([before, await b.edges()]).toEqual([
      ["opened"],
      ["opened", "stopped"],
    ]);
  });

  test("a program that ends while its turn runs leaves the turn opened", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "exit", code: 1 },
    ]);
    await conversation.deliver(person("go"));
    while (!b.told.some((event) => event.kind === "ended")) await settle();
    expect(await b.edges()).toEqual(["opened"]);
  });

  test("a Stop with no turn running opens nothing, and a turn that ends of itself or that Tend stops ends as ended", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    await conversation.stop(PERSON);
    await conversation.resume(PERSON);
    b.program.play([{ kind: "say", text: "done" }]);
    await conversation.deliver(person("go"));
    while (!b.told.some((event) => event.kind === "ended")) await settle();
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await conversation.deliver(person("again"));
    await settle();
    await b.kept.events.stop(BUILDER, TEND_HAND);
    while (b.told.filter((event) => event.kind === "ended").length < 2)
      await settle();
    expect(await b.edges()).toEqual(["opened", "ended", "opened", "ended"]);
  });
});

describe("carrying an interrupted turn on", () => {
  const CONTINUE = "Continue the interrupted work.";

  test("hands the program the words first, then lets go of what the Stop held, which goes once that turn ends", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await conversation.deliver(person("build the shelf"));
    await settle();
    await conversation.stop(PERSON);
    while (conversation.state().kind !== "idle") await settle();
    const held = await conversation.deliver(mail("the jars are in"));
    b.program.play([{ kind: "say", text: "carrying on" }]);
    const carried = await conversation.carryOn(CONTINUE);
    b.program.play([{ kind: "say", text: "read it" }]);
    while (
      b.program.deliveries().length < 3 ||
      conversation.state().kind !== "idle"
    )
      await settle();
    const rows = await b.rows();
    expect([
      held,
      carried,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      { kind: "held", why: "stopped" },
      { kind: "started" },
      ["build the shelf", CONTINUE, "the jars are in"],
    ]);
    expect(rows.filter((row) => row.kind === "mail")).toEqual([
      {
        kind: "mail",
        from: TEND_HAND,
        words: CONTINUE,
        about: { kind: "nothing" },
      },
      {
        kind: "mail",
        from: PEER,
        words: "the jars are in",
        about: { kind: "nothing" },
      },
    ]);
  });

  test("pressed while the program still winds the stopped run down, it waits for that run to end, then goes first and what the Stop held after it", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "say", text: "never shown" },
    ]);
    await conversation.deliver(person("build the shelf"));
    await settle();
    b.program.refuseStop("it winds down in its own time");
    await conversation.stop(PERSON);
    const carried = await conversation.carryOn(CONTINUE);
    const held = await conversation.deliver(mail("the jars are in"));
    const waiting = b.program.deliveries().length;
    b.program.play([{ kind: "say", text: "carrying on" }]);
    b.program.play([{ kind: "say", text: "read it" }]);
    b.program.carryOn();
    while (
      b.program.deliveries().length < 3 ||
      conversation.state().kind !== "idle"
    )
      await settle();
    const rows = await b.rows();
    expect([
      carried,
      held,
      waiting,
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      { kind: "held", why: "stopping" },
      { kind: "held", why: "stopping" },
      1,
      ["build the shelf", CONTINUE, "the jars are in"],
    ]);
    expect(
      rows.some((row) => row.kind === "agent" && row.words === "never shown"),
    ).toBe(false);
  });

  const windingDown = async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "say", text: "never shown" },
    ]);
    await conversation.deliver(person("build the shelf"));
    await settle();
    b.program.refuseStop("it winds down in its own time");
    await conversation.stop(PERSON);
    return { b, conversation };
  };

  test("pressed twice while the program winds the stopped run down, it wakes the program once", async () => {
    const { b, conversation } = await windingDown();
    const answers = [
      await conversation.carryOn(CONTINUE),
      await conversation.carryOn(CONTINUE),
    ];
    b.program.play([{ kind: "say", text: "carrying on" }]);
    b.program.play([{ kind: "say", text: "again" }]);
    b.program.carryOn();
    while (
      b.program.deliveries().length < 2 ||
      conversation.state().kind !== "idle"
    )
      await settle();
    for (let turns = 0; turns < 5; turns += 1) await settle();
    expect([answers, b.program.deliveries().map((one) => one.text)]).toEqual([
      [
        { kind: "held", why: "stopping" },
        { kind: "held", why: "stopping" },
      ],
      ["build the shelf", CONTINUE],
    ]);
  });

  test("queued while the program winds the stopped run down, it is dropped by a second Stop, and the person's next words go alone", async () => {
    const { b, conversation } = await windingDown();
    await conversation.carryOn(CONTINUE);
    await conversation.stop(PERSON);
    b.program.play([{ kind: "say", text: "read it" }]);
    b.program.carryOn();
    for (let turns = 0; turns < 5; turns += 1) await settle();
    await conversation.deliver(person("go on"));
    while (
      b.program.deliveries().length < 2 ||
      conversation.state().kind !== "idle"
    )
      await settle();
    for (let turns = 0; turns < 5; turns += 1) await settle();
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "build the shelf",
      "go on",
    ]);
  });

  test("a second Stop during restart cancels a saved continuation and keeps a peer's letter with the same words", async () => {
    const { b, conversation } = await windingDown();
    expect(await conversation.carryOn(CONTINUE)).toEqual({
      kind: "held",
      why: "stopping",
    });
    await conversation.deliver(mail(CONTINUE));
    await b.shutdown();

    const after = bench(NONE, b.w.world.files);
    const { conversation: reopened } = await after.open(after.program);
    const pending = reopened.carry();
    await reopened.stop(PERSON);
    await pending;
    expect(after.program.deliveries()).toHaveLength(0);
    after.program.play([{ kind: "say", text: "read it" }]);
    await reopened.resume(PERSON);
    await until(() => reopened.state().kind === "idle");
    expect(after.program.deliveries().map((one) => one.text)).toEqual([
      CONTINUE,
    ]);
    expect((await after.rows()).filter((row) => row.kind === "mail")).toEqual([
      {
        kind: "mail",
        from: PEER,
        words: CONTINUE,
        about: { kind: "nothing" },
      },
    ]);
    await after.shutdown();
  });

  for (const count of [1, 2])
    test(`a second Stop cancels a continuation pressed ${count === 1 ? "once" : "twice"} before handoff and keeps ordinary mail`, async () => {
      const b = bench(NONE, null);
      const { conversation } = await b.open(b.program);
      b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
      await conversation.deliver(person("build the shelf"));
      await settle();
      await conversation.stop(PERSON);
      await until(() => conversation.state().kind === "idle");
      await conversation.deliver(mail("the jars are in"));
      const carried = Array.from({ length: count }, () =>
        conversation.carryOn(CONTINUE),
      );
      await conversation.stop(PERSON);
      for (const answer of await Promise.all(carried))
        expect(answer).toEqual({ kind: "queued" });
      b.program.play([{ kind: "say", text: "read it" }]);
      await conversation.resume(PERSON);
      await until(() => conversation.state().kind === "idle");
      expect(b.program.deliveries().map((one) => one.text)).toEqual([
        "build the shelf",
        "the jars are in",
      ]);
      await b.shutdown();
    });

  test("is refused while a turn runs, and once the program has ended", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    b.program.play([{ kind: "say", text: "on it" }, { kind: "pause" }]);
    await conversation.deliver(person("go"));
    await settle();
    const running = await conversation.carryOn(CONTINUE);
    b.program.carryOn();
    while (conversation.state().kind !== "idle") await settle();
    b.program.play([{ kind: "exit", code: 0 }]);
    await conversation.deliver(person("end"));
    while (!b.told.some((event) => event.kind === "ended")) await settle();
    await settle();
    const ended = await conversation.carryOn(CONTINUE);
    expect([
      running,
      ended.kind === "refused" && ended.refusal.kind.kind,
    ]).toEqual([
      {
        kind: "refused",
        refusal: {
          kind: { kind: "invalid" },
          why: "Wait for the conversation to settle before carrying its interrupted turn on.",
        },
      },
      "gone",
    ]);
  });
});

describe("going back to an earlier message (from the old daemon's relaunch with a rewind)", () => {
  const FOLDER = "/tend/runs/back";
  const sent = (program: FakeProgram): readonly string[] =>
    program.deliveries().map((one) => one.text);

  const twoTurns = async (b: Bench) => {
    const opened = await b.open(b.program);
    b.program.play([{ kind: "say", text: "first answer" }]);
    await opened.conversation.deliver(say("one", "s-1"));
    await settle();
    b.program.play([{ kind: "say", text: "second answer" }]);
    await opened.conversation.deliver(say("two", "s-2"));
    await settle();
    const standing = (await b.kept.pages(BUILDER).page(null)).rows;
    return {
      ...opened,
      second: standing.find(
        (row) => row.row.kind === "person" && row.row.words === "two",
      )!.n,
    };
  };

  const ENDED = async (): Promise<null> => null;

  test("between turns, the conversation rests, one marker names the row, nothing is deleted, and the message's words come back and are kept as the Tendy's draft", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    const gone = await b.kept.goBack(BUILDER, second, ENDED);
    const file = new TextDecoder()
      .decode(await b.w.world.files.read(`${UNDER}/${BUILDER}/rows.ndjson`))
      .split("\n")
      .filter((line) => line !== "").length;
    expect([
      gone,
      b.kept.of(BUILDER),
      await b.kept.draft(BUILDER),
      await b.again().draft(BUILDER),
      file,
    ]).toEqual([
      { kind: "wentBack", words: "two", replaced: "" },
      null,
      "two",
      "two",
      9,
    ]);
    expect(await b.rows()).toEqual([
      {
        kind: "person",
        words: "one",
        id: SayId.spelled("s-1"),
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "first answer", ended: { kind: "whole" } },
      { kind: "wentBack", before: second },
    ]);
    expect(
      (await b.kept.pages(BUILDER).personLines()).map((line) => line.line),
    ).toEqual(["one"]);
    expect(await b.kept.sent(BUILDER)).toEqual(["one"]);
  });

  test("the message takes the place of the draft that stood there, which is handed over, and is a new version", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    await b.kept.keepDraft(BUILDER, "written on the phone");
    const { version } = await b.kept.heldDraft(BUILDER);
    const gone = await b.kept.goBack(BUILDER, second, ENDED);
    const late = await b.kept.replaceDraft(BUILDER, version, "late");
    expect([gone, late.draft]).toEqual([
      { kind: "wentBack", words: "two", replaced: "written on the phone" },
      "two",
    ]);
  });

  test("a draft saved while it was still going back is newer than the message, and stays", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    await b.kept.keepDraft(BUILDER, "two");
    const gone = await b.kept.goBack(BUILDER, second, async () => {
      await b.kept.keepDraft(BUILDER, "two, but warm it first");
      return null;
    });
    expect([gone, await b.kept.draft(BUILDER)]).toEqual([
      { kind: "wentBack", words: "two", replaced: "" },
      "two, but warm it first",
    ]);
  });

  test("the marker is written only once what must end first has ended: when that is refused, the conversation rests, no marker is written and the refusal is the answer", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    const refusal = {
      kind: { kind: "unreachable" },
      why: "the record could not be kept",
    } as const;
    const order: string[] = [];
    const gone = await b.kept.goBack(BUILDER, second, async () => {
      order.push(
        (await b.rows()).some((row) => row.kind === "wentBack")
          ? "marker first"
          : "ended first",
      );
      return refusal;
    });
    expect([
      gone,
      order,
      b.kept.of(BUILDER),
      (await b.rows()).map((row) => row.kind),
      await b.kept.draft(BUILDER),
    ]).toEqual([
      { kind: "refused", refusal },
      ["ended first"],
      null,
      ["person", "agent", "person", "agent"],
      "",
    ]);
  });

  test("the next program, started fresh, hears the rows before the point under the old headline with its next words, and no note row is written for it", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    await b.kept.goBack(BUILDER, second, ENDED);
    await b.kept.handOff(BUILDER, { kind: "wentBack" }, FOLDER);
    const fresh = await b.open(b.program);
    b.program.play([{ kind: "say", text: "other answer" }]);
    await fresh.conversation.deliver(say("other words", "s-3"));
    await settle();
    expect(sent(b.program).at(-1)).toBe(
      [
        OPENS,
        "Returned to an earlier message. Workspace files are unchanged. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: one",
        "You: first answer",
        CLOSES,
        "other words",
      ].join("\n\n"),
    );
    expect((await b.rows()).map((row) => row.kind)).toEqual([
      "person",
      "agent",
      "wentBack",
      "person",
      "agent",
    ]);
  });

  test("the live line stands again on a new epoch whose page holds only the rows that stand", async () => {
    const b = bench(NONE, null);
    const { second } = await twoTurns(b);
    const signal = new AbortController().signal;
    const [before] = await b.kept.live(BUILDER)(null, signal);
    if (before?.kind !== "stand")
      throw new Error("the live line did not stand");
    await b.kept.goBack(BUILDER, second, ENDED);
    const after = await b.kept.live(BUILDER)(
      { epoch: before.epoch, n: before.n },
      signal,
    );
    const stood = after.find((line) => line.kind === "stand");
    expect([
      stood?.kind,
      stood?.kind === "stand" && stood.epoch !== before.epoch,
      stood?.kind === "stand"
        ? stood.page.rows.map((row) => row.row.kind)
        : null,
    ]).toEqual([
      "stand",
      true,
      ["turn", "person", "agent", "turn", "turn", "wentBack"],
    ]);
  });

  test("refused while a turn runs, while it compacts, while it switches, and while words wait in its queue or are held", async () => {
    const working = bench(NONE, null);
    const { conversation, second } = await twoTurns(working);
    working.holdCalls();
    working.program.play([{ kind: "call", tool: "shelf_peek" }]);
    await conversation.deliver(person("peek"));
    await settle();
    const turnRuns = await working.kept.goBack(BUILDER, second, ENDED);
    working.freeCalls();

    const compacting = bench(NONE, null);
    const fed = fedRunning();
    compacting.kept.open(BUILDER, fed.running, NONE, FOUR_IMAGES, ON_FAKE);
    await settle();
    fed.feed({ kind: "compacting" });
    await settle();
    const compacts = await compacting.kept.goBack(BUILDER, 0, ENDED);

    const switching = bench(NONE, null);
    await twoTurns(switching);
    switching.launching(() => new Promise(() => {}));
    void switching.kept.events.switch(
      BUILDER,
      {
        program: ProgramName.spelled("fake"),
        credential: { kind: "own" },
        model: null,
        effort: null,
      },
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    const switches = await switching.kept.goBack(BUILDER, 0, ENDED);

    const held = bench(NONE, null);
    const opened = await twoTurns(held);
    await opened.conversation.stop(PERSON);
    await opened.conversation.deliver(mail("while stopped"));
    const words = await held.kept.goBack(BUILDER, opened.second, ENDED);

    const why = (gone: Awaited<ReturnType<Conversations["goBack"]>>): string =>
      gone.kind === "refused" ? gone.refusal.why : "went back";
    expect([turnRuns, compacts, switches, words].map(why)).toEqual([
      BACK_UNSETTLED,
      BACK_UNSETTLED,
      BACK_UNSETTLED,
      BACK_WORDS_WAIT,
    ]);
    expect(await held.rows()).not.toContainEqual({
      kind: "wentBack",
      before: opened.second,
    });
  });

  test("refused for a row that is not the person's message in this conversation: an answer, mail, a row before the last start over, or no row at all, and for a row that no longer stands", async () => {
    const b = bench(NONE, null);
    const { conversation } = await twoTurns(b);
    await conversation.deliver(mail("a letter"));
    await settle();
    await b.kept.startedOver(BUILDER);
    const later = await b.open(b.program);
    b.program.play([{ kind: "say", text: "three answer" }]);
    await later.conversation.deliver(say("three", "s-3"));
    await settle();
    b.program.play([{ kind: "say", text: "four answer" }]);
    await later.conversation.deliver(say("four", "s-4"));
    await settle();
    const rows = (await b.kept.pages(BUILDER).page(null)).rows;
    const nOf = (kind: string, words: string): number =>
      rows.find(
        (one) =>
          one.row.kind === kind &&
          "words" in one.row &&
          one.row.words === words,
      )!.n;
    const asked = [
      nOf("agent", "first answer"),
      nOf("agent", "three answer"),
      nOf("mail", "a letter"),
      nOf("person", "one"),
      999,
    ];
    const refused = [];
    for (const row of asked)
      refused.push(await b.kept.goBack(BUILDER, row, ENDED));
    expect(
      refused.map((gone) =>
        gone.kind === "refused" ? gone.refusal.why : "went back",
      ),
    ).toEqual([
      BACK_NOT_YOURS,
      BACK_NOT_YOURS,
      BACK_NOT_YOURS,
      BACK_NOT_YOURS,
      BACK_NOT_YOURS,
    ]);
    const four = nOf("person", "four");
    expect(await b.kept.goBack(BUILDER, nOf("person", "three"), ENDED)).toEqual(
      { kind: "wentBack", words: "three", replaced: "" },
    );
    expect(await b.kept.goBack(BUILDER, four, ENDED)).toEqual({
      kind: "refused",
      refusal: { kind: { kind: "invalid" }, why: BACK_CUT },
    });
  });

  test("a Tendy with no open conversation goes back too, unless words it holds wait to go", async () => {
    const b = bench(NONE, null);
    const { conversation, second } = await twoTurns(b);
    await conversation.rest(PERSON);
    const resting = await b.kept.goBack(BUILDER, second, ENDED);
    const waiting = bench(NONE, null);
    const opened = await twoTurns(waiting);
    await opened.conversation.stop(PERSON);
    await opened.conversation.deliver(mail("held"));
    await opened.conversation.rest(PERSON);
    await writeHeld(waiting.w.world.files, `${UNDER}/${BUILDER}/held.json`, {
      stopped: true,
      words: [mail("held")],
      notice: NO_NOTICE,
      keep: null,
      fyis: [],
      reading: [],
      unseen: null,
      putBack: null,
    });
    const restarted = waiting.again();
    expect([
      resting,
      await restarted.goBack(BUILDER, opened.second, ENDED),
    ]).toEqual([
      { kind: "wentBack", words: "two", replaced: "" },
      {
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: BACK_WORDS_WAIT },
      },
    ]);
  });
});

describe("a queued message its conversation holds says on the line what it waits for", () => {
  const ELSEWHERE: Route = {
    program: ProgramName.spelled("fake"),
    credential: { kind: "home", name: CredentialName.spelled("two") },
    model: null,
    effort: null,
  };
  const heldBy = (why: string): SayWaits => ({
    kind: "held",
    waitsFor: `${BUILDER} ${why}`,
  });
  const lineOf = (
    seen: readonly LiveLine[],
  ): readonly (readonly [string, SayWaits])[] =>
    (queuesIn(seen).at(-1) ?? []).map(
      (one) => [String(one.id), one.waits] as const,
    );

  test("while the person's Stop ends the turn it waits for the stopping, and once it has ended, for the person to resume", async () => {
    const { b, conversation } = await busy(NONE);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    const stopped = conversation.stop(PERSON);
    const pressed = conversation.deliver({
      ...mail("later"),
      id: SayId.spelled("say-later"),
    });
    await stopped;
    await pressed;
    await settle();
    const stopping = lineOf(seen);
    b.freeCalls();
    await settle();
    stop.abort();
    expect([stopping, lineOf(seen)]).toEqual([
      [["say-later", heldBy("stopping")]],
      [["say-later", heldBy("stopped")]],
    ]);
  });

  test("while the program compacts it waits for the compaction", async () => {
    const b = bench(COMPACTS, null);
    const { conversation } = await b.open(b.program);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    expect(await conversation.compact()).toBeNull();
    await conversation.deliver(say("and then", "say-then"));
    await settle();
    stop.abort();
    expect(lineOf(seen)).toEqual([["say-then", heldBy("compacting")]]);
  });

  test("while the conversation's program is switched it waits for the switch", async () => {
    const b = bench(NONE, null);
    const { conversation } = await b.open(b.program);
    const landing = Promise.withResolvers<void>();
    b.launching(async (tendy) => {
      await landing.promise;
      const counted = await launched(b.program);
      b.kept.open(
        tendy,
        counted.running,
        b.program.can(),
        FOUR_IMAGES,
        ON_FAKE,
      );
      return null;
    });
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    const moved = b.kept.events.switch(
      BUILDER,
      ELSEWHERE,
      CONVERSATION_HANDED,
      "afterToolCall",
    );
    await settle();
    await conversation.deliver(say("while it moves", "say-moves"));
    await settle();
    const during = lineOf(seen);
    landing.resolve();
    await moved;
    stop.abort();
    expect(during).toEqual([["say-moves", heldBy("switching")]]);
  });

  test("mail kept outside the conversation is told apart from words the conversation keeps, which refuse going back", async () => {
    const b = bench(NONE, null);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await b.kept.keepWords(BUILDER, say("sand it", "say-sand"));
    await b.kept.parks(BUILDER, [
      {
        id: SayId.spelled("shelf-is-up"),
        from: PEER,
        letter: { words: "The shelf is up", about: { kind: "nothing" } },
      },
    ]);
    await settle();
    stop.abort();
    expect(
      (queuesIn(seen).at(-1) ?? []).map((one) => [one.words, isParkedSay(one)]),
    ).toEqual([
      ["sand it", false],
      ["The shelf is up", true],
    ]);
  });

  test("behind a running turn it is only queued", async () => {
    const { b, conversation } = await busy(NONE);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await conversation.deliver(say("and the honey", "say-honey"));
    await settle();
    stop.abort();
    expect(lineOf(seen)).toEqual([["say-honey", { kind: "queued" }]]);
  });
});

describe("an fyi: words a Tendy reads when it next wakes, which wake nobody", () => {
  const STRANGER: Hand = {
    kind: "tendy",
    tendy: TendyId.spelled("t-stranger"),
  };
  const fyi = (words: string, id: string): Delivery => ({
    by: PEER,
    words: `FYI from peer (t-peer):\n\n${words}`,
    kind: "fyi",
    id: SayId.spelled(id),
    goes: "now",
    files: [],
    pointed: [],
    letter: { words, about: { kind: "fyi" } },
    pressed: null,
    from: "here",
    seen: null,
  });
  const read = (words: string): string => `FYI from peer (t-peer):\n\n${words}`;
  const fyiRow = (
    words: string,
  ): Extract<TurnRow, { readonly kind: "mail" }> => ({
    kind: "mail",
    from: PEER,
    words,
    about: { kind: "fyi" },
  });
  const waiting = (words: string, id: string): QueuedSay => ({
    id: SayId.spelled(id),
    from: PEER,
    words,
    about: { kind: "fyi" },
    files: [],
    pointed: [],
    waits: { kind: "fyi" },
  });

  test("queued to a Tendy between turns, it starts no turn; the next turn, started by anything, reads every one first, in order, and only once", async () => {
    const b = bench(STEERS, null);
    const { conversation } = await b.open(b.program);
    expect(await conversation.fyi(fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "queued",
    });
    expect(await conversation.fyi(fyi("the jam is labelled", "fyi-2"))).toEqual(
      { kind: "queued" },
    );
    await settle();
    expect([b.program.deliveries(), conversation.state()]).toEqual([
      [],
      { kind: "idle" },
    ]);
    expect(await conversation.deliver(mail("the pears came"))).toEqual({
      kind: "started",
    });
    await settle();
    expect(await conversation.deliver(person("and now?"))).toEqual({
      kind: "started",
    });
    await settle();
    expect(modes(b.program)).toEqual([
      [
        "prompt",
        `${read("the shelf moved")}\n\n${read("the jam is labelled")}\n\nthe pears came`,
      ],
      ["prompt", "and now?"],
    ]);
    expect((await b.rows()).filter((row) => row.kind === "mail")).toEqual([
      fyiRow("the shelf moved"),
      fyiRow("the jam is labelled"),
      {
        kind: "mail",
        from: PEER,
        words: "the pears came",
        about: { kind: "nothing" },
      },
    ]);
  });

  test("to a Tendy whose turn runs on a program that steers, it is steered into that turn", async () => {
    const { b, conversation } = await busy(STEERS);
    expect(await conversation.fyi(fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "steered",
    });
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "start"],
      ["steer", read("the shelf moved")],
    ]);
  });

  test("to a Tendy whose turn runs on a program that cannot steer, it waits for the head of the next turn and never starts one of its own", async () => {
    const { b, conversation } = await busy(NONE);
    expect(await conversation.fyi(fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "queued",
    });
    b.freeCalls();
    await settle();
    await settle();
    expect(modes(b.program)).toEqual([["prompt", "start"]]);
    expect(await conversation.deliver(person("next"))).toEqual({
      kind: "started",
    });
    expect(modes(b.program).at(-1)).toEqual([
      "prompt",
      `${read("the shelf moved")}\n\nnext`,
    ]);
  });

  test("steered into a turn the person then stops, it stays an fyi: no turn of its own, and it heads the next turn once", async () => {
    const { b, conversation } = await busy(STEERS);
    expect(await conversation.fyi(fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "steered",
    });
    await settle();
    expect(await conversation.stop(PERSON)).toEqual({ withdrawn: [] });
    b.freeCalls();
    await settle();
    await settle();
    expect(await conversation.deliver(person("next"))).toEqual({
      kind: "started",
    });
    await settle();
    expect(modes(b.program)).toEqual([
      ["prompt", "start"],
      ["steer", read("the shelf moved")],
      ["prompt", `${read("the shelf moved")}\n\nnext`],
    ]);
    expect((await b.rows()).filter((row) => row.kind === "mail")).toEqual([
      fyiRow("the shelf moved"),
    ]);
  });

  test("a person's own fyi steered into a turn they then stop stays an fyi, and never comes back as words in their composer", async () => {
    const { b, conversation } = await busy(STEERS);
    const mine: Delivery = { ...fyi("the shelf moved", "fyi-1"), by: PERSON };
    expect(await conversation.fyi(mine)).toEqual({ kind: "steered" });
    await settle();
    expect(await conversation.stop(PERSON)).toEqual({ withdrawn: [] });
    b.freeCalls();
    await settle();
    expect(await conversation.deliver(person("next"))).toEqual({
      kind: "started",
    });
    await settle();
    expect(modes(b.program).at(-1)).toEqual([
      "prompt",
      `${mine.words}\n\nnext`,
    ]);
  });

  test("steered into a turn whose program then exits, it stays an fyi, kept on disk as one, and heads the next program's first turn once", async () => {
    const b = bench(STEERS, null);
    const fed = fedRunning();
    const conversation = b.kept.open(
      BUILDER,
      fed.running,
      STEERS,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(
      await conversation.deliver(say("put jam on the shelf", "say-jam")),
    ).toEqual({ kind: "started" });
    fed.feed({ kind: "turn-started" });
    await settle();
    expect(await conversation.fyi(fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "steered",
    });
    await settle();
    fed.feed({ kind: "exited", code: 1 });
    await settle();
    await settle();
    const kept = await readHeld(
      b.w.world.files,
      `${UNDER}/${BUILDER}/held.json`,
    );
    const later = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      STEERS,
      b.w.world,
    );
    later.play([{ kind: "say", text: "on it" }]);
    const reopened = b
      .again()
      .open(
        BUILDER,
        (await launched(later)).running,
        STEERS,
        FOUR_IMAGES,
        ON_FAKE,
      );
    await settle();
    await reopened.deliver(say("and the figs", "say-figs"));
    await settle();
    expect([
      kept.kind === "read"
        ? [
            kept.held.words.map((one) => one.words),
            kept.held.fyis.map((one) => one.words),
          ]
        : kept,
      modes(later),
    ]).toEqual([
      [[], [read("the shelf moved")]],
      [["prompt", `${read("the shelf moved")}\n\nand the figs`]],
    ]);
  });

  test("it stands on the line as waiting for the next wake until it is read, and its sender or the person takes it back before then; another Tendy cannot", async () => {
    const b = bench(STEERS, null);
    const { conversation } = await b.open(b.program);
    const stop = new AbortController();
    const seen = following(b.kept, stop.signal);
    await settle();
    await conversation.fyi(fyi("the shelf moved", "fyi-1"));
    await conversation.fyi(fyi("the jam is labelled", "fyi-2"));
    await conversation.fyi(fyi("the pears came", "fyi-3"));
    await settle();
    const standing = queuesIn(seen).at(-1);
    const refusedToStranger = await conversation.unfyi(
      SayId.spelled("fyi-1"),
      STRANGER,
    );
    const bySender = await conversation.unfyi(SayId.spelled("fyi-1"), PEER);
    const byPerson = await conversation.unfyi(SayId.spelled("fyi-2"), PERSON);
    const again = await conversation.unfyi(SayId.spelled("fyi-2"), PERSON);
    await settle();
    const after = queuesIn(seen).at(-1);
    await conversation.deliver(person("next"));
    await settle();
    stop.abort();
    expect(standing).toEqual([
      waiting("the shelf moved", "fyi-1"),
      waiting("the jam is labelled", "fyi-2"),
      waiting("the pears came", "fyi-3"),
    ]);
    expect([refusedToStranger.kind, bySender, byPerson, again.kind]).toEqual([
      "refused",
      { kind: "taken", words: "the shelf moved", files: [] },
      { kind: "taken", words: "the jam is labelled", files: [] },
      "refused",
    ]);
    expect(after).toEqual([waiting("the pears came", "fyi-3")]);
    expect(modes(b.program)).toEqual([
      ["prompt", `${read("the pears came")}\n\nnext`],
    ]);
    expect(queuesIn(seen).at(-1)).toEqual([]);
  });

  test("kept for a Tendy with no conversation open, it survives a restart and is read by the next turn its new conversation starts", async () => {
    const b = bench(NONE, null);
    expect(await b.kept.fyi(BUILDER, fyi("the shelf moved", "fyi-1"))).toEqual({
      kind: "queued",
    });
    expect(
      await b.kept.fyi(BUILDER, fyi("the jam is labelled", "fyi-2")),
    ).toEqual({ kind: "queued" });
    expect(
      (await b.kept.unfyi(BUILDER, SayId.spelled("fyi-2"), PEER)).kind,
    ).toBe("taken");
    const restarted = b.again();
    const program = fakeProgram(
      "claude-code",
      ProgramName.spelled("fake"),
      NONE,
      b.w.world,
    );
    const { running } = await launched(program);
    const conversation = restarted.open(
      BUILDER,
      running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    expect(program.deliveries()).toEqual([]);
    expect(await conversation.deliver(person("next"))).toEqual({
      kind: "started",
    });
    expect(modes(program)).toEqual([
      ["prompt", `${read("the shelf moved")}\n\nnext`],
    ]);
  });
});

test("a person stopping a program invalidates its pending gate check even across resume", async () => {
  const b = bench(NONE, null);
  const { conversation } = await b.open(b.program);
  const earlier = b.kept.programAdmission(BUILDER);
  expect(earlier()).toBe(true);
  const pause = conversation.stop(PERSON);
  expect(earlier()).toBe(false);
  await pause;
  expect(b.kept.programAdmission(BUILDER)()).toBe(false);
  await conversation.resume(PERSON);
  expect(earlier()).toBe(false);
  expect(b.kept.programAdmission(BUILDER)()).toBe(true);
  await b.shutdown();
});

test("a reopened program cannot call tools before the saved pause has loaded", async () => {
  const b = bench(NONE, null);
  const { conversation } = await b.open(b.program);
  await conversation.stop(PERSON);
  const after = b.again();
  const other = fakeProgram(
    "claude-code",
    ProgramName.spelled("new"),
    NONE,
    b.w.world,
  );
  const { running } = await launched(other);
  const resumed = after.open(
    BUILDER,
    running,
    other.can(),
    FOUR_IMAGES,
    ON_FAKE,
  );
  const during = after.programAdmission(BUILDER);
  expect(during()).toBe(false);
  await after.drain();
  expect(after.programAdmission(BUILDER)()).toBe(false);
  await resumed.resume(PERSON);
  expect(after.programAdmission(BUILDER)()).toBe(true);
  expect(during()).toBe(false);
  await b.shutdown();
});

test.each(["check", "deliver"] as const)(
  "a failed initial read can recover on %s without forgetting a Stop or a failed delivery",
  async (next) => {
    const { files } = fakeWorld(FAKE_START);
    let failing = true;
    const b = bench(NONE, {
      ...files,
      read: async (path) => {
        if (failing && path.endsWith("/held.json")) throw Error("offline");
        return files.read(path);
      },
    });
    try {
      const { conversation } = await b.open(b.program);
      const denied = b.kept.programAdmission(BUILDER);
      expect(denied()).toBeFalse();
      const fresh = say("fresh", "say-fresh");
      await expect(conversation.deliver(fresh)).rejects.toThrow("offline");
      await expect(conversation.stop(PERSON)).rejects.toThrow("offline");
      failing = false;
      if (next === "check")
        expect(await conversation.knowsSay(fresh.id!)).toBeFalse();
      expect(await conversation.deliver(mail("waiting"))).toEqual({
        kind: "held",
        why: "stopped",
      });
      expect(b.kept.programAdmission(BUILDER)()).toBeFalse();
      expect(b.program.deliveries()).toEqual([]);
      await conversation.resume(PERSON);
      await settle();
      expect(conversation.settled()).toBeTrue();
      expect(b.kept.programAdmission(BUILDER)()).toBeTrue();
      expect(denied()).toBeFalse();
      expect((await conversation.deliver(fresh)).kind).toBe("started");
      expect(modes(b.program)).toEqual([
        ["prompt", "waiting"],
        ["prompt", "fresh"],
      ]);
    } finally {
      await b.shutdown();
    }
  },
);

describe("bounded Stop and delivery traces", () => {
  const BOUND = 5;
  const replay = async (trace: readonly Input[], checked: Set<string>) => {
    const model = initial();
    const b = bench(NONE, null);
    const fed = fedRunning();
    const prompted: string[][] = [];
    let stops = 0;
    const running: Running = {
      ...fed.running,
      deliver: async ({ mode, text }) => {
        prompted.push([mode, text]);
        fed.feed({ kind: "turn-started" });
        return { kind: "taken" };
      },
      stop: () => {
        stops++;
        return fed.running.stop();
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    const admission = () => b.kept.programAdmission(BUILDER);
    let at = 0;
    try {
      await b.kept.drain();
      const permits = [admission()];
      expect(permits[0]!()).toBe(true);
      for (const input of trace) {
        const replies = step(model, input, ++at);
        const pending: Promise<unknown>[] = [];
        if (input === "say" || input === "say+stop")
          pending.push(conversation.deliver(say(`say-${at}`, `say-${at}`)));
        if (input === "mail")
          pending.push(
            conversation.deliver({
              ...mail(`mail-${at}`),
              id: SayId.spelled(`mail-${at}`),
            }),
          );
        const resuming =
          input === "resume+stop" ? conversation.resume(PERSON) : null;
        if (
          input === "stop" ||
          input === "say+stop" ||
          input === "resume+stop"
        ) {
          pending.push(conversation.stop(PERSON));
          permits.push(admission());
          expect(permits.some((allowed) => allowed())).toBe(false);
          expect(stops).toBe(model.stops);
          if (resuming) await resuming;
        }
        if (input === "resume") await conversation.resume(PERSON);
        if (input === "end") fed.feed({ kind: "turn-ended" });
        expect(await Promise.all(pending)).toEqual(replies);
        await settle();
        await b.kept.drain();
        permits.push(admission());
        const steps = trace.slice(0, at).join(" → ");
        if (checked.has(steps)) continue;
        checked.add(steps);
        const held = await readHeld(
          b.w.world.files,
          `${UNDER}/${BUILDER}/held.json`,
        );
        if (held.kind !== "read") throw Error(held.why);
        expect({
          prompted,
          stops,
          paused: held.held.stopped,
          waiting: held.held.words.map(({ id, words }) => [id, words]),
          working: conversation.state().kind === "working",
          settled: conversation.settled(),
          edges: await b.edges(),
          rows: (await b.rows()).flatMap((row) =>
            row.kind === "person" || row.kind === "mail" ? [row.words] : [],
          ),
          permits: permits.map((allowed) => allowed()),
          errors: b.reported,
        }).toEqual({
          prompted: model.prompted.map((words) => ["prompt", words]),
          stops: model.stops,
          paused: model.paused,
          waiting: model.waiting.map((id) => [id, id]),
          working: model.turn !== "idle" && model.turn !== "draining",
          settled: model.turn === "idle" && !model.waiting.length,
          edges: model.edges,
          rows: model.prompted,
          permits: model.permits,
          errors: [],
        });
      }
    } catch (error) {
      throw Error(`Replay ${trace.slice(0, at).join(" → ")}`, { cause: error });
    } finally {
      await b.shutdown();
    }
  };

  test("reach every shape and transition of the serial turn model", () => {
    const { traces, shapes, transitions } = explore([], BOUND);
    const counts = Array<number>(BOUND + 1).fill(0);
    for (const trace of traces) counts[trace.length]! += 1;
    expect({
      counts,
      shapes: shapes.size,
      transitions: transitions.size,
    }).toEqual({
      counts: [1, 5, 27, 151, 863, 4993],
      shapes: 86,
      transitions: 262,
    });
  });

  const openings = explore([], 2).traces.filter(({ length }) => length === 2);

  test.each(openings.map((opening) => [opening.join(" → "), opening] as const))(
    "that open with %s match the serial turn model",
    async (_, opening) => {
      const { traces } = explore(opening, BOUND);
      const checked = new Set<string>();
      for (const trace of traces)
        if (trace.length === BOUND) await replay(trace, checked);
      expect(checked.size).toBe(traces.length + opening.length - 1);
    },
  );
});

test("bounded handoff schedules preserve Stop, drafts and mail around adapter receipt", async () => {
  async function replay(input: Handoff) {
    const { at, start, sender, burst } = input;
    const want = handoffExpected(input);
    const base = fakeWorld(FAKE_START);
    const image = await keptFile(base, "dot.png", "image/png", "dot");
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const block = () => {
      entered.resolve();
      return release.promise;
    };
    let reads = 0;
    const b = bench(NONE, {
      ...base.files,
      read: async (path) => {
        if (path.endsWith("/" + image.id)) {
          reads++;
          if (at === "preparing" && reads === 1) await block();
        }
        return base.files.read(path);
      },
      appendPrivate: async (path, bytes) => {
        if (at === "opening" && path.endsWith("/rows.ndjson")) await block();
        return base.files.appendPrivate(path, bytes);
      },
    });
    const fed = fedRunning();
    const permit = () => b.kept.programAdmission(BUILDER);
    const attempts: unknown[] = [];
    const early = start === "early" || start === "processed";
    const running: Running = {
      ...fed.running,
      deliver: async ({ text, mode, attachments }) => {
        attempts.push([text, mode, attachments.map((f) => f.name), permit()()]);
        if (attempts.length === 1) {
          if (early) {
            fed.feed({ kind: "turn-started" });
            await settle();
          }
          if (at === "receipt") await block();
          if (start === "busy") return { kind: "busy" };
        }
        return { kind: "taken" };
      },
    };
    const conversation = b.kept.open(
      BUILDER,
      running,
      NONE,
      FOUR_IMAGES,
      ON_FAKE,
    );
    const row = [sender, "prompt", ["dot.png"], true];
    const personal = sender === "person";
    try {
      await b.kept.drain();
      if (!personal) {
        await conversation.stop(PERSON);
        expect(
          await conversation.deliver({ ...mail(sender), files: [image] }),
        ).toEqual({ kind: "held", why: "stopped" });
      }
      const submitted = personal
        ? conversation.deliver(withFiles(sender, "say-old", [image]))
        : conversation.resume(PERSON);
      if (at === "reply") {
        await submitted;
        if (start === "processed") await b.kept.drain();
      } else if (at !== "submitted") {
        await Promise.race([
          entered.promise,
          submitted.then(() => {
            throw Error("Delivery missed barrier " + at);
          }),
        ]);
      }
      const before = permit();
      expect(before()).toBe(personal || at !== "submitted");
      const pending = burst.map((request) =>
        request === "resume"
          ? conversation.resume(PERSON)
          : conversation.stop(request === "person" ? PERSON : TEND_HAND),
      );
      const during = permit();
      expect([before(), during()]).toEqual([false, false]);
      release.resolve();
      expect(await submitted).toEqual(
        personal ? { kind: want.accepted ? "started" : "queued" } : undefined,
      );
      expect(await Promise.all(pending)).toEqual(
        burst.map((request, index) =>
          request === "resume"
            ? undefined
            : {
                withdrawn:
                  index === want.returnAt
                    ? [{ words: sender, files: [image] }]
                    : [],
              },
        ),
      );
      await b.kept.drain();
      const saved = await readHeld(
        base.files,
        UNDER + "/" + BUILDER + "/held.json",
      );
      if (saved.kind !== "read") throw Error(saved.why);
      expect({
        reads,
        attempts,
        edges: await b.edges(),
        paused: saved.held.stopped,
        waiting: saved.held.words.map((w) => w.words),
        allowed: permit()(),
        settled: conversation.settled(),
      }).toEqual({
        reads: want.prepared,
        attempts: Array(want.attempts).fill(row),
        edges: want.edges,
        paused: want.paused,
        waiting: want.retry && want.paused ? [sender] : [],
        allowed: !want.paused && !want.accepted,
        settled: !want.accepted && !want.retry,
      });
      if (want.paused) await conversation.resume(PERSON);
      expect(permit()()).toBe(!want.accepted);
      if (want.accepted || want.retry) {
        if (!early) fed.feed({ kind: "turn-started" });
        fed.feed({ kind: "turn-ended" });
        await settle();
        await b.kept.drain();
      }
      expect({
        attempts,
        edges: await b.edges(),
        permits: [before(), during(), permit()()],
        settled: conversation.settled(),
        errors: b.reported,
        rows: (await b.rows()).flatMap((r) =>
          r.kind === "person" || r.kind === "mail" ? [r.words] : [],
        ),
      }).toEqual({
        attempts: Array(want.totalAttempts).fill(row),
        edges: want.finalEdges,
        permits: [false, false, true],
        settled: true,
        errors: [],
        rows: want.accepted || want.retry ? [sender] : [],
      });
    } finally {
      release.resolve();
      await b.shutdown();
    }
  }
  let count = 0;
  for (const input of handoffs()) {
    try {
      await replay(input);
    } catch (error) {
      throw Error("Handoff " + JSON.stringify(input), { cause: error });
    }
    count++;
  }
  expect(count).toBe(380);
});
