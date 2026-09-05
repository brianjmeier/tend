/**
 * The seal: end-to-end privacy between a phone and its home, above whatever
 * carries the bytes. A relay, a LAN, a public IPv6 door — every one of them
 * sees the same thing through the seal: nothing.
 *
 * The home holds one static P-256 key, minted at first run and kept with the
 * gateway document. Its FINGERPRINT (32 base32 letters — the first 20 bytes
 * of SHA-256 over the raw public point) rides the pairing QR beside the code,
 * and is the only thing a phone must remember to recognise its home again:
 * a relay that hands the phone another home, or a network that plays one,
 * cannot produce a welcome under that fingerprint.
 *
 * The handshake is one round trip, Noise XK in spirit with the static key
 * pinned by fingerprint:
 *
 *   phone → home   hello    = [1][phone's ephemeral point][fingerprint the phone expects]
 *   home  → phone  welcome  = [1][home's static point][home's ephemeral point][a sealed empty frame]
 *
 * The phone checks the static point against the fingerprint it holds before
 * it derives anything. Two agreements — the phone's ephemeral against the
 * home's static key (so only the fingerprint's holder can open the line)
 * and the phone's ephemeral against the home's ephemeral (so a static key
 * stolen later opens no past line) — feed HKDF-SHA256 salted with the
 * transcript; out come one AES-256-GCM key per direction. Each direction
 * counts its frames from zero into the nonce, so a replayed, dropped, or
 * reordered frame breaks the seal instead of passing. The welcome's sealed
 * empty frame is the home proving it derived the same keys; the phone opens
 * it before it trusts anything else. The phone is not authenticated here —
 * that is the device session's job (device-sessions.ts), which rides inside.
 *
 * What rides inside is the relay's own vocabulary (relay/frames.ts): a
 * control frame is a JSON envelope, a chunk is `[4-byte id][bytes]`. Here a
 * one-byte kind in front tells them apart, since everything through the
 * seal is binary.
 *
 * Pure WebCrypto: the same file runs in the daemon, in the phone's page, and
 * serves as the reference for a native port — the Rust launcher proxy is the
 * named next step. No node imports.
 */

import { REQUEST_FRAME_BOUND } from "../../../../packages/protocol/src/request-limits"

export const SEAL_VERSION = 1
/** The fingerprint as it rides a QR: 20 bytes as 32 base32 letters. */
export const SEAL_FINGERPRINT_BYTES = 20
export const SEAL_FINGERPRINT_PATTERN = /^[a-z2-7]{32}$/
/** A raw, uncompressed P-256 point: 0x04, x, y. */
const POINT_BYTES = 65
const TAG_BYTES = 16
const HELLO_BYTES = 1 + POINT_BYTES + SEAL_FINGERPRINT_BYTES
const WELCOME_BYTES = 1 + POINT_BYTES + POINT_BYTES + TAG_BYTES
/** One bounded AEAD message, including base64 upload request controls. */
export const SEAL_FRAME_BOUND = REQUEST_FRAME_BOUND

const ECDH = { name: "ECDH", namedCurve: "P-256" } as const
const HKDF_INFO = "tend seal v1"

export type SealKey = {
  /** The private half — JWK with `d`; the gateway document keeps it. */
  readonly privateJwk: JsonWebKey
  readonly publicJwk: JsonWebKey
}

/** Both ends of an open line: seal what you send, open what you hear. */
export type Seal = {
  seal(plain: Uint8Array): Promise<Uint8Array>
  /** Throws `SealBroken` on anything but the next frame from the other end. */
  open(sealed: Uint8Array): Promise<Uint8Array>
}

export class SealBroken extends Error {
  constructor(why: string) {
    super(`The seal is broken: ${why}.`)
    this.name = "SealBroken"
  }
}

type Subtle = SubtleCrypto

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

const concat = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0))
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.byteLength
  }
  return out
}

/** A fresh Uint8Array over its own ArrayBuffer — what WebCrypto wants. */
const own = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => {
  const copy = new Uint8Array(new ArrayBuffer(bytes.byteLength))
  copy.set(bytes)
  return copy
}

const rawPoint = async (subtle: Subtle, key: CryptoKey): Promise<Uint8Array> =>
  new Uint8Array(await subtle.exportKey("raw", key))

const importPoint = (subtle: Subtle, point: Uint8Array): Promise<CryptoKey> =>
  subtle.importKey("raw", own(point), ECDH, true, [])

export const mintSealKey = async (subtle: Subtle): Promise<SealKey> => {
  const pair = await subtle.generateKey(ECDH, true, ["deriveBits"])
  return {
    privateJwk: await subtle.exportKey("jwk", pair.privateKey),
    publicJwk: await subtle.exportKey("jwk", pair.publicKey),
  }
}

/** The public half of a stored key, as the document may carry it. */
export const decodeSealKey = (value: unknown): SealKey | undefined => {
  if (typeof value !== "object" || value === null) return undefined
  const { privateJwk, publicJwk } = value as { privateJwk?: unknown; publicJwk?: unknown }
  const isJwk = (jwk: unknown, withD: boolean): jwk is JsonWebKey =>
    typeof jwk === "object" &&
    jwk !== null &&
    (jwk as JsonWebKey).kty === "EC" &&
    (jwk as JsonWebKey).crv === "P-256" &&
    typeof (jwk as JsonWebKey).x === "string" &&
    typeof (jwk as JsonWebKey).y === "string" &&
    (withD ? typeof (jwk as JsonWebKey).d === "string" : !("d" in (jwk as object)))
  if (!isJwk(privateJwk, true) || !isJwk(publicJwk, false)) return undefined
  return { privateJwk, publicJwk }
}

const fingerprintBytes = async (subtle: Subtle, point: Uint8Array): Promise<Uint8Array> =>
  new Uint8Array(await subtle.digest("SHA-256", own(point))).subarray(0, SEAL_FINGERPRINT_BYTES)

/** The fingerprint a QR carries for this key. */
export const sealFingerprint = async (subtle: Subtle, publicJwk: JsonWebKey): Promise<string> => {
  const key = await subtle.importKey("jwk", publicJwk, ECDH, true, [])
  return base32Encode(await fingerprintBytes(subtle, await rawPoint(subtle, key)))
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => {
  if (a.byteLength !== b.byteLength) return false
  let differ = 0
  for (let i = 0; i < a.byteLength; i += 1) differ |= a[i]! ^ b[i]!
  return differ === 0
}

const agree = async (subtle: Subtle, mine: CryptoKey, theirs: CryptoKey): Promise<Uint8Array> =>
  new Uint8Array(await subtle.deriveBits({ name: "ECDH", public: theirs }, mine, 256))

const nonceFor = (counter: bigint): Uint8Array<ArrayBuffer> => {
  const nonce = new Uint8Array(new ArrayBuffer(12))
  new DataView(nonce.buffer).setBigUint64(4, counter)
  return nonce
}

const rawAead = (subtle: Subtle, raw: Uint8Array, use: KeyUsage): Promise<CryptoKey> =>
  subtle.importKey("raw", own(raw), "AES-GCM", false, [use])

/** Both directions' keys from the agreements and the transcript, each
 *  imported for the one use this end has for it. */
const keysFor = async (
  subtle: Subtle,
  role: "home" | "phone",
  agreements: Uint8Array[],
  transcript: Uint8Array,
): Promise<{ send: CryptoKey; hear: CryptoKey }> => {
  const ikm = await subtle.importKey("raw", own(concat(...agreements)), "HKDF", false, ["deriveBits"])
  const salt = new Uint8Array(await subtle.digest("SHA-256", own(transcript)))
  const bits = new Uint8Array(
    await subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt, info: new TextEncoder().encode(HKDF_INFO) },
      ikm,
      512,
    ),
  )
  const phoneToHome = bits.subarray(0, 32)
  const homeToPhone = bits.subarray(32, 64)
  return role === "home"
    ? { send: await rawAead(subtle, homeToPhone, "encrypt"), hear: await rawAead(subtle, phoneToHome, "decrypt") }
    : { send: await rawAead(subtle, phoneToHome, "encrypt"), hear: await rawAead(subtle, homeToPhone, "decrypt") }
}

const createSeal = (subtle: Subtle, keys: { readonly send: CryptoKey; readonly hear: CryptoKey }): Seal => {
  let sent = 0n
  let heard = 0n
  return {
    seal: async (plain) => {
      if (plain.byteLength > SEAL_FRAME_BOUND) throw new SealBroken("a frame larger than the seal carries")
      const nonce = nonceFor(sent)
      sent += 1n
      return new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce }, keys.send, own(plain)))
    },
    open: async (sealed) => {
      if (sealed.byteLength < TAG_BYTES) throw new SealBroken("a frame too short to be sealed")
      if (sealed.byteLength > SEAL_FRAME_BOUND + TAG_BYTES) {
        throw new SealBroken("a frame larger than the seal carries")
      }
      let plain: ArrayBuffer
      try {
        plain = await subtle.decrypt({ name: "AES-GCM", iv: nonceFor(heard) }, keys.hear, own(sealed))
      } catch {
        throw new SealBroken("a frame that is not the next one from the other end")
      }
      heard += 1n
      return new Uint8Array(plain)
    },
  }
}

export type HomeSealOutcome =
  | { readonly kind: "opened"; readonly welcome: Uint8Array; readonly seal: Seal }
  /** The hello was not one, or named another home's key. */
  | { readonly kind: "refused"; readonly why: string }

/** The home's half: read a hello, answer a welcome, hold the line. */
export const homeSeal = async (subtle: Subtle, key: SealKey, hello: Uint8Array): Promise<HomeSealOutcome> => {
  if (hello.byteLength !== HELLO_BYTES || hello[0] !== SEAL_VERSION) {
    return { kind: "refused", why: "not a hello this seal knows" }
  }
  const phonePoint = hello.subarray(1, 1 + POINT_BYTES)
  const expected = hello.subarray(1 + POINT_BYTES)
  const staticPrivate = await subtle.importKey("jwk", key.privateJwk, ECDH, false, ["deriveBits"])
  const staticPoint = await rawPoint(subtle, await subtle.importKey("jwk", key.publicJwk, ECDH, true, []))
  if (!sameBytes(await fingerprintBytes(subtle, staticPoint), expected)) {
    return { kind: "refused", why: "the phone expects another home" }
  }
  let phoneEphemeral: CryptoKey
  try {
    phoneEphemeral = await importPoint(subtle, phonePoint)
  } catch {
    return { kind: "refused", why: "the hello's point is not on the curve" }
  }
  const ephemeral = await subtle.generateKey(ECDH, true, ["deriveBits"])
  const ephemeralPoint = await rawPoint(subtle, ephemeral.publicKey)
  const agreements = [
    await agree(subtle, staticPrivate, phoneEphemeral),
    await agree(subtle, ephemeral.privateKey, phoneEphemeral),
  ]
  const transcript = concat(hello, staticPoint, ephemeralPoint)
  const seal = createSeal(subtle, await keysFor(subtle, "home", agreements, transcript))
  const proof = await seal.seal(new Uint8Array(0))
  return {
    kind: "opened",
    welcome: concat(new Uint8Array([SEAL_VERSION]), staticPoint, ephemeralPoint, proof),
    seal,
  }
}

export type PhoneHello = {
  readonly hello: Uint8Array
  /** Throws `SealBroken` unless the welcome came from the fingerprint's holder. */
  finish(welcome: Uint8Array): Promise<Seal>
}

/** The phone's half: say hello to the home behind `fingerprint`, then
 *  finish with its welcome. */
export const phoneHello = async (subtle: Subtle, fingerprint: string): Promise<PhoneHello> => {
  const expected = base32Decode(fingerprint)
  if (
    !SEAL_FINGERPRINT_PATTERN.test(fingerprint) ||
    expected === undefined ||
    expected.byteLength !== SEAL_FINGERPRINT_BYTES
  ) {
    throw new SealBroken("that is not a home's fingerprint")
  }
  const ephemeral = await subtle.generateKey(ECDH, true, ["deriveBits"])
  const hello = concat(new Uint8Array([SEAL_VERSION]), await rawPoint(subtle, ephemeral.publicKey), expected)
  let finished = false
  return {
    hello,
    finish: async (welcome) => {
      if (finished) throw new SealBroken("this hello was already finished")
      finished = true
      if (welcome.byteLength !== WELCOME_BYTES || welcome[0] !== SEAL_VERSION) {
        throw new SealBroken("not a welcome this seal knows")
      }
      const staticPoint = welcome.subarray(1, 1 + POINT_BYTES)
      const ephemeralPoint = welcome.subarray(1 + POINT_BYTES, 1 + POINT_BYTES + POINT_BYTES)
      const proof = welcome.subarray(1 + POINT_BYTES + POINT_BYTES)
      if (!sameBytes(await fingerprintBytes(subtle, staticPoint), expected)) {
        throw new SealBroken("the welcome is another home's")
      }
      let homeStatic: CryptoKey
      let homeEphemeral: CryptoKey
      try {
        homeStatic = await importPoint(subtle, staticPoint)
        homeEphemeral = await importPoint(subtle, ephemeralPoint)
      } catch {
        throw new SealBroken("the welcome's points are not on the curve")
      }
      const agreements = [
        await agree(subtle, ephemeral.privateKey, homeStatic),
        await agree(subtle, ephemeral.privateKey, homeEphemeral),
      ]
      const transcript = concat(hello, staticPoint, ephemeralPoint)
      const seal = createSeal(subtle, await keysFor(subtle, "phone", agreements, transcript))
      const opened = await seal.open(proof)
      if (opened.byteLength !== 0) throw new SealBroken("the welcome's proof is not empty")
      return seal
    },
  }
}

// ---------------------------------------------------------------------------
// What rides inside: the relay's frames, kinded.
// ---------------------------------------------------------------------------

const KIND_CONTROL = 0
const KIND_CHUNK = 1

export type PlainFrame =
  | { readonly kind: "control"; readonly text: string }
  | { readonly kind: "chunk"; readonly id: number; readonly data: Uint8Array }

export const encodePlainControl = (text: string): Uint8Array =>
  concat(new Uint8Array([KIND_CONTROL]), new TextEncoder().encode(text))

export const encodePlainChunk = (id: number, data: Uint8Array): Uint8Array => {
  const frame = new Uint8Array(1 + 4 + data.byteLength)
  frame[0] = KIND_CHUNK
  new DataView(frame.buffer).setUint32(1, id)
  frame.set(data, 5)
  return frame
}

export const decodePlain = (frame: Uint8Array): PlainFrame | undefined => {
  if (frame.byteLength < 1) return undefined
  if (frame[0] === KIND_CONTROL) {
    try {
      return { kind: "control", text: new TextDecoder("utf-8", { fatal: true }).decode(frame.subarray(1)) }
    } catch {
      return undefined
    }
  }
  if (frame[0] === KIND_CHUNK && frame.byteLength >= 5) {
    const id = new DataView(frame.buffer, frame.byteOffset + 1, 4).getUint32(0)
    return { kind: "chunk", id, data: frame.subarray(5) }
  }
  return undefined
}

export type SealedRead =
  | { readonly kind: "frame"; readonly frame: PlainFrame }
  /** The line ends: the seal would not open it, or what opened is not a
   *  frame. Both ends say the same thing, so it is said once. */
  | { readonly kind: "broken"; readonly why: string }

/** Open the next frame from the other end and read what rides inside. */
export const readSealed = async (seal: Seal, sealed: Uint8Array): Promise<SealedRead> => {
  let plain: Uint8Array
  try {
    plain = await seal.open(sealed)
  } catch (error) {
    return { kind: "broken", why: error instanceof Error ? error.message : "the seal is broken" }
  }
  const frame = decodePlain(plain)
  return frame === undefined ? { kind: "broken", why: "a frame that is not one" } : { kind: "frame", frame }
}
