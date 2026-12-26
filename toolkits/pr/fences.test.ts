import { describe, expect, test } from "bun:test";

import { closesFence, opensFence, underOf } from "./fences";

const outside = (line: string): string | null => opensFence(line, 0);

describe("fences", () => {
  test("a fence opens on its own line, indented up to three spaces, with any info after it", () => {
    expect(["```", "   ```ts", "~~~~ shell", "    ```"].map(outside)).toEqual([
      "```",
      "```",
      "~~~~",
      null,
    ]);
  });

  test("a fence opens inside a list item, after its marker, however deep the list", () => {
    expect(
      [
        "- ```ts",
        "* ~~~",
        "1. ```",
        "12) ```sh",
        "  - ```",
        "    1. - ```",
      ].map(outside),
    ).toEqual(["```", "~~~", "```", "```", "```", "```"]);
  });

  test("a fence opens on a line below a list marker, indented as the item's content and up to three spaces more, and closes the same way", () => {
    expect([
      opensFence("    ```sh", 4),
      opensFence("       ```", 4),
      opensFence("        ```", 4),
      closesFence("```", "    ```", 4),
      closesFence("```", "    ```", 0),
    ]).toEqual(["```", "```", null, true, false]);
  });

  test("a list item's content starts after its marker and the spaces after it; a blank line keeps it, and a line less indented ends it", () => {
    expect([
      underOf("- one", 0),
      underOf("10. ten", 0),
      underOf("  - nested", 2),
      underOf("-     wide", 0),
      underOf("", 4),
      underOf("    more of it", 4),
      underOf("back out", 4),
    ]).toEqual([2, 4, 4, 2, 4, 4, 0]);
  });

  test("a run of backticks with a backtick later on its line is inline code, never a fence; a tilde fence may carry backticks after it", () => {
    expect(
      ["```code``` text", "``` a `b` c", "- ```x```", "~~~ `b`"].map(outside),
    ).toEqual([null, null, null, "~~~"]);
  });

  test("a fence closes only with a bare run of its own character at least as long, never with a list marker before it", () => {
    expect([
      closesFence("```", "  ```", 0),
      closesFence("```", "````", 0),
      closesFence("````", "```", 0),
      closesFence("```", "~~~", 0),
      closesFence("```", "``` ts", 0),
      closesFence("```", "- ```", 0),
    ]).toEqual([true, true, false, false, false, false]);
  });
});
