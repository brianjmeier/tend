import { expect, test } from "bun:test";

import {
  asideOf,
  CARD_GAP_PX,
  standClear,
  type Flowing,
  type Placed,
} from "./stand";

const WIDE = 600;

const placedAt = (x: number, y: number, height: number): Placed => ({
  at: { x, y },
  size: { width: WIDE, height },
});

const flowingAt = (y: number, height: number, lowered: number): Flowing => ({
  box: { x: 0, y, width: WIDE, height },
  lowered,
});

test("a card placed where it stood in the column keeps its place, and the card that slid up under it is lowered below it", () => {
  expect(standClear([placedAt(0, 0, 200)], [flowingAt(0, 100, 0)])).toEqual({
    placed: [{ x: 0, y: 0 }],
    lowered: [200 + CARD_GAP_PX],
  });
});

test("a placed card that grows lowers the card below it further, and the cards after it follow without a lowering of their own", () => {
  const column = [flowingAt(0, 100, 0), flowingAt(100 + CARD_GAP_PX, 80, 0)];
  expect([
    standClear([placedAt(0, 0, 200)], column).lowered,
    standClear([placedAt(0, 0, 500)], column).lowered,
  ]).toEqual([
    [212, 0],
    [512, 0],
  ]);
});

test("measuring a board again once it stands changes nothing", () => {
  const placed = [placedAt(0, 0, 200)];
  const first = standClear(placed, [
    flowingAt(0, 100, 0),
    flowingAt(112, 80, 0),
  ]);
  const again = standClear(placed, [
    flowingAt(0, 100, 212),
    flowingAt(112 + 212, 80, 0),
  ]);
  expect(again).toEqual(first);
});

test("a card no longer under a placed card gives its lowering back, and the cards after it move up with it", () => {
  const stood = standClear(
    [placedAt(0, 2000, 200)],
    [flowingAt(0, 100, 212), flowingAt(112 + 212, 80, 0)],
  );
  expect(stood.lowered).toEqual([0, 0]);
});

test("a card placed over another placed card does not cover it: the lower of the two stands below the higher", () => {
  const stood = standClear([placedAt(40, 300, 200), placedAt(0, 250, 120)], []);
  expect(stood.placed).toEqual([
    { x: 40, y: 250 + 120 + CARD_GAP_PX },
    { x: 0, y: 250 },
  ]);
});

test("a card lowered stands clear of every card it would land on, not only the first", () => {
  const stood = standClear(
    [placedAt(0, 0, 200), placedAt(0, 230, 100)],
    [flowingAt(50, 60, 0)],
  );
  expect(stood.lowered).toEqual([230 + 100 + CARD_GAP_PX - 50]);
});

test("cards that do not meet stay where they are, beside each other or above, and a card not drawn yet moves nothing", () => {
  const stood = standClear(
    [placedAt(700, 0, 400), placedAt(0, -300, 200)],
    [
      flowingAt(0, 300, 0),
      { box: { x: 0, y: 0, width: 0, height: 0 }, lowered: 0 },
    ],
  );
  expect(stood).toEqual({
    placed: [
      { x: 700, y: 0 },
      { x: 0, y: -300 },
    ],
    lowered: [0, 0],
  });
});

test("a card wider than a framed card of words moves left by half of what it has over the reading column, in whole pixels as a box is measured in, and any narrower one stays at the column's edge", () => {
  expect(
    [1120, 1425, 746, 720, 540].map((width) => asideOf(width, 720)),
  ).toEqual([-200, -352, 0, 0, 0]);
  expect(asideOf(746, 0)).toBe(0);
});
