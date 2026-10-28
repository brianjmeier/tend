import { expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { createHash } from "node:crypto"

import { gatewayDocumentAt } from "../phone/phone-gateway"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { managedPhoneRecoveryDrainCommand, managedPhoneRecoveryReadCommand,
  recoverManagedPhoneInsideTransition, recoverManagedPhoneOverSsh } from "./managed-phone-activation-recovery-ssh"
import { openMachineEndpointLedger, recordedRouteOf } from "./machine-endpoint-ledger"
import type { SshConnection } from "./machine-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { deriveArtifactGeneration } from "./artifact-generation"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createManagedPhoneTransitionGate, type ManagedPhoneTransitionTurn } from "./managed-phone-transition-gate"
import { createManagedClientAdmission, type ManagedClientFence } from "./managed-client-admission"
import type { DaemonChannelClient } from "../transport/daemon-channel-client"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const machineRouteId = "b".repeat(26)
const activeIdentity = { runtimeDigest: "c".repeat(64), runtimeBytes: 100,
  bundleDigest: "d".repeat(64), bundleBytes: 200 }
const sourceLauncher = new URL("../../../../tooling/build/linux-runtime-launcher.ts", import.meta.url).pathname

const world = async (failure?: "drain" | "inert" | "check", endpointKey: "standing" | "retired" = "standing") => {
  const localStateDirectory = await mkdtemp("/tmp/tend-phone-recovery-home-")
  const gateway = { enabled: true, port: 7420, devices: [], grantRevision: 0,
    home: { id: installationId, secret: "e".repeat(64) } }
  await gatewayDocumentAt(localStateDirectory).save(gateway)
  const ledger = await openMachineEndpointLedger({ stateDirectory: localStateDirectory, installationId })
  await ledger.ensure(machineId)
  await ledger.recordRoute(machineId, machineRouteId)
  const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId })
  const intent = createManagedPhoneActivationIntent({ installationRoot: service.daemon.root,
    stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
    endpoint: { machineId, installationId },
    artifactGeneration: deriveArtifactGeneration(activeIdentity.runtimeDigest, activeIdentity.bundleDigest),
    gateway, relayUrl: "wss://relay.example" })
  const calls: string[] = []
  const runtime = createDaemonRuntime()
  const transitionGate = createManagedPhoneTransitionGate({ scope: runtime.scope("services") })
  const admission = createManagedClientAdmission({ scope: runtime.scope("services"), machineId })
  const connection = { id: machineId, runRemote: async (argv: readonly string[], options?: { stdin?: string }) => {
    if (argv === service.lifecycle.stop) calls.push("stop persistent")
    else if (argv === service.lifecycle.start) calls.push("start inert")
    else if (argv[3] === "tend-recovery-endpoint-key" && argv.at(-1) === "read") calls.push("read endpoint key")
    else if (argv[3] === "observe") calls.push("observe exact marker")
    else if (argv.at(-1) === "check") {
      calls.push("check retirable")
      expect(JSON.parse(options?.stdin ?? "")).toMatchObject({ gateway: intent.document.projection,
        relay: intent.document.relay, route: machineRouteId })
    }
    else if (argv.at(-1) === "restore") {
      calls.push("retire exact files")
      expect(JSON.parse(options?.stdin ?? "")).toMatchObject({ gateway: intent.document.projection,
        relay: intent.document.relay, route: machineRouteId })
    }
    else if (argv[3] === "clear") calls.push("clear exact marker")
    else throw new Error(`Unexpected SSH command: ${argv.join(" ")}`)
    if (argv === service.lifecycle.stop || argv === service.lifecycle.start) return { exitCode: 0, stdout: "", stderr: "" }
    if (argv[3] === "tend-recovery-endpoint-key") return { exitCode: 0, stdout: endpointKey === "standing" ? `endpoint-key-v1 ${machineRouteId}\n` : "endpoint-key-absent-v1\n", stderr: "" }
    if (argv[3] === "observe") return { exitCode: 0, stdout: "present-v1\n", stderr: "" }
    if (argv[3] === "clear") return { exitCode: 0, stdout: "cleared-v1\n", stderr: "" }
    if (argv.at(-1) === "check") return failure === "check" ? { exitCode: 1, stdout: "", stderr: "" } : { exitCode: 0, stdout: "managed-phone-restorable-v1\n", stderr: "" }
    return { exitCode: 0, stdout: "managed-phone-inert-v1\n", stderr: "" }
  } } as unknown as SshConnection
  const input = { connection, service, stateDirectory: localStateDirectory,
    transitionGate,
    fenceManagedClient: async () => { calls.push("fence"); return admission.fence() },
    restoreManagedClient: async (token: ManagedClientFence) => { admission.release(token); calls.push("release") },
    operations: {
      readPending: async () => { calls.push("read marker"); return intent.text as string | null },
      readActiveIdentity: async () => { calls.push("read active"); return activeIdentity },
      drainTransient: async () => { calls.push("drain transient"); if (failure === "drain") throw new Error("transient still active") },
      proveStopped: async () => { calls.push("prove stopped") },
      proveInert: async () => { calls.push("prove inert"); if (failure === "inert") throw new Error("persistent route not inert") },
    },
  }
  return { input, intent, gateway, calls, admission, cleanup: async () => { await runtime.dispose(); await rm(localStateDirectory, { recursive: true, force: true }) } }
}

test("restart recovery fences on a pending marker, retires only its files, and releases after inert proof and exact clear", async () => {
  const { input, calls, cleanup } = await world()
  try {
    expect(await recoverManagedPhoneOverSsh(input)).toBe(true)
    expect(calls).toEqual(["read marker", "fence", "read endpoint key", "read active", "observe exact marker", "check retirable", "drain transient",
      "stop persistent", "prove stopped", "retire exact files", "start inert", "prove inert", "clear exact marker", "release"])
  } finally { await cleanup() }
})

test("a recovery cut off after it retired the endpoint key, before it cleared the marker, finishes on the next attempt", async () => {
  const { input, calls, cleanup } = await world(undefined, "retired")
  try {
    expect(await recoverManagedPhoneOverSsh(input)).toBe(true)
    expect(calls).toEqual(["read marker", "fence", "read endpoint key", "read active", "observe exact marker", "check retirable", "drain transient",
      "stop persistent", "prove stopped", "retire exact files", "start inert", "prove inert", "clear exact marker", "release"])
  } finally { await cleanup() }
})

test("a marker written by an older generation is recovered by whichever generation the devbox now has active", async () => {
  const { input, calls, cleanup } = await world()
  const newer = { ...activeIdentity, bundleDigest: "f".repeat(64) }
  try {
    expect(await recoverManagedPhoneOverSsh({ ...input, operations: { ...input.operations,
      readActiveIdentity: async () => { calls.push("read active"); return newer } } })).toBe(true)
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})

test("files the active runtime cannot retire refuse the recovery before anything is stopped", async () => {
  const { input, calls, cleanup } = await world("check")
  try {
    await expect(recoverManagedPhoneOverSsh(input)).rejects.toThrow(/refused/)
    expect(calls).not.toContain("stop persistent")
    expect(calls).not.toContain("start inert")
    expect(calls.at(-1)).toBe("check retirable")
  } finally { await cleanup() }
})

test("a foreign or malformed marker leaves the managed client fenced and the persistent service untouched", async () => {
  for (const kind of ["malformed", "foreign"] as const) {
    const { input, intent, calls, cleanup } = await world()
    try {
      const text = kind === "malformed" ? "malformed\n" :
        JSON.stringify({ ...intent.document, machineId: "someone@else" }) + "\n"
      await expect(recoverManagedPhoneOverSsh({ ...input, operations: { ...input.operations, readPending: async () => { calls.push("read marker"); return text } } })).rejects.toThrow()
      expect(calls).toEqual(["read marker", "fence"])
    } finally { await cleanup() }
  }
})

test("a pending marker still recovers when the Mac phone switch has since turned off", async () => {
  const { input, gateway, calls, cleanup } = await world()
  try {
    await gatewayDocumentAt(input.stateDirectory).save({ ...gateway, enabled: false })
    expect(await recoverManagedPhoneOverSsh(input)).toBe(true)
    expect(calls.at(-1)).toBe("release")
  } finally { await cleanup() }
})

test("ordinary setup with no activation marker makes no phone or client mutation", async () => {
  const { input, calls, cleanup } = await world()
  try {
    expect(await recoverManagedPhoneOverSsh({ ...input, operations: {
      ...input.operations, readPending: async () => { calls.push("read marker"); return null },
    } })).toBe(false)
    expect(calls).toEqual(["read marker"])
  } finally { await cleanup() }
})

test("an uncertain pre-marker write leaves admission fenced; absent-marker recovery never releases that epoch", async () => {
  const { input, calls, admission, cleanup } = await world()
  const write = Promise.withResolvers<object>()
  const old = admission.issue({ rpc: () => write.promise,
    view: async () => "", ping: async () => true, readSnapshots: async () => {}, openConversationStream: async () => new ReadableStream(),
  } as DaemonChannelClient)
  try {
    const pending = old.rpc("host.sync", {})
    let markerPublished = false
    const activation = admission.fence().then(() => { markerPublished = true })
    expect(() => old.rpc("host.activate", {})).toThrow(/fenced/)
    write.resolve({ committed: true })
    await pending.catch(() => undefined)
    await expect(activation).rejects.toThrow(/uncertain write/)
    expect(markerPublished).toBe(false)
    expect(await recoverManagedPhoneOverSsh({ ...input, operations: {
      ...input.operations, readPending: async () => { calls.push("read marker"); return null },
    } })).toBe(false)
    expect(calls).toEqual(["read marker"])
    expect(() => old.view("workers", "a".repeat(64))).toThrow(/fenced/)
  } finally { write.resolve({ committed: true }); await cleanup() }
})

test("an activation catch can recover inside its already-held machine transition without taking the gate twice", async () => {
  const { input, calls, cleanup } = await world()
  try {
    await expect(recoverManagedPhoneInsideTransition(input, {} as ManagedPhoneTransitionTurn)).rejects.toThrow(/transition turn/)
    expect(calls).toEqual([])
    let retired!: ManagedPhoneTransitionTurn
    expect(await input.transitionGate.run(machineId, turn => {
      retired = turn
      return recoverManagedPhoneInsideTransition(input, turn)
    })).toBe(true)
    expect(calls.at(-1)).toBe("release")
    await expect(recoverManagedPhoneInsideTransition(input, retired)).rejects.toThrow(/transition turn/)
  } finally { await cleanup() }
})

test("a transient or inert-proof failure never clears the marker or releases admission", async () => {
  for (const failure of ["drain", "inert"] as const) {
    const { input, calls, cleanup } = await world(failure)
    try {
      await expect(recoverManagedPhoneOverSsh(input)).rejects.toThrow()
      expect(calls).not.toContain("clear exact marker")
      expect(calls).not.toContain("release")
    } finally { await cleanup() }
  }
})

test("transient recovery stops only an exact installation-and-intent-owned unit, leaving a foreign unit untouched", async () => {
  const { input, intent, cleanup } = await world()
  const directory = await mkdtemp("/tmp/tend-phone-recovery-systemctl-")
  try {
    const rootTag = createHash("sha256").update(input.service.daemon.root).digest("hex").slice(0, 16)
    const owned = `tend-phone-probe-${rootTag}-${intent.digest.slice(0, 16)}-${"1".repeat(32)}.service`
    const foreign = `tend-phone-probe-${"f".repeat(16)}-${intent.digest.slice(0, 16)}-${"2".repeat(32)}.service`
    const stopLog = `${directory}/stopped`
    const state = `${directory}/stopped-once`
    const command = managedPhoneRecoveryDrainCommand(input.service, intent)
    await writeFile(`${directory}/systemctl`, `#!/bin/sh
set -eu
if [ "$2" = list-units ]; then
  if [ ! -e "$STATE" ]; then printf '%s loaded active running\n' "$OWNED"; fi
  printf '%s loaded active running\n' "$FOREIGN"
elif [ "$2" = show ]; then
  if [ "$3" != "$OWNED" ]; then exit 71; fi
  printf 'ExecStart={ path=%s ; argv[]=%s ; ignore_errors=no }\n' "$RUNTIME" "$EXEC_ARGS"
  printf 'Environment=TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=%s TEND_MACHINE_PHONE_PROBE_ARTIFACT_SHA256=%s\n' "$INTENT_DIGEST" "$ARTIFACT_DIGEST"
  if [ -e "$STATE" ]; then printf 'ActiveState=inactive\nMainPID=0\n'; else printf 'ActiveState=active\nMainPID=321\n'; fi
  printf 'Restart=no\nKillMode=control-group\n'
elif [ "$2" = stop ]; then
  printf '%s\n' "$3" >> "$STOP_LOG"
  : > "$STATE"
else exit 72; fi
`, { mode: 0o700 })
    await chmod(`${directory}/systemctl`, 0o700)
    const token = "1".repeat(32)
    const executable = input.service.daemon.active.runtimePath
    const artifact = `${input.service.daemon.active.directory}/phone-probe.mjs`
    const args = [executable, artifact, "--state-directory", input.service.daemon.stateDirectory,
      "--machine-id", machineId, "--activation-intent-path", intent.path,
      "--control-socket-path", `${input.service.daemon.runtimeDirectory}/phone-probe-${token}.sock`,
      "--maximum-seconds", "45"].join(" ")
    const run = (execArgs: string) => Bun.spawn([process.execPath, sourceLauncher, ...command.slice(1)], { stdout: "pipe", stderr: "pipe", env: {
      ...process.env, PATH: `${directory}:${process.env.PATH ?? ""}`, OWNED: owned, FOREIGN: foreign,
      STOP_LOG: stopLog, STATE: state, RUNTIME: executable, EXEC_ARGS: execArgs,
      INTENT_DIGEST: intent.digest, ARTIFACT_DIGEST: "e".repeat(64),
    } })
    const forged = run(args.replace(intent.path, `${input.service.daemon.root}/foreign.intent`))
    expect(await forged.exited).not.toBe(0)
    await expect(readFile(stopLog, "utf8")).rejects.toMatchObject({ code: "ENOENT" })
    const child = run(args)
    expect(await child.exited).toBe(0)
    expect(await new Response(child.stdout).text()).toBe("transient-inert-v1\n")
    expect(await readFile(stopLog, "utf8")).toBe(`${owned}\n`)
  } finally { await rm(directory, { recursive: true, force: true }); await cleanup() }
})

test("remote marker read distinguishes missing from exact private bytes and refuses a linked marker", async () => {
  const home = await mkdtemp("/tmp/tend-phone-recovery-read-")
  const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: home, machineId })
  const marker = `${service.daemon.root}/managed-phone-activation-v1.intent`
  const run = async () => {
    const child = Bun.spawn([...managedPhoneRecoveryReadCommand(service)], { stdout: "pipe", stderr: "pipe" })
    const [stdout, stderr, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    return { stdout, stderr, code }
  }
  try {
    expect((await run()).stdout).toBe("missing-v1\n")
    await mkdir(service.daemon.stateDirectory, { recursive: true, mode: 0o700 })
    await mkdir(service.daemon.active.directory, { recursive: true, mode: 0o700 })
    await chmod(service.daemon.root, 0o700)
    await writeFile(service.daemon.active.runtimePath, `#!/bin/sh\nexec '${process.execPath}' '${sourceLauncher}' "$@"\n`, { mode: 0o700 })
    await writeFile(marker, "malformed but exact private bytes\n", { mode: 0o600 })
    expect(await run()).toMatchObject({ code: 0, stdout: "present-v1\nmalformed but exact private bytes\n" })
    await rm(marker)
    await symlink(`${home}/foreign-marker`, marker)
    expect((await run()).code).not.toBe(0)
  } finally { await rm(home, { recursive: true, force: true }) }
})


test("a saved pin with a standing marker stays fenced without deleting its possibly live phone files", async () => {
  const current = await world()
  try {
    const ledger = await openMachineEndpointLedger({ stateDirectory: current.input.stateDirectory, installationId })
    const endpoint = ledger.entries()[0]!
    await ledger.confirmBinding({ version: 1, machineId, installationId, machineRouteId: recordedRouteOf(endpoint)!, fingerprint: "a".repeat(32), daemonInstanceId: "daemon-pinned" })
    await expect(recoverManagedPhoneOverSsh(current.input)).rejects.toThrow(/pinned activation marker/)
    expect(current.calls).toEqual(["read marker", "fence"])
    expect(current.calls).not.toContain("retire exact files")
    expect(current.calls).not.toContain("clear exact marker")
  } finally { await current.cleanup() }
})
