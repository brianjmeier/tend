import { describe, expect, test } from "bun:test";

import {
  TEND_HAND,
  TendyId,
  type Hand,
} from "../../../../packages/protocol/src/index";
import {
  contextFact,
  costFact,
  modelFact,
} from "../../../../packages/programs/src/facts";
import {
  askedId,
  NONE,
  WindowName,
  type Capabilities,
  type ProgramEvent,
} from "../../../../packages/programs/src/index";
import type { Clock, Random } from "../../../../packages/world/src/index";
import {
  FAKE_START,
  fakeWorld,
  seededRandom,
} from "../../../../packages/world/src/fake";
import { eachChange, pulse } from "../serve/pulse";
import { PACED_ROWS_MS, STALL_SILENCE_MS } from "./index";
import {
  nextItem,
  ON_FAKE,
  saying,
  settle,
  spoken,
  talking,
  used,
} from "./test-support/busy";

const BUILDER = TendyId.spelled("t-builder");
const OTHER = TendyId.spelled("t-other");
const PERSON: Hand = { kind: "person" };
const PEER: Hand = { kind: "tendy", tendy: TendyId.spelled("t-peer") };
const SEED = 20261227n;
const STEERS: Capabilities = { ...NONE, steer: true, compact: true };

const bench = async (can: Capabilities) => {
  const fake = fakeWorld(FAKE_START);
  const armed = new Set<unknown>();
  let everArmed = 0;
  const clock: Clock = {
    now: () => fake.world.clock.now(),
    monotonic: () => fake.world.clock.monotonic(),
    zone: () => fake.world.clock.zone(),
    setTimeout: (callback, delayMs) => {
      const handle = fake.world.clock.setTimeout(() => {
        armed.delete(handle);
        callback();
      }, delayMs);
      if (delayMs === PACED_ROWS_MS) {
        armed.add(handle);
        everArmed += 1;
      }
      return handle;
    },
    clearTimeout: (handle) => {
      armed.delete(handle);
      fake.world.clock.clearTimeout(handle);
    },
  };
  const following = new AbortController();
  const changes = pulse();
  let full = false;
  const talks = talking({ ...fake.world, clock }, changes.touch, () => full);
  const { kept } = talks;
  const { conversation, feed } = await talks.open(BUILDER, can);
  const listed = (): string =>
    JSON.stringify({
      state: conversation.state(),
      said: kept.said(BUILDER),
      edge: kept.edge(BUILDER),
      facts: kept.facts(BUILDER, ON_FAKE),
      widgets: kept.widgets(BUILDER),
      warning: kept.warning(BUILDER),
      usage: kept.usage(ON_FAKE),
      offers: conversation.offers(),
      background: conversation.background(),
      pace: conversation.pace(),
    });
  let held = "";
  void eachChange(
    changes,
    clock,
    async () => {
      held = listed();
    },
    following.signal,
  );
  await settle();
  return {
    kept,
    conversation,
    feed,
    open: talks.open,
    listed,
    held: () => held,
    touches: changes.sequence,
    timers: () => armed.size,
    everArmed: () => everArmed,
    now: () => clock.now(),
    pass: async (ms: number): Promise<void> => {
      fake.clock.advance(ms);
      await settle();
    },
    fill: (now: boolean): void => {
      full = now;
    },
    silentRows: async (): Promise<number> =>
      (await talks.kinds(BUILDER)).filter(
        (kind) => kind === "thinking" || kind === "tool",
      ).length,
    stop: () => {
      following.abort();
      talks.stop();
    },
  };
};

const atWork = async () => {
  const b = await bench(NONE);
  await b.conversation.deliver(saying(PERSON, "tidy"));
  await b.feed([{ kind: "turn-started" }]);
  return b;
};

const facts = (tokens: number): ProgramEvent => ({
  kind: "facts",
  facts: [modelFact("model-one"), contextFact(tokens, 200_000), costFact(1)],
});

describe("thinking and tool rows wake whoever follows the lists once in a while", () => {
  test("a burst of them from two Tendies wakes once in each span, and the live stream has every row", async () => {
    const b = await atWork();
    const other = await b.open(OTHER, NONE);
    const before = b.touches();
    const each = PACED_ROWS_MS / 10;
    const wakes: number[] = [];
    for (let span = 0; span < 3; span += 1) {
      for (let one = 0; one < 10; one += 1) {
        await b.feed([...spoken("thinking", `step ${one}`), ...used("Read")]);
        await other.feed(used("Bash"));
        await b.pass(each);
      }
      wakes.push(b.touches() - before);
    }
    const rows = await b.silentRows();
    b.stop();
    expect([wakes, rows]).toEqual([[1, 2, 3], 60]);
  });

  test("words, or any other change, wake at once and make the wake that was owed unnecessary", async () => {
    const b = await atWork();
    await b.feed(used("Read"));
    await b.pass(PACED_ROWS_MS - 1);
    const before = b.touches();
    await b.feed(spoken("message", "tidied"));
    const said = [b.touches() - before, b.timers()];
    await b.pass(3 * PACED_ROWS_MS);
    const after = b.touches() - before;
    b.stop();
    expect([said, after]).toEqual([[1, 0], 1]);
  });

  test("a turn's edge wakes at once by itself, as the lists show when a Tendy was last at work", async () => {
    const b = await bench(NONE);
    const before = b.touches();
    await b.kept.marked(BUILDER, "ended");
    const after = b.touches();
    b.stop();
    expect(after - before).toBe(1);
  });

  test("no timer is armed before the first row, one is while a wake is owed, and none is left once it came or the daemon stops, nor by the row of a tool that stop cut off", async () => {
    const b = await atWork();
    const timers = [b.timers()];
    await b.feed(used("Read"));
    await b.feed(used("Bash"));
    timers.push(b.timers());
    await b.pass(PACED_ROWS_MS);
    timers.push(b.timers());
    const quiet = b.touches();
    await b.pass(10 * PACED_ROWS_MS);
    const idle = b.touches() - quiet;
    await b.feed(used("Read"));
    timers.push(b.timers());
    await b.feed([
      {
        kind: "item-opened",
        item: nextItem(),
        what: { kind: "tool", tool: "Bash" },
      },
    ]);
    const rows = await b.silentRows();
    b.stop();
    timers.push(b.timers());
    const armed = b.everArmed();
    await b.conversation.rest(TEND_HAND);
    const late = (await b.silentRows()) - rows;
    expect([timers, idle, late, b.everArmed() - armed]).toEqual([
      [0, 1, 0, 1, 0],
      0,
      1,
      0,
    ]);
  });

  test("in a long turn with no words, the context, the limits, the commands and the widgets are told as they change", async () => {
    const b = await atWork();
    const told: boolean[] = [];
    const changes: readonly ProgramEvent[] = [
      facts(20_000),
      facts(40_000),
      {
        kind: "limit-warning",
        window: WindowName.spelled("weekly"),
        utilization: 0.9,
        resets: null,
      },
      { kind: "commands", commands: [] },
      { kind: "widget", key: "plan", placement: "above", lines: ["one left"] },
      { kind: "background", work: "running" },
    ];
    for (const change of changes) {
      await b.feed(used("Bash"));
      const before = b.touches();
      await b.feed([change]);
      told.push(b.touches() > before && b.held() === b.listed());
    }
    b.stop();
    expect(told).toEqual(changes.map(() => true));
  });
});

const drawing = (random: Random) => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return {
    below,
    pick: <T>(from: readonly T[]): T => from[below(from.length)]!,
  };
};

describe("over drawn runs of rows, turns, questions, usage and stops", () => {
  for (const can of [NONE, STEERS])
    test(`whoever follows is never longer behind a silent row than the span, and then holds what a fresh read gives, ${can.steer ? "steering" : "queueing"}`, async () => {
      const draw = drawing(seededRandom(SEED));
      const wrong: unknown[] = [];
      let owedSteps = 0;
      for (let run = 0; run < 25; run += 1) {
        const b = await bench(can);
        const steps: string[] = [];
        const does: Readonly<Record<string, () => Promise<unknown>>> = {
          starts: () => b.feed([{ kind: "turn-started" }]),
          ends: () => b.feed([{ kind: "turn-ended" }]),
          thinks: () => b.feed(spoken("thinking", "hm")),
          uses: () => b.feed(used(draw.pick(["Read", "Bash", "Edit"]))),
          usesTwo: () => b.feed([...used("Read"), ...used("Bash")]),
          says: () => b.feed(spoken("message", `words ${draw.below(9)}`)),
          opens: () =>
            b.feed([
              {
                kind: "item-opened",
                item: nextItem(),
                what: { kind: "tool", tool: "Bash" },
              },
            ]),
          facts: () => b.feed([facts(draw.below(200_000))]),
          warns: () =>
            b.feed([
              {
                kind: "limit-warning",
                window: WindowName.spelled("weekly"),
                utilization: draw.below(100) / 100,
                resets: "2026-12-28T00:00:00.000Z",
              },
            ]),
          widget: () =>
            b.feed([
              {
                kind: "widget",
                key: "plan",
                placement: "above",
                lines: draw.below(3) === 0 ? null : [`${draw.below(9)} left`],
              },
            ]),
          background: () =>
            b.feed([
              { kind: "background", work: draw.pick(["running", "none"]) },
            ]),
          asks: () =>
            b.feed([
              {
                kind: "asked",
                asked: {
                  id: askedId(`ask-${draw.below(9)}`),
                  title: "Go on?",
                  questions: [],
                  deadlineMs: null,
                },
              },
            ]),
          compacts: () => b.feed([{ kind: "compacting" }]),
          compacted: () => b.feed([{ kind: "context-reset", summary: null }]),
          person: () =>
            b.conversation.deliver(saying(PERSON, `p-${steps.length}`)),
          mail: () => b.conversation.deliver(saying(PEER, `m-${steps.length}`)),
          stops: () => b.conversation.stop(draw.pick([PERSON, TEND_HAND])),
          resumes: () => b.conversation.resume(PERSON),
          notes: () => b.conversation.note("a note", null),
          fills: async () => b.fill(draw.below(2) === 0),
          waits: () => b.pass(draw.below(PACED_ROWS_MS)),
          waitsLonger: () => b.pass(PACED_ROWS_MS),
          stalls: () => b.pass(STALL_SILENCE_MS),
        };
        const names = [
          ...Object.keys(does),
          ...Array.from({ length: 12 }, () => draw.pick(["uses", "thinks"])),
        ];
        await does.person!();
        await does.starts!();
        let owedSince: number | null = null;
        for (let step = 0; step < 40; step += 1) {
          const name = draw.pick(names);
          steps.push(name);
          const [touches, rows] = [b.touches(), await b.silentRows()];
          void does[name]!();
          await settle();
          if (b.touches() > touches) owedSince = null;
          else if ((await b.silentRows()) > rows) owedSince ??= b.now();
          if (owedSince !== null) owedSteps += 1;
          if (owedSince !== null && b.now() - owedSince >= PACED_ROWS_MS)
            wrong.push({ run, steps: [...steps], owed: b.now() - owedSince });
          if (draw.below(4) !== 0) continue;
          await b.feed(used("Read"));
          await b.pass(PACED_ROWS_MS);
          owedSince = null;
          if (b.held() !== b.listed())
            wrong.push({
              run,
              steps: [...steps],
              held: b.held(),
              now: b.listed(),
            });
        }
        b.stop();
      }
      expect(wrong).toEqual([]);
      expect(owedSteps).toBeGreaterThan(50);
    });
});
