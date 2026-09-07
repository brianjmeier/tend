/**
 * Device sessions: how a paired phone proves itself and what it holds
 * afterwards (mobile §3.2, revised 2026-08-30 for the away link).
 *
 * A device is paired with ONE credential, chosen by the page that paired:
 *
 * - `publicKey` — a P-256 keypair the page generated on a secure context
 *   (the tunnel's https). The private half never leaves the page's key
 *   store, not even to the page's own scripts; the daemon keeps the public
 *   half and asks for a fresh signature whenever a session opens.
 * - `secret` — a 48-hex secret minted by the daemon, kept as its digest.
 *   The only credential a plain-http page can hold (no WebCrypto there),
 *   so on the LAN the proof IS the secret: the same posture as a bearer.
 *
 * Either proof opens a SESSION — an opaque id the phone carries as a
 * cookie for an hour and renews quietly — so nothing long-lived ever rides
 * a request, and revoking a device ends its sessions at once. Sessions
 * live in memory: a daemon that restarts forgets them, and every phone
 * silently proves itself again on its next request.
 */

import { Effect } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { createHash, randomBytes, webcrypto } from "node:crypto"

import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"

export const SESSION_TTL_MS = 60 * 60_000
/** A phone that has not spoken through one of its sessions is offline. */
export const DEVICE_CONNECTION_TTL_MS = 45_000
export const NONCE_TTL_MS = 2 * 60_000
export const NONCE_MAX = 4096
/** A signed proof's clock may drift this far from the daemon's. */
export const PROOF_SKEW_MS = 2 * 60_000
export const SESSION_COOKIE = "tend_session"

export type DeviceCredentialRecord =
  | { readonly kind: "secret"; readonly digest: string }
  | { readonly kind: "publicKey"; readonly jwk: JsonWebKey }

export type SessionProof =
  | { readonly kind: "secret"; readonly secret: string }
  | {
      readonly kind: "signature"
      readonly nonce: string
      readonly ts: number
      /** base64url of the raw r||s ECDSA signature WebCrypto produces. */
      readonly signature: string
    }

export type RandomBytes = (count: number) => Uint8Array

const defaultRandom: RandomBytes = (count) => new Uint8Array(randomBytes(count))

export const digestSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex")

/** What a signature covers — the nonce binds it to one challenge, the
 *  device id to one device, the stamp to one moment. */
export const proofMessage = (nonce: string, deviceId: string, ts: number): string =>
  `${nonce}.${deviceId}.${ts}`

const P256_JWK_SHAPE = (value: unknown): value is JsonWebKey =>
  isRecord(value) &&
  value.kty === "EC" &&
  value.crv === "P-256" &&
  typeof value.x === "string" &&
  typeof value.y === "string" &&
  !("d" in value)

/** A public key as the page sent it — only the public half of a P-256
 *  key qualifies; anything carrying `d` is refused outright. */
export const decodePublicKey = (value: unknown): JsonWebKey | undefined =>
  P256_JWK_SHAPE(value)
    ? { kty: "EC", crv: "P-256", x: value.x, y: value.y }
    : undefined

export const decodeSessionProof = (value: unknown): SessionProof | undefined => {
  if (!isRecord(value)) return undefined
  if (value.kind === "secret" && typeof value.secret === "string") {
    return { kind: "secret", secret: value.secret }
  }
  if (
    value.kind === "signature" &&
    typeof value.nonce === "string" &&
    typeof value.ts === "number" &&
    Number.isFinite(value.ts) &&
    typeof value.signature === "string"
  ) {
    return { kind: "signature", nonce: value.nonce, ts: value.ts, signature: value.signature }
  }
  return undefined
}

const base64urlToBytes = (text: string): Uint8Array<ArrayBuffer> | undefined => {
  if (!/^[A-Za-z0-9_-]+$/.test(text)) return undefined
  return new Uint8Array(Buffer.from(text, "base64url"))
}

/** True when `signature` is the device key's signature over the message. */
export const verifySignedProof = async (
  jwk: JsonWebKey,
  message: string,
  signature: string,
): Promise<boolean> => {
  const bytes = base64urlToBytes(signature)
  if (bytes === undefined || bytes.length !== 64) return false
  try {
    const key = await webcrypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    )
    return await webcrypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      bytes,
      new TextEncoder().encode(message),
    )
  } catch {
    return false
  }
}

export type SessionOutcome =
  | { readonly kind: "opened"; readonly sessionId: string; readonly expiresAt: number }
  /** The proof did not prove this device. */
  | { readonly kind: "refused" }

export type SessionLedger = {
  /** A fresh challenge for a signed proof; good once, for two minutes. */
  nonce(): string
  open(
    device: { readonly id: string; readonly credential: DeviceCredentialRecord },
    proof: SessionProof,
  ): Promise<SessionOutcome>
  /** The device a live session names, or undefined once expired or ended. */
  deviceOf(sessionId: string): string | undefined
  /** Ends every session of one device — a revoke's other half. */
  endAllOf(deviceId: string): void
  /** Ends one session — a phone that pairs afresh drops its old one. */
  end(sessionId: string): void
  /** A live session spoke; false means the session has already ended. */
  heartbeat(sessionId: string): boolean
  /** Whether any live session for this device has spoken recently. */
  connected(deviceId: string): boolean
  /** Releases the in-memory liveness clock. */
  stop(): Promise<void>
}

export type SessionTimers = {
  readonly setTimeout: (callback: () => void, ms: number) => unknown
  readonly clearTimeout: (handle: unknown) => void
}

const systemTimers: SessionTimers = {
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
}

export const createSessionLedger = (options: {
  scope: DaemonScope
  now?: () => number
  random?: RandomBytes
  timers?: SessionTimers
}): SessionLedger => {
  const now = options.now ?? Date.now
  const random = options.random ?? defaultRandom
  const timers = options.timers ?? systemTimers
  const nonces = new Map<string, number>()
  const sessions = new Map<string, { deviceId: string; expiresAt: number }>()
  const heartbeats = new Map<string, number>()
  let heartbeatReaper: unknown
  let stopped = false
  const attempts = new Map<string, { epoch: number; pending: number }>()
  const scope = options.scope.child(() => {
    stopped = true
    timers.clearTimeout(heartbeatReaper)
    heartbeatReaper = undefined
    sessions.clear()
    nonces.clear()
    heartbeats.clear()
  })

  const armHeartbeatReaper = (): void => {
    if (stopped) return
    timers.clearTimeout(heartbeatReaper)
    heartbeatReaper = undefined
    let next: number | undefined
    for (const heardAt of heartbeats.values()) {
      const expiresAt = heardAt + DEVICE_CONNECTION_TTL_MS
      if (next === undefined || expiresAt < next) next = expiresAt
    }
    if (next === undefined) return
    heartbeatReaper = timers.setTimeout(() => {
      heartbeatReaper = undefined
      if (stopped) return
      const at = now()
      for (const [sessionId, heardAt] of heartbeats) {
        if (heardAt + DEVICE_CONNECTION_TTL_MS <= at || !sessions.has(sessionId)) {
          heartbeats.delete(sessionId)
        }
      }
      armHeartbeatReaper()
    }, Math.max(1, next - now()))
  }

  const sweep = (): void => {
    const at = now()
    for (const [nonce, born] of nonces) if (at - born > NONCE_TTL_MS) nonces.delete(nonce)
    for (const [id, session] of sessions) {
      if (session.expiresAt <= at) {
        sessions.delete(id)
        heartbeats.delete(id)
      }
    }
    for (const [id, heardAt] of heartbeats) {
      if (heardAt + DEVICE_CONNECTION_TTL_MS <= at) heartbeats.delete(id)
    }
  }

  return {
    nonce: () => {
      if (stopped || !scope.accepting) throw new Error("The device session ledger has stopped.")
      sweep()
      while (nonces.size >= NONCE_MAX) {
        const oldest = nonces.keys().next().value
        if (oldest === undefined) break
        nonces.delete(oldest)
      }
      const nonce = Buffer.from(random(16)).toString("hex")
      nonces.set(nonce, now())
      return nonce
    },
    open: (device, proof) => {
      if (stopped || !scope.accepting) return Promise.resolve({ kind: "refused" })
      const attempt = attempts.get(device.id) ?? { epoch: 0, pending: 0 }
      attempts.set(device.id, attempt)
      attempt.pending++
      const epoch = attempt.epoch
      const result = Promise.withResolvers<SessionOutcome>()
      scope.runFork(Effect.promise(async () => {
        try { result.resolve(await prove()) }
        catch (error) { result.reject(error) }
        finally {
          if (--attempt.pending === 0) attempts.delete(device.id)
        }
      }).pipe(Effect.uninterruptible))
      async function prove(): Promise<SessionOutcome> {
      sweep()
      let proven = false
      if (proof.kind === "secret") {
        proven =
          device.credential.kind === "secret" &&
          digestSecret(proof.secret) === device.credential.digest
      } else if (device.credential.kind === "publicKey") {
        const born = nonces.get(proof.nonce)
        /* The nonce is spent by the attempt, right or wrong. */
        nonces.delete(proof.nonce)
        proven =
          born !== undefined &&
          Math.abs(now() - proof.ts) <= PROOF_SKEW_MS &&
          (await verifySignedProof(
            device.credential.jwk,
            proofMessage(proof.nonce, device.id, proof.ts),
            proof.signature,
          ))
      }
      if (!proven || stopped || !scope.accepting || attempt.epoch !== epoch) return { kind: "refused" }
      const sessionId = Buffer.from(random(32)).toString("hex")
      const expiresAt = now() + SESSION_TTL_MS
      sessions.set(sessionId, { deviceId: device.id, expiresAt })
      return { kind: "opened", sessionId, expiresAt }
      }
      return result.promise
    },
    deviceOf: (sessionId) => {
      const session = sessions.get(sessionId)
      if (session === undefined) return undefined
      if (session.expiresAt <= now()) {
        sessions.delete(sessionId)
        heartbeats.delete(sessionId)
        armHeartbeatReaper()
        return undefined
      }
      return session.deviceId
    },
    endAllOf: (deviceId) => {
      const attempt = attempts.get(deviceId)
      if (attempt !== undefined) attempt.epoch++
      for (const [id, session] of sessions) {
        if (session.deviceId === deviceId) {
          sessions.delete(id)
          heartbeats.delete(id)
        }
      }
      armHeartbeatReaper()
    },
    end: (sessionId) => {
      sessions.delete(sessionId)
      heartbeats.delete(sessionId)
      armHeartbeatReaper()
    },
    heartbeat: (sessionId) => {
      const session = sessions.get(sessionId)
      if (session === undefined || session.expiresAt <= now()) {
        sessions.delete(sessionId)
        heartbeats.delete(sessionId)
        armHeartbeatReaper()
        return false
      }
      heartbeats.set(sessionId, now())
      armHeartbeatReaper()
      return true
    },
    connected: (deviceId) => {
      sweep()
      for (const sessionId of heartbeats.keys()) {
        if (sessions.get(sessionId)?.deviceId === deviceId) return true
      }
      return false
    },
    stop: () => scope.close(),
  }
}

/** The `Cookie` header's session, if it carries one. */
export const sessionCookieOf = (cookieHeader: string | null): string | undefined => {
  if (cookieHeader === null) return undefined
  for (const part of cookieHeader.split(";")) {
    const [name, ...rest] = part.trim().split("=")
    if (name === SESSION_COOKIE) {
      const value = rest.join("=")
      return /^[0-9a-f]{64}$/.test(value) ? value : undefined
    }
  }
  return undefined
}

/** The `Set-Cookie` line a fresh session travels back in: HttpOnly so no
 *  page script (an authored view included) can read it, SameSite=Strict
 *  so no other site can ride it, scoped to `/v1` so the app's own assets
 *  never see it, Secure whenever the phone reached the daemon over https. */
/** `base` is the path the page lives under when a relay carries it
 *  (`/h/<hostId>`), empty at home: the cookie must never leave that path. */
export const sessionCookieLine = (sessionId: string, secure: boolean, base = ""): string =>
  `${SESSION_COOKIE}=${sessionId}; Path=${base}/v1; Max-Age=${SESSION_TTL_MS / 1000}; HttpOnly; SameSite=Strict${
    secure ? "; Secure" : ""
  }`
