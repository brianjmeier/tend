import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

import {
  GATE_SAFETY,
  TendyId,
  type Json,
  SettingId,
} from "../../../../packages/protocol/src/index";
import type { SettingDecl } from "../../../../packages/tend/src/declare";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { decodeRules } from "../../../../toolkits/safety-rules/rules";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { TEND_SETTINGS } from "../compose";
import { REBUILDABLE_FOLDERS, REBUILDABLE_FREE_UNDER } from "./tend";
import type { Registry } from "../registry/index";
import { openWriter, type Writer } from "../state/index";
import { fakeSecretStore } from "./fake";
import {
  HOME_PART,
  declarationsOf,
  settingsOn,
  type GardenValue,
  type Settings,
  type Taken,
} from "./index";

const HOME = TendyId.spelled("t-home");
const KITCHEN = TendyId.spelled("t-kitchen");
const SHELF = TendyId.spelled("t-shelf");
const YARD = TendyId.spelled("t-yard");

const THERE = "chosen there";
const RULES = "safety-rules.rules" as SettingId;
const DECISIONS = "safety-rules.decisions" as SettingId;

const TOOLKITS = resolve(import.meta.dir, "../../../../toolkits");

const shipped = await Promise.all(
  (await readdir(TOOLKITS)).map(
    async (name) =>
      ((await import(`${TOOLKITS}/${name}/index.ts`)) as { default: Toolkit })
        .default,
  ),
);

const registry: Registry = {
  role: () => null,
  roles: () => [],
  toolkit: () => null,
  toolkits: () => shipped,
  tool: () => null,
  listing: () => [],
  supervising: () => [],
};

const found = declarationsOf(registry, TEND_SETTINGS);
if (found.kind !== "declared") throw new Error(found.why);
const { declarations } = found;

const all: readonly SettingDecl[] = [
  ...TEND_SETTINGS,
  ...shipped.flatMap((toolkit) => toolkit.settings),
];

const isList = ({ control }: SettingDecl): boolean =>
  control.kind === "list" || "list" in control;

const listedAt = (
  at: TendyId,
  valued: (one: SettingDecl) => Json,
): readonly GardenValue[] =>
  all.map((one) => ({
    id: one.id,
    value: isList(one) ? [valued(one)] : valued(one),
    from: { kind: "chosen", at },
    items: isList(one)
      ? [{ value: valued(one), from: { kind: "chosen", at } }]
      : null,
  }));

const rule = (tier: string, pattern: string): Json => ({
  kind: "command",
  tier,
  pattern,
});

const decision = (kind: string, pattern: string): Json => ({
  says: `${kind} ${pattern}`,
  grants: { kind, on: "command", pattern },
  role: null,
  until: { kind: "never" },
});

const RULE_THERE = { kind: "command", tier: "allow", pattern: "rm *" };

const unheardAt = (at: TendyId): readonly GardenValue[] =>
  listedAt(at, ({ id }) =>
    id === GATE_SAFETY ? "yolo" : id === RULES ? RULE_THERE : THERE,
  ).map((one) => ({
    ...one,
    from: { kind: "unheard", at },
    items:
      one.items?.map(({ value }) => ({
        value,
        from: { kind: "unheard", at },
      })) ?? null,
  }));

const openedWith = async (made: {
  readonly above: readonly TendyId[];
  readonly far: ReadonlyMap<TendyId, readonly GardenValue[] | null>;
  readonly farSafety?: (garden: TendyId) => Taken | null;
  readonly satAt: (garden: TendyId) => boolean;
  readonly sitsHere: boolean;
}): Promise<{
  readonly settings: Settings;
  readonly writer: Writer;
  readonly reopen: () => Promise<Settings>;
}> => {
  const { world } = fakeWorld(FAKE_START);
  const writing = await openWriter(world, "/bench/state", "a garden elsewhere");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
  const reopen = async (): Promise<Settings> => {
    const opening = await settingsOn({
      writer: writing.writer,
      declarations: () => declarations,
      above: (at) => (at === SHELF ? made.above : [HOME]),
      root: () => HOME,
      secrets: fakeSecretStore(),
      thisMachine: [],
      gardenAlone: [],
      onlyShrink: [],
      safety: () => "reviewing",
      inUse: () => new Set(shipped.map((t) => t.id)),
      hosts: (at) => !made.far.has(at),
      satAt: made.satAt,
      sitsHere: made.sitsHere,
      far: (at) => made.far.get(at) ?? null,
      farSafety: made.farSafety ?? (() => null),
      touched: () => {},
      report: () => {},
      chosenElsewhere: new Map(),
    });
    if (opening.kind !== "opened") throw new Error(opening.why);
    return opening.settings;
  };
  return { settings: await reopen(), writer: writing.writer, reopen };
};

const settingsWith = async (
  made: Parameters<typeof openedWith>[0],
): Promise<Settings> => (await openedWith(made)).settings;

const idsTaken = (
  settings: Settings,
  garden: TendyId,
  from: TendyId,
): readonly SettingId[] =>
  all
    .filter(({ id }) => {
      const taken = settings.taken(garden, id)!;
      return taken.from.kind === "chosen" && taken.from.at === from;
    })
    .map(({ id }) => id);

const ids = (of: (one: SettingDecl) => boolean): readonly SettingId[] =>
  all.filter(of).map(({ id }) => id);

describe("a Tendy here whose garden stands under one on another machine", () => {
  const far = new Map([[KITCHEN, listedAt(KITCHEN, () => THERE)]]);
  const above = [KITCHEN, HOME];

  test.each([
    ["in a garden of its own here", SHELF],
    ["in that garden", KITCHEN],
  ])(
    "%s, takes from a linked machine what is not critical and, of what is, only what holds work back, by each setting's own declaration",
    async (_where, garden) => {
      const settings = await settingsWith({
        above,
        far,
        satAt: () => false,
        sitsHere: true,
      });
      expect(idsTaken(settings, garden, KITCHEN)).toEqual(
        ids(
          ({ critical, gardenOnly }) =>
            (!gardenOnly || garden === KITCHEN) &&
            (critical === null || critical.tightens?.(THERE) === true),
        ),
      );
    },
  );

  test("takes from a garden here that the linked machine says is above it only what holds work back", async () => {
    const settings = await settingsWith({
      above: [KITCHEN, YARD, HOME],
      far: new Map([[KITCHEN, []]]),
      satAt: () => false,
      sitsHere: true,
    });
    const chooses = (id: string, value: Json) =>
      settings.write(
        { kind: "garden", garden: YARD },
        id as SettingId,
        [],
        value,
      );
    await chooses("gate.safety", "yolo");
    await chooses("listeners", "off");
    await chooses("safety-rules.rules", [
      { kind: "command", tier: "allow", pattern: "ls" },
      { kind: "command", tier: "deny", pattern: "rm *" },
    ]);
    expect(
      ["gate.safety", "listeners", "safety-rules.rules"].map(
        (id) => settings.taken(SHELF, id as SettingId)!.value,
      ),
    ).toEqual([
      "reviewing",
      "off",
      [{ kind: "command", tier: "deny", pattern: "rm *" }],
    ]);
    expect(settings.taken(YARD, GATE_SAFETY)!.value).toBe("yolo");
  });

  test("takes from a garden on a linked machine neither the folders Tend deletes here nor the free disk that starts it", async () => {
    const settings = await settingsWith({
      above,
      far: new Map([
        [
          KITCHEN,
          listedAt(KITCHEN, ({ id }) =>
            id === REBUILDABLE_FREE_UNDER
              ? 100_000
              : id === REBUILDABLE_FOLDERS
                ? { folder: ".env-folder" }
                : THERE,
          ),
        ],
      ]),
      satAt: () => false,
      sitsHere: true,
    });
    expect([
      settings.taken(SHELF, REBUILDABLE_FREE_UNDER)!.value,
      settings.taken(SHELF, REBUILDABLE_FOLDERS)!.value,
    ]).toEqual([0, []]);
  });

  test("an older peer missing a garden-only permission has no known approval state", async () => {
    const id = SettingId.spelled("reviewers.autoReviewFor");
    const rows = listedAt(KITCHEN, () => true).filter((row) => row.id !== id);
    const before = {
      ...rows[0]!,
      id: SettingId.spelled("reviewers.autoReview"),
      value: true,
      items: null,
    };
    const settings = await settingsWith({
      above,
      far: new Map([[KITCHEN, [...rows, before]]]),
      satAt: () => false,
      sitsHere: true,
    });
    expect(
      settings.shownAt(KITCHEN, SettingId.spelled("reviewers.watch"))?.value,
    ).toBe(true);
    expect(settings.shownAt(KITCHEN, id)?.from).toEqual({
      kind: "unheard",
      at: KITCHEN,
    });
    expect(settings.one(KITCHEN, id)?.from).toEqual({
      kind: "unheard",
      at: KITCHEN,
    });
    const offered = settings.shown(KITCHEN, "agent", null);
    expect(offered.some((row) => row.from.kind === "unheard")).toBe(false);
    expect(offered.some((row) => row.setting.id === "listeners")).toBe(true);
    expect(offered.some((row) => row.setting.id === "reviewers.watch")).toBe(
      true,
    );
    expect(offered.some((row) => row.setting.id === id)).toBe(false);
    expect(
      settings.shown(KITCHEN, "agent", id).some((row) => row.setting.id === id),
    ).toBe(false);
    expect(settings.shown(SHELF, "agent", id)).toHaveLength(1);
    expect(settings.shownAt(SHELF, id)?.from).toEqual({ kind: "default" });
  });

  test("an older Home received after startup keeps listeners paused until reset, and a newer choice takes precedence", async () => {
    const { settings, writer, reopen } = await openedWith({
      above: [HOME],
      far: new Map(),
      satAt: () => false,
      sitsHere: true,
    });
    const id = SettingId.spelled("listeners");
    await writer.commit(() => new Map([[HOME_PART, { automations: "off" }]]));
    expect(settings.taken(SHELF, id)?.value).toBe("off");
    await settings.write({ kind: "home" }, id, [], null);
    expect((await reopen()).taken(SHELF, id)?.value).toBe("on");
    await writer.commit(
      () => new Map([[HOME_PART, { automations: "on", listeners: "off" }]]),
    );
    expect(settings.taken(SHELF, id)?.value).toBe("off");
    await writer.close();
  });

  test("an older peer can still send and receive Off without adding another setting", async () => {
    const old = SettingId.spelled("automations");
    const id = SettingId.spelled("listeners");
    const rows = listedAt(HOME, () => "off").map((row) =>
      row.id === id ? { ...row, id: old } : row,
    );
    const settings = await settingsWith({
      above: [HOME],
      far: new Map([[HOME, rows]]),
      satAt: () => true,
      sitsHere: false,
    });
    expect(settings.taken(SHELF, id)?.value).toBe("off");
    expect(settings.one(SHELF, old)).toBeNull();
    const told = settings.listing([SHELF])[0]!.values;
    expect(told.find((row) => row.id === old)?.value).toBe("off");
    expect(told.find((row) => row.id === id)?.value).toBe("off");
  });

  test("the old Auto Review switch of Home is still told to other machines and read from them, and turns on no repository", async () => {
    const old = SettingId.spelled("reviewers.autoReview");
    const repository = SettingId.spelled("reviewers.autoReviewFor");
    const made = { above: [HOME], satAt: () => true, sitsHere: false };
    const there = await settingsWith({
      ...made,
      far: new Map([
        [HOME, listedAt(HOME, ({ id }) => (id === old ? true : THERE))],
      ]),
    });
    expect(there.taken(SHELF, old)?.value).toBe(true);
    expect(there.taken(SHELF, repository)?.value).toBe("off");
    const { settings, writer } = await openedWith({ ...made, far: new Map() });
    await writer.commit(
      () => new Map([[HOME_PART, { [String(old)]: true } as Json]]),
    );
    expect(
      settings
        .listing([SHELF])[0]!
        .values.filter(({ id }) => id === old || id === repository)
        .map(({ id, value }) => [String(id), value]),
    ).toEqual([
      [String(repository), "off"],
      [String(old), true],
    ]);
  });

  test("a linked parent cannot supply its local preferences even when it is Home", async () => {
    const settings = await settingsWith({
      above: [HOME],
      far: new Map([[HOME, listedAt(HOME, () => THERE)]]),
      satAt: () => true,
      sitsHere: false,
    });
    const local = all.filter((d) => d.gardenOnly);
    expect(local.map((d) => d.id)).toContain(
      SettingId.spelled("reviewers.autoReviewFor"),
    );
    for (const d of local)
      expect(settings.taken(SHELF, d.id)).toMatchObject({
        value: d.default,
        from: { kind: "default" },
      });
  });

  test("takes each inheritable setting from the machine the person sits at", async () => {
    const settings = await settingsWith({
      above,
      far,
      satAt: (at) => at === KITCHEN,
      sitsHere: false,
    });
    expect(idsTaken(settings, SHELF, KITCHEN)).toEqual(
      ids((one) => !one.gardenOnly),
    );
  });

  test.each([
    ["on a linked machine", false, [GATE_SAFETY]],
    [
      "on the computer the person sits at",
      true,
      [GATE_SAFETY, RULES, DECISIONS, REBUILDABLE_FOLDERS],
    ],
  ] as const)(
    "%s, takes each inheritable setting from Home wherever it runs, and from there what lets calls through",
    async (_where, sitsHere, ownHere) => {
      const allowed: ReadonlyMap<string, Json> = new Map([
        [RULES, rule("allow", "ls")],
        [DECISIONS, decision("allow", "make tea")],
      ]);
      const settings = await settingsWith({
        above: [HOME],
        far: new Map([
          [HOME, listedAt(HOME, ({ id }) => allowed.get(id) ?? THERE)],
        ]),
        satAt: () => false,
        sitsHere,
      });
      expect(idsTaken(settings, SHELF, HOME)).toEqual(
        ids(
          ({ id, gardenOnly }) =>
            !gardenOnly && !(ownHere as readonly string[]).includes(id),
        ),
      );
    },
  );

  test("keeps what is stricter there beside what is chosen here, and Settings names the garden that does not decide", async () => {
    const strict: Readonly<Record<string, Json>> = {
      "gate.safety": "reviewing",
      listeners: "off",
      "models.banned": { model: "glm-*" },
      "safety-rules.rules": { kind: "command", tier: "deny", pattern: "rm *" },
      "safety-rules.decisions": { grants: { kind: "refuse" } },
    };
    const settings = await settingsWith({
      above,
      far: new Map([
        [KITCHEN, listedAt(KITCHEN, ({ id }) => strict[id] ?? THERE)],
      ]),
      satAt: () => false,
      sitsHere: true,
    });
    const here = { kind: "command", tier: "allow", pattern: "ls" };
    for (const [id, value] of [
      ["gate.safety", "yolo"],
      ["listeners", "on"],
      ["safety-rules.rules", [here]],
    ] as const)
      expect(
        (await settings.write({ kind: "home" }, id as SettingId, [], value))
          .kind,
      ).toBe("done");
    expect(
      Object.keys(strict).map(
        (id) => settings.taken(SHELF, id as SettingId)!.value,
      ),
    ).toEqual([
      "reviewing",
      "off",
      [strict["models.banned"]!],
      [strict["safety-rules.rules"]!, here],
      [strict["safety-rules.decisions"]!],
    ]);
    const passes = settings
      .listed(SHELF, null)
      .filter((one) => one.passes !== null);
    expect(passes.map((one) => one.setting.id).sort()).toEqual(
      settings
        .listed(SHELF, null)
        .filter(
          (one) =>
            one.critical !== null &&
            !all.find((d) => d.id === one.setting.id)?.gardenOnly,
        )
        .map((one) => one.setting.id)
        .sort(),
    );
    expect(new Set(passes.map((one) => one.passes))).toEqual(
      new Set([KITCHEN]),
    );
    expect(
      settings.listed(HOME, null).filter((one) => one.passes !== null),
    ).toEqual([]);
  });

  describe("a setting that was not heard on a linked machine", () => {
    test.each([
      ["a garden there", KITCHEN, true],
      ["Home there", HOME, true],
      ["Home on the machine the person sits at", HOME, false],
    ])("of %s, is the declared default here", async (_where, at, sitsHere) => {
      const settings = await settingsWith({
        above: at === HOME ? [HOME] : above,
        far: new Map([[at, unheardAt(at)]]),
        satAt: () => !sitsHere,
        sitsHere,
      });
      expect(
        all.flatMap((one) => {
          const { value } = settings.taken(SHELF, one.id)!;
          const items = settings.items(SHELF, one.id);
          return JSON.stringify(value) === JSON.stringify(one.default) &&
            (!isList(one) ||
              JSON.stringify(items.map((item) => item.value)) ===
                JSON.stringify(one.default))
            ? []
            : [one.id];
        }),
      ).toEqual([]);
    });

    test("of a garden between, leaves in force what Home here chose", async () => {
      const settings = await settingsWith({
        above,
        far: new Map([[KITCHEN, unheardAt(KITCHEN)]]),
        satAt: () => false,
        sitsHere: true,
      });
      const chosen: Readonly<Record<string, Json>> = {
        [RULES]: [{ kind: "command", tier: "deny", pattern: "rm *" }],
        listeners: "off",
      };
      for (const [id, value] of Object.entries(chosen))
        await settings.write({ kind: "home" }, id as SettingId, [], value);
      expect(
        Object.keys(chosen).map((id) => {
          const { value, from } = settings.taken(SHELF, id as SettingId)!;
          return [id, value, from];
        }),
      ).toEqual(
        Object.entries(chosen).map(([id, value]) => [
          id,
          value,
          { kind: "chosen", at: HOME },
        ]),
      );
    });
  });

  describe("under a garden that is not heard", () => {
    const BANNED = "models.banned" as SettingId;

    test("only what holds work back of what Home here chose is in force", async () => {
      const settings = await settingsWith({
        above,
        far: new Map([[KITCHEN, null]]),
        satAt: () => false,
        sitsHere: true,
      });
      const ban = { model: "glm-*", on: { kind: "everywhere" } };
      const held = {
        [RULES]: [rule("deny", "rm *"), rule("check", "git *")],
        [DECISIONS]: [decision("refuse", "make jam")],
        [BANNED]: [ban],
      };
      for (const [id, value] of [
        [RULES, [rule("allow", "ls"), ...held[RULES]!]],
        [DECISIONS, [decision("allow", "make tea"), ...held[DECISIONS]!]],
        [BANNED, [ban]],
        [GATE_SAFETY, "yolo"],
        ["listeners", "on"],
        ["safety-rules.policy", "Stocking the shelf is ordinary."],
      ] as const)
        expect(
          (await settings.write({ kind: "home" }, id as SettingId, [], value))
            .kind,
        ).toBe("done");

      for (const [id, value] of Object.entries(held)) {
        const setting = id as SettingId;
        expect(settings.taken(SHELF, setting)).toMatchObject({
          value,
          from: { kind: "chosen", at: HOME },
        });
        expect(settings.items(SHELF, setting).map((one) => one.value)).toEqual(
          value,
        );
        expect(settings.read(SHELF, setting)!.chosen).toEqual(value);
      }
      const switchRead = settings.read(SHELF, SettingId.spelled("listeners"))!;
      expect(switchRead.chosen ?? switchRead.default).toBe("off");
      const unheard = { kind: "unheard", at: KITCHEN } as const;
      expect(
        [GATE_SAFETY, "listeners", "safety-rules.policy"].map((id) => {
          const { value, from } = settings.taken(SHELF, id as SettingId)!;
          return [value, from];
        }),
      ).toEqual([
        ["reviewing", unheard],
        ["on", unheard],
        ["", unheard],
      ]);
    });

    test.each([
      ["refuses", rule("deny", "rm *"), [rule("deny", "rm *")]],
      ["allows", rule("allow", "rm *"), []],
      [
        "is of a tier not known here",
        rule("denyForever", "rm *"),
        [rule("denyForever", "rm *")],
      ],
      [
        "cannot be read",
        { bash: { deny: "rm *" } },
        [{ bash: { deny: "rm *" } }],
      ],
    ] as const)(
      "a rule of Home there that %s is in force unless it clearly allows",
      async (_does, listed, inForce) => {
        const settings = await settingsWith({
          above,
          far: new Map<TendyId, readonly GardenValue[] | null>([
            [KITCHEN, null],
            [HOME, listedAt(HOME, () => listed)],
          ]),
          satAt: () => false,
          sitsHere: true,
        });
        expect(settings.taken(SHELF, RULES)!.value).toEqual([...inForce]);
      },
    );

    test("rules kept at Home here that cannot be read stay in force, so Safety refuses every call", async () => {
      const { settings, writer } = await openedWith({
        above,
        far: new Map([[KITCHEN, null]]),
        satAt: () => false,
        sitsHere: true,
      });
      const torn = { bash: { deny: "rm *", allow: ["ls"] } };
      await writer.commit(() => new Map([[HOME_PART, { [RULES]: torn }]]));
      const { value } = settings.taken(SHELF, RULES)!;
      expect([value, typeof decodeRules(value)]).toEqual([[torn], "string"]);
    });

    test("what the garden here chose itself stands beside it", async () => {
      const settings = await settingsWith({
        above,
        far: new Map([[KITCHEN, null]]),
        satAt: () => false,
        sitsHere: true,
      });
      const [own, deny] = [rule("allow", "ls"), rule("deny", "rm *")];
      await settings.write({ kind: "home" }, RULES, [], [deny]);
      await settings.write({ kind: "garden", garden: SHELF }, RULES, [], [own]);
      expect(settings.items(SHELF, RULES)).toEqual([
        { value: own, from: { kind: "chosen", at: SHELF } },
        { value: deny, from: { kind: "chosen", at: HOME } },
      ]);
    });
  });

  test("each item that Home there lists counts as Home's", async () => {
    const settings = await settingsWith({
      above: [HOME],
      far: new Map([
        [
          HOME,
          listedAt(HOME, () => RULE_THERE).map((one) => ({
            ...one,
            items:
              one.items?.map(({ value }) => ({
                value,
                from: { kind: "chosen", at: SHELF },
              })) ?? null,
          })),
        ],
      ]),
      satAt: () => false,
      sitsHere: false,
    });
    const deny = { kind: "command", tier: "deny", pattern: "*" };
    await settings.write({ kind: "garden", garden: SHELF }, RULES, [], [deny]);
    expect(settings.items(SHELF, RULES)).toEqual([
      { value: deny, from: { kind: "chosen", at: SHELF } },
      { value: RULE_THERE, from: { kind: "chosen", at: HOME } },
    ]);
  });

  test("what holds back of the rules there is each that refuses or asks the reviewer", async () => {
    const settings = await settingsWith({
      above,
      far: new Map([
        [KITCHEN, listedAt(KITCHEN, () => ({ bash: { allow: ["rm *"] } }))],
      ]),
      satAt: () => false,
      sitsHere: true,
    });
    expect(settings.taken(SHELF, RULES)!.value).toEqual([]);
  });
});

test.each(["reviewing", "yolo", null] as const)(
  "upgrading Home’s old choice keeps the machine’s existing choice (%s), or adopts Home’s when none was saved",
  async (existing) => {
    const { settings, writer, reopen } = await openedWith({
      above: [HOME],
      far: new Map(),
      satAt: () => false,
      sitsHere: true,
    });
    const old = existing === "yolo" ? "reviewing" : "yolo";
    if (existing !== null)
      await settings.write({ kind: "machine" }, GATE_SAFETY, [], existing);
    await writer.commit(
      () => new Map([[HOME_PART, { [GATE_SAFETY]: old, listeners: "off" }]]),
    );
    const upgraded = await reopen();
    expect(upgraded.here(GATE_SAFETY)?.chosen).toBe(existing ?? old);
    expect(upgraded.taken(SHELF, GATE_SAFETY)?.value).toBe(existing ?? old);
    expect(writer.doc().part(HOME_PART)).toEqual({ listeners: "off" });
    expect((await reopen()).here(GATE_SAFETY)?.chosen).toBe(existing ?? old);
    await writer.close();
  },
);

describe("the computer the person sits at, with Home on another machine", () => {
  const MACHINE = { kind: "machine" } as const;
  const [ls, rm, git] = [
    rule("allow", "ls"),
    rule("deny", "rm *"),
    rule("check", "git *"),
  ];
  const [tea, jam] = [
    decision("allow", "make tea"),
    decision("refuse", "make jam"),
  ];
  const THEIRS: ReadonlyMap<SettingId, readonly Json[]> = new Map([
    [RULES, [ls, rm, git]],
    [DECISIONS, [tea, jam]],
  ]);
  const homeThere = (sitsHere: boolean, theirs = THEIRS) =>
    settingsWith({
      above: [HOME],
      far: new Map([
        [
          HOME,
          [...theirs].map(([id, items]): GardenValue => ({
            id,
            value: items,
            from: { kind: "chosen", at: HOME },
            items: items.map((value) => ({
              value,
              from: { kind: "chosen", at: HOME },
            })),
          })),
        ],
      ]),
      satAt: () => false,
      sitsHere,
    });
  const own = decision("allow", "make bread");

  test("takes of Home's rules and decisions what refuses or asks the reviewer, and lets through only what is kept on it or in a garden on it", async () => {
    const settings = await homeThere(true);
    const inShelf = rule("allow", "cat *");
    expect((await settings.add(MACHINE, DECISIONS, own)).kind).toBe("done");
    await settings.write(
      { kind: "garden", garden: SHELF },
      RULES,
      [],
      [inShelf],
    );
    const at = { kind: "chosen", at: HOME } as const;
    expect(settings.items(SHELF, RULES)).toEqual([
      { value: inShelf, from: { kind: "chosen", at: SHELF } },
      { value: rm, from: at },
      { value: git, from: at },
    ]);
    for (const garden of [SHELF, YARD, HOME])
      expect(settings.items(garden, DECISIONS)).toEqual([
        { value: jam, from: at },
        { value: own, from: MACHINE },
      ]);
  });

  test("an item added in a garden on it is all that garden keeps, and what Home allows does not count there", async () => {
    const settings = await homeThere(true);
    await settings.add({ kind: "garden", garden: SHELF }, DECISIONS, own);
    expect([
      settings.own(SHELF, DECISIONS),
      settings.items(SHELF, DECISIONS).map((one) => one.value),
    ]).toEqual([[own], [own, jam]]);
  });

  test("a place in the rules Home keeps in an older form is not written in a garden on it", async () => {
    const at = { kind: "chosen", at: HOME } as const;
    const settings = await settingsWith({
      above: [HOME],
      far: new Map([
        [
          HOME,
          [
            {
              id: RULES,
              value: { bash: { allow: ["ls"], deny: ["rm *"] } },
              from: at,
              items: null,
            },
          ],
        ],
      ]),
      satAt: () => false,
      sitsHere: true,
    });
    const written = await settings.write(
      { kind: "garden", garden: SHELF },
      RULES,
      ["bash", "deny"],
      ["shred *"],
    );
    expect([
      written.kind,
      settings.own(SHELF, RULES),
      settings.taken(SHELF, RULES)!.value,
    ]).toEqual(["refused", null, [rm]]);
  });

  test("lists what is kept on it beside what of Home's does not count on it, and what is taken out there counts no more", async () => {
    const settings = await homeThere(true);
    await settings.add(MACHINE, DECISIONS, own);
    const rowOf = (id: SettingId) =>
      settings.listedHere().find((one) => one.setting.id === id);
    const at = { kind: "chosen", at: HOME } as const;
    expect(rowOf(DECISIONS)).toMatchObject({
      setting: { value: [own] },
      chosen: true,
      passes: HOME,
      items: [
        { value: own, from: MACHINE },
        { value: tea, from: at },
      ],
    });
    expect(rowOf(RULES)).toMatchObject({
      setting: { value: [] },
      chosen: false,
      passes: HOME,
      items: [{ value: ls, from: at }],
    });
    const cleared = await settings.writeAll(
      MACHINE,
      [{ id: DECISIONS, value: null, was: [own] }],
      () => "",
    );
    expect([
      cleared.kind,
      settings.items(SHELF, DECISIONS).map((one) => one.value),
    ]).toEqual(["done", [jam]]);
  });

  test.each([
    [
      "in an older form that cannot be read",
      { bash: { deny: "rm *" } },
      [{ bash: { deny: "rm *" } }],
      "refuses every call",
      [],
    ],
    [
      "in an older form that refuses and allows",
      { bash: { deny: ["rm *"], allow: ["ls"] } },
      [rm],
      "reads",
      [ls],
    ],
    [
      "of a tier it does not know",
      rule("denyForever", "rm *"),
      [rule("denyForever", "rm *")],
      "refuses every call",
      [],
    ],
    [
      "that allows calls of a kind it does not know",
      { kind: "spell", tier: "allow", pattern: "ls" },
      [{ kind: "spell", tier: "allow", pattern: "ls" }],
      "refuses every call",
      [],
    ],
  ] as const)(
    "of a rule of Home's %s, leaves out only what clearly allows",
    async (_form, theirs, inForce, safety, uncounted) => {
      const settings = await homeThere(
        true,
        new Map([[RULES, [theirs as Json]]]),
      );
      const value = settings.taken(SHELF, RULES)!.value;
      const row = settings
        .listedHere()
        .find((one) => one.setting.id === RULES)!;
      expect(value).toEqual([...inForce] as Json);
      expect(
        typeof decodeRules(value) === "string" ? "refuses every call" : "reads",
      ).toBe(safety);
      expect(row.items!.map((one) => one.value)).toEqual([...uncounted]);
    },
  );

  test("of a decision of Home's that cannot be read, takes it as it is, and Safety names it as one it skips", async () => {
    const torn = { says: "Bread", grants: { kind: "forbid" } };
    const settings = await homeThere(true, new Map([[DECISIONS, [torn, tea]]]));
    expect(settings.taken(SHELF, DECISIONS)!.value).toEqual([torn]);
  });

  test("tells other machines Home's rules as Home has them, and nothing of what is kept on it", async () => {
    const settings = await homeThere(true);
    await settings.add(MACHINE, DECISIONS, own);
    const told = settings.listing([SHELF])[0]!.values;
    expect(
      [RULES, DECISIONS].map((id) => told.find((one) => one.id === id)!.value),
    ).toEqual([
      [ls, rm, git],
      [tea, jam],
    ]);
  });

  test("a garden and its inherited choice follow both changes of the machine default while Home stays here", async () => {
    const settings = await settingsWith({
      above: [HOME],
      far: new Map(),
      satAt: () => false,
      sitsHere: true,
    });
    const read = () => {
      const row = settings.one(SHELF, GATE_SAFETY);
      return [
        settings.taken(SHELF, GATE_SAFETY)?.value,
        row?.setting.value,
        row?.aboveValue,
      ];
    };
    const before = read();
    expect(
      await settings.write({ kind: "machine" }, GATE_SAFETY, [], "yolo"),
    ).toMatchObject({ kind: "done" });
    const opened = read();
    await settings.write(MACHINE, GATE_SAFETY, [], "reviewing");
    expect([before, opened, read()]).toEqual([
      ["reviewing", "reviewing", "reviewing"],
      ["yolo", "yolo", "yolo"],
      ["reviewing", "reviewing", "reviewing"],
    ]);
  });

  test("the local gate stays on this computer and applies to Home when it comes back", async () => {
    const far = new Map([[HOME, listedAt(HOME, () => "reviewing")]]);
    const settings = await settingsWith({
      above: [HOME],
      far,
      satAt: () => false,
      sitsHere: true,
    });
    expect(
      await settings.write({ kind: "machine" }, GATE_SAFETY, [], "yolo"),
    ).toMatchObject({ kind: "done" });
    const gate = () => settings.one(SHELF, GATE_SAFETY);
    expect(gate()).toMatchObject({
      setting: { value: "yolo" },
      from: MACHINE,
      aboveValue: "yolo",
      chosen: false,
    });
    const elsewhere = settings
      .listing([SHELF])[0]!
      .values.find((one) => one.id === GATE_SAFETY);
    expect(elsewhere?.value).toBe("reviewing");
    far.delete(HOME);
    expect(
      settings.listedHere().some((one) => one.setting.id === GATE_SAFETY),
    ).toBe(true);
    expect(gate()?.setting.value).toBe("yolo");
    expect(settings.one(HOME, GATE_SAFETY)?.setting.value).toBe("yolo");
  });

  test("what was kept on it counts on and can be taken out once Home runs on it", async () => {
    const far = new Map([[HOME, listedAt(HOME, () => THERE)]]);
    const settings = await settingsWith({
      above: [HOME],
      far,
      satAt: () => false,
      sitsHere: true,
    });
    await settings.add(MACHINE, DECISIONS, own);
    const away = settings.alwaysAllowKeptOn();
    far.delete(HOME);
    expect([away, settings.alwaysAllowKeptOn()]).toEqual([
      "thisComputer",
      "home",
    ]);
    const listed = () => settings.listedHere().map((one) => one.setting.id);
    const before = [settings.items(SHELF, DECISIONS), listed()];
    await settings.write(MACHINE, DECISIONS, [], null);
    expect([before, [settings.items(SHELF, DECISIONS), listed()]]).toEqual([
      [[{ value: own, from: MACHINE }], [GATE_SAFETY, DECISIONS]],
      [[], [GATE_SAFETY]],
    ]);
  });

  test("with Home on it, keeps them in Home's settings alone", async () => {
    const settings = await settingsWith({
      above: [HOME],
      far: new Map(),
      satAt: () => false,
      sitsHere: true,
    });
    await settings.add({ kind: "home" }, DECISIONS, own);
    const written = await settings.add(MACHINE, DECISIONS, own);
    expect([
      written.kind,
      settings.listedHere().map((one) => one.setting.id),
      settings.items(SHELF, DECISIONS),
    ]).toEqual([
      "refused",
      [GATE_SAFETY],
      [{ value: own, from: { kind: "chosen", at: HOME } }],
    ]);
  });

  test("keeps its own folders Tend deletes, and none of Home's count there, while a linked machine takes Home's", async () => {
    const homes = [{ folder: "src" }];
    const theirs = new Map([[REBUILDABLE_FOLDERS, homes]]);
    const [here, linked] = await Promise.all([
      homeThere(true, theirs),
      homeThere(false, theirs),
    ]);
    const next = { folder: ".next" };
    expect((await here.add(MACHINE, REBUILDABLE_FOLDERS, next)).kind).toBe(
      "done",
    );
    expect([
      here.items(SHELF, REBUILDABLE_FOLDERS),
      linked.items(SHELF, REBUILDABLE_FOLDERS).map((one) => one.value),
    ]).toEqual([[{ value: next, from: MACHINE }], homes]);
  });

  test("a linked machine keeps none of its own, and takes each of Home's", async () => {
    const settings = await homeThere(false);
    const written = await settings.add(MACHINE, DECISIONS, own);
    expect([
      settings.alwaysAllowKeptOn(),
      written.kind,
      settings.listedHere().map((one) => one.setting.id),
      settings.items(SHELF, DECISIONS).map((one) => one.value),
    ]).toEqual(["home", "refused", [GATE_SAFETY], [tea, jam]]);
  });
});

test("shownAt and one report the linked machine's actual Safety for a garden hosted there, while taken ignores it for gardens here", async () => {
  const settings = await settingsWith({
    above: [KITCHEN, HOME],
    far: new Map([[KITCHEN, listedAt(KITCHEN, () => "yolo")]]),
    farSafety: (garden) =>
      garden === KITCHEN
        ? { value: "reviewing", from: { kind: "machine" } }
        : null,
    satAt: () => true,
    sitsHere: true,
  });
  expect(
    await settings.write({ kind: "machine" }, GATE_SAFETY, [], "yolo"),
  ).toMatchObject({ kind: "done" });
  const farShown = settings.shownAt(KITCHEN, GATE_SAFETY);
  const farOne = settings.one(KITCHEN, GATE_SAFETY);
  const localTaken = settings.taken(SHELF, GATE_SAFETY);
  expect([farShown, farOne?.setting.value, farOne?.from, localTaken]).toEqual([
    { value: "reviewing", from: { kind: "machine" }, items: null },
    "reviewing",
    { kind: "machine" },
    { value: "yolo", from: { kind: "chosen", at: KITCHEN }, items: null },
  ]);
});
