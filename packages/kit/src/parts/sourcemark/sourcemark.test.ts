import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a SourceMark says where a value comes from and holds at most the press that sends it back", () => {
  expect(said(inStack('SourceMark("Set here", [Press("Use the default", "undo", @Do("back"))], "here")'))).toEqual([])
  expect(said(inStack('SourceMark("default", [], "above")'))).toEqual([])
})

test("a SourceMark holds only Press, and says where the value comes from", () => {
  expect(said(inStack('SourceMark("Set here", [Text("Use the default")], "here")'))).toEqual(["In root, SourceMark holds only Press, so the Text put in it is left out"])
  expect(said(inStack('SourceMark("", [], "above")'))).toEqual(['In root, SourceMark "from": Too small: expected string to have >=1 characters'])
})

test("a SourceMark says whether its value is set here or comes from above", () => {
  expect(said(inStack('SourceMark("Set here", [])'))).toEqual(['In root, SourceMark missing required field "/tone" — signature: SourceMark(from*: string, children*: array, tone*: "here"|"above")'])
})
