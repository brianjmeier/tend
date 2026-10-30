import { expect, test } from "bun:test"
import { testClock } from "../../packages/protocol/src/test-clock"
import { labLeaseTiming } from "./private-fixture-lease"
import { createFixtureLeaseOwner, signedFixtureRelease } from "./private-fixture-lease-owner"

const identity = { home: "/private/lab/children", sessionId: "sess-fixture", receipt: "receipt-fixture", token: "token-fixture" }
const participants = [
  { participant: "main", incarnation: "main-1", releaseFile: "/private/lab/children/releases/main.json" },
  { participant: "grandchild", incarnation: "child-1", releaseFile: "/private/lab/children/releases/child.json" },
]

test("pending first acknowledgement permits parent import before declared grandchild and gates public readiness", () => {
  const clock = testClock({ startsAt: 0 })
  const owner = createFixtureLeaseOwner({ ...identity, participants }, labLeaseTiming, { now: clock.now, readRelease: () => null })
  expect(owner.admitted()).toBe(false)
  expect(owner.acknowledge({ ...identity, participant: "main", incarnation: "main-1", sequence: 1 })).toEqual({ ...identity, participant: "main", incarnation: "main-1", sequence: 1 })
  expect(owner.admitted()).toBe(false)
  expect(owner.acknowledge({ ...identity, participant: "grandchild", incarnation: "child-1", sequence: 1 }).participant).toBe("grandchild")
  expect(owner.admitted()).toBe(true)
  owner.revoke()
  expect(() => owner.acknowledge({ ...identity, participant: "main", incarnation: "main-1", sequence: 2 })).toThrow("revoked")
})

test("owner rejects wrong authority, obsolete incarnation, repeated sequence and expired request", async () => {
  const clock = testClock({ startsAt: 0 })
  const owner = createFixtureLeaseOwner({ ...identity, participants }, labLeaseTiming, { now: clock.now, readRelease: () => null })
  const main = { ...identity, participant: "main", incarnation: "main-1", sequence: 1 }
  expect(() => owner.acknowledge({ ...main, home: "/outside" })).toThrow("authority")
  expect(() => owner.acknowledge({ ...main, token: "wrong" })).toThrow("authority")
  expect(() => owner.acknowledge({ ...main, incarnation: "retired-main" })).toThrow("incarnation")
  owner.acknowledge(main)
  expect(() => owner.acknowledge(main)).toThrow("sequence")
  await clock.advance(3000)
  expect(() => owner.acknowledge({ ...main, sequence: 2 })).toThrow("expired")
})

test("authenticated release remains valid after revoke; missing or foreign release keeps custody unresolved", () => {
  const clock = testClock({ startsAt: 0 })
  const records = new Map<string, unknown>()
  const owner = createFixtureLeaseOwner({ ...identity, participants }, labLeaseTiming, { now: clock.now, readRelease: (file) => records.get(file) ?? null })
  owner.revoke()
  expect(owner.released()).toBe(false)
  records.set(participants[0]!.releaseFile, signedFixtureRelease({ ...identity, participant: "main", incarnation: "main-1" }))
  records.set(participants[1]!.releaseFile, signedFixtureRelease({ ...identity, participant: "grandchild", incarnation: "wrong" }))
  expect(owner.released()).toBe(false)
  records.set(participants[1]!.releaseFile, signedFixtureRelease({ ...identity, participant: "grandchild", incarnation: "child-1" }))
  expect(owner.released()).toBe(true)
})

test("wrong session or receipt cannot acquire the pending owner or supersede a current sequence", async () => {
  const clock = testClock({ startsAt: 0 })
  const owner = createFixtureLeaseOwner({ ...identity, participants }, labLeaseTiming, { now: clock.now, readRelease: () => null })
  const main = { ...identity, participant: "main", incarnation: "main-1", sequence: 1 }
  expect(() => owner.acknowledge({ ...main, sessionId: "old-session" })).toThrow("authority")
  expect(() => owner.acknowledge({ ...main, receipt: "old-receipt" })).toThrow("authority")
  owner.acknowledge(main)
  owner.revoke()
  await expect(owner.ready).rejects.toThrow("revoked")
  expect(() => owner.acknowledge({ ...main, sequence: 2 })).toThrow("revoked")
})

test("the owner grants each acknowledgement for the period it is given", async () => {
  const clock = testClock({ startsAt: 0 })
  const owner = createFixtureLeaseOwner({ ...identity, participants }, { ...labLeaseTiming, grantMs: 600_000 }, { now: clock.now, readRelease: () => null })
  const main = { ...identity, participant: "main", incarnation: "main-1" }
  await clock.advance(30_000)
  owner.acknowledge({ ...main, sequence: 1 })
  await clock.advance(599_999)
  owner.acknowledge({ ...main, sequence: 2 })
  await clock.advance(600_000)
  expect(() => owner.acknowledge({ ...main, sequence: 3 })).toThrow("expired")
})
