import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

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
  kill() { console.log("fixture-child-stopped"); resolveExit(0) },
}
const runtime = new LocalWorkerRuntime({
  port: 18789,
  persistenceLabel: "tend-worker-reporting-state",
  publicUrl: "https://relay.test",
  homes: ["home-a", "home-b"],
  externalUrl: scenario === "external" ? "https://external.test" : undefined,
}, {
  spawn(args) {
    if (scenario === "external") throw new Error("external runtime must not launch a process")
    if (JSON.stringify(args.slice(0, 3)) !== JSON.stringify(["bunx", "--no-install", "wrangler"])) throw new Error("must preserve Bun cache resolution without installing")
    writeFileSync(${JSON.stringify(receipt)}, JSON.stringify(args[args.indexOf("--persist-to") + 1]))
    if (scenario === "spawn-error") throw new Error("cannot execute bunx")
    return process
  },
  async fetch() {
    return new Response(JSON.stringify({ homes: 1 }), { status: scenario.startsWith("available") || scenario === "external" ? 200 : 503 })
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
    expect(await relay.homes()).toEqual(["home-a"])
  })
})
`
  try {
    const fixture = join(directory, "reporting.test.ts")
    await writeFile(fixture, source)
    /* The assertions read Bun's per-test "(pass)"/"(skip)" lines, which Bun
       omits when it detects an agent host (CLAUDECODE, AGENT or REPL_ID set):
       the child would report bare counts and the suite fail under such a host
       alone. The child inherits everything else. */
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
