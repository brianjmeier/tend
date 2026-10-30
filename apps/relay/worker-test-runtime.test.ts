import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { LocalWorkerRuntime, localWorkerPlatform, type WorkerPlatform, type WorkerProcess, type WorkerSignal } from "./worker-test-runtime"

const missingBinary = "error: Could not find an existing 'wrangler' binary to run. Stopping because --no-install was passed."

type Scenario = "missing" | "missing-open" | "missing-cancel-open" | "available-open" | "missing-zero" | "missing-noisy" | "broken" | "timeout" | "spawn-error" | "available" | "external"

const runFixture = async (scenario: Scenario) => {
  const directory = await mkdtemp(join(tmpdir(), "tend-worker-reporting-"))
  const receipt = join(directory, "persistence.json")
  const source = `
import { expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { LocalWorkerRuntime, withLocalWorker } from ${JSON.stringify(join(import.meta.dir, "worker-test-runtime.ts"))}

const scenario = ${JSON.stringify(scenario)}
let time = 0
let resolveExit
const runningExit = new Promise(resolve => { resolveExit = resolve })
const exited = scenario.startsWith("missing") || scenario === "broken"
const process = {
  pid: 4242,
  exitCode: exited ? (scenario === "missing-zero" ? 0 : 1) : null,
  exited: exited ? Promise.resolve(1) : runningExit,
  stderr: new ReadableStream({
    start(controller) {
      const message = scenario.startsWith("missing") ? ${JSON.stringify(missingBinary)} : "Worker compilation failed"
      if (scenario === "missing-noisy") controller.enqueue(new TextEncoder().encode("x".repeat(100_000)))
      controller.enqueue(new TextEncoder().encode(message))
      if (!scenario.endsWith("-open")) controller.close()
    },
    cancel() { console.log("fixture-stderr-cancelled"); if (scenario === "missing-cancel-open") return new Promise(() => {})
    },
  }),
}
const runtime = new LocalWorkerRuntime({
  persistenceLabel: "tend-worker-reporting-state",
  publicUrl: "https://relay.test",
  externalUrl: scenario === "external" ? "https://external.test" : undefined,
}, {
  spawn(args) {
    if (scenario === "external") throw new Error("external runtime must not launch a process")
    if (JSON.stringify(args.slice(0, 3)) !== JSON.stringify(["bunx", "--no-install", "wrangler"])) throw new Error("must preserve Bun cache resolution without installing")
    writeFileSync(${JSON.stringify(receipt)}, JSON.stringify(args[args.indexOf("--persist-to") + 1]))
    if (scenario === "spawn-error") throw new Error("cannot execute bunx")
    return process
  },
  kill(pid) { if (pid !== -4242) throw new Error("must signal the worker's process group"); console.log("fixture-child-stopped"); resolveExit(0) },
  freePort: () => 18789,
  async listenerOf() { return undefined },
  onExit: () => () => {},
  async fetch() {
    return new Response(JSON.stringify({ relay: "tend" }), { status: scenario.startsWith("available") || scenario === "external" ? 200 : 503 })
  },
  now: () => time,
  async sleep(ms) { time += ms },
  /* The fixture's clock: a bound falls due on the next turn of the event
     loop, moving time by its length. The fixture's streams are in memory,
     so one that closes has settled before any bound can fire; one left
     open is answered by the bound, without a real second of waiting. */
  timers: {
    setTimeout(callback, ms) { return setImmediate(() => { time += ms; callback() }) },
    clearTimeout(handle) { clearImmediate(handle) },
  },
})

await withLocalWorker("fixture worker", runtime, () => {
  test("registered relay is usable", async () => {
    const relay = runtime.relay()
    expect(relay.url).toBe(scenario === "external" ? "https://external.test" : "http://127.0.0.1:18789")
    expect(relay.publicUrl).toBe("https://relay.test")
  })
})
`
  try {
    const fixture = join(directory, "reporting.test.ts")
    await writeFile(fixture, source)
    const { CLAUDECODE: _claude, AGENT: _agent, REPL_ID: _repl, ...env } = process.env
    const child = Bun.spawn([process.execPath, "test", fixture], {
      env,
      stdout: "pipe",
      stderr: "pipe",
    })
    let timedOut = false
    const watchdog = setTimeout(() => { timedOut = true; child.kill() }, 3_000)
    const [stdout, stderr, exitCode] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ])
    clearTimeout(watchdog)
    const persistence = existsSync(receipt) ? JSON.parse(await readFile(receipt, "utf8")) as string : undefined
    const persistenceExists = persistence !== undefined && existsSync(persistence)
    if (persistenceExists) await rm(persistence, { recursive: true, force: true })
    return { output: stdout + stderr, exitCode, timedOut, persistenceExists }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

describe("local Worker suite reporting", () => {
  test("missing prerequisites register a real skip and release persistence", async () => {
    const result = await runFixture("missing")
    expect(result.exitCode).toBe(0)
    expect(result.output).toContain("(skip)")
    expect(result.output).toContain("wrangler")
    expect(result.output).not.toContain("(pass)")
    expect(result.output).not.toContain("(fail)")
    expect(result.persistenceExists).toBe(false)
  })

  for (const scenario of ["broken", "timeout", "spawn-error", "missing-zero", "missing-noisy"] as const) {
    test(`${scenario} fails startup without claiming a skip and releases persistence`, async () => {
      const result = await runFixture(scenario)
      expect(result.exitCode).not.toBe(0)
      expect(result.output).not.toContain("skipped:")
      expect(result.output).not.toContain("(skip)")
      expect(result.output).not.toContain("(pass)")
      expect(result.persistenceExists).toBe(false)
    })
  }

  for (const scenario of ["missing-open", "missing-cancel-open", "available-open"] as const) {
    test(`${scenario} bounds incomplete stderr and cleans persistence without claiming a skip`, async () => {
      const result = await runFixture(scenario)
      expect(result.timedOut).toBe(false)
      expect(result.exitCode).not.toBe(0)
      expect(result.output).toContain("fixture-stderr-cancelled")
      expect(result.output).not.toContain("(skip)")
      expect(result.persistenceExists).toBe(false)
    })
  }

  for (const scenario of ["available", "external"] as const) {
    test(`${scenario} executes the registered relay assertions`, async () => {
      const result = await runFixture(scenario)
      expect(result.exitCode).toBe(0)
      expect(result.output).toContain("(pass)")
      expect(result.output).toContain("2 expect() calls")
      expect(result.output).not.toContain("(skip)")
      expect(result.output).not.toContain("(fail)")
      expect(result.persistenceExists).toBe(false)
    })
  }
})

const fakeWorkers = (options: { readonly ports?: number[]; readonly listeners?: ReadonlyMap<number, string>; readonly firstRunBindFails?: boolean } = {}) => {
  let time = 0
  let nextPid = 700
  const ports = [...(options.ports ?? [])]
  const children = new Map<number, { process: { -readonly [K in keyof WorkerProcess]: WorkerProcess[K] }; exit: (code: number) => void }>()
  const spawned: string[][] = []
  const signals: [number, WorkerSignal][] = []
  const exitHandlers = new Set<() => void>()
  const io: WorkerPlatform = {
    spawn(args) {
      spawned.push(args)
      const pid = nextPid++
      let exit: (code: number) => void = () => {}
      const bindFails = options.firstRunBindFails === true && spawned.length === 1
      const process: { -readonly [K in keyof WorkerProcess]: WorkerProcess[K] } = {
        pid,
        exitCode: bindFails ? 1 : null,
        exited: bindFails ? Promise.resolve(1) : new Promise<number>((resolve) => { exit = resolve }),
        stderr: new ReadableStream({
          start(controller) {
            if (bindFails) controller.enqueue(new TextEncoder().encode("Address already in use (127.0.0.1:18790)"))
            controller.close()
          },
        }),
      }
      children.set(pid, { process, exit: (code) => { process.exitCode = code; exit(code) } })
      return process
    },
    kill(pid, signal) {
      signals.push([pid, signal])
      children.get(-pid)?.exit(143)
    },
    freePort: () => ports.shift() ?? 40_000 + nextPid,
    async listenerOf(port) { return options.listeners?.get(port) },
    onExit(stop) {
      exitHandlers.add(stop)
      return () => { exitHandlers.delete(stop) }
    },
    async fetch() { return new Response(JSON.stringify({ relay: "tend" })) },
    now: () => time,
    async sleep(ms) { time += ms },
    timers: {
      setTimeout(callback, ms) { return setImmediate(() => { time += ms; callback() }) },
      clearTimeout(handle) { clearImmediate(handle as ReturnType<typeof setImmediate>) },
    },
  }
  const portOf = (args: string[]) => Number(args[args.indexOf("--port") + 1])
  return { io, spawned, signals, exitHandlers, portOf }
}

const runtimeOver = (io: WorkerPlatform) => new LocalWorkerRuntime({ persistenceLabel: "tend-worker-port-test", publicUrl: "https://relay.test" }, io)

const groupAlive = (pgid: number): boolean =>
  Bun.spawnSync(["ps", "-A", "-o", "pgid=,stat="]).stdout.toString().split("\n")
    .map((line) => line.trim().split(/\s+/))
    .some(([group, stat]) => Number(group) === pgid && stat !== undefined && !stat.startsWith("Z"))

describe("local Worker ports and process groups", () => {
  test("two runtimes started at once get different ports and both start", async () => {
    const fake = fakeWorkers()
    const io = { ...fake.io, freePort: localWorkerPlatform.freePort, listenerOf: localWorkerPlatform.listenerOf }
    const [first, second] = [runtimeOver(io), runtimeOver(io)]
    try {
      await Promise.all([first.start(), second.start()])
      expect(first.isAvailable()).toBe(true)
      expect(second.isAvailable()).toBe(true)
      expect(first.relay().url).not.toBe(second.relay().url)
      expect(fake.portOf(fake.spawned[0]!)).not.toBe(fake.portOf(fake.spawned[1]!))
    } finally {
      await Promise.all([first.stop(), second.stop()])
    }
  })

  test("stop signals the whole process group, by its negative pgid, and forgets its exit handler", async () => {
    const fake = fakeWorkers({ ports: [18_801] })
    const runtime = runtimeOver(fake.io)
    await runtime.start()
    expect(fake.exitHandlers.size).toBe(1)
    await runtime.stop()
    expect(fake.signals).toEqual([[-700, "SIGTERM"], [-700, "SIGKILL"]])
    expect(fake.exitHandlers.size).toBe(0)
  })

  test("a run aborted mid-test kills the group from its exit handler", async () => {
    const fake = fakeWorkers({ ports: [18_802] })
    const runtime = runtimeOver(fake.io)
    await runtime.start()
    for (const stop of fake.exitHandlers) stop()
    expect(fake.signals).toEqual([[-700, "SIGKILL"]])
    await runtime.stop()
  })

  test("a listener already on a candidate port makes the runtime choose another one", async () => {
    const fake = fakeWorkers({ ports: [18_790, 18_803], listeners: new Map([[18_790, "pid 87842 workerd serve"]]) })
    const runtime = runtimeOver(fake.io)
    await runtime.start()
    expect(fake.spawned.map(fake.portOf)).toEqual([18_803])
    expect(runtime.relay().url).toBe("http://127.0.0.1:18803")
    await runtime.stop()
  })

  test("a bind lost to a race retries once on a fresh port", async () => {
    const fake = fakeWorkers({ ports: [18_804, 18_805], firstRunBindFails: true })
    const runtime = runtimeOver(fake.io)
    await runtime.start()
    expect(fake.spawned.map(fake.portOf)).toEqual([18_804, 18_805])
    expect(runtime.relay().url).toBe("http://127.0.0.1:18805")
    await runtime.stop()
  })

  test("a port still answered by someone else names the listener's pid and command, not wrangler's bind error", async () => {
    const fake = fakeWorkers({ ports: [18_806, 18_807], listeners: new Map([[18_806, "pid 1 launchd"], [18_807, "pid 87842 workerd serve"]]) })
    const runtime = runtimeOver(fake.io)
    await expect(runtime.start()).rejects.toThrow("127.0.0.1:18807 is already answered by pid 87842 workerd serve")
    expect(fake.spawned).toEqual([])
    await runtime.stop()
  })

  test("the local platform's group kill leaves no process of a real group alive", async () => {
    const child = localWorkerPlatform.spawn(["sh", "-c", "sleep 30 & sleep 30 & wait"])
    expect(groupAlive(child.pid)).toBe(true)
    const runtime = runtimeOver({
      ...localWorkerPlatform,
      spawn: () => child,
      fetch: async () => new Response("{}"),
    })
    await runtime.start()
    await runtime.stop()
    const deadline = Date.now() + 2_000
    while (groupAlive(child.pid) && Date.now() < deadline) await Bun.sleep(20)
    expect(groupAlive(child.pid)).toBe(false)
  })

  test("a test process ended by SIGTERM takes its worker's process group with it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-worker-abort-"))
    const script = join(directory, "aborted.ts")
    await writeFile(script, `
import { LocalWorkerRuntime, localWorkerPlatform } from ${JSON.stringify(join(import.meta.dir, "worker-test-runtime.ts"))}
const runtime = new LocalWorkerRuntime({ persistenceLabel: "tend-worker-abort", publicUrl: "https://relay.test" }, {
  ...localWorkerPlatform,
  spawn: () => {
    const child = localWorkerPlatform.spawn(["sh", "-c", "sleep 30 & sleep 30 & wait"])
    console.log(\`group \${child.pid}\`)
    return child
  },
  fetch: async () => new Response("{}"),
})
await runtime.start()
console.log("started")
await new Promise(() => {})
`)
    try {
      const runner = Bun.spawn([process.execPath, script], { stdout: "pipe", stderr: "inherit" })
      const reader = runner.stdout.getReader()
      let output = ""
      while (!output.includes("started")) {
        const { done, value } = await reader.read()
        if (done) break
        output += new TextDecoder().decode(value)
      }
      const group = Number(/group (\d+)/.exec(output)?.[1])
      expect(groupAlive(group)).toBe(true)
      runner.kill("SIGTERM")
      await runner.exited
      const deadline = Date.now() + 2_000
      while (groupAlive(group) && Date.now() < deadline) await Bun.sleep(20)
      expect(groupAlive(group)).toBe(false)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
