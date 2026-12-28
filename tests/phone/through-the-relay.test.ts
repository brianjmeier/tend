import { expect, test } from "bun:test";

import {
  phone,
  phoneKeys,
  phoneTurnOf,
} from "../../apps/daemon/src/phone/index";
import { procedure, serve } from "../../apps/daemon/src/serve/index";
import { pulse } from "../../apps/daemon/src/serve/pulse";
import { base64UrlOf, fromBase64Url } from "../../packages/protocol/src/keys";
import {
  SEAL_FINISH_BYTES,
  SEAL_HELLO_BYTES,
  SEAL_WELCOME_BYTES,
} from "../../packages/protocol/src/seal";
import { done } from "../../packages/tend/src/answers";
import { pushKey } from "../../packages/protocol/src/notifications";
import {
  BuildId,
  SayId,
  RoleId,
  SettingId,
  TendyId,
  type DaemonHealth,
  type LiveLine,
} from "../../packages/protocol/src/index";
import { readPairingLink } from "../../packages/protocol/src/phone";
import { ackBatcher, routeIdOf } from "../../packages/protocol/src/relay";
import { WIRE_MARK } from "../../packages/protocol/src/wire";
import {
  controlsCarried,
  dialsCarried,
  markersCarried,
  phoneAcks,
  pipeBytes,
  pipeLines,
  textMarker,
  toldRelay,
  type Marker,
} from "../../apps/relay/test-support/carried";
import { relayInProcess } from "../../apps/relay/test-support/recording";
import type { Data } from "../../packages/view/src/index";
import { fixture } from "../../packages/view/src/fake";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
} from "../../packages/world/src/fake";
import { isRefused } from "../../packages/client/src/index";
import { pairFrom, unpairFrom } from "../../packages/client/src/pairing";
import { DONE_CODE } from "../../apps/daemon/src/phone/door";
import { TOLD } from "../../apps/daemon/src/phone/told";
import { relayClient } from "../../packages/client/src/relay";
import { relayHereIn } from "../../apps/daemon/src/phone/test-support/relay-here";
import { NOTHING_REACHED } from "../../apps/daemon/src/phone/test-support/reach";
import { realUnpack } from "../../packages/world/src/real-unpack";

const RELAY = "https://relay.test";
const FOLDER = "/daemon/phone";
const APP = "marker-app-credential-Wd6";
const OURS = { wire: WIRE_MARK, version: "0.1.1" };
const HEALTH: DaemonHealth = {
  status: "ready",
  instance: "instance-1",
  build: BuildId.spelled("0.1.1+relay-proof"),
  startedAt: "2026-11-23T09:00:00.000Z",
};
const STAND: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 0,
  page: { rows: [], older: null, newer: null },
  open: [],
  queued: [],
};

const NAME = "Phone named Zq7Kp4Wm";
const ASKED = "t-asked-Rv3Hn8Xc2Lq";
const ANSWERED = "answered Bm5Tj9Ds6Gy";
const STREAMED = "streamed Fw2Nc7Qk4Pz";
const CALLED = "tendies.draft";
const REFUSED_CALL = "settings.write";
const REFUSED_WORDS = "is not one a phone may call";
const PAST_ONE_ACK = 70_000;
const TAG_BYTES = 16;

const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 4_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

const present = (name: string, value: string | undefined | null): string => {
  if (value === undefined || value === null || value === "")
    throw new Error(`${name} is missing`);
  return value;
};

const keyMarkers = (
  name: string,
  value: string | undefined,
): readonly Marker[] => {
  const text = present(name, value);
  const bytes = fromBase64Url(text);
  if (bytes === null) throw new Error(`${name} is not base64url`);
  return [textMarker(name, text), { name: `${name}, as bytes`, bytes }];
};

const batched = (lengths: readonly number[]): number[] => {
  const acks: number[] = [];
  const ack = ackBatcher((bytes) => acks.push(bytes));
  lengths.forEach(ack);
  return acks;
};

const isSealedSize = (bytes: number): boolean => {
  const filled = bytes - TAG_BYTES;
  return (
    [256, 1024, 4096].includes(filled) || (filled > 0 && filled % 16_384 === 0)
  );
};

type Sizes = {
  readonly opening: readonly number[];
  readonly unsized: readonly number[];
  readonly frames: number;
};

const sizesOf = (frames: readonly Uint8Array[], opening: number): Sizes => ({
  opening: frames.slice(0, opening).map((frame) => frame.length),
  unsized: frames
    .slice(opening)
    .map((frame) => frame.length)
    .filter((bytes) => !isSealedSize(bytes)),
  frames: frames.length - opening,
});

test("the relay the real phone talks through learns nothing: it is dialled only at the route's two doors and the phone goes on with the line it paired on, every control the phone sends holds the value it must, every sealed frame is one of the seal's sizes, and a phone that unpairs itself shows only as a line ending", async () => {
  const fake = fakeWorld(FAKE_START);
  const { crypto } = fake.world;
  const relay = relayInProcess(fake.lines, RELAY, {
    clock: fake.clock,
    random: fake.world.random,
    crypto,
  });
  const asked: unknown[] = [];
  const streamed: Data = {
    ...fixture(),
    tendies: fixture().tendies.map((tendy, at) =>
      at === 0 ? { ...tendy, name: STREAMED } : tendy,
    ),
    roles: [
      ...fixture().roles,
      {
        id: RoleId.spelled("filler"),
        name: "f".repeat(PAST_ONE_ACK),
        palette: "role-3",
        offeredFirst: false,
        pickable: true,
        worksIn: "folder",
      },
    ],
  };
  const front = serve({
    clock: manualClock(FAKE_START),
    drew: () => {},
    held: (_name, work) => work(),
    holds: async () => ({
      kind: "whole",
      status: 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health: HEALTH,
    app: APP,
    holder: () => null,
    procedures: [
      procedure("shares.receive", "app", async () => done("accepted", true)),
      procedure(CALLED, "app", async (input) => {
        asked.push(input);
        return ANSWERED;
      }),
    ],
    mcp: {
      waiting: () => null,
      list: async () => [],
      call: async () =>
        ({
          kind: "refused",
          refusal: { kind: { kind: "invalid" }, why: "no tools" },
        }) as never,
    },
    data: () => streamed,
    startingBoards: () => [],
    live: () => ({
      kind: "follows",
      lines: (async function* () {
        yield STAND;
      })(),
    }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  });
  const owner = phone({
    world: fake.world,
    folder: FOLDER,
    serve: front,
    app: APP,
    reach: NOTHING_REACHED,
    relayHere: relayHereIn(fake.world.processes),
    changed: () => {},
    report: () => {},
  });
  await owner.turn(phoneTurnOf("on", RELAY, "off"));
  await until(() => owner.state().kind === "up");
  const keys = await phoneKeys(fake.world, FOLDER);
  const route = present(
    "the route",
    await routeIdOf(crypto, keys.signing.public),
  );
  const started = await owner.pair();
  if (started.kind !== "read") throw new Error("pairing did not start");
  const link = readPairingLink(started.answer.link);
  if (link === null) throw new Error("the daemon's link does not read");
  const reach = {
    lines: fake.lines,
    crypto,
    clock: fake.clock,
    unpack: realUnpack(),
  };

  const paired = await pairFrom(
    started.answer.link,
    NAME,
    reach,
    OURS,
    () => {},
    new AbortController().signal,
  );
  if (paired.kind !== "paired")
    throw new Error(`the phone did not pair: ${JSON.stringify(paired)}`);
  const client = relayClient(
    paired.pairing,
    reach,
    OURS,
    "too big",
    paired.line,
  );
  await until(() => client.state().kind === "up");
  const answer = await client.call(CALLED, { tendy: TendyId.spelled(ASKED) });
  const seen: Data[] = [];
  const stop = new AbortController();
  const reading = client.data(stop.signal, (data) => seen.push(data));
  await until(() => seen.length === 1);
  stop.abort();
  await reading;
  fake.env.set("TEND_FCM_CREDENTIALS", "/test/credentials");
  const token = "registration-secret-android";
  const key = await pushKey(
    crypto,
    paired.pairing.key.secret,
    paired.pairing.device,
  );
  const shared = "What I shared from the browser";
  expect(await client.call("phone.push", { kind: "fcm", key, token })).toEqual(
    done("push", "fcm"),
  );
  expect(
    await client.call("shares.receive", {
      id: SayId.spelled("share-01"),
      text: shared,
    }),
  ).toEqual(done("accepted", true));
  const refused = await client.call(REFUSED_CALL, {
    tendy: TendyId.spelled(ASKED),
    id: SettingId.spelled("gate.safety"),
    path: [],
    value: "yolo",
  });
  const left = await unpairFrom(client, fake.clock);
  for (let at = 0; at < 50; at += 1) await turn();
  const listed = await owner.devices();
  client.stop();
  owner.stop();
  relay.stop();

  expect([
    answer,
    asked,
    seen[0]?.tendies[0]?.name,
    isRefused(refused) ? refused.why : "answered",
    left,
    listed,
  ]).toEqual([
    ANSWERED,
    [{ tendy: ASKED }],
    STREAMED,
    `${REFUSED_CALL} ${REFUSED_WORDS}`,
    "confirmed",
    [],
  ]);

  const carried = relay.carried();
  const markers: readonly Marker[] = [
    textMarker("the shared text", shared),
    textMarker("the push key", key),
    textMarker("the push address", token),
    textMarker("the pairing code", link.code),
    textMarker("the device's name", NAME),
    textMarker("the paired device's id", paired.pairing.device),
    ...keyMarkers(
      "the device's public key",
      base64UrlOf(paired.pairing.key.public),
    ),
    ...keyMarkers(
      "the device's private key",
      base64UrlOf(paired.pairing.key.secret),
    ),
    ...keyMarkers(
      "the daemon's route key, private",
      base64UrlOf(keys.signing.secret),
    ),
    ...keyMarkers(
      "the daemon's seal key, private",
      base64UrlOf(keys.agreement.secret),
    ),
    textMarker("the call's name", CALLED),
    textMarker("a request's path", "/v1/rpc/"),
    textMarker("the data stream's path", "/v1/data/stream"),
    textMarker("the input", ASKED),
    textMarker("the answer", ANSWERED),
    textMarker("the stream's content", STREAMED),
    textMarker("the refused call", REFUSED_CALL),
    textMarker("the refusal's words", REFUSED_WORDS),
    textMarker("the app's credential", APP),
    textMarker("the call that unpairs", "phone.unpair"),
    textMarker("the daemon's answer to it", "unpaired"),
  ];
  expect(markersCarried(carried, markers)).toEqual([]);
  expect(toldRelay(carried)).toEqual([[DONE_CODE, TOLD.lineDone]]);

  expect(dialsCarried(carried)).toEqual([
    `wss://relay.test/r/${route}/endpoint`,
    `wss://relay.test/r/${route}/pipe`,
  ]);
  expect(
    controlsCarried(carried).filter((one) => one.startsWith("pipe ")),
  ).toEqual(["pipe heard ack"]);

  const lines = pipeLines(carried);
  const acks = lines.map((line) => phoneAcks(carried, line));
  expect(acks).toEqual(
    lines.map((line) =>
      batched(pipeBytes(carried, line, "sent").map((frame) => frame.length)),
    ),
  );
  expect(acks.map((one) => one.length > 0)).toEqual([true]);

  const sizes = lines.map((line) => ({
    fromPhone: sizesOf(pipeBytes(carried, line, "heard"), 2),
    toPhone: sizesOf(pipeBytes(carried, line, "sent"), 1),
  }));
  expect(
    sizes.map((one) => ({
      fromPhone: one.fromPhone.opening,
      toPhone: one.toPhone.opening,
      unsized: [...one.fromPhone.unsized, ...one.toPhone.unsized],
    })),
  ).toEqual(
    lines.map(() => ({
      fromPhone: [SEAL_HELLO_BYTES, SEAL_FINISH_BYTES],
      toPhone: [SEAL_WELCOME_BYTES],
      unsized: [],
    })),
  );
  expect(
    sizes.map((one) => one.fromPhone.frames > 0 && one.toPhone.frames > 0),
  ).toEqual([true]);
});
