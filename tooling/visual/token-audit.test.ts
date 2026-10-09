import { expect, test } from "bun:test"

import { auditPalette, composite, contrast } from "./token-audit"
import { S2_LIGHT } from "../../packages/kit/src/tokens"

test("black on white measures the maximum ratio", () => {
  expect(contrast([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5)
})

test("a translucent colour is measured where it lands, not as its opaque value", () => {
  expect(composite("rgb(0 0 0 / 50%)", "#ffffff")).toEqual([127.5, 127.5, 127.5])
})

test("a palette whose muted text is too light fails that pair and only the pairs that use it", () => {
  const results = auditPalette("light", { ...S2_LIGHT, muted: "#bbbbbb" })
  const failing = results.filter((result) => !result.passes && result.foreground === "muted")
  expect(failing.map((result) => result.label)).toEqual(["Muted text on paper", "Muted text on a selected row"])
})
