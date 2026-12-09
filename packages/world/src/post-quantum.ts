import { ml_kem768_x25519 } from "@noble/post-quantum/hybrid.js"
import { ml_dsa65 } from "@noble/post-quantum/ml-dsa.js"

import { platform, systemRandom } from "./crypto"
import { KEY_SECRET_BYTES, type Cryptography, type Random } from "./index"

const ENCAPSULATION_RANDOM_BYTES = 64

const SIGNING_RANDOM_BYTES = 32

const drawn = (random: Random, length: number): Uint8Array => {
  const bytes = new Uint8Array(length)
  random.fill(bytes)
  return bytes
}

const unlessThrown = <T>(work: () => T): T | null => {
  try {
    return work()
  } catch {
    return null
  }
}

export const cryptographyOf = (random: Random): Cryptography => ({
  mint: async (use) => {
    const secret = drawn(random, KEY_SECRET_BYTES)
    return { secret, public: (use === "agree" ? ml_kem768_x25519 : ml_dsa65).keygen(secret).publicKey }
  },
  encapsulate: async (publicKey) =>
    unlessThrown(() => {
      const { cipherText, sharedSecret } = ml_kem768_x25519.encapsulate(publicKey, drawn(random, ENCAPSULATION_RANDOM_BYTES))
      return { cipherText, secret: sharedSecret }
    }),
  decapsulate: async (secret, cipherText) => unlessThrown(() => ml_kem768_x25519.decapsulate(cipherText, secret)),
  sign: async (secret, message) => ml_dsa65.sign(message, ml_dsa65.keygen(secret).secretKey, { extraEntropy: drawn(random, SIGNING_RANDOM_BYTES) }),
  verify: async (publicKey, message, signature) => unlessThrown(() => ml_dsa65.verify(signature, message, publicKey)) ?? false,
  ...platform,
})

export const systemCryptography: Cryptography = cryptographyOf(systemRandom)
