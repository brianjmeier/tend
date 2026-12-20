import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Title of the wrong kind is named with the part it belongs to", () => {
  expect(said(inStack("Title(3)", 'Text("Still here")'))).toEqual([
    'In root, Title field "/words" expects string but got number',
  ]);
});
