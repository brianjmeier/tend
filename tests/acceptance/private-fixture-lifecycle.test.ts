import { expect, test } from "bun:test"
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, watch, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { testClock } from "../../packages/protocol/src/test-clock"
import { repo } from "../../tooling/verification/rules-engine-lab/materialize"
import { labBunRuntime } from "../../tooling/verification/rules-engine-lab/runtime"
import { admitControlledLaunch } from "./private-fixture-admission"
import { patientLeaseTiming, type FixtureLeaseTiming } from "./private-fixture-lease"
import { createFixtureLeaseOwner } from "./private-fixture-lease-owner"
import { hostProcessTimers, privateProcesses, startPrivateProcessOwner } from "./private-process"

const runtime = labBunRuntime()
const bun = runtime.executable
const cache = join(repo, ".cache/rules-engine-lab")
const shim = '#!/bin/sh\nexec "$TEND_FIXTURE_BUN" --preload="$(dirname "$0")/lease.ts" "$@"\n'
const fixture = () => {
  mkdirSync(cache, { recursive: true })
  const root = realpathSync(mkdtempSync(join(cache, "test-cooperative-lease-")))
  for (const name of ["home", "tmp", "config", "state-home", "data", "cache", "daemon", "children", "program", "state"]) mkdirSync(join(root, name), { mode: 0o700 })
  const sources = join(repo, "tests/acceptance")
  for (const [from, to] of [
    [join(sources, "private-fixture-lease.ts"), "private-fixture-lease.ts"],
    [join(sources, "private-fixture-lease-owner.ts"), "private-fixture-lease-owner.ts"],
    [join(sources, "private-fixture-preload.ts"), "lease.ts"],
    [join(repo, "tooling/verification/rules-engine-lab/lease-heartbeat.ts"), "lease-heartbeat.ts"],
    [join(repo, "tooling/verification/rules-engine-lab/lease-grandchild.ts"), "lease-grandchild.ts"],
    [join(sources, "agents/fake-pi"), "fake-pi"],
    [join(sources, "agents/fake-pi.ts"), "fake-pi.ts"],
    [join(repo, "tooling/verification/rules-engine-lab/scripted-pi.ts"), "scripted-pi.ts"],
  ]) copyFileSync(from, join(root, "program", to))
  writeFileSync(join(root, "program/lease-runtime"), shim, { mode: 0o700 })
  writeFileSync(join(root, "program/scripted-pi"), '#!/bin/sh\nexec "${TEND_FAKE_PI_RUNTIME:-bun}" "$(dirname "$0")/scripted-pi.ts" "$@"\n', { mode: 0o700 })
  writeFileSync(join(root, "program/scripted-pi-response.json"), '{"recap":"Fictional post-answer exit","changes":[]}', { mode: 0o600 })
  return { root, home: join(root, "children"), script: join(root, "program/lease-heartbeat.ts") }
}
const waitFor = (directory: string, accepts: () => boolean, bound = 60_000): Promise<void> => new Promise((resolve, reject) => {
  let settled = false, next: unknown
  const deadline = hostProcessTimers.setTimeout(() => finish(new Error(`Private fixture condition did not arrive within ${bound}ms; retained ${directory}.`)), bound)
  const observer = watch(directory, probe)
  function finish(error?: Error) {
    if (settled) return
    settled = true
    hostProcessTimers.clearTimeout(deadline)
    if (next !== undefined) hostProcessTimers.clearTimeout(next)
    observer.close()
    if (error) reject(error)
    else resolve()
  }
  function probe() {
    if (settled) return
    if (next !== undefined) hostProcessTimers.clearTimeout(next)
    try {
      if (accepts()) { finish(); return }
      next = hostProcessTimers.setTimeout(probe, 50)
    } catch (error) { finish(error as Error) }
  }
  probe()
})
const waitForGuardianExit = (home: string, targetPid: number): Promise<void> => {
  const exits = join(home, "guardian-exits")
  return waitFor(exits, () => readdirSync(exits).some((name) => {
    try { return (JSON.parse(readFileSync(join(exits, name), "utf8")) as { targetPid?: number }).targetPid === targetPid }
    catch (error) { if (error instanceof SyntaxError) return false; throw error }
  }))
}
const lines = (file: string): number => existsSync(file) ? readFileSync(file, "utf8").trim().split("\n").length : 0
const heartbeat = (home: string): number => lines(join(home, "grandchild-heartbeat"))
const started = async (root: string, home: string, script: string, lease: FixtureLeaseTiming) => {
  const handle = await startPrivateProcessOwner(home, bun, hostProcessTimers, { kind: "controlled-fixture", programs: [
    { kind: "bun-fixture", executable: bun, runtime: bun, args: [script], participants: ["main", "grandchild"] },
    { kind: "pi", executable: join(root, "program/fake-pi"), runtime: bun, participants: ["main"] },
  ], lease })
  return { handle, control: privateProcesses(home, hostProcessTimers) }
}

test("controller crash leaves the root retained while responsive participants release before lease expiry", async () => {
  const { root, home, script } = fixture()
  const { handle, control } = await started(root, home, script, patientLeaseTiming)
  let aborted = false
  try {
    const { receipt } = await control.spawn("lease-controller-loss", { executable: bun, args: [script], cwd: root, env: {} })
    expect(await control.leaseState("lease-controller-loss", receipt)).toMatchObject({ admitted: true, released: false })
    await waitFor(home, () => heartbeat(home) >= 2)
    await handle.abort()
    aborted = true
    await waitFor(join(home, "lease-releases"), () => {
      const files = readdirSync(join(home, "lease-releases"))
      return files.length === 2 && files.every((file) => readFileSync(join(home, "lease-releases", file), "utf8").length > 0)
    })
    expect(existsSync(join(home, "process-owner.json"))).toBe(true)
    await expect(control.leaseState("lease-controller-loss", receipt)).rejects.toThrow()
    writeFileSync(join(root, "controller-crash.json"), JSON.stringify({
      rootRetained: true, participantsReleased: 2, controlRefused: true, heartbeatLinesBeforeCrash: heartbeat(home), cleanupCertified: false,
    }), { mode: 0o600 })
  } finally {
    if (!aborted) {
      try { await handle.stop() } catch (error) { console.error(`Retained controller-loss fixture ${root}:`, error) }
    }
  }
}, 120_000)

test("the unchanged original Pi releases its lease synchronously on stdin EOF", async () => {
  const { root, home, script } = fixture()
  const source = join(repo, "tests/acceptance/agents")
  for (const file of ["fake-pi", "fake-pi.ts"]) expect(readFileSync(join(root, "program", file))).toEqual(readFileSync(join(source, file)))
  const sdkSocket = join(root, "daemon/tend.sock")
  const daemon = Bun.serve({ unix: sdkSocket, fetch: () => new Response("fixture") })
  const { handle, control } = await started(root, home, script, patientLeaseTiming)
  let stopped = false
  try {
    const { pid, receipt } = await control.spawn("lease-natural-pi", { executable: join(root, "program/fake-pi"), args: ["--mode", "rpc", "--session", join(root, "state/session.jsonl")], cwd: root,
      env: { TEND_FAKE_PI_RUNTIME: bun, TEND_SOCKET: sdkSocket, TEND_SESSION_TOKEN: "0123456789abcdef0123456789abcdef" },
    })
    await waitForGuardianExit(home, pid)
    expect(await control.leaseState("lease-natural-pi", receipt)).toMatchObject({ admitted: true, released: true })
    expect(await control.alive("lease-natural-pi", receipt)).toBe(false)
    await control.kill("lease-natural-pi", receipt)
    expect(await control.leaseState("lease-natural-pi", receipt)).toMatchObject({ released: true, guardianExited: true, stopped: true })
    await handle.stop()
    stopped = true
  } finally {
    daemon.stop(true)
    if (!stopped) {
      try { await handle.stop() } catch (error) { console.error(`Retained natural-Pi fixture ${root}:`, error) }
    } else rmSync(root, { recursive: true })
  }
}, 120_000)

for (const event of ["normal stop", "guardian handle crash"] as const) {
  test(`known TERM-resistant heartbeat and grandchild release after ${event}`, async () => {
    const { root, home, script } = fixture()
    const { handle, control } = await started(root, home, script, patientLeaseTiming)
    const id = event === "normal stop" ? "lease-normal" : "lease-crash"
    let stopped = false
    let sentinel: Bun.Subprocess<"pipe", "ignore", "ignore"> | null = null
    try {
      const { receipt } = await control.spawn(id, { executable: bun, args: [script], cwd: root, env: { HOME: "/outside", PRIVATE_SECRET: "fictional-only" } })
      expect(await control.leaseState(id, receipt)).toEqual({ admitted: true, released: false, guardianExited: false, stopped: false })
      await waitFor(home, () => heartbeat(home) >= 2)
      expect(readFileSync(join(home, "grandchild-ready"), "utf8")).toBe("acknowledged\n")
      const before = heartbeat(home)
      await waitFor(home, () => heartbeat(home) > before)
      const owner = JSON.parse(readFileSync(join(home, "process-owner.json"), "utf8")) as { socket: string }
      const invalid = await fetch("http://tend.local/lease", { unix: owner.socket, method: "POST", headers: { authorization: "Bearer wrong-token" }, body: JSON.stringify({ home, sessionId: id, receipt, token: "wrong-token", participant: "grandchild", incarnation: "wrong", sequence: 2 }) })
      expect(invalid.status).toBe(403)
      expect(await control.leaseState(id, receipt)).toMatchObject({ admitted: true, released: false })
      const sentinelFile = join(root, "sentinel-heartbeat")
      if (event === "guardian handle crash") {
        const source = `import { appendFileSync } from "node:fs"; setInterval(() => appendFileSync(${JSON.stringify(sentinelFile)}, "live\\n"), 100); process.stdin.on("end", () => process.exit(0)); process.stdin.resume()`
        sentinel = Bun.spawn([bun, "-e", source], { cwd: root, env: { PATH: runtime.path, HOME: root, TEND_FIXTURE_LEASE_TOKEN: "wrong-token" }, detached: true, stdin: "pipe", stdout: "ignore", stderr: "ignore" })
        await waitFor(root, () => lines(sentinelFile) >= 2)
      }
      const sentinelBefore = lines(sentinelFile)
      if (event === "normal stop") await control.kill(id, receipt)
      else { await control.crashGuardian(id, receipt); await control.kill(id, receipt) }
      if (event === "guardian handle crash") {
        await waitFor(root, () => lines(sentinelFile) > sentinelBefore)
        expect(sentinel!.exitCode).toBeNull()
      }
      expect(await control.leaseState(id, receipt)).toEqual({ admitted: false, released: true, guardianExited: true, stopped: true })
      expect(await control.alive(id, receipt)).toBe(false)
      const files = readdirSync(join(home, "lease-releases"))
      expect(files).toHaveLength(2)
      for (const file of files) {
        const release = JSON.parse(readFileSync(join(home, "lease-releases", file), "utf8")) as { home: string; sessionId: string; receipt: string; participant: string; incarnation: string; signature: string }
        expect(release).toMatchObject({ home, sessionId: id, receipt })
        expect(release.signature).toMatch(/^[0-9a-f]{64}$/)
      }
      await handle.stop()
      stopped = true
    } finally {
      if (sentinel !== null) {
        await sentinel.stdin.end()
        await sentinel.exited
      }
      if (!stopped) {
        try { await handle.stop() } catch (error) { console.error(`Retained cooperative fixture ${root}:`, error) }
      } else rmSync(root, { recursive: true })
    }
  }, 120_000)
}

test("controlled supervisor refuses unsupported and loader-injected launches before execution", async () => {
  const { root, home, script } = fixture()
  const { handle, control } = await started(root, home, script, patientLeaseTiming)
  const marker = join(root, "unsupported-ran")
  let stopped = false
  try {
    await expect(control.spawn("unsupported", { executable: "/bin/sh", args: ["-c", `echo escaped > ${marker}`], cwd: root, env: {} })).rejects.toThrow("not declared")
    expect(existsSync(marker)).toBe(false)
    await expect(control.spawn("loader", { executable: bun, args: [script], cwd: root, env: { BUN_OPTIONS: `--preload=${marker}` } })).rejects.toThrow("startup")
    expect(existsSync(marker)).toBe(false)
    expect(readdirSync(join(home, "lease-releases"))).toEqual([])
    await handle.stop()
    stopped = true
  } finally {
    if (!stopped) {
      try { await handle.stop() } catch (error) { console.error(`Retained refused-launch fixture ${root}:`, error) }
    } else rmSync(root, { recursive: true })
  }
}, 120_000)

test("missing matching release refuses cleanup and retains custody", async () => {
  const { root, home, script } = fixture()
  const sdkSocket = join(root, "daemon/tend.sock")
  const daemon = Bun.serve({ unix: sdkSocket, fetch: () => new Response("fixture") })
  const { handle, control } = await started(root, home, script, { ...patientLeaseTiming, releaseProofMs: 1000 })
  let crashed = false
  try {
    const id = "lease-missing-release"
    const { pid, receipt } = await control.spawn(id, { executable: join(root, "program/fake-pi"), args: ["--mode", "rpc", "--session", join(root, "state/session.jsonl")], cwd: root,
      env: { TEND_FAKE_PI_RUNTIME: bun, TEND_SOCKET: sdkSocket, TEND_SESSION_TOKEN: "0123456789abcdef0123456789abcdef" },
    })
    await waitForGuardianExit(home, pid)
    const directory = join(home, "lease-releases")
    expect(readdirSync(directory)).toHaveLength(1)
    expect(await control.leaseState(id, receipt)).toMatchObject({ admitted: true, released: true })
    const release = join(directory, readdirSync(directory)[0]!)
    writeFileSync(release, "", { mode: 0o600 })
    expect(await control.leaseState(id, receipt)).toMatchObject({ admitted: true, released: false })
    await expect(control.kill(id, receipt)).rejects.toThrow("release or exact group exit was not proven")
    expect(existsSync(join(home, "process-owner.json"))).toBe(true)
    writeFileSync(join(root, "missing-release.json"), JSON.stringify({ rootRetained: true, matchingRelease: false, controlRefusedCleanup: true }), { mode: 0o600 })
    await handle.abort()
    crashed = true
  } finally {
    daemon.stop(true)
    if (!crashed) {
      try { await handle.abort() } catch (error) { console.error(`Retained missing-release fixture ${root}:`, error) }
    }
  }
}, 120_000)

test("the unchanged scripted Pi records release on post-answer process exit", async () => {
  const { root, home } = fixture()
  const short = realpathSync(mkdtempSync(join(tmpdir(), "tend-lease-postanswer-")))
  const releases = join(home, "lease-releases")
  mkdirSync(releases, { mode: 0o700 })
  const identity = { home, sessionId: "lease-postanswer", receipt: "8036f318-e21c-4aad-b31d-e9bf99214cc7", token: "df873e0f-e6df-4c2b-bc98-b967ea9b37fa", participant: "main", incarnation: "e049fdae-2efb-46db-9899-e883492156a4" }
  const releaseFile = join(releases, `${identity.sessionId}.main.${identity.incarnation}.json`)
  writeFileSync(releaseFile, "", { mode: 0o600, flag: "wx" })
  const clock = testClock({ startsAt: 0 })
  const owner = createFixtureLeaseOwner({ ...identity, participants: [{ participant: "main", incarnation: identity.incarnation, releaseFile }] }, patientLeaseTiming, {
    now: clock.now, readRelease: (file) => { const value = readFileSync(file, "utf8"); return value === "" ? null : JSON.parse(value) },
  })
  const control = Bun.serve({ unix: join(short, "control.sock"), fetch: async (incoming) => {
    if (incoming.headers.get("authorization") !== `Bearer ${identity.token}`) return Response.json({ error: "no lease" }, { status: 403 })
    try { return Response.json(owner.acknowledge(await incoming.json())) }
    catch (error) { return Response.json({ error: String(error) }, { status: 403 }) }
  } })
  const sdkSocket = join(root, "daemon/tend.sock")
  const daemon = Bun.serve({ unix: sdkSocket, fetch: () => new Response("fixture") })
  let child: Bun.Subprocess<"pipe", "pipe", "pipe"> | null = null
  let complete = false
  try {
    const source = join(repo, "tooling/verification/rules-engine-lab/scripted-pi.ts")
    expect(readFileSync(join(root, "program/scripted-pi.ts"))).toEqual(readFileSync(source))
    const lease = { identity, socket: join(short, "control.sock"), shim: join(root, "program/lease-runtime"), participants: [{ participant: "main", incarnation: identity.incarnation, releaseFile }], timing: patientLeaseTiming }
    const launch = admitControlledLaunch({ executable: join(root, "program/scripted-pi"), args: ["--mode", "rpc", "--session", join(root, "state/session.jsonl")], cwd: root,
      env: { TEND_FAKE_PI_RUNTIME: bun, TEND_SOCKET: sdkSocket, TEND_SESSION_TOKEN: "0123456789abcdef0123456789abcdef" },
    }, home, [{ kind: "pi", executable: join(root, "program/scripted-pi"), runtime: bun, participants: ["main"] }], lease)
    child = Bun.spawn([launch.executable, ...launch.args], { cwd: launch.cwd, env: launch.env, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    child.stdin.write(`${JSON.stringify({ type: "prompt", id: "postanswer-1", message: "Report on this fictional source" })}\n`)
    child.stdin.end()
    const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
    if (code !== 0) throw new Error(error)
    expect(output).toContain('"type":"agent_settled"')
    expect(owner.admitted()).toBe(true)
    owner.revoke()
    expect(owner.released()).toBe(true)
    complete = true
  } finally {
    if (child !== null) {
      if (child.exitCode === null) child.kill()
      await child.exited
    }
    daemon.stop(true)
    control.stop(true)
    rmSync(short, { recursive: true })
    if (complete) rmSync(root, { recursive: true })
    else console.error(`Retained post-answer fixture ${root}.`)
  }
}, 120_000)
