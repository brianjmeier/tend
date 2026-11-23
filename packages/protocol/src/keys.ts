import type { KeyPair } from "../../world/src/index"
import { isRecord } from "./decode"

const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"
const BASE64_URL = /^[A-Za-z0-9_-]*$/

export const base32Of = (bytes: Uint8Array): string => {
  let bits = 0
  let value = 0
  let out = ""
  for (const byte of bytes) {
    value = ((value << 8) | byte) >>> 0
    bits += 8
    while (bits >= 5) {
      out += BASE32[(value >>> (bits - 5)) & 31]
      bits -= 5
    }
  }
  return bits > 0 ? out + BASE32[(value << (5 - bits)) & 31] : out
}

export const fromBase32 = (text: string): Uint8Array | null => {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const letter of text) {
    const index = BASE32.indexOf(letter)
    if (index === -1) return null
    value = ((value << 5) | index) >>> 0
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}

export const base64UrlOf = (bytes: Uint8Array): string => {
  let binary = ""
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
}

export const fromBase64Url = (text: string): Uint8Array | null => {
  if (!BASE64_URL.test(text) || text.length % 4 === 1) return null
  const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (text.length % 4)) % 4))
  return Uint8Array.from(binary, (letter) => letter.charCodeAt(0))
}

const isP256Jwk = (value: unknown, isPrivate: boolean): value is JsonWebKey =>
  isRecord(value)
  && value.kty === "EC"
  && value.crv === "P-256"
  && typeof value.x === "string"
  && typeof value.y === "string"
  && (isPrivate ? typeof value.d === "string" : !("d" in value))

export const decodeKeyPair = (value: unknown): KeyPair | null => {
  if (!isRecord(value)) return null
  const { privateJwk, publicJwk } = value
  if (!isP256Jwk(privateJwk, true) || !isP256Jwk(publicJwk, false)) return null
  if (privateJwk.x !== publicJwk.x || privateJwk.y !== publicJwk.y) return null
  return { privateJwk, publicJwk }
}
