import { expect, test } from "bun:test"

import { said } from "../../said"
import { inStack } from "../../test-support/stack"

test("a SourceMark says where a value comes from and holds at most the press that sends it back", () => {
  expect(said(inStack('SourceMark("chosen here", [Press("Use the default", "undo", @Do("back"))])'))).toEqual([])
  expect(said(inStack('SourceMark("default", [])'))).toEqual([])
})

test("a SourceMark holds only Press, and says where the value comes from", () => {
  expect(said(inStack('SourceMark("chosen here", [Text("Use the default")])'))).toEqual(["In root, SourceMark holds only Press, so the Text put in it is left out"])
  expect(said(inStack('SourceMark("", [])'))).toEqual(['In root, SourceMark "from": Too small: expected string to have >=1 characters'])
})
