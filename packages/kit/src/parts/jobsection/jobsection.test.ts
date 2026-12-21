import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw JobSection, which takes a job's id", () => {
  expect(said(inStack('JobSection("safety")'))).toEqual([]);
  expect(said(inStack("JobSection()")).length).toBe(1);
});
