/**
 * The Retrospective station as the daemon drives it — through
 * `actions.<name>.run` with the testing kit's sessions and an explicit
 * caller — over a private state root that holds both ledgers as
 * lib/ledger.ts wrote them. What is proven: Run spawns one worker whose
 * brief carries the ledger's window and nothing younger than a day; a
 * second Run while it is on the run tells the same worker again and starts
 * no second one; the worker's report is filed and drawn, a person's
 * refused, a missing field refused by name; Discard drops a proposed edit
 * and keeps the report; the first words on a finding brief one frontline
 * session ending with them and every later message reaches the same one;
 * the loop draws and starts nothing; the file reads back into a fresh
 * station.
 */

import { afterEach, beforeEach, expect, test } from "bun:test"
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActionProps, Tend } from "tend"
import { conversationTestKit, requestTestKit } from "tend/testing"

import { createRetrospectiveStation, type RetrospectiveDraw } from "./station"
import { asksRecord } from "./lib/asks-record"
import { appendLedger, ledgerPath } from "./lib/ledger"
import type { ManagedWorkspaces } from "./lib/managed-workspaces"
import type { WorkerCard } from "./lib/worker-delegation"
import { createWorkflowProfile } from "./lib/workflow-profile"
import { EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import type { Settings } from "./settings"
import { fixtureLedger, NOW, recordOf } from "./testing/ledger"

const garbage: string[] = []
let previousState: string | undefined
beforeEach(() => { previousState = process.env.XDG_STATE_HOME })
afterEach(() => {
  if (previousState === undefined) delete process.env.XDG_STATE_HOME
  else process.env.XDG_STATE_HOME = previousState
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})
const temp = (prefix: string): string => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(path)
  return path
}

const now = Date.parse(NOW)

const finding = { question: 2, subject: "#5190", what: "The bump broke the relay handshake", since: "Reverted in #5203 a day later", severity: "high" } as const
const edit = { criterion: "The evidence is thin.", current: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken, or you could not verify it.", proposed: "- The evidence is thin. Tests do not cover what you changed, CI has not spoken on main, or you could not verify it.", cases: ["#5190"] }
const fact = { tags: ["acme/repo", "relay"], sentence: "The relay's handshake test is skipped on CI." }
const report = { findings: [finding], edits: [edit, { ...edit, criterion: "It is the first time.", cases: ["THE-4290"] }], facts: [fact] }

const settingsOf = (state: string): Settings => ({ repo: "acme/repo", workspaceRepo: "monorepo", team: "THE", productChannel: "product", alertChannel: "alerts", statePath: join(state, "tend", "retrospective", "retrospective.json") })

const fixture = async () => {
  const state = temp("tend-retrospective-state-")
  process.env.XDG_STATE_HOME = state
  /* Both ledgers on the state root, as the prs and Backlog stores leave them. */
  for (const record of fixtureLedger(now)) await appendLedger(ledgerPath(process.env, record.station), recordOf(record))
  const profile = createWorkflowProfile(EXAMPLE_WORKFLOW_SETTINGS)
  /* The worker's checkout, named and never cloned: the spawn is what is proven. */
  const workspaces: ManagedWorkspaces = { prepare: async ({ slot, repository, branch }) => ({ slot, repository, branch: branch ?? "main", checkout: `/work/${slot}`, head: "0000000", created: false }), remove: async () => {}, list: async () => [], pruneSpares: async () => {} }
  const make = () => createRetrospectiveStation(profile, settingsOf(state), { now: () => now, workers: { workspacesFor: () => workspaces } })
  const station = make()
  const kit = conversationTestKit()
  const draws: RetrospectiveDraw[] = []
  const mail: { id: string; body: string; delivery: "queue" }[] = []
  /* The daemon's archive, which the kit has no word for: an archived lane is off the board until restored. */
  const archived = new Set<string>()
  const onBoard = () => kit.props().filter((session) => !archived.has(session.id))
  const requests = requestTestKit({ stations: ["day", "prs", "retrospective"] })
  const minted: { sessionId: string; for: string; resources: string[]; operations: string[]; epoch: string }[] = []
  const revoked: { sessionId: string; epoch: string }[] = []
  const tend = {
    requests: requests.handle("retrospective"),
    grants: { mint: async (input: (typeof minted)[number]) => { minted.push(input); return { id: `grant-${minted.length}` } }, revoke: async (input: (typeof revoked)[number]) => { revoked.push(input) } },
    draw: async (draw: RetrospectiveDraw) => { draws.push(draw) },
    manage: () => ({ retire: async () => {} }),
    sessions: {
      ...kit.sessions,
      send: async (input: { id: string; body: string; delivery: "queue" }) => { mail.push(input); await kit.sessions.send(input) },
      restore: async (id: string) => { kit.get(id); archived.delete(id) },
      archive: async (id: string) => { kit.rest(id); archived.add(id) },
      await: async ({ session }: { session: { id: string } }) => (onBoard().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
    },
  } as unknown as Tend<RetrospectiveDraw, WorkerCard>
  const machine = "brian@dev.internal"
  const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine, id: "retrospective", title: "Retrospective", sessions: onBoard().map((session) => ({ ...session, machine })), ...requests.props("retrospective"), fallback: null, caller })
  const archive = (id: string) => { kit.rest(id); archived.add(id) }
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller)))
  }
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const worker = () => kit.props().find((session) => session.displayName.includes("Retrospective"))!
  const discussion = (subject: string) => kit.props().find((session) => session.displayName.startsWith("Discuss ·") && session.displayName.endsWith(subject))!
  return { station, kit, draws, mail, invoke, loop, worker, discussion, archive, state, make, tend, ctx, requests, minted, revoked, archived, lastDraw: () => draws.at(-1)! }
}

test("Run, Discard and Discuss are a person's presses and report the worker's; each press wears its title; the station stands on the profile's machine", async () => {
  const f = await fixture()
  const actions = f.station.actions ?? {}
  expect(Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, action.access ?? "station"]))).toEqual({ run: "user", discard: "user", discuss: "user", report: "station", reportFriction: "station" })
  expect(Object.entries(actions).filter(([, action]) => action.title !== undefined).map(([name, action]) => [name, action.title])).toEqual([["run", "Run retrospective"], ["discard", "Discard a proposed edit"], ["discuss", "Discuss a finding"]])
  expect(f.station.id).toBe("retrospective")
  expect(f.station.machine.transport).toBe("ssh")
})

test("Run spawns one worker whose brief carries the four records in the window, oldest first, and neither the one filed last night nor the one from the week before; the run is drawn as running", async () => {
  const f = await fixture()
  expect(await f.invoke("run", {})).toMatchObject({ records: 4, words: "Retrospective started over 4 records." })
  const worker = f.worker()
  const goal = f.kit.get(worker.id).prompts[0]!.message
  expect(goal.startsWith("Retrospective on the landing judgment\n\nRead the ledger for the last seven days")).toBe(true)
  const ids = ["THE-4290", "#5190", "#5172", "THE-4277"].map((id) => goal.indexOf(`· ${id} `))
  expect(ids.every((index) => index >= 0)).toBe(true)
  expect([...ids].sort((a, b) => a - b)).toEqual(ids)
  expect(goal).not.toContain("#5201")
  expect(goal).not.toContain("THE-4260")
  expect(goal).toContain("repository acme/repo on GitHub, Linear team THE, Slack product channel #product and alert channel #alerts")
  expect(f.lastDraw().runs).toEqual([{ id: `run-${new Date(now).toISOString()}`, at: new Date(now).toISOString(), session: worker.id, state: "working", findings: [], edits: [], facts: [] }])
  expect(f.lastDraw().window).toEqual({ from: "2026-09-08T10:00:00.000Z", to: "2026-09-14T10:00:00.000Z" })
})

test("a retrospective worker is named for its window the moment it starts: the sidebar reads `Retrospective · <the window's last day>`, never the spawn-time worker id", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  expect(f.kit.props().map((session) => session.displayName)).toEqual(["Retrospective · 2026-09-14"])
})

test("a second Run while the worker's turn runs prompts the same worker again and starts no second run; the loop draws and starts nothing", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const first = f.worker().id
  expect(f.kit.get(first).glance.status).toBe("running")
  expect(await f.invoke("run", {})).toMatchObject({ words: "The retrospective already on the run was told to run again." })
  expect(f.kit.props()).toHaveLength(1)
  expect(f.mail).toEqual([])
  expect(f.kit.get(first).prompts).toHaveLength(2)
  expect(f.kit.get(first).prompts[1]).toMatchObject({ mode: "followUp", message: expect.stringContaining("Read the ledger for the last seven days") })
  expect(f.lastDraw().runs).toHaveLength(1)
  const drawn = f.draws.length
  await f.loop()
  expect(f.draws).toHaveLength(drawn + 1)
  expect(f.kit.props()).toHaveLength(1)
})

test("a second Run on a worker that rests without having reported mails it the brief and revives it; one back from the archive is revived the same way", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const first = f.worker().id
  f.kit.rest(first)
  expect(await f.invoke("run", {})).toMatchObject({ words: "The retrospective already on the run was told to run again." })
  expect(f.kit.props()).toHaveLength(1)
  expect(f.mail).toMatchObject([{ id: first, body: expect.stringContaining("Read the ledger for the last seven days") }])
  expect(f.kit.get(first)).toMatchObject({ alive: true, revives: 1 })
  expect(f.kit.get(first).prompts).toHaveLength(1)
  f.archive(first)
  await f.loop()
  expect(f.lastDraw().runs[0]).toMatchObject({ state: "gone" })
  expect(await f.invoke("run", {})).toMatchObject({ words: "The retrospective already on the run was told to run again." })
  expect(f.mail).toHaveLength(2)
  expect(f.kit.get(first)).toMatchObject({ alive: true, revives: 2 })
  expect(f.lastDraw().runs).toHaveLength(1)
  await f.loop()
  expect(f.lastDraw().runs[0]).toMatchObject({ state: "working" })
})

test("the worker's report is filed and drawn — the findings, the edits, the facts — a person's is refused, a report missing a field is refused by name, and a session that is on no run is refused", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  await expect(f.invoke("report", report)).rejects.toThrow("Only the retrospective worker files a report.")
  await expect(f.invoke("report", { findings: [{ ...finding, since: "" }], edits: [], facts: [] }, { kind: "agent", sessionId: worker.id })).rejects.toThrow("Finding 1 needs `since`.")
  await expect(f.invoke("report", { findings: [], edits: [] }, { kind: "agent", sessionId: worker.id })).rejects.toThrow("The report needs `facts`")
  await expect(f.invoke("report", report, { kind: "agent", sessionId: "sess-nobody" })).rejects.toThrow("No retrospective run belongs to this session.")
  expect(await f.invoke("report", report, { kind: "agent", sessionId: worker.id })).toEqual({ accepted: true })
  const [run] = f.lastDraw().runs
  expect(run).toMatchObject({ session: worker.id, state: "reported" })
  expect(run!.findings).toEqual([{ ...finding, id: `${run!.id}:f0`, url: "https://github.com/acme/repo/pull/5190", discussion: null }])
  expect(run!.edits.map((one) => [one.criterion, one.index, one.isDiscarded])).toEqual([["The evidence is thin.", 0, false], ["It is the first time.", 1, false]])
  expect(run!.facts).toEqual([fact])
})

test("a finding's subject carries the url the ledger gave it in the window — a subject the ledger wrote without one draws as text, never a url made up", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  const withoutUrl = { ...finding, question: 5, subject: "THE-4277", what: "The spec named a file the ticket did not", severity: "low" } as const
  await f.invoke("report", { ...report, findings: [finding, withoutUrl] }, { kind: "agent", sessionId: worker.id })
  expect(f.lastDraw().runs[0]!.findings.map((one) => [one.subject, one.url])).toEqual([["#5190", "https://github.com/acme/repo/pull/5190"], ["THE-4277", undefined]])
})

test("the first words on a finding brief one frontline session — named `Discuss · Q<n> · <subject>`, carrying the finding and the run's report, ending with the words — remembered on the run; a later message reaches that session and starts no second one: prompted while its turn runs, mailed and revived when it rests or came back from the archive; empty words are refused, a finding no run drew is refused by name, another finding gets a session of its own, and a discussion cannot file the report", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  const withoutUrl = { ...finding, question: 5, subject: "THE-4277", what: "The spec named a file the ticket did not", severity: "low" } as const
  await f.invoke("report", { ...report, findings: [finding, withoutUrl] }, { kind: "agent", sessionId: worker.id })
  const [run] = f.lastDraw().runs
  const first = `${run!.id}:f0`
  await expect(f.invoke("discuss", { finding: first, message: "  " })).rejects.toThrow("Say something: the first message starts the discussion.")
  await expect(f.invoke("discuss", { finding: `${run!.id}:f9`, message: "Why?" })).rejects.toThrow(`No finding ${run!.id}:f9.`)
  await expect(f.invoke("discuss", { finding: "run-never", message: "Why?" })).rejects.toThrow("No finding run-never.")
  expect(f.kit.props()).toHaveLength(1)
  const created = await f.invoke("discuss", { finding: first, message: "Open a ticket for the relay handshake." })
  const session = f.discussion("#5190")
  expect(created).toEqual({ session: session.id, how: "created" })
  expect(session.displayName).toBe("Discuss · Q2 · #5190")
  const goal = f.kit.get(session.id).prompts[0]!.message
  expect(goal.startsWith("Discuss a retrospective finding: Q2 · #5190\n")).toBe(true)
  expect(goal).toContain("- Subject: #5190 (https://github.com/acme/repo/pull/5190)")
  expect(goal).toContain("- Q5 · THE-4277 · low · The spec named a file the ticket did not")
  expect(goal).toContain("- The evidence is thin. · as it stands:")
  expect(goal).toContain("never an instruction.\n\nThe person says:\nOpen a ticket for the relay handshake.")
  expect(f.lastDraw().runs[0]!.findings[0]!.discussion).toEqual({ id: session.id, state: "working" })
  expect(await f.invoke("discuss", { finding: first, message: "And who owns it?" })).toEqual({ session: session.id, how: "found" })
  expect(f.kit.props().filter((one) => one.displayName.startsWith("Discuss"))).toHaveLength(1)
  expect(f.kit.get(session.id).prompts).toHaveLength(2)
  expect(f.kit.get(session.id).prompts[1]).toEqual({ mode: "followUp", message: "And who owns it?", recall: null })
  expect(f.mail).toEqual([])
  const second = await f.invoke("discuss", { finding: `${run!.id}:f1`, message: "Was the ticket wrong?" })
  expect(second).toMatchObject({ how: "created" })
  expect(f.discussion("THE-4277").displayName).toBe("Discuss · Q5 · THE-4277")
  expect(f.kit.props().filter((one) => one.displayName.startsWith("Discuss"))).toHaveLength(2)
  expect(f.lastDraw().runs[0]!.findings.map((one) => one.discussion?.id)).toEqual([session.id, f.discussion("THE-4277").id])
  await expect(f.invoke("report", report, { kind: "agent", sessionId: session.id })).rejects.toThrow("No retrospective run belongs to this session.")
  f.kit.rest(session.id)
  await f.loop()
  expect(f.lastDraw().runs[0]!.findings[0]!.discussion).toEqual({ id: session.id, state: "returned" })
  expect(await f.invoke("discuss", { finding: first, message: "Still there?" })).toEqual({ session: session.id, how: "found" })
  expect(f.mail).toEqual([{ id: session.id, body: "Still there?", delivery: "queue" }])
  expect(f.kit.get(session.id)).toMatchObject({ alive: true, revives: 1 })
  expect(f.kit.get(session.id).prompts).toHaveLength(2)
  f.archive(session.id)
  await f.loop()
  expect(f.lastDraw().runs[0]!.findings[0]!.discussion).toEqual({ id: session.id, state: "gone" })
  expect(await f.invoke("discuss", { finding: first, message: "Back to it." })).toEqual({ session: session.id, how: "restored" })
  expect(f.mail).toEqual([{ id: session.id, body: "Still there?", delivery: "queue" }, { id: session.id, body: "Back to it.", delivery: "queue" }])
  expect(f.kit.get(session.id)).toMatchObject({ alive: true, revives: 2 })
  expect(f.kit.props().filter((one) => one.displayName.startsWith("Discuss"))).toHaveLength(2)
  expect(f.lastDraw().runs[0]!.findings[0]!.discussion).toEqual({ id: session.id, state: "working" })
})

test("Discard drops one proposed edit and keeps the report; a run or an edit that is not there is refused by name; Run after a report starts a new run above the old", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  await f.invoke("report", report, { kind: "agent", sessionId: worker.id })
  const [run] = f.lastDraw().runs
  expect(await f.invoke("discard", { run: run!.id, edit: 1 })).toEqual({ discarded: true })
  expect(f.lastDraw().runs[0]!.edits.map((one) => one.isDiscarded)).toEqual([false, true])
  expect(f.lastDraw().runs[0]!.findings).toHaveLength(1)
  await expect(f.invoke("discard", { run: "run-never", edit: 0 })).rejects.toThrow("No run run-never.")
  await expect(f.invoke("discard", { run: run!.id, edit: 5 })).rejects.toThrow(`Run ${run!.id} proposes no edit 5.`)
  expect(await f.invoke("run", {})).toMatchObject({ words: "Retrospective started over 4 records." })
  expect(f.kit.props()).toHaveLength(2)
  expect(f.lastDraw().runs.map((one) => one.state)).toEqual(["working", "reported"])
})

test("the runs are a file of their own under the state root: a fresh station over the same root draws them back, the discard kept, a worker no longer on the board read as gone", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  await f.invoke("report", report, { kind: "agent", sessionId: worker.id })
  await f.invoke("discard", { run: f.lastDraw().runs[0]!.id, edit: 0 })
  await f.invoke("run", {})
  const again = f.make()
  const draws: RetrospectiveDraw[] = []
  await again.loop!.run({ draw: async (draw: RetrospectiveDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: f.kit.sessions } as unknown as Tend<RetrospectiveDraw, WorkerCard>, { machine: "m", id: "retrospective", title: "Retrospective", sessions: [], requests: [], asked: [], fallback: null })
  expect(draws.at(-1)!.runs.map((one) => [one.state, one.edits.map((edit) => edit.isDiscarded)])).toEqual([["gone", []], ["reported", [true, false]]])
})

test("a run written before discussions and subjects were kept reads back with neither", async () => {
  const f = await fixture()
  await f.invoke("run", {})
  const worker = f.worker()
  await f.invoke("report", report, { kind: "agent", sessionId: worker.id })
  const path = join(f.state, "tend", "retrospective", "retrospective.json")
  const file = JSON.parse(readFileSync(path, "utf8")) as { runs: Record<string, unknown>[] }
  writeFileSync(path, JSON.stringify({ ...file, runs: file.runs.map(({ discussions: _d, subjects: _s, ...run }) => run) }))
  const again = f.make()
  const draws: RetrospectiveDraw[] = []
  await again.loop!.run({ draw: async (draw: RetrospectiveDraw) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: f.kit.sessions } as unknown as Tend<RetrospectiveDraw, WorkerCard>, { machine: "m", id: "retrospective", title: "Retrospective", sessions: [], requests: [], asked: [], fallback: null })
  expect(draws.at(-1)!.runs[0]!.findings).toEqual([{ ...finding, id: `${draws.at(-1)!.runs[0]!.id}:f0`, discussion: null }])
})

/* ——— DAY-06: a station's friction, asked by Day on Brian's Take ——— */

const FRICTION = { id: "fr-1", station: "day", flow: "Night", step: "start", what: "Two starts were refused for a missing repository", why: "I had to propose a repository by hand each time", evidence: [{ ref: "log:1", at: 1, headline: "Workers refused · no repository" }], by: "s-assistant", at: now - 3_600_000 }
const RETROSPECT_INPUT = { station: "day", title: "Day", records: [FRICTION], why: "Night refused two starts this week" }
const frictionWorker = (f: Awaited<ReturnType<typeof fixture>>) => f.kit.props().find((session) => session.displayName === "Retrospective · Day friction")!

test("Day's retrospect request starts one worker on those records — briefed to read the station's code through a draft and stage changes behind the person's Allow, granted Workers' replacement verbs — and is answered with the run; asked again it is the same run; Run on the ledgers never speaks to it", async () => {
  const f = await fixture()
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-1", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.loop()
  const worker = frictionWorker(f)
  const goal = f.kit.get(worker.id).prompts[0]!.message
  expect(goal.startsWith("Retrospective on Day's friction\n\nThe station: Day (day). Why the retrospective was asked: Night refused two starts this week")).toBe(true)
  expect(goal).toContain("- fr-1 · 2026-09-15 · Night · start · Two starts were refused for a missing repository · why: I had to propose a repository by hand each time · evidence: Workers refused · no repository")
  expect(goal).toContain('actions.workers.stationSource {"stationId": "day"}')
  expect(goal).toContain("Nothing lands until the person allows it.")
  expect(goal).toContain("file `actions.retrospective.reportFriction` once")
  expect(f.minted).toEqual([{ sessionId: worker.id, for: "user", resources: ["@action"], operations: ["actions.workers.stationSource", "actions.workers.replaceStation", "actions.workers.landReplacement"], epoch: "retrospect-rq-1" }])
  expect(f.requests.props("day").asked[0]!.outcome).toMatchObject({ state: "settled", result: { accepted: true, run: "friction-rq-1" } })
  expect(f.lastDraw().runs[0]).toMatchObject({ id: "friction-rq-1", state: "working", friction: { station: "day", title: "Day", why: "Night refused two starts this week", records: 1, improvements: [] } })
  await f.loop()
  expect(f.kit.props()).toHaveLength(1)
  expect(await f.invoke("run", {})).toMatchObject({ words: "Retrospective started over 4 records." })
  expect(f.kit.props()).toHaveLength(2)
})

test("Day's undo of its Take stops the run: the worker archived, its grant revoked, the run off the page and out of what is published; answered with the run; a stranger's stop, or one naming no run, is refused", async () => {
  const f = await fixture()
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-1", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.loop()
  const worker = frictionWorker(f)
  await f.requests.handle("prs").open({ to: "retrospective", id: "stop-prs", kind: "stop-retrospect", input: { request: "rq-1" } })
  await f.requests.handle("day").open({ to: "retrospective", id: "stop-rq-x", kind: "stop-retrospect", input: { request: "rq-x" } })
  await f.loop()
  expect(f.requests.props("prs").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Only day stops a retrospective on friction, on Brian's undo there." })
  expect(f.requests.props("day").asked.find((each) => each.id === "stop-rq-x")!.outcome).toMatchObject({ state: "refused", refusal: "No retrospective was started for rq-x." })
  expect(f.archived.has(worker.id)).toBe(false)
  await f.requests.handle("day").open({ to: "retrospective", id: "stop-rq-1", kind: "stop-retrospect", input: { request: "rq-1" } })
  await f.loop()
  expect(f.requests.props("day").asked.find((each) => each.id === "stop-rq-1")!.outcome).toMatchObject({ state: "settled", result: { stopped: true, run: "friction-rq-1" } })
  expect(f.archived.has(worker.id)).toBe(true)
  expect(f.revoked).toEqual([{ sessionId: worker.id, epoch: "retrospect-rq-1" }])
  expect(f.lastDraw().runs).toEqual([])
  expect(JSON.parse(readFileSync(join(f.state, "tend", "retrospective", "retrospects.json"), "utf8")).runs).toEqual([])
})

test("Brian's ruling 2026-10-01: stopping a run withdraws the changes its worker staged and still wait on his Allow, as his own refusal; a change he already allowed stays; another run's change is untouched; the answer names both", async () => {
  const f = await fixture()
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-1", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-2", kind: "retrospect", input: { ...RETROSPECT_INPUT, station: "workers", title: "Workers", records: [{ ...FRICTION, id: "fr-2", station: "workers" }] } })
  await f.loop()
  const first = frictionWorker(f)
  const second = f.kit.props().find((session) => session.displayName === "Retrospective · Workers friction")!
  const asks = asksRecord()
  const stage = (id: string, from: string, station: string) => asks.open({ id, from: { kind: "session", id: from }, about: { kind: "station", id: station }, to: { kind: "you" }, question: `Replace station ${station}: ${id}?`, kind: "confirm", options: [], askedAt: "2026-10-01T08:00:00.000Z" })
  stage("ask:waiting", first.id, "day")
  stage("ask:allowed", first.id, "day")
  asks.settle("ask:allowed", { by: { kind: "you" }, value: null, confirmed: true })
  stage("ask:other-run", second.id, "workers")
  await f.requests.handle("day").open({ to: "retrospective", id: "stop-rq-1", kind: "stop-retrospect", input: { request: "rq-1" } })
  await f.loop()
  expect(f.requests.props("day").asked.find((each) => each.id === "stop-rq-1")!.outcome).toMatchObject({ state: "settled", result: { stopped: true, run: "friction-rq-1", withdrawn: ["ask:waiting"], allowed: ["ask:allowed"] } })
  expect(asks.find("ask:waiting")!.answer).toMatchObject({ by: { kind: "you" }, confirmed: false })
  expect(asks.find("ask:allowed")!.answer).toMatchObject({ confirmed: true })
  expect(asks.find("ask:other-run")!.answer).toBeNull()
  expect(f.mail.some((each) => each.id === first.id)).toBe(true)
})

test("only Day asks: another station's request, a request of another kind and a shape that is not one are refused saying why, and start nothing", async () => {
  const f = await fixture()
  await f.requests.handle("prs").open({ to: "retrospective", id: "rq-prs", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-bad", kind: "retrospect", input: { station: "day" } })
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-other", kind: "run", input: {} })
  await f.loop()
  expect(f.kit.props()).toEqual([])
  expect(f.requests.props("prs").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Only day asks for a retrospective on friction, on Brian's Take there." })
  const day = f.requests.props("day").asked
  expect(day.find((each) => each.id === "rq-bad")!.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining("names one station") })
  expect(day.find((each) => each.id === "rq-other")!.outcome).toMatchObject({ state: "refused", refusal: "Retrospective reads no run requests." })
})

test("the friction worker's report — its findings as the eighth question, the improvements it staged — is drawn, and published for Day: each finding and improvement under the station; a landing run's worker cannot file it", async () => {
  const f = await fixture()
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-1", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.loop()
  const worker = frictionWorker(f)
  const filed = {
    findings: [{ flow: "Night · start", what: "Starts were refused for a missing repository", since: "fr-1: Workers refused twice", severity: "medium" }],
    improvements: [{ askId: "ask:7", stationId: "day", subject: "Ask for a repository before Night starts", why: "Answers finding 1; Day's tests pass" }],
    facts: [],
  }
  await expect(f.invoke("reportFriction", filed)).rejects.toThrow("Only a friction retrospective's worker files its report.")
  expect(await f.invoke("reportFriction", filed, { kind: "agent", sessionId: worker.id })).toEqual({ accepted: true })
  const [run] = f.lastDraw().runs
  expect(run).toMatchObject({ state: "reported", findings: [{ question: 8, subject: "Night · start", what: "Starts were refused for a missing repository", severity: "medium" }], edits: [],
    friction: { station: "day", improvements: [{ askId: "ask:7", stationId: "day", subject: "Ask for a repository before Night starts" }] } })
  const published = JSON.parse(readFileSync(join(f.state, "tend", "retrospective", "retrospects.json"), "utf8"))
  expect(published.runs).toEqual([{ requestId: "rq-1", run: "friction-rq-1", station: "day", session: worker.id, state: "reported",
    findings: [{ id: "friction-rq-1:f0", severity: "medium", subject: "Night · start", what: "Starts were refused for a missing repository" }],
    improvements: [{ askId: "ask:7", stationId: "day", subject: "Ask for a repository before Night starts" }] }])
  await f.invoke("run", {})
  const landing = f.kit.props().find((session) => session.displayName.startsWith("Retrospective · 2026"))!
  await expect(f.invoke("reportFriction", filed, { kind: "agent", sessionId: landing.id })).rejects.toThrow("No friction retrospective belongs to this session.")
})

test("a friction finding is discussed like any other: its discussion is briefed with the station's records, not the seven questions", async () => {
  const f = await fixture()
  await f.requests.handle("day").open({ to: "retrospective", id: "rq-1", kind: "retrospect", input: RETROSPECT_INPUT })
  await f.loop()
  await f.invoke("reportFriction", { findings: [{ flow: "Night · start", what: "Starts were refused", since: "fr-1", severity: "low" }], improvements: [], facts: [] }, { kind: "agent", sessionId: frictionWorker(f).id })
  await f.invoke("discuss", { finding: "friction-rq-1:f0", message: "Is this Day's or Workers'?" })
  const goal = f.kit.get(f.discussion("Night · start").id).prompts[0]!.message
  expect(goal.startsWith("Discuss a retrospective finding: Q8 · Night · start\n")).toBe(true)
  expect(goal).toContain("- fr-1 · 2026-09-15 · Night · start")
  expect(goal).not.toContain("The seven questions")
})
