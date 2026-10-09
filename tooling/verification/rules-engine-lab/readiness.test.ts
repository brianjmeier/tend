import { expect, test } from "bun:test"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { waitForOwnedReadiness } from "./readiness"

const refused = (reason: string): Error => new Error(reason)

test("an owned path becomes ready without a filesystem watch event", async () => {
  const clock = testClock({ startsAt: 0 })
  const caller = new AbortController()
  let exists = false, closed = false
  const ready = waitForOwnedReadiness({ timers: clock.timers, signal: caller.signal, timeoutMs: 1000,
    watch: () => ({ close: () => { closed = true } }), check: async () => exists,
    timeout: () => refused("path deadline"), cancelled: () => refused("cancelled"),
  })
  await Promise.resolve()
  exists = true
  await clock.advance(100)
  await ready
  expect(closed).toBe(true)
  expect(clock.armed()).toBe(0)
})

test("a stalled health body is aborted and joined at the original deadline", async () => {
  const clock = testClock({ startsAt: 0 })
  const caller = new AbortController()
  let closed = false, cancelled = false
  const ready = waitForOwnedReadiness({ timers: clock.timers, signal: caller.signal, timeoutMs: 1000,
    watch: () => ({ close: () => { closed = true } }), check: (signal) => new Promise<boolean>((_resolve, reject) => {
      signal.addEventListener("abort", () => { cancelled = true; reject(signal.reason) }, { once: true })
    }),
    timeout: () => refused("health deadline"), cancelled: () => refused("caller cancelled"),
  })
  void ready.catch(() => undefined)
  await clock.advance(999)
  expect(cancelled).toBe(false)
  await clock.advance(1)
  await expect(ready).rejects.toThrow("health deadline")
  expect(cancelled).toBe(true)
  expect(closed).toBe(true)
  expect(clock.armed()).toBe(0)
})

test("caller cancellation fences an in-flight response before it can declare readiness", async () => {
  const clock = testClock({ startsAt: 0 })
  const caller = new AbortController()
  let closed = false
  const response = Promise.withResolvers<boolean>()
  const ready = waitForOwnedReadiness({ timers: clock.timers, signal: caller.signal, timeoutMs: 1000,
    watch: () => ({ close: () => { closed = true } }), check: (_signal) => response.promise,
    timeout: () => refused("health deadline"), cancelled: () => refused("caller cancelled"),
  })
  void ready.catch(() => undefined)
  caller.abort()
  response.resolve(true)
  await expect(ready).rejects.toThrow("caller cancelled")
  expect(closed).toBe(true)
  await clock.advance(1000)
  expect(clock.armed()).toBe(0)
})
