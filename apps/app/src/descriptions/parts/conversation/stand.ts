import type { Size } from "../../../kit/measure";
import type { Box, Point } from "../../../transcript/scroll";
import { FRAME_PX } from "../../region-kinds/frames";
import type { Stands } from "../../selection";

export type Placed = { readonly at: Point; readonly size: Size };

export type Flowing = { readonly box: Box; readonly lowered: number };

export type Stood = {
  readonly placed: readonly Point[];
  readonly lowered: readonly number[];
};

export const CARD_GAP_PX = 12;

const drawn = (box: Box): boolean => box.width > 0 && box.height > 0;

const covers = (one: Box, other: Box): boolean =>
  drawn(one) &&
  drawn(other) &&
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

const higherFirst = (one: Box, other: Box): number =>
  one.y - other.y || one.x - other.x;

const above = (one: Box, other: Box): boolean => one.y + one.height <= other.y;

type Lowering = {
  readonly stood: readonly Box[];
  readonly lowered: readonly number[];
};

const lowerEach = (
  flowing: readonly Flowing[],
  placed: readonly Box[],
): readonly number[] =>
  flowing.reduce<Lowering>(
    ({ stood, lowered }, { box }, at) => {
      const carried = flowing
        .slice(0, at)
        .reduce(
          (sum, earlier, before) =>
            above(earlier.box, box)
              ? sum + lowered[before]! - earlier.lowered
              : sum,
          0,
        );
      const wanted = { ...box, y: box.y + carried };
      const clear = clearOf(wanted, [...placed, ...stood]);
      return {
        stood: [...stood, clear],
        lowered: [...lowered, clear.y - wanted.y],
      };
    },
    { stood: [], lowered: [] },
  ).lowered;

export const standClear = (
  placed: readonly Placed[],
  flowing: readonly Flowing[],
): Stood => {
  const wanted = placed.map(({ at, size }) => ({ ...at, ...size }));
  const higher = [...wanted].sort(higherFirst);
  const stoodHigher = higher.reduce<readonly Box[]>(
    (stood, card) => [...stood, clearOf(card, stood)],
    [],
  );
  const stoodPlaced = wanted.map((card) => stoodHigher[higher.indexOf(card)]!);
  return {
    placed: stoodPlaced.map(({ x, y }) => ({ x, y })),
    lowered: lowerEach(flowing, stoodPlaced),
  };
};

export type Sized =
  | {
      readonly card: HTMLElement;
      readonly kind: "placed";
      readonly wanted: Point;
      readonly size: Size;
    }
  | {
      readonly card: HTMLElement;
      readonly kind: "flowing";
      readonly box: Box;
      readonly lowered: number;
    };

/** How far a card wider than a framed card of words moves left, to spread evenly to both sides of the reading column. */
export const asideOf = (width: number, reading: number): number =>
  reading === 0 || width <= reading + FRAME_PX
    ? 0
    : Math.round((reading - width) / 2);

/** How far across the cards in the column reach, once each stands aside: the widest reaches farthest both ways. */
export const spreadOf = (
  cards: readonly Sized[],
  reading: number,
): { readonly x: number; readonly width: number } => {
  const width = Math.max(
    reading,
    ...cards.map((card) => (card.kind === "flowing" ? card.box.width : 0)),
  );
  return { x: asideOf(width, reading), width };
};

export const standsOf = (cards: readonly Sized[], reading: number): Stands => {
  const placed = cards.flatMap((card) =>
    card.kind === "placed" ? [card] : [],
  );
  const flowing = cards.flatMap((card) =>
    card.kind === "flowing" ? [card] : [],
  );
  const stood = standClear(
    placed.map(({ wanted, size }) => ({ at: wanted, size })),
    flowing,
  );
  return {
    placed: new Map(
      placed.flatMap(({ card, wanted }, at) => {
        const point = stood.placed[at]!;
        return point.x === wanted.x && point.y === wanted.y
          ? []
          : [[card, { wanted, at: point }] as const];
      }),
    ),
    flowing: new Map(
      flowing.flatMap(({ card, box }, at) => {
        const lowered = stood.lowered[at]!;
        const aside = asideOf(box.width, reading);
        return lowered === 0 && aside === 0
          ? []
          : [[card, { lowered, aside }] as const];
      }),
    ),
  };
};

const sameMap = <Value>(
  one: ReadonlyMap<HTMLElement, Value>,
  other: ReadonlyMap<HTMLElement, Value>,
): boolean =>
  one.size === other.size &&
  [...one].every(
    ([card, value]) =>
      other.has(card) &&
      JSON.stringify(other.get(card)) === JSON.stringify(value),
  );

export const sameStands = (one: Stands, other: Stands): boolean =>
  sameMap(one.placed, other.placed) && sameMap(one.flowing, other.flowing);
