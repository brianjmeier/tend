import { expect, test } from "bun:test"

import { lines } from "./part"
import { pressesIn } from "./presses"
import { inStack } from "./said"

test("each Press is read with its word and what it does, whether written as its own statement or inside another part at any depth", () => {
  const text = lines(inStack("ship", 'Card([Stack("row", [Press("Wipe it", "x", @Do("wipe"))])])'), 'ship = Press("Ship it", "play", @Do("ship"))')
  expect(pressesIn(text)).toEqual([
    { word: "Ship it", what: "ship" },
    { word: "Wipe it", what: "wipe" },
  ])
})

test("a description with no Press holds none", () => {
  expect(pressesIn(inStack('Text("Quiet")'))).toEqual([])
})

test("a Press that does anything but @Do is not read as a press", () => {
  expect(pressesIn(inStack('Press("Open", "plus", @OpenUrl("https://evil.example"))', 'Press("Run", "play", @Do("run"))'))).toEqual([{ word: "Run", what: "run" }])
})
