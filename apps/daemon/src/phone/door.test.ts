import { expect, test } from "bun:test";

import { base64UrlOf } from "../../../../packages/protocol/src/keys";
import { routeIdOf } from "../../../../packages/protocol/src/relay";
import { sealFingerprint } from "../../../../packages/protocol/src/seal";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Serve, Served } from "../../../../packages/world/src/index";
import type { Device } from "./devices";
import {
  DOOR_REQUESTS,
  mayNotCall,
  PHONE_CALLS,
} from "../../../../packages/protocol/src/phone";
import {
  PROCEDURES,
  type ProcedureName,
} from "../../../../packages/protocol/src/procedures";
import {
  BROKEN_CODE,
  DONE_CODE,
  NOT_REMOVED,
  NOT_HOME_FROM_A_PHONE,
  onTheComputer,
  REFUSED_CODE,
  phoneWay,
  sealedDoor,
  undeclaredFromAPhone,
  type DoorDevices,
  type PhoneReach,
} from "./door";
import {
  GATE_WORDS,
  HEALTH_PATH,
  TendyId,
  tendJobListed,
  tendJobOf,
} from "../../../../packages/protocol/src/index";
import { GATE_SAFETY_SETTING, MODELS_LADDERS_SETTING } from "../settings/tend";
import {
  DATA_STREAM,
  PACKED_DATA_STREAM,
  PHONE_REVOKED,
  type LineAsk,
} from "../../../../packages/protocol/src/phone";
import { TOLD } from "./told";
import { relayLink } from "./link";
import { relayInProcess } from "../../../relay/test-support/recording";
import { sealedClient, type SealedClient } from "./test-support/phone";
import { turn } from "./test-support/waits";
import { NOTHING_REACHED } from "./test-support/reach";
import { phonesInFront } from "./in-front";

const RELAY = "http://relay.test";

test("a paired phone can operate OpenUI cards and change a Tendy's program without access to machine settings", () => {
  const way = (name: string) => phoneWay("POST", `/v1/rpc/${name}`).kind;
  for (const name of [
    "gardens.press",
    "tendies.hosting",
    "tendy.options",
    "tendy.pick",
    "tendies.picks",
    "tendies.pin",
    "tendies.unpin",
    "models.recents",
    "models.recent",
    "models.askAgain",
  ]) {
    expect(way(name)).toBe("app");
  }
  for (const name of [
    "settings.write",
    "settings.secret",
    "accounts.list",
    "boards.press",
    "boards.lock",
    "terminals.open",
  ]) {
    expect(way(name)).toBe("refused");
  }
});

const BEFORE_HOME_SETTINGS = [
  "tendies.list",
  "tendies.state",
  "boards.phonePage",
  "boards.pageFile",
  "tendies.transcript",
  "tendies.above",
  "tendies.find",
  "tendies.whole",
  "tendies.draft",
  "tendies.heldDraft",
  "tendies.sent",
  "asks.list",
  "code.review",
  "code.decide",
  "tendies.say",
  "tendies.begin",
  "tendies.card",
  "tendies.steer",
  "tendies.keepDraft",
  "tendies.replaceDraft",
  "asks.answer",
  "asks.answeredFrom",
  "asks.dismiss",
  "comments.send",
  "comments.reply",
  "comments.resolve",
  "comments.delete",
  "comments.clear",
  "phone.push",
  "phone.say",
  "phone.errands",
  "phone.errandEnded",
  "person.activity",
  "shares.receive",
  "shares.begin",
  "shares.append",
  "shares.complete",
  "shares.stop",
  "shares.media",
  "phone.unpair",
  "stored.read",
  "stored.write",
  "stored.next",
  "tendies.hosting",
  "tendy.options",
  "tendy.pick",
  "tendies.picks",
  "tendies.pin",
  "tendies.unpin",
  "models.recents",
  "models.recent",
  "models.askAgain",
  "gardens.press",
];

const RESOURCES = ["resources.read"];

const HOME_SETTINGS = ["settings.list", "settings.change", "models.startsOn"];

const STOP_AND_ATTACH = [
  "tendies.stop",
  "files.begin",
  "files.append",
  "files.complete",
  "files.stop",
  "files.discard",
];

const START = ["tendies.start", "folders.list", "folders.look"];

test("a paired phone may read and change Home's settings, ask where its reviewer starts, read what is leased, read a page's file, write on a draft and begin it, stop a Tendy's turn, attach files, and start a Tendy in a folder it chooses, and nothing else is added: every other call stays refused at the door in words", () => {
  const passing = (Object.keys(PROCEDURES) as ProcedureName[]).filter(
    (name) => phoneWay("POST", `/v1/rpc/${name}`).kind === "app",
  );
  const refused = phoneWay("POST", "/v1/rpc/settings.write");
  const served =
    refused.kind === "refused" && refused.served.kind === "whole"
      ? [
          refused.served.status,
          JSON.parse(new TextDecoder().decode(refused.served.body)),
        ]
      : null;
  expect([[...passing].sort(), [...PHONE_CALLS].sort(), served]).toEqual([
    [
      ...BEFORE_HOME_SETTINGS,
      ...HOME_SETTINGS,
      ...RESOURCES,
      ...STOP_AND_ATTACH,
      ...START,
    ].sort(),
    [
      ...BEFORE_HOME_SETTINGS,
      ...HOME_SETTINGS,
      ...RESOURCES,
      ...STOP_AND_ATTACH,
      ...START,
    ].sort(),
    [
      403,
      {
        error: { kind: "unauthorized", why: mayNotCall("settings.write") },
      },
    ],
  ]);
});

test("a phone may read the gardens packed, and an older phone reads them plain as it always has", () => {
  expect(
    [PACKED_DATA_STREAM, DATA_STREAM, "/v1/data/stream/other"].map(
      (path) => phoneWay("GET", path).kind,
    ),
  ).toEqual(["app", "app", "refused"]);
});

type Door = {
  readonly serve: Serve;
  readonly devices: Partial<DoorDevices>;
  readonly reach: PhoneReach;
};

const paired = async ({ serve, devices, reach }: Door) => {
  const fake = fakeWorld(FAKE_START);
  const { crypto, random } = fake.world;
  relayInProcess(fake.lines, RELAY, { clock: fake.clock, random, crypto });
  const signing = await crypto.mint("sign");
  const agreement = await crypto.mint("agree");
  const fingerprint = await sealFingerprint(crypto, agreement.public);
  const phoneKey = await crypto.mint("sign");
  const device: Device = {
    id: "the-phone",
    push: { kind: "off" },
    name: "the phone",
    paired: "2026-11-23T09:00:00.000Z",
    seen: "2026-11-23T09:00:00.000Z",
    key: base64UrlOf(phoneKey.public),
  };
  const kept: DoorDevices = {
    pair: async () => ({ kind: "paired", device }),
    draw: () => ({ kind: "refused", why: "no code" }),
    ask: async () => ({ kind: "refused", why: "no asks" }),
    known: async () => device,
    holds: () => true,
    seen: async () => {},
    subscribe: async () => true,
    opened: () => () => {},
    unpair: async () => false,
    ...devices,
  };
  const link = relayLink({
    relay: RELAY,
    key: signing,
    route: await routeIdOf(crypto, signing.public),
    lines: fake.lines,
    clock: fake.clock,
    crypto,
    door: (carrier) =>
      sealedDoor({
        crypto,
        random,
        key: agreement,
        fingerprint,
        clock: fake.clock,
        serve,
        app: "the-app-credential",
        devices: kept,
        reach,
        inFront: phonesInFront(fake.clock),
        carrier,
        report: () => {},
      }),
    changed: () => {},
    report: () => {},
  });
  for (let at = 0; at < 2_000 && link.state().kind !== "up"; at += 1)
    await turn();
  const state = link.state();
  if (state.kind !== "up") throw new Error("the link is not up");
  const client = await sealedClient(
    fake.lines,
    crypto,
    state.pipes,
    fingerprint,
  );
  const verdict = await client.pair(
    "ABCD2345",
    phoneKey,
    "the phone",
    fingerprint,
  );
  if (verdict.kind !== "admitted") throw new Error("the phone did not pair");
  return { client, stop: () => link.stop() };
};

const wholeOf = (body: Uint8Array): Served => ({
  kind: "whole",
  status: 200,
  headers: [],
  body,
});

const EMPTY_LIST = wholeOf(new TextEncoder().encode("[]"));

test("a device that stops being held is refused its next call in words, even while its line stays open", async () => {
  let holding = true;
  const served: string[] = [];
  const { client, stop } = await paired({
    serve: async (asked) => {
      served.push(asked.path);
      return EMPTY_LIST;
    },
    devices: { holds: () => holding },
    reach: NOTHING_REACHED,
  });
  const held = await client.request("POST", "/v1/rpc/tendies.list", {});
  holding = false;
  const dropped = await client.request("POST", "/v1/rpc/tendies.list", {});
  stop();
  expect([
    held.status,
    dropped.status,
    JSON.parse(new TextDecoder().decode(dropped.body)),
    served,
  ]).toEqual([
    200,
    401,
    { error: { kind: "unauthorized", why: PHONE_REVOKED } },
    ["/v1/rpc/tendies.list"],
  ]);
});

test("an ask refused because the door is busy has its body dropped, and the line stays up for the next ask", async () => {
  const held = Promise.withResolvers<void>();
  const { client, stop } = await paired({
    serve: async (asked) => {
      if (asked.path === "/v1/rpc/asks.list") await held.promise;
      return EMPTY_LIST;
    },
    devices: {},
    reach: NOTHING_REACHED,
  });
  const waiting = Array.from({ length: DOOR_REQUESTS }, () =>
    client.request("POST", "/v1/rpc/asks.list", {}),
  );
  const busy = await client.request("POST", "/v1/rpc/tendies.list", {
    ask: "one too many",
  });
  held.resolve();
  const answered = await Promise.all(waiting);
  const after = await client.request("POST", "/v1/rpc/tendies.list", {});
  stop();
  expect([
    busy.status,
    answered.every((one) => one.status === 200),
    after.status,
  ]).toEqual([503, true, 200]);
});

const readsWith = (id: number, bytes: number): LineAsk => ({
  kind: "request",
  id,
  method: "GET",
  path: DATA_STREAM,
  bytes,
});

const reads = (id: number): LineAsk => readsWith(id, 0);

test("a phone that stopped everything it asked has a place for its next ask at once, though the computer is still winding the rest down", async () => {
  const held = Promise.withResolvers<void>();
  const { client, stop } = await paired({
    serve: async (asked) => {
      if (asked.path === DATA_STREAM) await held.promise;
      return EMPTY_LIST;
    },
    devices: {},
    reach: NOTHING_REACHED,
  });
  const ids = Array.from({ length: DOOR_REQUESTS }, (_, at) => 100 + at);
  for (const id of ids) client.sendAsk(reads(id));
  for (const id of ids) client.sendAsk({ kind: "abort", id });
  const next = await client.request("POST", "/v1/rpc/tendies.list", {});
  held.resolve();
  stop();
  expect(next.status).toBe(200);
});

test.each(["whole", "lines"] as const)(
  "a phone that stops reading %s answers in the middle is sent no more of them",
  async (kind) => {
    const long = new Uint8Array(32 * 1024 * 1024);
    const { client, stop } = await paired({
      serve: async (asked) => {
        if (asked.path !== DATA_STREAM) return EMPTY_LIST;
        if (kind === "whole") return wholeOf(long);
        return {
          kind: "lines",
          status: 200,
          headers: [],
          lines: (async function* () {
            yield long;
          })(),
        };
      },
      devices: {},
      reach: NOTHING_REACHED,
    });
    const pieces = (): number =>
      client.plainHeard().filter((length) => length > 1_000).length;
    client.sendAsk(reads(100));
    for (let at = 0; at < 2_000 && pieces() === 0; at += 1) await turn();
    client.sendAsk({ kind: "abort", id: 100 });
    // The door sends in turn, so each of these asks lets a piece that is still to come go first.
    await client.request("GET", HEALTH_PATH, null);
    const stopped = pieces();
    for (let at = 0; at < 4; at += 1)
      await client.request("GET", HEALTH_PATH, null);
    stop();
    expect(pieces() - stopped).toBeLessThanOrEqual(1);
  },
);

test("a phone that keeps asking and stopping has at most twice its places at work, asks whose bodies still come among them, and is refused the rest until some of it ends", async () => {
  const held = Promise.withResolvers<void>();
  let working = 0;
  const { client, stop } = await paired({
    serve: async (asked) => {
      if (asked.path !== DATA_STREAM) return EMPTY_LIST;
      working += 1;
      await held.promise;
      return EMPTY_LIST;
    },
    devices: {},
    reach: NOTHING_REACHED,
  });
  const still = DOOR_REQUESTS - 1;
  for (let id = 100; id < 100 + 2 * DOOR_REQUESTS - still; id += 1) {
    client.sendAsk(reads(id));
    client.sendAsk({ kind: "abort", id });
  }
  for (let id = 200; id < 200 + still; id += 1)
    client.sendAsk(readsWith(id, 1));
  const busy = await client.request("GET", HEALTH_PATH, null);
  for (let id = 200; id < 200 + still; id += 1)
    client.sendPieces(id, new Uint8Array(1));
  const stillBusy = await client.request("GET", HEALTH_PATH, null);
  const most = working;
  held.resolve();
  await client.request("GET", HEALTH_PATH, null);
  const after = await client.request("GET", HEALTH_PATH, null);
  stop();
  expect([busy.status, stillBusy.status, most, after.status]).toEqual([
    503,
    503,
    2 * DOOR_REQUESTS,
    200,
  ]);
});

test.each(["before its status", "between its lines"])(
  "an answer stopped %s says nothing more, and an ask that takes its id is its own",
  async (when) => {
    const old = Promise.withResolvers<void>();
    const signals: AbortSignal[] = [];
    const { client, stop } = await paired({
      serve: async (asked) => {
        if (asked.path !== DATA_STREAM) return EMPTY_LIST;
        signals.push(asked.signal);
        const isOld = signals.length === 1;
        if (isOld && when === "before its status") await old.promise;
        return {
          kind: "lines",
          status: 200,
          headers: [],
          lines: (async function* () {
            yield new TextEncoder().encode("1\n");
            await (isOld ? old.promise : new Promise(() => {}));
          })(),
        };
      },
      devices: {},
      reach: NOTHING_REACHED,
    });
    // The door sends in turn, so two of these let through whatever else it had to send.
    const heardMeanwhile = async (): Promise<number> => {
      const before = client.plainHeard().length;
      if (signals.length === 2) old.resolve();
      await client.request("GET", HEALTH_PATH, null);
      await client.request("GET", HEALTH_PATH, null);
      return client.plainHeard().length - before;
    };
    client.sendAsk(reads(100));
    await heardMeanwhile();
    client.sendAsk({ kind: "abort", id: 100 });
    const quiet = await heardMeanwhile();
    client.sendAsk(reads(100));
    await client.request("GET", HEALTH_PATH, null);
    const oldEnding = await heardMeanwhile();
    client.sendAsk({ kind: "abort", id: 100 });
    await heardMeanwhile();
    stop();
    expect([oldEnding, signals.map((one) => one.aborted)]).toEqual([
      quiet,
      [true, true],
    ]);
  },
);

test("an answer the machine cannot make is cut in words that name no daemon", async () => {
  const { client, stop } = await paired({
    serve: async () => {
      throw new Error("the disk is full");
    },
    devices: {},
    reach: NOTHING_REACHED,
  });
  const answered = await client.request("POST", "/v1/rpc/tendies.list", {});
  stop();
  expect([answered.ended, answered.why]).toEqual([
    "cut",
    "Tend could not answer that",
  ]);
});

type Unpairing = {
  readonly client: SealedClient;
  readonly calls: () => number;
  readonly asked: () => boolean;
  readonly settle: (removed: boolean) => void;
  readonly fail: (why: string) => void;
  readonly revoke: () => void;
  readonly stream: () => AbortSignal | null;
  readonly stop: () => void;
};

const unpairing = async (): Promise<Unpairing> => {
  const ends = new Set<() => void>();
  const removal = Promise.withResolvers<boolean>();
  let holding = true;
  let calls = 0;
  let streaming: AbortSignal | null = null;
  const devices: Partial<DoorDevices> = {
    holds: () => holding,
    opened: (_id, end) => {
      ends.add(end);
      return () => ends.delete(end);
    },
    unpair: () => {
      calls += 1;
      return removal.promise;
    },
  };
  const serve: Serve = async (asked) => {
    if (asked.path !== DATA_STREAM) return EMPTY_LIST;
    streaming = asked.signal;
    return {
      kind: "lines",
      status: 200,
      headers: [],
      lines: (async function* () {
        for (let at = 0; !asked.signal.aborted; at += 1) {
          yield new TextEncoder().encode(`{"n":${at}}\n`);
          await turn();
        }
      })(),
    };
  };
  const { client, stop } = await paired({
    serve,
    devices,
    reach: NOTHING_REACHED,
  });
  return {
    client,
    calls: () => calls,
    asked: () => calls > 0,
    settle: (removed) => removal.resolve(removed),
    fail: (why) => removal.reject(new Error(why)),
    revoke: () => {
      holding = false;
      for (const end of [...ends]) end();
    },
    stream: () => streaming,
    stop,
  };
};

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 2_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

test("a revoke that lands while a phone's own unpairing waits ends that line too, with the revoked words, and an open stream on it stops", async () => {
  const side = await unpairing();
  await side.client.firstLines("GET", "/v1/data/stream", null, 1);
  const unpaired = side.client.request("POST", "/v1/rpc/phone.unpair", {});
  await until(side.asked);
  side.revoke();
  side.settle(false);
  const answered = await unpaired;
  const ended = await side.client.closed;
  side.stop();
  expect([
    answered.status,
    JSON.parse(new TextDecoder().decode(answered.body)),
    ended,
    side.stream()?.aborted,
  ]).toEqual([
    401,
    { error: { kind: "unauthorized", why: PHONE_REVOKED } },
    { code: REFUSED_CODE, reason: TOLD.revoked },
    true,
  ]);
});

test("two unpairings on one line remove the phone once, and the line ends as done", async () => {
  const side = await unpairing();
  const first = side.client.request("POST", "/v1/rpc/phone.unpair", {});
  const second = side.client.request("POST", "/v1/rpc/phone.unpair", {});
  await until(side.asked);
  side.settle(true);
  const answered = await first;
  await second;
  const ended = await side.client.closed;
  side.stop();
  expect([answered.status, side.calls(), ended]).toEqual([
    200,
    1,
    { code: DONE_CODE, reason: TOLD.lineDone },
  ]);
});

test("an unpairing the Mac could not carry out says so to the phone and ends that line, so no line is left open that a later revoke would miss, and an open stream on it stops", async () => {
  const side = await unpairing();
  await side.client.firstLines("GET", "/v1/data/stream", null, 1);
  const unpaired = side.client.request("POST", "/v1/rpc/phone.unpair", {});
  await until(side.asked);
  side.fail("the disk is full");
  const answered = await unpaired;
  const ended = await side.client.closed;
  side.stop();
  expect([
    answered.status,
    JSON.parse(new TextDecoder().decode(answered.body)),
    ended,
    side.stream()?.aborted,
  ]).toEqual([
    500,
    { error: { kind: "machine", why: NOT_REMOVED } },
    { code: BROKEN_CODE, reason: TOLD.lineDone },
    true,
  ]);
});

const HOME = "t-home-Kq4Wd8Ns2Lx";
const GARDEN = "t-plot-Bv7Mc3Hr9Tz";

const DECLARED = [GATE_SAFETY_SETTING, MODELS_LADDERS_SETTING];

const HOME_REACHED: PhoneReach = {
  home: () => TendyId.spelled(HOME),
  declared: (id) => {
    const one = DECLARED.find((declared) => declared.id === id);
    return one === undefined
      ? null
      : { label: one.label, job: tendJobListed(tendJobOf(one.job)!) };
  },
};

const pairedAtTheDoor = async (reach: PhoneReach) => {
  const served: unknown[] = [];
  const { client, stop } = await paired({
    serve: async (asked) => {
      served.push(JSON.parse(new TextDecoder().decode(asked.body)));
      return wholeOf(new TextEncoder().encode('{"kind":"done"}'));
    },
    devices: {},
    reach,
  });
  const change = async (garden: string, ids: readonly string[]) => {
    const asked = await client.request("POST", "/v1/rpc/settings.change", {
      garden,
      changes: ids.map((id) => ({
        id,
        value: "yolo",
        was: null,
        typed: GATE_WORDS,
      })),
    });
    return [asked.status, JSON.parse(new TextDecoder().decode(asked.body))];
  };
  return { change, served, client, stop };
};

test("a phone's change of Home's Safety passes the door with the words typed for it and reaches the daemon; a setting of a job the phone does not reach, another garden, or a set mixing both is refused whole in words and reaches nothing", async () => {
  const door = await pairedAtTheDoor(HOME_REACHED);
  const answers = [
    await door.change(HOME, ["gate.safety"]),
    await door.change(HOME, ["models.ladders"]),
    await door.change(GARDEN, ["gate.safety"]),
    await door.change(HOME, ["gate.safety", "models.ladders"]),
    await door.change(HOME, ["made.up"]),
  ];
  door.stop();
  const refused = (why: string) => [403, { error: { kind: "denied", why } }];
  expect([answers, door.served]).toEqual([
    [
      [200, { kind: "done" }],
      refused(onTheComputer("Model defaults")),
      refused(NOT_HOME_FROM_A_PHONE),
      refused(onTheComputer("Model defaults")),
      refused(undeclaredFromAPhone("made.up")),
    ],
    [
      {
        garden: HOME,
        changes: [
          {
            id: "gate.safety",
            value: "yolo",
            was: null,
            typed: GATE_WORDS,
          },
        ],
      },
    ],
  ]);
  expect(onTheComputer("Fallbacks")).toBe(
    "Fallbacks is changed on the computer: a phone changes only Home's Safety and permissions settings, so nothing was changed.",
  );
});
