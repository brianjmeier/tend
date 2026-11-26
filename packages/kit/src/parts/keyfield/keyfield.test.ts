import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a KeyField names its keys", () => {
  expect(said(inStack('KeyField("Jump", "⌘K", @Do("jump"))'))).toEqual([])
  expect(said(inStack('KeyField("Jump", "", @Do("jump"))'))).toEqual([expect.stringMatching(/^In root, KeyField /)])
})
