import { expect, test } from "bun:test";

import { done } from "../../../../packages/protocol/src/answer";
import { RoleId, TendyId } from "../../../../packages/protocol/src/ids";
import {
  base32Of,
  base64UrlOf,
  fromBase64Url,
} from "../../../../packages/protocol/src/keys";
import {
  ASK_NONCE_BYTES,
  askMessage,
  commitmentOf,
  confirmMessage,
  cpaceGenerator,
  cpaceTagsOf,
  readLineAsk,
  readLineTold,
} from "../../../../packages/protocol/src/phone";
import {
  ackBatcher,
  routeIdOf,
  verifyClaim,
  type RouteControl,
} from "../../../../packages/protocol/src/relay";
import { decodePlain } from "../../../../packages/protocol/src/seal";
import type { Data } from "../../../../packages/view/src/index";
import { AGREE_PUBLIC_BYTES } from "../../../../packages/world/src/index";
import { procedure } from "../serve/index";
import { BROKEN_CODE, DONE_CODE } from "./door";
import { LINK_PING_MS } from "./link";
import { TOLD } from "./told";
import {
  answering,
  NO_DATA,
  RELAY,
  type FrontDoor,
} from "./test-support/answering";
import {
  controlsCarried,
  dialsCarried,
  endpointChunks,
  endpointControls,
  markersCarried,
  phoneAcks,
  phoneClosed,
  pipeBytes,
  pipeLines,
  placedChunks,
  textMarker,
  toldRelay,
  type Marker,
  type Placed,
} from "../../../relay/test-support/carried";
import {
  passThrough,
  type Meddle,
} from "../../../relay/test-support/recording";
import { settle, turn } from "./test-support/waits";

const APP = "marker-app-credential-Pq8";
const NAME = "Marker phone name Zt5";
const INPUT = "marker-input-draft-Ka9";
const ANSWER = "marker-answer-draft-Vb3";
const STREAMED = "marker-stream-role-Hx4";
const REFUSAL = "roles.list is not one a phone may call";
const PAST_ONE_ACK = 70_000;
const TAG_BYTES = 16;
const SMALLEST = 256 + TAG_BYTES;
const TENDY = TendyId.spelled("t-1");

const DATA: Data = {
  ...NO_DATA,
  roles: [
    {
      id: RoleId.spelled("builder"),
      name: STREAMED,
      palette: "role-1",
      offeredFirst: false,
      pickable: true,
      worksIn: "worktree",
    },
    {
      id: RoleId.spelled("filler"),
      name: "f".repeat(PAST_ONE_ACK),
      palette: "role-1",
      offeredFirst: false,
      pickable: true,
      worksIn: "folder",
    },
  ],
};

const proofDoor = (drafts: string[]): FrontDoor => ({
  app: APP,
  data: DATA,
  procedures: [
    procedure("tendies.keepDraft", "app", async (input) => {
      drafts.push(input.draft);
      return done("kept", true);
    }),
    procedure("tendies.draft", "app", async () => ANSWER),
    procedure("roles.list", "app", async () => []),
  ],
});

const carriedBytes = (plain: number): number =>
  ([256, 1024, 4096].find((size) => plain < size) ??
    Math.ceil((plain + 1) / 16384) * 16384) + TAG_BYTES;

const jsonOf = (body: Uint8Array): unknown =>
  JSON.parse(new TextDecoder().decode(body));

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

const readable = (frame: Uint8Array, ids: ReadonlySet<number>): boolean => {
  const plain = decodePlain(frame);
  if (plain === null) return false;
  if (plain.kind === "chunk") return ids.has(plain.id);
  return readLineAsk(plain.text) !== null || readLineTold(plain.text) !== null;
};

const batched = (lengths: readonly number[]): number[] => {
  const acks: number[] = [];
  const ack = ackBatcher((bytes) => acks.push(bytes));
  lengths.forEach(ack);
  return acks;
};

const valuesOf = <T extends RouteControl["t"]>(
  placed: readonly Placed[],
  t: T,
): readonly Extract<RouteControl, { readonly t: T }>[] =>
  placed
    .map((one) => one.control)
    .filter(
      (control): control is Extract<RouteControl, { readonly t: T }> =>
        control.t === t,
    );

type Shown = {
  readonly bytes: number;
  readonly version: number;
  readonly parts: readonly (readonly [string, number])[];
};

const KEY_ENDS = 1 + AGREE_PUBLIC_BYTES;

const helloShown = (
  hello: Uint8Array,
  fingerprint: string,
  daemonKey: Uint8Array,
): Shown => ({
  bytes: hello.length,
  version: hello[0] ?? -1,
  parts: [
    [
      "a one-time public key",
      Bun.deepEquals(hello.subarray(1, KEY_ENDS), daemonKey)
        ? 0
        : hello.subarray(1, KEY_ENDS).length,
    ],
    [
      "the daemon's fingerprint",
      base32Of(hello.subarray(KEY_ENDS)) === fingerprint
        ? hello.subarray(KEY_ENDS).length
        : 0,
    ],
  ],
});

const welcomeShown = (welcome: Uint8Array, daemonKey: Uint8Array): Shown => ({
  bytes: welcome.length,
  version: welcome[0] ?? -1,
  parts: [
    [
      "the daemon's static public key",
      Bun.deepEquals(welcome.subarray(1, KEY_ENDS), daemonKey)
        ? AGREE_PUBLIC_BYTES
        : 0,
    ],
    [
      "a secret sealed to the phone's one-time key",
      welcome.subarray(KEY_ENDS).length,
    ],
  ],
});

const finishShown = (finish: Uint8Array): Shown => ({
  bytes: finish.length,
  version: finish[0] ?? -1,
  parts: [
    ["a secret sealed to the daemon's static key", finish.subarray(1).length],
  ],
});

test("a relay that records every dial and every frame it carries, on both doors, learns nothing of pairing, proving, calls, answers, the data stream or a refusal", async () => {
  const drafts: string[] = [];
  const side = await answering(passThrough, proofDoor(drafts));
  const { crypto } = side.fake.world;
  const device = await crypto.mint("sign");
  const code = await side.code();
  const first = await side.phone();
  const challengeOne = await first.challenge();
  const paired = await first.pair(code, device, NAME, side.fingerprint);
  const second = await side.phone();
  const challengeTwo = await second.challenge();
  const proved = await second.prove(device, side.fingerprint);
  const kept = await second.request("POST", "/v1/rpc/tendies.keepDraft", {
    tendy: TENDY,
    draft: INPUT,
  });
  const draft = await second.request("POST", "/v1/rpc/tendies.draft", {
    tendy: TENDY,
  });
  const streamed = await second.firstLines("GET", "/v1/data/stream", null, 1);
  const refused = await second.request("POST", "/v1/rpc/roles.list", {});
  const tooLong = await second.request("POST", "/v1/rpc/tendies.keepDraft", {
    tendy: TENDY,
    draft: "d".repeat(PAST_ONE_ACK),
  });
  await settle();
  side.fake.clock.advance(LINK_PING_MS);
  await settle();
  side.fake.clock.advance(LINK_PING_MS);
  await settle();
  const sentPlain = [first.plainSent(), second.plainSent()];
  const heardPlain = [first.plainHeard(), second.plainHeard()];
  side.owner.stop();
  await settle();

  expect([
    paired.kind,
    proved.kind,
    kept.status,
    drafts,
    jsonOf(draft.body),
    streamed[0]?.includes(STREAMED),
    refused.status,
    jsonOf(refused.body),
    tooLong.status,
  ]).toEqual([
    "admitted",
    "admitted",
    200,
    [INPUT],
    ANSWER,
    true,
    403,
    { error: { kind: "unauthorized", why: REFUSAL } },
    400,
  ]);

  const carried = side.relay.carried();
  const route = present(
    "the route",
    await routeIdOf(crypto, side.keys.signing.public),
  );
  const deviceId = paired.kind === "admitted" ? paired.device : "";
  const markers: readonly Marker[] = [
    textMarker("the pairing code", code),
    textMarker("the device's name", NAME),
    textMarker("the paired device's id", present("the device's id", deviceId)),
    ...keyMarkers("the device's public key", base64UrlOf(device.public)),
    ...keyMarkers("the device's private key", base64UrlOf(device.secret)),
    ...keyMarkers(
      "the daemon's route key, private",
      base64UrlOf(side.keys.signing.secret),
    ),
    ...keyMarkers(
      "the daemon's seal key, private",
      base64UrlOf(side.keys.agreement.secret),
    ),
    ...keyMarkers("the first line's session", first.session() ?? undefined),
    ...keyMarkers("the second line's session", second.session() ?? undefined),
    textMarker("the first line's challenge", challengeOne),
    textMarker("the second line's challenge", challengeTwo),
    textMarker("a procedure's name", "tendies.keepDraft"),
    textMarker("another procedure's name", "tendies.draft"),
    textMarker("the refused procedure's name", "roles.list"),
    textMarker("a request's path", "/v1/rpc/"),
    textMarker("the data stream's path", "/v1/data/stream"),
    textMarker("the input", INPUT),
    textMarker("the answer", ANSWER),
    textMarker("the stream's content", STREAMED),
    textMarker("the refusal's words", REFUSAL),
    textMarker("the app's credential", APP),
  ];
  expect(markersCarried(carried, markers)).toEqual([]);

  expect(dialsCarried(carried)).toEqual([
    `wss://relay.test/r/${route}/endpoint`,
    `wss://relay.test/r/${route}/pipe`,
    `wss://relay.test/r/${route}/pipe`,
  ]);

  expect(controlsCarried(carried)).toEqual([
    "endpoint heard claim",
    "endpoint heard ping",
    "endpoint heard pipe-ack",
    "endpoint heard pipe-admitted",
    "endpoint sent challenge",
    "endpoint sent hello",
    "endpoint sent pipe-ack",
    "endpoint sent pipe-open",
    "endpoint sent pong",
    "pipe heard ack",
  ]);

  const fromDaemon = endpointControls(carried, "heard");
  const toDaemon = endpointControls(carried, "sent");
  const [challenge] = valuesOf(toDaemon, "challenge");
  const claims = valuesOf(fromDaemon, "claim");
  const opened = valuesOf(toDaemon, "pipe-open").map((one) => one.id);
  const lines = pipeLines(carried);
  const perPipe = opened.map((id, at) => {
    const line = lines[at] ?? -1;
    const proof =
      placedChunks(carried, "sent", id)[1]?.at ?? Number.POSITIVE_INFINITY;
    const admitted = fromDaemon.filter(
      (one) => one.control.t === "pipe-admitted" && one.control.id === id,
    );
    return {
      id,
      admittedOnceAfterItsProof:
        admitted.length === 1 && admitted.every((one) => one.at > proof),
      daemonAcks: valuesOf(fromDaemon, "pipe-ack")
        .filter((one) => one.id === id)
        .map((one) => one.bytes),
      phoneAcks: phoneAcks(carried, line),
      relayedPhoneAcks: valuesOf(toDaemon, "pipe-ack")
        .filter((one) => one.id === id)
        .map((one) => one.bytes),
    };
  });
  expect({
    claims: claims.length,
    claimKey: claims[0]?.publicKey,
    claimSigned:
      challenge !== undefined &&
      claims[0] !== undefined &&
      (await verifyClaim(
        crypto,
        new URL(RELAY).host,
        route,
        challenge.nonce,
        claims[0],
      )),
    hello: valuesOf(toDaemon, "hello"),
    pings: valuesOf(fromDaemon, "ping").map((one) => one.nonce),
    pongs: valuesOf(toDaemon, "pong").map((one) => one.nonce),
    admitted: valuesOf(fromDaemon, "pipe-admitted").map((one) => one.id),
    ackedPipes: [
      ...new Set(valuesOf(fromDaemon, "pipe-ack").map((one) => one.id)),
    ],
    relayedAckPipes: [
      ...new Set(valuesOf(toDaemon, "pipe-ack").map((one) => one.id)),
    ],
    pipes: perPipe,
    daemonClosedPipes: valuesOf(fromDaemon, "pipe-close"),
    told: toldRelay(carried),
    phoneClosed: phoneClosed(carried),
  }).toEqual({
    claims: 1,
    claimKey: base64UrlOf(side.keys.signing.public),
    claimSigned: true,
    hello: [{ t: "hello", origin: RELAY, base: `/r/${route}` }],
    pings: [1, 2],
    pongs: [1, 2],
    admitted: [1, 2],
    ackedPipes: [2],
    relayedAckPipes: [2],
    pipes: opened.map((id, at) => ({
      id,
      admittedOnceAfterItsProof: true,
      daemonAcks: batched(
        endpointChunks(carried, "sent", id).map((frame) => frame.length),
      ),
      phoneAcks: batched(
        pipeBytes(carried, lines[at] ?? -1, "sent").map(
          (frame) => frame.length,
        ),
      ),
      relayedPhoneAcks: batched(
        pipeBytes(carried, lines[at] ?? -1, "sent").map(
          (frame) => frame.length,
        ),
      ),
    })),
    daemonClosedPipes: [],
    told: [[1001, TOLD.phoneOff]],
    phoneClosed: [],
  });
  expect(
    perPipe.map((one) => [one.daemonAcks.length > 0, one.phoneAcks.length > 0]),
  ).toEqual([
    [false, false],
    [true, true],
  ]);

  const daemonKey = side.keys.agreement.public;
  const ids = new Set(Array.from({ length: 32 }, (_, at) => at));
  const pipes = opened.map((id, at) => {
    const line = lines[at] ?? -1;
    const fromPhone = pipeBytes(carried, line, "heard");
    const toPhone = pipeBytes(carried, line, "sent");
    return {
      hello: helloShown(
        fromPhone[0] ?? new Uint8Array(),
        side.fingerprint,
        daemonKey,
      ),
      welcome: welcomeShown(toPhone[0] ?? new Uint8Array(), daemonKey),
      finish: finishShown(fromPhone[1] ?? new Uint8Array()),
      fromPhone: fromPhone.slice(2).map((frame) => frame.length),
      toPhone: toPhone.slice(1).map((frame) => frame.length),
      toDaemonIsWhatThePhoneSent: Bun.deepEquals(
        endpointChunks(carried, "sent", id),
        fromPhone,
      ),
      fromDaemonIsWhatThePhoneHeard: Bun.deepEquals(
        endpointChunks(carried, "heard", id),
        toPhone,
      ),
      read: [...fromPhone.slice(2), ...toPhone.slice(1)].filter((frame) =>
        readable(frame, ids),
      ).length,
    };
  });
  const hello: Shown = {
    bytes: 1237,
    version: 3,
    parts: [
      ["a one-time public key", 1216],
      ["the daemon's fingerprint", 20],
    ],
  };
  const welcome: Shown = {
    bytes: 2337,
    version: 3,
    parts: [
      ["the daemon's static public key", 1216],
      ["a secret sealed to the phone's one-time key", 1120],
    ],
  };
  const finish: Shown = {
    bytes: 1121,
    version: 3,
    parts: [["a secret sealed to the daemon's static key", 1120]],
  };
  expect(pipes).toEqual(
    [0, 1].map((at) => ({
      hello,
      welcome,
      finish,
      fromPhone: (sentPlain[at] ?? []).map(carriedBytes),
      toPhone: (heardPlain[at] ?? []).map(carriedBytes),
      toDaemonIsWhatThePhoneSent: true,
      fromDaemonIsWhatThePhoneHeard: true,
      read: 0,
    })),
  );
  expect(
    pipes.map((one) => one.fromPhone.length > 0 && one.toPhone.length > 0),
  ).toEqual([true, true]);
});

test("three calls a phone makes, by other paths and with other inputs and answers, are as many frames of one length to a relay", async () => {
  const side = await answering(passThrough, proofDoor([]));
  const client = await side.phone();
  await client.challenge();
  await client.pair(
    await side.code(),
    await side.fake.world.crypto.mint("sign"),
    NAME,
    side.fingerprint,
  );
  await settle();
  const line = pipeLines(side.relay.carried())[0] ?? -1;
  const passed = (): readonly number[] =>
    (["heard", "sent"] as const).flatMap((way) =>
      pipeBytes(side.relay.carried(), line, way).map((frame) => frame.length),
    );
  const calls = [
    () =>
      client.request("POST", "/v1/rpc/tendies.keepDraft", {
        tendy: TENDY,
        draft: INPUT,
      }),
    () => client.request("POST", "/v1/rpc/tendies.draft", { tendy: TENDY }),
    () => client.request("POST", "/v1/rpc/roles.list", {}),
  ];
  const seen: {
    readonly carried: readonly number[];
    readonly said: readonly number[];
  }[] = [];
  for (const call of calls) {
    const before = [
      passed().length,
      client.plainSent().length,
      client.plainHeard().length,
    ] as const;
    await call();
    await settle();
    seen.push({
      carried: passed().slice(before[0]),
      said: [
        ...client.plainSent().slice(before[1]),
        ...client.plainHeard().slice(before[2]),
      ],
    });
  }
  side.owner.stop();
  expect(seen.map((one) => one.carried)).toEqual(
    [0, 1, 2].map(() => Array.from({ length: 5 }, () => SMALLEST)),
  );
  expect(new Set(seen.map((one) => one.said.join(" "))).size).toBe(3);
});

test("a phone that unpairs itself is, to a relay, one more short call of the same frames as any other and then a line ending: not the call, not its answer, not which phone left", async () => {
  const side = await answering(passThrough, proofDoor([]));
  const client = await side.phone();
  await client.challenge();
  const paired = await client.pair(
    await side.code(),
    await side.fake.world.crypto.mint("sign"),
    NAME,
    side.fingerprint,
  );
  await settle();
  const line = pipeLines(side.relay.carried())[0] ?? -1;
  const counted = (): readonly number[] =>
    (["heard", "sent"] as const).map(
      (way) => pipeBytes(side.relay.carried(), line, way).length,
    );
  const since = (from: readonly number[]): readonly number[] =>
    (["heard", "sent"] as const).flatMap((way, at) =>
      pipeBytes(side.relay.carried(), line, way)
        .slice(from[at])
        .map((frame) => frame.length),
    );
  const before = counted();
  await client.request("POST", "/v1/rpc/tendies.draft", { tendy: TENDY });
  await settle();
  const draft = since(before);
  const between = counted();
  const unpaired = await client.request("POST", "/v1/rpc/phone.unpair", {});
  const ended = await client.closed;
  await settle();
  const carried = side.relay.carried();
  const markers: readonly Marker[] = [
    textMarker("the call that unpairs", "phone.unpair"),
    textMarker("the daemon's answer to it", "unpaired"),
    textMarker("the device's name", NAME),
    textMarker(
      "the paired device's id",
      present(
        "the device's id",
        paired.kind === "admitted" ? paired.device : null,
      ),
    ),
  ];
  const said = {
    draft,
    unpair: since(between),
    unpaired: unpaired.status,
    ended,
    markers: markersCarried(carried, markers),
    told: toldRelay(carried),
    listed: await side.owner.devices(),
  };
  side.owner.stop();
  expect(said).toEqual({
    draft: Array.from({ length: 5 }, () => SMALLEST),
    unpair: Array.from({ length: 5 }, () => SMALLEST),
    unpaired: 200,
    ended: { code: DONE_CODE, reason: TOLD.lineDone },
    markers: [],
    told: [[DONE_CODE, TOLD.lineDone]],
    listed: [],
  });
});

test("a file sent over a line that drops and gone on with over the next is, to a relay, two lines of sealed frames: not its name, its bytes, its upload or how much had arrived", async () => {
  const UPLOAD = "marker-upload-Wd2";
  const FILE = "marker-recording-Yc7.mp4";
  const PIECES = ["marker-first-piece-Lm3", "marker-second-piece-Rn6"];
  const drafts = proofDoor([]);
  let received = 0;
  const side = await answering(passThrough, {
    ...drafts,
    procedures: [
      ...drafts.procedures,
      procedure("shares.begin", "app", async () => ({
        kind: "begun" as const,
        received,
      })),
      procedure("shares.append", "app", async (input) => {
        received = input.offset + atob(input.data).length;
        return { kind: "appended" as const, received };
      }),
    ],
  });
  const device = await side.fake.world.crypto.mint("sign");
  const first = await side.phone();
  await first.challenge();
  await first.pair(await side.code(), device, NAME, side.fingerprint);
  const sizeBytes = PIECES.join("").length;
  const begin = {
    upload: UPLOAD,
    name: FILE,
    mimeType: "video/mp4",
    sizeBytes,
  };
  await first.request("POST", "/v1/rpc/shares.begin", begin);
  await first.request("POST", "/v1/rpc/shares.append", {
    upload: UPLOAD,
    offset: 0,
    data: btoa(PIECES[0]!),
  });
  const second = await side.phone();
  await second.challenge();
  await second.prove(device, side.fingerprint);
  const again = await second.request("POST", "/v1/rpc/shares.begin", begin);
  await second.request("POST", "/v1/rpc/shares.append", {
    upload: UPLOAD,
    offset: PIECES[0]!.length,
    data: btoa(PIECES[1]!),
  });
  await settle();
  const carried = side.relay.carried();
  side.owner.stop();
  expect([jsonOf(again.body), received]).toEqual([
    { kind: "begun", received: PIECES[0]!.length },
    sizeBytes,
  ]);
  expect(pipeLines(carried).length).toBe(2);
  expect(
    markersCarried(carried, [
      textMarker("the upload's id", UPLOAD),
      textMarker("the file's name", FILE),
      textMarker("the file's type", "video/mp4"),
      ...PIECES.flatMap((piece, at) => [
        textMarker(`piece ${at + 1}`, piece),
        textMarker(`piece ${at + 1}, as sent`, btoa(piece)),
      ]),
      textMarker("a call that resumes", "shares.begin"),
      textMarker("the answer to it", "received"),
    ]),
  ).toEqual([]);
});

const flipped = (frame: Uint8Array): Uint8Array => {
  const changed = frame.slice();
  changed[changed.length - 1] = (changed[changed.length - 1] ?? 0) ^ 1;
  return changed;
};

const swapping = (first: number): Meddle => {
  let held: Uint8Array | null = null;
  return (way, frame, at) => {
    if (way !== "to-daemon") return [frame];
    if (at === first) {
      held = frame;
      return [];
    }
    if (at === first + 1 && held !== null) return [frame, held];
    return [frame];
  };
};

const FIRST_SEALED_TO_DAEMON = 2;

const atFirstRequest =
  (change: (frame: Uint8Array) => readonly Uint8Array[]): Meddle =>
  (way, frame, at) =>
    way === "to-daemon" && at === FIRST_SEALED_TO_DAEMON
      ? change(frame)
      : [frame];

const meddled: readonly (readonly [string, () => Meddle, readonly string[]])[] =
  [
    [
      "changes one bit of a sealed frame",
      () => atFirstRequest((frame) => [flipped(frame)]),
      [],
    ],
    ["drops a sealed frame", () => atFirstRequest(() => []), []],
    [
      "sends a sealed frame twice",
      () => atFirstRequest((frame) => [frame, frame]),
      ["/v1/health"],
    ],
    ["swaps two sealed frames", () => swapping(FIRST_SEALED_TO_DAEMON), []],
  ];

for (const [does, meddle, served] of meddled) {
  test(`a relay that ${does} has the line broken at the next frame, and nothing of what it meddled with served`, async () => {
    const side = await answering(meddle(), {
      app: APP,
      data: NO_DATA,
      procedures: [],
    });
    const client = await side.phone();
    const answered = Promise.all([
      client.request("GET", "/v1/health", null),
      client.request("GET", "/v1/health", null),
    ]);
    const closed = await client.closed;
    await answered;
    expect([closed.code, side.served]).toEqual([BROKEN_CODE, [...served]]);
    side.owner.stop();
  });
}

test("a relay carrying a pairing by the number both screens show and one by a typed code learns no number, code, nonce, share, tag or name, and each sealed frame is one of the seal's sizes", async () => {
  const side = await answering(passThrough, proofDoor([]));
  const { crypto } = side.fake.world;
  const asker = await crypto.mint("sign");
  const typist = await crypto.mint("sign");
  const asking = await side.phone();
  const challenge = await asking.challenge();
  const mine = await crypto.nonce(ASK_NONCE_BYTES);
  const commitment = await commitmentOf(crypto, mine);
  const askSigned = base64UrlOf(
    await crypto.sign(
      asker.secret,
      askMessage(
        side.fingerprint,
        asking.session() ?? "",
        challenge,
        commitment,
      ),
    ),
  );
  const drawn = await asking.reply({
    kind: "ask",
    key: base64UrlOf(asker.public),
    name: NAME,
    commitment,
    signature: askSigned,
  });
  const byNumber = asking.reply({ kind: "reveal", nonce: base64UrlOf(mine) });
  for (
    let at = 0;
    at < 2_000 && (await side.owner.shown()).ask === null;
    at += 1
  )
    await turn();
  const shown = (await side.owner.shown()).ask;
  await side.owner.approve(shown?.id ?? "");
  const admittedByNumber = await byNumber;
  const code = await side.code();
  const typing = await side.phone();
  const typed = await typing.challenge();
  const session = typing.session() ?? "";
  const share = await crypto.cpaceShare(
    cpaceGenerator(code, side.fingerprint, session),
  );
  const phoneShare = base64UrlOf(share.public);
  const theirs = await typing.reply({ kind: "cpace", share: phoneShare });
  const daemonShare = theirs.kind === "cpace" ? theirs.share : "";
  const met = await crypto.cpaceMeet(
    share.secret,
    fromBase64Url(daemonShare) ?? new Uint8Array(),
  );
  if (drawn.kind !== "drawn" || met === null)
    throw new Error("the computer did not answer the pairing");
  const tags = await cpaceTagsOf(
    crypto,
    met,
    side.fingerprint,
    session,
    phoneShare,
    daemonShare,
  );
  const confirmSigned = base64UrlOf(
    await crypto.sign(
      typist.secret,
      confirmMessage(side.fingerprint, session, typed, tags.phone),
    ),
  );
  const admittedByCode = await typing.reply({
    kind: "confirm",
    key: base64UrlOf(typist.public),
    name: `${NAME} typed`,
    confirm: tags.phone,
    signature: confirmSigned,
  });
  await settle();
  const sent = [asking.plainSent(), typing.plainSent()];
  const heard = [asking.plainHeard(), typing.plainHeard()];
  side.owner.stop();
  await settle();

  const carried = side.relay.carried();
  const markers: readonly Marker[] = [
    textMarker(
      "the number both screens show",
      present("the number", shown?.number),
    ),
    textMarker("the typed code", code),
    textMarker("the phone's name", NAME),
    ...keyMarkers("the phone's commitment", commitment),
    ...keyMarkers("the phone's nonce", base64UrlOf(mine)),
    ...keyMarkers("the computer's nonce", drawn.nonce),
    ...keyMarkers("the phone's share", phoneShare),
    ...keyMarkers("the computer's share", daemonShare),
    ...keyMarkers("the phone's tag", tags.phone),
    ...keyMarkers("the computer's tag", tags.daemon),
  ];
  const lines = pipeLines(carried);
  expect([
    admittedByNumber.kind === "admitted"
      ? admittedByNumber.confirm
      : admittedByNumber.kind,
    admittedByCode.kind === "admitted"
      ? admittedByCode.confirm
      : admittedByCode.kind,
    markersCarried(carried, markers),
  ]).toEqual([null, tags.daemon, []]);
  expect(
    lines.map((line) => [
      pipeBytes(carried, line, "heard")
        .slice(2)
        .map((frame) => frame.length),
      pipeBytes(carried, line, "sent")
        .slice(1)
        .map((frame) => frame.length),
    ]),
  ).toEqual(
    lines.map((_, at) => [
      (sent[at] ?? []).map(carriedBytes),
      (heard[at] ?? []).map(carriedBytes),
    ]),
  );
});
