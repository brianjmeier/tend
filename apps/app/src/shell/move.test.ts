import { describe, expect, test } from "bun:test";

import { firstStop, nextStop, type Box } from "./move";

const box = (
  left: number,
  top: number,
  width: number,
  height: number,
): Box => ({ left, top, right: left + width, bottom: top + height });

const TOP_LEFT = box(0, 0, 200, 120);
const TOP_RIGHT = box(220, 0, 200, 120);
const LOW_LEFT = box(0, 140, 200, 120);
const LOW_RIGHT = box(220, 140, 200, 120);
const GRID = [TOP_LEFT, TOP_RIGHT, LOW_LEFT, LOW_RIGHT];

describe("moving between stops by where they sit", () => {
  test("with nothing focused, the nearest stop in view in that direction is next: down the highest, up the lowest, right the leftmost, left the rightmost", () => {
    const view = box(0, 0, 420, 260);
    expect([
      firstStop(GRID, view, "down"),
      firstStop(GRID, view, "up"),
      firstStop(GRID, view, "right"),
      firstStop(GRID, view, "left"),
    ]).toEqual([0, 2, 0, 1]);
  });

  test("with nothing focused, a page scrolled past the stops above goes to the first in view, and with none in view there is nowhere to go, so the page scrolls", () => {
    expect(firstStop(GRID, box(0, 130, 420, 200), "down")).toBe(2);
    expect(firstStop(GRID, box(0, 400, 420, 200), "down")).toBeNull();
    expect(firstStop([], box(0, 0, 420, 260), "right")).toBeNull();
  });

  test("right, left, down and up go to the neighbour on that side", () => {
    expect(nextStop(GRID, 0, "right")).toBe(1);
    expect(nextStop(GRID, 1, "left")).toBe(0);
    expect(nextStop(GRID, 0, "down")).toBe(2);
    expect(nextStop(GRID, 3, "up")).toBe(1);
  });

  test("past the edge there is no next stop", () => {
    expect(nextStop(GRID, 1, "right")).toBeNull();
    expect(nextStop(GRID, 0, "up")).toBeNull();
    expect(nextStop(GRID, 2, "down")).toBeNull();
  });

  test("the nearest stop in that direction wins, not the next in the page's order", () => {
    const far = box(0, 600, 200, 120);
    const near = box(0, 300, 200, 120);
    expect(nextStop([box(0, 0, 200, 120), far, near], 0, "down")).toBe(2);
  });

  test("down from a card goes into the lines it holds, through them, then on to the card below", () => {
    const card = box(0, 0, 300, 200);
    const first = box(10, 100, 280, 30);
    const second = box(10, 140, 280, 30);
    const below = box(0, 220, 300, 200);
    const stops = [card, first, second, below];
    expect(nextStop(stops, 0, "down")).toBe(1);
    expect(nextStop(stops, 1, "down")).toBe(2);
    expect(nextStop(stops, 2, "down")).toBe(3);
  });

  test("up from a line inside a card goes to the line above, then back to its card", () => {
    const card = box(0, 0, 300, 200);
    const first = box(10, 100, 280, 30);
    const second = box(10, 140, 280, 30);
    const stops = [card, first, second];
    expect(nextStop(stops, 2, "up")).toBe(1);
    expect(nextStop(stops, 1, "up")).toBe(0);
  });

  test("up or down skips a stop far off to the side", () => {
    const here = box(0, 0, 200, 100);
    const aside = box(600, 150, 200, 100);
    expect(nextStop([here, aside], 0, "down")).toBeNull();
  });
});
