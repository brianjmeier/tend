/**
 * How the store spends GitHub's GraphQL hour: at most its share, spread over
 * what is left of the hour; nothing once the share is spent; and after a
 * refusal it rests until the reset GitHub named, not a guess.
 */

import { describe, expect, test } from "bun:test"

import type { Io } from "./lanes"
import { budgetFloorMs, GitHubRateLimited, makeStore, type Budget } from "./store"
import { DEV } from "./testing/world"

const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS

describe("the floor between reads", () => {
  const hour: Budget = { cost: 100, remaining: 5000, limit: 5000, resetAt: HOUR_MS }

  test("a full hour is spread over the reads the store's share affords", () => {
    expect(budgetFloorMs(hour, 0)).toBe(HOUR_MS / 25)
  })

  test("a spent share waits for the hour to turn", () => {
    expect(budgetFloorMs({ ...hour, remaining: 2600 }, 0)).toBe(HOUR_MS / 1)
    expect(budgetFloorMs({ ...hour, remaining: 2599 }, 0)).toBe(Infinity)
  })

  test("a budget from a past hour says nothing about this one", () => {
    expect(budgetFloorMs({ ...hour, remaining: 0 }, HOUR_MS)).toBe(0)
    expect(budgetFloorMs(null, 0)).toBe(0)
  })
})

describe("a store reading a budgeted GitHub", () => {
  // The store reads once at activation, as the station does; the ticks that follow decide the rest.
  const stand = async (answers: () => unknown) => {
    let nowMs = 0
    let reads = 0
    const io: Io = {
      settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 1, statePath: "unused" },
      now: () => nowMs,
      file: { read: async () => null, write: async () => {} },
      github: { graphql: async () => { reads += 1; return answers() }, head: async () => ({ head: "a".repeat(40), isDraft: false, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, comment: async () => {} },
      roster: async () => [], reports: { take: async () => null }, ledger: { append: async () => {} },
      workers: { findOrCreate: async () => { throw new Error("no workers") }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
    }
    const store = makeStore(io)
    await store.refresh()
    return { store, reads: () => reads, wait: (minutes: number) => { nowMs += minutes * MINUTE_MS } }
  }
  const page = (rateLimit?: { cost: number; remaining: number; limit: number; resetAt: string }) =>
    ({ ...(rateLimit === undefined ? {} : { rateLimit }), repository: { pullRequests: { pageInfo: { hasNextPage: false, endCursor: "" }, nodes: [] } } })
  const resetAt = new Date(HOUR_MS).toISOString()

  test("with no budget on the page, the cadence alone decides", async () => {
    const tend = await stand(() => page())
    tend.wait(2)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
  })

  test("an expensive read stretches the cadence to what the share affords", async () => {
    const tend = await stand(() => page({ cost: 500, remaining: 4500, limit: 5000, resetAt }))
    tend.wait(4)
    await tend.store.tick()
    expect(tend.reads()).toBe(1)
    tend.wait(12)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
  })

  test("a spent share reads nothing more until the hour turns, whatever is pressed", async () => {
    const tend = await stand(() => page({ cost: 100, remaining: 2500, limit: 5000, resetAt }))
    tend.store.quicken()
    tend.wait(30)
    await tend.store.tick()
    expect(tend.reads()).toBe(1)
    tend.wait(30)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
  })

  test("a refusal rests until the reset GitHub named on the last read, not the guessed rest", async () => {
    let refuse = false
    const tend = await stand(() => { if (refuse) throw new GitHubRateLimited(5 * MINUTE_MS + 10 * MINUTE_MS); return page({ cost: 100, remaining: 4000, limit: 5000, resetAt }) })
    refuse = true
    tend.wait(10)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
    tend.wait(10)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
    refuse = false
    tend.wait(41)
    await tend.store.tick()
    expect(tend.reads()).toBe(3)
  })
})
