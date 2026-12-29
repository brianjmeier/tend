import { expect, test } from "bun:test";
import {
  decodeWith,
  modelDefault,
  providerChoice,
  list,
  type Json,
} from "../../../../packages/protocol/src/index";
import { partKey } from "../runtime/stores";
import type { Doc, PartKey } from "../state/index";
import { retireOrders } from "./retire";
import { resolveProviders } from "./providers";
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
  const lock = defaults.value[0]!.lock!;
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
