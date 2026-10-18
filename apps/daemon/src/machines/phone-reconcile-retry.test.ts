import { expect, test } from "bun:test"
import { MINUTE, SECOND, testClock } from "../../../../packages/protocol/src/test-clock"
import { MachineUnavailable } from "./machine-failures"
import { createPhoneReconcileRetry, describePhonePending, type PhonePending } from "./phone-reconcile-retry"

type Outcome = "ready" | "off"

const world = () => {
  const clock = testClock({ startsAt: 0 })
  const started: number[] = []
  const reported: unknown[] = []
  const pendings: PhonePending[] = []
  const settlements: { outcome: Outcome; failedAttempts: number }[] = []
  let current: ReturnType<typeof Promise.withResolvers<Outcome>> | undefined
  const reconcile = (): Promise<Outcome> => {
    if (current !== undefined) return current.promise
    started.push(clock.now())
    const held = Promise.withResolvers<Outcome>()
    current = held
    const clear = () => { if (current === held) current = undefined }
    held.promise.then(clear, clear)
    return held.promise
  }
  const retry = createPhoneReconcileRetry({ timers: clock.timers, now: clock.now, reconcile, report: (error, pending) => { reported.push(error); pendings.push(pending) }, settled: (outcome, failedAttempts) => { settlements.push({ outcome, failedAttempts }) } })
  const settle = async (outcome: Outcome | Error): Promise<void> => {
    const held = current!
    if (outcome instanceof Error) held.reject(outcome)
    else held.resolve(outcome)
    await held.promise.catch(() => undefined)
    await Bun.sleep(0)
  }
  const trigger = (): void => retry.trigger()
  return { clock, started, reported, pendings, settlements: () => settlements.length, settledAs: () => settlements, retry, settle, trigger, inFlight: () => current !== undefined }
}

test("a failing phone reconcile retries after 5 s, 15 s, 1 min, 5 min, then every 5 min", async () => {
  const phone = world()
  void phone.trigger()
  for (const gap of [5 * SECOND, 15 * SECOND, MINUTE, 5 * MINUTE, 5 * MINUTE, 5 * MINUTE]) {
    const startedAt = phone.started.at(-1)!
    await phone.settle(new Error("relay unreachable"))
    expect(phone.clock.pending()).toEqual([gap])
    await phone.clock.advance(gap - 1)
    expect(phone.started.at(-1)).toBe(startedAt)
    await phone.clock.advance(1)
    expect(phone.started.at(-1)).toBe(startedAt + gap)
  }
  expect(phone.started).toHaveLength(7)
  expect(phone.reported).toHaveLength(6)
  phone.retry.stop()
})

test("a phone reconcile that succeeds stops the retries", async () => {
  const phone = world()
  void phone.trigger()
  await phone.settle(new Error("relay unreachable"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle(new Error("relay unreachable"))
  await phone.clock.advance(15 * SECOND)
  await phone.settle("ready")
  expect(phone.clock.armed()).toBe(0)
  await phone.clock.advance(60 * MINUTE)
  expect(phone.started).toHaveLength(3)
  void phone.trigger()
  await phone.settle(new Error("relay unreachable"))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("phone access turned off cancels the waiting retry", async () => {
  const phone = world()
  void phone.trigger()
  await phone.settle(new Error("relay unreachable"))
  phone.retry.cancel()
  expect(phone.clock.armed()).toBe(0)
  await phone.clock.advance(60 * MINUTE)
  expect(phone.started).toHaveLength(1)
})

test("a retry that finds phone access off stops retrying", async () => {
  const phone = world()
  void phone.trigger()
  await phone.settle(new Error("relay unreachable"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle("off")
  expect(phone.clock.armed()).toBe(0)
  await phone.clock.advance(60 * MINUTE)
  expect(phone.started).toHaveLength(2)
})

test("an activation mid-backoff reconciles at once and starts the backoff over", async () => {
  const phone = world()
  void phone.trigger()
  for (const gap of [5 * SECOND, 15 * SECOND]) {
    await phone.settle(new Error("relay unreachable"))
    await phone.clock.advance(gap)
  }
  await phone.settle(new Error("relay unreachable"))
  expect(phone.clock.pending()).toEqual([MINUTE])
  await phone.clock.advance(30 * SECOND)
  void phone.trigger()
  expect(phone.started).toEqual([0, 5 * SECOND, 20 * SECOND, 50 * SECOND])
  expect(phone.clock.armed()).toBe(0)
  await phone.settle(new Error("relay unreachable"))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("repeated reconnects during a standing failure keep its backoff instead of starting it over", async () => {
  const phone = world()
  phone.retry.trigger()
  for (const gap of [5 * SECOND, 15 * SECOND, MINUTE]) {
    await phone.settle(new Error("its arguments are not the phone-only probe's"))
    expect(phone.clock.pending()).toEqual([gap])
    for (let reconnect = 0; reconnect < 3; reconnect += 1) {
      phone.retry.reconnected()
      await phone.clock.advance(gap / 4)
    }
    expect(phone.started).toHaveLength(phone.reported.length)
    await phone.clock.advance(gap / 4)
  }
  expect(phone.started).toEqual([0, 5 * SECOND, 20 * SECOND, 80 * SECOND])
  phone.retry.stop()
})

test("a reconnect with no failure standing reconciles at once", async () => {
  const phone = world()
  phone.retry.reconnected()
  expect(phone.started).toEqual([0])
  await phone.settle("ready")
  await phone.clock.advance(MINUTE)
  phone.retry.reconnected()
  expect(phone.started).toEqual([0, MINUTE])
  phone.retry.stop()
})

test("a different refusal is a real change and starts the backoff over", async () => {
  const phone = world()
  phone.retry.trigger()
  await phone.settle(new Error("the probe refused its arguments"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle(new Error("the probe refused its arguments"))
  expect(phone.clock.pending()).toEqual([15 * SECOND])
  await phone.clock.advance(15 * SECOND)
  await phone.settle(new Error("the relay is unreachable"))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("machine refusals share one message, so the cause is what tells one refusal from another", async () => {
  const phone = world()
  const unreachable = (cause: Error) => new MachineUnavailable({ machineId: "brian@dev", cause })
  phone.retry.trigger()
  await phone.settle(unreachable(new Error("the probe refused its arguments")))
  await phone.clock.advance(5 * SECOND)
  await phone.settle(unreachable(new Error("the probe refused its arguments")))
  expect(phone.clock.pending()).toEqual([15 * SECOND])
  await phone.clock.advance(15 * SECOND)
  await phone.settle(unreachable(new Error("the relay is unreachable")))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("a refusal whose aggregate members change is a different refusal", async () => {
  const phone = world()
  const both = (second: string) => new MachineUnavailable({ machineId: "brian@dev",
    cause: new AggregateError([new Error("the transient stop failed"), new Error(second)], "Transient stop and SSH join both failed.") })
  phone.retry.trigger()
  await phone.settle(both("the ssh join timed out"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle(both("the ssh join timed out"))
  expect(phone.clock.pending()).toEqual([15 * SECOND])
  await phone.clock.advance(15 * SECOND)
  await phone.settle(both("the ssh join was refused"))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("no retry runs while a phone reconcile is in flight, and a trigger joining it resets the backoff", async () => {
  const phone = world()
  void phone.trigger()
  for (const gap of [5 * SECOND, 15 * SECOND]) {
    await phone.settle(new Error("relay unreachable"))
    await phone.clock.advance(gap)
  }
  expect(phone.inFlight()).toBe(true)
  expect(phone.clock.armed()).toBe(0)
  void phone.trigger()
  await phone.clock.advance(60 * MINUTE)
  expect(phone.started).toHaveLength(3)
  await phone.settle(new Error("relay unreachable"))
  expect(phone.clock.pending()).toEqual([5 * SECOND])
  phone.retry.stop()
})

test("stop cancels the waiting retry and a failure still in flight arms none", async () => {
  const phone = world()
  void phone.trigger()
  await phone.settle(new Error("relay unreachable"))
  phone.retry.stop()
  expect(phone.clock.armed()).toBe(0)
  void phone.trigger()
  phone.retry.stop()
  await phone.settle(new Error("relay unreachable"))
  expect(phone.clock.armed()).toBe(0)
})

test("a triggered reconcile reports its own failure and says when it settles", async () => {
  const phone = world()
  phone.retry.trigger()
  await phone.settle(new Error("relay unreachable"))
  expect(phone.reported).toEqual([new Error("relay unreachable")])
  expect(phone.settlements()).toBe(0)
  await phone.clock.advance(5 * SECOND)
  await phone.settle("ready")
  expect(phone.reported).toHaveLength(1)
  expect(phone.settlements()).toBe(1)
  phone.retry.stop()
})

test("a reconcile that settles says how many attempts failed since the last settlement, triggers included", async () => {
  const phone = world()
  phone.retry.trigger()
  await phone.settle(new Error("grants changed"))
  phone.retry.trigger()
  await phone.settle(new Error("grants changed"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle("ready")
  phone.retry.trigger()
  await phone.settle("ready")
  expect(phone.settledAs()).toEqual([{ outcome: "ready", failedAttempts: 2 }, { outcome: "ready", failedAttempts: 0 }])
  phone.retry.stop()
})

test("each failure says how many attempts have failed and how long phone access has been pending", async () => {
  const phone = world()
  phone.retry.trigger()
  await phone.settle(new Error("relay unreachable"))
  await phone.clock.advance(5 * SECOND)
  await phone.settle(new Error("relay unreachable"))
  await phone.clock.advance(15 * SECOND)
  await phone.settle("ready")
  await phone.clock.advance(MINUTE)
  phone.retry.trigger()
  await phone.settle(new Error("relay unreachable"))
  expect(phone.pendings).toEqual([
    { failedAttempts: 1, pendingMs: 0 },
    { failedAttempts: 2, pendingMs: 5 * SECOND },
    { failedAttempts: 1, pendingMs: 0 },
  ])
  phone.retry.stop()
})

test("a trigger that joins a reconcile already in flight reports its failure once", async () => {
  const phone = world()
  phone.retry.trigger()
  phone.retry.trigger()
  await phone.settle(new Error("relay unreachable"))
  expect(phone.reported).toHaveLength(1)
  phone.retry.stop()
})

test("the pending line names the attempts and the time only once there is more than one", () => {
  expect(describePhonePending("brian@dev", { failedAttempts: 1, pendingMs: 0 })).toBe('[tend] phone access for "brian@dev" remains pending:')
  expect(describePhonePending("brian@dev", { failedAttempts: 3, pendingMs: 40 * SECOND })).toBe('[tend] phone access for "brian@dev" remains pending after 3 failed attempts over 40 s:')
  expect(describePhonePending("brian@dev", { failedAttempts: 9, pendingMs: 31 * MINUTE + 5 * SECOND })).toBe('[tend] phone access for "brian@dev" remains pending after 9 failed attempts over 31 min:')
  expect(describePhonePending("brian@dev", { failedAttempts: 30, pendingMs: 125 * MINUTE })).toBe('[tend] phone access for "brian@dev" remains pending after 30 failed attempts over 2 h 5 min:')
  expect(describePhonePending("brian@dev", { failedAttempts: 26, pendingMs: 120 * MINUTE })).toBe('[tend] phone access for "brian@dev" remains pending after 26 failed attempts over 2 h:')
})
