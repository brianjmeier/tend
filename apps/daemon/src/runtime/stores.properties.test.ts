import { describe, expect, test } from "bun:test";

import type { Random } from "../../../../packages/world/src/index";
import { seededRandom } from "../../../../packages/world/src/fake";
import { partKeyIn, unsegment } from "./stores";

const CASES = 20_000;
const SEED = 20261204n;

type Draw = {
  readonly below: (n: number) => number;
  readonly pick: <T>(from: readonly T[]) => T;
  readonly coin: () => boolean;
};

const drawing = (random: Random): Draw => {
  const below = (n: number): number => {
    const bytes = new Uint8Array(4);
    random.fill(bytes);
    return new DataView(bytes.buffer).getUint32(0, true) % n;
  };
  return {
    below,
    pick: (from) => from[below(from.length)]!,
    coin: () => below(2) === 0,
  };
};

const PIECES = [
  "a",
  "z",
  "0",
  "9",
  ".",
  "..",
  "-",
  "_",
  "x",
  "x.",
  "x.0",
  "/",
  " ",
  "A",
  "é",
  "😀",
  "\ud800",
  "\udbff",
  "\udc00",
  "\udfff",
  "�",
] as const;

const keyDrawn = (draw: Draw): string =>
  Array.from({ length: draw.below(6) }, () => draw.pick(PIECES)).join("");

const keys = (() => {
  const draw = drawing(seededRandom(SEED));
  return [...new Set(Array.from({ length: CASES }, () => keyDrawn(draw)))];
})();

const spelled = (key: string): string => {
  const part = partKeyIn([key]);
  if (part === null) throw new Error(`${JSON.stringify(key)} has no part key`);
  return part;
};

const escaped = (key: string): string => JSON.stringify(key);

describe("a store's key, spelled as a part of the state document, over drawn keys", () => {
  test("every drawn key is spelled as one segment of a part key", () => {
    expect(
      keys
        .filter(
          (key) => partKeyIn([key]) === null || spelled(key).includes("/"),
        )
        .map(escaped)
        .slice(0, 8),
    ).toEqual([]);
  });

  test("a key's spelling read back is the key", () => {
    expect(
      keys
        .filter((key) => unsegment(spelled(key)) !== key)
        .map(escaped)
        .slice(0, 8),
    ).toEqual([]);
  });

  test("two keys never share a spelling, so they never share a part", () => {
    const seen = new Map<string, string>();
    const shared = keys.flatMap((key) => {
      const part = spelled(key);
      const before = seen.get(part);
      seen.set(part, key);
      return before === undefined ? [] : [[escaped(before), escaped(key)]];
    });
    expect(shared.slice(0, 8)).toEqual([]);
  });

  test("a scope and a key are spelled segment by segment, so a slash in a key never makes another scope", () => {
    const draw = drawing(seededRandom(SEED + 1n));
    const pairs = Array.from(
      { length: 2_000 },
      () => [keyDrawn(draw), keyDrawn(draw)] as const,
    );
    expect(
      pairs
        .filter(
          ([scope, key]) =>
            partKeyIn([scope, key])
              ?.split("/")
              .map(unsegment)
              .join("\u0000") !== `${scope}\u0000${key}`,
        )
        .map(([scope, key]) => [escaped(scope), escaped(key)])
        .slice(0, 8),
    ).toEqual([]);
  });
});
