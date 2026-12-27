import { expect, test } from "bun:test";

import type {
  RelayClient,
  RelayState,
} from "../../../../packages/client/src/relay";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { fakeClient } from "../../../../packages/client/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { fakeVisibility } from "../../test-support/visibility";
import {
  KEEPS_AFTER_MS,
  KEEPS_EVERY_MS,
  memoryLast,
  remembering,
  type Seen,
} from "./last-seen";

const AT = 1_000;

const lineSaying = () => {
  const watchers = new Set<(state: RelayState) => void>();
  let says: (data: Data) => void = () => {};
  const line: RelayClient = {
    ...fakeClient({ reachable: true, script: {}, stream: [], live: [] }),
    data: (_signal, seen) => {
      says = seen;
      return new Promise(() => {});
    },
    state: () => ({ kind: "up", computer: "0.1.1" }),
    watch: (seen) => {
      watchers.add(seen);
      return () => void watchers.delete(seen);
    },
    again: () => {},
    stop: () => {},
  };
  return {
    line,
    says: (data: Data) => says(data),
    becomes: (state: RelayState) => watchers.forEach((seen) => seen(state)),
  };
};

const remembered = (first: Seen | null) => {
  const clock = manualClock(AT);
  const visibility = fakeVisibility();
  const last = memoryLast(first);
  const { line, says, becomes } = lineSaying();
  const { client, stop } = remembering(
    line,
    "d-1",
    last,
    clock,
    visibility,
    () => {},
  );
  const heard: Data[] = [];
  void client.data(new AbortController().signal, (data) => heard.push(data));
  return { clock, visibility, last, says, becomes, stop, heard };
};

test("the first gardens the computer sends are kept soon after, and later ones at most every half minute, always the newest", () => {
  const { clock, last, says, heard } = remembered(null);
  const [one, two, three] = [fixture(), fixture(), fixture()];
  says(one);
  expect([heard, last.held()]).toEqual([[one], null]);
  clock.advance(KEEPS_AFTER_MS);
  expect(last.held()).toEqual({
    device: "d-1",
    at: AT + KEEPS_AFTER_MS,
    data: one,
  });
  says(two);
  says(three);
  clock.advance(KEEPS_EVERY_MS - 1);
  expect(last.held()?.data).toBe(one);
  clock.advance(1);
  expect(last.held()?.data).toBe(three);
});

test("putting the phone away keeps what it saw at once, and a line that says nothing new keeps nothing again", () => {
  const { clock, visibility, last, says } = remembered(null);
  const now = fixture();
  says(now);
  visibility.hide();
  expect(last.held()?.data).toBe(now);
  says(now);
  expect(clock.pending()).toEqual([]);
});

test("once stopped it keeps nothing more, and a computer that no longer knows the phone empties what it saw", () => {
  const left = remembered(null);
  left.says(fixture());
  left.stop();
  left.visibility.hide();
  left.clock.advance(KEEPS_EVERY_MS);
  expect(left.last.held()).toBeNull();
  const revoked = remembered({ device: "d-1", at: AT, data: fixture() });
  revoked.says(fixture());
  revoked.becomes({ kind: "unpaired", why: "revoked" });
  revoked.clock.advance(KEEPS_EVERY_MS);
  expect(revoked.last.held()).toBeNull();
});
