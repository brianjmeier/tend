import { afterEach, describe, expect, test } from "bun:test"

import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createHeavyCommands, HEAVY_COMMAND_BYTES, HEAVY_PATIENCE_MS, isHeavyCommand, type HeavyOutcome } from "./heavy-commands"
import { createMemoryAdmission, GIB, WAITING_RECHECK_MS, type MemoryReading } from "./memory-admission"

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
afterEach(async () => { await Promise.all(runtimes.splice(0).map((runtime) => runtime.dispose())) })

const machine = (availableGiB: number) => {
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const clock = testClock({ startsAt: Date.UTC(2026, 10, 2, 16, 49) })
  let reading: MemoryReading = { totalBytes: 32 * GIB, availableBytes: availableGiB * GIB }
  const admission = createMemoryAdmission({
    scope: runtime.scope("services"),
    probe: { read: async () => reading },
    cpu: { read: async () => 95 },
    cpuLimitSetting: () => 60,
    clock,
    floorSetting: () => null,
    report: () => {},
  })
  const heavy = createHeavyCommands({ admission, clock })
  const waiting: string[] = []
  const outcomes: HeavyOutcome[] = []
  const run = (sessionId: string, command: string) =>
    heavy.admit({ sessionId, command, signal: null, onWaiting: () => { waiting.push(sessionId) } }).then((outcome) => { outcomes.push(outcome) })
  return {
    clock,
    waiting,
    outcomes,
    run,
    free: (gib: number) => { reading = { totalBytes: 32 * GIB, availableBytes: gib * GIB } },
    settle: () => new Promise<void>((resolve) => setImmediate(resolve)),
  }
}

describe("heavy commands wait for the machine's memory", () => {
  test.each([
    "bun test",
    "env -u CLAUDECODE bun test apps/daemon/src/machines",
    "cd apps/daemon && bun test --max-concurrency 4",
    "bun run build",
    "bun run test:unit",
    "bun run --filter dashboard build",
    "bunx next build",
    "npx playwright test e2e",
    "docker compose up -d",
    "docker-compose -f dev.yml up",
  ])("%s is heavy", (command) => {
    expect(isHeavyCommand(command)).toBe(true)
  })

  test.each([
    "git status",
    "bun install --frozen-lockfile",
    "bun run check-types",
    "rg 'bun test' docs",
    "docker compose ps",
    "echo next build",
  ])("%s is not heavy", (command) => {
    expect(isHeavyCommand(command)).toBe(false)
  })

  test("a heavy command waits while available memory is below the floor, and starts when it rises", async () => {
    const m = machine(8.5)
    const going = m.run("sess-a", "bun test")
    await m.settle()
    expect(m.waiting).toEqual(["sess-a"])
    expect(m.outcomes).toEqual([])
    m.free(8 + HEAVY_COMMAND_BYTES / GIB + 1)
    await m.clock.advance(WAITING_RECHECK_MS)
    await going
    expect(m.outcomes).toEqual(["after-waiting"])
  })

  test("a heavy command goes at once when memory is free, and a light one never waits", async () => {
    const m = machine(4)
    await m.run("sess-a", "git status")
    m.free(20)
    await m.run("sess-a", "bun test")
    expect(m.outcomes).toEqual(["light", "at-once"])
    expect(m.waiting).toEqual([])
  })

  test("a heavy command does not hold its turn past its patience: it runs, marked as past it", async () => {
    const m = machine(4)
    const going = m.run("sess-a", "bun run build")
    await m.settle()
    await m.clock.advance(HEAVY_PATIENCE_MS)
    await going
    expect(m.outcomes).toEqual(["past-patience"])
  })
})
