import { expect, test } from "bun:test";
import { fileURLToPath } from "node:url";

import {
  keepPairing,
  memoryKeep,
  type Keep,
  type Pairing,
} from "../../../../packages/client/src/pairing";
import { sceneDaemon } from "../../../../packages/client/test-support/relay-scene";
import { TendyId, UploadId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { phoneStorage } from "../../test-support/kept";
import { draftsKey, sendsKey, sendsOpenKey, stashKey } from "../composer/stash";
import { KEPT_HERE, openedOnPhone, type KeptPorts } from "./kept";
import { memoryLast, type LastSeen } from "./last-seen";
import type { Asked } from "./surface";

const MOSS = TendyId.spelled("t-moss");
const FILM = UploadId.spelled("film");
const A_FILE = new Blob(["film"]);

const { sealed } = await sceneDaemon(
  fakeWorld(FAKE_START),
  { reachable: false, script: {}, stream: [], live: [] },
  [],
);

const pairingTo = (device: string): Pairing => ({
  ...sealed,
  device,
  name: "iPhone",
});

const OLD = pairingTo("d-old");
const NEW = pairingTo("d-new");

const WRITTEN = [
  sendsOpenKey("window"),
  sendsKey(MOSS, "window"),
  stashKey(MOSS),
  draftsKey("window"),
  "tend.settings.garden.home.mcp.new",
  "tend.some.later.kind",
];

const STAYING = {
  "tend.look": "dark",
  "tend.tendy.stood": "here",
  "tend.tendy.started": "true",
};

const cleared = async (): Promise<Asked> => ({ kind: "done" });
const refusing = async (): Promise<Asked> => ({
  kind: "refused",
  why: "not now",
});

const nothingSeen = async (): Promise<LastSeen> => memoryLast(null);

const started = (ports: KeptPorts) => openedOnPhone(ports, nothingSeen);

type Phone = ReturnType<typeof phoneStorage>;

/** What a start finds of the old pairing's things: how many it wrote, and its file. */
const foundOf = async (phone: Phone, device: string) => {
  const kept = await started(phone.ports);
  const pairing = kept.pairing();
  if (pairing?.device !== device) return null;
  const { stashes, sends } = kept.of(pairing);
  return {
    written: WRITTEN.filter((key) => stashes(key).read() === key).length,
    file: (await sends.read(FILM, 0, 1)) !== null,
  };
};

const ALL = { written: WRITTEN.length, file: true };

const left = ({ held, files }: Phone) => ({
  written: [...held.keys()].filter((name) => !(name in STAYING)),
  files: files.size,
});

const NONE = { written: [], files: 0 };

const PLACES = ["under a name of its own", "under none"] as const;

/** A phone on the old pairing, which wrote one thing of every kind and attached a file. */
const phoneOn = async (place: (typeof PLACES)[number] = PLACES[0]) => {
  const record = memoryKeep();
  const phone = phoneStorage(record, STAYING);
  if (place === "under none") keepPairing(record, OLD);
  const first = await started(phone.ports);
  if (place !== "under none") first.pairs(OLD);
  const pairing = first.pairing()!;
  await first.cleans(cleared);
  const { stashes, sends } = first.of(pairing);
  for (const key of WRITTEN) stashes(key).write(key);
  await sends.keep(FILM, A_FILE);
  expect(await foundOf(phone, OLD.device)).toEqual(ALL);
  return { ...phone, record, kept: first, pairing };
};

test.each(PLACES)(
  "what is kept %s goes when the person forgets the pairing, and nothing about the phone itself does",
  async (place) => {
    const phone = await phoneOn(place);
    phone.kept.forgets();
    expect(await phone.kept.cleans(cleared)).toEqual({ kind: "done" });
    expect([
      left(phone),
      phone.kept.owes(),
      phone.record.text(),
      Object.fromEntries(phone.held),
    ]).toEqual([NONE, false, null, STAYING]);
  },
);

test.each(PLACES)(
  "what is kept %s goes when another pairing is saved, which finds none of it even before it is removed",
  async (place) => {
    const phone = await phoneOn(place);
    expect(phone.kept.pairs(NEW)).toEqual({ kind: "written" });
    expect(await foundOf(phone, NEW.device)).toEqual({
      written: 0,
      file: false,
    });
    expect(await phone.kept.cleans(cleared)).toEqual({ kind: "done" });
    expect(left(phone)).toEqual(NONE);
  },
);

test("what a pairing let go still writes is not kept, and the next one keeps its own", async () => {
  const phone = await phoneOn();
  const old = phone.kept.of(phone.pairing);
  phone.kept.pairs(NEW);
  old.stashes(stashKey(MOSS)).write("late");
  await old.sends.keep(FILM, A_FILE);
  await phone.kept.cleans(cleared);
  expect([left(phone), old.stashes(stashKey(MOSS)).read()]).toEqual([
    NONE,
    null,
  ]);
  const { stashes, sends } = phone.kept.of(NEW);
  for (const key of WRITTEN) stashes(key).write(key);
  await sends.keep(FILM, A_FILE);
  await phone.kept.cleans(cleared);
  expect(await foundOf(phone, NEW.device)).toEqual(ALL);
});

const recordOver = (record: Keep, change: Partial<Keep>): Keep => ({
  ...record,
  ...change,
});

const closed = (): never => {
  throw new Error("the storage is closed");
};

type Failing = (ports: KeptPorts) => Partial<KeptPorts>;

const FAILURES: Readonly<Record<string, Failing>> = {
  "its record cannot be read": ({ record }) => ({
    record: recordOver(record, { read: closed }),
  }),
  "its record reads as missing": ({ record }) => ({
    record: recordOver(record, { read: () => null }),
  }),
  "its record reads as something else": ({ record }) => ({
    record: recordOver(record, { read: () => "not a pairing" }),
  }),
  "no record can be written": ({ record }) => ({
    record: recordOver(record, {
      write: () => ({ kind: "refused", why: "full" }),
    }),
  }),
  "the storage cannot be read": ({ local }) => ({
    local: {
      length: local.length,
      key: (at) => local.key(at),
      getItem: closed,
      setItem: (key, text) => local.setItem(key, text),
      removeItem: (key) => local.removeItem(key),
    },
  }),
  "the storage lets nothing go": ({ local }) => ({
    local: {
      length: local.length,
      key: (at) => local.key(at),
      getItem: (key) => local.getItem(key),
      setItem: closed,
      removeItem: closed,
    },
  }),
  "the databases refuse": () => ({
    swept: async () => closed(),
  }),
  "the databases never answer": () => ({
    swept: () => new Promise(() => {}),
  }),
};

test.each(
  Object.keys(FAILURES).flatMap((why) => PLACES.map((at) => [why, at])),
)(
  "a pairing in use loses nothing when %s, kept %s, whatever is read, cleaned or left at that start",
  async (why, place) => {
    const phone = await phoneOn(place as (typeof PLACES)[number]);
    const kept = await started({
      ...phone.ports,
      ...FAILURES[why!]!(phone.ports),
    });
    const pairing = kept.pairing();
    if (pairing !== null) {
      const { stashes, sends } = kept.of(pairing);
      const files = (() => {
        try {
          return stashes(sendsOpenKey("window")).read() === null ? [] : [FILM];
        } catch {
          return [];
        }
      })();
      await sends.dropAllBut(new Set(files));
    }
    const cleaning = kept.cleans(refusing);
    phone.clock.advance(60_000);
    await cleaning;
    expect(await foundOf(phone, OLD.device)).toEqual(ALL);
  },
);

test("a new pairing that cannot be saved changes nothing", async () => {
  const phone = await phoneOn();
  const kept = await started({
    ...phone.ports,
    record: recordOver(phone.record, {
      write: () => ({ kind: "refused", why: "full" }),
    }),
  });
  const pairing = kept.pairing()!;
  expect(kept.pairs(NEW)).toEqual({ kind: "refused", why: "full" });
  await kept.cleans(cleared);
  expect([
    kept.pairing(),
    kept.of(pairing).stashes(stashKey(MOSS)).read(),
    await foundOf(phone, OLD.device),
  ]).toEqual([pairing, stashKey(MOSS), ALL]);
});

test("a start tells a pairing it could not read, or whose record is missing beside its things, from a phone that has none", async () => {
  const phone = await phoneOn();
  const startOver = (record: Keep) => started({ ...phone.ports, record });
  const unread = await startOver(recordOver(phone.record, { read: closed }));
  const missing = await startOver(
    recordOver(phone.record, { read: () => null }),
  );
  const none = await started(phoneStorage(memoryKeep(), STAYING).ports);
  expect([
    [unread.first, unread.hasNone()],
    [missing.first, missing.hasNone()],
    [none.first, none.hasNone()],
  ]).toEqual([
    [{ kind: "unread", why: "the storage is closed" }, false],
    [{ kind: "unread", why: "its record is missing" }, false],
    [{ kind: "none" }, true],
  ]);
});

test.each(["the databases refuse", "the databases never answer"])(
  "when %s, a clean-up is not said to be done, a new pairing keeps its things meanwhile, and the next start removes only what is left of the old one",
  async (why) => {
    const phone = await phoneOn();
    const kept = await started({
      ...phone.ports,
      ...FAILURES[why]!(phone.ports),
    });
    kept.pairs(NEW);
    const cleaning = kept.cleans(cleared);
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    phone.clock.advance(10_000);
    expect([(await cleaning).kind, kept.owes()]).toEqual(["refused", true]);
    const { stashes, sends } = kept.of(NEW);
    for (const key of WRITTEN) stashes(key).write(key);
    await sends.keep(UploadId.spelled("mine"), A_FILE);
    await sends.keep(FILM, A_FILE);
    expect(phone.files.size).toBe(3);
    const next = await started(phone.ports);
    expect([next.owes(), await next.cleans(cleared)]).toEqual([
      true,
      { kind: "done" },
    ]);
    expect([
      next.owes(),
      phone.files.size,
      await foundOf(phone, NEW.device),
    ]).toEqual([false, 2, ALL]);
  },
);

test("a clean-up that never ends holds up no later one, and ending late takes nothing of the pairing that is on the phone by then", async () => {
  const phone = await phoneOn();
  let hangs = true;
  let late = (): Promise<void> => Promise.resolve();
  const kept = await started({
    ...phone.ports,
    swept: (goes) => {
      if (!hangs) return phone.ports.swept(goes);
      late = () => phone.ports.swept(goes);
      return new Promise(() => {});
    },
  });
  const cleaning = kept.cleans(cleared);
  phone.clock.advance(10_000);
  expect((await cleaning).kind).toBe("refused");
  hangs = false;
  kept.pairs(NEW);
  expect(await kept.cleans(cleared)).toEqual({ kind: "done" });
  const { stashes, sends } = kept.of(NEW);
  for (const key of WRITTEN) stashes(key).write(key);
  await sends.keep(FILM, A_FILE);
  await late();
  expect(await foundOf(phone, NEW.device)).toEqual(ALL);
});

test("a pairing forgotten as the app ends is cleaned at the next start, and one that was not is not", async () => {
  const phone = await phoneOn();
  phone.kept.forgets();
  const next = await started(phone.ports);
  expect([next.pairing(), next.hasNone(), next.owesNative()]).toEqual([
    null,
    true,
    true,
  ]);
  expect(await next.cleans(cleared)).toEqual({ kind: "done" });
  expect([left(phone), phone.record.text()]).toEqual([NONE, null]);
  const other = await phoneOn();
  await (await started(other.ports)).cleans(cleared);
  expect(await foundOf(other, OLD.device)).toEqual(ALL);
});

test("the phone's own side is asked to clear for a new pairing until it has, also over a restart, and never again after", async () => {
  const phone = await phoneOn();
  let asks = 0;
  const asked = (answer: () => Promise<Asked>) => () => {
    asks += 1;
    return answer();
  };
  phone.kept.pairs(NEW);
  expect(await phone.kept.cleans(asked(refusing))).toEqual({
    kind: "refused",
    why: "not now",
  });
  const next = await started(phone.ports);
  expect([next.owesNative(), next.pairing()?.device]).toEqual([true, "d-new"]);
  await next.cleans(asked(cleared));
  const after = await started(phone.ports);
  await after.cleans(asked(cleared));
  expect([next.owesNative(), after.owesNative(), asks]).toEqual([
    false,
    false,
    2,
  ]);
});

test("a computer that no longer knows its pairing lets go of that one alone, never of a newer one", async () => {
  const phone = await phoneOn();
  phone.kept.pairs(NEW);
  const { stashes, sends } = phone.kept.of(NEW);
  for (const key of WRITTEN) stashes(key).write(key);
  await sends.keep(FILM, A_FILE);
  phone.kept.unpaired(phone.pairing);
  await phone.kept.cleans(cleared);
  expect([
    phone.kept.pairing(),
    await foundOf(phone, NEW.device),
    phone.files.size,
  ]).toEqual([NEW, ALL, 1]);
  phone.kept.unpaired(NEW);
  await phone.kept.cleans(cleared);
  expect([
    phone.kept.pairing(),
    left(phone),
    phone.kept.of(NEW).stashes(stashKey(MOSS)).read(),
  ]).toEqual([NEW, NONE, null]);
});

test("what a pairing last saw is let go with it, and what another saw is never shown", async () => {
  const phone = await phoneOn();
  const seen = memoryLast({ device: "d-old", at: 1, data: fixture() });
  const kept = await openedOnPhone(phone.ports, async () => seen);
  expect(kept.of(kept.pairing()!).last.held()?.device).toBe("d-old");
  kept.forgets();
  const others = memoryLast({ device: "d-another", at: 1, data: fixture() });
  await openedOnPhone((await phoneOn()).ports, async () => others);
  expect([seen.held(), others.held()]).toEqual([null, null]);
});

test("a design that was starting is not remembered for the next pairing", async () => {
  const phone = await phoneOn();
  const on = { board: MOSS, region: "canvas" } as never;
  const start = (pairing: Pairing) =>
    phone.kept.of(pairing).starts.start(phone.clock, on, "a mark");
  await start(phone.pairing).starting();
  phone.kept.pairs(NEW);
  expect(start(NEW).stoppedLastTime()).toBe(false);
  await phone.kept.cleans(cleared);
  expect(left(phone)).toEqual(NONE);
});

const SOURCES = fileURLToPath(new URL("../..", import.meta.url));

const sources = async (): Promise<ReadonlyMap<string, string>> =>
  new Map(
    await Promise.all(
      [...new Bun.Glob("{src,public}/**/*.{ts,tsx,js}").scanSync(SOURCES)]
        .filter((file) => !/\.test\.tsx?$/.test(file))
        .map(
          async (file) =>
            [file, await Bun.file(`${SOURCES}/${file}`).text()] as const,
        ),
    ),
  );

/** Names of the page that nothing on a phone is kept under. */
const NOT_KEPT_ON_A_PHONE: Readonly<Record<string, string>> = {
  "tend.sending": "a lock",
  "tend.open": "a lock",
  "tend.canvas.seen": "kept on the computer",
  "tend.overlay.asked": "only the Mac's overlay",
  "tend.overlay.cards.read": "only the Mac's overlay",
  "tend.overlay.cards.skipped": "only the Mac's overlay",
  "tend.notifications.blocked": "only the Mac's window",
};

const spelledIn = (source: string): readonly string[] =>
  [...source.matchAll(/["'`](tend\.[a-zA-Z.]+)/g)].map(([, name]) =>
    name!.replace(/\.$/, ""),
  );

const isListed = (name: string): boolean =>
  KEPT_HERE.some((one) => name === one.name || name.startsWith(`${one.name}.`));

test("every name the page keeps something under is in the list of what goes with a pairing and what stays", async () => {
  const names = new Set(
    [...(await sources()).values()].flatMap((source) => spelledIn(source)),
  );
  expect(
    [...names].filter(
      (name) => !isListed(name) && !(name in NOT_KEPT_ON_A_PHONE),
    ),
  ).toEqual([]);
  const spelled = [...names];
  expect(
    [...KEPT_HERE.map(({ name }) => name), ...Object.keys(NOT_KEPT_ON_A_PHONE)]
      .filter((name) => !spelled.includes(name))
      .filter((name) => !spelled.some((one) => one.startsWith(`${name}.`))),
  ).toEqual([]);
});

test("only the page's start reaches for a storage, so none is used that letting a pairing go does not empty", async () => {
  const STORAGE =
    /\b(?:localStorage|sessionStorage|indexedDB|cookieStore)\b(?!")|\bcaches\.|document\.cookie|\.getDirectory\(/;
  const reaching = [...(await sources())]
    .filter(([, source]) => STORAGE.test(source))
    .map(([file]) => file);
  expect(reaching.sort()).toEqual(["public/first-look.js", "src/main.tsx"]);
});
