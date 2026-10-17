import { base32Encode } from "./base32"

export const HOME_ID_PATTERN = /^(?:[a-z2-7]{26}|h2-[a-z2-7]{51}[aq])$/
const DOMAIN = "tend relay home id v2\0"

export const isHomeId = (value: unknown): value is string => typeof value === "string" && HOME_ID_PATTERN.test(value)

const digestOf = async (bytes: Uint8Array): Promise<Uint8Array> => {
  const domain = new TextEncoder().encode(DOMAIN)
  const material = new Uint8Array(domain.byteLength + bytes.byteLength)
  material.set(domain, 0)
  material.set(bytes, domain.byteLength)
  return new Uint8Array(await crypto.subtle.digest("SHA-256", material))
}

export const mintInstallationId = async (random: (count: number) => Uint8Array): Promise<string> => {
  const digest = await digestOf(random(32))
  return `h2-${base32Encode(digest)}`
}
