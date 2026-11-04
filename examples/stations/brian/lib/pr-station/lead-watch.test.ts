import { UNSPLIT } from "./testing/side"
import { stationIoFixture } from "../../testing/station-io"

import { afterEach, expect, test } from "bun:test"
import { agentCaller, conversationTestKit, requestTestKit } from "tend/testing"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import type { ActionProps, StationProps, Tend } from "tend"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import { FIXERS_LEAD } from "./lease-targets"
import { PR_FACTS, prFactsOf, prsLead, UNLISTED_PR } from "./lead"
import { settingsOf } from "../prs-settings"
import type { WorkerCard } from "../worker-delegation"
import { createWorkerRoster, defaultRosterRoot } from "../worker-roster"
import { createWorkflowProfile } from "../workflow-profile"
import { ONLY_THE_LEAD } from "../lead-monitors"
import { createSessionMonitors } from "../session-monitors"
import { createMonitorStore } from "../worker-monitors"
import { createPrsStation } from "./station"
import { graphqlStdoutOf, nodeOf, tendOf } from "./testing/tend"
import { ME, NOW, type World } from "./testing/world"
import type { PrsDraw } from "./view"

const LEAD_NAME = FIXERS_LEAD.name

const scratches: string[] = []
afterEach(async () => {
  for (const scratch of scratches.splice(0)) await rm(scratch, { recursive: true, force: true })
})

const FINISHED = [{ fact: "fixer", in: ["resting", "none"] }, { fact: "gaveUp", in: ["yes"] }, { fact: "listed", in: ["no"] }]

const standing = async () => {
  const scratch = await realpath(await mkdtemp(join(tmpdir(), "tend-prs-lead-watch-")))
  scratches.push(scratch)
  const now = Date.parse(NOW)
  const environment = { XDG_STATE_HOME: scratch, PRS_REPOSITORY: "a/b" }
  const kit = conversationTestKit()
  const first = await kit.sessions.spawn({ displayName: "worker:fix-1 · Fix #1", conversation: { keepAlive: false } })
  const second = await kit.sessions.spawn({ displayName: "worker:fix-2 · Fix #2", conversation: { keepAlive: false } })
  const lead = await kit.sessions.spawn({ displayName: LEAD_NAME, refs: [{ kind: "fixers-lead", id: "lead" }], conversation: { keepAlive: false } })
  const world: World = { prs: [
    { number: 1, author: ME, ci: "failing", remembered: { session: { id: first.id, state: "running", role: "fix" } } },
    { number: 2, author: ME, ci: "failing", remembered: { session: { id: second.id, state: "running", role: "fix" } } },
  ] }
  const remembered = await tendOf(world)
  const base = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
  let liveHeads: Readonly<Record<number, string>> = {}
  const profile = { ...base, execution: { ...base.execution, commands: () => ({ run: async (argv: readonly string[]) => {
    if (argv[0] !== "gh" || argv[1] !== "api" || argv[2] !== "graphql") throw new Error("Only a GitHub read is available")
    if (argv.some((arg) => arg.startsWith("query=query PrHeads"))) return { exitCode: 0, stderr: "", stdout: JSON.stringify({ data: { repository: Object.fromEntries(Object.entries(liveHeads).map(([pr, head]) => [`pr${pr}`, { headRefOid: head }])) } }) }
    return { exitCode: 0, stderr: "", stdout: graphqlStdoutOf(argv, world.prs!.map((pr) => nodeOf(pr, world, now, now - 60_000))) }
  } }) } }
  const settings = { ...settingsOf(UNSPLIT.name, environment, profile.identity.login, profile.repositories.catalog, null, null), leadLadder: "workers", firstLine: null }
  world.me = settings.me
  await mkdir(dirname(settings.statePath), { recursive: true, mode: 0o700 })
  await writeFile(settings.statePath, remembered.stateFile(), { mode: 0o600 })
  remembered.dispose()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  const entry = (slot: string, sessionId: string) => ({ slot, role: "background" as const, origin: { kind: "station" as const, stationId: "fixers", goal: slot }, supervisor: null, root: slot, goal: slot, sessionId, workspace: { mode: "foreign" as const }, createdAt: NOW, heard: { input: 0, mail: 0 } })
  await roster.mutate(() => ({ entries: [entry("fix-1", first.id), entry("fix-2", second.id)], result: undefined }))
  const requests = requestTestKit({ stations: ["fixers", "workers"], now: () => NOW })
  const tend = { sessions: { ...kit.sessions, transcript: async () => ({ items: [] }), messages: async () => ({ messages: [], nextRevision: 0 }), draw: async () => {} }, requests: requests.handle("fixers"), board: { read: async () => ({ boards: {} }), patch: async () => {} }, draw: async () => {} } as unknown as Tend<PrsDraw, WorkerCard>
  const ctx = (caller: ActionProps["caller"]): StationProps & ActionProps => ({ id: "fixers", title: "Pull Requests", machine: "local", sessions: kit.props().map((session) => ({ ...session, machine: "local" })), ...requests.props("fixers"), fallback: null, caller, agentChoice: { kind: "not-requested" }, checked: null, signal: new AbortController().signal }) as unknown as StationProps & ActionProps
  const station = createPrsStation(UNSPLIT, profile, settings, { now: () => now, environment, sleep: async () => {}, random: () => 0, checkoutExists: async () => true })
  const pass = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const watched = () => kit.get(lead.id).sends.filter((sent) => sent.tags?.includes("watch"))
  return { kit, first, second, lead, station, pass, ctx, tend, watched, world, pushedOnGitHub: (heads: Readonly<Record<number, string>>) => { liveHeads = heads } }
}

test("the Fixers lead arms one watch on two PRs' fixers and is mailed exactly once, when both have finished", async () => {
  const s = await standing()
  await s.pass()
  const armed = await s.station.actions!.watch!.run(s.tend, { subjects: ["#1", "2"], when: FINISHED } as never, s.ctx(agentCaller(s.lead.id)))
  expect(armed).toMatchObject({ met: false })
  s.kit.rest(s.first.id)
  await s.pass()
  expect(s.watched()).toEqual([])
  s.kit.rest(s.second.id)
  await s.pass()
  await s.pass()
  expect(s.watched()).toHaveLength(1)
  expect(s.watched()[0]!.body).toContain("- #1: fixer resting")
  expect(s.watched()[0]!.body).toContain("- 2: fixer resting")
})

test("a PR the station gave up on, or one that left the page, meets the lead's watch too", async () => {
  const read = (standing: Record<string, Readonly<Record<string, string>>>) => async (ids: readonly string[]) => new Map(ids.map((id) => [id, standing[id]!]))
  const mailed: string[] = []
  const lead = prsLead(UNSPLIT, "fixers", { root: (await realpath(await mkdtemp(join(tmpdir(), "tend-prs-gave-up-")))), facts: { subject: "pull request", facts: PR_FACTS, held: async (ids) => ids, read: read({
    "1": prFactsOf({ fixer: { running: true }, gaveUp: true, plate: "needsYou" }),
    "2": UNLISTED_PR,
  }) }, now: () => NOW, newId: () => "watch-1" }, createSessionMonitors({ store: createMonitorStore({ root: await realpath(await mkdtemp(join(tmpdir(), "tend-prs-monitors-"))) }), now: () => Date.parse(NOW), newId: () => "monitor-1" }))
  scratches.push(lead.spec.watch.root)
  await lead.watches.actions.watch.run(undefined, { subjects: ["1", "2"], when: FINISHED }, { caller: agentCaller("sess-lead"), sessions: [{ id: "sess-lead", refs: lead.refs() }] })
  await lead.watches.pass(async (input) => { mailed.push(input.id) }, [{ id: "sess-lead" }])
  expect(mailed).toEqual(["sess-lead"])
})

test("the Fixers lead is granted watchPrs and wakeAt and holds its own timer, while an ordinary PRs session is refused both", async () => {
  const s = await standing()
  await s.pass()
  const sessionOf = (id: string) => s.ctx({ kind: "user" }).sessions.find((session) => session.id === id)!
  const operationsOf = async (id: string) => (await s.station.sessionCapabilities!.forSession(sessionOf(id), s.ctx({ kind: "user" }))).flatMap((grant) => grant.operations)
  expect(await operationsOf(s.lead.id)).toEqual(expect.arrayContaining(["actions.fixers.watchPrs", "actions.fixers.wakeAt", "actions.fixers.listMonitors", "actions.fixers.removeMonitor"]))
  expect(await operationsOf(s.first.id)).not.toContain("actions.fixers.wakeAt")
  expect(await operationsOf(s.first.id)).not.toContain("actions.fixers.watchPrs")
  const at = new Date(Date.parse(NOW) + 60 * 60_000).toISOString()
  await expect(s.station.actions!.wakeAt!.run(s.tend, { name: "standup", at } as never, s.ctx(agentCaller(s.first.id)))).rejects.toThrow(ONLY_THE_LEAD)
  await expect(s.station.actions!.watchPrs!.run(s.tend, { name: "ready", prs: ["open"], require: ["ci-green-at-head"] } as never, s.ctx(agentCaller(s.first.id)))).rejects.toThrow(ONLY_THE_LEAD)
  await s.station.actions!.wakeAt!.run(s.tend, { name: "standup", at, description: "post the update" } as never, s.ctx(agentCaller(s.lead.id)))
  await s.station.actions!.watchPrs!.run(s.tend, { name: "ready", prs: ["1", "2"], require: ["ci-green-at-head"] } as never, s.ctx(agentCaller(s.lead.id)))
  const listed = await s.station.actions!.listMonitors!.run(s.tend, {} as never, s.ctx(agentCaller(s.lead.id))) as { monitors: { name: string }[] }
  expect(listed.monitors.map((monitor) => monitor.name)).toEqual(["standup", "ready"])
  await s.pass()
  expect(s.kit.get(s.lead.id).sends.filter((sent) => sent.body.startsWith("[monitor"))).toEqual([])
})

test("the Fixers lead arms a new-head watch that runs resolveCodeRabbit, and is refused one that runs the general comment", async () => {
  const s = await standing()
  await s.pass()
  const leadSession = s.ctx({ kind: "user" }).sessions.find((session) => session.id === s.lead.id)!
  const granted = (await s.station.sessionCapabilities!.forSession(leadSession, s.ctx({ kind: "user" }))).flatMap((grant) => grant.operations)
  const check = async ({ operation }: { operation: string }) => (granted.includes(operation) ? { ok: true } : { ok: false, refusal: "The Tend session credential has no current grant for that procedure." })
  const tend = { ...s.tend, actions: { check } } as unknown as Tend<PrsDraw, WorkerCard>
  const armed = await s.station.actions!.watchPrs!.run(tend, { name: "packs-cr-resolve", prs: ["1", "2"], require: ["new-head"], then: { kind: "act", action: "actions.fixers.resolveCodeRabbit", input: "{}" } } as never, s.ctx(agentCaller(s.lead.id)))
  expect(armed).toMatchObject({ monitorId: expect.any(String) })
  await expect(s.station.actions!.watchPrs!.run(tend, { name: "packs-comment", prs: ["1"], require: ["new-head"], then: { kind: "act", action: "actions.fixers.comment", input: JSON.stringify({ body: "@coderabbitai resolve" }) } } as never, s.ctx(agentCaller(s.lead.id)))).rejects.toThrow("no current grant")
})

test("the Fixers lead's watch armed right after a push starts from GitHub's head and never fires for the head the station last read", async () => {
  const s = await standing()
  const [before, pushed, other] = ["e09ef0de6".padEnd(40, "0"), "b3f0259b6".padEnd(40, "0"), "c".repeat(40)]
  s.world.prs![0]!.head = before
  s.world.prs![0]!.ci = "green"
  s.world.prs![1]!.head = other
  await s.pass()
  s.pushedOnGitHub({ 1: pushed, 2: other })
  const armed = await s.station.actions!.watchPrs!.run(s.tend, { name: "ready-b3f0259", prs: ["1", "2"], require: ["ci-green-at-head"] } as never, s.ctx(agentCaller(s.lead.id)))
  expect(armed).not.toHaveProperty("warning")
  const listed = await s.station.actions!.listMonitors!.run(s.tend, {} as never, s.ctx(agentCaller(s.lead.id))) as { monitors: { pr?: unknown }[] }
  expect(listed.monitors[0]!.pr).toMatchObject({ armedHeads: { "1": pushed, "2": other }, staleHeads: { "1": before } })
  await s.pass()
  const monitorMail = () => s.kit.get(s.lead.id).sends.filter((sent) => sent.body.startsWith("[monitor")).map((sent) => sent.body)
  expect(monitorMail()).toEqual([])
  s.world.prs![0]!.head = pushed
  await s.station.actions!.refresh!.run(s.tend, {} as never, s.ctx({ kind: "user" }))
  await s.pass()
  expect(monitorMail()).toEqual([expect.stringContaining("#1 at b3f0259")])
})
