import { expect, test } from "bun:test";

import {
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_CLAIM_TIMEOUT_CODE,
  ROUTE_ENDPOINT_AWAY_CODE,
  ROUTE_FRAME_BOUND,
  ROUTE_MALFORMED_CODE,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_PIPE_BACKLOG_CODE,
  ROUTE_PIPES_FULL_CODE,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_PONG_GRACE_MS,
  ROUTE_REFUSED_CODE,
  ROUTE_REPLACED_CODE,
  ROUTE_SILENT_CODE,
  ROUTE_UNADMITTED_BYTES_BOUND,
  ROUTE_UNADMITTED_PIPES,
  claimMessage,
  decodeChunk,
  encodeChunk,
  encodePipeAck,
  encodeRouteControl,
  routeIdOf,
  signClaim,
  type RouteClaim,
  type RouteControl,
} from "../../../packages/protocol/src/relay";
import { base64UrlOf } from "../../../packages/protocol/src/keys";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  type ManualClock,
} from "../../../packages/world/src/fake";
import type { KeyPair } from "../../../packages/world/src/index";
import {
  answerRelayHttp,
  createRelayCore,
  type EndpointSession,
  type RelayCore,
  type RouteSocket,
  type RouteSocketFacts,
} from "./core";

const { crypto } = fakeWorld(FAKE_START).world;

type FakeSocket = RouteSocket & {
  readonly sent: Array<string | Uint8Array>;
  readonly closes: Array<{ code: number; reason: string }>;
  pinged(): number;
};

const fakeSocket = (): FakeSocket => {
  const sent: Array<string | Uint8Array> = [];
  const closes: Array<{ code: number; reason: string }> = [];
  let pings = 0;
  return {
    sent,
    closes,
    pinged: () => pings,
    send: (data) => {
      sent.push(data);
    },
    close: (code, reason) => {
      closes.push({ code, reason });
    },
    ping: () => {
      pings += 1;
    },
  };
};

type Remembered = {
  readonly socket: RouteSocket;
  readonly facts: RouteSocketFacts;
};

const coreOf = (clock: ManualClock, remembered: Remembered[]): RelayCore =>
  createRelayCore({
    clock,
    random: seededRandom(5n),
    crypto,
    remember: (socket, facts) => {
      remembered.push({ socket, facts });
    },
    report: () => {},
  });

const coreAt = (startsAt: number): RelayCore =>
  coreOf(manualClock(startsAt), []);

const lastFactFor = (
  remembered: readonly Remembered[],
  socket: RouteSocket,
): RouteSocketFacts | undefined =>
  [...remembered].reverse().find((entry) => entry.socket === socket)?.facts;

const claimedFactOf = (remembered: readonly Remembered[]) => {
  const found = [...remembered]
    .reverse()
    .find(
      (entry) =>
        entry.facts.role === "endpoint" && entry.facts.phase === "claimed",
    )?.facts;
  if (
    found === undefined ||
    found.role !== "endpoint" ||
    found.phase !== "claimed"
  )
    throw new Error("no claimed endpoint was remembered");
  return found;
};

const challengedFactOf = (remembered: readonly Remembered[]) => {
  const found = remembered[0]?.facts;
  if (
    found === undefined ||
    found.role !== "endpoint" ||
    found.phase !== "challenged"
  )
    throw new Error("no challenged endpoint was remembered");
  return found;
};

const routeOf = async (key: KeyPair): Promise<string> => {
  const route = await routeIdOf(crypto, key.public);
  if (route === null) throw new Error("a minted key has no route");
  return route;
};

const controls = (socket: FakeSocket): RouteControl[] =>
  socket.sent
    .filter((frame): frame is string => typeof frame === "string")
    .map((frame) => JSON.parse(frame) as RouteControl);

const challengeNonce = (socket: FakeSocket): string => {
  const first = controls(socket)[0];
  if (first?.t !== "challenge")
    throw new Error("the endpoint's first frame was not a challenge");
  return first.nonce;
};

const RELAY_HOST = "relay.test";
const RELAY_ORIGIN = "https://relay.test";

const claimTextAt = async (
  key: KeyPair,
  host: string,
  route: string,
  nonce: string,
): Promise<string> =>
  encodeRouteControl(await signClaim(crypto, key, host, nonce, route));

const claimText = (
  key: KeyPair,
  route: string,
  nonce: string,
): Promise<string> => claimTextAt(key, RELAY_HOST, route, nonce);

const lastPipeOpenId = (socket: FakeSocket): number => {
  const opened = controls(socket)
    .reverse()
    .find((control) => control.t === "pipe-open");
  if (opened?.t !== "pipe-open")
    throw new Error("no pipe-open reached the endpoint");
  return opened.id;
};

const beginEndpointAt = (
  core: RelayCore,
  route: string,
  host: string,
): { socket: FakeSocket; session: EndpointSession } => {
  const socket = fakeSocket();
  return {
    socket,
    session: core.endpointOpened(socket, route, { origin: RELAY_ORIGIN, host }),
  };
};

const beginEndpoint = (core: RelayCore, route: string) =>
  beginEndpointAt(core, route, RELAY_HOST);

const openEndpoint = async (core: RelayCore, route: string, key: KeyPair) => {
  const endpoint = beginEndpoint(core, route);
  await endpoint.session.text(
    await claimText(key, route, challengeNonce(endpoint.socket)),
  );
  return endpoint;
};

const openPipe = (
  core: RelayCore,
  route: string,
  socket: FakeSocket = fakeSocket(),
) => {
  const pipe = core.pipeOpened(socket, route);
  if ("refused" in pipe)
    throw new Error(`the pipe was refused: ${pipe.reason}`);
  return pipe;
};

const keyed = async () => {
  const key = await crypto.mint("sign");
  return { key, route: await routeOf(key) };
};

test("a daemon claims the route named by its own key and says hello where phones dial it", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "hello",
    origin: RELAY_ORIGIN,
    base: `/r/${route}`,
  });
  expect(core.liveRoutes()).toEqual([route]);
});

test("two daemons on one relay each reach only their own route, and a phone's bytes pass unread", async () => {
  const core = coreAt(0);
  const one = await keyed();
  const other = await keyed();
  const oneEnd = await openEndpoint(core, one.route, one.key);
  const otherEnd = await openEndpoint(core, other.route, other.key);
  expect([...core.liveRoutes()].sort()).toEqual(
    [one.route, other.route].sort(),
  );

  const payload = new Uint8Array([0x9f, 0x11, 0x22]);
  openPipe(core, one.route).bytes(payload);
  expect(decodeChunk(oneEnd.socket.sent.at(-1) as Uint8Array)).toEqual({
    id: lastPipeOpenId(oneEnd.socket),
    data: payload,
  });
  expect(
    otherEnd.socket.sent.some((frame) => frame instanceof Uint8Array),
  ).toBe(false);
});

test("a claim by a key that does not own the route is refused, and the daemon that holds it stays", async () => {
  const core = coreAt(0);
  const owner = await keyed();
  const stranger = await crypto.mint("sign");
  const live = await openEndpoint(core, owner.route, owner.key);

  const attacker = beginEndpoint(core, owner.route);
  await attacker.session.text(
    await claimText(stranger, owner.route, challengeNonce(attacker.socket)),
  );

  expect(attacker.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REFUSED_CODE,
  ]);
  expect(
    controls(attacker.socket).some((control) => control.t === "refused"),
  ).toBe(true);
  expect(live.socket.closes).toEqual([]);
  expect(core.liveRoutes()).toEqual([owner.route]);
});

test("a claim showing the owner's public key but signed by another key is refused", async () => {
  const core = coreAt(0);
  const owner = await keyed();
  const stranger = await crypto.mint("sign");
  const attacker = beginEndpoint(core, owner.route);
  const nonce = challengeNonce(attacker.socket);
  const signature = await crypto.sign(
    stranger.secret,
    new TextEncoder().encode(claimMessage(RELAY_HOST, nonce, owner.route)),
  );
  const claim: RouteClaim = {
    t: "claim",
    publicKey: base64UrlOf(owner.key.public),
    signature: base64UrlOf(signature),
  };
  await attacker.session.text(encodeRouteControl(claim));

  expect(attacker.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REFUSED_CODE,
  ]);
  expect(core.liveRoutes()).toEqual([]);
});

test("a claim signed for another relay is refused", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const relayed = beginEndpointAt(core, route, "relay-a.example");
  await relayed.session.text(
    await claimTextAt(
      key,
      "relay-b.example",
      route,
      challengeNonce(relayed.socket),
    ),
  );
  expect(relayed.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REFUSED_CODE,
  ]);

  const own = beginEndpointAt(core, route, "relay-a.example");
  await own.session.text(
    await claimTextAt(
      key,
      "relay-a.example",
      route,
      challengeNonce(own.socket),
    ),
  );
  expect(controls(own.socket).some((control) => control.t === "hello")).toBe(
    true,
  );
  expect(core.liveRoutes()).toEqual([route]);
});

test("a replayed claim is refused", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const first = beginEndpoint(core, route);
  const captured = await claimText(key, route, challengeNonce(first.socket));
  await first.session.text(captured);

  const second = beginEndpoint(core, route);
  await second.session.text(captured);

  expect(second.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REFUSED_CODE,
  ]);
  expect(core.liveRoutes()).toEqual([route]);
  expect(first.socket.closes).toEqual([]);
});

test("the endpoint door's turns are exact: a challenge first, a claim once, in time, and a newer claim replaces the older", async () => {
  const clock = manualClock(0);
  const core = coreOf(clock, []);
  const { key, route } = await keyed();

  const greeting = beginEndpoint(core, route);
  expect(greeting.socket.sent).toHaveLength(1);
  expect(controls(greeting.socket)[0]).toEqual({
    t: "challenge",
    nonce: expect.any(String),
  });
  greeting.session.closed();

  const beforeHello = beginEndpoint(core, route);
  await beforeHello.session.text(
    encodeRouteControl({
      t: "pipe-close",
      id: 1,
      code: 1000,
      reason: "too soon",
    }),
  );
  expect(beforeHello.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_MALFORMED_CODE,
  ]);

  const twice = beginEndpoint(core, route);
  const twiceNonce = challengeNonce(twice.socket);
  await twice.session.text(await claimText(key, route, twiceNonce));
  expect(controls(twice.socket).some((control) => control.t === "hello")).toBe(
    true,
  );
  await twice.session.text(await claimText(key, route, twiceNonce));
  expect(twice.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_MALFORMED_CODE,
  ]);

  const timedOut = beginEndpoint(core, route);
  clock.advance(ROUTE_CLAIM_GRACE_MS);
  expect(timedOut.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_CLAIM_TIMEOUT_CODE,
  ]);
  expect(
    controls(timedOut.socket).some((control) => control.t === "refused"),
  ).toBe(false);

  const older = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  openPipe(core, route, phone);
  const newer = await openEndpoint(core, route, key);
  expect(older.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REPLACED_CODE,
  ]);
  expect(
    controls(older.socket).some((control) => control.t === "refused"),
  ).toBe(true);
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_ENDPOINT_AWAY_CODE,
  ]);
  expect(core.liveRoutes()).toEqual([route]);
  expect(newer.socket.closes).toEqual([]);
});

test("a fresh relay knows no route until its key holder claims again", async () => {
  const { key, route } = await keyed();
  const first = coreAt(0);
  await openEndpoint(first, route, key);
  first.stop();

  const second = coreAt(0);
  expect(second.pipeOpened(fakeSocket(), route)).toEqual({
    refused: ROUTE_ENDPOINT_AWAY_CODE,
    reason: "no endpoint holds this route",
  });
  expect(second.liveRoutes()).toEqual([]);

  const endpoint = await openEndpoint(second, route, key);
  openPipe(second, route).bytes(new Uint8Array([7]));
  expect(decodeChunk(endpoint.socket.sent.at(-1) as Uint8Array)).toEqual({
    id: lastPipeOpenId(endpoint.socket),
    data: new Uint8Array([7]),
  });
});

test("a route holds at most 32 pipes", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  for (let index = 0; index < ROUTE_PIPES_PER_ROUTE; index += 1) {
    openPipe(core, route);
    await endpoint.session.text(
      encodeRouteControl({
        t: "pipe-admitted",
        id: lastPipeOpenId(endpoint.socket),
      }),
    );
  }
  expect(core.pipeOpened(fakeSocket(), route)).toEqual({
    refused: ROUTE_PIPES_FULL_CODE,
    reason: "too many pipes on this route",
  });
});

test("at most 8 pipes wait to be admitted: a newer one makes the oldest give way, and an admitted pipe never does", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const admitted = fakeSocket();
  openPipe(core, route, admitted);
  await endpoint.session.text(
    encodeRouteControl({
      t: "pipe-admitted",
      id: lastPipeOpenId(endpoint.socket),
    }),
  );

  const waiting = Array.from({ length: ROUTE_UNADMITTED_PIPES }, () =>
    fakeSocket(),
  );
  for (const socket of waiting) openPipe(core, route, socket);
  const oldestWaitingId =
    lastPipeOpenId(endpoint.socket) - ROUTE_UNADMITTED_PIPES + 1;
  expect(waiting.flatMap((socket) => socket.closes)).toEqual([]);

  const another = fakeSocket();
  openPipe(core, route, another);
  expect(waiting[0]!.closes).toEqual([
    {
      code: ROUTE_PIPES_FULL_CODE,
      reason: "a newer pipe is waiting to be admitted",
    },
  ]);
  expect(
    controls(endpoint.socket).some(
      (control) => control.t === "pipe-close" && control.id === oldestWaitingId,
    ),
  ).toBe(true);
  expect(admitted.closes).toEqual([]);
  expect(another.closes).toEqual([]);
});

test("32 pipes that never get admitted cannot lock a real phone out", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  for (let index = 0; index < ROUTE_PIPES_PER_ROUTE; index += 1)
    openPipe(core, route);
  const phone = fakeSocket();
  openPipe(core, route, phone);
  await endpoint.session.text(
    encodeRouteControl({
      t: "pipe-admitted",
      id: lastPipeOpenId(endpoint.socket),
    }),
  );
  for (let index = 0; index < ROUTE_PIPES_PER_ROUTE; index += 1)
    openPipe(core, route);
  expect(phone.closes).toEqual([]);
});

const MIB = 1024 * 1024;

const piecesOf = (total: number): Uint8Array[] =>
  Array.from(
    { length: Math.ceil(total / MIB) },
    (_, at) => new Uint8Array(Math.min(MIB, total - at * MIB)),
  );

test("a pipe's backlog toward the phone is bounded, and the phone's acknowledgements make room and reach the daemon", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  const pipe = openPipe(core, route, phone);
  const id = lastPipeOpenId(endpoint.socket);

  for (const piece of piecesOf(ROUTE_PIPE_BACKLOG_BOUND))
    endpoint.session.bytes(encodeChunk(id, piece));
  expect(phone.closes).toEqual([]);
  pipe.text(encodePipeAck(MIB));
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-ack",
    id,
    bytes: MIB,
  });
  endpoint.session.bytes(encodeChunk(id, new Uint8Array(MIB)));
  expect(phone.closes).toEqual([]);
  endpoint.session.bytes(encodeChunk(id, new Uint8Array(1)));
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_PIPE_BACKLOG_CODE,
  ]);
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id,
    code: 1000,
    reason: "the phone stopped reading",
  });
});

test("a pipe's backlog toward the daemon is bounded, and the daemon's acknowledgements make room", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  const pipe = openPipe(core, route, phone);
  const id = lastPipeOpenId(endpoint.socket);
  await endpoint.session.text(encodeRouteControl({ t: "pipe-admitted", id }));

  for (const piece of piecesOf(ROUTE_PIPE_BACKLOG_BOUND)) pipe.bytes(piece);
  expect(phone.closes).toEqual([]);
  await endpoint.session.text(
    encodeRouteControl({ t: "pipe-ack", id, bytes: MIB }),
  );
  pipe.bytes(new Uint8Array(MIB));
  expect(phone.closes).toEqual([]);
  pipe.bytes(new Uint8Array(1));
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_PIPE_BACKLOG_CODE,
  ]);
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id,
    code: 1000,
    reason: "the endpoint stopped reading",
  });
});

test("a route's waiting pipes share one budget toward the daemon: one large first frame passes, a second pipe past the budget is dropped", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);

  const first = fakeSocket();
  openPipe(core, route, first).bytes(new Uint8Array(ROUTE_FRAME_BOUND));
  const firstId = lastPipeOpenId(endpoint.socket);
  expect(first.closes).toEqual([]);

  const second = fakeSocket();
  openPipe(core, route, second).bytes(
    new Uint8Array(ROUTE_UNADMITTED_BYTES_BOUND - ROUTE_FRAME_BOUND + 1),
  );
  expect(second.closes.map((close) => close.code)).toEqual([
    ROUTE_PIPE_BACKLOG_CODE,
  ]);
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id: lastPipeOpenId(endpoint.socket),
    code: 1000,
    reason: "the route's waiting pipes carry too much",
  });
  expect(first.closes).toEqual([]);

  await endpoint.session.text(
    encodeRouteControl({ t: "pipe-admitted", id: firstId }),
  );
  const third = fakeSocket();
  openPipe(core, route, third).bytes(new Uint8Array(ROUTE_FRAME_BOUND));
  expect(third.closes).toEqual([]);
});

test("a phone's text on a pipe is only ever an acknowledgement", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  await openEndpoint(core, route, key);
  const phone = fakeSocket();
  openPipe(core, route, phone).text("hello");
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_MALFORMED_CODE,
  ]);
});

test("a daemon's pipe-close reaches the phone with a code and reason a WebSocket can carry", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  openPipe(core, route, phone);
  await endpoint.session.text(
    encodeRouteControl({
      t: "pipe-close",
      id: lastPipeOpenId(endpoint.socket),
      code: 1005,
      reason: "é".repeat(100),
    }),
  );
  expect(phone.closes).toEqual([{ code: 1000, reason: "é".repeat(61) }]);
});

test("a pipe whose close fails stays held, so the phone leaving still reaches the daemon", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const stubborn: RouteSocket = {
    send: () => {},
    close: () => {
      throw new Error("the socket is gone");
    },
    ping: () => {},
  };
  const pipe = core.pipeOpened(stubborn, route);
  if ("refused" in pipe) throw new Error("the pipe was refused");
  const id = lastPipeOpenId(endpoint.socket);
  await endpoint.session.text(
    encodeRouteControl({ t: "pipe-close", id, code: 4000, reason: "done" }),
  );
  pipe.closed();
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id,
    code: 1000,
    reason: "the phone left",
  });
});

test("a ping is answered once", async () => {
  const core = coreAt(0);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  await endpoint.session.text(encodeRouteControl({ t: "ping", nonce: 9 }));
  expect(
    controls(endpoint.socket).filter((control) => control.t === "pong"),
  ).toEqual([{ t: "pong", nonce: 9 }]);
});

test("a daemon replaced by a newer claim stays let go: its late ping is not answered, it stays retired, and a relay woken from what it remembered holds the newer one", async () => {
  const remembered: Remembered[] = [];
  const core = coreOf(manualClock(0), remembered);
  const { key, route } = await keyed();
  const older = await openEndpoint(core, route, key);
  const newer = await openEndpoint(core, route, key);
  const sentToOlder = older.socket.sent.length;

  await older.session.text(encodeRouteControl({ t: "ping", nonce: 1 }));
  older.session.bytes(encodeChunk(1, new Uint8Array([1])));

  expect(older.socket.sent).toHaveLength(sentToOlder);
  expect(lastFactFor(remembered, older.socket)).toEqual({ role: "retired" });
  const woken = coreAt(0);
  for (const socket of [newer.socket, older.socket]) {
    const facts = lastFactFor(remembered, socket);
    if (facts?.role === "endpoint") woken.restoreEndpoint(socket, facts);
  }
  openPipe(woken, route);
  expect(lastPipeOpenId(newer.socket)).toBe(1);
  expect(
    controls(older.socket).some((control) => control.t === "pipe-open"),
  ).toBe(false);
  expect(older.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REPLACED_CODE,
  ]);
});

test("a daemon that speaks out of turn after its claim is let go whole: retired, its route and pipes dropped, and nothing more sent to it", async () => {
  const remembered: Remembered[] = [];
  const core = coreOf(manualClock(0), remembered);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  const pipe = openPipe(core, route, phone);
  const sentToEndpoint = endpoint.socket.sent.length;

  await endpoint.session.text(JSON.stringify({ t: "what" }));
  pipe.bytes(new Uint8Array([1]));

  expect(endpoint.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_MALFORMED_CODE,
  ]);
  expect(endpoint.socket.sent).toHaveLength(sentToEndpoint);
  expect(lastFactFor(remembered, endpoint.socket)).toEqual({ role: "retired" });
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_ENDPOINT_AWAY_CODE,
  ]);
  expect(core.liveRoutes()).toEqual([]);
});

test("a daemon refused before its claim lands is remembered as retired, so a relay that wakes never restores it", async () => {
  const remembered: Remembered[] = [];
  const core = coreOf(manualClock(0), remembered);
  const { route } = await keyed();
  const other = await keyed();
  const refused = beginEndpoint(core, route);
  await refused.session.text(
    await claimText(other.key, route, challengeNonce(refused.socket)),
  );
  const silent = beginEndpoint(core, route);
  await silent.session.text(encodeRouteControl({ t: "ping", nonce: 1 }));

  expect(refused.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_REFUSED_CODE,
  ]);
  expect(lastFactFor(remembered, refused.socket)).toEqual({ role: "retired" });
  expect(silent.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_MALFORMED_CODE,
  ]);
  expect(lastFactFor(remembered, silent.socket)).toEqual({ role: "retired" });
});

test("a socket that dies before hello is let go: the failure is reported, never thrown, and its route is dropped", async () => {
  const reports: string[] = [];
  const core = createRelayCore({
    clock: manualClock(0),
    random: seededRandom(5n),
    crypto,
    remember: () => {},
    report: (line) => reports.push(line),
  });
  const { key, route } = await keyed();
  const socket = fakeSocket();
  let isGone = false;
  const dying: RouteSocket = {
    send: (data) => {
      if (isGone) throw new Error("the socket is gone");
      socket.send(data);
    },
    close: (code, reason) => socket.close(code, reason),
    ping: () => socket.ping(),
  };
  const session = core.endpointOpened(dying, route, {
    origin: RELAY_ORIGIN,
    host: RELAY_HOST,
  });
  const nonce = challengeNonce(socket);
  isGone = true;

  await session.text(await claimText(key, route, nonce));

  expect(core.liveRoutes()).toEqual([]);
  expect(socket.closes.map((close) => close.code)).toEqual([1001]);
  expect(reports).toEqual([
    "a route socket stopped taking frames: the socket is gone",
  ]);
});

test("the core sweeps on its own clock: a silent daemon is let go and nothing stays armed", async () => {
  const clock = manualClock(0);
  const core = coreOf(clock, []);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);

  clock.advance(ROUTE_PONG_GRACE_MS + ROUTE_PING_INTERVAL_MS);

  expect(endpoint.socket.pinged()).toBeGreaterThan(0);
  expect(endpoint.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_SILENT_CODE,
  ]);
  expect(core.liveRoutes()).toEqual([]);
  expect(clock.pending()).toEqual([]);
});

test("a daemon that is heard is kept past the grace, and stop lets every socket go", async () => {
  const clock = manualClock(0);
  const core = coreOf(clock, []);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(core, route, key);
  const phone = fakeSocket();
  openPipe(core, route, phone);
  for (let heard = 0; heard < 4; heard += 1) {
    clock.advance(ROUTE_PING_INTERVAL_MS);
    endpoint.session.heard();
  }
  expect(endpoint.socket.closes).toEqual([]);

  core.stop();
  expect(endpoint.socket.closes).toEqual([
    { code: 1001, reason: "relay stopping" },
  ]);
  expect(phone.closes).toEqual([{ code: 1001, reason: "relay stopping" }]);
  expect(core.liveRoutes()).toEqual([]);
  expect(clock.pending()).toEqual([]);
});

test("a socket the relay lets go is remembered as retired before it is closed", async () => {
  const remembered: Remembered[] = [];
  const core = coreOf(manualClock(0), remembered);
  const { key, route } = await keyed();
  const factsAtClose: Array<RouteSocketFacts | undefined> = [];
  const watched = (): FakeSocket => {
    const socket = fakeSocket();
    const kept: FakeSocket = {
      ...socket,
      close: (code, reason) => {
        factsAtClose.push(lastFactFor(remembered, kept));
        socket.close(code, reason);
      },
    };
    return kept;
  };

  const replaced = watched();
  await core
    .endpointOpened(replaced, route, { origin: RELAY_ORIGIN, host: RELAY_HOST })
    .text(await claimText(key, route, challengeNonce(replaced)));
  const phone = watched();
  core.pipeOpened(phone, route);
  await openEndpoint(core, route, key);

  expect(replaced.closes.map((close) => close.code)).toEqual([
    ROUTE_REPLACED_CODE,
  ]);
  expect(phone.closes.map((close) => close.code)).toEqual([
    ROUTE_ENDPOINT_AWAY_CODE,
  ]);
  expect(factsAtClose).toEqual([{ role: "retired" }, { role: "retired" }]);
});

test("a daemon restored after the relay slept keeps its pipes, its claim and its count of pipes", async () => {
  const remembered: Remembered[] = [];
  const live = coreOf(manualClock(0), remembered);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(live, route, key);
  const phone = fakeSocket();
  openPipe(live, route, phone);
  const id = lastPipeOpenId(endpoint.socket);
  const claimed = claimedFactOf(remembered);
  expect(claimed.nextPipeId).toBe(id + 1);

  const restored = coreAt(0);
  const session = restored.restoreEndpoint(endpoint.socket, claimed);
  const restoredPipe = restored.restorePipe(phone, {
    role: "pipe",
    route,
    generation: claimed.generation,
    id,
    admitted: true,
  });
  if ("refused" in restoredPipe)
    throw new Error("the restored pipe was refused");
  expect(restored.liveRoutes()).toEqual([route]);

  await session.text(encodeRouteControl({ t: "ping", nonce: 4 }));
  expect(controls(endpoint.socket).at(-1)).toEqual({ t: "pong", nonce: 4 });
  session.bytes(encodeChunk(id, new Uint8Array([0x2a])));
  expect(phone.sent.at(-1)).toEqual(new Uint8Array([0x2a]));
  restoredPipe.bytes(new Uint8Array([7]));
  expect(decodeChunk(endpoint.socket.sent.at(-1) as Uint8Array)).toEqual({
    id,
    data: new Uint8Array([7]),
  });
  restoredPipe.closed();
  expect(controls(endpoint.socket).at(-1)).toEqual({
    t: "pipe-close",
    id,
    code: 1000,
    reason: "the phone left",
  });
  openPipe(restored, route);
  expect(lastPipeOpenId(endpoint.socket)).toBe(id + 1);
});

test("a challenged daemon restored after its deadline is let go, and one restored in time claims at the host it first dialled", async () => {
  const late: Remembered[] = [];
  const pending = beginEndpoint(
    coreOf(manualClock(0), late),
    (await keyed()).route,
  );
  const challenged = challengedFactOf(late);
  const lateClock = manualClock(challenged.deadline + 1);
  createRelayCore({
    clock: lateClock,
    random: seededRandom(5n),
    crypto,
    remember: () => {},
    report: () => {},
  }).restoreEndpoint(pending.socket, challenged);
  lateClock.advance(0);
  expect(pending.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_CLAIM_TIMEOUT_CODE,
  ]);

  const kept: Remembered[] = [];
  const { key, route } = await keyed();
  const dialled = beginEndpointAt(
    coreOf(manualClock(0), kept),
    route,
    "relay-a.example",
  );
  const recorded = challengedFactOf(kept);
  expect(recorded.host).toBe("relay-a.example");
  const restored = coreAt(0);
  await restored
    .restoreEndpoint(dialled.socket, recorded)
    .text(await claimTextAt(key, "relay-a.example", route, recorded.nonce));
  expect(controls(dialled.socket).at(-1)).toEqual({
    t: "hello",
    origin: RELAY_ORIGIN,
    base: `/r/${route}`,
  });
  expect(restored.liveRoutes()).toEqual([route]);
});

test("a daemon restored after a nap keeps the silence it had, so a dead one is swept on the first wake", async () => {
  const clock = manualClock(0);
  const remembered: Remembered[] = [];
  const live = coreOf(clock, remembered);
  const { key, route } = await keyed();
  const endpoint = await openEndpoint(live, route, key);
  clock.advance(10_000);
  await endpoint.session.text(encodeRouteControl({ t: "ping", nonce: 1 }));
  const heard = claimedFactOf(remembered);
  expect(heard.heardAt).toBe(10_000);

  const woken = coreAt(10_000 + ROUTE_PONG_GRACE_MS + 1);
  woken.restoreEndpoint(endpoint.socket, heard);
  woken.sweep();
  expect(endpoint.socket.closes.map((close) => close.code)).toEqual([
    ROUTE_SILENT_CODE,
  ]);
  expect(woken.liveRoutes()).toEqual([]);

  const fresh = fakeSocket();
  const kept = coreAt(10_000 + ROUTE_PONG_GRACE_MS - 1);
  kept.restoreEndpoint(fresh, heard);
  kept.sweep();
  expect(fresh.closes).toEqual([]);
  expect(kept.liveRoutes()).toEqual([route]);
});

test("a restored pipe is refused when its daemon is gone, its id is taken or not yet given, or it is from an earlier claim", async () => {
  const route = "c".repeat(26);
  expect(
    coreAt(0).restorePipe(fakeSocket(), {
      role: "pipe",
      route,
      generation: "first",
      id: 3,
      admitted: true,
    }),
  ).toEqual({
    refused: ROUTE_ENDPOINT_AWAY_CODE,
    reason: "no endpoint holds this route",
  });

  const core = coreAt(0);
  const endpointSocket = fakeSocket();
  const session = core.restoreEndpoint(endpointSocket, {
    role: "endpoint",
    route,
    phase: "claimed",
    generation: "first",
    nextPipeId: 3,
    heardAt: 0,
  });
  const held = fakeSocket();
  expect(
    "refused" in
      core.restorePipe(held, {
        role: "pipe",
        route,
        generation: "first",
        id: 1,
        admitted: true,
      }),
  ).toBe(false);
  const notThis = {
    refused: ROUTE_ENDPOINT_AWAY_CODE,
    reason: "that pipe is not this route's",
  };
  expect(
    core.restorePipe(fakeSocket(), {
      role: "pipe",
      route,
      generation: "first",
      id: 1,
      admitted: true,
    }),
  ).toEqual(notThis);
  for (const id of [3, 7])
    expect(
      core.restorePipe(fakeSocket(), {
        role: "pipe",
        route,
        generation: "first",
        id,
        admitted: true,
      }),
    ).toEqual(notThis);
  expect(
    core.restorePipe(fakeSocket(), {
      role: "pipe",
      route,
      generation: "earlier",
      id: 2,
      admitted: true,
    }),
  ).toEqual(notThis);
  session.bytes(encodeChunk(1, new Uint8Array([0x2a])));
  expect(held.sent.at(-1)).toEqual(new Uint8Array([0x2a]));
  openPipe(core, route);
  expect(lastPipeOpenId(endpointSocket)).toBe(3);
});

test("over http the relay answers its health, a route's page, and nothing else", async () => {
  const health = () => ({ relay: "tend", routes: 0 });
  const route = "a".repeat(26);
  const at = (path: string, method = "GET") =>
    answerRelayHttp(
      new Request(`https://relay.test${path}`, { method }),
      health,
    );
  expect(await at("/health").json()).toEqual({ relay: "tend", routes: 0 });
  expect(await at("/").json()).toEqual({ relay: "tend", routes: 0 });
  const page = at(`/r/${route}`);
  expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
  expect(page.headers.get("cache-control")).toBe("no-store");
  expect(await page.text()).toContain("Open Tend on your phone");
  expect(await at(`/r/${route}`, "HEAD").text()).toBe("");
  expect(at(`/r/${route}/endpoint`).status).toBe(426);
  expect(at(`/r/${route}/pipe`).status).toBe(426);
  for (const path of [
    "/hosts",
    `/h/${route}/pipe`,
    "/v1/lines",
    "/r/short/pipe",
  ])
    expect(at(path).status).toBe(404);
});
