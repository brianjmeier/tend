import { expect, test } from "bun:test"

import { inStack, said } from "../../said"

test("a Badge takes only the tones the kit draws", () => {
  expect(said(inStack('Badge("Late", "red")')).map((one) => one.split(":")[0])).toEqual(["root Badge"])
})
