import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type GateAnswer,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { lineOf } from "../test-support/commands-line";
import type { Running } from "./running";
import { CALLED_FOR_MS, commandTurns, HELD_AT_MOST_MS } from "./turns";

const FERN = TendyId.spelled("t-fern");
const MOSS = TendyId.spelled("t-moss");
const SORREL = TendyId.spelled("t-sorrel");
const LEADS = new Map([
  [FERN, 100],
  [MOSS, 200],
  [SORREL, 300],
]);

const flushed = async (): Promise<void> => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

const machine = (most: number, line = lineOf(most)) => {
  const clock = manualClock(FAKE_START);
  const ends = new AbortController();
  const told: string[] = [];
  const reported: string[] = [];
  const living = new Set<string>([FERN, MOSS, SORREL]);
  // Each command that runs, with the share of a core it uses.
  let commands: {
    readonly pid: number;
    readonly of: TendyId;
    readonly parent: number | null;
    readonly cores: number;
    readonly since: number;
    readonly was: number;
  }[] = [];
  let pid = 1_000;
  let holds = true;
  let sees: boolean | "never answers" = true;
  const listed = (): readonly Running[] => [
    ...[...LEADS.values()].map((lead) => ({
      pid: lead,
      parent: 1,
      used: clock.monotonic() / 100,
    })),
    ...commands.map((one) => ({
      pid: one.pid,
      parent: one.parent ?? LEADS.get(one.of)!,
      used: one.was + ((clock.monotonic() - one.since) / 1_000) * one.cores,
    })),
  ];
  const turns = commandTurns({
    clock,
    client: line.client,
    running: async () => {
      if (sees === "never answers") await new Promise(() => {});
      if (!sees) throw new Error("ps is not here");
      return listed();
    },
    programs: () => new Map([...LEADS].map(([tendy, lead]) => [tendy, [lead]])),
    living: (owner) => (living.has(owner) ? (owner as TendyId) : null),
    holds: async () => holds,
    mostAtOnce: async () => most,
    waits: async (tendy) => {
      told.push(`${tendy} waits`);
    },
    waitsNoMore: async (tendy, words) => {
      told.push(
        words === null ? `${tendy} waits no more` : `${tendy}: ${words}`,
      );
    },
    report: (what) => reported.push(what),
  });
  void turns.keep(ends.signal);
  const passes = async (ms: number): Promise<void> => {
    for (let left = ms; left > 0; left -= 500) {
      clock.advance(Math.min(500, left));
      await flushed();
    }
  };
  const asks = (tendy: TendyId, command: string, signal = ends.signal) => {
    const asked: { answer: GateAnswer | null } = { answer: null };
    void turns.take(tendy, command, signal).then((answer) => {
      asked.answer = answer;
    });
    return asked;
  };
  const starts = (
    of: TendyId,
    cores = 2,
    parent: number | null = null,
  ): number => {
    pid += 1;
    commands.push({
      pid,
      of,
      parent,
      cores,
      since: clock.monotonic(),
      was: 0,
    });
    return pid;
  };
  return {
    line,
    told,
    reported,
    passes,
    asks,
    starts,
    runs: async (of: TendyId, command: string, cores = 2) => {
      const asked = asks(of, command);
      await passes(500);
      expect(asked.answer).toEqual({ kind: "allow" });
      return starts(of, cores);
    },
    holds: (now: boolean) => {
      holds = now;
    },
    sees: (now: boolean | "never answers") => {
      sees = now;
    },
    uses: (which: number, cores: number) => {
      const one = commands.find((each) => each.pid === which)!;
      const was = ((clock.monotonic() - one.since) / 1_000) * one.cores;
      commands = commands.map((each) =>
        each === one
          ? { ...one, cores, since: clock.monotonic(), was: one.was + was }
          : each,
      );
    },
    stops: (which: number) => {
      commands = commands.filter((one) => one.pid !== which);
    },
    ends: (tendy: string) => living.delete(tendy),
    close: () => ends.abort(),
  };
};

const BUILD = "bun run build";
const refusal = (words: string): GateAnswer => ({
  kind: "refuse",
  reason: expect.stringContaining(words) as unknown as string,
});

describe("a heavy command", () => {
  test("waits until one that runs has ended, and a light one never waits", async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    const second = m.asks(MOSS, "cd web && bun test");
    const light = m.asks(MOSS, "git status");
    await m.passes(20_000);
    const held = [second.answer, light.answer, m.line.stands()];
    m.stops(first);
    await m.passes(7_000);
    m.close();
    expect(held).toEqual([null, { kind: "allow" }, [BUILD, "bun test waits"]]);
    expect(second.answer).toEqual({ kind: "allow" });
    expect(m.line.stands()).toEqual(["bun test"]);
  });

  test("that waited too long is refused with its place in line, and its Tendy is told once it is its turn", async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    const second = m.asks(MOSS, "bun test");
    await m.passes(HELD_AT_MOST_MS + 2_000);
    const refused = second.answer;
    const before = [...m.told];
    m.stops(first);
    await m.passes(11_000);
    const after = m.told.slice(1);
    const again = m.asks(MOSS, "bun test");
    await m.passes(500);
    m.close();
    expect(refused).toEqual(refusal("It is number 1 in line"));
    expect(before).toEqual([`${MOSS} waits`]);
    expect(after).toEqual([
      expect.stringContaining(`${MOSS}: It is your turn: run \`bun test\` now`),
    ]);
    expect(again.answer).toEqual({ kind: "allow" });
  });

  test("whose Tendy does not come when it is called gives its place to the next", async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    m.asks(MOSS, "bun test");
    await m.passes(HELD_AT_MOST_MS + 2_000);
    m.stops(first);
    await m.passes(11_000);
    const third = m.asks(SORREL, "tsc");
    await m.passes(20_000);
    const meanwhile = third.answer;
    await m.passes(CALLED_FOR_MS);
    m.close();
    expect(meanwhile).toBeNull();
    expect(m.told.at(-1)).toContain(`${SORREL}: It is your turn: run \`tsc\``);
  });

  test("runs after the same Tendy's own one, also when the machine has room", async () => {
    const m = machine(3);
    const first = await m.runs(FERN, BUILD);
    const second = m.asks(FERN, "bun test");
    await m.passes(20_000);
    const held = second.answer;
    m.stops(first);
    await m.passes(4_000);
    m.starts(FERN);
    const third = m.asks(FERN, "tsc");
    await m.passes(HELD_AT_MOST_MS + 4_000);
    m.close();
    expect(held).toBeNull();
    expect(second.answer).toEqual({ kind: "allow" });
    expect(third.answer).toEqual(refusal("Your `bun test` still runs"));
  });

  test("keeps one slot while a line runs one after the other", async () => {
    const m = machine(1);
    const shell = await m.runs(FERN, "bun run lint && bun run build", 0);
    const lint = m.starts(FERN, 2, shell);
    await m.passes(30_000);
    m.stops(lint);
    await m.passes(6_000);
    m.starts(FERN, 2, shell);
    await m.passes(30_000);
    m.close();
    expect(m.line.stands()).toEqual(["bun run lint && bun run build"]);
  });
});

describe("a slot is given back", () => {
  test("when a command ended before anyone saw it run", async () => {
    const m = machine(1);
    m.asks(FERN, "tsc");
    await m.passes(500);
    const held = m.line.stands();
    await m.passes(16_000);
    m.close();
    expect([held, m.line.stands()]).toEqual([["tsc"], []]);
  });

  test("by a command that sits there without working, and not by one that works", async () => {
    const m = machine(2);
    await m.runs(FERN, "tsc --watch", 0.01);
    await m.runs(MOSS, "bun test", 1);
    await m.passes(3 * 60_000);
    m.close();
    expect(m.line.stands()).toEqual(["bun test"]);
  });

  test.each([0.02, 0.6, 3])(
    "when it ended, whatever its Tendy started later that uses %p of a core",
    async (cores) => {
      const m = machine(3);
      const build = await m.runs(FERN, BUILD);
      await m.passes(6_000);
      m.starts(FERN, cores);
      await m.passes(6_000);
      m.stops(build);
      await m.passes(6_000);
      const next = m.asks(FERN, "bun test");
      await m.passes(1_000);
      m.close();
      expect(next.answer).toEqual({ kind: "allow" });
    },
  );

  test("not by one that is made of many short programs", async () => {
    const m = machine(1);
    const shell = await m.runs(FERN, "make", 0);
    for (let step = 0; step < 50; step += 1) {
      const one = m.starts(FERN, 0.1, shell);
      await m.passes(5_000);
      m.stops(one);
    }
    m.close();
    expect(m.line.stands()).toEqual(["make"]);
  });

  test("not by one whose work is done outside it", async () => {
    const m = machine(1);
    await m.runs(FERN, "docker build .", 0);
    await m.passes(14 * 60_000);
    m.close();
    expect(m.line.stands()).toEqual(["docker build ."]);
  });

  test("by a server that a line goes on to run and that starts a program now and then", async () => {
    const m = machine(1);
    const shell = await m.runs(FERN, "bun run build && bun run start", 2);
    await m.passes(20_000);
    m.uses(shell, 0.02);
    for (let minute = 0; minute < 5; minute += 1) {
      m.stops(m.starts(FERN, 0, shell));
      const one = m.starts(FERN, 0, shell);
      await m.passes(6_000);
      m.stops(one);
      await m.passes(54_000);
    }
    m.close();
    expect(m.line.stands()).toEqual([]);
  });

  test.each([
    ["docker build . && docker run web", 0, 16],
    ["bun run build && bun run start", 0.9, 31],
  ])(
    "by %j, which uses %p of a core, after %p minutes",
    async (line, cores, minutes) => {
      const m = machine(1);
      await m.runs(FERN, line, cores);
      await m.passes((minutes - 2) * 60_000);
      const held = m.line.stands().length;
      await m.passes(3 * 60_000);
      m.close();
      expect([held, m.line.stands()]).toEqual([1, []]);
    },
  );

  test("when its Tendy ends, and so is a place in line", async () => {
    const m = machine(1);
    m.stops(await m.runs(FERN, BUILD));
    m.starts(FERN);
    m.asks(MOSS, "bun test");
    await m.passes(HELD_AT_MOST_MS + 2_000);
    const held = m.line.stands();
    m.ends(MOSS);
    await m.passes(6_000);
    m.close();
    expect([held, m.line.stands()]).toEqual([
      [BUILD, "bun test waits"],
      [BUILD],
    ]);
  });

  test("when its Tendy stops the call while it waits", async () => {
    const m = machine(1);
    await m.runs(FERN, BUILD);
    const stop = new AbortController();
    const second = m.asks(MOSS, "bun test", stop.signal);
    await m.passes(5_000);
    stop.abort();
    await m.passes(1_000);
    m.close();
    expect(second.answer).toEqual(refusal("stopped"));
    expect(m.line.stands()).toEqual([BUILD]);
  });
});

describe("a command nobody listed as heavy", () => {
  test("takes the room of one while it fills the machine, and no longer", async () => {
    const m = machine(2);
    const own = m.starts(FERN, 4);
    m.starts(MOSS, 0.2);
    await m.passes(40_000);
    await m.runs(MOSS, "bun test");
    const second = m.asks(SORREL, BUILD);
    await m.passes(10_000);
    const held = second.answer;
    m.stops(own);
    await m.passes(20_000);
    m.close();
    expect([held, second.answer]).toEqual([null, { kind: "allow" }]);
  });

  test("never holds back everyone, nor its own Tendy, and a server that was busy once costs nothing later", async () => {
    const m = machine(1);
    const server = m.starts(FERN, 4);
    await m.passes(40_000);
    const own = m.stops(await m.runs(FERN, BUILD));
    await m.passes(10_000);
    m.uses(server, 0.15);
    await m.passes(60_000);
    m.close();
    expect([own, m.line.stands(), m.told]).toEqual([undefined, [], []]);
  });

  test("costs its own Tendy no place in line when it ends", async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    m.asks(MOSS, "bun test");
    await m.passes(HELD_AT_MOST_MS + 2_000);
    const other = m.starts(MOSS, 4);
    await m.passes(40_000);
    m.stops(other);
    await m.passes(20_000);
    const held = m.line.stands();
    m.stops(first);
    await m.passes(11_000);
    m.close();
    expect(held).toEqual([BUILD, "bun test waits"]);
    expect(m.told.at(-1)).toContain(`${MOSS}: It is your turn`);
  });
});

describe("a Tendy that waits in line", () => {
  const waiting = async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    m.asks(MOSS, "bun test");
    await m.passes(HELD_AT_MOST_MS + 2_000);
    return { m, first };
  };

  test("keeps its place when it asks again and that call is stopped", async () => {
    const { m, first } = await waiting();
    const stop = new AbortController();
    m.asks(MOSS, "bun test", stop.signal);
    await m.passes(3_000);
    stop.abort();
    await m.passes(12_000);
    m.stops(first);
    await m.passes(11_000);
    m.close();
    expect(m.told.at(-1)).toContain(`${MOSS}: It is your turn`);
  });

  test("waits no more once it asks again and is allowed", async () => {
    const { m, first } = await waiting();
    const again = m.asks(MOSS, "bun test");
    m.stops(first);
    await m.passes(8_000);
    m.close();
    expect(again.answer).toEqual({ kind: "allow" });
    expect(m.told).toEqual([`${MOSS} waits`, `${MOSS} waits no more`]);
  });

  test("gets a new place when Leasehold lost its slot", async () => {
    const { m, first } = await waiting();
    m.line.loses(MOSS);
    await m.passes(6_000);
    const again = m.line.stands();
    m.stops(first);
    await m.passes(11_000);
    m.close();
    expect(again).toEqual([BUILD, "bun test waits"]);
    expect(m.told.at(-1)).toContain(`${MOSS}: It is your turn`);
  });

  test("with two commands is called for one after the other", async () => {
    const m = machine(1);
    const first = await m.runs(FERN, BUILD);
    const both = [m.asks(MOSS, "bun test"), m.asks(MOSS, "tsc")];
    await m.passes(HELD_AT_MOST_MS + 2_000);
    m.stops(first);
    await m.passes(11_000);
    const own = await m.runs(MOSS, "bun test");
    await m.passes(10_000);
    m.stops(own);
    await m.passes(11_000);
    m.close();
    expect(both.map((one) => one.answer)).toEqual([
      refusal("`bun test` has not run"),
      refusal("`tsc` has not run"),
    ]);
    expect(m.told).toEqual([
      `${MOSS} waits`,
      expect.stringMatching(
        /run `bun test` now.*writes to you again for `tsc`/,
      ),
      `${MOSS} waits`,
      expect.stringContaining("run `tsc` now"),
    ]);
  });

  test("is not called again for a command it ran in another spelling", async () => {
    const { m, first } = await waiting();
    m.stops(first);
    await m.passes(11_000);
    m.stops(await m.runs(MOSS, "bun test src"));
    await m.passes(20_000);
    m.close();
    expect(m.told).toHaveLength(2);
    expect(m.line.stands()).toEqual([]);
  });

  test("is not called for a command that ran while Leasehold was away", async () => {
    const { m, first } = await waiting();
    m.line.fails(true);
    const again = m.asks(MOSS, "bun test");
    await m.passes(1_000);
    m.line.fails(false);
    m.stops(first);
    await m.passes(20_000);
    m.close();
    expect(again.answer).toEqual({ kind: "allow" });
    expect(m.told).toEqual([`${MOSS} waits`, `${MOSS} waits no more`]);
    expect(m.line.stands()).toEqual([]);
  });

  test("runs its command when Leasehold can make no slot any more", async () => {
    const { m } = await waiting();
    m.line.makesNone();
    await m.passes(6_000);
    const called = m.told.at(-1);
    const again = m.asks(MOSS, "bun test");
    await m.passes(1_000);
    m.close();
    expect(called).toContain(`${MOSS}: It is your turn`);
    expect(again.answer).toEqual({ kind: "allow" });
    expect(m.reported).toEqual(["keeping heavy commands in line"]);
  });
});

test("a command a program asks about twice before it starts is allowed twice", async () => {
  const m = machine(1);
  const both = [m.asks(FERN, BUILD), m.asks(FERN, BUILD)];
  await m.passes(1_000);
  m.close();
  expect(both.map((one) => one.answer)).toEqual([
    { kind: "allow" },
    { kind: "allow" },
  ]);
});

test("of two commands of one Tendy at once, one runs and the other waits", async () => {
  const m = machine(3);
  const both = [m.asks(FERN, BUILD), m.asks(FERN, "bun test")];
  await m.passes(500);
  m.starts(FERN);
  await m.passes(10_000);
  m.close();
  expect(both.map((one) => one.answer)).toEqual([{ kind: "allow" }, null]);
});

test("a call that is stopped lets no other command through", async () => {
  const m = machine(1);
  await m.runs(FERN, BUILD);
  const stop = new AbortController();
  m.asks(FERN, "tsc", stop.signal);
  const other = m.asks(FERN, "bun test");
  await m.passes(3_500);
  stop.abort();
  await m.passes(5_000);
  m.close();
  expect([other.answer, m.reported]).toEqual([null, []]);
});

test("switched off, it lets go of what it holds, calls who waits, and holds nothing", async () => {
  const m = machine(1);
  await m.runs(FERN, BUILD);
  m.asks(MOSS, "bun test");
  await m.passes(HELD_AT_MOST_MS + 2_000);
  const held = m.asks(SORREL, "tsc");
  const own = m.asks(FERN, "tsc");
  await m.passes(5_000);
  const before = [held.answer, own.answer];
  m.holds(false);
  await m.passes(11_000);
  const after = [held.answer, own.answer];
  const next = m.asks(MOSS, "bun test");
  await m.passes(500);
  await m.passes(CALLED_FOR_MS + 11_000);
  m.close();
  expect(before).toEqual([null, null]);
  expect([...after, next.answer]).toEqual([
    { kind: "allow" },
    { kind: "allow" },
    { kind: "allow" },
  ]);
  expect(m.told).toEqual([
    `${MOSS} waits`,
    expect.stringContaining(`${MOSS}: It is your turn`),
  ]);
  expect(m.line.stands()).toEqual([]);
});

test("nothing is held for long when the list of what runs never comes", async () => {
  const m = machine(1);
  m.sees("never answers");
  const asked = [m.asks(FERN, BUILD), m.asks(MOSS, "bun test")];
  await m.passes(12_000);
  m.close();
  expect(asked.map((one) => one.answer)).toEqual([
    { kind: "allow" },
    { kind: "allow" },
  ]);
  expect(m.reported).toEqual(["looking at what the heavy commands do"]);
});

test("nothing is held while Tend cannot see what runs, and the line goes on after", async () => {
  const m = machine(1);
  const first = await m.runs(FERN, BUILD);
  m.asks(MOSS, "bun test");
  await m.passes(HELD_AT_MOST_MS + 2_000);
  m.sees(false);
  await m.passes(6_000);
  const blind = m.asks(SORREL, "tsc");
  await m.passes(1_000);
  m.stops(first);
  m.sees(true);
  await m.passes(CALLED_FOR_MS + 20_000);
  m.close();
  expect(blind.answer).toEqual({ kind: "allow" });
  expect(
    m.told.filter((one) => one.startsWith(`${MOSS}: It is your turn`)),
  ).toHaveLength(1);
  expect(m.reported).toEqual(["looking at what the heavy commands do"]);
  expect(m.line.stands()).toEqual([]);
});

describe("the line", () => {
  test("holds nobody back when it does not work, and says so once", async () => {
    const m = machine(1);
    m.line.fails(true);
    const asked = [m.asks(FERN, BUILD), m.asks(MOSS, BUILD)];
    await m.passes(60_000);
    m.close();
    expect(asked.map((one) => one.answer)).toEqual([
      { kind: "allow" },
      { kind: "allow" },
    ]);
    expect(m.reported).toEqual(["keeping heavy commands in line"]);
  });

  test.each(["at once", "after a release that failed"])(
    "left by a Tend that stopped is emptied %s, and who stood in it is told",
    async (how) => {
      const line = lineOf(1);
      for (const [owner, label] of [
        [FERN, BUILD],
        [MOSS, "bun test"],
      ] as const)
        await line.client(
          "lease",
          {},
          { owner, launch: { workspace: "/", label } },
        );
      if (how !== "at once") line.failsNextRelease();
      const m = machine(1, line);
      await m.passes(12_000);
      m.close();
      expect(line.stands()).toEqual([]);
      expect(m.told).toEqual([
        expect.stringContaining(`${FERN}: Tend started again`),
        expect.stringContaining(`${MOSS}: Tend started again`),
      ]);
    },
  );

  test("drops a place it knows nothing of without a word, once it has run a while", async () => {
    const line = lineOf(0);
    const m = machine(0, line);
    await m.passes(1_000);
    await line.client(
      "lease",
      {},
      { owner: MOSS, launch: { workspace: "/", label: "bun test" } },
    );
    await m.passes(11_000);
    m.close();
    expect([line.stands(), m.told]).toEqual([[], []]);
  });
});
