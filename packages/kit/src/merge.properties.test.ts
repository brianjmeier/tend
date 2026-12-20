import { describe, expect, test } from "bun:test";

import type { Merged } from "../../tend/src/describe";
import { seededRandom } from "../../world/src/fake";
import type { Random } from "../../world/src/index";
import { merged } from "./merge";

const CASES = 400;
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

const NAMES = ["root", "a", "b", "c", "d"] as const;
const WORDS = ["The kitchen", "Lids are tight", "Ship it", "é 😀"] as const;

const refsAfter = (draw: Draw, name: string): string => {
  const later = NAMES.slice(NAMES.indexOf(name as (typeof NAMES)[number]) + 1);
  return later.filter(() => draw.coin()).join(", ");
};

const statementDrawn = (draw: Draw, name: string): string => {
  const roll = draw.below(name === "root" ? 2 : 5);
  if (roll === 0) return `${name} = Stack("stack", [${refsAfter(draw, name)}])`;
  if (roll === 1) return `${name} = Card([${refsAfter(draw, name)}])`;
  if (roll === 2) return `${name} = Text("${draw.pick(WORDS)}")`;
  if (roll === 3) return `${name} = Title("${draw.pick(WORDS)}")`;
  return `${name} = null`;
};

const batchDrawn = (draw: Draw): string =>
  Array.from({ length: 1 + draw.below(4) }, () =>
    statementDrawn(draw, draw.pick(NAMES)),
  ).join("\n");

const textOf = (written: Merged): string | null =>
  written.kind === "described" ? written.text : null;

const describedDrawn = (draw: Draw): string => {
  const whole = ["root", "a", "b", "c", "d"]
    .map((name) => statementDrawn(draw, name))
    .join("\n");
  return textOf(merged("", whole)) ?? describedDrawn(draw);
};

type Case = {
  readonly kept: string;
  readonly first: string;
  readonly second: string;
};

const drawnCases = (() => {
  const draw = drawing(seededRandom(SEED));
  return Array.from({ length: CASES }, (): Case => ({
    kept: describedDrawn(draw),
    first: batchDrawn(draw),
    second: batchDrawn(draw),
  }));
})();

describe("a garden's description merged by statement name, over drawn statements", () => {
  test("enough drawn merges are written to judge the laws below", () => {
    const written = drawnCases.filter(
      (one) => merged(one.kept, one.first).kind === "described",
    );
    expect(written.length).toBeGreaterThan(CASES / 4);
  });

  test("merging the same statements twice is the same as once", () => {
    expect(
      drawnCases.flatMap((one) => {
        const once = textOf(merged(one.kept, one.first));
        if (once === null) return [];
        const twice = textOf(merged(once, one.first));
        return twice === once ? [] : [{ ...one, once, twice }];
      }),
    ).toEqual([]);
  });

  test("sending a written description whole again gives it back and drops nothing", () => {
    expect(
      drawnCases.flatMap((one) => {
        const again = merged(one.kept, one.kept);
        return again.kind === "described" &&
          again.text === one.kept &&
          again.dropped.length === 0
          ? []
          : [{ kept: one.kept, again }];
      }),
    ).toEqual([]);
  });

  test("a written description sent over nothing gives it back", () => {
    expect(
      drawnCases
        .filter((one) => textOf(merged("", one.kept)) !== one.kept)
        .map((one) => one.kept),
    ).toEqual([]);
  });

  test("two merges in a row, the first dropping nothing, are one merge of both batches in order", () => {
    const judged = drawnCases.flatMap((one) => {
      const first = merged(one.kept, one.first);
      if (first.kind !== "described" || first.dropped.length > 0) return [];
      const stepwise = textOf(merged(first.text, one.second));
      return stepwise === null
        ? []
        : [
            {
              ...one,
              stepwise,
              together: textOf(merged(one.kept, `${one.first}\n${one.second}`)),
            },
          ];
    });
    expect(judged.length).toBeGreaterThan(CASES / 10);
    expect(judged.filter((one) => one.together !== one.stepwise)).toEqual([]);
  });
});
