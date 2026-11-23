import { expect, test } from "bun:test"

import { seededCryptography } from "./crypto"

test("randomness that never draws a key a platform accepts fails the mint in words instead of drawing forever", async () => {
  const outOfRange = seededCryptography({ fill: (bytes) => bytes.fill(0xff) })
  await expect(outOfRange.mint("agree")).rejects.toThrow("no key could be minted from this randomness")
})
