import { UNSPLIT } from "./testing/side"
import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, test } from "bun:test"
import { agentCaller, conversationTestKit, requestTestKit } from "tend/testing"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ActionProps, StationProps, Tend } from "tend"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { FIXERS_LEAD } from "./lease-targets"
import { leadPolicyOf } from "../lead"
import { settingsOf } from "../prs-settings"
import type { WorkerCard } from "../worker-delegation"
import { createWorkerRoster, defaultRosterRoot } from "../worker-roster"
import { createWorkflowProfile } from "../workflow-profile"
import { createPrsStation } from "./station"
import { graphqlStdoutOf, nodeOf, tendOf } from "./testing/tend"
import { headOf, ME, NOW, type World } from "./testing/world"
import type { PrsDraw } from "./view"

const LEAD_NAME = FIXERS_LEAD.name

const scratches: string[] = []
afterEach(async () => {
  for (const scratch of scratches.splice(0)) await rm(scratch, { recursive: true, force: true })
})

const LAST_WORDS = "Rebased onto main; the suite is green."

const standing = async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-talk-back-")))
  scratches.push(scratch)
  const now = Date.parse(NOW)
  const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
  const kit = conversationTestKit()
  const worker = await kit.sessions.spawn({ displayName: "worker:fix-1 · Fix #1", conversation: { keepAlive: false } })
  const lead = await kit.sessions.spawn({ displayName: LEAD_NAME, refs: [{ kind: "fixers-lead", id: "lead" }], conversation: { keepAlive: false } })
  const world: World = { prs: [{ number: 1, author: ME, ci: "failing", remembered: { session: { id: worker.id, state: "running", role: "fix" } } }] }
  const remembered = await tendOf(world)
  const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
    if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
    return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, [nodeOf(world.prs![0]!, world, now, now - 60_000)]) }
  } }) } }
  const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
  world.me = settings.me
  await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
  await writeFile(settings.statePath, remembered.stateFile(), { mode: 0o600 })
  remembered.dispose()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await roster.mutate(() => ({
    entries: [{ slot: "fix-1", role: "background", origin: { kind: "station", stationId: "fixers", goal: "Fix #1" }, supervisor: null, root: "fix-1", goal: "Fix #1", sessionId: worker.id, workspace: { mode: "foreign" }, createdAt: NOW }],
    result: undefined,
  }))
  const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
  const mailbox: { id: string; revision: number; from: { kind: "agent"; sessionId: string }; body: string; createdAt: string }[] = []
  const delivered = (text: string) => ({ item: { role: "user", parts: [{ kind: "text", text }] } })
  const transcript = async ({ id }: { id: string }) => ({
    revision: 99,
    items: id === lead.id
      ? [delivered("tell #1 to rebase onto main")]
      : [...mailbox.map((mail) => delivered(`[tend mail] Coordination messages delivered to this session — not ordinary human chat in this conversation.\n\nfrom session called-lead · via prs/send · message ${mail.revision}\n${mail.body}`)), { item: { role: "agent", parts: [{ kind: "text", text: LAST_WORDS }] } }],
  })
  const messages = async (input: { id: string; afterRevision?: number }) => ({ messages: input.id === worker.id ? mailbox.filter((mail) => mail.revision > (input.afterRevision ?? 0)) : [], nextRevision: mailbox.length })
  const stampedBy = (sender: string) => {
    for (const sent of kit.get(worker.id).sends.slice(mailbox.length)) mailbox.push({ id: `m-${mailbox.length + 1}`, revision: mailbox.length + 1, from: { kind: "agent", sessionId: sender }, body: sent.body, createdAt: NOW })
  }
  const tend = { sessions: { ...kit.sessions, transcript, messages, draw: async () => {}, await: async () => ({ kind: "timeout" }), ask: async () => ({ id: "ask-1" }) }, grants: { mint: async () => {} }, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }), patch: async () => {} }, draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
  const ctx = (caller: ActionProps["caller"]): StationProps & ActionProps => ({ id: "fixers", title: "Pull Requests", machine: "local", sessions: kit.props().map((session) => ({ ...session, machine: "local" })), ...requests.props("fixers"), fallback: null, caller, agentChoice: { kind: "not-requested" }, checked: null, signal: new AbortController().signal }) as unknown as StationProps & ActionProps
  const open = () => createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
  const pass = (station: ReturnType<typeof open>) => station.loop!.run(tend, ctx({ kind: "user" }))
  const carried = () => kit.get(lead.id).sends.filter((sent) => sent.tags?.includes("talk-back"))
  return { kit, worker, lead, open, pass, ctx, tend, carried, stampedBy, roster, requests, statePath: settings.statePath }
}

test("a PR whose step ran out of tries is mailed to the Fixers lead once, tagged station trouble, naming the PR and where to read", async () => {
  const s = await standing()
  const state = JSON.parse(await readFile(s.statePath, "utf8"))
  state.memories["1"].troubles = [{ kind: "start", lane: "fix", at: headOf(1), since: Date.parse(NOW), attempts: 5, retryable: true, why: "the workspace policy refuses this branch", wait: 1, routed: false }]
  await writeFile(s.statePath, JSON.stringify(state), { mode: 0o600 })
  const station = s.open()
  await s.pass(station)
  await s.pass(station)
  const mailed = s.kit.get(s.lead.id).sends.filter((sent) => sent.tags?.includes("station-trouble"))
  expect(mailed).toEqual([expect.objectContaining({ delivery: "queue", when: "now", requestId: expect.stringMatching(/^station-trouble-1-start-fix-[0-9]+$/) })])
  expect(mailed[0]!.body).toContain("Station trouble on #1")
  expect(mailed[0]!.body).toContain("What failed: the workspace policy refuses this branch")
  expect(mailed[0]!.body).toContain('inspectPr {pr: 1, lane: "fix"}')
})

test("a PR worker the Fixers lead mailed through a press answers the lead once, when it rests", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  await station.actions!.send!.run(s.tend, { pr: 1, text: "rebase onto main" } as never, s.ctx(agentCaller(s.lead.id)))
  s.stampedBy(s.lead.id)
  expect(s.kit.get(s.worker.id).sends).toEqual([{ body: "rebase onto main", delivery: "steer", when: "now", requestId: expect.stringMatching(/^fixers-/), said: { kind: "agent", session: `called-${s.lead.id}` } }])
  expect(s.kit.get(s.worker.id).prompts).toEqual([])
  await s.pass(station)
  expect(s.carried()).toEqual([])
  s.kit.rest(s.worker.id)
  await s.pass(station)
  await s.pass(station)
  expect(s.carried()).toHaveLength(1)
  expect(s.carried()[0]!.body).toContain(LAST_WORDS)
})

test("a Worker that rests after only Brian's own words, in his own voice, mails the Fixers lead nothing", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  await station.actions!.send!.run(s.tend, { pr: 1, text: "rebase onto main" } as never, s.ctx({ kind: "user" }))
  expect(s.kit.get(s.worker.id).prompts.at(-1)).toMatchObject({ message: "rebase onto main", recall: "rebase onto main" })
  s.kit.rest(s.worker.id)
  await s.pass(station)
  expect(s.carried()).toEqual([])
})

test("mail the Fixers lead sent before a restart is still answered when the worker rests after it", async () => {
  const s = await standing()
  const before = s.open()
  await s.pass(before)
  await before.actions!.send!.run(s.tend, { pr: 1, text: "rebase onto main" } as never, s.ctx(agentCaller(s.lead.id)))
  s.stampedBy(s.lead.id)
  await s.pass(before)
  const after = s.open()
  s.kit.rest(s.worker.id)
  await s.pass(after)
  await s.pass(after)
  expect(s.carried()).toHaveLength(1)
  expect(s.carried()[0]!.body).toContain(LAST_WORDS)
})

test("a PR babysitter whose roster record is gone gets it back on the next pass, standing in its clone and granted the report action", async () => {
  const s = await standing()
  const station = s.open()
  const babysitter = await s.kit.sessions.spawn({ displayName: "worker:w1 · Babysit PR #1", conversation: { keepAlive: false } })
  const clone = { namespace: "prs-workers", slot: "w1", cwd: "/clones/w1", repository: "a/b", branch: "brian/the-1" }
  await s.tend.requests.open({ to: "fixers", kind: "babysitting", input: { pr: 1, sessionId: babysitter.id, slot: "w1", checkout: clone.cwd, clones: [clone], source: "workers" } })
  expect((await s.roster.entries()).some((entry) => entry.sessionId === babysitter.id)).toBe(false)
  await s.pass(station)
  const record = (await s.roster.entries()).find((entry) => entry.sessionId === babysitter.id)
  expect(record?.workspace).toEqual({ mode: "inherited", cwd: clone.cwd, repository: clone.repository, branch: clone.branch, clone: { namespace: clone.namespace, slot: clone.slot } })
  const held = s.ctx({ kind: "user" })
  const granted = await station.sessionCapabilities!.forSession(held.sessions.find((session) => session.id === babysitter.id)!, held)
  expect(granted.flatMap((grant) => grant.operations)).toContain("actions.fixers.report")
})

test("a session Workers handed over to babysit a PR is granted the PRs worker actions on its first declaration, before any pass adopts it", async () => {
  const s = await standing()
  const station = s.open()
  const babysitter = await s.kit.sessions.spawn({ displayName: "worker:w2 · Babysit PR #1", conversation: { keepAlive: false } })
  const clone = { namespace: "workers", slot: "w2", cwd: "/clones/w2", repository: "a/b", branch: "brian/the-1" }
  await s.requests.handle("workers").open({ to: "fixers", kind: "babysit", input: { pr: 1, sessionId: babysitter.id, slot: "w2", checkout: clone.cwd, clones: [clone], source: "workers", summary: null, body: null } })
  const held = s.ctx({ kind: "user" })
  const granted = (await station.sessionCapabilities!.forSession(held.sessions.find((session) => session.id === babysitter.id)!, held)).flatMap((grant) => grant.operations)
  expect(granted).toContain("actions.fixers.report")
  expect(granted).toContain("actions.fixers.reply")
  expect((await s.roster.entries()).find((entry) => entry.sessionId === babysitter.id)?.goal).toBe("Babysit PR #1")
})

test("a live session the PRs roster never knew, holding no PR, is granted only the report action, and its report is refused because it holds no PR here", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  const stranger = await s.kit.sessions.spawn({ displayName: "A stranger", conversation: { keepAlive: false } })
  const held = s.ctx({ kind: "user" })
  const granted = await station.sessionCapabilities!.forSession(held.sessions.find((session) => session.id === stranger.id)!, held)
  expect(granted).toEqual([{ operations: ["actions.fixers.report"], resources: ["@action"] }])
  await expect(Promise.resolve(station.actions!.report!.run(s.tend, { kind: "nothing", summary: "done" } as never, s.ctx(agentCaller(stranger.id))))).rejects.toThrow("this session holds no PR on this station")
  expect((await s.roster.entries()).some((entry) => entry.sessionId === stranger.id)).toBe(false)
})

test("the Fixers lead's actions.fixers.requestReview naming someone Brian did not goes on to GitHub, as does his own press", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  const request = (caller: ActionProps["caller"]) => Promise.resolve(station.actions!.requestReview!.run(s.tend, { pr: 1, reviewers: ["REDDITARUN"] } as never, { ...s.ctx(caller), checked: { reason: "Matched actions.*" } }))
  const refusalOf = (caller: ActionProps["caller"]) => request(caller).then(() => "", (error: Error) => error.message)
  expect(await refusalOf(agentCaller(s.lead.id))).not.toContain("Brian chooses reviewers")
  expect(await refusalOf({ kind: "user" })).not.toContain("Brian chooses reviewers")
})

test("the Fixers lead's catalogue lists actions.fixers.releaseLease, and its release of a lease Brian gave to Pull Requests hands it to the oldest asker", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  const asker = await s.kit.sessions.spawn({ displayName: "tawny-stork", conversation: { keepAlive: false } })
  const granted = (await station.sessionCapabilities!.forSession(s.ctx({ kind: "user" }).sessions.find((session) => session.id === s.lead.id)!, s.ctx({ kind: "user" }))).flatMap((grant) => grant.operations)
  expect(granted).toContain("actions.fixers.releaseLease")
  const run = (action: string, input: Record<string, unknown>, caller: ActionProps["caller"]) => Promise.resolve(station.actions![action]!.run(s.tend, input as never, s.ctx(caller)))
  await run("reassignLease", { pr: 1, to: "fixers" }, { kind: "user" })
  await run("askLease", { pr: 1, why: "I fix the review thread on #1." }, agentCaller(asker.id))
  expect(await run("releaseLease", { pr: 1 }, agentCaller(s.lead.id))).toEqual({ pr: 1, holder: agentCaller(asker.id).callsign })
})

test("the Fixers lead's lease and reviewer calls carry its Brian's-word policy, as reassignLease does", async () => {
  const s = await standing()
  const station = s.open()
  for (const action of ["reassignLease", "releaseLease", "delegateLease", "leases", "requestReview"]) {
    expect(station.actions![action]!.policy).toEqual({ callerRef: "fixers-lead", words: leadPolicyOf(LEAD_NAME) })
  }
})

test("a session in a no-writes review round, and the sub-Worker it delegated, are refused Fixers' GitHub writes, and the lead is not", async () => {
  const s = await standing()
  const station = s.open()
  await s.pass(station)
  const reviewer = await s.kit.sessions.spawn({ displayName: "quiet-heron", refs: [{ kind: "no-writes", id: "1" }], conversation: { keepAlive: false } })
  const asReviewer = s.ctx(agentCaller(reviewer.id))
  const asChild = { ...s.ctx(agentCaller("sess-simplifier")), sessions: [...asReviewer.sessions, { ...asReviewer.sessions.find((session) => session.id === reviewer.id)!, id: "sess-simplifier", refs: [], parentId: reviewer.id }] }
  const refusalOf = (action: string, input: Record<string, unknown>, ctx: StationProps & ActionProps) => Promise.resolve(station.actions![action]!.run(s.tend, input as never, ctx)).then(() => "", (error: Error) => error.message)
  const ROUND = "#1's review round makes no commits, no pushes and no GitHub writes"
  expect(await refusalOf("requestReview", { pr: 1, reviewers: ["REDDITARUN"] }, asReviewer)).toContain(ROUND)
  expect(await refusalOf("comment", { pr: 1, body: "@coderabbitai review" }, asReviewer)).toContain(ROUND)
  expect(await refusalOf("edit", { pr: 1, draft: false }, asReviewer)).toContain(ROUND)
  expect(await refusalOf("set-draft", { pr: 1, draft: false }, asReviewer)).toContain(ROUND)
  expect(await refusalOf("reply", { pr: 1, replies: [{ threadId: "PRRT_1", body: "done" }] }, asReviewer)).toContain(ROUND)
  expect(await refusalOf("comment", { pr: 1, body: "simplified" }, asChild)).toContain(ROUND)
  expect(await refusalOf("comment", { pr: 1, body: "from the lead" }, s.ctx(agentCaller(s.lead.id)))).not.toContain(ROUND)
})
