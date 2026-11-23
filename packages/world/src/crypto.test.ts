import { expect, test } from "bun:test"

import { cryptographyOf } from "./crypto"

test("randomness that never draws a key a platform accepts fails the mint in words instead of drawing forever", async () => {
  const outOfRange = cryptographyOf({ fill: (bytes) => bytes.fill(0xff) })
  await expect(outOfRange.mint("agree")).rejects.toThrow("no key could be minted from this randomness")
})
