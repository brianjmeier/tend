import { describe, expect, test } from "bun:test";

import { unseenEscaped } from "./unseen";

describe("what Tend writes of a drawer's text", () => {
  test("every bidi control, invisible or blank-looking character is written as its \\u code, so the line reads as what it holds", () => {
    const hidden = [
      "\u202E",
      "\u2066",
      "\u200B",
      "\u200D",
      "\uFEFF",
      "\u00AD",
      "\u00A0",
      "\u2028",
      "\u3164",
      "\uFE0F",
      "\u0007",
    ];
    expect(hidden.map(unseenEscaped)).toEqual([
      "\\u202E",
      "\\u2066",
      "\\u200B",
      "\\u200D",
      "\\uFEFF",
      "\\u00AD",
      "\\u00A0",
      "\\u2028",
      "\\u3164",
      "\\uFE0F",
      "\\u0007",
    ]);
  });

  test("a character past the first plane is written as its two \\u codes", () => {
    expect(unseenEscaped("a\u{E0041}b")).toBe("a\\uDB40\\uDC41b");
  });

  test("what is seen as it is stays as it is: letters of any script, marks, emoji and plain spaces", () => {
    const seen = 'pr.merge {"note":"café, naïve, 日本, مرحبا, 🙂 ok"}';
    expect(unseenEscaped(seen)).toBe(seen);
  });
});
