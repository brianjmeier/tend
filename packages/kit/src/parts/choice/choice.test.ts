import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Choice names what is chosen from what it offers", () => {
  expect(said(inStack('Choice("Theme", "Light", ["Light", "Dark"], @Do("theme"))'))).toEqual([])
})
