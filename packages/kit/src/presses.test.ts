import { expect, test } from "bun:test"

import { lines } from "./part"
import { pressesIn } from "./presses"
import { inStack } from "./said"

test("each Press is read with its word and what it does, whether written as its own statement or inside another part at any depth", () => {
  const text = lines(inStack("ship", 'Card([Stack("row", [Press("Wipe it", "x", @Do("Wipe the scratch branch."))])])'), 'ship = Press("Ship it", "play", @Do("Ship the kitchen now."))')
  expect(pressesIn(text)).toEqual([
    { word: "Ship it", what: "Ship the kitchen now." },
    { word: "Wipe it", what: "Wipe the scratch branch." },
  ])
})

test("a description with no Press holds none", () => {
  expect(pressesIn(inStack('Text("Quiet")'))).toEqual([])
})

test("a Press that does anything but @Do is not read as a press", () => {
  expect(pressesIn(inStack('Press("Open", "plus", @OpenUrl("https://evil.example"))', 'Press("Run", "play", @Do("Run the suite."))'))).toEqual([{ word: "Run", what: "Run the suite." }])
})

test("every @Do a description carries is a press, whichever part carries it, named by the word of the control the person sees", () => {
  const text = inStack(
    'Hold("Iris", "the merge", "Tests are red.", @Do("Let Iris merge now."), @Do("Keep the merge held."))',
    'Toast("Answered.", "Take back", "retry", @Do("Take the answer back."), @Do("Let the answer stand."))',
    'Menu("More", @Do("Close the menu."), [Press("Rename", "pencil", @Do("Rename the garden."))])',
    'Confirm("Rest it?", "It stops.", "Rest it", "archive", @Do("Rest the garden."), @Do("Keep the garden running."))',
    'File("a.sql", "1 line", "A table.", @Do("Show a.sql."), @Do("Save a copy of a.sql."))',
    'Overlay("Talk", @Do("Put the talk away."), [Text("Hi")])',
    'Sheet("Ledger", @Do("Close the ledger question."), [Text("Which?")])',
    'Combobox("Jump", @Do("Close the jump box."), [Press("Home", "home", @Do("Open Home."))])',
    'FolderField("Code", "", @Do("Use the folder chosen for code."))',
    'Comment("The box", 10, 20, [], @Do("Answer the remark on the box."))',
  )
  expect(pressesIn(text)).toEqual([
    { word: "Let it go ahead", what: "Let Iris merge now." },
    { word: "Keep it held", what: "Keep the merge held." },
    { word: "Take back", what: "Take the answer back." },
    { word: "Dismiss", what: "Let the answer stand." },
    { word: "Close", what: "Close the menu." },
    { word: "Rename", what: "Rename the garden." },
    { word: "Rest it", what: "Rest the garden." },
    { word: "Keep it", what: "Keep the garden running." },
    { word: "Look", what: "Show a.sql." },
    { word: "Keep a copy", what: "Save a copy of a.sql." },
    { word: "Close", what: "Put the talk away." },
    { word: "Close", what: "Close the ledger question." },
    { word: "Close", what: "Close the jump box." },
    { word: "Home", what: "Open Home." },
    { word: "Choose a folder", what: "Use the folder chosen for code." },
    { word: "Add", what: "Answer the remark on the box." },
  ])
})

test("a field's action is named by the field's own label", () => {
  const text = inStack(
    'TextField("Name", "", @Do("Call the garden by the name typed."))',
    'SecretField("Key for Pi", false, @Do("Keep the key typed."))',
    'NumberField("Budget", 4, 0, 10, "dollars", @Do("Stop at the budget set."))',
    'Switch("Starts by itself", true, @Do("Start by yourself as set."))',
    'Choice("Theme", "", ["Light", "Dark"], @Do("Use the theme chosen."))',
    'Picker("Role", "", ["Builder"], @Do("Give the role picked."))',
    'ListField("Programs", [], ["Pi"], @Do("Run only on the programs picked."))',
    'KeyField("Jump", "K", @Do("Jump with the keys set."))',
  )
  expect(pressesIn(text).map((press) => press.word)).toEqual(["Name", "Key for Pi", "Budget", "Starts by itself", "Theme", "Role", "Programs", "Jump"])
})
