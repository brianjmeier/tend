import { afterEach, describe, expect, test } from "bun:test";
import type { TendyId } from "../../../packages/protocol/src/index";
import { NONE } from "../../../packages/programs/src/index";
import type { Clock } from "../../../packages/world/src/index";
import { fakeSecretStore } from "./settings/fake";
import {
  buildersInWorld,
  cleanupScratch,
  FAKE_REPO,
  firstData,
  homeOf,
  linkedPairOn,
  listedOn,
  mcpCalled,
  realBuild,
  realRolesCode,
  rpc,
  rpcAnswer,
  SDK,
  scratch,
  shaping,
  startOn,
  startUnder,
  tendyToken,
  unshaped,
  until,
  writtenAtHome,
  type Daemon,
} from "./test-support/compose-harness";
import { codeWithComputer, playedMacApp } from "./test-support/compose-mac";

afterEach(async () => {
  unshaped();
  await cleanupScratch();
});

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** A clock whose long waits end only when the test lets a day go by. */
const daysOn = (clock: Clock) => {
  let ahead = 0;
  const long = new Map<object, { readonly due: number; run(): void }>();
  const now = () => clock.now() + ahead;
  return {
    clock: {
      ...clock,
      now,
      setTimeout: (run: () => void, ms: number) => {
        if (ms < HOUR_MS) return clock.setTimeout(run, ms);
        const handle = {};
        long.set(handle, { due: now() + ms, run });
        return handle;
      },
      clearTimeout: (handle: unknown) => {
        if (!long.delete(handle as object)) clock.clearTimeout(handle);
      },
    },
    aDayPasses: () => {
      ahead += DAY_MS + 1;
      for (const [handle, { due, run }] of [...long])
        if (due <= now() && long.delete(handle)) run();
    },
  };
};

/** The Mac with Home and a linked machine. Two Tendies of one garden, and one on the other machine, wait for the same app. */
const waiting = async () => {
  const code = await codeWithComputer();
  const { inApp } = playedMacApp();
  let aDayPasses = (): void => {};
  shaping.world = (world, machine) => {
    if (machine.kind !== "dialing") return world;
    const days = daysOn(world.clock);
    aDayPasses = days.aDayPasses;
    return { ...inApp(world), clock: days.clock };
  };
  const pair = await linkedPairOn(
    code,
    (under) => realBuild(`${under}/builds`, SDK),
    FAKE_REPO,
    "yolo",
    "dialing",
  );
  const { home } = pair;
  const root = await homeOf(home);
  await writtenAtHome(home, "roles.carry", [
    { role: "builder", toolkit: "computer" },
  ]);
  const looks = async (daemon: Daemon, launch: number): Promise<string> => {
    const answer = await mcpCalled(
      daemon,
      tendyToken(daemon, launch),
      "computer_look",
      { window: 7 },
    );
    return answer?.kind === "refused" ? answer.refusal.why : "done";
  };
  const starts = async (parent: TendyId, machine: string) => {
    const daemon = machine === "local" ? home : pair.far();
    const tendy = await startOn(home, parent, machine, "yolo");
    if (machine !== "local") await listedOn(home, tendy);
    const launch = daemon.program.launches().length - 1;
    return { tendy, looks: () => looks(daemon, launch) };
  };
  const shop = await starts(root, "local");
  const raiser = await starts(shop.tendy, "local");
  const second = await starts(shop.tendy, "local");
  const far = await starts(root, "devbox");
  for (const one of [raiser, second, far])
    expect(await one.looks()).toContain("you get a message when they answer");
  const cards = async () =>
    (await rpcAnswer(home, "asks.list", home.app, {})).filter((one) =>
      one.key?.startsWith("allow "),
    );
  expect(await cards()).toHaveLength(2);
  return {
    pair,
    home,
    cards,
    raiser,
    second,
    far,
    aDayPasses: () => aDayPasses(),
    heard: (daemon: Daemon): string =>
      daemon.program
        .deliveries()
        .map((one) => one.text)
        .join("\n"),
  };
};

const NOT_NOW = 'The person answered Not now about "Notes"';
const ANSWERS = [
  ["Allow", 'The person allowed "Notes" for your garden.'],
  ["Not now", NOT_NOW],
  ["Clear", NOT_NOW],
  ["a day without an answer", NOT_NOW],
] as const;

describe("everyone who waits for an app hears what became of its card", () => {
  test.each(ANSWERS)("%s", async (how, told) => {
    const w = await waiting();
    try {
      if (how === "a day without an answer") w.aDayPasses();
      else
        for (const { id, version } of await w.cards())
          expect(
            (how === "Clear"
              ? await rpc(w.home, "asks.dismiss", w.home.app, { ask: id })
              : await rpc(w.home, "asks.answer", w.home.app, {
                  ask: id,
                  version,
                  replies: [{ kind: "picked", labels: [how], words: "" }],
                })
            ).status,
          ).toBe(200);
      await until(w.cards, (cards) => cards.length === 0);
      for (const daemon of [w.home, w.pair.far()])
        await until(
          async () => w.heard(daemon),
          (words) => words.includes(told),
        );
      // The one whose card it was hears the answer with the card alone.
      expect(w.heard(w.home).split(told)).toHaveLength(2);
    } finally {
      await w.pair.stop();
    }
  });

  test("words of their own, as an older phone could send, count as Not now, reach everyone who waits, and raise no new card", async () => {
    const w = await waiting();
    try {
      const words = "no, never for this one";
      for (const { id, version } of await w.cards())
        expect(
          (
            await rpc(w.home, "asks.answer", w.home.app, {
              ask: id,
              version,
              replies: [{ kind: "words", words }],
            })
          ).status,
        ).toBe(200);
      for (const daemon of [w.home, w.pair.far()])
        await until(
          async () => w.heard(daemon),
          (heard) => heard.includes(NOT_NOW) && heard.includes(words),
        );
      for (const one of [w.raiser, w.second, w.far])
        expect(await one.looks()).toContain("answered Not now");
      expect(await w.cards()).toEqual([]);
    } finally {
      await w.pair.stop();
    }
  });
});

test("a snoozed garden's card is not answered by time before the person could see it, and has a day from the wake", async () => {
  const { inApp } = playedMacApp();
  const daemon = await buildersInWorld(
    await scratch(),
    NONE,
    await realRolesCode(),
    fakeSecretStore(),
    inApp,
  );
  try {
    await writtenAtHome(daemon, "roles.carry", [
      { role: "builder", toolkit: "computer" },
    ]);
    const tendy = await startUnder(daemon, "builder", daemon.home);
    const token = tendyToken(daemon, daemon.program.launches().length - 1);
    const snoozes = async (until: object) =>
      expect(
        await rpcAnswer(daemon, "tendies.snooze", daemon.app, {
          of: tendy,
          until: until as never,
          why: "",
        }),
      ).toMatchObject({ kind: "done" });
    await snoozes({ kind: "preset", preset: "inAWeek" });
    await mcpCalled(daemon, token, "computer_look", { window: 7 });
    const cards = async () =>
      (await rpcAnswer(daemon, "asks.list", daemon.app, {})).filter((one) =>
        one.key?.startsWith("allow "),
      );
    const id = String((await cards())[0]!.id);
    daemon.clock.advance(3 * DAY_MS);
    await snoozes({ kind: "awake" });
    const woke = daemon.clock.now();
    const due = await until(cards, ([card]) => {
      const { wants } = card!;
      return (
        wants.kind === "answer" && Date.parse(wants.answerBy) >= woke + DAY_MS
      );
    });
    expect(due.map((one) => String(one.id))).toEqual([id]);
    daemon.clock.advance(DAY_MS + 1);
    await until(cards, (open) => open.length === 0);
    const { data } = await firstData(daemon);
    expect(
      data.answered.filter((one) => String(one.ask.id) === id),
    ).toMatchObject([{ closed: "left", replies: [] }]);
  } finally {
    await daemon.stop();
  }
});
