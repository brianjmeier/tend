import { expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { TEND_BUILD_VERSION } from "../../packages/protocol/src/wire-vocabulary"
import { buildMetadataDefine } from "./build-id"
import { createManagedPhoneActivationIntent } from "../../apps/daemon/src/machines/managed-phone-activation-intent"
import { planManagedPhoneTransientProbe } from "../../apps/daemon/src/machines/managed-phone-transient-probe"
import { createRemoteUserServicePlan } from "../../apps/daemon/src/machines/remote-user-service"

const launcherPath = new URL("./linux-runtime-launcher.ts", import.meta.url).pathname
const probeEntryDirectory = new URL("../../apps/daemon/src/bootstrap/", import.meta.url).pathname

const plannedProbeArguments = (): readonly string[] => {
  const machineId = "brian@dev.internal"
  const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId })
  const intent = createManagedPhoneActivationIntent({
    installationRoot: service.daemon.root, stateDirectory: service.daemon.stateDirectory,
    ownerUid: "1000", artifactGeneration: "c".repeat(64),
    endpoint: { machineId, installationId: "a".repeat(26) },
    gateway: { enabled: true, port: 7420, devices: [], grantRevision: 0 },
    relayUrl: "wss://relay.example",
  })
  const planned = planManagedPhoneTransientProbe({
    service, machineId, machineRouteId: "b".repeat(26), intent, token: "e".repeat(32), maximumSeconds: 45,
    artifact: { path: `${service.daemon.active.directory}/phone-probe.mjs`, digest: "d".repeat(64), bytes: 100 },
  })
  return planned.argv.slice(planned.argv.indexOf("--") + 3)
}

const launchProbeEntry = async (entryPath: string): Promise<string> => {
  const launched = Bun.spawn([process.execPath, launcherPath, entryPath, ...plannedProbeArguments()], {
    stdin: "ignore", stdout: "pipe", stderr: "pipe", env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
  })
  const [exitCode, stderr] = await Promise.all([launched.exited, new Response(launched.stderr).text()])
  expect(exitCode).not.toBe(0)
  return stderr
}

test("the launcher hands the phone-only probe the planned arguments, so it reaches its environment check", async () => {
  const stderr = await launchProbeEntry(join(probeEntryDirectory, "phone-probe-entry.ts"))
  expect(stderr).toContain("digest is missing from its environment")
  expect(stderr).not.toContain("arguments are not")
})

test("a probe reached through a symlinked directory still finds its own arguments", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-probe-symlink-"))
  try {
    const linked = join(root, "bootstrap")
    await symlink(probeEntryDirectory, linked)
    const stderr = await launchProbeEntry(join(linked, "phone-probe-entry.ts"))
    expect(stderr).toContain("digest is missing from its environment")
    expect(stderr).not.toContain("not started from its own file")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("the packaged Linux launcher dispatches only named managed-phone maintenance operations", async () => {
  const launcher = new URL("./linux-runtime-launcher.ts", import.meta.url).pathname
  const root = await mkdtemp("/tmp/tend-maintenance-launcher-")
  try {
    const known = Bun.spawn([process.execPath, launcher, "--managed-phone-maintenance-v1", "activation-intent", "read",
      root, `${root}/managed-phone-activation-v1.intent`, String(process.getuid!()), "0".repeat(64), "0"],
      { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    expect(await known.exited).toBe(0)
    expect(await new Response(known.stdout).text()).toBe("missing-v1\n")
    const unknown = Bun.spawn([process.execPath, launcher, "--managed-phone-maintenance-v1", "run-arbitrary-js"],
      { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    expect(await unknown.exited).not.toBe(0)
    expect(await new Response(unknown.stderr).text()).toContain("unknown managed phone maintenance operation")
  } finally { await rm(root, { recursive: true, force: true }) }
})

test("a near-bound marker read emits every byte before the launcher exits naturally", async () => {
  const root = await mkdtemp("/tmp/tend-maintenance-large-marker-")
  const marker = join(root, "managed-phone-activation-v1.intent")
  const source = Buffer.alloc(1_099_900, 0x61)
  source[source.length - 1] = 0x0a
  try {
    await writeFile(marker, source, { mode: 0o600 })
    const launched = Bun.spawn([process.execPath,
      new URL("./linux-runtime-launcher.ts", import.meta.url).pathname,
      "--managed-phone-maintenance-v1", "activation-intent", "read", root, marker,
      String(process.getuid!()), "0".repeat(64), "0"],
    { stdin: "ignore", stdout: "pipe", stderr: "pipe" })
    const [exitCode, output] = await Promise.all([launched.exited, new Response(launched.stdout).arrayBuffer()])
    expect(exitCode).toBe(0)
    expect(output.byteLength).toBe(source.byteLength)
    expect(Buffer.compare(Buffer.from(output), source)).toBe(0)
  } finally { await rm(root, { recursive: true, force: true }) }
})
test("all managed phone SSH commands use the packaged allowlist instead of a runtime eval", async () => {
  const directory = new URL("../../apps/daemon/src/machines/", import.meta.url).pathname
  const files = [...new Bun.Glob("**/*.ts").scanSync(directory)]
    .filter(file => !file.endsWith(".test.ts") && !file.endsWith(".test-support.ts"))
  expect(files).toContain("managed-phone-activation-intent.ts")
  for (const file of files) {
    const source = await readFile(join(directory, file), "utf8")
    expect(source).not.toContain('"--eval"')
  }
  for (const file of ["managed-phone-activation-intent.ts", "managed-phone-files.ts",
    "managed-phone-activation-recovery-ssh.ts", "remote-maintenance-bootstrap-ssh.ts"]) {
    expect(await readFile(join(directory, file), "utf8")).toContain('"--managed-phone-maintenance-v1"')
  }
})

test("the linux runtime launcher carries no build identity, so the runtime artifact is byte-identical across releases", async () => {
  const launcherFor = async (metadata: string): Promise<string> => {
    const result = await Bun.build({
      entrypoints: [new URL("./linux-runtime-launcher.ts", import.meta.url).pathname],
      define: buildMetadataDefine(metadata),
      format: "esm",
      minify: true,
      sourcemap: "none",
      target: "bun",
    })
    expect(result.success).toBe(true)
    return result.outputs[0]!.text()
  }
  const [one, other] = await Promise.all([launcherFor("0123456789ab"), launcherFor("ba9876543210")])
  expect(one).toBe(other)
  expect(one).not.toContain(TEND_BUILD_VERSION)
})

test("the linux runtime launcher loads an external bundle that retains Bun.build", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-linux-launcher-test-"))
  try {
    const inputPath = join(root, "input.ts")
    const bundlePath = join(root, "daemon.mjs")
    const answerPath = join(root, "answer.json")
    await writeFile(inputPath, "export default 42\n")
    await writeFile(
      bundlePath,
      [
        "const built = await Bun.build({",
        "  entrypoints: [Bun.argv[3]],",
        "  target: 'bun',",
        "  write: false,",
        "})",
        "await Bun.write(Bun.argv[4], JSON.stringify({",
        "  success: built.success,",
        "  bundlePath: Bun.argv[2],",
        "}))",
      ].join("\n"),
    )

    const launched = Bun.spawnSync({
      cmd: [
        process.execPath,
        new URL("./linux-runtime-launcher.ts", import.meta.url).pathname,
        bundlePath,
        inputPath,
        answerPath,
      ],
      stderr: "pipe",
      stdout: "pipe",
    })

    expect(launched.exitCode).toBe(0)
    expect(await Bun.file(answerPath).json()).toEqual({
      success: true,
      bundlePath,
    })
  } finally {
    await rm(root, { recursive: true })
  }
})

test("an external daemon bundle can relaunch its station discovery worker", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-linux-worker-test-"))
  const stationDirectory = join(root, "sample")
  const entryPath = join(root, "entry.ts")
  const bundlePath = join(root, "daemon.mjs")
  const answerPath = join(root, "answer.json")

  try {
    await mkdir(stationDirectory, { recursive: true })
    await writeFile(
      join(stationDirectory, "tend.station.ts"),
      `import { defineStation, local } from "tend"
export default defineStation({ starterBoard: "blank", childRoles: [], id: "sample", title: "Sample", machine: local({ terminal: "zellij" }) })`,
    )
    await writeFile(
      join(stationDirectory, "tend.view.tsx"),
      `export default function View() { return "Sample" }`,
    )
    await writeFile(
      entryPath,
      [
        `import { createDaemonRuntime } from ${JSON.stringify(new URL("../../apps/daemon/src/runtime/daemon-runtime.ts", import.meta.url).pathname)}`,
        `import { fingerprintStationDirectories } from ${JSON.stringify(new URL("../../apps/daemon/src/stations/station-discovery.ts", import.meta.url).pathname)}`,
        `import { runStationDiscoveryWorker } from ${JSON.stringify(new URL("../../apps/daemon/src/stations/station-discovery-worker-entry.ts", import.meta.url).pathname)}`,
        `import { STATION_DISCOVERY_WORKER_FLAG, SIDECAR_ENTRY_SYMBOL_KEY } from ${JSON.stringify(new URL("../../apps/daemon/src/stations/station-discovery-worker-protocol.ts", import.meta.url).pathname)}`,
        "Reflect.set(globalThis, Symbol.for(SIDECAR_ENTRY_SYMBOL_KEY), true)",
        "const workerFlag = Bun.argv.indexOf(STATION_DISCOVERY_WORKER_FLAG)",
        "if (workerFlag >= 0) {",
        "  await runStationDiscoveryWorker(Bun.argv[workerFlag + 1], Bun.argv[workerFlag + 2])",
        "} else {",
        "  const runtime = createDaemonRuntime()",
        "  try {",
        "  const fingerprints = await fingerprintStationDirectories([Bun.argv[3]!], { runtime })",
        "  await Bun.write(Bun.argv[4]!, JSON.stringify(fingerprints))",
        "  } finally { await runtime.dispose() }",
        "}",
      ].join("\n"),
    )
    const built = await Bun.build({
      entrypoints: [entryPath],
      format: "esm",
      minify: true,
      splitting: false,
      target: "bun",
    })
    expect(built.success).toBe(true)
    expect(built.outputs).toHaveLength(1)
    await Bun.write(bundlePath, built.outputs[0]!)

    const launched = Bun.spawnSync({
      cmd: [
        process.execPath,
        new URL("./linux-runtime-launcher.ts", import.meta.url).pathname,
        bundlePath,
        stationDirectory,
        answerPath,
      ],
      stderr: "pipe",
      stdout: "pipe",
    })

    expect(launched.exitCode, launched.stderr.toString()).toBe(0)
    const answer = (await Bun.file(answerPath).json()) as unknown
    expect(Array.isArray(answer)).toBe(true)
    expect(answer).toHaveLength(1)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
