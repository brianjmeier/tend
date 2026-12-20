import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Section has a name", () => {
  expect(
    said(inStack('Section("", "stack", [Text("Under no name")])')),
  ).toEqual([
    'In root, Section "name": Too small: expected string to have >=1 characters',
  ]);
});
