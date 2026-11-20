import { expect, test } from "bun:test"

import { decodedOr, list, text } from "./decode"

test("a value that does not decode is answered by the fallback, and one that does is itself", () => {
  expect(decodedOr(list(text), ["jam"], [])).toEqual(["jam"])
  expect(decodedOr(list(text), null, [])).toEqual([])
  expect(decodedOr(list(text), ["jam", 3], ["none"])).toEqual(["none"])
})
