import { afterEach, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { probeDaemon, type DaemonProbeReport } from "./packaged-daemon"

const directories: string[] = []
afterEach(async () => { for (const directory of directories.splice(0)) await rm(directory, { recursive: true }) })

// Real child processes exercise the gate's lifecycle, not native signing or FFI.
const fixture = async (mode: string) => {
  const root = await mkdtemp("/private/tmp/tend-probe-fixture-"); directories.push(root)
  const path = join(root, "daemon.ts")
  await writeFile(path, `
import { writeFileSync, unlinkSync } from 'node:fs'
const mode = ${JSON.stringify(mode)}
const socket = process.argv[process.argv.indexOf('--socket-path') + 1]
console.log('fixture started')
console.error('fixture diagnostic')
if (mode === 'early-kill') process.kill(process.pid, 'SIGKILL')
if (mode.startsWith('startup-timeout')) { process.on('SIGTERM', () => { if (mode !== 'startup-timeout-ignore-term') process.exit(0) }); setInterval(() => {}, 1000) }
else {
  writeFileSync(socket + '.lock', String(process.pid))
  const server = Bun.serve({ unix: socket, fetch: () => mode === 'oversized-health' ? new Response('x'.repeat(17 * 1024)) : Response.json({ status: 'ready', protocolVersion: 1, daemonInstanceId: 'fixture', buildId: 'fixture' }) })
  process.on('SIGTERM', () => {
    if (mode === 'ignore-term') return
    console.log('fixture drained')
    server.stop(true)
    try { unlinkSync(socket) } catch {}
    if (mode !== 'left-lock') unlinkSync(socket + '.lock')
    process.exit(mode === 'nonzero' ? 7 : 0)
  })
}
`)
  return [process.execPath, path]
}

const run = async (mode: string) => {
  let report: DaemonProbeReport
  try {
    report = await probeDaemon({ command: await fixture(mode), linuxArtifacts: { runtime: "/unused/runtime", daemon: "/unused/daemon", descriptor: "/unused/descriptor" }, startupTimeoutMs: mode.startsWith("startup-timeout") || mode === "oversized-health" ? 700 : 2_000, shutdownTimeoutMs: 300 })
  } catch (error) {
    const root = (error as { evidenceDirectory: string }).evidenceDirectory
    expect(root).toStartWith("/private/tmp/tend-packaged-daemon-")
    report = JSON.parse(await readFile(join(root, "result.json"), "utf8"))
  }
  directories.push(report.evidenceDirectory)
  return report
}

test("a ready child is terminated, joined, and its output and endpoint cleanup are recorded", async () => {
  const report = await run("ready")
  expect(report.status).toBe("passed")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
  expect(report.leftEndpoints).toEqual([])
  expect(await readFile(join(report.evidenceDirectory, "stdout.log"), "utf8")).toContain("fixture drained")
  expect(await readFile(join(report.evidenceDirectory, "stderr.log"), "utf8")).toContain("fixture diagnostic")
  expect(() => process.kill(report.pid!, 0)).toThrow()
})

test("an early SIGKILL remains the primary startup failure after joined cleanup", async () => {
  const report = await run("early-kill")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toContain("before readiness")
  expect(report.signalCode).toBe("SIGKILL")
  expect(report.forcedKill).toBe(false)
  expect(() => process.kill(report.pid!, 0)).toThrow()
})

test("startup timeout stays a failure even when termination is clean", async () => {
  const report = await run("startup-timeout")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toContain("readiness timed out")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
})

test("a startup failure stays primary when cleanup also requires SIGKILL", async () => {
  const report = await run("startup-timeout-ignore-term")
  expect(report.primaryError).toContain("readiness timed out")
  expect(report.forcedKill).toBe(true)
  expect(report.cleanupErrors.length).toBeGreaterThan(0)
  expect(() => process.kill(report.pid!, 0)).toThrow()
})

test("HTTP 200 with an oversized body cannot pass readiness", async () => {
  const report = await run("oversized-health")
  expect(report.status).toBe("failed")
  expect(report.primaryError).toContain("exceeds 16 KiB")
  expect(report.exitCode).toBe(0)
  expect(report.forcedKill).toBe(false)
})

test.each(["ignore-term", "nonzero", "left-lock"])("a ready child cannot pass with %s shutdown", async mode => {
  const report = await run(mode)
  expect(report.status).toBe("failed")
  expect(report.cleanupErrors.length).toBeGreaterThan(0)
  expect(() => process.kill(report.pid!, 0)).toThrow()
  if (mode === "ignore-term") expect(report.forcedKill).toBe(true)
  if (mode === "nonzero") expect(report.exitCode).toBe(7)
  if (mode === "left-lock") expect(report.leftEndpoints).toEqual([report.socketPath + ".lock"])
})
