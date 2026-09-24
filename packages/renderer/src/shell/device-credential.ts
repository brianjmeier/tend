/**
 * The phone's credential and the session it opens with it (mobile §3.2,
 * revised for the away link).
 *
 * Two credentials, one port, chosen by where the page runs:
 *
 * - On a SECURE context (the native door's loopback, or https) the page
 *   owns a P-256 keypair whose private half is non-extractable and lives in
 *   IndexedDB — no script on this origin, an authored context view
 *   included, can read it, though any of them can ask it to sign. A session
 *   opens with a signature over a nonce the daemon just issued and the
 *   audience the door named for it: the route and its seal fingerprint
 *   (D038, amended by LD-10a). One key serves every route; a proof made for
 *   one opens no other. A script a machine serves can still sign for any
 *   route, which is why D038 keeps machine phone doors out of automatic
 *   setup.
 * - On plain http (the LAN) `crypto.subtle` does not exist, so the page
 *   holds the 48-hex secret the daemon minted at pairing, in localStorage —
 *   readable by any script on the origin, the posture a bearer always had.
 *   A session opens by sending the secret once.
 *
 * Either way the session itself is an HttpOnly cookie the daemon sets: no
 * script ever sees it, and every request rides it with `credentials:
 * "include"`. What the page keeps between launches is only the device id
 * and which kind of credential it holds.
 */

import type { FetchLike } from "./pairing"
import {
  decodeLineAudience,
  decodeSessionAnswer,
  LINE_AUDIENCE_HEADER,
  SESSION_PROOF_OUTDATED_CODE,
  SESSION_PROOF_VERSION,
  sessionProofMessage,
  type LineAudience,
  type SessionProof,
} from "../../../protocol/src/phone-gateway-wire"
import { wirePath } from "./wire-path"

export const DEVICE_STORE_KEY = "tend.device"
export const KEY_DATABASE = "tend-device"
export const KEY_STORE = "keys"

export type StoredDevice = {
  readonly deviceId: string
  readonly credential:
    | { readonly kind: "secret"; readonly token: string }
    | { readonly kind: "key" }
  /** The home this device is paired to, as the seal knows it: the
   *  fingerprint from the pairing QR (src/seal.ts). A device paired
   *  before the seal existed remembers none. */
  readonly home?: { readonly fingerprint: string }
}

const SEAL_FINGERPRINT = /^[a-z2-7]{32}$/

/** The home a stored record names — nothing at all when it names none. */
const homeOf = (parsed: Record<string, unknown>): { home?: { readonly fingerprint: string } } => {
  const home = parsed.home as Record<string, unknown> | undefined
  return typeof home?.fingerprint === "string" && SEAL_FINGERPRINT.test(home.fingerprint)
    ? { home: { fingerprint: home.fingerprint } }
    : {}
}

export interface DeviceStore {
  readonly read: () => StoredDevice | null
  readonly write: (device: StoredDevice | null) => void
}

/** The remembered device — tolerant on the way in: the shape before
 *  sessions (`{token, deviceId}`) is a secret credential by another name. */
export const createStorageDeviceStore = (storage: Storage): DeviceStore => ({
  read: () => {
    try {
      const raw = storage.getItem(DEVICE_STORE_KEY)
      if (raw === null) return null
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (typeof parsed !== "object" || parsed === null) return null
      const deviceId = parsed.deviceId
      if (typeof deviceId !== "string") return null
      if (typeof parsed.token === "string") {
        return { deviceId, credential: { kind: "secret", token: parsed.token } }
      }
      const credential = parsed.credential as Record<string, unknown> | undefined
      if (credential?.kind === "key") return { deviceId, credential: { kind: "key" }, ...homeOf(parsed) }
      if (credential?.kind === "secret" && typeof credential.token === "string") {
        return { deviceId, credential: { kind: "secret", token: credential.token }, ...homeOf(parsed) }
      }
      return null
    } catch {
      return null
    }
  },
  write: (device) => {
    try {
      if (device === null) storage.removeItem(DEVICE_STORE_KEY)
      else storage.setItem(DEVICE_STORE_KEY, JSON.stringify(device))
    } catch {
      /* Storage refused (private mode, quota): the session still opens,
         the phone just will not remember. */
    }
  },
})

/** Where the keypair sleeps. IndexedDB keeps a CryptoKey as itself, so a
 *  non-extractable key stays non-extractable across launches. */
export interface KeyVault {
  readonly save: (deviceId: string, pair: CryptoKeyPair) => Promise<void>
  readonly load: (deviceId: string) => Promise<CryptoKeyPair | null>
  readonly forget: (deviceId: string) => Promise<void>
}

export const createIndexedDbKeyVault = (indexedDB: IDBFactory): KeyVault => {
  const open = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open(KEY_DATABASE, 1)
      request.onupgradeneeded = () => {
        request.result.createObjectStore(KEY_STORE)
      }
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  const inStore = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const database = await open()
    try {
      return await new Promise<T>((resolve, reject) => {
        const request = work(database.transaction(KEY_STORE, mode).objectStore(KEY_STORE))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
    } finally {
      database.close()
    }
  }
  return {
    save: (deviceId, pair) => inStore("readwrite", (store) => store.put(pair, deviceId)).then(() => {}),
    load: async (deviceId) =>
      ((await inStore<unknown>("readonly", (store) => store.get(deviceId))) as
        | CryptoKeyPair
        | undefined) ?? null,
    forget: (deviceId) => inStore("readwrite", (store) => store.delete(deviceId)).then(() => {}),
  }
}

export const createMemoryKeyVault = (): KeyVault => {
  const pairs = new Map<string, CryptoKeyPair>()
  return {
    save: async (deviceId, pair) => {
      pairs.set(deviceId, pair)
    },
    load: async (deviceId) => pairs.get(deviceId) ?? null,
    forget: async (deviceId) => {
      pairs.delete(deviceId)
    },
  }
}

export type { SessionProof }

/** What a key signs for: the daemon's nonce and the audience the native
 *  door named on the answer that carried it. */
export type SessionChallenge = { readonly nonce: string; readonly audience: LineAudience }

const base64url = (bytes: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

export interface DeviceCredentialPorts {
  /** `crypto.subtle` on a secure context; undefined on plain http. */
  readonly subtle: SubtleCrypto | undefined
  readonly vault: KeyVault
  readonly store: DeviceStore
  readonly now?: () => number
}

export interface Enrolment {
  /** The public half to send with the pairing code — absent on plain http,
   *  where the daemon mints a secret instead. */
  readonly publicKey: JsonWebKey | undefined
  /** Remember the device the daemon answered with — and the home's
   *  fingerprint when the QR carried one. */
  readonly remember: (
    deviceId: string,
    token: string | undefined,
    home?: { readonly fingerprint: string },
  ) => Promise<StoredDevice>
}

export interface DeviceCredentialPort {
  /** "key" on a secure context, "secret" on plain http. */
  readonly mode: () => "key" | "secret"
  readonly remembered: () => StoredDevice | null
  /** Start a pairing: a keypair on a secure context, nothing on http. */
  readonly enrol: () => Promise<Enrolment>
  /** The proof for one session, for the remembered device. A key proves
   *  only a challenge — a nonce and the audience it is for; a secret needs
   *  none. */
  readonly prove: (device: StoredDevice, challenge?: SessionChallenge) => Promise<SessionProof | null>
  readonly forget: () => Promise<void>
}

export const createDeviceCredentialPort = (ports: DeviceCredentialPorts): DeviceCredentialPort => {
  const now = ports.now ?? Date.now
  const mode = (): "key" | "secret" => (ports.subtle === undefined ? "secret" : "key")
  return {
    mode,
    remembered: () => ports.store.read(),
    enrol: async () => {
      const subtle = ports.subtle
      if (subtle === undefined) {
        return {
          publicKey: undefined,
          remember: async (deviceId, token, home) => {
            if (token === undefined) throw new Error("The daemon paired this device without a secret.")
            const device: StoredDevice = {
              deviceId,
              credential: { kind: "secret", token },
              ...(home === undefined ? {} : { home }),
            }
            ports.store.write(device)
            return device
          },
        }
      }
      const pair = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, [
        "sign",
        "verify",
      ])
      const exported = await subtle.exportKey("jwk", pair.publicKey)
      return {
        publicKey: { kty: "EC", crv: "P-256", x: exported.x, y: exported.y },
        remember: async (deviceId, _token, home) => {
          await ports.vault.save(deviceId, pair)
          const device: StoredDevice = {
            deviceId,
            credential: { kind: "key" },
            ...(home === undefined ? {} : { home }),
          }
          ports.store.write(device)
          return device
        },
      }
    },
    prove: async (device, challenge) => {
      if (device.credential.kind === "secret") {
        return { kind: "secret", secret: device.credential.token }
      }
      const subtle = ports.subtle
      if (subtle === undefined || challenge === undefined) return null
      const pair = await ports.vault.load(device.deviceId)
      if (pair === null) return null
      const { nonce, audience } = challenge
      const ts = now()
      const signature = await subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        pair.privateKey,
        new TextEncoder().encode(sessionProofMessage(nonce, device.deviceId, ts, audience)),
      )
      return {
        kind: "signature",
        version: SESSION_PROOF_VERSION,
        nonce,
        ts,
        route: audience.route,
        fingerprint: audience.fingerprint,
        signature: base64url(signature),
      }
    },
    forget: async () => {
      const device = ports.store.read()
      ports.store.write(null)
      if (device?.credential.kind === "key") await ports.vault.forget(device.deviceId)
    },
  }
}

// ---------------------------------------------------------------------------
// Opening a session.
// ---------------------------------------------------------------------------

export type SessionOpening =
  /** The cookie is set; `expiresAt` says for how long. */
  | { readonly kind: "opened"; readonly expiresAt: number }
  /** The daemon no longer knows this device — pair again. */
  | { readonly kind: "unpaired" }
  /** The proof did not prove: the key store lost the key, or the secret changed. */
  | { readonly kind: "refused" }
  /** This phone's Tend app is older than the proof the daemon accepts: its
   *  door names no audience, or the daemon said so. The key and the
   *  pairing stand — updating the app is the whole remedy. */
  | { readonly kind: "outdated" }
  | { readonly kind: "unreachable" }

/** The refusal code a gateway answered with, when it answered one. */
const refusalCodeOf = async (response: Response): Promise<unknown> => {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } } | null
    return body?.error?.code
  } catch {
    return undefined
  }
}

/** The session port the HTTP client renews through. */
export interface SessionPort {
  readonly open: () => Promise<SessionOpening>
}

export const createSessionPort = (ports: {
  readonly fetch: FetchLike
  readonly credential: DeviceCredentialPort
  readonly device: StoredDevice
}): SessionPort => ({
  open: async () => {
    try {
      let proof: SessionProof | null
      if (ports.device.credential.kind === "secret") {
        proof = await ports.credential.prove(ports.device)
      } else {
        const challenge = await ports.fetch(wirePath("/v1/session/nonce"), { credentials: "include" })
        if (!challenge.ok) return { kind: "unreachable" }
        /* The door stamps the audience on the answer of the line that
           carried it; a door too old to stamp one leaves nothing to sign. */
        const audience = decodeLineAudience(challenge.headers.get(LINE_AUDIENCE_HEADER))
        if (audience === undefined) return { kind: "outdated" }
        const { nonce } = (await challenge.json()) as { nonce?: unknown }
        if (typeof nonce !== "string") return { kind: "unreachable" }
        proof = await ports.credential.prove(ports.device, { nonce, audience })
      }
      if (proof === null) return { kind: "refused" }
      const response = await ports.fetch(wirePath("/v1/session"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: ports.device.deviceId, proof }),
      })
      if (response.ok) {
        const body = decodeSessionAnswer(await response.json())
        const expiresAt = Date.parse(body.expiresAt)
        return Number.isNaN(expiresAt)
          ? { kind: "unreachable" }
          : { kind: "opened", expiresAt }
      }
      if (await refusalCodeOf(response) === SESSION_PROOF_OUTDATED_CODE) return { kind: "outdated" }
      if (response.status === 401) return { kind: "unpaired" }
      if (response.status === 403) return { kind: "refused" }
      return { kind: "unreachable" }
    } catch {
      return { kind: "unreachable" }
    }
  },
})
