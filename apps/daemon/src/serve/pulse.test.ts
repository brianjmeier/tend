import { describe, expect, test } from "bun:test";

import { FAKE_START, manualClock } from "../../../../packages/world/src/fake";
import { eachChange, pulse, RESTS_AT_MOST_MS } from "./pulse";

const settled = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

const following = (takes: number) => {
  const clock = manualClock(FAKE_START);
  const changes = pulse();
  const life = new AbortController();
  const passes = { count: 0 };
  const ended = eachChange(
    changes,
    clock,
    async () => {
      passes.count += 1;
      clock.hold(takes);
    },
    life.signal,
  );
  return { clock, changes, life, passes, ended };
};

describe("following every change", () => {
  test("a slow pass rests nine times as long as it took, and one pass then covers every change made meanwhile", async () => {
    const { clock, changes, passes } = following(10);
    for (let at = 0; at < 50; at += 1) {
      changes.touch();
      await settled();
    }
    clock.advance(89);
    await settled();
    expect(passes.count).toBe(1);
    clock.advance(1);
    await settled();
    expect(passes.count).toBe(2);
  });

  test("a quick pass does not rest", async () => {
    const { clock, changes, passes } = following(0);
    await settled();
    changes.touch();
    await settled();
    expect([passes.count, clock.pending()]).toEqual([2, []]);
  });

  test("a rest is a second at most, and the end of the follower ends it", async () => {
    const { clock, life, ended } = following(60_000);
    await settled();
    expect(clock.pending()).toEqual([RESTS_AT_MOST_MS]);
    life.abort();
    await ended;
    expect(clock.pending()).toEqual([]);
  });
});
