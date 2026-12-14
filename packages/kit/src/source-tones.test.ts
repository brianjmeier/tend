import { expect, test } from "bun:test"

import { withSourceTones } from "./language"

test("a phone's source tones leave literal text, comments, quoted parentheses and the press itself alone", () => {
  const labels = String.raw`title = Text("Item(\")\")")
# SourceMark("set here", [])
items = Records("Calls", [Item("notes, )",
  "set here", [Press("Back", "undo", @Do("Use the one called \"(Home)\"."))])])
source = SourceMark('Home)', []) // Item("ignored", "", [])`
  const toned = withSourceTones(labels)
  expect(toned).toBe(labels.replace("])])", '], "here")])').replace("[]) //", '[], "above") //'))
  expect(withSourceTones(toned)).toBe(toned)
})

test("a source with its tone already present or without its children keeps its exact text", () => {
  const labels = 'root = Stack("stack", [SourceMark("Here", [], "above"), Item("Name", "", [], "here"), SourceMark("default")])'
  expect(withSourceTones(labels)).toBe(labels)
})
