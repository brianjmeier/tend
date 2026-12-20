import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Text has words", () => {
  expect(said(inStack('Text("")'))).toEqual([
    'In root, Text "words": Too small: expected string to have >=1 characters',
  ]);
});
