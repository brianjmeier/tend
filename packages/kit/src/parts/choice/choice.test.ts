import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Choice names what is chosen from what it offers", () => {
  expect(
    said(inStack('Choice("Theme", "Light", ["Light", "Dark"], @Do("theme"))')),
  ).toEqual([]);
});
