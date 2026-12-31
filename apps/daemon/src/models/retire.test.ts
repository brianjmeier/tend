import { describe, expect, test } from "bun:test";
import {
  AWAITS_A_CHOICE,
  ModelId,
  ProgramName,
  RoleId,
  SAFETY_REVIEWER,
  type ModelDefault,
  type ProviderChoice,
  type ProviderLock,
  legacyLock,
  decodeWith,
  modelDefault,
  providerChoice,
  list,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";
import { retireOrders, settleWaiting } from "./retire";
import { UNSAID } from "../../../../packages/programs/src/models";
import { programConnections, resolveProviders } from "./providers";
import { ANYTHING } from "./routing";

test("opening pre-provider state requires a new choice, never broadens a restriction or silently removes Safety", () => {
  const home = partKey(["settings", "home"]),
    tendy = partKey(["models", "tendies", "ash"]),
    side = partKey(["models", "tendies", "ash", "choices"]);
  const parts = new Map<PartKey, Json>([
    [
      home,
      {
        "models.ladders": [{ name: "EU" }],
        programs: [],
        "models.banned": [{ model: "opus", on: { kind: "pool", pool: "EU" } }],
      },
    ],
    [
      tendy,
      {
        pin: { on: { kind: "ladder", ladder: "EU" } },
        over: null,
        landing: null,
        retry: null,
        wanted: null,
        warnedOff: null,
      },
    ],
    [side, { choices: {} }],
  ]);
  const doc: Doc = {
    revision: 1,
    keys: () => [...parts.keys()],
    part: (key) => parts.get(key) ?? null,
  };
  const when = "2026-12-29T12:00:00.000Z";
  for (const [key, value] of retireOrders(doc, when))
    value === null ? parts.delete(key) : parts.set(key, value);
  const settings = parts.get(home) as Record<string, Json>;
  expect(settings["models.ladders"]).toBeUndefined();
  expect(settings["models.banned"]).toEqual([
    { model: "opus", on: { kind: "everywhere" } },
  ]);
  expect(decodeWith(providerChoice, settings["gate.reviewer"]).kind).toBe(
    "decoded",
  );
  const defaults = decodeWith(list(modelDefault), settings["models.defaults"]);
  if (defaults.kind !== "decoded") throw Error(defaults.why);
  const lock = legacyLock(defaults.value[0]!)!;
  expect(lock).toBeTruthy();
  const plan = resolveProviders({
    machine: lock.machine,
    role: null,
    defaults: defaults.value,
    personal: null,
    matches: [],
    entries: [
      {
        account: { program: lock.account.program, credential: { kind: "own" } },
        billing: "subscription",
        lockable: true,
        serves: () => true,
        instance: null,
        catalog: [],
      },
    ],
    restriction: () => null,
    fence: ANYTHING,
    ban: () => null,
  });
  expect(plan.routes).toEqual([]);
  expect(parts.get(tendy)).toMatchObject({
    pin: { on: { kind: "choice", lock }, by: { kind: "person" } },
    turn: null,
    over: null,
  });
  expect(parts.has(side)).toBe(false);
  expect(retireOrders(doc, when).size).toBe(0);
});

const applyRetire = (entries: readonly (readonly [PartKey, Json])[]) => {
  const parts = new Map<PartKey, Json>(entries);
  const doc: Doc = {
    revision: 1,
    keys: () => [...parts.keys()],
    part: (key) => parts.get(key) ?? null,
  };
  const when = "2026-12-29T12:00:00.000Z";
  for (const [key, value] of retireOrders(doc, when))
    value === null ? parts.delete(key) : parts.set(key, value);
  return { parts, again: retireOrders(doc, when) };
};

test("an unrestricted 0.0.25 ladder covering every enabled program upgrades without locking Tendies", () => {
  const home = partKey(["settings", "home"]);
  const { parts, again } = applyRetire([
    [
      home,
      {
        programs: [
          {
            name: "claude-code",
            kind: "claude-code",
            machine: "local",
            on: true,
          },
          {
            name: "claude-code-devbox",
            kind: "claude-code",
            machine: "devbox",
            on: true,
          },
        ],
        "models.ladders": [
          {
            kind: "accounts",
            name: "tracer",
            applies: { kind: "everything" },
            start: "a1",
            cards: [
              {
                id: "a1",
                program: "claude-code",
                credential: { kind: "own" },
                serves: [{ kind: "default" }],
              },
              {
                id: "a2",
                program: "claude-code-devbox",
                credential: { kind: "own" },
                serves: [{ kind: "default" }],
              },
            ],
            lines: [],
          },
          {
            kind: "models",
            name: "tracer",
            applies: { kind: "everything" },
            start: "m1",
            cards: [{ id: "m1", target: { kind: "default" }, effort: null }],
            lines: [],
          },
        ],
      },
    ],
  ]);
  const settings = parts.get(home) as Record<string, Json>;
  expect(settings["models.ladders"]).toBeUndefined();
  expect(settings["models.defaults"]).toBeUndefined();
  expect(settings["gate.reviewer"]).toEqual({
    model: null,
    effort: null,
    lock: null,
  });
  expect(again.size).toBe(0);
});

test("a 0.0.25 first-home reviewer ladder preserves its reviewer lock without blocking ordinary Tendies", () => {
  const home = partKey(["settings", "home"]);
  const { parts } = applyRetire([
    [
      home,
      {
        programs: [
          {
            name: "claude-code",
            kind: "claude-code",
            machine: "local",
            on: true,
          },
        ],
        "models.ladders": [
          {
            kind: "accounts",
            name: "Safety",
            applies: { kind: "roles", roles: ["safety-reviewer"] },
            start: "a1",
            cards: [
              {
                id: "a1",
                program: "claude-code",
                credential: { kind: "own" },
                serves: [{ kind: "default" }],
              },
            ],
            lines: [],
          },
          {
            kind: "models",
            name: "Safety",
            applies: { kind: "roles", roles: ["safety-reviewer"] },
            start: "m1",
            cards: [{ id: "m1", target: { kind: "default" }, effort: null }],
            lines: [],
          },
        ],
      },
    ],
  ]);
  const settings = parts.get(home) as Record<string, Json>;
  expect(settings["models.ladders"]).toBeUndefined();
  expect(settings["models.defaults"]).toBeUndefined();
  expect(settings["gate.reviewer"]).toEqual({
    model: null,
    effort: null,
    lock: {
      machine: "local",
      account: { program: "claude-code", credential: { kind: "own" } },
      instance: null,
    },
  });
});

test("a ladder that omits an enabled program or added account stays locked until replaced", () => {
  const home = partKey(["settings", "home"]);
  const accounts = partKey(["models", "accounts"]);
  const ladder: Json = [
    {
      kind: "accounts",
      name: "default",
      applies: { kind: "everything" },
      start: "a1",
      cards: [
        {
          id: "a1",
          program: "claude-code",
          credential: { kind: "own" },
          serves: [{ kind: "default" }],
        },
      ],
      lines: [],
    },
    {
      kind: "models",
      name: "default",
      applies: { kind: "everything" },
      start: "m1",
      cards: [{ id: "m1", target: { kind: "default" }, effort: null }],
      lines: [],
    },
  ];
  const withExtraProgram = applyRetire([
    [
      home,
      {
        programs: [
          {
            name: "claude-code",
            kind: "claude-code",
            machine: "local",
            on: true,
          },
          { name: "codex", kind: "codex", machine: "local", on: true },
        ],
        "models.ladders": ladder,
      },
    ],
  ]);
  expect(
    (withExtraProgram.parts.get(home) as Record<string, Json>)[
      "models.defaults"
    ],
  ).toMatchObject([{ role: null, lock: { machine: "unconfigured" } }]);

  const withAddedAccount = applyRetire([
    [
      home,
      {
        programs: [
          {
            name: "claude-code",
            kind: "claude-code",
            machine: "local",
            on: true,
          },
        ],
        "models.ladders": ladder,
      },
    ],
    [
      accounts,
      [
        {
          account: {
            program: "claude-code",
            credential: { kind: "tag", name: "paid" },
          },
        },
      ],
    ],
  ]);
  expect(
    (withAddedAccount.parts.get(home) as Record<string, Json>)[
      "models.defaults"
    ],
  ).toMatchObject([{ role: null, lock: { machine: "unconfigured" } }]);
});

describe("after an update leaves work waiting for a choice", () => {
  const claude = ProgramName.spelled("claude-code");
  const pi = ProgramName.spelled("pi");
  const listed = (id: string) => ({
    ...UNSAID,
    id: ModelId.spelled(id),
    name: id,
    efforts: [],
    defaultEffort: null,
    preferred: true,
  });
  const row = (
    model: string | null,
    lock: ProviderLock | null = null,
    role: RoleId | null = null,
  ): ModelDefault => ({
    role,
    model: model === null ? null : ModelId.spelled(model),
    effort: null,
    lock,
  });
  const waiting: ModelDefault = { ...AWAITS_A_CHOICE, role: null };
  const runs = (
    defaults: readonly ModelDefault[],
    personal: ProviderChoice | null = null,
    role: RoleId | null = null,
  ) =>
    resolveProviders({
      machine: "mac",
      role,
      defaults,
      personal,
      matches: [],
      entries: [
        ...programConnections(
          claude,
          { kind: "one", billing: "subscription" },
          [],
          () => [listed("claude-opus-5-6")],
        ),
        ...programConnections(
          pi,
          { kind: "one", billing: "managed" },
          [],
          () => [listed("openai-codex/gpt-6.1-sol")],
        ),
      ],
      restriction: () => null,
      ban: () => null,
      fence: ANYTHING,
    }).routes.map(({ program, model }) => [program, model]);
  const sol = "openai-codex/gpt-6.1-sol";
  const onPi = [[pi, ModelId.spelled(sol)]] as never;

  test("nothing runs in a garden that waits, nor on a Tendy in it, until the person chooses", () => {
    expect([
      runs([waiting]),
      runs([waiting, waiting]),
      runs([waiting], AWAITS_A_CHOICE),
    ]).toEqual([[], [], []]);
  });

  test("a Tendy follows its garden where only the Tendy was left waiting, as once Home's own was removed", () => {
    const reviewer = { ...waiting, role: SAFETY_REVIEWER };
    expect(runs([], AWAITS_A_CHOICE)).toHaveLength(2);
    expect(runs([reviewer], AWAITS_A_CHOICE)).toHaveLength(2);
  });

  test("a model chosen where work was waiting runs, on any program", () => {
    expect(runs([{ ...waiting, model: ModelId.spelled(sol) }])).toEqual(onPi);
    expect(
      runs([waiting], { ...AWAITS_A_CHOICE, model: ModelId.spelled(sol) }),
    ).toEqual(onPi);
  });

  test("one model chosen at Home runs every garden and Tendy that was waiting", () => {
    expect(runs([waiting, row(sol)])).toEqual(onPi);
    expect(runs([waiting, row(sol)], AWAITS_A_CHOICE)).toEqual(onPi);
    expect(runs([row(sol)], AWAITS_A_CHOICE)).toEqual(onPi);
  });

  test("Subscriptions first chosen at Home lets them all run their programs' defaults", () => {
    expect(runs([waiting, row(null)], AWAITS_A_CHOICE)).toHaveLength(2);
  });

  test("a model chosen for one role leaves the other roles waiting", () => {
    const builder = RoleId.spelled("builder");
    const defaults = [waiting, row(sol, null, builder)];
    expect(runs(defaults, null, builder)).toEqual(onPi);
    expect(runs(defaults, null, RoleId.spelled("reader"))).toEqual([]);
  });

  test("a lock the person set still holds, and waits when its provider is gone", () => {
    const locked = (program: ProgramName) => ({
      machine: "mac",
      instance: null,
      account: { program, credential: { kind: "own" as const } },
    });
    expect(runs([waiting, row(null, locked(claude))])).toEqual([
      [claude, null],
    ] as never);
    expect(runs([row(sol, locked(ProgramName.spelled("gone")))])).toEqual([]);
  });
});

test("once a choice settles it, only what waited is cleared, and only where it is settled", () => {
  const row = { ...AWAITS_A_CHOICE, role: null };
  const kept = { role: "builder", model: "opus", effort: null, lock: null };
  const pinned = (on: Json) => ({
    pin: { on, by: { kind: "person" }, at: "2026-12-29T12:00:00.000Z" },
    over: null,
    turn: null,
    retry: null,
    landing: null,
  });
  const waits = pinned({ kind: "choice", ...AWAITS_A_CHOICE });
  const onStandIn = { ...AWAITS_A_CHOICE, model: "opus" };
  const chosen = pinned({
    kind: "choice",
    model: "opus",
    effort: null,
    lock: null,
  });
  const parts = new Map<PartKey, Json>([
    [partKey(["settings", "home"]), { "gate.reviewer": AWAITS_A_CHOICE }],
    [
      partKey(["settings", "gardens", "t-elm"]),
      { "models.defaults": [row, kept], other: 1 },
    ],
    [partKey(["settings", "gardens", "t-oak"]), { "models.defaults": [row] }],
    [partKey(["models", "tendies", "t-ash"]), waits],
    [partKey(["models", "tendies", "t-ivy"]), waits],
    [partKey(["models", "tendies", "t-fir"]), chosen],
    [
      partKey(["models", "tendies", "t-yew"]),
      pinned({ kind: "choice", ...onStandIn }),
    ],
    [
      partKey(["settings", "gardens", "t-bay"]),
      { "models.defaults": [{ role: null, ...onStandIn }] },
    ],
  ]);
  const doc: Doc = {
    revision: 1,
    keys: () => [...parts.keys()],
    part: (key) => parts.get(key) ?? null,
  };
  expect(
    Object.fromEntries(
      settleWaiting(doc, {
        garden: (garden) => garden === "t-elm",
        tendy: (tendy) => tendy !== "t-ivy",
        isDefault: () => false,
      }),
    ),
  ).toEqual({
    "settings/gardens/t-elm": { "models.defaults": [kept], other: 1 },
    "models/tendies/t-ash": { ...waits, pin: null },
    "models/tendies/t-yew": chosen,
    "settings/gardens/t-bay": {
      "models.defaults": [
        { role: null, model: "opus", effort: null, lock: null },
      ],
    },
  });
});

test("a saved program default is cleared to no model, and a lock beside it stays", () => {
  const code = ModelId.spelled("separate.default");
  const lock = {
    machine: "mac",
    instance: null,
    account: {
      program: ProgramName.spelled("claude-code"),
      credential: { kind: "own" as const },
    },
  };
  const saved = (held: typeof lock | null) => ({
    model: code,
    effort: "high",
    lock: held,
  });
  const pin = (on: Json) => ({
    pin: { on, by: { kind: "person" }, at: "2026-12-29T12:00:00.000Z" },
  });
  const parts = new Map<PartKey, Json>([
    [
      partKey(["settings", "home"]),
      { "models.defaults": [{ role: null, ...saved(null) }] },
    ],
    [
      partKey(["models", "tendies", "t-ash"]),
      pin({ kind: "choice", ...saved(null) }),
    ],
    [
      partKey(["models", "tendies", "t-ivy"]),
      pin({ kind: "choice", ...saved(lock) }),
    ],
  ]);
  const doc: Doc = {
    revision: 1,
    keys: () => [...parts.keys()],
    part: (key) => parts.get(key) ?? null,
  };
  expect(
    Object.fromEntries(
      settleWaiting(doc, {
        garden: () => true,
        tendy: () => true,
        isDefault: (model) => model === code,
      }),
    ),
  ).toEqual({
    "settings/home": {
      "models.defaults": [
        { role: null, model: null, effort: null, lock: null },
      ],
    },
    "models/tendies/t-ash": { pin: null },
    "models/tendies/t-ivy": pin({
      kind: "choice",
      model: null,
      effort: null,
      lock,
    }),
  });
});
