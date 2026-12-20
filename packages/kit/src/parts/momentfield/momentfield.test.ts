import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a MomentField is a date and time to set in a named time zone, under its name", () => {
  expect(
    said(
      inStack(
        'MomentField("Until", "2026-12-01T09:00:00.000Z", "Europe/Zurich", @Do("until"))',
      ),
    ),
  ).toEqual([]);
  expect(
    said(inStack('MomentField("Until", "", "UTC", @Do("until"))')),
  ).toEqual([]);
  expect(said(inStack('MomentField("Until", "", "", @Do("until"))'))).toEqual([
    'In root, MomentField "zone": Too small: expected string to have >=1 characters',
  ]);
});
