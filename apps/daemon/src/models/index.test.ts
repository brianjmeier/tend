import { programConnections } from "./providers";
import { providersOn } from "../test-support/model-providers";
import { describe, expect, test } from "bun:test";
import {
  Effort,
  EVERYWHERE_BAN,
  ModelId,
  ProgramName,
  providerId,
  sameModelAccount,
  RoleId,
  TendyId,
  type Hand,
  type ModelBan,
  AWAITS_A_CHOICE,
  type ModelDefault,
} from "../../../../packages/protocol/src/index";
import {
  CredentialName,
  WindowName,
  type Credential,
  type ModelRefusal,
  type Route,
} from "../../../../packages/programs/src/index";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { UNSAID } from "../../../../packages/programs/src/models";
import { selection } from "./choice";
import type { Listing } from "../catalogs/index";
import { partKey } from "../runtime/stores";
import { openWriter, type Writer } from "../state/index";
import {
  accountOf,
  sameAccount,
  ANYTHING,
  JITTER_MS,
  models,
  parseReset,
  type Added,
  type CredentialSetup,
  type Fence,
  type Models,
  type ModelsOptions,
  type Usable,
} from "./index";

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const BUILDER = RoleId.spelled("builder");

const PERSON: Hand = { kind: "person" };
const home = (name: string): Added => ({
  kind: "home",
  name: CredentialName.spelled(name),
});
const tag = (name: string): Added => ({
  kind: "tag",
  name: CredentialName.spelled(name),
});
const route = (
  program: ProgramName,
  credential: Credential,
  model: string | null,
): Route => ({
  program,
  credential,
  model: model === null ? null : ModelId.spelled(model),
  effort: null,
});
const tendy = (name: string): TendyId => TendyId.spelled(name);

const first = route(CLAUDE, home("one"), "big");
const second = route(PI, tag("two"), "acme/large");
const third = route(PI, tag("three"), "other/large");

const setupOf = (...credentials: readonly Credential[]): CredentialSetup[] =>
  credentials.map((credential) => ({
    account: { program: credential.kind === "home" ? CLAUDE : PI, credential },
    resets: [],
  }));

type Setup = {
  providers?: ModelsOptions["providers"];
  fences: Map<RoleId, Fence>;
  credentials: readonly CredentialSetup[];
  refusing: Map<ProgramName, Usable>;
  cannotRun: Map<ProgramName, string>;
  listings: readonly Listing[];
  offered: readonly Listing[];
  shown: (program: ProgramName) => string;
  banned: readonly ModelId[];
};

const GARDEN = TendyId.spelled("t-home");

const DIR = "/state";

const bench = async (
  setup: Setup,
  {
    bans = () =>
      setup.banned.map((model): ModelBan => ({ model, on: EVERYWHERE_BAN })),
  }: {
    readonly bans?: () => readonly ModelBan[];
  } = {},
) => {
  const fake = fakeWorld(FAKE_START);
  const open = async (): Promise<Writer> => {
    const opened = await openWriter(fake.world, DIR, "the models test");
    if (opened.kind !== "opened")
      throw new Error(`the state document did not open: ${opened.kind}`);
    return opened.writer;
  };
  let writer = await open();
  const make = (): Models =>
    models({
      world: fake.world,
      providers: setup.providers ?? providersOn([CLAUDE, PI]),
      writer,

      gardenOf: () => GARDEN,
      usable: (_garden, program) =>
        setup.refusing.get(program) ?? { kind: "here" },
      toolsRefusal: (_garden, _role, program) =>
        setup.cannotRun.get(program) ?? null,
      fenceOf: (role) => setup.fences.get(role) ?? ANYTHING,
      bans,
      credentials: () => setup.credentials,
      listings: () => setup.listings,
      words: {
        here: () => "birchwood",
        role: (role) => `the role ${role}`,
        program: (_garden, program) => setup.shown(program),
      },
    });
  let current = make();
  return {
    fake,
    setup,
    models: () => current,
    writer: () => writer,
    restart: async () => {
      await writer.close();
      writer = await open();
      current = make();
    },
  };
};

const standard = (): Setup => ({
  fences: new Map(),
  credentials: setupOf(home("one"), tag("two"), tag("three")),
  refusing: new Map(),
  cannotRun: new Map(),
  listings: [],
  offered: [],
  shown: String,
  banned: [],
});

const routeOf = (spawn: ReturnType<Models["resolveSpawn"]>): Route => {
  if (spawn.kind === "refused") throw new Error(spawn.refusal.why);
  return spawn.route;
};

const spentAt = (resets: string | null): ModelRefusal => ({
  kind: "spent",
  window: WindowName.spelled("five_hour"),
  resets,
  reason: null,
});

describe("marks and resets", () => {
  test("an undated spend limit cannot shorten an existing reset", async () => {
    const { models } = await bench(standard());
    const one = accountOf(first);
    const resets = "2026-01-06T09:00:00.000Z";
    await models().mark(one, {
      kind: "spent",
      window: WindowName.spelled("spend_limit"),
      resets,
      reason: null,
    });
    await models().mark(one, { kind: "spend-limit" });
    expect(models().freeAt(one)).toEqual({ at: resets, end: "known" });
  });

  test("free_at is the latest end over a credential's marks, and the marks are there after a restart", async () => {
    const { models, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, {
      kind: "spent",
      window: WindowName.spelled("seven_day"),
      resets: "2026-01-09T00:00:00.000Z",
      reason: null,
    });
    await models().mark(one, spentAt("2026-01-05T14:00:00.000Z"));
    await restart();
    expect(models().freeAt(one)?.at).toBe("2026-01-09T00:00:00.000Z");
  });

  test("an added account home is a credential this machine has, after a restart", async () => {
    const setup = { ...standard(), credentials: setupOf() };
    const { models, restart } = await bench(setup);
    expect(models().accounts()).toHaveLength(0);
    expect(await models().addAccount(CLAUDE, home("one"))).toEqual({
      kind: "done",
      done: { added: "one", program: "claude-code" } as never,
    });
    expect((await models().addAccount(CLAUDE, home("one"))).kind).toBe(
      "refused",
    );
    await restart();
    expect(models().accounts()).toMatchObject([
      { account: accountOf(first), instance: expect.any(String) },
    ]);
  });

  test("a key is added as a key, and a removed account is gone with its marks, after a restart", async () => {
    const { models, restart } = await bench({
      ...standard(),
      credentials: setupOf(),
    });
    const two = { program: PI, credential: tag("two") };
    expect(await models().addAccount(PI, tag("two"))).toEqual({
      kind: "done",
      done: { added: "two", program: "pi" } as never,
    });
    await models().addAccount(CLAUDE, home("one"));
    await models().mark(two, spentAt("2026-01-05T11:00:00.000Z"));
    expect(
      models()
        .accounts()
        .map((one) => one.account),
    ).toEqual([two, { program: CLAUDE, credential: home("one") }]);
    expect(await models().removeAccount(two)).toEqual({
      kind: "done",
      done: { removed: "two", program: "pi" } as never,
    });
    expect((await models().removeAccount(two)).kind).toBe("refused");
    await restart();
    expect([
      models()
        .accounts()
        .map((one) => one.account),
      models().marksOf(two),
    ]).toEqual([[{ program: CLAUDE, credential: home("one") }], []]);
  });

  test("the marks an account is under are those not yet ended, each with the reason the program gave", async () => {
    const { models, fake } = await bench(standard());
    const two = { program: PI, credential: tag("two") };
    await models().mark(two, {
      kind: "spent",
      window: WindowName.spelled("five_hour"),
      resets: "2026-01-05T11:00:00.000Z",
      reason: "out of extra usage",
    });
    await models().mark(two, { kind: "signed-out" });
    expect(models().marksOf(two)).toEqual([
      {
        account: two,
        window: WindowName.spelled("five_hour"),
        until: "2026-01-05T11:00:00.000Z",
        end: "known",
        reason: "out of extra usage",
      },
      {
        account: two,
        window: WindowName.spelled("signed_out"),
        until: null,
        end: "known",
        reason: null,
      },
    ]);
    fake.clock.advance(3 * 60 * 60_000);
    expect(
      models()
        .marksOf(two)
        .map((one) => one.window),
    ).toEqual([WindowName.spelled("signed_out")]);
  });

  test("an added account's daily reset frees a spend on that window, after a restart", async () => {
    const { models, restart } = await bench({
      ...standard(),
      credentials: setupOf(),
    });
    const one = { program: CLAUDE, credential: home("one") };
    await models().addAccount(CLAUDE, home("one"));
    const noon = parseReset("five_hour", "12:00", "Europe/Berlin");
    if (noon.kind === "refused") throw new Error(noon.why);
    expect(
      (
        await models().schedule({ program: PI, credential: tag("two") }, [
          noon.reset,
        ])
      ).kind,
    ).toBe("refused");
    expect((await models().schedule(one, [noon.reset])).kind).toBe("done");
    await restart();
    await models().mark(one, spentAt(null));
    expect(models().freeAt(one)?.at).toBe("2026-01-05T11:00:00.000Z");
  });

  test("a mark kept before Tend told guessed ends apart, with an end, is read as a known end", async () => {
    const { models, writer, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await writer().commit(
      () =>
        new Map([
          [
            partKey(["models", "marks"]),
            [
              {
                account: one,
                window: "five_hour",
                until: "2026-01-05T10:00:00.000Z",
                reason: null,
              },
            ],
          ],
        ]),
    );
    await restart();
    expect([models().marksOf(one), models().freeAt(one)?.at]).toEqual([
      [
        {
          account: one,
          window: WindowName.spelled("five_hour"),
          until: "2026-01-05T10:00:00.000Z",
          end: "known",
          reason: null,
        },
      ],
      "2026-01-05T10:00:00.000Z",
    ]);
    const legacy = models().spent(one)!;
    expect(await models().retryQuota(one, legacy)).toBe(true);
    await models().mark(one, spentAt(legacy.until));
    await restart();
    expect(await models().retryQuota(one, legacy)).toBe(false);
    expect(models().freeAt(one)?.at).toBe("2026-01-05T10:00:00.000Z");
  });

  test.each([null, "2026-01-07T16:00:00.000Z"])(
    "a saved refusal survives restart and only its current occurrence can be retried (%s)",
    async (resets) => {
      const { models, restart } = await bench(standard());
      const account = accountOf(first);
      await models().mark(account, spentAt(resets));
      const previous = models().spent(account)!;
      await restart();
      expect(models().spent(account)).toEqual(previous);
      expect(await models().retryQuota(account, previous)).toBe(true);
      await models().mark(account, spentAt(resets));
      const current = models().spent(account)!;
      await restart();
      expect(await models().retryQuota(account, previous)).toBe(false);
      expect(models().spent(account)).toEqual(current);
      expect(
        await Promise.all([
          models().retryQuota(account, current),
          models().retryQuota(account, current),
        ]),
      ).toEqual([true, false]);
    },
  );

  test("a replacement and a stale retry in the same write batch leave the replacement held", async () => {
    const { models } = await bench(standard());
    const account = accountOf(first);
    const refused = spentAt("2026-01-07T16:00:00.000Z");
    await models().mark(account, refused);
    const old = models().spent(account)!;
    const [, released] = await Promise.all([
      models().mark(account, refused),
      models().retryQuota(account, old),
    ]);
    expect(released).toBe(false);
    expect(models().freeAt(account)?.at).toBe("2026-01-07T16:00:00.000Z");
  });

  test("a limit that named no reset, on an account that declares none, is held to a guessed end an hour on, after a restart", async () => {
    const { models, restart } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    await restart();
    expect([models().freeAt(one)?.at, models().marksOf(one)]).toEqual([
      "2026-01-05T10:00:00.000Z",
      [
        {
          account: one,
          window: WindowName.spelled("five_hour"),
          until: "2026-01-05T10:00:00.000Z",
          end: "guessed",
          reason: null,
        },
      ],
    ]);
  });

  test("a guess refused again as the last one runs out is twice as long; one whose last guess ran out long ago is an hour again", async () => {
    const { models, fake } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    fake.clock.advance(60 * 60_000);
    await models().mark(one, spentAt(null));
    const doubled = models().freeAt(one)?.at;
    fake.clock.advance(3 * 24 * 60 * 60_000);
    await models().mark(one, spentAt(null));
    expect([doubled, models().freeAt(one)?.at]).toEqual([
      "2026-01-05T12:00:00.000Z",
      "2026-01-08T11:00:00.000Z",
    ]);
  });
});

describe("retries", () => {
  test("ten Tendies spent on one credential with one reported reset wake spread over the jitter window", async () => {
    const { models } = await bench(standard());
    const reset = "2026-01-05T11:00:00.000Z";
    const decisions = [];
    for (let at = 0; at < 10; at += 1)
      decisions.push(
        await models().retry(tendy(`builder-${at}`), spentAt(reset), 0),
      );
    const wakes = decisions.map((decision) =>
      decision.kind === "at" ? Date.parse(decision.at) : Number.NaN,
    );
    expect(
      wakes.every(
        (wake) =>
          wake >= Date.parse(reset) && wake < Date.parse(reset) + JITTER_MS,
      ),
    ).toBe(true);
    expect(new Set(wakes).size).toBe(10);
  });

  test("a spend limit defers to the budget check, and the last retry decision says why after a restart", async () => {
    const { models, restart } = await bench(standard());
    expect(
      await models().retry(tendy("builder-1"), { kind: "spend-limit" }, 0),
    ).toEqual({
      kind: "never",
      why: "the provider named no reset, so the next budget check decides when to retry",
    });
    await restart();
    expect(models().lastRetry(tendy("builder-1"))).toEqual({
      at: "2026-01-05T09:00:00.000Z",
      refusal: { kind: "spend-limit" },
      retried: 0,
      decision: {
        kind: "never",
        why: "the provider named no reset, so the next budget check decides when to retry",
      },
    });
  });
});

describe("the landing record", () => {
  test("says where a Tendy went, why and until when, and clears once it is back as asked", async () => {
    const { models } = await bench(standard());
    const builder = tendy("builder-1");
    expect(models().land(builder, first)).toEqual({
      requested: { program: CLAUDE, model: ModelId.spelled("big") },
      landed: { program: CLAUDE, model: ModelId.spelled("big") },
      reason: "asAsked",
      until: { kind: "checking" },
    });
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    await models().moved(
      builder,
      first,
      second,
      { kind: "left", refusal: spentAt("2026-01-05T11:00:00.000Z") },
      null,
    );
    expect(models().land(builder, second)).toEqual({
      requested: { program: CLAUDE, model: ModelId.spelled("big") },
      landed: { program: PI, model: ModelId.spelled("acme/large") },
      reason: "budgetSpent",
      until: { kind: "at", at: "2026-01-05T11:00:00.000Z" },
    });
    await models().moved(builder, second, third, { kind: "freed" }, null);
    expect(models().land(builder, third).requested).toEqual({
      program: CLAUDE,
      model: ModelId.spelled("big"),
    });
    await models().moved(builder, third, first, { kind: "freed" }, null);
    expect(models().land(builder, first).reason).toBe("asAsked");
  });

  test("a route that names no model lands as the program's own choice, kept as null on disk and read back after a restart", async () => {
    const { models, restart } = await bench(standard());
    const builder = tendy("builder-1");
    const own = { ...first, model: null };
    const elsewhere = { ...second, model: null };
    expect(models().land(builder, own)).toEqual({
      requested: { program: CLAUDE, model: null },
      landed: { program: CLAUDE, model: null },
      reason: "asAsked",
      until: { kind: "checking" },
    });
    await models().moved(
      builder,
      own,
      elsewhere,
      { kind: "left", refusal: { kind: "rate-limited", resets: null } },
      null,
    );
    await restart();
    expect([
      models().land(builder, elsewhere).requested,
      models().land(builder, elsewhere).landed,
    ]).toEqual([
      { program: CLAUDE, model: null },
      { program: PI, model: null },
    ]);
  });

  test("a signed-out move waits on a sign-in", async () => {
    const { models } = await bench(standard());
    await models().mark(
      { program: CLAUDE, credential: home("one") },
      { kind: "signed-out" },
    );
    await models().moved(
      tendy("builder-1"),
      first,
      second,
      { kind: "left", refusal: { kind: "signed-out" } },
      null,
    );
    expect(models().land(tendy("builder-1"), second).until).toEqual({
      kind: "signIn",
      account: "one",
    });
  });
});

describe("the spent limit a Tendy's conversation shows", () => {
  const ONE = { program: CLAUDE, credential: home("one") };
  const spentWhy: ModelRefusal = {
    kind: "spent",
    window: WindowName.spelled("five_hour"),
    resets: "2026-01-05T11:00:00.000Z",
    reason: "out of extra usage",
  };

  test("is none before an account of its refused it", async () => {
    const { models } = await bench(standard());
    expect(models().limit(tendy("builder-1"), first)).toBeNull();
  });

  test("names the account, the limit's kind, when it frees and the program's reason, and is held while the Tendy stays on that account", async () => {
    const { models } = await bench(standard());
    await models().mark(ONE, spentWhy);
    models().refusedOn(tendy("builder-1"), ONE, spentWhy);
    expect([
      models().limit(tendy("builder-1"), first),
      models().limit(tendy("builder-2"), first),
    ]).toEqual([
      {
        kind: "spent",
        account: "one",
        limit: "five-hour window",
        frees: "2026-01-05T11:00:00.000Z",
        reason: "out of extra usage",
        then: {
          kind: "held",
          until: { kind: "at", at: "2026-01-05T11:00:00.000Z" },
        },
      },
      null,
    ]);
  });

  test("says where the Tendy moved once it runs on another account, by the model's label, or by the short name the composer shows when its program lists none", async () => {
    const movedTo = async (setup: Setup) => {
      const { models } = await bench(setup);
      await models().mark(ONE, spentAt("2026-01-05T11:00:00.000Z"));
      models().refusedOn(
        tendy("builder-1"),
        ONE,
        spentAt("2026-01-05T11:00:00.000Z"),
      );
      return models().limit(tendy("builder-1"), second);
    };
    const large = {
      id: ModelId.spelled("acme/large"),
      name: "Acme Large",
      efforts: [],
      defaultEffort: null,
      preferred: true,
      ...UNSAID,
    };
    expect(await movedTo(standard())).toEqual({
      kind: "spent",
      account: "one",
      limit: "five-hour window",
      frees: "2026-01-05T11:00:00.000Z",
      reason: null,
      then: { kind: "moved", to: "pi large" },
    });
    expect(
      await movedTo({
        ...standard(),
        listings: [{ program: PI, models: [large] }],
      }),
    ).toEqual({
      kind: "spent",
      account: "one",
      limit: "five-hour window",
      frees: "2026-01-05T11:00:00.000Z",
      reason: null,
      then: { kind: "moved", to: "pi Acme Large" },
    });
  });

  test("a later mark never borrows a weekly reason from an earlier refusal", async () => {
    const { models } = await bench(standard());
    const id = tendy("builder-1");
    const old = {
      ...spentWhy,
      reason: "You've hit your weekly limit",
      window: WindowName.spelled("usage"),
    };
    await models().mark(ONE, old);
    models().refusedOn(id, ONE, old);
    await models().mark(ONE, { ...old, reason: "Usage exhausted" });
    expect(models().limit(id, first)).toMatchObject({
      limit: "usage limit",
      reason: "Usage exhausted",
    });
  });

  test("a limit whose end Tend guessed frees at no time and is held with no reset time given", async () => {
    const { models } = await bench(standard());
    const one = { program: CLAUDE, credential: home("one") };
    await models().mark(one, spentAt(null));
    models().refusedOn(tendy("builder-1"), one, spentAt(null));
    expect([
      models().limit(tendy("builder-1"), first),
      models().land(tendy("builder-1"), first).until,
    ]).toMatchObject([
      { frees: null, then: { kind: "held", until: { kind: "checking" } } },
      { kind: "checking" },
    ]);
  });

  test("a limit with no known end frees at no time and is held with no reset time given, and an own sign-in is named by its program", async () => {
    const { models } = await bench(standard());
    const own = { program: CLAUDE, credential: { kind: "own" } as Credential };
    const spend: ModelRefusal = { kind: "spend-limit" };
    await models().mark(own, spend);
    models().refusedOn(tendy("builder-1"), own, spend);
    expect(
      models().limit(tendy("builder-1"), {
        ...first,
        credential: { kind: "own" },
      }),
    ).toEqual({
      kind: "spent",
      account: "claude-code",
      limit: "spend-limit limit",
      frees: null,
      reason: null,
      then: { kind: "held", until: { kind: "checking" } },
    });
  });

  test("is gone once the account frees, for a refusal that leaves no mark, for a sign-out, and when the Tendy is forgotten", async () => {
    const { models, fake } = await bench(standard());
    const shown = (refusal: ModelRefusal, name: string) => {
      models().refusedOn(tendy(name), ONE, refusal);
      return models().limit(tendy(name), first);
    };
    await models().mark(ONE, { kind: "signed-out" });
    const signedOut = shown({ kind: "signed-out" }, "builder-1");
    const overloaded = shown({ kind: "overloaded" }, "builder-2");
    await models().mark(ONE, spentAt("2026-01-05T11:00:00.000Z"));
    models().refusedOn(
      tendy("builder-3"),
      ONE,
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    await models().forget(tendy("builder-3"));
    const forgotten = models().limit(tendy("builder-3"), first);
    models().refusedOn(
      tendy("builder-4"),
      ONE,
      spentAt("2026-01-05T11:00:00.000Z"),
    );
    const before = models().limit(tendy("builder-4"), first)?.kind;
    fake.clock.advance(
      Date.parse("2026-01-05T11:00:00.000Z") - fake.clock.now(),
    );
    expect([
      signedOut,
      overloaded,
      forgotten,
      before,
      models().limit(tendy("builder-4"), first),
    ]).toEqual([null, null, null, "spent", null]);
  });
});

describe("forget", () => {
  test("drops a Tendy's pin, last retry decision and landing, on disk as in memory", async () => {
    const setup = standard();
    const { models, restart, writer } = await bench(setup);
    const builder = tendy("builder-1");
    const other = tendy("builder-2");
    await models().pin(
      builder,
      BUILDER,
      {
        kind: "choice",
        model: null,
        effort: null,
        lock: { account: accountOf(first), machine: "local", instance: null },
      },
      PERSON,
    );
    await models().pin(
      other,
      BUILDER,
      {
        kind: "choice",
        model: null,
        effort: null,
        lock: { account: accountOf(first), machine: "local", instance: null },
      },
      PERSON,
    );
    await models().retry(builder, { kind: "overloaded" }, 0);
    await models().moved(
      builder,
      first,
      second,
      { kind: "left", refusal: { kind: "overloaded" } },
      null,
    );
    const keys = writer().doc().keys().length;
    await models().forget(builder);
    expect(writer().doc().keys().length).toBe(keys - 1);
    await restart();
    expect(models().pinned(builder)).toBeNull();
    expect(models().lastRetry(builder)).toBeNull();
    expect(models().land(builder, first).reason).toBe("asAsked");
    expect(models().pinned(other)?.on).toEqual({
      kind: "choice",
      model: null,
      effort: null,
      lock: { account: accountOf(first), machine: "local", instance: null },
    });
  });
});

test("an agent can choose a release that only a gateway's regional listing serves, and it stays that release", async () => {
  const { m, id } = await providerBench();
  const options = m.options(GARDEN, id, BUILDER);
  const model = ModelId.spelled("claude-opus-4-6");
  const regional = ModelId.spelled("gateway/anthropic/us/claude-opus-4-6");
  const ask = (wanted: ModelId) =>
    selection(
      {
        kind: "select",
        duration: "turn",
        program: null,
        account: null,
        effort: null,
        model: wanted,
      },
      {
        ...options,
        machine: "local",
        catalog: { banned: [], entries: [] },
        current: null,
        custom: false,
        temporary: false,
        issue: null,
        providers: {
          ...options.providers,
          defaults: { model: null, effort: null, lock: null },
          catalog: options.providers.catalog.map((one) => ({
            ...one,
            offers: one.offers.map((offer) => ({ ...offer, id: regional })),
          })),
        },
      },
    );
  expect(ask(model)).toMatchObject({ model, lock: null });
  expect(ask(ModelId.spelled("claude-opus-4-5"))).toBeNull();
});

test("an agent can choose a listed primary during its limit when an approved backup is ready", async () => {
  const { m, id, model } = await providerBench();
  const info = m.options(GARDEN, id, BUILDER);
  const other = ModelId.spelled("claude-sonnet-5");
  const [own, key] = info.providers.catalog;
  const primary = { ...own!.offers[0]!, id: other, name: "Sonnet 5" };
  const routes = [own!, key!].map((c, i) => ({
    provider: c.id,
    model: i ? model : other,
    effort: null,
    nearest: false,
    family: false,
  }));
  const options = {
    ...info,
    machine: "local",
    current: null,
    custom: false,
    temporary: false,
    issue: null,
    catalog: { banned: [], entries: [] },
    providers: {
      ...info.providers,
      catalog: [{ ...own!, offers: [primary], reason: "Provider limit" }, key!],
    },
  };
  const pick = {
    kind: "select" as const,
    model: other,
    effort: null,
    program: null,
    account: null,
    duration: "turn" as const,
  };
  expect(selection(pick, options)).toBeNull();
  expect(
    selection({ kind: "select", duration: "turn", routes }, options),
  ).toEqual({ kind: "choice", routes });
});

test("an agent cannot substitute a different effort when no eligible provider offers the requested one", async () => {
  const { m, id, model } = await providerBench();
  const catalog = { banned: [], entries: [] };
  const v = {
    ...m.options(GARDEN, id, BUILDER),
    catalog,
    current: null,
    machine: "local",
    custom: false,
    temporary: false,
    issue: null,
  };
  expect(
    selection(
      {
        kind: "select",
        duration: "turn",
        program: null,
        account: null,
        effort: Effort.spelled("high"),
        model,
      },
      v,
    ),
  ).toBeNull();
});

test.each([
  {
    by: "program",
    program: CLAUDE,
    account: null,
    credential: { kind: "own" },
  },
  { by: "account", program: null, account: "one", credential: home("one") },
])(
  "a Gardener can pick by $by without naming a model",
  async ({ program, account, credential }) => {
    const setup = standard();
    setup.providers = {
      machine: "local",
      entries: (_, accounts) => [
        ...programConnections(
          CLAUDE,
          { kind: "one", billing: "subscription" },
          accounts,
          () => [],
        ),
        ...programConnections(
          PI,
          { kind: "one", billing: "managed" },
          accounts,
          () => [],
        ),
      ],
      defaults: () => [],
      families: () => [],
      matches: () => [],
    };
    const { models } = await bench(setup);
    const id = tendy("builder-1");
    const catalog = { entries: [], banned: [] };
    const options = {
      ...models().options(GARDEN, id, BUILDER),
      catalog,
      machine: "local",
      current: null,
      custom: false,
      temporary: false,
      issue: null,
    };
    const pick = {
      kind: "select" as const,
      duration: "turn" as const,
      program,
      account,
      model: null,
      effort: null,
    };
    expect(
      selection({ ...pick, effort: Effort.spelled("high") }, options),
    ).toBeNull();
    expect(
      selection({ ...pick, program: PI, account: null }, options),
    ).toBeNull();
    const chosen = selection(pick, options);
    expect(chosen).not.toBeNull();
    expect((await models().forTurn(id, BUILDER, chosen!, PERSON)).kind).toBe(
      "done",
    );
    expect(models().options(GARDEN, id, BUILDER).next).toEqual({
      program: CLAUDE,
      credential,
      model: null,
      effort: null,
    });
  },
);

test("a Gardener cannot recreate a provider lock belonging to a different machine", () => {
  const offer = {
    id: ModelId.spelled("claude-opus-4-6"),
    name: "Opus",
    efforts: [],
    preferred: true,
    defaultEffort: null,
    ...UNSAID,
  };
  const account = { program: CLAUDE, credential: { kind: "own" as const } };
  const pick = { model: offer.id, effort: null };
  const order = { models: [pick], accounts: [account] };
  const options = {
    machine: "local",
    approved: null,
    order,
    inherited: order,
    catalog: { entries: [], banned: [] },
    current: null,
    next: null,
    issue: null,
    custom: false,
    temporary: false,
    providers: {
      catalog: [
        {
          ...account,
          id: providerId("local", { account, instance: null }),
          reason: null,
          until: null,
          offers: [offer],
          billing: "subscription" as const,
          defaultAllowed: true,
          lockable: true,
          instance: null,
        },
      ],
      personal: null,

      matches: [],
      families: [],
      keys: [],
      source: "role" as const,
      defaults: {
        ...pick,
        lock: { machine: "remote", account, instance: null },
      },
    },
  };
  expect(
    selection(
      {
        kind: "select",
        duration: "turn",
        program: CLAUDE,
        account: "own",
        ...pick,
      },
      options,
    ),
  ).toBeNull();
});

const providerBench = async () => {
  const model = ModelId.spelled("claude-opus-4-6");
  const offer = {
    ...UNSAID,
    id: model,
    name: "Claude Opus 4.6",
    preferred: true,
    efforts: [],
    defaultEffort: null,
  };
  const key = { program: CLAUDE, credential: tag("api.eu") };
  const { models, fake, restart } = await bench({
    ...standard(),

    credentials: [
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
    ],
    providers: {
      machine: "local",
      entries: (_, accounts) =>
        programConnections(
          CLAUDE,
          { kind: "one", billing: "subscription" },
          accounts,
          () => [offer],
        ),
      defaults: () => [{ role: null, model, effort: null, lock: null }],
      families: () => [],
      matches: () => [],
    },
  });
  return {
    m: models(),
    id: tendy("builder-1"),
    model,
    key,
    clock: fake.clock,
    reopen: async () => {
      await restart();
      return models();
    },
  };
};

test("ordered choices survive restart and an authorized Tendy can replace a person's choice", async () => {
  const { m, id, model, reopen } = await providerBench();
  const [own, key] = m.options(GARDEN, id, BUILDER).providers.catalog;
  const routes = [key!, own!].map((c) => ({
    provider: c.id,
    model,
    effort: null,
    nearest: false,
    family: false,
  }));
  expect(
    (await m.pin(id, BUILDER, { kind: "choice", routes }, PERSON)).kind,
  ).toBe("done");
  const restored = await reopen();
  const info = restored.options(GARDEN, id, BUILDER);
  expect(info.providers.personal).toEqual({ routes });
  expect(info.next?.credential).toEqual(key!.credential);
  const by = { kind: "tendy" as const, tendy: GARDEN };
  expect(
    (
      await restored.pin(
        id,
        BUILDER,
        { kind: "choice", routes: [routes[1]!] },
        by,
      )
    ).kind,
  ).toBe("done");
  expect(restored.options(GARDEN, id, BUILDER).next?.credential).toEqual(
    own!.credential,
  );
  expect((await restored.unpin(id, BUILDER, by)).kind).toBe("done");
  expect(restored.options(GARDEN, id, BUILDER).providers.personal).toBeNull();
});
test("a transient failure stays skipped during redelivery but not the next turn", async () => {
  const { m, id, key } = await providerBench();
  const from = routeOf(m.resolveSpawn(GARDEN, BUILDER, null));
  expect(from.credential.kind).toBe("own");
  await m.retry(id, { kind: "overloaded" }, 0);
  const decision = m.decide(
    id,
    BUILDER,
    { route: from },
    { kind: "refused", refusal: { kind: "overloaded" } },
  );
  if (decision.kind !== "move") throw Error("Expected another provider");
  expect(decision.to).toMatchObject(key);
  await m.moved(id, from, decision.to, decision.why);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: decision.to,
  });
  await m.finishTurn(id);
  expect(m.providerStart(id, BUILDER)).toEqual({ kind: "route", route: from });
});
test("a transient refusal still has a wake when the next provider is signed out", async () => {
  const { m, id, key, clock } = await providerBench();
  const from = routeOf(m.resolveSpawn(GARDEN, BUILDER, null));
  const overload = { kind: "overloaded" as const };
  const retry = await m.retry(id, overload, 0);
  if (retry.kind !== "at") throw Error("Expected a timed retry");
  const decision = m.decide(
    id,
    BUILDER,
    { route: from },
    { kind: "refused", refusal: overload },
  );
  if (decision.kind !== "move") throw Error("Expected another provider");
  await m.moved(id, from, decision.to, decision.why);
  const refusal = { kind: "signed-out" as const };
  await m.mark(key, refusal);
  await m.retry(id, refusal, 1);
  const current = { route: decision.to };
  expect(
    m.decide(id, BUILDER, current, { kind: "refused", refusal }),
  ).toMatchObject({ kind: "hold", until: { at: retry.at } });
  clock.advance(15000);
  expect(m.decide(id, BUILDER, current, { kind: "wake" })).toMatchObject({
    kind: "move",
    to: from,
  });
});

test("a single route survives restart without falling back to a recreated provider of the same name", async () => {
  const { m, id, model, reopen } = await providerBench();
  const account = { program: CLAUDE, credential: home("office") };
  await m.addAccount(CLAUDE, account.credential);
  const provider = m
    .options(GARDEN, id, BUILDER)
    .providers.catalog.find((p) => sameModelAccount(p, account))!.id;
  const routes = [
    { provider, model, family: false, effort: null, nearest: false },
  ];
  expect(
    (await m.pin(id, BUILDER, { kind: "choice", routes }, PERSON)).kind,
  ).toBe("done");
  expect(m.options(GARDEN, id, BUILDER).next).toMatchObject(account);
  await m.removeAccount(account);
  expect(m.options(GARDEN, id, BUILDER).next).toBeNull();
  await m.addAccount(CLAUDE, account.credential);
  const restored = await reopen();
  const options = restored.options(GARDEN, id, BUILDER);
  expect(
    options.providers.catalog.find((p) => sameModelAccount(p, account))!.id,
  ).not.toBe(provider);
  expect(options.providers.personal).toEqual({ routes });
  expect(options.next).toBeNull();
  expect(restored.providerStart(id, BUILDER).kind).toBe("refused");
});

const replacedSignIn = async () => {
  const { m, id, model } = await providerBench();
  const credential = home("office");
  const account = { program: CLAUDE, credential };
  await m.addAccount(CLAUDE, credential);
  const instance =
    m.accounts().find((a) => sameAccount(a.account, account))?.instance ?? null;
  const lock = { machine: "local", account, instance };
  expect(
    (
      await m.pin(
        id,
        BUILDER,
        { kind: "choice", model, effort: null, lock },
        PERSON,
      )
    ).kind,
  ).toBe("done");
  expect(m.providerStart(id, BUILDER)).toMatchObject({
    kind: "route",
    route: account,
  });
  const current = routeOf(m.providerStart(id, BUILDER)!);
  await m.removeAccount(account);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  await m.addAccount(CLAUDE, credential);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  const replacement = m
    .accounts()
    .find((a) => sameAccount(a.account, account))!.instance!;
  expect(
    (
      await m.pin(
        id,
        BUILDER,
        {
          kind: "choice",
          model,
          effort: null,
          lock: { ...lock, instance: replacement },
        },
        PERSON,
      )
    ).kind,
  ).toBe("done");
  return {
    m,
    id,
    retired: current,
    replacement: routeOf(m.providerStart(id, BUILDER)!),
  };
};

test("recreating a removed sign-in with the same name does not revive its old lock", async () => {
  const { m, id, retired } = await replacedSignIn();
  expect(
    m.decide(id, BUILDER, { route: retired }, { kind: "pinned" }),
  ).toMatchObject({ kind: "move", freshSession: true });
});

test("a retired sign-in's late refusal cannot block its replacement", async () => {
  const { m, id, retired, replacement } = await replacedSignIn();
  const refusal = spentAt(null);
  await m.mark(accountOf(retired), refusal);
  m.refusedOn(id, accountOf(retired), refusal);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: replacement,
  });
  await m.mark(accountOf(replacement), refusal);
  expect(m.limit(id, replacement)).toBeNull();
});

test("a retired sign-in cannot clear its replacement's quota", async () => {
  const { m, id, retired, replacement } = await replacedSignIn();
  const current = accountOf(replacement);
  await m.mark(current, spentAt(null));
  const limits = m.turnLimits();
  const allowed = {
    kind: "limit-allowed" as const,
    window: WindowName.spelled("five_hour"),
    resets: null,
  };
  expect(await limits.answered(accountOf(retired))).toBe(false);
  expect(await limits.allowed(accountOf(retired), allowed)).toBe(false);
  expect(m.providerStart(id, BUILDER)?.kind).toBe("refused");
  expect(await limits.allowed(current, allowed)).toBe(true);
  expect(m.providerStart(id, BUILDER)).toEqual({
    kind: "route",
    route: replacement,
  });
});

test("work that waits after an update says one choice frees it, and a lock on another machine names both machines", async () => {
  let defaults: readonly ModelDefault[] = [{ ...AWAITS_A_CHOICE, role: null }];
  const b = await bench({
    ...standard(),
    providers: providersOn([CLAUDE], () => defaults),
  });
  const id = TendyId.spelled("t-waiting");
  const why = () => {
    const start = b.models().providerStart(id, BUILDER);
    return start?.kind === "refused" ? start.refusal.why : start?.kind;
  };
  expect(why()).toBe(
    "An update replaced your provider order, so work waits until you choose a model. Choose one under Programs and models in Settings. At Home it covers every garden.",
  );
  defaults = [
    {
      role: null,
      model: null,
      effort: null,
      lock: {
        machine: "devbox",
        instance: null,
        account: {
          program: ProgramName.spelled(CLAUDE),
          credential: { kind: "own" },
        },
      },
    },
  ];
  expect(why()).toBe(
    "This work is locked to a provider on devbox, and this Tendy runs on birchwood. No other provider will be used. Change it under Programs and models in Settings.",
  );
  await b.writer().close();
});

test("only steering the same unlocked program default survives learning its sign-in mid-turn", async () => {
  const id = tendy("builder-1");
  const defaults: ModelDefault[] = [];
  const offers = [
    {
      ...UNSAID,
      id: ModelId.spelled("acme/large"),
      name: "Large",
      preferred: true,
      efforts: [],
      defaultEffort: null,
    },
  ];
  const { models } = await bench({
    ...standard(),
    credentials: [],
    providers: {
      machine: "local",
      defaults: () => defaults,
      families: () => [],
      matches: () => [],
      entries: () =>
        programConnections(
          PI,
          { kind: "many", how: () => "unknown" },
          [],
          () => offers,
        ),
    },
  });
  const m = models();
  const previous = route(PI, { kind: "own" }, null);
  const current = routeOf(m.providerStart(id, BUILDER));
  expect(current.credential).toEqual(tag("signin.acme"));
  const steer = (on: Route) => m.canDeliver(id, BUILDER, on, true);
  expect(steer(previous)).toBe(true);
  expect(m.canDeliver(id, BUILDER, previous, false)).toBe(false);
  expect(steer(route(PI, tag("signin.other"), null))).toBe(false);
  expect(steer(route(PI, tag("api.other"), null))).toBe(false);
  expect(steer(route(CLAUDE, { kind: "own" }, null))).toBe(false);
  defaults.push({
    role: null,
    model: null,
    effort: null,
    lock: {
      machine: "local",
      account: accountOf(current),
      instance: null,
    },
  });
  expect(steer(previous)).toBe(false);
  expect(steer(current)).toBe(true);
  await m.mark(accountOf(current), { kind: "signed-out" });
  expect(steer(current)).toBe(false);
});
