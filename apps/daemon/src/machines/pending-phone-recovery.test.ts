import { expect, test } from "bun:test"
import { chmod, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { gatewayDocumentAt } from "../phone/phone-gateway"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { deriveArtifactGeneration, describeLinuxArtifact } from "./artifact-generation"
import { MachineUnavailable } from "./machine-failures"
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
const OTHER_REVISION = '{"enabled":true,"port":7420,"devices":[],"grantRevision":2}\n'

const runtime = new Uint8Array([1])
const descriptors = {
  "alpha.111": describeLinuxArtifact({ runtime, runtimeArchive: Bun.gzipSync(runtime), daemonBundle: new TextEncoder().encode("alpha.111") }),
  fixed: describeLinuxArtifact({ runtime, runtimeArchive: Bun.gzipSync(runtime), daemonBundle: new TextEncoder().encode("fixed") }),
} as const
type Build = keyof typeof descriptors
const identityOf = (build: Build) => ({ runtimeDigest: descriptors[build].runtime.sha256, runtimeBytes: descriptors[build].runtime.bytes,
  bundleDigest: descriptors[build].daemonBundle.sha256, bundleBytes: descriptors[build].daemonBundle.bytes })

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

const devbox = async (standing: Readonly<{ build: Build; unit: "failed" | "running"; gateway: string }>) => {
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
    artifactGeneration: deriveArtifactGeneration(descriptors["alpha.111"].runtime.sha256, descriptors["alpha.111"].daemonBundle.sha256),
    gateway: home, relayUrl: "wss://relay.example" })
  await writeFile(intent.path, intent.text, { mode: 0o600 })
  const minted = await maintenance(["endpoint-key", state, uid, machineId, installationId, "mint"])
  const route = minted.stdout.slice("endpoint-key-v1 ".length, -1)
  await writeFile(join(state, "gateway.json"), standing.gateway, { mode: 0o600 })
  await writeFile(join(state, "relay.url"), intent.document.relay, { mode: 0o600 })
  const ledger = await openMachineEndpointLedger({ stateDirectory: localState, installationId })
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, route)
  await ledger.markPhoneActivationPending(machineId)

  const owner = createDaemonRuntime()
  const transitionGate = createManagedPhoneTransitionGate({ scope: owner.scope("services") })
  const admission = createManagedClientAdmission({ scope: owner.scope("services"), machineId })
  const box = { build: standing.build, unit: standing.unit as "failed" | "stopped" | "running",
    stops: 0, starts: 0, deploys: 0, changeBeforeRestore: undefined as string | undefined }
  const ok = { exitCode: 0, stdout: "", stderr: "" }
  const connection = { id: machineId, runRemote: async (argv: readonly string[], options?: { stdin?: string }) => {
    if (argv === service.lifecycle.stop) { box.stops += 1; box.unit = "stopped"; return ok }
    if (argv === service.lifecycle.start) {
      expect(await present(intent.path)).toBe(true)
      box.starts += 1
      box.unit = "running"
      return ok
    }
    if (argv[3] === "tend-recovery-endpoint-key" && argv[6] === service.daemon.active.runtimePath) {
      const child = Bun.spawn([...argv.slice(0, 6), process.execPath, launcher, ...argv.slice(7)], { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
      const [exitCode, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
      return { exitCode, stdout, stderr }
    }
    if (argv[0] !== service.daemon.active.runtimePath || argv[1] !== "--managed-phone-maintenance-v1") throw new Error(`Unexpected SSH command: ${argv.join(" ")}`)
    if (argv[2] === "phone-files" && argv.at(-1) === "restore" && box.changeBeforeRestore !== undefined) {
      await writeFile(join(state, "gateway.json"), box.changeBeforeRestore, { mode: 0o600 })
      box.changeBeforeRestore = undefined
    }
    if (box.build === "alpha.111" && argv[2] === "phone-files" && argv.at(-1) === "check") return { exitCode: 1, stdout: "", stderr: "" }
    if (box.build === "alpha.111" && argv[2] === "phone-files" && argv.at(-1) === "restore") {
      const expected = JSON.parse(options?.stdin ?? "") as { gateway: string }
      if (await readFile(join(state, "gateway.json"), "utf8") !== expected.gateway) return { exitCode: 1, stdout: "", stderr: "" }
    }
    return maintenance(argv.slice(2), options?.stdin)
  } } as unknown as SshConnection
  const pass = () => transitionGate.run(machineId, turn => recoverPendingPhoneOrDeployInert({
    prepare: async () => ({ marker: await present(intent.path) ? "present" as const : "missing" as const,
      activeIdentity: identityOf(box.build), desiredDescriptor: descriptors.fixed }),
    recover: facts => recoverManagedPhoneInsideTransition({ connection, service, stateDirectory: localState,
      transitionGate, fenceManagedClient: () => admission.fence(),
      restoreManagedClient: async token => { await ledger.clearPhoneActivationPendingWithoutPin(machineId); admission.release(token) },
      operations: {
        readPending: async () => await present(intent.path) ? readFile(intent.path, "utf8") : null,
        readActiveIdentity: async () => facts.activeIdentity,
        drainTransient: async () => {},
        proveStopped: async () => { expect(box.unit).not.toBe("running") },
        proveInert: async () => { expect(box.unit).toBe("running") },
      },
    }, turn),
    deployInert: async () => {
      const stands = await maintenance(["activation-marker-stands", state, uid])
      if (stands.stdout !== "managed-phone-marker-standing-v1\n") throw new Error("The cut-over found phone files without a standing marker.")
      box.deploys += 1
      box.build = "fixed"
      box.unit = "running"
    },
  }))
  const pending = () => {
    const entry = ledger.entries().find(standing => standing.machineId === machineId)
    return entry?.route.kind === "recorded" ? entry.route.phoneActivationPending === true : false
  }
  return { box, state, intent, minted, pass, pending,
    cleanup: async () => { await owner.dispose(); await rm(remoteHome, { recursive: true, force: true }); await rm(localState, { recursive: true, force: true }) } }
}

test("dev-brian as it stands recovers without a manual step once the Mac runs the fixed build", async () => {
  const it = await devbox({ build: "alpha.111", unit: "failed", gateway: COMPACT_PUBLICATION })
  try {
    expect(it.minted.exitCode).toBe(0)
    expect(it.intent.document.projection).toBe(MARKER_PROJECTION)

    await expect(it.pass()).rejects.toThrow(/refused/)
    expect(it.box).toMatchObject({ build: "fixed", unit: "running", stops: 0, starts: 0, deploys: 1 })
    expect(await present(it.intent.path)).toBe(true)
    expect(await readFile(join(it.state, "gateway.json"), "utf8")).toBe(COMPACT_PUBLICATION)

    expect((await it.pass()).recovered).toBe(true)
    expect(it.box).toMatchObject({ build: "fixed", unit: "running", stops: 1, starts: 1, deploys: 1 })
    for (const name of ["gateway.json", "relay.url", "machine-endpoint-v2.json"]) expect(await present(join(it.state, name))).toBe(false)
    expect(await present(it.intent.path)).toBe(false)
    expect(it.pending()).toBe(false)
  } finally { await it.cleanup() }
})

test("dev-brian after alpha.116: a recovery that retired the phone files and restarted inert, cut off before it cleared the marker, finishes", async () => {
  const it = await devbox({ build: "fixed", unit: "running", gateway: COMPACT_PUBLICATION })
  try {
    for (const name of ["gateway.json", "relay.url", "machine-endpoint-v2.json"]) await rm(join(it.state, name))
    expect((await it.pass()).recovered).toBe(true)
    expect(it.box).toMatchObject({ build: "fixed", unit: "running", stops: 1, starts: 1, deploys: 0 })
    expect(await present(it.intent.path)).toBe(false)
    expect(it.pending()).toBe(false)
  } finally { await it.cleanup() }
})

test("files whose values differ for good are never retired, and the devbox is neither stopped nor restarted on any pass", async () => {
  const it = await devbox({ build: "fixed", unit: "running", gateway: OTHER_REVISION })
  try {
    for (let pass = 0; pass < 2; pass += 1) await expect(it.pass()).rejects.toThrow(/refused/)
    expect(it.box).toMatchObject({ build: "fixed", unit: "running", stops: 0, starts: 0, deploys: 0 })
    expect(await present(it.intent.path)).toBe(true)
    expect(it.pending()).toBe(true)
  } finally { await it.cleanup() }
})

test("a retirement refused after the stop restarts the daemon inert on its own, without a deploy", async () => {
  const it = await devbox({ build: "fixed", unit: "running", gateway: COMPACT_PUBLICATION })
  it.box.changeBeforeRestore = OTHER_REVISION
  try {
    await expect(it.pass()).rejects.toThrow(/refused/)
    expect(it.box).toMatchObject({ build: "fixed", unit: "running", stops: 1, starts: 1, deploys: 0 })
    expect(await present(it.intent.path)).toBe(true)
  } finally { await it.cleanup() }
})

const facts = (marker: "present" | "missing", build: Build) =>
  ({ marker, activeIdentity: identityOf(build), desiredDescriptor: descriptors.fixed })

test("a failed recovery with no standing marker deploys nothing", async () => {
  const deployed: string[] = []
  await expect(recoverPendingPhoneOrDeployInert({
    prepare: async () => facts("missing", "alpha.111"),
    recover: async () => { throw new Error("recovery refused") },
    deployInert: async () => { deployed.push("deploy") },
  })).rejects.toThrow("recovery refused")
  expect(deployed).toEqual([])
})

test("an inert deploy that also fails keeps the recovery's failure kind and both causes", async () => {
  const lost = new MachineUnavailable({ machineId })
  const failure = await recoverPendingPhoneOrDeployInert({
    prepare: async () => facts("present", "alpha.111"),
    recover: async () => { throw lost },
    deployInert: async () => { throw new Error("cut-over refused") },
  }).then(() => undefined, (error: unknown) => error)
  expect(failure).toBeInstanceOf(MachineUnavailable)
  expect(((failure as MachineUnavailable).cause as AggregateError).errors).toEqual([lost, expect.any(Error)])
})
