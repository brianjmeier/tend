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

test("every @Do a description carries is a press, whichever part carries it, named by that part's first words", () => {
  const text = inStack('Hold("Iris", "the merge", "Tests are red.", @Do("lift"), @Do("keep"))', 'Toast("Answered.", "Take back", "retry", @Do("take back"), @Do("dismiss"))', 'Menu("More", @Do("close-more"), [Press("Rename", "pencil", @Do("rename"))])')
  expect(pressesIn(text)).toEqual([
    { word: "Iris", what: "lift" },
    { word: "Iris", what: "keep" },
    { word: "Answered.", what: "take back" },
    { word: "Answered.", what: "dismiss" },
    { word: "More", what: "close-more" },
    { word: "Rename", what: "rename" },
  ])
})
