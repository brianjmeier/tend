import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Label has words", () => {
  expect(said(inStack('Label("")'))).toEqual([
    'In root, Label "words": Too small: expected string to have >=1 characters',
  ]);
});
