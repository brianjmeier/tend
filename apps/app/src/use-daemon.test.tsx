import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";

import { fakeClient } from "../../../packages/client/src/fake";
import { OlderPage, type Client } from "../../../packages/client/src/index";
import { LONG_STOOD_MS } from "../../../packages/client/src/steady";
import { fixture } from "../../../packages/view/src/fake";
import { manualClock } from "../../../packages/world/src/manual-clock";
import { EARLY_REDIAL_MS, useDaemon } from "./use-daemon";

afterEach(cleanup);

const paged = () => {
  const clock = manualClock(0);
  let answers = true;
  let open = 0;
  let mostOpen = 0;
  const asked: number[] = [];
  let ends: (error: Error | null) => void = () => {};
  let says: () => void = () => {};
  const client: Client = {
    ...fakeClient({ live: [], reachable: true, stream: [], script: {} }),
    data: (signal, seen) =>
      new Promise((resolve, reject) => {
        asked.push(clock.monotonic());
        if (!answers) return reject(new Error("nobody answers"));
        open += 1;
        mostOpen = Math.max(mostOpen, open);
        let over = false;
        const close = (): void => {
          if (!over) open -= 1;
          over = true;
        };
        ends = (error) => {
          close();
          if (error === null) resolve();
          else reject(error);
        };
        signal.addEventListener("abort", () => {
          close();
          resolve();
        });
        says = () => seen(fixture());
        says();
      }),
  };
  const page = renderHook(() => useDaemon(client, clock));
  const step = (does: () => void): Promise<void> =>
    act(async () => {
      does();
    });
  return {
    clock,
    asked,
    page,
    mostOpen: () => mostOpen,
    passes: (ms: number) => step(() => clock.advance(ms)),
    drops: (error: Error | null = new Error("cut")) => step(() => ends(error)),
    hears: () => step(() => says()),
    answering: (on: boolean) => {
      answers = on;
    },
  };
};

const waitAfter = async (
  lasts: number,
  error: Error | null,
): Promise<number> => {
  const side = paged();
  await side.passes(lasts);
  await side.drops(error);
  const [armed] = side.clock.pending();
  side.page.unmount();
  expect(side.clock.pending()).toEqual([]);
  return armed!;
};

test("a stream that stood a minute is asked for again early, whether it broke or ended, and one stream is open at a time", async () => {
  const side = paged();
  await side.passes(LONG_STOOD_MS - 1);
  await side.hears();
  await side.passes(1);
  await side.drops();
  expect(side.page.result.current.daemon.kind).toBe("lost");
  await side.passes(EARLY_REDIAL_MS - 1);
  expect(side.asked).toHaveLength(1);
  await side.passes(1);
  expect([side.asked.length, side.page.result.current.daemon.kind]).toEqual([
    2,
    "ready",
  ]);
  await side.passes(10_000);
  expect([side.asked.length, side.mostOpen()]).toEqual([2, 1]);
  expect(await waitAfter(LONG_STOOD_MS, null)).toBe(EARLY_REDIAL_MS);
});

test("when the early try is in vain, the page asks at the old times: 1, 3, 6 and 9 seconds after the drop", async () => {
  const side = paged();
  await side.passes(LONG_STOOD_MS);
  side.answering(false);
  await side.drops();
  for (let quarter = 0; quarter < 36; quarter += 1) await side.passes(250);
  expect(side.asked.slice(1).map((at) => at - LONG_STOOD_MS)).toEqual([
    EARLY_REDIAL_MS,
    1_000,
    3_000,
    6_000,
    9_000,
  ]);
  expect(side.page.result.current.daemon.kind).toBe("lost");
});

test("a page older than its computer, and a stream a moment short of the minute, wait as before", async () => {
  expect([
    await waitAfter(LONG_STOOD_MS, new OlderPage("a newer part")),
    await waitAfter(LONG_STOOD_MS - 1, new Error("cut")),
  ]).toEqual([1_000, 1_000]);
});

test("a stream that flaps is asked for once a second, also after an early try", async () => {
  const side = paged();
  await side.passes(LONG_STOOD_MS);
  await side.drops();
  await side.passes(EARLY_REDIAL_MS);
  const waits: (number | undefined)[] = [];
  for (const lasts of [0, 200, 5_000, LONG_STOOD_MS - 1]) {
    await side.passes(lasts);
    await side.drops();
    const [armed] = side.clock.pending();
    waits.push(armed);
    await side.passes(armed!);
  }
  expect(waits).toEqual([1_000, 1_000, 1_000, 1_000]);
});
