import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("Listed is named by a region and holds nothing", () => {
  expect(said(inStack('Listed("landable")'))).toEqual([]);
  expect(said(inStack('Listed("")')).length).toBe(1);
});
