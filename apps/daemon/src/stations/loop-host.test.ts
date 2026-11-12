import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { STATION_CLOSURE } from "../sessions/session-mail"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { NOT_STAGGERED } from "./first-passes"
import { loopPassDeadlineMs, startLoopHost, type LoopHost } from "./loop-host"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import type { StationRecord, StateDocument } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { stateDocumentOf } from "../test-support/documents"
import { makeTendHandle } from "../sessions/tend-handle"
import { passStops, StoppedPassError } from "./pass-handle"
import type { StationProps, Tend } from "../../../../packages/tend/src/index"

let runtime: DaemonRuntime
const temporaryDirectories: string[] = []
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(async () => {
  try {
    await runtime.dispose()
  } finally {
    await Promise.all(temporaryDirectories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
  }
})

const bareStation = (id: string): Omit<StationRecord, "sessions"> => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
})

type Scheduled = { callback: () => void; delayMs: number; cleared: boolean }

const fakeTimers = (everyMs = 30_000) => {
  const scheduled: Scheduled[] = []
  return {
    scheduled,
    timers: {
      setTimeout: (callback: () => void, delayMs: number) => {
        const entry: Scheduled = { callback, delayMs, cleared: false }
        if (delayMs !== loopPassDeadlineMs(everyMs)) scheduled.push(entry)
        return entry
      },
      clearTimeout: (handle: unknown) => {
        if (handle) (handle as Scheduled).cleared = true
      },
    },
  }
}

const openLoopWorld = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-loop-"))
  temporaryDirectories.push(directory)
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => stateDocumentOf({
    ...document,
    stations: [{ ...bareStation("c"), sessions: [] }],
  }))
  const handle = makeTendHandle({ running: STATION_CLOSURE, stationId: "c", writer })
  const props = (): Omit<StationProps, "signal"> => ({ machine: "local", id: "c", title: "c", sessions: [], requests: [], asked: [], fallback: null })
  return { writer, handle, props }
}

const conditionsOf = (writer: StateWriter) =>
  writer.current().stations[0]?.conditions ?? []

const fireNext = async (
  scheduled: Scheduled[],
  host: LoopHost,
  from: number,
): Promise<number> => {
  const index = scheduled.findIndex(
    (entry, at) => at >= from && !entry.cleared,
  )
  if (index === -1) throw new Error("nothing scheduled to fire")
  scheduled[index].callback()
  await host.settled()
  return index + 1
}

describe("startLoopHost", () => {
  test("a deferred first turn is inert when root shutdown has already closed admission", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let release!: () => void
    runtime.own(() => new Promise<void>(resolve => { release = resolve }))
    let runs = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), timers: testClock({ startsAt: 0 }).timers, scope: runtime.scope("hosting"), stationId: "c", everyMs: 100,
      run: () => { runs++ }, handle, writer, stationProps: props, deferFirstRun: true,
    })
    const disposal = runtime.dispose()
    expect(() => host.start()).not.toThrow()
    await host.settled()
    expect(runs).toBe(0)
    release()
    await disposal
    await writer.close()
  })
  test("a deferred host schedules its first turn only when publication releases it", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let runs = 0
    const { timers, scheduled } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {
        runs += 1
      },
      handle,
      writer,
      stationProps: props,
      timers,
      deferFirstRun: true,
    })

    expect(runs).toBe(0)
    expect(scheduled).toEqual([])
    host.start()
    expect(scheduled.map((entry) => entry.delayMs)).toEqual([0])
    await fireNext(scheduled, host, 0)
    expect(runs).toBe(1)
    await host.stop()
    await writer.close()
  })

  test("a deferred scheduler throw is narrated and retried without escaping start", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const { timers: backingTimers, scheduled } = fakeTimers()
    let scheduleAttempts = 0
    let runs = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 1,
      run: async () => {
        runs += 1
      },
      handle,
      writer,
      stationProps: props,
      timers: {
        ...backingTimers,
        setTimeout: (callback, delayMs) => {
          scheduleAttempts += 1
          if (scheduleAttempts <= 2) throw new Error("timer schedule failed")
          return backingTimers.setTimeout(callback, delayMs)
        },
      },
      deferFirstRun: true,
    })

    expect(() => host.start()).not.toThrow()
    await host.settled()
    expect(conditionsOf(writer)).toEqual([
      { kind: "loop-failing", detail: "timer schedule failed" },
    ])
    for (let attempt = 0; attempt < 50 && scheduled.length === 0; attempt += 1) {
      await Bun.sleep(2)
    }
    expect(scheduleAttempts).toBe(3)
    expect(scheduled.map((entry) => entry.delayMs)).toEqual([0])

    scheduled[0]!.callback()
    await host.settled()
    expect(runs).toBe(1)
    expect(conditionsOf(writer)).toEqual([])
    await host.stop()
    await writer.close()
  })

  test("stop cancels scheduler recovery without a retry spin", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let scheduleAttempts = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 1,
      run: async () => {},
      handle,
      writer,
      stationProps: props,
      timers: {
        setTimeout: () => {
          scheduleAttempts += 1
          throw new Error("timer schedule failed")
        },
        clearTimeout: () => {},
      },
      deferFirstRun: true,
    })

    host.start()
    await host.settled()
    expect(scheduleAttempts).toBe(1)
    await host.stop()
    await Bun.sleep(10)
    expect(scheduleAttempts).toBe(1)
    await writer.close()
  })

  test("the first run fires at activation", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let runs = 0
    const { timers } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend: Tend) => {
        runs += 1
        await tend.draw({ pass: runs })
      },
      handle,
      writer,
      stationProps: props,
      timers,
    })
    await host.settled()
    expect(runs).toBe(1)
    expect(writer.current().stations[0].draw).toEqual({ pass: 1 })
    await host.stop()
    await writer.close()
  })

  test("a completed run schedules the next one `every` later — never before completion", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let runs = 0
    const { timers, scheduled } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {
        runs += 1
      },
      handle,
      writer,
      stationProps: props,
      timers,
    })
    expect(scheduled.length).toBe(0)
    await host.settled()
    expect(scheduled.length).toBe(1)
    expect(scheduled[0].delayMs).toBe(30_000)
    await fireNext(scheduled, host, 0)
    expect(runs).toBe(2)
    expect(scheduled.length).toBe(2)
    await host.stop()
    await writer.close()
  })

  test("a failure wears the frame and doubles the wait; success clears and resets", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let shouldFail = true
    const { timers, scheduled } = fakeTimers()
    const reported: string[] = []
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {
        if (shouldFail) throw new Error("poll: gh timeout\nlong stack trace")
      },
      handle,
      writer,
      stationProps: props,
      timers,
      report: (message, detail) => { reported.push(`${message} ${(detail as Error).message.split("\n")[0]}`) },
    })
    await host.settled()
    expect(conditionsOf(writer)).toEqual([
      { kind: "loop-failing", detail: "poll: gh timeout" },
    ])
    expect(reported).toEqual(["[tend] the c loop failed: poll: gh timeout"])
    expect(scheduled[0].delayMs).toBe(60_000)

    let cursor = await fireNext(scheduled, host, 0)
    expect(scheduled[cursor].delayMs).toBe(120_000)
    cursor = await fireNext(scheduled, host, cursor)
    expect(scheduled[cursor].delayMs).toBe(240_000)
    cursor = await fireNext(scheduled, host, cursor)
    expect(scheduled[cursor].delayMs).toBe(300_000)

    shouldFail = false
    cursor = await fireNext(scheduled, host, cursor)
    expect(conditionsOf(writer)).toEqual([])
    expect(scheduled[cursor].delayMs).toBe(30_000)
    await host.stop()
    await writer.close()
  })

  test("an every above the five-minute cap is its own cap", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const { timers, scheduled } = fakeTimers(600_000)
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 600_000,
      run: async () => {
        throw new Error("no")
      },
      handle,
      writer,
      stationProps: props,
      timers,
    })
    await host.settled()
    expect(scheduled[0].delayMs).toBe(600_000)
    await host.stop()
    await writer.close()
  })

  test("stop cancels the pending run and an in-flight completion schedules nothing", async () => {
    const { writer, handle, props } = await openLoopWorld()
    let release: (() => void) | undefined
    const { timers, scheduled } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: () =>
        new Promise<void>((resolve) => {
          release = resolve
        }),
      handle,
      writer,
      stationProps: props,
      timers,
    })
    const drained = host.stop()
    release?.()
    await drained
    expect(scheduled.filter((entry) => !entry.cleared)).toEqual([])
    await writer.close()
  })

  test("stop aborts the running pass's signal, so a pass that honours it ends the stop at once", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const running = Promise.withResolvers<AbortSignal>()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: (_tend, ctx) => new Promise<void>((_resolve, reject) => {
        running.resolve(ctx.signal)
        ctx.signal.addEventListener("abort", () => reject(ctx.signal.reason))
      }),
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
    })
    const signal = await running.promise
    expect(signal.aborted).toBe(false)

    await host.stop()

    expect(signal.aborted).toBe(true)
    expect(conditionsOf(writer)).toEqual([])
    await writer.close()
  })

  test("a pass that ignores its signal during shutdown is let go at the owner stop bound as a shutdown note, not an error, and the shutdown stays clean", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const noted: string[] = []
    const stopping = createDaemonRuntime({ note: (message) => { noted.push(message) } })
    const logged: [string, unknown][] = []
    startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: stopping.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: () => new Promise<never>(() => {}),
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message, detail) => { logged.push([message, detail]) },
    })
    let settled = false
    const drained = stopping.dispose().then(() => { settled = true })
    await clock.whenPending((pending) => pending.includes(OWNER_STOP_BOUND_MS))
    await clock.advance(OWNER_STOP_BOUND_MS - 1)
    await Bun.sleep(0)
    expect(settled).toBe(false)
    expect(logged).toEqual([])

    await clock.advance(1)
    await drained
    expect(logged).toEqual([])
    expect(noted).toEqual(["[tend] shutdown let go of the c loop pass after 1 s."])
    await writer.close()
  })

  test("a pass that ignores its signal while the daemon runs is let go at the owner stop bound and logged as an error by station", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const noted: string[] = []
    const running = createDaemonRuntime({ note: (message) => { noted.push(message) } })
    const logged: [string, unknown][] = []
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: running.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: () => new Promise<never>(() => {}),
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message, detail) => { logged.push([message, detail]) },
    })
    const stopped = host.stop()
    await clock.whenPending((pending) => pending.includes(OWNER_STOP_BOUND_MS))
    await clock.advance(OWNER_STOP_BOUND_MS)
    await stopped
    expect(noted).toEqual([])
    expect(logged.map(([message, detail]) => `${message} ${String(detail)}`)).toEqual([
      `[tend] a loop pass ignored its stop signal and was let go: ForeignWorkUnjoinedError: The c loop run did not end within ${OWNER_STOP_BOUND_MS} ms of its cancellation.`,
    ])
    await running.dispose()
    await writer.close()
  })

  test("a pass past its deadline is reported once, wears the loop frame, has its signal aborted, and the next pass waits for it to end", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const logged: string[] = []
    const signals: AbortSignal[] = []
    let finish!: () => void
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: (_tend, ctx) => {
        signals.push(ctx.signal)
        return signals.length === 1 ? new Promise<void>((resolve) => { finish = resolve }) : undefined
      },
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message) => { logged.push(message) },
    })
    const deadline = loopPassDeadlineMs(30_000)
    expect(deadline).toBe(10 * 60_000)
    await clock.whenPending((pending) => pending.includes(deadline))
    await clock.advance(deadline - 1)
    expect(signals[0]?.aborted).toBe(false)
    expect(logged).toEqual([])

    const aborted = new Promise((resolve) => signals[0]?.addEventListener("abort", resolve))
    await clock.advance(1)
    await aborted
    expect(logged).toEqual(["[tend] the c loop pass has run for 10 minutes; its signal was aborted."])
    expect(conditionsOf(writer)).toEqual([
      { kind: "loop-failing", detail: "The loop pass ran past 10 minutes and was asked to stop." },
    ])
    expect(signals).toHaveLength(1)

    finish()
    await host.settled()
    expect(conditionsOf(writer)).toEqual([])
    await clock.advance(30_000)
    await host.settled()
    expect(signals).toHaveLength(2)
    expect(logged).toHaveLength(1)
    await host.stop()
    await writer.close()
  })

  test("a pass that ignores its aborted signal is let go one more deadline later, and the next pass starts after the failure wait", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const logged: string[] = []
    let runs = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: () => {
        runs += 1
        return runs === 1 ? new Promise<never>(() => {}) : undefined
      },
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message) => { logged.push(message) },
    })
    const deadline = loopPassDeadlineMs(30_000)
    await clock.whenPending((pending) => pending.includes(deadline))
    await clock.advance(deadline)
    await clock.whenPending((pending) => pending.includes(deadline))
    await clock.advance(deadline)
    await host.settled()
    expect(logged).toEqual([
      "[tend] the c loop pass has run for 10 minutes; its signal was aborted.",
      "[tend] the c loop pass ignored its aborted signal for 10 minutes and was let go; the next pass starts.",
    ])
    expect(conditionsOf(writer)).toEqual([
      { kind: "loop-failing", detail: "The loop pass ran past 20 minutes and was let go." },
    ])
    expect(runs).toBe(1)
    await clock.advance(60_000)
    await host.settled()
    expect(runs).toBe(2)
    expect(conditionsOf(writer)).toEqual([])
    await host.stop()
    await writer.close()
  })

  test("other conditions on the station survive the loop's narration", async () => {
    const { writer, handle, props } = await openLoopWorld()
    await writer.write((document) => ({
      ...document,
      stations: [
        {
          ...document.stations[0],
          conditions: [{ kind: "duplicate-id", detail: "a and b" }],
        },
      ],
    }))
    let shouldFail = true
    const { timers, scheduled } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {
        if (shouldFail) throw new Error("no")
      },
      handle,
      writer,
      stationProps: props,
      timers,
    })
    await host.settled()
    expect(conditionsOf(writer)).toEqual([
      { kind: "duplicate-id", detail: "a and b" },
      { kind: "loop-failing", detail: "no" },
    ])
    shouldFail = false
    await fireNext(scheduled, host, 0)
    expect(conditionsOf(writer)).toEqual([
      { kind: "duplicate-id", detail: "a and b" },
    ])
    await host.stop()
    await writer.close()
  })

  test("a healthy pass writes no snapshot churn — the revision stands still", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const { timers, scheduled } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {},
      handle,
      writer,
      stationProps: props,
      timers,
    })
    await host.settled()
    const after = writer.current().revision
    await fireNext(scheduled, host, 0)
    expect(writer.current().revision).toBe(after)
    await host.stop()
    await writer.close()
  })

  test.each(["run", "scheduler"])("stop joins queued %s failure narration and fences its commit", async (failureAt) => {
    const { writer, handle, props } = await openLoopWorld()
    let releaseWrite!: () => void
    let narrationEntered!: () => void
    const entered = new Promise<void>((resolve) => {
      narrationEntered = resolve
    })
    const block = (
      commit: () => Promise<StateDocument>,
    ): Promise<StateDocument> => {
      narrationEntered()
      return new Promise((resolve, reject) => {
        releaseWrite = () => {
          commit().then(resolve, reject)
        }
      })
    }
    const blockedWriter: StateWriter = {
      ...writer,
      write: (update) => block(() => writer.write(update)),
      writeIfChanged: (update) =>
        block(() => writer.writeIfChanged(update)),
    }
    const { timers } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async () => {
        if (failureAt === "run") throw new Error("obsolete failure")
      },
      handle,
      writer: blockedWriter,
      stationProps: props,
      timers: failureAt === "run" ? timers : {
        ...timers,
        setTimeout: (callback: () => void, delayMs: number) => {
          if (delayMs === OWNER_STOP_BOUND_MS || delayMs === loopPassDeadlineMs(30_000)) return timers.setTimeout(callback, delayMs)
          throw new Error("scheduler failed")
        },
      },
    })

    await entered
    let stopped = false
    const stopping = host.stop().then(() => { stopped = true })
    await Bun.sleep(0)
    expect(stopped).toBe(false)
    releaseWrite()
    await stopping

    expect(conditionsOf(writer)).toEqual([])
    await writer.close()
  })

  test("the run receives the handle and fresh props", async () => {
    const { writer, handle } = await openLoopWorld()
    let seen: StationProps | undefined
    const { timers } = fakeTimers()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (_tend: Tend, ctx: StationProps) => {
        seen = ctx
      },
      handle,
      writer,
      stationProps: () => ({
        machine: "local",
        id: "c",
        title: "C",
        sessions: [{ machine: "local", id: "s", callsign: "called-s", identityRevision: 0, displayName: "S", alive: true, asks: [] }],
        requests: [],
        asked: [],
        fallback: null,
      }),
      timers,
    })
    await host.settled()
    expect(seen).toEqual({
      machine: "local",
      id: "c",
      title: "C",
      sessions: [{ machine: "local", id: "s", callsign: "called-s", identityRevision: 0, displayName: "S", alive: true, asks: [] }],
      requests: [],
      asked: [],
      fallback: null,
      signal: expect.any(AbortSignal),
    })
    expect(seen?.signal.aborted).toBe(false)
    await host.stop()
    await writer.close()
  })
  const answeringOnly = (handle: Tend, messages: Tend["sessions"]["messages"]): Tend =>
    ({ ...handle, sessions: { ...handle.sessions, messages } })

  test("a pass awaiting a Tend call that never answers ends within the stop bound when the loop stops", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const logged: string[] = []
    const calling = Promise.withResolvers<void>()
    let failure: unknown
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend) => {
        try {
          await tend.sessions.messages()
        } catch (error) {
          failure = error
          throw error
        }
      },
      handle: answeringOnly(handle, () => {
        calling.resolve()
        return new Promise<never>(() => {})
      }),
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message) => { logged.push(message) },
    })
    await calling.promise
    let stopped = false
    const stopping = host.stop().then(() => { stopped = true })
    for (let turn = 0; turn < 10 && !stopped; turn += 1) await Bun.sleep(0)
    expect(stopped).toBe(true)
    await stopping
    expect(logged).toEqual([])
    expect((failure as Error).message).toBe("The c loop pass was stopped, so it no longer waits on this Tend call; a call already sent may still finish where it runs.")
    await writer.close()
  })

  test("a pass past its deadline ends at its pending Tend call instead of being let go a deadline later", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const logged: string[] = []
    let runs = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend) => {
        runs += 1
        if (runs === 1) await tend.sessions.messages()
      },
      handle: answeringOnly(handle, () => new Promise<never>(() => {})),
      writer,
      stationProps: props,
      timers: clock.timers,
      report: (message) => { logged.push(message) },
    })
    const deadline = loopPassDeadlineMs(30_000)
    await clock.whenPending((pending) => pending.includes(deadline))
    await clock.advance(deadline)
    await host.settled()
    expect(logged).toEqual([
      "[tend] the c loop pass has run for 10 minutes; its signal was aborted.",
      "[tend] the c loop failed:",
    ])
    expect(runs).toBe(1)
    await clock.advance(60_000)
    await host.settled()
    expect(runs).toBe(2)
    expect(conditionsOf(writer)).toEqual([])
    await host.stop()
    await writer.close()
  })

  test("a pass let go while blocked in its own work has every later Tend call refused", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const ownWork = Promise.withResolvers<void>()
    const later = Promise.withResolvers<unknown>()
    let reached = 0
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend) => {
        await ownWork.promise
        try {
          await tend.sessions.messages()
          later.resolve(null)
        } catch (error) {
          later.resolve(error)
        }
      },
      handle: answeringOnly(handle, async () => {
        reached += 1
        return { messages: [] } as unknown as Awaited<ReturnType<Tend["sessions"]["messages"]>>
      }),
      writer,
      stationProps: props,
      timers: clock.timers,
      report: () => {},
    })
    const stopped = host.stop()
    await clock.whenPending((pending) => pending.includes(OWNER_STOP_BOUND_MS))
    await clock.advance(OWNER_STOP_BOUND_MS)
    await stopped
    ownWork.resolve()
    expect(((await later.promise) as Error).message).toBe("The c loop pass was stopped; its Tend handle refuses every further call.")
    expect(reached).toBe(0)
    await writer.close()
  })

  test("a pass that is not stopped makes its Tend calls normally", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const { timers } = fakeTimers()
    const answer = { messages: [] } as unknown as Awaited<ReturnType<Tend["sessions"]["messages"]>>
    let seen: unknown
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, stops: passStops(), scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend) => {
        seen = await tend.sessions.messages()
        expect(typeof tend.sessions.messages).toBe("function")
        expect(tend.settings).toEqual(handle.settings)
      },
      handle: answeringOnly(handle, async () => answer),
      writer,
      stationProps: props,
      timers,
    })
    await host.settled()
    expect(seen).toBe(answer)
    expect(conditionsOf(writer)).toEqual([])
    await host.stop()
    await writer.close()
  })
  test("a pass that fires a Tend call without awaiting it raises no unhandled rejection when it is stopped", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const calling = Promise.withResolvers<void>()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (tend, ctx) => {
        void tend.sessions.messages()
        await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve, { once: true }))
      },
      handle: answeringOnly(handle, () => {
        calling.resolve()
        return new Promise<never>(() => {})
      }),
      writer,
      stationProps: props,
      timers: clock.timers,
      stops: passStops(),
    })
    await calling.promise
    await host.stop()
    for (let turn = 0; turn < 5; turn += 1) await Bun.sleep(0)
    await writer.close()
  })

  test("a stopped pass's abort reason, and errors caused by it, are known as that station's stop; other reasons are not", async () => {
    const { writer, handle, props } = await openLoopWorld()
    const clock = testClock({ startsAt: 0 })
    const stops = passStops()
    const running = Promise.withResolvers<AbortSignal>()
    const host = startLoopHost({ firstPasses: NOT_STAGGERED, scope: runtime.scope("hosting"),
      stationId: "c",
      everyMs: 30_000,
      run: async (_tend, ctx) => {
        running.resolve(ctx.signal)
        await new Promise((resolve) => ctx.signal.addEventListener("abort", resolve, { once: true }))
      },
      handle,
      writer,
      stationProps: props,
      timers: clock.timers,
      stops,
    })
    const signal = await running.promise
    expect(stops.stationOf(signal.reason)).toBeUndefined()
    await host.stop()
    expect(signal.aborted).toBe(true)
    expect(stops.stationOf(signal.reason)).toBe("c")
    expect(stops.stationOf(new Error("the pass was stopped while it waited on the pass", { cause: signal.reason }))).toBe("c")
    expect(stops.stationOf(new StoppedPassError("The c loop pass was stopped.", "c", signal.reason))).toBe("c")
    expect(stops.stationOf(new DOMException("The operation was aborted.", "AbortError"))).toBeUndefined()
    expect(stops.stationOf(new Error("unrelated"))).toBeUndefined()
    expect(stops.stationOf("injected fatal rejection")).toBeUndefined()
    await writer.close()
  })
})
