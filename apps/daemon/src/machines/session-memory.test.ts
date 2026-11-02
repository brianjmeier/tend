import { afterEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { GIB, type MemoryReading } from "./memory-admission"
import { createSessionMemory, DAEMON_MEMORY_MIN_BYTES, SCOPE_WATCH_MS, type MachineProcess, type ScopeEvents, type SystemdUser } from "./session-memory"

const MIB = 1024 ** 2

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const machine = (options: { readonly systemd: "on" | "off"; readonly floorGiB?: number }) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: Date.UTC(2026, 10, 2, 16, 49) })
  let reading: MemoryReading = { totalBytes: 32 * GIB, availableBytes: 20 * GIB }
  const events = new Map<string, ScopeEvents>()
  let processes: MachineProcess[] = []
  const said: string[] = []
  const told: [string, string][] = []
  const reserved: number[] = []
  let ids = 0
  const systemd: SystemdUser = {
    probe: async () => options.systemd === "on"
      ? { runner: "/usr/bin/systemd-run", environment: { XDG_RUNTIME_DIR: "/run/user/1000" } }
      : { off: "macOS has no systemd" },
    reserve: async (bytes) => { reserved.push(bytes); return "dev.michiadas.tend.daemon.service" },
    cgroupOf: async (pid) => `/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-${String(pid)}`,
    events: async (cgroup) => events.get(cgroup) ?? { oomKills: 0, high: 0 },
  }
  const memory = createSessionMemory({
    scope: runtime.scope("services"),
    probe: { read: async () => reading },
    clock,
    floorSetting: () => options.floorGiB === undefined ? null : options.floorGiB * GIB,
    systemd,
    processes: { list: async () => processes },
    randomId: () => `id${String(++ids)}`,
    tell: async (sessionId, text) => { told.push([sessionId, text]) },
    report: (message) => { said.push(message) },
  })
  return {
    memory,
    clock,
    said,
    told,
    reserved,
    events,
    use: (availableGiB: number) => { reading = { totalBytes: 32 * GIB, availableBytes: availableGiB * GIB } },
    run: (list: MachineProcess[]) => { processes = list },
  }
}

const CLAUDE = { executable: "claude", args: ["--print", "--verbose"], env: { HOME: "/home/brian" } }

describe("each session's programs run in their own memory share", () => {
  test("on Linux a session launches in a systemd scope sized from the machine's memory and floor", async () => {
    const m = machine({ systemd: "on" })
    const launch = await m.memory.launch("sess-a", CLAUDE)
    expect(launch.executable).toBe("/usr/bin/systemd-run")
    expect(launch.args).toEqual([
      "--user", "--scope", "--quiet", "--collect", "--unit=tend-sess-a-id1.scope",
      "-p", `MemoryHigh=${String(9 * 1024)}M`,
      "-p", `MemoryMax=${String(12 * 1024)}M`,
      "--", "claude", "--print", "--verbose",
    ])
    expect(launch.env).toEqual({ HOME: "/home/brian", XDG_RUNTIME_DIR: "/run/user/1000" })
  })

  test("the daemon's own service keeps memory for itself once, so a runaway session cannot take it", async () => {
    const m = machine({ systemd: "on" })
    await m.memory.launch("sess-a", CLAUDE)
    await m.memory.launch("sess-b", CLAUDE)
    expect(m.reserved).toEqual([DAEMON_MEMORY_MIN_BYTES])
    expect(m.said).toEqual(["[tend] dev.michiadas.tend.daemon.service keeps 2 GB of memory for this daemon."])
  })

  test("a floor the person set sizes the share", async () => {
    const m = machine({ systemd: "on", floorGiB: 16 })
    const launch = await m.memory.launch("sess-a", CLAUDE)
    expect(launch.args).toContain(`MemoryMax=${String(8 * 1024)}M`)
    expect(launch.args).toContain(`MemoryHigh=${String(6 * 1024)}M`)
  })

  test("without systemd launches are unchanged, and one line says isolation is off", async () => {
    const m = machine({ systemd: "off" })
    const first = await m.memory.launch("sess-a", CLAUDE)
    const second = await m.memory.launch("sess-b", CLAUDE)
    expect(first).toMatchObject(CLAUDE)
    expect(second).toMatchObject(CLAUDE)
    expect(m.said).toEqual(["[tend] sessions run without their own memory share on this machine: macOS has no systemd."])
    expect(m.reserved).toEqual([])
  })
})

describe("a session that goes over its share is told", () => {
  test("an OOM kill in one session's scope tells that session once, and the others nothing", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    const b = await m.memory.launch("sess-b", CLAUDE)
    a.running(101)
    b.running(202)
    await m.clock.advance(SCOPE_WATCH_MS)
    m.events.set("/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-101", { oomKills: 1, high: 4 })
    await m.clock.advance(SCOPE_WATCH_MS)
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.told).toEqual([[
      "sess-a",
      "Your test run used more than this session's memory share (12 GB) and was stopped; run fewer test files at once or use --max-concurrency.",
    ]])
  })

  test("throttling at the share tells the session once", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    await m.clock.advance(SCOPE_WATCH_MS)
    m.events.set("/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-101", { oomKills: 0, high: 3 })
    await m.clock.advance(SCOPE_WATCH_MS)
    m.events.set("/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-101", { oomKills: 0, high: 9 })
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.told).toEqual([[
      "sess-a",
      "Your test run used more than this session's memory share (9 GB), so it was slowed down; run fewer test files at once or use --max-concurrency.",
    ]])
  })

  test("a session that ended is no longer watched", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    await m.clock.advance(SCOPE_WATCH_MS)
    a.ended()
    m.events.set("/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-101", { oomKills: 2, high: 0 })
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.told).toEqual([])
  })
})

describe("memory pressure is put on record", () => {
  test("crossing 90% logs the top processes by session, once per crossing", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.run([
      { pid: 101, residentBytes: 210 * MIB, command: "claude", unit: "tend-sess-a-id1.scope" },
      { pid: 140, residentBytes: 3 * GIB, command: "bun", unit: "tend-sess-a-id1.scope" },
      { pid: 141, residentBytes: 1 * GIB, command: "bun", unit: "tend-sess-a-id1.scope" },
      { pid: 7, residentBytes: 1.3 * GIB, command: "runtime", unit: null },
    ])
    m.use(2.5)
    await m.clock.advance(SCOPE_WATCH_MS)
    await m.clock.advance(SCOPE_WATCH_MS)
    m.use(1)
    await m.clock.advance(SCOPE_WATCH_MS)
    const records = m.said.filter((line) => line.includes("memory is"))
    expect(records).toEqual([
      "[tend] memory is 92% used (29.5 of 32.0 GB). Top by session: sess-a 4.2 GB (bun 3.0 GB, bun 1.0 GB, claude 0.2 GB); outside sessions 1.3 GB (runtime 1.3 GB).",
    ])
    m.use(20)
    await m.clock.advance(SCOPE_WATCH_MS)
    m.use(2)
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.said.filter((line) => line.includes("memory is"))).toHaveLength(2)
  })
})
