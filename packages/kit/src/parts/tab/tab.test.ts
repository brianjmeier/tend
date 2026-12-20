import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Tab has a name", () => {
  expect(
    said(inStack('Tabs("Settings", [Tab("", [Text("Under no name")])])')),
  ).toEqual([expect.stringMatching(/^In root, Tab /)]);
});
