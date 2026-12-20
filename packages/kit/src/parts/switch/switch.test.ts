import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Switch is on or off", () => {
  expect(
    said(inStack('Switch("Starts work by itself", true, @Do("auto"))')),
  ).toEqual([]);
  expect(
    said(inStack('Switch("Starts work by itself", "on", @Do("auto"))')),
  ).toEqual([expect.stringMatching(/^In root, Switch /)]);
});
