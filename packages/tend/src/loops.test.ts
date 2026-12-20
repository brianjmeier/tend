import { describe, expect, test } from "bun:test";

import { loopThrough, loopWords, type WaitsFor } from "./loops";

const itself = (one: string): string => one;

const waits = (
  pairs: readonly (readonly [string, string])[],
): readonly WaitsFor<string>[] =>
  pairs.map(([one, on]) => ({ waits: one, on }));

const refusal = (
  edges: readonly WaitsFor<string>[],
  added: WaitsFor<string>,
): string | null => {
  const path = loopThrough(edges, added, itself);
  return path === null ? null : loopWords(added, path, itself);
};

describe("a wait that would close a loop is named with the path it closes", () => {
  test("waiting on itself, on what already waits for it, and round a longer loop, each name the path; an unrelated or a downstream wait closes none", () => {
    const chain = waits([
      ["B", "A"],
      ["C", "B"],
    ]);
    expect([
      refusal([], { waits: "A", on: "A" }),
      refusal(chain, { waits: "A", on: "B" }),
      refusal(chain, { waits: "A", on: "C" }),
      refusal(chain, { waits: "D", on: "C" }),
      refusal(chain, { waits: "C", on: "A" }),
    ]).toEqual([
      "A cannot wait for itself",
      "A cannot wait for B: B already waits for A, so that would close a loop",
      "A cannot wait for C: C waits for B, which waits for A, so that would close a loop",
      null,
      null,
    ]);
  });

  test("keys decide sameness, so two things that only print alike never join, and a ring of a thousand ends without walking it twice", () => {
    const named = (one: {
      readonly repo: string;
      readonly n: number;
    }): string => `#${one.n}`;
    const key = (one: { readonly repo: string; readonly n: number }): string =>
      `${one.repo}#${one.n}`;
    const other = [{ waits: { repo: "b", n: 2 }, on: { repo: "b", n: 1 } }];
    const ring = Array.from({ length: 1_000 }, (_, n) => ({
      waits: `${n + 1}`,
      on: `${n}`,
    }));
    const branching = Array.from({ length: 1_000 }, (_, n) => [
      { waits: "hub", on: `${n}` },
      { waits: `${n}`, on: "hub" },
    ]).flat();
    expect([
      loopThrough(
        other,
        { waits: { repo: "a", n: 1 }, on: { repo: "a", n: 2 } },
        key,
      ),
      loopThrough(ring, { waits: "0", on: "1000" }, itself)?.length,
      loopThrough(branching, { waits: "x", on: "hub" }, itself),
      named({ repo: "a", n: 1 }),
    ]).toEqual([null, 1_001, null, "#1"]);
  });
});
