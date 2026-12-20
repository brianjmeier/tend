import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("an Outlet takes nothing and holds nothing", () => {
  expect(said(inStack("Shell([Outlet()])"))).toEqual([]);
});
