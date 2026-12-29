import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, test } from "bun:test";

import {
  bridgeClient,
  type Bridge,
  type Ended,
} from "../../../../packages/client/src/bridge";
import { fakeClient, wireLines } from "../../../../packages/client/src/fake";
import { fixture } from "../../../../packages/view/src/fake";
import { manualClock } from "../../../../packages/world/src/manual-clock";
import { useDaemon } from "../use-daemon";
import { firstLineWithin } from "./first-line";

afterEach(cleanup);

const LIMIT_MS = 15_000;

type Line = {
  readonly says: () => void;
  readonly ends: () => void;
  readonly stopped: () => boolean;
};

const opened = (takesMs = Infinity) => {
  const clock = manualClock(0);
  const lines: Line[] = [];
  // A window's line that lost a message hands on nothing after it, not even its end.
  const bridge: Bridge = {
    call: async () => ({ kind: "unreachable" }),
    stream: (_route, signal, seen) =>
      new Promise<Ended>((resolve) => {
        const says = () => wireLines([fixture()]).forEach(seen);
        lines.push({
          says,
          ends: () => resolve({ kind: "closed" }),
          stopped: () => signal.aborted,
        });
        if (takesMs === Infinity) return;
        const coming = clock.setTimeout(says, takesMs);
        signal.addEventListener("abort", () => clock.clearTimeout(coming));
      }),
  };
  const client = firstLineWithin(bridgeClient(bridge), clock, LIMIT_MS);
  const page = renderHook(() => useDaemon(client, clock, null));
  const step = (does: () => void) => act(async () => does());
  return {
    lines,
    daemon: () => page.result.current.daemon,
    passes: (ms: number) => step(() => clock.advance(ms)),
    says: (nth: number) => step(() => lines[nth]!.says()),
    ends: (nth: number) => step(() => lines[nth]!.ends()),
    redial: () => step(page.result.current.redial),
  };
};

test("a data stream whose first line never comes is given up in words and asked for again until the garden comes", async () => {
  const page = opened();
  await page.passes(LIMIT_MS - 1);
  expect(page.daemon().kind).toBe("connecting");
  await page.passes(1);
  expect(page.daemon()).toEqual({
    kind: "waiting",
    why: "The gardens have not arrived after 15 seconds.",
  });
  expect(page.lines[0]!.stopped()).toBe(true);
  await page.passes(1_000);
  await page.passes(2 * LIMIT_MS);
  await page.passes(2_000);
  expect(page.lines).toHaveLength(3);
  await page.says(2);
  expect(page.daemon().kind).toBe("ready");
});

test("a stream given up changes nothing when its first line comes after all", async () => {
  const page = opened();
  await page.passes(LIMIT_MS);
  await page.says(0);
  expect(page.daemon().kind).toBe("waiting");
});

test("a stream that has begun may be silent for as long as nothing changes", async () => {
  const page = opened();
  await page.says(0);
  await page.passes(10 * LIMIT_MS);
  expect([page.daemon().kind, page.lines.length]).toEqual(["ready", 1]);
});

test("after a stream breaks, the next one is held to the same limit", async () => {
  const page = opened();
  await page.says(0);
  await page.ends(0);
  await page.passes(1_000);
  await page.passes(LIMIT_MS);
  await page.passes(2_000);
  expect([page.daemon().kind, page.lines.length]).toEqual(["lost", 3]);
  await page.says(2);
  expect(page.daemon().kind).toBe("ready");
});

const readyAfter = async (takesMs: number): Promise<number | null> => {
  const page = opened(takesMs);
  for (let seconds = 1; seconds <= 600; seconds += 1) {
    await page.passes(1_000);
    if (page.daemon().kind === "ready") return seconds;
  }
  return null;
};

test("a machine whose first line takes longer than the limit every time still opens", async () => {
  expect([
    await readyAfter(14_000),
    await readyAfter(16_000),
    await readyAfter(40_000),
  ]).toEqual([14, 32, 88]);
});

test("a first line that came brings the limit back to where it started", async () => {
  const page = opened();
  await page.passes(LIMIT_MS);
  await page.passes(1_000);
  await page.says(1);
  await page.ends(1);
  await page.passes(1_000);
  await page.passes(LIMIT_MS - 1);
  expect(page.lines[2]!.stopped()).toBe(false);
  await page.passes(1);
  expect(page.lines[2]!.stopped()).toBe(true);
});

test("a stream that ends on its own before its first line resets the next wait to 15 seconds", async () => {
  const page = opened();
  await page.passes(LIMIT_MS);
  await page.passes(1_000);
  await page.ends(1);
  await page.passes(2_000);
  await page.passes(LIMIT_MS - 1);
  expect(page.lines[2]!.stopped()).toBe(false);
  await page.passes(1);
  expect(page.lines[2]!.stopped()).toBe(true);
});

test("a client resolving normally resets the wait, but a watchdog's abort resolving does not", async () => {
  const clock = manualClock(0);
  const client = fakeClient({
    reachable: true,
    stream: [],
    live: [],
    script: {},
  });
  const bounded = firstLineWithin(client, clock, LIMIT_MS);
  const page = renderHook(() => useDaemon(bounded, clock, null));
  const passes = (ms: number) => act(async () => clock.advance(ms));
  await passes(LIMIT_MS);
  await passes(1_000);
  await passes(LIMIT_MS);
  expect(page.result.current.daemon).toEqual({
    kind: "waiting",
    why: "The gardens have not arrived after 15 seconds.",
  });
  expect(client.dials()).toBe(2);
  await act(async () => client.ends());
  await passes(2_000);
  await passes(LIMIT_MS - 1);
  expect(page.result.current.daemon.kind).toBe("down");
  await passes(1);
  expect(page.result.current.daemon.kind).toBe("waiting");
  page.unmount();
  expect(clock.pending()).toEqual([]);
});

test("a cancelled older stream ending later cannot reset the growing wait or supply data", async () => {
  const page = opened();
  await page.passes(LIMIT_MS);
  await page.passes(1_000);
  await page.redial();
  await page.ends(1);
  await page.says(1);
  expect(page.daemon().kind).toBe("waiting");
  await page.passes(LIMIT_MS);
  expect(page.lines[2]!.stopped()).toBe(false);
  await page.passes(LIMIT_MS);
  expect(page.lines[2]!.stopped()).toBe(true);
});

test("long first-line waits are readable in minutes", async () => {
  const page = opened();
  for (const [limit, retry] of [
    [15_000, 1_000],
    [30_000, 2_000],
    [60_000, 3_000],
  ] as const) {
    await page.passes(limit);
    await page.passes(retry);
  }
  await page.passes(120_000);
  expect(page.daemon()).toEqual({
    kind: "waiting",
    why: "The gardens have not arrived after 2 minutes.",
  });
});
