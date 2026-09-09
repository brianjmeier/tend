import { afterAll, beforeAll, expect, test } from "bun:test"
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

// One untimed cycle of each worker against a manifest-bound copy of the current
// tree. This is the Linux/Bun evidence that the workloads start, retire and
// report honestly; it is not the matched macOS comparison and not a soak.
const harness = join(import.meta.dir, "runtime-resources.ts")
const repository = resolve(import.meta.dir, "../..")
let scratch: string
let manifest: string

const run = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, harness, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exit, stdout, stderr }
}

beforeAll(async () => {
  scratch = await mkdtemp(join(tmpdir(), "tend-runtime-resources-"))
  const frozen = join(scratch, "frozen")
  for (const path of ["apps/daemon/src", "packages", "bun.lock", "package.json", "tsconfig.json"]) {
    await cp(join(repository, path), join(frozen, path), { recursive: true })
  }
  // Only the already installed dependencies are shared; the source is the copy.
  await symlink(join(repository, "node_modules"), join(frozen, "node_modules"))
  manifest = join(scratch, "manifest.json")
  const head = (await run("manifest", frozen, manifest, "behavior-test")).exit
  expect(head).toBe(0)
})
afterAll(async () => { await rm(scratch, { recursive: true, force: true }) })

type Result = {
  status: string
  measured: boolean
  memoryOnly: boolean
  cycles: number
  warmup: number
  completedCycles?: number
  retirementPassed?: boolean
  retirements?: Record<string, number>[]
  retirementSummary?: { observedCycles: number; nonzeroByResource: Record<string, number> }
  identity: { platform: string; files: number; effect: { entry: string }; head?: string }
  failure?: unknown
}

const cycleOnce = async (workload: "publication" | "streams" | "ssh") => {
  const out = join(scratch, `${workload}.json`)
  const { exit, stderr } = await run("worker", manifest, workload, out, "1", "0")
  const result = JSON.parse(await readFile(out, "utf8")) as Result
  expect(result.failure, stderr).toBeUndefined()
  expect(exit).toBe(0)
  expect(result.status).toBe("passed")
  expect(result.measured).toBe(false)
  expect(result.memoryOnly).toBe(false)
  expect(result.cycles).toBe(1)
  expect(result.warmup).toBe(0)
  expect(result.completedCycles).toBe(1)
  expect(result.retirementPassed).toBe(true)
  expect(result.retirements).toHaveLength(1)
  for (const record of result.retirements!) expect(Object.values(record).every(count => count === 0)).toBe(true)
  expect(result.retirementSummary!.observedCycles).toBe(1)
  expect(Object.values(result.retirementSummary!.nonzeroByResource).every(count => count === 0)).toBe(true)
  expect(result.identity.platform).toBe(process.platform)
  expect(result.identity.head).toBe("behavior-test")
  expect(result.identity.effect.entry).toContain("/dist/esm/")
  return result
}

test("the manifest binds the frozen copy and inspect reports its identity", async () => {
  const { exit, stdout } = await run("inspect", manifest)
  expect(exit).toBe(0)
  const identity = JSON.parse(stdout) as Result["identity"]
  expect(identity.files).toBeGreaterThan(100)
  expect(identity.head).toBe("behavior-test")
}, 30_000)

test("one untimed publication cycle retires every observed resource", async () => {
  await cycleOnce("publication")
}, 60_000)

test("one untimed streams cycle retires every observed resource", async () => {
  await cycleOnce("streams")
}, 60_000)

test("one untimed ssh stand-in cycle retires every observed resource", async () => {
  await cycleOnce("ssh")
}, 60_000)

test("a worker refuses a manifest whose frozen source changed", async () => {
  const altered = JSON.parse(await readFile(manifest, "utf8")) as { files: Record<string, { sha256: string }> }
  altered.files["apps/daemon/src/runtime/daemon-runtime.ts"]!.sha256 = "0".repeat(64)
  const path = join(scratch, "altered-manifest.json")
  await Bun.write(path, JSON.stringify(altered))
  const { exit, stderr } = await run("worker", path, "publication", join(scratch, "altered.json"), "1", "0")
  expect(exit).toBe(1)
  expect(stderr).toContain("Frozen source changed: apps/daemon/src/runtime/daemon-runtime.ts")
}, 30_000)
