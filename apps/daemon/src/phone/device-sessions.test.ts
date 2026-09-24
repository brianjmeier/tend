import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { afterEach, describe, expect, test } from "bun:test"
import { webcrypto } from "node:crypto"

import {
  NONCE_TTL_MS,
  NONCE_MAX,
  PROOF_SKEW_MS,
  SESSION_TTL_MS,
  createSessionLedger,
  decodePublicKey,
  decodeSessionProof,
  digestSecret,
  sessionCookieLine,
  sessionCookieOf,
  type SessionProof,
} from "./device-sessions"
import { sessionProofMessage, type LineAudience } from "../../../../packages/protocol/src/phone-gateway-wire"

/** The door every proof below is made for, unless a test names another. */
const HOME: LineAudience = { route: "home", fingerprint: "abcdefghijklmnopqrstuvwxyz234567" }
const MACHINE_A: LineAudience = { route: "cdefghijklmnopqrstuvwxyzab", fingerprint: "bcdefghijklmnopqrstuvwxyz234567a" }

/** A page's keypair and the proof it signs — what the phone does on https. */
const deviceKey = async () => {
  const pair = await webcrypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign", "verify"],
  )
  const jwk = await webcrypto.subtle.exportKey("jwk", pair.publicKey)
  const signOver = async (message: string): Promise<string> =>
    Buffer.from(
      await webcrypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(message)),
    ).toString("base64url")
  const sign = async (nonce: string, deviceId: string, ts: number, audience = HOME): Promise<SessionProof> => ({
    kind: "signature",
    version: 2,
    nonce,
    ts,
    route: audience.route,
    fingerprint: audience.fingerprint,
    signature: await signOver(sessionProofMessage(nonce, deviceId, ts, audience)),
  })
  return { jwk: { kty: "EC", crv: "P-256", x: jwk.x, y: jwk.y } as JsonWebKey, sign, signOver }
}

const counting = () => {
  let n = 0
  return (count: number) => new Uint8Array(count).map(() => (n += 1) % 251)
}

describe("device sessions", () => {
  test("a secret proves a secret device and opens an hour-long session", async () => {
    let clock = 10_000
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => clock, random: counting() })
    const device = { id: "d1", credential: { kind: "secret" as const, digest: digestSecret("s3cret") } }
    expect(await ledger.open(device, { kind: "secret", secret: "wrong" })).toEqual({ kind: "refused" })
    const opened = await ledger.open(device, { kind: "secret", secret: "s3cret" })
    if (opened.kind !== "opened") throw new Error("expected a session")
    expect(opened.expiresAt).toBe(10_000 + SESSION_TTL_MS)
    expect(ledger.deviceOf(opened.sessionId)).toBe("d1")
    clock = 10_000 + SESSION_TTL_MS
    expect(ledger.deviceOf(opened.sessionId)).toBeUndefined()
  })

  test("a signature over a fresh nonce proves a key device; the nonce spends itself", async () => {
    let clock = 50_000
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => clock, random: counting() })
    const key = await deviceKey()
    const device = { id: "d2", credential: { kind: "publicKey" as const, jwk: key.jwk } }
    const nonce = ledger.nonce()
    const proof = await key.sign(nonce, "d2", clock)
    /* A secret cannot open a key device, nor can the wrong device id. */
    expect(await ledger.open(device, { kind: "secret", secret: "x" }, HOME)).toEqual({ kind: "refused" })
    expect(await ledger.open({ ...device, id: "other" }, proof, HOME)).toEqual({ kind: "refused" })
    /* That attempt spent the nonce: sign again on a fresh one. */
    const again = ledger.nonce()
    const opened = await ledger.open(device, await key.sign(again, "d2", clock), HOME)
    expect(opened.kind).toBe("opened")
    expect(await ledger.open(device, await key.sign(again, "d2", clock), HOME)).toEqual({ kind: "refused" })
    /* A stale stamp, or a stale nonce, refuses. */
    const stale = ledger.nonce()
    expect(
      await ledger.open(device, await key.sign(stale, "d2", clock - PROOF_SKEW_MS - 1), HOME),
    ).toEqual({ kind: "refused" })
    const old = ledger.nonce()
    clock += NONCE_TTL_MS + 1
    expect(await ledger.open(device, await key.sign(old, "d2", clock), HOME)).toEqual({ kind: "refused" })
    /* A signature by another key refuses. */
    const other = await deviceKey()
    const fresh = ledger.nonce()
    expect(await ledger.open(device, await other.sign(fresh, "d2", clock), HOME)).toEqual({ kind: "refused" })
  })

  test("a proof opens only the audience it names: this door's route and this door's seal", async () => {
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => 50_000, random: counting() })
    const key = await deviceKey()
    const device = { id: "d-aud", credential: { kind: "publicKey" as const, jwk: key.jwk } }
    const offer = async (named: LineAudience, door: LineAudience | undefined) =>
      (await ledger.open(device, await key.sign(ledger.nonce(), device.id, 50_000, named), door)).kind
    expect(await offer(HOME, HOME)).toBe("opened")
    expect(await offer(MACHINE_A, MACHINE_A)).toBe("opened")
    /* Another route, another seal, or either alone: refused. */
    expect(await offer(HOME, MACHINE_A)).toBe("refused")
    expect(await offer(MACHINE_A, HOME)).toBe("refused")
    expect(await offer({ route: HOME.route, fingerprint: MACHINE_A.fingerprint }, HOME)).toBe("refused")
    expect(await offer({ route: MACHINE_A.route, fingerprint: HOME.fingerprint }, HOME)).toBe("refused")
    /* A door with no seal of its own opens no signed session at all. */
    expect(await offer(HOME, undefined)).toBe("refused")
  })

  test("a proof relabelled after signing refuses: the signature is checked over this door's own audience", async () => {
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => 50_000, random: counting() })
    const key = await deviceKey()
    const device = { id: "d-relabel", credential: { kind: "publicKey" as const, jwk: key.jwk } }
    const nonce = ledger.nonce()
    const signedForA = await key.sign(nonce, device.id, 50_000, MACHINE_A)
    const relabelled = { ...signedForA, route: HOME.route, fingerprint: HOME.fingerprint }
    expect(await ledger.open(device, relabelled, HOME)).toEqual({ kind: "refused" })
    /* A signature over the first version's message never verifies either. */
    const again = ledger.nonce()
    const v1 = { ...(await key.sign(again, device.id, 50_000)), signature: await key.signOver(`${again}.${device.id}.50000`) }
    expect(await ledger.open(device, v1, HOME)).toEqual({ kind: "refused" })
  })

  test("minting past the nonce cap evicts the oldest while the newest still opens", async () => {
    let sequence = 0
    const ledger = createSessionLedger({ scope: fixtureScope(),
      now: () => 50_000,
      random: (count) => {
        const bytes = new Uint8Array(count)
        new DataView(bytes.buffer).setUint32(0, sequence++)
        return bytes
      },
    })
    const key = await deviceKey()
    const device = { id: "bounded", credential: { kind: "publicKey" as const, jwk: key.jwk } }
    const oldest = ledger.nonce()
    let newest = oldest
    for (let minted = 0; minted < NONCE_MAX; minted += 1) newest = ledger.nonce()
    expect(await ledger.open(device, await key.sign(oldest, device.id, 50_000), HOME)).toEqual({ kind: "refused" })
    expect((await ledger.open(device, await key.sign(newest, device.id, 50_000), HOME)).kind).toBe("opened")
  })

  test("ending a device ends every session it held", async () => {
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => 1, random: counting() })
    const device = { id: "d3", credential: { kind: "secret" as const, digest: digestSecret("k") } }
    const a = await ledger.open(device, { kind: "secret", secret: "k" })
    const b = await ledger.open(device, { kind: "secret", secret: "k" })
    if (a.kind !== "opened" || b.kind !== "opened") throw new Error("expected sessions")
    expect(a.sessionId).not.toBe(b.sessionId)
    ledger.end(a.sessionId)
    expect(ledger.deviceOf(a.sessionId)).toBeUndefined()
    expect(ledger.deviceOf(b.sessionId)).toBe("d3")
    ledger.endAllOf("d3")
    expect(ledger.deviceOf(b.sessionId)).toBeUndefined()
  })

  test("a device is connected only while one of its sessions keeps beating", async () => {
    let clock = 1_000
    const pending: Array<() => void> = []
    const ledger = createSessionLedger({ scope: fixtureScope(),
      now: () => clock,
      random: counting(),
      timers: {
        setTimeout: (callback: () => void) => {
          pending.push(callback)
          return callback
        },
        clearTimeout: (handle: unknown) => {
          const at = pending.indexOf(handle as () => void)
          if (at >= 0) pending.splice(at, 1)
        },
      },
    })
    const device = {
      id: "d-live",
      credential: { kind: "secret" as const, digest: digestSecret("heart") },
    }
    const opened = await ledger.open(device, { kind: "secret", secret: "heart" })
    if (opened.kind !== "opened") throw new Error("expected a session")

    expect(ledger.heartbeat(opened.sessionId)).toBe(true)
    expect(ledger.connected(device.id)).toBe(true)
    expect(pending).toHaveLength(1)

    clock += 45_001
    pending.shift()?.()
    expect(ledger.connected(device.id)).toBe(false)
  })

  test("decoders keep only the public half of a key and the current proof shapes", () => {
    expect(decodePublicKey({ kty: "EC", crv: "P-256", x: "a", y: "b", ext: true })).toEqual({
      kty: "EC",
      crv: "P-256",
      x: "a",
      y: "b",
    })
    expect(decodePublicKey({ kty: "EC", crv: "P-256", x: "a", y: "b", d: "private" })).toBeUndefined()
    expect(decodePublicKey({ kty: "RSA" })).toBeUndefined()
    expect(decodeSessionProof({ kind: "secret", secret: "s" })).toEqual({ kind: "secret", secret: "s" })
    const signed = { kind: "signature", version: 2, nonce: "n", ts: 5, route: HOME.route, fingerprint: HOME.fingerprint, signature: "AA" } as const
    expect(decodeSessionProof(signed)).toEqual(signed)
    expect(decodeSessionProof({ ...signed, route: MACHINE_A.route })).toEqual({ ...signed, route: MACHINE_A.route })
    /* The first version named no audience: outdated, not malformed. */
    expect(decodeSessionProof({ kind: "signature", nonce: "n", ts: 5, signature: "AA" })).toEqual({ kind: "outdated" })
    expect(decodeSessionProof({ ...signed, version: 1 })).toEqual({ kind: "outdated" })
    /* A version this gateway does not know, or an audience that is not one, is no proof. */
    expect(decodeSessionProof({ ...signed, version: 3 })).toBeUndefined()
    expect(decodeSessionProof({ ...signed, route: "Home" })).toBeUndefined()
    expect(decodeSessionProof({ ...signed, fingerprint: "short" })).toBeUndefined()
    expect(decodeSessionProof({ ...signed, ts: "5" })).toBeUndefined()
    expect(decodeSessionProof({ kind: "signature", nonce: "n", ts: "5", signature: "AA" })).toBeUndefined()
    expect(decodeSessionProof("secret")).toBeUndefined()
  })

  test("the cookie: read back from a jar, written HttpOnly on /v1, Secure only over https", () => {
    const id = "ab".repeat(32)
    expect(sessionCookieOf(`other=1; tend_session=${id}; x=y`)).toBe(id)
    expect(sessionCookieOf("tend_session=short")).toBeUndefined()
    expect(sessionCookieOf(null)).toBeUndefined()
    expect(sessionCookieLine(id, false)).toBe(
      `tend_session=${id}; Path=/v1; Max-Age=3600; HttpOnly; SameSite=Strict`,
    )
    expect(sessionCookieLine(id, true)).toEndWith("; Secure")
  })
})

for (const retirement of ["revoke", "stop"] as const) {
  test(`a signed proof admitted before ${retirement} cannot grant a late session`, async () => {
    const ledger = createSessionLedger({ scope: fixtureScope(), now: () => 50_000, random: counting() })
    const key = await deviceKey()
    const device = { id: "retiring", credential: { kind: "publicKey" as const, jwk: key.jwk } }
    const proof = await key.sign(ledger.nonce(), device.id, 50_000)
    const opening = ledger.open(device, proof, HOME)
    let settled = false
    void opening.then(() => { settled = true })
    if (retirement === "revoke") ledger.endAllOf(device.id)
    else await ledger.stop()
    const joinedAtStop = settled
    const result = await opening
    expect(result).toEqual({ kind: "refused" })
    if (retirement === "stop") {
      expect(joinedAtStop).toBe(true)
      expect(await ledger.open(device, proof, HOME)).toEqual({ kind: "refused" })
    }
  })
}

test("ancestor shutdown refuses a signed proof before the ledger's own drain begins", async () => {
  const runtime = createDaemonRuntime()
  const gate = Promise.withResolvers<void>()
  const parent = runtime.scope("services").child(undefined, () => gate.promise)
  const ledger = createSessionLedger({ scope: parent, now: () => 50_000, random: counting() })
  const key = await deviceKey()
  const device = { id: "retiring", credential: { kind: "publicKey" as const, jwk: key.jwk } }
  const proof = await key.sign(ledger.nonce(), device.id, 50_000)
  const opening = ledger.open(device, proof, HOME)
  const stopping = runtime.dispose()
  try {
    expect(parent.accepting).toBe(false)
    expect(await opening).toEqual({ kind: "refused" })
    expect(await ledger.open(device, proof, HOME)).toEqual({ kind: "refused" })
  } finally {
    gate.resolve()
    await stopping
  }
})

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { for (const runtime of runtimes.splice(0)) await runtime.dispose() })
const fixtureScope = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime.scope("services") }
