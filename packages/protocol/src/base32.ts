const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"

export const base32Encode = (bytes: Uint8Array): string => {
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
  if (bits > 0) out += BASE32[(value << (5 - bits)) & 31]
  return out
}

export const base32Decode = (text: string): Uint8Array | undefined => {
  let bits = 0
  let value = 0
  const out: number[] = []
  for (const letter of text) {
    const index = BASE32.indexOf(letter)
    if (index === -1) return undefined
    value = ((value << 5) | index) >>> 0
    bits += 5
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255)
      bits -= 8
    }
  }
  return new Uint8Array(out)
}
