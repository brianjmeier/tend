import { expect, test } from "bun:test"
import type { Terminal } from "../../../../packages/tend/src/index"
import { realTimers } from "../runtime/timers"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { createTerminalRuntime, type TerminalSpawn } from "./terminal-runtime"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"

test("root disposal owns an unaccepted terminal until its real retirement finishes", async () => {
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("sessions"), timers: realTimers })
  const released = Promise.withResolvers<void>()
  let admission = true
  let living = true
  let retirements = 0
  const terminal: Terminal = {
    id: "owned",
    spawn: () => ({
      result: Promise.resolve("pending"),
      retire: () => {
        admission = false
        retirements += 1
        return released.promise.then(() => { living = false })
      },
    }),
    kill: async () => { living = false },
    alive: async () => living,
    attach: () => ({ argv: ["owned"] }),
  }
  try {
    const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
    expect(await owned.result).toBe("pending")
    let disposed = false
    const disposing = runtime.dispose().then(() => { disposed = true })
    await Bun.sleep(0)
    expect(admission).toBe(false)
    expect(retirements).toBe(1)
    expect(living).toBe(true)
    expect(disposed).toBe(false)
    released.resolve()
    await disposing
    expect(living).toBe(false)
    expect(retirements).toBe(1)
  } finally { released.resolve(); await terminalRuntime.stop(); await runtime.dispose() }
})

test.each(["accept", "refuse"] as const)("root disposal waits for a committing terminal's %s decision", async decision => {
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("sessions"), timers: realTimers })
  let living = true
  let retirements = 0
  const terminal: Terminal = {
    id: "committing",
    spawn: () => ({
      result: Promise.resolve("committing"),
      retire: async () => { retirements += 1; living = false },
    }),
    kill: async () => { living = false },
    alive: async () => living,
    attach: () => ({ argv: ["committing"] }),
  }
  const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
  owned.beginCommit(await owned.result)
  try {
    let disposed = false
    const disposing = runtime.dispose().then(() => { disposed = true })
    await Bun.sleep(0)
    expect(disposed).toBe(false)
    expect(living).toBe(true)
    expect(retirements).toBe(0)
    if (decision === "accept") owned.accept()
    else await owned.retire()
    await disposing
    expect(living).toBe(decision === "accept")
    expect(retirements).toBe(decision === "accept" ? 0 : 1)
  } finally { owned.accept(); await owned.retire(); await terminalRuntime.stop(); await runtime.dispose() }
})

test("a terminal that reenters root disposal during acquisition cannot escape custody", async () => {
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("services"), timers: realTimers })
  let disposing: Promise<void> | undefined
  let living = false
  const terminal: Terminal = {
    id: "reentrant-spawn",
    spawn: () => {
      disposing = runtime.dispose()
      living = true
      return { result: Promise.resolve("late-acquisition"), retire: async () => { living = false } }
    },
    kill: async () => { living = false },
    alive: async () => living,
    attach: () => ({ argv: ["reentrant-spawn"] }),
  }
  try {
    const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
    await disposing
    expect(living).toBe(false)
    expect(() => owned.beginCommit("late-acquisition")).toThrow("terminal adapter")
  } finally { await terminalRuntime.stop(); await runtime.dispose() }
})

test("explicit retirement closes foreign admission once even when its callback reenters retirement", async () => {
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("services"), timers: realTimers })
  const released = Promise.withResolvers<void>()
  let owned!: TerminalSpawn
  let reentered: Promise<void> | undefined
  let admission = true
  let retirements = 0
  const terminal: Terminal = {
    id: "reentrant-retirement",
    spawn: () => ({
      result: Promise.resolve("retiring"),
      retire: () => {
        admission = false
        retirements += 1
        reentered = owned.retire()
        return released.promise
      },
    }),
    kill: async () => {},
    alive: async () => admission,
    attach: () => ({ argv: ["reentrant-retirement"] }),
  }
  try {
    owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
    const retiring = owned.retire()
    expect(admission).toBe(false)
    expect(reentered).toBe(retiring)
    expect(owned.retire()).toBe(retiring)
    expect(retirements).toBe(1)
    released.resolve()
    await retiring
  } finally { released.resolve(); await terminalRuntime.stop(); await runtime.dispose() }
})

test("an identity revealed after bounded shutdown is reconciled without reopening custody admission", async () => {
  const runtime = createDaemonRuntime()
  const scheduled = new Set<() => void>()
  const terminalRuntime = createTerminalRuntime({
    launchEnvironment: TEST_LAUNCH_ENVIRONMENT,
    scope: runtime.scope("services"),
    timers: {
      setTimeout: callback => { scheduled.add(callback); return callback },
      clearTimeout: handle => { scheduled.delete(handle as () => void) },
    },
  })
  const result = Promise.withResolvers<string>()
  const retirement = Promise.withResolvers<void>()
  const killed = Promise.withResolvers<void>()
  let living = true
  const terminal: Terminal = {
    id: "late-identity",
    spawn: () => ({ result: result.promise, retire: () => retirement.promise }),
    kill: async id => { expect(id).toBe("revealed-after-stop"); living = false; killed.resolve() },
    alive: async () => living,
    attach: () => ({ argv: ["late-identity"] }),
  }
  try {
    const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
    const retiring = owned.retire()
    await Bun.sleep(0)
    expect(scheduled.size).toBe(1)
    ;[...scheduled][0]!()
    await retiring
    await runtime.dispose()
    expect(living).toBe(true)
    result.resolve("revealed-after-stop")
    await killed.promise
    expect(living).toBe(false)
    expect(() => terminalRuntime.start(terminal, { executable: "sh" }, () => {})).toThrow("terminal adapter")
  } finally {
    retirement.resolve()
    result.resolve("revealed-after-stop")
    await terminalRuntime.stop(); await runtime.dispose()
  }
})

test("repeated terminal ownership cycles release reservations and detach their drained scopes", async () => {
  const runtime = createDaemonRuntime()
  const owner = runtime.scope("services")
  const living = new Set<string>()
  let nextId = 0
  const terminal: Terminal = {
    id: "repeated",
    spawn: () => {
      const id = String(++nextId)
      living.add(id)
      return { result: Promise.resolve(id), retire: async () => { living.delete(id) } }
    },
    kill: async id => { living.delete(id) },
    alive: async id => living.has(id),
    attach: () => ({ argv: ["repeated"] }),
  }
  try {
    for (let cycle = 0; cycle < 20; cycle++) {
      const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: owner, timers: realTimers, orphanCleanupCapacity: 1 })
      try {
        for (let operation = 0; operation < 10; operation++) {
          const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
          const id = await owned.result
          if (operation % 2 === 0) { owned.beginCommit(id); owned.accept() }
          else await owned.retire()
        }
      } finally { await terminalRuntime.stop() }
      expect(owner.activeChildren).toBe(0)
      expect(living.size).toBe((cycle + 1) * 5)
    }
    await runtime.dispose()
    expect(living.size).toBe(100)
  } finally { await runtime.dispose() }
})

test("an ordinary stop that shutdown overtakes cuts the adapter calls still waiting at the owner stop bound", async () => {
  const clock = testClock({ startsAt: 0 })
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("sessions"), timers: clock.timers })
  const unanswered = Promise.withResolvers<boolean>()
  const call = terminalRuntime.call(() => unanswered.promise)
  void call.catch(() => undefined)
  const stopping = terminalRuntime.stop()
  void stopping.catch(() => undefined)
  await clock.whenPending(pending => pending.length > 0)
  expect(clock.pending()).not.toContain(OWNER_STOP_BOUND_MS)
  const disposing = runtime.dispose()
  void disposing.catch(() => undefined)
  await clock.whenPending(pending => pending.includes(OWNER_STOP_BOUND_MS))
  await clock.advance(OWNER_STOP_BOUND_MS)
  await expect(call).rejects.toThrow(`within ${OWNER_STOP_BOUND_MS} ms of the daemon's shutdown`)
  unanswered.resolve(false)
  await stopping
  await disposing
})

test("a terminal starts in the daemon's launch environment", async () => {
  const runtime = createDaemonRuntime()
  const terminalRuntime = createTerminalRuntime({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, scope: runtime.scope("sessions"), timers: realTimers })
  const environments: Readonly<Record<string, string>>[] = []
  const terminal: Terminal = {
    id: "launch-environment",
    spawn: (_launch, environment) => {
      environments.push(environment)
      return { result: Promise.resolve("started"), retire: async () => {} }
    },
    kill: async () => {},
    alive: async () => true,
    attach: () => ({ argv: ["launch-environment"] }),
  }
  const owned = terminalRuntime.start(terminal, { executable: "sh" }, await terminalRuntime.reserve())
  try {
    owned.beginCommit(await owned.result)
    owned.accept()
    expect(environments).toEqual([TEST_LAUNCH_ENVIRONMENT.variables()])
  } finally { await terminalRuntime.stop(); await runtime.dispose() }
})
