import { describe, expect, test } from "bun:test";

import {
  Effort,
  familyRows,
  groupModels,
  groupOf,
  matchEvidence,
  ModelId,
  ProgramName,
  providerId,
  separateFrom,
  type ModelOffer,
  type ModelRoute,
  type ProviderLock,
  type ProviderChoice,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
} from "../../../../packages/programs/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import type { CredentialSetup } from "./ledger";
import {
  programConnections,
  providerDecision,
  providerRecovery,
  resolveProviders,
} from "./providers";
import { ANYTHING } from "./routing";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const SUBSCRIPTION = { kind: "one", billing: "subscription" } as const;
const SIGN_INS = { kind: "many", how: () => "unknown" as const } as const;
const HIGH = Effort.spelled("high");
const listed = (
  id: string,
  name: string,
  preferred = false,
  efforts = [HIGH],
): ModelOffer => ({
  ...UNSAID,
  id: ModelId.spelled(id),
  name,
  efforts,
  defaultEffort: null,
  preferred,
  route: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null,
});
const claudeModels = [
  listed("default", "Default (recommended)", true),
  listed("opus", "Opus 5.6"),
  listed("claude-opus-5-5", "Opus 5.5"),
  listed("claude-sonnet-5", "Sonnet 5"),
];
const piModels = [
  listed("gateway/openai/us/gpt-6.1-sol", "GPT-6.1 Sol", true),
  listed("gateway/anthropic/us/claude-opus-5-5", "Claude Opus 5.5"),
  listed("gateway/fireworks/global/claude-opus-5-5", "Not Anthropic's"),
];
const work: CredentialSetup = {
  account: {
    program: CLAUDE,
    credential: { kind: "home", name: CredentialName.spelled("work") },
  },
  resets: [],
};
const entries = [
  ...programConnections(CLAUDE, SUBSCRIPTION, [work], () => claudeModels),
  ...programConnections(PI, SIGN_INS, [], () => piModels),
];
type Inputs = Parameters<typeof resolveProviders>[0];
const source = (entry: (typeof entries)[number]): ProviderLock => ({
  machine: "mac",
  account: entry.account,
  instance: entry.instance,
});
const row = (
  entry: (typeof entries)[number],
  model: ModelId,
  family = false,
): ModelRoute => ({
  provider: providerId("mac", entry),
  model,
  family,
  effort: HIGH,
  nearest: false,
});
const plan = (
  choice: Partial<ProviderChoice>,
  matches: Inputs["matches"] = [],
  given: Partial<Inputs> = {},
) =>
  resolveProviders({
    machine: "mac",
    role: null,
    defaults: [
      "routes" in choice && choice.routes
        ? { role: null, routes: choice.routes }
        : { role: null, model: null, effort: null, lock: null, ...choice },
    ],
    personal: null,
    matches,
    entries,
    restriction: () => null,
    ban: () => null,
    fence: ANYTHING,
    ...given,
  });
const order = (...of: Parameters<typeof plan>) =>
  plan(...of).routes.map(({ program, credential, model }) => [
    String(program),
    credential.kind,
    model,
  ]);
const opus = ModelId.spelled("claude-opus-5-5");
const viaPi = "gateway/anthropic/us/claude-opus-5-5";

describe("falling back from Claude Code to Pi", () => {
  test("a chosen release runs on every sign-in, then on Pi's own listing of it", () => {
    expect(order({ model: opus, effort: HIGH })).toEqual([
      ["claude-code", "own", opus],
      ["claude-code", "home", opus],
      ["pi", "tag", viaPi],
    ] as never);
  });

  test("when every Claude account is used up, work moves to Pi", () => {
    const { routes, ...rest } = plan({ model: opus });
    const until = "2026-12-30T18:00:00.000Z";
    const marks = routes.slice(0, 2).map(({ program, credential }) => ({
      account: { program, credential },
      window: WindowName.spelled("five_hour"),
      until,
      end: "known" as const,
      reason: null,
    }));
    expect(
      providerDecision(
        { routes, ...rest },
        routes[1]!,
        {
          kind: "refused",
          refusal: {
            kind: "spent",
            window: WindowName.spelled("five_hour"),
            resets: until,
            reason: null,
          },
        },
        { at: "2026-12-30T14:00:00.000Z", marks },
      ),
    ).toMatchObject({ kind: "move", to: { program: PI, model: viaPi } });
  });

  test("a model chosen in one region runs only there", () => {
    expect(order({ model: ModelId.spelled(viaPi) })).toEqual([
      ["pi", "tag", viaPi],
    ] as never);
  });

  test("a listing the person keeps separate is never used for the release", () => {
    const apart = {
      program: PI,
      provider: providerId("mac", {
        account: { program: PI, credential: { kind: "own" } },
        instance: null,
      }),
      id: ModelId.spelled(viaPi),
      evidence: matchEvidence(piModels[1]!),
      model: null,
    };
    for (const rule of [apart, { ...apart, evidence: "before it changed" }])
      expect(order({ model: opus }, [rule])).toHaveLength(2);
  });

  const ownPi = providerId("mac", {
    account: { program: PI, credential: { kind: "own" } },
    instance: null,
  });
  const onPi = (...models: ModelOffer[]) => ({
    entries: programConnections(PI, SIGN_INS, [], () => models),
  });
  const chosen = (id: string) => ({ model: ModelId.spelled(id) });

  const familyId = ModelId.spelled("writing");
  const families = [
    { id: familyId, name: "Writing", members: ["claude-opus-*"] },
  ];
  const family = {
    routes: entries
      .filter((e) => e.lockable)
      .map((e) => row(e, familyId, true)),
  };
  const primary = ModelId.spelled("claude-opus-5-6");
  const sonnet = ModelId.spelled("claude-sonnet-5");
  const xhigh = Effort.spelled("xhigh");

  test("only the family choice continues on Pi's older Opus and returns after reset", () => {
    const exact = plan({ model: primary, effort: HIGH });
    const flexible = plan(family, [], { families });
    const at = "2026-12-30T14:00:00.000Z";
    const until = "2026-12-30T18:00:00.000Z";
    const window = WindowName.spelled("five_hour");
    const marks = exact.routes.map(({ program, credential }) => ({
      account: { program, credential },
      window,
      until,
      end: "known" as const,
      reason: null,
    }));
    const spent = {
      kind: "refused",
      refusal: { kind: "spent", window, resets: until, reason: null },
    } as const;
    const current = exact.routes[0]!;
    expect(providerDecision(exact, current, spent, { at, marks }).kind).toBe(
      "hold",
    );
    const move = providerDecision(flexible, current, spent, { at, marks });
    expect(move).toMatchObject({
      kind: "move",
      freshSession: true,
      to: { program: PI, model: viaPi, effort: HIGH },
    });
    if (move.kind !== "move") throw new Error("expected a move");
    expect(providerRecovery(flexible, move.to, { at, marks })).toEqual({
      at: until,
    });
    expect(
      providerDecision(
        flexible,
        move.to,
        { kind: "idle" },
        { at: until, marks },
      ),
    ).toMatchObject({ kind: "move", to: current });
  });

  test("each provider uses its latest verified release, in configured order regardless of billing", () => {
    const newer = "gateway/anthropic/us/claude-opus-5-10";
    const plus = [
      ...piModels,
      listed(newer, "Opus 5.10"),
      listed("gateway/anthropic/us/claude-opus-5-9", "Opus 5.9"),
    ];
    const more = [
      ...entries.filter((e) => e.account.program === CLAUDE),
      ...onPi(...plus).entries,
    ];
    expect(
      plan(family, [], { entries: more, families }).routes.map((r) =>
        String(r.model),
      ),
    ).toEqual(["opus", "opus", newer]);
    expect(
      plan(family, [], { families, fence: { ...ANYTHING, programs: [CLAUDE] } })
        .routes,
    ).toHaveLength(2);
    expect(
      plan({ routes: [row(entries[1]!, familyId, true)] }, [], { families })
        .routes,
    ).toHaveLength(1);
    expect(
      plan(family, [], { ...onPi(piModels[2]!), families }).routes,
    ).toEqual([]);
    expect(
      plan(
        family,
        [
          {
            program: PI,
            provider: ownPi,
            id: piModels[1]!.id,
            evidence: matchEvidence(piModels[1]!),
            model: null,
          },
        ],
        { ...onPi(...piModels), families },
      ).routes,
    ).toEqual([]);
  });

  test("review: A/X, B/Y, A/Z stays in order, including a repeated provider", () => {
    const [a, b] = entries;
    const routes = [row(a!, primary), row(b!, sonnet), row(a!, opus)];
    const result = plan({ routes }, [], { entries: [b!, a!] });
    expect(
      result.routes.map((r) => [r.credential.kind, String(r.model)]),
    ).toEqual([
      ["own", "opus"],
      ["home", sonnet],
      ["own", opus],
    ]);
    const until = "2026-12-30T17:00:00.000Z";
    const ledger = {
      at: "2026-12-30T14:00:00.000Z",
      marks: [
        {
          account: a!.account,
          window: WindowName.spelled("quota"),
          until,
          end: "known" as const,
          reason: null,
        },
      ],
    };
    expect(providerRecovery(result, result.routes[1]!, ledger)).toEqual({
      at: until,
    });
    expect(
      providerDecision(
        result,
        result.routes[1]!,
        { kind: "idle" },
        { ...ledger, at: until },
      ),
    ).toMatchObject({ kind: "move", to: result.routes[0] });
    expect(
      providerDecision(result, result.routes[0]!, { kind: "wake" }, ledger),
    ).toMatchObject({ kind: "move", to: result.routes[1] });
  });
  test("regional family patterns retain their path in the picker and at launch", () => {
    const us = "gateway/anthropic/us/claude-opus-";
    const global = listed(
      "gateway/anthropic/global/claude-opus-5-7",
      "Opus 5.7",
    );
    const latest = listed(us + "5-6", "Opus 5.6");
    const earlier = listed(us + "5-5", "Opus 5.5");
    for (const pattern of [us + "*", "*/us/claude-opus-5-6"]) {
      const families = [{ id: familyId, name: "Regional", members: [pattern] }];
      for (const catalog of [
        [global, earlier, latest],
        [latest, earlier, global],
        [global],
      ]) {
        const provider = { ...entries[0]!, catalog };
        const routes = [row(provider, familyId, true)];
        const groups = groupModels([{ program: CLAUDE, models: catalog }]);
        const regional = familyRows(groups, families)[0]!.offers.map(
          (o) => o.offer.id,
        );
        const launched = plan({ routes }, [], {
          entries: [provider],
          families,
        }).routes.map((r) => r.model);
        expect({ regional, launched }).toEqual({
          regional: catalog
            .filter(
              (o) => o !== global && (pattern === us + "*" || o === latest),
            )
            .map((o) => o.id),
          launched: catalog.includes(latest) ? [latest.id] : [],
        });
      }
    }
  });
  test("a regional pattern selects only the matching listing within a shared release", () => {
    const us = listed("gateway/anthropic/us/claude-opus-5-6", "Opus 5.6");
    const global = listed(
      "gateway/anthropic/global/claude-opus-5-6",
      "Opus 5.6",
    );
    const catalog = [global, us];
    const entry = { ...entries[0]!, catalog };
    const route = row(entry, familyId, true);
    const matches = catalog.map((offer) => ({
      program: CLAUDE,
      provider: route.provider,
      id: offer.id,
      evidence: matchEvidence(offer),
      model: primary,
    }));
    const families = [
      { id: familyId, name: "Regional", members: ["*/us/claude-opus-5-6"] },
    ];
    const groups = groupModels(
      [{ program: CLAUDE, provider: route.provider, models: catalog }],
      matches,
    );
    expect(
      familyRows(groups, families)[0]!.offers.map((o) => o.offer.id),
    ).toEqual([us.id]);
    expect(
      plan({ routes: [route] }, matches, {
        entries: [entry],
        families,
      }).routes.map((r) => r.model),
    ).toEqual([us.id]);
  });
  test("review: families use their own order, numeric version and effort rules without vendor defaults", () => {
    const catalog = [
      listed("kimi-k3.1", "Kimi"),
      listed("gemini-5-9", "Gemini"),
      listed("gemini-5-10", "Gemini"),
      listed("gpt-6.1-luna", "Luna"),
      listed("claude-haiku-4-5", "Haiku"),
    ];
    const a = { ...entries[0]!, catalog };
    const fast = ModelId.spelled("fast");
    const rows = [row(a, fast, true), row(a, familyId, true)];
    const settings = {
      entries: [a],
      families: [
        { id: fast, name: "Fast", members: ["gemini-*", "kimi-k3.1"] },
        {
          id: familyId,
          name: "Writing",
          members: ["claude-haiku-4-5", "gpt-6.1-luna"],
        },
      ],
    };
    expect(
      plan({ routes: rows }, [], settings).routes.map((r) => String(r.model)),
    ).toEqual(["gemini-5-10", "kimi-k3.1", "claude-haiku-4-5", "gpt-6.1-luna"]);
    expect(plan({ routes: rows }, [], { entries: [a] }).routes).toEqual([]);
    expect(
      plan({ routes: rows }, [], {
        ...settings,
        entries: [{ ...a, instance: "new" }],
      }).routes,
    ).toEqual([]);
    expect(
      plan({ routes: [row(a, catalog[0]!.id)] }, [], settings).routes,
    ).toHaveLength(1);
    for (const choice of [row(a, fast, true), row(a, catalog[0]!.id)]) {
      expect(
        plan({ routes: [{ ...choice, effort: xhigh }] }, [], settings).routes,
      ).toEqual([]);
      expect(
        plan(
          { routes: [{ ...choice, effort: xhigh, nearest: true }] },
          [],
          settings,
        ).routes[0]?.effort,
      ).toBe(HIGH);
    }
  });
  test("a route override replaces a whole default without borrowing its provider or members", () => {
    const own = { routes: [row(entries[0]!, opus)] };
    const inherited = {
      routes: [row(entries[1]!, primary), row(entries[0]!, sonnet)],
    };
    expect(
      plan(inherited, [], { personal: own }).routes.map((r) => String(r.model)),
    ).toEqual([opus]);
    expect(
      plan(inherited, [], { personal: own, entries: [entries[1]!] }).routes,
    ).toEqual([]);
    expect(plan(inherited).routes.map((r) => String(r.model))).toEqual([
      "opus",
      sonnet,
    ]);
  });
  test("a family never restores a banned member or moves to the replacement of a saved provider", () => {
    const first = entries[0]!;
    const original = { ...first, instance: "original" };
    const chosen = { routes: [row(original, familyId, true)] };
    const blocked: Inputs["ban"] = (r) =>
      r.model === primary
        ? { model: primary, on: { kind: "everywhere" } }
        : null;
    expect(
      plan(chosen, [], {
        entries: [original],
        families,
        ban: blocked,
      }).routes.map((r) => r.model),
    ).toEqual([opus]);
    expect(
      plan(chosen, [], {
        entries: [{ ...original, instance: "replacement" }],
        families,
      }).routes,
    ).toEqual([]);
    expect(
      plan(chosen, [], { entries: [original], families, machine: "elsewhere" })
        .routes,
    ).toEqual([]);
    expect(
      plan(chosen, [], {
        entries: [original],
        families,
        restriction: () => "Unavailable",
      }).routes,
    ).toEqual([]);
    expect(
      plan({ model: opus, lock: source(original) }, [], {
        entries: [{ ...original, instance: "replacement" }],
      }).routes,
    ).toEqual([]);
  });
  test("a dated release runs on a gateway that lists it, plainly or in one region", () => {
    const dated = "claude-opus-4-20250514";
    for (const path of ["anthropic/", "gateway/anthropic/eu/"])
      expect(
        order(chosen(dated), [], onPi(listed(path + dated, "Opus 4"))),
      ).toEqual([["pi", "tag", path + dated]] as never);
  });

  test("a listing that waits for review, or whose path names no region, is not used for the release", () => {
    for (const id of [
      "gateway/anthropic/prod/claude-opus-5-5",
      "gateway/anthropic/ft/claude-opus-5-5",
      "gateway/anthropic/us-tuned-1/claude-opus-5-5",
      "gateway/anthropic/us/mine/claude-opus-5-5",
    ])
      expect(order({ model: opus }, [], onPi(listed(id, "Opus 5.5")))).toEqual(
        [],
      );
  });

  test("a match made by hand to a gateway's listing keeps both sign-ins after the program names its release", () => {
    const alias = claudeModels[1]!;
    const regional = "gateway/anthropic/us/claude-opus-5-6";
    const matched = {
      program: CLAUDE,
      provider: providerId("mac", {
        account: { program: CLAUDE, credential: { kind: "own" } },
        instance: null,
      }),
      id: alias.id,
      evidence: matchEvidence(alias),
      model: ModelId.spelled(regional),
    };
    expect(
      order(chosen(regional), [matched], {
        entries: [
          ...programConnections(CLAUDE, SUBSCRIPTION, [], () => [alias]),
          ...onPi(listed(regional, "Opus 5.6")).entries,
        ],
      }),
    ).toEqual([
      ["claude-code", "own", "opus"],
      ["pi", "tag", regional],
    ] as never);
  });

  test("a ban holds under every name its model can be chosen by", () => {
    const model = piModels[1]!;
    for (const banned of [viaPi, opus, separateFrom(ownPi, model)])
      expect(
        order({ model: opus }, [], {
          ...onPi(model),
          ban: (route) =>
            route.model === banned
              ? { kind: "banned", why: "Not this one" }
              : null,
        } as Partial<Inputs>),
      ).toEqual([]);
  });

  test("a ban on a release holds for a listing of it that is kept separate", () => {
    const alias = claudeModels[1]!;
    const own = programConnections(CLAUDE, SUBSCRIPTION, [], () => [alias]);
    const provider = providerId("mac", own[0]!);
    const apart = {
      program: CLAUDE,
      provider,
      id: alias.id,
      evidence: matchEvidence(alias),
      model: null,
    };
    const routes = (ban: Inputs["ban"]) =>
      order({ model: separateFrom(provider, alias) }, [apart], {
        entries: own,
        ban,
      });
    expect(routes(() => null)).toHaveLength(1);
    expect(
      routes((route) =>
        route.model === "claude-opus-5-6"
          ? ({ kind: "banned" } as unknown as ReturnType<Inputs["ban"]>)
          : null,
      ),
    ).toEqual([]);
  });

  test("a program's default saved from one account's list means each program's own default", () => {
    const saved = separateFrom(
      providerId("mac", { account: work.account, instance: null }),
      claudeModels[0]!,
    );
    expect(order({ model: saved, effort: HIGH })).toEqual(order({}));
    expect(order({})).toHaveLength(3);
  });
});

test("review: keep a configured key ahead of a subscription on the same model", () => {
  const catalog = [listed("claude-haiku-4-5", "Haiku 4.5")];
  const key = {
    ...entries[0]!,
    billing: "key" as const,
    account: {
      program: PI,
      credential: {
        kind: "tag" as const,
        name: CredentialName.spelled("api.personal"),
      },
    },
    catalog,
  };
  const subscription = { ...entries[0]!, catalog };
  const picked = plan({ model: catalog[0]!.id, effort: HIGH }, [], {
    entries: [key, subscription],
  });
  expect(picked.routes.map((r) => String(r.program))).toEqual([
    "pi",
    "claude-code",
  ]);
});

test("review: keep two distinct choices on the same provider in order", () => {
  const picked = plan(
    {
      routes: [
        row(entries[0]!, opus),
        row(entries[0]!, ModelId.spelled("claude-sonnet-5")),
      ],
    },
    [],
    { entries: [entries[0]!] },
  );
  expect(picked.routes.map((r) => String(r.model))).toEqual([
    "claude-opus-5-5",
    "claude-sonnet-5",
  ]);
});

test("a choice saved under an older name finds the row it now belongs to", () => {
  const provider = "mac";
  const groups = groupModels([
    { program: CLAUDE, provider, models: claudeModels },
    { program: PI, models: piModels },
  ]);
  const sonnet = claudeModels[3]!;
  const row = (model: ModelId) => groupOf(groups, model, [])?.id ?? null;
  expect(row(separateFrom(provider, sonnet))).toBe(sonnet.id);
  expect(row(opus)).toBe(opus);
  expect(row(ModelId.spelled("claude-opus-4-1"))).toBeNull();
});

test("the newest models are offered by their release, and a program's default is not offered as a model", () => {
  expect(
    groupModels([{ program: CLAUDE, models: claudeModels }]).map(({ id }) =>
      String(id),
    ),
  ).toEqual(["claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5"]);
});
