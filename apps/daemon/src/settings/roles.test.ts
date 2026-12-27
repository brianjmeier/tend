import { describe, expect, test } from "bun:test";
import {
  Effort,
  ModelId,
  ProgramName,
  RoleId,
  TendyId,
  type Json,
  type ModelOffer,
  type PickEntry,
} from "../../../../packages/protocol/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import { laddersIn } from "../models/ladders";
import { servingOf, ANYTHING } from "../models/routing";
import { roleRuns } from "./roles";

const GARDEN = TendyId.spelled("shed");

const BUILDER = RoleId.spelled("builder");

const OLDER: Json = {
  name: "main",
  rungs: [
    { program: "lamp", credential: { kind: "own" }, model: null, effort: null },
  ],
  onWarning: "handOff",
  returnOnReset: false,
  onRefusal: {
    program: "lamp",
    credential: null,
    model: null,
    effort: null,
    back: "stay",
  },
  serves: ["rest"],
};

const UNREADABLE: Json = { kind: "models", name: 7, cards: "none" };

const ACCOUNTS: Json = {
  kind: "accounts",
  name: "Lamp",
  applies: { kind: "roles", roles: ["builder"] },
  start: "own",
  cards: [
    {
      id: "own",
      program: "lamp",
      credential: { kind: "own" },
      serves: [
        { kind: "model", model: "lamp-small" },
        { kind: "model", model: "lamp-large" },
      ],
      restore: true,
      at: { x: 0, y: 0 },
    },
  ],
  lines: [],
};

const MODELS: Json = {
  kind: "models",
  name: "Builder",
  applies: { kind: "roles", roles: ["builder"] },
  start: "large",
  cards: [
    {
      id: "large",
      target: { kind: "model", model: "lamp-large" },
      effort: null,
      at: { x: 0, y: 0 },
    },
  ],
  lines: [],
};

const offer = (
  id: string,
  name: string,
  efforts: readonly string[],
): ModelOffer => ({
  id: ModelId.spelled(id),
  name,
  efforts: efforts.map((one) => Effort.spelled(one)),
  defaultEffort: null,
  preferred: false,
  ...UNSAID,
});

const LAMP: PickEntry = {
  name: ProgramName.spelled("lamp"),
  kind: "claude-code",
  shown: "lamp",
  on: true,
  models: {
    listed: {
      models: [
        offer("lamp-small", "Lamp small", ["low", "high"]),
        offer("lamp-large", "Lamp large", ["high"]),
      ],
      at: "2026-01-05T09:00:00.000Z",
    },
    failed: null,
  },
  accounts: [],
};

const runsOver = (stored: readonly Json[]) => {
  const maps = () => laddersIn(stored as Json);
  return roleRuns({
    roles: () => [{ id: "builder", name: "Builder" }],
    served: (_, role, items) => servingOf(items, role, [GARDEN], ANYTHING),
    nextStart: () => ({
      kind: "on",
      order: [
        {
          program: LAMP.name,
          credential: { kind: "own" },
          model: null,
          effort: null,
        },
      ],
    }),
    maps,
    own: () => stored,
    around: () => [GARDEN],
    named: () => "Shed",
    programs: () => [{ name: LAMP.name, machine: "local" }],
    here: "local",
    picks: async () => ({
      kind: "read",
      picks: { entries: [LAMP], ladders: [], maps: [], banned: [] },
    }),
  });
};

const SHARED: Json = {
  kind: "models",
  name: "Shared",
  applies: { kind: "roles", roles: ["builder", "fixer"] },
  start: "large",
  cards: [
    {
      id: "large",
      target: { kind: "model", model: "lamp-large" },
      effort: null,
      at: { x: 0, y: 0 },
    },
  ],
  lines: [],
};

const SMALL_FOR_BUILDER = {
  role: BUILDER,
  decl: {
    part: "models" as const,
    critical: {
      why: "it changes what the role runs on and what it spends",
      runs: "never" as const,
    },
  },
  value: [{ model: "lamp-small", effort: null }],
  was: [{ model: "lamp-large", effort: null }],
};

describe("a role's set rebuilds only that role's own map", () => {
  test("a model set keeps every other stored map exactly as stored, and takes the role out of a shared map by its applies alone", async () => {
    const stored = [ACCOUNTS, SHARED];
    const composed = await runsOver(stored).compose(
      GARDEN,
      [SMALL_FOR_BUILDER],
      (label) => `${label} moved`,
    );
    const own =
      composed.kind === "composed" ? (composed.own as readonly Json[]) : [];
    expect([composed.kind, JSON.stringify(own[0]), own[1]]).toEqual([
      "composed",
      JSON.stringify(ACCOUNTS),
      { ...(SHARED as object), applies: { kind: "roles", roles: ["fixer"] } },
    ]);
    expect(
      laddersIn([own[2] ?? null] as Json).map((one) => [
        one.kind,
        one.cards.map((card) => ("target" in card ? card.target : null)),
      ]),
    ).toEqual([["models", [{ kind: "model", model: "lamp-small" }]]] as never);
  });

  test("in a garden whose Fallbacks hold an older-shaped map or one that does not read, a role set is refused naming the map and that only the person rewrites it on the settings page under Model defaults", async () => {
    const older = await runsOver([OLDER, ACCOUNTS, MODELS]).compose(
      GARDEN,
      [SMALL_FOR_BUILDER],
      (label) => `${label} moved`,
    );
    const unreadable = await runsOver([ACCOUNTS, UNREADABLE, MODELS]).compose(
      GARDEN,
      [SMALL_FOR_BUILDER],
      (label) => `${label} moved`,
    );
    expect(older).toEqual({
      kind: "refused",
      why: "Builder's models cannot be set by a Tendy in Shed: its Fallbacks hold fallback map 1 in an older form, and a set rewrites Fallbacks whole. Only the person can rewrite that map, on the settings page under Model defaults: ask them to, then set it again, so nothing was changed",
    });
    expect(unreadable).toEqual({
      kind: "refused",
      why: "Builder's models cannot be set by a Tendy in Shed: its Fallbacks hold fallback map 2, which does not read, and a set rewrites Fallbacks whole. Only the person can rewrite that map, on the settings page under Model defaults: ask them to, then set it again, so nothing was changed",
    });
  });

  test("in a garden holding fallback pools, a role's model set composes a FallbackPool instead of legacy maps", async () => {
    const pool = {
      kind: "fallbacks",
      name: "Default",
      applies: { kind: "everything" },
      accounts: [{ program: "lamp", credential: { kind: "own" } }],
      models: [
        { target: { kind: "model", model: "lamp-large" }, effort: null },
      ],
    };
    const composed = await runsOver([pool]).compose(
      GARDEN,
      [SMALL_FOR_BUILDER],
      (label) => `${label} moved`,
    );
    expect(composed.kind).toBe("composed");
    if (composed.kind === "composed") {
      expect(composed.own).toEqual([
        pool,
        {
          kind: "fallbacks",
          name: "Builder",
          applies: { kind: "roles", roles: ["builder"] },
          accounts: [],
          models: [
            { target: { kind: "model", model: "lamp-small" }, effort: null },
          ],
        },
      ]);
    }
  });
});
