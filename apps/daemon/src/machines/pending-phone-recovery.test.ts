import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { gatewayDocumentAt } from "../phone/phone-gateway"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { deriveArtifactGeneration } from "./artifact-generation"
import { openMachineEndpointLedger } from "./machine-endpoint-ledger"
import type { SshConnection } from "./machine-ssh"
import { createManagedClientAdmission } from "./managed-client-admission"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { recoverManagedPhoneInsideTransition } from "./managed-phone-activation-recovery-ssh"
import { createManagedPhoneTransitionGate } from "./managed-phone-transition-gate"
import { recoverPendingPhoneOrDeployInert } from "./pending-phone-recovery"
import { createRemoteUserServicePlan } from "./remote-user-service"

const machineId = "brian_theoai_ai@dev-brian"
const installationId = "a".repeat(26)
const launcher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname
const MARKER_PROJECTION = '{\n  "enabled": true,\n  "port": 7420,\n  "devices": [],\n  "grantRevision": 1\n}\n'
const COMPACT_PUBLICATION = '{"enabled":true,"port":7420,"devices":[],"grantRevision":1}\n'

const identities = {
  "alpha.111": { runtimeDigest: "1".repeat(64), runtimeBytes: 100, bundleDigest: "2".repeat(64), bundleBytes: 200 },
  fixed: { runtimeDigest: "1".repeat(64), runtimeBytes: 100, bundleDigest: "3".repeat(64), bundleBytes: 300 },
} as const

const maintenance = async (args: readonly string[], stdin?: string) => {
  const child = Bun.spawn([process.execPath, launcher, "--managed-phone-maintenance-v1", ...args], {
    stdin: stdin === undefined ? "ignore" : new Blob([stdin]), stdout: "pipe", stderr: "pipe",
  })
  const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  return { exitCode, stdout, stderr }
}

const present = async (path: string): Promise<boolean> => {
  try { await lstat(path); return true }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error }
}

const devBrianAsItStands = async () => {
  const uid = String(process.getuid!())
  const remoteHome = await mkdtemp("/tmp/tend-dev-brian-")
  const localState = await mkdtemp("/tmp/tend-dev-brian-mac-")
  const service = createRemoteUserServicePlan({ remoteUid: uid, remoteHome, machineId })
  const root = service.daemon.root, state = service.daemon.stateDirectory
  await mkdir(state, { recursive: true, mode: 0o700 })
  await chmod(root, 0o700)
  await chmod(state, 0o700)
  const home = { enabled: true, port: 7420, devices: [], grantRevision: 1, home: { id: installationId, secret: "e".repeat(64) } }
  await gatewayDocumentAt(localState).save(home)
  const intent = createManagedPhoneActivationIntent({ installationRoot: root, stateDirectory: state, ownerUid: uid,
    endpoint: { machineId, installationId },
    artifactGeneration: deriveArtifactGeneration(identities["alpha.111"].runtimeDigest, identities["alpha.111"].bundleDigest),
    gateway: home, relayUrl: "wss://relay.example" })
  await writeFile(intent.path, intent.text, { mode: 0o600 })
  const minted = await maintenance(["endpoint-key", state, uid, machineId, installationId, "mint"])
  const route = minted.stdout.slice("endpoint-key-v1 ".length, -1)
  await writeFile(join(state, "gateway.json"), COMPACT_PUBLICATION, { mode: 0o600 })
  await writeFile(join(state, "relay.url"), intent.document.relay, { mode: 0o600 })
  const ledger = await openMachineEndpointLedger({ stateDirectory: localState, installationId })
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, route)
  await ledger.markPhoneActivationPending(machineId)
  return { uid, service, state, localState, intent, ledger, minted,
    cleanup: async () => { await rm(remoteHome, { recursive: true, force: true }); await rm(localState, { recursive: true, force: true }) } }
}

test("dev-brian as it stands recovers without a manual step once the Mac runs the fixed build", async () => {
  const it = await devBrianAsItStands()
  const runtime = createDaemonRuntime()
  const transitionGate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId })
  const devbox: { runtime: keyof typeof identities; unit: "failed" | "stopped" | "inert" } = { runtime: "alpha.111", unit: "failed" }
  const connection = { id: machineId, runRemote: async (argv: readonly string[], options?: { stdin?: string }) => {
    if (argv === it.service.lifecycle.stop) { devbox.unit = "stopped"; return { exitCode: 0, stdout: "", stderr: "" } }
    if (argv === it.service.lifecycle.start) {
      expect(await present(it.intent.path)).toBe(true)
      devbox.unit = "inert"
      return { exitCode: 0, stdout: "", stderr: "" }
    }
    if (argv[0] !== it.service.daemon.active.runtimePath || argv[1] !== "--managed-phone-maintenance-v1") throw new Error(`Unexpected SSH command: ${argv.join(" ")}`)
    if (devbox.runtime === "alpha.111" && argv[2] === "phone-files" && argv.at(-1) === "restore") {
      const expected = JSON.parse(options?.stdin ?? "") as { gateway: string }
      if (await readFile(join(it.state, "gateway.json"), "utf8") !== expected.gateway) return { exitCode: 1, stdout: "", stderr: "" }
    }
    return maintenance(argv.slice(2), options?.stdin)
  } } as unknown as SshConnection
  const pass = () => transitionGate.run(machineId, turn => recoverPendingPhoneOrDeployInert({
    prepare: async () => ({ marker: await present(it.intent.path) ? "present" as const : "missing" as const, activeIdentity: identities[devbox.runtime] }),
    recover: facts => recoverManagedPhoneInsideTransition({ connection, service: it.service, stateDirectory: it.localState,
      transitionGate, fenceManagedClient: () => admission.fence(),
      restoreManagedClient: async token => { await it.ledger.clearPhoneActivationPendingWithoutPin(machineId); admission.release(token) },
      operations: {
        readPending: async () => await present(it.intent.path) ? readFile(it.intent.path, "utf8") : null,
        readActiveIdentity: async () => facts.activeIdentity,
        drainTransient: async () => {},
        proveStopped: async () => { expect(devbox.unit).not.toBe("inert") },
        proveInert: async () => { expect(devbox.unit).toBe("inert") },
      },
    }, turn),
    deployInert: async () => {
      const stands = await maintenance(["activation-marker-stands", it.state, it.uid])
      if (stands.stdout !== "managed-phone-marker-standing-v1\n") throw new Error("The cut-over found phone files without a standing marker.")
      devbox.runtime = "fixed"
      devbox.unit = "inert"
    },
  }))
  try {
    expect(it.minted.exitCode).toBe(0)
    expect(it.intent.document.projection).toBe(MARKER_PROJECTION)

    await expect(pass()).rejects.toThrow(/refused/)
    expect(devbox.runtime).toBe("fixed")
    expect(devbox.unit).toBe("inert")
    expect(await present(it.intent.path)).toBe(true)
    expect(await readFile(join(it.state, "gateway.json"), "utf8")).toBe(COMPACT_PUBLICATION)

    expect((await pass()).recovered).toBe(true)
    expect(devbox.unit).toBe("inert")
    for (const name of ["gateway.json", "relay.url", "machine-endpoint-v2.json"]) expect(await present(join(it.state, name))).toBe(false)
    expect(await present(it.intent.path)).toBe(false)
    const entry = it.ledger.entries().find(standing => standing.machineId === machineId)
    expect(entry?.route.kind === "recorded" ? entry.route.phoneActivationPending : "unrecorded").toBeUndefined()
  } finally {
    await runtime.dispose()
    await it.cleanup()
  }
})

test("a failed recovery with no standing marker deploys nothing", async () => {
  const deployed: string[] = []
  await expect(recoverPendingPhoneOrDeployInert({
    prepare: async () => ({ marker: "missing" as const }),
    recover: async () => { throw new Error("recovery refused") },
    deployInert: async () => { deployed.push("deploy") },
  })).rejects.toThrow("recovery refused")
  expect(deployed).toEqual([])
})

test("an inert deploy that also fails reports both failures", async () => {
  const outcome = recoverPendingPhoneOrDeployInert({
    prepare: async () => ({ marker: "present" as const }),
    recover: async () => { throw new Error("recovery refused") },
    deployInert: async () => { throw new Error("cut-over refused") },
  })
  await expect(outcome).rejects.toBeInstanceOf(AggregateError)
  await expect(outcome).rejects.toThrow(/both failed/)
})
