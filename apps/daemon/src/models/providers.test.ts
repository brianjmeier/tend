import { test, expect } from "bun:test";
import {
  firstModel,
  providerId,
  ProgramName,
  RoleId,
  ModelId,
  Effort,
  type ModelDefault,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
} from "../../../../packages/programs/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import {
  resolveProviders,
  providerDecision,
  providerRecovery,
  programConnections,
  type ProviderInputs,
} from "./providers";
import { ANYTHING } from "./routing";

const program = ProgramName.spelled("claude-code");
const role = RoleId.spelled("builder");
const opus = ModelId.spelled("claude-opus-5-6");
const sonnet = ModelId.spelled("claude-sonnet-4-6");
const high = Effort.spelled("high");
const own = { program, credential: { kind: "own" as const } };
const work = {
  program,
  credential: { kind: "home" as const, name: CredentialName.spelled("work") },
};
const key = {
  program,
  credential: { kind: "tag" as const, name: CredentialName.spelled("api.eu") },
};
const model = (id: ModelId, name: string) => ({
  ...UNSAID,
  id,
  name,
  efforts: [high],
  preferred: false,
  defaultEffort: high,
});
const entries = [
  {
    name: program,
    kind: "claude-code",
    models: [
      model(ModelId.spelled("opus"), "Claude Opus 5.6"),
      model(sonnet, "Claude Sonnet 4.6"),
    ],
  },
];
const shared: ModelDefault = {
  role: null,
  model: sonnet,
  effort: high,
  lock: null,
};
const builder: ModelDefault = { ...shared, role, model: opus };
const lock = { machine: "mac", account: key, instance: null };
const setup = {
  machine: "mac",
  role,
  defaults: [shared, builder],
  matches: [],
  entries,
  setups: [
    {
      account: key,
      resets: [],
      api: {
        provider: null,
        label: "EU",
        endpoint: "https://eu.example.com",
        executable: "/claude",
      },
    },
    { account: work, resets: [] },
  ],
  personal: null,
  restriction: () => null,
  ban: () => null,
  fence: ANYTHING,
};
const input: ProviderInputs = {
  ...setup,
  entries: programConnections(
    program,
    { kind: "one", billing: "subscription" },
    setup.setups,
    () => entries[0]!.models,
  ),
};
const ledger = { at: "2026-05-01T00:00:00.000Z" as const, marks: [] };
test("Tendy, role, then garden. Model changes never drop a provider lock", () => {
  const build = resolveProviders(input);
  expect(firstModel(build.pick)).toBe(opus);
  expect(build.routes.map((r) => r.credential)).toEqual([
    own.credential,
    key.credential,
    work.credential,
  ]);
  expect(build.routes[0]?.model).toBe(ModelId.spelled("opus"));
  expect(
    firstModel(
      resolveProviders({ ...input, defaults: [builder, shared] }).pick,
    ),
  ).toBe(opus);
  expect(
    firstModel(resolveProviders({ ...input, defaults: [shared] }).pick),
  ).toBe(sonnet);
  const locked = { ...input, defaults: [{ ...shared, lock }, builder] };
  expect(resolveProviders(locked).routes.map((r) => r.credential)).toEqual([
    key.credential,
  ]);
  expect(
    resolveProviders({
      ...locked,
      personal: { model: sonnet, effort: high, lock: null },
    }).routes,
  ).toEqual([{ ...key, model: sonnet, effort: high }]);
  expect(resolveProviders({ ...locked, machine: "other" }).routes).toEqual([]);
  expect(resolveProviders({ ...locked, entries: [] }).routes).toEqual([]);
});
test("configured order, then back on reset. A locked connection never fails over", () => {
  const plan = resolveProviders(input);
  const current = plan.routes[0]!;
  const event = {
    kind: "refused" as const,
    refusal: { kind: "signed-out" as const },
  };
  expect(providerDecision(plan, current, event, ledger)).toMatchObject({
    kind: "move",
    to: plan.routes[1],
  });
  const only = resolveProviders({
    ...input,
    personal: { model: null, effort: null, lock },
  });
  expect(providerDecision(only, only.routes[0]!, event, ledger).kind).not.toBe(
    "move",
  );
  expect(
    providerDecision(plan, plan.routes[2]!, { kind: "wake" }, ledger),
  ).toMatchObject({ kind: "move", to: current });
  expect(
    providerDecision(
      plan,
      current,
      { kind: "refused", refusal: { kind: "content-refused" } },
      ledger,
    ).kind,
  ).not.toBe("move");
});
test("unavailable effort, unlisted releases and bans on either id never substitute another model", () => {
  for (const defaults of [
    [{ ...builder, effort: Effort.spelled("max") }],
    [{ ...builder, model: ModelId.spelled("claude-opus-4-5") }],
  ])
    expect(resolveProviders({ ...input, defaults }).routes).toEqual([]);
  for (const id of [opus, "opus"])
    expect(
      resolveProviders({
        ...input,
        ban: (r) =>
          r.model === id ? { model: id, on: { kind: "everywhere" } } : null,
      }).routes,
    ).toEqual([]);
});

test("a child changing model still follows its parent endpoint and a child locking a provider still follows the model", () => {
  const modelOnly = { ...shared, model: opus };
  const lockOnly = { ...shared, model: null, effort: null, lock };
  for (const defaults of [
    [lockOnly, modelOnly],
    [modelOnly, lockOnly],
  ]) {
    const plan = resolveProviders({ ...input, defaults });
    expect(plan.pick).toEqual({ model: opus, effort: high, lock });
    expect(plan.routes.map((r) => r.credential)).toEqual([key.credential]);
  }
});

const managed = { kind: "one", billing: "managed" } as const;
const explicit = (
  entries: ProviderInputs["entries"],
  model: ModelId | null,
): ProviderInputs => ({
  ...input,
  entries,
  personal: {
    routes: entries.map((entry) => ({
      provider: providerId(input.machine, entry),
      model,
      family: false,
      effort: model ? high : null,
      nearest: false,
    })),
  },
});

test("a sole managed provider can run its listed model without being called a subscription", () => {
  const program = ProgramName.spelled("antigravity");
  const gemini = model(ModelId.spelled("gemini-3.8-flash"), "Gemini Flash");
  const request = explicit(
    programConnections(program, managed, [], () => [gemini]),
    gemini.id,
  );
  const plan = resolveProviders(request);
  expect(plan.routes).toEqual([
    { program, credential: own.credential, model: gemini.id, effort: high },
  ]);
  expect(plan.providers[0]?.billing).toBe("managed");
  expect(
    resolveProviders({ ...request, restriction: () => "Not allowed" }).routes,
  ).toEqual([]);
  expect(
    resolveProviders({
      ...request,
      ban: () => ({ model: gemini.id, on: { kind: "everywhere" } }),
    }).routes,
  ).toEqual([]);
});

const listedSonnet = () => [model(sonnet, "Sonnet")];
test("a separately identified API key does not displace a program's own managed provider", () => {
  const entries = programConnections(
    program,
    managed,
    setup.setups.filter((s) => s.api),
    listedSonnet,
  );
  expect(
    resolveProviders(explicit(entries, sonnet)).routes.map((r) => r.credential),
  ).toEqual([own.credential, key.credential]);
});

test("a catch-all, unlisted managed program or ambiguous managed sign-in cannot be chosen explicitly", () => {
  for (const entries of [
    programConnections(
      program,
      { kind: "many", how: () => "unknown" },
      [],
      listedSonnet,
    ),
    programConnections(program, managed, [], () => []),
    programConnections(
      program,
      managed,
      [{ account: work, resets: [] }],
      listedSonnet,
    ),
  ])
    expect(resolveProviders(explicit(entries, null)).routes).toEqual([]);
});

test("an API provider's own catalog determines eligibility, independent of the subscription", () => {
  const plan = resolveProviders({
    ...input,
    entries: input.entries.map((c) =>
      c.billing === "key" ? { ...c, catalog: [model(sonnet, "Sonnet")] } : c,
    ),
  });
  expect(plan.routes.map((r) => r.credential)).toEqual([
    own.credential,
    work.credential,
  ]);
});

test("a failed sign-in catalog never wins by advertising a program default", () => {
  const plan = resolveProviders({
    ...input,
    defaults: [],
    entries: input.entries.map((c) =>
      c.billing === "key" ? c : { ...c, catalog: null },
    ),
  });
  expect(plan.routes.map((r) => r.credential)).toEqual([key.credential]);
});

test("an unavailable key catalog keeps the subscription reset armed while the key is in use", () => {
  const at = "2026-05-01T01:00:00.000Z";
  const plan = resolveProviders({
    ...input,
    entries: input.entries.map((e) =>
      e.billing === "key" ? { ...e, catalog: null } : e,
    ),
  });
  const marks = [own, work].map((account) => ({
    account,
    window: WindowName.spelled("quota"),
    until: at,
    end: "known" as const,
    reason: null,
  }));
  expect(
    providerRecovery(
      plan,
      { ...key, model: opus, effort: high },
      { ...ledger, marks },
    ),
  ).toEqual({ at });
});
