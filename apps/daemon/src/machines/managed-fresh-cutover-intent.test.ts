import { createHash } from "node:crypto"
import { expect, test } from "bun:test"

import { createRemoteUserServicePlan } from "./remote-user-service"
import { managedFreshIntent, managedFreshIntentCommand, managedFreshIntentPresenceCommand } from "./managed-fresh-cutover-intent"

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
