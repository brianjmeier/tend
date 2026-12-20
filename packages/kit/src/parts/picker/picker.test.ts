import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Picker may start with nothing picked", () => {
  expect(said(inStack('Picker("Role", "", ["Builder"], @Do("role"))'))).toEqual(
    [],
  );
});
