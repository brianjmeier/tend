import { expect, test } from "bun:test";

import { said } from "../../said";

test("a Stack lays out only in the ways the kit draws", () => {
  expect(said('root = Stack("diagonal", [])')).toEqual([
    'In root, Stack field "/as" expects one of ["stack", "row", "cards"] but got "diagonal"',
  ]);
});
