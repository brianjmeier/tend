import { expect, test } from "bun:test";

import { generateKeyPairSync } from "node:crypto";
import {
  openTicket,
  pushKey,
} from "../../../../packages/protocol/src/notifications";
import {
  CallId,
  BuildId,
  TendyId,
  type DaemonHealth,
  type Row,
} from "../../../../packages/protocol/src/index";
import {
  base64UrlOf,
  fromBase64Url,
} from "../../../../packages/protocol/src/keys";
import {
  ASK_MS,
  ASK_NONCE_BYTES,
  askMessage,
  askNumberOf,
  commitmentOf,
  cpaceGenerator,
  PROVE_MS,
  proveMessage,
  type PhoneAsk,
} from "../../../../packages/protocol/src/phone";
import {
  phoneHello,
  sealFingerprint,
} from "../../../../packages/protocol/src/seal";
import { welcomed } from "../../../../packages/protocol/test-support/handshake";
import {
  wireHealthPath,
  WIRE_MARK,
} from "../../../../packages/protocol/src/wire";
import { done } from "../../../../packages/tend/src/answers";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { KeyPair, Serve } from "../../../../packages/world/src/index";
import { procedure, serve } from "../serve/index";
import { pulse } from "../serve/pulse";
import {
  ANSWERING_ANOTHER,
  PAIRING_MS,
  PAIRING_TRIES,
  QUIETED,
  SEEN_EVERY_MS,
  TURNED_AWAY,
} from "./devices";
import {
  BROKEN_CODE,
  DONE_CODE,
  NOT_A_SHARE,
  NOT_PROMISED,
  NOTHING_ASKED,
  REFUSED_CODE,
  SILENT_CODE,
  UNANSWERED,
} from "./door";
import {
  PHONE_REVOKED,
  PHONE_UNPAIRED,
} from "../../../../packages/protocol/src/phone";
import {
  fingerprintOf,
  phone,
  phoneKeys,
  phoneTurnOf,
  type Phone,
} from "./index";
import { relayInProcess } from "../../../relay/test-support/recording";
import { sealedClient, type SealedClient } from "./test-support/phone";
import { eventually, settle, turn } from "./test-support/waits";
import { TOLD } from "./told";
import { relayHereIn } from "./test-support/relay-here";
import { NOTHING_REACHED } from "./test-support/reach";

const RELAY = "https://relay.test";
const APP = "the-app-credential";
const FOLDER = "/daemon/phone";
const DATA: Data = {
  roles: [],
  tendies: [],
  asks: [],
  answered: [],
  drawn: [],
  pages: [],
  threads: [],
  waiting: [],
  machines: [],
  listenerSwitches: [],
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
  build: BuildId.spelled("phone-test.1"),
  startedAt: "2026-11-23T09:00:00.000Z",
};
const TOOL_ROW: Row = {
  n: 1,
  at: "2026-11-23T09:00:00.000Z",
  row: {
    kind: "tool",
    tool: "Bash",
    called: {
      kind: "program",
      does: "shell",
      title: "Bash",
      gist: "ls",
      served: null,
    },
    input: { kind: "said", input: { command: "ls" } },
    output: "",
    outcome: { kind: "done" },
    cut: { kind: "whole" },
    edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
  },
};

const frontDoor = (health: DaemonHealth, calls: string[]): Serve =>
  serve({
    clock: { monotonic: () => 0 },
    drew: () => {},
    held: (_name, work) => work(),
    holds: async () => ({
      kind: "whole",
      status: 403,
      headers: [],
      body: new Uint8Array(),
    }),
    health,
    app: APP,
    holder: () => null,
    procedures: [
      procedure("roles.list", "app", async () => {
        calls.push("roles.list");
        return [];
      }),
      procedure("tendies.list", "app", async (_input, as) => {
        calls.push(`tendies.list as ${as.kind}`);
        return [];
      }),
      procedure("tendies.unpin", "app", async ({ tendy }, as) => {
        calls.push(`unpin ${tendy} as ${as.kind}`);
        return done("unpinned", tendy);
      }),
      procedure("gardens.press", "app", async ({ tendy }, as) => {
        calls.push(`press ${tendy} as ${as.kind}`);
        return done("pressed", tendy);
      }),
      procedure("models.recents", "app", async (_input, as) => {
        calls.push(`recents as ${as.kind}`);
        return [];
      }),
      procedure("tendies.transcript", "app", async () => ({
        rows: [TOOL_ROW],
        older: null,
        newer: null,
      })),
    ],
    mcp: {
      coming: () => null,
      list: async () => [],
      call: async () => ({
        kind: "refused",
        refusal: { kind: { kind: "invalid" }, why: "no tools" },
      }),
    },
    data: () => DATA,
    startingBoards: () => [],
    live: () => ({
      kind: "refused",
      error: "unknown",
      why: "nothing to follow",
    }),
    terminal: () => ({ kind: "refused", error: "invalid", why: "no terminal" }),
    pulse: pulse(),
    closing: new AbortController().signal,
  });

type Answering = {
  readonly fake: FakeWorld;
  readonly owner: Phone;
  readonly calls: string[];
  fingerprint(): Promise<string>;
  phone(expects: string): Promise<SealedClient>;
  code(): Promise<string>;
  device(): Promise<KeyPair>;
};

const answering = async (health: DaemonHealth): Promise<Answering> => {
  const fake = fakeWorld(FAKE_START);
  const { crypto } = fake.world;
  relayInProcess(fake.lines, RELAY, {
    clock: fake.clock,
    random: fake.world.random,
    crypto,
  });
  const calls: string[] = [];
  const owner = phone({
    world: fake.world,
    folder: FOLDER,
    serve: frontDoor(health, calls),
    app: APP,
    reach: NOTHING_REACHED,
    relayHere: relayHereIn(fake.world.processes),
    changed: () => {},
    report: () => {},
  });
  await owner.turn(phoneTurnOf("on", RELAY, "off"));
  await eventually(() => owner.state().kind, "up");
  const pipes = (): string => {
    const state = owner.state();
    if (state.kind !== "up") throw new Error("the phone is not up");
    return state.pipes;
  };
  return {
    fake,
    owner,
    calls,
    fingerprint: async () =>
      fingerprintOf(fake.world, await phoneKeys(fake.world, FOLDER)),
    phone: (expects) => sealedClient(fake.lines, crypto, pipes(), expects),
    code: async () => {
      const started = await owner.pair();
      if (started.kind !== "read") throw new Error("pairing did not start");
      return started.answer.code;
    },
    device: () => crypto.mint("sign"),
  };
};

const jsonOf = (body: Uint8Array): unknown =>
  JSON.parse(new TextDecoder().decode(body));

const paired = async (
  side: Answering,
): Promise<{ readonly client: SealedClient; readonly device: KeyPair }> => {
  const fingerprint = await side.fingerprint();
  const client = await side.phone(fingerprint);
  const device = await side.device();
  const verdict = await client.pair(
    await side.code(),
    device,
    "Rowan's iPad",
    fingerprint,
  );
  if (verdict.kind !== "admitted")
    throw new Error(`the phone did not pair: ${verdict.why}`);
  return { client, device };
};

const healthOf = async (
  client: SealedClient,
  path: string,
): Promise<readonly [number, unknown]> => {
  const answered = await client.request("GET", path, null);
  return [
    answered.status,
    answered.status === 200
      ? (jsonOf(answered.body) as { readonly wire: unknown }).wire
      : jsonOf(answered.body),
  ];
};

const toolRowOf = async (client: SealedClient): Promise<readonly string[]> => {
  const answered = await client.request("POST", "/v1/rpc/tendies.transcript", {
    tendy: "t-1",
    at: null,
  });
  return Object.keys(
    (
      jsonOf(answered.body) as {
        readonly rows: readonly { readonly row: object }[];
      }
    ).rows[0]!.row,
  ).sort();
};

const NOW_ROW = [
  "called",
  "cut",
  "edits",
  "input",
  "kind",
  "outcome",
  "output",
  "tool",
];

const OLDER_MARKS = ["36q4hnmhriyto", "tdnup7yhc6tka", "aaaaaaaaaaaaa"];

test("a daemon answers its health to a phone on a sealed line through the relay in the one wire it serves, asked plainly, for this wire or for any other", async () => {
  const side = await answering(HEALTH);
  const client = await side.phone(await side.fingerprint());
  const plain = await client.request("GET", "/v1/health", null);
  const asked = await Promise.all(
    [WIRE_MARK, ...OLDER_MARKS].map((mark) =>
      healthOf(client, wireHealthPath(mark)),
    ),
  );
  expect([plain.status, plain.ended, jsonOf(plain.body), asked]).toEqual([
    200,
    "end",
    { ...HEALTH, wire: WIRE_MARK },
    [WIRE_MARK, ...OLDER_MARKS].map(() => [200, WIRE_MARK]),
  ]);
  side.owner.stop();
});

test("a path near the asked health is refused at the door as before: unpaired to a stranger, served nowhere to a paired phone", async () => {
  const side = await answering(HEALTH);
  const near = [
    `/v1/health?wire=${WIRE_MARK.toUpperCase()}`,
    `/v1/health?wire=${WIRE_MARK}&x=1`,
    "/v1/health?",
    `/v1/rpc/tendies.list?wire=${WIRE_MARK}`,
  ];
  const statuses = (client: SealedClient): Promise<number[]> =>
    Promise.all(
      near.map(
        async (path) => (await client.request("GET", path, null)).status,
      ),
    );
  const stranger = await statuses(await side.phone(await side.fingerprint()));
  const { client } = await paired(side);
  expect([stranger, await statuses(client), side.calls]).toEqual([
    [401, 401, 401, 401],
    [404, 404, 404, 404],
    [],
  ]);
  side.owner.stop();
});

test("a phone is answered in this wire's shapes whatever health it asked before it proved, or none", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const device = await side.device();
  const code = await side.code();
  const rows: (readonly string[])[] = [];
  for (const asked of [
    null,
    "/v1/health",
    wireHealthPath(WIRE_MARK),
    wireHealthPath(OLDER_MARKS[0]!),
  ]) {
    const client = await side.phone(fingerprint);
    if (asked !== null) await healthOf(client, asked);
    const verdict =
      asked === null
        ? await client.pair(code, device, "a phone", fingerprint)
        : await client.prove(device, fingerprint);
    expect(verdict.kind).toBe("admitted");
    rows.push(await toolRowOf(client));
    client.close();
  }
  expect(rows).toEqual([NOW_ROW, NOW_ROW, NOW_ROW, NOW_ROW]);
  side.owner.stop();
});

const cardPress = {
  tendy: "t-1",
  word: "Show",
  what: "Show the forecast",
  done: { kind: "pressed" },
};

test("a paired phone can pick a route and press a card after its health exchange", async () => {
  const side = await answering(HEALTH);
  try {
    const { client } = await paired(side);
    expect(await healthOf(client, wireHealthPath(WIRE_MARK))).toEqual([
      200,
      WIRE_MARK,
    ]);
    expect(
      (await client.request("POST", "/v1/rpc/models.recents", {})).status,
    ).toBe(200);
    expect(
      (await client.request("POST", "/v1/rpc/tendies.unpin", { tendy: "t-1" }))
        .status,
    ).toBe(200);
    expect(
      (await client.request("POST", "/v1/rpc/gardens.press", cardPress)).status,
    ).toBe(200);
    expect(side.calls.splice(0)).toEqual([
      "recents as app",
      "unpin t-1 as app",
      "press t-1 as app",
    ]);
    client.close();
  } finally {
    side.owner.stop();
  }
});

test("a phone that has not paired is refused every procedure of the app's in words, and none runs; one that sends a body has its line closed", async () => {
  const side = await answering(HEALTH);
  const client = await side.phone(await side.fingerprint());
  const listed = await client.request("POST", "/v1/rpc/tendies.list", null);
  const roles = await client.request("POST", "/v1/rpc/roles.list", null);
  const stream = await client.request("GET", "/v1/data/stream", null);
  const refusal = { error: { kind: "unauthorized", why: PHONE_UNPAIRED } };
  const bodied = await client.request("POST", "/v1/rpc/tendies.list", {});
  expect([
    listed.status,
    jsonOf(listed.body),
    roles.status,
    stream.status,
    bodied.status,
    (await client.closed).code,
    side.calls,
  ]).toEqual([401, refusal, 401, 401, 0, REFUSED_CODE, []]);
  side.owner.stop();
});

test("a phone that expects another daemon is refused at the seal", async () => {
  const side = await answering(HEALTH);
  const other = await sealFingerprint(
    side.fake.world.crypto,
    (await side.fake.world.crypto.mint("agree")).public,
  );
  const client = await side.phone(other);
  expect((await client.closed).code).toBe(REFUSED_CODE);
  side.owner.stop();
});

test("a frame the phone sent once and sends again breaks the line", async () => {
  const side = await answering(HEALTH);
  const client = await side.phone(await side.fingerprint());
  await client.request("GET", "/v1/health", null);
  client.sendRaw(client.sentFrames()[0]!);
  expect((await client.closed).code).toBe(BROKEN_CODE);
  side.owner.stop();
});

test("an answer larger than one sealed frame reaches the phone whole, in pieces, within the relay's bounds", async () => {
  const large: DaemonHealth = {
    ...HEALTH,
    instance: "i".repeat(9 * 1024 * 1024),
  };
  const side = await answering(large);
  const client = await side.phone(await side.fingerprint());
  const answered = await client.request("GET", "/v1/health", null);
  expect([
    answered.status,
    answered.ended,
    (jsonOf(answered.body) as DaemonHealth).instance.length,
  ]).toEqual([200, "end", large.instance.length]);
  side.owner.stop();
});

test("a paired phone calls a procedure on its list as the app, is refused one off the list in words naming it, and reads the data stream", async () => {
  const side = await answering(HEALTH);
  const { client } = await paired(side);
  const listed = await client.request("POST", "/v1/rpc/tendies.list", {});
  const roles = await client.request("POST", "/v1/rpc/roles.list", {});
  const lines = await client.firstLines("GET", "/v1/data/stream", null, 1);
  expect([
    listed.status,
    jsonOf(listed.body),
    roles.status,
    jsonOf(roles.body),
    side.calls,
    lines.length,
  ]).toEqual([
    200,
    [],
    403,
    {
      error: {
        kind: "unauthorized",
        why: "roles.list is not one a phone may call",
      },
    },
    ["tendies.list as app"],
    1,
  ]);
  expect((await side.owner.devices()).map((one) => one.name)).toEqual([
    "Rowan's iPad",
  ]);
  side.owner.stop();
});

test("a request aborted while its body comes gives back what it held: more than 7 MiB of bodies aborted in turn, and one more body is still taken", async () => {
  const side = await answering(HEALTH);
  const { client } = await paired(side);
  const piece = 2 * 1024 * 1024;
  const healthy: number[] = [];
  for (const id of [11, 12, 13, 14, 15]) {
    client.sendAsk({
      kind: "request",
      id,
      method: "POST",
      path: "/v1/rpc/tendies.list",
      bytes: 2 * piece,
    });
    client.sendPieces(id, new Uint8Array(piece));
    client.sendAsk({ kind: "abort", id });
    healthy.push((await client.request("GET", "/v1/health", null)).status);
  }
  const listed = await client.request("POST", "/v1/rpc/tendies.list", {});
  expect([healthy, listed.status]).toEqual([[200, 200, 200, 200, 200], 200]);
  side.owner.stop();
});

test("a pairing code pairs once: a second phone with the same code is refused in words", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const code = await side.code();
  const first = await (
    await side.phone(fingerprint)
  ).pair(code, await side.device(), "one", fingerprint);
  const second = await (
    await side.phone(fingerprint)
  ).pair(code, await side.device(), "two", fingerprint);
  expect([first.kind, second]).toEqual([
    "admitted",
    { kind: "denied", why: "this pairing code no longer works" },
  ]);
  side.owner.stop();
});

test("a code tried a sixth time is refused, even when it is right", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const code = await side.code();
  const client = await side.phone(fingerprint);
  const device = await side.device();
  const wrong: unknown[] = [];
  for (let tried = 0; tried < PAIRING_TRIES; tried += 1)
    wrong.push(await client.pair("AAAAAAAA", device, "guess", fingerprint));
  const right = await client.pair(code, device, "guess", fingerprint);
  expect([wrong, right]).toEqual([
    Array(PAIRING_TRIES).fill({
      kind: "denied",
      why: "that is not the current pairing code",
    }),
    { kind: "denied", why: "this pairing code no longer works" },
  ]);
  expect(await side.owner.devices()).toEqual([]);
  side.owner.stop();
});

test("a code older than ten minutes is refused in words", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const code = await side.code();
  side.fake.clock.hold(PAIRING_MS);
  const verdict = await (
    await side.phone(fingerprint)
  ).pair(code, await side.device(), "late", fingerprint);
  expect(verdict).toEqual({
    kind: "denied",
    why: "there is no pairing code now",
  });
  side.owner.stop();
});

test("a pairing signed for another daemon's seal is refused and spends no try", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const code = await side.code();
  const client = await side.phone(fingerprint);
  const device = await side.device();
  const other = await sealFingerprint(
    side.fake.world.crypto,
    (await side.fake.world.crypto.mint("agree")).public,
  );
  const forOther = await client.pair(code, device, "mine", other);
  const forThis = await client.pair(code, device, "mine", fingerprint);
  expect([forOther, forThis.kind]).toEqual([
    { kind: "denied", why: "the pairing was not signed for the computer" },
    "admitted",
  ]);
  side.owner.stop();
});

test("a paired phone proves itself on a new line; a key never paired is refused", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const { device } = await paired(side);
  const again = await side.phone(fingerprint);
  const proved = await again.prove(device, fingerprint);
  const listed = await again.request("POST", "/v1/rpc/tendies.list", {});
  const stranger = await (
    await side.phone(fingerprint)
  ).prove(await side.device(), fingerprint);
  expect([proved.kind, listed.status, stranger]).toEqual([
    "admitted",
    200,
    { kind: "denied", why: "this pairing was revoked or never made" },
  ]);
  side.owner.stop();
});

test("a proof signed for one sealed session is refused on another, even passed on by a middle that holds the daemon's own keys", async () => {
  const side = await answering(HEALTH);
  const { crypto } = side.fake.world;
  const { device } = await paired(side);
  const fingerprint = await side.fingerprint();
  const stolen = await phoneKeys(side.fake.world, FOLDER);
  const phoneSide = await phoneHello(crypto, fingerprint);
  const middleToPhone = await welcomed(
    crypto,
    stolen.agreement,
    phoneSide.hello,
  );
  const phoneSeal = (await phoneSide.finish(middleToPhone.welcome)).seal;
  const middle = await side.phone(fingerprint);
  const nonce = await middle.challenge();
  const key = base64UrlOf(device.public);
  const signature = base64UrlOf(
    await crypto.sign(
      device.secret,
      proveMessage(fingerprint, phoneSeal.session, nonce),
    ),
  );
  const passedOn = await middle.ask({ kind: "prove", key, signature });
  const listed = await middle.request("POST", "/v1/rpc/tendies.list", null);
  expect([passedOn.kind, listed.status, side.calls]).toEqual([
    "denied",
    401,
    [],
  ]);
  side.owner.stop();
});

test("a revoked phone's open line ends at once, and its next line is refused", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const { client, device } = await paired(side);
  const [one] = await side.owner.devices();
  const revoked = await side.owner.revoke(one!.id);
  const ended = await client.closed;
  const next = await (await side.phone(fingerprint)).prove(device, fingerprint);
  expect([revoked.kind, ended, next.kind, await side.owner.devices()]).toEqual([
    "done",
    { code: REFUSED_CODE, reason: "this phone's pairing was revoked" },
    "denied",
    [],
  ]);
  expect(PHONE_REVOKED).toContain("revoked");
  side.owner.stop();
});

test("a phone that unpairs itself is gone from the daemon's list, hears the answer on its own line, and then that line ends; whatever it sends, no other phone is touched", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const leaving = await paired(side);
  const staying = await paired(side);
  const [left, stays] = await side.owner.devices();
  const unpaired = await leaving.client.request(
    "POST",
    "/v1/rpc/phone.unpair",
    { device: stays!.id, machine: "local" },
  );
  const ended = await leaving.client.closed;
  const next = await (
    await side.phone(fingerprint)
  ).prove(leaving.device, fingerprint);
  const listed = await staying.client.request(
    "POST",
    "/v1/rpc/tendies.list",
    {},
  );
  expect([
    unpaired.status,
    unpaired.ended,
    jsonOf(unpaired.body),
    ended,
    next.kind,
    (await side.owner.devices()).map((one) => one.id),
    listed.status,
  ]).toEqual([
    200,
    "end",
    { kind: "done", done: { unpaired: left!.id } },
    { code: DONE_CODE, reason: TOLD.lineDone },
    "denied",
    [stays!.id],
    200,
  ]);
  side.owner.stop();
});

test("a phone that has not proved itself unpairs nothing", async () => {
  const side = await answering(HEALTH);
  await paired(side);
  const stranger = await side.phone(await side.fingerprint());
  const asked = await stranger.request("POST", "/v1/rpc/phone.unpair", null);
  expect([
    asked.status,
    jsonOf(asked.body),
    (await side.owner.devices()).length,
  ]).toEqual([
    401,
    { error: { kind: "unauthorized", why: PHONE_UNPAIRED } },
    1,
  ]);
  side.owner.stop();
});

test("a new key forgets every phone: their lines end, and the old seal is refused", async () => {
  const side = await answering(HEALTH);
  const before = await side.fingerprint();
  const { client } = await paired(side);
  const rekeyed = await side.owner.rekey();
  await eventually(() => side.owner.state().kind, "up");
  const after = await side.fingerprint();
  const old = await side.phone(before);
  expect([
    rekeyed.kind,
    (await client.closed).code,
    after === before,
    await side.owner.devices(),
    (await old.closed).code,
  ]).toEqual(["done", REFUSED_CODE, false, [], REFUSED_CODE]);
  side.owner.stop();
});

test("when a phone was last seen is written at most once a minute", async () => {
  const side = await answering(HEALTH);
  const { client } = await paired(side);
  const [first] = await side.owner.devices();
  side.fake.clock.hold(SEEN_EVERY_MS / 2);
  await client.request("POST", "/v1/rpc/tendies.list", {});
  const [soon] = await side.owner.devices();
  side.fake.clock.hold(SEEN_EVERY_MS);
  await client.request("POST", "/v1/rpc/tendies.list", {});
  const [later] = await side.owner.devices();
  expect([soon!.seen === first!.seen, later!.seen === first!.seen]).toEqual([
    true,
    false,
  ]);
  side.owner.stop();
});

test("pairing answers a code, a link that carries the relay, the route, the code and the seal, and when it ends", async () => {
  const side = await answering(HEALTH);
  const started = await side.owner.pair();
  if (started.kind !== "read") throw new Error("pairing did not start");
  const link = new URL(started.answer.link);
  expect([
    link.protocol,
    link.host,
    link.searchParams.get("relay"),
    link.searchParams.get("code"),
    link.searchParams.get("seal"),
    started.answer.ends,
  ]).toEqual([
    "tend:",
    "pair",
    RELAY,
    started.answer.code,
    await side.fingerprint(),
    new Date(FAKE_START + PAIRING_MS).toISOString(),
  ]);
  side.owner.stop();
});

test("only an admitted phone registers its own push address and a token never appears in a listing", async () => {
  const side = await answering(HEALTH);
  const stranger = await side.phone(await side.fingerprint());
  const path = "/v1/rpc/phone.push";
  expect((await stranger.request("POST", path, null)).status).toBe(401);
  const { client } = await paired(side);
  expect(
    (await client.request("POST", path, { kind: "off", device: "other" }))
      .status,
  ).toBe(400);
  const address = { kind: "fcm", key: "A".repeat(43), token: "private-token" };
  side.fake.env.set("TEND_FCM_CREDENTIALS", "/config/push.json");
  const reply = await client.request("POST", path, address);
  expect(jsonOf(reply.body)).toEqual({ kind: "done", done: { push: "fcm" } });
  expect(JSON.stringify(await side.owner.shown())).not.toContain(address.token);
  expect(JSON.stringify(await side.owner.devices())).not.toContain(address.key);
  expect((await client.request("POST", path, { kind: "off" })).status).toBe(
    200,
  );
  side.owner.stop();
});

test("a paired Android can register its hosted address with a clean daemon and receives an encrypted route after it disconnects", async () => {
  const side = await answering(HEALTH);
  const { client, device } = await paired(side);
  const { fake, owner } = side;
  const key = await pushKey(
    fake.world.crypto,
    device.secret,
    (await owner.devices())[0]!.id,
  );
  const address = "a".repeat(256);
  const register = (token: string) =>
    client.request("POST", "/v1/rpc/phone.push", {
      kind: "hosted",
      key,
      token,
    });
  expect((await register("short")).status).toBe(400);
  expect((await register(address)).status).toBe(200);
  expect(JSON.stringify(await owner.shown())).not.toContain(address);
  client.close();
  const url = "https://tend-alerts-f764d0cb.vercel.app/api/push";
  fake.http.respond("POST", url, {
    kind: "response",
    status: 202,
    headers: [],
    body: new Uint8Array(),
  });
  const notify = owner.notifyWhenIdle(() => false);
  const jobs: Promise<void>[] = [];
  const own = (job: (signal: AbortSignal) => Promise<void>) =>
    jobs.push(job(new AbortController().signal));
  notify(() => DATA, own);
  const ask = fixture().asks[0]!;
  notify(() => ({ ...DATA, asks: [ask] }), own);
  fake.clock.advance(2000);
  await Promise.all(jobs);
  const sent = fake.http.sent().filter((one) => one.url === url);
  expect(sent).toHaveLength(1);
  const body = JSON.parse(new TextDecoder().decode(sent[0]!.body));
  expect(body).toEqual({ address, ticket: expect.any(String) });
  expect(await openTicket(fake.world.crypto, key, body.ticket)).toBe(ask.from);
  owner.stop();
});

test("a sleeping phone gets a sealed route for the asking Tendy after disconnecting from the relay", async () => {
  const side = await answering(HEALTH);
  const { client, device } = await paired(side);
  const { fake, owner } = side;
  const token = "test-android-endpoint";
  const key = await pushKey(
    fake.world.crypto,
    device.secret,
    (await owner.devices())[0]!.id,
  );
  const account = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const privateKey = account.privateKey.export({
    type: "pkcs8",
    format: "pem",
  });
  const json = (data: unknown) =>
    new TextEncoder().encode(JSON.stringify(data));
  fake.env.set("TEND_FCM_CREDENTIALS", "/admin/push.json");
  await fake.files.writePrivate(
    "/admin/push.json",
    json({
      project_id: "test",
      client_email: "sender@example.test",
      private_key: privateKey,
    }),
  );
  const register = await client.request("POST", "/v1/rpc/phone.push", {
    kind: "fcm",
    token,
    key,
  });
  expect(register.status).toBe(200);
  client.close();
  const url = "https://fcm.googleapis.com/v1/projects/test/messages:send";
  fake.http.respond("POST", "https://oauth2.googleapis.com/token", {
    kind: "response",
    status: 200,
    headers: [],
    body: json({ access_token: "only-for-this-test" }),
  });
  fake.http.respond("POST", url, {
    kind: "response",
    status: 200,
    headers: [],
    body: json({}),
  });
  const from = TendyId.spelled("t-asking-builder");
  const notify = owner.notifyWhenIdle(() => false);
  const running: Promise<void>[] = [];
  notify(
    () => DATA,
    () => {
      throw new Error("nothing was open");
    },
  );
  notify(
    () => ({
      ...DATA,
      asks: [
        {
          ...fixture().asks[0]!,
          from,
          id: CallId.spelled("ask-123"),
          changes: [],
          overdue: false,
        },
      ],
    }),
    (job) => running.push(job(new AbortController().signal)),
  );
  fake.clock.advance(2000);
  await Promise.all(running);
  const request = fake.http.sent().find((one) => one.url === url);
  const body = new TextDecoder().decode(request?.body);
  expect(body).not.toContain(from);
  expect(body).not.toContain(key);
  const { message } = JSON.parse(body);
  expect(message.token).toBe(token);
  expect(await openTicket(fake.world.crypto, key, message.data.ticket)).toBe(
    from,
  );
  owner.stop();
});

const nonceOf = (fill: number): Uint8Array =>
  new Uint8Array(ASK_NONCE_BYTES).fill(fill);

const askedWith = async (
  side: Answering,
  client: SealedClient,
  device: KeyPair,
  name: string,
  nonce: Uint8Array,
) => {
  const { crypto } = side.fake.world;
  const challenge = await client.challenge();
  const commitment = await commitmentOf(crypto, nonce);
  const signature = base64UrlOf(
    await crypto.sign(
      device.secret,
      askMessage(
        await side.fingerprint(),
        client.session() ?? "",
        challenge,
        commitment,
      ),
    ),
  );
  return client.reply({
    kind: "ask",
    key: base64UrlOf(device.public),
    name,
    commitment,
    signature,
  });
};

const shownAsk = async (side: Answering): Promise<PhoneAsk> => {
  for (
    let at = 0;
    at < 2_000 && (await side.owner.shown()).ask === null;
    at += 1
  )
    await turn();
  const { ask } = await side.owner.shown();
  if (ask === null) throw new Error("no ask was shown");
  return ask;
};

const passing = async (side: Answering, ms: number): Promise<void> => {
  for (let left = ms; left > 0; left -= 20_000) {
    side.fake.clock.advance(Math.min(left, 20_000));
    await settle();
  }
};

test("a phone asking to pair is drawn a fresh nonce only after it commits to its own, a reveal unlike its commitment is refused, and the number both ends show comes from both nonces", async () => {
  const side = await answering(HEALTH);
  const { crypto } = side.fake.world;
  const fingerprint = await side.fingerprint();
  const device = await side.device();
  const first = await side.phone(fingerprint);
  await first.challenge();
  const early = await first.reply({
    kind: "reveal",
    nonce: base64UrlOf(nonceOf(1)),
  });
  const drawnFirst = await askedWith(side, first, device, "iPhone", nonceOf(1));
  const unlike = await first.reply({
    kind: "reveal",
    nonce: base64UrlOf(nonceOf(2)),
  });
  const afterUnlike = (await side.owner.shown()).ask;
  const second = await side.phone(fingerprint);
  const drawnSecond = await askedWith(
    side,
    second,
    device,
    "iPhone",
    nonceOf(1),
  );
  if (drawnFirst.kind !== "drawn" || drawnSecond.kind !== "drawn")
    throw new Error("an ask was not drawn a nonce");
  const verdict = second.reply({
    kind: "reveal",
    nonce: base64UrlOf(nonceOf(1)),
  });
  const shown = await shownAsk(side);
  const number = await askNumberOf(
    crypto,
    fingerprint,
    second.session() ?? "",
    base64UrlOf(device.public),
    nonceOf(1),
    fromBase64Url(drawnSecond.nonce)!,
  );
  const approved = await side.owner.approve(shown.id);
  const admitted = await verdict;
  const listed = await second.request("POST", "/v1/rpc/tendies.list", {});
  expect([
    early,
    drawnFirst.nonce === drawnSecond.nonce,
    unlike,
    afterUnlike,
    shown.name,
    shown.number,
    approved.kind,
    admitted.kind === "admitted" ? admitted.confirm : admitted.kind,
    listed.status,
    (await side.owner.devices()).map((one) => one.name),
    (await side.owner.shown()).ask,
  ]).toEqual([
    { kind: "denied", why: NOTHING_ASKED },
    false,
    { kind: "denied", why: NOT_PROMISED },
    null,
    "iPhone",
    number,
    "done",
    null,
    200,
    ["iPhone"],
    null,
  ]);
  side.owner.stop();
});

test("a phone turned away on the computer is told so in words and its line closes, and its key asking again within ten minutes is refused", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const device = await side.device();
  const client = await side.phone(fingerprint);
  await askedWith(side, client, device, "iPhone", nonceOf(3));
  const verdict = client.reply({
    kind: "reveal",
    nonce: base64UrlOf(nonceOf(3)),
  });
  const shown = await shownAsk(side);
  const declined = await side.owner.decline(shown.id);
  const told = await verdict;
  const closed = await client.closed;
  const again = await askedWith(
    side,
    await side.phone(fingerprint),
    device,
    "iPhone",
    nonceOf(4),
  );
  expect([
    declined.kind,
    told,
    closed.code,
    again,
    await side.owner.devices(),
    await side.owner.decline(shown.id).then((answer) => answer.kind),
  ]).toEqual([
    "done",
    { kind: "denied", why: TURNED_AWAY },
    DONE_CODE,
    { kind: "denied", why: QUIETED },
    [],
    "refused",
  ]);
  side.owner.stop();
});

test("a shown ask outlives the thirty seconds a stranger has, and when nobody presses Pair for two minutes the phone is told, its line closes and the ask is gone", async () => {
  const side = await answering(HEALTH);
  const client = await side.phone(await side.fingerprint());
  await askedWith(side, client, await side.device(), "iPhone", nonceOf(5));
  const verdict = client.reply({
    kind: "reveal",
    nonce: base64UrlOf(nonceOf(5)),
  });
  await shownAsk(side);
  await passing(side, PROVE_MS + 5_000);
  const stillShown = (await side.owner.shown()).ask !== null;
  await passing(side, ASK_MS - PROVE_MS - 5_000);
  const told = await verdict;
  const closed = await client.closed;
  expect([
    stillShown,
    told,
    closed.code,
    (await side.owner.shown()).ask,
  ]).toEqual([true, { kind: "denied", why: UNANSWERED }, SILENT_CODE, null]);
  side.owner.stop();
});

test("while one phone's ask waits, a second is told the computer is answering another, and a line that drops withdraws its ask", async () => {
  const side = await answering(HEALTH);
  const fingerprint = await side.fingerprint();
  const waiting = await side.phone(fingerprint);
  const first = await askedWith(
    side,
    waiting,
    await side.device(),
    "iPhone",
    nonceOf(6),
  );
  const second = await askedWith(
    side,
    await side.phone(fingerprint),
    await side.device(),
    "iPad",
    nonceOf(7),
  );
  waiting.close();
  await waiting.closed;
  await settle();
  const third = await askedWith(
    side,
    await side.phone(fingerprint),
    await side.device(),
    "iPad",
    nonceOf(7),
  );
  expect([first.kind, second, third.kind]).toEqual([
    "drawn",
    { kind: "denied", why: ANSWERING_ANOTHER },
    "drawn",
  ]);
  side.owner.stop();
});

test("a typed code's try is spent when the computer sends its share, so a phone that leaves after the share gets no free guess, and with no live code a share is refused and spends nothing", async () => {
  const side = await answering(HEALTH);
  const { crypto } = side.fake.world;
  const fingerprint = await side.fingerprint();
  const shareOn = async (client: SealedClient): Promise<string> => {
    await client.challenge();
    return base64UrlOf(
      (
        await crypto.cpaceShare(
          cpaceGenerator("AAAAAAAA", fingerprint, client.session() ?? ""),
        )
      ).public,
    );
  };
  const early = await side.phone(fingerprint);
  const noCode = await early.reply({
    kind: "cpace",
    share: await shareOn(early),
  });
  await side.code();
  const notAShare = await (
    await side.phone(fingerprint)
  ).reply({ kind: "cpace", share: base64UrlOf(new Uint8Array(32)) });
  const left: string[] = [];
  for (let at = 1; at < PAIRING_TRIES; at += 1) {
    const client = await side.phone(fingerprint);
    left.push(
      (await client.reply({ kind: "cpace", share: await shareOn(client) }))
        .kind,
    );
    client.close();
  }
  const late = await side.phone(fingerprint);
  const spent = await late.reply({ kind: "cpace", share: await shareOn(late) });
  expect([
    noCode,
    notAShare,
    left,
    spent,
    (await side.owner.shown()).ended,
  ]).toEqual([
    { kind: "denied", why: "there is no pairing code now" },
    { kind: "denied", why: NOT_A_SHARE },
    Array.from({ length: PAIRING_TRIES - 1 }, () => "cpace"),
    { kind: "denied", why: "this pairing code no longer works" },
    { kind: "spent", tries: PAIRING_TRIES },
  ]);
  side.owner.stop();
});
