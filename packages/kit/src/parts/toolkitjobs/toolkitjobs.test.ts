import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a garden's description may draw ToolkitJobs, which takes nothing", () => {
  expect(said(inStack("ToolkitJobs()"))).toEqual([]);
  expect(said(inStack('ToolkitJobs("models")')).length).toBe(1);
});
