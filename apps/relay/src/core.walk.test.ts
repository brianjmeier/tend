import { expect, test } from "bun:test";

import {
  ROUTE_CHUNK_HEADER_BYTES,
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PIPE_BACKLOG_BOUND,
  ROUTE_PIPES_PER_ROUTE,
  ROUTE_PONG_GRACE_MS,
  ROUTE_UNADMITTED_BYTES_BOUND,
  ROUTE_UNADMITTED_PIPES,
  decodeChunk,
  encodePipeAck,
  encodeRouteControl,
  routeIdOf,
  signClaim,
  type RouteControl,
} from "../../../packages/protocol/src/relay";
import {
  FAKE_START,
  fakeWorld,
  manualClock,
  seededRandom,
  type ManualClock,
} from "../../../packages/world/src/fake";
import {
  SIGNATURE_BYTES,
  type Cryptography,
  type KeyPair,
  type Random,
} from "../../../packages/world/src/index";
import {
  createRelayCore,
  type EndpointSession,
  type PipeSession,
  type RelayClock,
  type RelayCore,
  type RouteSocket,
  type RouteSocketFacts,
} from "./core";

const SEEDS = 300;
const STEPS = 60;
const FIRST_SEED = 20261204n;

const minting = fakeWorld(FAKE_START).world.crypto;

const publicOf = new Map<Uint8Array, Uint8Array>();

const sha256 = (bytes: Uint8Array): Uint8Array =>
  new Uint8Array(new Bun.CryptoHasher("sha256").update(bytes).digest());

const digestSignature = async (
  publicKey: Uint8Array,
  message: Uint8Array,
): Promise<Uint8Array> => {
  const digest = sha256(Buffer.concat([publicKey, message]));
  return Uint8Array.from(
    { length: SIGNATURE_BYTES },
    (_, at) => digest[at % digest.length]!,
  );
};

const crypto: Cryptography = {
  ...minting,
  digest: async (bytes) => sha256(bytes),
  mint: async (use) => {
    const key = await minting.mint(use);
    publicOf.set(key.secret, key.public);
    return key;
  },
  sign: (secret, message) => digestSignature(publicOf.get(secret)!, message),
  verify: async (publicKey, message, signature) =>
    Bun.deepEquals(signature, await digestSignature(publicKey, message)),
};
const HOST = "relay.test";
const ORIGIN = "https://relay.test";
const SIZES = [1, 1_000, 64 * 1024, 1024 * 1024, 3 * 1024 * 1024];
const ACKS = [1, 64 * 1024, 1024 * 1024, 4 * 1024 * 1024];
const WAITS = [
  1_000,
  ROUTE_CLAIM_GRACE_MS,
  ROUTE_PING_INTERVAL_MS,
  ROUTE_PONG_GRACE_MS + 1,
];
const DAEMON_CLOSE_CODES = [1000, 1005, 2000, 4000];
const PAYLOAD = new Uint8Array(3 * 1024 * 1024);
const CHUNK = new Uint8Array(ROUTE_CHUNK_HEADER_BYTES + PAYLOAD.length);

// One frame rewritten in place, so a walk of large chunks copies nothing of its own.
const chunkOf = (id: number, size: number): Uint8Array => {
  new DataView(CHUNK.buffer).setUint32(0, id);
  return CHUNK.subarray(0, ROUTE_CHUNK_HEADER_BYTES + size);
};

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
};

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return {
    below,
    pick: (from) => from[below(from.length)]!,
    coin: () => below(2) === 0,
  };
};

const shuffled = <T>(draw: Draw, from: readonly T[]): T[] => {
  const kept = [...from];
  for (let at = kept.length - 1; at > 0; at -= 1) {
    const other = draw.below(at + 1);
    const held = kept[at]!;
    kept[at] = kept[other]!;
    kept[other] = held;
  }
  return kept;
};

type Keyed = { readonly key: KeyPair; readonly route: string };

const keyedRoute = async (): Promise<Keyed> => {
  const key = await crypto.mint("sign");
  const route = await routeIdOf(crypto, key.public);
  if (route === null) throw new Error("a minted key has no route");
  return { key, route };
};

const KEYED: readonly Keyed[] = [await keyedRoute(), await keyedRoute()];

type Side = "endpoint" | "phone";

// The platform keeps listing a socket the relay closed until its close lands, and hands over frames already in flight until then.
type WalkSocket = RouteSocket & {
  readonly name: string;
  readonly side: Side;
  closes: number;
  isPeerGone: boolean;
  isListed: boolean;
};

type Daemon = { readonly socket: WalkSocket; session: EndpointSession | null };

type Phone = {
  readonly socket: WalkSocket;
  readonly daemon: WalkSocket;
  readonly id: number;
  session: PipeSession | null;
  toDaemon: number;
  toPhone: number;
  waitingBytes: number;
};

type NapClock = RelayClock & { discard(): void };

const napClockOf = (clock: ManualClock): NapClock => {
  const armed = new Set<unknown>();
  return {
    now: () => clock.now(),
    setTimeout: (callback, delayMs) => {
      const handle: unknown = clock.setTimeout(() => {
        armed.delete(handle);
        callback();
      }, delayMs);
      armed.add(handle);
      return handle;
    },
    clearTimeout: (handle) => {
      armed.delete(handle);
      clock.clearTimeout(handle);
    },
    discard: () => {
      for (const handle of armed) clock.clearTimeout(handle);
      armed.clear();
    },
  };
};

const factWords = (facts: RouteSocketFacts | undefined): string => {
  if (facts === undefined) return "nothing";
  if (facts.role === "endpoint") return `endpoint ${facts.phase}`;
  if (facts.role === "pipe")
    return `pipe ${facts.id}${facts.admitted ? " admitted" : ""}`;
  return "retired";
};

type Move =
  | "a daemon dials and claims"
  | "a daemon dials with a claim that does not own the route"
  | "a daemon dials and says nothing"
  | "a phone opens a pipe"
  | "a phone sends bytes"
  | "a phone acknowledges"
  | "a phone speaks out of turn"
  | "a phone leaves"
  | "a daemon admits a pipe"
  | "a daemon acknowledges"
  | "a daemon closes a pipe"
  | "a daemon pings"
  | "a daemon sends a chunk"
  | "a daemon speaks out of turn"
  | "a daemon is heard"
  | "a daemon hangs up"
  | "a late ping reaches a closed daemon"
  | "a late chunk reaches a closed daemon"
  | "a close lands"
  | "time passes"
  | "the alarm sweeps"
  | "the relay hibernates";

const MOVES: readonly Move[] = [
  "a daemon dials and claims",
  "a daemon dials and claims",
  "a daemon dials with a claim that does not own the route",
  "a daemon dials and says nothing",
  "a phone opens a pipe",
  "a phone opens a pipe",
  "a phone opens a pipe",
  "a phone sends bytes",
  "a phone sends bytes",
  "a phone acknowledges",
  "a phone speaks out of turn",
  "a phone leaves",
  "a daemon admits a pipe",
  "a daemon admits a pipe",
  "a daemon acknowledges",
  "a daemon closes a pipe",
  "a daemon pings",
  "a daemon sends a chunk",
  "a daemon sends a chunk",
  "a daemon speaks out of turn",
  "a daemon is heard",
  "a daemon hangs up",
  "a late ping reaches a closed daemon",
  "a late chunk reaches a closed daemon",
  "a close lands",
  "a close lands",
  "time passes",
  "the alarm sweeps",
  "the relay hibernates",
  "the relay hibernates",
];

type Walked = {
  readonly seed: bigint;
  readonly steps: readonly string[];
  readonly violations: readonly string[];
};

const walk = async (seed: bigint): Promise<Walked> => {
  const draw = drawing(seededRandom(seed));
  const clock = manualClock(0);
  const sockets: WalkSocket[] = [];
  const daemons: Daemon[] = [];
  const phones: Phone[] = [];
  const facts = new Map<RouteSocket, RouteSocketFacts>();
  const challenges = new Map<RouteSocket, string>();
  const lastPipeIds = new Map<RouteSocket, number>();
  const violations: string[] = [];
  const steps: string[] = [];
  const opens: { readonly socket: WalkSocket; readonly id: number }[] = [];
  let wakes = 0;

  const walkSocketOf = (socket: RouteSocket): WalkSocket => {
    const found = sockets.find((candidate) => candidate === socket);
    if (found === undefined)
      throw new Error("the relay touched a socket the walk never opened");
    return found;
  };

  const phoneOf = (daemon: RouteSocket, id: number): Phone | undefined =>
    phones.find((phone) => phone.daemon === daemon && phone.id === id);

  const isGone = (socket: WalkSocket): boolean =>
    socket.closes > 0 || socket.isPeerGone;

  const heardControl = (socket: WalkSocket, control: RouteControl): void => {
    if (control.t === "challenge") challenges.set(socket, control.nonce);
    if (control.t === "pipe-open") {
      const last = lastPipeIds.get(socket) ?? 0;
      if (control.id !== last + 1)
        violations.push(
          `${socket.name} was told pipe ${control.id} after pipe ${last}`,
        );
      lastPipeIds.set(socket, control.id);
      opens.push({ socket, id: control.id });
    }
    if (control.t === "pipe-ack") {
      const phone = phoneOf(socket, control.id);
      if (phone !== undefined)
        phone.toPhone = Math.max(0, phone.toPhone - control.bytes);
    }
  };

  const heardBytes = (socket: WalkSocket, data: Uint8Array): void => {
    if (socket.side === "phone") {
      const phone = phones.find((candidate) => candidate.socket === socket);
      if (phone !== undefined) phone.toPhone += data.length;
      return;
    }
    const chunk = decodeChunk(data);
    const phone = chunk === null ? undefined : phoneOf(socket, chunk.id);
    if (chunk === null || phone === undefined) return;
    phone.toDaemon += chunk.data.length;
    const pipe = facts.get(phone.socket);
    if (pipe?.role === "pipe" && !pipe.admitted)
      phone.waitingBytes += chunk.data.length;
  };

  const socketOf = (side: Side): WalkSocket => {
    const name = `${side} ${sockets.length}`;
    const socket: WalkSocket = {
      name,
      side,
      closes: 0,
      isPeerGone: false,
      isListed: true,
      send: (data) => {
        if (isGone(socket))
          violations.push(`${name} was sent a frame after it closed`);
        if (typeof data === "string")
          heardControl(socket, JSON.parse(data) as RouteControl);
        else heardBytes(socket, data);
      },
      close: () => {
        socket.closes += 1;
      },
      ping: () => {},
    };
    sockets.push(socket);
    return socket;
  };

  const remember = (routeSocket: RouteSocket, next: RouteSocketFacts): void => {
    const socket = walkSocketOf(routeSocket);
    const before = facts.get(socket);
    if (before?.role === "retired" && next.role !== "retired")
      violations.push(
        `${socket.name} came back from retired as ${factWords(next)}`,
      );
    if (socket.closes > 0 && next.role !== "retired")
      violations.push(
        `${socket.name} was closed, then remembered as ${factWords(next)}`,
      );
    facts.set(socket, next);
    const phone = phones.find((candidate) => candidate.socket === socket);
    if (phone !== undefined && next.role === "pipe" && next.admitted)
      phone.waitingBytes = 0;
  };

  const coreOn = (napClock: NapClock): RelayCore =>
    createRelayCore({
      clock: napClock,
      random: seededRandom(seed * 7n + BigInt(wakes)),
      crypto,
      remember,
      report: () => {},
    });

  let napClock = napClockOf(clock);
  let core = coreOn(napClock);

  const speaking = (from: readonly Daemon[]): Daemon | null => {
    const listed = from.filter(
      (daemon) => daemon.socket.isListed && daemon.session !== null,
    );
    return listed.length === 0 ? null : draw.pick(listed);
  };

  const pipeIdFor = (daemon: Daemon): number => {
    const own = phones.filter((phone) => phone.daemon === daemon.socket);
    return own.length === 0 ? 1 + draw.below(3) : draw.pick(own).id;
  };

  const speakingPhone = (): Phone | null => {
    const listed = phones.filter(
      (phone) => phone.socket.isListed && phone.session !== null,
    );
    return listed.length === 0 ? null : draw.pick(listed);
  };

  const tell = async (
    daemon: Daemon | null,
    control: RouteControl,
  ): Promise<string> => {
    if (daemon === null || daemon.session === null) return "no daemon to speak";
    await daemon.session.text(encodeRouteControl(control));
    return `${daemon.socket.name} says ${encodeRouteControl(control)}`;
  };

  const dial = async (
    manner: "owns" | "other key" | "other host" | "silent",
  ): Promise<string> => {
    const keyed = draw.pick(KEYED);
    const socket = socketOf("endpoint");
    const session = core.endpointOpened(socket, keyed.route, {
      origin: ORIGIN,
      host: HOST,
    });
    daemons.push({ socket, session });
    const nonce = challenges.get(socket);
    const words = `${socket.name} dials route ${KEYED.indexOf(keyed)}`;
    if (manner === "silent") return `${words} and says nothing`;
    if (nonce === undefined) {
      violations.push(`${socket.name} was never challenged`);
      return words;
    }
    const signer =
      manner === "other key" ? KEYED.find((other) => other !== keyed)! : keyed;
    const host = manner === "other host" ? "elsewhere.test" : HOST;
    await session.text(
      encodeRouteControl(
        await signClaim(crypto, signer.key, host, nonce, keyed.route),
      ),
    );
    return `${words} and claims (${manner})`;
  };

  const openPipe = (): string => {
    const keyed = draw.pick(KEYED);
    const socket = socketOf("phone");
    const openedBefore = opens.length;
    const session = core.pipeOpened(socket, keyed.route);
    const told = opens[openedBefore];
    if ("refused" in session) {
      socket.close(session.refused, session.reason);
      socket.isListed = false;
      return `${socket.name} opens a pipe on route ${KEYED.indexOf(keyed)} and is refused: ${session.reason}`;
    }
    if (told === undefined) {
      violations.push(`${socket.name} was held without its daemon being told`);
      return `${socket.name} opens a pipe`;
    }
    phones.push({
      socket,
      daemon: told.socket,
      id: told.id,
      session,
      toDaemon: 0,
      toPhone: 0,
      waitingBytes: 0,
    });
    return `${socket.name} opens pipe ${told.id} on ${told.socket.name}`;
  };

  const hibernate = (): string => {
    const before = [...core.liveRoutes()].sort();
    napClock.discard();
    wakes += 1;
    napClock = napClockOf(clock);
    core = coreOn(napClock);
    for (const daemon of daemons) daemon.session = null;
    for (const phone of phones) {
      phone.session = null;
      phone.toDaemon = 0;
      phone.toPhone = 0;
      phone.waitingBytes = 0;
    }
    const listed = shuffled(
      draw,
      sockets.filter((socket) => socket.isListed),
    );
    for (const socket of listed) {
      const held = facts.get(socket);
      const daemon = daemons.find((candidate) => candidate.socket === socket);
      if (held?.role === "endpoint" && daemon !== undefined)
        daemon.session = core.restoreEndpoint(socket, held);
    }
    for (const socket of listed) {
      const held = facts.get(socket);
      const phone = phones.find((candidate) => candidate.socket === socket);
      const restored =
        held?.role === "pipe" && phone !== undefined
          ? core.restorePipe(socket, held)
          : null;
      if (restored !== null && "refused" in restored) {
        violations.push(
          `${socket.name}'s remembered pipe was refused on waking: ${restored.reason}`,
        );
        socket.close(restored.refused, restored.reason);
      }
      if (restored !== null && !("refused" in restored) && phone !== undefined)
        phone.session = restored;
    }
    const after = [...core.liveRoutes()].sort();
    if (after.join() !== before.join())
      violations.push(
        `the relay held routes ${before} and woke holding ${after}`,
      );
    return `the relay hibernates and wakes from ${listed.map((socket) => `${socket.name}=${factWords(facts.get(socket))}`).join(", ")}`;
  };

  const moves: Record<Move, () => Promise<string> | string> = {
    "a daemon dials and claims": () => dial("owns"),
    "a daemon dials with a claim that does not own the route": () =>
      dial(draw.pick(["other key", "other host"] as const)),
    "a daemon dials and says nothing": () => dial("silent"),
    "a phone opens a pipe": openPipe,
    "a phone sends bytes": () => {
      const phone = speakingPhone();
      if (phone === null || phone.session === null) return "no phone to send";
      const size = draw.pick(SIZES);
      phone.session.bytes(PAYLOAD.subarray(0, size));
      return `${phone.socket.name} sends ${size} bytes`;
    },
    "a phone acknowledges": () => {
      const phone = speakingPhone();
      if (phone === null || phone.session === null)
        return "no phone to acknowledge";
      const bytes = draw.pick(ACKS);
      phone.session.text(encodePipeAck(bytes));
      return `${phone.socket.name} acknowledges ${bytes}`;
    },
    "a phone speaks out of turn": () => {
      const phone = speakingPhone();
      if (phone === null || phone.session === null) return "no phone to speak";
      phone.session.text("hi");
      return `${phone.socket.name} says hi`;
    },
    "a phone leaves": () => {
      const phone = speakingPhone();
      if (phone === null) return "no phone to leave";
      phone.socket.isPeerGone = true;
      phone.socket.isListed = false;
      phone.session?.closed();
      return `${phone.socket.name} leaves`;
    },
    "a daemon admits a pipe": () => {
      const daemon = speaking(daemons);
      return daemon === null
        ? "no daemon to admit"
        : tell(daemon, { t: "pipe-admitted", id: pipeIdFor(daemon) });
    },
    "a daemon acknowledges": () => {
      const daemon = speaking(daemons);
      if (daemon === null) return "no daemon to acknowledge";
      const id = pipeIdFor(daemon);
      const bytes = draw.pick(ACKS);
      const phone = phoneOf(daemon.socket, id);
      if (phone !== undefined)
        phone.toDaemon = Math.max(0, phone.toDaemon - bytes);
      return tell(daemon, { t: "pipe-ack", id, bytes });
    },
    "a daemon closes a pipe": () => {
      const daemon = speaking(daemons);
      return daemon === null
        ? "no daemon to close a pipe"
        : tell(daemon, {
            t: "pipe-close",
            id: pipeIdFor(daemon),
            code: draw.pick(DAEMON_CLOSE_CODES),
            reason: "done ".repeat(1 + draw.below(40)),
          });
    },
    "a daemon pings": () =>
      tell(speaking(daemons), { t: "ping", nonce: steps.length }),
    "a daemon sends a chunk": () => {
      const daemon = speaking(daemons);
      if (daemon === null || daemon.session === null)
        return "no daemon to send";
      const id = pipeIdFor(daemon);
      const size = draw.pick(SIZES);
      daemon.session.bytes(chunkOf(id, size));
      return `${daemon.socket.name} sends ${size} bytes to pipe ${id}`;
    },
    "a daemon speaks out of turn": async () => {
      const daemon = speaking(daemons);
      if (daemon === null || daemon.session === null)
        return "no daemon to speak";
      await daemon.session.text(JSON.stringify({ t: "what" }));
      return `${daemon.socket.name} speaks out of turn`;
    },
    "a daemon is heard": () => {
      const daemon = speaking(daemons);
      if (daemon === null || daemon.session === null)
        return "no daemon to hear";
      daemon.session.heard();
      return `${daemon.socket.name} is heard`;
    },
    "a daemon hangs up": () => {
      const daemon = speaking(daemons);
      if (daemon === null) return "no daemon to hang up";
      daemon.socket.isPeerGone = true;
      daemon.socket.isListed = false;
      daemon.session?.closed();
      return `${daemon.socket.name} hangs up`;
    },
    "a late ping reaches a closed daemon": () =>
      tell(speaking(daemons.filter((daemon) => daemon.socket.closes > 0)), {
        t: "ping",
        nonce: steps.length,
      }),
    "a late chunk reaches a closed daemon": () => {
      const daemon = speaking(
        daemons.filter((candidate) => candidate.socket.closes > 0),
      );
      if (daemon === null || daemon.session === null)
        return "no closed daemon to reach";
      daemon.session.bytes(chunkOf(pipeIdFor(daemon), 1));
      return `a late chunk reaches ${daemon.socket.name}`;
    },
    "a close lands": () => {
      const closing = sockets.filter(
        (socket) => socket.isListed && socket.closes > 0,
      );
      if (closing.length === 0) return "no close to land";
      const socket = draw.pick(closing);
      socket.isListed = false;
      daemons.find((daemon) => daemon.socket === socket)?.session?.closed();
      phones.find((phone) => phone.socket === socket)?.session?.closed();
      return `${socket.name}'s close lands`;
    },
    "time passes": () => {
      const wait = draw.pick(WAITS);
      clock.advance(wait);
      return `${wait} ms pass`;
    },
    "the alarm sweeps": () => {
      core.sweep();
      return "the alarm sweeps";
    },
    "the relay hibernates": hibernate,
  };

  const check = (): void => {
    for (const socket of sockets) {
      if (socket.closes > 1)
        violations.push(`${socket.name} was closed ${socket.closes} times`);
      const last = facts.get(socket);
      if (socket.closes > 0 && last !== undefined && last.role !== "retired")
        violations.push(
          `${socket.name} was closed while remembered as ${factWords(last)}`,
        );
    }
    const live = phones.filter(
      (phone) =>
        phone.socket.isListed &&
        !isGone(phone.socket) &&
        facts.get(phone.socket)?.role === "pipe",
    );
    for (const { route } of KEYED) {
      const onRoute = live.filter((phone) => {
        const held = facts.get(phone.socket);
        return held?.role === "pipe" && held.route === route;
      });
      const waiting = onRoute.filter((phone) => {
        const held = facts.get(phone.socket);
        return held?.role === "pipe" && !held.admitted;
      });
      if (onRoute.length > ROUTE_PIPES_PER_ROUTE)
        violations.push(`a route holds ${onRoute.length} pipes`);
      if (waiting.length > ROUTE_UNADMITTED_PIPES)
        violations.push(
          `a route holds ${waiting.length} pipes waiting to be admitted`,
        );
    }
    for (const phone of live) {
      if (phone.toDaemon > ROUTE_PIPE_BACKLOG_BOUND)
        violations.push(
          `${phone.socket.name} has ${phone.toDaemon} bytes in flight to its daemon`,
        );
      if (phone.toPhone > ROUTE_PIPE_BACKLOG_BOUND)
        violations.push(
          `${phone.socket.name} has ${phone.toPhone} bytes in flight to it`,
        );
    }
    for (const daemon of daemons) {
      const waiting = live
        .filter((phone) => phone.daemon === daemon.socket)
        .reduce((sum, phone) => sum + phone.waitingBytes, 0);
      if (waiting > ROUTE_UNADMITTED_BYTES_BOUND)
        violations.push(
          `${daemon.socket.name}'s waiting pipes carried ${waiting} bytes`,
        );
    }
  };

  for (let step = 0; step < STEPS && violations.length === 0; step += 1) {
    steps.push(`${step}: ${await moves[draw.pick(MOVES)]()}`);
    check();
  }
  napClock.discard();
  return { seed, steps, violations };
};

const failureWords = (walked: Walked): string =>
  [
    `seed ${walked.seed}n`,
    ...walked.steps.map((step) => `  ${step}`),
    ...walked.violations.map((violation) => `  violated: ${violation}`),
  ].join("\n");

test("over any walk of daemons, phones, time and hibernation, the relay keeps its bounds and never revives a socket it let go", async () => {
  const failures: string[] = [];
  for (let at = 0n; at < BigInt(SEEDS) && failures.length === 0; at += 1n) {
    const walked = await walk(FIRST_SEED + at);
    if (walked.violations.length > 0) failures.push(failureWords(walked));
  }
  expect(failures).toEqual([]);
});
