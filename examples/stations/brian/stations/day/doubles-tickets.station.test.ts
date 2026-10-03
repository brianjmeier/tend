import { beforeEach as resetIds } from "bun:test";
import { stationIoFixture } from "../../testing/station-io";
import { afterEach, beforeEach, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { canonicalJson, type ActionProps, type GrantCallSummary, type ManagedWork, type Tend } from "tend"
import { requestTestKit } from "tend/testing"

import type { Block } from "./block"
import { createDayStation, type DayDraw } from "./station"
import { grantEpochOf } from "./doubles/claims"
import { DOUBLE_REF_KIND } from "./doubles/dispatch"
import { dayDoubleRoot, readDoubleClaimBook } from "./doubles/store"
import { EXAMPLE_WORKFLOW_SETTINGS } from "./example-settings"
import type { DayWorkerLifecycleFact } from "./lib/day-worker-feed"
import { FILE_TICKET, NO_ITEMS, WITHDRAW_TICKET } from "./lib/published-items"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EMPTY_STATE } from "./memory"
import { daySettingsOf } from "./settings"
import { createDayStore } from "./store"

let testIds = stationIoFixture().io.newId;
resetIds(() => { testIds = stationIoFixture().io.newId; });

/** A wait that never ends: no timer Day arms fires inside these tests unless one says so. */
const NEVER_SLEEPS = () => ({ result: new Promise<void>(() => {}), teardown: () => {} })

let environment: Readonly<Record<string, string>> = {}
beforeEach(async () => {
  environment = { XDG_STATE_HOME: await mkdtemp(join(tmpdir(), "day-double-tickets-")) }
})
afterEach(async () => {
  const root = environment.XDG_STATE_HOME
  if (root !== undefined) await rm(root, { recursive: true, force: true })
})

const utc = (iso: string): number => Date.parse(iso)
const NOTES: Block = { id: "b-notes", name: { kind: "text", line: "Tidy the notes", isResolving: false }, start: utc("2026-09-21T16:00:00Z"), end: utc("2026-09-21T18:00:00Z"), reason: "", repository: "tend" }
const STARTED = { state: "accepted" as const, requestId: "start-b-notes-1", slot: "slot-3", block: "b-notes", at: utc("2026-09-21T13:00:00Z") }
const TEND = { kind: "project" as const, id: "p-tend", name: "Tend" }
const SUGGESTED = "Fold the intake notes into the flow"
const FILED = { item: { kind: "ticket", id: "t-123", key: "THE-123", title: SUGGESTED, isDone: false, url: "", repository: "" }, source: "Tracker · THE" }
type SessionSummary = ActionProps["sessions"][number]
const digestOf = (value: unknown): string => createHash("sha256").update(canonicalJson(value)).digest("hex")

/** Day with one worker on its roster, AFK able to hand work to doubles, and a daemon whose grants, mail and calls the test reads. */
const dayWithAWorker = async () => {
  const path = join(environment.XDG_STATE_HOME!, "day.json")
  await createDayStore(path).save({ ...EMPTY_STATE, blocks: [NOTES], starts: [STARTED] })
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const clock = { at: utc("2026-09-21T13:35:00Z") }
  const worker = { current: { slot: "slot-3", sessionId: "s-notes", title: "Tidy the notes", work: "working", ownNeeds: false, word: "working", hand: "", at: null, lifecycle: "running", children: [] } as DayWorkerLifecycleFact }
  const station = createDayStation(profile, { ...daySettingsOf({ zone: "Europe/Madrid" }, { XDG_STATE_HOME: "/nonexistent/tend-test-state" }), statePath: path }, { newId: testIds, newGoalId: testIds, ids: testIds, sleep: NEVER_SLEEPS, environment,
    now: () => clock.at,
    names: { read: async () => NO_ITEMS },
    seats: async () => [{ slot: "slot-3", sessionId: "s-notes", requestId: "start-b-notes-1" }],
    workerFeed: async () => ({ status: "fresh", at: clock.at, workers: [worker.current] }),
    sweep: { run: async () => ({ sessionId: "report-one", recap: "", changes: [] }) },
  })
  const requests = requestTestKit({ stations: ["day", "backlog", "workers"] })
  const minted: { sessionId: string; resources: string[]; operations: string[]; epoch: string }[] = []
  const revoked: { sessionId: string; epoch: string }[] = []
  const mail: { id: string; body: string; requestId?: string }[] = []
  const archived: string[] = []
  const calls: GrantCallSummary[] = []
  const draws: DayDraw[] = []
  const tend = {
    draw: async (draw: DayDraw) => { draws.push(draw) },
    manage: (start: () => ManagedWork<unknown>) => { const work = start(); return work.result.finally(work.teardown) },
    requests: requests.handle("day"),
    sessions: {
      spawn: async (input: { refs?: { kind: string }[] }) => ({ id: input.refs?.[0]?.kind === DOUBLE_REF_KIND ? "double-notes" : `other-${draws.length}` }),
      send: async (input: { id: string; body: string; requestId?: string }) => { if (!mail.some((each) => each.requestId !== undefined && each.requestId === input.requestId)) mail.push(input) },
      messages: async () => ({ messages: [], nextRevision: 0 }),
      revive: async () => {},
      archive: async (id: string) => { archived.push(id) },
      await: async () => ({ kind: "session", state: "gone" }),
      transcript: async () => ({ items: [] }),
    },
    grants: {
      mint: async (input: (typeof minted)[number]) => { minted.push(input); return { id: `grant-${minted.length}` } },
      revoke: async (input: { sessionId: string; epoch: string }) => { revoked.push(input) },
      calls: async ({ after }: { after?: string } = {}) => ({ calls: calls.slice(after === undefined ? 0 : calls.findIndex((call) => call.id === after) + 1), next: null }),
    },
  } as unknown as Tend<DayDraw>
  const double: SessionSummary = { id: "double-notes", machine: "m", displayName: "Double", alive: true, refs: [{ kind: DOUBLE_REF_KIND, id: "s-notes" }] }
  const props = (sessions: SessionSummary[] = [double]) => ({ machine: "m", id: "day", title: "Day", sessions, ...requests.props("day"), fallback: null })
  const user = (sessions?: SessionSummary[]) => ({ ...props(sessions), caller: { kind: "user" as const } })
  const agent = (sessionId: string) => ({ ...props(), caller: { kind: "agent" as const, sessionId } })
  const run = (verb: string, input: Record<string, unknown>, as: ReturnType<typeof user> | ReturnType<typeof agent> = user()) => station.actions![verb]!.run(tend, input as never, as)
  const tick = async (sessions?: SessionSummary[]) => {
    await station.loop!.run(tend, props(sessions))
    return draws.at(-1)!
  }
  const root = dayDoubleRoot(environment, profile.state.namespace("day"))
  return { station, path, clock, worker, requests, minted, revoked, mail, archived, calls, draws, double, run, tick, user, agent, root }
}

/** While AFK: the worker proposes a north with a ticket, Day claims it for the worker's double, and the double files it through Day's own press. */
const fileWhileAway = async (day: Awaited<ReturnType<typeof dayWithAWorker>>) => {
  await day.run("afk", {})
  day.clock.at = utc("2026-09-21T13:40:00Z")
  await day.run("proposeNorth", { scope: TEND, line: "Tidy notes into the intake flow.", ticket: SUGGESTED }, day.agent("s-notes"))
  const proposalId = (await createDayStore(day.path).load()).proposals[0]!.id
  await day.tick([])
  const claim = (await readDoubleClaimBook(day.root)).claims.find((entry) => entry.ticket?.proposalId === proposalId)!
  day.clock.at = utc("2026-09-21T13:41:00Z")
  await day.run("fileProposalTicket", { id: proposalId }, day.agent("double-notes"))
  const performedInputJson = JSON.stringify({ id: proposalId })
  day.calls.push({ id: "call-file", grantId: "grant-1", epoch: grantEpochOf(claim), sessionId: "double-notes", operation: "actions.day.fileProposalTicket",
    resource: proposalId, at: "2026-09-21T13:41:00Z", outcome: "succeeded", inputHash: digestOf({ id: proposalId }) })
  day.clock.at = utc("2026-09-21T13:42:00Z")
  await day.run("recordDoubleDecision", { claimId: claim.id, workerId: "s-notes", outcome: "answered", question: SUGGESTED, options: ["file", "hold"],
    answer: "Filed it.", reason: "It is the next step of the Goal and a ticket is cheap to withdraw.", undo: "Withdraw it.", reach: "local",
    performedOperation: "actions.day.fileProposalTicket", performedInputJson }, day.agent("double-notes"))
  await day.requests.handle("backlog").settle({ id: `file-${proposalId}`, result: FILED })
  return { proposalId, claim }
}

test("a worker's ticket suggestion while AFK: its double files it, Catch up says so, and Change withdraws it", async () => {
  const day = await dayWithAWorker()
  await day.run("afk", {})
  day.clock.at = utc("2026-09-21T13:40:00Z")
  await day.run("proposeNorth", { scope: TEND, line: "Tidy notes into the intake flow.", ticket: SUGGESTED }, day.agent("s-notes"))
  const proposalId = (await createDayStore(day.path).load()).proposals[0]!.id
  await day.tick([])

  const claim = (await readDoubleClaimBook(day.root)).claims.find((entry) => entry.ticket?.proposalId === proposalId)!
  expect(claim).toMatchObject({ sessionId: "s-notes", lifecycle: "ticket-suggested", ticket: { kind: "north", title: SUGGESTED } })
  expect(day.minted).toEqual([{ sessionId: "double-notes", for: "user", resources: ["s-notes", proposalId], epoch: grantEpochOf(claim),
    operations: ["actions.day.doubleBrief", "actions.day.recordDoubleDecision", "actions.workers.readWorkerTranscript", "actions.day.fileProposalTicket", "actions.workers.replyToWorker"], review: "issuer" } as never])
  expect(day.mail.map((each) => each.body).join("\n")).toContain(`proposal ${proposalId}`)
  expect(day.mail.every((each) => each.id === "double-notes")).toBe(true)

  await expect(day.run("fileProposalTicket", { id: proposalId }, day.agent("s-stranger"))).rejects.toThrow("A double files only a ticket its own Worker suggested")
  day.clock.at = utc("2026-09-21T13:41:00Z")
  await day.run("fileProposalTicket", { id: proposalId }, day.agent("double-notes"))
  expect(day.requests.props("backlog").requests.filter((request) => request.kind === FILE_TICKET)).toMatchObject([{ id: `file-${proposalId}`, input: { title: SUGGESTED } }])
  day.calls.push({ id: "call-file", grantId: "grant-1", epoch: grantEpochOf(claim), sessionId: "double-notes", operation: "actions.day.fileProposalTicket",
    resource: proposalId, at: "2026-09-21T13:41:00Z", outcome: "succeeded", inputHash: digestOf({ id: proposalId }) })
  day.clock.at = utc("2026-09-21T13:42:00Z")
  await day.run("recordDoubleDecision", { claimId: claim.id, workerId: "s-notes", outcome: "answered", question: SUGGESTED, options: ["file", "hold"],
    answer: "Filed it.", reason: "It is the next step of the Goal and a ticket is cheap to withdraw.", undo: "Withdraw it.", reach: "local",
    performedOperation: "actions.day.fileProposalTicket", performedInputJson: JSON.stringify({ id: proposalId }) }, day.agent("double-notes"))
  await day.requests.handle("backlog").settle({ id: `file-${proposalId}`, result: FILED })

  const drawn = await day.tick()
  const row = drawn.catchUp.answered.find((each) => each.id === claim.id)!
  expect(row).toMatchObject({ question: `Ticket suggested: "${SUGGESTED}"`, answer: "Filed THE-123 for you", undo: "withdraw",
    reason: expect.stringContaining("It is the next step of the Goal and a ticket is cheap to withdraw."), ticket: { proposalId, key: "THE-123" } })
  expect(row.change?.compose).not.toMatch(/double|AFK|away/i)

  await day.run("back", {})
  expect(day.revoked).toContainEqual({ sessionId: "double-notes", epoch: grantEpochOf(claim) })
  await day.run("changeDoubleAnswer", { claimId: claim.id })
  expect(day.requests.props("backlog").requests.filter((request) => request.kind === WITHDRAW_TICKET)).toMatchObject([{ id: `withdraw-${claim.id}`, input: { key: "THE-123" } }])
  expect((await readDoubleClaimBook(day.root)).reviewed).toContain(claim.id)
  await day.requests.handle("backlog").settle({ id: `withdraw-${claim.id}`, result: { withdrawn: "THE-123" } })
  await day.tick()
  expect((await createDayStore(day.path).load()).log.map((line) => line.what)).toContain("Backlog withdrew THE-123, filed while you were away")
  expect((await readDoubleClaimBook(day.root)).tickets).toMatchObject([{ claimId: claim.id, key: "THE-123", withdraw: "withdrawn" }])
})

test("a suggestion made before AFK and still unfiled is the double's once the window opens, under the same grant, once per window", async () => {
  const day = await dayWithAWorker()
  day.clock.at = utc("2026-09-21T13:30:00Z")
  await day.run("proposeNorth", { scope: TEND, line: "Tidy notes into the intake flow.", ticket: SUGGESTED }, day.agent("s-notes"))
  const proposalId = (await createDayStore(day.path).load()).proposals[0]!.id
  await day.tick([])
  expect((await readDoubleClaimBook(day.root)).claims).toEqual([])
  day.clock.at = utc("2026-09-21T13:35:00Z")
  await day.run("afk", {})
  await day.tick([])
  await day.tick([])
  const claims = (await readDoubleClaimBook(day.root)).claims
  expect(claims).toMatchObject([{ sessionId: "s-notes", lifecycle: "ticket-suggested", ticket: { kind: "north", proposalId, title: SUGGESTED } }])
  expect(day.minted[0]).toMatchObject({ sessionId: "double-notes", resources: ["s-notes", proposalId], epoch: grantEpochOf(claims[0]!), operations: expect.arrayContaining(["actions.day.fileProposalTicket"]) })
  expect(day.mail.filter((each) => each.body.includes(`proposal ${proposalId}`))).toHaveLength(1)
})

test("after Back, Talk to the double re-grants it for that one claim; it withdraws its own filing and its record ends the grant", async () => {
  const day = await dayWithAWorker()
  const { proposalId, claim } = await fileWhileAway(day)
  await day.tick()
  expect(await day.run("talkToDouble", { claimId: claim.id })).toEqual({ id: "double-notes" })
  /* DAY-06: beside its reviewed grants, the double holds one unreviewed grant of its own for proposing fixes. */
  const reviewed = () => day.minted.filter((each) => !each.epoch.startsWith("day-fixes-"))
  expect(day.minted.filter((each) => each.epoch === "day-fixes-double-notes")).toMatchObject([{ resources: ["@action"], operations: ["actions.workers.stationSource", "actions.workers.replaceStation", "actions.workers.landReplacement"] }])
  expect(reviewed()).toHaveLength(1)

  await day.run("back", {})
  day.clock.at = utc("2026-09-21T14:00:00Z")
  await day.run("talkToDouble", { claimId: claim.id })
  const regrant = day.minted.at(-1)!
  expect(reviewed()).toHaveLength(2)
  expect(regrant).toMatchObject({ sessionId: "double-notes", resources: ["s-notes", proposalId], review: "issuer",
    operations: ["actions.workers.readWorkerTranscript", "actions.day.recordDoubleUndo", "actions.day.withdrawFiledTicket"] })
  expect(regrant.epoch).not.toBe(grantEpochOf(claim))
  expect(day.mail.at(-1)!.body).toContain("undo or correct your own earlier decision on this one claim")
  expect((await readDoubleClaimBook(day.root)).undoGrants).toMatchObject([{ claimId: claim.id, epoch: regrant.epoch, state: "active" }])
  await day.run("talkToDouble", { claimId: claim.id })
  expect(reviewed()).toHaveLength(2)

  await day.run("withdrawFiledTicket", { id: proposalId }, day.agent("double-notes"))
  expect(day.requests.props("backlog").requests.filter((request) => request.kind === WITHDRAW_TICKET)).toMatchObject([{ input: { key: "THE-123" } }])
  await day.run("recordDoubleUndo", { claimId: claim.id, workerId: "s-notes", what: "Withdrew THE-123.", reason: "Brian wants it in next week's cycle." }, day.agent("double-notes"))
  expect(day.revoked).toContainEqual({ sessionId: "double-notes", epoch: regrant.epoch })
  expect((await readDoubleClaimBook(day.root)).undoGrants).toMatchObject([{ state: "revoked", undone: { what: "Withdrew THE-123." } }])
  await expect(day.run("withdrawFiledTicket", { id: proposalId }, day.agent("double-notes"))).rejects.toThrow("No ticket a double filed")
})

test("a re-grant nobody used ends by itself once its time runs out", async () => {
  const day = await dayWithAWorker()
  const { claim } = await fileWhileAway(day)
  await day.run("back", {})
  await day.run("talkToDouble", { claimId: claim.id })
  const regrant = day.minted.at(-1)!
  day.clock.at += 29 * 60_000
  await day.tick()
  expect(day.revoked).not.toContainEqual({ sessionId: "double-notes", epoch: regrant.epoch })
  day.clock.at += 2 * 60_000
  await day.tick()
  expect(day.revoked).toContainEqual({ sessionId: "double-notes", epoch: regrant.epoch })
})

test("a double retires only once its worker retired and every answer it gave was marked", async () => {
  const day = await dayWithAWorker()
  const { claim } = await fileWhileAway(day)
  await day.run("back", {})
  day.worker.current = { ...day.worker.current, lifecycle: "retired" }
  await day.tick()
  expect(day.archived).toEqual([])
  await day.run("standDoubleAnswer", { claimId: claim.id })
  await day.tick()
  expect(day.archived).toEqual(["double-notes"])
  expect((await readDoubleClaimBook(day.root)).retiredDoubles).toMatchObject([{ doubleId: "double-notes", workerId: "s-notes" }])
  expect((await readDoubleClaimBook(day.root)).decisions).toHaveLength(1)
  await day.tick()
  expect(day.archived).toEqual(["double-notes"])
})

test("a Goal suggestion's ticket while AFK: its double files it before Brian decides the Goal, which stays his", async () => {
  const day = await dayWithAWorker()
  await day.run("afk", {})
  day.clock.at = utc("2026-09-21T13:40:00Z")
  await day.run("proposeGoal", { kind: "new", line: "Notes flow into intake", ticket: SUGGESTED }, day.agent("s-notes"))
  const proposalId = (await createDayStore(day.path).load()).goalProposals[0]!.id
  await day.tick([])
  expect(day.minted.at(-1)).toMatchObject({ resources: ["s-notes", proposalId], operations: expect.arrayContaining(["actions.day.fileGoalTicket"]) })
  await day.run("fileGoalTicket", { id: proposalId }, day.agent("double-notes"))
  expect(day.requests.props("backlog").requests.filter((request) => request.kind === FILE_TICKET)).toMatchObject([{ id: `goal-ticket-${proposalId}-1`, input: { title: SUGGESTED } }])
  await expect(day.run("fileGoalTicket", { id: proposalId })).rejects.toThrow("Approve the Goal before filing its suggested ticket.")
  await day.requests.handle("backlog").settle({ id: `goal-ticket-${proposalId}-1`, result: FILED })
  await day.tick()
  expect((await createDayStore(day.path).load()).goalProposals).toMatchObject([{ id: proposalId, status: "pending", ticket: null }])
  expect((await readDoubleClaimBook(day.root)).tickets).toMatchObject([{ requestId: `goal-ticket-${proposalId}-1`, key: "THE-123" }])
})
