import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import { memoryStore, type MemoryStore, type Seed } from "tend/testing";

import type { Setting } from "./blocks";
import { commitWaits, NO_FAR, waitsIn } from "./depends";
import { blocksEdited } from "./landing";
import { EMPTY, keyOf, NOT_BLOCKED } from "./record";

const memory = (
  seed: Seed,
): {
  readonly tend: { readonly store: MemoryStore };
  readonly values: MemoryStore["values"];
} => {
  const store = memoryStore(seed, () => false);
  return { tend: { store }, values: store.values };
};

const R1 = { owner: "o", repo: "r", number: 1 };
const R2 = { owner: "o", repo: "r", number: 2 };
const S1 = { owner: "o", repo: "s", number: 1 };

const FERN: Setting = {
  by: "tendy:t-fern",
  person: false,
  tender: true,
  at: 20,
  names: (hand) => hand,
};

const waitingOn = (
  pr: number,
  extra: { readonly [field: string]: Json },
): Json =>
  ({
    ...EMPTY,
    blocked: {
      ...NOT_BLOCKED,
      blocks: [
        { block: { kind: "pr", pr }, by: "tendy:t-fern", at: 10, ...extra },
      ],
      unmet: [{ kind: "pr", pr }],
    },
  }) as unknown as Json;

describe("the waits a commit sees", () => {
  test("waits of another repository with the same numbers never join this repository's graph", async () => {
    const { tend } = memory({
      [keyOf(R2)]: waitingOn(1, { reason: "set" }),
      [keyOf(S1)]: waitingOn(2, { reason: "set" }),
    });
    const seen: string[] = [];
    await commitWaits(tend, R1, (repo) => {
      seen.push(
        ...waitsIn(repo).map(
          (one) =>
            `${one.waits.repo}#${one.waits.number}→${one.on.repo}#${one.on.number}`,
        ),
      );
      return {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: "only looking",
      };
    });
    expect(seen).toEqual(["r#2→r#1"]);
  });

  test("a record of this repository that does not read stops a new wait between pull requests, and the record is left as it was", async () => {
    const { tend, values } = memory({ [keyOf(R2)]: { garbled: true } });
    const answer = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "add", block: { kind: "pr", pr: 3 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([answer.kind, values.get(keyOf(R2)), values.has(keyOf(R1))]).toEqual(
      ["refused", { garbled: true }, false],
    );
  });
});

describe("waits kept by older versions beside this one's", () => {
  const R3 = { owner: "o", repo: "r", number: 3 };
  const current = (pr: number): Json =>
    ({
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [
          {
            block: { kind: "pr", pr },
            reasons: [{ kind: "hand", by: "person", at: 5 }],
          },
        ],
        unmet: [{ kind: "pr", pr }],
      },
    }) as unknown as Json;

  test("a 0.0.7 wait, one of this branch and one of this version in one repository read together: an unrelated wait is added, and a loop through the old one is still refused", async () => {
    const { tend } = memory({
      [keyOf(R1)]: waitingOn(2, {}),
      [keyOf(R2)]: waitingOn(3, { reason: "drawn" }),
      [keyOf(S1)]: current(9),
    });
    const unrelated = await commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "add", block: { kind: "pr", pr: 9 } },
        FERN,
        NO_FAR,
      ),
    );
    const loop = await commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "add", block: { kind: "pr", pr: 1 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([
      unrelated.kind,
      loop.kind === "refused" ? loop.why : loop.kind,
    ]).toEqual([
      "committed",
      "o/r#3 cannot wait for o/r#1: o/r#1 waits for o/r#2, which waits for o/r#3, so that would close a loop",
    ]);
  });

  test("a 0.0.7 wait is lifted by whoever tends its pull request and stays for another Tendy", async () => {
    const { tend } = memory({ [keyOf(R1)]: waitingOn(2, {}) });
    const moss = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "remove", block: { kind: "pr", pr: 2 } },
        { ...FERN, by: "tendy:t-moss", tender: false },
        NO_FAR,
      ),
    );
    const fern = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "remove", block: { kind: "pr", pr: 2 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([moss.kind === "refused" ? moss.why : moss.kind, fern.kind]).toEqual(
      [
        'only the person, the Tendy that tends it or the one at the head of its garden lifts "#2"',
        "committed",
      ],
    );
  });
});

describe("what one commit reads at scale", () => {
  const PULLS = 2_000;
  const OTHER = 1_000;
  const pull = (repo: string, number: number) => ({ owner: "o", repo, number });
  const scaled = () => {
    const seed: { [key: string]: Json } = {};
    for (let n = 1; n <= PULLS; n += 1)
      seed[keyOf(pull("r", n))] =
        n % 2 === 0
          ? waitingOn(n - 1, { reason: "set" })
          : (EMPTY as unknown as Json);
    for (let n = 1; n <= OTHER; n += 1)
      seed[keyOf(pull("s", n))] = waitingOn(n + 1, { reason: "set" });
    return memoryStore(seed, () => false);
  };

  test("a new wait in a repository of 2,000 kept pull requests, beside 1,000 of another, scans the keys once and reads each record of its repository once", async () => {
    const store = scaled();
    const added = await commitWaits({ store }, pull("r", 1), (repo) =>
      blocksEdited(
        repo,
        pull("r", 1),
        { kind: "add", block: { kind: "pr", pr: 3 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([added.kind, store.reads(), store.commits()]).toEqual([
      "committed",
      { gets: PULLS, scans: 1 },
      1,
    ]);
  });
});
