import { afterEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { createMachineMemory } from "./machine-memory"
import { DEFAULT_CPU_LIMIT_PERCENT, GIB } from "./memory-admission"

const directories = temporaryDirectories()
const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const machine = async (stateDirectory: string) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: 0 })
  const writer = await openStateWriter({ now: clock.now, scope: runtime.scope("writer"), stateDirectory })
  return createMachineMemory({
    machine: "dev-brian",
    scope: runtime.scope("services"),
    probe: { read: async () => ({ totalBytes: 32 * GIB, availableBytes: 12 * GIB }) },
    cpu: { read: async () => null },
    resident: { read: async () => null },
    systemd: { probe: async () => ({ off: "no systemd in this test" }), reserve: async () => null, cgroupOf: async () => null, events: async () => null, cpuUsage: async () => null, scopes: async () => [], stop: async () => 0 },
    processes: { list: async () => [] },
    randomId: () => "id",
    tell: async () => {},
    clock,
    writer,
    report: () => {},
  })
}

describe("a machine's memory floor", () => {
  test("is a quarter of the machine until the person sets one, and the set floor survives a restart", async () => {
    const directory = directories.createSync("tend-memory-floor-")
    const memory = await machine(directory)
    expect(await memory.admission.facts()).toMatchObject({ floorBytes: 8 * GIB, floor: "derived" })
    await memory.configure({ floorBytes: 6 * GIB })
    expect(await memory.admission.facts()).toMatchObject({ floorBytes: 6 * GIB, floor: "set" })
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()))
    const restarted = await machine(directory)
    expect(await restarted.admission.facts()).toMatchObject({ floorBytes: 6 * GIB, floor: "set" })
    await restarted.configure({ floorBytes: null })
    expect(await restarted.admission.facts()).toMatchObject({ floorBytes: 8 * GIB, floor: "derived" })
  })

  test("a floor that is not a whole number of bytes is refused", async () => {
    const memory = await machine(directories.createSync("tend-memory-floor-"))
    await expect(memory.configure({ floorBytes: 1.5 })).rejects.toThrow("A memory floor is a whole number of bytes.")
  })
})

describe("a machine's CPU pressure limit", () => {
  test("is 60% until the person sets one beside the floor, and each setting keeps the other", async () => {
    const directory = directories.createSync("tend-cpu-limit-")
    const memory = await machine(directory)
    expect(await memory.admission.facts()).toMatchObject({ cpuLimitPercent: DEFAULT_CPU_LIMIT_PERCENT })
    await memory.configure({ floorBytes: 6 * GIB })
    await memory.configure({ cpuLimitPercent: 75 })
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()))
    const restarted = await machine(directory)
    expect(await restarted.admission.facts()).toMatchObject({ cpuLimitPercent: 75, floorBytes: 6 * GIB, floor: "set" })
    await restarted.configure({ cpuLimitPercent: null })
    expect(await restarted.admission.facts()).toMatchObject({ cpuLimitPercent: DEFAULT_CPU_LIMIT_PERCENT, floorBytes: 6 * GIB })
  })

  test("a limit that is not a whole percentage from 1 to 100 is refused", async () => {
    const memory = await machine(directories.createSync("tend-cpu-limit-"))
    await expect(memory.configure({ cpuLimitPercent: 0 })).rejects.toThrow("A CPU pressure limit is a whole percentage from 1 to 100.")
    await expect(memory.configure({ cpuLimitPercent: 101 })).rejects.toThrow("A CPU pressure limit is a whole percentage from 1 to 100.")
  })
})
