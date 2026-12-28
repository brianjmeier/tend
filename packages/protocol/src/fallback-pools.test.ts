import { describe, expect, test } from "bun:test";
import {
  accountCardWords,
  decodeWith,
  duplicatePool,
  Effort,
  fallbackPoolCodec,
  keptPoolsOf,
  LadderName,
  ModelId,
  pairOfChain,
  pickedCredential,
  poolAppliesClash,
  poolsOfKept,
  ProgramName,
  REST,
  RoleId,
  sameCredential,
  type FallbackPool,
  type PickedCredential,
  type RouteOf,
} from "./index";

const sameRoute = (
  a: RouteOf<PickedCredential>,
  b: RouteOf<PickedCredential>,
): boolean =>
  a.program === b.program &&
  sameCredential(a.credential, b.credential) &&
  a.model === b.model &&
  a.effort === b.effort;

const codec = fallbackPoolCodec(pickedCredential, sameRoute, (step) =>
  accountCardWords(step, step.program),
);
const keptPools = keptPoolsOf(pickedCredential, sameRoute, String);

const CLAUDE = ProgramName.spelled("claude-code");
const PI = ProgramName.spelled("pi");
const OPUS = ModelId.spelled("opus");
const SONNET = ModelId.spelled("sonnet");

describe("fallbackPoolCodec", () => {
  test("decodes a bare-bones pool and tolerates legacy PR #48 switches/serves fields", () => {
    const bare = decodeWith(codec, {
      kind: "fallbacks",
      name: "Default",
      applies: { kind: "everything" },
      accounts: [
        { program: "claude-code", credential: { kind: "home", name: "work" } },
        { program: "pi", credential: { kind: "tag", name: "api-key" } },
      ],
      models: [{ target: { kind: "model", model: "opus" }, effort: "high" }],
    });
    expect(bare.kind).toBe("decoded");

    const withPr48Fields = decodeWith(codec, {
      kind: "fallbacks",
      name: "Default",
      applies: { kind: "everything" },
      accounts: [
        {
          program: "claude-code",
          credential: { kind: "own" },
          serves: { kind: "listed" },
        },
      ],
      models: [],
      comeBack: true,
      nearlySpent: "stay",
    });
    expect(withPr48Fields).toEqual({
      kind: "decoded",
      value: {
        kind: "fallbacks",
        name: LadderName.spelled("Default"),
        applies: { kind: "everything" },
        accounts: [{ program: CLAUDE, credential: { kind: "own" } }],
        models: [],
      },
    });
  });

  test("refuses duplicate accounts or duplicate models in one pool", () => {
    const dupAccount = decodeWith(codec, {
      kind: "fallbacks",
      name: "Default",
      applies: { kind: "everything" },
      accounts: [
        { program: "claude-code", credential: { kind: "own" } },
        { program: "claude-code", credential: { kind: "own" } },
      ],
      models: [],
    });
    expect(dupAccount.kind).toBe("refused");

    const dupModel = decodeWith(codec, {
      kind: "fallbacks",
      name: "Default",
      applies: { kind: "everything" },
      accounts: [],
      models: [
        { target: { kind: "model", model: "opus" }, effort: null },
        { target: { kind: "model", model: "opus" }, effort: null },
      ],
    });
    expect(dupModel.kind).toBe("refused");
  });
});

describe("poolsOfKept & keptPoolsOf", () => {
  test("reads legacy Accounts+Models maps into a single ordered FallbackPool", () => {
    const maps = pairOfChain(
      LadderName.spelled("main"),
      [
        {
          program: CLAUDE,
          credential: { kind: "home", name: "work" },
          model: OPUS,
          effort: Effort.spelled("high"),
        },
        {
          program: PI,
          credential: { kind: "tag", name: "spare" },
          model: SONNET,
          effort: null,
        },
      ],
      [REST],
      sameRoute,
    );
    const pools = poolsOfKept(maps);
    expect(pools).toEqual([
      {
        kind: "fallbacks",
        name: LadderName.spelled("main"),
        applies: { kind: "everything" },
        accounts: [
          { program: CLAUDE, credential: { kind: "home", name: "work" } },
          { program: PI, credential: { kind: "tag", name: "spare" } },
        ],
        models: [
          {
            target: { kind: "model", model: OPUS },
            effort: Effort.spelled("high"),
          },
          { target: { kind: "model", model: SONNET }, effort: null },
        ],
      },
    ]);
  });

  test("detects duplicate pool names and applies clashes", () => {
    const a: FallbackPool<PickedCredential> = {
      kind: "fallbacks",
      name: LadderName.spelled("Default"),
      applies: { kind: "everything" },
      accounts: [{ program: CLAUDE, credential: { kind: "own" } }],
      models: [],
    };
    const b: FallbackPool<PickedCredential> = {
      kind: "fallbacks",
      name: LadderName.spelled("API"),
      applies: { kind: "everything" },
      accounts: [{ program: PI, credential: { kind: "own" } }],
      models: [],
    };
    expect(
      duplicatePool([a], [{ ...b, name: LadderName.spelled("De fault") }]),
    ).not.toBeNull();
    expect(
      poolAppliesClash([a, b], { role: String, garden: String }),
    ).not.toBeNull();
    expect(
      poolAppliesClash(
        [
          a,
          {
            ...b,
            applies: { kind: "roles", roles: [RoleId.spelled("builder")] },
          },
        ],
        { role: String, garden: String },
      ),
    ).toBeNull();
  });

  test("keptPoolsOf reads old lists and new ones in the order they are kept", () => {
    const api = {
      kind: "fallbacks",
      name: "API",
      applies: { kind: "roles", roles: ["safety"] },
      accounts: [{ program: "pi", credential: { kind: "tag", name: "us" } }],
      models: [],
    };
    const main = {
      name: "main",
      rungs: [
        {
          program: "claude-code",
          credential: { kind: "own" },
          model: "opus",
          effort: null,
        },
      ],
      onWarning: "stay",
      returnOnReset: true,
      onRefusal: null,
      serves: ["rest"],
    };
    const named = (items: readonly unknown[]) => {
      const decoded = keptPools(items);
      return decoded.kind === "decoded"
        ? decoded.value.map((one) => String(one.name))
        : decoded.why;
    };
    expect([named([api, main]), named([main, api])]).toEqual([
      ["API", "main"],
      ["main", "API"],
    ]);
  });

  test("an Accounts map and a Models map of one name that serve different roles stay two, each serving what it did", () => {
    const [accounts, models] = pairOfChain(
      LadderName.spelled("main"),
      [
        {
          program: CLAUDE,
          credential: { kind: "own" },
          model: OPUS,
          effort: null,
        },
      ],
      [REST],
      sameRoute,
    );
    const roles = [RoleId.spelled("builder")];
    expect(
      poolsOfKept([
        accounts!,
        { ...models!, applies: { kind: "roles", roles } },
      ]).map((one) => [
        String(one.name),
        one.applies.kind,
        one.accounts.length,
        one.models.length,
      ]),
    ).toEqual([
      ["main", "everything", 1, 0],
      ["main models", "roles", 0, 1],
    ]);
  });
});
