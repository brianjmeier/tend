import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Banner is one of four kinds and holds only presses, or none", () => {
  expect(
    said(
      inStack(
        'Banner("old-mini is out of reach", "Nothing was running there.", "reach", [])',
      ),
    ),
  ).toEqual([]);
  expect(
    said(
      inStack(
        'Banner("An update is ready", "Nothing running gets interrupted.", "update", [Press("Restart to update", "retry", @Do("restart"))])',
      ),
    ),
  ).toEqual([]);
  expect(said(inStack('Banner("Late", "It is late.", "late", [])'))).toEqual([
    expect.stringMatching(/^In root, Banner /),
  ]);
  expect(
    said(
      inStack(
        'Banner("An update is ready", "Nothing running gets interrupted.", "update", [Text("Restart")])',
      ),
    ),
  ).toEqual([
    "In root, Banner holds only Press, so the Text put in it is left out",
  ]);
});
