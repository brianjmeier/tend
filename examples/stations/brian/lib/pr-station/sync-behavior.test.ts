import { UNSPLIT } from "./testing/side"
import { NO_CLIMB } from "./memory"
import { NO_BOT_ROUNDS } from "./testing/world"
import { memoryLeases } from "./testing/leases"
import { stationIoFixture } from "../../testing/station-io"

import { expect, test } from "bun:test"
import { ALWAYS_WORKING } from "./testing/hours";
import { conversationTestKit, requestTestKit, agentCaller } from "tend/testing"
import { mkdir, mkdtemp, readFile, realpath, rename, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ActionProps, StationProps, Tend } from "tend"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { settingsOf } from "../prs-settings"
import type { WorkerCard } from "../worker-delegation"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"
import { makeStore } from "./store"
import type { PrsDraw } from "./view"
import { EMPTY_MEMORY, HELD_SECTION, PR_BOARD } from "./memory"
import { remember } from "../lanes/memory"
import { emptyLedger } from "../rules-engine"
import { factsOf, page, stacks } from "./testing/board"
import { graphqlStdoutOf, nodeOf, tendOf } from "./testing/tend"
import { fixBrief } from "./briefs"
import type { PrExplanation } from "./store"
import { DEV, headOf, ME, NOW, type World } from "./testing/world"
import type { Io } from "./lanes"
import { NO_ITEMS } from "../item-shapes"
import { itemsPath, publishItems } from "../published-items"
import { prsPath, readPrs } from "../published-prs"
import { projectPeerGuidance } from "../projects/peer-guidance"
import { R16_DRIVES_WORK } from "../../testing/r16-fence"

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
    { number: 2, author: ME, base: "a", ci: "failing", remembered: { muted: true } },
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
    now: () => 100,
    cheap: { ask: async () => ({ trouble: "no cheap model here" }) },
    file: { read: async () => null, write: async () => {}, exists: async () => true },
    github: { headChecks: async () => ({ kind: "not-asked" as const }), hasComment: async () => false, graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, updateBranch: async () => { throw new Error("no rebase here") }, compare: async () => { throw new Error("no compare here") }, pushed: async () => { throw new Error("no compare here") }, comment: async () => {}, reply: async () => {}, postComment: async () => 1, editComment: async () => "edited" as const, deleteComment: async () => "deleted" as const, requestReview: async () => {}, dismissReview: async () => {}, label: async () => {}, setDraft: async (_n, draft) => { draftCalls.push(draft) } },
    roster: async () => [], reports: { take: async () => null }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {}, log: () => {}, toWorkers: async () => "sent",
    workers: { findOrCreate: async () => { if (fail) throw new Error("Host is offline"); return { session: { id: "worker", running: true, heldBy: null, startedAt: 100, lastActiveAt: 100, checkout: "" }, isNew: true } }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
  }
  const store = makeStore(io, UNSPLIT, { prs: [{ gh, memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }], refreshedAt: 100 })
  await store.actions.review(1, null, { by: "user" })
  expect(store.rows()[0]).toMatchObject({ plate: "queued", headline: "Pending review", pending: "review" })
  await store.tick()
  expect(store.rows()[0]).toMatchObject({ plate: "needsYou", pending: null })
  expect(store.rows()[0]!.actionError).toContain("Host is offline")
  fail = false
  await store.actions.review(1, null, { by: "user" })
  await store.tick()
  expect(store.rows()[0]).toMatchObject({ plate: "working", headline: "reviewing", pending: null, actionError: null })
  await expect(store.actions.setDraft(1, true)).rejects.toThrow("Only your pull requests")
  const own = makeStore(io, UNSPLIT, { prs: [{ gh: { ...gh, author: DEV }, memory: EMPTY_MEMORY, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }], refreshedAt: 100 })
  await own.actions.setDraft(1, true)
  expect(own.rows()[0]).toMatchObject({ isDraft: true, plate: "yourDrafts" })
  await own.actions.setDraft(1, false)
  expect(own.rows()[0]).toMatchObject({ isDraft: false, plate: "yours" })
  expect(draftCalls).toEqual([true, false])
})

test("words a PR's worker could not be brought back for tell the sender the PR, the worker and that it is safe to retry", async () => {
  const gh = factsOf({ number: 4047, author: DEV }, { prs: [] })
  const fixer = { id: "sess-e6e5c274-0650", running: false, heldBy: null, checkout: "/clones/pr", startedAt: 1, lastActiveAt: 1, offBoard: true as const }
  const memory = remember(EMPTY_MEMORY, { kind: "started", relayed: null, session: fixer, stamp: gh.head }, "fix")
  const unused = async (): Promise<never> => { throw new Error("unused") }
  const io: Io = {
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 1, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, botRoundLimit: 3, statePath: "unused" },
    pause: () => new Promise(() => {}),
    githubLine: () => null,
    backlog: async () => NO_ITEMS, revisions: { open: async () => {}, unmoved: async () => {}, standing: async () => [], forget: async () => {} }, tickets: { fileAndSpec: unused, standing: async () => [], forget: async () => {} },
    backlogStation: "backlog",
    station: "fixers",
    fileStamp: async () => null,
    isLeaseReady: async () => false, isCheckerAnswering: async () => false, hasSavedDecisionSince: async () => false, leases: memoryLeases(),
    lead: { mail: async () => {} },
      callers: { mail: async () => {} },
    sessions: { list: async () => [], stamp: async () => {}, rename: async () => {} },
    git: { pushPrepared: unused, squash: unused }, reviewer: { restart: async () => {}, resetTo: async () => {} }, fileReport: async () => {}, transcriptOf: async () => "", metCheckerOutage: async () => false,
    now: () => 100,
    cheap: { ask: async () => ({ trouble: "no cheap model here" }) },
    file: { read: async () => null, write: async () => {}, exists: async () => true },
    github: { headChecks: async () => ({ kind: "not-asked" as const }), hasComment: async () => false, graphql: unused, head: unused, post: unused, autoMerge: unused, updateBranch: unused, compare: unused, pushed: unused, comment: unused, reply: async () => {}, postComment: unused, editComment: unused, deleteComment: unused, requestReview: unused, dismissReview: unused, label: unused },
    roster: async () => [], reports: { take: async () => null }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {}, log: () => {}, toWorkers: async () => "sent",
    workers: {
      findOrCreate: unused, stop: unused, retire: unused, send: unused,
      relay: async (session) => { throw new Error(`Could not bring back the worker ${session.id}, twice: the hook did not answer within 60 seconds. It stays in the archive; it is safe to retry.`) },
    },
  }
  const store = makeStore(io, UNSPLIT, { prs: [{ gh, memory, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }], refreshedAt: 100 })
  const sent = store.actions.send(4047, "Rebase onto main", { by: "user" })
  await expect(sent).rejects.toThrow("#4047")
  await expect(sent).rejects.toThrow("sess-e6e5c274-0650")
  await expect(sent).rejects.toThrow("it is safe to retry")
})

test("one PR's refusal is written on its row; the lane goes on to the others and the tick completes", async () => {
  const one = factsOf({ number: 1, author: DEV, ci: "failing", failingChecks: ["unit"] }, { prs: [] })
  const two = factsOf({ number: 2, author: DEV, ci: "failing", failingChecks: ["unit"] }, { prs: [] })
  const started: number[] = []
  const io: Io = {
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 5, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, botRoundLimit: 3, statePath: "unused" },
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
    now: () => 100,
    cheap: { ask: async () => ({ trouble: "no cheap model here" }) },
    file: { read: async () => null, write: async () => {}, exists: async () => true },
    github: { headChecks: async () => ({ kind: "not-asked" as const }), hasComment: async () => false, graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, updateBranch: async () => { throw new Error("no rebase here") }, compare: async () => { throw new Error("no compare here") }, pushed: async () => { throw new Error("no compare here") }, comment: async () => {}, reply: async () => {}, postComment: async () => 1, editComment: async () => "edited" as const, deleteComment: async () => "deleted" as const, requestReview: async () => {}, dismissReview: async () => {}, label: async () => {} },
    roster: async () => [], reports: { take: async () => null }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {}, log: () => {}, toWorkers: async () => "sent",
    workers: {
      findOrCreate: async (_remembered, { branch }) => {
        if (branch === one.headRef) throw new Error("The workspace policy refuses this branch.")
        started.push(2)
        return { session: { id: "worker", running: true, heldBy: null, startedAt: 100, lastActiveAt: 100, checkout: "" }, isNew: true }
      },
      send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {},
    },
  }
  const store = makeStore(io, UNSPLIT, { prs: [{ gh: one, memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, { gh: two, memory: EMPTY_MEMORY, secondPass: null, parent: null, providerWallUntil: 0, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }], switches: { fixing: "on", reviewing: "off" }, refreshedAt: 100 })
  await store.tick()
  expect(started).toEqual([2])
  expect(store.rows().find((row) => row.number === 1)?.actionError).toContain("The workspace policy refuses this branch.")
  expect(store.rows().find((row) => row.number === 2)).toMatchObject({ plate: "working", actionError: null })
})

test("a prs.json an older Tend wrote without a rules ledger is refused with the way back; a newer file is refused", async () => {
  const ioOf = (text: string): Io => ({
    settings: { me: DEV, reviewBot: "bot", owner: "a", repo: "b", workspaceRepo: "monorepo", capacity: 5, flakyTickets: { team: "THE", project: "Flaky tests" }, guided: null, firstLine: null, workingHours: ALWAYS_WORKING, reviewWindowHours: 24, botRoundLimit: 3, statePath: "prs.json" },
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
    now: () => 100,
    cheap: { ask: async () => ({ trouble: "no cheap model here" }) },
    file: { read: async (path) => path === "prs.json" ? text : null, write: async () => {}, exists: async () => true },
    github: { headChecks: async () => ({ kind: "not-asked" as const }), hasComment: async () => false, graphql: async () => { throw new Error("unexpected refresh") }, head: async () => ({ head: headOf(1), isDraft: true, baseRef: "main" }), post: async () => {}, autoMerge: async () => {}, updateBranch: async () => { throw new Error("no rebase here") }, compare: async () => { throw new Error("no compare here") }, pushed: async () => { throw new Error("no compare here") }, comment: async () => {}, reply: async () => {}, postComment: async () => 1, editComment: async () => "edited" as const, deleteComment: async () => "deleted" as const, requestReview: async () => {}, dismissReview: async () => {}, label: async () => {} },
    roster: async () => [], reports: { take: async () => null }, configuration: () => null, ledger: { append: async () => {} }, warn: () => {}, log: () => {}, toWorkers: async () => "sent",
    workers: { findOrCreate: async () => { throw new Error("no workers") }, send: async () => {}, relay: async () => {}, stop: async () => {}, retire: async () => {} },
  })
  await expect(makeStore(ioOf(JSON.stringify({ version: 3, switches: { fixing: "ask" }, memories: { "7": { ...EMPTY_MEMORY, handled: { fix: "h1" } } } })), UNSPLIT).load()).rejects.toThrow("prs.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename prs.json away and start this one again.")
  await expect(makeStore(ioOf(JSON.stringify({ version: 6, switches: {}, memories: {} })), UNSPLIT).load()).rejects.toThrow("prs.json is version 6; this build reads 5")
})

test("a prs.json an older Tend wrote, without a rules ledger, leaves the board unreadable with the way back until it is renamed away", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-unreadable-")))
  try {
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    await mkdir(dirname(settings.statePath), { recursive: true })
    await writeFile(settings.statePath, JSON.stringify({ version: 4, switches: { fixing: "on", reviewing: "on" }, memories: {} }))
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => 100, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const draws: PrsDraw[] = []
    const tend = { draw: async (draw: PrsDraw) => { draws.push(draw) } } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], requests: [], fallback: null, caller: { kind: "user" }, agentChoice: { kind: "not-requested" }, signal: new AbortController().signal } as unknown as StationProps & ActionProps
    const sentence = "prs.json was written by an older Tend and carries no rules ledger. Stop its workers in that build, then rename prs.json away and start this one again."
    await station.loop!.run(tend, ctx)
    expect(draws.at(-1)).toMatchObject({ unreadable: sentence, rows: [] })
    await expect(Promise.resolve(station.actions!.fixing!.run(tend, { mode: "on" } as never, ctx))).rejects.toThrow(sentence)
    await station.loop!.run(tend, ctx)
    expect(draws.at(-1)).toMatchObject({ unreadable: sentence, rows: [] })
    await rename(settings.statePath, `${settings.statePath}.pre-rules`)
    await station.actions!.fixing!.run(tend, { mode: "off" } as never, ctx)
    expect(draws.at(-1)).toMatchObject({ unreadable: null, switch: { name: "fixing", mode: "off" } })
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("a fresh prs.json with both switches off starts no fixer and no review of another's PR, whatever each PR owes or asks; his own PRs are self-reviewed", async () => {
  const tend = await tendOf({ prs: [
    { number: 1, author: DEV, ci: "failing", failingChecks: ["unit"] },
    { number: 2, author: DEV, hasConflicts: true },
    { number: 3, requestedReviewers: [ME], ci: "green" },
  ] })
  await tend.tick()
  await tend.tick()
  const started = tend.happened.flatMap((event) => event.kind === "started" ? [event] : [])
  expect(started.map((event) => event.pr).sort()).toEqual([1, 2])
  expect(started.every((event) => event.goal.includes(`Review PR #${event.pr}`) && event.goal.includes("reviewed as it opens"))).toBe(true)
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

test("a fixer on a PR whose ticket is in a project is shown its project's other sessions and the fence; a fixer on a PR in no project is not", async () => {
  const world: World = {
    backlog: { source: "backlog", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }], tickets: [{ key: "THE-4932", project: "namer" }] } },
    prs: [{ number: 1, author: ME, ci: "failing", branch: "brian/the-4932-namer", remembered: { selfReviewedAtHead: true } }, { number: 2, author: ME, ci: "failing", branch: "brian/tidy-docs", remembered: { selfReviewedAtHead: true } }],
  }
  const tend = await tendOf(world)
  await tend.tick()
  await tend.press.fix(1)
  await tend.press.fix(2)
  await tend.tick()
  const goals = new Map(tend.happened.flatMap((event) => (event.kind === "started" ? [[event.pr, event.goal] as const] : [])))
  expect(goals.get(1)).toContain(projectPeerGuidance("backlog"))
  expect(goals.get(1)).not.toMatch(R16_DRIVES_WORK)
  expect(goals.get(2)).toBeDefined()
  expect(goals.get(2)).not.toContain("## Your project's other sessions")
})

test("a PR whose session wears a project ref files under that project, over its branch's ticket; a PR nobody works files by its ticket", async () => {
  const index = { prefixes: ["THE"], projects: [{ id: "namer", name: "Worker namer" }, { id: "inbox", name: "Inbox" }], tickets: [{ key: "THE-4932", project: "namer" }, { key: "THE-80", project: "inbox" }] }
  const world: World = {
    backlog: { source: "backlog", publishedAt: 0, items: [], index },
    refs: { "fixer-1": [{ kind: "ticket", id: "THE-4932" }, { kind: "project", id: "inbox" }], "fixer-3": [{ kind: "project", id: "inbox" }] },
    prs: [
      { number: 1, author: ME, branch: "brian/the-4932-namer", remembered: { session: { id: "fixer-1", state: "resting", role: "fix" } } },
      { number: 2, author: ME, branch: "brian/the-4932-stamp" },
      { number: 3, author: ME, branch: "frontline-c3d4", remembered: { session: { id: "fixer-3", state: "resting", role: "fix" } } },
    ],
  }
  const tend = await tendOf(world)
  await tend.tick()
  const projectOf = new Map(Object.values(tend.cells()).flat().flatMap((cell) => cell.prs.map((pr) => [pr, cell.project] as const)))
  expect([1, 2, 3].map((pr) => projectOf.get(pr))).toEqual(["Inbox", "Worker namer", "Inbox"])
})

test("the explain action takes only a PR and returns current work and opening moves without writes", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-explain-")))
  try {
    const now = Date.parse(NOW)
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    const world: World = { prs: [{ number: 3676, author: ME, ci: "failing" }] }
    const kit = conversationTestKit()
    const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
    const commands: string[][] = []
    const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
      commands.push([...argv])
      if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
      return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, [nodeOf(world.prs![0]!, world, now, now - 60_000)]) }
    } }) } }
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    world.me = settings.me
    await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
    await writeFile(settings.statePath, JSON.stringify({ version: 5, switches: { fixing: "off", reviewing: "off" }, memories: {}, engine: emptyLedger() }), { mode: 0o600 })
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const draws: PrsDraw[] = []
    const tend = { sessions: kit.sessions, requests: requests.handle("fixers"), draw: async (draw: PrsDraw) => { draws.push(draw) } } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], ...requests.props("fixers"), fallback: null, caller: { kind: "user" }, agentChoice: { kind: "not-requested" }, signal: new AbortController().signal } as unknown as StationProps & ActionProps
    await station.loop!.run(tend, ctx)
    const before = await Bun.file(settings.statePath).text()
    const calls = commands.length
    const explanation = await station.actions!.explain!.run(tend, { pr: 3676 } as never, ctx) as PrExplanation
    expect(explanation.lanes.fix.decision).toMatchObject({ kind: "refused", name: "isAllowed" })
    expect(explanation.lanes.fix.outstanding.map((entry) => entry.id)).toEqual([`ci:${headOf(3676)}`])
    expect(explanation.lanes.fix.wouldOpen.map((entry) => entry.moves)).toEqual([["Fixing on"], ["Press Fix"]])
    expect(await Bun.file(settings.statePath).text()).toBe(before)
    expect(commands).toHaveLength(calls)
    expect(kit.props()).toEqual([])
    expect(draws.at(-1)!.switch).toEqual({ name: "fixing", mode: "off" })
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("the station's report action refuses a person, and a worker no pull request remembers, filing nothing", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-report-")))
  try {
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
    await writeFile(settings.statePath, JSON.stringify({ version: 5, switches: { fixing: "off", reviewing: "off" }, memories: {}, engine: emptyLedger() }), { mode: 0o600 })
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => 100, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const tend = { draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
    const called = (caller: ActionProps["caller"]) => ({ id: "fixers", title: "Pull Requests", machine: "local", sessions: [], requests: [], fallback: null, caller, agentChoice: { kind: "not-requested" } }) as unknown as ActionProps
    const nothing = { kind: "nothing", reason: "already green" } as never
    await expect(Promise.resolve(station.actions!.report!.run(tend, nothing, called({ kind: "user" })))).rejects.toThrow("Only a worker files a report.")
    await expect(Promise.resolve(station.actions!.report!.run(tend, nothing, called(agentCaller("sess-9"))))).rejects.toThrow("No pull request remembers session sess-9")
    expect(await Bun.file(join(dirname(settings.statePath), "prs.reports.json")).exists()).toBe(false)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("the station's report action files a worker's report naming its own PR, and the next pass shows it on the row; another PR's number and a person's report are refused", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-report-")))
  try {
    const now = Date.parse(NOW)
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    const world: World = { prs: [{ number: 1, author: ME, ci: "failing" }] }
    const fixed = await tendOf(world)
    await fixed.press.fix(1)
    await fixed.tick()
    const assignmentId = fixed.explain(1).lanes.fix.assigned[0]!.assignmentIds[0]!
    const kit = conversationTestKit()
    const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
    const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
      if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
      return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, [nodeOf(world.prs![0]!, world, now, now - 60_000)]) }
    } }) } }
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    world.me = settings.me
    await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
    await writeFile(settings.statePath, fixed.stateFile(), { mode: 0o600 })
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const draws: PrsDraw[] = []
    const tend = { sessions: kit.sessions, requests: requests.handle("fixers"), board: { read: async ({ session }: { session: string }) => ({ boards: session === "sess-1" ? { [PR_BOARD]: { shapes: [{ id: "ask", kind: "text", group: HELD_SECTION.ask }] } } : {} }) }, draw: async (draw: PrsDraw) => { draws.push(draw) } } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], ...requests.props("fixers"), fallback: null, caller: { kind: "user" }, agentChoice: { kind: "not-requested" }, signal: new AbortController().signal } as unknown as StationProps & ActionProps
    const question = { kind: "question", question: "Rename the export or keep it?", head: headOf(1), options: [], assignmentId } as never
    await station.loop!.run(tend, ctx)
    await expect(Promise.resolve(station.actions!.report!.run(tend, question, ctx))).rejects.toThrow("Only a worker files a report.")
    const named = (pr: number) => ({ ...(question as object), pr }) as never
    await expect(Promise.resolve(station.actions!.report!.run(tend, named(2), { ...ctx, caller: agentCaller("sess-1") }))).rejects.toThrow("This session works on #1.")
    expect(await station.actions!.report!.run(tend, named(1), { ...ctx, caller: agentCaller("sess-1") })).toEqual({ accepted: true, pr: 1 })
    await station.loop!.run(tend, ctx)
    expect(draws.at(-1)!.rows.find((row) => row.number === 1)).toMatchObject({ plate: "needsYou", headline: "asks you · Rename the export or keep it?" })
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("a Worker's words on Fix ride the brief under the callsign the daemon stamped on its call, though PRs holds no session of it", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-fix-words-")))
  try {
    const now = Date.parse(NOW)
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    const world: World = { prs: [{ number: 1, author: ME, ci: "failing" }] }
    const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
    const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
      if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
      return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, [nodeOf(world.prs![0]!, world, now, now - 60_000)]) }
    } }) } }
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    world.me = settings.me
    await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
    await writeFile(settings.statePath, JSON.stringify({ version: 5, switches: { fixing: "off", reviewing: "off" }, memories: {}, engine: emptyLedger() }), { mode: 0o600 })
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const tend = { sessions: conversationTestKit().sessions, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }) }, draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], ...requests.props("fixers"), fallback: null, caller: { kind: "user" }, agentChoice: { kind: "not-requested" }, checked: null, signal: new AbortController().signal } as unknown as StationProps & ActionProps
    await station.loop!.run(tend, ctx)
    await station.actions!.fix!.run(tend, { pr: 1, instruction: "look at the flake" } as never, { ...ctx, caller: { ...agentCaller("sess-worker"), callsign: "swift-heron" } })
    const instruction = JSON.parse(await readFile(settings.statePath, "utf8")).memories["1"].instruction
    expect(instruction).toEqual({ by: "agent", callsign: "swift-heron", sessionId: "sess-worker", brian: null, text: "look at the flake" })
    const brief = fixBrief({ gh: factsOf(world.prs![0]!, world), memory: { ...EMPTY_MEMORY, instruction }, parent: null, providerWallUntil: 0, secondPass: null, filings: [], droppedAutoMerge: null, workflowScope: null, heldElsewhere: null, lease: null, gates: [], climb: NO_CLIMB, botRounds: NO_BOT_ROUNDS }, settings.me)
    expect(brief.endsWith("\nswift-heron says: look at the flake")).toBe(true)
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("each GitHub read publishes the open pull requests as drawn, each with its ticket, the project its row files under, its state dot and plate word, beside the station and when it read, for Backlog's project desk to read without asking GitHub again; a pass stopped while it hangs names the step it waited on", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-published-")))
  try {
    let now = Date.parse(NOW)
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    await publishItems(itemsPath(environment, "backlog"), { source: "Linear · THE", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }], tickets: [{ key: "THE-1", project: "p-namer" }] } })
    const world: World = { prs: [{ number: 1, author: ME, ci: "failing", branch: "brian/the-1-namer" }] }
    const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
      if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
      return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, [nodeOf(world.prs![0]!, world, now, now - 60_000)]) }
    } }) } }
    const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
    world.me = settings.me
    await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
    await writeFile(settings.statePath, JSON.stringify({ version: 5, switches: { fixing: "off", reviewing: "off" }, memories: {}, engine: emptyLedger() }), { mode: 0o600 })
    const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
    const draws: PrsDraw[] = []
    const tend = { sessions: conversationTestKit().sessions, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }) }, draw: async (draw: PrsDraw) => { draws.push(draw) } } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], ...requests.props("fixers"), fallback: null, signal: new AbortController().signal } as unknown as StationProps
    expect(await readPrs(prsPath(environment, "fixers"))).toEqual({ kind: "unpublished" })
    await station.loop!.run(tend, ctx)
    const published = (readAt: number) => {
      const row = draws.at(-1)!.rows[0]!
      return { kind: "published" as const, published: { station: "fixers", readAt: new Date(readAt).toISOString(), prs: [{ number: 1, title: row.title, url: row.url, ticket: "THE-1", project: "p-namer", state: row.state, word: row.plateLabel }] } }
    }
    const firstRead = Date.parse(NOW)
    expect(await readPrs(prsPath(environment, "fixers"))).toEqual(published(firstRead))
    now += 10 * 60_000
    await station.loop!.run(tend, ctx)
    expect(await readPrs(prsPath(environment, "fixers"))).toEqual(published(now))
    const pass = new AbortController()
    const hanging = { ...tend, draw: () => { pass.abort(new Error("past its deadline")); return new Promise<never>(() => {}) } } as unknown as Tend<PrsDraw, WorkerCard>
    await expect(Promise.resolve(station.loop!.run(hanging, { ...ctx, signal: pass.signal }))).rejects.toThrow("the pass was stopped while it waited on drawing")
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})

test("a session moved into PRs wearing a ticket of a project is stamped with it on arrival, every ref kept; the Fixers lead and a session on no ticket are left as they are", async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-arrival-")))
  try {
    const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
    await publishItems(itemsPath(environment, "backlog"), { source: "Linear · THE", publishedAt: 0, items: [], index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }], tickets: [{ key: "THE-1", project: "p-namer" }] } })
    const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
    const station = createPrsStation(UNSPLIT, profile, { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }, { now: () => 100, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
    const kit = conversationTestKit()
    const tend = { sessions: kit.sessions } as unknown as Tend<PrsDraw, WorkerCard>
    const ctx = { id: "fixers", title: "Pull Requests", machine: "local", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal } as unknown as StationProps
    const arrive = async (refs: { kind: string; id: string }[]) => {
      const { id } = await kit.sessions.spawn({ displayName: "Moved in", refs, conversation: { keepAlive: false } })
      await station.arrival!.run(tend, { id, displayName: "Moved in", refs, alive: true }, ctx)
      return kit.get(id).refs
    }
    const namer = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } }
    expect(await arrive([{ kind: "ticket", id: "THE-1" }, { kind: "pr", id: "#7" }])).toEqual([{ kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }, { kind: "pr", id: "#7" }, namer])
    expect(await arrive([{ kind: "pr", id: "#7" }])).toEqual([{ kind: "pr", id: "#7" }])
    expect(await arrive([{ kind: "fixers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }])).toEqual([{ kind: "fixers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }])
  } finally {
    await rm(scratch, { recursive: true, force: true })
  }
})
