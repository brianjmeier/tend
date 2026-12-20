import { describe, expect, test } from "bun:test";

import { pairsDiff } from "./edits";

describe("a file edit's diff from pairs of old and new text", () => {
  test("pairs of old and new text read as removed then added lines, an empty side giving none", () => {
    expect(
      pairsDiff([
        { removed: "a\nb", added: "" },
        { removed: "", added: "c" },
      ]),
    ).toBe("-a\n-b\n+c");
  });

  test("a side that ends its last line adds no empty line after it", () => {
    expect(pairsDiff([{ removed: "", added: "one\ntwo\n" }])).toBe(
      "+one\n+two",
    );
  });
});
