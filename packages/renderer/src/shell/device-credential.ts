
import type { FetchLike } from "./pairing"
import {
  decodeLineAudience,
  decodeSessionAnswer,
  DEVICE_UNPAIRED_CODE,
  isSealFingerprint,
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
  readonly home?: { readonly fingerprint: string }
}

const homeOf = (parsed: Record<string, unknown>): { home?: { readonly fingerprint: string } } => {
  const home = parsed.home as Record<string, unknown> | undefined
  return isSealFingerprint(home?.fingerprint)
    ? { home: { fingerprint: home.fingerprint } }
    : {}
}

export interface DeviceStore {
  readonly read: () => StoredDevice | null
  readonly write: (device: StoredDevice | null) => void
}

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
    }
  },
})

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

export type SessionChallenge = { readonly nonce: string; readonly audience: LineAudience }

const base64url = (bytes: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "")

export interface DeviceCredentialPorts {
  readonly subtle: SubtleCrypto | undefined
  readonly vault: KeyVault
  readonly store: DeviceStore
  readonly now: () => number
}

export interface Enrolment {
  readonly publicKey: JsonWebKey | undefined
  readonly remember: (
    deviceId: string,
    token: string | undefined,
    home?: { readonly fingerprint: string },
  ) => Promise<StoredDevice>
}

export interface DeviceCredentialPort {
  readonly mode: () => "key" | "secret"
  readonly remembered: () => StoredDevice | null
  readonly enrol: () => Promise<Enrolment>
  readonly prove: (device: StoredDevice, challenge?: SessionChallenge) => Promise<SessionProof | null>
  readonly forget: () => Promise<void>
}

export const createDeviceCredentialPort = (ports: DeviceCredentialPorts): DeviceCredentialPort => {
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
      const ts = ports.now()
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


export type SessionOpening =
  | { readonly kind: "opened"; readonly expiresAt: number }
  | { readonly kind: "unpaired" }
  | { readonly kind: "refused" }
  | { readonly kind: "outdated" }
  | { readonly kind: "unreachable" }

const refusalCodeOf = async (response: Response): Promise<unknown> => {
  try {
    const body = (await response.json()) as { error?: { code?: unknown } } | null
    return body?.error?.code
  } catch {
    return undefined
  }
}

export interface SessionPort {
  readonly open: (signal?: AbortSignal) => Promise<SessionOpening>
}

export const createSessionPort = (ports: {
  readonly fetch: FetchLike
  readonly credential: DeviceCredentialPort
  readonly device: StoredDevice
}): SessionPort => ({
  open: async (signal) => {
    try {
      signal?.throwIfAborted()
      let proof: SessionProof | null
      if (ports.device.credential.kind === "secret") {
        proof = await ports.credential.prove(ports.device)
      } else {
        const challenge = await ports.fetch(wirePath("/v1/session/nonce"), { credentials: "include", signal })
        signal?.throwIfAborted()
        if (!challenge.ok) return { kind: "unreachable" }
        const audience = decodeLineAudience(challenge.headers.get(LINE_AUDIENCE_HEADER))
        if (audience === undefined) return { kind: "outdated" }
        const { nonce } = (await challenge.json()) as { nonce?: unknown }
        if (typeof nonce !== "string") return { kind: "unreachable" }
        proof = await ports.credential.prove(ports.device, { nonce, audience })
      }
      signal?.throwIfAborted()
      // Local signing can be temporarily unavailable; it is not the home's
      // verdict on the remembered key or device identity.
      if (proof === null) return { kind: "refused" }
      const response = await ports.fetch(wirePath("/v1/session"), {
        method: "POST",
        credentials: "include",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ deviceId: ports.device.deviceId, proof }),
        signal,
      })
      signal?.throwIfAborted()
      if (response.ok) {
        const body = decodeSessionAnswer(await response.json())
        const expiresAt = Date.parse(body.expiresAt)
        return Number.isNaN(expiresAt)
          ? { kind: "unreachable" }
          : { kind: "opened", expiresAt }
      }
      const code = await refusalCodeOf(response)
      if (code === SESSION_PROOF_OUTDATED_CODE) return { kind: "outdated" }
      if (response.status === 401 && code === DEVICE_UNPAIRED_CODE) return { kind: "unpaired" }
      if (response.status === 403) return { kind: "refused" }
      return { kind: "unreachable" }
    } catch {
      return { kind: "unreachable" }
    }
  },
})
