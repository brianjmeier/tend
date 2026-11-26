import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("Tabs hold only Tab, and a Tab holds anything", () => {
  expect(said(inStack('Tabs("Settings", [Tab("One", [Text("The first pane.")]), Tab("Two", [Card([Text("The second pane.")])])])'))).toEqual([])
  expect(said(inStack('Tabs("Settings", [Text("Not a tab")])'))).toEqual(["In root, Tabs holds only Tab, so the Text put in it is left out"])
})
