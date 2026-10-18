import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { artifactManifestBytes, deriveArtifactGeneration } from "./artifact-generation"
import { createManagedPhoneActivationIntent, machinePhoneCredentialAdmission } from "./managed-phone-activation-intent"
import { encodeMachineEndpointKey, routeOfMachineEndpointKey } from "./machine-endpoint-key"
import { mintRelayKey } from "../../../../packages/protocol/src/route-relay-wire"
import { mintSealKey } from "../phone/seal"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { authorizeManagedPhoneTransientProbe } from "./managed-phone-transient-probe"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const hash = (text: string): string => createHash("sha256").update(text).digest("hex")

const world = async () => {
  const home = await mkdtemp("/tmp/tend-probe-auth-")
  const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: home, machineId })
  const root = service.daemon.root
  const stateDirectory = service.daemon.stateDirectory
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await mkdir(service.daemon.active.directory, { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  const relayKey = await mintRelayKey(crypto.subtle)
  const key = { version: 2 as const, machineId, installationId, relayKey }
  const route = await routeOfMachineEndpointKey(crypto.subtle, key)
  const runtimeDigest = "c".repeat(64), bundleDigest = "d".repeat(64)
  const artifactGeneration = deriveArtifactGeneration(runtimeDigest, bundleDigest)
  const intent = createManagedPhoneActivationIntent({ installationRoot: root, stateDirectory,
    ownerUid: String(process.getuid!()), endpoint: { machineId, installationId }, artifactGeneration,
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 }, relayUrl: "wss://relay.example" })
  const probeArtifact = "phone-only probe; never hosts stations or sessions"
  const probeArtifactPath = `${service.daemon.active.directory}/phone-probe.mjs`
  const write = async (name: string, text: string, directory = stateDirectory) =>
    writeFile(join(directory, name), text, { mode: 0o600 })
  await writeFile(intent.path, intent.text, { mode: 0o600 })
  await write("gateway.json", intent.document.projection)
  await write("relay.url", intent.document.relay)
  await write("machine-endpoint-v2.json", encodeMachineEndpointKey(key))
  await writeFile(probeArtifactPath, probeArtifact, { mode: 0o600 })
  await writeFile(service.daemon.active.manifestPath, artifactManifestBytes(runtimeDigest, bundleDigest), { mode: 0o600 })
  return { home, service, intent, key, route, probeArtifactPath, probeArtifact,
    input: { service, stateDirectory, machineId, markerDigest: intent.digest,
      probeArtifactPath, probeArtifactDigest: hash(probeArtifact) },
    write, cleanup: () => rm(home, { recursive: true, force: true }) }
}

test("a dedicated transient probe may read one exact candidate while ordinary/systemd startup still ignores its key", async () => {
  const it = await world()
  try {
    expect(await machinePhoneCredentialAdmission({ stateDirectory: it.service.daemon.stateDirectory })).toBe("inert")
    const authorized = await authorizeManagedPhoneTransientProbe(it.input)
    expect(authorized.key).toEqual(it.key)
    expect(authorized.route).toBe(it.route)
    expect(authorized.intent.artifactGeneration).toBe(it.intent.document.artifactGeneration)
  } finally { await it.cleanup() }
})

test("a seal-less compact gateway with the marker's projection values authorizes the probe", async () => {
  const it = await world()
  try {
    await it.write("gateway.json", `${JSON.stringify(JSON.parse(it.intent.document.projection))}\n`)
    const authorized = await authorizeManagedPhoneTransientProbe(it.input)
    expect(authorized.route).toBe(it.route)
    expect(authorized.sealFingerprint).toBeUndefined()
  } finally { await it.cleanup() }
})

test("an existing valid private seal is preserved beside exact public grants; a foreign or malformed seal is refused", async () => {
  const it = await world()
  try {
    const seal = await mintSealKey(crypto.subtle)
    const projection = JSON.parse(it.intent.document.projection)
    await it.write("gateway.json", JSON.stringify({ ...projection, seal }) + "\n")
    expect((await authorizeManagedPhoneTransientProbe(it.input)).intent.projection).toBe(it.intent.document.projection)
    expect(await machinePhoneCredentialAdmission({ stateDirectory: it.service.daemon.stateDirectory })).toBe("inert")
    await it.write("gateway.json", JSON.stringify({ ...projection, seal: { ...seal, privateJwk: { ...seal.privateJwk, x: "foreign" } } }) + "\n")
    await expect(authorizeManagedPhoneTransientProbe(it.input)).rejects.toThrow(/phone-only probe/)
    await it.write("gateway.json", JSON.stringify({ ...projection, home: { id: "z".repeat(26), secret: "e".repeat(64) }, seal }) + "\n")
    await expect(authorizeManagedPhoneTransientProbe(it.input)).rejects.toThrow(/phone-only probe/)
  } finally { await it.cleanup() }
})

test("a changed marker, projection, key, relay, manifest, or phone-only artifact refuses before any route can open", async () => {
  for (const changed of ["marker", "projection", "key", "relay", "manifest", "artifact"] as const) {
    const it = await world()
    try {
      if (changed === "marker") await it.write("managed-phone-activation-v1.intent", "malformed", it.service.daemon.root)
      if (changed === "projection") await it.write("gateway.json", '{"enabled":true,"devices":[]}\n')
      if (changed === "key") await it.write("machine-endpoint-v2.json", "foreign key\n")
      if (changed === "relay") await it.write("relay.url", "wss://another.example/hosts\n")
      if (changed === "manifest") await it.write("manifest", "runtime " + "e".repeat(64) + "\ndaemon " + "d".repeat(64) + "\n", it.service.daemon.active.directory)
      if (changed === "artifact") await it.write("phone-probe.mjs", "different code", it.service.daemon.active.directory)
      await expect(authorizeManagedPhoneTransientProbe(it.input)).rejects.toThrow(/phone-only probe/)
      expect(await machinePhoneCredentialAdmission({ stateDirectory: it.service.daemon.stateDirectory })).toBe("inert")
    } finally { await it.cleanup() }
  }
})

test("each changed private file names itself in the refusal", async () => {
  const named = { relay: "relay.url differs from the relay the marker names", manifest: "the active manifest is another generation than the marker names",
    artifact: "phone-probe.mjs differs from the pinned probe artifact", projection: "gateway.json is not the projection the marker names" } as const
  for (const changed of ["relay", "manifest", "artifact", "projection"] as const) {
    const it = await world()
    try {
      if (changed === "projection") await it.write("gateway.json", '{"enabled":true,"devices":[]}\n')
      if (changed === "relay") await it.write("relay.url", "wss://another.example/hosts\n")
      if (changed === "manifest") await it.write("manifest", "runtime " + "e".repeat(64) + "\ndaemon " + "d".repeat(64) + "\n", it.service.daemon.active.directory)
      if (changed === "artifact") await it.write("phone-probe.mjs", "different code", it.service.daemon.active.directory)
      await expect(authorizeManagedPhoneTransientProbe(it.input)).rejects.toThrow(named[changed])
    } finally { await it.cleanup() }
  }
})
