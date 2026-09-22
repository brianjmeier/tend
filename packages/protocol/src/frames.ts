/**
 * The wire between a home (a Mac daemon) and the relay: JSON text frames for
 * control, binary frames for body bytes. A body chunk is a 4-byte big-endian
 * request id followed by the bytes — no base64 (a third more bytes and a
 * JSON parse per NDJSON line on a stream that carries thousands), no
 * ambiguity about what is text. The relay allocates every id on a home's
 * socket — requests and pipes from one counter — so a chunk's id says
 * which it belongs to.
 */

import type { RelayDoor } from "./relay-routes"

export const HOME_ID_PATTERN = /^[a-z2-7]{26}$/

export type RelayControl =
  /** The home's first frame: who it is. */
  | { t: "auth"; hostId: string; secret: string; generation?: number }
  /** A pre-enrolled machine's first frame: which installation route it owns. */
  | {
      t: "machine-auth"
      installationId: string
      machineRouteId: string
      generation: number
      secret: string
    }
  /** An authenticated owner proposes its already-staged successor. */
  | { t: "rotate"; generation: number; secret: string }
  /** The durable successor stands. The retiring socket closes next. */
  | { t: "rotated"; generation: number }
  /** The relay's answer: where the phone reaches this home. `version` is
   *  the relay's build (`<version>+<deploy stamp>`, or the version alone
   *  when the deploy left no stamp) and `doors` the doors it offers, from
   *  `RELAY_DOORS`; a daemon reads both tolerantly, so an older relay that
   *  says neither is still a relay. */
  | { t: "hello"; origin: string; base: string; version?: string; doors?: readonly RelayDoor[] }
  /** Application-level liveness for runtimes that cannot send WebSocket
   * protocol pings (notably a hibernating Cloudflare Durable Object). */
  | { t: "ping"; nonce: number }
  | { t: "pong"; nonce: number }
  | {
      t: "req"
      id: number
      method: string
      path: string
      headers: Record<string, string>
      /** The bounded JSON body, base64; upload JSON can itself contain a base64 file. */
      body?: string
    }
  /** The home's LIVE pairing code, as a digest — the relay can say which
   *  home a typed code belongs to without ever holding the code itself.
   *  `digest: null` clears it (spent, expired, or the gateway went off). */
  | { t: "code"; digest: string | null; expiresAt?: number }
  | { t: "res"; id: number; status: number; headers: Record<string, string> }
  | { t: "end"; id: number }
  /** Either side: the request is over before its end. */
  | { t: "abort"; id: number }
  | { t: "refused"; reason: string }
  /** The relay to the home: a phone opened a PIPE — a line the relay only
   *  carries. From here every chunk frame with this id is the phone's
   *  bytes, and every chunk frame the home sends with it goes to that
   *  phone, unread. What rides inside is the seal's (src/seal.ts). */
  | { t: "pipe-open"; id: number }
  /** Either side: that pipe is over. From the home, a close code and
   *  reason the phone should hear (the seal's refusal, say). */
  | { t: "pipe-close"; id: number; code?: number; reason?: string }

export const encodeChunk = (id: number, data: Uint8Array): Uint8Array => {
  const frame = new Uint8Array(4 + data.byteLength)
  new DataView(frame.buffer).setUint32(0, id)
  frame.set(data, 4)
  return frame
}

export const decodeChunk = (frame: Uint8Array): { id: number; data: Uint8Array } | undefined => {
  if (frame.byteLength < 4) return undefined
  const id = new DataView(frame.buffer, frame.byteOffset, 4).getUint32(0)
  return { id, data: frame.subarray(4) }
}

export const parseControl = (text: string): RelayControl | undefined => {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof value !== "object" || value === null || typeof (value as { t?: unknown }).t !== "string") {
    return undefined
  }
  return value as RelayControl
}

/** Base64 without Node's Buffer, so the same frames ride Bun and Workers. */
export const encodeBase64 = (bytes: Uint8Array): string => {
  let binary = ""
  for (let i = 0; i < bytes.byteLength; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

export const decodeBase64 = (text: string): Uint8Array => {
  const binary = atob(text)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** SHA-256 as hex through WebCrypto — the one digest both runtimes share. */
export const sha256Hex = async (text: string): Promise<string> => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("")
}


export const concatBytes = (chunks: readonly Uint8Array[], length = chunks.reduce((sum, chunk) => sum + chunk.byteLength, 0)): Uint8Array => {
  const result = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) { result.set(chunk, offset); offset += chunk.byteLength }
  return result
}
