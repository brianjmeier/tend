import { describe, expect, test } from "bun:test";

import { said } from "../../said";
import { inStack } from "../../test-support/stack";
import { Code } from "./code";

describe("Code", () => {
  test("accepts valid code, pseudocode, and diff blocks with in-range line annotations", () => {
    expect(said(Code.sample.text)).toEqual([]);
  });

  test("refuses annotations pointing past the last line or empty lines", () => {
    const oob = inStack(
      'Code("Short", "pseudocode", ["step 1", "step 2"], [[5, "Past end", "warn"]])',
    );
    expect(said(oob).join("\n")).toContain(
      "annotation points to line 5, and this Code block has only 2 lines",
    );
    const empty = inStack('Code("Empty", "code", [], [])');
    expect(said(empty).join("\n")).toContain(
      "lines is a list of 1 to 80 code lines",
    );
  });
});
