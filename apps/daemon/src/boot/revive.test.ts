import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type Automations,
} from "../../../../packages/protocol/src/index";
import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { REVIVE_SPACING_MS, reviveCut, type Cut, type Revived } from "./revive";

const at = (seconds: number): string =>
  new Date(FAKE_START + seconds * 1_000).toISOString();

const cut = (id: string, name: string, seconds: number): Cut => ({
  tendy: TendyId.spelled(id),
  name,
  since: at(seconds),
});

const settle = async (): Promise<void> => {
  for (let tries = 0; tries < 10; tries += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

const benchOf = (
  cuts: readonly Cut[],
  automations: (tendy: TendyId) => Automations,
) => {
  const clock = manualClock(FAKE_START);
  const asked: string[] = [];
  const answers = new Map<string, (revived: Revived) => void>();
  const reports: string[] = [];
  const stop = new AbortController();
  const done = reviveCut(
    {
      cut: () => cuts,
      revive: (tendy) => {
        asked.push(tendy);
        const answer = Promise.withResolvers<Revived>();
        answers.set(tendy, answer.resolve);
        return answer.promise;
      },
    },
    automations,
    clock,
    (what, error) =>
      reports.push(
        `${what}: ${error instanceof Error ? error.message : String(error)}`,
      ),
    stop.signal,
  );
  return {
    clock,
    asked,
    reports,
    stop,
    done,
    answer: (tendy: string, revived: Revived) => answers.get(tendy)!(revived),
  };
};

const bench = (cuts: readonly Cut[]) => benchOf(cuts, () => "on");

describe("the revive after a restart", () => {
  test("brings cut Tendies back in the order their turns started, one at a time: the next once the one before is up", async () => {
    const b = bench([
      cut("t-a", "fern", 30),
      cut("t-b", "moss", 10),
      cut("t-c", "ivy", 20),
    ]);
    await settle();
    const first = [...b.asked];
    b.answer("t-b", { kind: "revived" });
    await settle();
    const second = [...b.asked];
    b.answer("t-c", { kind: "revived" });
    await settle();
    b.answer("t-a", { kind: "revived" });
    await b.done;
    expect([first, second, b.asked, b.reports]).toEqual([
      ["t-b"],
      ["t-b", "t-c"],
      ["t-b", "t-c", "t-a"],
      [],
    ]);
  });

  test("the next is not held longer than 2 s by one that is slow to come up", async () => {
    const b = bench([cut("t-a", "fern", 10), cut("t-b", "moss", 20)]);
    await settle();
    b.clock.advance(REVIVE_SPACING_MS - 1);
    await settle();
    const before = [...b.asked];
    b.clock.advance(1);
    await settle();
    const after = [...b.asked];
    b.answer("t-b", { kind: "revived" });
    b.answer("t-a", { kind: "revived" });
    await b.done;
    expect([before, after]).toEqual([["t-a"], ["t-a", "t-b"]]);
  });

  test("a Tendy that cannot be revived is reported once by name with why, and the others are still revived", async () => {
    const b = bench([cut("t-a", "fern", 10), cut("t-b", "moss", 20)]);
    await settle();
    b.answer("t-a", {
      kind: "refused",
      why: "fern wears the role scribe, which is no longer in the code folder",
    });
    await settle();
    b.answer("t-b", { kind: "revived" });
    await b.done;
    expect([b.asked, b.reports]).toEqual([
      ["t-a", "t-b"],
      [
        "fern was not revived after the restart: fern wears the role scribe, which is no longer in the code folder",
      ],
    ]);
  });

  test("the daemon's signal stops it mid-way: nothing is revived after, and it ends once the one in flight settles", async () => {
    const b = bench([
      cut("t-a", "fern", 10),
      cut("t-b", "moss", 20),
      cut("t-c", "ivy", 30),
    ]);
    await settle();
    b.stop.abort();
    b.clock.advance(REVIVE_SPACING_MS * 3);
    await settle();
    b.answer("t-a", { kind: "refused", why: "the daemon is stopping" });
    await b.done;
    expect([b.asked, b.reports, b.clock.pending()]).toEqual([["t-a"], [], []]);
  });

  test("a Tendy whose garden has automations off is not revived and nothing is armed for it; one in a garden with them on is", async () => {
    const b = benchOf(
      [cut("t-a", "fern", 10), cut("t-b", "moss", 20), cut("t-c", "ivy", 30)],
      (tendy) => (tendy === "t-b" ? "on" : "off"),
    );
    await settle();
    b.answer("t-b", { kind: "revived" });
    await b.done;
    expect([b.asked, b.clock.pending(), b.reports]).toEqual([["t-b"], [], []]);
  });

  test("with automations off everywhere it asks nothing and arms nothing", async () => {
    const b = benchOf(
      [cut("t-a", "fern", 10), cut("t-b", "moss", 20)],
      () => "off",
    );
    await b.done;
    expect([b.asked, b.clock.pending(), b.reports]).toEqual([[], [], []]);
  });

  test("with no cut Tendy it asks nothing and arms nothing", async () => {
    const b = bench([]);
    await b.done;
    expect([b.asked, b.clock.pending(), b.reports]).toEqual([[], [], []]);
  });
});
