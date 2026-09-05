/**
 * Pairing, the pure half (mobile §2): the code a phone types, the credential
 * it keeps, and the one exchange between them — `POST /v1/pair` on the
 * daemon's network arm, open to anyone holding a live code.
 *
 * What the phone keeps afterwards — a keypair on https, a secret on plain
 * http — and how it opens a session with it is device-credential.ts's.
 */

import { PAIRING_CODE_ALPHABET, normalizePairingCode } from "../../../protocol/src/wire-vocabulary"
import { wirePath } from "./wire-path"

/** The daemon's code alphabet — one spelling, shared with the desk that mints. */
export const PAIRING_ALPHABET = PAIRING_CODE_ALPHABET

const alphabet = new Set(PAIRING_ALPHABET)
const completeCode = new RegExp(`^[${PAIRING_ALPHABET}]{4}-[${PAIRING_ALPHABET}]{4}$`)

/** What a typed code becomes as it is typed: uppercase, the alphabet only,
 *  eight characters at most, a dash after the fourth (`7KQ4-M2XD`). */
export const formatPairingCode = (raw: string): string => {
  const letters = [...normalizePairingCode(raw)].filter((c) => alphabet.has(c)).slice(0, 8)
  if (letters.length <= 4) return letters.join("")
  return `${letters.slice(0, 4).join("")}-${letters.slice(4).join("")}`
}

export const isCompletePairingCode = (formatted: string): boolean =>
  completeCode.test(formatted)

/** The QR's fragment — `#pair=7KQ4-M2XD` — read back as a formatted code,
 *  or null when the fragment carries no (whole) code. */
export const pairingCodeFromHash = (hash: string): string | null => {
  const match = /^#pair=([^&]+)/.exec(hash)
  if (match === null) return null
  let raw: string
  try {
    raw = decodeURIComponent(match[1]!)
  } catch {
    /* A mangled fragment is no code, not a crash before the first frame. */
    return null
  }
  const code = formatPairingCode(raw)
  return isCompletePairingCode(code) ? code : null
}

/** The QR's other half — `#pair=…&key=<fingerprint>` — the seal key's
 *  fingerprint this Mac is pinned by from now on (src/seal.ts); null when
 *  the fragment carries none or not a whole one. */
export const sealFingerprintFromHash = (hash: string): string | null => {
  const match = /[#&]key=([a-z2-7]{32})(?:&|$)/.exec(hash)
  return match === null ? null : match[1]!
}

/** A short name for the device, from the only thing a page knows about it. */
export const deviceNameGuess = (userAgent: string, maxTouchPoints = 0): string => {
  if (/android/i.test(userAgent)) return "Android device"
  if (/iphone/i.test(userAgent)) return "iPhone"
  if (/ipad/i.test(userAgent)) return "iPad"
  /* iPadOS wears a Macintosh user agent; the touch points tell it apart. */
  if (/macintosh/i.test(userAgent)) return maxTouchPoints > 1 ? "iPad" : "Mac browser"
  return "Device"
}

/** What a page can fetch with — narrower than Bun's `typeof fetch`, so a
 *  plain arrow (or a test fake) qualifies. */
export type FetchLike = (
  input: string,
  init?: RequestInit,
) => Promise<Response>

/** The device's storage and key vault live in device-credential.ts; the
 *  names below stay importable from here for the callers that grew up
 *  around pairing. */
export {
  DEVICE_STORE_KEY,
  createStorageDeviceStore,
  type DeviceStore,
  type StoredDevice,
} from "./device-credential"

/** What a successful exchange answers: the device's id, and — only when
 *  the page paired without a key — the secret it will prove with. */
export interface PairedDevice {
  readonly deviceId: string
  readonly token?: string
}

export type PairOutcome =
  | { readonly kind: "paired"; readonly device: PairedDevice }
  /** The daemon answered and said no — wrong code, burnt code, too many tries. */
  | { readonly kind: "refused"; readonly message: string }
  /** Nothing answered like a Tend daemon. */
  | { readonly kind: "unreachable"; readonly message: string }

export const REFUSED_SENTENCE = "That code was refused."
export const UNREACHABLE_SENTENCE = "Tend is not answering."

/** The exchange: a code, a name and (on a secure context) the public half
 *  of the device's key in; the device's id — and a secret, when no key was
 *  offered — out. */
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
      /* A page that offered no key must get a secret back; a page that
         did must not — anything else is not a Tend daemon answering. */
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
