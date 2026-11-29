import { expect, test } from "bun:test"

import { FIELD } from "./field"
import { FOCUS_RING } from "./primitives"

test("a kit field draws the app's one focus ring and nothing takes it off", () => {
  const classes = FIELD.split(" ")
  expect([FOCUS_RING.split(" ").filter((one) => !classes.includes(one)), classes.includes("outline-none")]).toEqual([[], false])
})
