import { expect, test } from "bun:test"
import { MINUTE, SECOND, testClock } from "../../../../packages/protocol/src/test-clock"
import { createPhoneReconcileRetry } from "./phone-reconcile-retry"

type Outcome = "ready" | "off"

const world = () => {
  const clock = testClock({ startsAt: 0 })
  const started: number[] = []
  const reported: unknown[] = []
  let settlements = 0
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
  const retry = createPhoneReconcileRetry({ timers: clock.timers, reconcile, report: error => { reported.push(error) }, settled: () => { settlements += 1 } })
  const settle = async (outcome: Outcome | Error): Promise<void> => {
    const held = current!
    if (outcome instanceof Error) held.reject(outcome)
    else held.resolve(outcome)
    await held.promise.catch(() => undefined)
    await Bun.sleep(0)
  }
  const trigger = (): Promise<Outcome | "failed"> => retry.run().catch(() => "failed" as const)
  return { clock, started, reported, settlements: () => settlements, retry, settle, trigger, inFlight: () => current !== undefined }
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
  expect(phone.reported).toHaveLength(5)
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
