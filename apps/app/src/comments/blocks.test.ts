import { describe, expect, test } from "bun:test";

import { blocksOf } from "./blocks";

const PAGE = [
  "# Rounding",
  "",
  "Round **half to even** on every `invoice` line.",
  "",
  "- Line totals round once.",
  "- Credits too.",
  "",
  "## Credits",
  "",
  "Credits round the [same way](https://example.test).",
].join("\n");

describe("a markdown page's blocks", () => {
  test("are named by their tag and their place among the page's blocks of that tag", () => {
    expect(blocksOf(PAGE).map((block) => block.selector)).toEqual([
      "h1:nth-of-type(1)",
      "p:nth-of-type(1)",
      "ul:nth-of-type(1)",
      "h2:nth-of-type(1)",
      "p:nth-of-type(2)",
    ]);
  });

  test("hold the words a person reads, without the marks that drew them", () => {
    expect(blocksOf(PAGE).map((block) => block.words)).toEqual([
      "Rounding",
      "Round half to even on every invoice line.",
      "Line totals round once. Credits too.",
      "Credits",
      "Credits round the same way.",
    ]);
  });

  test("name an ordered list, a quote, a code block and a table by their own tags", () => {
    const page = [
      "1. one",
      "",
      "> said",
      "",
      "```ts",
      "const a = 1",
      "```",
      "",
      "| A | B |",
      "| - | - |",
      "| 1 | 2 |",
    ].join("\n");
    expect(
      blocksOf(page).map((block) => [block.selector, block.words]),
    ).toEqual([
      ["ol:nth-of-type(1)", "one"],
      ["blockquote:nth-of-type(1)", "said"],
      ["pre:nth-of-type(1)", "const a = 1"],
      ["table:nth-of-type(1)", "A B 1 2"],
    ]);
  });
});
