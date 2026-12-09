import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("Records holds Items and the Presses that stand beside its name", () => {
  expect(said(inStack('Records("Servers", [Press("Add a server", "plus", @Do("Add a server.")), Item("notes", "Set here", [Press("Remove", "x", @Do("Remove notes."))], "here")])'))).toEqual([])
  expect(said(inStack('Records("Servers", [Text("notes")])'))).toEqual(["In root, Records holds only Item, Press, so the Text put in it is left out"])
})

test("an Item has a title, says where it comes from, and holds only Presses", () => {
  expect(said(inStack('Records("Servers", [Item("notes", "", [], "above")])'))).toEqual([])
  expect(said(inStack('Records("Servers", [Item("notes", "default", [Text("x")], "above")])'))).toEqual(["In root, Item holds only Press, so the Text put in it is left out"])
})

test("an Item says whether it is set here or comes from above", () => {
  expect(said(inStack('Records("Servers", [Item("notes", "Set here", [])])'))).toEqual(['In root, Item missing required field "/tone" — signature: Item(title*: string, from*: string, children*: array, tone*: "here"|"above")'])
})
