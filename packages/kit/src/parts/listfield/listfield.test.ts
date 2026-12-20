import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a ListField may start empty", () => {
  expect(
    said(
      inStack(
        'ListField("Programs", [], ["Claude Code", "Pi"], @Do("programs"))',
      ),
    ),
  ).toEqual([]);
});
