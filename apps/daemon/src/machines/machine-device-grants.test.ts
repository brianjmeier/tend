import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { afterEach, beforeEach, expect, test } from "bun:test"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { OwnerFileCommitUncertainError, writeOwnerFile } from "../state/owner-file"
import { createMachineGrantOwner, machineGrantDigest, machineGrantProjectionOf, type MachineGrantProjection } from "./machine-device-grants"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const token = "b".repeat(64)
const capabilityDigest = createHash("sha256").update(token).digest("hex")
const jwk = { kty: "EC" as const, crv: "P-256" as const, x: "x".repeat(43), y: "y".repeat(43) }
const grant = (id: string) => ({ id, name: id, pairedAt: "2026-09-24T00:00:00.000Z", jwk })
const projection = (revision: number, grants = [grant("device-a")]): MachineGrantProjection => ({
  version: 1, machineId, installationId, revision, grants,
})

let runtime: ReturnType<typeof createDaemonRuntime>
let directory: string
beforeEach(async () => {
  runtime = createDaemonRuntime()
  directory = await temporary.create("tend-machine-grants-")
})
afterEach(async () => {
  await runtime.dispose()
  await rm(directory, { recursive: true, force: true })
})

test("a home capability commits only bounded public keys, then replaces the live verifier and acknowledges the exact revision", async () => {
  const live: number[] = []
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest,
    onCommitted: (next) => {
      const disk = JSON.parse(readFileSync(join(directory, "machine-device-grants-v1.json"), "utf8")) as MachineGrantProjection
      expect(disk).toEqual(next)
      live.push(next.revision)
    },
  })
  expect(await owner.apply(projection(1), token)).toEqual({ version: 1, revision: 1, digest: expect.stringMatching(/^[0-9a-f]{64}$/) })
  expect(live).toEqual([1])
  expect(owner.current().grants).toEqual([grant("device-a")])
  expect(JSON.stringify(owner.current())).not.toContain("secret")
  expect(await owner.apply(projection(2, []), token)).toEqual({ version: 1, revision: 2, digest: expect.any(String) })
  expect(live).toEqual([1, 2])
  expect(owner.current().grants).toEqual([])
})

test("stale, conflicting equal-revision, non-home and secret-bearing updates leave the verifier unchanged", async () => {
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest })
  await owner.apply(projection(4), token)
  expect(owner.status(token).revision).toBe(4)
  expect(() => owner.status("c".repeat(64))).toThrow(/home capability/)
  await expect(owner.apply(projection(3), token)).rejects.toThrow(/stale/)
  await expect(owner.apply(projection(4, [grant("other")]), token)).rejects.toThrow(/conflicting/)
  await expect(owner.apply(projection(5), "c".repeat(64))).rejects.toThrow(/home capability/)
  await expect(owner.apply({ ...projection(5), grants: [{ ...grant("bad"), jwk: { ...jwk, d: "private" } }] }, token)).rejects.toThrow(/public/)
  expect(owner.current()).toEqual(projection(4))
  expect((await owner.apply(projection(4), token)).revision).toBe(4)
})

test("a peer installation cannot spend its token or projection on this machine", async () => {
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest })
  const peerToken = "c".repeat(64)
  await expect(owner.apply(projection(1), peerToken)).rejects.toThrow(/home capability/)
  await expect(owner.apply({ ...projection(1), installationId: "d".repeat(26) }, token)).rejects.toThrow(/invalid or over-bound projection/)
  await expect(owner.apply({ ...projection(1), machineId: "peer@dev.internal" }, token)).rejects.toThrow(/invalid or over-bound projection/)
  expect(() => owner.status(token)).toThrow(/not committed/)
})

test("a first revision zero from a legacy home commits its existing public keys before acknowledgment", async () => {
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest })
  expect(() => owner.status(token)).toThrow(/not committed/)
  expect((await owner.apply(projection(0), token)).revision).toBe(0)
  expect(owner.current().grants).toEqual([grant("device-a")])
  expect(JSON.parse(readFileSync(join(directory, "machine-device-grants-v1.json"), "utf8"))).toEqual(projection(0))
  await expect(owner.apply(projection(0, [grant("other")]), token)).rejects.toThrow(/conflicting/)
})

test("a failed or uncertain file replacement never publishes uncommitted grants; restart reconciles an uncertain commit", async () => {
  const live: number[] = []
  let fail: "before" | "uncertain" | null = "before"
  const path = join(directory, "machine-device-grants-v1.json")
  const owner = await createMachineGrantOwner({ scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest,
    write: async (target, text) => {
      if (target !== path) return writeOwnerFile(target, text, 0o600)
      if (fail === "before") throw new Error("write refused")
      await writeFile(path, text, { mode: 0o600 })
      if (fail === "uncertain") throw new OwnerFileCommitUncertainError(path, new Error("directory sync refused"))
    },
    onCommitted: next => { live.push(next.revision) },
  })
  await expect(owner.apply(projection(1), token)).rejects.toThrow("write refused")
  expect(owner.current().revision).toBe(0)
  expect(live).toEqual([])
  fail = "uncertain"
  await expect(owner.apply(projection(1), token)).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  expect(owner.current().revision).toBe(0)
  expect(live).toEqual([])
  await expect(owner.apply(projection(2), token)).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  const reopened = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest })
  expect(reopened.current()).toEqual(projection(1))
})

test("a revoke whose commit is uncertain stops admitting the phone at once", async () => {
  const live: string[][] = []
  let uncertain = false
  const owner = await createMachineGrantOwner({ scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest,
    write: async (path, text) => {
      await writeOwnerFile(path, text, 0o600)
      if (uncertain && path.endsWith("machine-device-revocations-v1.json")) throw new OwnerFileCommitUncertainError(path, new Error("directory sync refused"))
    },
    onCommitted: next => { live.push(next.grants.map(device => device.id)) },
  })
  await owner.apply(projection(1, [grant("device-a"), grant("device-b")]), token)
  uncertain = true
  await expect(owner.revoke("device-a")).rejects.toBeInstanceOf(OwnerFileCommitUncertainError)
  expect(owner.current().grants.map(device => device.id)).toEqual(["device-b"])
  expect(live.at(-1)).toEqual(["device-b"])
})

test("the home projection carries its public keys and refuses an over-bound or unversioned grant set", () => {
  const home = { grantRevision: 6, devices: [
    { id: "device-a", name: "device-a", pairedAt: "2026-09-24T00:00:00.000Z", credential: { kind: "publicKey" as const, jwk } },
  ] }
  expect(machineGrantProjectionOf(home, machineId, installationId)).toEqual(projection(6))
  expect(machineGrantProjectionOf({ ...home, grantRevision: undefined }, machineId, installationId).revision).toBe(0)
  expect(() => machineGrantProjectionOf({ ...home, grantRevision: -1 }, machineId, installationId)).toThrow(/revision/)
  expect(() => machineGrantProjectionOf({ grantRevision: 1, devices: Array.from({ length: 257 }, (_, n) => ({ id: `d-${n}`, name: `d-${n}`, pairedAt: "2026-09-24T00:00:00.000Z", credential: { kind: "publicKey" as const, jwk } })) }, machineId, installationId)).toThrow(/bound/)
})

test("mixed-case home device IDs project in the decoder's ordinal order", () => {
  const home = { grantRevision: 1, devices: ["a", "Z"].map(id => ({
    id, name: id, pairedAt: "2026-09-24T00:00:00.000Z", credential: { kind: "publicKey" as const, jwk },
  })) }
  expect(machineGrantProjectionOf(home, machineId, installationId).grants.map(device => device.id)).toEqual(["Z", "a"])
})

test("a device revoked at the machine with HOME off is refused there at once, and HOME's later projection that still lists it does not bring it back", async () => {
  const live: string[][] = []
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest,
    onCommitted: next => { live.push(next.grants.map(device => device.id)) },
  })
  await owner.apply(projection(1, [grant("device-a"), grant("device-b")]), token)
  await owner.revoke("device-a")
  expect(live.at(-1)).toEqual(["device-b"])
  expect(owner.current().grants.map(device => device.id)).toEqual(["device-b"])
  const stillListed = projection(2, [grant("device-a"), grant("device-b")])
  expect(await owner.apply(stillListed, token)).toEqual({ version: 1, revision: 2, digest: machineGrantDigest(stillListed) })
  expect(live.at(-1)).toEqual(["device-b"])
  expect(owner.current().grants.map(device => device.id)).toEqual(["device-b"])
  await owner.apply(projection(3, [grant("device-b"), grant("device-c")]), token)
  expect(owner.current().grants.map(device => device.id)).toEqual(["device-b", "device-c"])
})

test("a machine's own revoke survives a restart", async () => {
  const options = { write: (path: string, text: string) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest }
  const owner = await createMachineGrantOwner(options)
  await owner.apply(projection(1, [grant("device-a"), grant("device-b")]), token)
  await owner.revoke("device-a")
  const reopened = await createMachineGrantOwner(options)
  expect(reopened.current().grants.map(device => device.id)).toEqual(["device-b"])
  expect(reopened.status(token).revision).toBe(1)
  await reopened.apply(projection(2, [grant("device-a"), grant("device-b")]), token)
  expect(reopened.current().grants.map(device => device.id)).toEqual(["device-b"])
})

test("the machine only removes: it cannot revoke a device it does not verify, and granting still needs HOME's capability", async () => {
  const owner = await createMachineGrantOwner({ write: (path, text) => writeOwnerFile(path, text, 0o600), scope: runtime.scope("services"), stateDirectory: directory, machineId, installationId, capabilityDigest })
  await owner.apply(projection(1, [grant("device-a")]), token)
  await expect(owner.revoke("device-z")).rejects.toThrow("No paired phone carries that id.")
  await owner.revoke("device-a")
  await expect(owner.revoke("device-a")).rejects.toThrow("No paired phone carries that id.")
  await expect(owner.apply(projection(2, [grant("device-a"), grant("device-b")]), "c".repeat(64))).rejects.toThrow(/home capability/)
  expect(owner.current().grants).toEqual([])
})
