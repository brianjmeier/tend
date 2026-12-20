import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Head holds any part beside the garden's name", () => {
  expect(
    said(
      inStack(
        'Head([Open("Settings", "settings", "settings"), Badge("Paused", "plain")])',
      ),
    ),
  ).toEqual([]);
});
