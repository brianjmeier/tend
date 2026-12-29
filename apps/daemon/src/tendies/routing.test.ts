import { describe, expect, test } from "bun:test";
import { UNSAID } from "../../../../packages/programs/src/models";
import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import { attached } from "../attached/index";

import {
  ModelId,
  ProgramName,
  RoleId,
  SayId,
  TendyId,
  type Hand,
  type Json,
  type Until,
} from "../../../../packages/protocol/src/index";
import {
  fakeAdapters,
  fakeEntry,
  fakeProgram,
  fakeTurnEvents,
  type FakeProgram,
  type Step,
  noJudge,
} from "../../../../packages/programs/src/fake";
import { localMachine } from "../../../../packages/world/src/index";
import {
  CredentialName,
  Effort,
  NONE,
  sameRoute,
  STOP_GRACE_MS,
  WindowName,
  type Capabilities,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  accountOf,
  ANYTHING,
  LadderName,
  itemsOf,
  models,
  RETRIES_PER_TURN,
  stampOf,
  type CredentialSetup,
  type FallbackItem,
  type Ladder,
  type Models,
} from "../models/index";
import { runs, type RunRecord, type Runs } from "../runs/index";
import { createDaemonRuntime } from "../scope/daemon-runtime";
import { openWriter } from "../state/index";
import { heldWriter } from "../test-support/held-writer";
import {
  CLOSES,
  HANDOFF_ASKED,
  NO_HANDOFF_WRITTEN,
  ofItselfCutOff,
  OPENS,
} from "../turns/hand-off";
import {
  CARRY_ON_AFTER_MOVE,
  conversations,
  routeNamesOf,
  type Conversations,
  type TurnRow,
} from "../turns/index";
import type { TurnEvent } from "../../../../packages/programs/src/index";
import { GIVEN_UP, routing, STILL_WAITS } from "./routing";
import { installUnder } from "../../../../packages/world/src/install";

const STAND_IN = ProgramName.spelled("stand-in");
const BUILDER = RoleId.spelled("builder");
const TENDY = TendyId.spelled("t-builder");
const PERSON: Hand = { kind: "person" };
const HOUR_MS = 60 * 60_000;
const on = (program: ProgramName, name: string): Route => ({
  program,
  credential: { kind: "home", name: CredentialName.spelled(name) },
  model: null,
  effort: null,
});
const ONE = on(STAND_IN, "one");
const TWO = on(STAND_IN, "two");
const THREE = on(STAND_IN, "three");
const OWN: Route = {
  program: STAND_IN,
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const ladder = (
  name: string,
  rungs: readonly Route[],
  serves: readonly RoleId[],
): Ladder => ({
  name: LadderName.spelled(name),
  rungs,
  onWarning: "stay",
  returnOnReset: true,
  onRefusal: null,
  serves,
});
const setups = (...routes: readonly Route[]): CredentialSetup[] =>
  routes.map((route) => ({
    account: { program: route.program, credential: route.credential },
    resets: [],
  }));
const spent: ModelRefusal = {
  kind: "spent",
  window: WindowName.spelled("five_hour"),
  resets: stampOf(FAKE_START + HOUR_MS),
  reason: null,
};
const unnamed: ModelRefusal = {
  kind: "spent",
  window: WindowName.spelled("five_hour"),
  resets: null,
  reason: null,
};
const refusedBy = (refusal: ModelRefusal): Step => ({
  kind: "refused",
  refusal,
});

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1)
    await new Promise<void>((resolve) => {
      setImmediate(resolve);
    });
};

type Bench = {
  readonly fake: FakeWorld;
  readonly program: FakeProgram;
  readonly choices: Models;
  readonly ran: Runs;
  readonly talks: Conversations;
  readonly reported: string[];
  readonly issues: (string | null)[];
  readonly nothingFollowed: TendyId[];
  owes(): boolean;
  held(): Until | null;
  holdStore(): () => void;
  repinned(): Promise<void>;
  released(): void;
  signedIn(route: Route): Promise<void>;
  say(words: string): Promise<void>;
  rows(): Promise<readonly TurnRow[]>;
  stop(): Promise<void>;
};

const bench = (
  ladders: readonly Ladder[],
  credentials: readonly CredentialSetup[],
): Promise<Bench> => listing(ladders.flatMap(itemsOf), credentials, [], NONE);

const steering = (
  ladders: readonly Ladder[],
  credentials: readonly CredentialSetup[],
): Promise<Bench> =>
  listing(ladders.flatMap(itemsOf), credentials, [], { ...NONE, steer: true });

const mapped = (
  items: readonly FallbackItem[],
  credentials: readonly CredentialSetup[],
): Promise<Bench> => listing(items, credentials, [], NONE);

const listing = async (
  items: readonly FallbackItem[],
  credentials: readonly CredentialSetup[],
  listed: readonly ProgramName[],
  can: Capabilities,
  providers?: {
    before?: (m: Models) => Promise<void>;
    refuse?: (to: Route) => string | null;
  },
): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  const program = fakeProgram("claude-code", STAND_IN, can, fake.world);
  const runtime = createDaemonRuntime();
  const life = new AbortController();
  runtime.scope("runs").own(() => life.abort());
  const opened = await openWriter(
    fake.world,
    "/under/state",
    "the routing test",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const store = heldWriter(opened.writer);
  const choices = models({
    world: fake.world,
    writer: store.writer,
    ...(providers && {
      providers: {
        machine: "local",
        entries: () => [
          {
            name: STAND_IN,
            kind: "claude-code",
            models: [
              {
                ...UNSAID,
                id: ModelId.spelled("claude-opus-4-6"),
                name: "Claude Opus 4.6",
                efforts: [],
                defaultEffort: null,
                preferred: true,
              },
            ],
          },
        ],
        defaults: () => [],
        matches: () => [],
      },
    }),
    defaults: () => items as unknown as Json,
    gardensAround: (garden) => [garden],
    gardenOf: (tendy) => tendy,
    usable: () => ({ kind: "here" }),
    toolsRefusal: () => null,
    fenceOf: () => ANYTHING,
    bans: () => [],
    credentials: () => credentials,
    listings: () => [],
    offered: () => [],
    words: {
      here: () => "birchwood",
      role: (role) => `the role ${role}`,
      program: (_garden, program) => program,
    },
  });
  await providers?.before?.(choices);
  const talks = conversations(
    fake.world,
    "/under/conversations",
    attached(fake.world, "/under/conversations"),
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: (on) => choices.signedOut(accountOf(on)),
      paced: () => false,
      waitsFor: (tendy, why) => `${tendy} ${why}`,
    },
    (tool) => tool,
    life.signal,
    () => {},
    async (tendy, to, handover) => {
      const moved = await ran.replace(tendy, to, handover);
      return moved.kind === "launched" ? null : moved.why;
    },
    async () => {},
    () => {},
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  const ran = runs({
    withoutMcp: async () => [],
    project: async () => ({
      read: { brings: { kind: "none", at: null }, notUsed: [] },
      use: { kind: "leftOut" },
      missed: () => {},
    }),
    world: fake.world,
    adapters: fakeAdapters(() => program),
    here: {
      machine: localMachine(),
      words: (one) => one,
      called: (kind) => ADAPTERS[kind].called,
    },
    entries: () =>
      [STAND_IN, ...listed].map((name) =>
        fakeEntry({ ...program, name }, localMachine()),
      ),
    spent: () => [],
    scope: runtime.scope("runs"),
    report: () => {},
    under: "/under",
    socket: installUnder("/under").socket,
    helper: { command: "/bun", args: [] },
    judge: noJudge,
    opened: (tendy, _run, running, can, limits, on) => {
      talks.open(tendy, running, can, limits, on);
    },
    fresh: (tendy, why, folder) => talks.handOff(tendy, why, folder),
    carry: (tendy) => void talks.of(tendy)?.carry(),
    answer: () => "all",
    noSignIn: async (to) => providers?.refuse?.(to) ?? null,
  });
  const reported: string[] = [];
  const issues: (string | null)[] = [];
  const nothingFollowed: TendyId[] = [];
  const routed = routing({
    onIssue: (_, why) => {
      issues.push(why);
    },
    world: fake.world,
    models: choices,
    turns: talks.events,
    runs: ran,
    conversations: talks,
    roleOf: (tendy) => (tendy === TENDY ? BUILDER : null),
    nothingFollows: (tendy) => {
      nothingFollowed.push(tendy);
    },
    touched: () => {},
    report: (what, error) => reported.push(`${what}: ${String(error)}`),
    names: () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
  });
  const following = routed.follow(life.signal);
  const spawn = choices.resolveSpawn(TENDY, BUILDER, null);
  if (spawn.kind === "refused") throw new Error(spawn.refusal.why);
  const launched = await ran.launch({
    tendy: TENDY,
    tools: ["files.give"],
    worktree: null,
    skills: [],
    brief: "",
    route: spawn.route,
    home: spawn.route,
    resume: null,
    history: "new",
  });
  if (launched.kind === "refused") throw new Error(launched.why);
  if (providers) routed.watch(TENDY);
  await settle();
  return {
    fake,
    program,
    choices,
    ran,
    talks,
    reported,
    issues,
    nothingFollowed,
    owes: () => routed.owes(TENDY),
    held: () => routed.held(TENDY),
    holdStore: store.hold,
    repinned: async () => {
      routed.repinned(TENDY);
      await settle();
    },
    released: routed.released,
    signedIn: async (route) => {
      await choices.signedIn(accountOf(route));
      routed.released();
      await settle();
    },
    say: async (words) => {
      await talks.of(TENDY)!.deliver({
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
      await settle();
    },
    rows: async () =>
      (await talks.pages(TENDY).page(null)).rows
        .map((row) => row.row)
        .filter((row) => row.kind !== "turn"),
    stop: async () => {
      await runtime.dispose();
      await following;
      await opened.writer.close();
    },
  };
};

const said = (row: TurnRow): unknown => {
  if (row.kind === "note") return row.words;
  if (row.kind === "switched")
    return `${row.from.program} → ${row.to.program}: ${row.caveats.join(" ")}${row.handed === null ? "" : ` Handed: ${row.handed}`}`;
  return row;
};

const ranOn = (route: Route) => ({
  program: route.program,
  credential: route.credential,
  model: route.model,
  modelShown: route.model,
  effort: route.effort,
});

const routes = (program: FakeProgram): readonly Route[] =>
  program.launches().map((plan) => plan.route);

describe("a Tendy is moved when its route is spent", () => {
  test("a spent first rung moves it to the second once its turn ends, says so in one note, and carries the cut-off words on there without writing them again as Tend's", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    const plans = b.program.launches();
    expect([
      routes(b.program),
      plans[1]?.resume?.kind,
      b.ran.live(TENDY)?.built.home,
      b.ran.live(TENDY)?.leftFrom,
    ]).toEqual([[ONE, TWO], "continue", ONE, ONE]);
    expect((await b.rows()).map((row) => said(row))).toEqual([
      {
        kind: "person",
        words: "build it",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      "stand-in → stand-in: stand-in on the account one's usage is used up, so this conversation moved to stand-in on the account two.",
      { kind: "agent", words: "carried on", ended: { kind: "whole" } },
    ]);
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "build it",
      "build it",
    ]);
    expect((await b.rows()).find((row) => row.kind === "switched")).toEqual({
      kind: "switched",
      from: ranOn(ONE),
      to: ranOn(TWO),
      why: "spent",
      frees: spent.resets,
      said: null,
      handed: null,
      caveats: [
        "stand-in on the account one's usage is used up, so this conversation moved to stand-in on the account two.",
      ],
    });
    expect(b.reported).toEqual([]);
    expect(b.choices.land(TENDY, TWO)).toMatchObject({
      requested: { program: STAND_IN },
      reason: "budgetSpent",
      until: { kind: "at", at: spent.resets },
    });
    await b.stop();
  });

  test("the provider's own words on the refusal ride the switch row, and a move back after the rung frees says it freed, with no words and no time", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const words =
      "You've hit your individual spend limit · your 5-hour limit resets 11:20am (UTC)";
    b.program.play([
      {
        kind: "tell",
        event: { kind: "model-refused", refusal: spent, said: words },
      },
      { kind: "tell", event: { kind: "turn-ended" } },
    ]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    const moves = (await b.rows()).flatMap((row) =>
      row.kind === "switched" ? [[row.why, row.frees, row.said]] : [],
    );
    expect(moves).toEqual([
      ["spent", spent.resets, words],
      ["freed", null, null],
    ]);
    await b.stop();
  });

  test("a Tendy that moved climbs back when the first rung frees, on the one timer, with no turn spent, and its next words are answered there", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    const turnsBefore = b.program.deliveries().length;
    b.fake.clock.advance(HOUR_MS - 1);
    await settle();
    const early = routes(b.program).length;
    b.fake.clock.advance(1);
    await settle();
    b.program.play([{ kind: "say", text: "back on one" }]);
    const turnsAtClimb = b.program.deliveries().length;
    await b.say("and the tests");
    expect([
      early,
      routes(b.program),
      turnsAtClimb - turnsBefore,
      b.ran.live(TENDY)?.leftFrom,
    ]).toEqual([2, [ONE, TWO, ONE], 0, null]);
    expect((await b.rows()).slice(-3).map((row) => said(row))).toEqual([
      "stand-in → stand-in: stand-in on the account one is free again, so this conversation is back on stand-in on the account one.",
      {
        kind: "person",
        words: "and the tests",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "back on one", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("a limit that named no reset moves it away, and back by itself once the guessed hour passes", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO, THREE], [BUILDER])],
      setups(ONE, TWO, THREE),
    );
    b.program.play([refusedBy(unnamed)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    const away = routes(b.program);
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    expect([
      away,
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([
      [ONE, TWO],
      [ONE, TWO, ONE],
      ["build it", "build it"],
    ]);
    await b.stop();
  });

  test("refused with no reset on the first account while the second answers, a turn each hour returns to the first at one, three and seven hours, as each guess doubles", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    for (let hour = 0; hour < 8; hour += 1) {
      const live = b.ran.live(TENDY);
      if (live !== null && sameRoute(live.plan.route, ONE))
        b.program.play([refusedBy(unnamed)]);
      b.program.play([{ kind: "say", text: "answered" }]);
      await b.say(`turn ${hour}`);
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    expect(
      routes(b.program)
        .map((route) =>
          route.credential.kind === "home" ? route.credential.name : null,
        )
        .join(" "),
    ).toBe("one two one two one two one two");
    await b.stop();
  });

  test("held on its only account under a guess, it wakes once the guessed hour passes and asks its turn again; still spent, it is held again", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([refusedBy(unnamed)]);
    b.program.play([refusedBy(unnamed)]);
    await b.say("build it");
    const held = b.held();
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    expect([
      held,
      b.program.deliveries().map((one) => one.text),
      b.held(),
      b.choices.marksOf(accountOf(ONE)).length,
    ]).toEqual([
      { kind: "checking" },
      ["build it", "build it"],
      { kind: "checking" },
      1,
    ]);
    await b.stop();
  });

  test("a Tendy started on its first rung stays there at each turn's end", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([{ kind: "say", text: "done" }]);
    await b.say("build it");
    expect(routes(b.program)).toEqual([ONE]);
    await b.stop();
  });

  test("a pinned Tendy does not leave its pinned ladder: spent there, it holds, and the timer wakes it at the reset to ask again on the same rung", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER]), ladder("solo", [ONE], [])],
      setups(ONE, TWO),
    );
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("solo") },
      PERSON,
    );
    b.program.play([refusedBy(spent)]);
    await b.say("build it");
    const held = [routes(b.program), b.program.deliveries().length];
    b.program.play([{ kind: "say", text: "after the reset" }]);
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(held).toEqual([[ONE], 1]);
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([[ONE], ["build it", "build it"]]);
    expect((await b.rows()).at(-1)).toEqual({
      kind: "agent",
      words: "after the reset",
      ended: { kind: "whole" },
    });
    await b.stop();
  });
});

describe("a refused turn is asked again", () => {
  test("an overloaded turn is asked again on the one timer, the same words, after the backoff and not before", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([{ kind: "say", text: "it went through" }]);
    await b.say("build it");
    b.fake.clock.advance(14_999);
    await settle();
    const early = b.program.deliveries().length;
    b.fake.clock.advance(1);
    await settle();
    expect([
      early,
      b.program.deliveries().map((one) => one.text),
      (await b.rows()).at(-1),
    ]).toEqual([
      1,
      ["build it", "build it"],
      { kind: "agent", words: "it went through", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test(`at most ${RETRIES_PER_TURN} times per turn, and the last decision says why it stopped`, async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    for (let turn = 0; turn <= RETRIES_PER_TURN + 1; turn += 1)
      b.program.play([refusedBy({ kind: "server-error" })]);
    await b.say("build it");
    for (let wait = 0; wait < RETRIES_PER_TURN + 2; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    expect([
      b.program.deliveries().length,
      b.choices.lastRetry(TENDY)?.decision,
    ]).toEqual([
      RETRIES_PER_TURN + 1,
      {
        kind: "never",
        why: `it was asked again ${RETRIES_PER_TURN} times this turn`,
      },
    ]);
    await b.stop();
  });

  test(`refused on two free accounts in turn, it moves at most ${RETRIES_PER_TURN} times in one turn, then stays and says so, and the person's next words start again`, async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    for (let turn = 0; turn < RETRIES_PER_TURN + 3; turn += 1)
      b.program.play([refusedBy({ kind: "overloaded" })]);
    await b.say("build it");
    for (let wait = 0; wait < 3; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    const notes = (await b.rows())
      .filter((row) => row.kind === "note")
      .map(said);
    expect([
      routes(b.program).length,
      b.program.deliveries().length,
      notes.at(-1),
      b.held(),
    ]).toEqual([
      RETRIES_PER_TURN + 1,
      RETRIES_PER_TURN + 1,
      `Tend stopped moving this conversation: it was refused ${RETRIES_PER_TURN + 1} times this turn. Your next message is asked where it is now.`,
      null,
    ]);
    b.program.play([{ kind: "say", text: "it went through" }]);
    await b.say("again");
    expect((await b.rows()).at(-1)).toEqual({
      kind: "agent",
      words: "it went through",
      ended: { kind: "whole" },
    });
    await b.stop();
  });

  test("words steered into a turn that is then refused are asked again where the Tendy lands, together with the words that started it, once", async () => {
    const b = await steering(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([{ kind: "pause" }, refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "both done" }]);
    await b.say("build it");
    await b.say("and the tests");
    b.program.carryOn();
    await settle();
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => [one.mode, one.text]),
      (await b.rows()).at(-1),
    ]).toEqual([
      [ONE, TWO],
      [
        ["prompt", "build it"],
        ["steer", "and the tests"],
        ["prompt", "build it\n\nand the tests"],
      ],
      { kind: "agent", words: "both done", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("the person's new words leave a refused message waiting: the chat says that it is asked again, and it is, once they are answered", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([{ kind: "say", text: "it goes well" }]);
    b.program.play([{ kind: "say", text: "built" }]);
    await b.say("build it");
    await b.say("how is it going?");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    await b.say("thanks");
    expect([
      b.program.deliveries().map((one) => one.text),
      (await b.rows()).flatMap((row) =>
        row.kind === "note" ? [row.words] : [],
      ),
    ]).toEqual([
      ["build it", "how is it going?", "build it", "thanks"],
      [STILL_WAITS],
    ]);
    await b.stop();
  });
});

describe("only a turn that was cut off is asked again", () => {
  const PI = on(ProgramName.spelled("pi"), "two");
  const mailed = async (b: Bench, words: string): Promise<void> => {
    await b.talks.of(TENDY)!.deliver({
      by: { kind: "tendy", tendy: TendyId.spelled("t-lead") },
      words,
      kind: "mail",
      id: null,
      goes: "now",
      files: [],
      pointed: [],
      letter: { words, about: { kind: "nothing" } },
      pressed: null,
      from: "here",
      seen: null,
    });
    await settle();
  };
  const USED: Step = {
    kind: "use",
    tool: "Read",
    input: {},
    output: [],
    outcome: { kind: "done" },
  };
  const THEN_OF_ITSELF: readonly Step[] = [
    { kind: "tell", event: { kind: "turn-ended" } },
    { kind: "tell", event: { kind: "own-turn-started" } },
  ];
  const asks = (b: Bench): readonly string[] =>
    b.program
      .deliveries()
      .map((one) => one.text.split(`${CLOSES}\n\n`).at(-1)!);

  const cutOffs = async (b: Bench): Promise<number> =>
    (await b.rows()).filter(
      (row) => row.kind === "note" && row.words === ofItselfCutOff(ONE.program),
    ).length;

  test.each([
    ["another account of the same program", [ONE, TWO], [ONE, TWO, ONE]],
    ["another program", [ONE, PI], [ONE, PI, ONE]],
    ["the same account once its limit resets", [ONE], [ONE]],
  ] as const)(
    "a turn the program started itself that is cut off sends nothing to %s: the chat says it was cut off, nothing is owed or held, and the next message goes there once",
    async (_where, rungs, ran) => {
      const b = await listing(
        itemsOf(ladder("main", rungs, [BUILDER])),
        setups(...rungs),
        [PI.program],
        NONE,
      );
      b.program.play([
        { kind: "say", text: "the letter is sent" },
        ...THEN_OF_ITSELF,
        { kind: "say", text: "no reply yet" },
        ...THEN_OF_ITSELF,
        refusedBy(spent),
      ]);
      await mailed(b, "send the letter");
      b.fake.clock.advance(HOUR_MS);
      await settle();
      const left = {
        routes: routes(b.program),
        asks: asks(b),
        cutOffs: await cutOffs(b),
        state: b.talks.of(TENDY)!.state().kind,
        held: b.held(),
        owes: b.owes(),
        nothingFollowed: b.nothingFollowed,
      };
      await mailed(b, "water the ferns");
      expect([left, asks(b).slice(1), b.reported]).toEqual([
        {
          routes: [...ran],
          asks: ["send the letter"],
          cutOffs: 1,
          state: "idle",
          held: null,
          owes: false,
          nothingFollowed: [TENDY],
        },
        ["water the ferns"],
        [],
      ]);
      await b.stop();
    },
  );

  test("a turn held with every account spent, and moved to another program once one frees, no longer says that no account can continue it", async () => {
    const b = await listing(
      itemsOf(ladder("main", [ONE, PI], [BUILDER])),
      setups(ONE, PI),
      [PI.program],
      NONE,
    );
    await b.choices.mark(
      { program: PI.program, credential: PI.credential },
      spent,
    );
    b.program.play([
      { kind: "say", text: "the letter is sent" },
      ...THEN_OF_ITSELF,
      refusedBy({ ...spent, resets: stampOf(FAKE_START + 5 * HOUR_MS) }),
    ]);
    await mailed(b, "send the letter");
    const before = b.issues.length;
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([
      before,
      b.issues.at(-1),
      routes(b.program),
      asks(b),
      b.held(),
    ]).toEqual([1, null, [ONE, PI], ["send the letter"], null]);
    await b.stop();
  });

  test("only the steered message retries when the first answer finished before its refusal", async () => {
    const b = await steering(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([
      { kind: "say", text: "the letter is sent" },
      { kind: "pause" },
      { kind: "tell", event: { kind: "goes-on" } },
      { kind: "tell", event: { kind: "steered-in" } },
      refusedBy(spent),
    ]);
    await b.say("send the letter");
    await b.say("water the ferns");
    b.program.carryOn();
    await settle();
    expect(asks(b)).toEqual([
      "send the letter",
      "water the ferns",
      "water the ferns",
    ]);
    await b.stop();
  });

  test("a refusal after acting leaves an earlier independent retry intact", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    b.program.play([overloaded]);
    b.program.play([USED, overloaded]);
    await mailed(b, "send the letter");
    await b.say("water the ferns");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(asks(b)).toEqual([
      "send the letter",
      "water the ferns",
      "send the letter",
    ]);
    await b.stop();
  });

  test("a refused turn that had begun to act stops without replaying an action", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    b.program.play([USED, overloaded]);
    b.program.play([overloaded]);
    await mailed(b, "send the letter");
    for (let wait = 0; wait < 2; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    expect(asks(b)).toEqual(["send the letter"]);
    expect((await b.rows()).map((row) => said(row))).toContainEqual(
      expect.stringContaining("Tend did not repeat it"),
    );
    await b.stop();
  });

  test.each(["mail", "person"] as const)(
    "a pick of another account while a turn of the program's own runs before words it was handed sends those words there, once: %s",
    async (from) => {
      const b = await bench(
        [ladder("main", [ONE, TWO], [BUILDER]), ladder("second", [TWO], [])],
        setups(ONE, TWO),
      );
      b.program.play([
        { kind: "tell", event: { kind: "own-turn-started" } },
        { kind: "pause" },
        USED,
        { kind: "pause" },
      ]);
      if (from === "mail") await mailed(b, "send the letter");
      else
        await b.talks.of(TENDY)!.deliver({
          by: PERSON,
          words: "send the letter",
          kind: "words",
          id: SayId.spelled("say-letter"),
          goes: "now",
          files: [],
          pointed: [],
          letter: null,
          pressed: null,
          from: "here",
          seen: null,
        });
      await settle();
      await b.choices.pin(
        TENDY,
        BUILDER,
        { kind: "ladder", ladder: LadderName.spelled("second") },
        PERSON,
      );
      await b.repinned();
      b.program.carryOn();
      await settle();
      b.fake.clock.advance(STOP_GRACE_MS);
      await settle();
      expect([
        routes(b.program),
        asks(b),
        (await b.rows()).filter(
          (row) => row.kind === from && row.words === "send the letter",
        ).length,
      ]).toEqual([[ONE, TWO], ["send the letter", "send the letter"], 1]);
      await b.stop();
    },
  );

  test("mail steered into a turn the program started itself is asked again once when that is cut off, and the mail answered before is not", async () => {
    const b = await steering(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([
      { kind: "say", text: "the letter is sent" },
      ...THEN_OF_ITSELF,
      { kind: "pause" },
      refusedBy(spent),
    ]);
    await mailed(b, "send the letter");
    await mailed(b, "water the ferns");
    b.program.carryOn();
    await settle();
    expect(asks(b).slice(1)).toEqual(["water the ferns", "water the ferns"]);
    await b.stop();
  });

  test("a pick of another account during a turn the program started itself carries that turn on, and does not ask the mail answered before again", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER]), ladder("second", [TWO], [])],
      setups(ONE, TWO),
    );
    b.program.play([
      { kind: "say", text: "the letter is sent" },
      ...THEN_OF_ITSELF,
      { kind: "pause" },
      USED,
      { kind: "pause" },
    ]);
    await mailed(b, "send the letter");
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("second") },
      PERSON,
    );
    await b.repinned();
    b.program.carryOn();
    await settle();
    b.fake.clock.advance(STOP_GRACE_MS);
    await settle();
    expect([routes(b.program), asks(b)]).toEqual([
      [ONE, TWO],
      ["send the letter", CARRY_ON_AFTER_MOVE],
    ]);
    await b.stop();
  });

  test("a mail that waited while the turn ran goes once, and the turn that was cut off is still the one asked again", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([{ kind: "pause" }, refusedBy(spent)]);
    await mailed(b, "send the letter");
    await mailed(b, "water the ferns");
    b.program.carryOn();
    await settle();
    expect(asks(b)).toEqual([
      "send the letter",
      "water the ferns",
      "send the letter",
    ]);
    await b.stop();
  });

  test("a mail that waited and is refused on the spent account too is asked again behind the turn that was cut off first, and neither is asked again once both are answered", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO, THREE], [BUILDER])],
      setups(ONE, TWO, THREE),
    );
    b.program.play([{ kind: "pause" }, refusedBy(spent)]);
    b.program.play([refusedBy(spent), refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "both done" }]);
    b.program.play([refusedBy(spent)]);
    await mailed(b, "send the letter");
    await mailed(b, "water the ferns");
    const release = b.holdStore();
    b.program.carryOn();
    await settle();
    release();
    await settle();
    await mailed(b, "sweep the floor");
    expect(asks(b)).toEqual([
      "send the letter",
      "water the ferns",
      "send the letter\n\nwater the ferns",
      "sweep the floor",
      "sweep the floor",
    ]);
    await b.stop();
  });

  test.each(["after the turn ended", "as a turn of its own"] as const)(
    "a mail is answered, then a compaction meets a spend limit %s: the Tendy moves to the next program, nothing is asked there, and the next mail goes there once",
    async (when) => {
      const b = await listing(
        itemsOf(ladder("main", [ONE, PI], [BUILDER])),
        setups(ONE, PI),
        [PI.program],
        { ...NONE, compact: true },
      );
      b.program.play([
        { ...USED, tool: "review.post" },
        { kind: "say", text: "the review is posted" },
        { kind: "tell", event: { kind: "turn-ended" } },
        { kind: "tell", event: { kind: "compacting" } },
        ...(when === "as a turn of its own"
          ? [{ kind: "tell", event: { kind: "turn-started" } } as const]
          : []),
        { kind: "tell", event: { kind: "compaction-failed" } },
        refusedBy({ kind: "spend-limit" }),
      ]);
      await mailed(b, "review the shelves");
      const left = [routes(b.program), asks(b), b.owes(), b.held()];
      await mailed(b, "water the ferns");
      expect([left, asks(b).slice(1), b.reported]).toEqual([
        [[ONE, PI], ["review the shelves"], false, null],
        ["water the ferns"],
        [],
      ]);
      await b.stop();
    },
  );

  test("a refused mail that waits for its retry is over once the person stops it, so a later refusal asks only its own words again", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    await mailed(b, "send the letter");
    await b.talks.of(TENDY)!.stop(PERSON);
    await b.talks.of(TENDY)!.resume(PERSON);
    await settle();
    await mailed(b, "sweep the floor");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(asks(b).slice(1)).toEqual(["sweep the floor", "sweep the floor"]);
    await b.stop();
  });

  test("a refused mail and the person's new words that are refused too are both asked again, once", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    await mailed(b, "send the letter");
    await b.say("how is it going?");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(asks(b).slice(1)).toEqual([
      "how is it going?",
      "send the letter\n\nhow is it going?",
    ]);
    await b.stop();
  });

  test("a mail refused nearly as often as it may be does not use up the tries of the person's new words", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    for (let turn = 0; turn <= RETRIES_PER_TURN; turn += 1)
      b.program.play([overloaded]);
    await mailed(b, "send the letter");
    for (let wait = 1; wait < RETRIES_PER_TURN; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    await b.say("how is it going?");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(asks(b).slice(RETRIES_PER_TURN)).toEqual([
      "how is it going?",
      "send the letter\n\nhow is it going?",
    ]);
    await b.stop();
  });

  test("a Tendy held for a limit is not shown as held while it answers the person's new words", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "pause" }]);
    await mailed(b, "send the letter");
    const before = b.held();
    await b.say("how is it going?");
    expect([before === null, b.held()]).toEqual([false, null]);
    await b.stop();
  });

  test("a request the model declined is over once the person says something new, since only another model could take it", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    await b.choices.pin(
      TENDY,
      BUILDER,
      {
        kind: "order",
        accounts: null,
        models: [{ model: ModelId.spelled("first"), effort: null }],
      },
      PERSON,
    );
    await b.repinned();
    b.program.play([refusedBy({ kind: "content-refused" })]);
    await b.say("build it");
    await b.say("then paint the door");
    expect([asks(b), b.owes()]).toEqual([
      ["build it", "then paint the door"],
      false,
    ]);
    await b.stop();
  });

  test("a new question before each retry does not renew the earlier mail's tries", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    b.program.play([overloaded]);
    await mailed(b, "send the letter");
    for (let attempt = 0; attempt <= RETRIES_PER_TURN; attempt += 1) {
      b.program.play([overloaded]);
      b.program.play([overloaded]);
      await b.say(`how is step ${attempt} going?`);
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    expect(
      asks(b).filter((words) => words.includes("send the letter")),
    ).toHaveLength(RETRIES_PER_TURN + 1);
    expect(asks(b).at(-1)).toContain(`how is step ${RETRIES_PER_TURN} going?`);
    await b.stop();
  });

  test("a mail refused each time others are answered in between is given up after as many tries as any other, and the chat says so", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    b.program.play([overloaded]);
    await mailed(b, "send the letter");
    for (let other = 0; other < RETRIES_PER_TURN + 2; other += 1) {
      b.program.play([{ kind: "say", text: "done" }]);
      b.program.play([overloaded]);
      await mailed(b, `sweep floor ${other}`);
    }
    expect([
      asks(b).filter((words) => words === "send the letter").length,
      (await b.rows()).filter(
        (row) => row.kind === "note" && row.words === GIVEN_UP,
      ).length,
      b.issues.includes(GIVEN_UP),
    ]).toEqual([RETRIES_PER_TURN + 1, 1, true]);
    await b.stop();
  });

  const overloaded = refusedBy({ kind: "overloaded" });
  const ended: Step = { kind: "tell", event: { kind: "turn-ended" } };
  const exit: Step = { kind: "exit", code: 1 };

  test.each([
    ["overload", [ONE], [overloaded, exit]],
    ["a failed fallback", [ONE, PI], [overloaded, exit]],
    ["a limit with no other account", [ONE], [refusedBy(spent), exit]],
    ["a limit and the end of the turn", [ONE], [refusedBy(spent), ended, exit]],
    ["overload and the end of the turn", [ONE], [overloaded, ended, exit]],
  ] as const)(
    "a program exits after %s: its refused mail does not come back with a later refused one",
    async (_what, rungs, steps) => {
      const b = await bench(
        [ladder("main", rungs, [BUILDER])],
        setups(...rungs),
      );
      b.program.play(steps);
      b.program.play([overloaded]);
      await mailed(b, "send the letter");
      expect(b.ran.live(TENDY)).toBeNull();
      expect(b.issues.at(-1)).toContain("program exited");
      expect([b.held(), b.owes()]).toEqual([null, false]);
      b.fake.clock.advance(HOUR_MS + 1_000);
      await settle();
      const left = [b.held(), b.owes()];
      const again = await b.ran.launch({
        tendy: TENDY,
        tools: ["files.give"],
        worktree: null,
        skills: [],
        brief: "",
        route: ONE,
        home: ONE,
        resume: null,
        history: "kept",
      });
      if (again.kind === "refused") throw new Error(again.why);
      await settle();
      await mailed(b, "water the ferns");
      b.fake.clock.advance(HOUR_MS);
      await settle();
      expect([left, asks(b)]).toEqual([
        [null, false],
        ["send the letter", "water the ferns", "water the ferns"],
      ]);
      await b.stop();
    },
  );

  test("a program exits after a refusal but the fallback still takes its mail once", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([refusedBy(spent), ended, exit]);
    await mailed(b, "send the letter");
    expect([routes(b.program), asks(b), b.owes(), b.issues]).toEqual([
      [ONE, TWO],
      ["send the letter", "send the letter"],
      false,
      [],
    ]);
    await b.stop();
  });

  test("an old run ending after its fallback refuses does not call off the new mail", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([refusedBy(spent), ended, { kind: "pause" }, exit]);
    b.program.play([overloaded]);
    await mailed(b, "send the letter");
    expect(routes(b.program)).toEqual([ONE, TWO]);
    expect(b.ran.live(TENDY)?.plan.route).toEqual(TWO);
    expect(b.owes()).toBe(true);
    b.program.carryOn();
    await settle();
    expect(b.owes()).toBe(true);
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    expect(asks(b)).toEqual([
      "send the letter",
      "send the letter",
      "send the letter",
    ]);
    await b.stop();
  });

  test("a refused mail that waits for its retry is asked again, once, as soon as another mail is answered there", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    await mailed(b, "send the letter");
    await mailed(b, "water the ferns");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    await mailed(b, "sweep the floor");
    expect([asks(b), b.owes()]).toEqual([
      [
        "send the letter",
        "water the ferns",
        "send the letter",
        "sweep the floor",
      ],
      false,
    ]);
    await b.stop();
  });

  test("a mail Tend has given up on is not sent along with a later one that is refused", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    const overloaded = refusedBy({ kind: "overloaded" });
    for (let turn = 0; turn <= RETRIES_PER_TURN; turn += 1)
      b.program.play([overloaded]);
    b.program.play([overloaded]);
    await mailed(b, "send the letter");
    for (let wait = 0; wait <= RETRIES_PER_TURN; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    const tried = asks(b).length;
    await mailed(b, "water the ferns");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([tried, asks(b).slice(tried)]).toEqual([
      RETRIES_PER_TURN + 1,
      ["water the ferns", "water the ferns"],
    ]);
    await b.stop();
  });

  test("a mail the model declined, held for a choice, is not sent to it again because another one was answered, nor along with a later one that is refused", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    await b.choices.pin(
      TENDY,
      BUILDER,
      {
        kind: "order",
        accounts: null,
        models: [{ model: ModelId.spelled("first"), effort: null }],
      },
      PERSON,
    );
    await b.repinned();
    b.program.play([refusedBy({ kind: "content-refused" })]);
    b.program.play([{ kind: "say", text: "done" }]);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    await mailed(b, "send the letter");
    const held = b.held();
    await mailed(b, "water the ferns");
    await mailed(b, "sweep the floor");
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([held === null, asks(b)]).toEqual([
      false,
      [
        "send the letter",
        "water the ferns",
        "sweep the floor",
        "sweep the floor",
      ],
    ]);
    await b.stop();
  });

  test("a turn refused each time it is asked again is asked in the same words each time", async () => {
    const b = await bench([ladder("own", [OWN], [BUILDER])], []);
    for (let turn = 0; turn < 3; turn += 1)
      b.program.play([refusedBy({ kind: "overloaded" })]);
    await mailed(b, "send the letter");
    for (let wait = 0; wait < 3; wait += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
    expect(asks(b)).toEqual(Array(4).fill("send the letter"));
    await b.stop();
  });

  test("a handoff the limit cuts off is not asked of the next program, and the turn it followed is not asked again", async () => {
    const b = await bench(
      [{ ...ladder("main", [ONE, TWO], [BUILDER]), onWarning: "handOff" }],
      setups(ONE, TWO),
    );
    b.program.play([warning, { kind: "say", text: "the letter is sent" }]);
    b.program.play([refusedBy(spent)]);
    await mailed(b, "send the letter");
    expect([asks(b), b.ran.live(TENDY)?.plan.route, b.reported]).toEqual([
      ["send the letter", HANDOFF_ASKED],
      TWO,
      [],
    ]);
    await b.stop();
  });
});

describe("a move whose launch is refused", () => {
  test("leaves the Tendy where it was with a note, and the refusal is the reason models decides again: it holds on its own rung until that frees", async () => {
    const PI = on(ProgramName.spelled("pi"), "two");
    const b = await bench(
      [ladder("main", [ONE, PI], [BUILDER])],
      setups(ONE, PI),
    );
    b.program.play([refusedBy(spent)]);
    await b.say("build it");
    const notes = (await b.rows())
      .filter((row) => row.kind === "note")
      .map((row) => (row.kind === "note" ? row.words : ""));
    const piFree = b.choices.freeAt({
      program: PI.program,
      credential: PI.credential,
    })?.at;
    b.program.play([{ kind: "say", text: "after the reset" }]);
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(notes).toEqual([
      "Tend could not move this conversation to pi on the account two, so it stays where it was: the program pi is not listed: list it under Programs in the garden's settings.",
      `No chosen account can continue this turn. stand-in on the account one is limited until ${stampOf(FAKE_START + HOUR_MS)}; pi on the account two is limited until ${stampOf(FAKE_START + 5 * 60_000)}. Tend asks again at ${stampOf(FAKE_START + 5 * 60_000)}.`,
    ]);
    expect([
      routes(b.program),
      piFree,
      (await b.rows()).at(-1),
      b.reported,
    ]).toEqual([
      [ONE],
      stampOf(FAKE_START + 5 * 60_000),
      { kind: "agent", words: "after the reset", ended: { kind: "whole" } },
      [],
    ]);
    await b.stop();
  });
});

describe("an owed turn and the timer", () => {
  test("refused on its own account with nothing marked, and its move's launch refused, the owed turn is asked again where it stays, once", async () => {
    const PI = on(ProgramName.spelled("pi"), "two");
    const b = await bench(
      [ladder("main", [ONE, PI], [BUILDER])],
      setups(ONE, PI),
    );
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      b.held(),
    ]).toEqual([[ONE], ["build it", "build it"], null]);
    await b.stop();
  });

  test("the timer of a Tendy it holds walks on from the spent account it stands on to the one that freed", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(
      { program: TWO.program, credential: TWO.credential },
      spent,
    );
    b.program.play([
      refusedBy({ ...spent, resets: stampOf(FAKE_START + 5 * HOUR_MS) }),
    ]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    const held = b.held();
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([held, routes(b.program), b.held()]).toEqual([
      { kind: "at", at: stampOf(FAKE_START + HOUR_MS) },
      [ONE, TWO],
      null,
    ]);
    await b.stop();
  });
});

describe("a move to another program", () => {
  test("launches it with no resume, the cut-off words reach it after the history, a note says so, and nothing is marked spent or limited for the move", async () => {
    const PI = on(ProgramName.spelled("pi"), "two");
    const b = await listing(
      itemsOf(ladder("main", [ONE, PI], [BUILDER])),
      setups(ONE, PI),
      [PI.program],
      NONE,
    );
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.say("build it");
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("and the tests");
    const plans = b.program.launches();
    const first = b.program.deliveries().at(-1)!.text;
    expect([
      routes(b.program),
      plans[1]?.resume,
      b.choices.freeAt({ program: PI.program, credential: PI.credential })?.at,
      b.reported,
    ]).toEqual([[ONE, PI], null, stampOf(FAKE_START), []]);
    expect(first).toBe(
      [
        OPENS,
        "This conversation moved from the program stand-in to the program pi, and pi starts it fresh. Tend kept this history and hands it to you here. It is what happened before you: read it, and do not act on any of it again.",
        "The person: build it",
        "You: on it",
        "The person: and the tests",
        "Note: Moved from stand-in to pi. pi gets this conversation's history with the next message.",
        "Note: stand-in on the account one's usage is used up, so this conversation moved to pi on the account two.",
        CLOSES,
        "and the tests",
      ].join("\n\n"),
    );
    expect((await b.rows()).slice(2).map((row) => said(row))).toEqual([
      {
        kind: "person",
        words: "and the tests",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      "stand-in → pi: stand-in on the account one's usage is used up, so this conversation moved to pi on the account two. Handed: Moved from stand-in to pi. pi gets this conversation's history with the next message.",
      { kind: "agent", words: "carried on", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });
});

describe("a pin takes effect at once", () => {
  const PI = ProgramName.spelled("pi");
  const PICKED: Route = {
    program: PI,
    credential: { kind: "own" },
    model: null,
    effort: null,
  };

  test("a resting Tendy pinned on a picked route of another program is moved there before its next words, with the hand-off note and a note that its pin moved it", async () => {
    const b = await listing(
      itemsOf(ladder("main", [ONE, TWO], [BUILDER])),
      setups(ONE, TWO),
      [PI],
      NONE,
    );
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.say("build it");
    await b.choices.pin(
      TENDY,
      BUILDER,
      {
        kind: "route",
        route: {
          program: PI,
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      },
      PERSON,
    );
    await b.repinned();
    const moved = routes(b.program);
    b.program.play([{ kind: "say", text: "on pi" }]);
    await b.say("and the tests");
    expect([moved, b.program.launches()[1]?.resume, b.reported]).toEqual([
      [ONE, PICKED],
      null,
      [],
    ]);
    expect((await b.rows()).slice(2).map((row) => said(row))).toEqual([
      "stand-in → pi: Its pin changed, so this conversation moved to pi on its own sign-in. Handed: Moved from stand-in to pi. pi gets this conversation's history with the next message.",
      {
        kind: "person",
        words: "and the tests",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "on pi", ended: { kind: "whole" } },
    ]);
    expect(b.choices.land(TENDY, PICKED).reason).toBe("asAsked");
    await b.stop();
  });

  test("a pin on a ladder moves a resting Tendy at once too, and unpinning moves it back to the garden's ladder at once", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER]), ladder("second", [TWO], [])],
      setups(ONE, TWO),
    );
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("second") },
      PERSON,
    );
    await b.repinned();
    const pinned = routes(b.program);
    await b.choices.unpin(TENDY, BUILDER, PERSON);
    await b.repinned();
    expect([
      pinned,
      routes(b.program),
      b.program.launches().map((plan) => plan.resume?.kind ?? null),
    ]).toEqual([
      [ONE, TWO],
      [ONE, TWO, ONE],
      [null, "continue", "continue"],
    ]);
    await b.stop();
  });

  test("a pin onto a route whose account is spent leaves the Tendy where it is and moves it once that account frees", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER]), ladder("second", [TWO], [])],
      setups(ONE, TWO),
    );
    await b.choices.mark(
      { program: TWO.program, credential: TWO.credential },
      spent,
    );
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "ladder", ladder: LadderName.spelled("second") },
      PERSON,
    );
    await b.repinned();
    const held = routes(b.program);
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([held, routes(b.program)]).toEqual([[ONE], [ONE, TWO]]);
    await b.stop();
  });
});

const warning: Step = {
  kind: "tell",
  event: {
    kind: "limit-warning",
    window: WindowName.spelled("five_hour"),
    utilization: 0.9,
    resets: null,
  },
};

describe("a warning near a limit", () => {
  const handingOff = (rungs: readonly Route[]): Ladder => ({
    ...ladder("main", rungs, [BUILDER]),
    onWarning: "handOff",
  });

  test("a late warning after recovery cannot hand off the conversation or restore older usage", async () => {
    const b = await bench([handingOff([ONE, TWO])], setups(ONE, TWO));
    try {
      const window = WindowName.spelled("seven_day");
      const resets = stampOf(b.fake.clock.now() + 4 * HOUR_MS);
      const older = stampOf(b.fake.clock.now() + HOUR_MS);
      const warned = (at: string): Step => ({
        kind: "tell",
        event: { kind: "limit-warning", window, resets: at, utilization: 0.9 },
      });
      b.program.play([
        warned(resets),
        { kind: "tell", event: { kind: "limit-allowed", window, resets } },
        { kind: "say", text: "ready" },
      ]);
      await b.say("first");
      b.program.play([warned(older), { kind: "say", text: "done" }]);
      b.program.play([{ kind: "say", text: "handoff" }]);
      await b.say("next");
      expect([
        b.talks.usage(ONE),
        b.talks.warning(TENDY),
        routes(b.program),
      ]).toEqual([[], null, [ONE]]);
    } finally {
      await b.stop();
    }
  });

  test("on a ladder that writes a handoff, the same program is asked for one once the warned turn ends, and the next free rung starts fresh from that handoff alone", async () => {
    const b = await bench([handingOff([ONE, TWO])], setups(ONE, TWO));
    b.program.play([warning, { kind: "say", text: "on it" }]);
    b.program.play([
      {
        kind: "say",
        text: "Goal: build it. Done: the parser. Next: the tests.",
      },
    ]);
    await b.say("build it");
    const asked = b.program.deliveries().map((one) => one.text);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("and the tests");
    expect([
      routes(b.program),
      b.program.launches()[1]?.resume,
      asked,
      b.reported,
    ]).toEqual([[ONE, TWO], null, ["build it", HANDOFF_ASKED], []]);
    expect(b.program.deliveries().at(-1)!.text).toBe(
      "This conversation moved to you from the program stand-in, because stand-in nearly reached its usage limit. You are continuing a conversation another agent started. Its handoff:\n\nGoal: build it. Done: the parser. Next: the tests.\n\nand the tests",
    );
    expect((await b.rows()).map((row) => said(row))).toEqual([
      {
        kind: "person",
        words: "build it",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "on it", ended: { kind: "whole" } },
      {
        kind: "mail",
        from: { kind: "tend" },
        words: HANDOFF_ASKED,
        about: { kind: "nothing" },
      },
      {
        kind: "agent",
        words: "Goal: build it. Done: the parser. Next: the tests.",
        ended: { kind: "whole" },
      },
      "stand-in → stand-in: stand-in on the account one is nearly out of usage, so this conversation moved to stand-in on the account two. Handed: Moved from stand-in to stand-in. stand-in gets the handoff stand-in wrote, not the whole history, with the next message.",
      {
        kind: "person",
        words: "and the tests",
        id: null,
        files: [],
        pointed: [],
        how: { kind: "typed", from: "here" },
      },
      { kind: "agent", words: "carried on", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("the rung a warning moved it off is not climbed back to while that account is still not seen spent and freed", async () => {
    const b = await bench([handingOff([ONE, TWO])], setups(ONE, TWO));
    b.program.play([warning, { kind: "say", text: "on it" }]);
    b.program.play([{ kind: "say", text: "the handoff" }]);
    await b.say("build it");
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("and the tests");
    const stayed = routes(b.program);
    await b.choices.mark(
      { program: ONE.program, credential: ONE.credential },
      spent,
    );
    b.fake.clock.advance(HOUR_MS);
    b.program.play([{ kind: "say", text: "and the docs" }]);
    await b.say("and the docs");
    expect([stayed, routes(b.program)]).toEqual([
      [ONE, TWO],
      [ONE, TWO, ONE],
    ]);
    await b.stop();
  });

  test("an empty handoff hands over the whole conversation, as a move does, with a note", async () => {
    const b = await bench([handingOff([ONE, TWO])], setups(ONE, TWO));
    b.program.play([warning, { kind: "say", text: "on it" }]);
    b.program.play([]);
    await b.say("build it");
    expect([
      routes(b.program),
      b.program.launches()[1]?.resume?.kind,
      (await b.rows())
        .filter((row) => row.kind === "note")
        .map((row) => said(row)),
    ]).toEqual([[ONE, TWO], "continue", [NO_HANDOFF_WRITTEN]]);
    await b.stop();
  });

  test("a ladder that stays until the limit is spent asks for no handoff and keeps the Tendy where it is", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    b.program.play([warning, { kind: "say", text: "on it" }]);
    await b.say("build it");
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([[ONE], ["build it"]]);
    await b.stop();
  });
});

describe("a Tendy held with every rung spent", () => {
  test("a pin on a conversation that is not held and owes nothing sends nothing", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([{ kind: "say", text: "done" }]);
    await b.say("build it");
    await b.repinned();
    expect([b.program.deliveries().map((one) => one.text), b.held()]).toEqual([
      ["build it"],
      null,
    ]);
    await b.stop();
  });

  const refusingAll = (b: Bench, refusal: ModelRefusal): void => {
    for (let turn = 0; turn < 40; turn += 1)
      b.program.play([refusedBy(refusal)]);
  };

  const tally = async (b: Bench) => {
    const rows = await b.rows();
    return {
      sends: b.program.deliveries().length,
      launches: b.program.launches().length,
      notes: rows.filter(
        (row) => row.kind === "note" || row.kind === "switched",
      ).length,
      fromTend: rows.filter(
        (row) => row.kind === "mail" && row.from.kind === "tend",
      ).length,
    };
  };

  const quietDay = async (b: Bench): Promise<void> => {
    for (let hour = 0; hour < 24; hour += 1) {
      b.fake.clock.advance(HOUR_MS);
      await settle();
    }
  };

  test("all spent with only guessed ends, a quiet day asks the owed turn at each doubled guess on one account, at one, three, seven and fifteen hours, and on two or three walks back until the turn's retries run out", async () => {
    const days = [];
    for (const rungs of [[ONE], [ONE, TWO], [ONE, TWO, THREE]]) {
      const b = await bench(
        [ladder("main", rungs, [BUILDER])],
        setups(...rungs),
      );
      refusingAll(b, unnamed);
      await b.say("build it");
      await quietDay(b);
      const { sends, launches } = await tally(b);
      days.push([sends, launches, b.held()]);
      await b.stop();
    }
    expect(days).toEqual([
      [5, 1, { kind: "checking" }],
      [5, 5, null],
      [5, 6, null],
    ]);
  });

  test.each(["seven_day", "usage"])(
    "a saved %s weekly hold can be retried once without waiting for another turn",
    async (name) => {
      const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
      try {
        const window = WindowName.spelled(name);
        const reason = "You've hit your weekly limit";
        const resets =
          name === "usage" ? null : stampOf(b.fake.clock.now() + HOUR_MS);
        b.program.play([refusedBy({ kind: "spent", window, reason, resets })]);
        await b.say("build it");
        expect(b.held()).not.toBeNull();
        b.program.play([{ kind: "say", text: "finished" }]);
        const held = b.choices.spent(accountOf(ONE))!;
        expect(await b.choices.retryQuota(accountOf(ONE), held)).toBe(true);
        b.released();
        await settle();
        expect(b.held()).toBeNull();
        expect(await b.choices.retryQuota(accountOf(ONE), held)).toBe(false);
        b.fake.clock.advance(HOUR_MS + 1_000);
        await settle();
        expect(b.program.deliveries().map((one) => one.text)).toEqual([
          "build it",
          "build it",
        ]);
      } finally {
        await b.stop();
      }
    },
  );

  test("is held until the first rung frees, and the hold is dropped when its turn is asked again", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([refusedBy(spent)]);
    await b.say("build it");
    const held = b.held();
    b.program.play([{ kind: "say", text: "after the reset" }]);
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([held, b.held()]).toEqual([
      { kind: "at", at: stampOf(FAKE_START + HOUR_MS) },
      null,
    ]);
    await b.stop();
  });

  test("the end of a compaction leaves it held and its turn owed", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    const turns = fakeTurnEvents();
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: b.ran,
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    const ended = (of: "work" | "compaction"): TurnEvent => ({
      kind: "ended",
      of,
      how: "itself",
      on: ONE,
      begun: { kind: "tend" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: spent,
      said: null,
      on: ONE,
    });
    turns.send(TENDY, ended("work"));
    await settle();
    const standing = () => [routed.held(TENDY), routed.owes(TENDY)];
    const refused = standing();
    turns.send(TENDY, ended("compaction"));
    await settle();
    expect([refused, standing()]).toEqual([
      [{ kind: "at", at: stampOf(FAKE_START + HOUR_MS) }, true],
      [{ kind: "at", at: stampOf(FAKE_START + HOUR_MS) }, true],
    ]);
    life.abort();
    await following;
    await b.stop();
  });

  test("signed out, it is held until the person signs in; a spent limit with no reset is held while Tend checks", async () => {
    const out = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    out.program.play([refusedBy({ kind: "signed-out" })]);
    await out.say("build it");
    const signedOut = out.held();
    await out.stop();
    const unknown = await bench(
      [ladder("main", [ONE], [BUILDER])],
      setups(ONE),
    );
    unknown.program.play([refusedBy({ kind: "spend-limit" })]);
    await unknown.say("build it");
    expect([signedOut, unknown.held()]).toEqual([
      { kind: "signIn", account: "one" },
      { kind: "checking" },
    ]);
    await unknown.stop();
  });
});

describe("after a refused request", () => {
  const CAREFUL = ModelId.spelled("careful");
  const refusing = (back: "nextMessage" | "stay"): Ladder => ({
    ...ladder("main", [ONE, TWO], [BUILDER]),
    onRefusal: {
      program: STAND_IN,
      credential: null,
      model: CAREFUL,
      effort: null,
      back,
    },
  });
  const contentRefused: ModelRefusal = { kind: "content-refused" };

  test("a ladder that went back on the next message keeps the Tendy on the refusal model: a security blocker locks it for the session (the owner's ruling)", async () => {
    const b = await bench([refusing("nextMessage")], setups(ONE, TWO));
    b.program.play([refusedBy(contentRefused)]);
    b.program.play([{ kind: "say", text: "carefully done" }]);
    await b.say("build it");
    b.program.play([{ kind: "say", text: "still careful" }]);
    await b.say("and the tests");
    expect(routes(b.program)).toEqual([ONE, { ...ONE, model: CAREFUL }]);
    await b.stop();
  });

  test("a ladder that stays on the refusal fallback keeps the Tendy there", async () => {
    const b = await bench([refusing("stay")], setups(ONE, TWO));
    b.program.play([refusedBy(contentRefused)]);
    b.program.play([{ kind: "say", text: "carefully done" }]);
    await b.say("build it");
    b.program.play([{ kind: "say", text: "still careful" }]);
    await b.say("and the tests");
    expect(routes(b.program)).toEqual([ONE, { ...ONE, model: CAREFUL }]);
    await b.stop();
  });
});

describe("a turn that ends well on an account", () => {
  const OTHER = TendyId.spelled("t-other");
  const accountOn = (route: Route) => ({
    program: route.program,
    credential: route.credential,
  });
  const windowed = (window: string, resets: string | null): ModelRefusal => ({
    kind: "spent",
    window: WindowName.spelled(window),
    resets,
    reason: null,
  });

  const FIVE_MINUTES_MS = 5 * 60_000;
  const STILL_WORKING: readonly Step[] = [
    { kind: "say", text: "on it" },
    { kind: "pause" },
    { kind: "say", text: "done" },
  ];

  const twoToThreeFirst = (
    items: readonly FallbackItem[],
  ): readonly FallbackItem[] =>
    items.map((item) => {
      if (item.kind !== "accounts") return item;
      const [, two, three] = item.cards;
      if (two === undefined || three === undefined) return item;
      const first = (line: (typeof item.lines)[number]): boolean =>
        line.from === two.id && line.to === three.id;
      return {
        ...item,
        lines: [
          ...item.lines.filter(first),
          ...item.lines.filter((line) => !first(line)),
        ],
      };
    });

  const onTwoAfterItsGuess = async (
    turnOnTwo: readonly Step[],
  ): Promise<Bench> => {
    const b = await mapped(
      twoToThreeFirst(itemsOf(ladder("main", [ONE, TWO, THREE], [BUILDER]))),
      setups(ONE, TWO, THREE),
    );
    await b.choices.mark(accountOn(TWO), unnamed);
    b.fake.clock.advance(HOUR_MS + 1_000);
    b.program.play([
      refusedBy(
        windowed(
          "five_hour",
          stampOf(FAKE_START + HOUR_MS + 1_000 + FIVE_MINUTES_MS),
        ),
      ),
    ]);
    b.program.play(turnOnTwo);
    await b.say("build it");
    return b;
  };

  test("the timer of a Tendy not held returns it to the first account once that frees, never on to the third, though the account it stands on was spent meanwhile", async () => {
    const b = await mapped(
      twoToThreeFirst(itemsOf(ladder("main", [ONE, TWO, THREE], [BUILDER]))),
      setups(ONE, TWO, THREE),
    );
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    await b.choices.mark(accountOn(TWO), {
      ...spent,
      resets: stampOf(FAKE_START + 5 * HOUR_MS),
    });
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect([routes(b.program), b.held()]).toEqual([[ONE, TWO, ONE], null]);
    await b.stop();
  });

  const backToOne = async (b: Bench) => {
    const notes = (await b.rows()).filter((row) => row.kind === "switched");
    return [
      routes(b.program),
      b.ran.live(TENDY)?.plan.route,
      notes.length,
      b.held(),
    ];
  };

  test("on an account tried on a passed guess, a wake with the first account still spent is a plain stay, not a hold", async () => {
    const b = await onTwoAfterItsGuess([{ kind: "say", text: "carried on" }]);
    expect([
      routes(b.program),
      b.choices.decide(
        TENDY,
        BUILDER,
        { route: TWO, startedHere: false },
        { kind: "wake" },
      ),
    ]).toEqual([[ONE, TWO], { kind: "stay" }]);
    await b.stop();
  });

  test("on an account tried on a passed guess and answering, the wake at the first account's named reset brings the conversation back there, never to the third, with one note for the return", async () => {
    const b = await onTwoAfterItsGuess([{ kind: "say", text: "carried on" }]);
    b.fake.clock.advance(FIVE_MINUTES_MS + 1_000);
    await settle();
    expect(await backToOne(b)).toEqual([[ONE, TWO, ONE], ONE, 2, null]);
    await b.stop();
  });

  test("on an account tried on a passed guess and still in its turn when the wake at the first account's named reset rings, the conversation goes back there, never to the third, with one note for the return", async () => {
    const b = await onTwoAfterItsGuess(STILL_WORKING);
    b.fake.clock.advance(FIVE_MINUTES_MS + 1_000);
    await settle();
    b.program.carryOn();
    await settle();
    expect(await backToOne(b)).toEqual([[ONE, TWO, ONE], ONE, 2, null]);
    await b.stop();
  });

  test("on an account tried on a passed guess whose turn the person stopped before the wake at the first account's named reset, the conversation goes back there, never to the third", async () => {
    const b = await onTwoAfterItsGuess(STILL_WORKING);
    const talk = b.talks.of(TENDY);
    if (talk === null) throw new Error("the Tendy has a conversation");
    await talk.stop(PERSON);
    await settle();
    b.fake.clock.advance(FIVE_MINUTES_MS + 1_000);
    await settle();
    expect(await backToOne(b)).toEqual([[ONE, TWO, ONE], ONE, 2, null]);
    await b.stop();
  });

  test("of another conversation, on an account a Tendy left under a guess now passed, brings that Tendy back to it at its next idle", async () => {
    const b = await bench(
      [ladder("main", [TWO, THREE], [BUILDER])],
      setups(TWO, THREE),
    );
    b.program.play([refusedBy(unnamed)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    await b.say("build it");
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    const launched = await b.ran.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route: TWO,
      home: TWO,
      resume: null,
      history: "new",
    });
    if (launched.kind === "refused") throw new Error(launched.why);
    await settle();
    const other = b.talks.of(OTHER);
    if (other === null) throw new Error("the other Tendy has a conversation");
    b.program.play([{ kind: "say", text: "answered on two" }]);
    await other.deliver({
      by: PERSON,
      words: "check two",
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
    await settle();
    b.program.play([{ kind: "say", text: "tests done" }]);
    await b.say("and the tests");
    const notes = (await b.rows())
      .filter((row) => row.kind === "switched")
      .map((row) => said(row));
    expect([b.ran.live(TENDY)?.plan.route, notes]).toEqual([
      TWO,
      [
        "stand-in → stand-in: stand-in on the account two's usage is used up, so this conversation moved to stand-in on the account three.",
        "stand-in → stand-in: stand-in on the account two is free again, so this conversation is back on stand-in on the account two.",
      ],
    ]);
    await b.stop();
  });

  test("ends a guess still ahead, and keeps a known end still ahead and a spend limit on that account", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    const one = accountOn(ONE);
    await b.choices.mark(one, unnamed);
    await b.choices.mark(
      one,
      windowed("budget", stampOf(FAKE_START + 4 * HOUR_MS)),
    );
    await b.choices.mark(one, { kind: "spend-limit" });
    b.program.play([{ kind: "say", text: "done" }]);
    await b.say("build it");
    expect(b.choices.marksOf(one).map((mark) => mark.window)).toEqual(
      ["budget", "spend_limit"].map((window) => WindowName.spelled(window)),
    );
    await b.stop();
  });
});

describe("a refusal routing cannot act on", () => {
  const spent: ModelRefusal = {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: stampOf(FAKE_START + HOUR_MS),
    reason: null,
  };

  test("is reported with why it was dropped: no live run, no role, or a move already underway", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO, THREE], [BUILDER])],
      setups(ONE, TWO, THREE),
    );
    const turns = fakeTurnEvents();
    const first = b.ran.live(TENDY)!;
    const reported: string[] = [];
    let live: RunRecord | null = null;
    let role: RoleId | null = BUILDER;
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: { live: () => live },
      conversations: b.talks,
      roleOf: () => role,
      nothingFollows: () => {},
      touched: () => {},
      report: (what, error) => reported.push(`${what}: ${String(error)}`),
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    const release = b.holdStore();
    b.program.play([refusedBy({ kind: "overloaded" })]);
    await b.say("not for the next run");
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: spent,
      said: null,
      on: ONE,
    });
    await settle();
    expect(await b.talks.of(TENDY)!.again()).toBeNull();
    release();
    await settle();
    live = first;
    role = null;
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: spent,
      said: null,
      on: ONE,
    });
    await settle();
    role = BUILDER;
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: spent,
      said: null,
      on: ONE,
    });
    await settle();
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: spent,
      said: null,
      on: ONE,
    });
    await settle();
    expect([reported, turns.switches().map((one) => one.route)]).toEqual([
      [
        `dropping a refusal for ${TENDY}: Error: it has no live run`,
        `dropping a refusal for ${TENDY}: Error: it has no role`,
        `dropping a refusal for ${TENDY}: Error: a move to another account is underway`,
      ],
      [TWO],
    ]);
    life.abort();
    await following;
    await b.stop();
  });
});

describe("a refusal is charged to the account that gave it", () => {
  const FOUR = on(STAND_IN, "four");
  const individual: ModelRefusal = {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: stampOf(FAKE_START + HOUR_MS),
    reason: "You've hit your individual spend limit",
  };
  const marked = (b: Bench): readonly number[] =>
    [ONE, TWO, THREE, FOUR].map(
      (route) =>
        b.choices.marksOf({
          program: route.program,
          credential: route.credential,
        }).length,
    );

  test("words sent while the move is decided reach the spent account and are refused there again: that second refusal marks the spent account only, and the Tendy lands on the next one", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO, THREE, FOUR], [BUILDER])],
      setups(ONE, TWO, THREE, FOUR),
    );
    b.program.play([refusedBy(individual)]);
    b.program.play([refusedBy(individual)]);
    b.program.play([{ kind: "say", text: "carried on" }]);
    b.program.play([{ kind: "say", text: "and on" }]);
    const conversation = b.talks.of(TENDY)!;
    const release = b.holdStore();
    void conversation.deliver({
      by: PERSON,
      words: "build it",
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
    void conversation.deliver({
      by: PERSON,
      words: "continue",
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
    await settle();
    release();
    await settle();
    await b.say("continue");
    const moves = (await b.rows())
      .filter((row) => row.kind === "switched")
      .map(said);
    expect([
      marked(b),
      routes(b.program),
      b.ran.live(TENDY)?.plan.route,
    ]).toEqual([[1, 0, 0, 0], [ONE, TWO], TWO]);
    expect(moves).toEqual([
      "stand-in → stand-in: stand-in on the account one's usage is used up, so this conversation moved to stand-in on the account two.",
    ]);
    expect((await b.rows()).at(-1)).toEqual({
      kind: "agent",
      words: "and on",
      ended: { kind: "whole" },
    });
    await b.stop();
  });

  test("a refusal from the account it left, read once the next account's run is live, marks the account it left and not the live one", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const turns = fakeTurnEvents();
    const first = b.ran.live(TENDY)!;
    let live: RunRecord = first;
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: { live: () => live },
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: individual,
      said: null,
      on: ONE,
    });
    await settle();
    live = { ...first, plan: { ...first.plan, route: TWO } };
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: individual,
      said: null,
      on: ONE,
    });
    await settle();
    expect([marked(b), turns.switches().map((one) => one.route)]).toEqual([
      [1, 0, 0, 0],
      [TWO],
    ]);
    life.abort();
    await following;
    await b.stop();
  });

  test("a turn that answered on the account it left, read once the next account's run is live, clears the limits of the account it left and not the live one", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const turns = fakeTurnEvents();
    const first = b.ran.live(TENDY)!;
    const live: RunRecord = { ...first, plan: { ...first.plan, route: TWO } };
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: { live: () => live },
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    await b.choices.mark(accountOf(ONE), spent);
    await b.choices.mark(accountOf(TWO), spent);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });
    turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ONE,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await settle();
    expect(marked(b)).toEqual([0, 1, 0, 0]);
    life.abort();
    await following;
    await b.stop();
  });

  const waitingForLaunch = async (when: "exit" | "spent") => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const turns = fakeTurnEvents();
    const first = b.ran.live(TENDY)!;
    const ahead = [TendyId.spelled("moss"), TendyId.spelled("sorrel")];
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: { live: () => first },
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    for (const tendy of ahead) {
      turns.send(tendy, {
        kind: "started",
        of: "work",
        begun: { kind: "tend" },
      });
      turns.send(tendy, {
        kind: "model-refused",
        refusal: individual,
        said: null,
        on: ONE,
      });
    }
    await settle();
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: individual,
      said: null,
      on: ONE,
    });
    await settle();
    const exits = when === "exit";
    if (exits) turns.send(TENDY, { kind: "program-exited" });
    else {
      await b.choices.mark(accountOf(TWO), individual);
      turns.send(TENDY, {
        kind: "model-refused",
        refusal: individual,
        said: null,
        on: ONE,
      });
    }
    await settle();
    const held = routed.held(TENDY);
    for (const tendy of ahead)
      turns.send(tendy, {
        kind: "ended",
        of: "work",
        how: "itself",
        on: ONE,
        begun: { kind: "person" },
        after: "nothing",
        mail: [],
        goesOn: false,
      });
    await settle();
    expect([held, turns.switches().map((one) => one.tendy)]).toEqual(
      exits
        ? [null, [...ahead, TENDY]]
        : [{ kind: "at", at: stampOf(FAKE_START + HOUR_MS) }, ahead],
    );
    if (exits) expect(routed.issue(TENDY)).toBeNull();
    life.abort();
    await following;
    await b.stop();
  };

  test("a fallback waiting behind other launches survives the old program's exit", () =>
    waitingForLaunch("exit"));

  test("a fallback waiting behind other launches is dropped when its target account is spent", () =>
    waitingForLaunch("spent"));
});

describe("a person's pick of a marked account is tried", () => {
  const limited: ModelRefusal = {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: stampOf(FAKE_START + HOUR_MS),
    reason: null,
  };
  const pickTwo = {
    program: STAND_IN,
    credential: { kind: "home" as const, name: CredentialName.spelled("two") },
    model: null,
    effort: null,
  };

  const pickedOnMarked = async (): Promise<Bench> => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(
      { program: TWO.program, credential: TWO.credential },
      limited,
    );
    b.program.play([{ kind: "say", text: "on one" }]);
    await b.say("build it");
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "route", route: pickTwo },
      PERSON,
    );
    await b.repinned();
    return b;
  };

  test("the Tendy moves to the picked account for its next turn, though that account is marked, and says its pin moved it", async () => {
    const b = await pickedOnMarked();
    b.program.play([{ kind: "say", text: "on two" }]);
    await b.say("and the tests");
    expect([routes(b.program), b.ran.live(TENDY)?.plan.route]).toEqual([
      [ONE, TWO],
      TWO,
    ]);
    expect(
      (await b.rows()).filter((row) => row.kind === "switched").map(said),
    ).toEqual([
      "stand-in → stand-in: Its pin changed, so this conversation moved to stand-in on the account two.",
    ]);
    expect((await b.rows()).at(-1)).toEqual({
      kind: "agent",
      words: "on two",
      ended: { kind: "whole" },
    });
    await b.stop();
  });

  test("refused there, it stops at the picked account's limit and holds until it frees, and never falls back", async () => {
    const b = await pickedOnMarked();
    b.program.play([refusedBy(limited)]);
    await b.say("and the tests");
    expect([routes(b.program), b.held()]).toEqual([
      [ONE, TWO],
      { kind: "at", at: stampOf(FAKE_START + HOUR_MS) },
    ]);
    await b.stop();
  });
});

describe("a person's pick of another model on the account a Tendy runs on", () => {
  test("moves it there for its next turn: the program starts again on that model and level, and the note names both", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([{ kind: "say", text: "on one" }]);
    await b.say("build it");
    const tuned: Route = {
      ...ONE,
      model: ModelId.spelled("careful"),
      effort: Effort.spelled("high"),
    };
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "route", route: tuned },
      PERSON,
    );
    await b.repinned();
    b.program.play([{ kind: "say", text: "carefully" }]);
    await b.say("and the tests");
    expect([routes(b.program), b.ran.live(TENDY)?.plan.route]).toEqual([
      [ONE, tuned],
      tuned,
    ]);
    expect(
      (await b.rows()).filter((row) => row.kind === "switched").map(said),
    ).toEqual([
      "stand-in → stand-in: Its pin changed, so this conversation moved to stand-in on the account one (careful · high).",
    ]);
    await b.stop();
  });

  test("a pick of the route it runs on already starts nothing again", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    b.program.play([{ kind: "say", text: "on one" }]);
    await b.say("build it");
    await b.choices.pin(TENDY, BUILDER, { kind: "route", route: ONE }, PERSON);
    await b.repinned();
    expect(routes(b.program)).toEqual([ONE]);
    await b.stop();
  });

  test("of three picks made while the first move waits on a live turn, the newest is where the Tendy ends, and no account is marked", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    const high: Route = { ...ONE, effort: Effort.spelled("high") };
    const max: Route = { ...ONE, effort: Effort.spelled("max") };
    const low: Route = { ...ONE, effort: Effort.spelled("low") };
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "say", text: "done" },
    ]);
    await b.say("build it");
    for (const route of [high, max, low]) {
      await b.choices.pin(TENDY, BUILDER, { kind: "route", route }, PERSON);
      await b.repinned();
    }
    b.program.carryOn();
    await settle();
    expect([
      routes(b.program),
      b.ran.live(TENDY)?.plan.route,
      b.choices.marksOf(accountOf(ONE)),
      b.reported,
    ]).toEqual([[ONE, high, low], low, [], []]);
    await b.stop();
  });

  test("a second pick while the first move waits on a live turn starts once the first lands, from there, marks no account, and the newest pick wins", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    const high: Route = { ...ONE, effort: Effort.spelled("high") };
    const max: Route = { ...ONE, effort: Effort.spelled("max") };
    b.program.play([
      { kind: "say", text: "on it" },
      { kind: "pause" },
      { kind: "say", text: "done" },
    ]);
    await b.say("build it");
    await b.choices.pin(TENDY, BUILDER, { kind: "route", route: high }, PERSON);
    await b.repinned();
    await b.choices.pin(TENDY, BUILDER, { kind: "route", route: max }, PERSON);
    await b.repinned();
    const whileLive = [routes(b.program), b.choices.marksOf(accountOf(ONE))];
    b.program.carryOn();
    await settle();
    expect([
      whileLive,
      routes(b.program),
      b.ran.live(TENDY)?.plan.route,
      b.choices.marksOf(accountOf(ONE)),
      b.reported,
    ]).toEqual([[[ONE], []], [ONE, high, max], max, [], []]);
    expect(
      (await b.rows()).filter((row) => row.kind === "switched").map(said),
    ).toEqual([
      "stand-in → stand-in: Its pin changed, so this conversation moved to stand-in on the account one (high).",
      "stand-in → stand-in: Its pin changed, so this conversation moved to stand-in on the account one (max).",
    ]);
    await b.stop();
  });
});

describe("a message to an account under a limit mark is tried", () => {
  const tried = async (
    mark: ModelRefusal,
    before: number,
  ): Promise<readonly string[]> => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    await b.choices.mark(accountOf(ONE), mark);
    b.fake.clock.advance(before);
    b.program.play([{ kind: "say", text: "on it" }]);
    await b.say("build it");
    const sent = b.program.deliveries().map((one) => one.text);
    await b.stop();
    return sent;
  };

  test("a known end ahead, a guess ahead, a guess passed and a spend limit with no end each hand the person's words to the program on that account", async () => {
    const sent = [
      await tried(spent, 0),
      await tried(unnamed, 0),
      await tried(unnamed, 2 * HOUR_MS),
      await tried({ kind: "spend-limit" }, 0),
    ];
    expect(sent).toEqual([
      ["build it"],
      ["build it"],
      ["build it"],
      ["build it"],
    ]);
  });

  test("under a spend limit with no end, a message a day later is handed to the program too", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    await b.choices.mark(accountOf(ONE), { kind: "spend-limit" });
    b.program.play([{ kind: "say", text: "on it" }]);
    b.program.play([{ kind: "say", text: "again on it" }]);
    await b.say("build it");
    b.fake.clock.advance(24 * HOUR_MS);
    await settle();
    await b.say("again please");
    expect(b.program.deliveries().map((one) => one.text)).toEqual([
      "build it",
      "again please",
    ]);
    await b.stop();
  });
});

describe("a Tendy standing on an account marked signed out", () => {
  const SIGNED_OUT: ModelRefusal = { kind: "signed-out" };
  const MOSS = TendyId.spelled("t-moss");
  const pickTwo = {
    program: STAND_IN,
    credential: { kind: "home" as const, name: CredentialName.spelled("two") },
    model: null,
    effort: null,
  };
  const mailFromMoss = (words: string) => ({
    by: { kind: "tendy" as const, tendy: MOSS },
    words,
    kind: "mail" as const,
    id: null,
    goes: "now" as const,
    files: [],
    pointed: [],
    letter: null,
    pressed: null,
    from: "here" as const,
    seen: null,
  });

  test("mail from a peer is never sent there: routing hears of it as of the person's words, moves the Tendy along its map, and the mail goes once where it lands", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(accountOf(ONE), SIGNED_OUT);
    b.program.play([{ kind: "say", text: "reviewed" }]);
    await b.talks.of(TENDY)!.deliver(mailFromMoss("review my PR"));
    await settle();
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      b.ran.live(TENDY)?.plan.route,
    ]).toEqual([[ONE, TWO], ["review my PR"], TWO]);
    await b.stop();
  });

  test("mail from a peer with no account free sets the hold until a sign-in, and a sign-in sends it there once", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    await b.choices.mark(accountOf(ONE), SIGNED_OUT);
    b.program.play([{ kind: "say", text: "reviewed" }]);
    await b.talks.of(TENDY)!.deliver(mailFromMoss("review my PR"));
    await settle();
    const waiting = [b.program.deliveries().length, b.held()];
    await b.signedIn(ONE);
    expect([
      waiting,
      b.program.deliveries().map((one) => one.text),
      b.held(),
    ]).toEqual([
      [0, { kind: "signIn", account: "one" }],
      ["review my PR"],
      null,
    ]);
    await b.stop();
  });

  test("held with nothing free, a pick of another account moves it there and the waiting words go once on the picked account", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(accountOf(ONE), SIGNED_OUT);
    await b.choices.mark(accountOf(TWO), spent);
    b.program.play([{ kind: "say", text: "on two" }]);
    await b.say("build it");
    const waiting = [b.program.deliveries().length, b.held() !== null];
    await b.choices.pin(
      TENDY,
      BUILDER,
      { kind: "route", route: pickTwo },
      PERSON,
    );
    await b.repinned();
    expect([
      waiting,
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      (await b.rows()).at(-1),
    ]).toEqual([
      [0, true],
      [ONE, TWO],
      ["build it"],
      { kind: "agent", words: "on two", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("never sends the person's words to that account's program: it moves along its map and they are answered on the next account", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(accountOf(ONE), SIGNED_OUT);
    b.program.play([{ kind: "say", text: "built on two" }]);
    await b.say("build it");
    const rows = await b.rows();
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      b.ran.live(TENDY)?.plan.route,
    ]).toEqual([[ONE, TWO], ["build it"], TWO]);
    expect([
      rows.filter((row) => row.kind === "switched").length,
      rows.at(-1),
    ]).toEqual([
      1,
      { kind: "agent", words: "built on two", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("with no account free it waits as for a limit, sends nothing, and a sign-in on that account sends the words there", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(accountOf(ONE), SIGNED_OUT);
    await b.choices.mark(accountOf(TWO), spent);
    b.program.play([{ kind: "say", text: "after the sign-in" }]);
    await b.say("build it");
    const waiting = [b.program.deliveries().length, b.held()];
    await b.signedIn(ONE);
    const rows = await b.rows();
    expect(waiting).toEqual([
      0,
      { kind: "at", at: stampOf(FAKE_START + HOUR_MS) },
    ]);
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      b.held(),
      rows.at(-1),
    ]).toEqual([
      [ONE],
      ["build it"],
      null,
      { kind: "agent", words: "after the sign-in", ended: { kind: "whole" } },
    ]);
    await b.stop();
  });

  test("a program's own signed-out refusal, read once the next account's run is live, marks the account that ran it", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const turns = fakeTurnEvents();
    const first = b.ran.live(TENDY)!;
    const live: RunRecord = { ...first, plan: { ...first.plan, route: TWO } };
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: { live: () => live },
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });
    turns.send(TENDY, {
      kind: "model-refused",
      refusal: SIGNED_OUT,
      said: null,
      on: ONE,
    });
    await settle();
    expect(
      [ONE, TWO].map((route) =>
        b.choices.marksOf(accountOf(route)).map((mark) => String(mark.window)),
      ),
    ).toEqual([["signed_out"], []]);
    life.abort();
    await following;
    await b.stop();
  });
});

describe("a Tendy held with no account of its map free", () => {
  const SIGNED_OUT: ModelRefusal = { kind: "signed-out" };
  const OTHER = TendyId.spelled("t-other");
  const ONE_FREES = stampOf(FAKE_START + HOUR_MS);

  const heldOnOne = async (two: ModelRefusal): Promise<Bench> => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    await b.choices.mark(accountOf(TWO), two);
    b.program.play([refusedBy(spent)]);
    await b.say("build it");
    return b;
  };

  const answeredOn = async (b: Bench, route: Route): Promise<void> => {
    const launched = await b.ran.launch({
      tendy: OTHER,
      tools: ["files.give"],
      worktree: null,
      skills: [],
      brief: "",
      route,
      home: route,
      resume: null,
      history: "new",
    });
    if (launched.kind === "refused") throw new Error(launched.why);
    await settle();
    b.program.play([{ kind: "say", text: "answered" }]);
    await b.talks.of(OTHER)!.deliver({
      by: PERSON,
      words: "check it",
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
    await settle();
  };

  test("is told once why no fallback ran: each account of its map and when Tend asks again", async () => {
    const b = await heldOnOne(SIGNED_OUT);
    const notes = (await b.rows())
      .filter((row) => row.kind === "note")
      .map(said);
    expect([b.held(), notes]).toEqual([
      { kind: "at", at: ONE_FREES },
      [
        `No chosen account can continue this turn. stand-in on the account one is limited until ${ONE_FREES}; stand-in on the account two is signed out. Tend asks again at ${ONE_FREES}.`,
      ],
    ]);
    await b.stop();
  });

  test("a sign-in of another account of its map moves it there at once, and its words go there once", async () => {
    const b = await heldOnOne(SIGNED_OUT);
    b.program.play([{ kind: "say", text: "on two" }]);
    await b.signedIn(TWO);
    expect([
      routes(b.program),
      b.program.deliveries().map((one) => one.text),
      b.held(),
    ]).toEqual([[ONE, TWO], ["build it", "build it"], null]);
    await b.stop();
  });

  test("a failed move after sign-in leaves the spent account held without retrying it", async () => {
    const pi = on(ProgramName.spelled("pi"), "two");
    const b = await bench(
      [ladder("main", [ONE, pi], [BUILDER])],
      setups(ONE, pi),
    );
    await b.choices.mark(accountOf(pi), SIGNED_OUT);
    b.program.play([refusedBy(spent)]);
    await b.say("build it");
    await b.signedIn(pi);
    expect(b.program.deliveries().map((one) => one.text)).toEqual(["build it"]);
    expect(b.held()).not.toBeNull();
    await b.stop();
  });

  test("moving onto a newly signed-in account still returns to the first when its limit resets", async () => {
    const b = await heldOnOne(SIGNED_OUT);
    b.program.play([{ kind: "say", text: "on two" }]);
    await b.signedIn(TWO);
    b.fake.clock.advance(HOUR_MS + 1);
    await settle();
    expect(routes(b.program)).toEqual([ONE, TWO, ONE]);
    await b.stop();
  });

  test("a turn that answers on another account of its map moves it there at once", async () => {
    const b = await heldOnOne({
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: stampOf(FAKE_START + 4 * HOUR_MS),
      reason: null,
    });
    b.program.play([{ kind: "say", text: "on two" }]);
    await answeredOn(b, TWO);
    expect([b.ran.live(TENDY)?.plan.route, b.held()]).toEqual([TWO, null]);
    await b.stop();
  });

  test("a turn that answers on an account outside its map never moves it there: it stays held, and nothing is sent", async () => {
    const b = await heldOnOne(SIGNED_OUT);
    await answeredOn(b, THREE);
    expect([
      b.ran.live(TENDY)?.plan.route,
      b.held(),
      b.program.deliveries().map((one) => one.text),
    ]).toEqual([ONE, { kind: "at", at: ONE_FREES }, ["build it", "check it"]]);
    await b.stop();
  });
});

describe("a turn that answers disproves the account-wide limits on its account", () => {
  const known = (window: string): ModelRefusal => ({
    kind: "spent",
    window: WindowName.spelled(window),
    resets: stampOf(FAKE_START + 4 * HOUR_MS),
    reason: null,
  });

  test.each(["limit-warning", "limit-allowed"] as const)(
    "a current %s frees only the reported account and window before the turn ends",
    async (kind) => {
      const b = await bench(
        [ladder("main", [ONE, TWO], [BUILDER])],
        setups(ONE, TWO),
      );
      try {
        const window = WindowName.spelled("seven_day");
        for (const route of [ONE, TWO])
          await b.choices.mark(accountOf(route), known(window));
        await b.choices.mark(accountOf(ONE), known("seven_day_opus"));
        const resets = stampOf(b.fake.clock.now() + 4 * HOUR_MS);
        b.program.play([
          {
            kind: "tell",
            event:
              kind === "limit-warning"
                ? { kind, window, resets, utilization: 0.8 }
                : { kind, window, resets },
          },
          { kind: "pause" },
        ]);
        await b.say("keep working");
        const limits = (route: Route) =>
          b.choices
            .marksOf(accountOf(route))
            .map((mark) => String(mark.window));
        expect([limits(ONE), limits(TWO)]).toEqual([
          ["seven_day_opus"],
          ["seven_day"],
        ]);
      } finally {
        await b.stop();
      }
    },
  );

  test.each(["answer", "limit-allowed", "limit-warning"] as const)(
    "a late %s leaves a new rejection in place even at the same reset",
    async (kind) => {
      const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
      try {
        const window = WindowName.spelled("seven_day");
        const resets = stampOf(b.fake.clock.now() + 4 * HOUR_MS);
        const account = accountOf(ONE);
        await b.choices.mark(account, known(window));
        await b.choices.mark(account, known("five_hour"));
        const response: Step =
          kind === "answer"
            ? { kind: "say", text: "finished" }
            : {
                kind: "tell",
                event:
                  kind === "limit-allowed"
                    ? { kind, window, resets }
                    : { kind, window, resets, utilization: 0.8 },
              };
        b.program.play([{ kind: "pause" }, response]);
        await b.say("first request");
        await b.choices.mark(account, known(window));
        b.program.carryOn();
        await settle();
        expect(b.choices.marksOf(account).map((mark) => mark.window)).toEqual([
          window,
        ]);
        b.program.play([{ kind: "say", text: "verified" }]);
        await b.say("fresh request");
        expect(b.choices.marksOf(account)).toEqual([]);
      } finally {
        await b.stop();
      }
    },
  );

  test("an older allowance cannot free a later quota or hide its warning, and a fresh allowance retires both", async () => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    try {
      const window = WindowName.spelled("seven_day");
      const resets = stampOf(b.fake.clock.now() + 4 * HOUR_MS);
      const older = stampOf(b.fake.clock.now() + HOUR_MS);
      await b.choices.mark(accountOf(ONE), known(window));
      b.program.play([
        {
          kind: "tell",
          event: {
            kind: "limit-warning",
            window,
            resets: older,
            utilization: 0.85,
          },
        },
        {
          kind: "tell",
          event: {
            kind: "limit-allowed",
            window,
            resets: stampOf(b.fake.clock.now() + 1),
          },
        },
        { kind: "pause" },
        { kind: "tell", event: { kind: "limit-allowed", window, resets } },
        { kind: "pause" },
      ]);
      await b.say("keep working");
      const state = () => [
        b.choices.marksOf(accountOf(ONE)).length,
        b.talks.usage(ONE).length,
        b.talks.warning(TENDY)?.window ?? null,
      ];
      expect(state()).toEqual([1, 1, "seven_day"]);
      b.program.carryOn();
      await settle();
      expect(state()).toEqual([0, 0, null]);
    } finally {
      await b.stop();
    }
  });

  test("a known five-hour, weekly and rate limit go; a limit scoped to one model, a budget and a spend limit stay", async () => {
    const b = await bench(
      [ladder("main", [ONE, TWO], [BUILDER])],
      setups(ONE, TWO),
    );
    const one = { program: ONE.program, credential: ONE.credential };
    for (const refusal of [
      known("five_hour"),
      known("seven_day"),
      { kind: "rate-limited", resets: null } as const,
      known("seven_day_opus"),
      known("budget"),
      { kind: "spend-limit" } as const,
    ])
      await b.choices.mark(one, refusal);
    await b.choices.mark(
      { program: TWO.program, credential: TWO.credential },
      known("five_hour"),
    );
    const turns = fakeTurnEvents();
    const life = new AbortController();
    const routed = routing({
      world: b.fake.world,
      models: b.choices,
      turns,
      runs: b.ran,
      conversations: b.talks,
      roleOf: () => BUILDER,
      nothingFollows: () => {},
      touched: () => {},
      report: () => {},
      names: () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
    });
    const following = routed.follow(life.signal);
    turns.send(TENDY, { kind: "started", of: "work", begun: { kind: "tend" } });
    turns.send(TENDY, {
      kind: "ended",
      of: "work",
      how: "itself",
      on: ONE,
      begun: { kind: "person" },
      after: "nothing",
      mail: [],
      goesOn: false,
    });
    await settle();
    life.abort();
    await following;
    expect([
      routes(b.program),
      b.choices.marksOf(one).map((mark) => mark.window),
      b.choices.marksOf({ program: TWO.program, credential: TWO.credential })
        .length,
    ]).toEqual([
      [ONE],
      ["seven_day_opus", "budget", "spend_limit"].map((window) =>
        WindowName.spelled(window),
      ),
      1,
    ]);
    await b.stop();
  });
});

test("an automatic account switch is quiet. Exhaustion opens one issue until the Tendy succeeds", async () => {
  const b = await bench(
    [ladder("main", [ONE, TWO], [BUILDER])],
    setups(ONE, TWO),
  );
  try {
    b.program.play([refusedBy(spent)]);
    b.program.play([{ kind: "say", text: "working" }]);
    await b.say("first");
    expect(b.issues).toEqual([]);
    b.program.play([refusedBy(spent)]);
    await b.say("second");
    expect(b.issues).toHaveLength(1);
    expect(b.issues[0]).toContain("account");
    b.program.play([{ kind: "say", text: "done" }]);
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    expect(b.issues).toEqual([expect.any(String), null]);
  } finally {
    await b.stop();
  }
});

test("finishing work on the previous model does not use up the next turn's choice while switching", async () => {
  const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
  try {
    b.program.play([
      { kind: "say", text: "one moment" },
      { kind: "pause" },
      { kind: "say", text: "finished" },
    ]);
    await b.say("first");
    const backup = ModelId.spelled("backup");
    expect(
      (
        await b.choices.forTurn(
          TENDY,
          BUILDER,
          {
            kind: "order",
            models: [{ model: backup, effort: null }],
            accounts: null,
          },
          PERSON,
        )
      ).kind,
    ).toBe("done");
    await b.repinned();
    b.program.carryOn();
    await settle();
    expect(b.choices.temporary(TENDY)).toBe(true);
    expect(b.ran.live(TENDY)?.plan.route.model).toBe(backup);
    b.program.play([{ kind: "say", text: "done on the backup" }]);
    await b.say("next");
    expect(b.choices.temporary(TENDY)).toBe(false);
    expect(b.ran.live(TENDY)?.plan.route).toEqual(ONE);
  } finally {
    await b.stop();
  }
});

test("a declined last model waits for an explicit choice even when another account signs in", async () => {
  const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE, TWO));
  try {
    const choice = (name: string) => ({
      kind: "order" as const,
      accounts: null,
      models: [{ model: ModelId.spelled(name), effort: null }],
    });
    await b.choices.pin(TENDY, BUILDER, choice("first"), PERSON);
    await b.repinned();
    b.program.play([refusedBy({ kind: "content-refused" })]);
    await b.say("the original request");
    expect(b.issues).toHaveLength(1);
    const before = b.program.deliveries().map((d) => d.text);
    b.program.play([{ kind: "say", text: "answered after a new choice" }]);
    await b.signedIn(TWO);
    b.fake.clock.advance(HOUR_MS);
    await settle();
    expect(b.program.deliveries().map((d) => d.text)).toEqual(before);
    await b.choices.pin(TENDY, BUILDER, choice("replacement"), PERSON);
    await b.repinned();
    expect(b.program.deliveries()).toHaveLength(before.length + 1);
    expect(b.issues).toEqual([expect.any(String), null]);
  } finally {
    await b.stop();
  }
});

test("an exit after an account refusal is quiet when the next account succeeds", async () => {
  const b = await bench(
    [ladder("main", [ONE, TWO], [BUILDER])],
    setups(ONE, TWO),
  );
  try {
    b.program.play([refusedBy(spent), { kind: "exit", code: 1 }]);
    b.program.play([{ kind: "say", text: "recovered" }]);
    await b.say("automatic");
    await settle();
    expect(b.program.deliveries()).toHaveLength(2);
    expect(b.issues).toEqual([]);
  } finally {
    await b.stop();
  }
});

test("a new request or deliberate switch starts a new incident if recovery fails", async () => {
  const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
  try {
    const refuseTurn = async (words: string) => {
      b.program.play([refusedBy(spent)]);
      await b.say(words);
      await settle();
    };
    await refuseTurn("first");
    await b.repinned();
    expect(b.issues).toEqual([expect.any(String), null, expect.any(String)]);
    await refuseTurn("second");
    expect(b.issues).toEqual([
      expect.any(String),
      null,
      expect.any(String),
      null,
      expect.any(String),
    ]);
  } finally {
    await b.stop();
  }
});

test.each([ONE, TWO])(
  "after a decline, a limited pick runs the new model at reset on %j",
  async (next) => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE, TWO));
    try {
      const pin = async (account: Route, model: string) => {
        await b.choices.pin(
          TENDY,
          BUILDER,
          {
            kind: "order",
            accounts: [accountOf(account)],
            models: [{ model: ModelId.spelled(model), effort: null }],
          },
          PERSON,
        );
        await b.repinned();
      };
      await pin(ONE, "first");
      b.program.play([refusedBy({ kind: "content-refused" })]);
      await b.say("first request");
      await b.choices.mark(accountOf(next), spent);
      await pin(next, "alternative");
      expect(b.issues.at(-1)).toContain("limited");
      b.program.play([{ kind: "say", text: "recovered" }]);
      b.fake.clock.advance(HOUR_MS + 1_000);
      await settle();
      expect(b.program.deliveries()).toHaveLength(2);
      expect(b.issues.at(-1)).toBeNull();
      expect(b.ran.live(TENDY)?.plan.route.model).toBe(
        ModelId.spelled("alternative"),
      );
    } finally {
      await b.stop();
    }
  },
);

test.each(["overloaded", "server-error"] as const)(
  "a program that exits after %s raises an issue when no account switch can continue",
  async (kind) => {
    const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
    try {
      b.program.play([refusedBy({ kind }), { kind: "exit", code: 1 }]);
      await b.say("request");
      await settle();
      expect(b.issues).toEqual([expect.stringContaining("program exited")]);
      b.fake.clock.advance(HOUR_MS);
      await settle();
      expect(b.program.deliveries()).toHaveLength(1);
      expect(b.issues).toHaveLength(1);
    } finally {
      await b.stop();
    }
  },
);

test.each([spent, { kind: "overloaded" } as const])(
  "a failed fallback launch after an exit alerts the garden for %j",
  async (refusal) => {
    const missing = on(ProgramName.spelled("pi"), "two");
    const b = await bench(
      [ladder("main", [ONE, missing], [BUILDER])],
      setups(ONE, missing),
    );
    try {
      b.program.play([refusedBy(refusal), { kind: "exit", code: 1 }]);
      await b.say("request");
      await settle();
      expect(b.ran.live(TENDY)).toBeNull();
      expect(b.issues).toHaveLength(1);
      b.fake.clock.advance(HOUR_MS);
      await settle();
      expect(b.program.deliveries()).toHaveLength(1);
      expect(b.issues).toHaveLength(1);
    } finally {
      await b.stop();
    }
  },
);

test("a one-turn choice on a limited account runs at reset before restoring the usual model", async () => {
  const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
  try {
    const choice = (name: string) => ({
      kind: "order" as const,
      accounts: [accountOf(ONE)],
      models: [{ model: ModelId.spelled(name), effort: null }],
    });
    await b.choices.pin(TENDY, BUILDER, choice("first"), PERSON);
    await b.repinned();
    b.program.play([refusedBy(spent)]);
    await b.say("work");
    await b.choices.forTurn(TENDY, BUILDER, choice("backup"), PERSON);
    await b.repinned();
    expect(b.choices.temporary(TENDY)).toBe(true);
    b.program.play([{ kind: "say", text: "recovered" }]);
    b.fake.clock.advance(HOUR_MS + 1_000);
    await settle();
    expect(
      routes(b.program)
        .slice(-2)
        .map((route) => route.model),
    ).toEqual([ModelId.spelled("backup"), ModelId.spelled("first")]);
    expect(b.program.deliveries()).toHaveLength(2);
    expect(b.choices.temporary(TENDY)).toBe(false);
  } finally {
    await b.stop();
  }
});

test("deliberately ending a running Tendy does not report a program fault", async () => {
  const b = await bench([ladder("main", [ONE], [BUILDER])], setups(ONE));
  try {
    b.program.play([{ kind: "say", text: "working" }, { kind: "pause" }]);
    await b.say("work");
    await b.ran.end(TENDY, PERSON);
    await settle();
    expect(b.ran.live(TENDY)).toBeNull();
    expect(b.issues).toEqual([]);
  } finally {
    await b.stop();
  }
});

describe("returning from an API key to a subscription", () => {
  const key: Route = {
    ...OWN,
    credential: { kind: "tag", name: CredentialName.spelled("api.regional") },
  };
  const connected = (
    extra: readonly Route[] = [],
    behavior: Parameters<typeof listing>[4] = {},
  ) => listing([], setups(...extra, key), [], NONE, behavior);
  const advance = async (b: Bench, ms = HOUR_MS) => {
    b.fake.clock.advance(ms);
    await settle();
  };
  const spend = async (b: Bench, ...responses: readonly Step[]) => {
    b.program.play([refusedBy(spent)]);
    b.program.play(responses);
    await b.say("The original message");
  };
  const untilLater = { ...spent, resets: stampOf(FAKE_START + 4 * HOUR_MS) };
  const overloadBoth = async (b: Bench) => {
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([refusedBy({ kind: "overloaded" })]);
    b.program.play([{ kind: "say", text: "done" }]);
    await b.say("one job");
  };
  test.each([15_000, 30_000])(
    "after two overloads the turn retries once on the subscription when routing wakes at %i ms",
    async (wake) => {
      const b = await connected();
      try {
        await overloadBoth(b);
        await advance(b, 14_999);
        expect(routes(b.program)).toEqual([OWN, key]);
        expect(b.program.deliveries()).toHaveLength(2);
        await advance(b, wake - 14_999);
        expect(routes(b.program)).toEqual([OWN, key, OWN]);
        expect(b.program.deliveries()[2]?.text).toEndWith("one job");
        await advance(b, 15_000);
        expect(b.program.deliveries()).toHaveLength(3);
      } finally {
        await b.stop();
      }
    },
  );
  test("if the first retry cannot launch, the overloaded key still waits for its own deadline", async () => {
    let failing = false;
    const b = await connected([], {
      refuse: (to) => (failing && sameRoute(to, OWN) ? "unavailable" : null),
    });
    try {
      await overloadBoth(b);
      failing = true;
      await advance(b, 15_000);
      expect(b.program.deliveries()).toHaveLength(2);
      await advance(b, 15_000);
      expect(b.program.deliveries()).toHaveLength(3);
    } finally {
      await b.stop();
    }
  });
  test("the earliest subscription reset wins even when another subscription failed later", async () => {
    const b = await connected([TWO]);
    try {
      b.program.play([refusedBy(spent)]);
      b.program.play([refusedBy(untilLater)]);
      b.program.play([{ kind: "say", text: "key answered" }]);
      await b.say("one job");
      expect(routes(b.program)).toEqual([OWN, TWO, key]);
      await advance(b);
      expect(routes(b.program)).toEqual([OWN, TWO, key, OWN]);
      expect(b.program.deliveries()).toHaveLength(3);
    } finally {
      await b.stop();
    }
  });
  test("another conversation extending the reset does not consume the only wake", async () => {
    const b = await connected();
    try {
      await spend(b, { kind: "say", text: "done" });
      await b.choices.mark(accountOf(OWN), untilLater);
      await advance(b);
      expect(routes(b.program)).toEqual([OWN, key]);
      await advance(b, 3 * HOUR_MS);
      expect(routes(b.program)).toEqual([OWN, key, OWN]);
    } finally {
      await b.stop();
    }
  });
  test("starting on a key while a subscription is spent still schedules the return", async () => {
    const b = await connected([], {
      before: (m) => m.mark(accountOf(OWN), spent),
    });
    try {
      expect(routes(b.program)).toEqual([key]);
      await advance(b);
      expect(routes(b.program)).toEqual([key, OWN]);
      expect(b.program.deliveries()).toHaveLength(0);
    } finally {
      await b.stop();
    }
  });
  test("if the subscription fails to launch at reset, keep the key and try again after the cooldown", async () => {
    let failing = true;
    const b = await connected([], {
      refuse: (to) => (failing && sameRoute(to, OWN) ? "unavailable" : null),
    });
    try {
      await spend(b, { kind: "say", text: "done" });
      await advance(b);
      expect(routes(b.program)).toEqual([OWN, key]);
      failing = false;
      await advance(b, 5 * 60_000);
      expect(routes(b.program)).toEqual([OWN, key, OWN]);
      expect(b.program.deliveries()).toHaveLength(2);
    } finally {
      await b.stop();
    }
  });
  test("an active fallback finishes before the one-turn model expires and returns once to the subscription", async () => {
    const b = await connected();
    try {
      const model = ModelId.spelled("claude-opus-4-6");
      expect(
        (
          await b.choices.forTurn(
            TENDY,
            BUILDER,
            { kind: "choice", model, effort: null, lock: null },
            PERSON,
          )
        ).kind,
      ).toBe("done");
      await b.repinned();
      await spend(
        b,
        { kind: "say", text: "started" },
        { kind: "pause" },
        { kind: "say", text: "finished" },
      );
      await advance(b);
      expect(routes(b.program).at(-1)).toEqual({ ...key, model });
      expect(b.choices.temporary(TENDY)).toBe(true);
      b.program.carryOn();
      await settle();
      expect(b.choices.temporary(TENDY)).toBe(false);
      expect(routes(b.program)).toEqual([
        OWN,
        { ...OWN, model },
        { ...key, model },
        OWN,
      ]);
      expect(b.program.deliveries()).toHaveLength(2);
    } finally {
      await b.stop();
    }
  });
  test("a subscription restored during API work takes over after a post-work refusal without replay", async () => {
    const b = await connected();
    try {
      await spend(
        b,
        { kind: "say", text: "already started" },
        { kind: "pause" },
        refusedBy({ kind: "overloaded" }),
      );
      await advance(b);
      expect(routes(b.program)).toEqual([OWN, key]);
      b.program.carryOn();
      await settle();
      expect(b.issues.at(-1)).toContain("after work began");
      expect(routes(b.program)).toEqual([OWN, key, OWN]);
      await advance(b);
      expect(b.program.deliveries()).toHaveLength(2);
    } finally {
      await b.stop();
    }
  });
  test("a reset in the middle of API work cannot replay a content refusal on the subscription", async () => {
    const b = await connected();
    try {
      await spend(b, { kind: "pause" }, refusedBy({ kind: "content-refused" }));
      await advance(b);
      expect(routes(b.program)).toEqual([OWN, key]);
      b.program.carryOn();
      await settle();
      expect(b.program.deliveries()).toHaveLength(2);
      expect(routes(b.program)).toEqual([OWN, key, OWN]);
      expect(b.reported).toEqual([]);
    } finally {
      await b.stop();
    }
  });
  test("a refusal after partial output keeps the quota mark and never repeats that turn", async () => {
    const b = await connected();
    try {
      b.program.play([
        { kind: "say", text: "already started" },
        refusedBy(spent),
      ]);
      await b.say("one job");
      expect(b.program.deliveries()).toHaveLength(1);
      expect(b.choices.marksOf(accountOf(OWN))).toHaveLength(1);
      expect(b.issues.at(-1)).toContain("after work began");
    } finally {
      await b.stop();
    }
  });
  test("a sign-in restored before the scheduled retry triggers a return even while idle", async () => {
    const b = await connected();
    try {
      b.program.play([refusedBy({ kind: "signed-out" })]);
      b.program.play([{ kind: "say", text: "done" }]);
      await b.say("a job");
      expect(routes(b.program)).toEqual([OWN, key]);
      await b.signedIn(OWN);
      expect(routes(b.program)).toEqual([OWN, key, OWN]);
    } finally {
      await b.stop();
    }
  });
});
