import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { encodeMachineEndpointCredential } from "./machine-endpoint-credential"
import { mintSealKey, sealFingerprint } from "../phone/seal"
import { routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"

const MACHINE = "brian@dev.internal"
const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const OTHER_MACHINE = "brian@another.internal"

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

test("the devbox mints its own endpoint key only inside an activation and reports only its route", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-endpoint-key-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const keyPath = join(state, "machine-endpoint-v2.json")
  try {
    const absent = await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])
    expect(absent.code).not.toBe(0)
    expect(await readdir(state)).toEqual([])
    await writeFile(join(root, "managed-phone-activation-v1.intent"), "activation\n", { mode: 0o600 })
    const minted = await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])
    expect(minted.code).toBe(0)
    expect(minted.stdout).toMatch(/^endpoint-key-v1 [a-z2-7]{26}\n$/)
    const document = JSON.parse(await readFile(keyPath, "utf8"))
    expect((await lstat(keyPath)).mode & 0o777).toBe(0o600)
    expect(await routeIdOf(crypto.subtle, document.relayKey.publicJwk)).toBe(minted.stdout.slice("endpoint-key-v1 ".length, -1))
    expect(minted.stdout).not.toContain(document.relayKey.privateJwk.d)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a second mint and a read report the same route and leave the key untouched", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-endpoint-key-again-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const keyPath = join(state, "machine-endpoint-v2.json")
  try {
    await writeFile(join(root, "managed-phone-activation-v1.intent"), "activation\n", { mode: 0o600 })
    const minted = await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])
    expect(minted.code).toBe(0)
    const bytes = await readFile(keyPath)
    expect(await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])).toEqual(minted)
    expect(await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "read"])).toEqual(minted)
    expect(await readFile(keyPath)).toEqual(bytes)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a key for another machine, a symlinked key and a stale incoming file are handled", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-endpoint-key-foreign-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const keyPath = join(state, "machine-endpoint-v2.json")
  try {
    await writeFile(join(root, "managed-phone-activation-v1.intent"), "activation\n", { mode: 0o600 })
    expect((await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])).code).toBe(0)
    expect((await command("endpoint-key", [state, uid, OTHER_MACHINE, INSTALLATION, "read"])).code).not.toBe(0)

    const source = join(root, "elsewhere.json")
    await writeFile(source, await readFile(keyPath), { mode: 0o600 })
    await rm(keyPath)
    await symlink(source, keyPath)
    expect((await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "read"])).code).not.toBe(0)
    await rm(keyPath)

    await writeFile(`${keyPath}.incoming`, "stale\n", { mode: 0o600 })
    expect((await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])).code).toBe(0)
    expect(await readdir(state)).toEqual(["machine-endpoint-v2.json"])
  } finally { await rm(root, { recursive: true, force: true }) }
})
