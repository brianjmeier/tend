import { realClock } from "../runtime/timers"
import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"

import { TEND_BUILD_ID, WIRE_PROTOCOL_VERSION } from "../../../../packages/protocol/src/wire-vocabulary"
import { artifactManifestBytes, deriveArtifactGeneration } from "./artifact-generation"
import { createManagedPhoneActivationIntent, machinePhoneCredentialAdmission } from "./managed-phone-activation-intent"
import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { openPhoneOnlyProbe } from "./phone-only-probe"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createMemoryMachineFenceRegistry } from "../../../relay/machine-fence"
import { createMemoryHomeFenceStore } from "../../../relay/home-fence"
import { startRelay } from "../../../relay/relay"
import { sha256Hex } from "../../../../packages/protocol/src/frames"
import { openSealedLine, type SealedLine, type SealSocket } from "../phone/seal-client"
import { mintSealKey, sealFingerprint } from "../phone/seal"

test("a private phone-only process serves only the sealed probe/control boundary, with a distinct socket and no hosted daemon state", async () => {
  const home = await mkdtemp("/tmp/tend-phone-only-entry-")
  const machineId = "brian@dev.internal"
  const planned = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: home, machineId })
  const runtimeDirectory = `${home}/runtime`
  const service = { ...planned, daemon: { ...planned.daemon, runtimeDirectory,
    socket: { path: `${runtimeDirectory}/tend.sock`, lockPath: `${runtimeDirectory}/tend.sock.lock` } } }
  const { root, stateDirectory, active } = service.daemon
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await mkdir(runtimeDirectory, { recursive: true, mode: 0o700 })
  await mkdir(active.directory, { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  const endpoint = { machineId, installationId: "a".repeat(26), machineRouteId: "b".repeat(26), generation: 0 as const,
    secret: "f".repeat(64), enrolled: true }
  const runtimeDigest = "c".repeat(64), daemonDigest = "d".repeat(64)
  const generation = deriveArtifactGeneration(runtimeDigest, daemonDigest)
  const marker = createManagedPhoneActivationIntent({ installationRoot: root, stateDirectory,
    ownerUid: String(process.getuid!()), endpoint, artifactGeneration: generation,
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 }, relayUrl: "wss://relay.example/hosts" })
  const artifact = "phone-only fixture: never a daemon bundle"
  const artifactPath = `${active.directory}/phone-probe.mjs`
  const controlSocketPath = `${runtimeDirectory}/phone-probe-${"e".repeat(32)}.sock`
  for (const [path, text] of [
    [marker.path, marker.text], [`${stateDirectory}/gateway.json`, marker.document.projection],
    [`${stateDirectory}/relay.url`, marker.document.relay],
    [`${stateDirectory}/machine-endpoint-v1.json`, encodeMachineEndpointCredential(endpoint)],
    [active.manifestPath, artifactManifestBytes(runtimeDigest, daemonDigest)], [artifactPath, artifact],
  ] as const) await writeFile(path, text, { mode: 0o600 })
  const daemonInstanceId = "upstream-daemon"
  const upstream = Bun.serve({ unix: service.daemon.socket.path, fetch: () => Response.json({
    protocolVersion: WIRE_PROTOCOL_VERSION, daemonInstanceId, buildId: TEND_BUILD_ID,
    status: "ready", artifactGeneration: generation,
  }) })
  let links = 0, stopped = 0
  let probe: Awaited<ReturnType<typeof openPhoneOnlyProbe>> | undefined
  try {
    probe = await openPhoneOnlyProbe({ runtime: createDaemonRuntime(),
      service, machineId, stateDirectory, markerDigest: marker.digest,
      probeArtifactPath: artifactPath, probeArtifactDigest: createHash("sha256").update(artifact).digest("hex"),
      controlSocketPath, maximumSeconds: 45,
    }, { openEndpoint: async () => { links++; return { status: () => ({ kind: "connected" } as never), stop: async () => { stopped++ } } } })
    const binding = await fetch("http://tend.local/v1/machines/seal-binding", {
      unix: controlSocketPath, method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })
    expect(binding.status).toBe(200)
    expect(await binding.json()).toMatchObject({ machineId, installationId: endpoint.installationId,
      machineRouteId: endpoint.machineRouteId, daemonInstanceId, fingerprint: expect.stringMatching(/^[a-z2-7]{32}$/) })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json", authorization: "Bearer phone" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(403)
    expect((await fetch("http://tend.local/v1/rpc/sessions.kill", { unix: controlSocketPath })).status).toBe(404)
    await writeFile(marker.path, "invalid marker\n", { mode: 0o600 })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(503)
    await writeFile(marker.path, marker.text, { mode: 0o600 })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(200)
    const gateway = JSON.parse(await readFile(`${stateDirectory}/gateway.json`, "utf8"))
    await writeFile(`${stateDirectory}/gateway.json`, JSON.stringify({ ...gateway, seal: await mintSealKey(crypto.subtle) }) + "\n", { mode: 0o600 })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(503)
    await writeFile(`${stateDirectory}/gateway.json`, JSON.stringify(gateway) + "\n", { mode: 0o600 })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(200)
    await writeFile(`${stateDirectory}/machine-endpoint-v1.json`, "changed credential\n", { mode: 0o600 })
    expect((await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }),
    })).status).toBe(503)
    expect(controlSocketPath).not.toBe(service.daemon.socket.path)
    expect(links).toBe(1)
  } finally {
    await probe?.stop()
    await expect(lstat(controlSocketPath)).rejects.toMatchObject({ code: "ENOENT" })
    upstream.stop(true)
    await rm(home, { recursive: true, force: true })
  }
  expect(stopped).toBe(1)
})

test("the phone-only entry opens an exact pinned machine pipe through a local relay, refuses pairing and an unpaired board, then closes the route", async () => {
  const home = await mkdtemp("/tmp/tend-phone-only-relay-")
  const machineId = "brian@dev.internal"
  const planned = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: home, machineId })
  const runtimeDirectory = `${home}/runtime`
  const service = { ...planned, daemon: { ...planned.daemon, runtimeDirectory,
    socket: { path: `${runtimeDirectory}/tend.sock`, lockPath: `${runtimeDirectory}/tend.sock.lock` } } }
  const { root, stateDirectory, active } = service.daemon
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await mkdir(runtimeDirectory, { recursive: true, mode: 0o700 })
  await mkdir(active.directory, { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  const endpoint = { machineId, installationId: "a".repeat(26), machineRouteId: "b".repeat(26), generation: 0 as const,
    secret: "f".repeat(64), enrolled: true }
  const fences = createMemoryMachineFenceRegistry()
  await fences.enroll({ installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId,
    generation: 0, secretDigest: await sha256Hex(endpoint.secret) })
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test", homeFences: createMemoryHomeFenceStore(), machineFences: fences })
  const relayUrl = `ws://127.0.0.1:${relay.port}/hosts`
  const runtimeDigest = "c".repeat(64), daemonDigest = "d".repeat(64)
  const generation = deriveArtifactGeneration(runtimeDigest, daemonDigest)
  const marker = createManagedPhoneActivationIntent({ installationRoot: root, stateDirectory,
    ownerUid: String(process.getuid!()), endpoint, artifactGeneration: generation,
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 }, relayUrl })
  const artifact = "phone-only fixture: not the full daemon bundle"
  const standingSeal = await mintSealKey(crypto.subtle)
  const expectedFingerprint = await sealFingerprint(crypto.subtle, standingSeal.publicJwk)
  const sealedGateway = JSON.stringify({ ...JSON.parse(marker.document.projection), seal: standingSeal }) + "\n"
  const artifactPath = `${active.directory}/phone-probe.mjs`
  const controlSocketPath = `${runtimeDirectory}/phone-probe-${"d".repeat(32)}.sock`
  for (const [path, text] of [
    [marker.path, marker.text], [`${stateDirectory}/gateway.json`, sealedGateway],
    [`${stateDirectory}/relay.url`, marker.document.relay],
    [`${stateDirectory}/machine-endpoint-v1.json`, encodeMachineEndpointCredential(endpoint)],
    [active.manifestPath, artifactManifestBytes(runtimeDigest, daemonDigest)], [artifactPath, artifact],
  ] as const) await writeFile(path, text, { mode: 0o600 })
  const upstream = Bun.serve({ unix: service.daemon.socket.path, fetch: () => Response.json({
    protocolVersion: WIRE_PROTOCOL_VERSION, daemonInstanceId: "upstream-relay-daemon", buildId: TEND_BUILD_ID,
    status: "ready", artifactGeneration: generation,
  }) })
  let probe: Awaited<ReturnType<typeof openPhoneOnlyProbe>> | undefined
  let line: SealedLine | undefined
  try {
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("inert")
    probe = await openPhoneOnlyProbe({ runtime: createDaemonRuntime(), service, machineId, stateDirectory, markerDigest: marker.digest,
      probeArtifactPath: artifactPath, probeArtifactDigest: createHash("sha256").update(artifact).digest("hex"),
      controlSocketPath, maximumSeconds: 45 })
    const bindingResponse = await fetch("http://tend.local/v1/machines/seal-binding", { unix: controlSocketPath,
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ version: 1, machineId, installationId: endpoint.installationId, machineRouteId: endpoint.machineRouteId }) })
    expect(bindingResponse.status).toBe(200)
    const binding = await bindingResponse.json() as { fingerprint: string }
    expect(binding.fingerprint).toBe(expectedFingerprint)
    const pipeUrl = `ws://127.0.0.1:${relay.port}/i/${endpoint.installationId}/m/${endpoint.machineRouteId}/pipe`
    for (let attempt = 0; attempt < 100; attempt++) {
      try { line = await openSealedLine({ timers: realClock,  socket: new WebSocket(pipeUrl) as unknown as SealSocket, fingerprint: binding.fingerprint, handshakeTimeoutMs: 1_000 }); break }
      catch { await Bun.sleep(10) }
    }
    if (line === undefined) throw new Error("The pinned phone-only relay route did not open.")
    const health = await line.fetch("/v1/health")
    expect(health.status).toBe(200)
    expect(await health.json()).toMatchObject({ status: "ready", gateway: true,
      daemonInstanceId: "upstream-relay-daemon", artifactGeneration: generation })
    const board = await line.fetch("/v1/board/stream")
    expect(board.status).toBe(401)
    expect(await board.json()).toMatchObject({ error: { code: "device-unpaired" } })
    expect((await line.fetch("/v1/pair", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ code: "AAAA-AAAA", name: "not here" }) })).status).toBe(404)
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("inert")
  } finally {
    line?.close()
    await line?.closed
    await probe?.stop()
    upstream.stop(true)
    await relay.stop()
    await rm(home, { recursive: true, force: true })
  }
})
