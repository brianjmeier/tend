import { expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";

test("a Piece names its work and its Tendy, may have no reference and no checks, and holds Ties and Holds", () => {
  expect(
    said(
      inStack(
        'Piece("Rate limiter", "t-reed", "Carrying it to main.", "#482", 11, 12, [Tie("waits for it", "t-moss"), Hold("t-pale-rush", "it", "Why.", @Do("lift"), @Do("keep"))])',
      ),
    ),
  ).toEqual([]);
  expect(
    said(inStack('Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [])')),
  ).toEqual([]);
  expect(
    said(inStack('Piece("Rate limiter", "t-reed", "Written.", "", -1, 0, [])'))
      .length,
  ).toBe(1);
  expect(
    said(
      inStack(
        'Piece("Rate limiter", "t-reed", "Written.", "", 0, 0, [Text("Loose")])',
      ),
    ),
  ).toEqual([
    "In root, Piece holds only Tie, Hold, so the Text put in it is left out",
  ]);
});
