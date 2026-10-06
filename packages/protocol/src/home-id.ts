/** HOME ids identify an installation. Machine route ids remain separate,
 * random legacy-format ids; accepting one is never proof of owning a HOME. */
export const LEGACY_HOME_ID_PATTERN = /^[a-z2-7]{26}$/
export const SELF_CERTIFYING_HOME_ID_PATTERN = /^h2-[a-z2-7]{51}[aq]$/
export const HOME_ID_PATTERN = /^(?:[a-z2-7]{26}|h2-[a-z2-7]{51}[aq])$/
export const MACHINE_ROUTE_ID_PATTERN = /^[a-z2-7]{26}$/
export const HOME_SECRET_PATTERN = /^[0-9a-f]{64}$/
const DOMAIN = "tend relay home id v2\0"
const BASE32 = "abcdefghijklmnopqrstuvwxyz234567"

export const isHomeId = (value: unknown): value is string => typeof value === "string" && HOME_ID_PATTERN.test(value)
export const isLegacyHomeId = (value: unknown): value is string => typeof value === "string" && LEGACY_HOME_ID_PATTERN.test(value)
export const isMachineRouteId = (value: unknown): value is string => typeof value === "string" && MACHINE_ROUTE_ID_PATTERN.test(value)

/** Only a HOME with no standing owner may use this generation-zero birth
 * proof. Existing identities and authorized rotations never get reminted. */
export const homeIdFromSecret = async (secret: string, subtle: Pick<SubtleCrypto, "digest"> = crypto.subtle): Promise<string> => {
  if (!HOME_SECRET_PATTERN.test(secret)) throw new Error("The home transport secret is not canonical.")
  const digest = new Uint8Array(await subtle.digest("SHA-256", new TextEncoder().encode(DOMAIN + secret)))
  if (digest.byteLength !== 32) throw new Error("The home identity digest is invalid.")
  let bits = 0, held = 0, text = "h2-"
  for (const byte of digest) {
    held = ((held << 8) | byte) >>> 0
    bits += 8
    while (bits >= 5) { text += BASE32[(held >>> (bits - 5)) & 31]; bits -= 5 }
  }
  if (bits > 0) text += BASE32[(held << (5 - bits)) & 31]
  return text
}
