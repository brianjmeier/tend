import { describe, expect, test } from "bun:test";

import { seededRandom } from "../../world/src/fake";
import type { Random } from "../../world/src/index";
import {
  appliedTo,
  dataLine,
  lineBetween,
  textsOf,
  type Lists,
  type Parts,
  type Texts,
} from "./data-line";
import { decodeWith, shaped, type Decoder } from "./decode";

const CASES = 1_500;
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

const PART_NAMES = ["jams", "labels", "constructor", "a part"] as const;
const WORDS = [
  "",
  "plum",
  '"',
  "\\",
  "\n",
  "é",
  "😀",
  "\ud800",
  "__proto__",
  "},{",
] as const;
const KEYS = ["name", "jars", "__proto__", "", "a.b"] as const;

const anything: Decoder<unknown> = shaped("anything", (value) => value);
const PARTS: Parts<Lists> = Object.fromEntries(
  PART_NAMES.map((part) => [part, anything]),
);

const jsonDrawn = (draw: Draw, depth: number): unknown => {
  const roll = draw.below(depth > 0 ? 7 : 5);
  if (roll === 0) return null;
  if (roll === 1) return draw.coin();
  if (roll === 2) return draw.below(2_000) - 1_000;
  if (roll === 3) return draw.below(1_000) / 8;
  if (roll === 4) return draw.pick(WORDS);
  if (roll === 5)
    return Array.from({ length: draw.below(4) }, () =>
      jsonDrawn(draw, depth - 1),
    );
  return Object.fromEntries(
    Array.from({ length: draw.below(4) }, () => [
      draw.pick(KEYS),
      jsonDrawn(draw, depth - 1),
    ]),
  );
};

const itemsDrawn = (draw: Draw): unknown[] =>
  Array.from({ length: draw.below(6) }, () => jsonDrawn(draw, 2));

const documentDrawn = (draw: Draw): Lists =>
  Object.fromEntries(PART_NAMES.map((part) => [part, itemsDrawn(draw)]));

const EDITS = [
  (draw: Draw, items: readonly unknown[]): unknown[] =>
    items.map((item) => (draw.below(4) === 0 ? jsonDrawn(draw, 2) : item)),
  (draw: Draw, items: readonly unknown[]): unknown[] => [
    ...items,
    ...itemsDrawn(draw),
  ],
  (draw: Draw, items: readonly unknown[]): unknown[] =>
    items.slice(0, draw.below(items.length + 1)),
  (draw: Draw, items: readonly unknown[]): unknown[] =>
    items.slice(draw.below(items.length + 1)),
  (draw: Draw, items: readonly unknown[]): unknown[] => [...items],
  (draw: Draw): unknown[] => itemsDrawn(draw),
] as const;

const editedFrom = (draw: Draw, before: Lists): Lists =>
  Object.fromEntries(
    PART_NAMES.map((part) => [part, draw.pick(EDITS)(draw, before[part]!)]),
  );

const documentRead = (held: Lists | null, line: string): Lists | string => {
  const decoded = decodeWith(dataLine, JSON.parse(line));
  if (decoded.kind === "refused") return decoded.why;
  const applied = appliedTo(held, decoded.value, PARTS);
  return applied.kind === "applied" ? applied.document : applied.why;
};

const read = (held: Lists | null, line: string): Texts | string => {
  const document = documentRead(held, line);
  return typeof document === "string" ? document : textsOf(document);
};

const pairs = (() => {
  const draw = drawing(seededRandom(SEED));
  return Array.from({ length: CASES }, () => {
    const before = documentDrawn(draw);
    return [
      before,
      draw.below(5) === 0 ? documentDrawn(draw) : editedFrom(draw, before),
    ] as const;
  });
})();

describe("a line of the data stream, over drawn documents", () => {
  test("the line between two documents, read onto the first, gives the second", () => {
    expect(
      pairs.flatMap(([before, now]) => {
        const got = read(before, lineBetween(textsOf(before), textsOf(now), 1));
        return Bun.deepEquals(got, textsOf(now)) ? [] : [{ before, now, got }];
      }),
    ).toEqual([]);
  });

  test("the first line, read onto nothing, gives the document", () => {
    expect(
      pairs.filter(
        ([, now]) =>
          !Bun.deepEquals(
            read(null, lineBetween(null, textsOf(now), 0)),
            textsOf(now),
          ),
      ),
    ).toEqual([]);
  });

  test("the line from a document to itself names no part", () => {
    expect(
      pairs.filter(
        ([, now]) =>
          JSON.parse(lineBetween(textsOf(now), textsOf(now), 1)).parts
            .length !== 0,
      ),
    ).toEqual([]);
  });

  test("a line names only the items whose text differs, and every part whose items or length changed", () => {
    expect(
      pairs.flatMap(([before, now]) => {
        const sent: {
          readonly part: string;
          readonly length: number;
          readonly items: { readonly at: number; readonly item: unknown }[];
        }[] = JSON.parse(lineBetween(textsOf(before), textsOf(now), 1)).parts;
        const was = textsOf(before);
        const is = textsOf(now);
        const differing = PART_NAMES.filter(
          (part) =>
            was[part]!.length !== is[part]!.length ||
            is[part]!.some((item, at) => was[part]![at] !== item),
        );
        const extra = sent.flatMap((change) =>
          change.items.filter(
            ({ at }) => was[change.part]![at] === is[change.part]![at],
          ),
        );
        return extra.length === 0 &&
          Bun.deepEquals(
            sent.map((change) => change.part),
            differing,
          )
          ? []
          : [{ before, now, sent }];
      }),
    ).toEqual([]);
  });

  test("a run of lines, each read onto the last document, ends at the last document", () => {
    const draw = drawing(seededRandom(SEED + 1n));
    const run = Array.from({ length: 200 }).reduce<readonly Lists[]>(
      (made) => [...made, editedFrom(draw, made[made.length - 1]!)],
      [documentDrawn(draw)],
    );
    const held = run
      .slice(1)
      .reduce<Lists | string>(
        (last, now, at) =>
          typeof last === "string"
            ? last
            : documentRead(
                last,
                lineBetween(textsOf(run[at]!), textsOf(now), at + 1),
              ),
        run[0]!,
      );
    expect(typeof held === "string" ? held : textsOf(held)).toEqual(
      textsOf(run[run.length - 1]!),
    );
  });
});
