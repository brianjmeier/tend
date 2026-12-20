import { expect, test } from "bun:test";

import { AGREE_PUBLIC_BYTES } from "../../../../packages/world/src/index";
import {
  LINE_REQUEST_BYTES_BOUND,
  PROVE_MS,
} from "../../../../packages/protocol/src/phone";
import {
  ROUTE_FRAME_BOUND,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_REFUSED_CODE,
} from "../../../../packages/protocol/src/relay";
import {
  encodePlainControl,
  phoneHello,
  sealFingerprint,
} from "../../../../packages/protocol/src/seal";
import { unmarking } from "../../../../packages/protocol/test-support/unmarking";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import {
  BROKEN_CODE,
  BUSY_CODE,
  DONE_CODE,
  REFUSED_CODE,
  SEAL_OPEN_MS,
  SILENT_CODE,
} from "./door";
import {
  LINK_DIAL_MS,
  LINK_HELLO_MS,
  LINK_LADDER_MS,
  LINK_PING_MS,
} from "./link";
import { answering, NO_DATA, type Answering } from "./test-support/answering";
import { toldRelay, type Told } from "../../../relay/test-support/carried";
import {
  dialledBy,
  greeted,
  HOSTILE_RELAY,
  NONCE,
  sealedOn,
  type Hostile,
} from "./test-support/hostile-relay";
import {
  pipeAddressOf,
  sealedClient,
  type SealedClient,
} from "./test-support/phone";
import { passThrough } from "../../../relay/test-support/recording";
import { stalledLink, stallingLines } from "./test-support/stalling";
import { settle, waitFor } from "./test-support/waits";
import { TOLD } from "./told";

type Reason = keyof typeof TOLD;

const STOPPING_CODE = 1001;

const UNREACHED: Partial<Record<Reason, string>> = {
  sealBroken:
    "said only when the daemon's own cryptography throws while it seals or reads a frame; nothing a phone or a relay sends makes it throw",
  claimUnsigned:
    "said only when the daemon's own cryptography throws while it signs the claim; the relay's nonce is checked by the parser before signing",
};

const told = (reason: Reason, code: number): Told[] => [[code, TOLD[reason]]];

const toldBy = async (
  act: (side: Answering) => Promise<void>,
): Promise<readonly Told[]> => {
  const side = await answering(passThrough, {
    app: "the-app",
    data: NO_DATA,
    procedures: [],
  });
  await act(side);
  await settle();
  const said = toldRelay(side.relay.carried());
  side.owner.stop();
  return said;
};

const rawPipe = async (
  side: Answering,
): Promise<{
  send(bytes: Uint8Array<ArrayBuffer>): void;
  readonly closed: Promise<number>;
}> => {
  const closed = Promise.withResolvers<number>();
  const dialled = await side.fake.lines.dial(pipeAddressOf(side.pipes()), {
    text: () => {},
    bytes: () => {},
    closed: (code) => closed.resolve(code),
  });
  if (dialled.kind !== "open")
    throw new Error(`the pipe did not open: ${dialled.why}`);
  return { send: (bytes) => dialled.line.send(bytes), closed: closed.promise };
};

const paired = async (side: Answering): Promise<SealedClient> => {
  const client = await side.phone();
  const verdict = await client.pair(
    await side.code(),
    await side.fake.world.crypto.mint("sign"),
    "a phone",
    side.fingerprint,
  );
  if (verdict.kind !== "admitted")
    throw new Error(`the phone did not pair: ${verdict.why}`);
  return client;
};

const strangerSays = async (
  side: Answering,
  say: (client: SealedClient) => void,
): Promise<void> => {
  const client = await side.phone();
  await client.challenge();
  say(client);
  await client.closed;
};

const pairedSays = async (
  side: Answering,
  say: (client: SealedClient) => void,
): Promise<void> => {
  const client = await paired(side);
  say(client);
  await client.closed;
};

const keyless = (hello: Uint8Array): Uint8Array<ArrayBuffer> => {
  const changed = hello.slice();
  changed.fill(0, 1, 1 + AGREE_PUBLIC_BYTES);
  return changed;
};

const byPhone: readonly (readonly [
  Reason,
  number,
  (side: Answering) => Promise<void>,
])[] = [
  [
    "sealLate",
    SILENT_CODE,
    async (side) => {
      const raw = await rawPipe(side);
      side.fake.clock.advance(SEAL_OPEN_MS);
      await raw.closed;
    },
  ],
  [
    "notAHello",
    REFUSED_CODE,
    async (side) => {
      const raw = await rawPipe(side);
      raw.send(new Uint8Array(86));
      await raw.closed;
    },
  ],
  [
    "otherDaemon",
    REFUSED_CODE,
    async (side) => {
      const { crypto } = side.fake.world;
      const other = await sealFingerprint(
        crypto,
        (await crypto.mint("agree")).public,
      );
      const raw = await rawPipe(side);
      raw.send((await phoneHello(crypto, other)).hello);
      await raw.closed;
    },
  ],
  [
    "notAKey",
    REFUSED_CODE,
    async (side) => {
      const raw = await rawPipe(side);
      raw.send(
        keyless(
          (await phoneHello(side.fake.world.crypto, side.fingerprint)).hello,
        ),
      );
      await raw.closed;
    },
  ],
  [
    "notAFinish",
    REFUSED_CODE,
    async (side) => {
      const raw = await rawPipe(side);
      raw.send(
        (await phoneHello(side.fake.world.crypto, side.fingerprint)).hello,
      );
      raw.send(Uint8Array.from([3, 1, 2]));
      await raw.closed;
    },
  ],
  [
    "proveLate",
    SILENT_CODE,
    (side) =>
      strangerSays(side, () => {
        side.fake.clock.advance(PROVE_MS);
      }),
  ],
  [
    "strangerBody",
    REFUSED_CODE,
    (side) =>
      strangerSays(side, (client) =>
        client.sendAsk({
          kind: "request",
          id: 1,
          method: "POST",
          path: "/v1/rpc/tendies.list",
          bytes: 8,
        }),
      ),
  ],
  [
    "strayBytes",
    BROKEN_CODE,
    (side) =>
      strangerSays(side, (client) => client.sendPieces(9, new Uint8Array(4))),
  ],
  [
    "notAControl",
    BROKEN_CODE,
    (side) =>
      strangerSays(side, (client) =>
        client.sendPlain(encodePlainControl(JSON.stringify({ t: "x" }))),
      ),
  ],
  [
    "notAFrame",
    BROKEN_CODE,
    (side) =>
      strangerSays(side, (client) => client.sendPlain(Uint8Array.of(9))),
  ],
  [
    "tooShort",
    BROKEN_CODE,
    (side) => strangerSays(side, (client) => client.sendRaw(new Uint8Array(3))),
  ],
  [
    "noEndMark",
    BROKEN_CODE,
    async (side) => {
      const client = await sealedClient(
        side.fake.lines,
        unmarking(side.fake.world.crypto),
        side.pipes(),
        side.fingerprint,
      );
      await client.challenge();
      client.sendPlain(encodePlainControl(JSON.stringify({ t: "x" })));
      await client.closed;
    },
  ],
  [
    "notNext",
    BROKEN_CODE,
    async (side) => {
      const client = await side.phone();
      await client.request("GET", "/v1/health", null);
      const [first] = client.sentFrames();
      if (first === undefined) throw new Error("the phone sent nothing");
      client.sendRaw(first);
      await client.closed;
    },
  ],
  [
    "idInUse",
    BROKEN_CODE,
    (side) =>
      pairedSays(side, (client) => {
        client.sendAsk({
          kind: "request",
          id: 1,
          method: "POST",
          path: "/v1/rpc/tendies.list",
          bytes: 8,
        });
        client.sendAsk({
          kind: "request",
          id: 1,
          method: "POST",
          path: "/v1/rpc/tendies.list",
          bytes: 8,
        });
      }),
  ],
  [
    "tooMuchAtOnce",
    BUSY_CODE,
    (side) =>
      pairedSays(side, (client) => {
        client.sendAsk({
          kind: "request",
          id: 1,
          method: "POST",
          path: "/v1/rpc/tendies.list",
          bytes: LINE_REQUEST_BYTES_BOUND,
        });
        client.sendPieces(1, new Uint8Array(LINE_REQUEST_BYTES_BOUND - 1));
        client.sendAsk({
          kind: "request",
          id: 2,
          method: "POST",
          path: "/v1/rpc/tendies.list",
          bytes: 8,
        });
        client.sendPieces(2, new Uint8Array(8));
      }),
  ],
  [
    "lineDone",
    DONE_CODE,
    async (side) => {
      const client = await paired(side);
      await client.request("POST", "/v1/rpc/phone.unpair", {});
      await client.closed;
    },
  ],
  [
    "revoked",
    REFUSED_CODE,
    async (side) => {
      const client = await paired(side);
      const [device] = await side.owner.devices();
      if (device === undefined) throw new Error("no phone is paired");
      await side.owner.revoke(device.id);
      await client.closed;
    },
  ],
];

for (const [reason, code, act] of byPhone) {
  test(`a phone that provokes "${TOLD[reason]}" has its pipe closed with ${code} and those words, and nothing else is told to the relay`, async () => {
    expect(await toldBy(act)).toEqual(told(reason, code));
  });
}

const toldOnHostile = (hostile: Hostile): readonly Told[] => [
  ...hostile.relay.closed().map((one): Told => [one.code, one.reason]),
  ...hostile.relay.hungUp(),
];

const byRelay: readonly (readonly [
  Reason,
  number,
  "sealed" | "admitting",
  (hostile: Hostile) => Promise<void>,
])[] = [
  [
    "unclaimed",
    ROUTE_REFUSED_CODE,
    "sealed",
    async (hostile) => {
      hostile.relay.open(1);
      await waitFor(
        () => hostile.relay.closed().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "pipesFull",
    ROUTE_PIPES_FULL_CODE,
    "admitting",
    async (hostile) => {
      await greeted(hostile);
      for (let id = 1; id <= ROUTE_PIPES_PER_ROUTE + 1; id += 1)
        hostile.relay.open(id);
      await waitFor(
        () => hostile.relay.closed().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "unread",
    ROUTE_PIPE_BACKLOG_CODE,
    "sealed",
    async (hostile) => {
      await greeted(hostile);
      hostile.relay.open(1);
      await sealedOn(hostile, 1);
      for (let at = 0; at < 3; at += 1)
        hostile.relay.chunk(1, new Uint8Array(3 * 1024 * 1024));
      await waitFor(
        () => hostile.relay.closed().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "tooLarge",
    BROKEN_CODE,
    "sealed",
    async (hostile) => {
      await greeted(hostile);
      hostile.relay.open(1);
      await sealedOn(hostile, 1);
      hostile.relay.chunk(1, new Uint8Array(ROUTE_FRAME_BOUND + 1));
      await waitFor(
        () => hostile.relay.closed().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "challengedTwice",
    BROKEN_CODE,
    "sealed",
    async (hostile) => {
      await greeted(hostile);
      hostile.relay.challenge(NONCE);
      await waitFor(
        () => hostile.relay.hungUp().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "relaySilent",
    SILENT_CODE,
    "sealed",
    async (hostile) => {
      await greeted(hostile);
      hostile.fake.clock.advance(LINK_PING_MS);
      await settle();
      hostile.fake.clock.advance(LINK_PING_MS);
      await waitFor(
        () => hostile.relay.hungUp().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "greetLate",
    SILENT_CODE,
    "sealed",
    async (hostile) => {
      hostile.fake.clock.advance(LINK_HELLO_MS);
      await waitFor(
        () => hostile.relay.hungUp().length,
        (length) => length > 0,
      );
    },
  ],
  [
    "phoneOff",
    STOPPING_CODE,
    "sealed",
    async (hostile) => {
      await greeted(hostile);
      hostile.link.stop();
      await waitFor(
        () => hostile.relay.hungUp().length,
        (length) => length > 0,
      );
    },
  ],
];

for (const [reason, code, door, act] of byRelay) {
  test(`a relay that provokes "${TOLD[reason]}" is told ${code} and those words, and nothing else`, async () => {
    const hostile = await dialledBy(door);
    await act(hostile);
    await settle();
    const said = toldOnHostile(hostile);
    hostile.link.stop();
    expect(said).toEqual(told(reason, code));
  });
}

test(`a relay whose line opens after the daemon gave up on it is told "${TOLD.anotherLine}"`, async () => {
  const fake = fakeWorld(FAKE_START);
  const stalling = stallingLines();
  const link = await stalledLink(fake, stalling.lines, HOSTILE_RELAY);
  await settle();
  fake.clock.advance(LINK_DIAL_MS);
  await settle();
  fake.clock.advance(LINK_LADDER_MS[0]);
  await settle();
  stalling.pending[0]?.resolve({
    kind: "open",
    line: stalling.lineNamed("late"),
  });
  await settle();
  link.stop();
  expect(
    stalling.closed.map(([, code, reason]): Told => [code, reason]),
  ).toEqual(told("anotherLine", STOPPING_CODE));
});

test("every reason a daemon may tell a relay is provoked above, or named with why no phone or relay can provoke it", () => {
  const reached: readonly Reason[] = [
    ...byPhone.map(([reason]) => reason),
    ...byRelay.map(([reason]) => reason),
    "anotherLine",
  ];
  expect([...reached, ...Object.keys(UNREACHED)].sort()).toEqual(
    Object.keys(TOLD).sort(),
  );
});
