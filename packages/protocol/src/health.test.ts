import { describe, expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { BuildId, BUILD_GRAMMAR } from "./health";

describe("a build's name", () => {
  test("is letters, digits, '.', '-', '_' and '+', at most 64 characters", () => {
    expect(
      ["next-2026.11.16_a", "7", "x".repeat(64), "0.1.4+0123456789ab"].map(
        (text) => BuildId.parse(text).kind,
      ),
    ).toEqual(["id", "id", "id", "id"]);
    expect(
      ["", "has space", "a/b", "x".repeat(65), "build:3", "ünï"].map(
        (text) => BuildId.parse(text).kind,
      ),
    ).toEqual([
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
      "refused",
    ]);
  });

  test("a refusal names the text and the grammar in words", () => {
    expect(BUILD_GRAMMAR).toBe("1 to 64 letters, digits, '.', '-', '_' or '+'");
    expect(decodeWith(BuildId, "a b")).toEqual({
      kind: "refused",
      why: `value: not a build's name: "a b" (${BUILD_GRAMMAR})`,
    });
  });
});
