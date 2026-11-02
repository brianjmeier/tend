import { afterEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { createMachineMemory } from "./machine-memory"
import { GIB } from "./memory-admission"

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
    resident: { read: async () => null },
    systemd: { probe: async () => ({ off: "no systemd in this test" }), reserve: async () => null, cgroupOf: async () => null, events: async () => null },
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
    await memory.configure(6 * GIB)
    expect(await memory.admission.facts()).toMatchObject({ floorBytes: 6 * GIB, floor: "set" })
    await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose()))
    const restarted = await machine(directory)
    expect(await restarted.admission.facts()).toMatchObject({ floorBytes: 6 * GIB, floor: "set" })
    await restarted.configure(null)
    expect(await restarted.admission.facts()).toMatchObject({ floorBytes: 8 * GIB, floor: "derived" })
  })

  test("a floor that is not a whole number of bytes is refused", async () => {
    const memory = await machine(directories.createSync("tend-memory-floor-"))
    await expect(memory.configure(1.5)).rejects.toThrow("A memory floor is a whole number of bytes.")
  })
})
