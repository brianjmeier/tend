import { expect, test } from "bun:test"
import { makeStore } from "./store"
import { EMPTY_MEMORY } from "./memory"
import { factsOf, page, stacks } from "./testing/board"
import { tendOf } from "./testing/tend"
import { DEV, headOf, ME, type World } from "./testing/world"
import type { Io } from "./lanes"
import { NO_PROJECTS } from "./lib/inbox"
import { NO_ITEMS } from "./lib/item-shapes"
import { rowOf } from "./view"

test("a review the reviewer holds waits for Post, whatever the switch", async () => {
  const tend = await tendOf({ switches: { reviewing: "on" }, prs: [{ number: 1, requestedReviewers: [ME] }] })
  await tend.tick()
  await tend.reports.review("sess-1", { pr: 1, hold: true })
  await tend.tick()
  expect(tend.happened.filter((event) => event.kind === "posted")).toEqual([])
  expect(tend.seen()[0]).toMatchObject({ plate: "needsYou", press: "Post" })
})

test("muting removes a stack member from active work; own drafts stay separate", () => {
  const prs: World = { prs: [
    { number: 1, author: ME, branch: "a", isDraft: true },
    { number: 2, author: ME, base: "a", ci: "failing", remembered: { muted: "atHead" } },
    { number: 3, isDraft: true },
  ] }
  expect(page(prs)).toMatchObject({ needs: [], running: [], idle: [1, 3, 2] })
  expect(stacks(prs).idle).toEqual([{ root: 1, under: [] }, { root: 3, under: [] }, { root: 2, under: [] }])
})

test("a fix awaiting Brian precedes ordinary review requests", () => {
  const result = page({ prs: [
    { number: 1, requestedReviewers: [ME], waitingHours: 100 },
    { number: 2, author: ME, remembered: { fix: { state: "question", question: "Push these commits?" } } },
  ] })
  expect(result.needs).toEqual([2, 1])
})

test("queued work remains Pending until launch and failed launch restores its prior state", async () => {
  const gh = factsOf({ number: 1, requestedReviewers: [ME] }, { prs: [] })
  let fail = true
  const draftCalls: boolean[] = []
  const io: Io = {
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 1, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, statePath: "unused" },
    backlog: async () => NO_ITEMS,
      git: { pushPrepared: async () => { throw new Error("no push here") } }, fileReport: async () => {}, transcriptOf: async () => "",
    now: () => 100,
    file: { read: async () => null, write: async () => {} },
    github: { graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, comment: async () => {}, requestReview: async () => {}, setDraft: async (_n, draft) => { draftCalls.push(draft) } },
    roster: async () => [], reports: { take: async () => null }, ledger: { append: async () => {} }, toWorkers: async () => {},
    workers: { findOrCreate: async () => { if (fail) throw new Error("Host is offline"); return { session: { id: "worker", running: true, startedAt: 100, lastActiveAt: 100, checkout: "" }, isNew: true } }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
  }
  const store = makeStore(io, { prs: [{ gh, memory: EMPTY_MEMORY, parent: null }], refreshedAt: 100 })
  await store.actions.review(1, null, "user")
  expect(store.rows()[0]).toMatchObject({ plate: "working", headline: "Pending review", pending: "review" })
  await store.tick()
  expect(store.rows()[0]).toMatchObject({ plate: "needsYou", pending: null })
  expect(store.rows()[0]!.actionError).toContain("Host is offline")
  fail = false
  await store.actions.review(1, null, "user")
  await store.tick()
  expect(store.rows()[0]).toMatchObject({ plate: "working", headline: "reviewing", pending: null, actionError: null })
  await expect(store.actions.setDraft(1, true)).rejects.toThrow("Only your pull requests")
  const own = makeStore(io, { prs: [{ gh: { ...gh, author: DEV }, memory: EMPTY_MEMORY, parent: null }], refreshedAt: 100 })
  await own.actions.setDraft(1, true)
  expect(own.rows()[0]).toMatchObject({ isDraft: true, plate: "yourDrafts" })
  await own.actions.setDraft(1, false)
  expect(own.rows()[0]).toMatchObject({ isDraft: false, plate: "yours" })
  expect(draftCalls).toEqual([true, false])
})

test("one PR's refusal is written on its row; the lane goes on to the others and the tick completes", async () => {
  const one = factsOf({ number: 1, author: DEV, ci: "failing", failingChecks: ["unit"] }, { prs: [] })
  const two = factsOf({ number: 2, author: DEV, ci: "failing", failingChecks: ["unit"] }, { prs: [] })
  const started: number[] = []
  const io: Io = {
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 5, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, statePath: "unused" },
    backlog: async () => NO_ITEMS,
      git: { pushPrepared: async () => { throw new Error("no push here") } }, fileReport: async () => {}, transcriptOf: async () => "",
    now: () => 100,
    file: { read: async () => null, write: async () => {} },
    github: { graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, comment: async () => {}, requestReview: async () => {} },
    roster: async () => [], reports: { take: async () => null }, ledger: { append: async () => {} }, toWorkers: async () => {},
    workers: {
      findOrCreate: async (_remembered, { branch }) => {
        if (branch === one.headRef) throw new Error("The workspace policy refuses this branch.")
        started.push(2)
        return { session: { id: "worker", running: true, startedAt: 100, lastActiveAt: 100, checkout: "" }, isNew: true }
      },
      send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {},
    },
  }
  const store = makeStore(io, { prs: [{ gh: one, memory: EMPTY_MEMORY, parent: null }, { gh: two, memory: EMPTY_MEMORY, parent: null }], switches: { fixing: "on", reviewing: "off" }, refreshedAt: 100 })
  await store.tick()
  expect(started).toEqual([2])
  expect(store.rows().find((row) => row.number === 1)?.actionError).toContain("The workspace policy refuses this branch.")
  expect(store.rows().find((row) => row.number === 2)).toMatchObject({ plate: "working", actionError: null })
})

test("a prs.json from the three-stop rail reads ask and auto as on, drops the watch and the waiting proposal, keeps the rest, and reads a drafted review of its as held with no reason — the row says Review ready and the verdict, no held clause; a newer file is refused", async () => {
  const onDisk = new Map<string, string>()
  const ioOf = (text: string): Io => ({
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 5, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, statePath: "prs.json" },
    backlog: async () => NO_ITEMS,
      git: { pushPrepared: async () => { throw new Error("no push here") } }, fileReport: async () => {}, transcriptOf: async () => "",
    now: () => 100,
    file: { read: async (path) => path === "prs.json" ? text : null, write: async (path, written) => { onDisk.set(path, written) } },
    github: { graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, comment: async () => {}, requestReview: async () => {} },
    roster: async () => [], reports: { take: async () => null }, ledger: { append: async () => {} }, toWorkers: async () => {},
    workers: { findOrCreate: async () => { throw new Error("no workers") }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
  })
  const store = makeStore(ioOf(JSON.stringify({
    version: 3,
    switches: { fixing: "ask", reviewing: "auto" },
    memories: {
      "7": { ...EMPTY_MEMORY, watch: "auto", wants: "review", mutedAt: "*", handled: { fix: "h1" } },
      "8": { ...EMPTY_MEMORY, draft: { kind: "reviewed", head: headOf(8), summary: "one nit", verdict: "REQUEST_CHANGES", findings: ["the nit"] } },
    },
  })))
  await store.load()
  expect(store.read().switches).toEqual({ fixing: "on", reviewing: "on" })
  expect(store.read().memories.get(7)).toEqual({ ...EMPTY_MEMORY, mutedAt: "*", handled: { fix: "h1" } })
  const held = store.read().memories.get(8)!
  expect(held.draft).toEqual({ kind: "reviewed", head: headOf(8), summary: "one nit", verdict: "REQUEST_CHANGES", findings: ["the nit"], land: false, heldFor: [], why: "" })
  expect(rowOf({ gh: factsOf({ number: 8 }, { prs: [] }), memory: held, parent: null }, DEV, store.read().switches, 100, NO_PROJECTS, () => null)).toMatchObject({ plate: "needsYou", press: "post", headline: "Review ready · Changes requested" })
  await store.actions.setSwitch("fixing", "off")
  expect(JSON.parse(onDisk.get("prs.json")!)).toMatchObject({ version: 4, switches: { fixing: "off", reviewing: "on" } })
  await expect(makeStore(ioOf(JSON.stringify({ version: 5, switches: {}, memories: {} }))).load()).rejects.toThrow("prs.json is version 5; this build reads 4")
})

test("each tick reads what Backlog last published: a PR files under its project once the index names its ticket", async () => {
  const world: World = { prs: [{ number: 1, requestedReviewers: [ME], branch: "brian/the-4932-namer" }, { number: 2, requestedReviewers: [ME], branch: "brian/the-4933-stamp" }] }
  const tend = await tendOf(world)
  await tend.tick()
  expect(tend.cells().needs).toEqual([{ project: null, headed: false, prs: [1, 2] }])
  world.backlog = { source: "backlog", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }], tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-4933", project: "namer" }] } }
  expect(tend.cells().needs).toEqual([{ project: null, headed: false, prs: [1, 2] }])
  await tend.tick()
  expect(tend.cells().needs).toEqual([{ project: "Worker namer", headed: true, prs: [1, 2] }])
})

test("a PR on a bare branch files under the ticket whose builder opened it, in the repository PRs works in; a branch or title that names a ticket still wins", async () => {
  const builtBy = (prs: number[], repository = "monorepo") => ({ kind: "ticket" as const, id: "THE-4932", key: "THE-4932", title: "Namer", isDone: false, url: "", repository, prs })
  const index = { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }], tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-80", project: "inbox" }] }
  const world: World = {
    backlog: { source: "backlog", publishedAt: 0, items: [builtBy([1, 2]), { ...builtBy([3], "tend"), id: "THE-80", key: "THE-80" }], index },
    prs: [{ number: 1, requestedReviewers: [ME], branch: "frontline-a1b2" }, { number: 2, requestedReviewers: [ME], branch: "brian/the-80-inbox" }, { number: 3, requestedReviewers: [ME], branch: "frontline-c3d4" }],
  }
  const tend = await tendOf(world)
  await tend.tick()
  expect(tend.cells().needs).toEqual([
    { project: "Worker namer", headed: false, prs: [1] },
    { project: "Inbox", headed: false, prs: [2] },
    { project: null, headed: false, prs: [3] },
  ])
})
