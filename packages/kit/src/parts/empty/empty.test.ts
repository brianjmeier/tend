import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("an Empty has a title and a sentence", () => {
  expect(said(inStack('Empty("Nothing is growing here yet", "Say the word, and I begin.")'))).toEqual([])
  expect(said(inStack('Empty("Nothing is growing here yet", "")'))).toEqual([expect.stringMatching(/^In root, Empty /)])
})
