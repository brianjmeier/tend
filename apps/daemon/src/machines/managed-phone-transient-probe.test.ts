import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { parsePhoneOnlyProbeArguments, probeArgumentsOf } from "./phone-only-probe"
import {
  prepareManagedPhoneTransientProbe,
  planManagedPhoneTransientProbe,
  runManagedPhoneTransientProbe,
} from "./managed-phone-transient-probe"

const machineId = "brian@dev.internal"
const installationId = "a".repeat(26)
const machineRouteId = "b".repeat(26)
const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId })
const intent = createManagedPhoneActivationIntent({
  installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
  ownerUid: "1000", artifactGeneration: "c".repeat(64),
  endpoint: { machineId, installationId },
  gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 },
  relayUrl: "wss://relay.example",
})
const artifact = { path: `${service.daemon.active.directory}/phone-probe.mjs`, digest: "d".repeat(64), bytes: 100 }
const plan = () => planManagedPhoneTransientProbe({ service, machineId, machineRouteId, intent, artifact, token: "e".repeat(32), maximumSeconds: 45 })

test("activation fences and proves the persistent unit stopped before durable marker publication, then keeps it stopped through endpoint key publication", async () => {
  const calls: string[] = []
  const step = (name: string) => async () => { calls.push(name) }
  await prepareManagedPhoneTransientProbe({
    fenceManagedClient: step("fence"), stopPersistent: step("stop"), provePersistentStopped: step("stopped"),
    publishDurableIntent: step("publish marker"), observeExactIntent: step("observe marker"),
    publishProjection: step("publish projection"), publishRelay: step("publish relay"),
    mintEndpointKey: step("mint endpoint key"),
  })
  expect(calls).toEqual(["fence", "stop", "stopped", "publish marker", "observe marker", "stopped",
    "publish projection", "publish relay", "mint endpoint key", "stopped"])
})

test("a lost marker-publication answer cannot publish any phone file until the exact durable marker is observed", async () => {
  const calls: string[] = []
  const step = (name: string) => async () => { calls.push(name) }
  await expect(prepareManagedPhoneTransientProbe({
    fenceManagedClient: step("fence"), stopPersistent: step("stop"), provePersistentStopped: step("stopped"),
    publishDurableIntent: async () => { calls.push("publish marker"); throw new Error("answer lost") },
    observeExactIntent: step("observe marker"), publishProjection: step("publish projection"),
    publishRelay: step("publish relay"), mintEndpointKey: step("mint endpoint key"),
  })).rejects.toThrow("answer lost")
  expect(calls).toEqual(["fence", "stop", "stopped", "publish marker"])
})

test("the probe plan can start only a distinct phone-only artifact in a bounded non-restarting transient user unit", () => {
  const planned = plan()
  const rootTag = createHash("sha256").update(service.daemon.root).digest("hex").slice(0, 16)
  expect(planned.unit).toBe(`tend-phone-probe-${rootTag}-${intent.digest.slice(0, 16)}-${"e".repeat(32)}.service`)
  expect(planned.argv).toContain("--property=Restart=no")
  expect(planned.argv).toContain("--property=RuntimeMaxSec=45s")
  expect(planned.argv).toContain("--property=KillMode=control-group")
  expect(planned.argv).toContain("--service-type=exec")
  expect(planned.argv).toContain("--wait")
  expect(planned.argv).toContain("--collect")
  expect(planned.argv).toContain(`--setenv=TEND_MACHINE_PHONE_PROBE_INTENT_SHA256=${intent.digest}`)
  expect(planned.argv).toContain(artifact.path)
  expect(planned.argv).not.toContain(service.daemon.active.bundlePath)
  expect(planned.argv).not.toContain(service.daemon.socket.path)
  expect(planned.argv).not.toContain(service.lifecycle.start[0])
})

test("what the probe plan launches through the Linux runtime is what the phone-only probe parses", () => {
  const planned = plan()
  const exec = planned.argv.slice(planned.argv.indexOf("--") + 1)
  const launched = ["bun", "/$bunfs/root/tend-bun-linux-x64", ...exec.slice(1)]
  const environment = Object.fromEntries(planned.argv
    .filter(argument => argument.startsWith("--setenv="))
    .map(argument => argument.slice("--setenv=".length).split("=") as [string, string]))
  expect(Object.keys(environment)).toHaveLength(2)
  expect(parsePhoneOnlyProbeArguments(probeArgumentsOf(launched, artifact.path), environment, () => 1000)).toMatchObject({
    probeArtifactPath: artifact.path,
    controlSocketPath: planned.controlSocketPath,
    maximumSeconds: planned.maximumSeconds,
  })
})

test("the ordinary daemon bundle, unpinned artifact, indefinite runtime and foreign marker cannot become a probe", () => {
  const base = { service, machineId, machineRouteId, intent, artifact, token: "e".repeat(32), maximumSeconds: 45 }
  expect(() => planManagedPhoneTransientProbe({ ...base, artifact: { ...artifact, path: service.daemon.active.bundlePath } })).toThrow(/phone-only/)
  expect(() => planManagedPhoneTransientProbe({ ...base, artifact: { ...artifact, digest: "unverified" } })).toThrow(/phone-only/)
  expect(() => planManagedPhoneTransientProbe({ ...base, maximumSeconds: 0 })).toThrow(/phone-only/)
  expect(() => planManagedPhoneTransientProbe({ ...base, maximumSeconds: 61 })).toThrow(/phone-only/)
  expect(() => planManagedPhoneTransientProbe({ ...base, intent: { ...intent, digest: "0".repeat(64) } })).toThrow(/phone-only/)
})

const harness = (failure?: "launch" | "route" | "stop" | "binding") => {
  const calls: string[] = []
  let marker = true, pin = false, persistent: "stopped" | "inert" = "inert"
  const binding = { version: 1 as const, machineId, installationId, machineRouteId,
    fingerprint: "f".repeat(32), daemonInstanceId: "probe-daemon" }
  const port = {
    provePersistentInert: async () => { calls.push("persistent inert"); expect(persistent).toBe("inert") },
    proveProbeArtifact: async () => { calls.push("artifact exact") },
    observeExactIntent: async () => { calls.push("marker exact"); expect(marker).toBe(true) },
    launchTransient: async () => { calls.push("launch"); if (failure === "launch") throw new Error("launch refused") },
    proveTransientActive: async () => { calls.push("active") },
    probeSealedRoute: async () => { calls.push("route"); if (failure === "route") throw new Error("route refused"); return failure === "binding" ? { ...binding, machineRouteId: "z".repeat(26) } : binding },
    stopAndJoinTransient: async () => { calls.push("stop and join"); if (failure === "stop") throw new Error("stop refused") },
    proveTransientStopped: async () => { calls.push("transient stopped") },
  }
  return { calls, port, state: () => ({ marker, pin, persistent }), setPersistent: (state: "stopped" | "inert") => { persistent = state } }
}

test("one foreground probe requires an inert persistent daemon for health and returns an exact binding after transient stop; it commits no pin", async () => {
  const { calls, port, state } = harness()
  const binding = await runManagedPhoneTransientProbe({ plan: plan(), port })
  expect(binding.machineRouteId).toBe(machineRouteId)
  expect(calls).toEqual(["persistent inert", "artifact exact", "marker exact", "launch", "active", "route", "stop and join", "transient stopped"])
  expect(state()).toEqual({ marker: true, pin: false, persistent: "inert" })
})

test("a stopped persistent daemon cannot supply the phone-only probe's pinned health", async () => {
  const { calls, port, setPersistent } = harness()
  setPersistent("stopped")
  await expect(runManagedPhoneTransientProbe({ plan: plan(), port })).rejects.toThrow()
  expect(calls).toEqual(["persistent inert"])
})

test("a crash, bad binding or route refusal leaves the marker for inert systemd restarts and joins an attempted transient unit", async () => {
  for (const failure of ["launch", "route", "binding", "stop"] as const) {
    const { calls, port, state } = harness(failure)
    await expect(runManagedPhoneTransientProbe({ plan: plan(), port })).rejects.toThrow()
    expect(calls).toContain("stop and join")
    expect(state()).toEqual({ marker: true, pin: false, persistent: "inert" })
  }
})
