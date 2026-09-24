/**
 * Device sessions: how a paired phone proves itself and what it holds
 * afterwards (mobile §3.2, revised 2026-08-30 for the away link).
 *
 * A device is paired with ONE credential, chosen by the page that paired:
 *
 * - `publicKey` — a P-256 keypair the page generated on a secure context
 *   (the native door's loopback, or https). The private half never leaves
 *   the page's key store, not even to the page's own scripts; the daemon
 *   keeps the public half and asks for a fresh signature whenever a session
 *   opens. The signature names its audience — the route and the seal of the
 *   door it came by — so one key opens a route only with a proof made for
 *   that route (D038, amended by LD-10a).
 * - `secret` — a 48-hex secret minted by the daemon, kept as its digest.
 *   The only credential a plain-http page can hold (no WebCrypto there),
 *   so on the LAN the proof IS the secret: the same posture as a bearer.
 *   It names no audience, so the gateway accepts it only at the home's own
 *   doors, never on a machine's route.
 *
 * Either proof opens a SESSION — an opaque id the phone carries as a
 * cookie for an hour and renews quietly — so nothing long-lived ever rides
 * a request, and revoking a device ends its sessions at once. Sessions
 * live in memory: a daemon that restarts forgets them, and every phone
 * silently proves itself again on its next request.
 */

import { Effect } from "effect"
import type { DaemonScope } from "../runtime/daemon-runtime"
import { realTimers, type Timers } from "../runtime/timers"
import { createLivenessLedger } from "../runtime/liveness"
import { createHash, randomBytes, webcrypto } from "node:crypto"

import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import {
  isProofRoute,
  isSealFingerprint,
  sessionProofMessage,
  SESSION_PROOF_VERSION,
  type LineAudience,
  type SessionProof,
} from "../../../../packages/protocol/src/phone-gateway-wire"

export type { LineAudience, SessionProof }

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

export type RandomBytes = (count: number) => Uint8Array

const defaultRandom: RandomBytes = (count) => new Uint8Array(randomBytes(count))

export const digestSecret = (secret: string): string =>
  createHash("sha256").update(secret).digest("hex")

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

/** A signature in the first format, which named no audience: the phone's
 *  app is out of date, and says so rather than seeming unpaired. */
export type OutdatedProof = { readonly kind: "outdated" }

export const decodeSessionProof = (value: unknown): SessionProof | OutdatedProof | undefined => {
  if (!isRecord(value)) return undefined
  if (value.kind === "secret" && typeof value.secret === "string") {
    return { kind: "secret", secret: value.secret }
  }
  if (
    value.kind !== "signature" ||
    typeof value.nonce !== "string" ||
    typeof value.ts !== "number" ||
    !Number.isFinite(value.ts) ||
    typeof value.signature !== "string"
  ) {
    return undefined
  }
  if (value.version === undefined || value.version === 1) return { kind: "outdated" }
  if (value.version !== SESSION_PROOF_VERSION || !isProofRoute(value.route) || !isSealFingerprint(value.fingerprint)) {
    return undefined
  }
  return {
    kind: "signature",
    version: SESSION_PROOF_VERSION,
    nonce: value.nonce,
    ts: value.ts,
    route: value.route,
    fingerprint: value.fingerprint,
    signature: value.signature,
  }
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
  /** `audience` is the door the proof arrived by — its route and its
   *  current seal — as the gateway knows it, never as the request says.
   *  A signed proof opens only when it names exactly that audience; a door
   *  with none opens no signed session. */
  open(
    device: { readonly id: string; readonly credential: DeviceCredentialRecord },
    proof: SessionProof,
    audience?: LineAudience,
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


export const createSessionLedger = (options: {
  scope: DaemonScope
  now?: () => number
  random?: RandomBytes
  timers?: Timers
}): SessionLedger => {
  const now = options.now ?? Date.now
  const random = options.random ?? defaultRandom
  const timers = options.timers ?? realTimers
  const nonces = new Map<string, number>()
  const sessions = new Map<string, { deviceId: string; expiresAt: number }>()
  /* Heard-from sessions, reaped at the earliest expiry by the ledger's own
     timer; the ledger arms and re-arms itself on every change. */
  const heartbeats = createLivenessLedger<string>({ ttlMs: DEVICE_CONNECTION_TTL_MS, now, timers })
  let stopped = false
  const attempts = new Map<string, { epoch: number; pending: number }>()
  const scope = options.scope.child(() => {
    stopped = true
    sessions.clear()
    nonces.clear()
    heartbeats.clear()
  })

  const sweep = (): void => {
    const at = now()
    for (const [nonce, born] of nonces) if (at - born > NONCE_TTL_MS) nonces.delete(nonce)
    for (const [id, session] of sessions) {
      if (session.expiresAt <= at) {
        sessions.delete(id)
        heartbeats.forget(id)
      }
    }
    heartbeats.expire(at)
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
    open: (device, proof, audience) => {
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
        /* The signature is checked over this door's own audience, never
           the one the proof claims: a proof made for another route, or
           relabelled after signing, does not verify here. */
        proven =
          born !== undefined &&
          audience !== undefined &&
          proof.route === audience.route &&
          proof.fingerprint === audience.fingerprint &&
          Math.abs(now() - proof.ts) <= PROOF_SKEW_MS &&
          (await verifySignedProof(
            device.credential.jwk,
            sessionProofMessage(proof.nonce, device.id, proof.ts, audience),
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
        heartbeats.forget(sessionId)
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
          heartbeats.forget(id)
        }
      }
    },
    end: (sessionId) => {
      sessions.delete(sessionId)
      heartbeats.forget(sessionId)
    },
    heartbeat: (sessionId) => {
      const session = sessions.get(sessionId)
      if (session === undefined || session.expiresAt <= now()) {
        sessions.delete(sessionId)
        heartbeats.forget(sessionId)
        return false
      }
      heartbeats.heard(sessionId, undefined)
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
export const sessionCookieLine = (sessionId: string, secure: boolean): string =>
  `${SESSION_COOKIE}=${sessionId}; Path=/v1; Max-Age=${SESSION_TTL_MS / 1000}; HttpOnly; SameSite=Strict${
    secure ? "; Secure" : ""
  }`
