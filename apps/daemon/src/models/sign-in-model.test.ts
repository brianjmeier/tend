import { describe, expect, test } from "bun:test";

import { ADAPTERS } from "../../../../packages/programs/src/adapters";
import {
  CredentialName,
  WindowName,
  type Route,
} from "../../../../packages/programs/src/index";
import {
  heldBy,
  isModelBanned,
  ModelId,
  modelIdentity,
  matchEvidence,
  ProgramName,
  providerId,
  providerOf,
  separateFrom,
  type ModelOffer,
  type ProviderChoice,
} from "../../../../packages/protocol/src/index";
import { isFree, type CredentialSetup } from "./ledger";
import {
  programConnections,
  providerDecision,
  resolveProviders,
  type Providing,
} from "./providers";
import { ANYTHING, fencedBy } from "./routing";

const offerOf = (id: string, preferred = false): ModelOffer => ({
  id: ModelId.spelled(id),
  name: id,
  efforts: [],
  defaultEffort: null,
  preferred,
  route: id.includes("/") ? id.slice(0, id.lastIndexOf("/")) : null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
});
const codex = offerOf("openai-codex/gpt-6.1-luna", true);
const kimi = offerOf("litellm/fireworks/global/kimi-k3");
const bare = offerOf("house-model");
const LISTED = [codex, kimi, bare];
const PI = ProgramName.spelled("pi");
const OWN = { kind: "own" } as const;
const tagged = (name: string) => ({
  kind: "tag" as const,
  name: CredentialName.spelled(name),
});
const CODEX = tagged("signin.openai-codex");
const LITELLM = tagged("signin.litellm");
const MANY: Providing = {
  kind: "many",
  how: (provider) => (provider === "openai-codex" ? "signIn" : "key"),
};
const saved: CredentialSetup = {
  account: { program: PI, credential: tagged("work") },
  resets: [],
};
const plan = (
  personal: ProviderChoice | null,
  listed: readonly ModelOffer[] = LISTED,
  setups: readonly CredentialSetup[] = [],
  ban: Parameters<typeof resolveProviders>[0]["ban"] = () => null,
) =>
  resolveProviders({
    machine: "local",
    role: null,
    defaults: [],
    personal,
    matches: [],
    entries: programConnections(PI, MANY, setups, () => listed),
    restriction: () => null,
    ban,
    fence: ANYTHING,
  });
const chose = (
  model: string | null,
  credential: ReturnType<typeof tagged> | null = null,
): ProviderChoice => ({
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
  lock:
    credential === null
      ? null
      : {
          machine: "local",
          account: { program: PI, credential },
          instance: null,
        },
});

describe("every program Tend runs", () => {
  test.each(Object.entries(ADAPTERS))(
    "%s offers each listed model on exactly one of its own sign-ins, and each sign-in is told apart again from its name",
    (kind, adapter) => {
      const program = ProgramName.spelled(kind);
      const { providers, billing } = adapter.auth;
      const entries = programConnections(
        program,
        providers.kind === "one" ? { kind: "one", billing: billing({}) } : MANY,
        [],
        () => LISTED,
      );
      expect(
        LISTED.map(
          (offer) =>
            entries.filter((e) => e.serves(providerOf(offer.id))).length,
        ),
      ).toEqual([1, 1, 1]);
      expect(
        entries.map(({ account }) => heldBy(account.credential).kind),
      ).toEqual(
        providers.kind === "one"
          ? ["program"]
          : ["program", "signIn", "signIn"],
      );
    },
  );
});

describe("a program signed in to several providers", () => {
  test("offers each provider its own models and says how it is paid; a model with no provider stays with the program", () => {
    expect(
      plan(null).connections.map((one) => [
        heldBy(one.account.credential),
        one.billing,
        one.lockable,
        one.offers.map((offer) => String(offer.id)),
      ]),
    ).toEqual([
      [
        { kind: "signIn", provider: "openai-codex" },
        "subscription",
        true,
        [codex.id],
      ],
      [{ kind: "program" }, "managed", false, [bare.id]],
      [{ kind: "signIn", provider: "litellm" }, "key", true, [kimi.id]],
    ]);
  });

  test("a program whose one sign-in is a subscription runs before a provider another program is signed in to", () => {
    const claude = ProgramName.spelled("claude-code");
    const opus = offerOf("claude-opus-5-5");
    const viaPi = offerOf("anthropic/claude-opus-5-5");
    const { routes } = resolveProviders({
      machine: "local",
      role: null,
      defaults: [],
      personal: chose("claude-opus-5-5"),
      matches: [],
      entries: [
        ...programConnections(
          PI,
          { kind: "many", how: () => "signIn" },
          [],
          () => [viaPi],
        ),
        ...programConnections(
          claude,
          { kind: "one", billing: "subscription" },
          [],
          () => [opus],
        ),
      ],
      restriction: () => null,
      ban: () => null,
      fence: ANYTHING,
    });
    expect(routes.map(({ program }) => program)).toEqual([claude, PI]);
  });

  test("a provider the program no longer lists is gone with its models", () => {
    expect(
      plan(null, [codex]).connections.map((one) =>
        heldBy(one.account.credential),
      ),
    ).toEqual([
      { kind: "signIn", provider: "openai-codex" },
      { kind: "program" },
    ]);
  });

  test("a lock on a provider without a model never runs the program's default on another provider", () => {
    expect(plan(chose(null, CODEX)).routes).toHaveLength(1);
    expect(plan(chose(null, LITELLM)).routes).toEqual([]);
  });

  test("the program's default runs on the provider that has it, once", () => {
    expect(plan(null).routes.map((route) => route.credential)).toEqual([CODEX]);
  });

  test("work already running on the program's own sign-in keeps its conversation", () => {
    const current: Route = {
      program: PI,
      credential: OWN,
      model: codex.id,
      effort: null,
    };
    expect(
      providerDecision(
        plan(chose(codex.id)),
        current,
        { kind: "pinned" },
        { at: "2026-01-05T10:00:00.000Z", marks: [] },
      ),
    ).toMatchObject({ kind: "move", freshSession: false });
  });
});

test("a key held for one provider offers only that provider's models from its own list, and can be locked", () => {
  const extra = offerOf("litellm/fireworks/us/kimi-k3");
  const held: CredentialSetup = {
    account: { program: PI, credential: tagged("api.k1") },
    resets: [],
    api: {
      label: "Team",
      provider: "litellm",
      endpoint: "",
      executable: "/bin/pi",
    },
  };
  const entry = programConnections(PI, MANY, [held], ({ credential }) =>
    heldBy(credential).kind === "key" ? [...LISTED, extra] : LISTED,
  ).at(-1)!;
  expect([
    entry.billing,
    entry.lockable,
    entry.catalog?.flatMap(({ id }) =>
      entry.serves(providerOf(id)) ? [String(id)] : [],
    ),
  ]).toEqual(["key", true, [kimi.id, extra.id]]);
});

describe("what was saved before providers were told apart", () => {
  const own = { account: { program: PI, credential: OWN }, instance: null };
  const now = {
    account: { program: PI, credential: LITELLM },
    instance: null,
  };

  test("a limit saved then still holds the providers the program is signed in to, and no key", () => {
    const at = "2026-12-30T12:00:00.000Z";
    const ledger = {
      at,
      marks: [
        {
          account: own.account,
          window: WindowName.spelled("spend_limit"),
          until: null,
          end: "known" as const,
          reason: null,
        },
      ],
    };
    expect(
      [OWN, LITELLM, CODEX, tagged("work"), tagged("api.k1")].map(
        (credential) => isFree(ledger, { program: PI, credential }),
      ),
    ).toEqual([false, false, false, true, true]);
  });

  test("a model chosen then still runs, on the provider that has it", () => {
    const before = separateFrom(providerId("local", own), kimi);
    expect(plan(chose(before)).routes).toMatchObject([
      { credential: LITELLM, model: kimi.id },
    ]);
  });

  test("a model match reviewed then still holds", () => {
    const model = ModelId.spelled("kimi-k3");
    expect(
      modelIdentity(
        PI,
        kimi,
        [
          {
            program: PI,
            provider: providerId("local", own),
            id: kimi.id,
            evidence: matchEvidence(kimi),
            model,
          },
        ],
        providerId("local", now),
      ),
    ).toBe(model);
  });

  test("a ban on the program's own sign-in still bans the model, and one on a key does not", () => {
    const banned = (credential: typeof OWN | ReturnType<typeof tagged>) =>
      isModelBanned(
        [
          {
            model: kimi.id,
            on: { kind: "account", program: PI, credential },
          },
        ],
        kimi.id,
        LISTED,
        now.account,
      ) !== null;
    expect([
      banned(OWN),
      banned(LITELLM),
      banned(CODEX),
      banned(tagged("work")),
    ]).toEqual([true, true, false, false]);
  });

  test("a role allowed only the program's own sign-in may use its providers, and still no key", () => {
    const fence = {
      ...ANYTHING,
      kinds: [{ program: PI, kinds: ["own" as const] }],
    };
    const on = (credential: Route["credential"]) =>
      fencedBy(fence, { program: PI, credential, model: null, effort: null });
    expect([on(OWN), on(LITELLM), on(tagged("work"))]).toEqual([
      null,
      null,
      { kind: "credential" },
    ]);
  });

  test("a saved name is still a key, offers every model the program lists, and can be the only one used", () => {
    const work = plan(null, LISTED, [saved]).connections.find(
      (one) => heldBy(one.account.credential).kind === "name",
    );
    expect([work?.billing, work?.offers.length, work?.lockable]).toEqual([
      "key",
      3,
      true,
    ]);
    const held = plan(chose(codex.id, tagged("work")), LISTED, [saved]).routes;
    expect(held.map(({ credential }) => credential)).toEqual([tagged("work")]);
  });
});
