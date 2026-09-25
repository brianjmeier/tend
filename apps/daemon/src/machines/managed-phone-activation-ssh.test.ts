import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"

import { gatewayDocumentAt } from "../phone/phone-gateway"
import type { MachineSealBinding } from "./machine-endpoint"
import { openMachineEndpointLedger } from "./machine-endpoint-ledger"
import { activateManagedPhoneOverSsh } from "./managed-phone-activation-ssh"
import type { SshConnection } from "./machine-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const fingerprint = "b".repeat(32)

const harness = async (changeAt: "relay-disable" | "relay-revoke" | "credential-revoke" | null) => {
  const stateDirectory = await mkdtemp("/tmp/tend-activation-adapter-")
  const home = { id: installationId, secret: "s".repeat(64) }
  const gateway = gatewayDocumentAt(stateDirectory)
  await gateway.save({ enabled: true, port: 7420, devices: [], grantRevision: 0, home })
  const service = createRemoteUserServicePlan({
    remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId,
  })
  const calls: string[] = []
  const connection = {
    id: machineId,
    forward: async () => { calls.push("forward") },
    runRemote: async (argv: readonly string[]) => {
      if (argv.at(-1) === "prepare") { calls.push("prepare"); return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv.at(-1) === "restore") { calls.push("restore files"); return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" } }
      if (argv === service.lifecycle.stop) calls.push("stop")
      else if (argv === service.lifecycle.start) calls.push("start")
      else if (argv[2]?.includes("tend-machine-gateway-published")) {
        calls.push("publish gateway")
        return { exitCode: 0, stdout: "tend-machine-gateway-published\n", stderr: "" }
      } else if (argv[4] === `${service.daemon.stateDirectory}/relay.url`) {
        calls.push("publish relay")
        if (changeAt?.startsWith("relay-") === true) await gateway.save({ enabled: changeAt !== "relay-disable", port: 7420, devices: [], grantRevision: 1, home })
      } else if (argv[4] === service.daemon.machineEndpoint.credentialPath) {
        calls.push("publish credential")
        if (changeAt === "credential-revoke") await gateway.save({ enabled: true, port: 7420, devices: [], grantRevision: 1, home })
      }
      else throw new Error("Unexpected SSH command")
      return { exitCode: 0, stdout: "", stderr: "" }
    },
  } as unknown as SshConnection
  const input = {
    connection, service, stateDirectory, localSocketPath: "/tmp/activation-test.sock",
    activeIdentity: { runtimeDigest: "c".repeat(64), runtimeBytes: 100, bundleDigest: "d".repeat(64), bundleBytes: 100 },
    relayUrl: "wss://relay.example/hosts",
    fenceManagedClient: async () => { calls.push("fence") },
    restoreManagedClient: async () => {
      calls.push("release")
      if (changeAt === null) {
        const ledger = await openMachineEndpointLedger({ stateDirectory, installationId })
        const row = ledger.entries()[0]
        expect(row?.fingerprint).toBe(fingerprint)
      }
    },
    operations: {
      provePersistent: async () => { calls.push("prove local"); return { mainPid: "42" } },
      enroll: async ({ intent }: { intent: { installationId: string; machineRouteId: string; generation: 0 } }) => {
        calls.push("enroll")
        return { installationId: intent.installationId, machineRouteId: intent.machineRouteId, generation: intent.generation }
      },
      readBinding: async (request: { version: 1; machineId: string; installationId: string; machineRouteId: string }): Promise<MachineSealBinding> => {
        calls.push("read binding")
        return { ...request, fingerprint, daemonInstanceId: "expected-daemon" }
      },
      probeEndpoint: async () => { calls.push("prove route") },
    },
  }
  return { input, calls, cleanup: () => rm(stateDirectory, { recursive: true, force: true }) }
}

test("SSH activation releases its fence only after route proof and durable pin", async () => {
  const { input, calls, cleanup } = await harness(null)
  try {
    const binding = await activateManagedPhoneOverSsh(input)
    expect(binding.fingerprint).toBe(fingerprint)
    expect(calls).toEqual([
      "enroll", "prove local", "prepare", "fence", "stop", "publish gateway",
      "publish relay", "publish credential", "start", "prove local", "forward",
      "read binding", "prove route", "release",
    ])
  } finally { await cleanup() }
})

test("a disabled home after relay publication never publishes the credential and restores admission", async () => {
  const { input, calls, cleanup } = await harness("relay-disable")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).not.toContain("publish credential")
    expect(calls.slice(-5)).toEqual(["stop", "restore files", "start", "prove local", "release"])
  } finally { await cleanup() }
})

test("a new grant revision after relay publication never publishes a stale credential", async () => {
  const { input, calls, cleanup } = await harness("relay-revoke")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).not.toContain("publish credential")
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})

test("a revoke during credential publication retreats before service start", async () => {
  const { input, calls, cleanup } = await harness("credential-revoke")
  try {
    await expect(activateManagedPhoneOverSsh(input)).rejects.toThrow("grants changed")
    expect(calls).toContain("publish credential")
    expect(calls.filter(call => call === "start")).toHaveLength(1)
    expect(calls.indexOf("restore files")).toBeLessThan(calls.indexOf("start"))
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})
