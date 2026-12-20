import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("an Open names its word, its glyph and one of Tend's own pages", () => {
  expect(
    said(
      inStack(
        'Open("Settings", "settings", "settings")',
        'Open("The kit", "list", "kit")',
        'Open("Home", "home", "home")',
        'Open("Health", "health", "health")',
        'Open("Archive", "archive", "archive")',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Open("Away", "home", "somewhere")')).length).toBe(1);
});
