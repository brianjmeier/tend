import { markOf } from "./marked";
import type { PickedCredential } from "./picks";
import { describe, expect, test } from "bun:test";
import {
  canonicalModel,
  decodeWith,
  Effort,
  EVERYWHERE_BAN,
  isGloballyBanned,
  isModelBanned,
  matchModelOffer,
  ModelId,
  modelPatternMatches,
  pickedModelBan,
  ProgramName,
  resolveEffort,
  type ModelBan,
  type ModelOffer,
} from "./index";

const offer = (
  id: string,
  name: string,
  efforts: readonly string[] = [],
  preferred = false,
): ModelOffer => ({
  id: ModelId.spelled(id),
  name,
  efforts: efforts.map((one) => Effort.spelled(one)),
  defaultEffort: efforts[0] ? Effort.spelled(efforts[0]) : null,
  preferred,
  route: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null,
  price: null,
  context: null,
  output: null,
  reasoning: efforts.length > 0 ? true : null,
  images: null,
});

const CLAUDE_CODE_OFFERS: readonly ModelOffer[] = [
  offer("opus", "Claude Opus 4.6", ["low", "medium", "high", "max"], true),
  offer("sonnet", "Claude Sonnet 4.6", ["low", "medium", "high"]),
  offer("haiku", "Claude Haiku 4.5", []),
];

const PI_OFFERS: readonly ModelOffer[] = [
  offer("anthropic/claude-opus-4-6", "Claude Opus 4.6", [
    "off",
    "low",
    "medium",
    "high",
    "max",
  ]),
  offer("anthropic/claude-sonnet-4-6", "Claude Sonnet 4.6", [
    "off",
    "low",
    "medium",
    "high",
  ]),
  offer("litellm/openai/gpt-5.4", "GPT-5.4", [
    "low",
    "medium",
    "high",
    "xhigh",
  ]),
  offer("openrouter/zhipu/glm-3.5.3", "GLM 3.5.3", []),
];

describe("canonicalModel", () => {
  test("normalizes provider prefixes, date stamps, context brackets, and version dots", () => {
    expect(canonicalModel("anthropic/claude-sonnet-4-6")).toBe(
      "claude-sonnet-4-6",
    );
    expect(canonicalModel("litellm/anthropic/claude-sonnet-4.6-20260219")).toBe(
      "claude-sonnet-4-6",
    );
    expect(canonicalModel("opus[1m]")).toBe("opus");
    expect(canonicalModel("openrouter/zhipu/glm-3.5.3")).toBe("glm-3-5-3");
  });
});

describe("matchModelOffer", () => {
  test("matches exact IDs first and preserves effort", () => {
    const matched = matchModelOffer(
      { kind: "model", model: ModelId.spelled("sonnet") },
      Effort.spelled("high"),
      CLAUDE_CODE_OFFERS,
    );
    expect(matched?.model).toBe(ModelId.spelled("sonnet"));
    expect(matched?.effort).toBe(Effort.spelled("high"));
  });

  test("matches Claude Code aliases across to Pi provider/model IDs", () => {
    const matched = matchModelOffer(
      { kind: "model", model: ModelId.spelled("sonnet") },
      Effort.spelled("high"),
      PI_OFFERS,
    );
    expect(matched?.model).toBe(ModelId.spelled("anthropic/claude-sonnet-4-6"));
    expect(matched?.effort).toBe(Effort.spelled("high"));
  });

  test("matches Pi provider/model IDs back to Claude Code aliases", () => {
    const matched = matchModelOffer(
      { kind: "model", model: ModelId.spelled("anthropic/claude-opus-4-6") },
      Effort.spelled("max"),
      CLAUDE_CODE_OFFERS,
    );
    expect(matched?.model).toBe(ModelId.spelled("opus"));
    expect(matched?.effort).toBe(Effort.spelled("max"));
  });

  test("matches models across different provider prefixes canonically", () => {
    const matched = matchModelOffer(
      { kind: "model", model: ModelId.spelled("openai/gpt-5.4") },
      Effort.spelled("xhigh"),
      PI_OFFERS,
    );
    expect(matched?.model).toBe(ModelId.spelled("litellm/openai/gpt-5.4"));
    expect(matched?.effort).toBe(Effort.spelled("xhigh"));
  });

  test("returns null when a program does not serve the model", () => {
    expect(
      matchModelOffer(
        { kind: "model", model: ModelId.spelled("openai/gpt-5.4") },
        null,
        CLAUDE_CODE_OFFERS,
      ),
    ).toBeNull();
  });

  test("clamps unsupported effort levels to the nearest supported level", () => {
    expect(resolveEffort(Effort.spelled("xhigh"), CLAUDE_CODE_OFFERS[0]!)).toBe(
      Effort.spelled("high"),
    );
    expect(
      resolveEffort(Effort.spelled("high"), CLAUDE_CODE_OFFERS[2]!),
    ).toBeNull();
  });
});

describe("model bans", () => {
  const PI = ProgramName.spelled("pi");
  const CLAUDE = ProgramName.spelled("claude-code");

  test("decodes legacy { model } entries as everywhere bans", () => {
    const decoded = decodeWith(pickedModelBan, { model: "glm-3.5.3" });
    expect(decoded).toEqual({
      kind: "decoded",
      value: { model: "glm-3.5.3", on: EVERYWHERE_BAN },
    });
  });

  test("rejects retired pool scopes and accepts programs and accounts", () => {
    const poolBan = decodeWith(pickedModelBan, {
      model: "opus",
      on: { kind: "pool", pool: "API" },
    });
    expect(poolBan.kind).toBe("refused");
    const accountBan = decodeWith(pickedModelBan, {
      model: "opus",
      on: {
        kind: "account",
        program: "pi",
        credential: { kind: "tag", name: "work" },
      },
    });
    expect(accountBan.kind).toBe("decoded");
  });

  test("matches patterns canonically and with wildcards", () => {
    expect(
      modelPatternMatches(
        "glm-3.5.3",
        "openrouter/zhipu/glm-3.5.3",
        "GLM 3.5.3",
      ),
    ).toBe(true);
    expect(
      modelPatternMatches("glm-*", "openrouter/zhipu/glm-3.5.3", null),
    ).toBe(true);
    expect(modelPatternMatches("opus", "anthropic/claude-opus-4-6", null)).toBe(
      true,
    );
    expect(
      modelPatternMatches("openrouter/*", "openrouter/zhipu/glm-3.5.3", null),
    ).toBe(true);
    expect(
      modelPatternMatches("openrouter/*", "anthropic/claude-opus-4-6", null),
    ).toBe(false);
  });

  test("a provider ban follows only the chosen provider, while a saved sign-in ban keeps its old scope", () => {
    const original = {
      program: PI,
      credential: { kind: "tag" as const, name: "api.base" },
      provider: "original",
    };
    const replacement = { ...original, provider: "replacement" };
    const specific = {
      model: "opus",
      on: { kind: "provider" as const, provider: original.provider },
    };
    const saved = {
      model: "opus",
      on: {
        kind: "account" as const,
        program: PI,
        credential: original.credential,
      },
    };
    const model = ModelId.spelled("anthropic/claude-opus-4-6");
    expect(isModelBanned([specific], model, PI_OFFERS, original)).toEqual(
      specific,
    );
    expect(isModelBanned([specific], model, PI_OFFERS, replacement)).toBeNull();
    expect(isModelBanned([saved], model, PI_OFFERS, replacement)).toEqual(
      saved,
    );
  });
  test("enforces global bans everywhere and scoped bans only in scope", () => {
    const bans: readonly ModelBan[] = [
      { model: "glm-3.5.3", on: { kind: "everywhere" } },
      {
        model: "opus",
        on: {
          kind: "account",
          program: PI,
          credential: { kind: "tag", name: "api-key" },
        },
      },
    ];
    expect(isGloballyBanned(bans, "openrouter/zhipu/glm-3.5.3", null)).toBe(
      true,
    );
    expect(isGloballyBanned(bans, "anthropic/claude-opus-4-6", null)).toBe(
      false,
    );

    expect(
      isModelBanned(bans, ModelId.spelled("opus"), CLAUDE_CODE_OFFERS, {
        provider: "claude",
        program: CLAUDE,
        credential: { kind: "own" },
      }),
    ).toBeNull();
    expect(
      isModelBanned(
        bans,
        ModelId.spelled("anthropic/claude-opus-4-6"),
        PI_OFFERS,
        {
          provider: "pi",
          program: PI,
          credential: { kind: "tag", name: "api-key" },
        },
      ),
    ).not.toBeNull();
    expect(
      isModelBanned(
        bans,
        ModelId.spelled("anthropic/claude-sonnet-4-6"),
        PI_OFFERS,
        {
          provider: "pi",
          program: PI,
          credential: { kind: "tag", name: "api-key" },
        },
      ),
    ).toBeNull();
  });
});

describe("a bare family name", () => {
  const FAMILY_OFFERS: readonly ModelOffer[] = [
    offer("anthropic/claude-novella-5", "Claude Novella 5"),
    offer("openai/gpt-5.4", "GPT-5.4"),
    offer("zhipu/glm-5", "GLM 5"),
  ];
  const routed = (model: string, offers: readonly ModelOffer[]) =>
    matchModelOffer(
      { kind: "model", model: ModelId.spelled(model) },
      null,
      offers,
    )?.model ?? null;

  test.each([
    "anthropic/claude-novella-5",
    "claude-novella-5[1m]",
    "claude-novella-5-1-20270105",
    "claude-novella",
    "novella",
  ])("bans %s, of a Claude family no list names", (id) => {
    expect(modelPatternMatches("novella", id, null)).toBe(true);
  });

  test.each([
    ["opus", "claude-3-opus-20240229"],
    ["opus", "us.anthropic.claude-opus-4-6-v1:0"],
    ["opus", "bedrock/eu.anthropic.claude-3-opus-20240229-v1:0"],
    ["sonnet", "claude-3-5-sonnet-20241022"],
    ["sonnet", "openrouter/anthropic/claude-3.5-sonnet:beta"],
    ["sonnet", "claude-sonnet-4@20250514"],
    ["haiku", "claude-3-haiku"],
  ])("%s bans %s, an older or a cloud's way to name one", (family, id) => {
    expect(modelPatternMatches(family, id, null)).toBe(true);
    expect(modelPatternMatches("novella", id, null)).toBe(false);
  });

  test("starts the present model of the family and never an older one listed before it, and an older one asked for by name is not taken for the present", () => {
    const old = offer("anthropic/claude-3-opus", "Claude 3 Opus");
    expect([
      routed("opus", [old, offer("anthropic/claude-opus-5", "Claude Opus 5")]),
      routed("opus", [old]),
      routed("claude-3-opus-20240229", [offer("opus", "Claude Opus 5")]),
    ]).toEqual([ModelId.spelled("anthropic/claude-opus-5"), null, null]);
  });

  test("finds the account that offers a model of that family, and a full name the account that offers the family", () => {
    expect([
      routed("novella", FAMILY_OFFERS),
      routed("claude-novella-5", [offer("novella", "Claude Novella 5")]),
    ]).toEqual([
      ModelId.spelled("anthropic/claude-novella-5"),
      ModelId.spelled("novella"),
    ]);
  });

  test("of another maker matches only a model of exactly that name", () => {
    expect([
      modelPatternMatches("glm", "zhipu/glm-5", null),
      modelPatternMatches("gpt", "openai/gpt-5.4", null),
      modelPatternMatches("claude", "claude-novella-5", null),
      modelPatternMatches("nov", "claude-novella-5", null),
      modelPatternMatches("v", "claude-v2:1", null),
      modelPatternMatches("glm-*", "zhipu/glm-5", null),
      routed("glm", FAMILY_OFFERS),
      routed("gpt", FAMILY_OFFERS),
    ]).toEqual([false, false, false, false, false, true, null, null]);
  });
});

import {
  groupModels,
  providerId,
  exactOffer,
  modelIdentity,
  matchEvidence,
} from "./provider-models";

describe("one model across providers", () => {
  const claude = ProgramName.spelled("claude-code");
  const pi = ProgramName.spelled("pi");
  const source = (program: ProgramName, models: readonly ModelOffer[]) => ({
    program,
    models,
  });
  test("verified releases share a row and retain exact provider ids and effort levels", () => {
    const rows = groupModels([
      source(claude, CLAUDE_CODE_OFFERS),
      source(pi, PI_OFFERS),
    ]);
    const opus = rows.find((row) => row.id === "claude-opus-4-6")!;
    expect(
      rows.filter((row) => row.name.startsWith("Claude Opus")),
    ).toHaveLength(1);
    expect(opus.efforts).toContain(Effort.spelled("off"));
    expect(
      exactOffer(claude, CLAUDE_CODE_OFFERS, opus.id, Effort.spelled("high"))
        ?.id,
    ).toBe(ModelId.spelled("opus"));
    expect(
      exactOffer(claude, CLAUDE_CODE_OFFERS, opus.id, Effort.spelled("off")),
    ).toBeNull();
    expect(exactOffer(pi, PI_OFFERS, opus.id, Effort.spelled("off"))?.id).toBe(
      ModelId.spelled("anthropic/claude-opus-4-6"),
    );
  });
  test("different revisions, moving names, context variants and makers never collapse by spelling", () => {
    const ids = [
      "claude-opus-4-6",
      "claude-opus-4-6-20260311",
      "claude-opus-4-6[1m]",
      "other/claude-opus-4-6",
      "claude-opus-4-6:latest",
      "opus",
    ];
    const entries = ids.map((id) => offer(id, id));
    expect(new Set(entries.map((m) => modelIdentity(pi, m))).size).toBe(
      ids.length,
    );
    expect(exactOffer(pi, entries.slice(1), entries[0]!.id, null)).toBeNull();
  });
  test("a reviewed alias belongs to one program and one revision, and can be kept separate", () => {
    const alias = offer("eu/sonnet-prod", "Sonnet deployment", ["high"]);
    const id = ModelId.spelled("claude-sonnet-4-6");
    const match = {
      program: pi,
      provider: pi,
      id: alias.id,
      evidence: matchEvidence(alias),
      model: id,
    };
    expect(modelIdentity(pi, alias, [match])).toBe(id);
    expect(modelIdentity(claude, alias, [match])).toStartWith("review.");
    expect(
      modelIdentity(pi, { ...alias, context: 12345 }, [match]),
    ).toStartWith("review.");
    expect(modelIdentity(pi, alias, [{ ...match, model: null }])).not.toBe(
      alias.id,
    );
  });
});

test("review decisions cannot merge incompatible releases or affect another credential", () => {
  const program = ProgramName.spelled("claude-code");
  const known = CLAUDE_CODE_OFFERS[0]!;
  const id = ModelId.spelled("claude-opus-4-6");
  const rule = {
    program,
    provider: "a",
    id: known.id,
    evidence: matchEvidence(known),
    model: ModelId.spelled("gpt-5.4"),
  };
  expect(modelIdentity(program, known, [rule], "a")).toBe(id);
  const single = { ...rule, model: null };
  expect(modelIdentity(program, known, [single], "a")).not.toBe(id);
  expect(modelIdentity(program, known, [single], "b")).toBe(id);
});

test("ambiguous model aliases are scoped to the provider while awaiting review", () => {
  const program = ProgramName.spelled("claude-code");
  const unknown = offer("sonnet-prod", "Regional Sonnet");
  const a = modelIdentity(program, unknown, [], "a");
  expect(a).not.toEqual(modelIdentity(program, unknown, [], "b"));
  expect(exactOffer(program, [unknown], a, null, [], "a")).toBeNull();
  const match = {
    program,
    provider: "a",
    id: unknown.id,
    evidence: matchEvidence(unknown),
    model: null,
  };
  const separate = modelIdentity(program, unknown, [match], "a");
  expect(exactOffer(program, [unknown], separate, null, [match], "a")?.id).toBe(
    unknown.id,
  );
});

test("local deployment names cannot stand in for a release on another provider", () => {
  const program = ProgramName.spelled("claude-code");
  for (const id of ["auto", "default", "east/blue", "internal"]) {
    const model = { ...offer(id, "Provider model"), route: null };
    const a = modelIdentity(program, model, [], "a");
    expect(a).not.toBe(modelIdentity(program, model, [], "b"));
    expect(exactOffer(program, [model], a, null, [], "b")).toBeNull();
  }
});

describe("a model Pi reaches through a gateway", () => {
  const program = ProgramName.spelled("pi");
  const listedBy = (credential: PickedCredential): string =>
    providerId("mac", { account: { program, credential }, instance: null });
  const own = listedBy({ kind: "own" });
  const signedIn = listedBy({ kind: "tag", name: "signin.litellm" });
  const base = listedBy({ kind: "tag", name: "base" });
  const backup = listedBy({ kind: "tag", name: "backup" });
  const elsewhere = providerId("devbox", {
    account: { program, credential: { kind: "own" } },
    instance: null,
  });
  const routed = (id: string, name = "Kimi K3") => ({
    ...offer(id, name),
    route: id.slice(0, id.lastIndexOf("/")),
  });
  const global = routed("litellm/fireworks/global/kimi-k3");
  const us = routed("litellm/fireworks/us/kimi-k3");
  const savedFrom = (listing: string) =>
    ModelId.spelled(
      "separate." + markOf([listing, global.id, matchEvidence(global)]),
    );

  test("is one model on every key and every machine, and regions stay apart", () => {
    const rows = groupModels(
      [signedIn, base, backup, elsewhere].map((provider) => ({
        program,
        provider,
        models: [global, us],
      })),
    );
    expect(rows.map(({ id, offers }) => [String(id), offers.length])).toEqual([
      [global.id, 4],
      [us.id, 4],
    ]);
    expect(
      exactOffer(program, [us, global], global.id, null, [], elsewhere)?.id,
    ).toBe(global.id);
  });

  test("chosen earlier runs on a key added since, and chosen under one key alone runs there", () => {
    const runs = (saved: ModelId, listing: string) =>
      exactOffer(program, [us, global], saved, null, [], listing)?.id ?? null;
    expect(
      [signedIn, base, backup].map((listing) => runs(savedFrom(own), listing)),
    ).toEqual([global.id, global.id, global.id]);
    expect([
      runs(savedFrom(base), base),
      runs(savedFrom(base), backup),
    ]).toEqual([global.id, null]);
  });

  test.each([null, ModelId.spelled("kimi-k3")])(
    "chosen earlier still runs after a match is reviewed as %p",
    (model) => {
      const matches = [
        {
          program,
          provider: own,
          id: global.id,
          evidence: matchEvidence(global),
          model,
        },
      ];
      expect(
        exactOffer(program, [global], savedFrom(own), null, matches, signedIn)
          ?.id,
      ).toBe(global.id);
    },
  );

  test("with a version stays one model per region, and joins its release where no region is named", () => {
    const opus = (path: string) =>
      String(
        modelIdentity(
          program,
          routed(`${path}/claude-opus-5-5`, "Opus"),
          [],
          own,
        ),
      );
    expect([
      opus("litellm/bedrock/eu/anthropic"),
      opus("litellm/vertex_ai/global/anthropic"),
      opus("openrouter/anthropic"),
    ]).toEqual([
      "litellm/bedrock/eu/anthropic/claude-opus-5-5",
      "litellm/vertex_ai/global/anthropic/claude-opus-5-5",
      "claude-opus-5-5",
    ]);
  });
});
