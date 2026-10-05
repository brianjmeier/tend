import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import { mintSealKey, sealFingerprint } from "../phone/seal"

const launcher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname
const command = async (operation: string, args: readonly string[], stdin?: string) => {
  const child = Bun.spawn([process.execPath, launcher, "--managed-phone-maintenance-v1", operation, ...args], {
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe",
  })
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { code, stdout, stderr }
}

test("the compiled-operation contract proves only exact owner-private probe artifact bytes", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-artifact-")
  const active = join(root, "active")
  await mkdir(active, { mode: 0o700 })
  const artifact = "dedicated phone-only bundle"
  const digest = createHash("sha256").update(artifact).digest("hex")
  try {
    await writeFile(join(active, "phone-probe.mjs"), artifact, { mode: 0o600 })
    expect((await command("probe-artifact", [active, String(process.getuid!()), digest, String(Buffer.byteLength(artifact))])).stdout).toBe("tend-phone-probe-artifact-v1\n")
    expect((await command("probe-artifact", [active, String(process.getuid!()), "0".repeat(64), String(Buffer.byteLength(artifact))])).code).not.toBe(0)
    await chmod(join(active, "phone-probe.mjs"), 0o644)
    expect((await command("probe-artifact", [active, String(process.getuid!()), digest, String(Buffer.byteLength(artifact))])).code).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("phone-off setup can prove three phone files absent without an enabled-home projection", async () => {
  const state = await mkdtemp("/tmp/tend-maintenance-phone-off-")
  await chmod(state, 0o700)
  try {
    const answer = await command("phone-files", [state, String(process.getuid!()), "prepare"],
      JSON.stringify({ gateway: "", relay: "", credential: "" }))
    expect(answer).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
  } finally { await rm(state, { recursive: true, force: true }) }
})

test("pending retry proves exact standing phone files and saved seal only when the marker is absent", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-prove-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const projection = { enabled: true, port: 7420, devices: [], grantRevision: 0 }
  const gateway = `${JSON.stringify(projection)}\n`
  const relay = "wss://relay.example/hosts\n"
  const credential = "exact credential\n"
  const seal = await mintSealKey(crypto.subtle)
  const fingerprint = await sealFingerprint(crypto.subtle, seal.publicJwk)
  const expected = JSON.stringify({ gateway, relay, credential })
  const prove = (pin = fingerprint) => command("phone-files-prove", [state, uid, pin], expected)
  try {
    await writeFile(join(state, "gateway.json"), `${JSON.stringify({ ...projection, seal })}\n`, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    await writeFile(join(state, "machine-endpoint-v1.json"), credential, { mode: 0o600 })
    expect((await prove()).stdout).toBe("phone-files-proved-v1\n")
    expect((await prove("a".repeat(32))).code).not.toBe(0)
    await writeFile(join(root, "managed-phone-activation-v1.intent"), "pending\n", { mode: 0o600 })
    expect((await prove()).code).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})


test("existing-route adoption proves private credential, relay and seal without treating legacy grants as authority", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-existing-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const intent = { machineId: "brian@dev.internal", installationId: "a".repeat(26),
    machineRouteId: "b".repeat(26), generation: 0 as const, secret: "c".repeat(64), enrolled: true }
  const credential = encodeMachineEndpointCredential(intent)
  const relay = "wss://relay.example/hosts\n"
  const seal = await mintSealKey(crypto.subtle)
  const fingerprint = await sealFingerprint(crypto.subtle, seal.publicJwk)
  const gateway = { enabled: true, port: 7420, devices: [], seal }
  const prove = (pin = "unrecorded", expectedRelay = relay, expectedCredential = credential) =>
    command("existing-phone-route", [state, uid, pin], JSON.stringify({ relay: expectedRelay, credential: expectedCredential }))
  try {
    await writeFile(join(state, "gateway.json"), `${JSON.stringify(gateway)}\n`, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    await writeFile(join(state, "machine-endpoint-v1.json"), credential, { mode: 0o600 })
    expect(await prove()).toMatchObject({ code: 0, stdout: `existing-phone-route-proved-v1 ${fingerprint}\n` })
    expect((await prove(fingerprint)).code).toBe(0)
    expect((await prove("a".repeat(32))).code).not.toBe(0)
    expect((await prove(fingerprint, "wss://foreign.example/hosts\n")).code).not.toBe(0)
    expect((await prove(fingerprint, relay, encodeMachineEndpointCredential({ ...intent, machineRouteId: "d".repeat(26) }))).code).not.toBe(0)
    await writeFile(join(state, "gateway.json"), JSON.stringify({ ...gateway, home: { id: intent.installationId, secret: intent.secret } }), { mode: 0o600 })
    expect((await prove(fingerprint)).code).not.toBe(0)
    await writeFile(join(state, "gateway.json"), JSON.stringify(gateway), { mode: 0o600 })
    await writeFile(join(root, "managed-phone-activation-v1.intent"), "pending", { mode: 0o600 })
    expect((await prove(fingerprint)).code).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
