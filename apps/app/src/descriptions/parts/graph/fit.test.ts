import { expect, test } from "bun:test"

import { ACROSS_FROM, fitted, SMALLEST } from "./fit"

const ACROSS = { width: 1000, height: 300 }

const DOWN = { width: 400, height: 900 }

test("a wide card draws the graph across, whole when it fits and smaller down to the smallest that is still read", () => {
  expect([fitted(1200, ACROSS, DOWN), fitted(1000 * SMALLEST, ACROSS, DOWN)]).toEqual([
    { direction: "across", scale: 1, scrolls: false },
    { direction: "across", scale: SMALLEST, scrolls: false },
  ])
})

test("a card too narrow for the graph across at its smallest, or narrower than a wide board, draws it down", () => {
  expect([fitted(1000 * SMALLEST - 1, ACROSS, DOWN).direction, fitted(ACROSS_FROM - 1, { width: 200, height: 60 }, DOWN).direction]).toEqual(["down", "down"])
})

test("down, the graph is drawn smaller to fit, and when even the smallest does not fit it keeps its size and scrolls inside its card", () => {
  expect([fitted(400, ACROSS, DOWN), fitted(360, ACROSS, DOWN), fitted(300, ACROSS, DOWN)]).toEqual([
    { direction: "down", scale: 1, scrolls: false },
    { direction: "down", scale: 0.9, scrolls: false },
    { direction: "down", scale: 1, scrolls: true },
  ])
})
