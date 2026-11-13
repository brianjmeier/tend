import { afterEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { GIB, type MemoryReading } from "./memory-admission"
import { createSessionMemory, sessionOfScope, DAEMON_CPU_WEIGHT, DAEMON_MEMORY_MIN_BYTES, ORPHAN_GRACE_MS, SCOPE_WATCH_MS, SESSION_CPU_WEIGHT, SWEEP_MS, type DaemonReserve, type MachineProcess, type ScopeEvents, type SystemdUser } from "./session-memory"

const MIB = 1024 ** 2

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const cgroupOf = (pid: number): string => `/user.slice/user-1000.slice/user@1000.service/app.slice/scope-of-${String(pid)}`

const machine = (options: { readonly systemd: "on" | "off"; readonly floorGiB?: number }) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: Date.UTC(2026, 10, 2, 16, 49) })
  let reading: MemoryReading = { totalBytes: 32 * GIB, availableBytes: 20 * GIB }
  const events = new Map<string, ScopeEvents>()
  let processes: MachineProcess[] = []
  const said: string[] = []
  const told: [string, string][] = []
  const reserved: DaemonReserve[] = []
  const loaded = new Map<string, number>()
  const stopped: string[] = []
  const usage = new Map<string, number>()
  let cpuPressure: number | null = 10
  let ids = 0
  const systemd: SystemdUser = {
    probe: async () => options.systemd === "on"
      ? { runner: "/usr/bin/systemd-run", environment: { XDG_RUNTIME_DIR: "/run/user/1000" } }
      : { off: "macOS has no systemd" },
    reserve: async (bytes) => { reserved.push(bytes); return "dev.michiadas.tend.daemon.service" },
    cgroupOf: async (pid) => cgroupOf(pid),
    events: async (cgroup) => events.get(cgroup) ?? { oomKills: 0, high: 0 },
    cpuUsage: async (cgroup) => usage.get(cgroup) ?? null,
    scopes: async () => [...loaded.keys()],
    stop: async (unit) => {
      const left = loaded.get(unit) ?? 0
      loaded.delete(unit)
      stopped.push(unit)
      return left
    },
  }
  const memory = createSessionMemory({
    scope: runtime.scope("services"),
    probe: { read: async () => reading },
    cpu: { read: async () => cpuPressure },
    cpuLimitSetting: () => 60,
    clock,
    floorSetting: () => options.floorGiB === undefined ? null : options.floorGiB * GIB,
    systemd,
    owns: (sessionId) => sessionId !== "sess-of-another-daemon",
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
    loaded,
    stopped,
    usage,
    pressure: (percent: number | null) => { cpuPressure = percent },
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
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
      "-p", `CPUWeight=${String(SESSION_CPU_WEIGHT)}`,
      "--", "claude", "--print", "--verbose",
    ])
    expect(launch.env).toEqual({ HOME: "/home/brian", XDG_RUNTIME_DIR: "/run/user/1000" })
  })

  test("the daemon's own service keeps memory and a larger CPU weight for itself once, so a runaway session cannot take them", async () => {
    const m = machine({ systemd: "on" })
    await m.memory.launch("sess-a", CLAUDE)
    await m.memory.launch("sess-b", CLAUDE)
    expect(m.reserved).toEqual([{ memoryBytes: DAEMON_MEMORY_MIN_BYTES, cpuWeight: DAEMON_CPU_WEIGHT }])
    expect(DAEMON_CPU_WEIGHT).toBeGreaterThan(SESSION_CPU_WEIGHT)
    expect(m.said).toEqual([`[tend] dev.michiadas.tend.daemon.service keeps 2 GB of memory and CPU weight ${String(DAEMON_CPU_WEIGHT)} for this daemon.`])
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

  test("without systemd an ended session stops nothing and no scope is swept", async () => {
    const m = machine({ systemd: "off" })
    m.loaded.set("tend-sess-gone-id9.scope", 3)
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    a.ended()
    await m.clock.advance(SWEEP_MS + ORPHAN_GRACE_MS)
    await m.clock.advance(SWEEP_MS)
    expect(m.stopped).toEqual([])
    expect(m.said).toEqual(["[tend] sessions run without their own memory share on this machine: macOS has no systemd."])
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
      "[tend] the machine is busy: memory is 92% used (29.5 of 32.0 GB). Top by session: sess-a 4.2 GB (bun 3.0 GB, bun 1.0 GB, claude 0.2 GB); outside sessions 1.3 GB (runtime 1.3 GB).",
    ])
    m.use(20)
    await m.clock.advance(SCOPE_WATCH_MS)
    m.use(2)
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.said.filter((line) => line.includes("memory is"))).toHaveLength(2)
  })
})

describe("what a session leaves behind ends with it", () => {
  test("a session whose program ends while its scope still holds processes has its scope stopped, named on record", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.loaded.set("tend-sess-a-id1.scope", 2)
    a.ended()
    await m.settle()
    expect(m.stopped).toEqual(["tend-sess-a-id1.scope"])
    expect(m.said).toContain("[tend] \"sess-a\" left 2 processes running after its program ended; stopping tend-sess-a-id1.scope ended them.")
  })

  test("archiving a session, which ends its program, stops its scope once", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.loaded.set("tend-sess-a-id1.scope", 1)
    a.ended()
    a.ended()
    await m.settle()
    expect(m.stopped).toEqual(["tend-sess-a-id1.scope"])
  })

  test("a session between turns, its program alive, keeps its scope", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.loaded.set("tend-sess-a-id1.scope", 4)
    await m.clock.advance(SWEEP_MS + ORPHAN_GRACE_MS)
    await m.clock.advance(SWEEP_MS)
    expect(m.stopped).toEqual([])
  })

  test("the sweep stops a session scope no running session owns once it outlasts the grace, and leaves a running session's alone", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.loaded.set("tend-sess-a-id1.scope", 2)
    m.loaded.set("tend-sess-gone-a1b2c3d4-e5f.scope", 3)
    await m.clock.advance(SCOPE_WATCH_MS)
    expect(m.stopped).toEqual([])
    await m.clock.advance(ORPHAN_GRACE_MS)
    await m.clock.advance(SWEEP_MS)
    expect(m.stopped).toEqual(["tend-sess-gone-a1b2c3d4-e5f.scope"])
    expect(m.said).toContain("[tend] tend-sess-gone-a1b2c3d4-e5f.scope was left by \"sess-gone\", whose program no longer runs; stopping it ended 3 processes.")
  })

  test("a scope's unit name gives back the session it was launched for", () => {
    expect(sessionOfScope("tend-sess-8d882d45-b763-a1b2c3d4-e5f.scope")).toBe("sess-8d882d45-b763")
    expect(sessionOfScope("user-tool.scope")).toBeNull()
  })

  test("the sweep leaves alone a scope whose session another daemon on this machine owns", async () => {
    const m = machine({ systemd: "on" })
    m.loaded.set("tend-sess-of-another-daemon-0f0f0f0f0f0f.scope", 5)
    m.loaded.set("user-tool.scope", 1)
    await m.clock.advance(SCOPE_WATCH_MS)
    await m.clock.advance(ORPHAN_GRACE_MS + SWEEP_MS)
    await m.clock.advance(SWEEP_MS)
    expect(m.stopped).toEqual([])
  })
})

describe("each session's CPU is on record", () => {
  test("a busy report names each session's CPU over the last minute beside its memory", async () => {
    const m = machine({ systemd: "on" })
    const a = await m.memory.launch("sess-a", CLAUDE)
    a.running(101)
    m.run([
      { pid: 101, residentBytes: 1 * GIB, command: "claude", unit: "tend-sess-a-id1.scope" },
      { pid: 7, residentBytes: 1 * GIB, command: "runtime", unit: null },
    ])
    await m.settle()
    for (let second = 0; second <= 70; second += SCOPE_WATCH_MS / 1000) {
      m.usage.set(cgroupOf(101), second * 2_100_000)
      if (second === 70) m.pressure(80)
      await m.clock.advance(SCOPE_WATCH_MS)
    }
    const records = m.said.filter((line) => line.includes("Top by session"))
    expect(records).toEqual([
      "[tend] the machine is busy: CPU pressure is 80% (starts wait above 60%); memory is 37% used (12.0 of 32.0 GB). Top by session: sess-a 1.0 GB, CPU 2.1 cores over the last minute (claude 1.0 GB); outside sessions 1.0 GB (runtime 1.0 GB).",
    ])
  })
})
