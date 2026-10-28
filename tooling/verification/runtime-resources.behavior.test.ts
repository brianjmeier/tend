import { afterAll, expect, test } from "bun:test"
import { cp, mkdtemp, readFile, rm, symlink } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const harness = join(import.meta.dir, "runtime-resources.ts")
const repository = resolve(import.meta.dir, "../..")
const scratch = await mkdtemp(join(tmpdir(), "tend-runtime-resources-"))
const manifest = join(scratch, "manifest.json")
const PROCESS_START_UNDER_LOAD_MS = 120_000

const run = async (...args: string[]) => {
  const child = Bun.spawn([process.execPath, harness, ...args], { stdout: "pipe", stderr: "pipe" })
  const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
  return { exit, stdout, stderr }
}

let frozenManifest: Promise<void> | undefined
const freeze = async () => {
  const frozen = join(scratch, "frozen")
  for (const path of ["apps/daemon/src", "packages", "bun.lock", "package.json", "tsconfig.json"]) {
    await cp(join(repository, path), join(frozen, path), { recursive: true })
  }
  await symlink(join(repository, "node_modules"), join(frozen, "node_modules"))
  const { exit, stderr } = await run("manifest", frozen, manifest, "behavior-test")
  if (exit !== 0) throw new Error(`Freezing the source copy exited ${exit}: ${stderr}`)
}
const frozenCopy = () => frozenManifest ??= freeze()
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
  await frozenCopy()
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
  await frozenCopy()
  const { exit, stdout } = await run("inspect", manifest)
  expect(exit).toBe(0)
  const identity = JSON.parse(stdout) as Result["identity"]
  expect(identity.files).toBeGreaterThan(100)
  expect(identity.head).toBe("behavior-test")
}, PROCESS_START_UNDER_LOAD_MS)

test("one untimed publication cycle retires every observed resource", async () => {
  await cycleOnce("publication")
}, PROCESS_START_UNDER_LOAD_MS)

test("one untimed streams cycle retires every observed resource", async () => {
  await cycleOnce("streams")
}, PROCESS_START_UNDER_LOAD_MS)

test("one untimed ssh stand-in cycle retires every observed resource", async () => {
  await cycleOnce("ssh")
}, PROCESS_START_UNDER_LOAD_MS)

test("a worker refuses a manifest whose frozen source changed", async () => {
  await frozenCopy()
  const altered = JSON.parse(await readFile(manifest, "utf8")) as { files: Record<string, { sha256: string }> }
  altered.files["apps/daemon/src/runtime/daemon-runtime.ts"]!.sha256 = "0".repeat(64)
  const path = join(scratch, "altered-manifest.json")
  await Bun.write(path, JSON.stringify(altered))
  const { exit, stderr } = await run("worker", path, "publication", join(scratch, "altered.json"), "1", "0")
  expect(exit).toBe(1)
  expect(stderr).toContain("Frozen source changed: apps/daemon/src/runtime/daemon-runtime.ts")
}, PROCESS_START_UNDER_LOAD_MS)
