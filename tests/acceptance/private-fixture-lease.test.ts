import { expect, test } from "bun:test"
import { testClock } from "../../packages/protocol/src/test-clock"
import { createFixtureLeaseClient, labLeaseTiming, type FixtureLeaseAck } from "./private-fixture-lease"

const identity = { home: "/private/lab/children", sessionId: "sess-fixture", receipt: "receipt-fixture", token: "token-fixture", participant: "main", incarnation: "incarnation-1" }
const ack = (sequence: number): FixtureLeaseAck => ({ ...identity, sequence })

test("preload blocks main import until its current authenticated first acknowledgement", async () => {
  const clock = testClock({ startsAt: 0 })
  const response = Promise.withResolvers<FixtureLeaseAck>()
  const requests: number[] = [], stopped: string[] = []
  const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
    request: async (input) => { requests.push(input.sequence); return response.promise },
    selfStop: () => { stopped.push("stopped") },
  })
  let admitted = false
  const starting = lease.start().then(() => { admitted = true })
  expect(requests).toEqual([1])
  expect(admitted).toBe(false)
  response.resolve(ack(1))
  await starting
  expect(admitted).toBe(true)
  expect(stopped).toEqual([])
})

test("a hung request expires independently, aborts once and fences its late success", async () => {
  const clock = testClock({ startsAt: 0 })
  const response = Promise.withResolvers<FixtureLeaseAck>()
  let aborts = 0, requests = 0, stops = 0
  const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
    request: (_input, signal) => { requests += 1; signal.addEventListener("abort", () => { aborts += 1 }); return response.promise },
    selfStop: () => { stops += 1 },
  })
  const starting = lease.start()
  void starting.catch(() => undefined)
  await clock.advance(1000)
  await expect(starting).rejects.toThrow("request")
  expect({ aborts, requests, stops }).toEqual({ aborts: 1, requests: 1, stops: 1 })
  response.resolve(ack(1))
  await clock.advance(5000)
  expect({ requests, stops }).toEqual({ requests: 1, stops: 1 })
})

test("matching renewal holds the lease; expiry and revocation ignore stale flight results", async () => {
  const clock = testClock({ startsAt: 0 })
  const second = Promise.withResolvers<FixtureLeaseAck>()
  let requests = 0, stops = 0
  const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
    request: async (input) => { requests += 1; return input.sequence === 1 ? ack(1) : second.promise },
    selfStop: () => { stops += 1 },
  })
  await lease.start()
  await clock.advance(500)
  expect(requests).toBe(2)
  lease.revoke()
  second.resolve(ack(2))
  await clock.advance(5000)
  expect(requests).toBe(2)
  expect(stops).toBe(1)
})

for (const [field, value] of [
  ["home", "/unowned"], ["sessionId", "old-session"], ["receipt", "old-receipt"], ["token", "wrong-token"],
  ["participant", "other"], ["incarnation", "retired"], ["sequence", 999],
] as const) {
  test(`${field === "incarnation" ? "an" : "a"} ${field} mismatch refuses first admission and self-stops exactly once`, async () => {
    const clock = testClock({ startsAt: 0 })
    let stops = 0
    const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
      request: async (input) => ({ ...input, [field]: value }), selfStop: () => { stops += 1 },
    })
    await expect(lease.start()).rejects.toThrow("acknowledgement")
    await clock.advance(3000)
    expect(stops).toBe(1)
  })
}

test("matching renewals continue across the original 3000ms window until explicit revocation", async () => {
  const clock = testClock({ startsAt: 0 })
  let requests = 0, stops = 0
  const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
    request: async (input) => { requests += 1; return input }, selfStop: () => { stops += 1 },
  })
  await lease.start()
  await clock.advance(3500)
  expect(requests).toBeGreaterThan(3)
  expect(stops).toBe(0)
  lease.revoke()
  await clock.advance(3000)
  expect(stops).toBe(1)
})

test("a denied renewal stops once without issuing another physical request", async () => {
  const clock = testClock({ startsAt: 0 })
  let requests = 0, stops = 0
  const lease = createFixtureLeaseClient(identity, labLeaseTiming, { now: clock.now, timers: clock.timers,
    request: async (input) => { requests += 1; if (requests === 2) throw new Error("lease revoked"); return input },
    selfStop: () => { stops += 1 },
  })
  await lease.start()
  await clock.advance(500)
  expect(stops).toBe(1)
  await clock.advance(3000)
  expect(requests).toBe(2)
  expect(stops).toBe(1)
})

test("a slow first acknowledgement admits within the request and grant periods the lease is given", async () => {
  const clock = testClock({ startsAt: 0 })
  const response = Promise.withResolvers<FixtureLeaseAck>()
  let requests = 0, stops = 0
  const lease = createFixtureLeaseClient(identity, { grantMs: 600_000, renewEveryMs: 500, requestMs: 60_000, releaseProofMs: 60_000 }, { now: clock.now, timers: clock.timers,
    request: async (input) => { requests += 1; return input.sequence === 1 ? response.promise : input }, selfStop: () => { stops += 1 },
  })
  const starting = lease.start()
  await clock.advance(59_999)
  expect(stops).toBe(0)
  response.resolve(ack(1))
  await starting
  await clock.advance(500)
  expect(requests).toBe(2)
  expect(stops).toBe(0)
  lease.revoke()
  expect(stops).toBe(1)
})
