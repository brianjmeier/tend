import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Need names the ask it shows, and only by name", () => {
  expect(said(inStack('Need("ask-cap")'))).toEqual([]);
  expect(said(inStack('Need("")')).length).toBe(1);
  expect(said(inStack("Need(3)")).length).toBe(1);
});
