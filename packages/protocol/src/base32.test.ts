import { expect, test } from "bun:test"

import { base32Decode, base32Encode } from "./base32"

test("base32 round-trips and refuses letters outside its alphabet", () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 251, 252, 253, 254, 255, 42])
  expect(base32Decode(base32Encode(bytes))).toEqual(bytes)
  expect(base32Decode("not-base32!")).toBeUndefined()
})
