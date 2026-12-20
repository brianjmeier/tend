import { describe, expect, test } from "bun:test";

import { filledInput, pressDrawnRefusal } from "./press-input";
import type { Press } from "./view";

const press = (input: Press["input"], open: readonly string[]): Press => ({
  label: "Merge",
  tool: "pr.merge",
  input,
  open,
  glyph: null,
});

describe("the input a press with open fields sends", () => {
  test("is its fixed fields with what is filled in its open ones, and nothing filled in elsewhere", () => {
    expect([
      filledInput(press({ pr: 42 }, ["method"]), {
        method: "squash",
        pr: 7,
        extra: true,
      }),
      filledInput(press({ pr: 42 }, []), { method: "squash" }),
    ]).toEqual([{ pr: 42, method: "squash" }, { pr: 42 }]);
  });

  test("a press over a tool that is not loaded is checked for its own shape, and not for fields only the tool knows", () => {
    expect([
      pressDrawnRefusal(press({ pr: 42 }, ["method"]), null),
      pressDrawnRefusal(press({ pr: 42 }, ["pr"]), null),
    ]).toEqual([
      null,
      '"Merge" fixes pr and leaves it open too: a field is fixed or left open, never both',
    ]);
  });
});
