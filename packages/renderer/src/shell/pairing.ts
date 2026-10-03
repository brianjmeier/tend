
import { PAIRING_CODE_ALPHABET, normalizePairingCode } from "../../../protocol/src/wire-vocabulary"
import { wirePath } from "./wire-path"

export const PAIRING_ALPHABET = PAIRING_CODE_ALPHABET

const alphabet = new Set(PAIRING_ALPHABET)
const completeCode = new RegExp(`^[${PAIRING_ALPHABET}]{4}-[${PAIRING_ALPHABET}]{4}$`)

export const formatPairingCode = (raw: string): string => {
  const letters = [...normalizePairingCode(raw)].filter((c) => alphabet.has(c)).slice(0, 8)
  if (letters.length <= 4) return letters.join("")
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`
}

export const isCompletePairingCode = (formatted: string): boolean =>
  completeCode.test(formatted)

export const pairingCodeFromHash = (hash: string): string | null => {
  const match = /^#pair=([^&]+)/.exec(hash)
  if (match === null) return null
  let raw: string
  try {
    raw = decodeURIComponent(match[1]!)
  } catch {
    return null
  }
  const code = formatPairingCode(raw)
  return isCompletePairingCode(code) ? code : null
}

export const sealFingerprintFromHash = (hash: string): string | null => {
  const match = /[#&]key=([a-z2-7]{32})(?:&|$)/.exec(hash)
  return match === null ? null : match[1]!
}

export const deviceNameGuess = (userAgent: string, maxTouchPoints = 0): string => {
  if (/android/i.test(userAgent)) return "Android device"
  if (/iphone/i.test(userAgent)) return "iPhone"
  if (/ipad/i.test(userAgent)) return "iPad"
  if (/macintosh/i.test(userAgent)) return maxTouchPoints > 1 ? "iPad" : "Mac browser"
  return "Device"
}

export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>

export {
  DEVICE_STORE_KEY,
  createStorageDeviceStore,
  type DeviceStore,
  type StoredDevice,
} from "./device-credential"

export interface PairedDevice {
  readonly deviceId: string
  readonly token?: string
}

export type PairOutcome =
  | { readonly kind: "paired"; readonly device: PairedDevice }
  | { readonly kind: "refused"; readonly message: string }
  | { readonly kind: "unreachable"; readonly message: string }

export const REFUSED_SENTENCE = "That code was refused."
export const UNREACHABLE_SENTENCE = "Tend is not answering."

export const pairWithCode = async ({
  fetch: doFetch,
  code,
  name,
  publicKey,
}: {
  readonly fetch: FetchLike
  readonly code: string
  readonly name: string
  readonly publicKey?: JsonWebKey | undefined
}): Promise<PairOutcome> => {
  let response: Response
  try {
    response = await doFetch(wirePath("/v1/pair"), {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ code, name, ...(publicKey === undefined ? {} : { publicKey }) }),
    })
  } catch {
    return { kind: "unreachable", message: UNREACHABLE_SENTENCE }
  }
  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    payload = undefined
  }
  if (response.ok) {
    if (
      typeof payload === "object" &&
      payload !== null &&
      typeof (payload as { deviceId?: unknown }).deviceId === "string"
    ) {
      const { token, deviceId } = payload as { token?: unknown; deviceId: string }
      const secret = typeof token === "string" ? token : undefined
      if ((publicKey === undefined) !== (secret !== undefined)) {
        return { kind: "unreachable", message: UNREACHABLE_SENTENCE }
      }
      return { kind: "paired", device: { deviceId, ...(secret === undefined ? {} : { token: secret }) } }
    }
    return { kind: "unreachable", message: UNREACHABLE_SENTENCE }
  }
  if (response.status === 403 || response.status === 429) {
    return { kind: "refused", message: REFUSED_SENTENCE }
  }
  return { kind: "unreachable", message: UNREACHABLE_SENTENCE }
}
