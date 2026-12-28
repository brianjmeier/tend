import { expect, test } from "bun:test";

import { base64UrlOf } from "../../../../packages/protocol/src/keys";
import { routeIdOf } from "../../../../packages/protocol/src/relay";
import { sealFingerprint } from "../../../../packages/protocol/src/seal";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Serve } from "../../../../packages/world/src/index";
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
  TendyId,
  tendJobListed,
  tendJobOf,
} from "../../../../packages/protocol/src/index";
import { GATE_SAFETY_SETTING, MODELS_LADDERS_SETTING } from "../settings/tend";
import {
  DATA_STREAM,
  PACKED_DATA_STREAM,
  PHONE_REVOKED,
} from "../../../../packages/protocol/src/phone";
import { TOLD } from "./told";
import { relayLink } from "./link";
import { relayInProcess } from "../../../relay/test-support/recording";
import { sealedClient, type SealedClient } from "./test-support/phone";
import { turn } from "./test-support/waits";
import { NOTHING_REACHED } from "./test-support/reach";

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
    "tendies.start",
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
  "tendies.sent",
  "asks.list",
  "code.review",
  "code.decide",
  "tendies.say",
  "tendies.steer",
  "tendies.keepDraft",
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

test("a paired phone may read and change Home's settings, ask where its reviewer starts, read what is leased and read a page's file, and nothing else is added: every other call stays refused at the door in words", () => {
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
    [...BEFORE_HOME_SETTINGS, ...HOME_SETTINGS, ...RESOURCES].sort(),
    [...BEFORE_HOME_SETTINGS, ...HOME_SETTINGS, ...RESOURCES].sort(),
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

test("a device that stops being held is refused its next call in words, even while its line stays open", async () => {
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
  let holding = true;
  const kept: DoorDevices = {
    pair: async () => ({ kind: "paired", device }),
    draw: () => ({ kind: "refused", why: "no code" }),
    ask: async () => ({ kind: "refused", why: "no asks" }),
    known: async () => device,
    holds: () => holding,
    seen: async () => {},
    subscribe: async () => true,
    opened: () => () => {},
    unpair: async () => false,
  };
  const served: string[] = [];
  const serve: Serve = async (asked) => {
    served.push(asked.path);
    return {
      kind: "whole",
      status: 200,
      headers: [],
      body: new TextEncoder().encode("[]"),
    };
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
        reach: NOTHING_REACHED,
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
  const held = await client.request("POST", "/v1/rpc/tendies.list", {});
  holding = false;
  const dropped = await client.request("POST", "/v1/rpc/tendies.list", {});
  link.stop();
  expect([
    verdict.kind,
    held.status,
    dropped.status,
    JSON.parse(new TextDecoder().decode(dropped.body)),
    served,
  ]).toEqual([
    "admitted",
    200,
    401,
    { error: { kind: "unauthorized", why: PHONE_REVOKED } },
    ["/v1/rpc/tendies.list"],
  ]);
});

test("an ask refused because the door is busy has its body dropped, and the line stays up for the next ask", async () => {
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
  };
  const held = Promise.withResolvers<void>();
  const serve: Serve = async (asked) => {
    if (asked.path === "/v1/rpc/asks.list") await held.promise;
    return {
      kind: "whole",
      status: 200,
      headers: [],
      body: new TextEncoder().encode("[]"),
    };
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
        reach: NOTHING_REACHED,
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
  await client.pair("ABCD2345", phoneKey, "the phone", fingerprint);
  const waiting = Array.from({ length: DOOR_REQUESTS }, () =>
    client.request("POST", "/v1/rpc/asks.list", {}),
  );
  const busy = await client.request("POST", "/v1/rpc/tendies.list", {
    ask: "one too many",
  });
  held.resolve();
  const answered = await Promise.all(waiting);
  const after = await client.request("POST", "/v1/rpc/tendies.list", {});
  link.stop();
  expect([
    busy.status,
    answered.every((one) => one.status === 200),
    after.status,
  ]).toEqual([503, true, 200]);
});

test("an answer the machine cannot make is cut in words that name no daemon", async () => {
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
  };
  const serve: Serve = async () => {
    throw new Error("the disk is full");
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
        reach: NOTHING_REACHED,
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
  await client.pair("ABCD2345", phoneKey, "the phone", fingerprint);
  const answered = await client.request("POST", "/v1/rpc/tendies.list", {});
  link.stop();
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
  const ends = new Set<() => void>();
  const removal = Promise.withResolvers<boolean>();
  let holding = true;
  let calls = 0;
  let streaming: AbortSignal | null = null;
  const kept: DoorDevices = {
    pair: async () => ({ kind: "paired", device }),
    draw: () => ({ kind: "refused", why: "no code" }),
    ask: async () => ({ kind: "refused", why: "no asks" }),
    known: async () => device,
    holds: () => holding,
    seen: async () => {},
    subscribe: async () => true,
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
    if (asked.path !== "/v1/data/stream")
      return {
        kind: "whole",
        status: 200,
        headers: [],
        body: new TextEncoder().encode("[]"),
      };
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
        reach: NOTHING_REACHED,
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
  await client.pair("ABCD2345", phoneKey, "the phone", fingerprint);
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
    stop: () => link.stop(),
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
  };
  const served: unknown[] = [];
  const serve: Serve = async (asked) => {
    served.push(JSON.parse(new TextDecoder().decode(asked.body)));
    return {
      kind: "whole",
      status: 200,
      headers: [],
      body: new TextEncoder().encode('{"kind":"done"}'),
    };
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
  await client.pair("ABCD2345", phoneKey, "the phone", fingerprint);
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
  return { change, served, client, stop: () => link.stop() };
};

test("a Tendy pick cannot change shared defaults from the phone", async () => {
  const door = await pairedAtTheDoor(HOME_REACHED);
  try {
    const asked = await door.client.request("POST", "/v1/rpc/tendy.pick", {
      tendy: HOME,
      change: { kind: "defaults", was: null, value: [] },
    });
    expect(asked.status).toBe(403);
    expect(door.served).toHaveLength(0);
  } finally {
    door.stop();
  }
});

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
    "Fallbacks is changed on the computer: a phone changes only Home's Safety settings, so nothing was changed.",
  );
});
