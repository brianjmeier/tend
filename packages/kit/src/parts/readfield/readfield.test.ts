import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a ReadField has a name and a value and does nothing", () => {
  expect(said(inStack('ReadField("Started from", "The lead template")'))).toEqual([])
  expect(said(inStack('ReadField("Started from", "")'))).toEqual([expect.stringMatching(/^In root, ReadField /)])
})
