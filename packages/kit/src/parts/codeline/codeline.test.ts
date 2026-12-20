import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a CodeLine is a line of code and the word of the press that copies it", () => {
  expect(
    said(inStack('CodeLine("bun run rollback:local", "Copy the line")')),
  ).toEqual([]);
  expect(said(inStack('CodeLine("", "Copy the line")'))).toEqual([
    'In root, CodeLine "code": Too small: expected string to have >=1 characters',
  ]);
  expect(said(inStack('CodeLine("bun run rollback:local", "")'))).toEqual([
    'In root, CodeLine "word": Too small: expected string to have >=1 characters',
  ]);
});
