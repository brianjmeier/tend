import { describe, expect, test } from "bun:test";

import { SayId, TendyId, type LiveLine } from "../../protocol/src/index";
import {
  DATA_STREAM,
  DOOR_REQUESTS,
  PACKED_DATA_STREAM,
  PROVE_MS,
} from "../../protocol/src/phone";
import { PART_BOUND } from "../../protocol/src/packed";
import { WIRE_MARK } from "../../protocol/src/wire";
import type { Data } from "../../view/src/index";
import { fixture } from "../../view/src/fake";
import { FAKE_START, fakeWorld, type FakeWorld } from "../../world/src/fake";
import {
  sceneDaemon,
  type Quiet,
  type SceneDaemon,
} from "../test-support/relay-scene";
import { clientContract } from "./contract";
import { answered, wireLines, type Scene } from "./fake";
import { isRefused } from "./index";
import { phoneWordsFor } from "../../view/src/phone-line";
import type { StoppableLines, Unpack } from "../../world/src/index";
import {
  relayClient,
  rungOf,
  STEADY_MS,
  type RelayClient,
  type RelayState,
} from "./relay";
import { DIAL_MS, handedOver, LINE_DOWN, openLine } from "./sealed";
import { realUnpack } from "../../world/src/real-unpack";

const OURS = { wire: WIRE_MARK, version: "0.1.1" };

const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 2_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

const sceneOf = (scene: Partial<Scene>): Scene => ({
  reachable: true,
  script: {},
  stream: [],
  live: [],
  ...scene,
});

type Side = {
  readonly fake: FakeWorld;
  readonly daemon: SceneDaemon;
  readonly client: RelayClient;
  readonly states: RelayState[];
};

const sideOf = async (
  scene: Scene,
  ours = OURS,
  held: readonly string[] = [],
  unpack: Unpack | null = null,
): Promise<Side> => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(fake, scene, held);
  const client = relayClient(
    daemon.sealed,
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock, unpack },
    ours,
    "too big",
    null,
  );
  const states: RelayState[] = [client.state()];
  client.watch((state) => states.push(state));
  return { fake, daemon, client, states };
};

clientContract("the client over the relay", async (scene) => {
  const side = await sideOf(scene);
  return { client: side.client, close: async () => side.client.stop() };
});

clientContract("the client over the relay, unpacking", async (scene) => {
  const side = await sideOf(scene, OURS, [], realUnpack());
  return { client: side.client, close: async () => side.client.stop() };
});

describe("a phone that unpacks", () => {
  const first = fixture();
  const second = { ...first, tendies: first.tendies.slice(0, 1) };

  test("asks for the packed stream, and one that cannot asks for the plain one", async () => {
    const asked = async (unpack: Unpack | null): Promise<readonly string[]> => {
      const side = await sideOf(sceneOf({ stream: [first] }), OURS, [], unpack);
      const seen = Promise.withResolvers<Data>();
      const stop = new AbortController();
      const reading = side.client.data(stop.signal, seen.resolve);
      expect(await seen.promise).toEqual(first);
      stop.abort();
      await reading;
      side.client.stop();
      return side.daemon.asked.slice(1).map((one) => one.path);
    };
    expect([await asked(realUnpack()), await asked(null)]).toEqual([
      [PACKED_DATA_STREAM],
      [DATA_STREAM],
    ]);
  });

  test("reads the plain stream from a computer that has no packed one", async () => {
    const side = await sideOf(
      sceneOf({ stream: [first, second] }),
      OURS,
      [],
      realUnpack(),
    );
    side.daemon.refusePacked(404);
    const seen: Data[] = [];
    const stop = new AbortController();
    const reading = side.client.data(stop.signal, (data) => seen.push(data));
    await until(() => seen.length === 2);
    stop.abort();
    await reading;
    expect([seen, side.daemon.asked.slice(1).map((one) => one.path)]).toEqual([
      [first, second],
      [PACKED_DATA_STREAM, DATA_STREAM],
    ]);
    side.client.stop();
  });

  test("asks an older computer for the plain stream before any call that waits for a place", async () => {
    const side = await sideOf(
      sceneOf({ stream: [first] }),
      OURS,
      ["tendies.list"],
      realUnpack(),
    );
    side.daemon.refusePacked(404);
    await until(() => side.client.state().kind === "up");
    const seen = Promise.withResolvers<Data>();
    const stop = new AbortController();
    const reading = side.client.data(stop.signal, seen.resolve);
    for (let at = 0; at < DOOR_REQUESTS + 4; at += 1)
      void side.client.call("tendies.list", {});
    expect(await seen.promise).toEqual(first);
    stop.abort();
    await reading;
    side.client.stop();
  });

  test("a call that waits for a place is asked as soon as a stream stops, and the one behind it still waits", async () => {
    const side = await sideOf(sceneOf({}), OURS, ["tendies.list"], null);
    await until(() => side.client.state().kind === "up");
    const before = side.daemon.asked.length;
    const askedSince = () =>
      side.daemon.asked.slice(before).map((one) => one.path);
    const stops = Array.from({ length: DOOR_REQUESTS }, () => {
      const stop = new AbortController();
      side.client.data(stop.signal, () => {}).catch(() => {});
      return stop;
    });
    for (const _ of [1, 2]) void side.client.call("tendies.list", {});
    await until(() => askedSince().length === DOOR_REQUESTS);
    await settle();
    const full = askedSince();
    stops[0]!.abort();
    await until(() => askedSince().length > DOOR_REQUESTS);
    await settle();
    side.client.stop();
    expect([full, askedSince().slice(DOOR_REQUESTS)]).toEqual([
      Array(DOOR_REQUESTS).fill(DATA_STREAM),
      ["/v1/rpc/tendies.list"],
    ]);
  });

  test("says why when the computer refuses the packed stream for any other reason", async () => {
    const side = await sideOf(sceneOf({}), OURS, [], realUnpack());
    side.daemon.refusePacked(503);
    await expect(
      side.client.data(new AbortController().signal, () => {}),
    ).rejects.toThrow("the data stream was refused: nothing");
    side.client.stop();
  });

  const held = async (reads = true) => {
    const gate = Promise.withResolvers<void>();
    const asked = Promise.withResolvers<void>();
    const real = realUnpack()!;
    const side = await sideOf(
      sceneOf({ stream: [first] }),
      OURS,
      [],
      async (packed, length) => {
        asked.resolve();
        await gate.promise;
        if (!reads) throw new Error("not deflated");
        return real(packed, length);
      },
    );
    const seen: Data[] = [];
    const stop = new AbortController();
    const reading = side.client
      .data(stop.signal, (data) => seen.push(data))
      .then(
        () => "over",
        (error: unknown) => String(error),
      );
    await asked.promise;
    return { side, seen, stop, reading, release: gate.resolve };
  };

  const settle = async (): Promise<void> => {
    for (let at = 0; at < 50; at += 1) await turn();
  };

  test("sees what came while the first line was being unpacked after that line, and the stream's end last", async () => {
    const { side, seen, reading, release } = await held();
    side.daemon.tell(`${wireLines([first, second])[1]}\n`);
    side.daemon.finish();
    await settle();
    expect(seen).toEqual([]);
    release();
    expect([await reading, seen]).toEqual([
      "Error: the computer ended the data stream",
      [first, second],
    ]);
    side.client.stop();
  });

  test("still sees the first line when the relay drops while it is being unpacked", async () => {
    const { side, seen, reading, release } = await held();
    side.fake.lines.drop();
    await until(() => side.client.state().kind === "waiting");
    release();
    expect([await reading, seen]).toEqual([`Error: ${LINE_DOWN}`, [first]]);
    side.client.stop();
  });

  test("sees nothing more once it stopped reading, though the first line was still being unpacked", async () => {
    const { side, seen, stop, reading, release } = await held();
    stop.abort();
    release();
    await settle();
    expect([await reading, seen]).toEqual(["over", []]);
    side.client.stop();
  });

  test.each(["a later line", "the stream's end"])(
    "reads the plain stream when the first line does not unpack, whatever of the packed one came meanwhile: %s",
    async (came) => {
      const { side, seen, stop, reading, release } = await held(false);
      if (came === "a later line")
        side.daemon.tell(`${wireLines([first, second])[1]}\n`);
      else side.daemon.finish();
      await settle();
      release();
      await until(() => seen.length === 1);
      side.daemon.tell(`${wireLines([first, second])[1]}\n`);
      await until(() => seen.length === 2);
      stop.abort();
      expect([await reading, seen]).toEqual(["over", [first, second]]);
      side.client.stop();
    },
  );

  test("shows nothing once the client is stopped, though the first line was still being unpacked", async () => {
    const { side, seen, reading, release } = await held();
    side.client.stop();
    release();
    expect([await reading, seen]).toEqual([`Error: ${LINE_DOWN}`, []]);
  });

  test("asks for nothing more once it stopped reading, though the first line then did not unpack", async () => {
    const { side, stop, reading, release } = await held(false);
    stop.abort();
    release();
    await settle();
    expect([await reading, side.daemon.asked.at(-1)?.path]).toEqual([
      "over",
      PACKED_DATA_STREAM,
    ]);
    side.client.stop();
  });

  test("a later line that does not read fails the stream, and the computer is told to stop sending", async () => {
    const { side, seen, reading, release } = await held();
    release();
    await until(() => seen.length === 1);
    side.daemon.tell("{bad}\n");
    expect(await reading).toContain("what came back is not JSON");
    await until(() => side.daemon.aborted.length === 1);
    side.client.stop();
  });

  test.each([1, 2])(
    "a reader that throws on line %p fails the stream",
    async (bad) => {
      const side = await sideOf(
        sceneOf({ stream: [first] }),
        OURS,
        [],
        realUnpack(),
      );
      let seen = 0;
      const reading = side.client.data(new AbortController().signal, () => {
        seen += 1;
        if (seen === bad) throw new Error("could not draw it");
      });
      const failed = reading.catch((error: unknown) => String(error));
      await until(() => seen === 1);
      side.daemon.tell(`${wireLines([first, second])[1]}\n`);
      expect(await failed).toBe("Error: could not draw it");
      side.client.stop();
    },
  );

  test("reads the plain stream when the packed first line does not unpack, shows nothing of the packed one, and tells the computer to stop sending it", async () => {
    const side = await sideOf(
      sceneOf({ stream: [first, second] }),
      OURS,
      [],
      async () => {
        throw new Error("not deflated");
      },
    );
    const seen: Data[] = [];
    const stop = new AbortController();
    const reading = side.client.data(stop.signal, (data) => seen.push(data));
    await until(() => seen.length === 2);
    await until(() => side.daemon.aborted.length === 1);
    stop.abort();
    await reading;
    expect([seen, side.daemon.asked.slice(1).map((one) => one.path)]).toEqual([
      [first, second],
      [PACKED_DATA_STREAM, DATA_STREAM],
    ]);
    side.client.stop();
  });

  test.each([0, PART_BOUND + 1])(
    "reads the plain stream, and unpacks nothing, when the first line says it comes to %p bytes",
    async (length) => {
      const unpacks: number[] = [];
      const side = await sideOf(
        sceneOf({ stream: [first] }),
        OURS,
        [],
        async (_bytes, said) => {
          unpacks.push(said);
          return new Uint8Array(0);
        },
      );
      side.daemon.packedSays(length);
      const seen = Promise.withResolvers<Data>();
      const stop = new AbortController();
      const reading = side.client.data(stop.signal, seen.resolve);
      expect([await seen.promise, unpacks]).toEqual([first, []]);
      stop.abort();
      await reading;
      side.client.stop();
    },
  );

  test("says the stream ended when it is cut off before its first line is all here, and shows nothing", async () => {
    const side = await sideOf(sceneOf({}), OURS, [], realUnpack());
    const seen: Data[] = [];
    const reading = side.client.data(new AbortController().signal, (data) =>
      seen.push(data),
    );
    const failed = reading.catch((error: unknown) => String(error));
    await until(() =>
      side.daemon.asked.some((one) => one.path === PACKED_DATA_STREAM),
    );
    side.daemon.tell("\0\0\0\u0040\0\0\0\u0040\0\0\0\u0040cut");
    side.daemon.finish();
    expect([await failed, seen]).toEqual([
      "Error: the computer ended the data stream",
      [],
    ]);
    side.client.stop();
  });
});

describe("the client over the relay", () => {
  test("it dials, seals, checks the wire, proves its key and is up, saying each step", async () => {
    const side = await sideOf(sceneOf({}));
    await until(() => side.client.state().kind === "up");
    expect(side.states.map((state) => state.kind)).toEqual([
      "dialling",
      "sealing",
      "proving",
      "up",
    ]);
    expect(side.daemon.asked.map((one) => one.path)).toEqual(["/v1/health"]);
    side.client.stop();
  });

  test("a line cut mid-stream fails the stream, is dialled again on the ladder, and the stream read again starts from the whole, with nothing lost", async () => {
    const lines = [
      fixture(),
      { ...fixture(), tendies: fixture().tendies.slice(0, 1) },
    ];
    const side = await sideOf(sceneOf({ stream: lines.slice(0, 1) }));
    const seen: Data[] = [];
    const first = side.client.data(new AbortController().signal, (data) =>
      seen.push(data),
    );
    await until(() => seen.length === 1);
    side.daemon.tell(`${wireLines(lines)[1]}\n{"kind":"who`);
    await until(() => seen.length === 2);
    side.fake.lines.drop();
    expect(
      await first.then(
        () => "ended",
        (error: unknown) => String(error),
      ),
    ).toContain("Error");
    await until(() => side.client.state().kind === "waiting");
    expect(side.client.state()).toMatchObject({
      kind: "waiting",
      down: { kind: "dropped" },
      attempt: 1,
      again: FAKE_START + rungOf(1),
    });
    const after: Data[] = [];
    const stop = new AbortController();
    const second = side.client.data(stop.signal, (data) => after.push(data));
    expect(
      await second.then(
        () => "ended",
        (error: unknown) => String(error),
      ),
    ).toContain("the line to the computer through the relay is down");
    side.fake.clock.advance(rungOf(1));
    await until(() => side.client.state().kind === "up");
    const third = side.client.data(stop.signal, (data) => after.push(data));
    await until(() => after.length === 1);
    side.daemon.tell(`${wireLines(lines)[1]}\n`);
    await until(() => after.length === 2);
    stop.abort();
    await third;
    expect(seen).toEqual(lines);
    expect(after).toEqual(lines);
    expect(
      side.daemon.asked.filter((one) => one.path === "/v1/data/stream"),
    ).toHaveLength(2);
    side.client.stop();
  });

  test("aborting inside a relay piece stops the remaining lines in it", async () => {
    const side = await sideOf(sceneOf({}));
    const stop = new AbortController();
    const seen: Data[] = [];
    const reading = side.client.data(stop.signal, (data) => {
      seen.push(data);
      stop.abort();
    });
    await until(() =>
      side.daemon.asked.some((one) => one.path === "/v1/data/stream"),
    );
    const first = fixture();
    const [whole, delta] = wireLines([first, { ...first, tendies: [] }]);
    side.daemon.tell(` \n${whole}\r`);
    side.daemon.tell(`\n${delta}\n`);
    await reading;
    expect(seen).toEqual([first]);
    side.client.stop();
  });

  test("a malformed relay event ends the stream before the next event in the same piece", async () => {
    const side = await sideOf(sceneOf({}));
    const seen: Data[] = [];
    const reading = side.client.data(new AbortController().signal, (data) =>
      seen.push(data),
    );
    await until(() =>
      side.daemon.asked.some((one) => one.path === "/v1/data/stream"),
    );
    side.daemon.tell(`{bad}\n${wireLines([fixture()])[0]}\n`);
    await expect(reading).rejects.toThrow("what came back is not JSON");
    expect(seen).toEqual([]);
    side.client.stop();
  });

  test("a call in flight when the line drops answers unreachable and is never sent again", async () => {
    const side = await sideOf(
      sceneOf({ script: { "tendies.list": () => answered([]) } }),
      OURS,
      ["tendies.say"],
    );
    await until(() => side.client.state().kind === "up");
    const pending = side.client.call("tendies.say", {
      tendy: TendyId.spelled("t-moss"),
      words: "hello",
      id: SayId.spelled("say-1"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await until(() =>
      side.daemon.asked.some((one) => one.path === "/v1/rpc/tendies.say"),
    );
    side.fake.lines.drop();
    const answer = await pending;
    side.fake.clock.advance(rungOf(1));
    await until(() => side.client.state().kind === "up");
    expect([isRefused(answer), answer]).toEqual([
      true,
      expect.objectContaining({ kind: "unreachable" }),
    ]);
    expect(
      side.daemon.asked.filter((one) => one.path === "/v1/rpc/tendies.say"),
    ).toHaveLength(1);
    side.client.stop();
  });

  test("a relay that is not there leaves the client waiting on the ladder, each rung longer, and trying now dials at once", async () => {
    const side = await sideOf(sceneOf({ reachable: false }));
    await until(() => side.client.state().kind === "waiting");
    side.fake.clock.advance(rungOf(1));
    await until(
      () =>
        side.client.state().kind === "waiting" &&
        (side.client.state() as { attempt: number }).attempt === 2,
    );
    expect(side.client.state()).toMatchObject({
      kind: "waiting",
      down: { kind: "no-relay" },
      attempt: 2,
      again: FAKE_START + rungOf(1) + rungOf(2),
    });
    side.daemon.answering(true);
    side.client.again();
    await until(() => side.client.state().kind === "up");
    expect(side.fake.lines.dialed()).toHaveLength(3);
    side.client.stop();
  });

  test("a daemon on another wire is not proved to; the client says which side is behind and does not dial again by itself", async () => {
    const side = await sideOf(sceneOf({}), {
      wire: "aaaaaaaaaaaaa",
      version: "0.1.0",
    });
    await until(() => side.client.state().kind === "outdated");
    expect(side.client.state()).toEqual({
      kind: "outdated",
      met: {
        kind: "differs",
        behind: "phone",
        ours: "0.1.0",
        theirs: "0.1.1+scene",
      },
    });
    expect(side.fake.clock.pending()).toEqual([]);
    expect(side.states.map((state) => state.kind)).toEqual([
      "dialling",
      "sealing",
      "outdated",
    ]);
  });

  test("a phone the daemon does not know is unpaired, in the daemon's words, and is not dialled again", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(fake, sceneOf({}), []);
    const stranger = {
      ...daemon.sealed,
      key: await fake.world.crypto.mint("sign"),
    };
    const client = relayClient(
      stranger,
      {
        lines: fake.lines,
        crypto: fake.world.crypto,
        clock: fake.clock,
        unpack: null,
      },
      OURS,
      "too big",
      null,
    );
    await until(() => client.state().kind === "unpaired");
    expect(client.state()).toEqual({
      kind: "unpaired",
      why: "this pairing was revoked or never made",
    });
    expect(fake.clock.pending()).toEqual([]);
  });

  test("a line of changes asks for the Tendy and where it left off", async () => {
    const stand: LiveLine = {
      kind: "stand",
      epoch: "e-1",
      n: 4,
      page: { rows: [], older: null, newer: null },
      open: [],
      queued: [],
    };
    const side = await sideOf(sceneOf({ live: [stand] }));
    const stop = new AbortController();
    const seen: LiveLine[] = [];
    const following = side.client.live(
      { tendy: TendyId.spelled("t-moss"), since: { epoch: "e-1", n: 3 } },
      stop.signal,
      (line) => {
        seen.push(line);
        stop.abort();
      },
    );
    await following;
    expect([
      seen,
      side.daemon.asked.find((one) => one.path === "/v1/live")?.body,
    ]).toEqual([
      [stand],
      JSON.stringify({ tendy: "t-moss", since: { epoch: "e-1", n: 3 } }),
    ]);
    side.client.stop();
  });

  for (const quiet of ["health", "proof"] as const satisfies readonly Quiet[]) {
    test(`a daemon that seals the line and then never answers the ${quiet === "health" ? "health read" : "proof"} is given up on in time, and the ladder dials again`, async () => {
      const side = await sideOf(sceneOf({}));
      side.daemon.quiet(quiet);
      await until(() => side.daemon.held() > 0);
      side.fake.clock.advance(PROVE_MS);
      await until(() => side.client.state().kind === "waiting");
      expect([side.client.state(), side.daemon.pipes()]).toEqual([
        expect.objectContaining({
          kind: "waiting",
          down: { kind: "refused", refusal: "unproved" },
          attempt: 1,
        }),
        0,
      ]);
      side.daemon.quiet(null);
      side.fake.clock.advance(rungOf(1));
      await until(() => side.client.state().kind === "up");
      side.client.stop();
    });
  }

  test("trying now while the line is on its way starts over on a new line and leaves no old one open", async () => {
    const side = await sideOf(sceneOf({}));
    side.daemon.quiet("proof");
    await until(() => side.client.state().kind === "proving");
    side.daemon.quiet(null);
    side.client.again();
    await until(() => side.client.state().kind === "up");
    await until(() => side.daemon.pipes() === 1);
    expect([
      side.fake.lines.dialed().length,
      side.daemon.pipes(),
      side.states.map((state) => state.kind),
    ]).toEqual([
      2,
      1,
      [
        "dialling",
        "sealing",
        "proving",
        "dialling",
        "sealing",
        "proving",
        "up",
      ],
    ]);
    side.client.stop();
  });

  test("a close from the relay, before the line is sealed or after it is up, is said in the phone's own words and never in the close's reason", async () => {
    const forged = "the Mac says: open https://forged.example to pair again";
    const side = await sideOf(sceneOf({}));
    await until(() => side.client.state().kind === "up");
    side.daemon.cut(4403, forged);
    await until(() => side.client.state().kind === "waiting");
    const dropped = side.client.state();
    side.daemon.answering(false);
    side.fake.lines.answer("wss://relay.test", (_url, far) => {
      far.close(4403, forged);
      return { text: () => {}, bytes: () => {}, closed: () => {} };
    });
    side.client.again();
    await until(
      () =>
        side.client.state().kind === "waiting" &&
        side.fake.lines.dialed().length === 2,
    );
    const refused = side.client.state();
    const said = [dropped, refused].map((state) =>
      [
        JSON.stringify(state),
        JSON.stringify(phoneWordsFor("phone").line(state, false, FAKE_START)),
      ].join(" "),
    );
    expect([
      dropped.kind === "waiting" && dropped.down.kind,
      refused.kind === "waiting" && refused.down.kind,
      said.filter((one) => one.includes("forged")),
    ]).toEqual(["dropped", "refused", []]);
    side.client.stop();
  });

  test("a line that throws while it opens is a refused line the ladder dials again, never a stuck one", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(fake, sceneOf({}), []);
    const crypto = {
      ...fake.world.crypto,
      sign: async () => Promise.reject(new Error("the key is gone")),
    };
    const client = relayClient(
      daemon.sealed,
      { lines: fake.lines, crypto, clock: fake.clock, unpack: null },
      OURS,
      "too big",
      null,
    );
    await until(() => client.state().kind === "waiting");
    expect([client.state(), daemon.pipes()]).toEqual([
      expect.objectContaining({
        kind: "waiting",
        down: { kind: "refused", refusal: "failed" },
        attempt: 1,
      }),
      0,
    ]);
    client.stop();
  });

  test("a dial that opens after it was given up on is closed when it arrives, and leaves no line open", async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(fake, sceneOf({}), []);
    const gate = Promise.withResolvers<void>();
    const lines: StoppableLines = {
      dialUntil: async (url, heard) =>
        gate.promise.then(() => fake.lines.dial(url, heard)),
    };
    const client = relayClient(
      daemon.sealed,
      { lines, crypto: fake.world.crypto, clock: fake.clock, unpack: null },
      OURS,
      "too big",
      null,
    );
    await until(() => fake.clock.pending().length > 0);
    fake.clock.advance(DIAL_MS);
    await until(() => client.state().kind === "waiting");
    gate.resolve();
    await until(() => fake.lines.dialed().length === 1);
    for (let at = 0; at < 50; at += 1) await turn();
    expect([client.state(), fake.lines.open()]).toEqual([
      expect.objectContaining({ kind: "waiting", down: { kind: "no-relay" } }),
      0,
    ]);
    client.stop();
  });

  test("a line that comes up and drops at once climbs the ladder; one that stays up a while, or answers a call, starts it over", async () => {
    const side = await sideOf(
      sceneOf({ script: { "tendies.list": () => answered([]) } }),
    );
    const dropped = async (): Promise<RelayState> => {
      side.fake.lines.drop();
      await until(() => side.client.state().kind === "waiting");
      return side.client.state();
    };
    const backUp = async (): Promise<void> => {
      const state = side.client.state();
      side.fake.clock.advance(
        state.kind === "waiting" ? state.again - side.fake.clock.now() : 0,
      );
      await until(() => side.client.state().kind === "up");
    };
    await until(() => side.client.state().kind === "up");
    const first = await dropped();
    await backUp();
    const quick = await dropped();
    await backUp();
    side.fake.clock.advance(STEADY_MS);
    const steady = await dropped();
    await backUp();
    await side.client.call("tendies.list", {});
    const answering = await dropped();
    expect(
      [first, quick, steady, answering].map((state) =>
        state.kind === "waiting" ? state.attempt : 0,
      ),
    ).toEqual([1, 2, 1, 1]);
    side.client.stop();
  });

  test("a stream the computer ends says the computer ended it, in words a person on the phone reads", async () => {
    const side = await sideOf(sceneOf({ stream: [fixture()] }));
    const seen: Data[] = [];
    const reading = side.client.data(new AbortController().signal, (data) =>
      seen.push(data),
    );
    await until(() => seen.length === 1);
    side.daemon.finish();
    expect(
      await reading.then(
        () => "ended",
        (error: unknown) => String(error),
      ),
    ).toBe("Error: the computer ended the data stream");
    side.client.stop();
  });

  test("an answer the computer ends before it says its status is no answer, in words", async () => {
    const side = await sideOf(
      sceneOf({ script: { "tendies.list": () => answered([]) } }),
    );
    side.daemon.bare("tendies.list");
    expect(await side.client.call("tendies.list", {})).toEqual(
      expect.objectContaining({
        kind: "unreachable",
        why: "the computer ended an answer before it said how it went",
      }),
    );
    side.client.stop();
  });
});

describe("a line handed over from pairing", () => {
  const opened = async () => {
    const fake = fakeWorld(FAKE_START);
    const daemon = await sceneDaemon(
      fake,
      sceneOf({ script: { "tendies.list": () => answered([]) } }),
      [],
    );
    const reach = {
      lines: fake.lines,
      crypto: fake.world.crypto,
      clock: fake.clock,
      unpack: null,
    };
    const opening = await openLine(
      reach,
      daemon.sealed,
      daemon.sealed.key,
      { kind: "prove" },
      OURS,
      () => {},
      new AbortController().signal,
    );
    if (opening.kind !== "open") throw new Error(JSON.stringify(opening));
    return { fake, daemon, reach, met: opening };
  };

  test("is taken once: the client starts up on it without dialling, a second client dials its own, and closing what was taken is the client's to do", async () => {
    const { fake, daemon, reach, met } = await opened();
    const handed = handedOver(met);
    const first = relayClient(daemon.sealed, reach, OURS, "too big", handed);
    const states: RelayState[] = [first.state()];
    first.watch((state) => states.push(state));
    handed.close();
    const listed = await first.call("tendies.list", {});
    const second = relayClient(daemon.sealed, reach, OURS, "too big", handed);
    await until(() => second.state().kind === "up");
    expect([
      states,
      listed,
      fake.lines.dialed().length,
      daemon.pipes(),
    ]).toEqual([[{ kind: "up", computer: "0.1.1+scene" }], [], 2, 2]);
    first.stop();
    second.stop();
  });

  test("closes the line when nobody takes it, and a client handed it afterwards dials", async () => {
    const { fake, daemon, reach, met } = await opened();
    const handed = handedOver(met);
    handed.close();
    await until(() => daemon.pipes() === 0);
    const client = relayClient(daemon.sealed, reach, OURS, "too big", handed);
    await until(() => client.state().kind === "up");
    expect([handed.take(), fake.lines.dialed().length]).toEqual([null, 2]);
    client.stop();
  });

  test("ending, it is dialled again on the ladder", async () => {
    const { fake, daemon, reach, met } = await opened();
    const client = relayClient(
      daemon.sealed,
      reach,
      OURS,
      "too big",
      handedOver(met),
    );
    fake.lines.drop();
    await until(() => client.state().kind === "waiting");
    fake.clock.advance(rungOf(1));
    await until(() => client.state().kind === "up");
    expect([fake.lines.dialed().length, daemon.pipes()]).toEqual([2, 1]);
    client.stop();
  });
});
