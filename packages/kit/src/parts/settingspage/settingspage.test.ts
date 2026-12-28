import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a SettingsPage holds the sections and any other part, and must be given what it holds", () => {
  expect(
    said(
      inStack(
        'SettingsPage([JobSection("gardens"), Text("Ask the Tendy for the rest."), JobSection("look")])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack("SettingsPage()")).length).toBe(1);
});
