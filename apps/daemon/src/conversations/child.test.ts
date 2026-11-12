import { testClock, type TestClock } from "../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { Clock, Duration, Effect, Fiber } from "effect"
import { rmSync } from "node:fs"
import { join } from "node:path"

import { CHILD_STOP_BOUNDS, clockOf, drainedExit, ProgramRefusal, spawnChild, type ChildSpawn, type NdjsonChild } from "./child"
import { ReplayRefusal } from "./fanout"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { ForeignWorkUnjoinedError } from "../runtime/foreign-work"
import { OWNER_STOP_BOUND_MS } from "../runtime/shutdown-budget"
import { driven, manualTimers } from "./test-support/manual-timers"
import { collector } from "./test-support/waits"
import { watchLongestStretch } from "./test-support/main-thread-stretch"
import { alive } from "./test-support/detached-group"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const fixture = new URL("./test-support/ndjson-lifecycle-child.ts", import.meta.url).pathname

let defaultClock: TestClock
let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime(); defaultClock = testClock({ startsAt: 0 }) })

const directories: string[] = []
const fixtureDirectory = (prefix: string) => {
  const directory = temporary.createSync(prefix)
  directories.push(directory)
  return directory
}
const children: NdjsonChild[] = []
const commandFor = (directory: string, ...extra: string[]): ChildSpawn =>
  ({ executable: process.execPath, args: [fixture, "--control-directory", directory, ...extra] })
const actualChild = (input: ChildSpawn) => Bun.spawn([input.executable, ...input.args], {
  cwd: input.cwd, env: input.env, stdin: "pipe", stdout: "pipe", stderr: "pipe",
})
const flatten = (error: unknown): unknown[] => error instanceof AggregateError ? error.errors.flatMap(flatten) : [error]
const gone = async (pid: number) => !alive(pid)

const frameCollector = (child: NdjsonChild) => collector<unknown>(listener => child.frames(listener), "frame")
const pongOf = (id: string) => (frame: unknown) => (frame as { pong?: string }).pong === id
const readyFrames = async (child: NdjsonChild) => {
  const frames = frameCollector(child)
  child.write({ ping: "ready" })
  await frames.next(pongOf("ready"))
  return frames
}

const strays: number[] = []
afterEach(async () => {
  for (const pid of strays.splice(0)) { if (alive(pid)) process.kill(pid, 9) }
  for (const child of children.splice(0)) await child.close()
  await runtime.dispose()
  for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true })
})

describe("the child owner's clock", () => {
  test("sleeps, schedules and the time itself all run on the injected seam", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const effectClock = clockOf(clock.timers, clock.now)
    const program = Effect.withClock(effectClock)(Effect.gen(function* () {
      const before = yield* Clock.currentTimeMillis
      const [elapsed] = yield* Effect.timed(Effect.sleep("250 millis"))
      const after = yield* Clock.currentTimeMillis
      return { before, after, elapsed: Duration.toMillis(elapsed) }
    }))
    const fiber = Effect.runFork(program)
    const result = Effect.runPromise(Fiber.join(fiber))
    await clock.whenPending(pending => pending.length > 0)
    expect(clock.pending()).toEqual([250])
    await clock.advance(250)
    expect(await result).toEqual({ before: 0, after: 250, elapsed: 250 })
    expect(clockOf(clock.timers, clock.now).unsafeCurrentTimeMillis()).toBe(250)
  })
})

describe("the ndjson child owner", () => {
  test("frames are fanned out in order, replay whole to the first subscriber, and survive a throwing listener", async () => {
    const encoder = new TextEncoder()
    const lines = [{ pong: "one" }, { said: "two" }, { pong: "three" }].map(frame => `${JSON.stringify(frame)}\n`)
    const held = Promise.withResolvers<void>()
    const exit = Promise.withResolvers<number>()
    const child = await spawnChild({ executable: "unused", args: [] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"),
      spawn: () => ({
        stdout: new ReadableStream<Uint8Array>({ pull(controller) {
          const line = lines.shift()
          if (line === undefined) held.resolve()
          else controller.enqueue(encoder.encode(line))
        } }, { highWaterMark: 0 }),
        stderr: new ReadableStream<Uint8Array>({ start(controller) { controller.close() } }),
        stdin: { write: (chunk: unknown) => String(chunk).length, flush: () => 0, end: () => 0 },
        kill: () => { exit.resolve(0) },
        exited: exit.promise,
      }),
    })
    children.push(child)
    await held.promise
    const replayed: unknown[] = []
    const dispose = child.frames(frame => replayed.push(frame))
    dispose()
    expect(replayed).toEqual([{ pong: "one" }, { said: "two" }, { pong: "three" }])
    const live = await spawnChild(commandFor(fixtureDirectory("tend-child-listeners-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services") })
    children.push(live)
    const good: unknown[] = []
    live.frames(() => { throw new Error("listener bug") })
    live.frames(frame => good.push(frame))
    live.write({ ping: "four" })
    const events = frameCollector(live)
    await events.next(pongOf("four"))
    expect(good).toEqual([{ pong: "four" }])
  })

  test("a raw replay over a thousand frames arrives whole and in order to the first subscriber", async () => {
    const child = await spawnChild({ executable: process.execPath, args: ["-e", `for (let i = 0; i < 5000; i += 1) console.log(JSON.stringify({ pong: String(i) })); console.log(JSON.stringify({ done: true })); process.stdin.resume()`] }, { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services") })
    children.push(child)
    const seen: { pong?: string; done?: boolean }[] = []
    const whole = Promise.withResolvers<void>()
    child.frames(frame => {
      seen.push(frame as { pong?: string; done?: boolean })
      if (seen.length === 5_001) whole.resolve()
    })
    await whole.promise
    expect(seen.slice(0, 5_000).map(frame => frame.pong)).toEqual(Array.from({ length: 5_000 }, (_, index) => String(index)))
    expect(seen[5_000]).toEqual({ done: true })
    await child.close()
  })

  test("a raw replay over its budget refuses rather than truncating: the first subscriber gets the refusal and the child is retired", async () => {
    const reports: [string, unknown][] = []
    const child = await spawnChild({ executable: process.execPath, args: ["-e", `[0, 1, 2].forEach(i => console.log(JSON.stringify({ pong: String(i) }))); process.stdin.resume()`] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"), replayBudget: { maxItems: 2 }, report: (message, error) => reports.push([message, error]),
    })
    children.push(child)
    await child.exited
    let caught: unknown
    try { child.frames(() => {}) } catch (error) { caught = error }
    expect(caught).toBeInstanceOf(ReplayRefusal)
    expect((caught as ReplayRefusal).limit).toBe("items")
    expect((caught as ReplayRefusal).message).toContain("2-item bound")
    expect(reports.some(([message]) => message.includes("2-item bound"))).toBe(true)
    await child.closed
  })

  test("natural exit drains final LF-only and unterminated bytes before `ended`, and `closed` follows", async () => {
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-final-lines-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services") })
    children.push(child)
    const frames: unknown[] = []
    child.frames(frame => frames.push(frame))
    child.write({ do: "framing" })
    const order: string[] = []
    void child.exited.then(() => { order.push("exited") })
    void child.ended.then(() => { order.push("ended") })
    const exit = await child.ended
    expect(exit.code).toBe(0)
    expect(frames).toEqual([{ line: "first second third" }, { last: "unterminated" }])
    await child.closed
    expect(order).toEqual(["exited", "ended"])
    expect(child.write({ ping: "late" })).toBeUndefined()
  })

  test("a corrupt oversized line retires its child, says so in the stderr tail, and releases both readers", async () => {
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-overflow-")), { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"), spawn: input => processChild = actualChild(input),
    })
    children.push(child)
    child.write({ do: "overflow" })
    expect((await child.exited).stderrTail).toContain("exceeded 32 MiB")
    await child.closed
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("a 24 MB line read in 64 KB chunks never holds the main thread for 200 ms", async () => {
    const chunk = 64 * 1024
    const text = JSON.stringify({ history: "x".repeat(24 * 1024 * 1024) }) + "\n"
    const bytes = new TextEncoder().encode(text)
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-long-line-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), spawn: input => {
      const processChild = actualChild(input)
      const stdout = new ReadableStream<Uint8Array>({
        start(controller) {
          for (let at = 0; at < bytes.length; at += chunk) controller.enqueue(bytes.subarray(at, at + chunk))
        },
      })
      return { stdout, stderr: processChild.stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal) }
    } })
    children.push(child)
    const stretch = watchLongestStretch()
    const frame = await new Promise<unknown>(resolve => { const stop = child.frames(received => { stop(); resolve(received) }) })
    await Bun.sleep(20)
    const longest = stretch.stop()
    expect((frame as { history: string }).history).toHaveLength(24 * 1024 * 1024)
    expect(longest).toBeLessThan(200)
  })

  test("death settles everything: the exit carries its code, and `ended` the last of stderr", async () => {
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-death-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services") })
    children.push(child)
    child.write({ do: "exit" })
    const exit = await child.exited
    expect(exit.code).toBe(3)
    const ended = await child.ended
    expect(ended.code).toBe(3)
    expect(ended.stderrTail).toContain("fixture exit")
    await child.closed
  })

  test("`ended` reads the tail again: last words still in the pipe when the exit was observed are not lost", async () => {
    const gate = Promise.withResolvers<void>()
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-last-words-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), spawn: input => {
      processChild = actualChild(input)
      const reader = processChild.stderr.getReader()
      const stderr = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await gate.promise
          const next = await reader.read()
          if (next.done) { reader.releaseLock(); controller.close() }
          else controller.enqueue(next.value)
        },
        async cancel() { await reader.cancel(); reader.releaseLock() },
      }, { highWaterMark: 0 })
      return { stdout: processChild.stdout, stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal) }
    } })
    children.push(child)
    child.write({ do: "exit" })
    const observed = await child.exited
    expect(observed).toEqual({ code: 3, stderrTail: "" })
    gate.resolve()
    expect(await child.ended).toEqual({ code: 3, stderrTail: "fixture exit\n" })
    await child.closed
    expect(processChild.stderr.locked).toBe(false)
  })

  test("the drained exit is the last words when the readers finish, and the snapshot when they cannot within the bound", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const gate = Promise.withResolvers<void>()
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-drained-exit-")), { timers: defaultClock.timers, now: defaultClock.now, scope: runtime.scope("services"), spawn: input => {
      processChild = actualChild(input)
      const reader = processChild.stderr.getReader()
      const stderr = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await gate.promise
          const next = await reader.read()
          if (next.done) { reader.releaseLock(); controller.close() }
          else controller.enqueue(next.value)
        },
        async cancel() { await reader.cancel(); reader.releaseLock() },
      }, { highWaterMark: 0 })
      return { stdout: processChild.stdout, stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal) }
    } })
    children.push(child)
    child.write({ do: "exit" })
    const observed = await child.exited
    const bounded = drainedExit(child, observed, { timers: clock.timers, drainBoundMs: 5_000 })
    await clock.whenPending(pending => pending.length > 0)
    expect(clock.pending()).toEqual([5_000])
    await clock.advance(5_000)
    expect(await bounded).toBe(observed)
    const drained = drainedExit(child, observed, { timers: clock.timers, drainBoundMs: 5_000 })
    gate.resolve()
    expect(await drained).toEqual({ code: 3, stderrTail: "fixture exit\n" })
    expect(clock.pending()).toEqual([])
    await child.closed
  })

  test("a write that finds the pipe already broken is the child's death, not a failure of its own", async () => {
    const gate = Promise.withResolvers<void>()
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild({ executable: process.execPath, args: ["-e", "process.stderr.write('gone'); process.exit(5)"] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"), spawn: input => {
        processChild = actualChild(input)
        return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin, kill: signal => processChild.kill(signal),
          exited: gate.promise.then(() => processChild.exited) }
      },
    })
    children.push(child)
    await processChild.exited
    expect(child.write({ ping: "into the void" })).toBeUndefined()
    gate.resolve()
    expect((await child.ended)).toEqual({ code: 5, stderrTail: "gone" })
    await child.closed
  })

  test("a program that cannot start refuses with the system's sentence", async () => {
    const owner = runtime.scope("services")
    await expect(spawnChild({ executable: join(fixtureDirectory("tend-child-missing-"), "no-such-program"), args: [] }, { timers: defaultClock.timers, now: defaultClock.now, scope: owner }))
      .rejects.toBeInstanceOf(ProgramRefusal)
    expect(owner.activeChildren).toBe(0)
  })

  test("an ordinary stop gives the program its full grace before SIGKILL, so it can save its session", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const directory = fixtureDirectory("tend-child-escalation-")
    const child = await spawnChild(commandFor(directory, "--ignore-term"), { scope: runtime.scope("services"), timers: clock.timers, now: clock.now })
    children.push(child)
    const frames = await readyFrames(child)
    const pid = Number(await Bun.file(join(directory, "pid")).text())
    child.kill()
    await frames.next(frame => (frame as { term?: string }).term === "received")
    expect(await Bun.file(join(directory, "term")).text()).toBe("received")
    await clock.whenPending(pending => pending.length > 0)
    expect(alive(pid)).toBe(true)
    expect(clock.pending()).toEqual([2_000])
    await clock.advance(1_999)
    expect(alive(pid)).toBe(true)
    await clock.advance(1)
    const exit = await child.exited
    expect(exit.code).not.toBe(0)
    expect(await gone(pid)).toBe(true)
  })

  test("a stop that is part of the daemon's shutdown escalates within the owner stop bound", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-child-shutdown-escalation-")
    const child = await spawnChild(commandFor(directory, "--ignore-term", "--outlive-stdin"), { scope: local.scope("sessions"), timers: clock.timers, now: clock.now })
    children.push(child)
    await readyFrames(child)
    const pid = Number(await Bun.file(join(directory, "pid")).text())
    const shutdown = CHILD_STOP_BOUNDS.shutdown
    const stopping = local.dispose()
    await clock.whenPending(pending => pending.includes(shutdown.killEscalationMs))
    expect(alive(pid)).toBe(true)
    await clock.advance(shutdown.killEscalationMs)
    expect((await child.exited).code).not.toBe(0)
    expect(await gone(pid)).toBe(true)
    await driven(clock, stopping)
    expect(shutdown.drainBoundMs + shutdown.group.termGraceMs + shutdown.group.killGraceMs).toBeLessThanOrEqual(OWNER_STOP_BOUND_MS)
    expect(shutdown.killEscalationMs).toBeLessThan(shutdown.drainBoundMs)
  })

  test("an ordinary stop the daemon's shutdown overtakes escalates within the shutdown bound from that moment", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-child-tightened-escalation-")
    const child = await spawnChild(commandFor(directory, "--ignore-term", "--outlive-stdin"), { scope: local.scope("sessions"), timers: clock.timers, now: clock.now })
    children.push(child)
    const frames = await readyFrames(child)
    const pid = Number(await Bun.file(join(directory, "pid")).text())
    child.kill()
    await frames.next(frame => (frame as { term?: string }).term === "received")
    await clock.whenPending(pending => pending.includes(CHILD_STOP_BOUNDS.ordinary.killEscalationMs))
    await clock.advance(100)
    const shutdown = CHILD_STOP_BOUNDS.shutdown
    const stopping = local.dispose()
    await clock.whenPending(pending => pending.includes(shutdown.killEscalationMs))
    await clock.advance(shutdown.killEscalationMs - 1)
    expect(alive(pid)).toBe(true)
    await clock.advance(1)
    expect((await child.exited).code).not.toBe(0)
    expect(await gone(pid)).toBe(true)
    expect(clock.now()).toBeLessThan(CHILD_STOP_BOUNDS.ordinary.killEscalationMs)
    await driven(clock, stopping)
  })

  test("a rest's drain the daemon's shutdown overtakes waits only the shutdown drain bound from that moment", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const reports: [string, unknown][] = []
    const reported = Promise.withResolvers<void>()
    const exited = Promise.withResolvers<number>()
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-tightened-drain-")), {
      scope: local.scope("services"), timers: clock.timers, now: clock.now,
      report: (message, error) => { reports.push([message, error]); reported.resolve() },
      spawn: input => {
        processChild = actualChild(input)
        return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin, kill: () => {}, exited: exited.promise }
      },
    })
    const closing = child.close()
    void closing.catch(() => undefined)
    await clock.whenPending(pending => pending.includes(CHILD_STOP_BOUNDS.ordinary.drainBoundMs))
    const stopping = local.dispose()
    void stopping.catch(() => undefined)
    const { drainBoundMs } = CHILD_STOP_BOUNDS.shutdown
    await clock.whenPending(pending => pending.includes(drainBoundMs))
    await clock.advance(drainBoundMs)
    await reported.promise
    expect(reports[0]![0]).toContain("did not exit within the drain bound")
    expect(reports[0]![1]).toBeInstanceOf(ForeignWorkUnjoinedError)
    expect((reports[0]![1] as ForeignWorkUnjoinedError).message).toContain(String(drainBoundMs))
    expect(clock.now()).toBeLessThan(CHILD_STOP_BOUNDS.ordinary.drainBoundMs)
    processChild.kill()
    exited.resolve(await processChild.exited)
    await closing
    await stopping
  })

  test("the drain waits a bounded, injected time for the exit, says so, and keeps custody of the exit", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const reports: [string, unknown][] = []
    const reported = Promise.withResolvers<void>()
    const exited = Promise.withResolvers<number>()
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-drain-bound-")), {
      scope: local.scope("services"), timers: clock.timers, now: clock.now,
      report: (message, error) => { reports.push([message, error]); reported.resolve() },
      spawn: input => {
        processChild = actualChild(input)
        return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin, kill: () => {}, exited: exited.promise }
      },
    })
    const closing = child.close()
    let drained = false
    void closing.then(() => { drained = true }, () => { drained = true })
    const { drainBoundMs } = CHILD_STOP_BOUNDS.ordinary
    await clock.whenPending(pending => pending.includes(drainBoundMs))
    expect(reports).toEqual([])
    await clock.advance(drainBoundMs)
    await reported.promise
    expect(reports[0]![0]).toContain("did not exit within the drain bound")
    expect(reports[0]![1]).toBeInstanceOf(ForeignWorkUnjoinedError)
    expect(drained).toBe(false)
    processChild.kill()
    exited.resolve(await processChild.exited)
    await closing
    await child.closed
    expect(drained).toBe(true)
    await local.dispose()
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("root retirement during the foreign spawn call still owns the returned child", async () => {
    let processChild!: ReturnType<typeof actualChild>
    let closing!: Promise<void>
    const attempt = spawnChild(commandFor(fixtureDirectory("tend-child-reentrant-")), { timers: defaultClock.timers, now: defaultClock.now,
      scope: runtime.scope("services"), spawn: input => {
        closing = runtime.dispose()
        processChild = actualChild(input)
        return processChild
      },
    })
    const child = await attempt
    await closing
    expect(await processChild.exited).not.toBeNull()
    await child.closed
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("reader cancellation is joined and its failure cannot become clean shutdown", async () => {
    const local = createDaemonRuntime()
    const cancelling = Promise.withResolvers<void>(), release = Promise.withResolvers<void>()
    const failure = new Error("fixture cancellation failure")
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-reader-")), { timers: defaultClock.timers, now: defaultClock.now, scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      const reader = processChild.stdout.getReader()
      const stdout = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = await reader.read()
          if (next.done) controller.close()
          else controller.enqueue(next.value)
        },
        async cancel() {
          cancelling.resolve()
          try { await reader.cancel(); await release.promise; throw failure }
          finally { reader.releaseLock() }
        },
      }, { highWaterMark: 0 })
      return { stdout, stderr: processChild.stderr, stdin: processChild.stdin, exited: processChild.exited, kill: signal => processChild.kill(signal) }
    } })
    const closing = child.close()
    void closing.catch(() => {})
    let joined = false
    void closing.then(() => { joined = true }, () => { joined = true })
    await cancelling.promise
    await child.exited
    expect(joined).toBe(false)
    release.resolve()
    expect(flatten(await closing.catch(error => error))).toEqual([failure])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([failure])
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("successful repeated retirement releases every completed scope and reader", async () => {
    const owner = runtime.scope("services")
    for (let iteration = 0; iteration < 6; iteration += 1) {
      let processChild!: ReturnType<typeof actualChild>
      const child = await spawnChild(commandFor(fixtureDirectory("tend-child-repeat-")), { timers: defaultClock.timers, now: defaultClock.now, scope: owner, spawn: input => processChild = actualChild(input) })
      await child.close()
      expect(owner.activeChildren).toBe(0)
      expect(processChild.stdout.locked).toBe(false)
      expect(processChild.stderr.locked).toBe(false)
    }
  })

  test("a failed write preserves its primary error before stdin cleanup failure", async () => {
    const local = createDaemonRuntime()
    const primary = new Error("fixture write failed"), cleanup = new Error("fixture stdin end failed")
    let fail = false
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-write-")), { timers: defaultClock.timers, now: defaultClock.now, scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      return { stdout: processChild.stdout, stderr: processChild.stderr, exited: processChild.exited, kill: signal => processChild.kill(signal), stdin: {
        write: input => { if (fail) throw primary; return processChild.stdin.write(input) },
        flush: () => processChild.stdin.flush(),
        end: () => { processChild.stdin.end(); throw cleanup },
      } }
    } })
    fail = true
    child.write({ ping: "x" })
    expect(flatten(await child.closed.catch(error => error))).toEqual([primary, cleanup])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([primary, cleanup])
    expect(await processChild.exited).not.toBeNull()
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  test("failed exit observation joins readers, fails `ended`, and remains a failed close", async () => {
    const local = createDaemonRuntime()
    const failure = new Error("fixture exit observation failed")
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-exit-failure-")), { timers: defaultClock.timers, now: defaultClock.now, scope: local.scope("services"), spawn: input => {
      processChild = actualChild(input)
      return { stdout: processChild.stdout, stderr: processChild.stderr, stdin: processChild.stdin, kill: signal => processChild.kill(signal),
        exited: processChild.exited.then(() => { throw failure }) }
    } })
    child.write({ do: "exit" })
    await expect(child.exited).rejects.toBe(failure)
    await expect(child.ended).rejects.toBe(failure)
    expect(flatten(await child.closed.catch(error => error))).toEqual([failure])
    expect(flatten(await local.dispose().catch(error => error))).toEqual([failure])
    expect(processChild.stdout.locked).toBe(false)
    expect(processChild.stderr.locked).toBe(false)
  })

  const fakeLedger = () => {
    const recorded: number[] = []
    let forgotten = 0
    return { recorded, forgotten: () => forgotten, ledger: {
      record: async (pgid: number) => { recorded.push(pgid) },
      forget: async () => { forgotten += 1 },
    } }
  }

  test("closing the owner ends the loop the child backgrounded, then forgets the group's note — on injected time", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const directory = fixtureDirectory("tend-child-group-")
    const notes = fakeLedger()
    const child = await spawnChild(commandFor(directory, "--background-loop"), {
      scope: local.scope("services"), timers: clock.timers, now: clock.now, processGroup: { ledger: notes.ledger },
    })
    await readyFrames(child)
    const pid = Number(await Bun.file(join(directory, "pid")).text())
    const loop = Number(await Bun.file(join(directory, "loop-pid")).text())
    strays.push(pid, loop)
    try {
      expect(alive(loop)).toBe(true)
      expect(notes.recorded).toEqual([pid])
      expect(notes.forgotten()).toBe(0)
      const closing = child.close()
      await child.exited
      await driven(clock, closing)
      expect(await gone(pid)).toBe(true)
      expect(await gone(loop)).toBe(true)
      expect(notes.forgotten()).toBe(1)
    } finally {
      await local.dispose()
    }
  })

  test("a child that exits while its group's note is still being written leaves no note behind", async () => {
    const local = createDaemonRuntime()
    const order: string[] = []
    const recording = Promise.withResolvers<void>()
    const releaseRecord = Promise.withResolvers<void>()
    let hasLanded = false
    const ledger = {
      record: async (_pgid: number) => { order.push("record"); recording.resolve(); await releaseRecord.promise; hasLanded = true; order.push("recorded") },
      forget: async () => { order.push(hasLanded ? "forget" : "forget before the note landed") },
    }
    let processChild!: ReturnType<typeof actualChild>
    const spawning = spawnChild({ executable: process.execPath, args: ["-e", "process.exit(3)"] }, { timers: defaultClock.timers, now: defaultClock.now,
      scope: local.scope("services"),
      spawn: input => processChild = actualChild(input),
      processGroup: { ledger },
    })
    try {
      await recording.promise
      await processChild.exited
      releaseRecord.resolve()
      const child = await spawning
      await child.closed
      expect(order).toEqual(["record", "recorded", "forget"])
    } finally {
      await local.dispose()
    }
  })

  test("a group that outlives SIGKILL is reported after its injected grace, and its note is kept", async () => {
    const clock = manualTimers({ startsAt: 0, settle: () => {} })
    const local = createDaemonRuntime()
    const notes = fakeLedger()
    const reports: [string, unknown][] = []
    const sent: string[] = []
    let processChild!: ReturnType<typeof actualChild>
    const child = await spawnChild(commandFor(fixtureDirectory("tend-child-group-survivor-")), {
      scope: local.scope("services"), timers: clock.timers, now: clock.now,
      report: (message, error) => reports.push([message, error]),
      spawn: input => processChild = actualChild(input),
      processGroup: { ledger: notes.ledger, signals: { signal: (pgid, signal) => {
        expect(pgid).toBe(processChild.pid)
        if (signal !== 0) { sent.push(String(signal)); try { process.kill(pgid, signal) } catch {  } }
        return true
      } } },
    })
    try {
      await driven(clock, child.close())
      expect(sent[0]).toBe("SIGTERM")
      expect(sent.at(-1)).toBe("SIGKILL")
      expect(reports.map(([message]) => message).some(message => message.includes("survived SIGKILL"))).toBe(true)
      expect(notes.recorded).toEqual([processChild.pid])
      expect(notes.forgotten()).toBe(0)
      const { group } = CHILD_STOP_BOUNDS.ordinary
      expect(clock.now()).toBeGreaterThanOrEqual(group.termGraceMs + group.killGraceMs)
    } finally {
      if (alive(processChild.pid)) process.kill(processChild.pid, 9)
      await local.dispose()
    }
  })
})
