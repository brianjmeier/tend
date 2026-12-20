import { expect, test } from "bun:test";

import type { Box } from "../../../transcript/scroll";
import { barBeside, broughtIn, clearOf } from "./seen";

const meets = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

test("a reply wider than the open pane can still fit above Answer at 125% zoom", () => {
  const open = { x: 0, y: 0, width: 610, height: 554 };
  const editor = { x: 0, y: 280, width: 532, height: 136 };
  const footer = { x: 0, y: 428, width: 532, height: 44 };
  const camera = broughtIn(footer, { x: 4, y: 0, scale: 1.25 }, open, editor);
  expect(camera.y + editor.y * camera.scale).toBeGreaterThanOrEqual(0);
  expect(
    camera.y + (footer.y + footer.height) * camera.scale,
  ).toBeLessThanOrEqual(open.height);
});

test("a bar with no room beside its ring and a card above it keeps its own card's top-right corner, never over the other card", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 };
  const above = { x: 6, y: 100, width: 368, height: 200 };
  const ring = { x: -1, y: 303, width: 382, height: 434 };
  const bar = { width: 320, height: 84 };
  const placed = barBeside(ring, bar, open, [above, ring], 4);
  expect([
    placed,
    meets({ x: placed.left, y: placed.top, ...bar }, above),
  ]).toEqual([{ left: 60, top: 303 }, false]);
});

test("a bar with no room beside its ring and no card above it stands above the ring, off it", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 };
  const ring = { x: -1, y: 303, width: 382, height: 434 };
  const bar = { width: 320, height: 84 };
  const placed = barBeside(ring, bar, open, [ring], 4);
  expect([
    placed,
    meets({ x: placed.left, y: placed.top, ...bar }, ring),
  ]).toEqual([{ left: 60, top: 215 }, false]);
});

test("a ring whose top is above the open part puts its bar below it, inside the open part, not at its corner", () => {
  const open = { x: 0, y: 56, width: 380, height: 700 };
  const ring = { x: -1, y: 13, width: 382, height: 434 };
  const bar = { width: 320, height: 84 };
  expect(barBeside(ring, bar, open, [ring], 4)).toEqual({ left: 60, top: 451 });
});

test("an open part shorter than the bar at its foot starts below that bar, so a card brought in never lies under it", () => {
  const free = { x: 248, y: 569, width: 646, height: 40 };
  const strip = { x: 260, y: 550, width: 622, height: 46 };
  const open = clearOf(free, [strip], []);
  const brought = broughtIn(
    { x: 0, y: 1000, width: 600, height: 3000 },
    { x: 0, y: 0, scale: 1 },
    open,
  );
  expect([open, brought.y + 1000 >= strip.y + strip.height]).toEqual([
    { x: 248, y: 596, width: 646, height: 13 },
    true,
  ]);
});
