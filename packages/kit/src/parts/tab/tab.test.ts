import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Tab has a name", () => {
  expect(said(inStack('Tabs("Settings", [Tab("", [Text("Under no name")])])'))).toEqual([expect.stringMatching(/^In root, Tab /)])
})
