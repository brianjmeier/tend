import { expect, test } from "bun:test";

import { WIRE_MARK } from "../../protocol/src/wire";
import { FAKE_START, fakeWorld } from "../../world/src/fake";
import type { StoppableLines } from "../../world/src/index";
import { sceneDaemon } from "../test-support/relay-scene";
import { relayClient, rungOf } from "./relay";
import { DIAL_MS } from "./sealed";

const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

const until = async (read: () => boolean): Promise<void> => {
  while (!read()) await turn();
};

/** Dials as a browser does that opens one socket at a time to a place: the next waits until the last one opened or was let go. */
const browsed = async (silentDials: number) => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [], live: [] },
    [],
  );
  let asked = 0;
  let sent = 0;
  let onItsWay: Promise<void> = Promise.resolve();
  const lines: StoppableLines = {
    dialUntil: async (url, heard, stop) => {
      asked += 1;
      const before = onItsWay;
      const over = Promise.withResolvers<void>();
      onItsWay = over.promise;
      const stopped = new Promise<void>((resolve) => {
        if (stop.aborted) resolve();
        stop.addEventListener("abort", () => resolve());
      });
      await Promise.race([before, stopped]);
      if (stop.aborted) {
        void before.then(over.resolve);
        return { kind: "unreachable", why: "stopped" };
      }
      sent += 1;
      if (sent <= silentDials) await stopped;
      over.resolve();
      return fake.lines.dialUntil(url, heard, stop);
    },
  };
  const client = relayClient(
    daemon.sealed,
    { lines, crypto: fake.world.crypto, clock: fake.clock, unpack: null },
    { wire: WIRE_MARK, version: "0.1.1" },
    "too big",
    null,
  );
  await until(() => sent === 1);
  return {
    fake,
    client,
    asked: () => asked,
    sent: () => sent,
    kind: () => client.state().kind,
  };
};

test("a dial nobody answers is let go when it is given up on, so the next one reaches the relay", async () => {
  const side = await browsed(1);
  side.fake.clock.advance(DIAL_MS);
  await until(() => side.kind() === "waiting");
  side.fake.clock.advance(rungOf(1));
  await until(() => side.asked() === 2);
  await turn();
  expect(side.sent()).toBe(2);
  await until(() => side.kind() === "up");
  expect(side.fake.lines.open()).toBe(1);
  side.client.stop();
});

test("a press lets go of a dial nobody answers, and its own reaches the relay at once", async () => {
  const side = await browsed(1);
  side.client.again();
  await until(() => side.asked() === 2);
  await turn();
  expect(side.sent()).toBe(2);
  await until(() => side.kind() === "up");
  expect(side.fake.lines.open()).toBe(1);
  side.client.stop();
});

test("a client stopped while it dials lets the dial go", async () => {
  const side = await browsed(1);
  side.client.stop();
  await turn();
  expect([side.kind(), side.fake.lines.open()]).toEqual(["stopped", 0]);
  expect(side.fake.clock.pending()).toEqual([]);
});
