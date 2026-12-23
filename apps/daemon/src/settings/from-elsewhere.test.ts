import { describe, expect, test } from "bun:test";
import { readdir } from "node:fs/promises";
import { resolve } from "node:path";

import {
  GATE_SAFETY,
  TendyId,
  type Json,
  type SettingId,
} from "../../../../packages/protocol/src/index";
import type { SettingDecl } from "../../../../packages/tend/src/declare";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { TEND_SETTINGS } from "../compose";
import type { Registry } from "../registry/index";
import { openWriter } from "../state/index";
import { fakeSecretStore } from "./fake";
import {
  declarationsOf,
  settingsOn,
  type GardenValue,
  type Settings,
} from "./index";

const HOME = TendyId.spelled("t-home");
const KITCHEN = TendyId.spelled("t-kitchen");
const SHELF = TendyId.spelled("t-shelf");
const YARD = TendyId.spelled("t-yard");

const THERE = "chosen there";
const RULES = "safety-rules.rules" as SettingId;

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

/** What a garden on another machine is listed to hold: for each setting the value given, chosen there. */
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

const RULE_THERE = { kind: "command", tier: "allow", pattern: "rm *" };

/** The same settings, none of them heard there. */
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

const settingsWith = async (made: {
  readonly above: readonly TendyId[];
  readonly far: ReadonlyMap<TendyId, readonly GardenValue[] | null>;
  readonly satAt: (garden: TendyId) => boolean;
}): Promise<Settings> => {
  const { world } = fakeWorld(FAKE_START);
  const writing = await openWriter(world, "/bench/state", "a garden elsewhere");
  if (writing.kind !== "opened") throw new Error(JSON.stringify(writing));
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
    inUse: () => new Set(),
    hosts: (at) => !made.far.has(at),
    satAt: made.satAt,
    far: (at) => made.far.get(at) ?? null,
    touched: () => {},
    report: () => {},
    chosenElsewhere: new Map(),
  });
  if (opening.kind !== "opened") throw new Error(opening.why);
  return opening.settings;
};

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
      const settings = await settingsWith({ above, far, satAt: () => false });
      expect(idsTaken(settings, garden, KITCHEN)).toEqual(
        ids(
          ({ critical }) =>
            critical === null || critical.tightens?.(THERE) === true,
        ),
      );
    },
  );

  test("takes from a garden here that the linked machine says is above it only what holds work back", async () => {
    const settings = await settingsWith({
      above: [KITCHEN, YARD, HOME],
      far: new Map([[KITCHEN, []]]),
      satAt: () => false,
    });
    const chooses = (id: string, value: Json) =>
      settings.write(
        { kind: "garden", garden: YARD },
        id as SettingId,
        [],
        value,
      );
    await chooses("gate.safety", "yolo");
    await chooses("automations", "off");
    await chooses("safety-rules.rules", [
      { kind: "command", tier: "allow", pattern: "ls" },
      { kind: "command", tier: "deny", pattern: "rm *" },
    ]);
    expect(
      ["gate.safety", "automations", "safety-rules.rules"].map(
        (id) => settings.taken(SHELF, id as SettingId)!.value,
      ),
    ).toEqual([
      "reviewing",
      "off",
      [{ kind: "command", tier: "deny", pattern: "rm *" }],
    ]);
    expect(settings.taken(YARD, GATE_SAFETY)!.value).toBe("yolo");
  });

  test("takes each setting from the machine the person sits at", async () => {
    const settings = await settingsWith({
      above,
      far,
      satAt: (at) => at === KITCHEN,
    });
    expect(idsTaken(settings, SHELF, KITCHEN)).toEqual(ids(() => true));
  });

  test("takes each setting from Home wherever it runs, and from here whether calls are reviewed", async () => {
    const settings = await settingsWith({
      above: [HOME],
      far: new Map([[HOME, listedAt(HOME, () => THERE)]]),
      satAt: () => false,
    });
    expect(idsTaken(settings, SHELF, HOME)).toEqual(
      ids(({ id }) => id !== GATE_SAFETY),
    );
  });

  test("keeps what is stricter there beside what is chosen here, and Settings names the garden that does not decide", async () => {
    const strict: Readonly<Record<string, Json>> = {
      "gate.safety": "reviewing",
      automations: "off",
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
    });
    const here = { kind: "command", tier: "allow", pattern: "ls" };
    for (const [id, value] of [
      ["gate.safety", "yolo"],
      ["automations", "on"],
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
        .filter((one) => one.critical !== null)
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
      ["a garden there", KITCHEN, () => false],
      ["Home there", HOME, () => false],
      ["Home on the machine the person sits at", HOME, () => true],
    ])("of %s, is the declared default here", async (_where, at, satAt) => {
      const settings = await settingsWith({
        above: at === HOME ? [HOME] : above,
        far: new Map([[at, unheardAt(at)]]),
        satAt,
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
      });
      const chosen: Readonly<Record<string, Json>> = {
        [RULES]: [{ kind: "command", tier: "deny", pattern: "rm *" }],
        automations: "off",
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
    const DECISIONS = "safety-rules.decisions" as SettingId;
    const BANNED = "models.banned" as SettingId;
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

    test("only what holds work back of what Home here chose is in force", async () => {
      const settings = await settingsWith({
        above,
        far: new Map([[KITCHEN, null]]),
        satAt: () => false,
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
        ["automations", "on"],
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
      const unheard = { kind: "unheard", at: KITCHEN } as const;
      expect(
        [GATE_SAFETY, "automations", "safety-rules.policy"].map((id) => {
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
    ] as const)(
      "a rule of Home there that %s is in force only where it holds work back",
      async (_does, listed, inForce) => {
        const settings = await settingsWith({
          above,
          far: new Map<TendyId, readonly GardenValue[] | null>([
            [KITCHEN, null],
            [HOME, listedAt(HOME, () => listed)],
          ]),
          satAt: () => false,
        });
        expect(settings.taken(SHELF, RULES)!.value).toEqual([...inForce]);
      },
    );

    test("what the garden here chose itself stands beside it", async () => {
      const settings = await settingsWith({
        above,
        far: new Map([[KITCHEN, null]]),
        satAt: () => false,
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
    });
    expect(settings.taken(SHELF, RULES)!.value).toEqual([]);
  });
});
