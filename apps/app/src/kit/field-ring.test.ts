import { expect, test } from "bun:test";

import {
  BOX_FOCUS_RING,
  FIELD_LINE_FOCUS,
  UNDERLINE_FOCUS_RING,
} from "./primitives";

test("a box shows its field's focus by its own line turning the accent colour, with no outline of its own", () => {
  expect([
    BOX_FOCUS_RING.includes(":focus-visible]:border-accent"),
    /\b(outline|ring)-/.test(BOX_FOCUS_RING),
  ]).toEqual([true, false]);
});

test("standalone fields and underlined boxes show keyboard focus in the accent colour", () => {
  expect(FIELD_LINE_FOCUS).toContain("focus-visible:border-accent");
  expect(UNDERLINE_FOCUS_RING).toContain(":focus-visible]:border-accent");
});
