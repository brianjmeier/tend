import { expect, test } from "bun:test";
import { offeredPrograms } from "./roles";
import { done } from "../../../../packages/tend/src/answers";
import {
  type ModelOptions,
  ProgramName,
  ModelId,
  EMPTY_PROVIDER_CHOICE,
  providerId,
} from "../../../../packages/protocol/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";

test("settings.read includes the provider-specific release, deployment, who serves it in which region and the current evidence needed for a match proposal", () => {
  const program = ProgramName.spelled("claude-code");
  const account = { program, credential: { kind: "own" as const } };
  const offer = {
    ...UNSAID,
    id: ModelId.spelled("opus"),
    name: "Claude Opus 4.6",
    preferred: true,
    efforts: [],
    defaultEffort: null,
  };
  const routed = {
    ...offer,
    id: ModelId.spelled("litellm/fireworks/global/kimi-k3"),
    name: "Kimi K3",
    preferred: false,
  };
  const c = {
    ...account,
    id: providerId("local", { account, instance: null }),
    reason: null,
    until: null,
    instance: null,
    billing: "subscription" as const,
    defaultAllowed: true,
    lockable: true,
    offers: [offer, routed],
  };
  const options: ModelOptions = {
    machine: "local",
    catalog: {
      entries: [
        {
          name: program,
          shown: "Claude Code",
          on: true,
          kind: "claude-code",
          models: null,
          accounts: [],
        },
      ],
      banned: [],
    },
    current: null,
    issue: null,
    custom: false,
    temporary: false,
    next: null,
    providers: {
      personal: null,
      source: "home",
      catalog: [c],
      defaults: EMPTY_PROVIDER_CHOICE,
      families: [],
      matches: [],
      keys: [],
    },
  };
  const reply = offeredPrograms("local", {
    kind: "read",
    answer: done("options", options),
  });
  expect(reply).toMatchObject({
    machine: "local",
    programs: [
      {
        program,
        providers: [{ id: c.id, name: "Claude Code" }],
        models: [
          {
            id: "claude-opus-4-6",
            offer: "opus",
            provider: c.id,
            servedBy: null,
            evidence: expect.any(String),
          },
          { offer: routed.id, servedBy: "Fireworks · Global" },
        ],
      },
    ],
  });
});
test("an unreachable linked catalog remains identified by machine", () => {
  expect(
    offeredPrograms("devbox", {
      kind: "refused",
      error: "invalid",
      why: "Offline",
    }),
  ).toEqual({ machine: "devbox", unanswered: "Offline" });
});
