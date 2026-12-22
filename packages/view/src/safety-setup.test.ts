import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  type Json,
  type Picked,
} from "../../protocol/src/index";
import { laddersFor } from "./set-up";
import { reviewerLadders, reviewerServed } from "./safety-setup";

const PICKED: Picked = {
  program: ProgramName.spelled("pi"),
  credential: { kind: "own" },
  model: ModelId.spelled("fern-large"),
  effort: null,
};

const REVIEWER_MAPS = [
  {
    kind: "accounts",
    name: "safety-reviewer",
    applies: { kind: "roles", roles: ["safety-reviewer"] },
    start: "account-1",
    cards: [
      {
        id: "account-1",
        program: "pi",
        credential: { kind: "own" },
        serves: [{ kind: "model", model: "fern-large" }],
        restore: true,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
  {
    kind: "models",
    name: "safety-reviewer",
    applies: { kind: "roles", roles: ["safety-reviewer"] },
    start: "model-1",
    cards: [
      {
        id: "model-1",
        target: { kind: "model", model: "fern-large" },
        effort: null,
        at: { x: 0, y: 0 },
      },
    ],
    lines: [],
  },
];

describe("what the Safety step writes so a reviewer can start", () => {
  test("with no fallback pool kept, a map for the role safety-reviewer alone, on the program and model picked", () => {
    expect(reviewerLadders([], PICKED)).toEqual(REVIEWER_MAPS);
    expect(reviewerLadders(null, PICKED)).toEqual(REVIEWER_MAPS);
  });

  test("beside a fallback pool kept, a pool for the role safety-reviewer alone, on the program and model picked", () => {
    const main = laddersFor([], "pi") as readonly Json[];
    const pool = {
      kind: "fallbacks",
      name: "safety-reviewer",
      applies: { kind: "roles", roles: ["safety-reviewer"] },
      accounts: [{ program: "pi", credential: { kind: "own" } }],
      models: [
        { target: { kind: "model", model: "fern-large" }, effort: null },
      ],
    };
    expect(reviewerLadders(main, PICKED)).toEqual([...main, pool]);
    expect(
      reviewerLadders(
        reviewerLadders(main, {
          ...PICKED,
          model: ModelId.spelled("fern-small"),
        }),
        PICKED,
      ),
    ).toEqual([...main, pool]);
  });

  test("picked again, it takes the place of the reviewer's map kept before", () => {
    const earlier = reviewerLadders([], {
      ...PICKED,
      model: ModelId.spelled("fern-small"),
    }) as readonly Json[];
    expect(reviewerLadders(earlier, PICKED)).toEqual(REVIEWER_MAPS);
  });
});

describe("whether anything is left for the reviewer to run on", () => {
  const HOME = "t-juniper";
  const MOSS = "t-moss";
  const account = { program: "pi", credential: { kind: "own" } };
  const pool = (applies: Json, accounts: readonly Json[]): Json => ({
    kind: "fallbacks",
    name: "Pool",
    applies,
    accounts,
    models: [],
  });

  test("an accounts pool or map serves the reviewer where it applies to everything, names the reviewer's role, or names the garden or one it grows in", () => {
    expect([
      reviewerServed(REVIEWER_MAPS, [HOME]),
      reviewerServed([pool({ kind: "everything" }, [account])], [HOME]),
      reviewerServed(
        [pool({ kind: "roles", roles: ["safety-reviewer"] }, [account])],
        [HOME],
      ),
      reviewerServed(
        [pool({ kind: "gardens", gardens: [HOME] }, [account])],
        [MOSS, HOME],
      ),
    ]).toEqual([true, true, true, true]);
  });

  test("nothing serves it from another role's or garden's pool, a pool with no account, a models map alone, or an empty list", () => {
    expect([
      reviewerServed(
        [pool({ kind: "roles", roles: ["builder"] }, [account])],
        [HOME],
      ),
      reviewerServed(
        [pool({ kind: "gardens", gardens: [MOSS] }, [account])],
        [HOME],
      ),
      reviewerServed([pool({ kind: "everything" }, [])], [HOME]),
      reviewerServed(REVIEWER_MAPS.slice(1), [HOME]),
      reviewerServed([], [HOME]),
      reviewerServed(null, [HOME]),
    ]).toEqual([false, false, false, false, false, false]);
  });
});
