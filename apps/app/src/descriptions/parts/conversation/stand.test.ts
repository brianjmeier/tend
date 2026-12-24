import { expect, test } from "bun:test";

import { CARD_GAP_PX, standClear, type Placed } from "./stand";

const WIDE = 600;

const placedAt = (x: number, y: number, height: number): Placed => ({
  at: { x, y },
  size: { width: WIDE, height },
});

const flowingAt = (y: number, height: number) => ({
  x: 0,
  y,
  width: WIDE,
  height,
});

test("a card placed where it stood in the column keeps its place, and the card that slid up under it stands below it", () => {
  expect(standClear([placedAt(0, 0, 200)], [flowingAt(0, 100)])).toEqual({
    placed: [{ x: 0, y: 0 }],
    flowing: [{ x: 0, y: 200 + CARD_GAP_PX }],
  });
});

test("a placed card that grows pushes every card below it further down, and none of them cover each other", () => {
  const column = [flowingAt(0, 100), flowingAt(100 + CARD_GAP_PX, 80)];
  const short = standClear([placedAt(0, 0, 200)], column);
  const tall = standClear([placedAt(0, 0, 500)], column);
  expect([short.flowing, tall.flowing]).toEqual([
    [
      { x: 0, y: 212 },
      { x: 0, y: 324 },
    ],
    [
      { x: 0, y: 512 },
      { x: 0, y: 624 },
    ],
  ]);
});

test("a card placed over another placed card does not cover it: the lower of the two stands below the higher", () => {
  const stood = standClear([placedAt(40, 300, 200), placedAt(0, 250, 120)], []);
  expect(stood.placed).toEqual([
    { x: 40, y: 250 + 120 + CARD_GAP_PX },
    { x: 0, y: 250 },
  ]);
});

test("a card pushed down stands clear of every card it would land on, not only the first", () => {
  const stood = standClear(
    [placedAt(0, 0, 200), placedAt(0, 230, 100)],
    [flowingAt(50, 60)],
  );
  expect(stood.flowing).toEqual([{ x: 0, y: 230 + 100 + CARD_GAP_PX }]);
});

test("cards that do not meet stay where they are, beside each other or above, and a card not drawn yet moves nothing", () => {
  const stood = standClear(
    [placedAt(700, 0, 400), placedAt(0, -300, 200)],
    [flowingAt(0, 300), { x: 0, y: 0, width: 0, height: 0 }],
  );
  expect(stood).toEqual({
    placed: [
      { x: 700, y: 0 },
      { x: 0, y: -300 },
    ],
    flowing: [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ],
  });
});
