import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Compare } from "./compare";

describe("Compare", () => {
  test("accepts 2 to 4 Sides", () => {
    expect(said(Compare.sample.text)).toEqual([]);
  });

  test("refuses fewer than 2 Sides or non-Side children", () => {
    expect(
      said(
        inStack('Compare("One", [Side("Only", "plain", [Text("Hi")])])'),
      ).join("\n"),
    ).toContain("at least 2 Sides");
    expect(
      said(
        inStack(
          'Compare("Bad", [Text("Not a side"), Side("B", "good", [Text("B")])])',
        ),
      ).join("\n"),
    ).toContain("holds only Side");
  });
});
