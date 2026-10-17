import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { mintSealKey, sealFingerprint } from "../phone/seal"
import { routeIdOf } from "../../../../packages/protocol/src/route-relay-wire"

const MACHINE = "brian@dev.internal"
const INSTALLATION = "abcdefghijklmnopqrstuvwxyz"
const OTHER_MACHINE = "brian@another.internal"
const MARKER_PROJECTION = '{\n  "enabled": true,\n  "port": 7420,\n  "devices": [],\n  "grantRevision": 1\n}\n'
const COMPACT_PUBLICATION = '{"enabled":true,"port":7420,"devices":[],"grantRevision":1}\n'

const launcher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname
const command = async (operation: string, args: readonly string[], stdin?: string) => {
  const child = Bun.spawn([process.execPath, launcher, "--managed-phone-maintenance-v1", operation, ...args], {
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe",
  })
  const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { code, stdout, stderr }
}

const markerPath = (root: string) => join(root, "managed-phone-activation-v1.intent")
const writeMarker = (root: string, machineId = MACHINE) =>
  writeFile(markerPath(root), JSON.stringify({ machineId, installationId: INSTALLATION }), { mode: 0o600 })

const mintKey = async (root: string, state: string, uid: string, machineId = MACHINE): Promise<string> => {
  await writeMarker(root, machineId)
  const minted = await command("endpoint-key", [state, uid, machineId, INSTALLATION, "mint"])
  if (minted.code !== 0) throw new Error(`endpoint-key mint failed: ${minted.stderr}`)
  await rm(markerPath(root))
  return minted.stdout.slice("endpoint-key-v1 ".length, -1)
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
      JSON.stringify({ gateway: "", relay: "", route: "" }))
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
  const seal = await mintSealKey(crypto.subtle)
  const fingerprint = await sealFingerprint(crypto.subtle, seal.publicJwk)
  try {
    const route = await mintKey(root, state, uid)
    const expected = JSON.stringify({ gateway, relay, route })
    const prove = (pin = fingerprint) => command("phone-files-prove", [state, uid, pin], expected)
    await writeFile(join(state, "gateway.json"), `${JSON.stringify({ ...projection, seal })}\n`, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    expect((await prove()).stdout).toBe("phone-files-proved-v1\n")
    expect((await prove("a".repeat(32))).code).not.toBe(0)
    await writeMarker(root)
    expect((await prove()).code).not.toBe(0)
    await rm(markerPath(root))
    expect((await prove(fingerprint)).stdout).toBe("phone-files-proved-v1\n")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("existing-route adoption proves private key, relay and seal without treating legacy grants as authority", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-existing-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const relay = "wss://relay.example/hosts\n"
  const seal = await mintSealKey(crypto.subtle)
  const fingerprint = await sealFingerprint(crypto.subtle, seal.publicJwk)
  const gateway = { enabled: true, port: 7420, devices: [], seal }
  try {
    const route = await mintKey(root, state, uid)
    const prove = (pin = "unrecorded", expectedRelay = relay, expectedRoute = route) =>
      command("existing-phone-route", [state, uid, pin], JSON.stringify({ relay: expectedRelay, route: expectedRoute }))
    await writeFile(join(state, "gateway.json"), `${JSON.stringify(gateway)}\n`, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    expect(await prove()).toMatchObject({ code: 0, stdout: `existing-phone-route-proved-v1 ${fingerprint}\n` })
    expect((await prove(fingerprint)).code).toBe(0)
    expect((await prove("a".repeat(32))).code).not.toBe(0)
    expect((await prove(fingerprint, "wss://foreign.example/hosts\n")).code).not.toBe(0)
    expect((await prove(fingerprint, relay, "b".repeat(26))).code).not.toBe(0)
    await writeFile(join(state, "gateway.json"), JSON.stringify({ ...gateway, home: { id: INSTALLATION, secret: "c".repeat(64) } }), { mode: 0o600 })
    expect((await prove(fingerprint)).code).not.toBe(0)
    await writeFile(join(state, "gateway.json"), JSON.stringify(gateway), { mode: 0o600 })
    await writeMarker(root)
    expect((await prove(fingerprint)).code).not.toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("restore removes our own key and its incoming file, never another machine's", async () => {
  const ours = await mkdtemp("/tmp/tend-maintenance-restore-ours-")
  const foreign = await mkdtemp("/tmp/tend-maintenance-restore-foreign-")
  const uid = String(process.getuid!())
  const relay = "wss://relay.example/hosts\n"
  const prepare = async (root: string, machineId: string): Promise<{ state: string; key: string; incoming: string }> => {
    const state = join(root, "state")
    await mkdir(state, { mode: 0o700 })
    await writeMarker(root)
    await writeFile(join(state, "gateway.json"), MARKER_PROJECTION, { mode: 0o600 })
    await writeFile(join(state, "relay.url"), relay, { mode: 0o600 })
    const minted = await command("endpoint-key", [state, uid, machineId, INSTALLATION, "mint"])
    if (minted.code !== 0) throw new Error(`endpoint-key mint failed: ${minted.stderr}`)
    const key = join(state, "machine-endpoint-v2.json")
    const incoming = `${key}.incoming`
    await writeFile(incoming, "stale\n", { mode: 0o600 })
    return { state, key, incoming }
  }
  const restore = (state: string) => command("phone-files", [state, uid, "restore"],
    JSON.stringify({ gateway: MARKER_PROJECTION, relay, route: "" }))
  try {
    const own = await prepare(ours, MACHINE)
    expect((await restore(own.state)).stdout).toBe("managed-phone-inert-v1\n")
    await expect(lstat(own.key)).rejects.toThrow()
    await expect(lstat(own.incoming)).rejects.toThrow()

    const other = await prepare(foreign, OTHER_MACHINE)
    expect((await restore(other.state)).stdout).toBe("managed-phone-inert-v1\n")
    expect((await lstat(other.key)).isFile()).toBe(true)
  } finally {
    await rm(ours, { recursive: true, force: true })
    await rm(foreign, { recursive: true, force: true })
  }
})

const restoreWorld = async (gateway: string) => {
  const root = await mkdtemp("/tmp/tend-maintenance-restore-format-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  await writeMarker(root)
  await writeFile(join(state, "gateway.json"), gateway, { mode: 0o600 })
  await writeFile(join(state, "relay.url"), "wss://relay.example/hosts\n", { mode: 0o600 })
  const restore = () => command("phone-files", [state, String(process.getuid!()), "restore"],
    JSON.stringify({ gateway: MARKER_PROJECTION, relay: "wss://relay.example/hosts\n", route: "" }))
  return { root, state, restore }
}

test("restore retires a seal-less compact gateway whose values are the marker's projection", async () => {
  const it = await restoreWorld(COMPACT_PUBLICATION)
  try {
    expect(await it.restore()).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
    await expect(lstat(join(it.state, "gateway.json"))).rejects.toThrow()
    await expect(lstat(join(it.state, "relay.url"))).rejects.toThrow()
  } finally { await rm(it.root, { recursive: true, force: true }) }
})

test("restore refuses a seal-less gateway whose values differ from the marker's projection", async () => {
  const it = await restoreWorld('{"enabled":true,"port":7420,"devices":[],"grantRevision":2}\n')
  try {
    expect((await it.restore()).code).not.toBe(0)
    expect(await readFile(join(it.state, "gateway.json"), "utf8")).toBe('{"enabled":true,"port":7420,"devices":[],"grantRevision":2}\n')
  } finally { await rm(it.root, { recursive: true, force: true }) }
})

test("the restore check proves the marker's files retirable without touching them, and refuses where restore would", async () => {
  const check = (state: string) => command("phone-files", [state, String(process.getuid!()), "check"],
    JSON.stringify({ gateway: MARKER_PROJECTION, relay: "wss://relay.example/hosts\n", route: "" }))
  const retirable = await restoreWorld(COMPACT_PUBLICATION)
  const stuck = await restoreWorld('{"enabled":true,"port":7420,"devices":[],"grantRevision":2}\n')
  try {
    expect(await check(retirable.state)).toMatchObject({ code: 0, stdout: "managed-phone-restorable-v1\n" })
    expect(await readFile(join(retirable.state, "gateway.json"), "utf8")).toBe(COMPACT_PUBLICATION)
    expect((await lstat(join(retirable.state, "relay.url"))).isFile()).toBe(true)
    expect((await check(stuck.state)).code).not.toBe(0)
    expect((await stuck.restore()).code).not.toBe(0)
    expect((await lstat(join(stuck.state, "gateway.json"))).isFile()).toBe(true)
  } finally {
    await rm(retirable.root, { recursive: true, force: true })
    await rm(stuck.root, { recursive: true, force: true })
  }
})

test("gateway-publish writes the marker's projection bytes, so restore and the probe read back what was published", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-publish-format-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  try {
    const published = await command("gateway-publish", [join(state, "gateway.json"), String(process.getuid!())], MARKER_PROJECTION)
    expect(published).toMatchObject({ code: 0, stdout: "tend-machine-gateway-published\n" })
    expect(await readFile(join(state, "gateway.json"), "utf8")).toBe(MARKER_PROJECTION)
    await writeMarker(root)
    await writeFile(join(state, "relay.url"), "wss://relay.example/hosts\n", { mode: 0o600 })
    const restored = await command("phone-files", [state, String(process.getuid!()), "restore"],
      JSON.stringify({ gateway: MARKER_PROJECTION, relay: "wss://relay.example/hosts\n", route: "" }))
    expect(restored).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a standing activation marker is reported, so a cut-over can start the candidate inert beside its phone files", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-marker-stands-")
  const state = join(root, "state")
  await chmod(root, 0o700)
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  try {
    expect((await command("activation-marker-stands", [state, uid])).code).not.toBe(0)
    await writeMarker(root)
    expect(await command("activation-marker-stands", [state, uid])).toMatchObject({ code: 0, stdout: "managed-phone-marker-standing-v1\n" })
    await chmod(root, 0o755)
    expect((await command("activation-marker-stands", [state, uid])).code).not.toBe(0)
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
    await writeMarker(root)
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
    await writeMarker(root)
    const minted = await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])
    expect(minted.code).toBe(0)
    const bytes = await readFile(keyPath)
    expect(await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "mint"])).toEqual(minted)
    expect(await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "read"])).toEqual(minted)
    expect(await readFile(keyPath)).toEqual(bytes)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a key minted under a strict umask is still the owner's private file, so a later read and re-enrollment find it", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-endpoint-key-umask-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  try {
    await writeMarker(root)
    const strict = Bun.spawn(["/bin/sh", "-c", 'umask 0377; exec "$0" "$@"', process.execPath, launcher, "--managed-phone-maintenance-v1", "endpoint-key", state, uid, MACHINE, INSTALLATION, "mint"], {
      stdin: "ignore", stdout: "pipe", stderr: "pipe",
    })
    const [code, minted] = await Promise.all([strict.exited, new Response(strict.stdout).text()])
    expect(code).toBe(0)
    expect((await lstat(join(state, "machine-endpoint-v2.json"))).mode & 0o777).toBe(0o600)
    expect((await command("endpoint-key", [state, uid, MACHINE, INSTALLATION, "read"])).stdout).toBe(minted)
  } finally { await rm(root, { recursive: true, force: true }) }
})

const preCutoverState = async (): Promise<{ root: string; state: string }> => {
  const root = await mkdtemp("/tmp/tend-maintenance-pre-cutover-")
  await chmod(root, 0o700)
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  await writeFile(join(state, "gateway.json"), MARKER_PROJECTION, { mode: 0o600 })
  await writeFile(join(state, "relay.url"), "wss://relay.example/hosts\n", { mode: 0o600 })
  await writeFile(join(state, "machine-endpoint-v1.json"), "v1-key\n", { mode: 0o600 })
  return { root, state }
}

const prepareState = (state: string) =>
  command("phone-files", [state, String(process.getuid!()), "prepare"],
    JSON.stringify({ gateway: "", relay: "", route: "" }))

test("a pre-cutover phone route retires to inert and nothing else is touched", async () => {
  const { root, state } = await preCutoverState()
  const uid = String(process.getuid!())
  const keep = "state document bytes\n"
  try {
    await writeFile(join(state, "state-document.json"), keep, { mode: 0o600 })
    const retired = await command("retire-pre-cutover-phone-files", [state, uid])
    expect(retired).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
    await expect(lstat(join(state, "gateway.json"))).rejects.toThrow()
    await expect(lstat(join(state, "relay.url"))).rejects.toThrow()
    await expect(lstat(join(state, "machine-endpoint-v1.json"))).rejects.toThrow()
    expect(await readFile(join(state, "state-document.json"), "utf8")).toBe(keep)
    expect(await prepareState(state)).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a v2 credential is never retired", async () => {
  const { root, state } = await preCutoverState()
  const uid = String(process.getuid!())
  try {
    await writeFile(join(state, "machine-endpoint-v2.json"), "v2-key\n", { mode: 0o600 })
    const retired = await command("retire-pre-cutover-phone-files", [state, uid])
    expect(retired).toMatchObject({ code: 0, stdout: "managed-phone-current-v1\n" })
    for (const name of ["gateway.json", "relay.url", "machine-endpoint-v1.json", "machine-endpoint-v2.json"]) {
      expect((await lstat(join(state, name))).isFile()).toBe(true)
    }
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a current activation marker answers that nothing is pre-cutover, and a malformed one refuses; neither retires", async () => {
  const uid = String(process.getuid!())
  for (const [markerBytes, answer] of [[`${JSON.stringify({ version: 2, machineId: MACHINE })}\n`, "managed-phone-current-v1\n"], ["not json\n", undefined]] as const) {
    const { root, state } = await preCutoverState()
    try {
      await writeFile(markerPath(root), markerBytes, { mode: 0o600 })
      const retired = await command("retire-pre-cutover-phone-files", [state, uid])
      if (answer === undefined) expect(retired.code).not.toBe(0)
      else expect(retired).toMatchObject({ code: 0, stdout: answer })
      for (const name of ["gateway.json", "relay.url", "machine-endpoint-v1.json"]) {
        expect((await lstat(join(state, name))).isFile()).toBe(true)
      }
      expect(await readFile(markerPath(root), "utf8")).toBe(markerBytes)
    } finally { await rm(root, { recursive: true, force: true }) }
  }
})

test("retirement clears a pre-cutover activation marker", async () => {
  const { root, state } = await preCutoverState()
  const uid = String(process.getuid!())
  const markerBytes = `${JSON.stringify({ version: 1, machineId: MACHINE })}\n`
  try {
    await writeFile(markerPath(root), markerBytes, { mode: 0o600 })
    const retired = await command("retire-pre-cutover-phone-files", [state, uid])
    expect(retired).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
    for (const name of ["gateway.json", "relay.url", "machine-endpoint-v1.json"]) {
      await expect(lstat(join(state, name))).rejects.toThrow()
    }
    await expect(lstat(markerPath(root))).rejects.toThrow()
    expect(await prepareState(state)).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("retirement clears a lone pre-cutover activation marker", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-lone-marker-")
  await chmod(root, 0o700)
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const markerBytes = `${JSON.stringify({ version: 1, machineId: MACHINE })}\n`
  try {
    await writeFile(markerPath(root), markerBytes, { mode: 0o600 })
    const retired = await command("retire-pre-cutover-phone-files", [state, uid])
    expect(retired).toMatchObject({ code: 0, stdout: "managed-phone-inert-v1\n" })
    await expect(lstat(markerPath(root))).rejects.toThrow()
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a retirement refuses a phone file another user owns or a symlink", async () => {
  const { root, state } = await preCutoverState()
  const uid = String(process.getuid!())
  try {
    const elsewhere = join(root, "elsewhere.relay")
    await writeFile(elsewhere, "wss://relay.example/hosts\n", { mode: 0o600 })
    await rm(join(state, "relay.url"))
    await symlink(elsewhere, join(state, "relay.url"))
    const retired = await command("retire-pre-cutover-phone-files", [state, uid])
    expect(retired.code).not.toBe(0)
    expect((await lstat(join(state, "gateway.json"))).isFile()).toBe(true)
    expect((await lstat(join(state, "machine-endpoint-v1.json"))).isFile()).toBe(true)
    expect((await lstat(join(state, "relay.url"))).isSymbolicLink()).toBe(true)
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a key for another machine, a symlinked key and a stale incoming file are handled", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-endpoint-key-foreign-")
  const state = join(root, "state")
  await mkdir(state, { mode: 0o700 })
  const uid = String(process.getuid!())
  const keyPath = join(state, "machine-endpoint-v2.json")
  try {
    await writeMarker(root)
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
