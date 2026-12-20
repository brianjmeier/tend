import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Shell holds any part, so a sidebar, bars, a body and a covering part all sit in it", () => {
  expect(
    said(
      inStack(
        'Shell([Sidebar("Gardens", [Gardens("Gardens")]), Bar("top", [Path("Where you are")]), Text("The body"), Bar("foot", [Theme()])])',
      ),
    ),
  ).toEqual([]);
});
