import type { Size } from "../../../kit/measure";
import type { Box, Point } from "../../../transcript/scroll";
import type { Stands } from "../../selection";

export type Placed = { readonly at: Point; readonly size: Size };

export type Stood = {
  readonly placed: readonly Point[];
  readonly flowing: readonly Point[];
};

export const CARD_GAP_PX = 12;

const covers = (one: Box, other: Box): boolean =>
  one.width > 0 &&
  one.height > 0 &&
  other.width > 0 &&
  other.height > 0 &&
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

const clearOf = (card: Box, standing: readonly Box[]): Box => {
  const met = standing.find((one) => covers(card, one));
  return met === undefined
    ? card
    : clearOf({ ...card, y: met.y + met.height + CARD_GAP_PX }, standing);
};

const standEach = (
  cards: readonly Box[],
  standing: readonly Box[],
): readonly Box[] =>
  cards.reduce<readonly Box[]>(
    (stood, card) => [...stood, clearOf(card, [...standing, ...stood])],
    [],
  );

const higherFirst = (one: Box, other: Box): number =>
  one.y - other.y || one.x - other.x;

const pointOf = ({ x, y }: Box): Point => ({ x, y });

export const standClear = (
  placed: readonly Placed[],
  flowing: readonly Box[],
): Stood => {
  const wanted = placed.map(({ at, size }) => ({ ...at, ...size }));
  const higher = [...wanted].sort(higherFirst);
  const stoodHigher = standEach(higher, []);
  const stoodPlaced = wanted.map((card) => stoodHigher[higher.indexOf(card)]!);
  return {
    placed: stoodPlaced.map(pointOf),
    flowing: standEach(flowing, stoodPlaced).map(pointOf),
  };
};

export type Sized =
  | {
      readonly key: string;
      readonly kind: "placed";
      readonly wanted: Point;
      readonly size: Size;
    }
  | { readonly key: string; readonly kind: "flowing"; readonly box: Box };

export const standsOf = (cards: readonly Sized[]): Stands => {
  const placed = cards.flatMap((card) =>
    card.kind === "placed" ? [card] : [],
  );
  const flowing = cards.flatMap((card) =>
    card.kind === "flowing" ? [card] : [],
  );
  const stood = standClear(
    placed.map(({ wanted, size }) => ({ at: wanted, size })),
    flowing.map(({ box }) => box),
  );
  return {
    placed: new Map(
      placed.flatMap(({ key, wanted }, at) => {
        const point = stood.placed[at]!;
        return point.x === wanted.x && point.y === wanted.y
          ? []
          : [[key, { wanted, at: point }] as const];
      }),
    ),
    lowered: new Map(
      flowing.flatMap(({ key, box }, at) => {
        const by = stood.flowing[at]!.y - box.y;
        return by === 0 ? [] : [[key, by] as const];
      }),
    ),
  };
};

export const sameStands = (one: Stands, other: Stands): boolean =>
  JSON.stringify([[...one.placed], [...one.lowered]]) ===
  JSON.stringify([[...other.placed], [...other.lowered]]);
