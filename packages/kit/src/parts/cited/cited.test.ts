import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Cited holds an author's words with the Facts they were written against", () => {
  expect(
    said(
      inStack(
        'Cited("summary", ["release", "decision"], "Waiting for your decision before the release.")',
      ),
    ),
  ).toEqual([]);
  expect(
    said(inStack('Cited("summary", [], "Waiting for your decision.")')),
  ).toEqual([expect.stringMatching(/^In root, Cited .*at least one/)]);
});
