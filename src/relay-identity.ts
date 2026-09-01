/** Shared generation for opaque relay routes; documents own their authority. */

import { randomBytes } from "node:crypto"

export type RandomSource = (bytes: number) => Uint8Array

export type RelayIdentity = {
  readonly id: string
  readonly secret: string
}

export const RELAY_ROUTING_ID_PATTERN = /^[a-z2-7]{26}$/
export const RELAY_SECRET_PATTERN = /^[0-9a-f]{64}$/

export const secureRandom: RandomSource = (bytes) =>
  new Uint8Array(randomBytes(bytes))

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"

export const mintRelayIdentity = (
  random: RandomSource = secureRandom,
): RelayIdentity => {
  const letters: string[] = []
  while (letters.length < 26) {
    for (const byte of random(32)) {
      if (byte >= 224) continue
      letters.push(BASE32[byte % 32]!)
      if (letters.length === 26) break
    }
  }
  return {
    id: letters.join(""),
    secret: Buffer.from(random(32)).toString("hex"),
  }
}
