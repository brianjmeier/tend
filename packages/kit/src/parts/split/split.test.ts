import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Split } from "./split";

describe("Split", () => {
  test("accepts 2 or 3 children across equal, wide-left, and wide-right ratios", () => {
    expect(said(Split.sample.text)).toEqual([]);
    expect(
      said(inStack('Split("equal", [Text("A"), Text("B"), Text("C")])')),
    ).toEqual([]);
  });

  test("refuses 1 child or more than 3 children", () => {
    expect(
      said(inStack('Split("equal", [Text("Only")])')).join("\n"),
    ).toContain("Split holds 2 or 3 children");
    expect(
      said(
        inStack('Split("equal", [Text("1"), Text("2"), Text("3"), Text("4")])'),
      ).join("\n"),
    ).toContain("Split holds 2 or 3 children");
  });
});
