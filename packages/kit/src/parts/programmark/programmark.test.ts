import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a ProgramMark is the mark of a program kind, named", () => {
  expect(said(inStack('ProgramMark("pi", "Pi")'))).toEqual([]);
  expect(said(inStack('ProgramMark("", "Pi")'))).toEqual([
    'In root, ProgramMark "kind": Too small: expected string to have >=1 characters',
  ]);
  expect(said(inStack('ProgramMark("pi", "")'))).toEqual([
    'In root, ProgramMark "name": Too small: expected string to have >=1 characters',
  ]);
});
