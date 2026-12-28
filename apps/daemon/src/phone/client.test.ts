import { expect, test } from "bun:test";

import {
  forgetPairing,
  keepPairing,
  memoryKeep,
  pairByCode,
  pairByNumber,
  pairFrom,
  type Pairing,
} from "../../../../packages/client/src/pairing";
import {
  relayClient,
  rungOf,
  type RelayClient,
} from "../../../../packages/client/src/relay";
import { phoneWordsFor } from "../../../../packages/view/src/phone-line";
import { isRefused } from "../../../../packages/client/src/index";
import {
  BuildId,
  TendyId,
  type DaemonHealth,
  type LiveLine,
} from "../../../../packages/protocol/src/index";
import {
  ASK_MS,
  DOOR_REQUESTS,
  LINE_REQUEST_BYTES_BOUND,
  NOT_THE_CODE,
  PACKED_DATA_STREAM,
  readPairingLink,
  pairingLinkOf,
  type PhoneAsk,
} from "../../../../packages/protocol/src/phone";
import { HEARD_WAIT_MS } from "../../../../packages/protocol/src/overlay";
import { PHONE_GONE_MS } from "../../../../packages/protocol/src/phone-agent";
import { routeIdOf } from "../../../../packages/protocol/src/relay";
import { WIRE_MARK } from "../../../../packages/protocol/src/wire";
import type { Data } from "../../../../packages/view/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import {
  FAKE_START,
  fakeWorld,
  seqIds,
  type FakeWorld,
  manualClock,
} from "../../../../packages/world/src/fake";
import type { Cryptography } from "../../../../packages/world/src/index";
import { procedure, reading, serve } from "../serve/index";
import { errandsOn, PHONE_AWAY } from "./errands";
import { pulse, type Pulse } from "../serve/pulse";
import { PAIRING_MS, PAIRING_TRIES, TURNED_AWAY } from "./devices";
import {
  fingerprintOf,
  phone,
  phoneKeys,
  phoneTurnOf,
  type Phone,
} from "./index";
import { relayInProcess } from "../../../relay/test-support/recording";
import { relayHereIn } from "./test-support/relay-here";
import { NOTHING_REACHED } from "./test-support/reach";
import { realUnpack } from "../../../../packages/world/src/real-unpack";

const TOO_BIG = phoneWordsFor("phone").tooBig;

const RELAY = "https://relay.test";
const APP = "the-app-credential";
const FOLDER = "/daemon/phone";
const HOME = TendyId.spelled("t-home");
const EMPTY: Data = {
  roles: [],
  tendies: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  waiting: [],
  machines: [],
  automations: [],
  repositories: [],
  descriptions: [],
  views: [],
  appearances: [],
  homesAway: [],
  moves: [],
  machineRoles: [],
  snoozes: [],
  backyards: [],
};
const HEALTH: DaemonHealth = {
  status: "ready",
  instance: "instance-1",
  build: BuildId.spelled("0.1.1+client-test"),
  startedAt: "2026-11-23T09:00:00.000Z",
};
const OURS = { wire: WIRE_MARK, version: "0.1.1" };
const STAYS = new AbortController().signal;
const STAND: LiveLine = {
  kind: "stand",
  epoch: "e-1",
  n: 0,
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

const ON_ITS_WAY: ReadonlySet<string> = new Set([
  "dialling",
  "sealing",
  "proving",
]);

const LADDER_STEPS = 30;

const bothUp = (side: Side, client: RelayClient): boolean =>
  side.owner.state().kind === "up" && client.state().kind === "up";

const bothSettled = (side: Side, client: RelayClient): boolean =>
  !ON_ITS_WAY.has(client.state().kind) &&
  (side.owner.state().kind === "up" || side.fake.lines.open() === 0);

const dialledBack = async (side: Side, client: RelayClient): Promise<void> => {
  await until(() => side.owner.state().kind !== "up");
  for (let step = 0; step < LADDER_STEPS && !bothUp(side, client); step += 1) {
    side.fake.clock.advance(rungOf(1));
    await until(() => bothSettled(side, client));
  }
};

type Held = {
  asked(): number | null;
  release(): void;
};

type Holding = { readonly gate: Promise<void>; asked: number | null };

type Side = {
  readonly fake: FakeWorld;
  readonly owner: Phone;
  readonly calls: string[];
  readonly pulse: Pulse;
  /** Asks the phones to open an app, as Home's Tendy does, and says how that stands once all has been heard. */
  errand(): Promise<"asked" | "away">;
  show(data: Data): void;
  release(): void;
  link(): Promise<string>;
  client(pairing: Pairing, ours?: typeof OURS): RelayClient;
  holdSigns(): Held;
};

/** Lets all that was sent arrive, without asking anything. */
const heard = async (): Promise<void> => {
  for (let at = 0; at < 60; at += 1) await turn();
};

/** A computer from before the packed stream answers 404 where it is now. */
const sideOf = async (packs = true): Promise<Side> => {
  const fake = fakeWorld(FAKE_START);
  relayInProcess(fake.lines, RELAY, {
    clock: fake.clock,
    random: fake.world.random,
    crypto: fake.world.crypto,
  });
  const calls: string[] = [];
  const beat = pulse();
  const held = Promise.withResolvers<void>();
  let shown = EMPTY;
  let holding: Holding | null = null;
  const signs: Cryptography = {
    ...fake.world.crypto,
    sign: async (key, message) => {
      const held = holding;
      if (held !== null) {
        held.asked = fake.clock.now();
        await held.gate;
      }
      return fake.world.crypto.sign(key, message);
    },
  };
  const errands = errandsOn({
    root: () => HOME,
    clock: fake.clock,
    ids: seqIds(),
  });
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
      procedure("tendies.list", "app", async () => {
        calls.push("tendies.list");
        return [];
      }),
      reading("phone.errands", "app", async (input, _as, signal) => ({
        kind: "read",
        answer: await errands.next(input, signal),
      })),
      procedure("asks.list", "app", async () => {
        calls.push("asks.list");
        await held.promise;
        return [];
      }),
    ],
    mcp: {
      waiting: () => null,
      list: async () => [],
      call: async () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: "no tools" },
      }),
    },
    data: () => shown,
    startingBoards: () => [],
    live: () => ({
      kind: "follows",
      lines: (async function* () {
        yield STAND;
      })(),
    }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: beat,
    closing: new AbortController().signal,
  });
  const owner = phone({
    world: { ...fake.world, crypto: signs },
    folder: FOLDER,
    serve: async (asked) =>
      packs || asked.path !== PACKED_DATA_STREAM
        ? front(asked)
        : { kind: "whole", status: 404, headers: [], body: new Uint8Array() },
    app: APP,
    reach: NOTHING_REACHED,
    relayHere: relayHereIn(fake.world.processes),
    changed: () => {},
    report: () => {},
  });
  await owner.turn(phoneTurnOf("on", RELAY, "off"));
  await until(() => owner.state().kind === "up");
  return {
    fake,
    owner,
    calls,
    pulse: beat,
    errand: async () => {
      await heard();
      const stop = new AbortController();
      const asked = errands.ask(
        { kind: "tendy", tendy: HOME },
        { kind: "app", name: "Maps" },
        stop.signal,
      );
      stop.abort();
      const answer = await asked;
      return JSON.stringify(answer).includes(PHONE_AWAY) ? "away" : "asked";
    },
    show: (data) => {
      shown = data;
      beat.touch();
    },
    release: () => held.resolve(),
    link: async () => {
      const started = await owner.pair();
      if (started.kind !== "read") throw new Error("pairing did not start");
      return started.answer.link;
    },
    client: (pairing, ours = OURS) =>
      relayClient(
        pairing,
        {
          lines: fake.lines,
          crypto: fake.world.crypto,
          clock: fake.clock,
          unpack: realUnpack(),
        },
        ours,
        TOO_BIG,
        null,
      ),
    holdSigns: () => {
      const opened = Promise.withResolvers<void>();
      const held: Holding = { gate: opened.promise, asked: null };
      holding = held;
      return {
        asked: () => held.asked,
        release: () => {
          holding = null;
          opened.resolve();
        },
      };
    },
  };
};

const reach = (side: Side) => ({
  lines: side.fake.lines,
  crypto: side.fake.world.crypto,
  clock: side.fake.clock,
  unpack: realUnpack(),
});

const paired = async (side: Side): Promise<Pairing> => {
  const outcome = await pairFrom(
    await side.link(),
    "iPhone",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  if (outcome.kind !== "paired")
    throw new Error(`the phone did not pair: ${JSON.stringify(outcome)}`);
  outcome.line.close();
  return outcome.pairing;
};

const foundOf = async (side: Side) => {
  const keys = await phoneKeys(side.fake.world, FOLDER);
  return {
    relay: RELAY,
    route: await routeIdOf(side.fake.world.crypto, keys.signing.public),
    seal: await fingerprintOf(side.fake.world, keys),
    name: "Rowan's Mac",
  };
};

const shownAsk = async (owner: Phone): Promise<PhoneAsk> => {
  for (let at = 0; at < 4_000 && (await owner.shown()).ask === null; at += 1)
    await turn();
  const { ask } = await owner.shown();
  if (ask === null) throw new Error("no ask was shown");
  return ask;
};

test("a phone pairs from the link the daemon's settings show, keeps the pairing, and then calls, reads the data stream and follows a Tendy through the relay", async () => {
  const side = await sideOf();
  const keep = memoryKeep();
  const steps: string[] = [];
  const outcome = await pairFrom(
    await side.link(),
    "iPhone",
    reach(side),
    OURS,
    (step) => steps.push(step),
    STAYS,
  );
  if (outcome.kind !== "paired") throw new Error(JSON.stringify(outcome));
  keepPairing(keep, outcome.pairing);
  outcome.line.close();
  const client = side.client(outcome.pairing);
  const listed = await client.call("tendies.list", {});
  const seen: Data[] = [];
  const stop = new AbortController();
  const reading = client.data(stop.signal, (data) => seen.push(data));
  await until(() => seen.length === 1);
  const followed: LiveLine[] = [];
  await client.live(
    { tendy: TendyId.spelled("t-moss"), since: null },
    stop.signal,
    (line) => {
      followed.push(line);
      stop.abort();
    },
  );
  await reading;
  expect([
    steps,
    outcome.pairing.name,
    keep.text() === null,
    listed,
    side.calls,
    seen,
    followed,
  ]).toEqual([
    ["dialling", "sealing", "proving"],
    "iPhone",
    false,
    [],
    ["tendies.list"],
    [EMPTY],
    [STAND],
  ]);
  expect((await side.owner.devices()).map((one) => one.name)).toEqual([
    "iPhone",
  ]);
  forgetPairing(keep);
  expect(keep.text()).toBeNull();
  client.stop();
  side.owner.stop();
});

test("a phone on 0.1.76's wire, or on the wire from before calls said what they want, is told it is out of date, and never proves its key", async () => {
  const side = await sideOf();
  const outcomes: unknown[] = [];
  for (const wire of ["36q4hnmhriyto", "tdnup7yhc6tka"])
    outcomes.push(
      await pairFrom(
        await side.link(),
        "an older iPhone",
        reach(side),
        { wire, version: "0.1.0" },
        () => {},
        STAYS,
      ),
    );
  const outdated = {
    kind: "down",
    down: {
      kind: "outdated",
      met: {
        kind: "differs",
        behind: "phone",
        ours: "0.1.0",
        theirs: "0.1.1+client-test",
      },
    },
  };
  expect([outcomes, await side.owner.devices()]).toEqual([
    [outdated, outdated],
    [],
  ]);
  side.owner.stop();
});

test("a phone on a wire this daemon neither serves nor was proven against is told it is out of date, and never proves its key", async () => {
  const side = await sideOf();
  const outcome = await pairFrom(
    await side.link(),
    "a stranger's iPhone",
    reach(side),
    { wire: "aaaaaaaaaaaaa", version: "0.1.0" },
    () => {},
    STAYS,
  );
  expect([outcome, await side.owner.devices()]).toEqual([
    {
      kind: "down",
      down: {
        kind: "outdated",
        met: {
          kind: "differs",
          behind: "phone",
          ours: "0.1.0",
          theirs: "0.1.1+client-test",
        },
      },
    },
    [],
  ]);
  side.owner.stop();
});

test("a pairing code is refused in the daemon's words when it is spent, wrong or out of time", async () => {
  const side = await sideOf();
  const link = await side.link();
  const first = await pairFrom(
    link,
    "iPhone",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  const spent = await pairFrom(
    link,
    "iPad",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  const read = readPairingLink(await side.link())!;
  const wrong = await pairFrom(
    pairingLinkOf({
      ...read,
      code: read.code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA",
    }),
    "iPad",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  const late = await side.link();
  side.fake.clock.hold(PAIRING_MS);
  const timedOut = await pairFrom(
    late,
    "iPad",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  expect([first.kind, spent, wrong.kind, timedOut]).toEqual([
    "paired",
    { kind: "denied", why: "this pairing code no longer works" },
    "denied",
    { kind: "denied", why: "there is no pairing code now" },
  ]);
  expect(PAIRING_TRIES).toBeGreaterThan(1);
  side.owner.stop();
});

test("a line cut mid-stream is dialled again; the data stream read again starts whole with what changed meanwhile, and a line of changes asks from where it was", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  const seen: Data[] = [];
  const first = client.data(new AbortController().signal, (data) =>
    seen.push(data),
  );
  await until(() => seen.length === 1);
  side.fake.lines.drop();
  expect(
    await first.then(
      () => "ended",
      () => "failed",
    ),
  ).toBe("failed");
  side.show(fixture());
  await dialledBack(side, client);
  expect(client.state().kind).toBe("up");
  const after: Data[] = [];
  const stop = new AbortController();
  const second = client.data(stop.signal, (data) => after.push(data));
  await until(() => after.length === 1);
  stop.abort();
  await second;
  expect(after).toEqual([fixture()]);
  client.stop();
  side.owner.stop();
});

test("after a cut the ladder is not stepped while the daemon side is still signing the claim of its route, so the relay never times the claim out", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const claim = side.holdSigns();
  side.fake.lines.drop();
  const stepping = dialledBack(side, client);
  await until(
    () => claim.asked() !== null && !ON_ITS_WAY.has(client.state().kind),
  );
  for (let at = 0; at < 20; at += 1) await turn();
  const stood = side.fake.clock.now() - claim.asked()!;
  claim.release();
  await stepping;
  expect([stood, side.owner.state().kind, client.state().kind]).toEqual([
    0,
    "up",
    "up",
  ]);
  client.stop();
  side.owner.stop();
});

test("a call in flight when the line is cut answers unreachable, and the daemon ran it once", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const pending = client.call("asks.list", {});
  await until(() => side.calls.includes("asks.list"));
  side.fake.lines.drop();
  const answer = await pending;
  side.release();
  await dialledBack(side, client);
  expect([
    isRefused(answer) ? answer.kind : "answered",
    client.state().kind,
    side.calls.filter((name) => name === "asks.list"),
  ]).toEqual(["unreachable", "up", ["asks.list"]]);
  client.stop();
  side.owner.stop();
});

test("a revoked phone's line ends; the next line's proof is refused in the daemon's words, and the phone stops dialling", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const [device] = await side.owner.devices();
  await side.owner.revoke(device!.id);
  await until(() => client.state().kind === "waiting");
  side.fake.clock.advance(rungOf(1));
  await until(() => client.state().kind === "unpaired");
  expect(client.state()).toEqual({
    kind: "unpaired",
    why: "this pairing was revoked or never made",
  });
  const answer = await client.call("tendies.list", {});
  expect(isRefused(answer) ? answer.kind : "answered").toBe("unreachable");
  side.owner.stop();
});

test("a daemon on another wire is outdated before the phone proves anything, in which side is behind", async () => {
  const side = await sideOf();
  const pairing = await paired(side);
  const behind = side.client(pairing, {
    wire: "aaaaaaaaaaaaa",
    version: "0.1.0",
  });
  const ahead = side.client(pairing, {
    wire: "aaaaaaaaaaaaa",
    version: "0.2.0",
  });
  await until(
    () =>
      behind.state().kind === "outdated" && ahead.state().kind === "outdated",
  );
  expect([behind.state(), ahead.state()]).toEqual([
    {
      kind: "outdated",
      met: {
        kind: "differs",
        behind: "phone",
        ours: "0.1.0",
        theirs: "0.1.1+client-test",
      },
    },
    {
      kind: "outdated",
      met: {
        kind: "differs",
        behind: "daemon",
        ours: "0.2.0",
        theirs: "0.1.1+client-test",
      },
    },
  ]);
  side.owner.stop();
});

test("a relay that is not there is said as such, and the phone waits on the ladder", async () => {
  const side = await sideOf();
  const pairing = await paired(side);
  const client = side.client({ ...pairing, relay: "https://nowhere.test" });
  await until(() => client.state().kind === "waiting");
  expect(client.state()).toMatchObject({
    kind: "waiting",
    down: { kind: "no-relay" },
    attempt: 1,
  });
  client.stop();
  side.owner.stop();
});

test("the relay there and the daemon not is said as the daemon away", async () => {
  const side = await sideOf();
  const pairing = await paired(side);
  side.owner.stop();
  await until(() => side.fake.lines.open() === 0);
  const client = side.client(pairing);
  await until(() => client.state().kind === "waiting");
  expect(client.state()).toMatchObject({
    kind: "waiting",
    down: { kind: "away" },
  });
  client.stop();
});

test("with two streams open the phone asks more at once than the door takes, and every ask is answered in turn on the same line", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const stop = new AbortController();
  const streams = [
    client.data(stop.signal, () => {}),
    client.data(stop.signal, () => {}),
  ];
  const held = Array.from({ length: DOOR_REQUESTS - 1 }, () =>
    client.call("asks.list", {}),
  );
  const beyond = client.call("tendies.list", {});
  await until(
    () =>
      side.calls.filter((name) => name === "asks.list").length ===
      DOOR_REQUESTS - 2,
  );
  side.release();
  const answers = await Promise.all([...held, beyond]);
  stop.abort();
  await Promise.all(streams);
  expect([
    answers.filter((answer) => isRefused(answer)),
    client.state().kind,
    side.fake.lines.dialed().length,
  ]).toEqual([[], "up", 3]);
  client.stop();
  side.owner.stop();
});

test("an older computer refuses no call while the phone goes back to the plain stream with every place taken", async () => {
  const side = await sideOf(false);
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const stop = new AbortController();
  const seen: Data[] = [];
  const reading = client.data(stop.signal, (data) => seen.push(data));
  const calls = Array.from({ length: DOOR_REQUESTS + 4 }, () =>
    client.call("asks.list", {}),
  );
  await until(() => seen.length === 1);
  side.release();
  const answers = await Promise.all(calls);
  stop.abort();
  await reading;
  expect(answers.filter((answer) => isRefused(answer))).toEqual([]);
  client.stop();
  side.owner.stop();
});

test("a stream the phone stops gives its place at the door back at once, while nothing new is said on it", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const stop = new AbortController();
  const seen: Data[] = [];
  const streams = [
    client.data(stop.signal, (data) => seen.push(data)),
    client.data(stop.signal, (data) => seen.push(data)),
  ];
  await until(() => seen.length === 2);
  stop.abort();
  await Promise.all(streams);
  const held = Array.from({ length: DOOR_REQUESTS }, () =>
    client.call("asks.list", {}),
  );
  await until(
    () =>
      side.calls.filter((name) => name === "asks.list").length ===
      DOOR_REQUESTS,
  );
  side.release();
  const answers = await Promise.all(held);
  expect(answers.filter((answer) => isRefused(answer))).toEqual([]);
  client.stop();
  side.owner.stop();
});

test("an ask too big for the line is refused on the phone in words, and the line stays up for the next", async () => {
  const side = await sideOf();
  const client = side.client(await paired(side));
  await until(() => client.state().kind === "up");
  const big = await client.call("tendies.list", {
    words: "a".repeat(LINE_REQUEST_BYTES_BOUND),
  });
  const next = await client.call("tendies.list", {});
  expect([big, isRefused(next), client.state().kind]).toEqual([
    expect.objectContaining({ kind: "invalid", why: TOO_BIG }),
    false,
    "up",
  ]);
  client.stop();
  side.owner.stop();
});

test("the line a phone pairs on becomes its first live line: no second dial, it is handed over once, and when it drops the phone dials again", async () => {
  const side = await sideOf();
  const outcome = await pairFrom(
    await side.link(),
    "iPhone",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  if (outcome.kind !== "paired") throw new Error(JSON.stringify(outcome));
  const dialled = side.fake.lines.dialed().length;
  const client = relayClient(
    outcome.pairing,
    reach(side),
    OURS,
    TOO_BIG,
    outcome.line,
  );
  const first = client.state().kind;
  const listed = await client.call("tendies.list", {});
  const again = relayClient(
    outcome.pairing,
    reach(side),
    OURS,
    TOO_BIG,
    outcome.line,
  );
  await until(() => again.state().kind === "up");
  again.stop();
  const afterHandoff = side.fake.lines.dialed().length - dialled;
  side.fake.lines.drop();
  await dialledBack(side, client);
  expect([
    first,
    listed,
    afterHandoff,
    client.state().kind,
    side.fake.lines.dialed().length - dialled > afterHandoff,
  ]).toEqual(["up", [], 1, "up", true]);
  client.stop();
  side.owner.stop();
});

test("a phone pairs with a computer found on the Wi-Fi by the number both show: Pair on the computer lists it and its asking line stays its live line", async () => {
  const side = await sideOf();
  const steps: string[] = [];
  const numbers: string[] = [];
  const pairing = pairByNumber(
    await foundOf(side),
    " iPhone ",
    reach(side),
    OURS,
    (step) => steps.push(step),
    (number) => numbers.push(number),
    STAYS,
  );
  await until(() => numbers.length === 1);
  const shown = await shownAsk(side.owner);
  const approved = await side.owner.approve(shown.id);
  const outcome = await pairing;
  if (outcome.kind !== "paired") throw new Error(JSON.stringify(outcome));
  const dialled = side.fake.lines.dialed().length;
  const client = relayClient(
    outcome.pairing,
    reach(side),
    OURS,
    TOO_BIG,
    outcome.line,
  );
  const listed = await client.call("tendies.list", {});
  expect([
    steps,
    numbers,
    shown.name,
    approved.kind,
    outcome.pairing.name,
    client.state().kind,
    listed,
    side.fake.lines.dialed().length - dialled,
    (await side.owner.devices()).map((one) => one.name),
    Object.keys(outcome.pairing).sort(),
  ]).toEqual([
    ["dialling", "sealing", "proving"],
    [shown.number],
    "iPhone",
    "done",
    "iPhone",
    "up",
    [],
    0,
    ["iPhone"],
    ["device", "key", "name", "relay", "route", "seal"],
  ]);
  client.stop();
  side.owner.stop();
});

test("a phone turned away on the computer is told in the computer's words, and one nobody answers gives up after two minutes with its ask gone", async () => {
  const side = await sideOf();
  const turnedAway = pairByNumber(
    await foundOf(side),
    "iPhone",
    reach(side),
    OURS,
    () => {},
    () => {},
    STAYS,
  );
  await side.owner.decline((await shownAsk(side.owner)).id);
  const declined = await turnedAway;
  const numbers: string[] = [];
  const unanswered = pairByNumber(
    await foundOf(side),
    "iPad",
    reach(side),
    OURS,
    () => {},
    (number) => numbers.push(number),
    STAYS,
  );
  await shownAsk(side.owner);
  let outcome: unknown = null;
  void unanswered.then((one) => (outcome = one));
  for (let passed = 0; passed <= ASK_MS && outcome === null; passed += 20_000) {
    side.fake.clock.advance(20_000);
    for (let at = 0; at < 50; at += 1) await turn();
  }
  await until(() => outcome !== null);
  await until(() => side.fake.lines.open() === 1);
  expect([
    declined,
    numbers.length,
    outcome,
    (await side.owner.shown()).ask,
    await side.owner.devices(),
  ]).toEqual([
    { kind: "denied", why: TURNED_AWAY },
    1,
    { kind: "down", down: { kind: "refused", refusal: "unproved" } },
    null,
    [],
  ]);
  side.owner.stop();
});

test("a phone pairs by typing the computer's code, in any case and spacing; a wrong code is refused in words and spends one try, and with no live code nothing is spent", async () => {
  const side = await sideOf();
  const found = await foundOf(side);
  const noCode = await pairByCode(
    found,
    "ABCD2345",
    "iPhone",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  const { code } = readPairingLink(await side.link())!;
  const wrong = await pairByCode(
    found,
    code === "AAAAAAAA" ? "BBBBBBBB" : "AAAAAAAA",
    "iPhone",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  const outcome = await pairByCode(
    found,
    `${code.slice(0, 4).toLowerCase()} ${code.slice(4)}`,
    "iPad",
    reach(side),
    OURS,
    () => {},
    STAYS,
  );
  if (outcome.kind !== "paired") throw new Error(JSON.stringify(outcome));
  const client = relayClient(
    outcome.pairing,
    reach(side),
    OURS,
    TOO_BIG,
    outcome.line,
  );
  const listed = await client.call("tendies.list", {});
  expect([
    noCode,
    wrong,
    outcome.pairing.name,
    listed,
    (await side.owner.shown()).ended,
    (await side.owner.devices()).map((one) => one.name),
  ]).toEqual([
    { kind: "denied", why: "there is no pairing code now" },
    { kind: "denied", why: NOT_THE_CODE },
    "iPad",
    [],
    { kind: "used", device: "iPad" },
    ["iPad"],
  ]);
  client.stop();
  side.owner.stop();
});

const two = async () => {
  const side = await sideOf();
  const phones = [
    side.client(await paired(side)),
    side.client(await paired(side)),
  ] as const;
  await until(() => phones.every((one) => one.state().kind === "up"));
  const reads = (at: 0 | 1, shown: boolean): void =>
    void phones[at].call("phone.errands", { seen: [], shown });
  return {
    side,
    phones,
    reads,
    stop: () => {
      for (const one of phones) one.stop();
      side.owner.stop();
    },
  };
};

test.each([
  ["first", [true, false]],
  ["last", [false, true]],
] as const)(
  "Home may ask while Tend is in front on one phone and behind an app on another, the one in front read %s",
  async (_when, fronts) => {
    const { side, reads, stop } = await two();
    reads(0, fronts[0]);
    await side.errand();
    reads(1, fronts[1]);
    expect(await side.errand()).toBe("asked");
    stop();
  },
);

test("a phone that puts Tend behind an app is not open at once, though its read from before still waits, and neither is it for another phone's read", async () => {
  const { side, reads, stop } = await two();
  reads(0, true);
  await heard();
  reads(0, false);
  const behind = await side.errand();
  reads(1, false);
  expect([behind, await side.errand()]).toEqual(["away", "away"]);
  stop();
});

test("a phone whose line closed with Tend in front is not counted for another phone's next read", async () => {
  const { side, phones, reads, stop } = await two();
  reads(0, true);
  await side.errand();
  phones[0].stop();
  await side.errand();
  reads(1, false);
  expect(await side.errand()).toBe("away");
  stop();
});

test("a phone that came back on a new line is taken at its word there, while nobody closed its old line and once that closes late", async () => {
  const side = await sideOf();
  const pairing = await paired(side);
  const [old, back] = [side.client(pairing), side.client(pairing)];
  await until(() => [old, back].every((one) => one.state().kind === "up"));
  void old.call("phone.errands", { seen: [], shown: true });
  const before = await side.errand();
  void back.call("phone.errands", { seen: [], shown: false });
  const behind = await side.errand();
  const other = side.client(await paired(side));
  await until(() => other.state().kind === "up");
  void back.call("phone.errands", { seen: [], shown: true });
  await heard();
  old.stop();
  await heard();
  void other.call("phone.errands", { seen: [], shown: false });
  expect([before, behind, await side.errand()]).toEqual([
    "asked",
    "away",
    "asked",
  ]);
  other.stop();
  back.stop();
  side.owner.stop();
});

test("a phone that went silent with Tend in front stops counting for another phone's read once its own next read is overdue", async () => {
  const { side, reads, stop } = await two();
  reads(0, true);
  await side.errand();
  const overdue = HEARD_WAIT_MS + PHONE_GONE_MS;
  side.fake.clock.advance(overdue - 1);
  await side.errand();
  reads(1, false);
  const waits = await side.errand();
  side.fake.clock.advance(1);
  reads(1, false);
  expect([waits, await side.errand()]).toEqual(["asked", "away"]);
  stop();
});
