import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Proposals is named by a region and holds nothing", () => {
  expect(said(inStack('Proposals("asks")'))).toEqual([]);
  expect(said(inStack('Proposals("")')).length).toBe(1);
});
