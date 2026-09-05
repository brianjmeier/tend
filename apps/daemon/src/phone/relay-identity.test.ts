import { expect, test } from "bun:test"

import { mintRelayIdentity } from "./relay-identity"

test("relay identities preserve the established base32 route and 256-bit secret contract", () => {
  const answers = [
    new Uint8Array(32).fill(0),
    new Uint8Array(32).fill(0xab),
  ]
  const identity = mintRelayIdentity(() => answers.shift()!)

  expect(identity).toEqual({
    id: "a".repeat(26),
    secret: "ab".repeat(32),
  })
  expect(answers).toEqual([])
})

test("relay routes rejection-sample bytes outside the uniform base32 range", () => {
  const answers = [
    new Uint8Array(32).fill(255),
    new Uint8Array(32).fill(3),
    new Uint8Array(32).fill(0xcd),
  ]
  const identity = mintRelayIdentity(() => answers.shift()!)

  expect(identity).toEqual({
    id: "d".repeat(26),
    secret: "cd".repeat(32),
  })
  expect(answers).toEqual([])
})
