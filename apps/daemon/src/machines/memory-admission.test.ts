import { afterEach, describe, expect, test } from "bun:test"

import { testClock, SECOND } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { ADMITTED_SETTLE_MS, createMemoryAdmission, DEFAULT_CPU_LIMIT_PERCENT, GIB, HEAD_PATIENCE_MS, WAITING_RECHECK_MS, type MemoryHold, type MemoryReading } from "./memory-admission"
import { createStartMemory, START_FLOOR_BYTES, START_SAMPLE_MS, MIB } from "./start-memory"

const DATABASE = 100 * MIB

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const machine = (options: { availableGiB: number; floorGiB?: number | null; totalGiB?: number }) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: Date.UTC(2026, 9, 14, 20) })
  let reading: MemoryReading | Error = { totalBytes: (options.totalGiB ?? 32) * GIB, availableBytes: options.availableGiB * GIB }
  let floor = options.floorGiB === undefined ? 4 * GIB : options.floorGiB === null ? null : options.floorGiB * GIB
  const said: string[] = []
  let cpu: number | null = null
  const gate = createMemoryAdmission({
    scope: runtime.scope("services"),
    probe: { read: async () => { if (reading instanceof Error) throw reading; return reading } },
    cpu: { read: async () => cpu },
    cpuLimitSetting: () => DEFAULT_CPU_LIMIT_PERCENT,
    clock,
    floorSetting: () => floor,
    report: (line) => { said.push(line) },
  })
  const started: string[] = []
  const waited: string[] = []
  const waitedFor: string[] = []
  const holds = new Map<string, MemoryHold>()
  const start = (key: string, by: "person" | "automatic" | "blocking", bytes = GIB, waitsForCpu = true) =>
    gate.wait({ key, bytes, by, waitsForCpu, onWaiting: (reason) => { waited.push(key); waitedFor.push(`${key}: ${reason}`) } }).then((hold) => { holds.set(key, hold); started.push(key) }, (error: unknown) => { started.push(`${key} refused: ${(error as Error).message}`) })
  return {
    runtime,
    gate,
    clock,
    said,
    started,
    waited,
    waitedFor,
    start,
    pressure: (percent: number | null) => { cpu = percent },
    holds,
    free: (availableGiB: number) => { reading = { totalBytes: (options.totalGiB ?? 32) * GIB, availableBytes: availableGiB * GIB } },
    breakProbe: () => { reading = new Error("no /proc") },
    setFloor: (gib: number | null) => { floor = gib === null ? null : gib * GIB },
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
  }
}

describe("starting work against the machine's memory", () => {
  test("a start goes at once when it leaves the floor free", async () => {
    const m = machine({ availableGiB: 10 })
    await m.start("a", "automatic")
    expect(m.started).toEqual(["a"])
    expect(m.waited).toEqual([])
  })

  test("a start that would cross the floor waits, and goes when memory frees", async () => {
    const m = machine({ availableGiB: 4.5 })
    const going = m.start("a", "automatic")
    await m.settle()
    expect(m.waited).toEqual(["a"])
    expect(m.started).toEqual([])
    m.free(6)
    await m.clock.advance(WAITING_RECHECK_MS)
    await going
    expect(m.started).toEqual(["a"])
  })

  test("starts admitted together count against each other until the machine shows them", async () => {
    const m = machine({ availableGiB: 6.5 })
    void m.start("a", "automatic")
    void m.start("b", "automatic")
    void m.start("c", "automatic")
    await m.settle()
    expect(m.started).toEqual(["a", "b"])
    expect(m.waited).toEqual(["c"])
    await m.clock.advance(ADMITTED_SETTLE_MS)
    await m.settle()
    expect(m.started).toEqual(["a", "b", "c"])
  })

  test("the person's starts go before automatic ones that waited longer", async () => {
    const m = machine({ availableGiB: 3 })
    void m.start("mail wakes a worker", "automatic")
    void m.start("the lead starts a worker", "automatic")
    void m.start("the person revives a conversation", "person")
    await m.settle()
    m.free(5.5)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["the person revives a conversation"])
    m.free(7)
    await m.clock.advance(ADMITTED_SETTLE_MS)
    expect(m.started).toEqual(["the person revives a conversation", "mail wakes a worker", "the lead starts a worker"])
  })

  test("a start that blocks other agents goes before the person's and every queued revival", async () => {
    const m = machine({ availableGiB: 3 })
    void m.start("a Worker revived after the restart", "automatic")
    void m.start("the person revives a conversation", "person")
    void m.start("a reviewer for a Safety judgment", "blocking")
    await m.settle()
    m.free(5.5)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["a reviewer for a Safety judgment"])
  })

  test("a station lifts a start already waiting ahead of the revivals queued before it", async () => {
    const m = machine({ availableGiB: 3 })
    void m.start("worker-1", "automatic")
    void m.start("worker-2", "automatic")
    void m.start("safety-reviewer", "automatic")
    await m.settle()
    m.gate.ahead("safety-reviewer")
    m.free(5.5)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["safety-reviewer"])
  })

  test("a session marked before its start enters the line goes ahead when it does, once", async () => {
    const m = machine({ availableGiB: 3 })
    void m.start("worker-1", "automatic")
    m.gate.ahead("safety-reviewer")
    void m.start("safety-reviewer", "automatic")
    await m.settle()
    m.free(5.5)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["safety-reviewer"])
    m.free(3)
    await m.clock.advance(ADMITTED_SETTLE_MS)
    void m.start("worker-2", "automatic")
    void m.start("safety-reviewer", "automatic")
    await m.settle()
    m.free(5.5)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["safety-reviewer", "worker-1"])
  })

  test("a start that settles stops counting, so the next ask that fits what is really free goes at once", async () => {
    const m = machine({ availableGiB: 5.05 })
    await m.start("pi", "automatic")
    void m.start("database", "automatic", DATABASE)
    await m.settle()
    expect(m.started).toEqual(["pi"])
    m.free(4.8)
    m.holds.get("pi")!.settled()
    await m.settle()
    expect(m.started).toEqual(["pi", "database"])
    expect((await m.gate.facts()).reservedBytes).toBe(DATABASE)
  })

  test("a start that never settles stops counting after the settle time", async () => {
    const m = machine({ availableGiB: 5.5 })
    await m.start("pi", "automatic")
    expect((await m.gate.facts()).reservedBytes).toBe(GIB)
    await m.clock.advance(ADMITTED_SETTLE_MS - 1)
    expect((await m.gate.facts()).reservedBytes).toBe(GIB)
    await m.clock.advance(1)
    expect((await m.gate.facts()).reservedBytes).toBe(0)
  })

  test("a small start behind a head that does not fit goes, and the head keeps its place", async () => {
    const m = machine({ availableGiB: 6 })
    void m.start("conversation", "automatic", 3 * GIB)
    void m.start("database", "automatic", DATABASE)
    void m.start("another conversation", "automatic", 3 * GIB)
    await m.settle()
    expect(m.started).toEqual(["database"])
    expect(m.waited).toEqual(["conversation", "another conversation"])
    m.free(9.2)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["database", "conversation"])
  })

  test("a head skipped for its patience is not overtaken again, and goes first once room appears", async () => {
    const m = machine({ availableGiB: 6 })
    void m.start("conversation", "automatic", 3 * GIB)
    void m.start("database 1", "automatic", DATABASE)
    await m.settle()
    expect(m.started).toEqual(["database 1"])
    await m.clock.advance(HEAD_PATIENCE_MS)
    void m.start("database 2", "automatic", DATABASE)
    await m.settle()
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["database 1"])
    m.free(7.05)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["database 1", "conversation"])
    m.free(9)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["database 1", "conversation", "database 2"])
  })

  test("under backfill the person's starts still go before automatic ones", async () => {
    const m = machine({ availableGiB: 5.5 })
    void m.start("big", "automatic", 3 * GIB)
    void m.start("mail wakes a worker", "automatic", GIB)
    void m.start("the person revives a conversation", "person", GIB)
    await m.settle()
    expect(m.started).toEqual(["the person revives a conversation"])
    expect(m.waited).toEqual(["big", "mail wakes a worker"])
  })

  test("unset, the floor is a quarter of the machine", async () => {
    const m = machine({ availableGiB: 9.5, floorGiB: null })
    await m.start("a", "automatic")
    void m.start("b", "automatic")
    await m.settle()
    expect(m.started).toEqual(["a"])
    expect(await m.gate.facts()).toEqual({ totalBytes: 32 * GIB, availableBytes: 9.5 * GIB, floorBytes: 8 * GIB, floor: "derived", waiting: 1, reservedBytes: GIB, cpuPressurePercent: null, cpuLimitPercent: DEFAULT_CPU_LIMIT_PERCENT })
    m.setFloor(2)
    expect(await m.gate.facts()).toMatchObject({ floorBytes: 2 * GIB, floor: "set" })
  })

  test("a station asks without waiting, and its next ask takes the start", async () => {
    const m = machine({ availableGiB: 4.5 })
    const ask = { key: "database pantry-1", owner: "pantry", bytes: 2 * GIB, by: "automatic" } as const
    expect(await m.gate.ask(ask)).toEqual({ state: "waiting", ahead: 0, for: "memory" })
    expect(await m.gate.ask({ ...ask, key: "database pantry-2" })).toEqual({ state: "waiting", ahead: 1, for: "memory" })
    m.free(7)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(await m.gate.ask(ask)).toEqual({ state: "admitted" })
    expect(await m.gate.ask({ ...ask, key: "database pantry-2" })).toEqual({ state: "waiting", ahead: 0, for: "memory" })
  })

  test("a station's admitted start stops counting once the station says it runs", async () => {
    const m = machine({ availableGiB: 5.5 })
    const ask = { key: "database pantry-1", owner: "pantry", bytes: GIB, by: "automatic" } as const
    expect(await m.gate.ask(ask)).toEqual({ state: "admitted" })
    expect((await m.gate.facts()).reservedBytes).toBe(GIB)
    m.gate.settle("pantry", "database pantry-1")
    expect((await m.gate.facts()).reservedBytes).toBe(0)
  })

  test("a station that stops leaves the line, and the next in line goes", async () => {
    const m = machine({ availableGiB: 5.5 })
    expect(await m.gate.ask({ key: "big", owner: "pantry", bytes: 3 * GIB, by: "automatic" })).toEqual({ state: "waiting", ahead: 0, for: "memory" })
    await m.start("backfilled", "automatic")
    await m.clock.advance(HEAD_PATIENCE_MS)
    m.started.length = 0
    const going = m.start("conversation", "automatic")
    await m.settle()
    expect(m.started).toEqual([])
    m.gate.retire("pantry")
    await going
    expect(m.started).toEqual(["conversation"])
  })

  test("a machine whose memory cannot be read starts work and says so once", async () => {
    const m = machine({ availableGiB: 1 })
    m.breakProbe()
    await m.start("a", "automatic")
    await m.start("b", "automatic")
    expect(m.started).toEqual(["a", "b"])
    expect(m.said).toEqual(["[tend] the machine's memory could not be read, so starts are not waiting for memory: no /proc"])
  })

  test("a start withdrawn by its signal leaves the line", async () => {
    const m = machine({ availableGiB: 1 })
    const controller = new AbortController()
    const going = m.gate.wait({ key: "a", bytes: GIB, by: "automatic", waitsForCpu: true, signal: controller.signal, onWaiting: () => {} })
    await m.settle()
    controller.abort(new Error("archived"))
    await expect(going).rejects.toThrow("archived")
    expect((await m.gate.facts()).waiting).toBe(0)
  })

  test("a daemon that stops ends every wait and polls no more", async () => {
    const m = machine({ availableGiB: 1 })
    const going = m.start("a", "automatic")
    await m.settle()
    expect(m.clock.armed()).toBe(1)
    await m.runtime.dispose()
    await going
    expect(m.started).toEqual(["a refused: The daemon is stopping."])
    expect(m.clock.armed()).toBe(0)
    await m.clock.advance(10 * SECOND)
  })
})

describe("starting work against the machine's CPU", () => {
  test("while CPU pressure is over the limit an automatic start waits for CPU, a person's goes first, and the waiters go in order once it drops", async () => {
    const m = machine({ availableGiB: 20 })
    m.pressure(80)
    void m.start("mail wakes a worker", "automatic")
    void m.start("the lead starts a worker", "automatic")
    void m.start("the person revives a conversation", "person")
    await m.settle()
    expect(m.started).toEqual(["the person revives a conversation"])
    expect(m.waitedFor).toEqual(["mail wakes a worker: cpu", "the lead starts a worker: cpu"])
    expect(await m.gate.facts()).toMatchObject({ cpuPressurePercent: 80, cpuLimitPercent: 60, waiting: 2 })
    m.pressure(40)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(m.started).toEqual(["the person revives a conversation", "mail wakes a worker", "the lead starts a worker"])
  })

  test("a station's database start waits for CPU and is told so", async () => {
    const m = machine({ availableGiB: 20 })
    m.pressure(80)
    const ask = { key: "database pantry-1", owner: "pantry", bytes: GIB, by: "automatic" } as const
    expect(await m.gate.ask(ask)).toEqual({ state: "waiting", ahead: 0, for: "cpu" })
    m.pressure(10)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(await m.gate.ask(ask)).toEqual({ state: "admitted" })
  })

  test("work that does not wait for CPU, like a heavy command, goes under CPU pressure", async () => {
    const m = machine({ availableGiB: 20 })
    m.pressure(95)
    await m.start("tsc", "automatic", GIB, false)
    expect(m.started).toEqual(["tsc"])
  })

  test("a machine with no CPU pressure to read never holds a start for CPU", async () => {
    const m = machine({ availableGiB: 20 })
    m.pressure(null)
    await m.start("a", "automatic")
    expect(m.started).toEqual(["a"])
  })
})

describe("sizing an agent start by what its program has been seen to use", () => {
  const world = () => {
    const runtime = createDaemonRuntime()
    runtimes.push(runtime)
    const clock = testClock({ startsAt: Date.UTC(2026, 9, 29, 22) })
    const resident = new Map<number, number>()
    const asked: number[] = []
    const memory = createStartMemory({
      scope: runtime.scope("services"),
      admission: { wait: async (start) => { asked.push(start.bytes); return { settled: () => {} } } },
      resident: { read: async (pid) => resident.get(pid) ?? null },
      clock,
      report: () => {},
    })
    const run = async (program: string, pid: number, bytes: number) => {
      resident.set(pid, bytes)
      const admitted = await memory.wait({ key: `s${String(pid)}`, program, by: "automatic", onWaiting: () => {} })
      admitted.running(pid)
      await clock.advance(START_SAMPLE_MS)
      await new Promise<void>((resolve) => setImmediate(resolve))
    }
    return { memory, asked, run, clock }
  }

  test("a program never measured asks the flat start", async () => {
    const w = world()
    await w.memory.wait({ key: "s1", program: "claude-code", by: "person", onWaiting: () => {} })
    expect(w.asked).toEqual([GIB])
  })

  test("after pi is seen at about 270 MB, the next pi start asks about that, not 1 GiB", async () => {
    const w = world()
    for (const [pid, mib] of [[1, 262], [2, 270], [3, 275], [4, 268], [5, 281]] as const) await w.run("pi", pid, mib * MIB)
    w.asked.length = 0
    await w.memory.wait({ key: "next", program: "pi", by: "automatic", onWaiting: () => {} })
    await w.memory.wait({ key: "other", program: "claude-code", by: "automatic", onWaiting: () => {} })
    expect(w.asked).toEqual([281 * MIB, GIB])
  })

  test("a program seen small still asks the floor", async () => {
    const w = world()
    await w.run("pi", 1, 40 * MIB)
    expect(w.memory.bytesOf("pi")).toBe(START_FLOOR_BYTES)
  })

  test("a start that never came up is not measured", async () => {
    const w = world()
    const admitted = await w.memory.wait({ key: "s1", program: "pi", by: "automatic", onWaiting: () => {} })
    admitted.running(null)
    await w.clock.advance(START_SAMPLE_MS)
    expect(w.memory.bytesOf("pi")).toBe(GIB)
  })
})
