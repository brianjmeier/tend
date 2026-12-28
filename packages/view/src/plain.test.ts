import { describe, expect, test } from "bun:test";

import { gistOf, plainWordsOf } from "./plain";

describe("words read without their marks", () => {
  test("a gist is the first line that says something, with headings, links, code and emphasis read as words", () => {
    expect(
      gistOf(
        "\n  ## The **preview** page ([#5221](https://example.com/5221))\nmore",
      ),
    ).toBe("The preview page (#5221)");
  });

  test("plain words keep every line as its own sentence, so a preview over two lines loses its marks on both and does not run them together", () => {
    expect(
      plainWordsOf(
        "> Landed `a1b2c3d` on *main*\n\n- See [the preview](https://example.com) and ``run it``",
      ),
    ).toBe("Landed a1b2c3d on main. See the preview and run it");
  });

  test("the list markers the open message draws are read as words; underscores, tildes and plus signs stay as it shows them", () => {
    expect(
      plainWordsOf(
        "1. Fixed _the_ test\n2) Dropped ~~the old~~ path\n* Kept read_only_flag\n+ Done",
      ),
    ).toBe(
      "Fixed _the_ test. Dropped ~~the old~~ path. Kept read_only_flag + Done",
    );
  });

  test("a line that already ends a sentence, leads into the next, or wraps a sentence the next line goes on with keeps its own mark", () => {
    expect([
      plainWordsOf('Done!\nWhy?\nSteps:\n- One,\n- Two ("fixed.")\n- 3 left'),
      plainWordsOf("Opened the preview\nfor review\n2 checks wait"),
    ]).toEqual([
      'Done! Why? Steps: One, Two ("fixed.") 3 left',
      "Opened the preview for review. 2 checks wait",
    ]);
  });
});
