import { expect, test } from "bun:test"

import { deriveArtifactGeneration, type LinuxArtifactDescriptor } from "./artifact-generation"
import { createManagedPhoneActivationIntent } from "./managed-phone-activation-intent"
import { planManagedPhoneTransientProbe } from "./managed-phone-transient-probe"
import { runManagedPhoneTransientOverSsh } from "./managed-phone-transient-ssh"
import { createRemoteUserServicePlan } from "./remote-user-service"
import { routePath } from "../../../../packages/protocol/src/route-relay-wire"
import { MachineUnavailable } from "./machine-failures"
import type { SshConnection, SshCustodyProcess } from "./machine-ssh"

const machineId = "brian@dev.internal"
const machineRouteId = "b".repeat(26)
const service = createRemoteUserServicePlan({ remoteUid: String(process.getuid!()), remoteHome: "/home/brian", machineId })
const artifact = { path: `${service.daemon.active.directory}/phone-probe.mjs`, digest: "d".repeat(64), bytes: 100 }
const runtimeDigest = "c".repeat(64), daemonDigest = "e".repeat(64)
const generation = deriveArtifactGeneration(runtimeDigest, daemonDigest)
const descriptor: LinuxArtifactDescriptor = { version: 1, runtimeArchive: { sha256: "f".repeat(64), bytes: 100 },
  runtime: { sha256: runtimeDigest, bytes: 100 }, daemonBundle: { sha256: daemonDigest, bytes: 100 },
  phoneProbeBundle: { sha256: artifact.digest, bytes: artifact.bytes } }
const intent = createManagedPhoneActivationIntent({ installationRoot: service.daemon.root,
  stateDirectory: service.daemon.stateDirectory, ownerUid: service.owner.uid,
  endpoint: { machineId, installationId: "a".repeat(26) },
  artifactGeneration: generation, gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 },
  relayUrl: "wss://relay.example" })
const plan = planManagedPhoneTransientProbe({ service, machineId, machineRouteId, intent, artifact, token: "e".repeat(32), maximumSeconds: 45 })
const binding = { version: 1 as const, machineId, installationId: intent.document.installationId,
  machineRouteId: plan.machineRouteId, fingerprint: "f".repeat(32), daemonInstanceId: "inert-daemon" }

const fixture = (options: { lostLaunch?: boolean; collectedOnExit?: boolean; signal?: AbortSignal; probeSays?: string; stderrStaysOpen?: true;
  collectedAnswers?: string; exitStatus?: number; cleanupFails?: true; bindingReadAfterExit?: true } = {}) => {
  const calls: string[] = []
  const exited = Promise.withResolvers<number>()
  let active = false, joined = false
  const child: SshCustodyProcess = { exited: exited.promise.then(code => { calls.push("held SSH joined"); joined = true; return code }), releaseStdin: () => { calls.push("release stdin") },
    kill: () => { calls.push("kill held SSH"); exited.resolve(0) },
    stderr: options.stderrStaysOpen === true
      ? new ReadableStream<Uint8Array>({ start: controller => { controller.enqueue(new TextEncoder().encode(options.probeSays ?? "")) } })
      : new Response(options.probeSays ?? "").body! }
  const finishHeld = () => {
    if (options.collectedOnExit) active = false
    exited.resolve(options.exitStatus ?? 0)
  }
  const connection = { id: machineId,
    spawnRemote: async (argv: readonly string[], input?: { signal?: AbortSignal; captureStderr?: true }) => {
      calls.push("spawn transient")
      expect(argv).toEqual(plan.argv)
      expect(input?.signal).toBe(options.signal)
      expect(input?.captureStderr).toBe(true)
      active = true
      if (options.lostLaunch) throw new Error("launch answer lost")
      return child
    },
    runRemote: async (argv: readonly string[]) => {
      if (argv.includes("observe")) { calls.push("observe marker"); return { exitCode: 0, stdout: "present-v1\n", stderr: "" } }
      if (argv[0] === "systemctl" && argv.includes("stop")) {
        expect(argv).toEqual(plan.stopArgv)
        calls.push("stop exact transient")
        if (options.cleanupFails) return { exitCode: 1, stdout: "", stderr: "" }
        if (options.collectedOnExit && !active) return { exitCode: 5, stdout: "", stderr: "unit not found" }
        active = false
        exited.resolve(0)
        return { exitCode: 0, stdout: "", stderr: "" }
      }
      if (argv[0] === "systemctl" && argv.includes("is-active")) {
        calls.push(active ? "transient active" : "transient inactive")
        if (options.cleanupFails && !active) return { exitCode: 3, stdout: "failed\n", stderr: "" }
        return { exitCode: active ? 0 : options.collectedOnExit ? 4 : 3,
          stdout: active ? "active\n" : options.collectedOnExit ? options.collectedAnswers ?? "unknown\n" : "inactive\n", stderr: "" }
      }
      if (options.bindingReadAfterExit && argv.join(" ").includes(plan.controlSocketPath)) {
        calls.push("read private binding")
        finishHeld()
        return { exitCode: 1, stdout: "", stderr: "connect ENOENT" }
      }
      if (argv[1] === "--managed-phone-maintenance-v1" && argv[2] === "probe-artifact") {
        calls.push("artifact exact")
        return { exitCode: 0, stdout: "tend-phone-probe-artifact-v1\n", stderr: "" }
      }
      throw new Error(`unexpected command: ${argv.join(" ")}`)
    },
  } as unknown as SshConnection
  return { connection, calls, state: () => ({ active, joined }), finishHeld }
}

test("one held systemd-run probe proves an exact route, stops only its scoped unit and joins before returning", async () => {
  const lease = new AbortController()
  const world = fixture({ signal: lease.signal })
  const result = await runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => { world.calls.push("persistent inert") },
    operations: { readBinding: async () => { world.calls.push("read private binding"); return binding },
      probeEndpoint: async ({ baseUrl }) => {
        expect(new URL(baseUrl).pathname).toBe(routePath(machineRouteId, "pipe"))
        world.calls.push("sealed route")
      } },
  })
  expect(result).toEqual(binding)
  expect(world.calls).toEqual(["persistent inert", "artifact exact", "observe marker", "spawn transient",
    "transient active", "read private binding", "sealed route", "stop exact transient", "held SSH joined", "transient inactive"])
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a lost held-spawn answer still stops only its exact scoped unit and leaves no binding", async () => {
  const lease = new AbortController()
  const world = fixture({ lostLaunch: true, signal: lease.signal })
  await expect(runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { readBinding: async () => binding, probeEndpoint: async () => {} },
  })).rejects.toThrow("launch answer lost")
  expect(world.calls).toContain("stop exact transient")
  expect(world.calls).not.toContain("sealed route")
  expect(world.state().active).toBe(false)
})

test("lease abort during sealed proof joins the held SSH child before failure returns", async () => {
  const lease = new AbortController()
  const world = fixture({ signal: lease.signal })
  const probing = Promise.withResolvers<void>()
  const proof = runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { readBinding: async () => binding,
      probeEndpoint: async ({ signal }) => { probing.resolve(); await new Promise<void>((_, reject) => {
        signal?.addEventListener("abort", () => reject(new Error("sealed proof cancelled")), { once: true })
      }) } },
  })
  await probing.promise
  lease.abort()
  await expect(proof).rejects.toThrow(/cancelled/)
  expect(world.calls.slice(-3)).toEqual(["stop exact transient", "held SSH joined", "transient inactive"])
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a held systemd-run process that exits during sealed proof cannot yield a pin", async () => {
  const lease = new AbortController()
  const world = fixture({ signal: lease.signal })
  await expect(runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { readBinding: async () => { world.finishHeld(); return binding },
      probeEndpoint: async () => { world.calls.push("sealed route should not run") } },
  })).rejects.toThrow(/transient/)
  expect(world.calls).toContain("stop exact transient")
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a collected transient that exits before stop is proved absent and its held SSH is joined", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, signal: lease.signal })
  await expect(runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { readBinding: async () => { world.finishHeld(); return binding },
      probeEndpoint: async () => { world.calls.push("sealed route should not run") } },
  })).rejects.toThrow("The managed machine phone-only transient exited with status 0 and said nothing.")
  expect(world.calls).toContain("stop exact transient")
  expect(world.calls).toContain("transient inactive")
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a probe that exits on its own has its words quoted in the refusal", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, signal: lease.signal,
    probeSays: "error: The managed machine phone-only probe was refused.\n      at D2 (phone-probe.mjs:1311:2688)\n" })
  await expect(runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { readBinding: async () => { world.finishHeld(); return binding },
      probeEndpoint: async () => { world.calls.push("sealed route should not run") } },
  })).rejects.toThrow("the probe said: error: The managed machine phone-only probe was refused.\n      at D2 (phone-probe.mjs:1311:2688)")
  expect(world.state()).toEqual({ active: false, joined: true })
})

const exitsOnItsOwn = (world: ReturnType<typeof fixture>, signal: AbortSignal, readBinding: () => Promise<unknown>) =>
  runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal, provePersistentInert: async () => {},
    operations: { readBinding, probeEndpoint: async () => { world.calls.push("sealed route should not run") } },
  })

test("a probe whose stderr is still held open by another process is quoted once its carrier is joined", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, signal: lease.signal, stderrStaysOpen: true, probeSays: "error: relay refused\n" })
  await expect(exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding }))
    .rejects.toThrow("the probe said: error: relay refused")
})

test("a probe that wrote more than the quote holds is quoted by its last words", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, signal: lease.signal,
    probeSays: "    at frame (phone-probe.mjs:1:1)\n".repeat(400) + "error: the relay refused the route\n" })
  const refused = await exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding })
    .then(() => undefined, (error: Error) => error)
  expect(refused?.message).toEndWith("error: the relay refused the route")
  expect(refused!.message.length).toBeLessThan(4_096 + 100)
})

test("a transport failure while the probe exits is quoted with the probe's words and kept as the cause", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, signal: lease.signal, probeSays: "error: relay refused\n" })
  const dropped = new MachineUnavailable({ machineId })
  const refused = await exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); throw dropped })
    .then(() => undefined, (error: Error) => error)
  expect(refused?.message).toBe("The managed machine phone-only transient exited with status 0; the probe said: error: relay refused")
  expect(refused?.cause).toBe(dropped)
})

test("a probe that exits before its private binding is read is quoted on the production read path", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, bindingReadAfterExit: true, exitStatus: 1, signal: lease.signal,
    probeSays: "error: The managed machine phone-only probe was refused: relay.url is missing.\n" })
  const refused = await runManagedPhoneTransientOverSsh({ connection: world.connection, service, plan, descriptor,
    relayUrl: "wss://relay.example", expectedGeneration: intent.document.artifactGeneration,
    signal: lease.signal, provePersistentInert: async () => {},
    operations: { probeEndpoint: async () => { world.calls.push("sealed route should not run") } },
  }).then(() => undefined, (error: Error) => error)
  expect(world.calls).toContain("read private binding")
  expect(refused?.message).toBe("The managed machine phone-only transient exited with status 1; the probe said: error: The managed machine phone-only probe was refused: relay.url is missing.")
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a collected transient whose absence answer is not inactive or unknown is not proved absent", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, collectedAnswers: "failed\n", exitStatus: 1, signal: lease.signal, probeSays: "error: gone\n" })
  const refused = await exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding })
    .then(() => undefined, (error: Error) => error)
  expect(refused).toBeInstanceOf(AggregateError)
  expect((refused as AggregateError).errors[0].message).toBe("The managed machine phone-only transient exited with status 1; the probe said: error: gone")
})

test("on systemd 255 a collected transient answers inactive with status 4, is proved absent, and the probe is quoted with its exit status", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, collectedAnswers: "inactive\n", exitStatus: 1, signal: lease.signal,
    probeSays: "\u001b[31merror\u001b[0m: The managed machine phone-only probe was refused: relay.url is not a private regular file.\n" })
  const refused = await exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding })
    .then(() => undefined, (error: Error) => error)
  expect(refused).not.toBeInstanceOf(AggregateError)
  expect(refused?.message).toBe("The managed machine phone-only transient exited with status 1; the probe said: error: The managed machine phone-only probe was refused: relay.url is not a private regular file.")
  expect(world.state()).toEqual({ active: false, joined: true })
})

test("a probe that exits on its own is quoted even when its cleanup fails too", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, cleanupFails: true, exitStatus: 1, signal: lease.signal,
    probeSays: "error: The managed machine phone-only probe was refused: the marker digest differs.\n" })
  const refused = await exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding })
    .then(() => undefined, (error: Error) => error)
  expect(refused).toBeInstanceOf(AggregateError)
  expect((refused as AggregateError).errors[0].message).toBe("The managed machine phone-only transient exited with status 1; the probe said: error: The managed machine phone-only probe was refused: the marker digest differs.")
})

test("a probe that exits on its own without a word says so", async () => {
  const lease = new AbortController()
  const world = fixture({ collectedOnExit: true, exitStatus: 1, signal: lease.signal, probeSays: "" })
  await expect(exitsOnItsOwn(world, lease.signal, async () => { world.finishHeld(); return binding }))
    .rejects.toThrow("The managed machine phone-only transient exited with status 1 and said nothing.")
})
