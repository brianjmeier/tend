import type { Cryptography, KeyPair, KeyUse, Random, Sealer } from "./index"

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const
const ECDSA = { name: "ECDSA", namedCurve: "P-256" } as const
const SIGNED = { name: "ECDSA", hash: "SHA-256" } as const
const SCALAR_BYTES = 32
const SHARED_BITS = 256
const P256_SCALAR_PKCS8 = Uint8Array.from([
  0x30, 0x41, 0x02, 0x01, 0x00, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01, 0x06, 0x08, 0x2a, 0x86,
  0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x04, 0x27, 0x30, 0x25, 0x02, 0x01, 0x01, 0x04, 0x20,
])
const MOST_RANDOM_AT_ONCE = 65_536
const MINT_TRIES = 8

export const systemRandom: Random = {
  fill: (bytes) => {
    for (let at = 0; at < bytes.length; at += MOST_RANDOM_AT_ONCE) {
      crypto.getRandomValues(bytes.subarray(at, at + MOST_RANDOM_AT_ONCE))
    }
  },
}

const owned = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy
}

const algorithmOf = (use: KeyUse) => (use === "agree" ? ECDH : ECDSA)

const usagesOf = (use: KeyUse): KeyUsage[] => (use === "agree" ? ["deriveBits"] : ["sign"])

const keyOfScalar = async (scalar: Uint8Array, use: KeyUse): Promise<CryptoKey | null> => {
  const der = new Uint8Array(P256_SCALAR_PKCS8.length + SCALAR_BYTES)
  der.set(P256_SCALAR_PKCS8)
  der.set(scalar, P256_SCALAR_PKCS8.length)
  try {
    return await crypto.subtle.importKey("pkcs8", der, algorithmOf(use), true, usagesOf(use))
  } catch {
    return null
  }
}

const pairOf = async (key: CryptoKey): Promise<KeyPair> => {
  const { x, y, d } = await crypto.subtle.exportKey("jwk", key)
  return { privateJwk: { kty: "EC", crv: "P-256", x, y, d }, publicJwk: { kty: "EC", crv: "P-256", x, y } }
}

const publicKeyOf = async (jwk: JsonWebKey, algorithm: typeof ECDH | typeof ECDSA, usages: KeyUsage[]): Promise<CryptoKey | null> => {
  if ("d" in jwk) return null
  try {
    return await crypto.subtle.importKey("jwk", jwk, algorithm, true, usages)
  } catch {
    return null
  }
}

const pointKeyOf = async (point: Uint8Array): Promise<CryptoKey | null> => {
  try {
    return await crypto.subtle.importKey("raw", owned(point), ECDH, false, [])
  } catch {
    return null
  }
}

const sealerOf = (key: CryptoKey): Sealer => ({
  seal: async (nonce, plain) => new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: owned(nonce) }, key, owned(plain))),
  open: async (nonce, sealed) => {
    try {
      return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: owned(nonce) }, key, owned(sealed)))
    } catch {
      return null
    }
  },
})

type Mint = (use: KeyUse) => Promise<KeyPair>

const generated: Mint = async (use) => pairOf((await crypto.subtle.generateKey(algorithmOf(use), true, use === "agree" ? ["deriveBits"] : ["sign", "verify"])).privateKey)

const drawnFrom =
  (random: Random): Mint =>
  async (use) => {
    const scalar = new Uint8Array(SCALAR_BYTES)
    for (let tries = 0; tries < MINT_TRIES; tries += 1) {
      random.fill(scalar)
      const key = await keyOfScalar(scalar, use)
      if (key !== null) return pairOf(key)
    }
    throw new Error(`After ${MINT_TRIES} tries, no key could be minted from this randomness.`)
  }

const cryptographyWith = (mint: Mint): Cryptography => ({
  mint,
  point: async (publicJwk) => {
    const key = await publicKeyOf(publicJwk, ECDH, [])
    return key === null ? null : new Uint8Array(await crypto.subtle.exportKey("raw", key))
  },
  agree: async (privateJwk, point) => {
    const mine = await crypto.subtle.importKey("jwk", privateJwk, ECDH, false, ["deriveBits"])
    const theirs = await pointKeyOf(point)
    if (theirs === null) return null
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirs }, mine, SHARED_BITS))
  },
  sign: async (privateJwk, message) => {
    const key = await crypto.subtle.importKey("jwk", privateJwk, ECDSA, false, ["sign"])
    return new Uint8Array(await crypto.subtle.sign(SIGNED, key, owned(message)))
  },
  verify: async (publicJwk, message, signature) => {
    const key = await publicKeyOf(publicJwk, ECDSA, ["verify"])
    if (key === null) return false
    return crypto.subtle.verify(SIGNED, key, owned(signature), owned(message))
  },
  digest: async (bytes) => new Uint8Array(await crypto.subtle.digest("SHA-256", owned(bytes))),
  derive: async (secret, salt, info, length) => {
    const key = await crypto.subtle.importKey("raw", owned(secret), "HKDF", false, ["deriveBits"])
    return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: owned(salt), info: owned(info) }, key, length * 8))
  },
  sealer: async (key) => sealerOf(await crypto.subtle.importKey("raw", owned(key), "AES-GCM", false, ["encrypt", "decrypt"])),
})

export const systemCryptography: Cryptography = cryptographyWith(generated)

export const seededCryptography = (random: Random): Cryptography => cryptographyWith(drawnFrom(random))
