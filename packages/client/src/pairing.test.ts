import { expect, test } from "bun:test";

import { keptKeyPair } from "../../protocol/src/keys";
import {
  DEVICE_NAME_WORDS,
  pairingLinkOf,
  PHONE_REVOKED,
  PHONE_UNPAIRED,
} from "../../protocol/src/phone";
import { WIRE_MARK } from "../../protocol/src/wire";
import { FAKE_START, fakeWorld } from "../../world/src/fake";
import {
  GUESSED,
  RELAY,
  ROUTE,
  sceneDaemon,
} from "../test-support/relay-scene";
import { answered, failed, type Script } from "./fake";
import {
  forgetPairing,
  keepPairing,
  keptPairing,
  linkRead,
  memoryKeep,
  NOT_A_CODE,
  pairByCode,
  pairByNumber,
  pairFrom,
  PAIRING_LINK_MAX_BYTES,
  typedCode,
  UNPAIR_MS,
  unpairFrom,
  type Keep,
  type Pairing,
} from "./pairing";
import { relayClient } from "./relay";

const OURS = { wire: WIRE_MARK, version: "0.1.1" };
const STAYS = new AbortController().signal;

const pairingOf = async (): Promise<Pairing> => {
  const fake = fakeWorld(FAKE_START);
  return {
    relay: RELAY,
    route: ROUTE,
    seal: "abcdefghijklmnopqrstuvwxyz234567",
    key: await fake.world.crypto.mint("sign"),
    device: "d-1",
    name: "iPhone",
  };
};

test("a pairing is kept and read back whole, and forgetting it is one call", async () => {
  const keep = memoryKeep();
  const pairing = await pairingOf();
  const before = keptPairing(keep);
  keepPairing(keep, pairing);
  const kept = keptPairing(keep);
  forgetPairing(keep);
  expect([before, kept, keptPairing(keep), keep.text()]).toEqual([
    { kind: "none" },
    { kind: "kept", pairing },
    { kind: "none" },
    null,
  ]);
});

test("what is kept and does not read as a pairing, or names a place no pairing link could, is a spoiled pairing", async () => {
  const keep = memoryKeep();
  const pairing = await pairingOf();
  const kept = { ...pairing, key: keptKeyPair(pairing.key) };
  const spoiledBy = [
    "not json",
    JSON.stringify({ relay: 1 }),
    JSON.stringify({ ...kept, relay: "https://relay.test/a/path" }),
    JSON.stringify({ ...kept, route: "short" }),
    JSON.stringify({ ...kept, seal: "x" }),
    JSON.stringify({ ...kept, key: { ...kept.key, public: "" } }),
    JSON.stringify({ ...kept, key: { ...kept.key, secret: "!" } }),
    JSON.stringify({ ...kept, key: { ...kept.key, public: kept.key.secret } }),
  ].map((said) => {
    keep.write(said);
    return keptPairing(keep).kind;
  });
  expect(spoiledBy).toEqual(Array.from({ length: 8 }, () => "spoiled"));
});

test("a pairing that cannot be written is said in words", async () => {
  const refusing: Keep = {
    read: () => null,
    write: () => ({ kind: "refused", why: "the storage is full" }),
    clear: () => {},
  };
  expect(keepPairing(refusing, await pairingOf())).toEqual({
    kind: "refused",
    why: "the storage is full",
  });
});

test("a line that throws while it opens is a refused pairing, never a stuck one", async () => {
  const fake = fakeWorld(FAKE_START);
  const crypto = {
    ...fake.world.crypto,
    mint: async () => Promise.reject(new Error("no keys here")),
  };
  const link = pairingLinkOf({
    relay: RELAY,
    route: ROUTE,
    code: "ABCD2345",
    seal: "abcdefghijklmnopqrstuvwxyz234567",
  });
  expect(
    await pairFrom(
      link,
      "iPhone",
      { lines: fake.lines, crypto, clock: fake.clock },
      OURS,
      () => {},
      STAYS,
    ),
  ).toEqual({ kind: "down", down: { kind: "refused", refusal: "failed" } });
});

test("a link that is not a pairing link, and a name a phone may not have, are refused before anything is dialled", async () => {
  const fake = fakeWorld(FAKE_START);
  const reach = {
    lines: fake.lines,
    crypto: fake.world.crypto,
    clock: fake.clock,
  };
  const link = pairingLinkOf({
    relay: RELAY,
    route: ROUTE,
    code: "ABCD2345",
    seal: "abcdefghijklmnopqrstuvwxyz234567",
  });
  const outcomes = [
    await pairFrom(
      "https://example.com/pair",
      "iPhone",
      reach,
      OURS,
      () => {},
      STAYS,
    ),
    await pairFrom(link, "iPhone‮", reach, OURS, () => {}, STAYS),
  ];
  expect([outcomes, fake.lines.dialed()]).toEqual([
    [{ kind: "not-a-link" }, { kind: "name", why: DEVICE_NAME_WORDS }],
    [],
  ]);
});

test("a relay that is not there is said as down", async () => {
  const fake = fakeWorld(FAKE_START);
  const link = pairingLinkOf({
    relay: RELAY,
    route: ROUTE,
    code: "ABCD2345",
    seal: "abcdefghijklmnopqrstuvwxyz234567",
  });
  const outcome = await pairFrom(
    link,
    "iPhone",
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock },
    OURS,
    () => {},
    STAYS,
  );
  expect(outcome).toEqual({ kind: "down", down: { kind: "no-relay" } });
});

test("a link longer than any pairing link is refused before it is read, and nothing is dialled", async () => {
  const fake = fakeWorld(FAKE_START);
  const link = pairingLinkOf({
    relay: RELAY,
    route: ROUTE,
    code: "ABCD2345",
    seal: "abcdefghijklmnopqrstuvwxyz234567",
  });
  const padded = `${link}&pad=${"a".repeat(PAIRING_LINK_MAX_BYTES - link.length - "&pad=".length)}`;
  const over = `${padded}a`;
  const outcome = await pairFrom(
    over,
    "iPhone",
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock },
    OURS,
    () => {},
    STAYS,
  );
  expect([
    new TextEncoder().encode(padded).length,
    linkRead(padded).kind,
    linkRead(over),
    outcome,
    fake.lines.dialed(),
  ]).toEqual([
    PAIRING_LINK_MAX_BYTES,
    "link",
    { kind: "too-long" },
    { kind: "too-long" },
    [],
  ]);
});

test("a relay the link gives as http or https is dialled as ws or wss, and nothing else is asked of the network", async () => {
  const fake = fakeWorld(FAKE_START);
  const reach = {
    lines: fake.lines,
    crypto: fake.world.crypto,
    clock: fake.clock,
  };
  const seal = "abcdefghijklmnopqrstuvwxyz234567";
  await pairFrom(
    pairingLinkOf({
      relay: "http://127.0.0.1:8787",
      route: ROUTE,
      code: "ABCD2345",
      seal,
    }),
    "iPhone",
    reach,
    OURS,
    () => {},
    STAYS,
  );
  await pairFrom(
    pairingLinkOf({ relay: RELAY, route: ROUTE, code: "ABCD2345", seal }),
    "iPhone",
    reach,
    OURS,
    () => {},
    STAYS,
  );
  expect([fake.lines.dialed(), fake.http.sent()]).toEqual([
    [`ws://127.0.0.1:8787/r/${ROUTE}/pipe`, `wss://relay.test/r/${ROUTE}/pipe`],
    [],
  ]);
});

test("a link or a kept pairing may name plain http only for a relay on this machine, which on a phone is the phone", async () => {
  const pairing = await pairingOf();
  const keep = memoryKeep();
  const seal = "abcdefghijklmnopqrstuvwxyz234567";
  const read = [
    "http://relay.example",
    "http://10.0.0.5:8787",
    "http://127.0.0.1:8787",
    "http://localhost:8787",
    "https://relay.example",
  ].map((relay) => {
    keepPairing(keep, { ...pairing, relay });
    return [
      linkRead(pairingLinkOf({ relay, route: ROUTE, code: "ABCD2345", seal }))
        .kind,
      keptPairing(keep).kind,
    ];
  });
  expect(read).toEqual([
    ["not-a-link", "spoiled"],
    ["not-a-link", "spoiled"],
    ["link", "kept"],
    ["link", "kept"],
    ["link", "kept"],
  ]);
});

const turn = (): Promise<void> =>
  new Promise<void>((resolve) => setTimeout(resolve, 0));

const until = async (read: () => boolean): Promise<void> => {
  for (let at = 0; at < 2_000 && !read(); at += 1) await turn();
  expect(read()).toBe(true);
};

const unpairing = async (
  script: Script,
  held: readonly string[],
  reachable: boolean,
) => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script, stream: [], live: [] },
    held,
  );
  const client = relayClient(
    daemon.sealed,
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
  await until(() => client.state().kind === "up");
  if (!reachable) {
    daemon.answering(false);
    fake.lines.drop();
    await until(() => client.state().kind === "waiting");
  }
  return { fake, daemon, client };
};

const UNPAIRED: Script = {
  "phone.unpair": () => answered({ kind: "done", done: { unpaired: "d-1" } }),
};

test("a phone that unpairs itself asks the Mac with no input, and the Mac confirms it when it answers done", async () => {
  const { fake, daemon, client } = await unpairing(UNPAIRED, [], true);
  const left = await unpairFrom(client, fake.clock);
  client.stop();
  expect([
    left,
    daemon.asked.filter((one) => one.path !== "/v1/health"),
  ]).toEqual([
    "confirmed",
    [{ method: "POST", path: "/v1/rpc/phone.unpair", body: "{}" }],
  ]);
});

test("the Mac confirms a phone is gone when it says over the sealed line that this phone is not paired there: revoked, never paired, or refused at proof", async () => {
  const revoked = await unpairing(
    { "phone.unpair": () => failed(401, "unauthorized", PHONE_REVOKED) },
    [],
    true,
  );
  const stranger = await unpairing(
    { "phone.unpair": () => failed(401, "unauthorized", PHONE_UNPAIRED) },
    [],
    true,
  );
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: UNPAIRED, stream: [], live: [] },
    [],
  );
  const denied = relayClient(
    { ...daemon.sealed, key: await fake.world.crypto.mint("sign") },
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
  await until(() => denied.state().kind === "unpaired");
  const left = [
    await unpairFrom(revoked.client, revoked.fake.clock),
    await unpairFrom(stranger.client, stranger.fake.clock),
    await unpairFrom(denied, fake.clock),
  ];
  for (const client of [revoked.client, stranger.client, denied]) client.stop();
  expect([
    left,
    daemon.asked.some((one) => one.path === "/v1/rpc/phone.unpair"),
  ]).toEqual([["confirmed", "confirmed", "confirmed"], false]);
});

test("a refusal of any other kind, a line that is down, or no answer in time leaves it unconfirmed, and no wait outlasts the clock", async () => {
  const refused = await unpairing(
    { "phone.unpair": () => failed(500, "machine", "the disk is full") },
    [],
    true,
  );
  const unauthorized = await unpairing(
    {
      "phone.unpair": () =>
        failed(401, "unauthorized", "a Tendy's credential may not do that"),
    },
    [],
    true,
  );
  const down = await unpairing(UNPAIRED, [], false);
  const silent = await unpairing(UNPAIRED, ["phone.unpair"], true);
  const waiting = unpairFrom(silent.client, silent.fake.clock);
  await until(() =>
    silent.daemon.asked.some((one) => one.path === "/v1/rpc/phone.unpair"),
  );
  silent.fake.clock.advance(UNPAIR_MS);
  const left = [
    await unpairFrom(refused.client, refused.fake.clock),
    await unpairFrom(unauthorized.client, unauthorized.fake.clock),
    await unpairFrom(down.client, down.fake.clock),
    await waiting,
  ];
  for (const side of [refused, unauthorized, down, silent]) side.client.stop();
  expect(left).toEqual([
    "unconfirmed",
    "unconfirmed",
    "unconfirmed",
    "unconfirmed",
  ]);
});

const BROKEN = {
  kind: "down",
  down: { kind: "refused", refusal: "broken" },
} as const;

test("a computer that does not know the typed code cannot pair the phone: its confirmation is not the one the code makes, so the phone keeps nothing; one that knows it pairs", async () => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [], live: [] },
    [],
  );
  const reach = {
    lines: fake.lines,
    crypto: fake.world.crypto,
    clock: fake.clock,
  };
  const place = {
    relay: daemon.sealed.relay,
    route: daemon.sealed.route,
    seal: daemon.sealed.seal,
    name: "a computer on the Wi-Fi",
  };
  const unknown = await pairByCode(
    place,
    "ABCD2345",
    "iPhone",
    reach,
    OURS,
    () => {},
    STAYS,
  );
  const known = await pairByCode(
    place,
    GUESSED,
    "iPhone",
    reach,
    OURS,
    () => {},
    STAYS,
  );
  if (known.kind === "paired") known.line.close();
  await until(() => daemon.pipes() === 0);
  expect([unknown, known.kind]).toEqual([BROKEN, "paired"]);
});

test("a computer that answers an ask to pair with admitted, skipping the number, is refused, and the phone shows no number", async () => {
  const fake = fakeWorld(FAKE_START);
  const daemon = await sceneDaemon(
    fake,
    { reachable: true, script: {}, stream: [], live: [] },
    [],
  );
  const numbers: string[] = [];
  const outcome = await pairByNumber(
    daemon.sealed,
    "iPhone",
    { lines: fake.lines, crypto: fake.world.crypto, clock: fake.clock },
    OURS,
    () => {},
    (number) => numbers.push(number),
    STAYS,
  );
  await until(() => daemon.pipes() === 0);
  expect([outcome, numbers]).toEqual([BROKEN, []]);
});

test("a typed code of another shape, a name that is not one, or a place no computer could be at is refused before the phone dials; a code is read in any case and spacing", async () => {
  const fake = fakeWorld(FAKE_START);
  const reach = {
    lines: fake.lines,
    crypto: fake.world.crypto,
    clock: fake.clock,
  };
  const place = {
    relay: RELAY,
    route: ROUTE,
    seal: "abcdefghijklmnopqrstuvwxyz234567",
  };
  const outcomes = [
    await pairByCode(place, "ABCD234", "iPhone", reach, OURS, () => {}, STAYS),
    await pairByCode(
      place,
      "ABCD2345",
      "iPhone\nAdmin",
      reach,
      OURS,
      () => {},
      STAYS,
    ),
    await pairByCode(
      { ...place, relay: "http://relay.example" },
      "ABCD2345",
      "iPhone",
      reach,
      OURS,
      () => {},
      STAYS,
    ),
    await pairByNumber(
      { ...place, seal: "x" },
      "iPhone",
      reach,
      OURS,
      () => {},
      () => {},
      STAYS,
    ),
    await pairByNumber(
      place,
      "iPhone\u202e",
      reach,
      OURS,
      () => {},
      () => {},
      STAYS,
    ),
  ];
  expect([
    outcomes,
    fake.lines.dialed(),
    typedCode("abcd 2345"),
    typedCode("ABCD-2345"),
    typedCode("ABCD1345"),
  ]).toEqual([
    [
      { kind: "denied", why: NOT_A_CODE },
      { kind: "name", why: DEVICE_NAME_WORDS },
      { kind: "not-a-link" },
      { kind: "not-a-link" },
      { kind: "name", why: DEVICE_NAME_WORDS },
    ],
    [],
    "ABCD2345",
    "ABCD2345",
    null,
  ]);
});
