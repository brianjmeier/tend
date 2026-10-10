import { expect, test } from "bun:test"

import { composite, contrast, measurePairs } from "./token-contrast"
import { S2_LIGHT } from "./tokens"

test("black on white measures the maximum ratio", () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
})

test("a translucent colour is measured where it lands, not as its opaque value", () => {
  expect(composite("rgb(0 0 0 / 50%)", [255, 255, 255])).toEqual([127.5, 127.5, 127.5])
})

test("a palette whose muted text is too light fails exactly the pairs that draw it", () => {
  const failing = measurePairs({ ...S2_LIGHT, muted: "#bbbbbb" }).filter((result) => !result.passes)
  expect(failing.map((result) => result.label)).toEqual(["Muted text on paper", "Muted text on a selected row"])
})

test("an input edge too faint to find the field fails the non-text bar", () => {
  const edge = measurePairs({ ...S2_LIGHT, input_line: "#e0e0e0" }).find((result) => result.foreground === "input_line")
  expect(edge?.passes).toBe(false)
})
