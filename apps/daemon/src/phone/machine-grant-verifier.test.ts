import { expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { createMachineGrantOwner } from "../machines/machine-device-grants"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createPhoneGateway, type GatewayDocument } from "./phone-gateway"
import { mintSealKey } from "./seal"
import { sessionProofMessage } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { MachineGrantProjection } from "../machines/machine-device-grants"
import { writeOwnerFile } from "../state/owner-file"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("a surviving machine device touch cannot restore a revoked key from legacy gateway state", async () => {
  const clock = testClock({ startsAt: Date.UTC(2026, 9, 15) })
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const jwk = { kty: "EC" as const, crv: "P-256" as const, x: exported.x!, y: exported.y! }
  const grants = ["device-a", "device-b"].map(id => ({ id, name: id, pairedAt: "2026-10-05T00:00:00.000Z", jwk }))
  let saved: GatewayDocument = {
    enabled: true, port: 0, seal: await mintSealKey(crypto.subtle),
    devices: grants.map(({ jwk, ...grant }) => ({ ...grant, credential: { kind: "publicKey", jwk } })),
  }
  const route = "a".repeat(26)
  const projection: MachineGrantProjection = { version: 1, machineId: "brian@dev.internal", installationId: "b".repeat(26), revision: 2, grants: [grants[0]!] }
  let saves = 0
  const open = async () => {
    const runtime = createDaemonRuntime()
    const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on",
      scope: runtime.scope("services"), timers: clock.timers, now: clock.now,
      random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),
      placement: "relay-only", machineRoute: route,
      document: { load: async () => saved, save: async next => { saves++; saved = next } },
    })
    gateway.replaceMachineGrantVerifier(projection)
    await gateway.open({ wire: async () => Response.json({ ok: true }), health: () => Response.json({ status: "ready" }) })
    return { gateway, runtime }
  }
  const session = async (gateway: Awaited<ReturnType<typeof open>>["gateway"], id: string) => {
    const headers = { "sec-fetch-site": "same-origin", "content-type": "application/json", "x-forwarded-host": "relay.test", "x-forwarded-proto": "https" }
    const nonceResponse = await gateway.answerFromAway(new Request("http://home/v1/session/nonce", { headers }))
    const { nonce } = await nonceResponse.json() as { nonce: string }
    const ts = clock.now(), fingerprint = gateway.status().fingerprint!, proofRoute = "home"
    const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, id, ts, { route: proofRoute, fingerprint })))).toString("base64url")
    return gateway.answerFromAway(new Request("http://home/v1/session", { method: "POST", headers, body: JSON.stringify({ deviceId: id, proof: { kind: "signature", version: 2, nonce, ts, route: proofRoute, fingerprint, signature } }) }))
  }
  let held = await open()
  try {
    const baselineSaves = saves
    expect((await session(held.gateway, "device-a")).status).toBe(200)
    await held.gateway.touch("device-a", "away")
    expect(held.gateway.status().devices.map(device => device.id)).toEqual(["device-a"])
    expect((await session(held.gateway, "device-b")).status).toBe(401)
    expect(saves).toBe(baselineSaves)
    await held.gateway.stop(); await held.runtime.dispose()
    held = await open()
    const oldSession = await session(held.gateway, "device-a")
    expect(oldSession.status).toBe(200)
    expect((await session(held.gateway, "device-b")).status).toBe(401)
    const replacement = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
    const replacementKey = await crypto.subtle.exportKey("jwk", replacement.publicKey)
    held.gateway.replaceMachineGrantVerifier({ ...projection, revision: 3, grants: [{ ...grants[0]!, jwk: { kty: "EC", crv: "P-256", x: replacementKey.x!, y: replacementKey.y! } }] })
    const cookie = oldSession.headers.get("set-cookie")!.split(";")[0]!
    const staleSession = await held.gateway.answerFromAway(new Request("http://home/v1/protected", { headers: { cookie, "sec-fetch-site": "same-origin" } }))
    expect(staleSession.status).toBe(401)
    expect((await session(held.gateway, "device-a")).status).toBe(403)
  } finally { await held.gateway.stop(); await held.runtime.dispose() }
})

test("a phone revoked at the machine with HOME off loses its session at once and cannot open another", async () => {
  const clock = testClock({ startsAt: Date.UTC(2026, 9, 15) })
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"])
  const exported = await crypto.subtle.exportKey("jwk", pair.publicKey)
  const jwk = { kty: "EC" as const, crv: "P-256" as const, x: exported.x!, y: exported.y! }
  const machineId = "brian@dev.internal", installationId = "b".repeat(26), route = "a".repeat(26), homeToken = "c".repeat(64)
  let saved: GatewayDocument = { enabled: true, port: 0, seal: await mintSealKey(crypto.subtle), devices: [] }
  const stateDirectory = await temporary.create("tend-machine-revoke-")
  const runtime = createDaemonRuntime()
  const gateway = await createPhoneGateway({ subtle: crypto.subtle, lan: "on",
    scope: runtime.scope("services"), timers: clock.timers, now: clock.now,
    random: bytes => crypto.getRandomValues(new Uint8Array(bytes)), randomId: () => crypto.randomUUID(),
    placement: "relay-only", machineRoute: route,
    document: { load: async () => saved, save: async next => { saved = next } },
  })
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory, machineId, installationId,
    capabilityDigest: createHash("sha256").update(homeToken).digest("hex"),
    onCommitted: projection => gateway.replaceMachineGrantVerifier(projection),
  })
  const headers = { "sec-fetch-site": "same-origin", "content-type": "application/json", "x-forwarded-host": "relay.test", "x-forwarded-proto": "https" }
  const session = async () => {
    const { nonce } = await (await gateway.answerFromAway(new Request("http://home/v1/session/nonce", { headers }))).json() as { nonce: string }
    const ts = clock.now(), fingerprint = gateway.status().fingerprint!
    const signature = Buffer.from(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, pair.privateKey, new TextEncoder().encode(sessionProofMessage(nonce, "device-a", ts, { route: "home", fingerprint })))).toString("base64url")
    return gateway.answerFromAway(new Request("http://home/v1/session", { method: "POST", headers, body: JSON.stringify({ deviceId: "device-a", proof: { kind: "signature", version: 2, nonce, ts, route: "home", fingerprint, signature } }) }))
  }
  try {
    const stillListed = { version: 1 as const, machineId, installationId, revision: 1, grants: [{ id: "device-a", name: "Brian's phone", pairedAt: "2026-10-14T00:00:00.000Z", jwk }] }
    await owner.apply(stillListed, homeToken)
    await gateway.open({ wire: async () => Response.json({ ok: true }), health: () => Response.json({ status: "ready" }) })
    const opened = await session()
    expect(opened.status).toBe(200)
    const cookie = opened.headers.get("set-cookie")!.split(";")[0]!
    await expect(gateway.revoke("device-a")).rejects.toThrow("A machine removes a phone through its own device grants.")
    expect((await session()).status).toBe(200)
    await owner.revoke("device-a")
    expect(gateway.status().devices).toEqual([])
    expect((await gateway.answerFromAway(new Request("http://home/v1/protected", { headers: { cookie, "sec-fetch-site": "same-origin" } }))).status).toBe(401)
    expect((await session()).status).not.toBe(200)
    await owner.apply({ ...stillListed, revision: 2 }, homeToken)
    expect((await session()).status).not.toBe(200)
  } finally {
    await gateway.stop(); await runtime.dispose()
    await rm(stateDirectory, { recursive: true, force: true })
  }
})
