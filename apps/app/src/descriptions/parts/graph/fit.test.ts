import { expect, test } from "bun:test";

import { ACROSS_FROM, fitted, LEAN, shaped, SMALLEST } from "./fit";

const ACROSS = { width: 1000, height: 300 };

const DOWN = { width: 400, height: 900 };

const COLUMN = { width: 280, height: 1400 };

test("a wide card draws the graph across, whole when it fits and smaller down to the smallest that is still read", () => {
  expect([
    fitted(1200, ACROSS, DOWN, COLUMN),
    fitted(1000 * SMALLEST, ACROSS, DOWN, COLUMN),
  ]).toEqual([
    { direction: "across", scale: 1, scrolls: false },
    { direction: "across", scale: SMALLEST, scrolls: false },
  ]);
});

test("a card too narrow for the graph across at its smallest, or narrower than a wide board, draws it down", () => {
  expect([
    fitted(1000 * SMALLEST - 1, ACROSS, DOWN, COLUMN).direction,
    fitted(ACROSS_FROM - 1, { width: 200, height: 60 }, DOWN, COLUMN).direction,
  ]).toEqual(["down", "down"]);
});

test("down, the graph is drawn smaller to fit", () => {
  expect([
    fitted(400, ACROSS, DOWN, COLUMN),
    fitted(360, ACROSS, DOWN, COLUMN),
  ]).toEqual([
    { direction: "down", scale: 1, scrolls: false },
    { direction: "down", scale: 0.9, scrolls: false },
  ]);
});

test("down, a graph too wide even at the smallest is drawn in one column instead, smaller to fit, and only a column too wide for the card scrolls inside it", () => {
  expect([
    fitted(300, ACROSS, DOWN, COLUMN),
    fitted(250, ACROSS, DOWN, COLUMN),
    fitted(200, ACROSS, DOWN, COLUMN),
  ]).toEqual([
    { direction: "column", scale: 1, scrolls: false },
    { direction: "column", scale: 250 / 280, scrolls: false },
    { direction: "column", scale: 1, scrolls: true },
  ]);
});

test("on a canvas, the graph is drawn whole in the shape the pane shows biggest, across when both show it as big or both show it whole", () => {
  const wide = { width: 1400, height: 800 };
  const tall = { width: 600, height: 1000 };
  expect([
    shaped(wide, ACROSS, DOWN),
    shaped(tall, ACROSS, DOWN),
    shaped(
      { width: 1200, height: 400 },
      { width: 600, height: 400 },
      { width: 500, height: 400 },
    ),
    shaped(wide, { width: 600, height: 300 }, { width: 300, height: 200 }),
  ]).toEqual([
    { direction: "across", scale: 1, scrolls: false },
    { direction: "down", scale: 1, scrolls: false },
    { direction: "across", scale: 1, scrolls: false },
    { direction: "across", scale: 1, scrolls: false },
  ]);
});

test("on a canvas, a pane wider than tall draws the graph across unless down shows it bigger by more than the lean, and a taller pane takes whichever shows it bigger", () => {
  const wide = { width: 1200, height: 800 };
  const tall = { width: 800, height: 1200 };
  const across = { width: 2000, height: 700 };
  const nearly = { width: 656, height: (800 / (1200 / 2000)) * 0.99 };
  const clearly = { width: 656, height: 800 / ((1200 / 2000) * LEAN) - 1 };
  expect([
    shaped(wide, across, nearly).direction,
    shaped(wide, across, clearly).direction,
    shaped(tall, { width: 1300, height: 700 }, { width: 700, height: 1200 })
      .direction,
  ]).toEqual(["across", "down", "down"]);
});
