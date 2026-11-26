import { expect, test } from "bun:test"

import { problemsIn } from "../../check"

test("Tabs hold only Tab, and a Tab holds anything", () => {
  expect(problemsIn('root = Tabs("Settings", [Tab("One", [Text("The first pane.")]), Tab("Two", [Card([Text("The second pane.")])])])')).toEqual([])
  expect(problemsIn('root = Tabs("Settings", [Text("Not a tab")])').map((problem) => problem.message)).toEqual(["holds only Tab, so the Text put in it is left out"])
})
