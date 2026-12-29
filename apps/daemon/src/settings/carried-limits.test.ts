import { expect, test } from "bun:test";

import {
  SettingId,
  TendyId,
  type Json,
} from "../../../../packages/protocol/src/index";
import { SETTINGS } from "../../../../packages/tend/src/leases/kinds";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import resources from "../../../../toolkits/resources/index";
import type { Registry } from "../registry/index";
import { pulse } from "../serve/pulse";
import { openWriter, type Writer } from "../state/index";
import { tellOwnLimits } from "./carried-limits";
import { fakeSecretStore } from "./fake";
import {
  declarationsOf,
  gardenPart,
  HOME_PART,
  settingsOn,
  type GardenValue,
} from "./index";

const HOME = TendyId.spelled("t-home");
const SHED = TendyId.spelled("t-shed");
const HOUR = 3_600_000;

const ONLY_RESOURCES: Registry = {
  role: () => null,
  roles: () => [],
  toolkit: () => null,
  toolkits: () => [resources],
  tool: () => null,
  listing: () => [],
  supervising: () => [],
};

const writerOn = async (): Promise<Writer> => {
  const opened = await openWriter(
    fakeWorld(FAKE_START).world,
    "/bench/state",
    "limits",
  );
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  return opened.writer;
};

const chooses = (
  writer: Writer,
  home: Record<string, Json>,
): Promise<unknown> => writer.commit(() => new Map([[HOME_PART, home]]));

type HomeAt = "here" | "nowhere" | (() => readonly GardenValue[] | null);

/** This build starts on a machine's state, with Home here, on another machine, or not known. */
const starts = async (writer: Writer, home: HomeAt) => {
  const declared = declarationsOf(ONLY_RESOURCES, []);
  if (declared.kind !== "declared") throw new Error(declared.why);
  const opening = await settingsOn({
    writer,
    declarations: () => declared.declarations,
    above: () => [HOME],
    root: () => (home === "nowhere" ? null : HOME),
    secrets: fakeSecretStore(),
    thisMachine: SETTINGS.map(({ id }) => SettingId.spelled(id)),
    chosenElsewhere: new Map(),
    gardenAlone: [],
    onlyShrink: [],
    inUse: () => new Set(),
    hosts: (at) => at !== HOME || home === "here",
    satAt: () => false,
    sitsHere: home === "here",
    far: () => (typeof home === "function" ? home() : null),
    safety: () => "reviewing",
    touched: () => {},
    report: (what, error) => {
      throw new Error(what, { cause: error });
    },
  });
  if (opening.kind !== "opened") throw new Error(opening.why);
  const { settings } = opening;
  return {
    settings,
    listsHome: () => settings.listing([HOME])[0]!.values,
    limits: () =>
      Object.fromEntries(
        settings
          .listedHere()
          .filter((one) => one.chosen)
          .map((one) => [String(one.setting.id), one.setting.value]),
      ),
  };
};

/** Home's settings as the build before this one lists them to other machines. */
const listedBefore =
  (home: Record<string, Json>) => (): readonly GardenValue[] =>
    Object.entries({
      "databases.maxRunning": 8,
      "browsers.maxRunning": 4,
      ...home,
    }).map(([id, value]) => ({
      id: SettingId.spelled(id),
      value,
      from: Object.hasOwn(home, id)
        ? { kind: "chosen", at: HOME }
        : { kind: "default" },
      items: null,
    }));

test("where Home runs, its limits become the machine's at the first start, and Home keeps the old ones for the build before", async () => {
  const writer = await writerOn();
  const old = {
    "databases.maxRunning": 12,
    "databases.idleLimit": HOUR,
    "commands.held": true,
    "commands.maxRunning": 5,
    "models.release": "15",
  };
  await chooses(writer, old);
  const first = await starts(writer, "here");
  expect(first.limits()).toEqual({
    "resources.databases.maxRunning": 12,
    "resources.databases.idleLimit": HOUR,
    "resources.queue": true,
    "resources.commands.maxRunning": 5,
    "resources.agents.idleLimit": "15",
  });
  expect(writer.doc().part(HOME_PART)).toEqual(old);
  const { revision } = writer.doc();
  await starts(writer, "here");
  expect(writer.doc().revision).toBe(revision);
});

test("what the person chooses for the machine later stays, and only a limit changed on the build before is carried over again", async () => {
  const writer = await writerOn();
  await chooses(writer, {
    "databases.maxRunning": 12,
    "servers.maxMemoryMb": 4096,
  });
  const first = await starts(writer, "here");
  await first.settings.write(
    { kind: "machine" },
    SettingId.spelled("resources.servers.maxMemoryMb"),
    [],
    1024,
  );
  await chooses(writer, {
    "databases.maxRunning": 20,
    "servers.maxMemoryMb": 4096,
  });
  expect((await starts(writer, "here")).limits()).toEqual({
    "resources.databases.maxRunning": 20,
    "resources.servers.maxMemoryMb": 1024,
  });
});

test("a linked machine that updates before Home takes the limits Home chose, and none it did not", async () => {
  const linked = await starts(
    await writerOn(),
    listedBefore({ "browsers.maxRunning": 2 }),
  );
  expect(linked.limits()).toEqual({ "resources.browsers.maxRunning": 2 });
});

test("a linked machine that updates after Home still finds them, also through a machine between the two", async () => {
  const home = await writerOn();
  await chooses(home, { "browsers.maxRunning": 2 });
  const updated = await starts(home, "here");
  const linked = await writerOn();
  const between = await starts(linked, updated.listsHome);
  expect(between.limits()).toEqual({ "resources.browsers.maxRunning": 2 });
  expect(between.settings.listing([SHED])[0]!.values).toEqual([
    {
      id: SettingId.spelled("browsers.maxRunning"),
      value: 2,
      from: { kind: "chosen", at: HOME },
      items: null,
    },
  ]);
});

test("a machine that has not heard Home yet looks again at its next start", async () => {
  const writer = await writerOn();
  expect((await starts(writer, () => null)).limits()).toEqual({});
  expect(
    (await starts(writer, listedBefore({ "browsers.maxRunning": 2 }))).limits(),
  ).toEqual({ "resources.browsers.maxRunning": 2 });
});

test("a machine configured offline keeps its choice when it first hears Home’s older limits", async () => {
  const writer = await writerOn();
  const offline = await starts(writer, () => null);
  await offline.settings.write(
    { kind: "machine" },
    SettingId.spelled("resources.browsers.maxRunning"),
    [],
    4,
  );
  const home = listedBefore({
    "browsers.maxRunning": 2,
    "databases.maxRunning": 3,
  });
  for (const _start of ["reconnect", "restart"]) {
    expect((await starts(writer, home)).limits()).toEqual({
      "resources.browsers.maxRunning": 4,
      "resources.databases.maxRunning": 3,
    });
  }
});

test("a machine linked later starts with the defaults and keeps them", async () => {
  const writer = await writerOn();
  await starts(writer, "nowhere");
  const chosen = listedBefore({ "browsers.maxRunning": 2 });
  for (const _start of ["second", "third"])
    expect((await starts(writer, chosen)).limits()).toEqual({});
});

test("Home hears once which gardens held limits of their own, and of no other", async () => {
  const YARD = TendyId.spelled("t-yard");
  const ENDED = TendyId.spelled("t-ended");
  const writer = await writerOn();
  await chooses(writer, { "databases.maxRunning": 12 });
  const told: string[] = [];
  const tells = () =>
    tellOwnLimits(
      {
        writer,
        home: () => HOME,
        tell: async (_home, words) => void told.push(words),
        changes: pulse(),
        signal: new AbortController().signal,
      },
      "devbox",
      (garden) => ({ [SHED]: "Shed", [YARD]: "Yard" })[garden] ?? null,
    );
  await writer.commit(
    () => new Map([[gardenPart(YARD), { "servers.command": "bun dev" }]]),
  );
  await tells();
  expect(told).toEqual([]);
  await writer.commit(
    () =>
      new Map([
        [gardenPart(SHED), { "servers.maxRunning": 1 }],
        [gardenPart(ENDED), { "servers.maxRunning": 1 }],
      ]),
  );
  await tells();
  await tells();
  expect(told).toEqual([
    expect.stringContaining(
      "These gardens on devbox held limits of their own, which no longer count: Shed.",
    ),
  ]);
});

for (const local of [true, false])
  test(`a reset on an older Home clears only inherited limits on the ${local ? "local" : "linked"} machine`, async () => {
    const writer = await writerOn();
    const use = async (values: Record<string, Json>) => {
      if (local) await chooses(writer, values);
      return starts(writer, local ? "here" : listedBefore(values));
    };
    const old = { "databases.maxRunning": 12, "commands.maxRunning": 5 };
    const first = await use(old);
    await first.settings.write(
      { kind: "machine" },
      SettingId.spelled("resources.commands.maxRunning"),
      [],
      7,
    );
    expect((await use({})).limits()).toEqual({
      "resources.commands.maxRunning": 7,
    });
    expect((await use(old)).limits()).toEqual({
      "resources.commands.maxRunning": 5,
      "resources.databases.maxRunning": 12,
    });
  });
