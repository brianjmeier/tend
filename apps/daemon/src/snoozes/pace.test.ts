import { describe, expect, test } from "bun:test";
import {
  A_FREE_TURN,
  TEND_HAND,
  ProgramName,
  TendyId,
  type Hand,
} from "../../../../packages/protocol/src/index";
import {
  fakeProgram,
  type FakeProgram,
  type Step,
} from "../../../../packages/programs/src/fake";
import { FOUR_IMAGES } from "../../../../packages/programs/src/attachments";
import { NONE, type Route } from "../../../../packages/programs/src/index";
import type { Files } from "../../../../packages/world/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { attached } from "../attached/index";
import { pulse } from "../serve/pulse";
import { ToolkitId } from "../../../../packages/tend/src/ids";
import { NO_NOTICE } from "../turns/hand-off";
import { writeHeld } from "../turns/held";
import {
  conversations,
  routeNamesOf,
  type Conversation,
  type Delivered,
  type Delivery,
} from "../turns/index";
import type { AtOnce } from "../settings/tend";
import { pacedWords, pacing, type Pacer } from "./pace";

const UNDER = "/tend/turns";
const HOME = TendyId.spelled("t-home");
const YARD = TendyId.spelled("t-yard");
const PEER: Hand = { kind: "tendy", tendy: TendyId.spelled("t-peer") };
const ON_FAKE: Route = {
  program: ProgramName.spelled("fake"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};
const WORKS: readonly Step[] = [
  { kind: "pause" },
  { kind: "say", text: "done" },
];
const ASKS: readonly Step[] = [
  {
    kind: "ask",
    title: "Which shelf?",
    questions: [
      {
        words: "Top or bottom?",
        options: [],
        several: false,
        ownWords: "none",
      },
    ],
    deadlineMs: null,
  },
];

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
const person = (words: string): Delivery => ({
  by: { kind: "person" },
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

const settle = (): Promise<void> =>
  new Promise((resolve) => {
    setImmediate(resolve);
  });

const settled = async (holds: () => boolean): Promise<void> => {
  for (let tries = 0; tries < 200 && !holds(); tries += 1) await settle();
};

const quiet = async (): Promise<void> => {
  for (let tries = 0; tries < 10; tries += 1) await settle();
};

type Placed = {
  readonly id: TendyId;
  readonly parent: TendyId | null;
  readonly helping: ToolkitId | null;
};

type BenchParts = {
  readonly cut: ReadonlySet<TendyId>;
  readonly unreadable: boolean;
  readonly asleepOnce: ReadonlySet<TendyId>;
};

const PLAIN: BenchParts = {
  cut: new Set(),
  unreadable: false,
  asleepOnce: new Set(),
};

const sleepersNamed = (count: number): readonly TendyId[] =>
  Array.from({ length: count }, (_, at) =>
    TendyId.spelled(`t-sleeper-${at + 1}`),
  );

type Bench = {
  readonly sleepers: readonly TendyId[];
  readonly placed: Placed[];
  readonly pacer: Pacer;
  readonly reported: readonly string[];
  readonly files: Files;
  program(tendy: TendyId): FakeProgram;
  open(tendy: TendyId): Promise<Conversation>;
  talk(tendy: TendyId): Conversation;
  paces(): readonly string[];
  touch(): void;
  follow(): void;
  stop(): void;
};

const bench = (atOnce: AtOnce, count: number, parts: BenchParts): Bench => {
  const w = fakeWorld(FAKE_START);
  const life = new AbortController();
  const changes = pulse();
  const sleepers = sleepersNamed(count);
  const placed: Placed[] = [
    { id: HOME, parent: null, helping: null },
    { id: YARD, parent: HOME, helping: null },
    ...sleepers.map((id) => ({ id, parent: YARD, helping: null })),
  ];
  const reported: string[] = [];
  const report = (what: string, error: unknown): void => {
    reported.push(
      `${what}: ${error instanceof Error ? error.message : String(error)}`,
    );
  };
  const asking = new Set<TendyId>();
  const programs = new Map<TendyId, FakeProgram>();
  let pacer: Pacer | null = null;
  const kept = conversations(
    w.world,
    UNDER,
    attached(w.world, UNDER),
    async () => null,
    {
      reminded: () => true,
      forking: () => false,
      signedOut: () => false,
      paced: (tendy) => pacer?.paced(tendy) ?? false,
      waitsFor: (tendy, why) =>
        why === "paced" ? pacedWords(atOnce) : `${tendy} ${why}`,
    },
    (tool) => tool,
    life.signal,
    changes.touch,
    async () => "no launcher in this test",
    async () => {},
    report,
    () =>
      routeNamesOf(
        (program) => program,
        () => null,
      ),
    (_name, work) => work(),
  );
  void (async () => {
    for await (const { tendy, event } of kept.events.subscribe(life.signal)) {
      if (event.kind === "asked") asking.add(tendy);
      if (
        event.kind === "started" ||
        event.kind === "ended" ||
        event.kind === "ask-taken-back"
      )
        asking.delete(tendy);
      changes.touch();
    }
  })();
  const program = (tendy: TendyId): FakeProgram => {
    const made =
      programs.get(tendy) ??
      fakeProgram("claude-code", ProgramName.spelled("fake"), NONE, w.world);
    programs.set(tendy, made);
    return made;
  };
  const open = async (tendy: TendyId): Promise<Conversation> => {
    const made = program(tendy);
    const launch = await made.launch(
      {
        withoutMcp: [],
        valuesAt: "/secrets/run-1.env",
        cwd: "/work",
        folder: `/tend/runs/${tendy}`,
        guidance: { items: [] },
        skills: [],
        route: ON_FAKE,
        mcp: { command: "/opt/tend/helper", args: ["mcp"], env: {} },
        hook: null,
        resume: null,
        server: "tend_0123456789abcdef",
        programTools: "all",
        project: null,
      },
      life.signal,
    );
    if (launch.kind !== "running") throw new Error(JSON.stringify(launch));
    const conversation = kept.open(
      tendy,
      launch.running,
      made.can(),
      FOUR_IMAGES,
      ON_FAKE,
    );
    await settle();
    return conversation;
  };
  const under = (tendy: TendyId): boolean => {
    const parent = placed.find((one) => one.id === tendy)?.parent ?? null;
    return parent !== null && (parent === YARD || under(parent));
  };
  const asleepOnce = new Set(parts.asleepOnce);
  const made = pacing({
    sleepers: () => placed.filter((one) => under(one.id)),
    cut: () => parts.cut,
    atOnce: () => atOnce,
    talk: (tendy) => kept.of(tendy),
    live: (tendy) => kept.of(tendy) !== null,
    heldByProgram: (tendy) => asking.has(tendy),
    wordsWaiting: async (tendy) => {
      if (parts.unreadable)
        throw new Error(`${tendy}'s held words could not be read`);
      return kept.wordsWaiting(tendy);
    },
    wake: async (tendy) => {
      if (asleepOnce.delete(tendy)) return "asleep";
      await open(tendy);
      return "awake";
    },
    report,
  });
  pacer = made;
  return {
    sleepers,
    placed,
    pacer: made,
    reported,
    files: w.world.files,
    program,
    open,
    talk: (tendy) => {
      const found = kept.of(tendy);
      if (found === null) throw new Error(`${tendy} has no conversation`);
      return found;
    },
    paces: () =>
      sleepers.map((tendy) => kept.of(tendy)?.pace().kind ?? "closed"),
    touch: changes.touch,
    follow: () => {
      void made.follow(changes, life.signal);
    },
    stop: () => life.abort(),
  };
};

const sleeper = (b: Bench, at: number): TendyId => {
  const found = b.sleepers[at];
  if (found === undefined) throw new Error(`no sleeper ${at}`);
  return found;
};

const opened = async (b: Bench, steps: readonly Step[]): Promise<void> => {
  for (const tendy of b.sleepers) {
    await b.open(tendy);
    b.program(tendy).play(steps);
  }
  b.follow();
};

const kinds = (answers: readonly Delivered[]): readonly string[] =>
  answers.map((answer) =>
    answer.kind === "held" ? `held ${answer.why}` : answer.kind,
  );

describe("a snoozed garden takes turns from this machine's Backyard, a few at once", () => {
  test("five Tendies under a Backyard with 3 at once are mailed together: three start, two wait for a free turn, and each turn end starts the next", async () => {
    const b = bench(3, 5, PLAIN);
    await opened(b, WORKS);
    const answers = await Promise.all(
      b.sleepers.map((tendy) => b.talk(tendy).deliver(mail("tidy the shelf"))),
    );
    await quiet();
    const atFirst = b.paces();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces()[3] === "runs");
    await quiet();
    const afterOne = b.paces();
    b.program(sleeper(b, 1)).carryOn();
    await settled(() => b.paces()[4] === "runs");
    const afterTwo = b.paces();
    b.stop();
    expect([kinds(answers), atFirst, afterOne, afterTwo, b.reported]).toEqual([
      ["started", "started", "started", "held paced", "held paced"],
      ["runs", "runs", "runs", "waits", "waits"],
      ["none", "runs", "runs", "runs", "waits"],
      ["none", "none", "runs", "runs", "runs"],
      [],
    ]);
  });

  test("a turn waiting for a free one says so in plain words, with how many run at once", () => {
    expect([pacedWords(3), pacedWords(1), pacedWords("free")]).toEqual([
      `${A_FREE_TURN} in this machine's Backyard, where 3 run at once`,
      `${A_FREE_TURN} in this machine's Backyard, where 1 runs at once`,
      `${A_FREE_TURN} in this machine's Backyard`,
    ]);
  });

  test("three Tendies held on their program's asks do not stop a fourth from starting", async () => {
    const b = bench(3, 4, PLAIN);
    await opened(b, ASKS);
    await Promise.all(
      b.sleepers
        .slice(0, 3)
        .map((tendy) => b.talk(tendy).deliver(mail("which shelf?"))),
    );
    await settle();
    const fourth = await b.talk(sleeper(b, 3)).deliver(mail("tidy the shelf"));
    b.stop();
    expect([fourth.kind, b.reported]).toEqual(["started", []]);
  });

  test("the person's words start at once, though every free turn is taken", async () => {
    const b = bench(3, 4, PLAIN);
    await opened(b, WORKS);
    await Promise.all(
      b.sleepers
        .slice(0, 3)
        .map((tendy) => b.talk(tendy).deliver(mail("tidy the shelf"))),
    );
    const mailed = await b.talk(sleeper(b, 3)).deliver(mail("tidy the shelf"));
    const said = await b.talk(sleeper(b, 3)).deliver(person("start now"));
    b.stop();
    expect([kinds([mailed, said]), b.paces()]).toEqual([
      ["held paced", "started"],
      ["runs", "runs", "runs", "runs"],
    ]);
  });

  test("a garden that wakes releases its held turns, though every free turn is taken", async () => {
    const b = bench(3, 4, PLAIN);
    await opened(b, WORKS);
    await Promise.all(
      b.sleepers.map((tendy) => b.talk(tendy).deliver(mail("tidy the shelf"))),
    );
    const before = b.paces();
    b.placed.splice(
      b.placed.findIndex((one) => one.id === sleeper(b, 3)),
      1,
      { id: sleeper(b, 3), parent: HOME, helping: null },
    );
    b.touch();
    await settled(() => b.paces()[3] === "runs");
    const after = b.paces();
    b.stop();
    expect([before, after]).toEqual([
      ["runs", "runs", "runs", "waits"],
      ["runs", "runs", "runs", "runs"],
    ]);
  });

  test("with no limit nothing waits", async () => {
    const b = bench("free", 5, PLAIN);
    await opened(b, WORKS);
    const answers = await Promise.all(
      b.sleepers.map((tendy) => b.talk(tendy).deliver(mail("tidy the shelf"))),
    );
    b.stop();
    expect(kinds(answers)).toEqual([
      "started",
      "started",
      "started",
      "started",
      "started",
    ]);
  });

  test("the turn held longest starts first, whichever Tendy it belongs to", async () => {
    const b = bench(1, 3, PLAIN);
    await opened(b, WORKS);
    await b.talk(sleeper(b, 0)).deliver(mail("tidy the shelf"));
    await b.talk(sleeper(b, 2)).deliver(mail("sort the jars"));
    await b.talk(sleeper(b, 1)).deliver(mail("dust the lamp"));
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces().includes("runs"));
    await quiet();
    const after = b.paces();
    b.stop();
    expect(after).toEqual(["none", "waits", "runs"]);
  });

  test("the person's words leave that Tendy's held mail its place in the queue", async () => {
    const b = bench(1, 3, PLAIN);
    await opened(b, WORKS);
    b.program(sleeper(b, 1)).play(WORKS);
    await b.talk(sleeper(b, 0)).deliver(mail("tidy the shelf"));
    await b.talk(sleeper(b, 1)).deliver(mail("dust the lamp"));
    await b.talk(sleeper(b, 2)).deliver(mail("sort the jars"));
    const said = await b.talk(sleeper(b, 1)).deliver(person("start now"));
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces()[0] === "none");
    await quiet();
    const whileHeSpeaks = b.paces();
    await quiet();
    b.program(sleeper(b, 1)).carryOn();
    await settled(
      () =>
        b.talk(sleeper(b, 1)).pace().kind === "runs" &&
        b.program(sleeper(b, 1)).deliveries().length === 2,
    );
    await quiet();
    const after = b.paces();
    b.stop();
    expect([said.kind, whileHeSpeaks, after]).toEqual([
      "started",
      ["none", "runs", "waits"],
      ["none", "runs", "waits"],
    ]);
  });

  test("a helper's turn serves the turn it helps: it is never held and never counted", async () => {
    const b = bench(1, 2, PLAIN);
    const helper = TendyId.spelled("t-helper");
    b.placed.push({
      id: helper,
      parent: sleeper(b, 0),
      helping: ToolkitId.spelled("safety-rules"),
    });
    await b.open(helper);
    b.program(helper).play(WORKS);
    await opened(b, WORKS);
    const first = await b.talk(sleeper(b, 0)).deliver(mail("tidy the shelf"));
    const helped = await b.talk(helper).deliver(mail("judge this call"));
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces()[0] === "none");
    const second = await b.talk(sleeper(b, 1)).deliver(mail("sort the jars"));
    b.stop();
    expect(kinds([first, helped, second])).toEqual([
      "started",
      "started",
      "started",
    ]);
  });

  test("a running turn that comes to wait on its program's ask frees its turn for one held", async () => {
    const b = bench(1, 2, PLAIN);
    await b.open(sleeper(b, 0));
    b.program(sleeper(b, 0)).play([{ kind: "pause" }, ...ASKS]);
    await b.open(sleeper(b, 1));
    b.program(sleeper(b, 1)).play(WORKS);
    b.follow();
    await b.talk(sleeper(b, 0)).deliver(mail("which shelf?"));
    const held = await b.talk(sleeper(b, 1)).deliver(mail("tidy the shelf"));
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces()[1] === "runs");
    const after = b.paces();
    b.stop();
    expect([kinds([held]), after]).toEqual([["held paced"], ["runs", "runs"]]);
  });
});

describe("as Tend starts again", () => {
  const heldMail = (b: Bench, tendy: TendyId): Promise<void> =>
    writeHeld(b.files, `${UNDER}/${tendy}/held.json`, {
      stopped: false,
      words: [mail("tidy the shelf")],
      notice: NO_NOTICE,
      keep: null,
      fyis: [],
      reading: [],
      unseen: null,
      putBack: null,
    });

  test("cut and held turns run at most 3, and the held ones start with nothing else running", async () => {
    const b = bench(3, 5, PLAIN);
    for (const tendy of b.sleepers) b.program(tendy).play(WORKS);
    await Promise.all(b.sleepers.slice(2).map((tendy) => heldMail(b, tendy)));
    const cut = await Promise.all(
      b.sleepers
        .slice(0, 2)
        .map(async (tendy) =>
          (await b.open(tendy)).deliver(wake("Continue the interrupted work.")),
        ),
    );
    b.follow();
    await settled(
      () => b.paces().filter((pace) => pace === "runs").length === 3,
    );
    await quiet();
    const atStart = b.paces();
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await quiet();
    b.program(sleeper(b, 1)).carryOn();
    await settled(
      () =>
        b.paces().filter((pace) => pace === "runs").length === 3 &&
        b.paces()[4] === "runs",
    );
    const afterCut = b.paces();
    b.stop();
    expect([kinds(cut), atStart, afterCut, b.reported]).toEqual([
      ["started", "started"],
      ["runs", "runs", "runs", "closed", "closed"],
      ["none", "none", "runs", "runs", "runs"],
      [],
    ]);
  });

  test("a Tendy the restart cut is left to revival, which reads Automations, and its held words are not started here", async () => {
    const b = bench(3, 2, { ...PLAIN, cut: new Set([sleepersNamed(1)[0]!]) });
    for (const tendy of b.sleepers) b.program(tendy).play(WORKS);
    await Promise.all(b.sleepers.map((tendy) => heldMail(b, tendy)));
    b.follow();
    await settled(() => b.paces()[1] === "runs");
    await quiet();
    const after = b.paces();
    b.stop();
    expect(after).toEqual(["closed", "runs"]);
  });

  test("held words reloaded into a conversation already open wait for a free turn and say so", async () => {
    const b = bench(1, 2, PLAIN);
    for (const tendy of b.sleepers) b.program(tendy).play(WORKS);
    await Promise.all(b.sleepers.map((tendy) => heldMail(b, tendy)));
    for (const tendy of b.sleepers) await b.open(tendy);
    await quiet();
    const before = b.paces();
    b.follow();
    await settled(() => b.paces().join() === "runs,waits");
    const after = b.paces();
    b.stop();
    expect([before, after]).toEqual([
      ["none", "none"],
      ["runs", "waits"],
    ]);
  });

  test("a sleeper that cannot be opened yet keeps its held words and is opened on a later change", async () => {
    const b = bench(3, 1, {
      ...PLAIN,
      asleepOnce: new Set([sleepersNamed(1)[0]!]),
    });
    b.program(sleeper(b, 0)).play(WORKS);
    await heldMail(b, sleeper(b, 0));
    b.follow();
    await quiet();
    const first = b.paces();
    b.touch();
    await settled(() => b.paces()[0] === "runs");
    const after = b.paces();
    b.stop();
    expect([first, after]).toEqual([["closed"], ["runs"]]);
  });

  test("held words that cannot be read are reported, and turns held later still start as turns come free", async () => {
    const b = bench(1, 2, { ...PLAIN, unreadable: true });
    await opened(b, WORKS);
    await b.talk(sleeper(b, 0)).deliver(mail("tidy the shelf"));
    const held = await b.talk(sleeper(b, 1)).deliver(mail("sort the jars"));
    await quiet();
    b.program(sleeper(b, 0)).carryOn();
    await settled(() => b.paces()[1] === "runs");
    const after = b.paces();
    b.stop();
    expect([kinds([held]), after, b.reported.length > 0]).toEqual([
      ["held paced"],
      ["none", "runs"],
      true,
    ]);
  });
});
