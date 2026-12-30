import { describe, expect, test } from "bun:test";

import {
  Effort,
  groupModels,
  groupOf,
  matchEvidence,
  ModelId,
  ProgramName,
  providerId,
  separateFrom,
  type ModelOffer,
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
const plan = (
  choice: Partial<ProviderChoice>,
  matches: Inputs["matches"] = [],
  given: Partial<Inputs> = {},
) =>
  resolveProviders({
    machine: "mac",
    role: null,
    defaults: [
      { role: null, model: null, effort: null, lock: null, ...choice },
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
