import { expect, test } from "bun:test";

import { FIELD } from "./field";
import { FOCUS_RING } from "./primitives";

test("a kit field draws the app's one focus ring and nothing takes it off", () => {
  const classes = FIELD.split(" ");
  expect([
    FOCUS_RING.split(" ").filter((one) => !classes.includes(one)),
    classes.includes("outline-none"),
  ]).toEqual([[], false]);
});

test("a kit field enforces a 44px touch floor with min-height rather than fixing touch height, so multi-line h-auto callers can still grow on touch", () => {
  const classes = FIELD.split(" ");
  expect([
    classes.includes("touch:min-h-11"),
    classes.some((one) => /^touch:h-/.test(one)),
  ]).toEqual([true, false]);
});
