import { expect, test } from "bun:test"

import { said, saidShipped } from "../../said"
import { inStack } from "../../test-support/stack"

test("Settings is drawn under the title it is given, and a title is required", () => {
  expect(saidShipped(inStack('Settings("Settings")'))).toEqual([])
  expect(saidShipped(inStack("Settings()")).length).toBe(1)
})

test("a garden's description cannot name Settings, which belongs to Tend's own screens", () => {
  expect(said(inStack('Settings("Settings")'))).toEqual(["In root, Settings belongs to Tend's own screens, so a garden's description cannot name it and it is left out"])
})
