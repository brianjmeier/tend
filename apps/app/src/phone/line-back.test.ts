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
  type LiveAsk,
  type LiveLine,
  type Since,
} from "../../../../packages/protocol/src/index";
import { DOOR_REQUESTS } from "../../../../packages/protocol/src/phone";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  AGREE_CIPHER_BYTES,
  AGREE_PUBLIC_BYTES,
  SIGN_PUBLIC_BYTES,
  SIGNATURE_BYTES,
  type Cryptography,
} from "../../../../packages/world/src/index";
import { holdLive } from "../conversation/use-live";
import { LOST_AFTER_MS } from "../conversation/live";
import { backAtOnce } from "./line-back";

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
  new Promise<void>((resolve) => {
    setImmediate(resolve);
  });

const hashOf = (...parts: readonly Uint8Array[]): Uint8Array => {
  const hash = new Bun.CryptoHasher("sha256");
  for (const part of parts) hash.update(part);
  return new Uint8Array(hash.digest());
};

const filled = (length: number, ...parts: readonly Uint8Array[]) => {
  const out = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

const ID_BYTES = 32;
const TAG_BYTES = 16;

/** Keys, seals and signatures that hold only for their owner, and never leave the page's own turn. */
const quickCrypto = (real: Cryptography): Cryptography => {
  let made = 0;
  const drawn = (): Uint8Array => hashOf(Uint8Array.of(made++, made >> 8));
  const tagged = (key: Uint8Array, nonce: Uint8Array, plain: Uint8Array) =>
    hashOf(key, nonce, plain).subarray(0, TAG_BYTES);
  return {
    ...real,
    mint: async (use) => {
      const id = drawn();
      const length = use === "sign" ? SIGN_PUBLIC_BYTES : AGREE_PUBLIC_BYTES;
      return { public: filled(length, id), secret: id };
    },
    encapsulate: async (theirs) => {
      const secret = drawn();
      const to = theirs.subarray(0, ID_BYTES);
      return { secret, cipherText: filled(AGREE_CIPHER_BYTES, secret, to) };
    },
    decapsulate: async (mine, cipherText) =>
      Bun.deepEquals(cipherText.slice(ID_BYTES, 2 * ID_BYTES), mine)
        ? cipherText.slice(0, ID_BYTES)
        : null,
    sign: async (mine, message) =>
      filled(SIGNATURE_BYTES, hashOf(mine, message)),
    verify: async (theirs, message, signature) =>
      Bun.deepEquals(
        signature.slice(0, ID_BYTES),
        hashOf(theirs.subarray(0, ID_BYTES), message),
      ),
    digest: async (bytes) => hashOf(bytes),
    derive: async (secret, salt, info, length) =>
      filled(
        length,
        ...Array.from({ length: length / ID_BYTES }, (_, at) =>
          hashOf(secret, salt, info, Uint8Array.of(at)),
        ),
      ),
    sealer: async (keyed) => {
      const key = keyed.slice();
      return {
        seal: async (nonce, plain) =>
          filled(plain.length + TAG_BYTES, plain, tagged(key, nonce, plain)),
        open: async (nonce, sealed) => {
          const plain = sealed.slice(0, -TAG_BYTES);
          return Bun.deepEquals(
            sealed.slice(-TAG_BYTES),
            tagged(key, nonce, plain).slice(),
          )
            ? plain
            : null;
        },
      };
    },
  };
};

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 4_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

const paired = async (
  known = true,
  wrapped: (line: RelayClient) => RelayClient = backAtOnce,
) => {
  const world = fakeWorld(FAKE_START);
  const crypto = quickCrypto(world.world.crypto);
  const fake = { ...world, world: { ...world.world, crypto } };
  const live: LiveLine[] = [STAND];
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [fixture()], live },
    [],
  );
  const key = known ? daemon.sealed.key : await fake.world.crypto.mint("sign");
  const line = relayClient(
    { ...daemon.sealed, key },
    {
      lines: fake.lines,
      crypto: fake.world.crypto,
      clock: fake.clock,
      unpack: null,
    },
    { wire: WIRE_MARK, version: "0.1.1" },
    "too big",
    null,
  );
  const client = wrapped(line);
  const askedFor = (path: string): readonly string[] =>
    daemon.asked.filter((one) => one.path === path).map((one) => one.body);
  const gone = async (): Promise<void> => {
    daemon.answering(false);
    fake.lines.drop();
    await until(() => line.state().kind === "waiting");
    await turn();
  };
  const back = async (): Promise<void> => {
    daemon.answering(true);
    client.again();
    await until(() => line.state().kind === "up");
    await turn();
  };
  return { fake, daemon, line, client, live, askedFor, gone, back };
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
  test("a quiet conversation and the board are asked for the moment the line is up, once each, however many drops came before, and the conversation asks where it stands only when marked lost, which clears the mark", async () => {
    const side = await paired();
    const board = reading(side.client, side);
    const held = holdLive(side.client, MOSS, side.fake.clock);
    await until(() => board.seen.length === 1);
    await turn();
    const asked: number[][] = [];
    const marked: boolean[] = [];
    const sinces: (Since | null)[] = [];
    for (let drop = 0; drop < 12; drop += 1) {
      await side.gone();
      side.fake.clock.advance(20_000 + drop * 1_700);
      await turn();
      const before = [
        side.askedFor("/v1/live").length,
        side.askedFor("/v1/data/stream").length,
      ];
      marked.push(held.live.view().lost);
      await side.back();
      expect(held.live.view().lost).toBe(false);
      const lives = side.askedFor("/v1/live");
      asked.push([
        lives.length - before[0]!,
        side.askedFor("/v1/data/stream").length - before[1]!,
      ]);
      sinces.push((JSON.parse(lives.at(-1)!) as LiveAsk).since);
    }
    expect(asked).toEqual(Array.from({ length: 12 }, () => [1, 1]));
    expect(new Set(marked)).toEqual(new Set([false, true]));
    expect(sinces).toEqual(
      marked.map((lost) => (lost ? null : { epoch: "e-1", n: 4 })),
    );
    expect(board.seen).toHaveLength(13);
    board.stop();
    held.live.stop();
    side.client.stop();
  });

  test("a call is answered at once after more conversations were left than the line may ask at once", async () => {
    const side = await paired();
    const board = reading(side.client, side);
    for (let at = 0; at < DOOR_REQUESTS * 2; at += 1) {
      const held = holdLive(
        side.client,
        TendyId.spelled(`t-left-${at}`),
        side.fake.clock,
      );
      await turn();
      held.release();
    }
    let answered = false;
    void side.client
      .call("stored.read", { key: "k" })
      .then(() => (answered = true));
    await until(() => answered);
    board.stop();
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
    await turn();
    await side.gone();
    ended.live.stop();
    side.fake.clock.advance(60_000);
    await turn();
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
    await turn();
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
    await turn();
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
    await turn();
    let ups = 1;
    side.client.watch((state) => {
      if (state.kind === "up") ups += 1;
    });
    for (let second = 0; second < 40; second += 1) {
      side.fake.clock.advance(500);
      await turn();
      if (side.line.state().kind === "up") side.fake.lines.drop();
      side.fake.clock.advance(500);
      await turn();
    }
    expect(ups).toBeLessThan(12);
    expect(side.askedFor("/v1/live").length).toBeLessThanOrEqual(ups);
    expect(side.askedFor("/v1/data/stream").length).toBeLessThanOrEqual(ups);
    side.fake.clock.advance(STEADY_MS * 4);
    await turn();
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

  const hops = async (count: number): Promise<void> => {
    for (let at = 0; at < count; at += 1) await Promise.resolve();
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
    const asked = () => [
      side.askedFor("/v1/live").length,
      side.askedFor("/v1/data/stream").length,
    ];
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
      if (random() < 0.5) await turn();
      else await hops(Math.floor(random() * 160));
      side.fake.clock.advance(Math.floor(random() * 9_000));
      if (random() < 0.7) await turn();
      else await hops(Math.floor(random() * 160));
    }
    const mostlyAsked = Math.max(...asked());
    const upsThen = ups;
    await side.gone();
    side.fake.clock.advance(1_000 + Math.floor(random() * 60_000));
    await turn();
    const before = asked();
    await side.back();
    const atOnce = asked().map((count, at) => count - before[at]!);
    for (let second = 0; second < 90; second += 1) {
      side.fake.clock.advance(1_000);
      await turn();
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
    return { ended, atOnce, mostlyAsked, ups: upsThen };
  };

  test("over generated drops and returns the page ends where it ended before, asks for each thing at once when the line is back, and never twice on one line", async () => {
    for (let seed = 1; seed <= 25; seed += 1) {
      const before = await played(seed, (line) => line);
      const after = await played(seed, backAtOnce);
      expect([seed, after.ended]).toEqual([seed, before.ended]);
      expect([seed, after.atOnce]).toEqual([seed, [1, 1]]);
      expect(after.mostlyAsked).toBeLessThanOrEqual(after.ups);
    }
  });
});
