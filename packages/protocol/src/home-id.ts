export const HOME_ID_PATTERN = /^(?:[a-z2-7]{26}|h2-[a-z2-7]{51}[aq])$/
export const MACHINE_ROUTE_ID_PATTERN = /^[a-z2-7]{26}$/
const DOMAIN = "tend relay home id v2\0"
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"

export const isHomeId = (value: unknown): value is string => typeof value === "string" && HOME_ID_PATTERN.test(value)
export const isMachineRouteId = (value: unknown): value is string => typeof value === "string" && MACHINE_ROUTE_ID_PATTERN.test(value)

const digestOf = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const domain = new TextEncoder().encode(DOMAIN)
  const material = new Uint8Array(domain.byteLength + bytes.byteLength)
  material.set(domain, 0)
  material.set(bytes, domain.byteLength)
  return new Uint8Array(await crypto.subtle.digest("SHA-256", material))
}

export const mintInstallationId = async (random: (count: number) => Uint8Array): Promise<string> => {
  const digest = await digestOf(random(32))
  if (digest.byteLength !== 32) throw new Error("The installation identity digest is invalid.")
  let bits = 0, held = 0, text = "h2-"
  for (const byte of digest) {
    held = ((held << 8) | byte) >>> 0
    bits += 8
    while (bits >= 5) { text += BASE32[(held >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits > 0) text += BASE32[(held << (5 - bits)) & 31]
  return text
}
