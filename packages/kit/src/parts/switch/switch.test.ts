import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Switch is on or off", () => {
  expect(said(inStack('Switch("Starts work by itself", true, @Do("auto"))'))).toEqual([])
  expect(said(inStack('Switch("Starts work by itself", "on", @Do("auto"))'))).toEqual([expect.stringMatching(/^In root, Switch /)])
})
