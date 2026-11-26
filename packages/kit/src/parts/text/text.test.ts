import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Text has words", () => {
  expect(said(inStack('Text("")'))).toEqual(['In root, Text "words": Too small: expected string to have >=1 characters'])
})
