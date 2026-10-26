import { createHash } from "node:crypto"
import { expect, test } from "bun:test"
import { chmod, mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { createRemoteUserServicePlan } from "./remote-user-service"
import {
  managedFreshIntent,
  managedFreshIntentCommand,
  managedFreshIntentGeneration,
  managedFreshIntentPresenceCommand,
  managedFreshIntentReadCommand,
} from "./managed-fresh-cutover-intent"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const service = createRemoteUserServicePlan({
  remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@dev.internal",
})

test("a fresh cutover's exact marker is bound to the account, machine and desired artifact", () => {
  const intent = managedFreshIntent({ service, ownerUid: "1000", machineId: "brian@dev.internal", generation: "a".repeat(64) })
  expect(intent.path).toBe("/home/brian/.local/share/dev.michiadas.tend/managed-fresh-cutover-v1.intent")
  expect(intent.text).toBe(`managed-fresh-cutover-v1\nuid 1000\nmachine brian@dev.internal\ngeneration ${"a".repeat(64)}\n`)
  expect(intent.digest).toBe(createHash("sha256").update(intent.text).digest("hex"))
  expect(intent.bytes).toBe(Buffer.byteLength(intent.text))
  expect(managedFreshIntentCommand("observe", service, "1000", intent).slice(3))
    .toEqual(["tend-managed-fresh-intent", "observe", service.daemon.root, intent.path, "1000", intent.digest, String(intent.bytes)])
  expect(managedFreshIntentCommand("clear", service, "1000", intent)[4]).toBe("clear")
  expect(managedFreshIntentPresenceCommand(service, "1000").slice(3)).toEqual([
    "tend-managed-fresh-intent", "peek", service.daemon.root, intent.path, "1000", "0".repeat(64), "0",
  ])
})

test("an intent cannot carry a shell delimiter, another uid or an unpinned generation", () => {
  const base = { service, ownerUid: "1000", machineId: "brian@dev.internal", generation: "a".repeat(64) }
  expect(() => managedFreshIntent({ ...base, machineId: "brian@dev.internal\nrm" })).toThrow(/intent/)
  expect(() => managedFreshIntent({ ...base, ownerUid: "01000" })).toThrow(/intent/)
  expect(() => managedFreshIntent({ ...base, generation: "unknown" })).toThrow(/intent/)
  expect(managedFreshIntent({ ...base, machineId: "build_user@10.0.0.4:2222" }).text).toContain("machine build_user@10.0.0.4:2222")
})

test("a standing marker names its generation only when it is this account's and this machine's exact marker", () => {
  const generation = "b".repeat(64)
  const { text } = managedFreshIntent({ service, ownerUid: "1000", machineId: "brian@dev.internal", generation })
  const ours = { ownerUid: "1000", machineId: "brian@dev.internal" }
  expect(managedFreshIntentGeneration(text, ours)).toBe(generation)
  expect(managedFreshIntentGeneration(text, { ...ours, ownerUid: "1001" })).toBeUndefined()
  expect(managedFreshIntentGeneration(text, { ...ours, machineId: "brian@other.internal" })).toBeUndefined()
  expect(managedFreshIntentGeneration(`${text}extra\n`, ours)).toBeUndefined()
  expect(managedFreshIntentGeneration(text.replace(generation, "unknown"), ours)).toBeUndefined()
})

test.skipIf(process.platform !== "linux")("the real marker command reads a standing marker's exact text and refuses one that is not private", async () => {
  const home = await temporary.create("tend-fresh-intent-")
  try {
    const uid = String(process.getuid?.() ?? 0)
    const plan = createRemoteUserServicePlan({ remoteUid: uid, remoteHome: home, machineId: "brian@dev.internal" })
    await mkdir(plan.daemon.root, { recursive: true, mode: 0o700 })
    const intent = managedFreshIntent({ service: plan, ownerUid: uid, machineId: "brian@dev.internal", generation: "c".repeat(64) })
    await writeFile(intent.path, intent.text, { mode: 0o600 })
    const read = Bun.spawnSync([...managedFreshIntentReadCommand(plan, uid)])
    expect({ exitCode: read.exitCode, stdout: read.stdout.toString() }).toEqual({ exitCode: 0, stdout: intent.text })
    await chmod(intent.path, 0o644)
    expect(Bun.spawnSync([...managedFreshIntentReadCommand(plan, uid)]).exitCode).not.toBe(0)
  } finally {
    await rm(home, { recursive: true, force: true })
  }
})
