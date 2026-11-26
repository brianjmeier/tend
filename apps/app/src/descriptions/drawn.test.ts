import { expect, test } from "bun:test"

import { KIT } from "../../../../packages/kit/src/kit"
import { DRAWN } from "./drawn"

test("every part of the kit is drawn, in the kit's order, and nothing else is", () => {
  expect(DRAWN.map((drawing): string => drawing.name)).toEqual(KIT.map((part) => part.name))
})
