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
import { conversationTestKit } from "tend/testing"

import { createRetrospectiveStation, type RetrospectiveDraw } from "./station"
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
  const tend = {
    draw: async (draw: RetrospectiveDraw) => { draws.push(draw) },
    manage: () => ({ retire: async () => {} }),
    sessions: {
      ...kit.sessions,
      send: async (input: { id: string; body: string; delivery: "queue" }) => { mail.push(input); await kit.sessions.send(input) },
      restore: async (id: string) => { kit.get(id); archived.delete(id) },
      await: async ({ session }: { session: { id: string } }) => (onBoard().some((standing) => standing.id === session.id) ? { kind: "timeout" } : { kind: "session", state: "gone" }),
    },
  } as unknown as Tend<RetrospectiveDraw, WorkerCard>
  const machine = "brian@dev.internal"
  const ctx = (caller: ActionProps["caller"]): ActionProps => ({ machine, id: "retrospective", title: "Retrospective", sessions: onBoard().map((session) => ({ ...session, machine })), requests: [], asked: [], fallback: null, caller })
  const archive = (id: string) => { kit.rest(id); archived.add(id) }
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }) => {
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve(action.run(tend, input as never, ctx(caller)))
  }
  const loop = () => station.loop!.run(tend, ctx({ kind: "user" }))
  const worker = () => kit.props().find((session) => session.displayName.includes("Retrospective"))!
  const discussion = (subject: string) => kit.props().find((session) => session.displayName.startsWith("Discuss ·") && session.displayName.endsWith(subject))!
  return { station, kit, draws, mail, invoke, loop, worker, discussion, archive, state, make, tend, ctx, lastDraw: () => draws.at(-1)! }
}

test("Run, Discard and Discuss are a person's presses and report the worker's; each press wears its title; the station stands on the profile's machine", async () => {
  const f = await fixture()
  const actions = f.station.actions ?? {}
  expect(Object.fromEntries(Object.entries(actions).map(([name, action]) => [name, action.access ?? "station"]))).toEqual({ run: "user", discard: "user", discuss: "user", report: "station" })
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
  expect(f.kit.get(session.id).prompts[1]).toEqual({ mode: "followUp", message: "And who owns it?" })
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
