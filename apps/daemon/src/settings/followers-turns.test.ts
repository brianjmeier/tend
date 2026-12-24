import { afterEach, describe, expect, test } from "bun:test";

import {
  ABOUT_NOTHING,
  ProgramName,
  SayId,
  TEND_HAND,
  TendyId,
  type Answer,
  type Hand,
} from "../../../../packages/protocol/src/index";
import { FOUR_IMAGES } from "../../../../packages/programs/src/attachments";
import {
  NONE,
  type Begun,
  type Capabilities,
  type Delivered as Taken,
  type ProgramEvent,
  type Route,
  type Running,
} from "../../../../packages/programs/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { fakeWorld } from "../../../../packages/world/src/fake";
import { attached } from "../attached/index";
import { openWriter } from "../state/index";
import {
  conversations,
  routeNamesOf,
  type Delivered,
  type Delivery,
} from "../turns/index";
import { settingsFollowers, unproposedWords } from "./followers";

const HOME = TendyId.spelled("t-home");
const KEEPER = TendyId.spelled("t-models");
const ROWAN = TendyId.spelled("t-rowan");
const SORREL = TendyId.spelled("t-sorrel");
const FERN = TendyId.spelled("t-fern");
const SET = {
  words: "Change 1 setting in Home: Programs",
  names: ["Programs"],
};
const ON: Route = {
  program: ProgramName.spelled("fake"),
  credential: { kind: "own" },
  model: null,
  effort: null,
};

const lives: AbortController[] = [];

afterEach(() => lives.splice(0).forEach((life) => life.abort()));

const settle = async (): Promise<void> => {
  for (let tick = 0; tick < 20; tick += 1)
    await new Promise((resolve) => setImmediate(resolve));
};

const fedProgram = () => {
  const events: ProgramEvent[] = [];
  const wakes: (() => void)[] = [];
  const answers: Taken[] = [];
  const running: Running = {
    deliver: async () => answers.shift() ?? { kind: "taken" },
    events: async function* () {
      for (;;) {
        const next = events.shift();
        if (next === undefined)
          await new Promise<void>((resolve) => {
            wakes.push(resolve);
          });
        else yield next;
      }
    },
    stop: async () => ({ kind: "nothing-running" }),
    answer: async () => ({ kind: "not-waiting", why: "it asks nothing" }),
    recheckBackground: async () => {},
    compact: async () => ({ kind: "taken" }),
  };
  return {
    running,
    refuses: () => answers.push({ kind: "refused", why: "not now" }),
    feed: (event: ProgramEvent): void => {
      events.push(event);
      for (const woken of wakes.splice(0)) woken();
    },
  };
};

const deliveryOf = (by: Hand, words: string, id: string | null): Delivery => ({
  by,
  words,
  kind: by.kind === "tendy" ? "mail" : by.kind === "tend" ? "wake" : "words",
  id: id === null ? null : SayId.spelled(id),
  goes: "now",
  files: [],
  pointed: [],
  letter: by.kind === "tendy" ? { words, about: ABOUT_NOTHING } : null,
  pressed: null,
  from: "here",
  seen: null,
});

const bench = async (can: Capabilities) => {
  const { world } = fakeWorld(0);
  const writing = await openWriter(world, "/tend/state", "the followers test");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  const told: (readonly [TendyId, string])[] = [];
  const landings: Delivered["kind"][] = [];
  const asking = new Set<TendyId>();
  let mails = 0;
  let onTheWay = async (): Promise<void> => {};
  const open = async () => {
    const life = new AbortController();
    lives.push(life);
    const talks = conversations(
      world,
      "/tend/turns",
      attached(world, "/tend/turns").prepare,
      async () => null,
      {
        reminded: () => true,
        forking: () => false,
        signedOut: () => false,
        paced: () => false,
        waitsFor: (tendy, why) => `${tendy} ${why}`,
      },
      (tool) => tool,
      life.signal,
      () => {},
      async () => "nothing moves here",
      () => {},
      () => {},
      () =>
        routeNamesOf(
          (program) => program,
          () => null,
        ),
      (_name, work) => work(),
    );
    const program = fedProgram();
    const conversation = talks.open(
      KEEPER,
      program.running,
      can,
      FOUR_IMAGES,
      ON,
    );
    const followers = settingsFollowers({
      writer: writing.writer,
      turns: talks.events,
      tell: async (tendy, words) => {
        told.push([tendy, words]);
        return done("mailed", tendy);
      },
      named: (tendy) => tendy,
      keeps: (tendy) => tendy === KEEPER,
      home: () => HOME,
      waits: (tendy) => asking.has(tendy),
      report: (what, error) => {
        throw new Error(`${what}: ${String(error)}`);
      },
    });
    void followers.follow(life.signal);
    await settle();
    return { life, program, conversation, followers };
  };
  let now = await open();
  return {
    told,
    landings,
    asking,
    whileOnTheWay: (work: () => Promise<void>): void => {
      onTheWay = work;
    },
    get now() {
      return now;
    },
    heard: (tendy: TendyId): number =>
      told.filter(([to]) => to === tendy).length,
    asks: async (from: TendyId): Promise<Answer> => {
      const said = `Please propose it, says ${from}.`;
      const answer = await now.followers.mailed(
        from,
        KEEPER,
        said,
        async () => {
          await onTheWay();
          mails += 1;
          const landed = await now.conversation.deliver(
            deliveryOf({ kind: "tendy", tendy: from }, said, `mail-${mails}`),
          );
          landings.push(landed.kind);
          return landed.kind === "refused"
            ? { kind: "refused", refusal: landed.refusal }
            : done("mailed", KEEPER);
        },
      );
      await settle();
      return answer;
    },
    begins: async (by: Begun): Promise<void> => {
      if (by.kind !== "program")
        await now.conversation.deliver(
          deliveryOf(by, "something else", `other-${by.kind}`),
        );
      now.program.feed({ kind: "turn-started" });
      await settle();
    },
    runs: async (): Promise<void> => {
      now.program.feed({ kind: "turn-started" });
      await settle();
    },
    ends: async (): Promise<void> => {
      now.program.feed({ kind: "turn-ended" });
      await settle();
    },
    restarts: async (): Promise<void> => {
      now.life.abort();
      await settle();
      now = await open();
      await now.conversation.deliver(
        deliveryOf(TEND_HAND, "Continue the interrupted work.", null),
      );
      await settle();
    },
  };
};

type Bench = Awaited<ReturnType<typeof bench>>;

const STEERS: Capabilities = { ...NONE, steer: true };

const BEGINNERS: readonly Begun[] = [
  { kind: "person" },
  { kind: "tendy", tendy: FERN },
  { kind: "tend" },
  { kind: "program" },
];

const WAYS = ["started", "queued", "steered", "refused"] as const;

const lands = async (
  way: (typeof WAYS)[number],
  begun: Begun,
): Promise<Bench> => {
  const b = await bench(way === "steered" ? STEERS : NONE);
  await b.begins(begun);
  if (way === "started" || way === "refused") await b.ends();
  if (way === "refused") b.now.program.refuses();
  await b.asks(ROWAN);
  if (way === "started") await b.runs();
  if (way === "steered") b.now.program.feed({ kind: "steered-in" });
  await settle();
  expect(b.landings).toEqual([way]);
  return b;
};

const CASES = WAYS.flatMap((way) =>
  BEGINNERS.map(
    (begun) =>
      [
        way,
        begun.kind === "tendy" ? `${begun.kind} ${begun.tendy}` : begun.kind,
        begun,
      ] as const,
  ),
);

describe("an asker is told that nothing was proposed once, by the end of the turn that held its mail", () => {
  test.each(CASES)(
    "mail that %s, beside a turn begun by %s",
    async (way, _by, begun) => {
      const b = await lands(way, begun);
      const heard = [b.heard(ROWAN)];
      for (const _ of [1, 2, 3]) {
        await b.ends();
        heard.push(b.heard(ROWAN));
        await b.begins({ kind: "person" });
      }
      const first = way === "refused" ? 0 : way === "queued" ? 0 : 1;
      const once = way === "refused" ? 0 : 1;
      expect(heard).toEqual([0, first, once, once]);
    },
  );

  test.each(CASES)(
    "mail that %s, beside a turn begun by %s, with a restart before its turn ends",
    async (way, _by, begun) => {
      const b = await lands(way, begun);
      await b.restarts();
      const before = b.heard(ROWAN);
      await b.runs();
      for (const _ of [1, 2, 3]) {
        await b.ends();
        await b.begins({ kind: "person" });
      }
      expect([before, b.heard(ROWAN)]).toEqual([0, way === "refused" ? 0 : 1]);
    },
  );
});

describe("what one asker is told does not hang on another's mail", () => {
  test("refused mail swallows nothing: the asker before it is told by the next end of its own turn", async () => {
    const b = await bench(STEERS);
    await b.asks(ROWAN);
    await b.runs();
    b.now.program.refuses();
    await b.asks(SORREL);
    await b.ends();
    expect([b.landings, b.heard(ROWAN), b.heard(SORREL)]).toEqual([
      ["started", "refused"],
      1,
      0,
    ]);
  });

  test("mail refused at rest swallows no later end: the asker whose mail joins the next turn is told by its end", async () => {
    const b = await bench(STEERS);
    b.now.program.refuses();
    await b.asks(SORREL);
    await b.begins({ kind: "person" });
    await b.asks(ROWAN);
    b.now.program.feed({ kind: "steered-in" });
    await b.ends();
    expect([b.landings, b.heard(ROWAN), b.heard(SORREL)]).toEqual([
      ["refused", "steered"],
      1,
      0,
    ]);
  });

  test("mail that joins a turn the person began while it was on its way is told of by that turn's end", async () => {
    const b = await bench(STEERS);
    b.whileOnTheWay(() => b.begins({ kind: "person" }));
    await b.asks(ROWAN);
    b.now.program.feed({ kind: "steered-in" });
    await b.ends();
    expect([b.landings, b.heard(ROWAN)]).toEqual([["steered"], 1]);
  });

  test("an answer given before a second mail that was refused still stands", async () => {
    const b = await bench(STEERS);
    await b.asks(ROWAN);
    await b.runs();
    await b.now.followers.answered(KEEPER, ROWAN);
    b.now.program.refuses();
    await b.asks(ROWAN);
    await b.ends();
    expect(b.told).toEqual([]);
  });

  test("of two askers in two turns, each is told by the end of its own", async () => {
    const b = await bench(NONE);
    await b.asks(ROWAN);
    await b.runs();
    await b.asks(SORREL);
    await b.ends();
    const first = [b.heard(ROWAN), b.heard(SORREL)];
    await b.runs();
    await b.ends();
    expect([first, [b.heard(ROWAN), b.heard(SORREL)]]).toEqual([
      [1, 0],
      [1, 1],
    ]);
  });

  test("an asker with mail in two turns is told by the end of each", async () => {
    const b = await bench(NONE);
    await b.asks(ROWAN);
    await b.runs();
    await b.asks(ROWAN);
    await b.ends();
    const first = b.heard(ROWAN);
    await b.runs();
    await b.ends();
    expect([first, b.heard(ROWAN)]).toEqual([1, 2]);
  });

  test("a set proposed in an earlier turn, which ended on a question to the person, is not given as what came of later mail", async () => {
    const b = await bench(NONE);
    await b.begins({ kind: "person" });
    await b.now.followers.proposed(KEEPER, HOME, SET, false);
    b.asking.add(KEEPER);
    await b.ends();
    b.asking.delete(KEEPER);
    await b.asks(ROWAN);
    await b.runs();
    await b.ends();
    expect(
      b.told.filter(([to]) => to === ROWAN).map(([, words]) => words),
    ).toEqual([unproposedWords(KEEPER, ROWAN, "none")]);
  });

  test("an answer and a refusal are remembered over a restart", async () => {
    const answered = await bench(NONE);
    const refused = await bench(NONE);
    for (const b of [answered, refused]) {
      await b.asks(ROWAN);
      await b.runs();
    }
    await answered.now.followers.answered(KEEPER, ROWAN);
    await refused.now.followers.refused(KEEPER, "the map names a banned model");
    for (const b of [answered, refused]) {
      await b.restarts();
      await b.runs();
      await b.ends();
    }
    expect([
      answered.told,
      refused.told.find(([to]) => to === HOME)?.[1].includes("banned"),
    ]).toEqual([[], true]);
  });
});
