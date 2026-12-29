import { expect, test } from "bun:test";

import { refused, type Json } from "tend";
import { memoryStore } from "tend/testing";

import slack from "../slack/index";
import {
  ALERTS,
  becomes,
  doneOf,
  pretendSlack,
  replyTo,
  responding,
  THREAD,
  withSafetyOff,
  WORKING,
} from "./fixtures";
import { REST_MS } from "./looking";
import {
  answeredNow,
  ENOUGH_STOPS,
  postsIn,
  startedFor,
  toldStopped,
  untoldStops,
  type Answered,
} from "./responding";

const held = {
  kind: "held",
  until: { kind: "signIn", account: "work" },
} as const;

const savedIncident = (tendy: string, at: number): Answered => ({
  incident: "41",
  at,
  tendy,
  restsSince: null,
  threads: [],
  posts: 0,
  told: 0,
  stops: 0,
});

test.each(["on", "off"] as const)(
  "with Safety %s, observing and reporting holds never records a Slack post",
  async (safety) => {
    const made = await responding();
    const { g, tendy } = made;
    const saved = savedIncident(tendy, g.clock.now());
    const store = memoryStore(
      { started: [saved] as unknown as Json },
      () => false,
    );
    const tend = {
      ...(safety === "off" ? withSafetyOff(made) : made.home),
      store,
    };
    for (let hold = 0; hold < 2; hold += 1) {
      becomes(g, tendy, held);
      await answeredNow(tend);
      g.clock.advance(REST_MS);
      const stopped = await untoldStops(tend, await answeredNow(tend));
      expect(stopped).toHaveLength(1);
      expect(await toldStopped(tend, stopped[0]!)).toBeNull();
      expect(await startedFor(tend, tendy)).toMatchObject({
        posts: 0,
        told: 0,
        stops: 0,
      });
      expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
      becomes(g, tendy, WORKING);
      await answeredNow(tend);
      g.clock.advance(1);
    }
  },
);

test("an older unknown-thread rest keeps its notice with Safety off, but a later reviewed rest does not", async () => {
  const made = await responding();
  const { g, home, tendy } = made;
  const at = g.clock.now();
  const saved = { ...savedIncident(tendy, at), rest: 1, restsSince: at };
  const store = memoryStore({ started: [saved] }, () => false);
  const tend = { ...home, store };
  becomes(g, tendy, { kind: "idle" }, "nothing");
  g.clock.advance(REST_MS);
  const off = { ...withSafetyOff(made), store };
  const [stopped] = await untoldStops(off, await answeredNow(off));
  expect(stopped).toMatchObject({ posts: 0, told: 0, stops: 0 });
  expect(await toldStopped(off, stopped!)).toBeNull();
  becomes(g, tendy, WORKING);
  await answeredNow(tend);
  becomes(g, tendy, { kind: "idle" }, "nothing");
  await answeredNow(tend);
  g.clock.advance(REST_MS);
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
});

test("a saved pre-post notice stays reported, a later hold is reported, and its old stops do not use the Slack allowance", async () => {
  const { g, home, tendy } = await responding();
  const at = g.clock.now();
  const saved: Answered = {
    ...savedIncident(tendy, at),
    restsSince: at,
    posts: 5,
    told: 5,
    stops: 5,
  };
  const store = memoryStore(
    {
      started: [saved] as unknown as Json,
      "stop-notices": { [tendy]: { posts: 5, at: at + REST_MS } },
    },
    () => false,
  );
  const tend = { ...home, store };
  becomes(g, tendy, held);
  g.clock.advance(2 * REST_MS);
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
  becomes(g, tendy, WORKING);
  await answeredNow(tend);
  g.clock.advance(1);
  becomes(g, tendy, held);
  await answeredNow(tend);
  g.clock.advance(REST_MS);
  const stopped = await untoldStops(tend, await answeredNow(tend));
  expect(stopped).toHaveLength(1);
  expect(await toldStopped(tend, stopped[0]!)).toBeNull();
  g.restart();
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
  expect(
    await postsIn(tend, stopped[0]!, { channel: ALERTS, ts: THREAD }),
  ).toBeNull();
  expect(await startedFor(tend, tendy)).toMatchObject({ posts: 6, stops: 0 });
});

test("a saved incident with five Slack stops still refuses another post", async () => {
  const { g, home, tendy } = await responding();
  const saved: Answered = {
    ...savedIncident(tendy, g.clock.now()),
    threads: [{ channel: ALERTS, ts: THREAD }],
    posts: 5,
    told: 5,
    stops: 5,
  };
  const store = memoryStore(
    { started: [saved] as unknown as Json },
    () => false,
  );
  const tend = { ...home, store };
  const [read] = await answeredNow(tend);
  expect(await postsIn(tend, read!, saved.threads[0]!)).toBe(ENOUGH_STOPS);
  expect(store.values.get("started")).toEqual([saved]);
});

test("a legacy stop claim ignores old sends, reports a later send, and keeps its order across restart", async () => {
  const { g, home, tendy } = await responding([slack]);
  const posts = pretendSlack(g, () => true);
  const agent = g.tendOf(tendy);
  doneOf(await agent.call("slack.send_message", replyTo("Looking.")));
  const at = g.clock.now();
  const saved: Answered = {
    ...savedIncident(tendy, at),
    threads: [{ channel: ALERTS, ts: THREAD }],
    posts: 1,
    told: 1,
    stops: 1,
  };
  const store = memoryStore(
    {
      started: [saved] as unknown as Json,
      "stop-notices": { [tendy]: { posts: 1, at } },
    },
    () => false,
  );
  const tend = { ...home, store };
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
  g.clock.advance(1);
  doneOf(
    await agent.call("slack.read_thread", {
      channel_id: ALERTS,
      message_ts: THREAD,
      limit: null,
      oldest: null,
      latest: null,
      cursor: null,
    }),
  );
  doneOf(await agent.call("slack.send_message", replyTo("Looking again.")));
  becomes(g, tendy, { kind: "idle" });
  await answeredNow(tend);
  g.clock.advance(REST_MS);
  const [stopped] = await untoldStops(tend, await answeredNow(tend));
  expect(stopped).toMatchObject({ posts: 2, told: 1 });
  expect(await toldStopped(tend, stopped!)).toBeNull();
  expect(posts).toHaveLength(3);
  expect(await store.get("stop-notices")).toEqual({
    [tendy]: {
      posts: 2,
      at: g.clock.now(),
      rest: stopped!.rest!,
      sendIds: (() => {
        const read = agent.calls(tendy);
        if (read.kind !== "calls") throw new Error(read.why);
        return read.calls
          .filter((call) => call.call === "slack.send_message")
          .map((call) => call.id!);
      })(),
      sends: [],
    },
  });
  g.restart();
  g.clock.stepWall(-10 * REST_MS);
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
  expect(posts).toHaveLength(3);
});

test("a pre-post notice retries a refused show and a failed save under the same key, then stays reported after restart", async () => {
  const { g, home, tendy } = await responding();
  let broken = false;
  const store = memoryStore(
    { started: [savedIncident(tendy, g.clock.now())] as unknown as Json },
    () => broken,
  );
  const tend = { ...home, store };
  becomes(g, tendy, held);
  await answeredNow(tend);
  g.clock.advance(REST_MS);
  const [stopped] = await untoldStops(tend, await answeredNow(tend));
  expect(
    await toldStopped(
      { ...tend, show: async () => refused("unreachable", "away") },
      stopped!,
    ),
  ).toMatchObject({ why: "away" });
  expect(await untoldStops(tend, await answeredNow(tend))).toHaveLength(1);
  broken = true;
  expect(await toldStopped(tend, stopped!)).toMatchObject({
    why: expect.stringContaining("could not save"),
  });
  const card = g.record().asks[0]!;
  broken = false;
  g.restart();
  expect(await toldStopped(tend, stopped!)).toBeNull();
  expect(g.record().asks.map((one) => one.id)).toEqual([card.id]);
  g.restart();
  expect(await untoldStops(tend, await answeredNow(tend))).toEqual([]);
  expect(await toldStopped(tend, stopped!)).toBeNull();
  expect(g.record().asks).toHaveLength(1);
});
