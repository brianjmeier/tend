import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a TimeField is a time of day to set, under its name", () => {
  expect(
    said(inStack('TimeField("Resets daily at", "07:30", @Do("reset"))')),
  ).toEqual([]);
  expect(
    said(inStack('TimeField("Resets daily at", "", @Do("reset"))')),
  ).toEqual([]);
  expect(said(inStack('TimeField("", "07:30", @Do("reset"))'))).toEqual([
    'In root, TimeField "name": Too small: expected string to have >=1 characters',
  ]);
});
