import { realClock } from "../runtime/timers"
import { sequentialIds } from "./test-support/sequential-ids"
import { afterEach, expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"

import { createDaemonRuntime } from "../runtime/daemon-runtime"
import type { GatewayDocument } from "../phone/phone-gateway"
import { openMachineEndpointLedger } from "./machine-endpoint-ledger"
import { createSshMachineGateway } from "./remote-stations"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const directories: string[] = []
afterEach(async () => { await Promise.all(directories.splice(0).map(directory => rm(directory, { recursive: true, force: true }))) })

test("an older enrolled endpoint without a managed grant token still appears pending on revoke", async () => {
  const stateDirectory = await temporary.create("tend-grant-report-")
  directories.push(stateDirectory)
  const installationId = "a".repeat(26)
  const endpoints = await openMachineEndpointLedger({ stateDirectory, installationId })
  await endpoints.ensure("old@linux")
  await endpoints.recordRoute("old@linux", "b".repeat(26))
  const runtime = createDaemonRuntime()
  const gateway = createSshMachineGateway({ leaseOpen: () => false, randomId: sequentialIds(), environment: {}, timers: realClock, now: realClock.now,  runtime, stateDirectory,
    linuxRuntimePath: "/missing/runtime", linuxDaemonBundlePath: "/missing/daemon", linuxArtifactDescriptorPath: "/missing/descriptor",
  })
  try {
    await gateway.prepare(installationId)
    const home: GatewayDocument = { enabled: false, port: 7420, devices: [], grantRevision: 2,
      home: { id: installationId },
    }
    expect(gateway.status(home)).toEqual({ revision: 2, machines: [{ machineId: "old@linux", state: "pending" }] })
  } finally {
    await gateway.stop()
    await runtime.dispose()
  }
})
