import { expect, test } from "bun:test";

import { base64UrlOf } from "../../../../packages/protocol/src/keys";
import {
  ASK_MS,
  DEVICE_NAME_WORDS,
  type DeviceKey,
} from "../../../../packages/protocol/src/phone";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import type { Files, World } from "../../../../packages/world/src/index";
import {
  ANSWERING_ANOTHER,
  ASK_WINDOW_MS,
  ASKS_PER_WINDOW,
  devices,
  NOT_ASKING,
  PAIRING_MS,
  PAIRING_TRIES,
  QUIET_MS,
  QUIETED,
  SEEN_EVERY_MS,
  TOO_MANY_ASKS,
  TURNED_AWAY,
} from "./devices";
import { turn } from "./test-support/waits";

const FOLDER = "/daemon/phone";

type Held = { holding: boolean; release: (() => void) | null };

const heldFiles = (files: Files, held: Held): Files => ({
  ...files,
  writePrivate: async (path, bytes) => {
    if (held.holding) {
      held.holding = false;
      await new Promise<void>((resolve) => {
        held.release = resolve;
      });
    }
    await files.writePrivate(path, bytes);
  },
});

const worldOf = (
  fake: FakeWorld,
  files: Files,
): Pick<World, "clock" | "crypto" | "files" | "random"> => ({
  clock: fake.world.clock,
  crypto: fake.world.crypto,
  random: fake.world.random,
  files,
});

const keyOf = async (fake: FakeWorld): Promise<DeviceKey> => {
  const minted = await fake.world.crypto.mint("sign");
  return base64UrlOf(minted.public);
};

test("a revoke written while a phone's last seen is still being written stays revoked when the daemon reads its phones again", async () => {
  const fake = fakeWorld(FAKE_START);
  const held: Held = { holding: false, release: null };
  const files = heldFiles(fake.files, held);
  const store = await devices(worldOf(fake, files), FOLDER);
  const { code } = store.start();
  const paired = await store.pair(code, await keyOf(fake), "Rowan's phone");
  if (paired.kind !== "paired") throw new Error(paired.why);
  fake.clock.advance(SEEN_EVERY_MS);
  held.holding = true;
  const seeing = store.seen(paired.device.id);
  for (let at = 0; at < 200 && held.release === null; at += 1) await turn();
  const revoking = store.revoke(paired.device.id);
  await turn();
  held.release?.();
  await Promise.all([seeing, revoking]);
  const restarted = await devices(worldOf(fake, fake.files), FOLDER);
  expect([await revoking, store.list(), restarted.list()]).toEqual([
    true,
    [],
    [],
  ]);
});

const pairedAs = async (
  store: Awaited<ReturnType<typeof devices>>,
  key: DeviceKey,
  name: string,
): Promise<string> => {
  const { code } = store.start();
  const paired = await store.pair(code, key, name);
  return paired.kind === "paired"
    ? paired.device.name
    : `refused: ${paired.why}`;
};

test("a phone whose name another phone has is kept with a number after it, and the same phone pairing again keeps its name", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const first = await keyOf(fake);
  const names = [
    await pairedAs(store, first, "iPhone"),
    await pairedAs(store, await keyOf(fake), "iPhone"),
    await pairedAs(store, await keyOf(fake), "iPhone"),
    await pairedAs(store, first, "iPhone"),
  ];
  expect([names, store.list().map((one) => one.name)]).toEqual([
    ["iPhone", "iPhone 2", "iPhone 3", "iPhone"],
    ["iPhone 2", "iPhone 3", "iPhone"],
  ]);
});

test("a name with control or direction characters is refused in words, and the code is not spent by it", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const { code } = store.start();
  const key = await keyOf(fake);
  const refused = await Promise.all(
    ["iPhone‮enod", "iPhone\nAdmin", "iPhone​"].map((name) =>
      store.pair(code, key, name),
    ),
  );
  const after = await store.pair(code, key, "iPhone");
  expect([
    refused.map((one) => (one.kind === "refused" ? one.why : one.kind)),
    after.kind,
  ]).toEqual([
    [DEVICE_NAME_WORDS, DEVICE_NAME_WORDS, DEVICE_NAME_WORDS],
    "paired",
  ]);
});

test("the last code keeps how it ended: used by a named phone, spent by wrong tries, or out of time, until a new code is made", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const key = await keyOf(fake);
  const before = store.ended();
  const { code } = store.start();
  const live = store.ended();
  await store.pair(code, key, "iPhone");
  const used = store.ended();
  store.start();
  for (let at = 0; at < PAIRING_TRIES; at += 1)
    await store.pair("AAAAAAAA", key, "iPhone");
  const spent = store.ended();
  store.start();
  fake.clock.advance(PAIRING_MS);
  const expired = store.ended();
  store.start();
  expect([before, live, used, spent, expired, store.ended()]).toEqual([
    null,
    null,
    { kind: "used", device: "iPhone" },
    { kind: "spent", tries: PAIRING_TRIES },
    { kind: "expired" },
    null,
  ]);
});

test("the endpoint follows the pairing, survives restart and is removed on rotation, revoke or re-pair", async () => {
  const fake = fakeWorld(FAKE_START);
  const first = await keyOf(fake);
  const store = await devices(fake.world, FOLDER);
  await pairedAs(store, first, "phone");
  const id = store.list()[0]!.id;
  const push = {
    kind: "fcm",
    key: "A".repeat(43),
    token: "fcm-token",
  } as const;
  await store.subscribe(id, push);
  const next = await devices(fake.world, FOLDER);
  expect(next.list()[0]!.push).toEqual(push);
  await pairedAs(next, await keyOf(fake), "second");
  const second = next.list()[1]!.id;
  await next.subscribe(second, push);
  expect(next.list().map((d) => d.push)).toEqual([{ kind: "off" }, push]);
  await next.revoke(second);
  expect(await next.subscribe(second, push)).toBe(false);
  await next.subscribe(id, push);
  await pairedAs(next, first, "same");
  expect((await devices(fake.world, FOLDER)).list().map((d) => d.push)).toEqual(
    [{ kind: "off" }],
  );
});

const held = async (
  store: Awaited<ReturnType<typeof devices>>,
  key: DeviceKey,
  name: string,
) => {
  const asking = await store.ask(key, name);
  if (asking.kind === "refused") throw new Error(asking.why);
  return asking;
};

test("an ask is shown with its number until its two minutes end, and Pair lists the phone without spending a code", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const { code } = store.start();
  const asking = await held(store, await keyOf(fake), "Rowan's iPhone");
  const unshown = store.asking();
  const early = await store.approve(asking.id);
  asking.show("042917");
  const shown = store.asking();
  const approved = await store.approve(asking.id);
  const verdict = await asking.verdict;
  expect([
    unshown,
    early,
    shown,
    approved.kind,
    verdict.kind === "approved" ? verdict.device.name : verdict.why,
    store.list().map((one) => one.name),
    store.live()?.code,
    store.asking(),
  ]).toEqual([
    null,
    { kind: "refused", why: NOT_ASKING },
    {
      id: asking.id,
      name: "Rowan's iPhone",
      number: "042917",
      ends: new Date(FAKE_START + ASK_MS).toISOString(),
    },
    "paired",
    "Rowan's iPhone",
    ["Rowan's iPhone"],
    code,
    null,
  ]);
});

test("one ask waits at a time, a phone turned away is quiet for ten minutes, and more than five asks in ten minutes are refused until the window passes", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const turnedAway = await keyOf(fake);
  const first = await held(store, turnedAway, "iPhone");
  const second = await store.ask(await keyOf(fake), "iPad");
  first.show("111111");
  const declined = store.decline(first.id);
  const verdict = await first.verdict;
  const quieted = await store.ask(turnedAway, "iPhone");
  const asked: string[] = [];
  for (let at = 1; at < ASKS_PER_WINDOW; at += 1) {
    const one = await held(store, await keyOf(fake), `phone ${at}`);
    one.withdraw();
    asked.push(one.kind);
  }
  const beyond = await store.ask(await keyOf(fake), "one too many");
  fake.clock.advance(QUIET_MS);
  const again = await store.ask(turnedAway, "iPhone");
  expect([
    second,
    declined,
    verdict,
    quieted,
    asked,
    beyond,
    again.kind,
    store.decline("an ask nobody made"),
  ]).toEqual([
    { kind: "refused", why: ANSWERING_ANOTHER },
    true,
    { kind: "declined", why: TURNED_AWAY },
    { kind: "refused", why: QUIETED },
    ["held", "held", "held", "held"],
    { kind: "refused", why: TOO_MANY_ASKS },
    "held",
    false,
  ]);
  expect(ASK_WINDOW_MS).toBe(QUIET_MS);
});

test("an ask withdrawn or past its two minutes is no longer shown nor answered", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const gone = await held(store, await keyOf(fake), "iPhone");
  gone.show("123456");
  gone.withdraw();
  const afterWithdrawn = [store.asking(), store.decline(gone.id)];
  const late = await held(store, await keyOf(fake), "iPad");
  late.show("654321");
  fake.clock.advance(ASK_MS);
  expect([
    afterWithdrawn,
    store.asking(),
    await store.approve(late.id),
    store.list(),
  ]).toEqual([[null, false], null, { kind: "refused", why: NOT_ASKING }, []]);
});

test("an approval whose phone's line drops or whose two minutes end while it is being written keeps no phone and never tells the phone it was approved", async () => {
  const fake = fakeWorld(FAKE_START);
  const writing: Held = { holding: false, release: null };
  const store = await devices(
    worldOf(fake, heldFiles(fake.files, writing)),
    FOLDER,
  );
  const outcomes: unknown[] = [];
  for (const end of [
    (asking: { withdraw(): void }) => asking.withdraw(),
    () => fake.clock.advance(ASK_MS),
  ]) {
    const asking = await held(store, await keyOf(fake), "iPhone");
    asking.show("123456");
    Object.assign(writing, { holding: true, release: null });
    const approving = store.approve(asking.id);
    for (let at = 0; at < 200 && writing.release === null; at += 1)
      await turn();
    end(asking);
    writing.release?.();
    const approved = await approving;
    const told = await Promise.race([
      asking.verdict,
      turn().then(() => "not told"),
    ]);
    const restarted = await devices(worldOf(fake, fake.files), FOLDER);
    outcomes.push([
      approved,
      told,
      store.list(),
      restarted.list(),
      store.asking(),
    ]);
  }
  expect(outcomes).toEqual(
    Array(2).fill([
      { kind: "refused", why: NOT_ASKING },
      "not told",
      [],
      [],
      null,
    ]),
  );
});

test("a typed code spends a try when it is drawn, the fifth draw spends the code, and only a draw of the live code may pair once", async () => {
  const fake = fakeWorld(FAKE_START);
  const store = await devices(fake.world, FOLDER);
  const none = store.draw();
  const { code } = store.start();
  const draws = Array.from({ length: PAIRING_TRIES }, () => store.draw());
  const sixth = store.draw();
  const last = draws[PAIRING_TRIES - 1]!;
  if (last.kind !== "drawn") throw new Error("the fifth draw was refused");
  const spentBefore = store.ended();
  const won = await last.won(await keyOf(fake), "iPhone");
  const first = draws[0]!;
  const again =
    first.kind === "drawn" ? await first.won(await keyOf(fake), "iPad") : first;
  store.start();
  const replaced = store.draw();
  store.start();
  const stale =
    replaced.kind === "drawn"
      ? await replaced.won(await keyOf(fake), "iPad")
      : replaced;
  expect([
    none,
    draws.map((one) => (one.kind === "drawn" ? one.code : one.why)),
    sixth,
    spentBefore,
    won.kind,
    store.list().map((one) => one.name),
    again,
    stale,
  ]).toEqual([
    { kind: "refused", why: "there is no pairing code now" },
    Array.from({ length: PAIRING_TRIES }, () => code),
    { kind: "refused", why: "this pairing code no longer works" },
    { kind: "spent", tries: PAIRING_TRIES },
    "paired",
    ["iPhone"],
    { kind: "refused", why: "this pairing code no longer works" },
    { kind: "refused", why: "this pairing code no longer works" },
  ]);
});
