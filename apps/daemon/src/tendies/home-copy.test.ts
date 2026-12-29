import { describe, expect, test } from "bun:test";

import {
  RoleId,
  TendyId,
  type Json,
  type MachineEntry,
  type MachineReach,
  type Unreached,
} from "../../../../packages/protocol/src/index";
import type { RosterEntry } from "../../../../packages/tend/src/ports";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import type { Files, MachineId } from "../../../../packages/world/src/index";
import { HOME_PART } from "../settings/index";
import {
  restoreDroppedToolkits,
  tellKeptToolkits,
} from "../settings/kept-toolkits";
import { openWriter } from "../state/index";
import { drawsKey } from "../draws/index";
import { transcript, WHOLES_BYTES } from "../turns/transcript";
import { NOTHING_HELD, readHeld, writeHeld } from "../turns/held";
import type { Delivery } from "../turns/index";
import {
  asideFolderOf,
  homeCopy,
  PAGE_FILES_LACKING,
  type Copy,
  type HomeCopy,
} from "./home-copy";
import type { HomeHeld } from "./index";
import type { Homes } from "./home-rule";

const keepDropped = async (
  telling: Parameters<typeof tellKeptToolkits>[0],
): Promise<void> => {
  await restoreDroppedToolkits(telling.writer);
  await tellKeptToolkits(telling);
};

const STATE = "/loft/tend/state";

const FERN = TendyId.spelled("t-fern");

const copyAt = (revision: string, words: string, epoch: number): Copy => ({
  revision,
  home: {
    gardens: [],
    record: { id: FERN, name: "Fern" },
    from: "the shed",
    at: { epoch, by: epoch === 0 ? "" : "the loft", generation: 3 },
    parts: [{ key: `boards/${FERN}`, value: { said: words } }],
    files: [{ path: "rows.jsonl", bytes: btoa(words) }],
    pages: [],
    secrets: [],
  },
});

const benchOn = async (
  files: Files,
  held: HomeHeld | null = null,
  homes: Homes = {},
) => {
  const world = fakeWorld(FAKE_START);
  const opened = await openWriter(
    { ...world.world, files },
    STATE,
    "the copy bench",
  );
  if (opened.kind !== "opened") throw new Error("the copy bench did not open");
  const copy = homeCopy({
    machine: "the loft",
    roster: {
      homeMoving: () => null,
      homeHeld: () => held,
      homes: () => homes,
      root: () => null,
    },
    entries: () => [],
    writer: opened.writer,
    asks: () => null,
    files,
    clock: world.world.clock,
    conversations: "/loft/tend/conversations",
    pages: "/loft/tend/pages",
    state: STATE,
    secrets: () => [],
    drain: async () => {},
  });
  return { copy, writer: opened.writer };
};

test("a pending upgrade notice follows Home without restoring roles removed before the move", async () => {
  const source = await benchOn(fakeWorld(FAKE_START).files);
  const target = await benchOn(fakeWorld(FAKE_START).files);
  const root = () => FERN;
  const settings = { "tunnels.script": "tunnel", "roles.carry": [] };
  await source.writer.commit(() => new Map([[HOME_PART, settings]]));
  await expect(
    keepDropped({
      writer: source.writer,
      root,
      tell: async () => {
        throw new Error("offline");
      },
    }),
  ).rejects.toThrow("offline");
  await source.writer.commit(() => new Map([[HOME_PART, settings]]));
  await target.writer.commit(
    () =>
      new Map(
        source.copy
          .keysOf(FERN)
          .map((key) => [key, source.writer.doc().part(key)]),
      ),
  );
  const notices: string[] = [];
  await keepDropped({
    writer: target.writer,
    root,
    tell: async (_, words) => void notices.push(words),
  });
  expect(target.writer.doc().part(HOME_PART)).toEqual(settings);
  expect(notices).toHaveLength(1);
});

const writesCounted = (files: Files, written: string[]): Files => ({
  ...files,
  writeDurable: async (path, bytes) => {
    written.push(path);
    await files.writeDurable(path, bytes);
  },
});

test("a kept copy reads back whole, survives a power cut, and the same revision kept twice is written once", async () => {
  const world = fakeWorld(FAKE_START);
  const written: string[] = [];
  const { copy } = await benchOn(writesCounted(world.files, written));
  const first = copyAt("r1", "hello", 0);
  const acks = [
    await copy.keep(first, "the shed"),
    await copy.keep(first, "the shed"),
  ];
  world.files.cut();
  expect([acks, written.length, await copy.read()]).toEqual([
    ["r1", "r1"],
    1,
    first,
  ]);
});

test("what waits for Home leaves this machine without what the person's screen showed, since the apps they allowed do not move with it", async () => {
  const world = fakeWorld(FAKE_START);
  const at = { epoch: 0, by: "", generation: 3 };
  const { copy } = await benchOn(world.files, {
    tendy: FERN,
    record: { id: FERN },
    at,
    gardens: [],
  });
  const seen = { app: "Terminal", title: "Build failed", text: "error" };
  const said = (words: string, over: Partial<Delivery>): Delivery => ({
    by: { kind: "person" },
    words,
    kind: "words",
    id: null,
    goes: "now",
    files: [],
    pointed: [],
    letter: null,
    pressed: null,
    from: "here",
    seen: null,
    ...over,
  });
  const here = "/loft/tend/conversations/t-fern/held.json";
  await world.files.createDirAll("/loft/tend/conversations/t-fern");
  await writeHeld(world.files, here, {
    ...NOTHING_HELD,
    words: [
      said("water the ferns", {}),
      said("why? beside Build failed", {
        letter: { words: "why?", about: { kind: "nothing" } },
        seen,
      }),
      said("screen Build failed", {
        by: { kind: "tend" },
        kind: "mail",
        seen,
      }),
    ],
  });
  const sent = await copy.payloadOf(at);
  const bytes = Buffer.from(sent!.files[0]!.bytes, "base64");
  await world.files.writePrivate("/there.json", bytes);
  const there = await readHeld(world.files, "/there.json");
  const wordsOf = (read: typeof there) =>
    read.kind === "read" ? read.held.words.map((one) => one.words) : null;
  expect(wordsOf(there)).toEqual(["water the ferns", "why?"]);
  expect(bytes.toString()).not.toContain("Build failed");
  expect(wordsOf(await readHeld(world.files, here))).toHaveLength(3);
});

test("a keep cut off by a power cut leaves the copy kept before it whole", async () => {
  const world = fakeWorld(FAKE_START);
  let cutting = false;
  const files: Files = {
    ...world.files,
    writeDurable: async (path, bytes) => {
      if (cutting) throw new Error("the power went out");
      await world.files.writeDurable(path, bytes);
    },
  };
  const { copy } = await benchOn(files);
  const first = copyAt("r1", "hello", 0);
  await copy.keep(first, "the shed");
  cutting = true;
  const cut = await copy.keep(copyAt("r2", "hello again", 0), "the shed").then(
    () => "kept",
    () => "cut",
  );
  expect([cut, await copy.read()]).toEqual(["cut", first]);
});

test("a kept copy never enters the state document, and the state opens again without it", async () => {
  const world = fakeWorld(FAKE_START);
  const { copy, writer } = await benchOn(world.files);
  await copy.keep(copyAt("r1", "hello", 0), "the shed");
  const keys = writer.doc().keys();
  await writer.close();
  const again = await openWriter(world.world, STATE, "the copy bench again");
  expect([
    keys,
    again.kind === "opened" ? again.writer.doc().keys() : again.kind,
  ]).toEqual([[], []]);
});

test("nothing kept reads as no copy, and what does not read as a copy is refused", async () => {
  const world = fakeWorld(FAKE_START);
  const { copy } = await benchOn(world.files);
  const refused = await copy.keep({ revision: "r1" }, "the shed").then(
    () => "kept",
    () => "refused",
  );
  expect([await copy.read(), refused]).toEqual([null, "refused"]);
});

test("a recovery copy keeps both stored choices, without translating them for a peer", async () => {
  const { files } = fakeWorld(FAKE_START);
  const { copy, writer } = await benchOn(files);
  const value = { listeners: "off", automations: "on" };
  await writer.commit(() => new Map([[HOME_PART, value]]));
  const at = copyAt("r1", "", 1).home.at;
  await copy.setAside(FERN, at, []);
  const bytes = await files.read(`${STATE}/${asideFolderOf(at)}/parts.json`);
  expect(JSON.parse(new TextDecoder().decode(bytes))).toContainEqual({
    key: HOME_PART,
    value,
  });
  await writer.close();
});

test("what is set aside stays under the folder for set-aside conversations, whatever name the claim carries", async () => {
  const world = fakeWorld(FAKE_START);
  const written: string[] = [];
  await world.files.writePrivate(
    "/loft/tend/conversations/t-fern/rows.jsonl",
    new TextEncoder().encode("hello"),
  );
  const { copy } = await benchOn(writesCounted(world.files, written));
  await copy.setAside(
    FERN,
    { epoch: 1, by: "../../../out", generation: 4 },
    [],
  );
  expect([
    written.length,
    written.every(
      (path) => path.startsWith(`${STATE}/home-aside/`) && !path.includes(".."),
    ),
  ]).toEqual([2, true]);
});

test("Home on a machine that is down is unreached here, its gardens on this machine here and the others faint, and Move Home here is offered once a copy is kept; a machine still dialing, a connected one, or Home here is not unreached", async () => {
  const world = fakeWorld(FAKE_START);
  const opened = await openWriter(
    { ...world.world, files: world.files },
    STATE,
    "the reach bench",
  );
  if (opened.kind !== "opened") throw new Error("the reach bench did not open");
  const entryOf = (
    id: string,
    name: string,
    parent: TendyId | null,
    machine: string,
  ): RosterEntry => ({
    id: TendyId.spelled(id),
    name,
    role: RoleId.spelled("builder"),
    parent,
    machine: machine as MachineId,
    worktree: null,
    state: { kind: "idle" },
    helping: null,
    reach: "all",
    kept: { kind: "none" },
    turns: 0,
    result: null,
    runsOn: null,
    snooze: { kind: "awake" },
    owing: "nothing",
    generation: 0,
    stall: null,
  });
  const benchWith = (homeOn: string) =>
    homeCopy({
      machine: "the loft",
      roster: {
        homeMoving: () => null,
        homeHeld: () => null,
        homes: () => ({}),
        root: () => FERN,
      },
      entries: () => [
        entryOf("t-fern", "Fern", null, homeOn),
        entryOf("t-moss", "Moss", FERN, "the loft"),
        entryOf("t-sorrel", "Sorrel", FERN, "the shed"),
      ],
      writer: opened.writer,
      asks: () => null,
      files: world.files,
      clock: world.world.clock,
      conversations: "/loft/tend/conversations",
      pages: "/loft/tend/pages",
      state: STATE,
      secrets: () => [],
      drain: async () => {},
    });
  const shedIs = (reach: MachineReach): readonly MachineEntry[] => [
    {
      kind: "notConnected",
      machine: "the shed",
      lastConnected: null,
      reach,
      redials: true,
    },
  ];
  const DOWN: MachineReach = {
    kind: "down",
    since: new Date(FAKE_START).toISOString(),
    cause: "no route",
    alerting: false,
  };
  const seen = (unreached: Unreached | null) =>
    unreached === null
      ? null
      : {
          on: unreached.on,
          gardens: unreached.gardens.map((one) => `${one.name} ${one.stands}`),
          movable: unreached.movable,
        };
  const copy = benchWith("the shed");
  const before = seen(copy.unreached(shedIs(DOWN)));
  await copy.keep(copyAt("r1", "hello", 0), "the shed");
  const kept = seen(copy.unreached(shedIs(DOWN)));
  const others = [
    copy.unreached(shedIs({ kind: "trying" })),
    copy.unreached([{ kind: "connected", machine: "the shed" }]),
    benchWith("the loft").unreached(shedIs(DOWN)),
  ];
  expect([before, kept, others]).toEqual([
    { on: "the shed", gardens: ["Moss here", "Sorrel faint"], movable: false },
    { on: "the shed", gardens: ["Moss here", "Sorrel faint"], movable: true },
    [null, null, null],
  ]);
});

test("a copy from an older claim that arrives after a newer one is not kept over it", async () => {
  const world = fakeWorld(FAKE_START);
  const { copy } = await benchOn(world.files);
  const newer = copyAt("r2", "claimed", 1);
  await copy.keep(newer, "the shed");
  const answered = await copy.keep(copyAt("r1", "stale", 0), "the shed");
  expect([answered, await copy.read()]).toEqual(["r2", newer]);
});

test("while Home is cut off, its conversation and pages are read from the copy kept here; its draft is not, as a copy cannot say what Home keeps now; another Tendy and a read the copy does not hold answer nothing, and a copy whose files climb out of its folder is refused, leaving the one before", async () => {
  const world = fakeWorld(FAKE_START);
  const written = transcript(
    world.files,
    world.world.clock,
    "/shed/conversations/t-fern/rows.ndjson",
    WHOLES_BYTES,
  );
  await written.append([
    {
      kind: "person",
      words: "plant the beans",
      id: null,
      files: [],
      pointed: [],
      how: { kind: "typed", from: "here" },
    },
  ]);
  const rows = btoa(
    String.fromCharCode(
      ...(await world.files.read("/shed/conversations/t-fern/rows.ndjson")),
    ),
  );
  const board = {
    revision: 2,
    draws: [],
    pages: [
      {
        page: "notes",
        body: { kind: "markdown", markdown: "beans by the fence" },
        revision: 3,
      },
    ],
  };
  const sent = (files: Copy["home"]["files"]): Copy => ({
    revision: `r-${files.length}`,
    home: {
      ...copyAt("r", "", 0).home,
      parts: [{ key: drawsKey(FERN), value: board }],
      files,
    },
  });
  const { copy } = await benchOn(world.files);
  const read = copy.reads;
  const nothing = await read("tendies.transcript", { tendy: FERN, at: null });
  await copy.keep(
    sent([
      { path: "rows.ndjson", bytes: rows },
      { path: "draft.txt", bytes: btoa("water at dusk") },
    ]),
    "the shed",
  );
  const page = await read("tendies.transcript", { tendy: FERN, at: null });
  const words =
    page?.kind === "read"
      ? (
          page.answer as {
            readonly rows: readonly {
              readonly row: { readonly kind: string; readonly words?: string };
            }[];
          }
        ).rows.map((one) => one.row.words)
      : page;
  const answers = [
    await read("tendies.draft", { tendy: FERN }),
    await read("boards.page", { tendy: FERN, page: "notes" }),
    (await read("boards.page", { tendy: FERN, page: "gone" }))?.kind,
    await read("tendies.above", { tendy: FERN, at: null }),
    await read("tendies.find", { tendy: FERN, words: "beans" }),
  ];
  const others = [
    await read("tendies.transcript", {
      tendy: TendyId.spelled("t-moss"),
      at: null,
    }),
    await read("tendies.state", { tendy: FERN }),
  ];
  const climbed = await copy
    .keep(sent([{ path: "../../escape", bytes: btoa("no") }]), "the shed")
    .then(
      () => "kept",
      () => "refused",
    );
  const still = await read("boards.page", { tendy: FERN, page: "notes" });
  expect([nothing, words]).toEqual([null, ["plant the beans"]]);
  expect(answers).toEqual([
    null,
    {
      kind: "read",
      answer: {
        revision: 3,
        body: { kind: "markdown", markdown: "beans by the fence" },
      },
    },
    "refused",
    { kind: "read", answer: { kind: "none" } },
    { kind: "read", answer: { found: [{ tendy: FERN, rows: [0] }], near: [] } },
  ]);
  expect([
    others,
    climbed,
    still?.kind,
    await world.files.kind("/loft/escape").then((one) => one.kind),
  ]).toEqual([[null, null], "refused", "read", "missing"]);
});

const noted = (revision: string, words: string): Copy => ({
  revision,
  home: {
    ...copyAt(revision, "", 0).home,
    parts: [
      {
        key: drawsKey(FERN),
        value: {
          revision: 1,
          draws: [],
          pages: [
            {
              page: "notes",
              body: { kind: "markdown", markdown: words },
              revision: 1,
            },
          ],
        },
      },
    ],
  },
});

const noteOf = async (copy: HomeCopy): Promise<unknown> => {
  const read = await copy.reads("boards.page", { tendy: FERN, page: "notes" });
  if (read?.kind !== "read") return read;
  const { body } = read.answer as {
    readonly body: { readonly markdown: string };
  };
  return { kind: "read", answer: body.markdown };
};

test("a read while a copy is being kept is answered from that copy, also when it is the first", async () => {
  const world = fakeWorld(FAKE_START);
  let held = Promise.withResolvers<void>();
  let written = Promise.withResolvers<void>();
  held.resolve();
  const { copy } = await benchOn({
    ...world.files,
    flushFolder: async (folder) => {
      written.resolve();
      await held.promise;
      await world.files.flushFolder(folder);
    },
  });
  for (const [revision, draft] of [
    ["r-1", "water at dusk"],
    ["r-2", "water at dawn"],
  ] as const) {
    held = Promise.withResolvers();
    written = Promise.withResolvers();
    const keeping = copy.keep(noted(revision, draft), "the shed");
    await written.promise;
    const reading = noteOf(copy);
    held.resolve();
    expect(await keeping).toBe(revision);
    expect(await reading).toEqual({ kind: "read", answer: draft });
  }
});

test("a copy whose file is gone answers nothing, and the same copy kept again is read", async () => {
  const world = fakeWorld(FAKE_START);
  const { copy } = await benchOn(world.files);
  const kept = noted("r-1", "water at dusk");
  await copy.keep(kept, "the shed");
  await world.files.remove(`${STATE}/home-copy.json`);
  expect(await noteOf(copy)).toBeNull();
  await copy.keep(kept, "the shed");
  expect(await noteOf(copy)).toEqual({
    kind: "read",
    answer: "water at dusk",
  });
});

test("copies that come one after another never leave a read without an answer", async () => {
  const { copy } = await benchOn(fakeWorld(FAKE_START).files);
  await copy.keep(noted("r-0", "0"), "the shed");
  const reads: Promise<unknown>[] = [];
  const keeps: Promise<string>[] = [];
  for (let n = 1; n <= 40; n += 1) {
    keeps.push(copy.keep(noted(`r-${n}`, String(n)), "the shed"));
    reads.push(noteOf(copy));
  }
  await Promise.all(keeps);
  expect(await Promise.all(reads)).toEqual(
    reads.map((_, n) => ({ kind: "read", answer: String(n + 1) })),
  );
});

test("a newer copy is read from its own folder and the older one's folder is cleared, and a copy naming no Home is refused and never offered to move", async () => {
  const world = fakeWorld(FAKE_START);
  const { copy } = await benchOn(world.files);
  await copy.keep(noted("r1", "sow"), "the shed");
  const first = await noteOf(copy);
  await copy.keep(
    {
      ...noted("r2", "reap"),
      home: {
        ...noted("r2", "reap").home,
        at: { epoch: 1, by: "the loft", generation: 3 },
      },
    },
    "the shed",
  );
  const second = await noteOf(copy);
  const folders = (await world.files.list(`${STATE}/home-copy`)).length;
  const nameless = await copy
    .keep(
      {
        ...noted("r3", "x"),
        home: { ...noted("r3", "x").home, record: { name: "Fern" } },
      },
      "the shed",
    )
    .then(
      () => "kept",
      () => "refused",
    );
  expect([first, second, folders, nameless]).toEqual([
    { kind: "read", answer: "sow" },
    { kind: "read", answer: "reap" },
    1,
    "refused",
  ]);
});

test("a page Home drew from a file travels with Home: what is sent carries the kept file, and the copy answers its pieces while Home is cut off", async () => {
  const mock = "<!doctype html><title>Juniper</title><nav>Juniper</nav>";
  const hash = new Bun.CryptoHasher("sha256").update(mock).digest("hex");
  const board = {
    revision: 1,
    draws: [],
    pages: [
      {
        page: "sidebar",
        body: {
          kind: "file",
          name: "sidebar.html",
          hash,
          bytes: mock.length,
          width: 1280,
          height: 800,
        },
        revision: 1,
      },
    ],
  };
  const at = { epoch: 4, by: "the loft", generation: 1 };
  const shed = fakeWorld(FAKE_START);
  await shed.files.createDirAll("/loft/tend/pages");
  await shed.files.writeAtomic(
    `/loft/tend/pages/${hash}.html`,
    new TextEncoder().encode(mock),
  );
  const source = await benchOn(shed.files, {
    tendy: FERN,
    at,
    record: { id: FERN, name: "Fern" },
    gardens: [],
  });
  await source.writer.commit(() => new Map([[drawsKey(FERN), board]]));
  const payload = await source.copy.payloadOf(at);

  const loft = fakeWorld(FAKE_START);
  const { copy } = await benchOn(loft.files);
  await copy.keep({ revision: "r-pages", home: payload! }, "the loft");
  const piece = await copy.reads("boards.pageFile", {
    tendy: FERN,
    page: "sidebar",
    hash,
    at: 0,
  });
  const stale = await copy.reads("boards.pageFile", {
    tendy: FERN,
    page: "sidebar",
    hash: "b".repeat(64),
    at: 0,
  });
  const forged = await copy
    .keep(
      {
        revision: "r-forged",
        home: {
          ...payload!,
          pages: [{ path: `${hash}.html`, bytes: btoa("<p>forged</p>") }],
        },
      },
      "the loft",
    )
    .then(
      () => "kept",
      () => "refused",
    );
  const planted = await copy
    .keep(
      {
        revision: "r-planted",
        home: {
          ...payload!,
          pages: [{ path: "../escape", bytes: btoa("no") }],
        },
      },
      "the loft",
    )
    .then(
      () => "kept",
      () => "refused",
    );

  expect(payload?.pages).toEqual([
    { path: `${hash}.html`, bytes: Buffer.from(mock).toString("base64") },
  ]);
  expect(piece).toEqual({
    kind: "read",
    answer: { data: Buffer.from(mock).toString("base64"), total: mock.length },
  });
  expect([stale?.kind, forged, planted]).toEqual([
    "refused",
    "refused",
    "refused",
  ]);
});

describe("a copy of Home sent to another machine", () => {
  const at = { epoch: 6, by: "the loft", generation: 1 };
  const mock = "<!doctype html><title>Juniper</title><nav>Juniper</nav>";
  const hash = new Bun.CryptoHasher("sha256").update(mock).digest("hex");
  const designed = {
    revision: 1,
    draws: [],
    pages: [
      {
        page: "sidebar",
        body: {
          kind: "file",
          name: "sidebar.html",
          hash,
          bytes: mock.length,
          width: 1280,
          height: 800,
        },
        revision: 1,
      },
    ],
  };
  const homeHere: Homes = {
    [FERN]: { kind: "holds", at, seen: at, mark: { kind: "rests" } },
  };

  const sender = async (withPage: boolean) => {
    const files = fakeWorld(FAKE_START).files;
    await files.createDirAll("/loft/tend/pages");
    await files.writeAtomic(
      `/loft/tend/pages/${hash}.html`,
      new TextEncoder().encode(mock),
    );
    const bench = await benchOn(
      files,
      { tendy: FERN, at, record: { id: FERN, name: "Fern" }, gardens: [] },
      homeHere,
    );
    if (withPage)
      await bench.writer.commit(() => new Map([[drawsKey(FERN), designed]]));
    return bench;
  };

  const sentPages = (input: Json): readonly unknown[] | null => {
    const home = (input as { readonly home: Readonly<Record<string, unknown>> })
      .home;
    return Object.hasOwn(home, "pages")
      ? (home.pages as readonly unknown[])
      : null;
  };

  test("leaves out the page files when Home draws none, so an older machine still reads it", async () => {
    const source = await sender(false);
    const sent: Json[] = [];
    await source.copy.send(["the shed"], async (_, input) => {
      sent.push(input);
      return null;
    });
    expect(sent.map(sentPages)).toEqual([null]);
  });

  test("sends a page file once to each machine that kept it, and the machine still answers its pieces from the copy before", async () => {
    const source = await sender(true);
    const shed = await benchOn(fakeWorld(FAKE_START).files);
    const sent: Json[] = [];
    const ask = async (_: string, input: Json): Promise<Json | null> => {
      sent.push(input);
      return shed.copy.keep(input, "the loft");
    };
    await source.copy.send(["the shed"], ask);
    await source.writer.commit(
      () => new Map([[drawsKey(FERN), { ...designed, revision: 2 }]]),
    );
    await source.copy.send(["the shed"], ask);
    const piece = await shed.copy.reads("boards.pageFile", {
      tendy: FERN,
      page: "sidebar",
      hash,
      at: 0,
    });
    expect([
      sent.length,
      ...sent.map((one) => sentPages(one)?.length ?? 0),
    ]).toEqual([2, 1, 0]);
    expect(piece).toEqual({
      kind: "read",
      answer: {
        data: Buffer.from(mock).toString("base64"),
        total: mock.length,
      },
    });
  });

  test("a machine that lacks a page file a copy left out says so, and is sent it again", async () => {
    const source = await sender(true);
    const first = await benchOn(fakeWorld(FAKE_START).files);
    const fresh = await benchOn(fakeWorld(FAKE_START).files);
    let keeper = first;
    const sent: Json[] = [];
    const answers: unknown[] = [];
    const ask = async (_: string, input: Json): Promise<Json | null> => {
      sent.push(input);
      const answer = await keeper.copy.keep(input, "the loft");
      answers.push(answer);
      return answer;
    };
    await source.copy.send(["the shed"], ask);
    keeper = fresh;
    await source.writer.commit(
      () => new Map([[drawsKey(FERN), { ...designed, revision: 2 }]]),
    );
    await source.copy.send(["the shed"], ask);
    await source.copy.send(["the shed"], ask);
    expect([
      sent.map((one) => sentPages(one)?.length ?? 0),
      answers[1],
      answers[2] === PAGE_FILES_LACKING,
    ]).toEqual([[1, 0, 1], PAGE_FILES_LACKING, false]);
  });
});
