import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a ReadField has a name and a value and does nothing", () => {
  expect(
    said(inStack('ReadField("Started from", "The lead template")')),
  ).toEqual([]);
  expect(said(inStack('ReadField("Started from", "")'))).toEqual([
    expect.stringMatching(/^In root, ReadField /),
  ]);
});
