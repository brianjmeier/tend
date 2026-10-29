import { afterEach, describe, expect, test } from "bun:test"

import { testClock, SECOND } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { ADMITTED_SETTLE_MS, createMemoryAdmission, GIB, WAITING_RECHECK_MS, type MemoryReading } from "./memory-admission"

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const machine = (options: { availableGiB: number; floorGiB?: number | null; totalGiB?: number }) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: Date.UTC(2026, 9, 14, 20) })
  let reading: MemoryReading | Error = { totalBytes: (options.totalGiB ?? 32) * GIB, availableBytes: options.availableGiB * GIB }
  let floor = options.floorGiB === undefined ? 4 * GIB : options.floorGiB === null ? null : options.floorGiB * GIB
  const said: string[] = []
  const gate = createMemoryAdmission({
    scope: runtime.scope("services"),
    probe: { read: async () => { if (reading instanceof Error) throw reading; return reading } },
    clock,
    floorSetting: () => floor,
    report: (line) => { said.push(line) },
  })
  const started: string[] = []
  const waited: string[] = []
  const start = (key: string, by: "person" | "automatic" | "blocking", bytes = GIB) =>
    gate.wait({ key, bytes, by, onWaiting: () => { waited.push(key) } }).then(() => { started.push(key) }, (error: unknown) => { started.push(`${key} refused: ${(error as Error).message}`) })
  return {
    runtime,
    gate,
    clock,
    said,
    started,
    waited,
    start,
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

  test("a big start at the head is not overtaken by small ones behind it", async () => {
    const m = machine({ availableGiB: 6 })
    void m.start("database", "automatic", 3 * GIB)
    void m.start("conversation", "automatic", GIB / 2)
    await m.settle()
    expect(m.started).toEqual([])
    expect(m.waited).toEqual(["database", "conversation"])
  })

  test("unset, the floor is a quarter of the machine", async () => {
    const m = machine({ availableGiB: 9.5, floorGiB: null })
    await m.start("a", "automatic")
    void m.start("b", "automatic")
    await m.settle()
    expect(m.started).toEqual(["a"])
    expect(await m.gate.facts()).toEqual({ totalBytes: 32 * GIB, availableBytes: 9.5 * GIB, floorBytes: 8 * GIB, floor: "derived", waiting: 1 })
    m.setFloor(2)
    expect(await m.gate.facts()).toMatchObject({ floorBytes: 2 * GIB, floor: "set" })
  })

  test("a station asks without waiting, and its next ask takes the start", async () => {
    const m = machine({ availableGiB: 4.5 })
    const ask = { key: "database pantry-1", owner: "pantry", bytes: 2 * GIB, by: "automatic" } as const
    expect(await m.gate.ask(ask)).toEqual({ state: "waiting", ahead: 0 })
    expect(await m.gate.ask({ ...ask, key: "database pantry-2" })).toEqual({ state: "waiting", ahead: 1 })
    m.free(7)
    await m.clock.advance(WAITING_RECHECK_MS)
    expect(await m.gate.ask(ask)).toEqual({ state: "admitted" })
    expect(await m.gate.ask({ ...ask, key: "database pantry-2" })).toEqual({ state: "waiting", ahead: 0 })
  })

  test("a station that stops leaves the line, and the next in line goes", async () => {
    const m = machine({ availableGiB: 5.5 })
    expect(await m.gate.ask({ key: "big", owner: "pantry", bytes: 3 * GIB, by: "automatic" })).toEqual({ state: "waiting", ahead: 0 })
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
    const going = m.gate.wait({ key: "a", bytes: GIB, by: "automatic", signal: controller.signal, onWaiting: () => {} })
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
