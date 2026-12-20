import { expect, test } from "bun:test";

import { saidShipped } from "../../said";
import { inStack } from "../../test-support/stack";

test("Reports are drawn under the title they are given, and a title is required", () => {
  expect(saidShipped(inStack('Reports("Health")'))).toEqual([]);
  expect(saidShipped(inStack("Reports()")).length).toBe(1);
});
