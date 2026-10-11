import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { machinePhoneProjection } from "./remote-maintenance-bootstrap-ssh"
import {
  createManagedPhoneActivationIntent,
  decodeManagedPhoneActivationIntent,
  machinePhoneCredentialAdmission,
  managedPhoneActivationIntentCommand,
  managedPhoneActivationIntentPublication,
  managedPhoneActivationIntentPath,
} from "./managed-phone-activation-intent"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const generation = "c".repeat(64)
const endpoint = { machineId, installationId }
const gateway = {
  enabled: true,
  port: 7420,
  grantRevision: 9,
  home: { id: installationId, secret: "e".repeat(64) },
  devices: [{ id: "phone", name: "Phone", pairedAt: "2026-09-24T12:00:00.000Z", credential: {
    kind: "publicKey" as const, jwk: { kty: "EC", crv: "P-256", x: "x", y: "y" },
  } }],
}
const ownerUid = String(process.getuid!())
const sourceLauncher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname

const world = async () => {
  const base = await mkdtemp("/tmp/tend-phone-intent-")
  const root = join(base, "installation")
  const stateDirectory = join(root, "state")
  await mkdir(stateDirectory, { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  const intent = createManagedPhoneActivationIntent({
    installationRoot: root, stateDirectory, ownerUid,
    endpoint, artifactGeneration: generation, gateway,
    relayUrl: "wss://relay.example",
  })
  return { base, root, stateDirectory, intent, cleanup: () => rm(base, { recursive: true, force: true }) }
}

const run = async (argv: readonly string[]) => {
  const child = Bun.spawn([process.execPath, sourceLauncher, ...argv.slice(1)], { stdout: "pipe", stderr: "pipe" })
  const [exitCode, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ])
  return { exitCode, stdout, stderr }
}

test("the durable marker binds the exact machine, generation and public grant snapshot without copying either relay secret", async () => {
  const { root, stateDirectory, intent, cleanup } = await world()
  try {
    expect(intent.path).toBe(join(root, "managed-phone-activation-v1.intent"))
    expect(intent.path).toBe(managedPhoneActivationIntentPath(stateDirectory))
    expect(Object.keys(intent.document).sort()).toEqual([
      "artifactGeneration", "installationId", "machineId", "ownerUid", "projection", "relay", "version",
    ])
    expect(intent.text).not.toContain(gateway.home.secret)
    expect(intent.document.projection).toBe(JSON.stringify(machinePhoneProjection(gateway), null, 2) + "\n")
    const publication = managedPhoneActivationIntentPublication({ intent, ownerUid, token: "d".repeat(32) })
    expect(publication.stdin).toBe(intent.text)
    expect(publication.argv).toContain(intent.path)
    expect(decodeManagedPhoneActivationIntent(intent.text, { machineId, installationId, artifactGeneration: generation })).toEqual(intent.document)
    expect(() => decodeManagedPhoneActivationIntent(intent.text, { machineId: "someone@else", installationId, artifactGeneration: generation })).toThrow(/activation intent/)
  } finally { await cleanup() }
})

test("the marker names the relay by its bare origin", () => {
  const build = (relayUrl: string) => createManagedPhoneActivationIntent({
    installationRoot: "/tmp/installation", stateDirectory: "/tmp/installation/state",
    ownerUid, endpoint, artifactGeneration: generation, gateway, relayUrl,
  })
  expect(build("wss://relay.test").document.relay).toBe("wss://relay.test\n")
  const withPath = build("wss://relay.test/hosts")
  expect(withPath.document.relay).toBe("wss://relay.test\n")
  const withRelay = (relay: string) => `${JSON.stringify({ ...withPath.document, relay })}\n`
  expect(() => decodeManagedPhoneActivationIntent(withRelay("wss://relay.test/\n"))).toThrow(/activation intent/)
  expect(() => decodeManagedPhoneActivationIntent(withRelay("ws://relay.test\n"))).toThrow(/activation intent/)
})

test("a version 1 activation marker is refused", () => {
  const versionOne = `${JSON.stringify({
    version: 1, ownerUid, machineId, installationId, machineRouteId: "b".repeat(26),
    artifactGeneration: generation, projection: "{\"enabled\":true}\n", relay: "wss://relay.example\n",
  })}\n`
  expect(() => decodeManagedPhoneActivationIntent(versionOne)).toThrow(/activation intent/)
})

test("any pending marker, including a malformed file or symlink, keeps a published credential inert across startup", async () => {
  const { root, stateDirectory, intent, cleanup } = await world()
  try {
    const credential = join(stateDirectory, "machine-endpoint-v2.json")
    await writeFile(credential, "published before service start\n", { mode: 0o600 })
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("allowed")
    await writeFile(intent.path, intent.text, { mode: 0o600 })
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("inert")
    await writeFile(intent.path, "malformed", { mode: 0o600 })
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("inert")
    await unlink(intent.path)
    await symlink(credential, intent.path)
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("inert")
    await unlink(intent.path)
    expect(await machinePhoneCredentialAdmission({ stateDirectory })).toBe("allowed")
    await chmod(root, 0o755)
    await expect(machinePhoneCredentialAdmission({ stateDirectory })).rejects.toThrow(/activation intent/)
  } finally { await cleanup() }
})

test("remote read, observe and clear require an exact private marker; a changed marker is never cleared", async () => {
  const { stateDirectory, intent, cleanup } = await world()
  try {
    const command = (action: "read" | "observe" | "clear") => managedPhoneActivationIntentCommand({ action, runtimePath: process.execPath, stateDirectory, ownerUid, intent })
    expect((await run(command("read"))).stdout).toBe("missing-v1\n")
    await writeFile(intent.path, intent.text, { mode: 0o600 })
    expect((await run(command("read"))).stdout).toBe(intent.text)
    expect((await run(command("observe"))).stdout).toBe("present-v1\n")
    await writeFile(intent.path, intent.text.replace(generation, "d".repeat(64)), { mode: 0o600 })
    expect((await run(command("clear"))).exitCode).not.toBe(0)
    expect((await lstat(intent.path)).isFile()).toBe(true)
    await writeFile(intent.path, intent.text, { mode: 0o600 })
    expect((await run(command("clear"))).stdout).toBe("cleared-v1\n")
    expect(await readFile(intent.path).catch((error: NodeJS.ErrnoException) => error.code)).toBe("ENOENT")
  } finally { await cleanup() }
})
