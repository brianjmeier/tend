import { describe, expect, test } from "bun:test";

import {
  Effort,
  groupModels,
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
  listed("litellm/openai/us/gpt-6.1-sol", "GPT-6.1 Sol", true),
  listed("litellm/anthropic/us/claude-opus-5-5", "Claude Opus 5.5"),
  listed("litellm/fireworks/global/claude-opus-5-5", "Not Anthropic's"),
];
const work: CredentialSetup = {
  account: {
    program: CLAUDE,
    credential: { kind: "home", name: CredentialName.spelled("work") },
  },
  resets: [],
};
const entries = [
  ...programConnections(CLAUDE, "subscription", [work], () => claudeModels),
  ...programConnections(PI, "managed", [], () => piModels),
];
const plan = (
  choice: Partial<ProviderChoice>,
  matches: Parameters<typeof resolveProviders>[0]["matches"] = [],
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
  });
const order = (...of: Parameters<typeof plan>) =>
  plan(...of).routes.map(({ program, credential, model }) => [
    String(program),
    credential.kind,
    model,
  ]);
const opus = ModelId.spelled("claude-opus-5-5");
const viaPi = "litellm/anthropic/us/claude-opus-5-5";

describe("falling back from Claude Code to Pi", () => {
  test("a chosen release runs on every sign-in, then on Pi's own listing of it", () => {
    expect(order({ model: opus, effort: HIGH })).toEqual([
      ["claude-code", "own", opus],
      ["claude-code", "home", opus],
      ["pi", "own", viaPi],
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
      ["pi", "own", viaPi],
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
    expect(order({ model: opus }, [apart])).toHaveLength(2);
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

test("the newest models are offered by their release, and a program's default is not offered as a model", () => {
  expect(
    groupModels([{ program: CLAUDE, models: claudeModels }]).map(({ id }) =>
      String(id),
    ),
  ).toEqual(["claude-opus-5-6", "claude-opus-5-5", "claude-sonnet-5"]);
});
