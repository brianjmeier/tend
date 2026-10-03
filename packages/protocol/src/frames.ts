
import type { RelayDoor } from "./relay-routes"

export const HOME_ID_PATTERN = /^[a-z2-7]{26}$/

export type RelayControl =
  | { t: "auth"; hostId: string; secret: string; generation?: number }
  | {
      t: "machine-auth"
      installationId: string
      machineRouteId: string
      generation: number
      secret: string
    }
  | { t: "rotate"; generation: number; secret: string }
  | { t: "rotated"; generation: number }
  | { t: "hello"; origin: string; base: string; version?: string; doors?: readonly RelayDoor[] }
  | { t: "ping"; nonce: number }
  | { t: "pong"; nonce: number }
  | {
      t: "req"
      id: number
      method: string
      path: string
      headers: Record<string, string>
      body?: string
    }
  | { t: "code"; digest: string | null; expiresAt?: number }
  | { t: "res"; id: number; status: number; headers: Record<string, string> }
  | { t: "end"; id: number }
  | { t: "abort"; id: number }
  | { t: "refused"; reason: string }
  | { t: "pipe-open"; id: number }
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
