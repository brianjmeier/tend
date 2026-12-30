import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import {
  GARDENER,
  listOf,
  RoleId,
  SettingId,
  TendyId,
  ToolkitId,
  type Answer,
  type Json,
  type RoleInfo,
  type RolesStarted,
  tendJobId,
  tendJobListed,
} from "../../../../packages/protocol/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import {
  refusesNothing,
  type SettingDecl,
  type SettingDeclaration,
} from "../../../../packages/tend/src/declare";
import {
  defineRole,
  shownWorksIn,
  type Role,
  type RoleDeclaration,
} from "../../../../packages/tend/src/role";
import {
  defineToolkit,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import { toolOf, toolkitOf } from "../../../../packages/tend/src/ids";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { loadRegistry, type Registry } from "../registry/index";
import { openWriter, type Writer } from "../state/index";
import { partKey } from "../runtime/stores";
import safetyRules from "../../../../toolkits/safety-rules/index";
import { fakeSecretStore } from "./fake";
import { startedFrom, startOf } from "../../../../packages/tend/src/starts";
import {
  carriedIn,
  gardenWrite,
  REPOSITORY,
  REPOSITORY_SETTING,
  ROLES_BOARD,
  ROLES_BOARD_SETTING,
  ROLES_CARRY,
  ROLES_CARRY_SETTING,
  keptStarts,
  keptIn,
  offeredIn,
  rolesCarriedOf,
  rolesStartedOf,
} from "./tend";
import {
  declarationsOf,
  settingsOn,
  type Declarations,
  type GardenValue,
  type SecretStore,
  type Settings,
  type SettingsOptions,
} from "./index";
import { DERIVED_PROVIDED } from "./test-support/provided";
import { restoreDroppedToolkits, tellKeptToolkits } from "./kept-toolkits";

const keepDropped = async (
  telling: Parameters<typeof tellKeptToolkits>[0],
): Promise<void> => {
  await restoreDroppedToolkits(telling.writer);
  await tellKeptToolkits(telling);
};

const DIR = "/bench/state";
const HOME = TendyId.spelled("t-home");
const OUTER = TendyId.spelled("t-outer");
const INNER = TendyId.spelled("t-inner");
const ABOVE: ReadonlyMap<TendyId, readonly TendyId[]> = new Map([
  [HOME, []],
  [OUTER, [HOME]],
  [INNER, [OUTER, HOME]],
]);

const id = (text: string): SettingId => SettingId.spelled(text);
const ZONE = id("hours.zone");
const LIMITS = id("hours.limits");
const TOKEN = id("hours.token");
const MODEL = id("builder.model");
const SAFETY = id("builder.safety");
const DEFAULTS = id("builder.defaults");

const hours = (settings: readonly SettingDeclaration[]): Toolkit =>
  defineToolkit({
    id: "hours",
    name: "Working hours",
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.zone",
        label: "Time zone",
        default: "utc",
        control: {
          kind: "select",
          options: [
            { value: "utc", words: "Utc" },
            { value: "local", words: "Local" },
          ],
        },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.limits",
        label: "Limits",
        default: { daily: 8, weekly: 40 },
        control: { kind: "json" },
        critical: null,
        refuses: refusesNothing,
      },
      ...settings,
    ],
    secrets: [{ id: "hours.token", label: "Hours sign-in" }],
    tools: {
      now: {
        says: "Tells the time",
        input: {},
        onlyReads: true,
        calledBy: "anyone",
        call: async () => done("now", 0),
      },
    },
    listens: [],
    words: {},
    publishes: {},
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

const role = (
  name: string,
  tools: RoleDeclaration["tools"],
  settings: readonly SettingDeclaration[],
): Role =>
  defineRole({
    id: name,
    tools,
    listens: [],
    skills: [],
    settings,
    secrets: [],
    board: "board.blank",
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const builder = (): Role =>
  role(
    "builder",
    ["hours.now"],
    [
      {
        shownOn: "page",
        job: "gardens",
        id: "builder.model",
        label: "Model",
        default: "small",
        control: { kind: "text", trims: false },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "builder.safety",
        label: "Safety",
        default: "reviewing",
        control: {
          kind: "select",
          options: [
            { value: "reviewing", words: "Reviewing" },
            { value: "yolo", words: "Yolo" },
          ],
        },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "builder.defaults",
        label: "New garden defaults",
        default: "blank",
        control: { kind: "text", trims: false },
        critical: null,
        refuses: refusesNothing,
      },
    ],
  );

const registryOf = (
  toolkits: readonly Toolkit[],
  roles: readonly Role[],
): Registry => {
  const byToolkit = new Map(toolkits.map((toolkit) => [toolkit.id, toolkit]));
  const byRole = new Map(roles.map((one) => [one.id, one]));
  return {
    role: (at) => byRole.get(at) ?? null,
    roles: () =>
      roles.map((one): RoleInfo => ({
        id: one.id,
        name: `The ${one.id}`,
        palette: one.palette,
        offeredFirst: one.offeredFirst,
        pickable: true,
        worksIn: shownWorksIn(one.worksIn),
      })),
    toolkit: (at) => byToolkit.get(at) ?? null,
    toolkits: () => toolkits,
    tool: (call) => byToolkit.get(toolkitOf(call))?.tools[toolOf(call)] ?? null,
    listing: () => [],
    supervising: () => [],
  };
};

const declared = (registry: Registry): Declarations => {
  const found = declarationsOf(registry, []);
  if (found.kind !== "declared")
    throw new Error(`the fixture declarations were refused: ${found.why}`);
  return found.declarations;
};

const fixture = (): Declarations =>
  declared(
    registryOf([hours([])], [role(GARDENER, ["hours.now"], []), builder()]),
  );

type Bench = {
  readonly fake: FakeWorld;
  readonly writer: Writer;
  readonly secrets: SecretStore;
  declarations: Declarations;
  readonly settings: Settings;
};

const writerOn = async (fake: FakeWorld): Promise<Writer> => {
  const opened = await openWriter(fake.world, DIR, "the settings bench");
  if (opened.kind !== "opened")
    throw new Error(`the state folder did not open: ${JSON.stringify(opened)}`);
  return opened.writer;
};

const opened = async (options: SettingsOptions): Promise<Settings> => {
  const opening = await settingsOn(options);
  if (opening.kind !== "opened")
    throw new Error(`the settings did not open: ${opening.why}`);
  return opening.settings;
};

type Across = Pick<
  SettingsOptions,
  | "hosts"
  | "satAt"
  | "sitsHere"
  | "far"
  | "farSafety"
  | "touched"
  | "chosenElsewhere"
  | "report"
  | "inUse"
  | "safety"
> &
  Partial<Pick<SettingsOptions, "onlyShrink">>;

const NOTHING_ELSEWHERE: ReadonlyMap<SettingId, string> = new Map();

const ALL_HERE: Across = {
  inUse: () => new Set(),
  hosts: () => true,
  satAt: () => false,
  sitsHere: true,
  far: () => null,
  farSafety: () => null,
  touched: () => {},
  chosenElsewhere: NOTHING_ELSEWHERE,
  report: () => {},
  safety: () => "reviewing",
};

const settingsWith = (
  writer: Writer,
  secrets: SecretStore,
  declarations: () => Declarations,
  across: Across,
): Promise<Settings> =>
  opened({
    writer,
    declarations,
    above: (garden) => ABOVE.get(garden) ?? [HOME],
    root: () => HOME,
    secrets,
    thisMachine: [DEFAULTS],
    gardenAlone: [SAFETY],
    onlyShrink: [],
    ...across,
  });

const bench = async (): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  const writer = await writerOn(fake);
  const secrets = fakeSecretStore();
  const made: { declarations: Declarations } = { declarations: fixture() };
  const settings = await settingsWith(
    writer,
    secrets,
    () => made.declarations,
    ALL_HERE,
  );
  return Object.assign(made, { fake, writer, secrets, settings });
};

const HOME_SCOPE = { kind: "home" } as const;
const MACHINE_SCOPE = { kind: "machine" } as const;
const garden = (at: TendyId) => ({ kind: "garden", garden: at }) as const;

const kindOf = (answer: Answer): string =>
  answer.kind === "refused"
    ? `refused ${answer.refusal.kind.kind}`
    : answer.kind;

const chosen = (
  settings: Settings,
  at: TendyId,
  setting: SettingId,
): Json | null => settings.read(at, setting)?.chosen ?? null;

const listing = (settings: Settings, at: TendyId, setting: SettingId) =>
  settings.listed(at, null).find((one) => one.setting.id === setting);

const docText = (writer: Writer): string =>
  JSON.stringify(
    writer
      .doc()
      .keys()
      .map((key) => [key, writer.doc().part(key)]),
  );

describe("toolkits in use", () => {
  test("a toolkit's settings are shown only while some role carries it, a value chosen before waits and comes back, and an exact read of one says to carry it", async () => {
    const carrying: { now: ReadonlySet<ToolkitId> } = { now: new Set() };
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      fixture,
      { ...ALL_HERE, inUse: () => carrying.now },
    );
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    const zone = (): Json | null =>
      settings.shown(HOME, "page", null).find((one) => one.setting.id === ZONE)
        ?.setting.value ?? null;
    const uncarried = [
      zone(),
      settings
        .shown(HOME, "page", null)
        .some((one) => one.setting.id === MODEL),
      settings.listed(HOME, null).some((one) => one.setting.id === ZONE),
      settings.uncarried(ZONE),
      settings.uncarried(MODEL),
    ];
    carrying.now = new Set([ToolkitId.spelled("hours")]);
    expect([uncarried, zone(), settings.uncarried(ZONE)]).toEqual([
      [null, true, true, "Working hours", null],
      "local",
      null,
    ]);
  });
  test("a setting a toolkit shows to agents only is left off the page's listing and kept in what agents read", async () => {
    const recipe: Toolkit = {
      ...hours([]),
      settings: [
        {
          shownOn: "agent",
          job: tendJobId("gardens"),
          id: id("hours.recipe"),
          label: "Recipe",
          default: "",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
      secrets: [],
    };
    const made = declarationsOf(
      registryOf([recipe], [role(GARDENER, ["hours.now"], [])]),
      [],
    );
    if (made.kind !== "declared") throw new Error(made.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => made.declarations,
      { ...ALL_HERE, inUse: () => new Set([ToolkitId.spelled("hours")]) },
    );
    const has = (on: "page" | "agent"): boolean =>
      settings
        .shown(HOME, on, null)
        .some((one) => one.setting.id === id("hours.recipe"));
    expect([has("page"), has("agent")]).toEqual([false, true]);
  });

  const legacyHome = async () => {
    const text = (toolkit: string): Toolkit => ({
      ...hours([]),
      id: ToolkitId.spelled(toolkit),
      name: toolkit,
      settings: [
        {
          shownOn: "page",
          job: tendJobId("gardens"),
          id: id(`${toolkit}.program`),
          label: "Program",
          default: "",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
      secrets: [],
    });
    const roles = ["builder", "fixer", "reviewer", "gardener"].map((name) =>
      role(name, [], []),
    );
    const made = declarationsOf(
      registryOf([text("databases"), text("tunnels")], roles),
      [ROLES_CARRY_SETTING],
    );
    if (made.kind !== "declared") throw new Error(made.why);
    const writer = await writerOn(fakeWorld(FAKE_START));
    const settings = await settingsWith(
      writer,
      fakeSecretStore(),
      () => made.declarations,
      ALL_HERE,
    );
    const told: string[] = [];
    const kept = {
      writer,
      root: () => HOME,
      tell: async (_home: TendyId, words: string) => void told.push(words),
    };
    await settings.write(
      garden(INNER),
      id("databases.program"),
      [],
      "supabase",
    );
    const carried = (): readonly string[] =>
      carriedIn(settings.read(HOME, ROLES_CARRY)).map(
        (one) => `${one.role} ${one.toolkit}`,
      );
    return { kept, settings, carried, told, declarations: made.declarations };
  };

  test("a setup that chose a databases or tunnels setting keeps those toolkits in Home's roles once, with a note to Home, and removing them later sticks", async () => {
    const { kept, settings, carried, told } = await legacyHome();
    await keepDropped(kept);
    const first = carried();
    await settings.write(HOME_SCOPE, ROLES_CARRY, [], []);
    await keepDropped(kept);
    expect([first, carried(), told]).toEqual([
      [
        "builder databases",
        "fixer databases",
        "reviewer databases",
        "gardener databases",
      ],
      [],
      [expect.stringContaining("Supabase databases")],
    ]);
  });

  test("a legacy Home retries a failed notice on restart without restoring a removed toolkit", async () => {
    const { kept, settings, carried, told, declarations } = await legacyHome();
    const { writer } = kept;
    await expect(
      keepDropped({
        ...kept,
        tell: async () => {
          throw new Error("mail unavailable");
        },
      }),
    ).rejects.toThrow("mail unavailable");
    expect(carried()).toEqual([
      "builder databases",
      "fixer databases",
      "reviewer databases",
      "gardener databases",
    ]);
    await settings.write(HOME_SCOPE, ROLES_CARRY, [], []);
    for (let restart = 0; restart < 2; restart++) {
      const reopened = await settingsWith(
        writer,
        fakeSecretStore(),
        () => declarations,
        ALL_HERE,
      );
      await keepDropped(kept);
      expect(carriedIn(reopened.read(HOME, ROLES_CARRY))).toEqual([]);
    }
    expect(told).toHaveLength(1);
  });

  test("a setup that chose nothing of databases or tunnels gets no pairs and no note", async () => {
    const writer = await writerOn(fakeWorld(FAKE_START));
    const told: string[] = [];
    await keepDropped({
      writer,
      root: () => HOME,
      tell: async (_home, words) => void told.push(words),
    });
    expect(told).toEqual([]);
  });
});

describe("declarations", () => {
  test("two owners declaring one id are refused, naming both", () => {
    const pr = defineToolkit({
      ...hours([]),
      jobs: [],
      id: "pr",
      settings: [
        {
          shownOn: "page",
          job: "gardens",
          id: "pr.base",
          label: "Base",
          default: "main",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
      secrets: [],
      words: {},
      publishes: {},
      skills: [],
      components: {},
    });
    const prRole = role(
      "pr",
      ["pr.now"],
      [
        {
          shownOn: "page",
          job: "gardens",
          id: "pr.base",
          label: "Base",
          default: "main",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
    );
    const found = declarationsOf(
      registryOf([pr], [role(GARDENER, [], []), prRole]),
      [],
    );
    expect(found).toEqual({
      kind: "refused",
      why: "the toolkit pr and the role pr both declare pr.base: one id has one declaration",
    });
  });

  test("an id outside its owner's name is refused, naming the owner and the id", () => {
    const sly: Toolkit = {
      ...hours([]),
      settings: [
        {
          shownOn: "page",
          job: tendJobId("gardens"),
          id: id("fence.builder"),
          label: "Fence",
          default: null,
          control: { kind: "json" },
          critical: null,
          refuses: refusesNothing,
        },
      ],
    };
    const found = declarationsOf(
      registryOf([sly], [role(GARDENER, ["hours.now"], [])]),
      [],
    );
    expect(found).toEqual({
      kind: "refused",
      why: "the toolkit hours declares fence.builder, outside its own name: name it hours or hours.<name>",
    });
  });

  test("Tend's own setting is declared beside the code's, under no owner's name, and code that declares the same id is refused naming both", async () => {
    const own: SettingDecl = {
      shownOn: "page",
      job: tendJobId("gardens"),
      id: id("gate.safety"),
      label: "Safety",
      default: "reviewing",
      control: {
        kind: "select",
        options: [
          { value: "reviewing", words: "Reviewing" },
          { value: "yolo", words: "Yolo" },
        ],
      },
      critical: null,
      refuses: refusesNothing,
    };
    const taken = declarationsOf(
      registryOf([hours([])], [role(GARDENER, ["hours.now"], [])]),
      [own],
    );
    expect(taken.kind).toBe("declared");
    const settings = await opened({
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: () =>
        (taken as { readonly declarations: Declarations }).declarations,
      above: () => [],
      root: () => HOME,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      ...ALL_HERE,
    });
    expect(
      settings
        .listed(HOME, null)
        .map((one): string => one.setting.id)
        .sort(),
    ).toEqual(["gate.safety", "hours.limits", "hours.token", "hours.zone"]);
    const gate = defineToolkit({
      ...hours([]),
      jobs: [],
      id: "gate",
      settings: [
        {
          shownOn: "page",
          job: "gardens",
          id: "gate.safety",
          label: "Mine",
          default: "yolo",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
      secrets: [],
      words: {},
      publishes: {},
      skills: [],
      components: {},
    });
    const clash = declarationsOf(
      registryOf([gate], [role(GARDENER, ["gate.now"], [])]),
      [own],
    );
    expect(clash).toEqual({
      kind: "refused",
      why: "Tend and the toolkit gate both declare gate.safety: one id has one declaration",
    });
  });

  test("each setting is listed under the words of who declares it: Tend's own under Tend, a toolkit's under its name, a role's under the role's name, never an id", async () => {
    const own: SettingDecl = {
      shownOn: "page",
      job: tendJobId("gardens"),
      id: id("gate.safety"),
      label: "Safety",
      default: "reviewing",
      control: {
        kind: "select",
        options: [
          { value: "reviewing", words: "Reviews each call" },
          { value: "yolo", words: "Lets every call through" },
        ],
      },
      critical: null,
      refuses: refusesNothing,
    };
    const found = declarationsOf(
      registryOf([hours([])], [role(GARDENER, ["hours.now"], []), builder()]),
      [own],
    );
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await opened({
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: () => found.declarations,
      above: () => [],
      root: () => HOME,
      secrets: fakeSecretStore(),
      thisMachine: [DEFAULTS],
      gardenAlone: [],
      onlyShrink: [],
      ...ALL_HERE,
    });
    expect(
      settings.listed(HOME, null).map((one) => [one.setting.id, one.heading]),
    ).toEqual([
      ["gate.safety", "Tend"],
      ["hours.zone", "Working hours"],
      ["hours.limits", "Working hours"],
      ["hours.token", "Working hours"],
      ["builder.model", "The builder"],
      ["builder.safety", "The builder"],
    ]);
    expect(settings.listed(HOME, "hours.zone")).toEqual([
      listing(settings, HOME, ZONE)!,
    ]);
    expect(settings.listed(HOME, "builder.defaults")).toEqual(
      settings.listed(HOME, null),
    );
    expect(settings.listed(HOME, "hours.token")).toEqual(
      settings.listed(HOME, null),
    );
    expect(settings.listed(HOME, "hours")).toEqual(settings.listed(HOME, null));
    expect(
      settings.listedHere().map((one) => [one.setting.id, one.heading]),
    ).toEqual([
      ["gate.safety", "Tend"],
      ["builder.defaults", "The builder"],
    ]);
  });

  test("an owner's own name and the names under it are declared", () => {
    const found = declarationsOf(
      registryOf(
        [
          hours([
            {
              shownOn: "page",
              job: "gardens",
              id: "hours",
              label: "Hours",
              default: true,
              control: { kind: "toggle" },
              critical: null,
              refuses: refusesNothing,
            },
          ]),
        ],
        [role(GARDENER, ["hours.now"], []), builder()],
      ),
      [],
    );
    expect(found.kind).toBe("declared");
  });
});

describe("a garden reads upward", () => {
  test("its own choice, else the nearest above it, else Home's, else the default, and listed says which", async () => {
    const { settings } = await bench();
    expect(settings.read(INNER, ZONE)).toEqual({
      chosen: null,
      default: "utc",
    });
    expect(listing(settings, INNER, ZONE)).toMatchObject({
      chosen: false,
      from: { kind: "default" },
      default: "utc",
      setting: { value: "utc" },
    });

    expect(kindOf(await settings.write(HOME_SCOPE, ZONE, [], "local"))).toBe(
      "done",
    );
    expect(chosen(settings, INNER, ZONE)).toBe("local");
    expect(listing(settings, INNER, ZONE)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: HOME },
    });
    expect(listing(settings, HOME, ZONE)).toMatchObject({
      chosen: true,
      from: { kind: "chosen", at: HOME },
    });

    expect(
      kindOf(await settings.write(garden(OUTER), MODEL, [], "outer-model")),
    ).toBe("done");
    expect(
      kindOf(await settings.write(HOME_SCOPE, MODEL, [], "home-model")),
    ).toBe("done");
    expect(chosen(settings, INNER, MODEL)).toBe("outer-model");
    expect(listing(settings, INNER, MODEL)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: OUTER },
      setting: { value: "outer-model" },
    });

    expect(
      kindOf(await settings.write(garden(INNER), MODEL, [], "inner-model")),
    ).toBe("done");
    expect(chosen(settings, INNER, MODEL)).toBe("inner-model");
    expect(listing(settings, INNER, MODEL)).toMatchObject({
      chosen: true,
      from: { kind: "chosen", at: INNER },
      default: "small",
    });
    expect(chosen(settings, OUTER, MODEL)).toBe("outer-model");
    expect(chosen(settings, HOME, MODEL)).toBe("home-model");
  });
});

describe("what clearing a garden's own choice gives", () => {
  test("above names the nearest garden above or Home that chose it, else the default; Home's is the default; a setting for one garden alone has nothing above it", async () => {
    const { settings } = await bench();
    await settings.write(HOME_SCOPE, MODEL, [], "home-model");
    await settings.write(garden(INNER), MODEL, [], "inner-model");
    await settings.write(HOME_SCOPE, SAFETY, [], "yolo");
    await settings.write(garden(INNER), SAFETY, [], "yolo");
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    expect(listing(settings, INNER, MODEL)).toMatchObject({
      from: { kind: "chosen", at: INNER },
      above: { kind: "chosen", at: HOME },
    });
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    expect(listing(settings, INNER, MODEL)).toMatchObject({
      from: { kind: "chosen", at: INNER },
      above: { kind: "chosen", at: OUTER },
    });
    expect(listing(settings, INNER, ZONE)).toMatchObject({
      from: { kind: "chosen", at: HOME },
      above: { kind: "chosen", at: HOME },
    });
    expect(listing(settings, HOME, ZONE)).toMatchObject({
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
    });
    expect(listing(settings, INNER, SAFETY)).toMatchObject({
      from: { kind: "chosen", at: INNER },
      above: { kind: "default" },
    });
    expect(listing(settings, INNER, LIMITS)).toMatchObject({
      from: { kind: "default" },
      above: { kind: "default" },
    });
  });

  test("aboveValue is the value a garden would take without its own: a garden above it that holds it gives its value, not the declared default; Home's is the default; a machine's own and a secret carry null", async () => {
    const { settings } = await bench();
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    await settings.write(garden(INNER), MODEL, [], "inner-model");
    await settings.write(HOME_SCOPE, MODEL, [], "home-model");
    await settings.write(MACHINE_SCOPE, DEFAULTS, [], "pr-board");
    expect([
      listing(settings, INNER, MODEL)?.aboveValue,
      listing(settings, OUTER, MODEL)?.aboveValue,
      listing(settings, HOME, MODEL)?.aboveValue,
      listing(settings, INNER, ZONE)?.aboveValue,
      listing(settings, HOME, TOKEN)?.aboveValue,
      settings.listedHere()[0]?.aboveValue,
    ]).toEqual(["outer-model", "home-model", "small", "utc", null, null]);
  });

  test("a listed setting carries why it is critical, as declared: a critical one in a garden and on the machine gives its why, one whose command Safety reviews first says so in it, and any other and a secret carry null", async () => {
    const { settings } = await bench();
    const keyed = (decl: SettingDeclaration): SettingDeclaration => ({
      ...decl,
      critical: { why: "it unlocks the shelf", runs: "never" },
    });
    const critical = declared(
      registryOf(
        [
          hours([
            keyed({
              shownOn: "page",
              job: "gardens",
              id: "hours.lock",
              label: "Lock",
              default: "shut",
              control: { kind: "text", trims: false },
              critical: null,
              refuses: refusesNothing,
            }),
          ]),
        ],
        [
          role(GARDENER, ["hours.now"], []),
          role(
            "builder",
            ["hours.now"],
            [
              {
                shownOn: "page",
                job: "gardens",
                id: "builder.lamp",
                label: "The lamp's script",
                default: "",
                control: { kind: "text", trims: true },
                critical: {
                  why: "it names the script that lights the lamp",
                  runs: "reviewed",
                },
                refuses: refusesNothing,
              },
              keyed({
                shownOn: "page",
                job: "gardens",
                id: "builder.defaults",
                label: "New garden defaults",
                default: "blank",
                control: { kind: "text", trims: false },
                critical: null,
                refuses: refusesNothing,
              }),
            ],
          ),
        ],
      ),
    );
    const locked = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => critical,
      { ...ALL_HERE, safety: (at) => (at === OUTER ? "yolo" : "reviewing") },
    );
    expect([
      listing(locked, INNER, id("hours.lock"))?.critical,
      listing(locked, INNER, id("builder.lamp"))?.critical,
      listing(locked, OUTER, id("builder.lamp"))?.critical,
      locked.listedHere()[0]?.critical,
      listing(settings, INNER, ZONE)?.critical,
      listing(settings, HOME, TOKEN)?.critical,
    ]).toEqual([
      { why: "it unlocks the shelf", runs: "never" },
      {
        why: "it names the script that lights the lamp. Tend runs it later, and Safety reviews it before it first runs",
        runs: "never",
      },
      { why: "it names the script that lights the lamp", runs: "later" },
      { why: "it unlocks the shelf", runs: "never" },
      null,
      null,
    ]);
  });
});

describe("one write path", () => {
  test("a set's was is compared inside its commit: a write queued ahead of it lands, and the set is refused in the words it names, writing nothing", async () => {
    const { settings } = await bench();
    const queued = settings.write(garden(OUTER), ZONE, [], "local");
    const set = settings.writeAll(
      garden(OUTER),
      [
        { id: LIMITS, value: { daily: 1, weekly: 2 }, was: null },
        { id: ZONE, value: "utc", was: null },
      ],
      (label) => `${label} moved`,
    );
    expect([kindOf(await queued), await set]).toEqual([
      "done",
      refused("invalid", "Time zone moved"),
    ]);
    expect([
      chosen(settings, OUTER, ZONE),
      chosen(settings, OUTER, LIMITS),
    ]).toEqual(["local", null]);
  });

  test("a path writes the place inside the setting the garden reads, and null on the whole clears the choice there", async () => {
    const { settings } = await bench();
    await settings.write(HOME_SCOPE, LIMITS, [], { daily: 6, weekly: 30 });
    expect(
      kindOf(await settings.write(garden(OUTER), LIMITS, ["daily"], 4)),
    ).toBe("done");
    expect(chosen(settings, OUTER, LIMITS)).toEqual({ daily: 4, weekly: 30 });
    expect(chosen(settings, HOME, LIMITS)).toEqual({ daily: 6, weekly: 30 });

    expect(await settings.write(garden(OUTER), LIMITS, [], null)).toEqual(
      done("cleared", LIMITS),
    );
    expect(chosen(settings, OUTER, LIMITS)).toEqual({ daily: 6, weekly: 30 });
    expect(listing(settings, OUTER, LIMITS)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: HOME },
    });
  });

  test("an undeclared id, a place the setting does not hold and a value its field cannot write are refused invalid, changing nothing", async () => {
    const { settings, writer } = await bench();
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    const before = writer.doc().revision;
    expect(
      kindOf(await settings.write(HOME_SCOPE, id("hours.nothing"), [], "x")),
    ).toBe("refused invalid");
    expect(
      kindOf(await settings.write(HOME_SCOPE, LIMITS, ["monthly"], 100)),
    ).toBe("refused invalid");
    expect(
      kindOf(await settings.write(HOME_SCOPE, LIMITS, ["daily", "hours"], 1)),
    ).toBe("refused invalid");
    expect(kindOf(await settings.write(HOME_SCOPE, ZONE, [], "mars"))).toBe(
      "refused invalid",
    );
    expect(kindOf(await settings.write(garden(OUTER), ZONE, [], 3))).toBe(
      "refused invalid",
    );
    expect(writer.doc().revision).toBe(before);
    expect(chosen(settings, OUTER, ZONE)).toBe("local");
    expect(chosen(settings, OUTER, LIMITS)).toBeNull();
  });

  test("a folder, a count, a length of time and an ssh host refuse a value outside their kind in words that say what to write, and keep what they take as written", async () => {
    const picked: readonly SettingDeclaration[] = [
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.folder",
        label: "Folder",
        default: "",
        control: { kind: "folder" },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.most",
        label: "Most",
        default: 8,
        control: { kind: "count", least: 1, most: 100 },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.idle",
        label: "Idle",
        default: 7_200_000,
        control: { kind: "duration", least: 60_000 },
        critical: null,
        refuses: refusesNothing,
      },
      {
        shownOn: "page",
        job: "gardens",
        id: "hours.host",
        label: "Host",
        default: "",
        control: { kind: "sshHost" },
        critical: null,
        refuses: refusesNothing,
      },
    ];
    const made = await bench();
    const { settings, writer } = made;
    made.declarations = declared(
      registryOf(
        [hours(picked)],
        [role(GARDENER, ["hours.now"], []), builder()],
      ),
    );
    const before = writer.doc().revision;
    const why = (answer: Answer): string =>
      answer.kind === "refused" ? answer.refusal.why : answer.kind;
    expect([
      why(
        await settings.write(HOME_SCOPE, id("hours.folder"), [], "tend-code"),
      ),
      why(await settings.write(HOME_SCOPE, id("hours.most"), [], 0)),
      why(await settings.write(HOME_SCOPE, id("hours.idle"), [], 1_000)),
      why(await settings.write(HOME_SCOPE, id("hours.host"), [], "dev box")),
    ]).toEqual([
      "Folder cannot take that value: a folder is named from the root, like /Users/you/code, or left empty while none is chosen, and tend-code does not start at /.",
      "Most cannot take that value: a count here is a whole number from 1 to 100, and 0 is not.",
      "Idle cannot take that value: a length of time here is at least 1 minute, and 1 second is shorter.",
      'Host cannot take that value: an ssh host is one name from ~/.ssh/config, like devbox, and "dev box" is not one.',
    ]);
    expect(writer.doc().revision).toBe(before);
    const taken = [
      await settings.write(
        HOME_SCOPE,
        id("hours.folder"),
        [],
        "/Users/you/tend-code",
      ),
      await settings.write(HOME_SCOPE, id("hours.most"), [], 3),
      await settings.write(HOME_SCOPE, id("hours.idle"), [], 5_400_000),
      await settings.write(HOME_SCOPE, id("hours.host"), [], "devbox"),
    ];
    expect(taken.map(kindOf)).toEqual(["done", "done", "done", "done"]);
    expect(
      ["hours.folder", "hours.most", "hours.idle", "hours.host"].map((one) =>
        chosen(settings, OUTER, id(one)),
      ),
    ).toEqual(["/Users/you/tend-code", 3, 5_400_000, "devbox"]);
  });
});

describe("this machine's own and garden alone", () => {
  test("a setting that is this machine's own refuses a write in any garden's settings, Home's too, is chosen under this machine, and is listed there alone, chosen on this machine", async () => {
    const { settings, writer } = await bench();
    const before = writer.doc().revision;
    const inGardens = [
      await settings.write(garden(INNER), DEFAULTS, [], "pr-board"),
      await settings.write(HOME_SCOPE, DEFAULTS, [], "pr-board"),
    ];
    expect([inGardens.map(kindOf), writer.doc().revision]).toEqual([
      ["refused invalid", "refused invalid"],
      before,
    ]);
    expect(
      kindOf(await settings.write(MACHINE_SCOPE, DEFAULTS, [], "pr-board")),
    ).toBe("done");
    expect([
      settings.here(DEFAULTS),
      chosen(settings, INNER, DEFAULTS),
    ]).toEqual([{ chosen: "pr-board", default: "blank" }, "pr-board"]);
    expect(settings.listedHere()).toEqual([
      {
        setting: {
          id: DEFAULTS,
          path: [],
          label: expect.any(String),
          control: expect.anything(),
          value: "pr-board",
        },
        heading: "The builder",
        job: tendJobListed("gardens"),
        chosen: true,
        from: { kind: "machine" },
        above: { kind: "default" },
        critical: null,
        passes: null,
        aboveValue: null,
        default: "blank",
        items: null,
      },
    ]);
    expect([
      listing(settings, HOME, DEFAULTS),
      listing(settings, INNER, DEFAULTS),
      listing(settings, OUTER, TOKEN),
    ]).toEqual([undefined, undefined, undefined]);
    expect(listing(settings, INNER, ZONE)).toBeDefined();
  });

  test("a garden's setting is not written under this machine, and a secret never as a setting, and nothing is written", async () => {
    const { settings, writer } = await bench();
    const before = writer.doc().revision;
    const answers = [
      await settings.write(MACHINE_SCOPE, ZONE, [], "utc"),
      await settings.write(MACHINE_SCOPE, TOKEN, [], "s3cret-text"),
    ];
    expect([
      answers.map(kindOf),
      writer.doc().revision,
      settings.here(ZONE),
    ]).toEqual([["refused invalid", "refused invalid"], before, null]);
  });

  test("a setting chosen for one garden alone is read by no other garden, not one under it and not from Home", async () => {
    const { settings } = await bench();
    await settings.write(HOME_SCOPE, SAFETY, [], "yolo");
    await settings.write(garden(OUTER), SAFETY, [], "yolo");
    expect(chosen(settings, HOME, SAFETY)).toBe("yolo");
    expect(chosen(settings, OUTER, SAFETY)).toBe("yolo");
    expect(settings.read(INNER, SAFETY)).toEqual({
      chosen: null,
      default: "reviewing",
    });
    expect(listing(settings, INNER, SAFETY)).toMatchObject({
      chosen: false,
      from: { kind: "default" },
      setting: { value: "reviewing" },
    });
  });
});

describe("secrets", () => {
  test("a secret is kept through the store, never in the state document, and reads only as chosen or not", async () => {
    const { settings, writer, secrets } = await bench();
    expect(listing(settings, HOME, TOKEN)).toMatchObject({
      chosen: false,
      from: { kind: "default" },
      default: null,
      setting: { value: null, control: { kind: "secret" } },
    });
    expect(await settings.keepSecret(TOKEN, "s3cret-text")).toEqual(
      done("kept", TOKEN),
    );
    expect(await secrets.read(TOKEN)).toBe("s3cret-text");
    expect(docText(writer)).not.toContain("s3cret-text");
    expect(settings.read(OUTER, TOKEN)).toBeNull();
    expect(listing(settings, HOME, TOKEN)).toMatchObject({
      chosen: true,
      from: { kind: "chosen", at: HOME },
      above: { kind: "default" },
      setting: { value: null },
    });
    expect(JSON.stringify(settings.listed(HOME, null))).not.toContain(
      "s3cret-text",
    );
    expect(
      kindOf(await settings.write(HOME_SCOPE, TOKEN, [], "s3cret-text")),
    ).toBe("refused invalid");
    expect(docText(writer)).not.toContain("s3cret-text");
  });

  test("a kept secret is read by its id, the same from every garden, and replaced reads the new words", async () => {
    const { settings } = await bench();
    expect(settings.secret(TOKEN)).toEqual({ chosen: null, default: null });
    await settings.keepSecret(TOKEN, "s3cret-text");
    expect(settings.secret(TOKEN)).toEqual({
      chosen: "s3cret-text",
      default: null,
    });
    await settings.keepSecret(TOKEN, "n3w-text");
    expect([
      settings.secret(TOKEN),
      listing(settings, HOME, TOKEN)?.chosen,
    ]).toEqual([{ chosen: "n3w-text", default: null }, true]);
    expect(kindOf(await settings.keepSecret(ZONE, "local"))).toBe(
      "refused invalid",
    );
  });

  test("a kept secret is removed by its id: the store forgets it, it reads as not kept, and it lists given; one not kept, a setting, and one the store will not remove are refused", async () => {
    const fake = fakeWorld(FAKE_START);
    const kept = fakeSecretStore();
    const refusing = { now: false };
    const store: SecretStore = {
      read: kept.read,
      keep: kept.keep,
      remove: async (at) =>
        refusing.now
          ? Promise.reject(new Error("the keychain is locked"))
          : kept.remove(at),
    };
    const writer = await writerOn(fake);
    const settings = await settingsWith(writer, store, fixture, ALL_HERE);
    const never = kindOf(await settings.removeSecret(TOKEN));
    await settings.keepSecret(TOKEN, "s3cret-text");
    refusing.now = true;
    const locked = kindOf(await settings.removeSecret(TOKEN));
    const stillKept = settings.secret(TOKEN);
    refusing.now = false;
    const removed = await settings.removeSecret(TOKEN);
    const reopened = await settingsWith(writer, store, fixture, ALL_HERE);
    expect([never, locked, stillKept]).toEqual([
      "refused invalid",
      "refused unreachable",
      { chosen: "s3cret-text", default: null },
    ]);
    expect(removed).toEqual(done("removed", TOKEN));
    expect([
      await kept.read(TOKEN),
      settings.secret(TOKEN),
      reopened.secret(TOKEN),
    ]).toEqual([
      null,
      { chosen: null, default: null },
      { chosen: null, default: null },
    ]);
    expect(listing(settings, HOME, TOKEN)).toMatchObject({
      chosen: false,
      from: { kind: "default" },
    });
    expect([
      kindOf(await settings.removeSecret(TOKEN)),
      kindOf(await settings.removeSecret(ZONE)),
    ]).toEqual(["refused invalid", "refused invalid"]);
  });

  test("an id that is not a declared secret reads nothing as a secret: an undeclared one, and a setting", async () => {
    const { settings } = await bench();
    expect([
      settings.secret(id("hours.nothing")),
      settings.secret(ZONE),
    ]).toEqual([null, null]);
  });

  test("settings opened again on the same store and state read the secret the first kept", async () => {
    const { fake, writer, secrets, settings } = await bench();
    await settings.keepSecret(TOKEN, "s3cret-text");
    await writer.close();
    const reopened = await settingsWith(
      await writerOn(fake),
      secrets,
      fixture,
      ALL_HERE,
    );
    expect(reopened.secret(TOKEN)).toEqual({
      chosen: "s3cret-text",
      default: null,
    });
  });

  test("a store that refuses a change leaves the secret held as it was", async () => {
    const fake = fakeWorld(FAKE_START);
    const kept = fakeSecretStore();
    const refusing = { now: false };
    const store: SecretStore = {
      read: kept.read,
      keep: async (at, value) =>
        refusing.now
          ? Promise.reject(new Error("the keychain is locked"))
          : kept.keep(at, value),
      remove: async (at) =>
        refusing.now
          ? Promise.reject(new Error("the keychain is locked"))
          : kept.remove(at),
    };
    const settings = await settingsWith(
      await writerOn(fake),
      store,
      fixture,
      ALL_HERE,
    );
    await settings.keepSecret(TOKEN, "first");
    refusing.now = true;
    const answer = kindOf(await settings.keepSecret(TOKEN, "second"));
    expect([answer, settings.secret(TOKEN)]).toEqual([
      "refused unreachable",
      { chosen: "first", default: null },
    ]);
  });

  test("a GitHub token kept before GitHub was read through the machine's own sign-in is removed from the store at the next start, and the start keeps the other secrets", async () => {
    const fake = fakeWorld(FAKE_START);
    const secrets = fakeSecretStore();
    const oldGithub: Toolkit = {
      ...hours([]),
      id: ToolkitId.spelled("github"),
      name: "GitHub",
      settings: [],
      secrets: [{ id: id("github.token"), label: "GitHub token" }],
    };
    const first = await writerOn(fake);
    const before = await settingsWith(
      first,
      secrets,
      () =>
        declared(
          registryOf(
            [hours([]), oldGithub],
            [role(GARDENER, ["hours.now"], []), builder()],
          ),
        ),
      ALL_HERE,
    );
    await before.keepSecret(id("github.token"), "0ld-t0ken");
    await before.keepSecret(TOKEN, "s3cret-text");
    await first.close();
    const writer = await writerOn(fake);
    const after = await settingsWith(writer, secrets, fixture, ALL_HERE);
    expect([
      await secrets.read(id("github.token")),
      await secrets.read(TOKEN),
      after.secretsGiven().map((one) => one.id),
    ]).toEqual([null, "s3cret-text", [TOKEN]]);
    expect(docText(writer)).not.toContain("github.token");
  });

  test("a retired GitHub token the store will not remove is reported, kept listed for the next start, and the start goes on", async () => {
    const fake = fakeWorld(FAKE_START);
    const kept = fakeSecretStore();
    const oldGithub: Toolkit = {
      ...hours([]),
      id: ToolkitId.spelled("github"),
      name: "GitHub",
      settings: [],
      secrets: [{ id: id("github.token"), label: "GitHub token" }],
    };
    const first = await writerOn(fake);
    const before = await settingsWith(
      first,
      kept,
      () =>
        declared(
          registryOf(
            [hours([]), oldGithub],
            [role(GARDENER, ["hours.now"], []), builder()],
          ),
        ),
      ALL_HERE,
    );
    await before.keepSecret(id("github.token"), "0ld-t0ken");
    await first.close();
    const locked: SecretStore = {
      read: kept.read,
      keep: kept.keep,
      remove: async () => {
        throw new Error("the keychain is locked");
      },
    };
    const reports: string[] = [];
    const writer = await writerOn(fake);
    await settingsWith(writer, locked, fixture, {
      ...ALL_HERE,
      report: (what, error) =>
        reports.push(`${what}: ${(error as Error).message}`),
    });
    expect(reports).toEqual([
      "the retired secret github.token could not be removed from this machine's secret store, so the next start tries again: the keychain is locked",
    ]);
    expect(docText(writer)).toContain("github.token");
  });

  test("settings whose store cannot read a given secret do not open, saying why", async () => {
    const { fake, writer, settings } = await bench();
    await settings.keepSecret(TOKEN, "s3cret-text");
    await writer.close();
    const unreadable: SecretStore = {
      read: async () => {
        throw new Error("the keychain is locked");
      },
      keep: async () => {},
      remove: async () => {},
    };
    const opening = await settingsOn({
      writer: await writerOn(fake),
      declarations: fixture,
      above: () => [],
      root: () => HOME,
      secrets: unreadable,
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      ...ALL_HERE,
    });
    expect(opening).toEqual({
      kind: "refused",
      why: "the secret hours.token could not be read: the keychain is locked",
    });
  });
});

describe("a write the state document does not take", () => {
  test("a choice and a secret answer unreachable with why, never a throw, and the choice is not read", async () => {
    const { settings, writer } = await bench();
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    await writer.close();
    const written = await settings.write(garden(OUTER), ZONE, [], "utc");
    expect(kindOf(written)).toBe("refused unreachable");
    expect(written.kind === "refused" ? written.refusal.why : "").toContain(
      "hours.zone was not written",
    );
    expect(chosen(settings, OUTER, ZONE)).toBe("local");
    const kept = await settings.keepSecret(TOKEN, "s3cret-text");
    expect(kindOf(kept)).toBe("refused unreachable");
    expect(JSON.stringify(kept)).not.toContain("s3cret-text");
    expect(listing(settings, HOME, TOKEN)).toMatchObject({ chosen: false });
  });

  test("a secret store that fails answers unreachable, and the secret is not listed as given", async () => {
    const fake = fakeWorld(FAKE_START);
    const writer = await writerOn(fake);
    const broken: SecretStore = {
      read: async () => null,
      keep: async () => {
        throw new Error("the keychain is locked");
      },
      remove: async () => {
        throw new Error("the keychain is locked");
      },
    };
    const settings = await settingsWith(writer, broken, fixture, ALL_HERE);
    const kept = await settings.keepSecret(TOKEN, "s3cret-text");
    expect(kindOf(kept)).toBe("refused unreachable");
    expect(kept.kind === "refused" ? kept.refusal.why : "").toContain(
      "the keychain is locked",
    );
    expect(JSON.stringify(kept)).not.toContain("s3cret-text");
    expect(listing(settings, HOME, TOKEN)).toMatchObject({
      chosen: false,
      from: { kind: "default" },
    });
  });
});

describe("choices are kept", () => {
  test("one part per scope: a garden's write leaves Home's part and another garden's as they were", async () => {
    const { settings, writer } = await bench();
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    await settings.write(garden(INNER), MODEL, [], "inner-model");
    const parts = (): Record<string, Json | null> =>
      Object.fromEntries(
        writer
          .doc()
          .keys()
          .map((key) => [key, writer.doc().part(key)]),
      );
    const before = parts();
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    const after = parts();
    const changed = Object.keys(after).filter(
      (key) => JSON.stringify(after[key]) !== JSON.stringify(before[key]),
    );
    const holding = (text: string): readonly string[] =>
      Object.keys(before).filter((key) =>
        JSON.stringify(before[key]).includes(text),
      );
    expect(changed).toHaveLength(1);
    expect(holding("local")).toHaveLength(1);
    expect(holding("inner-model")).toHaveLength(1);
    expect(changed).not.toContain(holding("local")[0]);
    expect(changed).not.toContain(holding("inner-model")[0]);
    expect(
      Object.keys(after).filter((key) => before[key] !== undefined),
    ).toEqual(Object.keys(before));
  });

  test("a daemon reopened on the folder reads the same choices", async () => {
    const { fake, writer, secrets, settings } = await bench();
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    await settings.keepSecret(TOKEN, "s3cret-text");
    await writer.close();
    const reopened = await settingsWith(
      await writerOn(fake),
      secrets,
      fixture,
      ALL_HERE,
    );
    expect(chosen(reopened, INNER, ZONE)).toBe("local");
    expect(chosen(reopened, INNER, MODEL)).toBe("outer-model");
    expect(listing(reopened, HOME, TOKEN)).toMatchObject({ chosen: true });
  });

  test("a choice whose declaration is gone is kept and not read, and reads again when it comes back", async () => {
    const made = await bench();
    const { settings } = made;
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    made.declarations = declared(
      registryOf([hours([])], [role(GARDENER, ["hours.now"], [])]),
    );
    expect(settings.read(OUTER, MODEL)).toBeNull();
    expect(listing(settings, OUTER, MODEL)).toBeUndefined();
    expect(kindOf(await settings.write(garden(OUTER), ZONE, [], "local"))).toBe(
      "done",
    );
    made.declarations = fixture();
    expect(chosen(settings, OUTER, MODEL)).toBe("outer-model");
    expect(chosen(settings, OUTER, ZONE)).toBe("local");
  });

  test("an ended garden's choices go with it, and the rest stay", async () => {
    const { settings } = await bench();
    await settings.write(HOME_SCOPE, MODEL, [], "home-model");
    await settings.write(garden(OUTER), MODEL, [], "outer-model");
    await settings.write(garden(INNER), ZONE, [], "local");
    await settings.forget(OUTER);
    expect(chosen(settings, OUTER, MODEL)).toBe("home-model");
    expect(chosen(settings, INNER, ZONE)).toBe("local");
    await settings.forget(HOME);
    expect(chosen(settings, HOME, MODEL)).toBe("home-model");
  });
});

describe("a garden hosted on another machine", () => {
  const FAR_ROOT = TendyId.spelled("t-far-root");
  const LOCAL = TendyId.spelled("t-local");
  const PEER = TendyId.spelled("t-peer");
  const HOSTED: readonly TendyId[] = [HOME, LOCAL];
  const UP: ReadonlyMap<TendyId, readonly TendyId[]> = new Map([
    [LOCAL, [FAR_ROOT]],
    [PEER, [FAR_ROOT]],
  ]);

  const acrossBench = async (listed: Map<TendyId, readonly GardenValue[]>) => {
    const fake = fakeWorld(FAKE_START);
    const writer = await writerOn(fake);
    const secrets = fakeSecretStore();
    let touches = 0;
    const settings = await opened({
      inUse: () => new Set(),
      writer,
      declarations: fixture,
      above: (at) => UP.get(at) ?? [],
      root: () => HOME,
      secrets,
      thisMachine: [DEFAULTS],
      gardenAlone: [SAFETY],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: (at) => HOSTED.includes(at),
      satAt: () => false,
      sitsHere: true,
      far: (at) => listed.get(at) ?? null,
      farSafety: () => null,
      chosenElsewhere: NOTHING_ELSEWHERE,
      touched: () => {
        touches += 1;
      },
      report: () => {},
    });
    return { writer, settings, touches: () => touches };
  };

  const valued = (
    setting: SettingId,
    value: Json,
    at: TendyId | null,
  ): GardenValue => ({
    id: setting,
    value,
    from: at === null ? { kind: "default" } : { kind: "chosen", at },
    items: null,
  });

  test("a walk up from a garden here stops at the first garden hosted elsewhere and answers what was listed for it, looking no further", async () => {
    const { settings } = await acrossBench(
      new Map([
        [
          FAR_ROOT,
          [valued(ZONE, "local", FAR_ROOT), valued(MODEL, "small", null)],
        ],
      ]),
    );
    await settings.write(HOME_SCOPE, MODEL, [], "home-model");
    await settings.write(HOME_SCOPE, ZONE, [], "utc");
    expect([settings.read(LOCAL, ZONE), settings.read(LOCAL, MODEL)]).toEqual([
      { chosen: "local", default: "utc" },
      { chosen: null, default: "small" },
    ]);
    expect(listing(settings, LOCAL, ZONE)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: FAR_ROOT },
      above: { kind: "chosen", at: FAR_ROOT },
      setting: { value: "local" },
    });
    await settings.write(garden(LOCAL), ZONE, [], "utc");
    expect(listing(settings, LOCAL, ZONE)).toMatchObject({
      chosen: true,
      from: { kind: "chosen", at: LOCAL },
      above: { kind: "chosen", at: FAR_ROOT },
    });
  });

  test("a garden hosted elsewhere is read from what was listed for it, a setting for one garden alone too; nothing listed yet reads the default", async () => {
    const { settings } = await acrossBench(
      new Map([
        [
          PEER,
          [valued(MODEL, "peer-model", FAR_ROOT), valued(SAFETY, "yolo", PEER)],
        ],
      ]),
    );
    await settings.write(HOME_SCOPE, ZONE, [], "local");
    expect([
      settings.read(PEER, MODEL),
      settings.read(PEER, SAFETY),
      settings.read(PEER, ZONE),
    ]).toEqual([
      { chosen: "peer-model", default: "small" },
      { chosen: "yolo", default: "reviewing" },
      { chosen: null, default: "utc" },
    ]);
    expect([
      settings.read(FAR_ROOT, MODEL),
      settings.read(LOCAL, MODEL),
    ]).toEqual([
      { chosen: null, default: "small" },
      { chosen: null, default: "small" },
    ]);
  });

  test("a setting of this machine's own is read from this machine, whatever a listing carries for it", async () => {
    const { settings } = await acrossBench(
      new Map([[PEER, [valued(DEFAULTS, "from-afar", PEER)]]]),
    );
    await settings.write(MACHINE_SCOPE, DEFAULTS, [], "pr-board");
    expect([
      chosen(settings, PEER, DEFAULTS),
      chosen(settings, LOCAL, DEFAULTS),
    ]).toEqual(["pr-board", "pr-board"]);
  });

  test("a write for a garden hosted elsewhere is refused and writes nothing; a write here is told", async () => {
    const { settings, writer, touches } = await acrossBench(new Map());
    const before = writer.doc().revision;
    const refusing = await settings.write(
      garden(PEER),
      MODEL,
      [],
      "peer-model",
    );
    expect([kindOf(refusing), writer.doc().revision, touches()]).toEqual([
      "refused unreachable",
      before,
      0,
    ]);
    await settings.write(garden(LOCAL), MODEL, [], "local-model");
    await settings.keepSecret(TOKEN, "s3cret-text");
    await settings.forget(LOCAL);
    expect(touches()).toBe(3);
  });

  test("what a daemon lists for its gardens, its Home among them: each value and where it came from, and nothing of this machine's own and no secret", async () => {
    const { settings } = await acrossBench(
      new Map([[FAR_ROOT, [valued(ZONE, "local", FAR_ROOT)]]]),
    );
    await settings.write(MACHINE_SCOPE, DEFAULTS, [], "pr-board");
    await settings.write(HOME_SCOPE, MODEL, [], "home-model");
    await settings.write(garden(LOCAL), SAFETY, [], "yolo");
    await settings.keepSecret(TOKEN, "s3cret-text");
    const listed = settings.listing([HOME, LOCAL]);
    expect(listed).toEqual([
      {
        garden: HOME,
        values: [
          valued(ZONE, "utc", null),
          valued(LIMITS, { daily: 8, weekly: 40 }, null),
          valued(MODEL, "home-model", HOME),
          valued(SAFETY, "reviewing", null),
        ],
      },
      {
        garden: LOCAL,
        values: [
          valued(ZONE, "local", FAR_ROOT),
          valued(LIMITS, { daily: 8, weekly: 40 }, null),
          valued(MODEL, "small", null),
          valued(SAFETY, "yolo", LOCAL),
        ],
      },
    ]);
    expect(JSON.stringify(listed)).not.toContain("s3cret-text");
    expect(JSON.stringify(listed)).not.toContain("pr-board");
  });
});

describe("on a daemon that hosts no root", () => {
  const ROOT = TendyId.spelled("t-root-at-home");
  const MINE = TendyId.spelled("t-mine");

  const rootlessBench = async (
    heard: TendyId | null,
    listed: ReadonlyMap<TendyId, readonly GardenValue[]>,
  ) => {
    const writer = await writerOn(fakeWorld(FAKE_START));
    const secrets = fakeSecretStore();
    const settings = await opened({
      inUse: () => new Set(),
      writer,
      declarations: fixture,
      above: () => [],
      root: () => heard,
      secrets,
      thisMachine: [DEFAULTS],
      gardenAlone: [SAFETY],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: (at) => at === MINE,
      satAt: () => false,
      sitsHere: true,
      far: (at) => listed.get(at) ?? null,
      farSafety: () => null,
      touched: () => {},
      chosenElsewhere: NOTHING_ELSEWHERE,
      report: () => {},
    });
    return { writer, settings };
  };

  const fromRoot: ReadonlyMap<TendyId, readonly GardenValue[]> = new Map([
    [
      ROOT,
      [
        {
          id: ZONE,
          value: "home-zone",
          from: { kind: "chosen", at: ROOT },
          items: null,
        },
        { id: MODEL, value: "small", from: { kind: "default" }, items: null },
      ],
    ],
  ]);

  test("the chain of a garden here ends at the root, read from Home's listing; with no root known it ends where its gardens end", async () => {
    const heard = await rootlessBench(ROOT, fromRoot);
    const unheard = await rootlessBench(null, fromRoot);
    expect([
      heard.settings.read(MINE, ZONE),
      unheard.settings.read(MINE, ZONE),
    ]).toEqual([
      { chosen: "home-zone", default: "utc" },
      { chosen: null, default: "utc" },
    ]);
    expect(listing(heard.settings, MINE, ZONE)).toMatchObject({
      chosen: false,
      from: { kind: "chosen", at: ROOT },
      setting: { value: "home-zone" },
    });
  });

  test("a setting whose walk reaches Home's root while Home is not heard from here says so where it came from, and its value is the declared default", async () => {
    const { settings } = await rootlessBench(ROOT, new Map());
    expect([
      settings.read(MINE, ZONE),
      listing(settings, MINE, ZONE)?.from,
    ]).toEqual([
      { chosen: null, default: "utc" },
      { kind: "unheard", at: ROOT },
    ]);
  });

  test("the root's settings are listed as Home lists them, with this machine's secrets, given or not, and nothing of this machine's own; no secret's value", async () => {
    const { settings } = await rootlessBench(ROOT, fromRoot);
    await settings.keepSecret(TOKEN, "s3cret-text");
    const listed = settings.listed(ROOT, null);
    expect(
      listed.map((one) => [one.setting.id, one.setting.value, one.from]),
    ).toEqual([
      [ZONE, "home-zone", { kind: "chosen", at: ROOT }],
      [LIMITS, { daily: 8, weekly: 40 }, { kind: "default" }],
      [TOKEN, null, { kind: "chosen", at: ROOT }],
      [MODEL, "small", { kind: "default" }],
      [SAFETY, "reviewing", { kind: "default" }],
    ]);
    expect(JSON.stringify(listed)).not.toContain("s3cret-text");
  });

  test("a choice for all of Home is not written here, root known or not, and nothing is written; this machine's own is written and read with no root known", async () => {
    const heard = await rootlessBench(ROOT, fromRoot);
    const unheard = await rootlessBench(null, fromRoot);
    const before = [heard.writer.doc().revision, unheard.writer.doc().revision];
    const answers = [
      await heard.settings.write(HOME_SCOPE, MODEL, [], "big"),
      await unheard.settings.write(HOME_SCOPE, MODEL, [], "big"),
    ];
    expect(answers.map(kindOf)).toEqual([
      "refused unreachable",
      "refused unreachable",
    ]);
    expect([
      heard.writer.doc().revision,
      unheard.writer.doc().revision,
    ]).toEqual(before);
    expect(
      kindOf(
        await unheard.settings.write(MACHINE_SCOPE, DEFAULTS, [], "pr-board"),
      ),
    ).toBe("done");
    expect([
      unheard.settings.here(DEFAULTS)?.chosen,
      unheard.settings.listedHere().map((one) => one.setting.value),
    ]).toEqual(["pr-board", ["pr-board"]]);
  });
});

describe("a declaration says what it accepts", () => {
  const LIMIT = id("hours.limit");
  const NOTES = id("hours.notes");
  const checking = (asked: Json[]): Declarations => {
    const refuses = (value: Json): string | null => {
      asked.push(value);
      return Array.isArray(value)
        ? value.includes("bad")
          ? "a note says bad"
          : null
        : value === 13
          ? "13 is unlucky"
          : null;
    };
    return declared(
      registryOf(
        [
          hours([
            {
              shownOn: "page",
              job: "gardens",
              id: "hours.limit",
              label: "Limit",
              critical: null,
              default: 8,
              control: { kind: "json" },
              refuses,
            },
            {
              shownOn: "page",
              job: "gardens",
              id: "hours.notes",
              label: "Notes",
              critical: null,
              default: ["from the code"],
              control: {
                kind: "list",
                titledBy: "says",
                shows: [],
                starts: { says: "" },
                fields: [
                  {
                    path: ["says"],
                    label: "Says",
                    control: { kind: "text", trims: false },
                    when: null,
                  },
                ],
              },
              refuses,
            },
          ]),
        ],
        [role(GARDENER, ["hours.now"], []), builder()],
      ),
    );
  };
  const checkBench = async (asked: Json[]) => {
    const made = await bench();
    made.declarations = checking(asked);
    asked.length = 0;
    return made;
  };
  const why = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : "";

  test("only committed edits announce their affected settings, including appends and clears", async () => {
    const notes = id("hours.notes");
    const touched: unknown[] = [];
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => checking([]),
      {
        ...ALL_HERE,
        onlyShrink: [notes],
        touched: (ids) => {
          touched.push(ids);
        },
      },
    );
    const item = { says: "first" };
    expect((await settings.write(HOME_SCOPE, notes, [], [item])).kind).toBe(
      "refused",
    );
    expect((await settings.add(HOME_SCOPE, notes, item)).kind).toBe("done");
    expect(
      (
        await settings.writeAll(
          HOME_SCOPE,
          [{ id: notes, was: null, value: [] }],
          String,
        )
      ).kind,
    ).toBe("refused");
    expect(settings.own(HOME, notes)).toEqual([item]);
    expect((await settings.write(HOME_SCOPE, notes, [], null)).kind).toBe(
      "done",
    );
    expect(touched).toEqual([[notes], [notes]]);
  });

  test("a list that only shrinks takes a new item from settings.add alone, and lets any be taken out", async () => {
    const NOTES = id("hours.notes");
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => checking([]),
      { ...ALL_HERE, onlyShrink: [NOTES] },
    );
    const held = () => settings.own(HOME, NOTES);
    const [one, two] = [{ says: "one" }, { says: "two" }];
    const write = async (value: Json) =>
      kindOf(await settings.write(HOME_SCOPE, NOTES, [], value));
    const writeAll = async (value: Json) =>
      kindOf(
        await settings.writeAll(
          HOME_SCOPE,
          [{ id: NOTES, value, was: held() }],
          String,
        ),
      );
    expect([await write([one]), await writeAll([one]), held()]).toEqual([
      "refused denied",
      "refused denied",
      null,
    ]);
    for (const item of [one, two])
      expect(kindOf(await settings.add(HOME_SCOPE, NOTES, item))).toBe("done");
    const had = held();
    expect([await write([one, { says: "three" }]), held()]).toEqual([
      "refused denied",
      had,
    ]);
    expect([await writeAll([two]), held()]).toEqual(["done", [two]]);
    expect([await write(null), held()]).toEqual(["done", null]);
  });

  test("a kept item that is refused now keeps no other from being added to a list that only shrinks, or taken out of it", async () => {
    const NOTES = id("hours.notes");
    const writer = await writerOn(fakeWorld(FAKE_START));
    const settings = await settingsWith(
      writer,
      fakeSecretStore(),
      () => checking([]),
      { ...ALL_HERE, onlyShrink: [NOTES] },
    );
    const held = () => settings.own(HOME, NOTES);
    const add = async (item: Json) =>
      kindOf(await settings.add(HOME_SCOPE, NOTES, item));
    const [bad, one, two] = ["bad", { says: "one" }, { says: "two" }];
    await add(one);
    await writer.commit((doc) => {
      const [key] = [...doc.keys()].filter((part) =>
        JSON.stringify(doc.part(part)).includes('"hours.notes"'),
      );
      return new Map([[key!, { [NOTES]: [bad, one] }]]);
    });

    expect(await add(two)).toBe("done");
    expect(await add({ says: 7 })).toBe("refused invalid");
    expect(held()).toEqual([bad, one, two]);
    for (const value of [[bad, two], [two]]) {
      const chosen = { id: NOTES, value, was: held() };
      expect(
        kindOf(await settings.writeAll(HOME_SCOPE, [chosen], String)),
      ).toBe("done");
      expect(held()).toEqual(value);
    }
  });

  test("a write the declaration refuses is answered invalid in its words as a sentence, naming the setting by the title its page shows, and keeps nothing", async () => {
    const { settings, writer } = await checkBench([]);
    const before = writer.doc().revision;
    const answer = await settings.write(garden(OUTER), LIMIT, [], 13);
    expect([kindOf(answer), why(answer)]).toEqual([
      "refused invalid",
      "Limit cannot take that value: 13 is unlucky.",
    ]);
    expect([writer.doc().revision, settings.read(OUTER, LIMIT)]).toEqual([
      before,
      { chosen: null, default: 8 },
    ]);
  });

  test("a setting of Tend's own with no title to show is named by its id in the refusal, never by an empty name", async () => {
    const made = await bench();
    const found = declarationsOf(registryOf([], [role(GARDENER, [], [])]), [
      {
        shownOn: "page",
        job: tendJobId("gardens"),
        id: LIMIT,
        label: "",
        default: 8,
        control: { kind: "json" },
        critical: null,
        refuses: (value) => (value === 13 ? "13 is unlucky" : null),
      },
    ]);
    if (found.kind !== "declared") throw new Error(found.why);
    made.declarations = found.declarations;
    expect(why(await made.settings.write(garden(OUTER), LIMIT, [], 13))).toBe(
      "hours.limit cannot take that value: 13 is unlucky.",
    );
  });

  test("a write the declaration accepts is kept, and it is asked the whole value the garden would hold", async () => {
    const asked: Json[] = [];
    const { settings } = await checkBench(asked);
    expect(kindOf(await settings.write(garden(OUTER), LIMIT, [], 12))).toBe(
      "done",
    );
    expect([settings.read(OUTER, LIMIT)?.chosen, asked]).toEqual([12, [12]]);
  });

  test("clearing a garden's choice is never asked", async () => {
    const asked: Json[] = [];
    const { settings } = await checkBench(asked);
    await settings.write(garden(OUTER), LIMIT, [], 12);
    asked.length = 0;
    expect(kindOf(await settings.write(garden(OUTER), LIMIT, [], null))).toBe(
      "done",
    );
    expect([asked, settings.read(OUTER, LIMIT)?.chosen]).toEqual([[], null]);
  });

  test("a list is asked with the garden's own items, never the items joined from above or the default", async () => {
    const asked: Json[] = [];
    const { settings } = await checkBench(asked);
    await settings.write(HOME_SCOPE, NOTES, [], ["home"]);
    asked.length = 0;
    expect(
      kindOf(await settings.write(garden(INNER), NOTES, [], ["inner"])),
    ).toBe("done");
    expect(asked).toEqual([["inner"]]);
    const refused = await settings.write(
      garden(INNER),
      NOTES,
      [],
      ["inner", "bad"],
    );
    expect([why(refused), settings.read(INNER, NOTES)?.chosen]).toEqual([
      "Notes cannot take that value: a note says bad.",
      ["inner", "home", "from the code"],
    ]);
  });

  test("a value its control cannot write is refused by the control before the declaration is asked", async () => {
    const asked: Json[] = [];
    const { settings } = await checkBench(asked);
    expect(kindOf(await settings.write(garden(OUTER), NOTES, [], "bad"))).toBe(
      "refused invalid",
    );
    expect(asked).toEqual([]);
  });
});

describe("a list grows down the gardens", () => {
  const NOTES = id("hours.notes");
  const notes = (): Declarations =>
    declared(
      registryOf(
        [
          hours([
            {
              shownOn: "page",
              job: "gardens",
              id: "hours.notes",
              label: "Notes",
              default: [{ says: "from the code" }],
              control: {
                kind: "list",
                titledBy: "says",
                shows: [],
                starts: { says: "" },
                fields: [
                  {
                    path: ["says"],
                    label: "Says",
                    control: { kind: "text", trims: false },
                    when: null,
                  },
                ],
              },
              critical: null,
              refuses: refusesNothing,
            },
          ]),
        ],
        [role(GARDENER, ["hours.now"], []), builder()],
      ),
    );
  const note = (says: string): Json => ({ says });
  const at = (garden: TendyId) => ({ kind: "chosen", at: garden }) as const;
  const DEFAULT = { kind: "default" } as const;
  const listBench = async () => {
    const made = await bench();
    made.declarations = notes();
    return made;
  };

  test("an item whose field is written outside its kind is refused in words naming the item and the field, and nothing is kept; an item holding no such field is the list's own to judge", async () => {
    const { settings, writer } = await listBench();
    const before = writer.doc().revision;
    const answer = await settings.write(
      garden(OUTER),
      NOTES,
      [],
      [note("fine"), { says: 7 }],
    );
    expect([
      kindOf(answer),
      answer.kind === "refused" ? answer.refusal.why : "",
    ]).toEqual([
      "refused invalid",
      "Notes cannot take that value: item 2's Says: its text field cannot write it.",
    ]);
    expect([
      writer.doc().revision,
      settings.read(OUTER, NOTES)?.chosen,
    ]).toEqual([before, null]);
    expect(
      kindOf(
        await settings.write(
          garden(OUTER),
          NOTES,
          [],
          [note("fine"), { kept: "before its fields" }],
        ),
      ),
    ).toBe("done");
  });

  test("with nothing chosen it reads the default's items, and listed says each came from the default", async () => {
    const { settings } = await listBench();
    expect(settings.read(INNER, NOTES)).toEqual({
      chosen: null,
      default: [note("from the code")],
    });
    expect(listing(settings, INNER, NOTES)).toMatchObject({
      chosen: false,
      from: DEFAULT,
      above: DEFAULT,
      setting: { value: [note("from the code")] },
      items: [{ value: note("from the code"), from: DEFAULT }],
    });
  });

  test("chosen on one garden, it reads that garden's items and then the default's, below it too", async () => {
    const { settings } = await listBench();
    expect(
      kindOf(await settings.write(garden(OUTER), NOTES, [], [note("outer")])),
    ).toBe("done");
    expect(settings.read(OUTER, NOTES)).toEqual({
      chosen: [note("outer"), note("from the code")],
      default: [note("from the code")],
    });
    expect(chosen(settings, INNER, NOTES)).toEqual([
      note("outer"),
      note("from the code"),
    ]);
    expect(settings.read(HOME, NOTES)).toEqual({
      chosen: null,
      default: [note("from the code")],
    });
    expect(listing(settings, OUTER, NOTES)).toMatchObject({
      chosen: true,
      from: at(OUTER),
      above: DEFAULT,
      items: [
        { value: note("outer"), from: at(OUTER) },
        { value: note("from the code"), from: DEFAULT },
      ],
    });
  });

  test("chosen on a garden and on gardens above it, it reads the garden's own first, then each above, nearest first, then the default's", async () => {
    const { settings } = await listBench();
    await settings.write(HOME_SCOPE, NOTES, [], [note("home")]);
    await settings.write(
      garden(OUTER),
      NOTES,
      [],
      [note("outer one"), note("outer two")],
    );
    await settings.write(garden(INNER), NOTES, [], [note("inner")]);
    expect(chosen(settings, INNER, NOTES)).toEqual([
      note("inner"),
      note("outer one"),
      note("outer two"),
      note("home"),
      note("from the code"),
    ]);
    expect(listing(settings, INNER, NOTES)).toMatchObject({
      chosen: true,
      from: at(INNER),
      above: at(OUTER),
      items: [
        { value: note("inner"), from: at(INNER) },
        { value: note("outer one"), from: at(OUTER) },
        { value: note("outer two"), from: at(OUTER) },
        { value: note("home"), from: at(HOME) },
        { value: note("from the code"), from: DEFAULT },
      ],
    });
    expect(
      listing(settings, OUTER, NOTES)?.items?.map((one) => one.value),
    ).toEqual([
      note("outer one"),
      note("outer two"),
      note("home"),
      note("from the code"),
    ]);
  });

  test("a garden that chose an empty list still reads what is above it", async () => {
    const { settings } = await listBench();
    await settings.write(HOME_SCOPE, NOTES, [], [note("home")]);
    await settings.write(garden(INNER), NOTES, [], []);
    expect(listing(settings, INNER, NOTES)).toMatchObject({
      chosen: true,
      from: at(INNER),
      setting: { value: [note("home"), note("from the code")] },
    });
  });

  test("a value kept for a list that declares no older shape is not an array: it is passed over as before, and what is above it is read", async () => {
    const { settings, writer } = await listBench();
    await settings.write(garden(INNER), NOTES, [], [note("inner")]);
    await writer.commit(
      () =>
        new Map([
          [
            partKey(["settings", "home"]),
            { "hours.notes": { says: "kept whole" } },
          ],
        ]),
    );
    expect(listing(settings, INNER, NOTES)?.items).toEqual([
      { value: note("inner"), from: at(INNER) },
      { value: note("from the code"), from: DEFAULT },
    ]);
  });

  test("a value kept under an id nothing declares any more, as the list of reviewers kept before it was removed, is passed over: the settings beside it read and write as before", async () => {
    const { settings, writer } = await listBench();
    await writer.commit(
      () =>
        new Map([
          [
            partKey(["settings", "home"]),
            {
              "pr.reviewers": [{ login: "fern-dev" }],
              "hours.notes": [note("home")],
            },
          ],
        ]),
    );
    const written = await settings.write(
      garden(INNER),
      NOTES,
      [],
      [note("inner")],
    );
    expect([kindOf(written), listing(settings, INNER, NOTES)?.items]).toEqual([
      "done",
      [
        { value: note("inner"), from: at(INNER) },
        { value: note("home"), from: at(HOME) },
        { value: note("from the code"), from: DEFAULT },
      ],
    ]);
  });

  test("Safety's rules kept as one object read as the rows they mean where they were kept: at Home they are Home's, on a garden they replace what is above it until rows are saved there", async () => {
    const made = await bench();
    made.declarations = declared(
      registryOf([safetyRules], [role(GARDENER, [], []), builder()]),
    );
    const { settings, writer } = made;
    const RULES = id("safety-rules.rules");
    const kept = (part: readonly string[], value: Json) =>
      writer.commit(
        () => new Map([[partKey(part), { "safety-rules.rules": value }]]),
      );
    const row = (tier: string, pattern: string): Json => ({
      kind: "command",
      tier,
      pattern,
    });
    await kept(["settings", "home"], {
      bash: { allow: ["git *"], deny: ["rm *"] },
    });
    const atHome = listing(settings, HOME, RULES);
    await kept(["settings", "gardens", OUTER], {
      bash: { allow: ["ls"] },
      tend: { tend: { check: ["pr.*"] } },
    });
    const onGarden = [
      listing(settings, OUTER, RULES),
      listing(settings, INNER, RULES)?.items,
    ];
    expect(
      kindOf(
        await settings.write(garden(OUTER), RULES, [], [row("allow", "ls")]),
      ),
    ).toBe("done");
    const savedAgain = listing(settings, OUTER, RULES)?.items;
    expect(atHome).toMatchObject({
      chosen: true,
      from: at(HOME),
      setting: { value: { bash: { allow: ["git *"], deny: ["rm *"] } } },
      items: [
        { value: row("allow", "git *"), from: at(HOME) },
        { value: row("deny", "rm *"), from: at(HOME) },
      ],
    });
    expect(onGarden).toMatchObject([
      {
        chosen: true,
        from: at(OUTER),
        above: at(HOME),
        setting: {
          value: {
            bash: { allow: ["ls"] },
            tend: { tend: { check: ["pr.*"] } },
          },
        },
        items: [
          { value: row("allow", "ls"), from: at(OUTER) },
          {
            value: { kind: "tool", tier: "check", pattern: "pr.*" },
            from: at(OUTER),
          },
        ],
      },
      [
        { value: row("allow", "ls"), from: at(OUTER) },
        {
          value: { kind: "tool", tier: "check", pattern: "pr.*" },
          from: at(OUTER),
        },
      ],
    ]);
    expect(savedAgain).toEqual([
      { value: row("allow", "ls"), from: at(OUTER) },
      { value: row("allow", "git *"), from: at(HOME) },
      { value: row("deny", "rm *"), from: at(HOME) },
    ]);
  });

  test("a write that is not an array is refused and writes nothing", async () => {
    const { settings, writer } = await listBench();
    const before = writer.doc().revision;
    const answers = await Promise.all(
      [note("one"), "[]", 3].map((value) =>
        settings.write(garden(OUTER), NOTES, [], value),
      ),
    );
    expect(answers.map(kindOf)).toEqual([
      "refused invalid",
      "refused invalid",
      "refused invalid",
    ]);
    expect(writer.doc().revision).toBe(before);
  });

  test("clearing a garden's own leaves what is above it", async () => {
    const { settings } = await listBench();
    await settings.write(HOME_SCOPE, NOTES, [], [note("home")]);
    await settings.write(garden(OUTER), NOTES, [], [note("outer")]);
    expect(kindOf(await settings.write(garden(OUTER), NOTES, [], null))).toBe(
      "done",
    );
    expect(listing(settings, OUTER, NOTES)).toMatchObject({
      chosen: false,
      from: at(HOME),
      items: [
        { value: note("home"), from: at(HOME) },
        { value: note("from the code"), from: DEFAULT },
      ],
    });
  });

  test("every other kind still reads the nearest choice alone, and lists no items", async () => {
    const { settings } = await listBench();
    await settings.write(HOME_SCOPE, LIMITS, [], [1]);
    await settings.write(garden(OUTER), LIMITS, [], [2]);
    expect(chosen(settings, INNER, LIMITS)).toEqual([2]);
    expect(listing(settings, INNER, LIMITS)?.items).toBeNull();
  });

  test("a garden above on the other machine: its listed items are joined after this daemon's own, where each was chosen kept, and listed again so", async () => {
    const FAR_ROOT = TendyId.spelled("t-far-root");
    const LOCAL = TendyId.spelled("t-local");
    const farItems = [
      { value: note("far root"), from: at(FAR_ROOT) },
      { value: note("from the code"), from: DEFAULT },
    ];
    const listed = new Map<TendyId, readonly GardenValue[]>([
      [
        FAR_ROOT,
        [
          {
            id: NOTES,
            value: farItems.map((one) => one.value),
            from: at(FAR_ROOT),
            items: farItems,
          },
        ],
      ],
    ]);
    const settings = await opened({
      inUse: () => new Set(),
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: notes,
      above: (one) => (one === LOCAL ? [FAR_ROOT] : []),
      root: () => HOME,
      secrets: fakeSecretStore(),
      thisMachine: [DEFAULTS],
      gardenAlone: [SAFETY],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: (one) => one === HOME || one === LOCAL,
      satAt: () => false,
      sitsHere: true,
      far: (one) => listed.get(one) ?? null,
      farSafety: () => null,
      chosenElsewhere: NOTHING_ELSEWHERE,
      touched: () => {},
      report: () => {},
    });
    await settings.write(garden(LOCAL), NOTES, [], [note("local")]);
    const expected = [{ value: note("local"), from: at(LOCAL) }, ...farItems];
    expect(listing(settings, LOCAL, NOTES)?.items).toEqual(expected);
    expect(chosen(settings, LOCAL, NOTES)).toEqual(
      expected.map((one) => one.value),
    );
    expect(settings.listing([LOCAL])).toEqual([
      {
        garden: LOCAL,
        values: expect.arrayContaining([
          {
            id: NOTES,
            value: expected.map((one) => one.value),
            from: at(LOCAL),
            items: expected,
          },
        ]),
      },
    ]);
  });
});

describe("what a garden's roles carry", () => {
  const carrier = (): Role =>
    defineRole({
      id: "keeper",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.blank",
      helpers: [],
      carries: ["hours"],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });

  test("a toolkit a role carries declares its settings, though no role picks a tool of it", async () => {
    const fake = fakeWorld(FAKE_START);
    const settings = await settingsWith(
      await writerOn(fake),
      fakeSecretStore(),
      () =>
        declared(registryOf([hours([])], [role(GARDENER, [], []), carrier()])),
      ALL_HERE,
    );
    expect(
      kindOf(
        await settings.write(
          { kind: "garden", garden: OUTER },
          id("hours.zone"),
          [],
          "local",
        ),
      ),
    ).toBe("done");
  });

  test("a toolkit no role picks or carries declares its settings too, so a garden that carries it can set them", async () => {
    const fake = fakeWorld(FAKE_START);
    const registry = registryOf(
      [hours([])],
      [role(GARDENER, [], []), role("builder", [], [])],
    );
    const found = declarationsOf(registry, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fake),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => registry,
      root: () => HOME,
    });
    expect([
      kindOf(
        await write(
          OUTER,
          ROLES_CARRY,
          [],
          [{ role: "builder", toolkit: "hours" }],
        ),
      ),
      kindOf(await write(OUTER, id("hours.zone"), [], "local")),
    ]).toEqual(["done", "done"]);
  });

  const carrying = async () => {
    const fake = fakeWorld(FAKE_START);
    const registry = registryOf(
      [hours([])],
      [role(GARDENER, [], []), builder()],
    );
    const found = declarationsOf(registry, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fake),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    return {
      settings,
      write: gardenWrite({
        settings,
        registry: () => registry,
        root: () => HOME,
      }),
    };
  };

  test("pairs of a role and a toolkit are kept per garden, read down the gardens and adding up, and a garden beside reads none of another's", async () => {
    const { settings, write } = await carrying();
    expect(
      kindOf(
        await write(
          HOME,
          ROLES_CARRY,
          [],
          [{ role: GARDENER, toolkit: "hours" }],
        ),
      ),
    ).toBe("done");
    expect(
      kindOf(
        await write(
          OUTER,
          ROLES_CARRY,
          [],
          [{ role: "builder", toolkit: "hours" }],
        ),
      ),
    ).toBe("done");
    const pairs = (at: TendyId): readonly string[] =>
      carriedIn(settings.read(at, ROLES_CARRY)).map(
        (pair) => `${pair.role} ${pair.toolkit}`,
      );
    expect([
      pairs(INNER),
      pairs(OUTER),
      pairs(HOME),
      pairs(TendyId.spelled("t-beside")),
    ]).toEqual([
      ["builder hours", "gardener hours"],
      ["builder hours", "gardener hours"],
      ["gardener hours"],
      ["gardener hours"],
    ]);
  });

  test("a pair naming a role or a toolkit that is not loaded is refused when written, naming it, and nothing is written", async () => {
    const { settings, write } = await carrying();
    const roleless = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "fixer", toolkit: "hours" }],
    );
    const toolless = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "builder", toolkit: "hour" }],
    );
    const shapeless = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "builder" }],
    );
    expect(
      [roleless, toolless].map((answer) =>
        answer.kind === "refused" ? answer.refusal.why : "",
      ),
    ).toEqual([
      `Each role's toolkits here cannot take that value: no role is called "fixer" to carry hours: the closest are gardener, builder.`,
      `Each role's toolkits here cannot take that value: no toolkit called "hour" is loaded, and the loaded ones closest to it are hours.`,
    ]);
    expect([
      kindOf(shapeless),
      settings.read(OUTER, ROLES_CARRY)?.chosen ?? null,
    ]).toEqual(["refused invalid", null]);
  });
});

describe("which component a garden's boards start from", () => {
  const boardKit = (names: readonly string[]): Toolkit =>
    defineToolkit({
      id: "board",
      name: "Board",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: Object.fromEntries(names.map((name) => [name, []])),
      results: [],
      ended: async () => {},
    });
  const then = registryOf(
    [boardKit(["blank", "garden", "home", "desk"])],
    [role(GARDENER, [], []), builder()],
  );
  const now = registryOf(
    [boardKit(["blank", "garden", "home"])],
    [role(GARDENER, [], []), builder()],
  );
  const opening = async (loaded: () => Registry) => {
    const found = declarationsOf(loaded(), [ROLES_BOARD_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    return {
      settings,
      write: gardenWrite({
        settings,
        registry: loaded,
        root: () => HOME,
      }),
    };
  };
  const from = (settings: Settings, at: TendyId, name: string): string | null =>
    startedFrom(
      now,
      RoleId.spelled(name),
      keptStarts(settings.items(at, ROLES_BOARD)),
    );
  const why = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : answer.kind;
  const UNDECLARED =
    'The board each role starts from here cannot take that value: no loaded toolkit declares the component "board.desk": the closest are board.blank, board.garden, board.home.';

  test("pairs of a role and a component are kept per garden and read down the gardens; the nearest pair for a role wins, and with none the role's own pick does", async () => {
    const { write, settings } = await opening(() => now);
    expect(
      kindOf(
        await write(
          HOME,
          ROLES_BOARD,
          [],
          [{ role: "builder", component: "board.home" }],
        ),
      ),
    ).toBe("done");
    expect(
      kindOf(
        await write(
          OUTER,
          ROLES_BOARD,
          [],
          [{ role: "builder", component: "board.garden" }],
        ),
      ),
    ).toBe("done");
    expect(
      [INNER, OUTER, HOME, TendyId.spelled("t-beside")].map((at) =>
        from(settings, at, "builder"),
      ),
    ).toEqual(["board.garden", "board.garden", "board.home", "board.home"]);
    expect(from(settings, INNER, GARDENER)).toBe("board.blank");
  });

  test("a pair naming a role or a component that is not loaded is refused when written, naming it, and nothing is written", async () => {
    const { write, settings } = await opening(() => now);
    const answers = [
      await write(
        OUTER,
        ROLES_BOARD,
        [],
        [{ role: "fixer", component: "board.garden" }],
      ),
      await write(
        OUTER,
        ROLES_BOARD,
        [],
        [{ role: "builder", component: "board.desk" }],
      ),
      await write(
        OUTER,
        ROLES_BOARD,
        [],
        [{ role: "builder", component: "garden" }],
      ),
    ];
    expect(answers.map(why)).toEqual([
      'The board each role starts from here cannot take that value: no role is called "fixer" to start its board from board.garden: the closest are gardener, builder.',
      UNDECLARED,
      "The board each role starts from here cannot take that value: item 1's Board starts from: a component is a toolkit's id, a dot and one of its components, like board.garden, and \"garden\" is not one.",
    ]);
    expect(settings.read(OUTER, ROLES_BOARD)?.chosen ?? null).toBeNull();
  });

  test("a pair naming what every object answers to, as board.constructor, is refused when written like any component nothing declares, and nothing is written", async () => {
    const { write, settings } = await opening(() => now);
    const answers = await Promise.all(
      ["board.constructor", "board.toString"].map((component) =>
        write(OUTER, ROLES_BOARD, [], [{ role: "builder", component }]),
      ),
    );
    expect([
      answers.map((answer) => why(answer).split(": the closest")[0]),
      settings.read(OUTER, ROLES_BOARD)?.chosen ?? null,
    ]).toEqual([
      [
        'The board each role starts from here cannot take that value: no loaded toolkit declares the component "board.constructor"',
        'The board each role starts from here cannot take that value: no loaded toolkit declares the component "board.toString"',
      ],
      null,
    ]);
  });

  test("a pair this garden already keeps stays when its component is no longer loaded, so the rest of its list is still written, and boards start from the next pair or the role's own; a new pair naming it is still refused", async () => {
    let loaded = then;
    const { write, settings } = await opening(() => loaded);
    const stale = { role: "builder", component: "board.desk" };
    expect(kindOf(await write(OUTER, ROLES_BOARD, [], [stale]))).toBe("done");
    expect(
      kindOf(
        await write(
          HOME,
          ROLES_BOARD,
          [],
          [{ role: "builder", component: "board.home" }],
        ),
      ),
    ).toBe("done");
    loaded = now;
    const kept = await write(
      OUTER,
      ROLES_BOARD,
      [],
      [stale, { role: GARDENER, component: "board.garden" }],
    );
    const fresh = await write(INNER, ROLES_BOARD, [], [stale]);
    expect([why(kept), why(fresh)]).toEqual(["done", UNDECLARED]);
    expect([
      from(settings, INNER, "builder"),
      from(settings, INNER, GARDENER),
    ]).toEqual(["board.home", "board.garden"]);
  });

  test("which pair a role starts from in a garden says where it was kept, and every nearer pair skipped says why; with none the role's own", async () => {
    let loaded = then;
    const { write, settings } = await opening(() => loaded);
    await write(
      OUTER,
      ROLES_BOARD,
      [],
      [
        { role: "builder", component: "board.desk" },
        { role: GARDENER, component: "board.garden" },
      ],
    );
    await write(
      HOME,
      ROLES_BOARD,
      [],
      [{ role: "builder", component: "board.home" }],
    );
    loaded = now;
    const kept = keptStarts(settings.items(INNER, ROLES_BOARD));
    expect([
      startOf(now, RoleId.spelled("builder"), kept),
      startOf(now, GARDENER, kept),
      startOf(now, GARDENER, []),
    ]).toEqual([
      {
        component: "board.home",
        from: { kind: "garden", at: HOME },
        skipped: [
          {
            component: "board.desk",
            at: OUTER,
            why: "board.desk is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused",
          },
        ],
      },
      {
        component: "board.garden",
        from: { kind: "garden", at: OUTER },
        skipped: [],
      },
      { component: "board.blank", from: { kind: "role" }, skipped: [] },
    ] as never);
  });
});

describe("the board each role starts from, as the page picks it", () => {
  const ROOT = resolve(import.meta.dir, "../../../..");
  const OWN = resolve(ROOT, "tests/own");
  const GREETING = ToolkitId.spelled("greeting");
  const loadedWith = async (folders: readonly string[]) => {
    const loaded = await loadRegistry(
      realWorld().files,
      (path) => import(path),
      folders,
      DERIVED_PROVIDED,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    return loaded;
  };
  const loadedFrom = async (folders: readonly string[]): Promise<Registry> =>
    (await loadedWith(folders)).registry;
  const kitsOf = (answer: RolesStarted) =>
    [...answer.kits]
      .sort((one, other) => one.id.localeCompare(other.id))
      .map((kit): readonly (string | readonly string[])[] => [
        kit.id,
        kit.name,
        kit.from,
        kit.components,
      ]);

  test("its component is picked, not typed, and every component each loaded toolkit declares is offered by its toolkit, with the toolkit's name and whose folder it is in", async () => {
    const shipped = await loadedFrom([ROOT]);
    const loaded = await loadedWith([ROOT, OWN]);
    const both = loaded.registry;
    const yours = loaded.from(OWN).toolkits;
    expect(
      (listOf(ROLES_BOARD_SETTING.control)?.fields ?? []).map((field) => [
        field.path.join("."),
        field.control.kind,
      ]),
    ).toEqual([
      ["role", "role"],
      ["component", "component"],
    ]);
    const board = [
      "board",
      "Board",
      "tend",
      [
        "board.home",
        "board.garden",
        "board.blank",
        "board.agent",
        "board.code-tendy",
        "board.lead",
        "board.snoozed",
        "board.link",
        "board.note-link",
      ],
    ];
    const memory = ["memory", "Memory", "tend", ["memory.near"]];
    const followUps = [
      "follow-ups",
      "Follow-ups",
      "tend",
      ["follow-ups.queue"],
    ];
    const meetings = ["meetings", "Meetings", "tend", ["meetings.board"]];
    const pr = ["pr", "Pull requests", "tend", ["pr.pull-request"]];
    const buildAndLand = [
      "build-and-land",
      "Build and land",
      "tend",
      [
        "build-and-land.flow",
        "build-and-land.progress",
        "build-and-land.tickets",
        "build-and-land.head",
      ],
    ];
    const reviewers = [
      "reviewers",
      "Reviewers",
      "tend",
      ["reviewers.desk", "reviewers.review"],
    ];
    const swarm = [
      "swarm",
      "Swarm board",
      "tend",
      ["swarm.board", "swarm.desk"],
    ];
    const workMode = ["work-mode", "Work mode", "tend", ["work-mode.panel"]];
    expect(kitsOf(rolesStartedOf(shipped, [], []))).toEqual([
      board,
      buildAndLand,
      followUps,
      meetings,
      memory,
      pr,
      reviewers,
      swarm,
      workMode,
    ]);
    const kits = kitsOf(rolesStartedOf(both, yours, []));
    const declaringYours = both
      .toolkits()
      .filter(
        (toolkit) =>
          yours.includes(toolkit.id) &&
          Object.keys(toolkit.components).length > 0,
      )
      .map((toolkit) => toolkit.id);
    expect([
      kits.filter((kit) => kit[2] === "tend"),
      kits.filter((kit) => kit[2] === "yours").map((kit) => kit[0]),
      kits.find((kit) => kit[0] === GREETING),
    ]).toEqual([
      [
        board,
        buildAndLand,
        followUps,
        meetings,
        memory,
        pr,
        reviewers,
        swarm,
        workMode,
      ],
      [...declaringYours].sort(),
      [
        "greeting",
        "Greeting",
        "yours",
        ["greeting.desk", "greeting.note", "greeting.wide", "greeting.tall"],
      ],
    ]);
    expect(yours.includes(GREETING)).toBe(true);
    expect(
      rolesStartedOf(both, [GREETING], []).roles.map((one) => one.id),
    ).toEqual(both.roles().map((info) => info.id));
  }, 30_000);

  test("a kept pair whose toolkit is not loaded now is still listed where it was kept, and passed over in the words startOf gives; a pair kept for a role not loaded now is still listed, and roles says which are loaded", async () => {
    let loaded = await loadedFrom([ROOT, OWN]);
    const shipped = await loadedFrom([ROOT]);
    const found = declarationsOf(loaded, [ROLES_BOARD_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => loaded,
      root: () => HOME,
    });
    const written = [
      await write(
        OUTER,
        ROLES_BOARD,
        [],
        [
          { role: "builder", component: "greeting.desk" },
          { role: "greeter", component: "board.blank" },
        ],
      ),
      await write(
        HOME,
        ROLES_BOARD,
        [],
        [{ role: "builder", component: "board.home" }],
      ),
    ];
    loaded = shipped;
    const answer = rolesStartedOf(shipped, [], settings.listed(INNER, null));
    expect(written.map(kindOf)).toEqual(["done", "done"]);
    expect([
      kitsOf(answer).map(([kit]) => kit),
      answer.roles.some((one) => one.id === "greeter"),
    ]).toEqual([
      [
        "board",
        "build-and-land",
        "follow-ups",
        "meetings",
        "memory",
        "pr",
        "reviewers",
        "swarm",
        "work-mode",
      ],
      false,
    ]);
    expect(answer.started).toEqual([
      {
        role: "builder",
        component: "board.home",
        from: { kind: "garden", at: HOME },
        skipped: [
          {
            component: "greeting.desk",
            at: OUTER,
            why: "greeting.desk is declared by no toolkit loaded now: its toolkit is gone, or the folder that holds it was refused",
          },
        ],
        kept: [
          { component: "greeting.desk", at: OUTER },
          { component: "board.home", at: HOME },
        ],
      },
      {
        role: "greeter",
        component: "board.blank",
        from: { kind: "garden", at: OUTER },
        skipped: [],
        kept: [{ component: "board.blank", at: OUTER }],
      },
    ] as never);
    expect(
      kindOf(
        await write(
          OUTER,
          ROLES_BOARD,
          [],
          [
            { role: "builder", component: "greeting.desk" },
            { role: "greeter", component: "board.blank" },
            { role: GARDENER, component: "board.garden" },
          ],
        ),
      ),
    ).toBe("done");
    expect(
      why(
        await write(
          INNER,
          ROLES_BOARD,
          [],
          [{ role: "builder", component: "greeting.desk" }],
        ),
      ),
    ).toStartWith(
      'The board each role starts from here cannot take that value: no loaded toolkit declares the component "greeting.desk"',
    );
  }, 30_000);

  const why = (answer: Answer): string =>
    answer.kind === "refused" ? answer.refusal.why : answer.kind;
});

describe("what each role carries in a garden, and where each comes from", () => {
  const kit = (id: string, name: string, base: boolean): Toolkit =>
    defineToolkit({
      id,
      name,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        look: {
          says: "Looks",
          input: {},
          onlyReads: true,
          calledBy: "anyone",
          call: async () => done("looked", 0),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
  const keeper = (carries: readonly string[]): Role =>
    defineRole({
      id: "keeper",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "board.blank",
      helpers: [],
      carries,
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
  const then = registryOf(
    [hours([]), kit("tally", "Tally", false), kit("dusk", "Dusk", false)],
    [role(GARDENER, [], []), builder(), keeper([]), role("night-owl", [], [])],
  );
  const now = registryOf(
    [hours([]), kit("tally", "Tally", true), kit("clock", "Clock", true)],
    [role(GARDENER, [], []), builder(), keeper(["hours"])],
  );

  const kept = async () => {
    const found = declarationsOf(then, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => then,
      root: () => HOME,
    });
    const written = [
      await write(
        HOME,
        ROLES_CARRY,
        [],
        [
          { role: GARDENER, toolkit: "hours" },
          { role: "builder", toolkit: "hours" },
        ],
      ),
      await write(
        OUTER,
        ROLES_CARRY,
        [],
        [
          { role: "builder", toolkit: "hours" },
          { role: "builder", toolkit: "tally" },
          { role: "builder", toolkit: "dusk" },
          { role: "keeper", toolkit: "hours" },
          { role: "night-owl", toolkit: "hours" },
        ],
      ),
    ];
    return { settings, written };
  };

  test("a role's own file comes first, then each pair kept down the gardens from the nearest, each once; a pair naming what is no longer loaded, a toolkit every role holds, or one the role's file already carries, says so", async () => {
    const { settings, written } = await kept();
    const answer = rolesCarriedOf(
      now,
      [ToolkitId.spelled("hours")],
      settings.listed(INNER, null),
    );
    expect(written.map(kindOf)).toEqual(["done", "done"]);
    expect(answer.carriable).toEqual([
      { id: "hours" as never, name: "Working hours", from: "yours" },
    ]);
    expect(
      answer.carried
        .filter((one) => one.role === "builder" && one.toolkit === "hours")
        .map((one) => one.from),
    ).toEqual([{ kind: "garden", at: OUTER, also: [HOME] }]);
    expect(answer.roles).toEqual([
      { id: GARDENER, name: `The ${GARDENER}` },
      { id: "builder", name: "The builder" },
      { id: "keeper", name: "The keeper" },
    ] as never);
    expect(
      answer.carried.map((one) => [
        one.role,
        one.name,
        one.from.kind === "garden" ? one.from.at : "its file",
        one.fault,
      ]),
    ).toEqual([
      ["keeper", "Working hours", "its file", null],
      ["builder", "Working hours", OUTER, null],
      ["builder", "Tally", OUTER, "base"],
      ["builder", "dusk", OUTER, "toolkit"],
      ["keeper", "Working hours", OUTER, "always"],
      ["night-owl", "Working hours", OUTER, "role"],
      [GARDENER, "Working hours", HOME, null],
    ]);
  });

  test("a pair for every role adds its toolkit to each role, one that names its tools as only too", async () => {
    const code = registryOf(
      [hours([]), kit("dusk", "Dusk", false)],
      [
        role(GARDENER, [], []),
        role("keeper", [], []),
        role("judge", { only: ["dusk.look"] }, []),
      ],
    );
    const kept = (items: readonly Json[]): readonly string[] =>
      keptIn(
        items.map((value) => ({ value, from: { kind: "chosen", at: HOME } })),
        code,
      ).map((one) => `${one.role} ${one.toolkit}`);
    expect(kept([{ role: "*", toolkit: "hours" }])).toEqual([
      `${GARDENER} hours`,
      "keeper hours",
      "judge hours",
    ]);
  });

  test("a toolkit is the person's by its id, so one of theirs named as a shipped one marks only itself; a toolkit with no tool and no listener is not offered", () => {
    const named = registryOf(
      [
        hours([]),
        kit("hours-mine", "Working hours", false),
        { ...kit("quiet", "Quiet", false), tools: {} },
      ],
      [role(GARDENER, [], [])],
    );
    expect(
      rolesCarriedOf(named, [ToolkitId.spelled("hours-mine")], []).carriable,
    ).toEqual([
      { id: "hours" as never, name: "Working hours", from: "tend" },
      { id: "hours-mine" as never, name: "Working hours", from: "yours" },
    ]);
  });

  test("a new pair the role's own file already carries is refused in words, and nothing is written", async () => {
    const found = declarationsOf(now, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => now,
      root: () => HOME,
    });
    const again = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "keeper", toolkit: "hours" }],
    );
    expect([
      again.kind === "refused" ? again.refusal.why : again.kind,
      settings.read(OUTER, ROLES_CARRY)?.chosen ?? null,
    ]).toEqual([
      "Each role's toolkits here cannot take that value: keeper always carries Working hours, so a garden does not add it.",
      null,
    ]);
  });

  test("a pair this garden already keeps stays when what it names is no longer loaded, so the rest of the garden's list is still written; a new pair naming what is not loaded is still refused", async () => {
    const found = declarationsOf(then, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    let loaded = then;
    const write = gardenWrite({
      settings,
      registry: () => loaded,
      root: () => HOME,
    });
    const stale = [
      { role: "builder", toolkit: "dusk" },
      { role: "builder", toolkit: "tally" },
      { role: "night-owl", toolkit: "hours" },
    ];
    const first = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "builder", toolkit: "hours" }, ...stale],
    );
    await write(HOME, ROLES_CARRY, [], [{ role: GARDENER, toolkit: "dusk" }]);
    loaded = now;
    const removed = await write(OUTER, ROLES_CARRY, [], stale);
    const added = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [...stale, { role: GARDENER, toolkit: "hours" }],
    );
    const fromAbove = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [...stale, { role: GARDENER, toolkit: "dusk" }],
    );
    const unknown = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [...stale, { role: "builder", toolkit: "dawn" }],
    );
    const why = (answer: Answer): string =>
      answer.kind === "refused" ? answer.refusal.why : answer.kind;
    expect([first, removed, added].map(kindOf)).toEqual([
      "done",
      "done",
      "done",
    ]);
    expect([why(fromAbove), why(unknown)]).toEqual([
      `Each role's toolkits here cannot take that value: no toolkit called "dusk" is loaded, and the loaded ones closest to it are hours.`,
      `Each role's toolkits here cannot take that value: no toolkit called "dawn" is loaded, and the loaded ones closest to it are hours.`,
    ]);
    expect(
      carriedIn(settings.read(OUTER, ROLES_CARRY)).map(
        (pair) => `${pair.role} ${pair.toolkit}`,
      ),
    ).toEqual([
      "builder dusk",
      "builder tally",
      "night-owl hours",
      "gardener hours",
      "gardener dusk",
    ]);
  });

  test("a toolkit most roles hold is offered once a role that names its tools as only is loaded, is written for that role, and is refused for every role", async () => {
    const judged = registryOf(
      [hours([]), kit("clock", "Clock", true)],
      [role(GARDENER, [], []), role("judge", { only: ["hours.look"] }, [])],
    );
    const ids = (registry: Registry): readonly string[] =>
      offeredIn(registry).toolkits.map((one) => one.id);
    expect([ids(now), ids(judged)]).toEqual([["hours"], ["hours", "clock"]]);
    expect(
      rolesCarriedOf(judged, [], []).carriable.map((one): string => one.id),
    ).toEqual(["hours"]);
    const found = declarationsOf(judged, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => judged,
      root: () => HOME,
    });
    const pair = [{ role: "judge", toolkit: "clock" }];
    const all = [...pair, { role: "*", toolkit: "clock" }];
    expect([
      kindOf(await write(OUTER, ROLES_CARRY, [], pair)),
      kindOf(await write(OUTER, ROLES_CARRY, [], all)),
      settings.read(OUTER, ROLES_CARRY)?.chosen ?? null,
    ]).toEqual(["done", "refused invalid", pair]);
  });

  test("a role a supervisor starts as its helper is given no toolkit: not by a pair for every role, and the page offers no role of its kind", () => {
    const watched = registryOf(
      [
        hours([]),
        kit("clock", "Clock", true),
        {
          ...kit("watch", "Watch", false),
          supervises: {
            covers: "owner",
            supervisors: [],
            helpers: [RoleId.spelled("judge")],
          },
        },
      ],
      [role(GARDENER, [], []), role("judge", { only: ["hours.look"] }, [])],
    );
    const everyRole = [
      {
        value: { role: "*", toolkit: "hours" },
        from: { kind: "chosen", at: HOME },
      },
    ] as const;
    expect({
      given: keptIn(everyRole, watched).map((one): string => one.role),
      roles: rolesCarriedOf(watched, [], []).roles.map((one): string => one.id),
      offered: offeredIn(watched).toolkits.map((one) => one.id),
    }).toEqual({
      given: [GARDENER],
      roles: [GARDENER],
      offered: ["hours", "watch"],
    });
  });

  test("a toolkit a role holds is refused when written, in words that say so, and nothing is written", async () => {
    const found = declarationsOf(now, [ROLES_CARRY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fakeWorld(FAKE_START)),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    const write = gardenWrite({
      settings,
      registry: () => now,
      root: () => HOME,
    });
    const based = await write(
      OUTER,
      ROLES_CARRY,
      [],
      [{ role: "builder", toolkit: "clock" }],
    );
    expect([
      based.kind === "refused" ? based.refusal.why : based.kind,
      settings.read(OUTER, ROLES_CARRY)?.chosen ?? null,
    ]).toEqual([
      "Each role's toolkits here cannot take that value: builder has Clock already, so a garden does not add it.",
      null,
    ]);
  });
});

describe("a setting of this machine's chosen on another machine", () => {
  test("is not listed among this machine's settings, and a write of it here is refused in the words given, leaving nothing written", async () => {
    const writer = await writerOn(fakeWorld(FAKE_START));
    const words =
      "the builder's defaults are chosen on the machine you sit at, and handed to devbox";
    const settings = await opened({
      writer,
      declarations: fixture,
      above: () => [],
      root: () => HOME,
      secrets: fakeSecretStore(),
      thisMachine: [DEFAULTS],
      gardenAlone: [SAFETY],
      onlyShrink: [],
      ...ALL_HERE,
      chosenElsewhere: new Map([[DEFAULTS, words]]),
    });
    const before = docText(writer);
    const written = await settings.write(MACHINE_SCOPE, DEFAULTS, [], {
      model: "small",
    });
    const cleared = await settings.write(MACHINE_SCOPE, DEFAULTS, [], null);
    const why = (answer: Answer): string =>
      answer.kind === "refused"
        ? `${answer.refusal.kind.kind}: ${answer.refusal.why}`
        : answer.kind;
    expect([
      why(written),
      why(cleared),
      settings.listedHere().map((one) => one.setting.id),
      docText(writer) === before,
    ]).toEqual([`invalid: ${words}`, `invalid: ${words}`, [], true]);
  });
});

describe("the garden's repository", () => {
  const repositoryBench = async () => {
    const fake = fakeWorld(FAKE_START);
    const registry = registryOf(
      [hours([])],
      [role(GARDENER, [], []), builder()],
    );
    const found = declarationsOf(registry, [REPOSITORY_SETTING]);
    if (found.kind !== "declared") throw new Error(found.why);
    const settings = await settingsWith(
      await writerOn(fake),
      fakeSecretStore(),
      () => found.declarations,
      ALL_HERE,
    );
    return {
      settings,
      write: gardenWrite({
        settings,
        registry: () => registry,
        root: () => HOME,
      }),
    };
  };

  test("is one of Tend's own, listed under Tend in plain words, empty until chosen, and read down the gardens from Home", async () => {
    const { settings, write } = await repositoryBench();
    expect(listing(settings, INNER, REPOSITORY)).toMatchObject({
      heading: "Tend",
      setting: {
        label:
          "The repository this garden's Tendies work in, each in a worktree of its own",
        control: { kind: "repository" },
        value: "",
      },
      from: { kind: "default" },
    });
    expect(kindOf(await write(HOME, REPOSITORY, [], "/work/shelf"))).toBe(
      "done",
    );
    expect(
      kindOf(await write(OUTER, REPOSITORY, [], "git@github.com:o/r.git")),
    ).toBe("done");
    expect([
      chosen(settings, HOME, REPOSITORY),
      chosen(settings, OUTER, REPOSITORY),
      chosen(settings, INNER, REPOSITORY),
      listing(settings, INNER, REPOSITORY)?.from,
    ]).toEqual([
      "/work/shelf",
      "git@github.com:o/r.git",
      "git@github.com:o/r.git",
      { kind: "chosen", at: OUTER },
    ]);
  });

  test("a value git cannot fetch is refused in plain words with no setting's id in them, and nothing is kept", async () => {
    const { settings, write } = await repositoryBench();
    const typo = await write(OUTER, REPOSITORY, [], "the shelf");
    expect(typo).toEqual({
      kind: "refused",
      refusal: {
        kind: { kind: "invalid" },
        why: '"the shelf" is not a repository git can fetch: name a folder from the root, like /Users/you/code, or the address git fetches it from',
      },
    });
    expect(chosen(settings, OUTER, REPOSITORY)).toBeNull();
  });

  test("an empty repository written on a garden clears that garden's own, so the one above it is read again, never hidden; at Home it means none chosen", async () => {
    const { settings, write } = await repositoryBench();
    await write(HOME, REPOSITORY, [], "/work/shelf");
    await write(OUTER, REPOSITORY, [], "/work/own");
    const cleared = await write(OUTER, REPOSITORY, [], "");
    expect([
      cleared,
      chosen(settings, OUTER, REPOSITORY),
      listing(settings, OUTER, REPOSITORY)?.from,
      listing(settings, OUTER, REPOSITORY)?.chosen,
    ]).toEqual([
      { kind: "done", done: { cleared: REPOSITORY } },
      "/work/shelf",
      { kind: "chosen", at: HOME },
      false,
    ]);
    expect([
      kindOf(await write(INNER, REPOSITORY, [], "")),
      chosen(settings, INNER, REPOSITORY),
    ]).toEqual(["done", "/work/shelf"]);
    expect([
      kindOf(await write(HOME, REPOSITORY, [], "")),
      settings.read(OUTER, REPOSITORY),
      listing(settings, HOME, REPOSITORY)?.from,
    ]).toEqual(["done", { chosen: null, default: "" }, { kind: "default" }]);
  });

  test("a value kept under a role's old repository id, declared by nothing now, does not stop settings opening, is not read, and stays beside what is written now", async () => {
    const fake = fakeWorld(FAKE_START);
    const OLD = id("builder.repository");
    const old = declared(
      registryOf(
        [hours([])],
        [
          role(GARDENER, [], []),
          role(
            "builder",
            [],
            [
              {
                shownOn: "page",
                job: "gardens",
                id: "builder.repository",
                label: "Old",
                default: "",
                control: { kind: "repository" },
                critical: null,
                refuses: refusesNothing,
              },
            ],
          ),
        ],
      ),
    );
    const first = await writerOn(fake);
    expect(
      kindOf(
        await (
          await settingsWith(first, fakeSecretStore(), () => old, ALL_HERE)
        ).write(HOME_SCOPE, OLD, [], "/work/old"),
      ),
    ).toBe("done");
    await first.close();
    const now = declarationsOf(
      registryOf([hours([])], [role(GARDENER, [], []), builder()]),
      [REPOSITORY_SETTING],
    );
    if (now.kind !== "declared") throw new Error(now.why);
    const second = await writerOn(fake);
    const reopened = await settingsWith(
      second,
      fakeSecretStore(),
      () => now.declarations,
      ALL_HERE,
    );
    expect([
      reopened.read(HOME, OLD),
      listing(reopened, HOME, OLD),
      chosen(reopened, HOME, REPOSITORY),
      chosen(reopened, HOME, ZONE),
    ]).toEqual([null, undefined, null, null]);
    expect(
      kindOf(await reopened.write(HOME_SCOPE, REPOSITORY, [], "/work/shelf")),
    ).toBe("done");
    await second.close();
    const back = await settingsWith(
      await writerOn(fake),
      fakeSecretStore(),
      () => old,
      ALL_HERE,
    );
    expect([
      chosen(reopened, OUTER, REPOSITORY),
      chosen(back, HOME, OLD),
    ]).toEqual(["/work/shelf", "/work/old"]);
  });
});

describe("Safety's rules listed by a Home on main's code", () => {
  const at = (garden: TendyId) => ({ kind: "chosen", at: garden }) as const;

  test("the machine you sit at lists its rules object with no items, as main does: here they read as the rows it means, an always-refused pattern among them, alone and under a garden's own rows", async () => {
    const ROOT = TendyId.spelled("t-root-on-main");
    const MINE = TendyId.spelled("t-mine");
    const RULES = id("safety-rules.rules");
    const kept = { bash: { denyAbsolute: ["shred *"], allow: ["ls"] } };
    const listed = new Map<TendyId, readonly GardenValue[]>([
      [ROOT, [{ id: RULES, value: kept, from: at(ROOT), items: null }]],
    ]);
    const settings = await opened({
      inUse: () => new Set(),
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: () =>
        declared(
          registryOf([safetyRules], [role(GARDENER, [], []), builder()]),
        ),
      above: () => [],
      root: () => ROOT,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: (one) => one === MINE,
      satAt: () => false,
      sitsHere: false,
      far: (one) => listed.get(one) ?? null,
      farSafety: () => null,
      touched: () => {},
      chosenElsewhere: NOTHING_ELSEWHERE,
      report: () => {},
    });
    const row = (tier: string, pattern: string): Json => ({
      kind: "command",
      tier,
      pattern,
    });
    const alone = settings.items(MINE, RULES);
    await settings.write(garden(MINE), RULES, [], [row("allow", "make")]);
    expect([alone, settings.items(MINE, RULES)]).toEqual([
      [
        { value: row("allow", "ls"), from: at(ROOT) },
        { value: row("denyAbsolute", "shred *"), from: at(ROOT) },
      ],
      [
        { value: row("allow", "make"), from: at(MINE) },
        { value: row("allow", "ls"), from: at(ROOT) },
        { value: row("denyAbsolute", "shred *"), from: at(ROOT) },
      ],
    ]);
  });

  test("saving rows over a kept rules object names whose rules it replaced: Home's under Home, the garden above's under a garden in between, and nobody's when nothing above chose any", async () => {
    const ROOT = TendyId.spelled("t-root");
    const MIDDLE = TendyId.spelled("t-middle");
    const INNER = TendyId.spelled("t-inner");
    const RULES = id("safety-rules.rules");
    const rows = [{ kind: "command", tier: "allow", pattern: "ls" }];
    const savedOver = async (
      chosenAbove: readonly TendyId[],
      above: readonly TendyId[],
      garden: TendyId,
    ): Promise<Answer> => {
      const writer = await writerOn(fakeWorld(FAKE_START));
      const settings = await opened({
        inUse: () => new Set(),
        writer,
        declarations: () =>
          declared(
            registryOf([safetyRules], [role(GARDENER, [], []), builder()]),
          ),
        above: () => above,
        root: () => ROOT,
        secrets: fakeSecretStore(),
        thisMachine: [],
        gardenAlone: [],
        onlyShrink: [],
        safety: () => "reviewing",
        hosts: () => true,
        satAt: () => false,
        sitsHere: true,
        far: () => null,
        farSafety: () => null,
        touched: () => {},
        chosenElsewhere: NOTHING_ELSEWHERE,
        report: () => {},
      });
      for (const one of chosenAbove)
        await settings.write(
          one === ROOT ? { kind: "home" } : { kind: "garden", garden: one },
          RULES,
          [],
          [{ kind: "command", tier: "allow", pattern: "git *" }],
        );
      await writer.commit(
        () =>
          new Map([
            [
              partKey(["settings", "gardens", garden]),
              { [RULES]: { bash: { allow: ["ls"] } } },
            ],
          ]),
      );
      return settings.write({ kind: "garden", garden }, RULES, [], rows);
    };
    const words = (above: string) =>
      `These rules replaced the ones from ${above} here until now. Now that they are saved, the ones from ${above} apply here too.`;
    expect([
      await savedOver([ROOT], [], MIDDLE),
      await savedOver([ROOT, MIDDLE], [MIDDLE], INNER),
      await savedOver([], [MIDDLE], INNER),
    ]).toEqual([
      doneAll({ written: RULES, replaced: words("Home") }),
      doneAll({ written: RULES, replaced: words("the garden above") }),
      done("written", RULES),
    ]);
  });

  test("a list setting that reads an older shape takes a whole value in that shape and keeps it as its rows, and refuses one it cannot read in the setting's own words", async () => {
    const ROOT = TendyId.spelled("t-root-import");
    const RULES = id("safety-rules.rules");
    const settings = await opened({
      inUse: () => new Set(),
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: () =>
        declared(
          registryOf([safetyRules], [role(GARDENER, [], []), builder()]),
        ),
      above: () => [],
      root: () => ROOT,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: () => true,
      satAt: () => false,
      sitsHere: true,
      far: () => null,
      farSafety: () => null,
      touched: () => {},
      chosenElsewhere: NOTHING_ELSEWHERE,
      report: () => {},
    });
    const old = {
      bash: { allow: ["ls*"], deny: ["rm -rf *"], check: ["hg push*"] },
      tend: { other: { allow: ["Skill *"] } },
    };
    expect(await settings.write(HOME_SCOPE, RULES, [], old)).toEqual(
      done("written", RULES),
    );
    expect(settings.read(ROOT, RULES)?.chosen).toEqual([
      { kind: "command", tier: "allow", pattern: "ls*" },
      { kind: "command", tier: "deny", pattern: "rm -rf *" },
      { kind: "command", tier: "check", pattern: "hg push*" },
      { kind: "other", tier: "allow", pattern: "Skill *" },
    ]);
    const refusal = await settings.write(HOME_SCOPE, RULES, [], {
      bash: { allow: "ls*" },
    });
    expect(
      refusal.kind === "refused" ? refusal.refusal.why : refusal.kind,
    ).toBe(
      "The rules Safety judges every call by cannot take that value: bash.allow must be a list of patterns.",
    );
    expect(settings.read(ROOT, RULES)?.chosen).toHaveLength(4);
  });

  test("the items of a setting nothing declares are refused as its value is, not answered as none", async () => {
    const ROOT = TendyId.spelled("t-root-on-main");
    const settings = await opened({
      inUse: () => new Set(),
      writer: await writerOn(fakeWorld(FAKE_START)),
      declarations: () =>
        declared(
          registryOf([safetyRules], [role(GARDENER, [], []), builder()]),
        ),
      above: () => [],
      root: () => ROOT,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "reviewing",
      hosts: () => true,
      satAt: () => false,
      sitsHere: true,
      far: () => null,
      farSafety: () => null,
      touched: () => {},
      chosenElsewhere: NOTHING_ELSEWHERE,
      report: () => {},
    });
    expect(() => settings.items(ROOT, id("safety-rules.nothing"))).toThrow(
      "nothing declares the setting safety-rules.nothing",
    );
  });

  test("local inherited setting caches invalidate on writes and topology changes, and non-local ancestors always read fresh far settings", async () => {
    const HOME_ID = TendyId.spelled("t-cache-home");
    const PARENT_A = TendyId.spelled("t-cache-parent-a");
    const PARENT_B = TendyId.spelled("t-cache-parent-b");
    const CHILD_ID = TendyId.spelled("t-cache-child");
    const ZONE = id("hours.zone");
    const zoned: Toolkit = {
      ...hours([]),
      settings: [
        {
          shownOn: "page",
          job: tendJobId("gardens"),
          id: ZONE,
          label: "Zone",
          default: "UTC",
          control: { kind: "text", trims: false },
          critical: null,
          refuses: refusesNothing,
        },
      ],
    };
    const found = declarationsOf(
      registryOf([zoned], [role(GARDENER, [], []), builder()]),
      [],
    );
    if (found.kind !== "declared") throw new Error(found.why);
    const writer = await writerOn(fakeWorld(FAKE_START));
    let currentAbove: readonly TendyId[] = [PARENT_A, HOME_ID];
    let homeIsLocal = true;
    let farHomeZone = "Asia/Tokyo";
    const settings = await opened({
      inUse: () => new Set([ToolkitId.spelled("hours")]),
      writer,
      declarations: () => found.declarations,
      above: (garden) => (garden === CHILD_ID ? currentAbove : []),
      root: () => HOME_ID,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "yolo",
      hosts: (garden) => (garden === HOME_ID ? homeIsLocal : true),
      satAt: () => false,
      sitsHere: true,
      far: (garden) =>
        garden === HOME_ID
          ? [
              {
                id: ZONE,
                value: farHomeZone,
                from: { kind: "chosen", at: HOME_ID },
                items: null,
              },
            ]
          : null,
      farSafety: () => null,
      touched: () => {},
      chosenElsewhere: NOTHING_ELSEWHERE,
      report: () => {},
    });

    expect(settings.read(CHILD_ID, ZONE)).toEqual({
      chosen: null,
      default: "UTC",
    });
    expect(settings.read(CHILD_ID, ZONE)).toEqual({
      chosen: null,
      default: "UTC",
    });
    expect(
      await settings.write(
        { kind: "garden", garden: HOME_ID },
        ZONE,
        [],
        "EST",
      ),
    ).toEqual(done("written", ZONE));
    expect(settings.read(CHILD_ID, ZONE)?.chosen).toBe("EST");

    expect(
      await settings.write(
        { kind: "garden", garden: PARENT_B },
        ZONE,
        [],
        "PST",
      ),
    ).toEqual(done("written", ZONE));
    expect(settings.read(CHILD_ID, ZONE)?.chosen).toBe("EST");
    currentAbove = [PARENT_B, HOME_ID];
    expect(settings.read(CHILD_ID, ZONE)?.chosen).toBe("PST");

    currentAbove = [HOME_ID];
    homeIsLocal = false;
    expect(settings.read(CHILD_ID, ZONE)?.chosen).toBe("Asia/Tokyo");
    farHomeZone = "Europe/London";
    expect(settings.read(CHILD_ID, ZONE)?.chosen).toBe("Europe/London");
  });
});
