import { UNSPLIT } from "./testing/side"

import { memoryLeases } from "./testing/leases"
import { describe, expect, test } from "bun:test"
import { ALWAYS_WORKING } from "./testing/hours";

import type { Io } from "./lanes"
import { NO_ITEMS } from "../item-shapes"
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
  const stand = async (answers: () => unknown) => {
    let nowMs = 0
    let reads = 0
    const io: Io = {
      settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 1, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, botRoundLimit: 3, statePath: "unused" },
      pause: () => new Promise(() => {}),
      githubLine: () => null,
      backlog: async () => NO_ITEMS, revisions: { open: async () => {}, unmoved: async () => {}, standing: async () => [], forget: async () => {} }, tickets: { fileAndSpec: async () => { throw new Error("no tickets here") }, standing: async () => [], forget: async () => {} },
      backlogStation: "backlog",
      station: "fixers",
      fileStamp: async () => null,
      isLeaseReady: async () => false, isCheckerAnswering: async () => false, hasSavedDecisionSince: async () => false, leases: memoryLeases(),
      lead: { mail: async () => {} },
      callers: { mail: async () => {} },
      sessions: { list: async () => [], stamp: async () => {}, rename: async () => {} },
      git: { pushPrepared: async () => { throw new Error("no push here") }, squash: async () => { throw new Error("no squash here") } }, reviewer: { restart: async () => {}, resetTo: async () => {} }, fileReport: async () => {}, transcriptOf: async () => "", metCheckerOutage: async () => false,
      now: () => nowMs,
      cheap: { ask: async () => ({ trouble: "no cheap model here" }) },
      file: { read: async () => null, write: async () => {}, exists: async () => true },
      github: { headChecks: async () => ({ kind: "not-asked" as const }), hasComment: async () => false, graphql: async () => { reads += 1; return answers() }, head: async () => ({ head: "a".repeat(40), isDraft: false, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, updateBranch: async () => { throw new Error("no rebase here") }, compare: async () => { throw new Error("no compare here") }, pushed: async () => { throw new Error("no compare here") }, comment: async () => {}, reply: async () => {}, postComment: async () => 1, editComment: async () => "edited" as const, deleteComment: async () => "deleted" as const, requestReview: async () => {}, dismissReview: async () => {}, label: async () => {} },
      roster: async () => [], reports: { take: async () => null }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {}, log: () => {}, toWorkers: async () => "sent",
      workers: { findOrCreate: async () => { throw new Error("no workers") }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
    }
    const store = makeStore(io, UNSPLIT)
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

  test("each refresh accounts for that read's cost, not every earlier read too", async () => {
    const tend = await stand(() => page({ cost: 100, remaining: 4000, limit: 5000, resetAt }))
    expect(tend.store.read().budget?.cost).toBe(100)
    tend.wait(4)
    await tend.store.tick()
    expect(tend.reads()).toBe(2)
    expect(tend.store.read().budget?.cost).toBe(100)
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
