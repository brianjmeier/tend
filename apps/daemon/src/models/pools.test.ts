import { describe, expect, test } from "bun:test";
import {
  Effort,
  LadderName,
  ModelId,
  ProgramName,
  type ModelBan,
  type ModelOffer,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
  type Credential,
  type Route,
} from "../../../../packages/programs/src/index";
import { ANYTHING } from "./routing";
import {
  decideOnPool,
  banIn,
  orderOnPool,
  type PoolAccountLive,
  type PoolWalk,
} from "./pools";
import type { Ledger, Mark } from "./ledger";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const OPUS = ModelId.spelled("opus");
const SONNET = ModelId.spelled("sonnet");
const PI_OPUS = ModelId.spelled("anthropic/claude-opus-4-6");
const PI_SONNET = ModelId.spelled("anthropic/claude-sonnet-4-6");
const PI_GPT = ModelId.spelled("openai/gpt-5.4");
const GLM = ModelId.spelled("openrouter/zhipu/glm-3.5.3");
const HIGH = Effort.spelled("high");
const NOW = "2026-06-01T10:00:00.000Z" as Ledger["at"];
const LATER = "2026-06-01T15:00:00.000Z" as Ledger["at"];

const offer = (
  id: ModelId,
  name: string,
  efforts: readonly string[] = ["low", "medium", "high"],
  preferred = false,
): ModelOffer => ({
  id,
  name,
  efforts: efforts.map((one) => Effort.spelled(one)),
  defaultEffort: efforts[0] ? Effort.spelled(efforts[0]) : null,
  preferred,
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: efforts.length > 0 ? true : null,
  images: null,
});

const CLAUDE_OFFERS = [
  offer(OPUS, "Claude Opus 4.6", ["low", "medium", "high", "max"], true),
  offer(SONNET, "Claude Sonnet 4.6"),
];
const PI_OFFERS = [
  offer(PI_OPUS, "Claude Opus 4.6"),
  offer(PI_SONNET, "Claude Sonnet 4.6"),
  offer(PI_GPT, "GPT-5.4"),
  offer(GLM, "GLM 3.5.3", []),
];

const home = (name: string): Credential => ({
  kind: "home",
  name: CredentialName.spelled(name),
});
const tag = (name: string): Credential => ({
  kind: "tag",
  name: CredentialName.spelled(name),
});

const claudeWork: PoolAccountLive = {
  account: { program: CLAUDE, credential: home("work") },
  usable: true,
  offers: CLAUDE_OFFERS,
};
const claudePersonal: PoolAccountLive = {
  account: { program: CLAUDE, credential: home("personal") },
  usable: true,
  offers: CLAUDE_OFFERS,
};
const piApi: PoolAccountLive = {
  account: { program: PI, credential: tag("api-key") },
  usable: true,
  offers: PI_OFFERS,
};

const spent = (account: PoolAccountLive["account"], until = LATER): Mark => ({
  account,
  window: WindowName.spelled("five_hour"),
  until,
  end: "known",
  reason: null,
});

const ledger = (...marks: Mark[]): Ledger => ({ at: NOW, marks });

const judged = (bans: readonly ModelBan<Credential>[], set: string) =>
  banIn(bans, LadderName.spelled(set), (program) =>
    program === PI ? PI_OFFERS : claudeWork.offers,
  );

const walk = (overrides: Partial<PoolWalk> = {}): PoolWalk => ({
  name: LadderName.spelled("Default"),
  accounts: [claudeWork, claudePersonal, piApi],
  models: [{ target: { kind: "model", model: OPUS }, effort: null }],
  pinnedModel: null,
  ban: () => null,
  fence: ANYTHING,
  ...overrides,
});

describe("decideOnPool (proxy-style fallbacks)", () => {
  test("a Tendy pinned to Sonnet still falls back across Claude Code accounts AND into Pi on Sonnet", () => {
    const sonnetWalk = walk({
      pinnedModel: { target: { kind: "model", model: SONNET }, effort: HIGH },
    });
    const workSonnet: Route = {
      program: CLAUDE,
      credential: home("work"),
      model: SONNET,
      effort: HIGH,
    };
    const personalSonnet: Route = {
      program: CLAUDE,
      credential: home("personal"),
      model: SONNET,
      effort: HIGH,
    };
    const piSonnet: Route = {
      program: PI,
      credential: tag("api-key"),
      model: PI_SONNET,
      effort: HIGH,
    };

    // 1. Work hits 5h limit -> falls back to Personal, still on Sonnet!
    const toPersonal = decideOnPool(
      { route: workSonnet, wanted: null, startedHere: true, warnedOff: null },
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: LATER,
          reason: null,
        },
      },
      sonnetWalk,
      ledger(spent(claudeWork.account)),
    );
    expect(toPersonal).toMatchObject({ kind: "move", to: personalSonnet });

    // 2. Personal ALSO hits 5h limit -> falls back across programs to Pi (anthropic/claude-sonnet-4-6), preserving effort!
    const toPi = decideOnPool(
      {
        route: personalSonnet,
        wanted: null,
        startedHere: false,
        warnedOff: null,
      },
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: LATER,
          reason: null,
        },
      },
      sonnetWalk,
      ledger(spent(claudeWork.account), spent(claudePersonal.account)),
    );
    expect(toPi).toMatchObject({ kind: "move", to: piSonnet });

    // 3. Work resets -> always comes back to Work (highest priority), still on Sonnet!
    const backToWork = decideOnPool(
      { route: piSonnet, wanted: null, startedHere: false, warnedOff: null },
      { kind: "idle" },
      sonnetWalk,
      ledger(spent(claudePersonal.account)),
    );
    expect(backToWork).toMatchObject({
      kind: "move",
      to: workSonnet,
      why: { kind: "freed" },
    });
  });

  test("stays on current account when warned (always stay until actually spent)", () => {
    const workOpus: Route = {
      program: CLAUDE,
      credential: home("work"),
      model: OPUS,
      effort: null,
    };
    const decision = decideOnPool(
      { route: workOpus, wanted: null, startedHere: true, warnedOff: null },
      { kind: "warned" },
      walk(),
      ledger(),
    );
    expect(decision).toEqual({ kind: "stay" });
  });

  test("scoped ban prevents Opus from spilling onto Pi API key, holding until a Claude subscription frees", () => {
    const bans: readonly ModelBan<Credential>[] = [
      {
        model: "opus",
        on: { kind: "account", program: PI, credential: tag("api-key") },
      },
    ];
    const w = walk({ ban: judged(bans, "Default") });
    // Order for Opus includes only the two Claude accounts, NOT Pi API key
    expect(
      orderOnPool(w, null).map(
        (r) =>
          `${r.program}:${r.credential.kind === "own" ? "own" : r.credential.name}:${r.model}`,
      ),
    ).toEqual(["claude-code:work:opus", "claude-code:personal:opus"]);

    // When both Claude accounts are spent, Opus holds instead of spilling onto Pi API key
    const personalOpus: Route = {
      program: CLAUDE,
      credential: home("personal"),
      model: OPUS,
      effort: null,
    };
    const decision = decideOnPool(
      {
        route: personalOpus,
        wanted: null,
        startedHere: false,
        warnedOff: null,
      },
      {
        kind: "refused",
        refusal: {
          kind: "spent",
          window: WindowName.spelled("five_hour"),
          resets: LATER,
          reason: null,
        },
      },
      w,
      ledger(spent(claudeWork.account), spent(claudePersonal.account)),
    );
    expect(decision).toEqual({
      kind: "hold",
      until: { at: LATER, end: "known" },
    });
  });

  test("API pool isolates traffic to API accounts only and respects pool-scoped bans", () => {
    const bans: readonly ModelBan<Credential>[] = [
      { model: "opus", on: { kind: "pool", pool: LadderName.spelled("API") } },
    ];
    const apiWalk = walk({
      name: LadderName.spelled("API"),
      accounts: [piApi],
      pinnedModel: { target: { kind: "model", model: SONNET }, effort: null },
      ban: judged(bans, "API"),
    });
    expect(orderOnPool(apiWalk, null)).toEqual([
      {
        program: PI,
        credential: tag("api-key"),
        model: PI_SONNET,
        effort: null,
      },
    ]);

    const apiOpusWalk: PoolWalk = {
      ...apiWalk,
      pinnedModel: { target: { kind: "model", model: OPUS }, effort: null },
    };
    expect(orderOnPool(apiOpusWalk, null)).toEqual([]);
  });

  test("global ban removes GLM 3.5.3 everywhere", () => {
    const bans: readonly ModelBan<Credential>[] = [
      { model: "glm-3.5.3", on: { kind: "everywhere" } },
    ];
    const glmWalk = walk({
      pinnedModel: { target: { kind: "model", model: GLM }, effort: null },
      ban: judged(bans, "Default"),
    });
    expect(orderOnPool(glmWalk, null)).toEqual([]);
  });

  test("security blocker steps down the model list and locks it for the session", () => {
    const w = walk({
      models: [
        { target: { kind: "model", model: OPUS }, effort: null },
        { target: { kind: "model", model: SONNET }, effort: null },
      ],
    });
    const workOpus: Route = {
      program: CLAUDE,
      credential: home("work"),
      model: OPUS,
      effort: null,
    };
    const blocked = decideOnPool(
      { route: workOpus, wanted: null, startedHere: true, warnedOff: null },
      { kind: "refused", refusal: { kind: "content-refused" } },
      w,
      ledger(),
    );
    expect(blocked).toMatchObject({
      kind: "move",
      to: {
        program: CLAUDE,
        credential: home("work"),
        model: SONNET,
        effort: null,
      },
      wanted: {
        map: LadderName.spelled("Default"),
        target: { kind: "model", model: SONNET },
        locked: true,
      },
    });
  });
});

describe("one account order across the chosen models", () => {
  const onlyGpt = { ...piApi, offers: [PI_OFFERS[2]!] };
  const order = walk({
    accounts: [claudeWork, onlyGpt, claudePersonal],
    models: [OPUS, PI_GPT].map((model) => ({
      target: { kind: "model", model },
      effort: null,
    })),
  });
  const active = {
    route: { ...claudeWork.account, model: OPUS, effort: null },
    wanted: null,
    startedHere: true,
    warnedOff: null,
  };
  test("all accounts that offer the first model precede the first account that offers only the backup", () => {
    expect(orderOnPool(order, null).map(({ model }) => model)).toEqual([
      OPUS,
      OPUS,
      PI_GPT,
    ]);
    expect(
      decideOnPool(
        active,
        { kind: "refused", refusal: { kind: "rate-limited", resets: LATER } },
        order,
        ledger(spent(claudeWork.account)),
      ),
    ).toMatchObject({
      kind: "move",
      to: { ...claudePersonal.account, model: OPUS },
    });
  });
  test("a model change starts at the first eligible account even when the current one could run it", () => {
    const both = walk({
      models: [OPUS, SONNET].map((model) => ({
        target: { kind: "model", model },
        effort: null,
      })),
    });
    expect(
      decideOnPool(
        { ...active, route: { ...active.route, ...claudePersonal.account } },
        { kind: "refused", refusal: { kind: "content-refused" } },
        both,
        ledger(),
      ),
    ).toMatchObject({
      kind: "move",
      to: { ...claudeWork.account, model: SONNET },
    });
  });
  test("a refusal on the last model does not retry it under another account", () => {
    expect(
      decideOnPool(
        active,
        { kind: "refused", refusal: { kind: "content-refused" } },
        { ...order, models: order.models.slice(0, 1) },
        ledger(),
      ),
    ).toMatchObject({ kind: "hold" });
  });
  test("idle returns to a higher priority model even when its account comes later", () => {
    expect(
      decideOnPool(
        {
          ...active,
          startedHere: false,
          route: { ...onlyGpt.account, model: PI_GPT, effort: null },
        },
        { kind: "idle" },
        order,
        ledger(spent(claudeWork.account)),
      ),
    ).toMatchObject({
      kind: "move",
      to: { ...claudePersonal.account, model: OPUS },
    });
  });
});

test("a program default cannot select a provider the role excludes, even when that program also offers allowed models", () => {
  const api = {
    ...piApi,
    offers: PI_OFFERS.map((m) => ({ ...m, preferred: m.id === PI_OPUS })),
  };
  const defaults = walk({
    accounts: [api, claudeWork],
    models: [],
    fence: { ...ANYTHING, denyProviders: ["anthropic"] },
  });
  expect(orderOnPool(defaults, null)).toEqual([
    { ...claudeWork.account, model: null, effort: null },
  ]);
  expect(
    orderOnPool(
      {
        ...defaults,
        models: [{ target: { kind: "model", model: PI_GPT }, effort: null }],
      },
      null,
    ),
  ).toEqual([{ ...piApi.account, model: PI_GPT, effort: null }]);
});

test("a refusal advances from the model the account actually ran when an earlier choice was unavailable and the program resolved an alias", () => {
  const w = walk({
    accounts: [
      { ...piApi, offers: PI_OFFERS.filter((m) => m.id !== PI_SONNET) },
    ],
    models: [SONNET, OPUS, PI_GPT].map((model) => ({
      target: { kind: "model", model },
      effort: null,
    })),
  });
  const route = orderOnPool(w, null)[0]!;
  expect(route.model).toBe(PI_OPUS);
  expect(
    decideOnPool(
      { route, wanted: null, startedHere: true, warnedOff: null },
      { kind: "refused", refusal: { kind: "content-refused" } },
      w,
      ledger(),
    ),
  ).toMatchObject({
    kind: "move",
    to: { ...piApi.account, model: PI_GPT },
    wanted: { target: { kind: "model", model: PI_GPT }, locked: true },
  });
});
