import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Label has words", () => {
  expect(said(inStack('Label("")'))).toEqual(['In root, Label "words": Too small: expected string to have >=1 characters'])
})
