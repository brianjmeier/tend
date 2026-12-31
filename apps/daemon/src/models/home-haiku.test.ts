import { describe, expect, test } from "bun:test";
import {
  EMPTY_PROVIDER_CHOICE,
  providerId,
  ModelId,
  ProgramName,
  TendyId,
  type ProviderChoice,
  type ModelProvider,
  type ProviderLock,
  type Answer,
} from "../../../../packages/protocol/src/index";
import { UNSAID } from "../../../../packages/programs/src/models";
import { done, refused } from "../../../../packages/tend/src/answers";
import { homeOnHaiku } from "./home-haiku";
const HOME = TendyId.spelled("t-home");
const CLAUDE = ProgramName.spelled("claude-code");
const HAIKU = ModelId.spelled("claude-haiku-4-5");
const own = { program: CLAUDE, credential: { kind: "own" as const } };
const subscription: ModelProvider = {
  reason: null,
  until: null,
  ...own,
  id: providerId("local", { account: own, instance: null }),
  billing: "subscription",
  lockable: true,
  instance: null,
  defaultAllowed: true,
  offers: [
    {
      ...UNSAID,
      id: ModelId.spelled("haiku"),
      name: "Claude Haiku 4.5",
      efforts: [],
      preferred: true,
      defaultEffort: null,
    },
  ],
};
const lock: ProviderLock = {
  machine: "local",
  account: { program: CLAUDE, credential: { kind: "tag", name: "eu" } },
  instance: null,
};
const key: ModelProvider = {
  ...subscription,
  ...lock.account,
  id: providerId(lock.machine, lock),
  billing: "key",
  offers: [{ ...subscription.offers[0]!, id: HAIKU }],
};
function setUp({
  home = HOME,
  takesOff = done("unpinned", "claude-code"),
  catalog = [subscription, key],
  personal = null,
  inherited = null,
}: {
  home?: TendyId | null;
  takesOff?: Answer;
  catalog?: ModelProvider[];
  personal?: ProviderLock | null;
  inherited?: ProviderLock | null;
} = {}) {
  const laid: ProviderChoice[] = [];
  let on = false;
  const haiku = homeOnHaiku({
    home: () => home,
    here: () => "devbox",
    catalog: () => ({
      claude: (program) => program === CLAUDE,
      providers: {
        catalog,
        personal: personal
          ? { ...EMPTY_PROVIDER_CHOICE, lock: personal }
          : null,
        defaults: { ...EMPTY_PROVIDER_CHOICE, lock: inherited },
        source: "home",
        families: [],
        matches: [],
        keys: [],
      },
    }),
    laidOver: () => on,
    layOver: async (_, choice) => {
      laid.push(choice);
      on = true;
      return done("pinned", "haiku");
    },
    takeOff: async () => {
      if (takesOff.kind === "done") on = false;
      return takesOff;
    },
  });
  return { haiku, laid };
}

const why = (answer: Answer): string | null =>
  answer.kind === "refused" ? answer.refusal.why : null;

describe("Home on Haiku", () => {
  test("is off until the person turns it on, and off again gives back what Home had", async () => {
    const { haiku, laid } = setUp();
    const before = haiku.seen();
    const put = await haiku.put(true);
    const during = haiku.seen();
    const back = await haiku.put(false);
    expect([before, put.kind, during, back.kind, haiku.seen(), laid]).toEqual([
      { on: false, why: null },
      "done",
      { on: true, why: null },
      "done",
      { on: false, why: null },
      [{ model: HAIKU, effort: null, lock: null }],
    ]);
  });

  test("pressed to where it already is, it does nothing and says so", async () => {
    const { haiku, laid } = setUp();
    const off = await haiku.put(false);
    await haiku.put(true);
    const again = await haiku.put(true);
    expect([off.kind, again.kind, laid.length]).toEqual(["done", "done", 1]);
  });

  test("even when only the key offers Haiku the overlay preserves automatic return", async () => {
    const { haiku, laid } = setUp({
      catalog: [{ ...subscription, offers: [] }, key],
    });
    expect((await haiku.put(true)).kind).toBe("done");
    expect(laid).toEqual([{ model: HAIKU, effort: null, lock: null }]);
  });
  test("a personal lock stays personal and a shared lock stays shared", async () => {
    for (const personal of [lock, null]) {
      const { haiku, laid } = setUp({
        personal,
        inherited: personal ? null : lock,
      });
      await haiku.put(true);
      expect(laid).toEqual([{ model: HAIKU, effort: null, lock: personal }]);
    }
  });
  test("a deleted locked provider, a failed catalog or a missing program never substitutes another sign-in", async () => {
    const cases = [
      setUp({ personal: lock, catalog: [subscription] }),
      setUp({
        inherited: lock,
        catalog: [subscription, { ...key, offers: [] }],
      }),
      setUp({ catalog: [{ ...subscription, offers: [] }] }),
      setUp({ catalog: [] }),
    ];
    for (const { haiku, laid } of cases) {
      const reason = haiku.seen().why;
      expect(reason).toBeTruthy();
      expect(why(await haiku.put(true))).toEqual(reason);
      expect(laid).toEqual([]);
    }
  });
  test("uses the exact release offered by a locked provider", async () => {
    const snapshot = ModelId.spelled("claude-haiku-4-5-20251001");
    const { haiku, laid } = setUp({
      personal: lock,
      catalog: [
        subscription,
        { ...key, offers: [{ ...key.offers[0]!, id: snapshot }] },
      ],
    });
    await haiku.put(true);
    expect(laid).toEqual([{ model: snapshot, effort: null, lock }]);
  });
  test("what Home had that can no longer be used keeps it on Haiku and says why", async () => {
    const { haiku } = setUp({
      takesOff: refused("invalid", "Picking pi was refused: pi is turned off."),
    });
    await haiku.put(true);
    expect([why(await haiku.put(false)), haiku.seen().on]).toEqual([
      "Home stays on Haiku, as what it ran on before cannot be used. Picking pi was refused: pi is turned off. Pick another model in Home's chat instead.",
      true,
    ]);
  });

  test("before there is a Home here, it is off and refuses", async () => {
    const { haiku } = setUp({ home: null });
    expect([haiku.seen().on, (await haiku.put(true)).kind]).toEqual([
      false,
      "refused",
    ]);
  });
});
