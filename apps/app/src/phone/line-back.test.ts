import { describe, expect, test } from "bun:test";

import {
  relayClient,
  STEADY_MS,
  type RelayClient,
} from "../../../../packages/client/src/relay";
import { LINE_DOWN } from "../../../../packages/client/src/sealed";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import { isRefused } from "../../../../packages/client/src/index";
import {
  TendyId,
  type LiveLine,
} from "../../../../packages/protocol/src/index";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { holdLive } from "../conversation/use-live";
import { LOST_AFTER_MS } from "../conversation/live";
import { backAtOnce, comesBack } from "./line-back";

const MOSS = TendyId.spelled("t-moss");
const REED = TendyId.spelled("t-reed");

const STAND: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 4,
  page: { rows: [], older: null, newer: null },
  open: [],
  queued: [],
};

const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 4_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

const paired = async (
  known = true,
  wrapped: (line: RelayClient) => RelayClient = backAtOnce,
) => {
  const fake = fakeWorld(FAKE_START);
  const live: LiveLine[] = [STAND];
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [fixture()], live },
    [],
  );
  const key = known ? daemon.sealed.key : await fake.world.crypto.mint("sign");
  const line = relayClient(
    { ...daemon.sealed, key },
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock },
    { wire: WIRE_MARK, version: "0.1.1" },
    "too big",
    null,
  );
  const client = wrapped(line);
  const askedFor = (path: string): readonly string[] =>
    daemon.asked.filter((one) => one.path === path).map((one) => one.body);
  const still = async (): Promise<void> => {
    for (let quiet = 0, last = ""; quiet < 6;) {
      await turn();
      const now = `${line.state().kind} ${daemon.asked.length} ${fake.lines.dialed().length}`;
      const onItsWay =
        comesBack(line.state()) && line.state().kind !== "waiting";
      quiet = now === last && !onItsWay ? quiet + 1 : 0;
      last = now;
    }
  };
  const gone = async (): Promise<void> => {
    daemon.answering(false);
    fake.lines.drop();
    await until(() => line.state().kind === "waiting");
    await still();
  };
  const back = async (): Promise<void> => {
    daemon.answering(true);
    client.again();
    await until(() => line.state().kind === "up");
    await still();
  };
  return { fake, daemon, line, client, live, askedFor, still, gone, back };
};

type Side = Awaited<ReturnType<typeof paired>>;

const outcomeOf = (following: Promise<void>): Promise<string> =>
  following.then(
    () => "ended",
    (error: unknown) => (error instanceof Error ? error.message : "unknown"),
  );

/** Reads the data the way the page does: again, some time after each end. */
const reading = (client: RelayClient, side: Side) => {
  const seen: Data[] = [];
  const stop = new AbortController();
  const ask = (): void => {
    const over = (): void => {
      if (!stop.signal.aborted) side.fake.clock.setTimeout(ask, 1_000);
    };
    client.data(stop.signal, (data) => seen.push(data)).then(over, over);
  };
  ask();
  return { seen, stop: () => stop.abort() };
};

describe("the phone's line, back after a drop", () => {
  test("a quiet conversation and the board are asked for the moment the line is up, once each, however many drops came before", async () => {
    const side = await paired();
    const board = reading(side.client, side);
    const held = holdLive(side.client, MOSS, side.fake.clock);
    await until(() => board.seen.length === 1);
    await side.still();
    side.live.length = 0;
    const asked: number[][] = [];
    for (let drop = 0; drop < 12; drop += 1) {
      await side.gone();
      side.fake.clock.advance(20_000 + drop * 1_700);
      await side.still();
      const before = [
        side.askedFor("/v1/live").length,
        side.askedFor("/v1/data/stream").length,
      ];
      await side.back();
      asked.push([
        side.askedFor("/v1/live").length - before[0]!,
        side.askedFor("/v1/data/stream").length - before[1]!,
      ]);
    }
    expect(asked).toEqual(Array.from({ length: 12 }, () => [1, 1]));
    expect(new Set(side.askedFor("/v1/live").slice(1))).toEqual(
      new Set([JSON.stringify({ tendy: MOSS, since: { epoch: "e-1", n: 4 } })]),
    );
    expect(board.seen).toHaveLength(13);
    board.stop();
    held.live.stop();
    side.client.stop();
  });

  test("every conversation still kept warm comes back, each on one line, and one that was stopped does not", async () => {
    const side = await paired();
    const moss = holdLive(side.client, MOSS, side.fake.clock);
    const reed = holdLive(side.client, REED, side.fake.clock);
    const ended = holdLive(
      side.client,
      TendyId.spelled("t-oak"),
      side.fake.clock,
    );
    reed.release();
    await until(() => side.askedFor("/v1/live").length === 3);
    await side.still();
    await side.gone();
    ended.live.stop();
    side.fake.clock.advance(60_000);
    await side.still();
    await side.back();
    expect(
      side
        .askedFor("/v1/live")
        .slice(3)
        .map((body) => (JSON.parse(body) as { readonly tendy: string }).tendy),
    ).toEqual([MOSS, REED]);
    moss.live.stop();
    reed.live.stop();
    side.client.stop();
  });

  test("a conversation away two minutes still counts as lost, and no longer once it stands again", async () => {
    const side = await paired();
    const held = holdLive(side.client, MOSS, side.fake.clock);
    await until(() => held.live.view().epoch !== null);
    await side.gone();
    let away = 0;
    while (away < LOST_AFTER_MS) {
      expect(held.live.view().lost).toBe(false);
      side.fake.clock.advance(250);
      await turn();
      away += 250;
    }
    side.fake.clock.advance(1_000);
    await side.still();
    expect(held.live.view().lost).toBe(true);
    await side.back();
    expect(held.live.view().lost).toBe(false);
    held.live.stop();
    side.client.stop();
  });

  test("the board let go while the line is down ends at once and is never asked for", async () => {
    const side = await paired();
    await until(() => side.line.state().kind === "up");
    await side.gone();
    const stop = new AbortController();
    const reading = outcomeOf(side.client.data(stop.signal, () => {}));
    stop.abort();
    expect(await reading).toBe("ended");
    await side.back();
    expect(side.askedFor("/v1/data/stream")).toEqual([]);
    side.client.stop();
  });

  test("only the board waits for the line: a call, a conversation and a terminal are refused at once as before", async () => {
    const side = await paired();
    await until(() => side.line.state().kind === "up");
    await side.gone();
    const { signal } = new AbortController();
    const lease = { tendy: MOSS, lease: "l-1" } as Parameters<
      RelayClient["terminal"]
    >[0];
    expect([
      isRefused(await side.client.call("tendies.list", {})),
      await outcomeOf(
        side.client.live({ tendy: MOSS, since: null }, signal, () => {}),
      ),
      await outcomeOf(side.client.terminal(lease, signal, () => {})),
    ]).toEqual([true, LINE_DOWN, LINE_DOWN]);
    side.client.stop();
  });

  test("a board that waits is told when the phone was revoked, when the versions differ, and when the page stops", async () => {
    const revoked = await paired(false);
    const { signal } = new AbortController();
    expect(await outcomeOf(revoked.client.data(signal, () => {}))).toBe(
      LINE_DOWN,
    );
    expect(revoked.client.state().kind).toBe("unpaired");

    const updated = await paired();
    await until(() => updated.line.state().kind === "up");
    await updated.gone();
    const waiting = outcomeOf(updated.client.data(signal, () => {}));
    updated.daemon.wire("aaaaaaaaaaaaa");
    updated.daemon.answering(true);
    updated.client.again();
    expect(await waiting).toBe(LINE_DOWN);
    expect(updated.client.state().kind).toBe("outdated");

    const stopped = await paired();
    await until(() => stopped.line.state().kind === "up");
    await stopped.gone();
    const held = outcomeOf(stopped.client.data(signal, () => {}));
    stopped.client.stop();
    expect(await held).toBe(LINE_DOWN);
  });

  test("a daemon started anew while the phone was away is read from where it stands now", async () => {
    const side = await paired();
    const held = holdLive(side.client, MOSS, side.fake.clock);
    await until(() => held.live.view().epoch === "e-1");
    await side.gone();
    side.fake.clock.advance(45_000);
    await side.still();
    side.live.splice(0, 1, { ...STAND, epoch: "e-2", n: 0 });
    await side.back();
    expect(held.live.view().epoch).toBe("e-2");
    held.live.stop();
    side.client.stop();
  });

  test("a line that flaps every second is asked at most once each time it is up, for each thing", async () => {
    const side = await paired();
    const board = reading(side.client, side);
    const held = holdLive(side.client, MOSS, side.fake.clock);
    await until(() => board.seen.length === 1);
    await side.still();
    let ups = 1;
    side.client.watch((state) => {
      if (state.kind === "up") ups += 1;
    });
    for (let second = 0; second < 40; second += 1) {
      side.fake.clock.advance(500);
      await side.still();
      if (side.line.state().kind === "up") side.fake.lines.drop();
      side.fake.clock.advance(500);
      await side.still();
    }
    expect(ups).toBeLessThan(12);
    expect(side.askedFor("/v1/live").length).toBeLessThanOrEqual(ups);
    expect(side.askedFor("/v1/data/stream").length).toBeLessThanOrEqual(ups);
    side.fake.clock.advance(STEADY_MS * 4);
    await side.still();
    expect(side.line.state().kind).toBe("up");
    board.stop();
    held.live.stop();
    side.client.stop();
  });

  type Act = "drop" | "back" | "front" | "wait" | "new daemon";

  const ACTS: readonly Act[] = ["drop", "back", "front", "wait", "new daemon"];

  const drawn = (seed: number): (() => number) => {
    let state = seed;
    return () => {
      state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
      return state / 2_147_483_648;
    };
  };

  const played = async (
    seed: number,
    wrapped: (line: RelayClient) => RelayClient,
  ) => {
    const side = await paired(true, wrapped);
    const board = reading(side.client, side);
    const held = holdLive(side.client, MOSS, side.fake.clock);
    const random = drawn(seed);
    let ups = 0;
    side.client.watch((state) => {
      if (state.kind === "up") ups += 1;
    });
    for (let step = 0; step < 14; step += 1) {
      const act = ACTS[Math.floor(random() * ACTS.length)]!;
      if (act === "drop") {
        side.daemon.answering(false);
        side.fake.lines.drop();
      }
      if (act === "back") side.daemon.answering(true);
      if (act === "front") side.client.again();
      if (act === "new daemon") {
        side.live.splice(0, 1, { ...STAND, epoch: `e-${seed}-${step}` });
        side.fake.lines.drop();
      }
      if (random() < 0.5) await side.still();
      side.fake.clock.advance(Math.floor(random() * 9_000));
      if (random() < 0.7) await side.still();
    }
    const mostlyAsked = Math.max(
      side.askedFor("/v1/live").length,
      side.askedFor("/v1/data/stream").length,
    );
    side.daemon.answering(true);
    for (let second = 0; second < 90; second += 1) {
      side.fake.clock.advance(1_000);
      await side.still();
    }
    const { lost, epoch, transcript } = held.live.view();
    const ended = {
      line: side.line.state().kind,
      lost,
      epoch,
      transcript,
      board: board.seen.at(-1),
    };
    board.stop();
    held.live.stop();
    side.client.stop();
    return { ended, mostlyAsked, ups };
  };

  test("over generated drops and returns the page ends where it ended before, and never asks for a thing twice on one line", async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const before = await played(seed, (line) => line);
      const after = await played(seed, backAtOnce);
      expect([seed, after.ended]).toEqual([seed, before.ended]);
      expect(after.mostlyAsked).toBeLessThanOrEqual(after.ups);
    }
  });
});
