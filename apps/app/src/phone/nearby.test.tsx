import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, renderHook } from "@testing-library/react";

import { manualClock } from "../../../../packages/world/src/manual-clock";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { FAILURES_HELD, NONE_FOUND_MS, useNearby, type Looked } from "./nearby";
import { NO_SURFACE, type Nearby, type NearbyComputer } from "./surface";

afterEach(cleanup);

const DESK: NearbyComputer = {
  name: "Studio desk",
  relay: "https://relay.example",
  route: "abcdefghijklmnopqrstuvwxyz",
  seal: "abcdefghijklmnopqrstuvwxyz234567",
  code: true,
};

const LAPTOP: NearbyComputer = { ...DESK, name: "Kitchen laptop" };

const searching = (...computers: readonly NearbyComputer[]): Nearby => ({
  kind: "searching",
  computers,
});

const BROKEN = new Error("the phone did not answer");

const FAILED: Looked = { kind: "failed", why: "the phone did not answer" };

const found = (...computers: readonly NearbyComputer[]): Looked => ({
  kind: "found",
  computers,
});

const looking = async (first: Nearby | Error) => {
  let answers = first;
  const polls = new Set<() => void>();
  const clock = manualClock(FIXTURE_NOW);
  const surface = {
    ...NO_SURFACE,
    nearby: async () => {
      if (answers instanceof Error) throw answers;
      return answers;
    },
  };
  const every = (_ms: number, poll: () => void) => {
    polls.add(poll);
    return () => polls.delete(poll);
  };
  const { result, rerender } = renderHook(
    ({ on }) => useNearby(surface, every, clock, on),
    { initialProps: { on: true } },
  );
  const settled = () => act(async () => {});
  await settled();
  return {
    looked: () => result.current,
    waits: () => act(async () => clock.advance(NONE_FOUND_MS)),
    hears: async (next: Nearby | Error) => {
      answers = next;
      await act(async () => polls.forEach((poll) => poll()));
      return result.current;
    },
    session: async (on: boolean, next: Nearby | Error) => {
      answers = next;
      rerender({ on });
      await settled();
      return result.current;
    },
  };
};

test("one search that fails keeps the computers found, and the next that works brings the list up to date", async () => {
  const phone = await looking(searching(DESK));
  expect([
    phone.looked(),
    await phone.hears(BROKEN),
    await phone.hears(searching(DESK, LAPTOP)),
  ]).toEqual([found(DESK), found(DESK), found(DESK, LAPTOP)]);
});

test("a search that fails before any computer was found is said at once", async () => {
  const fresh = await looking(BROKEN);
  const empty = await looking(searching());
  expect([fresh.looked(), await empty.hears(BROKEN)]).toEqual([FAILED, FAILED]);
});

test("a search that keeps failing is said in the end, and a working one in between starts the count again", async () => {
  const phone = await looking(searching(DESK));
  const failing = async (times: number): Promise<Looked> => {
    for (let n = 0; n < times; n += 1) await phone.hears(BROKEN);
    return phone.looked();
  };
  expect([
    await failing(FAILURES_HELD),
    await phone.hears(searching(DESK)),
    await failing(FAILURES_HELD),
    await failing(1),
  ]).toEqual([found(DESK), found(DESK), found(DESK), FAILED]);
});

test("a phone kept off the network, or a list that comes back empty, takes the found computers away at once", async () => {
  const denied = await looking(searching(DESK));
  const gone = await looking(searching(DESK));
  await gone.waits();
  expect([
    await denied.hears({ kind: "denied" }),
    await gone.hears(searching()),
    await gone.hears(BROKEN),
  ]).toEqual([{ kind: "denied" }, { kind: "none" }, FAILED]);
});

test("a new search never starts from what an earlier one found", async () => {
  const phone = await looking(searching(DESK));
  await phone.session(false, BROKEN);
  expect(await phone.session(true, BROKEN)).toEqual(FAILED);
});
