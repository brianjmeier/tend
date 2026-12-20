import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Terminal has a name over its lines, which may be none yet", () => {
  expect(
    said(inStack('Terminal("Replaying Tuesday", ["$ replay", ""])')),
  ).toEqual([]);
  expect(said(inStack('Terminal("Replaying Tuesday", [])'))).toEqual([]);
  expect(said(inStack('Terminal("", [])'))).toEqual([
    expect.stringMatching(/^In root, Terminal /),
  ]);
});
