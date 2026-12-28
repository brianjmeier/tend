import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Writing may leave its title and words empty, but names each text and what it asks for", () => {
  expect(
    said(inStack('Writing("", "What is it?", [["Why", "Who meets it?", ""]])')),
  ).toEqual([]);
  expect(
    [
      'Writing("", "", [["Why", "Who meets it?", ""]])',
      'Writing("", "What is it?", [])',
      'Writing("", "What is it?", [["", "Who meets it?", ""]])',
    ].map((one) => said(inStack(one)).length > 0),
  ).toEqual([true, true, true]);
});
