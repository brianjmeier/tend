import { describe, expect, test } from "bun:test";
import {
  PERSON,
  RoleId,
  TendyId,
  type Answer,
  type At,
} from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { openWriter } from "../state/index";
import { homeUnreachedWords, type WokeOut } from "../tendies/index";
import type { Awoke, Snoozed } from "../tendies/snoozes";
import {
  backInWords,
  lapsedWords,
  snoozesOn,
  staysWords,
  wokeFyi,
} from "./index";

const MINUTE_MS = 60_000;
const G = TendyId.spelled("t-g");
const M = TendyId.spelled("t-m");
const DUE: Snoozed = {
  id: "s-1",
  until: new Date(FAKE_START + MINUTE_MS).toISOString() as At,
  at: new Date(FAKE_START).toISOString() as At,
  by: PERSON,
  why: "",
  place: { parent: M, earlier: [], above: [] },
};

const flushed = async (): Promise<void> => {
  for (let turn = 0; turn < 50; turn += 1) await Promise.resolve();
};

describe("a garden whose wake is refused", () => {
  test("is tried again every few minutes, not again and again at once, and each refusal is reported once", async () => {
    const fake = fakeWorld(FAKE_START);
    const opened = await openWriter(
      fake.world,
      "/under/state",
      "the snoozes test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const tried: number[] = [];
    const reported: string[] = [];
    const snoozer = snoozesOn({
      clock: fake.clock,
      ids: fake.world.ids,
      writer: opened.writer,
      roster: {
        snoozes: () => new Map([[G, DUE]]),
        backyard: () => null,
        keptRefusal: () => null,
        snoozeInto: async () => ({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "not in this test" },
        }),
        wakeOut: async (): Promise<WokeOut> => {
          tried.push(fake.clock.now());
          return {
            kind: "refused",
            refusal: {
              kind: { kind: "unreachable" },
              why: homeUnreachedWords("Greenhouse"),
            },
          };
        },
        woken: () => [],
        wokenTold: async () => {},
        backyardTakes: async () => done("role", RoleId.spelled("gardener")),
      },
      joined: () => ({ entries: [] }),
      named: (tendy) => tendy,
      hasEnded: () => false,
      safetyMoves: () => null,
      asks: () => [],
      show: async () => done("shown", null),
      grownAbove: () => [],
      zone: () => "UTC",
      role: () => RoleId.spelled("gardener"),
      fyi: async () => done("told", null),
      mail: async () => done("mailed", null),
      own: () => {},
      proposed: () => {},
      woke: () => {},
      report: (what, error) =>
        void reported.push(
          `${what}: ${error instanceof Error ? error.message : String(error)}`,
        ),
    });
    const life = new AbortController();
    const following = snoozer.follow(life.signal);
    for (let step = 0; step < 12; step += 1) {
      await flushed();
      fake.clock.advance(MINUTE_MS);
    }
    await flushed();
    life.abort();
    await following;
    await opened.writer.close();
    expect(tried.map((at) => (at - FAKE_START) / MINUTE_MS)).toEqual([
      1, 6, 11,
    ]);
    expect(reported).toEqual(
      Array.from(
        { length: 3 },
        () => `waking t-g at its time: ${homeUnreachedWords("Greenhouse")}`,
      ),
    );
  });
});

const T = TendyId.spelled("t-t");
const BUILDER = RoleId.spelled("builder");
const entry = (
  id: TendyId,
  name: string,
  parent: TendyId | null,
): RosterEntry => ({
  id,
  name,
  role: BUILDER,
  parent,
  machine: "local" as never,
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
  snooze: { kind: "awake" },
});
const ROSTER = {
  entries: [entry(M, "Moss", null), entry(T, "Tansy", M), entry(G, "Shed", M)],
};
const IN_AN_HOUR = {
  kind: "at",
  at: new Date(FAKE_START + 60 * MINUTE_MS).toISOString() as At,
} as const;

const proposing = async (
  mailed: (to: TendyId, body: string) => Promise<Answer> = async () =>
    done("mailed", null),
) => {
  const fake = fakeWorld(FAKE_START);
  const opened = await openWriter(
    fake.world,
    "/under/state",
    "the snoozes test",
  );
  if (opened.kind !== "opened") throw new Error(opened.kind);
  const snoozes = new Map<TendyId, Snoozed>();
  const told: string[] = [];
  const snoozer = snoozesOn({
    clock: fake.clock,
    ids: fake.world.ids,
    writer: opened.writer,
    roster: {
      snoozes: () => snoozes,
      backyard: () => null,
      keptRefusal: () => null,
      snoozeInto: async (asked) => {
        const one: Snoozed = {
          ...DUE,
          until: asked.until,
          at: new Date(fake.clock.now()).toISOString() as At,
          by: asked.by,
        };
        snoozes.set(asked.garden, one);
        return { kind: "snoozed", snoozed: one };
      },
      wakeOut: async (garden, told): Promise<WokeOut> => {
        const one = snoozes.get(garden);
        snoozes.delete(garden);
        return one === undefined
          ? { kind: "awake" }
          : {
              kind: "woken",
              woken: {
                grown: garden,
                id: one.id,
                until: one.until,
                woke: one.until,
                parent: M,
                after: null,
                grewIn: M,
                ...told(one),
              },
            };
      },
      woken: () => [],
      wokenTold: async () => {},
      backyardTakes: async () => done("role", RoleId.spelled("gardener")),
    },
    joined: () => ROSTER,
    named: (tendy) => tendy,
    hasEnded: () => false,
    safetyMoves: () => null,
    asks: () => [],
    show: async () => done("shown", null),
    grownAbove: () => [],
    zone: () => "UTC",
    role: () => RoleId.spelled("gardener"),
    fyi: async (to, body): Promise<Answer> => {
      told.push(`fyi ${to}: ${body}`);
      return done("told", null);
    },
    mail: async (to, body): Promise<Answer> => {
      told.push(`mail ${to}: ${body}`);
      return mailed(to, body);
    },
    own: (_what, work) => {
      void work(new AbortController().signal).catch((error: unknown) =>
        told.push(`failed ${String(error)}`),
      );
    },
    proposed: () => {},
    woke: (tendy) => void told.push(`woke ${tendy}`),
    report: () => {},
  });
  const life = new AbortController();
  const following = snoozer.follow(life.signal);
  const passHour = async (): Promise<void> => {
    for (let step = 0; step < 61; step += 1) {
      await flushed();
      fake.clock.advance(MINUTE_MS);
    }
    await flushed();
  };
  const stop = async (): Promise<void> => {
    life.abort();
    await following;
    await opened.writer.close();
  };
  const proposed = await snoozer.act(
    { of: G, until: IN_AN_HOUR, why: "" },
    { kind: "tendy", tendy: T },
    "anyoneElse",
  );
  return { snoozer, snoozes, told, passHour, stop, proposed };
};

describe("a Tendy's snooze proposal whose time passes", () => {
  test("hidden because the person snoozed the garden meanwhile, it leaves at its time without telling its Tendy that nothing was snoozed", async () => {
    const { snoozer, snoozes, told, passHour, stop, proposed } =
      await proposing();
    snoozes.set(G, {
      ...DUE,
      until: new Date(FAKE_START + 600 * MINUTE_MS).toISOString() as At,
      at: new Date(FAKE_START + MINUTE_MS).toISOString() as At,
    });
    await passHour();
    snoozes.clear();
    const left = await snoozer.proposals(T);
    await stop();
    expect([proposed.kind, left.length, told]).toEqual(["done", 0, []]);
  });

  test("a Snooze pressed on its card as the time passes is refused in the person's words, and its Tendy hears once that it lapsed, by mail that wakes it", async () => {
    const { snoozer, told, passHour, stop } = await proposing();
    const [card] = await snoozer.proposals(T);
    await passHour();
    const late = await card!.decide(true, [], "");
    await stop();
    expect(late).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: "10:00 has passed: a snooze ends after now",
      },
    });
    expect(told).toEqual([`mail t-t: ${lapsedWords("Shed", "10:00")}`]);
  });

  test("one the person overtook by snoozing the garden and waking it again leaves quietly: no card comes back, and no lapse is mailed", async () => {
    const { snoozer, told, passHour, stop } = await proposing();
    const snoozed = await snoozer.act(
      {
        of: G,
        until: {
          kind: "at",
          at: new Date(FAKE_START + 600 * MINUTE_MS).toISOString() as At,
        },
        why: "",
      },
      PERSON,
      "personHere",
    );
    const woken = await snoozer.act(
      { of: G, until: { kind: "awake" }, why: "" },
      PERSON,
      "personHere",
    );
    await passHour();
    const left = await snoozer.proposals(T);
    await stop();
    expect([
      snoozed.kind,
      woken.kind,
      left.length,
      told.filter((one) => one.startsWith("mail")),
    ]).toEqual(["done", "done", 0, []]);
  });

  test("a lapse mailed to a Tendy that is slow to wake holds up no press: the late Snooze answers before the mail is delivered", async () => {
    const delivered = Promise.withResolvers<Answer>();
    const { snoozer, told, passHour, stop } = await proposing(
      () => delivered.promise,
    );
    const [card] = await snoozer.proposals(T);
    await passHour();
    let answered = false;
    const late = card!.decide(true, [], "").then(() => {
      answered = true;
    });
    await flushed();
    const before = answered;
    delivered.resolve(done("mailed", null));
    await late;
    await stop();
    expect([before, told]).toEqual([
      true,
      [`mail t-t: ${lapsedWords("Shed", "10:00")}`],
    ]);
  });
});

describe("a garden that wakes tells finishing each Tendy in it", () => {
  test("a Tendy's own proposal snoozes nothing, so nothing wakes; the person's snooze wakes the garden's Tendies at its time", async () => {
    const { snoozer, told, passHour, stop } = await proposing();
    await passHour();
    const proposedOnly = told.filter((one) => one.startsWith("woke"));
    const snoozed = await snoozer.act(
      {
        of: G,
        until: {
          kind: "at",
          at: new Date(FAKE_START + 120 * MINUTE_MS).toISOString() as At,
        },
        why: "",
      },
      PERSON,
      "personHere",
    );
    const beforeTime = told.filter((one) => one.startsWith("woke"));
    await passHour();
    await stop();
    expect([
      proposedOnly,
      snoozed.kind,
      beforeTime,
      told.filter((one) => one.startsWith("woke")),
    ]).toEqual([[], "done", [], [`woke ${G}`]]);
  });
});

describe("a garden whose time comes while the garden it grew in is not listed", () => {
  test("stays snoozed, and the Backyard tells the person once why and how to wake it", async () => {
    const fake = fakeWorld(FAKE_START);
    const opened = await openWriter(
      fake.world,
      "/under/state",
      "the snoozes test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const by: string[] = [];
    const shown: (readonly [TendyId, string, string])[] = [];
    const snoozer = snoozesOn({
      clock: fake.clock,
      ids: fake.world.ids,
      writer: opened.writer,
      roster: {
        snoozes: () => new Map([[G, DUE]]),
        backyard: () => T,
        keptRefusal: () => null,
        snoozeInto: async () => ({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "not in this test" },
        }),
        wakeOut: async (_garden, _told, wakes): Promise<WokeOut> => {
          by.push(wakes);
          return { kind: "unheard", into: M };
        },
        woken: () => [],
        wokenTold: async () => {},
        backyardTakes: async () => done("role", RoleId.spelled("gardener")),
      },
      joined: () => ROSTER,
      named: (tendy) => tendy,
      hasEnded: () => false,
      safetyMoves: () => null,
      asks: () => [],
      show: async (tendy, look) => {
        shown.push([tendy, look.what, look.context]);
        return done("raised", null);
      },
      grownAbove: () => [],
      zone: () => "UTC",
      role: () => RoleId.spelled("gardener"),
      fyi: async () => done("told", null),
      mail: async () => done("mailed", null),
      own: () => {},
      proposed: () => {},
      woke: () => {},
      report: () => {},
    });
    const life = new AbortController();
    const following = snoozer.follow(life.signal);
    for (let step = 0; step < 12; step += 1) {
      await flushed();
      fake.clock.advance(MINUTE_MS);
    }
    await flushed();
    life.abort();
    await following;
    await opened.writer.close();
    expect(by).toEqual(["anyoneElse", "anyoneElse", "anyoneElse"]);
    expect(shown).toEqual([
      [T, "Shed did not wake at 9:01.", staysWords("Shed", "Home")],
    ]);
  });
});

describe("a garden the person wakes past its time", () => {
  test("its notice says where it went back to and leaves out the late line, as the Tendies' fyi does", async () => {
    const fake = fakeWorld(FAKE_START);
    const opened = await openWriter(
      fake.world,
      "/under/state",
      "the snoozes test",
    );
    if (opened.kind !== "opened") throw new Error(opened.kind);
    const snoozes = new Map<TendyId, Snoozed>([[G, DUE]]);
    const owed: Awoke[] = [];
    const said: string[] = [];
    const snoozer = snoozesOn({
      clock: fake.clock,
      ids: fake.world.ids,
      writer: opened.writer,
      roster: {
        snoozes: () => snoozes,
        backyard: () => null,
        keptRefusal: () => null,
        snoozeInto: async () => ({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "not in this test" },
        }),
        wakeOut: async (garden, told): Promise<WokeOut> => {
          snoozes.delete(garden);
          const woke: Awoke = {
            grown: garden,
            id: DUE.id,
            until: DUE.until,
            woke: new Date(fake.clock.now()).toISOString() as At,
            parent: M,
            after: null,
            grewIn: M,
            ...told(DUE),
          };
          owed.push(woke);
          return { kind: "woken", woken: woke };
        },
        woken: () => owed,
        wokenTold: async (id) =>
          void owed.splice(
            owed.findIndex((one) => one.id === id),
            1,
          ),
        backyardTakes: async () => done("role", RoleId.spelled("gardener")),
      },
      joined: () => ROSTER,
      named: (tendy) => tendy,
      hasEnded: () => false,
      safetyMoves: () => null,
      asks: () => [],
      show: async (_tendy, look) => {
        said.push(`notice: ${look.context}`);
        return done("raised", null);
      },
      grownAbove: () => [],
      zone: () => "UTC",
      role: () => RoleId.spelled("gardener"),
      fyi: async (_to, body) => {
        said.push(`fyi: ${body}`);
        return done("told", null);
      },
      mail: async () => done("mailed", null),
      own: () => {},
      proposed: () => {},
      woke: () => {},
      report: () => {},
    });
    fake.clock.advance(30 * MINUTE_MS);
    const woken = await snoozer.act(
      { of: G, until: { kind: "awake" }, why: "" },
      PERSON,
      "personHere",
    );
    await opened.writer.close();
    expect(woken.kind).toBe("done");
    expect(said).toEqual([
      `fyi: ${wokeFyi("Shed", "Home")}`,
      `notice: ${backInWords("Home", null)}`,
    ]);
  });
});
