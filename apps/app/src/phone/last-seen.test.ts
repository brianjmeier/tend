import { expect, test } from "bun:test";

import type {
  RelayClient,
  RelayState,
} from "../../../../packages/client/src/relay";
import { isRefused, refusal } from "../../../../packages/client/src/index";
import {
  TendyId,
  type ProcedureName,
} from "../../../../packages/protocol/src/index";
import { PHONE_CALLS } from "../../../../packages/protocol/src/phone";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { fakeClient } from "../../../../packages/client/src/fake";
import { manualClock } from "../../../../packages/world/src/fake";
import { fakeVisibility } from "../../test-support/visibility";
import {
  KEEPS_AFTER_MS,
  KEEPS_EVERY_MS,
  memoryLast,
  NOT_STOPPED_YET,
  REFUSED_EARLY,
  remembering,
  type Seen,
} from "./last-seen";

const AT = 1_000;
const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");

const settled = async () => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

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

const asking = () => {
  const went: ProcedureName[] = [];
  const { line, says } = lineSaying();
  const { client, stop } = remembering(
    {
      ...line,
      call: async (name) => {
        went.push(name);
        return refusal("unreachable", "no answer is needed here");
      },
    },
    "d-1",
    memoryLast(null),
    manualClock(AT),
    fakeVisibility(),
    () => {},
  );
  return { client, says, went, stop };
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

test("once stopped it keeps nothing more, not even gardens that arrive after, and a computer that no longer knows the phone empties what it saw", () => {
  const left = remembered(null);
  left.says(fixture());
  left.stop();
  left.visibility.hide();
  left.clock.advance(KEEPS_EVERY_MS);
  left.says(fixture());
  left.clock.advance(KEEPS_EVERY_MS);
  expect([left.last.held(), left.clock.pending()]).toEqual([null, []]);
  const revoked = remembered({ device: "d-1", at: AT, data: fixture() });
  revoked.says(fixture());
  revoked.becomes({ kind: "unpaired", why: "revoked" });
  revoked.clock.advance(KEEPS_EVERY_MS);
  expect(revoked.last.held()).toBeNull();
});

test("until the first gardens are here, every call a phone may make waits, but for those that take nothing from the gardens and those refused at once", async () => {
  const { client, says, went, stop } = asking();
  void client.data(new AbortController().signal, () => {});
  const waiting = [...PHONE_CALLS].filter((name) => !(name in REFUSED_EARLY));
  const calls = waiting.map((name) => client.call(name, {} as never));
  await settled();
  expect([...went].sort()).toEqual([
    "person.activity",
    "phone.errandEnded",
    "phone.errands",
    "phone.push",
    "phone.say",
    "phone.unpair",
    "shares.append",
    "shares.begin",
    "shares.complete",
    "shares.media",
    "shares.receive",
    "shares.stop",
    "tendies.say",
  ]);
  says(fixture());
  await Promise.all(calls);
  expect(went).toHaveLength(waiting.length);
  stop();
});

test("Stop pressed on a kept copy is refused at once in words and never goes later, and goes once the gardens are here", async () => {
  const { client, says, went, stop } = asking();
  void client.data(new AbortController().signal, () => {});
  const early = await client.call("tendies.stop", { tendy: MOSS });
  says(fixture());
  await client.call("tendies.stop", { tendy: MOSS });
  expect([isRefused(early) ? early.why : null, went]).toEqual([
    NOT_STOPPED_YET,
    ["tendies.stop"],
  ]);
  stop();
});

test("a call that waited when the pairing ends is refused, and never goes", async () => {
  const { client, went, stop } = asking();
  const waited = client.call("tendies.draft", { tendy: MOSS });
  stop();
  expect([isRefused(await waited), went]).toEqual([true, []]);
});

test("a conversation's live stream waits for the first gardens too", async () => {
  const { line, says } = lineSaying();
  let streams = 0;
  const { client } = remembering(
    {
      ...line,
      live: async () => {
        streams += 1;
      },
    },
    "d-1",
    memoryLast(null),
    manualClock(AT),
    fakeVisibility(),
    () => {},
  );
  const { signal } = new AbortController();
  void client.data(signal, () => {});
  const following = client.live({ tendy: MOSS, since: null }, signal, () => {});
  await settled();
  expect(streams).toBe(0);
  says(fixture());
  await following;
  expect(streams).toBe(1);
});

test("reads that waited go once however often they were asked for, but again after a change, and every change goes, in the order it was asked", async () => {
  const { client, says, went, stop } = asking();
  void client.data(new AbortController().signal, () => {});
  const visits = [1, 2, 3].flatMap(() => [
    client.call("tendies.draft", { tendy: MOSS }),
    client.call("tendies.draft", { tendy: REED }),
  ]);
  const changes = [1, 2].map(() =>
    client.call("tendies.keepDraft", { tendy: MOSS, draft: "the same words" }),
  );
  const after = client.call("tendies.draft", { tendy: MOSS });
  says(fixture());
  const answers = await Promise.all([...visits, ...changes, after]);
  expect(went).toEqual([
    "tendies.draft",
    "tendies.draft",
    "tendies.keepDraft",
    "tendies.keepDraft",
    "tendies.draft",
  ]);
  expect(answers.every(isRefused)).toBe(true);
  await client.call("tendies.draft", { tendy: MOSS });
  await client.call("tendies.draft", { tendy: MOSS });
  expect(went).toHaveLength(7);
  stop();
});

test("what is asked for the moment the gardens arrive goes after what already waited", async () => {
  const { client, says, went, stop } = asking();
  const asked: Promise<unknown>[] = [];
  void client.data(new AbortController().signal, () =>
    asked.push(client.call("tendies.draft", { tendy: MOSS })),
  );
  asked.push(client.call("tendies.keepDraft", { tendy: MOSS, draft: "words" }));
  says(fixture());
  await Promise.all(asked);
  expect(went).toEqual(["tendies.keepDraft", "tendies.draft"]);
  stop();
});

test("what is followed is asked for every time, since each ask takes the place of the one before", async () => {
  const { client, says, went, stop } = asking();
  void client.data(new AbortController().signal, () => {});
  const follow = (...keys: string[]) =>
    client.call("stored.next", {
      follower: "f-1",
      held: keys.map((key) => ({ key, heard: { kind: "nothing" as const } })),
    });
  const asked = [follow("a"), follow("a", "b"), follow("a")];
  says(fixture());
  await Promise.all(asked);
  expect(went).toEqual(["stored.next", "stored.next", "stored.next"]);
  stop();
});
