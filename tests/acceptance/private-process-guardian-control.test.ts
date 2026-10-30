import { expect, test } from "bun:test"
import { testClock } from "../../packages/protocol/src/test-clock"
import { createPrivateGuardian, type GuardianChild, type GuardianCommand } from "./private-process-guardian-control"

const launch: Extract<GuardianCommand, { kind: "spawn" }> = { kind: "spawn", launch: { executable: "/bin/sleep", args: ["60"], env: { HOME: "/private/test" } } }

test("a denied process-group signal reports cleanup failure without marking the child gone", () => {
  const events: Record<string, unknown>[] = []
  const pending = Promise.withResolvers<number>()
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: false, graceMs: 5000, finish: () => {}, timers: testClock({ startsAt: 0 }).timers,
    signals: { send: () => { throw Object.assign(new Error("permission denied"), { code: "EPERM" }) } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }),
    send: (event) => { events.push(event) }, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  expect(events).toEqual([{ event: "ready", pid: 42 }, { event: "cleanup-failed", reason: "Error: permission denied" }])
})

test("a denied TERM remains reported while a later controller loss still retires the pinned group", async () => {
  const clock = testClock({ startsAt: 0 })
  const pending = Promise.withResolvers<number>()
  const delivered: NodeJS.Signals[] = []
  const events: Record<string, unknown>[] = []
  let attempts = 0
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: false, graceMs: 5000, finish: () => {}, timers: clock.timers,
    signals: { send: (_pgid, signal) => {
      attempts += 1
      if (attempts === 1) throw Object.assign(new Error("permission denied"), { code: "EPERM" })
      delivered.push(signal)
    } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }),
    send: (event) => { events.push(event) }, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  expect(events.at(-1)).toEqual({ event: "cleanup-failed", reason: "Error: permission denied" })
  guardian.closed()
  await clock.advance(5000)
  expect(delivered).toEqual(["SIGTERM", "SIGKILL"])
})

test("controller loss closes launch admission before an unready child can start", () => {
  const launches: string[] = []
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: false, graceMs: 5000, finish: () => {}, timers: testClock({ startsAt: 0 }).timers,
    signals: { send: () => {} },
    spawn: (input): GuardianChild => { launches.push(input.executable); return { pid: 42, exited: Promise.resolve(0) } },
    send: () => {}, recordExit: () => {},
  })
  guardian.closed()
  guardian.handle(launch)
  expect(launches).toEqual([])
})

test("a controlled guardian waits for declared fixture release before finishing without a group signal", async () => {
  const clock = testClock({ startsAt: 0 })
  const pending = Promise.withResolvers<number>()
  const signals: NodeJS.Signals[] = []
  const events: Record<string, unknown>[] = []
  let finishes = 0
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: true, graceMs: 5000, finish: () => { finishes += 1 }, timers: clock.timers,
    signals: { send: (_pgid, signal) => { signals.push(signal) } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }),
    send: (event) => { events.push(event) }, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  expect(signals).toEqual([])
  expect(finishes).toBe(0)
  pending.resolve(0)
  await clock.advance(0)
  expect(events.at(-1)).toEqual({ event: "target-exited", code: 0 })
  expect(signals).toEqual([])
  guardian.handle({ kind: "finish" })
  expect(finishes).toBe(1)
  await clock.advance(5000)
  expect(signals).toEqual([])
})

test("an unresolved controlled fixture still receives the retained guardian's bounded escalation", async () => {
  const clock = testClock({ startsAt: 0 })
  const pending = Promise.withResolvers<number>()
  const signals: NodeJS.Signals[] = []
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: true, graceMs: 5000, finish: () => {}, timers: clock.timers,
    signals: { send: (_pgid, signal) => { signals.push(signal) } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }), send: () => {}, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  await clock.advance(4999)
  expect(signals).toEqual([])
  await clock.advance(1)
  expect(signals).toEqual(["SIGKILL"])
})

test("a descendant still running at the ordinary guardian deadline gets the one owned group escalation", async () => {
  const clock = testClock({ startsAt: 0 })
  const pending = Promise.withResolvers<number>()
  const signals: NodeJS.Signals[] = []
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: false, graceMs: 5000, finish: () => {}, timers: clock.timers,
    signals: { send: (_pgid, signal) => { signals.push(signal) } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }),
    send: () => {}, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  await clock.advance(4999)
  expect(signals).toEqual(["SIGTERM"])
  await clock.advance(1)
  expect(signals).toEqual(["SIGTERM", "SIGKILL"])
})

test("a controlled guardian holds its escalation for the release grace it is given", async () => {
  const clock = testClock({ startsAt: 0 })
  const pending = Promise.withResolvers<number>()
  const signals: NodeJS.Signals[] = []
  const guardian = createPrivateGuardian({ groupId: 41, cooperative: true, graceMs: 60_000, finish: () => {}, timers: clock.timers,
    signals: { send: (_pgid, signal) => { signals.push(signal) } },
    spawn: (): GuardianChild => ({ pid: 42, exited: pending.promise }), send: () => {}, recordExit: () => {},
  })
  guardian.handle(launch)
  guardian.handle({ kind: "stop" })
  await clock.advance(59_999)
  expect(signals).toEqual([])
  await clock.advance(1)
  expect(signals).toEqual(["SIGKILL"])
})
