import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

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
export default defineStation({ id: "sample", title: "Sample", machine: local({ terminal: "zellij" }) })`,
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
