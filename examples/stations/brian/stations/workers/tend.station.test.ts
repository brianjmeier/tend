import { stationIoFixture } from "../../testing/station-io";

import { testClock } from "../../../../../packages/protocol/src/test-clock"
import { REQUEST_ID_PATTERN } from "tend"
import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { asksPath, asksRecord } from "./lib/asks-record"
import { stateRoot } from "./lib/private-state"
import { itemsPath, publishItems } from "./lib/published-items"
import type { ActionProps, IsolateRunInput, SessionAsk, SessionAskRequest, Tend } from "tend"
import { conversationTestKit, requestTestKit, type RequestTestKit, agentCaller } from "tend/testing"

import { nodeStationId, UNDRAWN, workflowRecords } from "./workflows/workflow-record"
import { createWorkersStation, MESSAGE_GONE, type WorkerRegion, type WorkerSeams } from "./station"
import { EXAMPLE_REPOSITORIES, EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import type { WorkerCard } from "./controller"
import { LEAD_PASSES_AT_MOST } from "./lib/revise-requests"
import { createWorkerRoster, defaultRosterRoot, type RosterEntry } from "./lib/worker-roster"
import { withAdoptedSession } from "./lib/worker-projection"
import { COMPACT_LINE } from "./lib/worker-batches"
import { BACKGROUND_DONE_REFUSAL } from "./lib/worker-retirement"
import { createWorkersProfile, createWorkflowExecution, type WorkflowProfile } from "./lib/workflow-profile"
import { shippedZellijAuthoring } from "./lib/workflow-machine-authoring"
import { workersSettingsOf } from "./settings"
import { toJsonPaint } from "../../../../../apps/daemon/src/sessions/tend-handle"
import { publicModelChoices } from "../../../../../apps/daemon/src/conversations/program-palette"
import { createIsolateRunner, spawnIsolate } from "../../../../../apps/daemon/src/isolate/isolate-runner"
import { isolateCommand } from "../../../../../apps/daemon/src/isolate/isolate-command"
import { configureClone, databaseWritesOf } from "./lib/database-writes"
import { monorepo } from "./lib/database-adapters/monorepo"
import { leaseRequestId, PANTRY_RELEASE } from "./lib/pantry-protocol"
import { DATABASE_WAIT_MS } from "./database"
import { UNSAVED_BOARD, UNSAVED_PAGE, UNSAVED_RECHECK_MS } from "./lib/session-retirement"
import { daemonBoards } from "../../testing/daemon-boards"
import { validateActionInput } from "../../../../../packages/tend/src/action-schema"
import { createPantryStation } from "../pantry/station"
import { pantrySettingsOf } from "../pantry/settings"
import type { ManagedCommandRunner } from "./lib/managed-command"
import type { ManagedWorkspaces } from "./lib/managed-workspaces"

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})
const temp = (prefix: string): string => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(path)
  return path
}
const COMPACTING_PROGRAM = { settings: [{ id: "compact", label: "Compact", kind: "action" }] }
const START = Date.parse("2026-10-02T12:00:00.000Z")
let environment: Readonly<Record<string, string>> = {}
beforeEach(() => { environment = { XDG_STATE_HOME: temp("tend-state-") } })
const noFetch = (async () => { throw new Error("The Workers suite makes no HTTP call.") }) as unknown as typeof fetch
const io = () => {
  const fixture = stationIoFixture()
  return { ...fixture.io, environment, clock: fixture.clock }
}

const work = (): WorkflowProfile => createWorkersProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
const noAgentChoice: ActionProps["agentChoice"] = { kind: "not-requested" }
const agentChoiceFor = (program: string): ActionProps["agentChoice"] => ({ kind: "available", choice: { program }, preview: {
  program: { id: program, label: program }, model: { kind: "unknown" }, effort: { kind: "unknown" },
} })

const fixture = async (profile: WorkflowProfile = work(), machine = "brian@dev.internal", sessionMachine = "brian@dev.internal", seams: WorkerSeams = {}) => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const stationIo = io()
  const station = createWorkersStation(profile, stationIo, undefined, seams)
  const kit = conversationTestKit()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES, upkeep: { now: stationIo.clock.now, warn: () => {} } })
  const draws: WorkerRegion[] = []
  const cards = new Map<string, WorkerCard>()
  const mail: { id: string; body: string; delivery: "queue" | "steer"; when: "now" | "running"; requestId: string }[] = []
  const transcriptReads: unknown[] = []
  const heard = new Map<string, string>()
  const programs = new Map<string, { settings: { id: string; label: string; kind: string }[] }>()
  const send = async (input: { id: string; body: string; delivery: "queue" | "steer"; when: "now" | "running"; requestId: string }) => {
    expect(input.requestId).toMatch(REQUEST_ID_PATTERN)
    mail.push(input)
    await kit.sessions.send(input)
  }
  const invoked: { as: string; operation: string; input: Record<string, unknown> }[] = []
  const prompt = async (input: Parameters<typeof kit.sessions.prompt>[0]) => {
    await kit.sessions.prompt(input)
    const session = kit.props().find((candidate) => candidate.id === input.id)
    if (input.recall === null || session === undefined) return
    const sessions = kit.props().map((held) => ({ ...held, machine: sessionMachine }))
    await station.prompted!.run(tend, { session: { id: session.id, displayName: session.displayName, alive: session.alive }, words: input.message }, { machine, id: "workers", title: "Workers", sessions, requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  }
  const managed = new Set<Promise<unknown>>()
  const isolates = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers: stationIo.clock })
  const tend = { draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: (start: () => { result: Promise<unknown> }) => {
    const result = start().result
    managed.add(result)
    void result.finally(() => managed.delete(result)).catch(() => {})
    return result
  },
    isolate: { run: (input: IsolateRunInput) => isolates.start(input).answer },
    actions: {
      invoke: async (call: { as: string; operation: string; input: Record<string, unknown> }) => { invoked.push(call); return {} },
      check: async (call: { operation: string }) => (call.operation.startsWith("actions.workers.") ? { ok: true } : { ok: false, refusal: "The Tend session credential has no current grant for that procedure." }),
    },
    sessions: { ...kit.sessions, send, prompt,
    ask: async (id: string, request: SessionAskRequest): Promise<SessionAsk> => {
      const lane = kit.get(id)
      const raised: SessionAsk = { id: `ask:core-${lane.asks.length + 1}`, askedAt: "2026-10-21T14:02:00.000Z", raisedBy: { kind: "station", stationId: "workers" }, context: request.context, questions: request.questions.map((question) => ({ question: question.question, options: question.options, answer: { kind: "words" } })), wait: { waits: true }, answer: null }
      lane.asks.push(raised)
      return raised
    },
    messages: async () => ({ messages: [], revision: 0 }),
    draw: async (id: string, card: WorkerCard) => { cards.set(id, card) },
    transcript: async (input: { id: string }) => { transcriptReads.push(input); const word = heard.get(input.id); return { items: word === undefined ? [] : [{ item: { role: "user", parts: [{ kind: "text", text: word }] } }], program: programs.get(input.id) ?? COMPACTING_PROGRAM } },
  } } as unknown as Tend<WorkerRegion, WorkerCard>
  const spawn = (name: string) => kit.sessions.spawn({ displayName: name, conversation: { keepAlive: false } })
  const isolated = await spawn("worker:iso · Fix the thing")
  const shared = await spawn("worker:shr · Read the thing")
  const foreign = await spawn("Dragged in")
  const unrostered = await spawn("Nobody's")
  const clone = temp("tend-clone-")
  const sharedRoot = temp("tend-shared-")
  const sharedSlot = "55555555-5555-4555-8555-555555555555"
  const checkout = join(sharedRoot, sharedSlot, "checkout")
  mkdirSync(checkout, { recursive: true, mode: 0o700 })
  await stationIo.workspaceStorage.writeMetadata(join(sharedRoot, sharedSlot, "metadata.json"), { version: 1, slot: sharedSlot, repository: "monorepo", origin: EXAMPLE_REPOSITORIES.monorepo.origin, branch: "main", head: "0".repeat(40) })
  writeFileSync(join(clone, "a.ts"), "iso\n")
  writeFileSync(join(checkout, "a.ts"), "shr\n")
  const entry = (slot: string, sessionId: string, workspace: RosterEntry["workspace"]): RosterEntry => ({
    slot, role: "frontline", origin: { kind: "user" }, supervisor: null, root: slot, goal: slot, sessionId, workspace, createdAt: "2026-09-09T00:00:00.000Z",
  })
  await roster.mutate(() => ({
    entries: [
      entry("iso", isolated.id, { mode: "isolated", cwd: clone, repository: "tend", branch: "main" }),
      entry("shr", shared.id, { mode: "shared", cwd: checkout }),
      entry("frn", foreign.id, { mode: "foreign" }),
    ],
    result: undefined,
  }))
  const declared = station.machine.agent
  const defaultChoice: ActionProps["agentChoice"] = declared === undefined ? noAgentChoice : agentChoiceFor(declared.id)
  const invoke = (name: string, input: object, caller: ActionProps["caller"] = { kind: "user" }, sessions: ActionProps["sessions"] = kit.props().map(session => ({ ...session, machine: sessionMachine })), agentChoice: ActionProps["agentChoice"] = defaultChoice, start?: ActionProps["start"]) => {
    const ctx: ActionProps = { machine, id: "workers", title: "Workers", sessions, requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice, ...(start === undefined ? {} : { start }) }
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve().then(() => action.run(tend, input as never, ctx))
  }
  return { station, stationIo, kit, draws, cards, mail, transcriptReads, heard, programs, invoke, invoked, isolated, shared, foreign, unrostered, clone, checkout, tend, roster, entry, machine, sessionMachine,
    awaitManaged: async () => { while (managed.size > 0) await Promise.allSettled([...managed]) } }
}

test("a new folder keeps the profile's identity after a station reload", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, execution: { ...base.execution, newId: () => "folder-owned-id" } }
  const f = await fixture(profile)
  expect(await f.invoke("newFolder", { label: "Fixes" })).toEqual({ id: "folder-owned-id", label: "Fixes" })
  const reloaded = createWorkersStation(profile, io())
  const ctx: ActionProps = { machine: f.machine, id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: noAgentChoice }
  expect(await reloaded.actions!.folders!.run(f.tend, {} as never, ctx)).toMatchObject({ folders: [{ id: "folder-owned-id", label: "Fixes" }] })
})

test("watchSlack refuses a link that is not a Slack message link, in plain words", async () => {
  const f = await fixture()
  await expect(f.invoke("watchSlack", { name: "bad-link", link: "not a link" }, agentCaller(f.isolated.id))).rejects.toThrow("Pass the link as Slack copies it")
})

test("a monitor's returned identity names the persisted monitor", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, execution: { ...base.execution, newId: () => "monitor-owned-id" } }
  const f = await fixture(profile)
  const added = await f.invoke("addMonitor", { name: "ready", source: 'return { status: "ok", summary: "Ready" }', timeoutSeconds: 5, when: "change", once: false, then: { kind: "mail" } }, agentCaller(f.isolated.id))
  expect(added).toMatchObject({ monitorId: "monitor-owned-id", name: "ready", first: { status: "ok", summary: "Ready" } })
  expect(await f.invoke("listMonitors", {}, agentCaller(f.isolated.id))).toMatchObject({ monitors: [{ id: "monitor-owned-id", name: "ready" }] })
  await requestPass(f, requestTestKit({ stations: ["workers"] }))
  expect(await f.invoke("listMonitors", {}, agentCaller(f.isolated.id))).toMatchObject({ monitors: [{ id: "monitor-owned-id", runs: 2, last: { status: "ok", summary: "Ready" } }] })
})

test("what a Worker's session saved reaches the region and its card as one chip, and the person reads the sources", async () => {
  const f = await fixture()
  const record = { name: "gather", kind: "program", source: "return 1", sha256: "a".repeat(64), revision: 2, savedBy: { session: f.isolated.id, callsign: "fox" }, savedAt: "2026-10-25T09:00:00.000Z" }
  const { source: _source, ...entry } = record
  const sourcesRead: string[] = []
  Object.assign(f.tend, { code: {
    held: async ({ session }: { session: string }) => {
      sourcesRead.push(session)
      return { code: session === f.isolated.id ? [record] : [] }
    },
    heldList: async ({ session }: { session: string }) => ({ code: session === f.isolated.id ? [entry] : [] }),
  } })
  const { draw } = await requestPass(f, requestTestKit({ stations: ["workers"] }))
  expect(draw.saved).toEqual({ [f.isolated.id]: [{ name: "gather", kind: "program", revision: 2, savedAt: "2026-10-25T09:00:00.000Z", sha256: "a".repeat(64), lastRun: null, runs: 0 }] })
  expect(f.cards.get(f.isolated.id)?.chips).toContain("1 saved")
  expect(f.cards.get(f.shared.id)?.chips ?? []).not.toContain("1 saved")
  expect(sourcesRead).toEqual([])
  expect(await f.invoke("readSavedCode", { sessionId: f.isolated.id })).toEqual({ code: [record] })
})

test("only the person reads a Worker's saved code: no agent is lent the read", async () => {
  const f = await fixture()
  expect(f.station.actions?.readSavedCode?.access).toBe("user")
  expect(f.station.actions?.readSavedCode?.delegable).toBeUndefined()
})

test("a monitor that acts runs its action as its Worker through tend.actions.invoke on the loop's first alert, not while it is added", async () => {
  const f = await fixture()
  const caller = agentCaller(f.isolated.id)
  const then = { kind: "act", action: "actions.workers.message", input: '{"workerId":"shr","text":"Upstream is done."}' }
  const added = await f.invoke("addMonitor", { name: "upstream", source: 'return { status: "alert", summary: "Done" }', timeoutSeconds: 5, when: "turns-alert", once: true, then }, caller)
  expect(added).toMatchObject({ first: { status: "alert" }, wouldAct: true })
  expect(f.invoked).toEqual([])
  await requestPass(f, requestTestKit({ stations: ["workers"] }))
  expect(f.invoked).toEqual([{ as: f.isolated.id, operation: "actions.workers.message", input: { workerId: "shr", text: "Upstream is done." } }])
  await expect(f.invoke("addMonitor", { name: "merge", source: 'return { status: "ok", summary: "Not yet" }', timeoutSeconds: 5, when: "turns-alert", once: true, then: { ...then, action: "actions.fixers.merge" } }, caller))
    .rejects.toThrow("actions.fixers.merge would be refused: The Tend session credential has no current grant for that procedure.")
})

test("a monitor refuses an unspecified deadline or notification policy without persisting it", async () => {
  const f = await fixture()
  const caller = agentCaller(f.isolated.id)
  const source = 'return { status: "ok", summary: "Ready" }'
  await expect(f.invoke("addMonitor", { name: "no-deadline", source, when: "never", once: false, then: { kind: "mail" } }, caller)).rejects.toThrow("timeoutSeconds")
  await expect(f.invoke("addMonitor", { name: "no-notify", source, timeoutSeconds: 5, once: false, then: { kind: "mail" } }, caller)).rejects.toThrow("when")
  expect(await f.invoke("listMonitors", {}, caller)).toMatchObject({ monitors: [] })
})

test("the Workers actions stand", async () => {
  const { station } = await fixture()
  const actions = station.actions ?? {}
  for (const name of ["delegate", "inspect", "models", "logs", "cancel", "wait", "retry", "archive", "clearSettled", "stopTree"]) {
    expect(actions[name]).toBeDefined()
  }
  expect(actions).not.toHaveProperty("openTerminal")
  expect(actions).not.toHaveProperty("claudeCode")
  expect(station.machine.transport).toBe("ssh")
})

test("Workers' models action reads the selected station cache before any Worker exists", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-zero-models-") }
  const station = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["brianjmeier/tend"] }), stationIoFixture().io), io())
  const calls: unknown[] = []
  const tend = { stations: { models: async (input: unknown) => {
    calls.push(input)
    return { status: "ok", sourceProgram: "claude-code", models: { models: [{ value: "sonnet", name: "Sonnet" }] }, thinkingLevels: { levels: [] } }
  } } } as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx: ActionProps = { id: "workers", title: "Workers", machine: "local", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: noAgentChoice }
  const result = await station.actions!.models!.run(tend, { program: "claude-code" } as never, ctx)
  expect(result).toMatchObject({ status: "ok", sourceProgram: "claude-code", models: [{ id: "sonnet", value: "sonnet" }] })
  expect(calls).toEqual([{ stationId: "workers", program: "claude-code" }])
})

test("Workers discovers only the selected program's routes and admits an OpenCode Go start beside a live Pi conversation", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-models-") }
  const profile = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["brianjmeier/tend"] }), stationIoFixture().io)
  const station = createWorkersStation(profile, io())
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  const pi = {
    id: "sess-pi", displayName: "Pi", alive: true,
    conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 },
  } as const
  const live: unknown[] = [pi]
  const readIds: string[] = []
  let wrongSource = false
  let wrongProgram = false
  let catalogStatus: "ok" | "unavailable" = "ok"
  const spawned: unknown[] = []
  const sessions = {
    landing: async ({ program }: { program: string }) => ({ program }),
    agentInfo: async ({ id, program }: { id: string; program: string }) => {
      readIds.push(id)
      const source = { status: catalogStatus, sourceProgram: wrongProgram ? "another-program" : program, sourceSessionId: wrongSource ? "sess-wrong" : id }
      if (id === "sess-open") return { ...source, models: { models: publicModelChoices([{ value: "opencode-go/gpt-5.6-luna", label: "GPT 5.6 Luna" }], { models: [{ provider: "opencode-go", id: "gpt-5.6-luna", name: "GPT 5.6 Luna" }] }) }, thinkingLevels: { levels: [] } }
      if (id === "sess-claude") return { ...source, models: { models: publicModelChoices([{ value: "sonnet", label: "Claude Sonnet" }], { models: [{ value: "sonnet", label: "Claude Sonnet" }] }) }, thinkingLevels: { levels: [] } }
      return { ...source, models: { models: publicModelChoices([{ value: "fireworks/same", label: "Same" }, { value: "venice/same", label: "Same" }], { models: [
        { provider: "fireworks", id: "same", name: "Same", cost: { input: 0.2, output: 0.8 } },
        { provider: "venice", id: "same", name: "Same", cost: { input: 0.3, output: 0.9 } },
        { provider: "fireworks", id: "ghost", name: "Ghost", cost: { input: 0.1, output: 0.1 } },
      ] }) }, thinkingLevels: { levels: ["off", "high"] } }
    },
    spawn: async (input: unknown) => { spawned.push(input); return { id: "sess-new" } },
  }
  const tend = { manage: () => Promise.resolve(), sessions } as unknown as Tend<WorkerRegion, WorkerCard>
  const props = (program?: string): ActionProps => ({
    id: "workers", title: "Workers", machine: "local", sessions: live as never,
    requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller: { kind: "user" }, checked: null, agentChoice: (program ?? station.machine.agent?.id) === undefined ? noAgentChoice : agentChoiceFor((program ?? station.machine.agent!.id)),
    ...(program === undefined ? {} : { start: { program } }),
  })
  const models = (input: object, program?: string) => station.actions!.models!.run(tend, input as never, props(program))
  const delegate = (model: string, program: string) => station.actions!.delegate!.run(tend, {
    role: "frontline", goal: "Answer in one sentence", model,
    workspace: { mode: "isolated", repository: "tend", branch: "main" },
  } as never, props(program))

  expect(await models({}, "pi")).toMatchObject({
    status: "ok", sourceProgram: "pi", sourceSessionId: "sess-pi",
    models: [{ id: "fireworks/same", cost: { input: 0.2, output: 0.8 } }, { id: "venice/same", cost: { input: 0.3, output: 0.9 } }],
  })
  expect(await models({ program: "opencode" })).toMatchObject({ status: "unavailable", sourceProgram: "opencode" })
  expect(readIds).toEqual(["sess-pi"])
  await expect(delegate("unknown/model", "pi")).rejects.toThrow("Unknown or disallowed configured model")
  await expect(delegate("fireworks/ghost", "pi")).rejects.toThrow("Unknown or disallowed configured model")
  expect(readIds).toEqual(["sess-pi", "sess-pi", "sess-pi"])
  expect(await roster.entries()).toEqual([])
  expect(spawned).toEqual([])
  const accepted = await delegate("opencode-go/gpt-5.6-luna", "opencode")
  expect(accepted).toMatchObject({ status: "accepted" })
  const entries = await roster.entries()
  expect(entries).toHaveLength(1)
  expect(entries[0]?.launch).toMatchObject({ program: "opencode", model: "opencode-go/gpt-5.6-luna" })
  expect(readIds).toEqual(["sess-pi", "sess-pi", "sess-pi"])
  expect(spawned).toEqual([])
  live.push({ id: "sess-open", displayName: "OpenCode", alive: true, conversation: { program: "opencode", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } })
  expect(await models({ program: "opencode" })).toMatchObject({ status: "ok", sourceProgram: "opencode", sourceSessionId: "sess-open", models: [{ id: "opencode-go/gpt-5.6-luna" }] })
  await expect(delegate("opencode-go/unknown", "opencode")).rejects.toThrow("Unknown or disallowed configured model")
  expect((await roster.entries())).toHaveLength(1)
  expect(readIds.at(-1)).toBe("sess-open")
  live.push({ id: "sess-claude", displayName: "Claude", alive: true, conversation: { program: "claude-code", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } })
  expect(await models({ program: "claude-code" })).toMatchObject({ status: "ok", sourceProgram: "claude-code", models: [{ id: "sonnet", value: "sonnet", label: "Claude Sonnet" }] })
  await expect(delegate("sonnet", "pi")).rejects.toThrow("refused by policy")
  expect(await delegate("sonnet", "claude-code")).toMatchObject({ status: "accepted" })
  expect(await station.actions!.models!.run(tend, {} as never, { ...props(), agentChoice: agentChoiceFor("pi") })).toMatchObject({ status: "ok", sourceProgram: "pi", sourceSessionId: "sess-pi" })
  expect((await roster.entries())).toHaveLength(2)
  wrongSource = true
  expect(await models({ program: "pi" })).toMatchObject({ status: "unavailable", sourceProgram: "pi", code: "model_catalog_unavailable" })
  wrongSource = false
  wrongProgram = true
  expect(await models({ program: "pi" })).toMatchObject({ status: "unavailable", sourceProgram: "pi", code: "model_catalog_unavailable" })
  wrongProgram = false
  catalogStatus = "unavailable"
  expect(await models({ program: "pi" })).toMatchObject({ status: "unavailable", sourceProgram: "pi", code: "model_catalog_unavailable" })
})

test("a Pi Worker delegates children through the authored action onto offered programs with their models and parent", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-cross-program-state-") }
  environment = { ...environment, PRS_REPOSITORY: "test/repo" }
  const origin = temp("tend-cross-program-origin-")
  const git = (...args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { cwd: origin, stdout: "pipe", stderr: "pipe" })
    expect(result.exitCode).toBe(0)
  }
  git("init", "-b", "main")
  writeFileSync(join(origin, "README.md"), "local clone fixture\n")
  git("add", "README.md")
  git("-c", "user.name=Tend Test", "-c", "user.email=tend@example.test", "commit", "-m", "seed")

  const base = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["test/repo"] }), stationIoFixture().io)
  const profile: WorkflowProfile = { ...base, repositories: { default: "repo", allowed: ["repo"], catalog: { repo: { origin, defaultBranch: "main" } } } }
  const station = createWorkersStation(profile, io())
  expect(station.actions?.delegate?.input).toHaveProperty("program")
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, "workers"), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  const parentId = "sess-pi-parent"
  const parentSlot = "11111111-1111-4111-8111-111111111111"
  await roster.mutate(() => ({ entries: [{
    slot: parentSlot, sessionId: parentId, role: "frontline", origin: { kind: "user" }, supervisor: null,
    root: parentSlot, goal: "Supervise children", workspace: { mode: "foreign" }, createdAt: new Date(START).toISOString(),
  }], result: undefined }))
  const parent = { id: parentId, displayName: "Pi parent", alive: true, conversation: { program: "pi", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }
  const spawned: Array<{ parent?: string; conversation: { program?: string; model?: { provider: string; modelId: string } } }> = []
  let catalogReads = 0
  let flipCatalogAfterFirstRead = false
  const managed = new Set<Promise<unknown>>()
  const tend = { draw: async () => {}, manage: (start: () => { result: Promise<unknown> }) => {
    const result = start().result
    managed.add(result)
    void result.finally(() => managed.delete(result)).catch(() => {})
    return result
  }, sessions: {
    landing: async ({ program }: { program: string }) => ({ program }),
    spawn: async (input: (typeof spawned)[number]) => { spawned.push(input); return { id: `sess-child-${spawned.length}` } },
    draw: async () => {},
    agentInfo: async ({ id, program }: { id: string; program: string }) => {
      catalogReads++
      const model = flipCatalogAfterFirstRead && catalogReads > 1 ? "opus" : "sonnet"
      return { status: "ok", sourceProgram: program, sourceSessionId: id,
        models: { models: publicModelChoices([{ value: model, label: `Claude ${model}` }], { models: [{ value: model, label: `Claude ${model}` }] }) },
        thinkingLevels: { levels: [] } }
    },
  } } as unknown as Tend<WorkerRegion, WorkerCard>
  const props = (caller: ActionProps["caller"], start?: { program: string }): ActionProps => ({
    id: "workers", title: "Workers", machine: "local", sessions: [parent] as never,
    requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice: start === undefined ? agentChoiceFor(station.machine.agent!.id) : agentChoiceFor(start.program), ...(start === undefined ? {} : { start }),
  })
  const invoke = (program: string, model: string, ctx = props(agentCaller(parentId))) =>
    station.actions!.delegate!.run(tend, { role: "background", goal: `Work on ${program}`, program, model } as never, ctx)
  const waitForLaunch = async (slot: string) => {
    await Promise.all([...managed])
    const entry = (await roster.entries()).find((candidate) => candidate.slot === slot)
    if (entry?.sessionId !== undefined) return entry
    if (entry?.launchFailure !== undefined) throw new Error(entry.launchFailure.message)
    throw new Error(`Worker ${slot} did not launch.`)
  }

  for (const [program, model, configured] of [
    ["claude-code", "sonnet", { modelId: "sonnet" }],
    ["opencode", "opencode-go/gpt-5.6-luna", { provider: "opencode-go", modelId: "gpt-5.6-luna" }],
    ["codex", "openai/gpt-6-sol", { provider: "openai", modelId: "gpt-6-sol" }],
  ] as const) {
    const accepted = await invoke(program, model) as { slot: string; status: string }
    expect(accepted.status).toBe("accepted")
    const entry = await waitForLaunch(accepted.slot)
    expect(entry).toMatchObject({ origin: { kind: "session", sessionId: parentId }, supervisor: parentId, root: parentSlot, recipe: { program, model }, workspace: { mode: "isolated" } })
    expect(spawned.at(-1)).toMatchObject({ parent: parentId, conversation: { program, model: configured } })
  }

  const before = await roster.entries()
  const checkouts = join(defaultRosterRoot(environment, "workers"), "workspaces")
  const beforeCheckouts = readdirSync(checkouts).filter((name) => !name.startsWith("."))
  await expect(invoke("unknown", "openai/gpt-6-sol")).rejects.toThrow('Workers does not offer the program "unknown"')
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "unknown",
  } as never, props(agentCaller(parentId)))).rejects.toThrow('Workers does not offer the program "unknown"')
  const claudeCatalog = { id: "sess-claude-catalog", displayName: "Claude catalog", alive: true,
    conversation: { program: "claude-code", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "opus",
  } as never, { ...props(agentCaller(parentId)), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unknown or disallowed configured model")
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "sonnet", thinkingLevel: "",
  } as never, { ...props(agentCaller(parentId)), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unsupported thinking level")
  const policyChoice: ActionProps["agentChoice"] = { kind: "available", choice: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" }, preview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, effort: { kind: "named", name: "medium" },
  } }
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "claude-opus-5-5",
  } as never, { ...props(agentCaller(parentId)), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unknown or disallowed configured model")
  const noAgent: WorkflowProfile = { ...profile, execution: createWorkflowExecution(shippedZellijAuthoring({ host: "local", agent: null, agents: [], environmentDirectory: null, runner: null }), profile.execution) }
  const unavailable = createWorkersStation(noAgent, io())
  await expect(unavailable.actions!.delegate!.run(tend, {
    role: "background", goal: "Unavailable program", program: "claude-code",
  } as never, props(agentCaller(parentId)))).rejects.toThrow('Workers does not offer the program "claude-code"')
  expect(await roster.entries()).toEqual(before)
  const drafted = await station.actions!.prestart!.run(tend, { requestId: "policy-draft", workspace: { mode: "conversation" } } as never,
    { ...props({ kind: "user" }), sessions: [parent, claudeCatalog] as never, agentChoice: policyChoice })
  expect(drafted).toMatchObject({ agentChoice: policyChoice.choice })
  expect(readdirSync(checkouts).filter((name) => !name.startsWith("."))).toEqual(beforeCheckouts)
  expect(spawned).toHaveLength(3)

  catalogReads = 0
  flipCatalogAfterFirstRead = true
  const handed = await station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "sonnet",
  } as never, { ...props(agentCaller(parentId)), sessions: [parent, claudeCatalog] as never }) as { slot: string }
  expect((await waitForLaunch(handed.slot)).recipe).toMatchObject({ program: "claude-code", model: "sonnet" })
  expect(catalogReads).toBe(1)
  flipCatalogAfterFirstRead = false

  const sparseProfile: WorkflowProfile = { ...profile, execution: createWorkflowExecution(shippedZellijAuthoring({ host: "local", agent: profile.execution.authoring.machine(true).agent!, agents: [], environmentDirectory: null, runner: null }), profile.execution) }
  const guided = createWorkersStation(sparseProfile, io())
  expect(guided.machine.agents?.map((program) => program.id)).toContain("claude-code")
  const guidedChild = await guided.actions!.delegate!.run(tend, {
    role: "background", goal: "Use the guided program", program: "claude-code", model: "sonnet",
  } as never, props(agentCaller(parentId))) as { slot: string }
  expect((await waitForLaunch(guidedChild.slot)).recipe).toMatchObject({ program: "claude-code", model: "sonnet" })

  const selected = await station.actions!.delegate!.run(tend, { role: "frontline", goal: "User start wins", program: "codex" } as never,
    props({ kind: "user" }, { program: "pi" })) as { slot: string }
  expect((await roster.entries()).find((entry) => entry.slot === selected.slot)?.launch?.program).toBe("pi")
  await waitForLaunch(selected.slot)
  while (managed.size > 0) await Promise.allSettled([...managed])
})

test("the person's providers are switches: the example settings carry the tunnel verbs and the gcloud verbs for every program, a Workers with neither carries neither", () => {
  const on = createWorkersStation(work(), io())
  expect(on.actions).toHaveProperty("requestTunnel")
  expect(on.actions).toHaveProperty("releaseTunnel")
  expect(on.actions?.askGcloud).toMatchObject({ access: "all" })
  expect(on.actions?.revokeGcloud).toMatchObject({ access: "all" })
  expect(Object.keys(on.machine.agent?.files ?? {})).not.toContain("worker-gcloud-auth.ts")
  const claude = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [], program: "claude-code", gcloudAuth: true }), stationIoFixture().io), io())
  expect(claude.machine.agent?.id).toBe("claude-code")
  expect(claude.actions?.askGcloud).toMatchObject({ access: "all" })
  expect(claude.actions?.revokeGcloud).toMatchObject({ access: "all" })
  const off = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io), io())
  expect(off.actions).not.toHaveProperty("requestTunnel")
  expect(off.actions).not.toHaveProperty("releaseTunnel")
  expect(off.actions).not.toHaveProperty("askGcloud")
  expect(off.actions).not.toHaveProperty("revokeGcloud")
  expect(Object.keys(off.machine.agent?.files ?? {})).not.toContain("worker-gcloud-auth.ts")
})

test("on a Tend without station asks, gcloud sign-in stays pi's extension and Workers offers no gcloud verbs", () => {
  const older = createWorkersStation(createWorkersProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture({ stationAsks: false }).io), io())
  expect(Object.keys(older.machine.agent?.files ?? {})).toContain("worker-gcloud-auth.ts")
  expect(older.actions).not.toHaveProperty("askGcloud")
  expect(older.actions).not.toHaveProperty("revokeGcloud")
})

test("askGcloud asks the person on the calling Worker's own board, and a Tend lacking station asks refuses in words", async () => {
  const station = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [], program: "claude-code", gcloudAuth: true }), stationIoFixture().io), io())
  const raised: { id: string; question: string }[] = []
  const tend = {
    sessions: { askForStation: async (id: string, input: { question: string }) => { raised.push({ id, question: input.question }); return { id: "ask:1" } } },
    manage: async <T,>(start: () => { result: Promise<T> }) => start().result,
  } as unknown as Tend<WorkerRegion, WorkerCard>
  const props = { caller: agentCaller("w1"), sessions: [], machine: "local", agentChoice: noAgentChoice } as unknown as ActionProps
  const asked = await station.actions!.askGcloud!.run(tend, { mode: "login", scope: "read gs://acme-staging-uploads in acme-staging; no writes" } as never, props) as { ask: string; message: string }
  expect(asked.ask).toBe("ask:1")
  expect(raised).toEqual([{ id: "w1", question: "Sign in to Google Cloud with gcloud auth login (the gcloud CLI's own account), for this scope: read gs://acme-staging-uploads in acme-staging; no writes" }])
  const lacking = { sessions: {}, manage: tend.manage } as unknown as Tend<WorkerRegion, WorkerCard>
  await expect(station.actions!.askGcloud!.run(lacking, { mode: "login", scope: "read gs://acme-staging-uploads in acme-staging; no writes" } as never, props)).rejects.toThrow("needs the next Tend install")
})

test("the Pantry switch carries the database verbs, published to every station's lanes like delegate; off, Workers has none", () => {
  const on = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [], pantry: true }), stationIoFixture().io), io())
  expect(on.actions?.database).toMatchObject({ access: "all" })
  expect(on.actions?.releaseDatabase).toMatchObject({ access: "all" })
  expect(Object.keys(on.machine.agent?.skills ?? {})).toContain("worker-databases")
  expect(createWorkersStation(work(), io()).actions).not.toHaveProperty("database")
})

const leavesOut = /leave it out|omit|optional|\(the default\)/i
const fieldsLeftOut = (input: Record<string, unknown>): string[] => Object.entries(input).flatMap(([name, node]) => {
  const field = node as { description?: string; optional?: boolean }
  return typeof field.description === "string" && leavesOut.test(field.description) && field.optional !== true ? [name] : []
})

test("every Workers and Pantry action input whose description says to leave it out is optional in the published schema", () => {
  const workers = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [], pantry: true }), stationIoFixture().io), io())
  const pantry = createPantryStation(pantrySettingsOf({ machine: "dev-example", setupRoot: "../..", carryRequestsTo: "workers" }), { now: () => 0, newId: () => "a", environment: { XDG_STATE_HOME: "/nonexistent/tend-test-state" }, commands: stationIoFixture().io.commands, wait: stationIoFixture().io.wait })
  const required = [...Object.entries(workers.actions ?? {}), ...Object.entries(pantry.actions ?? {})].flatMap(([action, section]) =>
    fieldsLeftOut((section.input ?? {}) as Record<string, unknown>).map((field) => `${action}.${field}`))
  expect(required).toEqual([])
})

test("a Worker gives back its own databases through the published releaseDatabase schema: a lease alone, none, or a blank holder is its own; a holder it does not supervise is refused by name", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  f.tend.requests = requests.handle("workers")
  const schema = f.station.actions!.releaseDatabase!.input!
  const release = (input: object, caller: ActionProps["caller"] = agentCaller(f.isolated.id)) => f.invoke("releaseDatabase", validateActionInput(schema, input), caller)
  const released = () => requests.props("pantry").requests.filter((request) => request.kind === PANTRY_RELEASE).map((request) => request.input)
  await release({ lease: "main" })
  await release({})
  await release({ lease: "a", holder: "" })
  await release({ holder: "  " })
  expect(released()).toEqual([{ holder: f.isolated.id, slot: "main" }, { holder: f.isolated.id }, { holder: f.isolated.id, slot: "a" }, { holder: f.isolated.id }])
  await expect(release({ holder: "sess-stranger" })).rejects.toThrow("Only sess-stranger itself or the person may release sess-stranger's databases.")
  expect(released()).toHaveLength(4)
})

test("Workers chooses the lease mode: isolated when the checkout's changes touch migrations or seeds, shared otherwise, and the agent is never asked", async () => {
  const modeFor = async (changed: string) => {
    const base = work()
    const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
    const git: ManagedCommandRunner = { run: async (argv) => ({ exitCode: 0, stdout: argv[3] === "diff" ? changed : "", stderr: "" }) }
    const f = await fixture(profile, undefined, undefined, { commands: () => git })
    await f.roster.patch("iso", entry => ({ ...entry, workspace: { mode: "isolated", cwd: f.clone, repository: "monorepo", branch: "main" } }))
    const requests = requestTestKit({ stations: ["workers", "pantry"] })
    const boundary = requests.handle("workers")
    let arrived: () => void = () => {}
    const asked = new Promise<void>((resolve) => { arrived = resolve })
    f.tend.requests = { ...boundary, open: async input => { const opened = await boundary.open(input); if (input.kind === "lease") arrived(); return opened } }
    void f.invoke("database", { needs: "db" }, agentCaller(f.isolated.id)).catch(() => undefined)
    await asked
    return requests.props("pantry").requests.filter((request) => request.kind === "lease").map((request) => (request.input as { mode: string }).mode)
  }
  expect(await modeFor("supabase/migrations/20261020_add_deadline.sql\n")).toEqual(["isolated"])
  expect(await modeFor("supabase/seed.sql\n")).toEqual(["isolated"])
  expect(await modeFor("apps/dashboard/page.tsx\n")).toEqual(["shared"])
})

const asksPantry = async (f: Awaited<ReturnType<typeof fixture>>, requests: RequestTestKit, sessionId: string, checkout: string): Promise<void> => {
  const boundary = requests.handle("workers")
  let arrived: () => void = () => {}
  const asked = new Promise<void>((resolve) => { arrived = resolve })
  f.tend.requests = { ...boundary, open: async (input) => { const opened = await boundary.open(input); if (input.kind === "lease") arrived(); return opened } }
  const outcome = f.invoke("database", { needs: "auth" }, agentCaller(sessionId)).then(() => "returned", (error: Error) => error.message)
  expect(await Promise.race([outcome, asked.then(() => "asked")])).toBe("asked")
  expect(requests.props("pantry").requests.filter((request) => request.kind === "lease")).toMatchObject([{ input: { source: join(checkout, "supabase"), mode: "isolated", needs: "auth" } }])
  await requests.handle("pantry").settle({ id: leaseRequestId("isolated", sessionId), refusal: "Pantry runs its 15 databases." })
  const settled = outcome.then(() => undefined, () => undefined)
  await Promise.race([f.stationIo.clock.whenPending((pending) => pending.length > 0), settled])
  await f.stationIo.clock.advance(2000)
  await expect(outcome).resolves.toBe("Pantry runs its 15 databases.")
}

test("a fixer that moved from PRs to Workers gets its database: its Workers record is bare and the PRs record names its clone", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const prs = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await prs.mutate(() => ({ entries: [f.entry("moved", f.shared.id, { mode: "isolated", cwd: f.checkout, repository: "monorepo", branch: "fix-3889" })], result: undefined }))
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  await asksPantry(f, requests, f.shared.id, f.checkout)
})

test("a Worker's database call still resolves a PRs fixer whose record carries a field Workers doesn't know yet", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const root = defaultRosterRoot(environment, profile.state.namespace("fixers"))
  const prs = createWorkerRoster({ root, catalog: profile.repositories.catalog, upkeep: { now: f.stationIo.clock.now, warn: () => {} } })
  await prs.mutate(() => ({ entries: [f.entry("fixer", "sess-prs-fixer", { mode: "isolated", cwd: f.clone, repository: "tend", branch: "fix" })], result: undefined }))
  const file = join(root, "roster.json")
  const stored = JSON.parse(readFileSync(file, "utf8")) as { entries: Record<string, unknown>[] }
  stored.entries[0]!.fieldFromTheFutureWorkers = 1
  const carrying = JSON.stringify(stored)
  writeFileSync(file, carrying, { mode: 0o600 })
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  await asksPantry(f, requests, f.shared.id, f.checkout)
  f.tend.requests = requests.handle("workers")
  const asked = await f.invoke("database", { needs: "auth" }, agentCaller("sess-prs-fixer")).then(() => "answered", (error: Error) => error.message)
  expect(asked).not.toContain("not valid Workers state")
  expect(readFileSync(file, "utf8")).toBe(carrying)
})

test("a Workers Worker still gets its database while the PRs roster is over its size limit", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const prs = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("fixers")), catalog: profile.repositories.catalog, upkeep: { now: f.stationIo.clock.now, warn: () => {} } })
  await prs.mutate(() => ({ entries: [f.entry("fixer", "sess-prs-fixer", { mode: "isolated", cwd: f.clone, repository: "tend", branch: "fix" })], result: undefined }))
  const file = join(defaultRosterRoot(environment, profile.state.namespace("fixers")), "roster.json")
  const stored = JSON.parse(readFileSync(file, "utf8")) as { entries: { goal: string }[] }
  stored.entries[0]!.goal = "g".repeat(5 * 1_024 * 1_024)
  writeFileSync(file, JSON.stringify(stored), { mode: 0o600 })
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  await asksPantry(f, requests, f.shared.id, f.checkout)
  f.tend.requests = requests.handle("workers")
  await expect(f.invoke("database", { needs: "auth" }, agentCaller("sess-prs-fixer"))).rejects.toThrow(/roster\.json is \d+ bytes; the limit is 4194304 bytes/)
})

test("a database asked for without saying what it needs is refused before Pantry hears of it", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  f.tend.requests = requests.handle("workers")
  await expect(f.invoke("database", {}, agentCaller(f.shared.id))).rejects.toThrow("Choose what the database needs: db, auth or full.")
  expect(requests.props("pantry").requests).toEqual([])
})

test("a Worker in a clone no record names still gets its database: the checkout's own metadata names it", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const root = temp("tend-managed-clone-")
  const slot = "33333333-3333-4333-8333-333333333333"
  const checkout = join(root, slot, "checkout")
  mkdirSync(checkout, { recursive: true, mode: 0o700 })
  await f.stationIo.workspaceStorage.writeMetadata(join(root, slot, "metadata.json"), { version: 1, slot, repository: "monorepo", origin: EXAMPLE_REPOSITORIES.monorepo.origin, branch: "main", head: "0".repeat(40) })
  await f.roster.patch("shr", (entry) => ({ ...entry, workspace: { mode: "shared", cwd: checkout } }))
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  await asksPantry(f, requests, f.shared.id, checkout)
})

test("a Worker whose shared checkout cannot share its database is stood in its own clone through the station's own wiring, and served there", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const git: ManagedCommandRunner = { run: async (argv) => {
    const command = argv[3]
    if (command === "branch") return { exitCode: 0, stdout: "feat/x\n", stderr: "" }
    if (command === "rev-parse") return { exitCode: 0, stdout: "", stderr: "" }
    return { exitCode: 0, stdout: "", stderr: "" }
  } }
  const prepared: Array<{ slot: string; repository: string; branch?: string; warmSpare?: boolean }> = []
  const workspaces: ManagedWorkspaces = {
    prepare: async (input) => {
      prepared.push(input)
      return { slot: input.slot, repository: input.repository, branch: input.branch ?? "feat/x", checkout: "/clones/own", head: "abc", created: true }
    },
    remove: async () => {},
    list: async () => [],
  }
  const f = await fixture(profile, undefined, undefined, { commands: () => git, workspacesFor: () => workspaces })
  await f.roster.mutate((entries) => ({ entries: [...entries, f.entry("nob", f.unrostered.id, { mode: "shared", cwd: f.checkout })], result: undefined }))
  const write = databaseWritesOf(profile, environment)
  await configureClone(write, f.shared.id, f.checkout, monorepo, "l-1", { needs: "full", apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, "isolated", f.stationIo.clock.now, f.stationIo.newId)
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  const boundary = requests.handle("workers")
  let arrived: () => void = () => {}
  const asked = new Promise<void>((resolve) => { arrived = resolve })
  f.tend.requests = { ...boundary, open: async (input) => { const opened = await boundary.open(input); if (input.kind === "lease") arrived(); return opened } }
  const outcome = f.invoke("database", { needs: "auth" }, agentCaller(f.unrostered.id))
  await asked
  const stood = (await f.roster.entries()).find((candidate) => candidate.sessionId === f.unrostered.id)!
  expect(stood.workspace).toEqual({ mode: "isolated", cwd: "/clones/own", repository: "monorepo", branch: "feat/x" })
  expect(prepared).toEqual([{ slot: "nob", repository: "monorepo", branch: "feat/x", warmSpare: true }])
  expect(requests.props("pantry").requests.filter((request) => request.kind === "lease")).toMatchObject([{ input: { source: "/clones/own/supabase", mode: "shared" } }])
  await f.stationIo.clock.whenPending((pending) => pending.length > 0)
  await f.stationIo.clock.advance(DATABASE_WAIT_MS + 2_000)
  const answer = (await outcome) as { text: string }
  expect(answer.text.startsWith("You now stand in your own clone at /clones/own (monorepo on feat/x): ")).toBe(true)
})

for (const side of ["fixers", "reviewers"] as const) test(`a ${side} session whose shared checkout cannot share its database is moved into its own clone by ${side}, and served there`, async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const git: ManagedCommandRunner = { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) }
  const f = await fixture(profile, undefined, undefined, { commands: () => git })
  const station = profile.state.stationId(side)
  const theirs = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace(side)), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await theirs.mutate(() => ({ entries: [f.entry("pr", f.unrostered.id, { mode: "shared", cwd: f.checkout })], result: undefined }))
  const write = databaseWritesOf(profile, environment)
  await configureClone(write, f.shared.id, f.checkout, monorepo, "l-1", { needs: "full", apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, "isolated", f.stationIo.clock.now, f.stationIo.newId)
  const note = "You now stand in your own clone at /clones/own (monorepo on feat/x): shared."
  const invoked: { as: string; operation: string; input: Record<string, unknown> }[] = []
  Object.assign(f.tend.actions, { invoke: async (call: { as: string; operation: string; input: Record<string, unknown> }) => {
    invoked.push(call)
    await theirs.patch("pr", (entry) => ({ ...entry, workspace: { mode: "isolated", cwd: "/clones/own", repository: "monorepo", branch: "feat/x" } }))
    return { note }
  } })
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  const boundary = requests.handle("workers")
  let arrived: () => void = () => {}
  const asked = new Promise<void>((resolve) => { arrived = resolve })
  f.tend.requests = { ...boundary, open: async (input) => { const opened = await boundary.open(input); if (input.kind === "lease") arrived(); return opened } }
  const outcome = f.invoke("database", { needs: "auth" }, agentCaller(f.unrostered.id))
  await asked
  expect(invoked).toEqual([{ as: f.unrostered.id, operation: `actions.${station}.ownClone`, input: {} }])
  expect(requests.props("pantry").requests.filter((request) => request.kind === "lease")).toMatchObject([{ input: { source: "/clones/own/supabase", holder: { station, sessionId: f.unrostered.id } } }])
  expect((await f.roster.entries()).some((entry) => entry.sessionId === f.unrostered.id)).toBe(false)
  await f.stationIo.clock.whenPending((pending) => pending.length > 0)
  await f.stationIo.clock.advance(DATABASE_WAIT_MS + 2_000)
  const answer = (await outcome) as { text: string }
  expect(answer.text.startsWith(note)).toBe(true)
})

test("an unreadable PRs roster on a fresh Workers activation preserves its active lease and env until authority recovers", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const clone = temp("tend-prs-database-")
  const root = defaultRosterRoot(environment, profile.state.namespace("fixers"))
  const prs = createWorkerRoster({ root, catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  await prs.mutate(() => ({ entries: [{
    slot: "review", sessionId: "reviewer", role: "background", origin: { kind: "user" }, supervisor: null, root: "review", goal: "Review it",
    workspace: { mode: "isolated", cwd: clone, repository: "monorepo", branch: "main" }, createdAt: new Date(START).toISOString(),
  }], result: undefined }))
  writeFileSync(join(clone, ".env"), "OTHER=1\n")
  const writes = databaseWritesOf(profile, environment)
  await configureClone(writes, "reviewer", clone, monorepo, "a", { needs: "full", apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, "isolated", f.stationIo.clock.now, f.stationIo.newId)
  const leased = readFileSync(join(clone, ".env"), "utf8")
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  chmodSync(join(root, "roster.json"), 0o000)
  try {
    await expect(createWorkerRoster({ root, catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } }).entries()).rejects.toThrow("EACCES")
    await requestPass(f, requests, createWorkersStation(profile, io()))
    expect(await writes.of(clone)).toMatchObject({ lease: "a", isLeased: true })
    expect(readFileSync(join(clone, ".env"), "utf8")).toBe(leased)
    expect(requests.props("pantry").requests).toEqual([])
  } finally {
    chmodSync(join(root, "roster.json"), 0o600)
  }
  await requestPass(f, requests, createWorkersStation(profile, io()))
  expect(await writes.of(clone)).toMatchObject({ lease: "a", isLeased: true })
  expect(requests.props("pantry").requests).toContainEqual(expect.objectContaining({ kind: "renew", input: expect.objectContaining({ holders: [f.isolated.id, f.shared.id, "reviewer"], paused: [] }) }))
  await prs.patch("review", (entry) => ({ ...entry, archived: true }))
  await requestPass(f, requests, createWorkersStation(profile, io()))
  expect(requests.props("pantry").requests).toContainEqual(expect.objectContaining({ kind: "release", input: { holder: "reviewer" } }))
  expect(readFileSync(join(clone, ".env"), "utf8")).toBe("OTHER=1\n")
  expect(await writes.of(clone)).toBeUndefined()
})

test("Workers' own card wears the persisted restore warning after reactivation and clears it on recovery", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  const writes = databaseWritesOf(profile, environment)
  writeFileSync(join(f.clone, ".env"), "OTHER=1\n")
  await configureClone(writes, f.isolated.id, f.clone, monorepo, "a", { needs: "full", apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, "isolated", f.stationIo.clock.now, f.stationIo.newId)
  chmodSync(join(f.clone, ".env"), 0o400)
  f.tend.requests = requests.handle("workers")
  await f.invoke("releaseDatabase", {}, agentCaller(f.isolated.id))
  await requestPass(f, requests)
  await requestPass(f, requests)
  const failed = (await writes.list())[0]!
  expect(failed).toMatchObject({ failures: 3, isLeased: false })
  const warning = `needs you: its clone's .env would not go back after Pantry (${failed.failure})`
  expect(f.cards.get(f.isolated.id)).toEqual({ title: "frontline worker", tone: "active", chips: ["tend", "main", warning] })
  await requestPass(f, requests, createWorkersStation(profile, io()))
  expect(f.cards.get(f.isolated.id)?.chips).toContain(warning)
  chmodSync(join(f.clone, ".env"), 0o600)
  await requestPass(f, requests, createWorkersStation(profile, io()))
  expect(await writes.list()).toEqual([])
  expect(f.cards.get(f.isolated.id)).toEqual({ title: "frontline worker", tone: "active", chips: ["tend", "main"] })
})

test("a fresh install's Workers draws: with the shipped settings (no login, no repository) its region omits both rather than carrying undefined, so the daemon paints it (LD-09)", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const fresh = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io), io())
  const kit = conversationTestKit()
  const draws: WorkerRegion[] = []
  const tend = { draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: () => Promise.resolve(), sessions: kit.sessions } as unknown as Tend<WorkerRegion, WorkerCard>
  await fresh.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  const drawn = draws.at(-1)!
  expect(drawn).not.toHaveProperty("login")
  expect(drawn).not.toHaveProperty("defaultRepository")
  expect(drawn).toMatchObject({ workers: [], repositories: [], machine: "local", backlog: "backlog" })
  expect(toJsonPaint(drawn, "draw")).toEqual(JSON.parse(JSON.stringify(drawn)))
  const configured = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["brian/tend"], login: "brian" }), stationIoFixture().io), io())
  await configured.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  expect(draws.at(-1)).toMatchObject({ login: "brian", defaultRepository: "tend" })
})

test("a row's answer rides sessions.respond in the daemon's one shape (R10): an option, a verdict, a reply or a group — a permission's verdict is the program's own option, never a yes or no of Tend's", async () => {
  const f = await fixture()
  expect(f.station.actions?.answer?.access).toBe("user")
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "r1", answer: { kind: "choice", value: "shared" } })
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "r2", answer: { kind: "choice", value: "Refuse" } })
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "r3", answer: { kind: "text", text: "Keep the guard fail-closed." } })
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "r4", answer: { kind: "choices", values: ["a", "b"] } })
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "r5", answer: { kind: "answers", answers: [
    { questionId: "scope", answer: { kind: "choice", value: "shared" } },
    { questionId: "why", answer: { kind: "text", text: "because" } },
  ] } })
  expect(f.kit.get(f.isolated.id).responses).toEqual([
    { requestId: "r1", answer: { kind: "choice", value: "shared" } },
    { requestId: "r2", answer: { kind: "choice", value: "Refuse" } },
    { requestId: "r3", answer: { kind: "text", text: "Keep the guard fail-closed." } },
    { requestId: "r4", answer: { kind: "choices", values: ["a", "b"] } },
    { requestId: "r5", answer: { kind: "answers", answers: [
      { questionId: "scope", answer: { kind: "choice", value: "shared" } },
      { questionId: "why", answer: { kind: "text", text: "because" } },
    ] } },
  ])
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "r2", confirmed: false })).rejects.toThrow("has no confirmed")
  expect(f.kit.get(f.isolated.id).responses).toHaveLength(5)
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "r6" })).rejects.toThrow("Answer with")
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "r6", value: "a", text: "b" })).rejects.toThrow("Answer with")
  await expect(f.invoke("answer", { sessionId: "sess-nowhere", requestId: "r7", answer: { kind: "choice", value: "a" } })).rejects.toThrow("not on the board")
})

test("a session never answers a Worker's dialog, whatever its kind: that is the person's alone", async () => {
  const f = await fixture()
  expect(f.station.actions?.answer).toMatchObject({ access: "user", delegable: true })
  const caller = agentCaller("double-session")
  const withAsk = (requestId: string, kind: "select" | "permission" | "secret") => f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine,
    ...(session.id === f.isolated.id ? { conversation: { ...session.conversation!, ask: { requestId, kind } } } : {}),
  }))
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "safe-select", answer: { kind: "choice", value: "small" } }, caller, withAsk("safe-select", "select"))).rejects.toThrow("Only the person answers a Worker's dialog.")
  const lead = await leadOf(f)
  f.heard.set(lead.id, `called-${f.isolated.id}: take the small one`)
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "safe-select", answer: { kind: "choice", value: "small" } }, lead.caller, withAsk("safe-select", "select"))).rejects.toThrow("Only the person answers a Worker's dialog.")
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "safe-select", answer: { kind: "choice", value: "small" } }, { kind: "user" }, withAsk("safe-select", "select"))
  expect(f.kit.get(f.isolated.id).responses.at(-1)).toEqual({ requestId: "safe-select", answer: { kind: "choice", value: "small" } })
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "allow", answer: { kind: "choice", value: "Allow" } }, caller, withAsk("allow", "permission"))).rejects.toThrow("Only the person")
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "code", answer: { kind: "text", text: "secret" } }, caller, withAsk("code", "secret"))).rejects.toThrow("Only the person")
  expect(f.kit.get(f.isolated.id).responses).toHaveLength(1)
})

const leadOf = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const lead = await f.kit.sessions.spawn({ displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }], conversation: { keepAlive: false } })
  return { id: lead.id, caller: agentCaller(lead.id) }
}

test("the person reads a Worker's bounded transcript pages; another agent is refused and reads nothing", async () => {
  const f = await fixture()
  expect(await f.invoke("readWorkerTranscript", { workerId: f.isolated.id })).toMatchObject({ items: [], ask: null })
  await f.invoke("readWorkerTranscript", { workerId: f.isolated.id, read: "older", cursor: "page-one" })
  expect(f.transcriptReads).toEqual([{ id: f.isolated.id }, { id: f.isolated.id, read: "older", cursor: "page-one" }])
  await expect(f.invoke("readWorkerTranscript", { workerId: f.isolated.id, read: "older" })).rejects.toThrow("needs its cursor")
  await expect(f.invoke("readWorkerTranscript", { workerId: "outside" })).rejects.toThrow("not on Workers' board")
  await expect(f.invoke("readWorkerTranscript", { workerId: f.isolated.id }, agentCaller(f.shared.id))).rejects.toThrow("Only the person reads")
  await expect(f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Hi.", delivery: "steer" }, agentCaller(f.shared.id))).rejects.toThrow("Only the person replies")
  expect(f.transcriptReads).toHaveLength(2)
  expect(f.kit.get(f.isolated.id).prompts).toEqual([])
})

test("the person's reply reaches a Worker as their prompt, a resting one revived for his words, never to continue", async () => {
  const f = await fixture()
  await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Let's discuss it.", delivery: "steer" })
  expect(f.kit.get(f.isolated.id).prompts.at(-1)).toMatchObject({ message: "Let's discuss it.", recall: "Let's discuss it." })
  f.kit.rest(f.shared.id)
  await f.invoke("replyToWorker", { workerId: f.shared.id, text: "One more thing.", delivery: "steer" }, { kind: "user" }, f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })))
  expect(f.kit.get(f.shared.id).revives).toEqual(["words"])
  expect(f.kit.get(f.shared.id).prompts.at(-1)).toMatchObject({ message: "One more thing.", recall: "One more thing." })
  expect(f.mail).toHaveLength(0)
})

test("the reply hands back the daemon's answer for the words: a program that swallowed them answers handled", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { prompt: async () => ({ turn: "handled" }) })
  expect(await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Park it for me.", delivery: "steer" })).toEqual({ turn: "handled" })
})

test("the Lead Worker holds its own grants, and every Worker keeps its own", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const forSession = f.station.sessionCapabilities!.forSession
  const props = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props(), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const leadGrants = await forSession({ id: lead.id, displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }], alive: true }, props)
  expect(leadGrants[0]!.operations).toEqual(expect.arrayContaining(["actions.workers.delegate", "actions.workers.overview", "actions.workers.rename", "actions.workers.switchProgram", "actions.workers.fileWorker", "actions.workers.boardTable", "actions.backlog.collaborate"]))
  const workerGrants = await forSession({ id: f.isolated.id, displayName: "worker:iso · Fix the thing", alive: true }, props)
  expect(workerGrants.flatMap((grant) => grant.operations)).toContain("actions.backlog.collaborate")
  expect(workerGrants.flatMap((grant) => grant.operations)).not.toContain("actions.workers.replyToWorker")
})

test("a Worker holding a PR's lease may decline a write the PRs station asks of it", async () => {
  const f = await fixture()
  const props = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props(), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const grants = await f.station.sessionCapabilities!.forSession({ id: f.isolated.id, displayName: "worker:iso · Fix the thing", alive: true }, props)
  expect(grants.flatMap((grant) => grant.operations)).toContain("actions.fixers.declineLease")
})

test("the Lead Worker has no message tool of its own: it mails a Worker with sessions.send, like any agent", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  expect(f.station.actions?.messageWorker).toBeUndefined()
  const props = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props(), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const leadGrants = await f.station.sessionCapabilities!.forSession({ id: lead.id, displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }], alive: true }, props)
  expect(leadGrants.flatMap((grant) => grant.operations)).not.toContain("actions.workers.messageWorker")
})

test("the person's own reply records no relay mark", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { prompt: async () => ({ turn: "started" }) })
  await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Let's discuss it.", delivery: "steer" })
  expect((await f.roster.entries()).find((entry) => entry.slot === "iso")?.owed).toBeUndefined()
})

test("the Lead Worker archives a batch only when Brian named every Worker in it", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  f.heard.set(lead.id, `archive @called-${f.isolated.id}`)
  const batch = { workers: [{ by: "sessionId", id: f.isolated.id, reach: "worker" }, { by: "sessionId", id: f.shared.id, reach: "worker" }] }
  await expect(f.invoke("archive", batch, lead.caller)).rejects.toThrow("Brian has not named")
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined)).toEqual([])
  f.heard.set(lead.id, `archive @called-${f.isolated.id} and @called-${f.shared.id}`)
  await f.invoke("archive", batch, lead.caller)
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined).map((entry) => entry.slot).sort()).toEqual(["iso", "shr"])
})

test("the Lead Worker archives the folder Brian named, skipping its running Worker, and may not answer a Worker in it", async () => {
  const base = work()
  const f = await fixture({ ...base, execution: { ...base.execution, newId: () => "folder-reviews" } })
  const lead = await leadOf(f)
  f.kit.rest(f.isolated.id)
  await f.invoke("newFolder", { label: "Reviews" })
  await f.invoke("fileWorkers", { filings: [{ workerId: "iso", folder: "folder-reviews" }, { workerId: "shr", folder: "folder-reviews" }] })
  const byFolder = { workers: [{ by: "folder", id: "folder-reviews", reach: "worker" }] }
  await expect(f.invoke("archive", { workers: [{ by: "folder", id: "folder-nowhere", reach: "worker" }] }, lead.caller)).rejects.toThrow("No folder folder-nowhere")
  f.heard.set(lead.id, "tidy up the finished ones")
  await expect(f.invoke("archive", byFolder, lead.caller)).rejects.toThrow("Brian has not named")
  f.heard.set(lead.id, "archive the Reviews folder")
  const answered = await f.invoke("archive", byFolder, lead.caller) as { accepted: { slot: string }[]; skipped: unknown[] }
  expect(answered.accepted.map((worker) => worker.slot)).toEqual(["iso"])
  expect(answered.skipped).toEqual([{ workerId: "shr", reason: "running" }])
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined).map((entry) => entry.slot)).toEqual(["iso"])
  f.kit.get(f.shared.id).asks.push(boardAsk("ask:core-1", { kind: "agent" }))
  await expect(f.invoke("answer", { sessionId: f.shared.id, requestId: "ask:core-1", answer: { kind: "choice", value: "A" } }, lead.caller)).rejects.toThrow("Brian has not named")
})

test("the Lead Worker archives Workers below the root Brian named, skipping a running one he did not name itself", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const resting = await f.kit.sessions.spawn({ displayName: "worker:kid · Help", conversation: { keepAlive: false } })
  const running = await f.kit.sessions.spawn({ displayName: "worker:kod · Help more", conversation: { keepAlive: false } })
  f.kit.rest(resting.id)
  const child = (slot: string, sessionId: string): RosterEntry => ({ ...f.entry(slot, sessionId, { mode: "foreign" }), role: "background", supervisor: f.isolated.id, root: "iso" })
  await f.roster.mutate((entries) => ({ entries: [...entries, child("kid", resting.id), child("kod", running.id)], result: undefined }))
  f.heard.set(lead.id, `archive @called-${f.isolated.id} and everything it delegated`)
  const answered = await f.invoke("archive", { workers: [{ by: "sessionId", id: resting.id, reach: "worker" }, { by: "sessionId", id: running.id, reach: "worker" }] }, lead.caller) as { skipped: unknown[] }
  expect(answered.skipped).toEqual([{ workerId: "kod", reason: "running" }])
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined).map((entry) => entry.slot)).toEqual(["kid"])
})

test("the Lead Worker skips a resting Worker whose sub-Worker still runs, since archiving it would end that sub-Worker", async () => {
  const base = work()
  const f = await fixture({ ...base, execution: { ...base.execution, newId: () => "folder-reviews" } })
  const lead = await leadOf(f)
  const running = await f.kit.sessions.spawn({ displayName: "worker:sub · Still going", conversation: { keepAlive: false } })
  f.kit.rest(f.isolated.id)
  await f.roster.mutate((entries) => ({ entries: [...entries, { ...f.entry("sub", running.id, { mode: "foreign" }), role: "background", supervisor: f.isolated.id, root: "iso" }], result: undefined }))
  await f.invoke("newFolder", { label: "Reviews" })
  await f.invoke("fileWorkers", { filings: [{ workerId: "iso", folder: "folder-reviews" }] })
  f.heard.set(lead.id, "archive the Reviews folder")
  const answered = await f.invoke("archive", { workers: [{ by: "folder", id: "folder-reviews", reach: "worker" }] }, lead.caller) as { accepted: unknown[]; skipped: unknown[] }
  expect(answered.accepted).toEqual([])
  expect(answered.skipped).toEqual([{ workerId: "iso", reason: "running" }])
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined)).toEqual([])
})

test("a person's own tree archive still takes a running Worker, with nothing skipped", async () => {
  const f = await fixture()
  const answered = await f.invoke("archive", { workers: [{ by: "sessionId", id: f.shared.id, reach: "tree" }] }) as { accepted: { slot: string }[]; skipped: unknown[] }
  expect(answered.accepted.map((worker) => worker.slot)).toEqual(["shr"])
  expect(answered.skipped).toEqual([])
})

const startedBy = async (f: Awaited<ReturnType<typeof fixture>>, supervisor: string, slot: string) => {
  const session = await f.kit.sessions.spawn({ displayName: `worker:${slot} · Help`, conversation: { keepAlive: false } })
  f.kit.rest(session.id)
  await f.roster.mutate((entries) => ({ entries: [...entries, { ...f.entry(slot, session.id, { mode: "foreign" }), role: "background", origin: { kind: "session", sessionId: supervisor }, supervisor, root: slot }], result: undefined }))
  return session.id
}

const elsewhere = async (f: Awaited<ReturnType<typeof fixture>>, name: string) => {
  const { id } = await f.kit.sessions.spawn({ displayName: name, conversation: { keepAlive: false } })
  Object.assign(f.tend.sessions, { await: async () => ({ kind: "timeout" }) })
  return id
}

type Archived = { accepted: { slot: string }[]; refused: { workerId: string; reason: string }[] }

const archiveAs = (f: Awaited<ReturnType<typeof fixture>>, caller: string, ids: string[], outside: string[]) =>
  f.invoke("archive", { workers: ids.map((id) => ({ by: "sessionId", id, reach: "worker" })) }, agentCaller(caller), f.kit.props().filter((session) => !outside.includes(session.id)).map((session) => ({ ...session, machine: f.sessionMachine }))) as Promise<Archived>

test("a coordinator in another station archives a Worker it started", async () => {
  const f = await fixture()
  const coordinator = await elsewhere(f, "Fixers coordinator")
  const own = await startedBy(f, coordinator, "own")
  const answered = await archiveAs(f, coordinator, [own], [coordinator])
  expect(answered.accepted.map((worker) => worker.slot)).toEqual(["own"])
  expect(answered.refused).toEqual([])
})

test("a coordinator in another station is refused the Lead's Worker and another coordinator's, and told whose they are", async () => {
  const f = await fixture()
  const coordinator = await elsewhere(f, "Fixers coordinator")
  const other = await elsewhere(f, "Reviewers coordinator")
  const theirs = await startedBy(f, other, "theirs")
  f.kit.rest(f.isolated.id)
  const answered = await archiveAs(f, coordinator, [theirs, f.isolated.id], [coordinator, other])
  expect(answered.accepted).toEqual([])
  expect(answered.refused.map((refusal) => refusal.reason)).toEqual([
    `Worker theirs is not in your tree: session ${other} started it, so ask it to archive Worker theirs.`,
    "Worker iso is not in your tree: no session started it, so only the person or the Lead Worker archives it.",
  ])
  expect((await f.roster.entries()).filter((entry) => entry.leaving !== undefined)).toEqual([])
})

test("an agent the person delegated archive to archives only the Workers it started; the person's own press still archives any Worker", async () => {
  const f = await fixture()
  const assistant = await elsewhere(f, "Day assistant")
  const own = await startedBy(f, assistant, "own")
  f.kit.rest(f.isolated.id)
  const delegated = await archiveAs(f, assistant, [own, f.isolated.id], [assistant])
  expect(delegated.accepted.map((worker) => worker.slot)).toEqual(["own"])
  expect(delegated.refused.map((refusal) => refusal.workerId)).toEqual(["iso"])
  const pressed = await f.invoke("archive", { workers: [{ by: "sessionId", id: f.isolated.id, reach: "worker" }] }) as Archived
  expect(pressed.accepted.map((worker) => worker.slot)).toEqual(["iso"])
})

const boardAsk = (id: string, raisedBy: SessionAsk["raisedBy"]): SessionAsk => ({
  id, askedAt: "2026-10-21T14:02:00.000Z", raisedBy, context: "Choosing the next fix",
  questions: [{ question: "Which small fix next?", options: [{ label: "A", consequence: "The narrow one" }, { label: "B", consequence: "The wide one" }], answer: { kind: "words" } }],
  wait: { waits: true }, answer: null,
})

test("the Lead Worker answers a Worker's board question as the person, on Brian's word: Tend is told whose answer it is, and refuses a question that is not the Worker's own", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const lane = f.kit.get(f.isolated.id)
  lane.asks.push(boardAsk("ask:core-1", { kind: "agent" }), boardAsk("ask:core-2", { kind: "station", stationId: "workers" }))
  f.heard.set(lead.id, `called-${f.isolated.id}: go with A`)
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "ask:core-1", answer: { kind: "choice", value: "A" } }, lead.caller)
  expect(lane.asks[0]!.answer).toMatchObject({ by: { kind: "session", sessionId: lead.id }, values: ["A"] })
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "ask:core-2", answer: { kind: "choice", value: "Yes" } }, lead.caller)).rejects.toThrow("Only the person answers this question.")
  expect(lane.asks[1]!.answer).toBeNull()
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "ask:core-2", answer: { kind: "choice", value: "Yes" } })).rejects.toThrow("The person answers a question on the session's board.")
  expect(f.mail).toEqual([])
})

test("the Lead Worker organizes without a name in Brian's message: it renames a Worker as the person would", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  await f.invoke("rename", { workerId: "iso", name: "Registry fix" }, lead.caller)
  expect(f.kit.props().find((session) => session.id === f.isolated.id)?.displayName).toBe("Registry fix")
  await expect(f.invoke("rename", { workerId: "iso", name: "Nope" }, agentCaller(f.shared.id))).rejects.toThrow("Only the person renames")
})

const OTHERS = ["fixers", "backlog", "retrospective", "upkeep"]

const listed = (station: string, action: string) => ({ station, stationTitle: station, action, operation: `actions.${station}.${action}`, description: "", access: "user", delegable: true, runsOn: "here" })

const switching = (f: Awaited<ReturnType<typeof fixture>>, onProgram: Map<string, string>, refused: readonly string[] = []) => {
  const configured: { id: string; setting: string; value: string | null; targetModel?: { value: string } }[] = []
  const sessions = {
    ...f.tend.sessions,
    programs: async ({ id }: { id: string }) => ({ currentProgram: onProgram.get(id) ?? "elsewhere", programs: [] }),
    configure: async (input: (typeof configured)[number]) => {
      if (refused.includes(input.id)) throw new Error("That conversation cannot change program.")
      configured.push(input)
      onProgram.set(input.id, String(input.value))
    },
  }
  const minted: { sessionId: string; operations: string[] }[] = []
  const stations = { actions: async () => [listed("workers", "switchProgram"), listed("workers", "rename"), ...OTHERS.map((station) => listed(station, "switchProgram")), listed("tunnels", "open")] }
  const grants = { mint: async (input: { sessionId: string; operations: string[] }) => { minted.push(input) } }
  return { configured, minted, tend: { ...f.tend, sessions, stations, grants } as unknown as Tend<WorkerRegion, WorkerCard> }
}

const runSwitch = (f: Awaited<ReturnType<typeof fixture>>, tend: Tend<WorkerRegion, WorkerCard>, input: object, caller: ActionProps["caller"] = { kind: "user" }) => {
  const ctx: ActionProps = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal, caller, checked: null, agentChoice: noAgentChoice }
  return Promise.resolve().then(() => f.station.actions!.switchProgram!.run(tend, input as never, ctx))
}

const offeredProgram = (f: Awaited<ReturnType<typeof fixture>>): string => f.station.machine.agent!.id

test("switchProgram all moves only the sessions standing here that are not archived and not already on the program, a Tendy the roster does not know among them", async () => {
  const f = await fixture()
  await f.roster.mutate((entries) => ({ entries: entries.map((entry) => (entry.slot === "frn" ? { ...entry, archived: true } : entry)), result: undefined }))
  await f.kit.sessions.archive(f.foreign.id)
  const program = offeredProgram(f)
  const { configured, tend } = switching(f, new Map([[f.shared.id, program]]))
  const answer = await runSwitch(f, tend, { program, model: "", scope: "all", ids: [] })
  expect(answer).toEqual({ stations: [{ station: "workers", switched: [f.isolated.id, f.unrostered.id], pending: [], skipped: [{ id: f.shared.id, reason: `already on ${program}` }], failed: [] }, ...OTHERS.map((station) => ({ station, switched: [], pending: [], skipped: [], failed: [{ id: station, message: "No Lead Worker stands to reach this station: open it first." }] }))] })
  expect(configured).toEqual([{ id: f.isolated.id, setting: "program", value: program }, { id: f.unrostered.id, setting: "program", value: program }])
})

test("switchProgram named reaches a Tendy that changed role into Workers though the roster does not know it", async () => {
  const f = await fixture()
  const program = offeredProgram(f)
  const { configured, tend } = switching(f, new Map())
  const answer = await runSwitch(f, tend, { program, model: "", scope: "named", ids: [f.unrostered.id] })
  expect(answer).toEqual({ stations: [{ station: "workers", switched: [f.unrostered.id], pending: [], skipped: [], failed: [] }] })
  expect(configured).toEqual([{ id: f.unrostered.id, setting: "program", value: program }])
})

test("switchProgram carries the chosen model with the program change", async () => {
  const f = await fixture()
  const program = offeredProgram(f)
  const { configured, tend } = switching(f, new Map())
  await runSwitch(f, tend, { program, model: "opus", scope: "named", ids: [f.isolated.id] })
  expect(configured).toEqual([{ id: f.isolated.id, setting: "program", value: program, targetModel: { value: "opus" } }])
})

test("switchProgram reports a session whose change throws and still moves the rest", async () => {
  const f = await fixture()
  const program = offeredProgram(f)
  const { configured, tend } = switching(f, new Map(), [f.isolated.id])
  const answer = await runSwitch(f, tend, { program, model: "", scope: "all", ids: [] })
  expect(answer).toMatchObject({ stations: [{ station: "workers", switched: [f.shared.id, f.foreign.id, f.unrostered.id], pending: [], skipped: [], failed: [{ id: f.isolated.id, message: "That conversation cannot change program." }] }, expect.anything(), expect.anything(), expect.anything(), expect.anything()] })
  expect(configured.map((call) => call.id)).toEqual([f.shared.id, f.foreign.id, f.unrostered.id])
})

test("switchProgram refuses a program Workers does not offer and lists the ones it does", async () => {
  const f = await fixture()
  const { configured, tend } = switching(f, new Map())
  await expect(runSwitch(f, tend, { program: "nowhere", model: "", scope: "all", ids: [] })).rejects.toThrow(`Workers does not offer the program "nowhere". Choose one of: ${offeredProgram(f)}`)
  expect(configured).toEqual([])
})

test("switchProgram all discovers the stations offering it, grants the Lead Worker those operations, and names each station's answer", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const program = offeredProgram(f)
  const { tend, minted } = switching(f, new Map())
  const reached: { as: string; operation: string; input: unknown }[] = []
  const reaching = { ...tend, actions: { ...tend.actions, invoke: async (call: { as: string; operation: string; input: unknown }) => { reached.push(call); if (call.operation === "actions.backlog.switchProgram") throw new Error("Backlog refuses."); return { switched: [`${call.operation}:1`], skipped: [], failed: [] } } } } as unknown as Tend<WorkerRegion, WorkerCard>
  const answer = await runSwitch(f, reaching, { program, model: "", scope: "all", ids: [] }) as { stations: { station: string; switched: string[]; failed: { id: string; message: string }[] }[] }
  expect(minted).toEqual([expect.objectContaining({ sessionId: lead.id, operations: OTHERS.map((station) => `actions.${station}.switchProgram`) })])
  expect(reached.map((call) => call.operation)).toEqual(OTHERS.map((station) => `actions.${station}.switchProgram`))
  expect(reached.every((call) => call.as === lead.id)).toBe(true)
  expect(answer.stations.map((entry) => entry.station)).toEqual(["workers", ...OTHERS])
  expect(answer.stations.find((entry) => entry.station === "fixers")?.switched).toEqual(["actions.fixers.switchProgram:1"])
  expect(answer.stations.find((entry) => entry.station === "backlog")?.failed).toEqual([{ id: "backlog", message: "Backlog refuses." }])
  expect(answer.stations.find((entry) => entry.station === "upkeep")?.switched).toEqual(["actions.upkeep.switchProgram:1"])
})

test("switchProgram named stays on Workers' own Workers and reaches no other station", async () => {
  const f = await fixture()
  const program = offeredProgram(f)
  const { tend, minted } = switching(f, new Map())
  const answer = await runSwitch(f, tend, { program, model: "", scope: "named", ids: [f.isolated.id] }) as { stations: unknown[] }
  expect(answer.stations).toHaveLength(1)
  expect(minted).toEqual([])
})

test("switchProgram named with no ids is refused in plain words", async () => {
  const f = await fixture()
  const { tend } = switching(f, new Map())
  await expect(runSwitch(f, tend, { program: offeredProgram(f), model: "", scope: "named", ids: [] })).rejects.toThrow("Name at least one Worker session")
})

test("the Lead Worker may switch programs as the person", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const program = offeredProgram(f)
  const { tend } = switching(f, new Map())
  const answer = await runSwitch(f, tend, { program, model: "", scope: "named", ids: [f.isolated.id] }, lead.caller)
  expect(answer).toMatchObject({ stations: [{ station: "workers", switched: [f.isolated.id] }] })
})

test("the Lead Worker starts a frontline Worker through the normal delegate path, recorded as the Lead's peer with no supervisor", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  expect(await f.invoke("delegate", { role: "frontline", goal: "Check the focused reveal fix", workspace: { mode: "conversation" } }, lead.caller)).toMatchObject({ status: "accepted" })
  const entries = await f.roster.entries()
  expect(entries.at(-1)).toMatchObject({ role: "frontline", goal: `Check the focused reveal fix\n\n${COMPACT_LINE}`, origin: { kind: "session", sessionId: lead.id }, supervisor: null })
})

test("Brian's own background delegation has no supervisor", async () => {
  const f = await fixture()
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  await f.invoke("delegate", { role: "background", goal: "Check it", workspace: { mode: "conversation" } })
  expect((await f.roster.entries()).at(-1)).toMatchObject({ origin: { kind: "user" }, supervisor: null })
})

const OFFERED_MODELS = { models: async () => ({ status: "ok", sourceProgram: "claude-code", thinkingLevels: { levels: [] },
  models: { models: [{ value: "opus", name: "Opus 5.5", resolves: "claude-opus-5-5" }, { value: "sonnet", name: "Sonnet 5.5", resolves: "claude-sonnet-5-5" }] } }) }

test("delegate refuses a model's full id, listing the names the program offers, and records nothing; the offered name is recorded as given", async () => {
  const f = await fixture()
  Object.assign(f.tend, { manage: () => Promise.resolve(), stations: OFFERED_MODELS })
  const before = await f.roster.entries()
  const asked = (model: string) => f.invoke("delegate", { role: "background", goal: "Check it", program: "claude-code", model, workspace: { mode: "conversation" } }, agentCaller(f.isolated.id))
  await expect(asked("claude-opus-5-5")).rejects.toThrow('"claude-opus-5-5" is not a model claude-code offers; pass one of: opus, sonnet.')
  expect(await f.roster.entries()).toEqual(before)
  const { slot } = await asked("opus") as { slot: string }
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)?.launch).toMatchObject({ program: "claude-code", model: "opus" })
})

const delegatedBy = async (f: Awaited<ReturnType<typeof fixture>>, caller: ActionProps["caller"]) => {
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  const { slot } = await f.invoke("delegate", { role: "background", goal: "Check it", workspace: { mode: "conversation" } }, caller) as { slot: string }
  const child = await f.kit.sessions.spawn({ displayName: "worker:kid · Check it", conversation: { keepAlive: false } })
  await f.roster.patch(slot, (entry) => withAdoptedSession({ ...entry, workspace: { mode: "conversation" } }, child.id))
  return { slot, child }
}

const passOnce = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const handle = f.tend as unknown as Record<string, Record<string, unknown>>
  handle.sessions!.messages = async () => ({ messages: [], nextRevision: 0 })
  await f.station.loop!.run(f.tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
}

test("the Lead Worker's background Worker is the Lead's child: the roster names the Lead as origin and supervisor, and a quiet rest mails the Lead", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const { slot, child } = await delegatedBy(f, lead.caller)
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)).toMatchObject({ origin: { kind: "session", sessionId: lead.id }, supervisor: lead.id })
  f.kit.rest(child.id)
  await passOnce(f)
  expect(f.mail.filter((sent) => sent.body.includes("came to rest without reporting")).map((sent) => sent.id)).toEqual([lead.id])
})

test("a Worker's sub-Worker is that Worker's child: a quiet rest mails that Worker, never the Lead", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const { slot, child } = await delegatedBy(f, agentCaller(f.isolated.id))
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)).toMatchObject({ origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id })
  f.kit.rest(child.id)
  await passOnce(f)
  const quiet = f.mail.filter((sent) => sent.body.includes("came to rest without reporting")).map((sent) => sent.id)
  expect(quiet).toEqual([f.isolated.id])
  expect(quiet).not.toContain(lead.id)
})

test("the Lead Worker watches a Worker it delegated a moment ago, before the station's next pass draws it", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  expect(await f.invoke("watch", { subjects: [f.isolated.id], when: [{ fact: "done", in: ["yes"] }] }, lead.caller)).toMatchObject({ met: false })
  const { slot } = (await f.invoke("delegate", { role: "frontline", goal: "Check the focused reveal fix", workspace: { mode: "conversation" } }, lead.caller)) as { slot: string }
  expect(await f.invoke("watch", { subjects: [slot], when: [{ fact: "done", in: ["yes"] }] }, lead.caller)).toMatchObject({ met: false })
})

test("the Lead Worker's overview is every Worker by callsign, never the lead itself", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const { workers } = (await f.invoke("overview", {}, lead.caller)) as { workers: { callsign: string | null; sessionId: string | null }[] }
  expect(workers.map((worker) => worker.sessionId)).toContain(f.isolated.id)
  expect(workers.find((worker) => worker.sessionId === f.isolated.id)?.callsign).toBe(`called-${f.isolated.id}`)
  expect(workers.map((worker) => worker.sessionId)).not.toContain(lead.id)
})

test("a Worker asks Brian on its board, not here: `ask` to you is refused with where to ask, a question that waits makes its row need him, and pi's dialog and a ticket ask are untouched", async () => {
  const f = await fixture()
  expect(f.station.actions?.ask?.access).toBe("all")
  await expect(f.invoke("ask", { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" }, agentCaller(f.isolated.id))).rejects.toThrow("Ask the person with sessions_ask; it puts your question on your board.")
  await expect(f.invoke("ask", { to: { kind: "ticket", id: "THE-1" }, question: "?" }, agentCaller(f.isolated.id))).rejects.toThrow("Workers delivers no ask to a ticket")
  const wordOf = async () => ((await f.invoke("overview", {})) as { workers: { sessionId: string | null; word: string }[] }).workers.find((worker) => worker.sessionId === f.isolated.id)?.word
  const before = await wordOf()
  expect(before).not.toBe("needs you")
  const lane = f.kit.get(f.isolated.id)
  lane.asks.push({ ...boardAsk("ask:core-1", { kind: "agent" }), wait: { waits: false, assumption: "A" } })
  expect(await wordOf()).toBe(before)
  lane.asks.push(boardAsk("ask:core-2", { kind: "agent" }))
  expect(await wordOf()).toBe("needs you")
  const overview = (await f.invoke("overview", {})) as { workers: { sessionId: string | null; boardQuestions: unknown[] }[] }
  expect(overview.workers.find((worker) => worker.sessionId === f.isolated.id)!.boardQuestions).toEqual([
    { id: "ask:core-1", waits: false, askerState: "running", lastPersonMessageAt: null, questions: [{ question: "Which small fix next?", options: [{ label: "A", consequence: "The narrow one" }, { label: "B", consequence: "The wide one" }] }] },
    { id: "ask:core-2", waits: true, askerState: "running", lastPersonMessageAt: null, questions: [{ question: "Which small fix next?", options: [{ label: "A", consequence: "The narrow one" }, { label: "B", consequence: "The wide one" }] }] },
  ])
  expect(f.kit.get(f.isolated.id).responses).toEqual([])
})

test("the overview drops a question on the next call once it is closed, by its asker, elsewhere or by archive", async () => {
  const f = await fixture()
  const lane = f.kit.get(f.isolated.id)
  const questionsOf = async () => ((await f.invoke("overview", {})) as { workers: { sessionId: string | null; boardQuestions: { id: string }[] }[] }).workers.find((worker) => worker.sessionId === f.isolated.id)!.boardQuestions.map((question) => question.id)
  lane.asks.push(boardAsk("ask:withdrawn", { kind: "agent" }), boardAsk("ask:elsewhere", { kind: "agent" }), boardAsk("ask:archived", { kind: "agent" }))
  expect(await questionsOf()).toEqual(["ask:withdrawn", "ask:elsewhere", "ask:archived"])
  const closed = (why: string, elsewhere: boolean) => ({ at: "2026-10-21T15:00:00.000Z", by: { kind: "closed" as const, closedBy: null, why, elsewhere }, values: [why], delivery: { kind: "delivered" as const, at: "2026-10-21T15:00:00.000Z" } })
  lane.asks[0] = { ...lane.asks[0]!, answer: { ...closed("moved on", false), by: { kind: "asker" } } }
  expect(await questionsOf()).toEqual(["ask:elsewhere", "ask:archived"])
  lane.asks[1] = { ...lane.asks[1]!, answer: closed("Brian said go in chat", true) }
  expect(await questionsOf()).toEqual(["ask:archived"])
  lane.asks[2] = { ...lane.asks[2]!, answer: closed("its session was archived", false) }
  expect(await questionsOf()).toEqual([])
})

test("each overview question carries its asker's state and the person's last chat message to it after the ask", async () => {
  const f = await fixture()
  f.kit.get(f.isolated.id).asks.push(boardAsk("ask:core-1", { kind: "agent" }))
  const askedOf = async (lastPromptAt: string | undefined, rest: boolean) => {
    const sessions = f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine, ...(session.id !== f.isolated.id ? {} : {
      ...(lastPromptAt === undefined ? {} : { lastPromptAt }),
      ...(rest ? { alive: false, conversation: { ...session.conversation, status: "exited" as const } } : {}),
    }) }))
    const { workers } = (await f.invoke("overview", {}, { kind: "user" }, sessions)) as { workers: { sessionId: string | null; boardQuestions: { askerState: string; lastPersonMessageAt: string | null }[] }[] }
    const [question] = workers.find((worker) => worker.sessionId === f.isolated.id)!.boardQuestions
    return { askerState: question!.askerState, lastPersonMessageAt: question!.lastPersonMessageAt }
  }
  expect(await askedOf(undefined, false)).toEqual({ askerState: "running", lastPersonMessageAt: null })
  expect(await askedOf("2026-10-21T14:00:00.000Z", false)).toEqual({ askerState: "running", lastPersonMessageAt: null })
  expect(await askedOf("2026-10-21T14:30:00.000Z", true)).toEqual({ askerState: "resting", lastPersonMessageAt: "2026-10-21T14:30:00.000Z" })
})

test("a Worker says it is done: only its own session may say so, the roster keeps the word and the PR, and the draw carries it on the Worker", async () => {
  const f = await fixture()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES, upkeep: { now: () => 0, warn: () => {} } })
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up." })).rejects.toThrow("Worker")
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up.", pr: 0 }, agentCaller(f.isolated.id))).rejects.toThrow("pull request")
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up." }, agentCaller(f.unrostered.id))).rejects.toThrow("not a Worker")
  const said = (await f.invoke("done", { summary: "Pushed the fix; PR is up.", pr: 42 }, agentCaller(f.isolated.id))) as { message: string }
  expect(said.message).toContain("End your turn")
  const entry = (await roster.entries()).find((candidate) => candidate.slot === "iso")!
  expect(entry.done).toMatchObject({ summary: "Pushed the fix; PR is up.", pr: 42 })
  const drawn = f.draws.at(-1)!
  expect(drawn.workers.find((worker) => worker.slot === "iso")?.done).toMatchObject({ summary: "Pushed the fix; PR is up.", pr: 42 })
  await f.invoke("done", { summary: "Nothing to push after all." }, agentCaller(f.isolated.id))
  expect((await roster.entries()).find((candidate) => candidate.slot === "iso")!.done).toMatchObject({ summary: "Nothing to push after all.", pr: null })
  expect(f.draws.at(-1)!.workers.find((worker) => worker.slot === "iso")?.done).toMatchObject({ summary: "Nothing to push after all.", pr: null })
  const drawsBeforeClose = f.draws.length
  await f.invoke("closeDone", { sessionId: f.isolated.id })
  expect(f.draws.length).toBeGreaterThan(drawsBeforeClose)
  expect(f.draws.at(-1)!.workers.find((worker) => worker.slot === "iso")?.done).toBeUndefined()
})

test("a background Worker is refused done: its word goes to its supervisor as mail", async () => {
  const f = await fixture()
  const lane = await f.kit.sessions.spawn({ displayName: "worker:lane · Fix it", conversation: { keepAlive: false } })
  await f.roster.mutate((entries) => ({
    entries: [
      ...entries,
      { slot: "lane", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: "Fix it.", sessionId: lane.id, workspace: { mode: "isolated", cwd: "/nowhere/lane", repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" },
    ],
    result: undefined,
  }))
  await expect(f.invoke("done", { summary: "Fixed.", pr: 7 }, agentCaller(lane.id))).rejects.toThrow(BACKGROUND_DONE_REFUSAL)
  expect((await f.roster.entries()).find((entry) => entry.slot === "lane")!.done).toBeUndefined()
})

test("a builder the Backlog asked for through Workers' requests is launched by the loop as this station's own — a frontline Worker of the Backlog's, wearing the ticket ref — and the request is answered with its slot", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  const ref = { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Build ticket THE-1: the thing.\nThe plan is the last spec comment.", refs: [ref], workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" } }, id: "start-the-1-a" })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Nowhere", refs: [], workspace: { mode: "isolated", repository: "nowhere", branch: "brian/the-2" } }, id: "start-the-2-a" })
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  await f.station.loop!.run(tend, ctx())
  const asked = (id: string) => requests.props("backlog").asked.find((request) => request.id === id)!
  const settled = asked("start-the-1-a")
  expect(settled.outcome.state).toBe("settled")
  const { slot } = (settled.outcome as { result: { slot: string } }).result
  expect(typeof slot).toBe("string")
  expect((settled.outcome as { result: unknown }).result).toEqual({ slot })
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES, upkeep: { now: () => 0, warn: () => {} } })
  expect((await roster.entries()).find((entry) => entry.slot === slot)).toMatchObject({
    role: "frontline", origin: { kind: "station", stationId: "backlog", goal: "Build ticket THE-1: the thing." }, supervisor: null,
    launch: { workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" }, refs: [ref] },
  })
  expect(asked("start-the-2-a").outcome).toMatchObject({ state: "refused", refusal: "The repository is not managed here: nowhere." })
  await f.station.loop!.run(tend, ctx())
  expect((await roster.entries()).filter((entry) => entry.origin.kind === "station")).toHaveLength(1)
})

const smallTicket = (n: number, project = "p-upkeep") => ({
  role: "frontline", goal: `Build ticket THE-${n}: small fix ${n}.`, refs: [{ kind: "ticket", id: `THE-${n}` }],
  workspace: { mode: "conversation" }, batch: { project },
})

const batchWorld = async (compacts: boolean) => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  const launches: (() => { result: Promise<unknown> })[] = []
  const { configure: _configure, ...plain } = f.tend.sessions as unknown as Record<string, unknown>
  const sessions = compacts ? f.tend.sessions : plain
  const tend = { draw: async () => {}, manage: (start: () => { result: Promise<unknown> }) => { launches.push(start); return Promise.resolve() }, sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  const pass = async () => {
    await f.station.loop!.run(tend, ctx())
    for (const launch of launches.splice(0)) await Promise.resolve().then(() => launch().result).catch(() => undefined)
  }
  const ask = (n: number, project?: string) => requests.handle("backlog").open({ to: "workers", kind: "delegate", input: smallTicket(n, project), id: `start-the-${n}-a1` })
  const slotOf = (n: number) => {
    const outcome = requests.props("backlog").asked.find((request) => request.id === `start-the-${n}-a1`)!.outcome
    return outcome.state === "settled" ? (outcome as { result: { slot: string } }).result.slot : outcome.state
  }
  const entryOf = async (slot: string) => (await f.roster.entries()).find((entry) => entry.slot === slot)!
  const promptOf = (sessionId: string) => f.kit.conversations.find((conversation) => conversation.id === sessionId)?.details.prompt as string
  return { f, requests, pass, ask, slotOf, entryOf, promptOf }
}

test("three small follow-up tickets on one project queue to one batch Worker in order: its brief names all three, one commit each and one PR, and to compact after each commit; a ticket on another project opens its own batch", async () => {
  const world = await batchWorld(true)
  for (const n of [1, 2, 3]) await world.ask(n)
  await world.pass()
  const slot = world.slotOf(1)
  expect([world.slotOf(2), world.slotOf(3)]).toEqual([slot, slot])
  const entry = await world.entryOf(slot)
  expect(entry.batch?.queue.map((queued) => queued.ticket)).toEqual(["THE-1", "THE-2", "THE-3"])
  expect(entry.tickets).toEqual(["THE-1", "THE-2", "THE-3"])
  const prompt = world.promptOf(entry.sessionId!)
  expect(prompt).toContain("one at a time in the order queued: THE-1, THE-2, THE-3")
  expect(prompt).toContain("its own commit")
  expect(prompt).toContain("open one pull request naming every ticket")
  expect(prompt).toContain("After each ticket's commit, call `sessions.compact` with `keep`")
  expect(prompt.split("sessions.compact")).toHaveLength(2)
  expect(prompt).not.toContain("compactMe")
  for (const n of [1, 2, 3]) expect(prompt).toContain(`Build ticket THE-${n}: small fix ${n}.`)
  expect(entry.batch?.queue.every((queued) => queued.told)).toBe(true)
  expect(world.f.mail.filter((mail) => mail.id === entry.sessionId)).toEqual([])
  await world.ask(9, "p-other")
  await world.pass()
  expect(world.slotOf(9)).not.toBe(slot)
})

test("a ticket queued once the batch Worker runs reaches it as one message, once; a sixth ticket opens a second batch; a batch whose PR is open takes no more and frees its place; and a machine works no more than two batches at once, the rest wait", async () => {
  const world = await batchWorld(true)
  await world.ask(1)
  await world.pass()
  const first = world.slotOf(1)
  const running = (await world.entryOf(first)).sessionId!
  for (const n of [2, 3, 4, 5]) await world.ask(n)
  await world.pass()
  await world.pass()
  expect([2, 3, 4, 5].map(world.slotOf)).toEqual([first, first, first, first])
  const told = world.f.mail.filter((mail) => mail.id === running)
  expect(told.map((mail) => mail.body.split("\n")[0])).toEqual([2, 3, 4, 5].map((n) => `Queued to your batch, after the ticket in hand: THE-${n}. Give it its own commit on this branch, and name it in the batch's pull request.`))
  expect(told.every((mail) => mail.body.includes("`sessions.compact`") && !mail.body.includes("compactMe"))).toBe(true)
  await world.ask(6)
  await world.pass()
  const second = world.slotOf(6)
  expect(second).not.toBe(first)
  expect((await world.entryOf(second)).batch?.queue.map((queued) => queued.ticket)).toEqual(["THE-6"])
  const secondSession = (await world.entryOf(second)).sessionId!
  await world.f.kit.sessions.rename(secondSession, { expectedIdentityRevision: world.f.kit.get(secondSession).identityRevision, displayName: world.f.kit.get(secondSession).displayName, refs: [{ kind: "pr", id: "#41" }] })
  await world.ask(7)
  await world.pass()
  const third = world.slotOf(7)
  expect([first, second]).not.toContain(third)
  expect((await world.entryOf(second)).batch?.queue.map((queued) => queued.ticket)).toEqual(["THE-6"])
  await world.ask(8, "p-other")
  await world.pass()
  expect(world.slotOf(8)).toBe("pending")
  expect((await world.f.roster.entries()).filter((entry) => entry.batch !== undefined)).toHaveLength(3)
})

test("a batch Worker on a tend that cannot compact a session itself is briefed and told without the compact step, and the batch works the same", async () => {
  const world = await batchWorld(false)
  await world.ask(1)
  await world.pass()
  const slot = world.slotOf(1)
  const entry = await world.entryOf(slot)
  const prompt = world.promptOf(entry.sessionId!)
  expect(prompt).toContain("one at a time in the order queued: THE-1")
  expect(prompt).not.toContain("compact")
  await world.ask(2)
  await world.pass()
  expect(world.slotOf(2)).toBe(slot)
  const told = world.f.mail.filter((mail) => mail.id === entry.sessionId)
  expect(told).toHaveLength(1)
  expect(told[0]!.body).not.toContain("compact")
})

test("an ordinary Worker's brief names sessions.compact once, never compactMe; on a tend that cannot compact it says nothing of compacting", async () => {
  for (const compacts of [true, false]) {
    const world = await batchWorld(compacts)
    const { batch: _batch, ...plain } = smallTicket(52)
    await world.requests.handle("backlog").open({ to: "workers", kind: "delegate", input: plain, id: "start-the-52-a1" })
    await world.pass()
    const goal = (await world.entryOf(world.slotOf(52))).goal
    expect(goal).toContain("Build ticket THE-52: small fix 52.")
    expect(goal).not.toContain("compactMe")
    if (compacts) expect(goal.split("At a natural break, such as after a commit, call `sessions.compact` with `keep`")).toHaveLength(2)
    else expect(goal).not.toContain("compact")
  }
})

test("Workers offers no compactMe: a Worker compacts itself with Tend's sessions.compact", async () => {
  const f = await fixture()
  expect(Object.keys(f.station.actions ?? {})).not.toContain("compactMe")
  expect(() => f.invoke("compactMe", { keep: "note" }, agentCaller(f.isolated.id))).toThrow("No action compactMe")
})

test("a self-compactions.json left from an earlier Workers is neither read nor touched, and the loop runs as before", async () => {
  const f = await fixture()
  const leftover = join(defaultRosterRoot(environment, work().state.namespace("workers")), "self-compactions.json")
  mkdirSync(dirname(leftover), { recursive: true })
  const words = JSON.stringify({ version: 1, asks: [{ sessionId: f.isolated.id, keep: "old", askedAt: "2026-11-04T10:00:00.000Z", claimedBy: null, words: null }] })
  writeFileSync(leftover, words)
  f.kit.settle(f.isolated.id, { status: "idle", pendingRequests: 0 })
  await requestPass(f, requestTestKit({ stations: ["workers"] }))
  await requestPass(f, requestTestKit({ stations: ["workers"] }))
  expect(f.kit.get(f.isolated.id).configures.filter((change) => change.setting === "compact")).toEqual([])
  expect(f.mail.filter((mail) => mail.id === f.isolated.id && mail.body.startsWith("Tend "))).toEqual([])
  expect(readFileSync(leftover, "utf8")).toBe(words)
})

test("Ogidoc is a Worker's own: a session that is no Worker is refused ogidocStart, and a Worker with no Ogidoc session is refused ogidocReply", async () => {
  const f = await fixture()
  await expect(f.invoke("ogidocStart", {}, agentCaller(f.unrostered.id))).rejects.toThrow("Only a Worker of this station with a checkout starts Ogidoc on its board.")
  await expect(f.invoke("ogidocReply", { reply: "Done." }, agentCaller(f.isolated.id))).rejects.toThrow("No Ogidoc session runs for this Worker. Call ogidocStart first.")
})

test("on its first pass the loop moves a Worker's open question to Brian from the old record onto the Worker's board once, and leaves a gone Worker's and a ticket's where they are", async () => {
  const f = await fixture()
  const record = asksRecord({ path: asksPath(environment), now: () => "2026-10-21T14:00:00.000Z" })
  const from = (id: string) => ({ kind: "session" as const, id })
  record.open({ id: "ask:live", from: from(f.isolated.id), about: null, to: { kind: "you" }, question: "Which small fix next?", kind: "select", options: ["A", "B"] })
  record.open({ id: "ask:gone", from: from("sess-gone"), about: null, to: { kind: "you" }, question: "Gone?", kind: "text", options: [] })
  record.open({ id: "ask:ticket", from: from(f.isolated.id), about: null, to: { kind: "ticket", id: "THE-1" }, question: "Ticket?", kind: "text", options: [] })
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: requestTestKit({ stations: ["workers"] }).handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  await f.station.loop!.run(tend, ctx())
  const lane = f.kit.get(f.isolated.id)
  expect(lane.asks.map((ask) => [ask.raisedBy, ask.context, ask.questions[0]!.question, ask.questions[0]!.options.map((option) => option.label)])).toEqual([[{ kind: "station", stationId: "workers" }, "Moved from Workers' earlier question.", "Which small fix next?", ["A", "B"]]])
  expect(record.find("ask:live")?.movedTo).toBe("ask:core-1")
  expect(record.openAsks().map((ask) => ask.id)).toEqual(["ask:gone", "ask:ticket"])
  await f.station.loop!.run(tend, ctx())
  expect(lane.asks).toHaveLength(1)
})

test("a request naming a program Workers does not offer is refused instead of using its default", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", id: "night-routed", input: {
    role: "frontline", goal: "Spec THE-1", refs: [], workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" }, program: "nowhere", model: "fable", thinkingLevel: "medium",
  } })
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await f.station.loop!.run(tend, { machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  expect(requests.props("backlog").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining('Workers does not offer the program "nowhere".') })
  expect((await f.roster.entries()).filter((entry) => entry.origin.kind === "station")).toHaveLength(0)
})

test("a station request for a conversation-only Worker is admitted with no configured repository", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const profile = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io)
  const workers = createWorkersStation(profile, io())
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", id: "start-talk", input: {
    role: "frontline", goal: "Talk through the plan", refs: [], workspace: { mode: "conversation" },
  } })
  const kit = conversationTestKit()
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: kit.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await workers.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  const outcome = requests.props("backlog").asked[0]!.outcome
  expect(outcome.state).toBe("settled")
  const slot = (outcome as { result: { slot: string } }).result.slot
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog, upkeep: { now: () => 0, warn: () => {} } })
  expect((await roster.entries()).find((entry) => entry.slot === slot)?.launch?.workspace).toEqual({ mode: "conversation" })
})

test("a station's request may carry the person's own words for the Worker: its goal is the station's brief, and the words follow as the person's own turn", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const profile = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io)
  const workers = createWorkersStation(profile, io())
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", id: "start-words", input: {
    role: "frontline", goal: "Build ticket THE-1: the thing.", instruction: "Start on the decoder first.", refs: [], workspace: { mode: "conversation" },
  } })
  const kit = conversationTestKit()
  const launches: (() => { result: Promise<unknown> })[] = []
  const manage = (start: () => { result: Promise<unknown> }) => {
    launches.push(start)
    return Promise.resolve()
  }
  const tend = { draw: async () => {}, manage, sessions: { ...kit.sessions, draw: async () => {} }, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await workers.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  for (const launch of launches) await launch().result
  const [worker] = kit.props()
  expect(kit.conversations.find((conversation) => conversation.id === worker!.id)?.details.prompt).toBe(`Build ticket THE-1: the thing.\n\n${COMPACT_LINE}`)
  expect(kit.get(worker!.id).prompts).toEqual([
    { message: `Build ticket THE-1: the thing.\n\n${COMPACT_LINE}`, recall: null },
    { delivery: "steer", message: "Start on the decoder first.", recall: "Start on the decoder first." },
  ])
})

test("a delegate request Workers admitted but never answered — the process dropped before the answer reached the daemon — is answered on the next activation's loop with the slot it already started, never a second Worker (WC-13)", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Work the block: Wire the cut.", refs: [], workspace: { mode: "isolated", repository: "monorepo", branch: "main" } }, id: "start-b-wire-a" })
  const tendWith = (verbs: ReturnType<RequestTestKit["handle"]>) => ({ draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: verbs }) as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  const dropped = { ...requests.handle("workers"), settle: async () => { throw new Error("The daemon is gone.") } }
  await f.station.loop!.run(tendWith(dropped), ctx())
  expect(requests.props("workers").requests.map((request) => request.id)).toEqual(["start-b-wire-a"])
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES, upkeep: { now: () => 0, warn: () => {} } })
  const admitted = (await roster.entries()).filter((entry) => entry.origin.kind === "station")
  expect(admitted.map((entry) => entry.requestId)).toEqual(["start-b-wire-a"])
  await createWorkersStation(work(), io()).loop!.run(tendWith(requests.handle("workers")), ctx())
  expect(requests.props("backlog").asked[0]!.outcome).toMatchObject({ state: "settled", result: { slot: admitted[0]!.slot } })
  expect((await roster.entries()).filter((entry) => entry.origin.kind === "station").map((entry) => [entry.slot, entry.requestId])).toEqual([[admitted[0]!.slot, "start-b-wire-a"]])
})

test("a Worker that hands its PR to babysitting wears the PR from then on: `#212` with its page and PRs' desk, beside what it already wore; the verb tells it PRs marks the draft ready once its self-review approves, never itself (WC-05)", async () => {
  const f = await fixture()
  expect(f.station.actions?.["to-prs"]?.description).toStartWith("Send this Worker and its PR to Fixers.")
  expect(f.station.actions?.done?.description).toContain("opened as a draft; Fixers marks it ready once its self-review approves, never you")
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [{ kind: "ticket", id: "THE-1" }] })
  await expect(f.invoke("to-prs", { pr: 212 }, agentCaller(f.isolated.id))).rejects.toThrow()
  expect(f.kit.get(f.isolated.id).refs ?? []).toEqual([{ kind: "ticket", id: "THE-1" }])
})

const standingInANode = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const sub = await f.kit.sessions.spawn({ displayName: "worker:sub · Review it", conversation: { keepAlive: false } })
  await f.roster.mutate((entries) => ({
    entries: [...entries, { slot: "sub", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: "review it", sessionId: sub.id, workspace: { mode: "isolated", cwd: temp("tend-clone-"), repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" }],
    result: undefined,
  }))
  await workflowRecords({ root: stateRoot(environment, "workflows") }).mutate(f.isolated.id, () => ({
    owner: f.isolated.id, board: "plan",
    nodes: [{ id: "review", title: "Review", prompt: "Review it.", stays: [{ session: sub.id, enteredAt: "2026-09-30T10:00:00.000Z" }] }],
    edges: [{ from: "orchestrator", to: "review", kind: "spawn", taken: [] }], tasks: [], taskArrows: [], drawing: UNDRAWN, notes: [],
  }))
  const held = new Map<string, string>([[sub.id, nodeStationId(f.isolated.id, "review")]])
  const archived: string[] = []
  const handle = f.tend as unknown as Record<string, Record<string, unknown>>
  handle.board = { read: async () => ({ boards: { plan: { revision: 1, shapes: [] } } }), patch: async () => ({}) }
  handle.stations = { release: async () => {} }
  handle.sessions!.move = async (id: string, stationId: string) => { held.set(id, stationId) }
  handle.sessions!.archive = async (id: string) => {
    const where = held.get(id) ?? "workers"
    if (where !== "workers" && !where.startsWith("wf-")) throw new Error(`Session "${id}" is held by station "${where}".`)
    const lane = f.kit.get(id)
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
    await f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
    archived.push(id)
  }
  return { sub, held, archived }
}

test("archiving a Worker whose sub-Worker stands in one of its workflow's nodes: the sub-Worker comes home before its node is released, the hook's cascade takes it too, and the workflow record goes", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  const outcome = await f.invoke("archive", { workers: [{ by: "sessionId", id: f.isolated.id, reach: "worker" }] }) as { slot: string }
  expect(outcome.slot).toBe("iso")
  await f.awaitManaged()
  expect(held.get(sub.id)).toBe("workers")
  expect(archived.sort()).toEqual([sub.id, f.isolated.id].sort())
  expect((await f.roster.entries()).filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["iso", "sub"])
  expect(await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id)).toBeNull()
})

test("the removal hook brings the sub-Workers standing in a Worker's workflow home when the Worker is archived from outside Workers, so its cascade takes them too", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  await f.tend.sessions.archive(f.isolated.id)
  await f.awaitManaged()
  expect(held.get(sub.id)).toBe("workers")
  expect(archived.sort()).toEqual([sub.id, f.isolated.id].sort())
  expect(await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id)).toBeNull()
})

test("archiving a sub-Worker that stands in a workflow node archives it where it stands — Workers reaches the stations it hosts — and Workers' hook closes its stay", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  const outcome = await f.invoke("archive", { workers: [{ by: "sessionId", id: sub.id, reach: "worker" }] }) as { slot: string }
  expect(outcome.slot).toBe("sub")
  await f.awaitManaged()
  expect(held.get(sub.id)).toBe(nodeStationId(f.isolated.id, "review"))
  expect(archived).toEqual([sub.id])
  expect((await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id))?.nodes[0]?.stays[0]).toMatchObject({ session: sub.id, outcome: "archived" })
})

test("a sub-Worker standing in a workflow node arms a timer and a check as its own, and their mail wakes it there", async () => {
  const f = await fixture()
  const { sub } = await standingInANode(f)
  const caller = agentCaller(sub.id)
  const atWorkers = f.kit.props().filter((session) => session.id !== sub.id).map((session) => ({ ...session, machine: f.sessionMachine }))
  await f.invoke("wakeAt", { name: "preview", at: "2026-10-02T12:20:00.000Z", description: "check the preview" }, caller, atWorkers)
  await f.invoke("addMonitor", { name: "pipeline", source: 'return { status: "alert", summary: "Run finished" }', timeoutSeconds: 5, when: "turns-alert", once: true, then: { kind: "mail" } }, caller, atWorkers)
  expect(await f.invoke("listMonitors", {}, caller, atWorkers)).toMatchObject({ monitors: [{ name: "preview" }, { name: "pipeline" }] })
  await f.stationIo.clock.advance(21 * 60_000)
  await requestPass(f, requestTestKit({ stations: ["workers"] }))
  const woken = f.mail.filter((sent) => sent.id === sub.id).map((sent) => sent.body)
  expect(woken.some((body) => body.startsWith("[monitor preview]") && body.includes("check the preview"))).toBe(true)
  expect(woken.some((body) => body.includes("pipeline") && body.includes("Run finished"))).toBe(true)
})

test("a batch archive redraws the board once, however many Workers it takes", async () => {
  const f = await fixture()
  const handle = f.tend as unknown as Record<string, Record<string, unknown>>
  handle.sessions!.archive = async (id: string) => {
    const lane = f.kit.get(id)
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null }
    await f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
  }
  const before = f.draws.length
  const outcome = await f.invoke("archive", { workers: [
    { by: "sessionId", id: f.isolated.id, reach: "worker" },
    { by: "sessionId", id: f.shared.id, reach: "worker" },
  ] }) as { accepted: { slot: string }[]; refused: unknown[] }
  expect(f.draws.length - before).toBe(1)
  expect(outcome.refused).toEqual([])
  expect(outcome.accepted.map((worker) => worker.slot).sort()).toEqual(["iso", "shr"])
  await f.awaitManaged()
})

test("a batch archive's removal hooks answer inside the daemon's 60 seconds however long the clones take to go, release each Worker's database, and the loop takes the clones once the Workers are off the board", async () => {
  const clock = testClock({ startsAt: START })
  const onDisk = new Set(["a", "b", "c"])
  const removing: string[] = []
  const workspaces = {
    list: async () => [...onDisk],
    stopServices: async () => [],
    dropServiceData: async () => {},
    remove: async (slot: string) => { removing.push(slot); await clock.wait(90_000); onDisk.delete(slot) },
  } as unknown as ManagedWorkspaces
  const base = work()
  const f = await fixture({ ...base, providers: { ...base.providers, pantry: true } }, undefined, undefined, { workspacesFor: () => workspaces })
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  f.tend.requests = requests.handle("workers")
  const lanes = await Promise.all(["a", "b", "c"].map((slot) => f.kit.sessions.spawn({ displayName: `worker:${slot} · Build ${slot}`, conversation: { keepAlive: false } })))
  await f.roster.mutate((entries) => ({
    entries: [...entries, ...lanes.map((lane, index) => f.entry("abc"[index]!, lane.id, { mode: "isolated", cwd: temp("tend-clone-"), repository: "tend", branch: "main" }))],
    result: undefined,
  }))
  const unanswered: string[] = []
  const handle = f.tend as unknown as Record<string, Record<string, unknown>>
  handle.sessions!.archive = async (id: string) => {
    const lane = f.kit.get(id)
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
    let timer: unknown
    const bound = new Promise<never>((_, reject) => {
      timer = clock.timers.setTimeout(() => { unanswered.push(id); reject(new Error("the hook did not answer within 60 seconds")) }, 60_000)
    })
    const hook = f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
    try { await Promise.race([hook, bound]) } finally { clock.timers.clearTimeout(timer) }
    await f.kit.sessions.archive(id)
  }
  const drive = async (done: Promise<boolean>, step: number) => {
    for (let turn = 0; turn < 10 && !(await Promise.race([done, clock.whenPending((pending) => pending.includes(90_000)).then(() => false)])); turn++) await clock.advance(step)
  }
  await f.invoke("archive", { workers: lanes.map((lane) => ({ by: "sessionId", id: lane.id, reach: "worker" })) })
  await drive(f.awaitManaged().then(() => true), 60_000)
  expect(unanswered).toEqual([])
  expect((await f.roster.entries()).filter((entry) => entry.leavingFailure !== undefined)).toEqual([])
  expect(f.kit.props().filter((session) => lanes.some((lane) => lane.id === session.id))).toEqual([])
  expect(requests.props("pantry").requests.filter((request) => request.kind === PANTRY_RELEASE).map((request) => (request.input as { holder: string }).holder).sort()).toEqual(lanes.map((lane) => lane.id).sort())
  expect(removing).toEqual([])

  const loopCtx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal }
  await f.station.loop!.run(f.tend, loopCtx as never)
  await drive(f.awaitManaged().then(() => true), 90_000)
  expect(removing.sort()).toEqual(["a", "b", "c"])
  expect([...onDisk]).toEqual([])
  expect((await f.roster.entries()).filter((entry) => "abc".includes(entry.slot) && entry.slot.length === 1).map((entry) => [entry.slot, entry.archived, entry.cloneRetention])).toEqual([["a", true, undefined], ["b", true, undefined], ["c", true, undefined]])
})

test("the archive mark remembers who asked", async () => {
  const f = await fixture()
  const handle = f.tend as unknown as Record<string, Record<string, unknown>>
  handle.sessions!.archive = async (id: string) => {
    const lane = f.kit.get(id)
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null }
    await f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
  }
  const boss = await f.kit.sessions.spawn({ displayName: "worker:boss · Build it", conversation: { keepAlive: false } })
  const child = await f.kit.sessions.spawn({ displayName: "worker:kid · Do it", conversation: { keepAlive: false } })
  f.kit.rest(child.id)
  await f.roster.mutate((entries) => ({
    entries: [...entries, { slot: "kid", role: "background", origin: { kind: "session", sessionId: boss.id }, supervisor: boss.id, root: "kid", goal: "Do it", sessionId: child.id, workspace: { mode: "isolated", cwd: temp("tend-clone-"), repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" }],
    result: undefined,
  }))
  await f.invoke("archive", { workers: [{ by: "sessionId", id: child.id, reach: "worker" }] }, agentCaller(boss.id))
  await f.awaitManaged()
  expect((await f.roster.entries()).find((entry) => entry.slot === "kid")?.leaving?.by).toEqual({ kind: "session", sessionId: boss.id })

  await f.invoke("archive", { workers: [
    { by: "sessionId", id: f.isolated.id, reach: "worker" },
    { by: "sessionId", id: f.shared.id, reach: "worker" },
  ] })
  await f.awaitManaged()
  const marked = await f.roster.entries()
  expect(marked.find((entry) => entry.slot === "iso")?.leaving?.by).toEqual({ kind: "user" })
  expect(marked.find((entry) => entry.slot === "shr")?.leaving?.by).toEqual({ kind: "user" })
})


test("message: the retired action refuses for one alpha, saying what replaced it, and sends nothing", async () => {
  const f = await fixture()
  expect(f.station.actions?.message?.access).toBe("station")
  expect(f.station.actions?.message?.description).toBe(MESSAGE_GONE)
  const sub = await f.kit.sessions.spawn({ displayName: "worker:sub · Review it", conversation: { keepAlive: false } })
  for (const input of [{ to: sub.id, body: "Findings.", delivery: "queue" }, { to: sub.id, body: "Stop.", delivery: "steer" }, {}]) {
    await expect(f.invoke("message", input, agentCaller(f.isolated.id))).rejects.toThrow(MESSAGE_GONE)
  }
  await expect(f.invoke("message", { to: sub.id, body: "From Brian.", delivery: "queue" })).rejects.toThrow(MESSAGE_GONE)
  expect(MESSAGE_GONE).toContain("sessions.send { id, body, delivery: \"steer\", when, requestId }")
  expect(f.mail).toEqual([])
  expect(f.kit.get(sub.id).prompts).toEqual([])
})

test("Workers declares mail relations: a background Worker's mail to its supervisor is a report, the supervisor's to it a delegation", async () => {
  const f = await fixture()
  const boss = await f.kit.sessions.spawn({ displayName: "worker:boss · Build it", conversation: { keepAlive: false } })
  const reporter = await f.kit.sessions.spawn({ displayName: "worker:sub · Fix it", conversation: { keepAlive: false } })
  const isolated = (cwd: string): RosterEntry["workspace"] => ({ mode: "isolated", cwd, repository: "tend", branch: "main" })
  await f.roster.mutate((entries) => ({
    entries: [
      ...entries,
      { slot: "boss", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "boss", goal: "Build it.", sessionId: boss.id, workspace: isolated("/nowhere/boss"), createdAt: "2026-09-09T00:00:00.000Z" },
      { slot: "rep", role: "background", origin: { kind: "session", sessionId: boss.id }, supervisor: boss.id, root: "boss", goal: "Fix it.", sessionId: reporter.id, workspace: isolated("/nowhere/rep"), createdAt: "2026-09-09T00:00:00.000Z" },
    ],
    result: undefined,
  }))
  const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const relations = f.station.mail!.relations
  expect(relations(reporter.id, boss.id, ctx)).toEqual([])
  await f.station.loop!.run({ ...f.tend, manage: () => Promise.resolve() } as unknown as Tend<WorkerRegion, WorkerCard>, ctx)
  expect(relations(reporter.id, boss.id, ctx)).toEqual(["report"])
  expect(relations(boss.id, reporter.id, ctx)).toEqual(["delegation"])
  expect(relations(reporter.id, f.shared.id, ctx)).toEqual([])
})

test("the source verbs are served to this station's agents", async () => {
  const f = await fixture()
  expect(f.station.actions?.stationSource?.access).toBe("station")
})

test("New worker's actual spawn uses the daemon's effective policy, not the station's declared program", async () => {
  const profile = createWorkersProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, program: "claude-code" }, stationIoFixture().io)
  const f = await fixture(profile)
  expect(f.station.machine.agent?.id).toBe("claude-code")
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const choice: ActionProps["agentChoice"] = { kind: "available", choice: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" }, preview: {
    program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-policy", name: "GPT Policy" }, effort: { kind: "named", name: "high" },
  } }
  const accepted = await f.invoke("prestart", { requestId: "draft-policy", workspace: { mode: "conversation" } }, undefined, undefined, choice) as { slot: string; agentChoice: unknown; launchPreview: unknown }
  const { slot } = accepted
  expect(accepted.agentChoice).toEqual(choice.choice)
  expect(accepted.launchPreview).toEqual(choice.preview)
  await launched
  const lane = f.kit.conversations.at(-1)!
  expect(lane.unlisted).toBe(true)
  expect(lane.details).toMatchObject({ program: "codex", model: { modelId: "gpt-policy" }, thinkingLevel: "high" })
  expect(lane.details).not.toHaveProperty("account")
  const recipe = (await f.roster.entries()).find(entry => entry.slot === slot)?.recipe
  expect(recipe).toMatchObject({ program: "codex", model: "gpt-policy", thinkingLevel: "high" })
})

test("New worker keeps the selected account in its accepted recipe and session", async () => {
  const profile = createWorkersProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, program: "claude-code" }, stationIoFixture().io)
  const f = await fixture(profile)
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const choice: ActionProps["agentChoice"] = { kind: "available", choice: { program: "claude-code", account: "work" }, preview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "unknown" }, effort: { kind: "unknown" },
  } }
  const accepted = await f.invoke("prestart", { requestId: "draft-account", workspace: { mode: "conversation" } }, undefined, undefined, choice) as { slot: string }
  await launched
  expect((await f.roster.entries()).find(entry => entry.slot === accepted.slot)?.recipe?.account).toBe("work")
  expect(f.kit.conversations.at(-1)?.details.account).toBe("work")
})

for (const scenario of [
  { title: "station override", program: "claude-code", model: "sonnet", effort: "medium", start: undefined },
  { title: "explicit picker", program: "opencode", model: "opencode-go/gpt-selected", effort: "high", start: { program: "opencode" } },
]) {
  test(`New worker's ${scenario.title} persists and spawns the selected recipe`, async () => {
    const profile = createWorkersProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, program: "claude-code" }, stationIoFixture().io)
    const f = await fixture(profile)
    let launched: Promise<unknown> = Promise.resolve()
    Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
    const choice: ActionProps["agentChoice"] = { kind: "available", choice: { program: scenario.program, model: { modelId: scenario.model }, effort: scenario.effort }, preview: {
      program: { id: scenario.program, label: scenario.program }, model: { kind: "selected", value: scenario.model }, effort: { kind: "named", name: scenario.effort },
    } }
    const answer = await f.invoke("prestart", { requestId: `draft-${scenario.title}`, workspace: { mode: "conversation" } }, undefined, undefined, choice, scenario.start) as { slot: string }
    await launched
    const lane = f.kit.conversations.at(-1)!
    expect(lane.details.program).toBe(scenario.program)
    expect(lane.details.thinkingLevel).toBe(scenario.effort)
    expect((await f.roster.entries()).find(entry => entry.slot === answer.slot)?.recipe).toMatchObject({ program: scenario.program, model: scenario.model, thinkingLevel: scenario.effort })
  })
}

test("New worker: prestart starts an unlisted, briefless draft off the rows; the person's first reply locks it into the Worker it asks for", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const answer = await f.invoke("prestart", { requestId: "draft-1", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  expect(lane.unlisted).toBe(true)
  expect(lane.keepAlive).toBe(true)
  expect(lane.displayName).toBe(`worker:${answer.slot} · New worker`)
  expect(lane.details.prompt).toBeUndefined()
  const drawn = f.draws.at(-1)!
  expect(drawn.workers.some((worker) => worker.slot === answer.slot)).toBe(false)
  expect(drawn.drafts).toEqual([{ slot: answer.slot, workspace: { mode: "conversation" }, launchPreview: {
    program: { id: "pi", label: "pi" }, model: { kind: "unknown" }, effort: { kind: "unknown" },
  } }])
  expect(await f.invoke("prestart", { requestId: "draft-1", workspace: { mode: "conversation" } })).toMatchObject({ slot: answer.slot })

  await f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the focus ring", delivery: "steer" })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.keepAlive).toBe(false)
  expect(lane.displayName).toBe(`worker:${answer.slot} · Fix the focus ring`)
  expect(lane.prompts).toEqual([{ message: "Fix the focus ring", delivery: "steer", recall: "Fix the focus ring" }])
  const locked = (await f.roster.entries()).find((entry) => entry.slot === answer.slot)!
  expect(locked.provisional).toBeUndefined()
  expect(locked.goal).toBe("Fix the focus ring")
  expect(f.draws.at(-1)!.workers.some((worker) => worker.slot === answer.slot)).toBe(true)
})

test("a refused first message leaves the New worker unlisted and discardable; a later delivery names it", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-refused", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  const prompt = f.tend.sessions.prompt.bind(f.tend.sessions)
  Object.assign(f.tend.sessions, { prompt: async () => { throw new Error("The Worker could not receive the message.") } })
  await expect(f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the flaky test", delivery: "steer" })).rejects.toThrow("The Worker could not receive the message.")
  expect(lane.unlisted).toBe(true)
  expect(lane.displayName).toBe(`worker:${slot} · New worker`)
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)?.provisional).toBe(true)
  Object.assign(f.tend.sessions, { prompt })
  await f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the flaky test", delivery: "steer" })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.prompts).toEqual([{ message: "Fix the flaky test", delivery: "steer", recall: "Fix the flaky test" }])
})

test("a first-message refusal still lets the person discard the draft", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-discard-after-refusal", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  Object.assign(f.tend.sessions, { prompt: async () => { throw new Error("The Worker could not receive the message.") } })
  await expect(f.invoke("replyToWorker", { workerId: lane.id, text: "Try this", delivery: "steer" })).rejects.toThrow("The Worker could not receive the message.")
  await f.invoke("discardDraft", { slot })
  expect(f.kit.props().some((session) => session.id === lane.id)).toBe(false)
  expect((await f.roster.entries()).some((entry) => entry.slot === slot)).toBe(false)
})

test("an uncertain first-message answer can be retried without sending the Worker two copies; the accepted words already listed it", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  await f.invoke("prestart", { requestId: "draft-uncertain", workspace: { mode: "conversation" } })
  await launched
  const lane = f.kit.conversations.at(-1)!
  const prompt = f.tend.sessions.prompt.bind(f.tend.sessions)
  Object.assign(f.tend.sessions, { prompt: async (input: Parameters<typeof prompt>[0]) => {
    await prompt(input)
    throw new Error("The delivery answer was lost.")
  } })
  const input = { workerId: lane.id, text: "Fix the flaky test", requestId: "first-draft-uncertain", delivery: "steer" }
  await expect(f.invoke("replyToWorker", input)).rejects.toThrow("The delivery answer was lost.")
  expect(lane.unlisted).toBeUndefined()
  Object.assign(f.tend.sessions, { prompt })
  await f.invoke("replyToWorker", input)
  expect(lane.prompts).toEqual([{ message: "Fix the flaky test", delivery: "steer", recall: "Fix the flaky test" }])
})

test("words typed during a first send stay in the same Worker's composer after that send lists it", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  await f.invoke("prestart", { requestId: "draft-more", workspace: { mode: "conversation" } })
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.invoke("replyToWorker", { workerId: lane.id, text: "First task", delivery: "steer", requestId: "first-draft-more" })
  await f.invoke("holdDraftWords", { workerId: lane.id, words: "One more detail" })
  expect(lane.draft).toBe("One more detail")
  expect(f.station.actions?.holdDraftWords).toMatchObject({ access: "user", delegable: true, grantResource: "workerId" })
  await expect(f.invoke("holdDraftWords", { workerId: "sess-elsewhere", words: "Not your composer" })).rejects.toThrow("not on Workers' board")
})

test("a discarded draft leaves no Worker and no session behind", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-2", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.invoke("discardDraft", { slot })
  expect(f.kit.props().some((session) => session.id === lane.id)).toBe(false)
  expect((await f.roster.entries()).some((entry) => entry.slot === slot)).toBe(false)
})

test("inspect, its brief and a Worker's logs only read: the roster stands as it was and no mail is sent", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  await f.roster.mutate((entries) => ({ entries: [...entries, f.entry("lost", "sess-gone", { mode: "conversation" })], result: undefined }))
  const before = JSON.stringify(await f.roster.entries())
  await f.invoke("inspect", {})
  await f.invoke("inspect", { workerId: "iso" })
  await f.invoke("inspect", { root: "iso" })
  await f.invoke("logs", { workerId: "iso" })
  expect(JSON.stringify(await f.roster.entries())).toBe(before)
  expect(f.mail).toEqual([])
})

test("a Worker inspects itself to learn who it reports to; the person cannot inspect a self", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const answer = await f.invoke("inspect", { self: true }, agentCaller(f.isolated.id)) as { workers: { slot: string; supervisor: string | null }[] }
  expect(answer.workers).toEqual([expect.objectContaining({ slot: "iso", supervisor: null })])
  await expect(f.invoke("inspect", { self: true })).rejects.toThrow("Only a Worker can inspect itself.")
})

test("a short Worker id inspects only the one Worker it names: its canonical id and its own session, never the caller's or its supervisor's; an ambiguous or unknown one refuses", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const builder = await f.kit.sessions.spawn({ displayName: "worker:c6f30c7c-1111-4111-8111-111111111111 · Rebase it", conversation: { keepAlive: false } })
  const sibling = await f.kit.sessions.spawn({ displayName: "worker:c6f3aaaa-2222-4222-8222-222222222222 · Review it", conversation: { keepAlive: false } })
  const child = (slot: string, sessionId: string): RosterEntry => ({ ...f.entry(slot, sessionId, { mode: "foreign" }), role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso" })
  await f.roster.mutate((entries) => ({ entries: [...entries, child("c6f30c7c-1111-4111-8111-111111111111", builder.id), child("c6f3aaaa-2222-4222-8222-222222222222", sibling.id)], result: undefined }))
  type Inspected = { workers: { workerId: string; sessionId: string | null }[] }

  for (const input of [{ workerId: "c6f30c7c" }, { slot: "c6f30c7c" }, { workerId: "c6f30c7c-1111-4111-8111-111111111111" }]) {
    const answer = await f.invoke("inspect", input, agentCaller(f.isolated.id)) as Inspected
    expect(answer.workers).toEqual([expect.objectContaining({ workerId: "c6f30c7c-1111-4111-8111-111111111111", sessionId: builder.id })])
  }
  const bySession = await f.invoke("inspect", { sessionId: builder.id }) as Inspected
  expect(bySession.workers).toEqual([expect.objectContaining({ workerId: "c6f30c7c-1111-4111-8111-111111111111", sessionId: builder.id })])

  await expect(f.invoke("inspect", { workerId: "c6f3" }, agentCaller(f.isolated.id))).rejects.toThrow(/c6f3 names more than one Worker: c6f30c7c-1111-4111-8111-111111111111, c6f3aaaa-2222-4222-8222-222222222222/)
  await expect(f.invoke("inspect", { workerId: "0bad" }, agentCaller(f.isolated.id))).rejects.toThrow("No Worker you can inspect has the id 0bad.")
  await expect(f.invoke("inspect", { workerId: "c6f30c7c" }, agentCaller("sess-outsider"))).rejects.toThrow("No Worker you can inspect has the id c6f30c7c.")

  const self = await f.invoke("inspect", { self: true }, agentCaller(builder.id)) as Inspected
  expect(self.workers).toEqual([expect.objectContaining({ workerId: "c6f30c7c-1111-4111-8111-111111111111", sessionId: builder.id })])
})

test("the draw carries the Workers on the page, so it stays the same size however many Workers were archived before; an archived Worker still answers inspect", async () => {
  const f = await fixture()
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const brief = (n: number) => `Take THE-${4000 + n} end to end. ${"Reproduce it, fix it at the owning module, run the gates and open the PR. ".repeat(30)}`
  const archived = (n: number): RosterEntry => ({
    slot: `gone${n}`, role: "frontline", origin: { kind: "user" }, supervisor: null, root: `gone${n}`, goal: brief(n),
    sessionId: `sess-gone-${n}`, workspace: { mode: "conversation" }, createdAt: "2026-08-01T00:00:00.000Z", archived: true,
    named: { revision: 1, items: 1, at: "2026-08-01T00:00:00.000Z", ticket: `THE-${4000 + n}` },
    outcome: { at: "2026-08-02T00:00:00.000Z", summary: brief(n) },
  })
  const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
  const drawnAfter = async (count: number): Promise<WorkerRegion> => {
    await f.roster.mutate((entries) => ({
      entries: [...entries.filter((entry) => entry.archived !== true), ...Array.from({ length: count }, (_, n) => archived(n))],
      result: undefined,
    }))
    await f.station.loop!.run(f.tend, ctx as never)
    return f.draws.at(-1)!
  }
  const page = ({ workers, groups, filed, projects }: WorkerRegion) => ({ workers, groups, filed, projects })

  const before = await drawnAfter(0)
  const later = await drawnAfter(800)
  expect(page(later)).toEqual(page(before))
  expect(later.summary.archived).toBe(800)
  expect(later.groups.length).toBeGreaterThan(0)
  expect(JSON.stringify(later.groups)).not.toContain("\"goal\"")
  expect(Buffer.byteLength(JSON.stringify(later))).toBeLessThan(Buffer.byteLength(JSON.stringify(before)) + 1024)

  const one = await f.invoke("inspect", { workerId: "gone7" }) as { workers: { workerId: string; goal: string; state: string }[] }
  expect(one.workers).toEqual([expect.objectContaining({ workerId: "gone7", goal: `${brief(7).slice(0, 279)}…`, state: "archived" })])
})

test("inspect with {} or a root answers the roster or that tree in brief — every Worker, archived ones included, a page at a time, with a count of the archived — each page far under what an agent's tool carries", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const brief = (n: number) =>
    `Worker ${n}: take THE-${4000 + n} end to end.\n${"Read the ticket, the linked ADR and the failing check; reproduce it in your clone, fix it at the owning module, add a behaviour test at the seam, run the gates, open the PR with evidence and report back. ".repeat(14)}`
  const report = `Opened the PR with evidence; gates green. ${"Changed the owning module, kept every caller, measured before and after. ".repeat(10)}`
  const lanes = await Promise.all(
    Array.from({ length: 39 }, (_, n) => f.kit.sessions.spawn({ displayName: `worker:lane${n} · Lane ${n}`, conversation: { keepAlive: false } })),
  )
  const kid = await f.kit.sessions.spawn({ displayName: "worker:kid · Review the fix", conversation: { keepAlive: false } })
  const archived = (n: number): RosterEntry => ({
    slot: `gone${n}`, role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso",
    goal: brief(n), workspace: { mode: "conversation" }, createdAt: "2026-08-01T00:00:00.000Z", archived: true,
    outcome: { at: "2026-08-02T00:00:00.000Z", summary: report },
    result: { status: "succeeded", at: "2026-08-02T00:00:00.000Z", summary: report },
  })
  await f.roster.mutate((entries) => ({
    entries: [
      ...entries,
      ...lanes.map((lane, n): RosterEntry => ({
        slot: `lane${n}`, role: "frontline", origin: { kind: "user" }, supervisor: null, root: `lane${n}`, goal: brief(n),
        sessionId: lane.id, workspace: { mode: "conversation" }, createdAt: "2026-09-20T00:00:00.000Z",
        ...(n === 0 ? { outcome: { at: "2026-09-21T00:00:00.000Z", summary: report } } : {}),
      })),
      {
        slot: "kid", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: brief(400),
        sessionId: kid.id, workspace: { mode: "conversation" }, createdAt: "2026-09-22T00:00:00.000Z",
      },
      ...Array.from({ length: 358 }, (_, n) => archived(n)),
    ],
    result: undefined,
  }))
  expect(Buffer.byteLength(JSON.stringify(await f.roster.entries()))).toBeGreaterThan(512 * 1024)

  type Brief = {
    workers: { workerId: string; sessionId: string | null; title: string; state: string; tickets: string[]; supervisor: string | null; lastChangedAt: string | null }[]
    total: number
    next: string | null
    archived: number
    detail: string
    ungrouped: string[]
  }
  const pages: Brief[] = [await f.invoke("inspect", {}) as Brief]
  while (pages.at(-1)!.next !== null) pages.push(await f.invoke("inspect", { page: pages.at(-1)!.next }) as Brief)
  for (const page of pages) expect(Buffer.byteLength(JSON.stringify(page))).toBeLessThan(16 * 1024)
  const answer = { ...pages[0]!, workers: pages.flatMap((page) => page.workers) }
  expect(answer.total).toBe(401)
  expect(answer.workers).toHaveLength(401)
  expect(answer.archived).toBe(358)
  expect(answer.detail).toBe("Inspect one Worker by workerId for its goal, workspace, result and mail; archived Workers answer the same way.")
  expect(answer.workers.filter(({ state }) => state !== "archived").map(({ workerId }) => workerId).sort()).toEqual(["frn", "iso", "kid", "shr", ...lanes.map((_, n) => `lane${n}`)].sort())
  expect(answer.workers.find(({ workerId }) => workerId === "iso")).toEqual({
    workerId: "iso", sessionId: f.isolated.id, title: "Fix the thing", state: "running", tickets: [], supervisor: null, lastChangedAt: "2026-09-09T00:00:00.000Z",
  })
  expect(answer.workers.find(({ workerId }) => workerId === "lane0")).toEqual({
    workerId: "lane0", sessionId: lanes[0]!.id, title: "Lane 0", state: "running", tickets: [], supervisor: null, lastChangedAt: "2026-09-21T00:00:00.000Z",
  })
  expect(answer.ungrouped).toEqual([f.unrostered.id])
  expect(JSON.stringify(answer)).not.toContain("the linked ADR")

  const tree = await f.invoke("inspect", { root: "iso" }) as typeof answer
  expect(Buffer.byteLength(JSON.stringify(tree))).toBeLessThan(16 * 1024)
  expect(tree.total).toBe(360)
  expect(tree.workers.filter(({ state }) => state !== "archived")).toEqual([
    { workerId: "iso", sessionId: f.isolated.id, title: "Fix the thing", state: "running", tickets: [], supervisor: null, lastChangedAt: "2026-09-09T00:00:00.000Z" },
    { workerId: "kid", sessionId: kid.id, title: "Review the fix", state: "running", tickets: [], supervisor: f.isolated.id, lastChangedAt: "2026-09-22T00:00:00.000Z" },
  ])
  expect(tree.archived).toBe(358)
  expect(tree.detail).toBe(answer.detail)
  expect(JSON.stringify(tree)).not.toContain("the linked ADR")
  const lane = await f.invoke("inspect", { root: "lane3" }) as typeof answer
  expect(lane.workers).toEqual(answer.workers.filter(({ workerId }) => workerId === "lane3"))
  expect(lane.archived).toBe(0)

  const one = await f.invoke("inspect", { workerId: "gone7" }) as { workers: { workerId: string; goal: string; state: string; result: unknown }[] }
  expect(one.workers).toEqual([expect.objectContaining({ workerId: "gone7", goal: brief(7).split("\n")[0], state: "archived", result: expect.objectContaining({ summary: report }) })])
  const self = await f.invoke("inspect", { self: true }, agentCaller(f.isolated.id)) as { workers: { slot: string; goal: string; mail: unknown }[] }
  expect(self.workers).toEqual([expect.objectContaining({ slot: "iso", goal: "iso", mail: expect.anything() })])
})

test("the roster in brief pages through 371 Workers and answers every one, and inspect({ ticket }) finds the Worker that records that ticket, by its id and not its title", async () => {
  const f = await fixture()
  const many = Array.from({ length: 368 }, (_, n): RosterEntry => ({
    slot: `w${n}`, role: "frontline", origin: { kind: "user" }, supervisor: null, root: `w${n}`, goal: `Untitled work ${n}`,
    workspace: { mode: "conversation" }, createdAt: "2026-10-01T00:00:00.000Z", archived: n % 3 === 0,
    ...(n === 200 ? { tickets: ["THE-6683"] } : {}),
  }))
  await f.roster.mutate((entries) => ({ entries: [...entries, ...many], result: undefined }))
  type Brief = { workers: { workerId: string; tickets: string[] }[]; total: number; next: string | null }
  const pages: Brief[] = [await f.invoke("inspect", {}) as Brief]
  while (pages.at(-1)!.next !== null) pages.push(await f.invoke("inspect", { page: pages.at(-1)!.next }) as Brief)
  const listed = pages.flatMap((page) => page.workers.map(({ workerId }) => workerId))
  expect(pages[0]!.total).toBe(371)
  expect(new Set(listed).size).toBe(371)
  expect(listed).toEqual(["iso", "shr", "frn", ...many.map((entry) => entry.slot)])
  expect(pages.flatMap((page) => page.workers).find(({ workerId }) => workerId === "w200")?.tickets).toEqual(["THE-6683"])
  const found = await f.invoke("inspect", { ticket: "the-6683" }) as { workers: { slot: string; tickets: string[] }[] }
  expect(found.workers.map(({ slot, tickets }) => [slot, tickets])).toEqual([["w200", ["THE-6683"]]])
  expect((await f.invoke("inspect", { ticket: "THE-1" }) as { workers: unknown[] }).workers).toEqual([])
})

test("a draft's program runs until it is sent or discarded; New worker reopens it, bringing one found resting back once; prestart starts another", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-r", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  expect(await f.invoke("newWorker", { requestId: "draft-r2", workspace: { mode: "conversation" } })).toMatchObject({ slot, sessionId: lane.id })
  await Promise.resolve()
  expect(lane.alive).toBe(true)
  expect(lane.revives).toEqual([])
  f.kit.rest(lane.id)
  expect(await f.invoke("newWorker", { requestId: "draft-r3", workspace: { mode: "conversation" } })).toMatchObject({ slot, sessionId: lane.id })
  await Promise.resolve()
  expect(lane.alive).toBe(true)
  expect(lane.revives).toEqual(["words"])
  const fresh = await f.invoke("prestart", { requestId: "draft-r4", workspace: { mode: "conversation" } }) as { slot: string }
  expect(fresh.slot).not.toBe(slot)
})

test("New worker after the person spoke in a draft's chat opens a fresh draft; the Worker his words made is neither reopened nor let go", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const sent = await f.invoke("prestart", { requestId: "draft-sent", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.tend.sessions.prompt({ id: lane.id, message: "Fix the flaky login test", delivery: "steer", recall: "Fix the flaky login test" })
  const fresh = await f.invoke("newWorker", { requestId: "draft-next", workspace: { mode: "conversation" } }) as { slot: string; sessionId?: string }
  await launched
  expect(fresh.slot).not.toBe(sent.slot)
  expect(fresh.sessionId).not.toBe(lane.id)
  await f.invoke("discardDraft", { slot: sent.slot })
  expect(f.kit.props().some((session) => session.id === lane.id)).toBe(true)
  const unsent = await f.invoke("newWorker", { requestId: "draft-again", workspace: { mode: "conversation" } }) as { slot: string }
  expect(unsent.slot).toBe(fresh.slot)
})

test("the person's first words in a draft's chat list it under them at once, and the loop's reap keeps it", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-loop", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.tend.sessions.prompt({ id: lane.id, message: "Rewrite the worker prompt", delivery: "steer", recall: "Rewrite the worker prompt" })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.displayName).toBe(`worker:${slot} · Rewrite the worker prompt`)
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)).toMatchObject({ goal: "Rewrite the worker prompt" })
  expect(f.draws.at(-1)!.workers.some((worker) => worker.slot === slot)).toBe(true)
  const sessions = f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine }))
  const requests = requestTestKit({ stations: ["workers"] })
  const tend = { ...f.tend, manage: () => Promise.resolve(), requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions, ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  expect(f.kit.props().some((session) => session.id === lane.id)).toBe(true)
})

test("a draft spoken to while Workers was not running is locked under its first words by the station's first pass", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-unheard", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.kit.sessions.prompt({ id: lane.id, message: "Rewrite the worker prompt", delivery: "steer", recall: "Rewrite the worker prompt" })
  f.heard.set(lane.id, "Rewrite the worker prompt")
  const requests = requestTestKit({ stations: ["workers"] })
  const tend = { ...f.tend, manage: () => Promise.resolve(), requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const sessions = () => f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine, ...(session.id === lane.id ? { lastPromptAt: "2026-10-15T20:21:58.183Z" } : {}) }))
  await f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: sessions(), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.displayName).toBe(`worker:${slot} · Rewrite the worker prompt`)
})

test("New worker reopens its accepted unknown model and effort after policy changes; the next new draft takes the new policy", async () => {
  const profile = createWorkersProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, program: "claude-code" }, stationIoFixture().io)
  const f = await fixture(profile)
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const original: ActionProps["agentChoice"] = { kind: "available", choice: { program: "claude-code" }, preview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "unknown" }, effort: { kind: "unknown" },
  } }
  const changed: ActionProps["agentChoice"] = { kind: "available", choice: { program: "codex", model: { modelId: "gpt-policy" }, effort: "high" }, preview: {
    program: { id: "codex", label: "Codex" }, model: { kind: "named", value: "gpt-policy", name: "GPT Policy" }, effort: { kind: "named", name: "high" },
  } }
  const first = await f.invoke("prestart", { requestId: "first-policy", workspace: { mode: "conversation" } }, undefined, undefined, original) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  const standingCount = f.kit.conversations.length
  f.kit.settle(lane.id, { program: "claude-code" })
  await f.invoke("holdDraftWords", { workerId: lane.id, words: "Keep this" })
  const reopened = await f.invoke("newWorker", { requestId: "later-policy", workspace: { mode: "conversation" } }, undefined, undefined, changed) as { slot: string; sessionId: string; agentChoice: unknown; launchPreview: unknown }
  expect(reopened).toMatchObject({ slot: first.slot, sessionId: lane.id, agentChoice: { program: "claude-code" }, launchPreview: original.preview })
  expect(f.kit.get(lane.id).draft).toBe("Keep this")
  expect(f.kit.conversations).toHaveLength(standingCount)
  await f.invoke("discardDraft", { slot: first.slot })
  const next = await f.invoke("newWorker", { requestId: "new-policy", workspace: { mode: "conversation" } }, undefined, undefined, changed) as { slot: string; launchPreview: unknown }
  expect(next.slot).not.toBe(first.slot)
  expect(next.launchPreview).toEqual(changed.preview)
  await launched
})

test("reopening a standing draft reads its session's current model and effort instead of today's policy or its old launch", async () => {
  const profile = createWorkersProfile({ ...EXAMPLE_WORKFLOW_SETTINGS, program: "claude-code" }, stationIoFixture().io)
  const f = await fixture(profile)
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const original: ActionProps["agentChoice"] = { kind: "available", choice: { program: "claude-code", model: { modelId: "sonnet" }, effort: "medium" }, preview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", value: "sonnet", name: "Sonnet" }, effort: { kind: "named", name: "medium" },
  } }
  const today: ActionProps["agentChoice"] = { kind: "available", choice: { program: "codex" }, preview: {
    program: { id: "codex", label: "Codex" }, model: { kind: "unknown" }, effort: { kind: "unknown" },
  } }
  const { slot } = await f.invoke("prestart", { requestId: "own-session", workspace: { mode: "conversation" } }, undefined, undefined, original) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  f.kit.settle(lane.id, { program: "claude-code", model: "Opus now", thinkingLevel: "high" })
  const reopened = await f.invoke("newWorker", { requestId: "other-policy", workspace: { mode: "conversation" } }, undefined, undefined, today) as { slot: string; launchPreview: unknown }
  expect(reopened.slot).toBe(slot)
  expect(reopened.launchPreview).toEqual({
    program: { id: "claude-code", label: "Claude Code" },
    model: { kind: "named", value: "Opus now", name: "Opus now" },
    effort: { kind: "named", name: "high" },
  })
  f.kit.settle(lane.id, { program: "codex", model: "sonnet", thinkingLevel: "high" })
  const switched = await f.invoke("newWorker", { requestId: "switched-program", workspace: { mode: "conversation" } }, undefined, undefined, today) as { launchPreview: unknown }
  expect(switched.launchPreview).toEqual({
    program: { id: "codex", label: "codex" },
    model: { kind: "named", value: "sonnet", name: "sonnet" },
    effort: { kind: "named", name: "high" },
  })
})

test("the shelf's verbs keep their access, with no granted twins", async () => {
  const { station } = await fixture()
  const actions = station.actions ?? {}
  for (const name of ["grantedFolders", "grantedFileWorker", "grantedNewFolder"]) expect(actions[name]).toBeUndefined()
  for (const name of ["groupWorkers", "fileWorker", "newFolder", "renameFolder", "removeFolder", "sortFolder"]) {
    expect([name, actions[name]?.access, actions[name]?.delegable]).toEqual([name, "station", true])
  }
  expect([actions.orderFolders?.access, actions.orderFolders?.delegable]).toEqual(["station", undefined])
})

test("the draw files each Worker under the ticket and project Backlog's index knows: a launch ref, then a ticket branch; a loose session by its name", async () => {
  const f = await fixture()
  await f.roster.mutate((entries) => ({
    entries: entries.map((entry): RosterEntry => entry.slot === "iso" ? { ...entry, recipe: { workspace: { mode: "isolated" }, refs: [{ kind: "ticket", id: "THE-1" }] } }
      : entry.slot === "shr" ? { ...entry, workspace: { mode: "isolated", cwd: f.checkout, repository: "tend", branch: "brian/the-2-shared" } }
      : entry),
    result: undefined,
  }))
  await f.kit.sessions.rename(f.unrostered.id, { expectedIdentityRevision: f.kit.get(f.unrostered.id).identityRevision, displayName: "THE-3 Name it" })
  await publishItems(itemsPath(environment, "backlog"), {
    source: "Linear · ENG",
    publishedAt: START,
    items: [],
    index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }], tickets: [{ key: "THE-1", project: "p-inbox" }, { key: "THE-2", project: "p-inbox" }, { key: "THE-3", project: "p-namer" }] },
  })
  const { draw } = await requestPass(f, requestTestKit({ stations: ["workers"] }))
  const inbox = { id: "p-inbox", name: "Inbox" }
  expect(draw.filed).toEqual({ iso: { ticket: "THE-1", project: inbox }, shr: { ticket: "THE-2", project: inbox }, [`session:${f.unrostered.id}`]: { ticket: "THE-3", project: { id: "p-namer", name: "Namer" } } })
  expect(draw.projects).toEqual([{ id: "p-namer", name: "Namer" }, inbox])
})

test("a Worker whose session wears a project ref files under that project, over its ticket's; a loose session wearing one files under it with no ticket", async () => {
  const f = await fixture()
  await f.roster.mutate((entries) => ({
    entries: entries.map((entry): RosterEntry => entry.slot === "iso" ? { ...entry, recipe: { workspace: { mode: "isolated" }, refs: [{ kind: "ticket", id: "THE-1" }] } } : entry),
    result: undefined,
  }))
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [{ kind: "project", id: "p-namer" }] })
  await f.kit.sessions.rename(f.unrostered.id, { expectedIdentityRevision: f.kit.get(f.unrostered.id).identityRevision, displayName: "Nobody's", refs: [{ kind: "project", id: "p-inbox" }] })
  await publishItems(itemsPath(environment, "backlog"), {
    source: "Linear · ENG",
    publishedAt: START,
    items: [],
    index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }], tickets: [{ key: "THE-1", project: "p-inbox" }] },
  })
  const { draw } = await requestPass(f, requestTestKit({ stations: ["workers"] }))
  const namer = { id: "p-namer", name: "Namer" }
  const inbox = { id: "p-inbox", name: "Inbox" }
  expect(draw.filed).toEqual({ iso: { ticket: "THE-1", project: namer }, [`session:${f.unrostered.id}`]: { ticket: null, project: inbox } })
  expect(draw.projects).toEqual([namer, inbox])
})

const requestPass = async (f: Awaited<ReturnType<typeof fixture>>, requests: RequestTestKit, station = f.station) => {
  const draws: WorkerRegion[] = []
  const tend = { ...f.tend, draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: () => Promise.resolve(), requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  return { tend, draw: draws.at(-1)! }
}

test("Delete is Tend's delete as an action: a live Worker goes too, its record and its clone with it, once confirmed", async () => {
  const f = await fixture()
  await expect(f.invoke("delete", { workerId: "iso", confirmed: false })).rejects.toThrow("Confirm deleting the Worker's record and its clone")
  await expect(f.invoke("delete", { workerId: "nobody", confirmed: true })).rejects.toThrow("No Worker here answers to nobody.")
  expect(await f.invoke("delete", { workerId: "iso", confirmed: true })).toEqual({ slot: "iso", sessionId: f.isolated.id })
  expect(f.kit.props().some((session) => session.id === f.isolated.id)).toBe(false)
})

test("the Lead Worker's watch for a Worker to be gone stays quiet on a reloaded station's first pass, while the Worker still stands", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  expect(await f.invoke("watch", { subjects: [f.isolated.id], when: [{ fact: "state", in: ["gone", "archived"] }] }, lead.caller)).toMatchObject({ met: false })
  await requestPass(f, requestTestKit({ stations: ["workers"] }), createWorkersStation(work(), io()))
  expect(f.mail.filter((sent) => (sent as { tags?: string[] }).tags?.includes("watch"))).toEqual([])
})

const NAMER = { kind: "project", id: "p-namer", target: { station: "backlog", desk: "project:p-namer" } }
const INBOX = { kind: "project", id: "p-inbox", target: { station: "backlog", desk: "project:p-inbox" } }
const ON = (ticket: string) => ({ kind: "ticket", id: ticket, target: { station: "backlog", desk: ticket } })
const publishProjects = () => publishItems(itemsPath(environment, "backlog"), {
  source: "Linear · ENG",
  publishedAt: START,
  items: [],
  index: { prefixes: ["THE"], projects: [{ id: "p-namer", name: "Namer" }, { id: "p-inbox", name: "Inbox" }], tickets: [{ key: "THE-1", project: "p-namer" }, { key: "THE-3", project: "p-inbox" }, { key: "THE-12", project: "p-inbox" }] },
})
const launchedRefs = async (f: Awaited<ReturnType<typeof fixture>>, slot: string) => (await f.roster.entries()).find((entry) => entry.slot === slot)?.launch?.refs

test("a Worker delegated on a ticket wears the ticket's ref pointing at Backlog and its project, by its ticket ref or its branch; a goal is words, so one that names a ticket joins nothing", async () => {
  const f = await fixture()
  await publishProjects()
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  const delegate = async (input: object) => ((await f.invoke("delegate", { role: "frontline", workspace: { mode: "conversation" }, ...input })) as { slot: string }).slot
  expect(await launchedRefs(f, await delegate({ goal: "Finish it", refs: [{ kind: "ticket", id: "THE-3" }] }))).toEqual([ON("THE-3"), INBOX])
  expect(await launchedRefs(f, await delegate({ goal: "Finish it", workspace: { mode: "isolated", repository: "tend", branch: "brian/the-1-namer" } }))).toEqual([ON("THE-1"), NAMER])
  expect(await launchedRefs(f, await delegate({ goal: "Fix THE-1: the namer drops the ticket" }))).toBeUndefined()
  expect(await launchedRefs(f, await delegate({ goal: "Unlike THE-3, tidy the docs" }))).toBeUndefined()
  expect(await launchedRefs(f, await delegate({ goal: "Tidy the docs" }))).toBeUndefined()
})

test("a Worker whose ticket the station learns after it started — a ticket ref worn later, a branch its clone takes — wears the ticket's ref pointing at Backlog and its project on the next pass, renamed once; a name that mentions a ticket and the Lead Worker are left as they are", async () => {
  const f = await fixture()
  await publishProjects()
  const renamed: string[] = []
  const tend = { ...f.tend, manage: () => Promise.resolve(), requests: requestTestKit({ stations: ["workers"] }).handle("workers"), sessions: { ...f.tend.sessions, rename: async (id: string, identity: Parameters<typeof f.kit.sessions.rename>[1]) => { renamed.push(id); await f.kit.sessions.rename(id, identity) } } } as unknown as Tend<WorkerRegion, WorkerCard>
  const pass = () => f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  await pass()
  expect(renamed).toEqual([])
  await f.kit.sessions.rename(f.shared.id, { expectedIdentityRevision: f.kit.get(f.shared.id).identityRevision, displayName: f.kit.get(f.shared.id).displayName, refs: [{ kind: "ticket", id: "THE-1" }] })
  await f.roster.patch("iso", (entry) => ({ ...entry, workspace: { mode: "isolated", cwd: f.clone, repository: "tend", branch: "brian/the-3-inbox" } }))
  await f.kit.sessions.rename(f.unrostered.id, { expectedIdentityRevision: f.kit.get(f.unrostered.id).identityRevision, displayName: "Unlike THE-1, tidy the docs" })
  const lead = await leadOf(f)
  await f.kit.sessions.rename(lead.id, { expectedIdentityRevision: f.kit.get(lead.id).identityRevision, displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }] })
  await pass()
  await pass()
  expect(f.kit.get(f.shared.id).refs).toEqual([ON("THE-1"), NAMER])
  expect(f.kit.get(f.isolated.id).refs).toEqual([ON("THE-3"), INBOX])
  expect(f.kit.get(f.unrostered.id).refs).toBeUndefined()
  expect(f.kit.get(lead.id).refs).toEqual([{ kind: "workers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }])
  expect(renamed).toEqual([f.isolated.id, f.shared.id])
})

test("a Worker whose goal says \"unlike THE-12\" wears no THE-12 ticket and no THE-12 project, though the namer read the ticket from the goal; a ticket the namer took from the branch is the branch's, worn", async () => {
  const f = await fixture()
  await publishProjects()
  const renamed: string[] = []
  const tend = { ...f.tend, manage: () => Promise.resolve(), requests: requestTestKit({ stations: ["workers"] }).handle("workers"), sessions: { ...f.tend.sessions, rename: async (id: string, identity: Parameters<typeof f.kit.sessions.rename>[1]) => { renamed.push(id); await f.kit.sessions.rename(id, identity) } } } as unknown as Tend<WorkerRegion, WorkerCard>
  const pass = () => f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  const slotOf = async (sessionId: string) => (await f.roster.entries()).find((entry) => entry.sessionId === sessionId)!.slot
  await f.kit.sessions.rename(f.shared.id, { expectedIdentityRevision: f.kit.get(f.shared.id).identityRevision, displayName: "THE-12 Tidy the docs" })
  await f.roster.patch(await slotOf(f.shared.id), (entry) => ({ ...entry, goal: "Unlike THE-12, tidy the docs", named: { revision: 2, items: 3, at: "2026-10-02T12:00:00.000Z", title: "THE-12 Tidy the docs", ticket: "THE-12", settled: true } }))
  await f.roster.patch("iso", (entry) => ({ ...entry, workspace: { mode: "isolated", cwd: f.clone, repository: "tend", branch: "brian/the-1-namer" }, named: { revision: 2, items: 3, at: "2026-10-02T12:00:00.000Z", title: "THE-1 Teach the namer tickets", ticket: "THE-1", settled: true } }))
  await pass()
  await pass()
  expect(f.kit.get(f.shared.id)).toMatchObject({ displayName: "THE-12 Tidy the docs" })
  expect(f.kit.get(f.shared.id).refs).toBeUndefined()
  expect(f.kit.get(f.isolated.id).refs).toEqual([ON("THE-1"), NAMER])
  expect(renamed).toEqual([f.isolated.id])
})

test("a builder Backlog asked for keeps the project Backlog stamped, worn once", async () => {
  const f = await fixture()
  await publishProjects()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  const ticket = { kind: "ticket", id: "THE-1", target: { station: "backlog", desk: "THE-1" } }
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Build ticket THE-1: the thing.", refs: [ticket, NAMER], workspace: { mode: "conversation" } }, id: "start-the-1-a" })
  await requestPass(f, requests)
  const { slot } = (requests.props("backlog").asked[0]!.outcome as { result: { slot: string } }).result
  expect(await launchedRefs(f, slot)).toEqual([ticket, NAMER])
})

test("a sub-Worker wears its parent's project, whatever ticket its goal names; a parent in no project passes none on", async () => {
  const f = await fixture()
  await publishProjects()
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [{ kind: "ticket", id: "THE-1" }, NAMER] })
  const delegated = (await f.invoke("delegate", { role: "background", goal: "Check THE-3's fixture too", workspace: { mode: "conversation" } }, agentCaller(f.isolated.id))) as { slot: string }
  expect(await launchedRefs(f, delegated.slot)).toEqual([NAMER])
  const loose = (await f.invoke("delegate", { role: "background", goal: "Check THE-3's fixture too", workspace: { mode: "conversation" } }, agentCaller(f.shared.id))) as { slot: string }
  expect(await launchedRefs(f, loose.slot)).toBeUndefined()
})

test("no caller gives a Worker a project: a delegate wearing a project ref is refused, on a ticket or none, a sub-Worker's too, and nothing launches", async () => {
  const f = await fixture()
  await publishProjects()
  Object.assign(f.tend, { manage: () => Promise.resolve() })
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [{ kind: "ticket", id: "THE-1" }, NAMER] })
  const before = (await f.roster.entries()).length
  await expect(f.invoke("delegate", { role: "frontline", goal: "Read the namer's peers", workspace: { mode: "conversation" }, refs: [NAMER] }, agentCaller(f.shared.id))).rejects.toThrow("A project follows the ticket")
  await expect(f.invoke("delegate", { role: "frontline", goal: "Finish it", workspace: { mode: "conversation" }, refs: [{ kind: "ticket", id: "THE-3" }, NAMER] }, agentCaller(f.shared.id))).rejects.toThrow("A project follows the ticket")
  await expect(f.invoke("delegate", { role: "background", goal: "Check the inbox", workspace: { mode: "conversation" }, refs: [INBOX] }, agentCaller(f.isolated.id))).rejects.toThrow("A project follows the ticket")
  expect(await f.roster.entries()).toHaveLength(before)
  const delegated = (await f.invoke("delegate", { role: "background", goal: "Check the fixture", workspace: { mode: "conversation" } }, agentCaller(f.isolated.id))) as { slot: string }
  expect(await launchedRefs(f, delegated.slot)).toEqual([NAMER])
})

test("a delegate request no station opened is refused a project ref; a station's keeps the project it stamped", async () => {
  const f = await fixture()
  await publishProjects()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  await requests.person().open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Read the namer's peers", refs: [NAMER], workspace: { mode: "conversation" } }, id: "posing" })
  await requestPass(f, requests)
  expect(requests.standing.find((request) => request.id === "posing")!.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining("A project follows the ticket") })
})

test("a sub-Worker on no ticket follows its parent's project on the next pass when the parent's ticket moves to another project", async () => {
  const f = await fixture()
  await publishProjects()
  const tend = { ...f.tend, manage: () => Promise.resolve(), requests: requestTestKit({ stations: ["workers"] }).handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const pass = () => f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal })
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [ON("THE-3"), NAMER] })
  const sub = await f.kit.sessions.spawn({ displayName: "Check the fixture", refs: [NAMER], conversation: { keepAlive: false } })
  await f.roster.mutate((entries) => ({
    entries: [...entries, { slot: "sub", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: "Check the fixture", sessionId: sub.id, workspace: { mode: "isolated", cwd: temp("tend-clone-"), repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" }],
    result: undefined,
  }))
  await pass()
  expect(f.kit.get(f.isolated.id).refs).toEqual([ON("THE-3"), INBOX])
  expect(f.kit.get(sub.id).refs).toEqual([INBOX])
})

test("a session moved into Workers wearing a ticket of a project is stamped with it on arrival, every ref kept; one on no ticket, and the Lead Worker, are left as they are", async () => {
  const f = await fixture()
  await publishProjects()
  const arrive = async (session: { id: string }) => {
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((each) => ({ ...each, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, signal: new AbortController().signal }
    const standing = f.kit.get(session.id)
    await f.station.arrival!.run(f.tend, { id: session.id, displayName: standing.displayName, alive: true, ...(standing.refs === undefined ? {} : { refs: standing.refs }) }, ctx as never)
    return f.kit.get(session.id).refs
  }
  const ticketed = await f.kit.sessions.spawn({ displayName: "Spec ticket THE-1", refs: [{ kind: "ticket", id: "THE-1" }, { kind: "pr", id: "#212" }], conversation: { keepAlive: false } })
  expect(await arrive(ticketed)).toEqual([ON("THE-1"), { kind: "pr", id: "#212" }, NAMER])
  expect(await arrive(ticketed)).toEqual([ON("THE-1"), { kind: "pr", id: "#212" }, NAMER])
  const bare = await f.kit.sessions.spawn({ displayName: "Fix THE-1 by hand", conversation: { keepAlive: false } })
  expect(await arrive(bare)).toBeUndefined()
  const lead = await leadOf(f)
  await f.kit.sessions.rename(lead.id, { expectedIdentityRevision: f.kit.get(lead.id).identityRevision, displayName: "Lead Worker", refs: [{ kind: "workers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }] })
  expect(await arrive(lead)).toEqual([{ kind: "workers-lead", id: "lead" }, { kind: "ticket", id: "THE-1" }])
})

test("a Worker on a project that hands its PR to babysitting wears the PR after its ticket and project, keeping both", async () => {
  environment = { ...environment, PRS_REPOSITORY: "acme/repo" }
  const base = work()
  const runner: ManagedCommandRunner = { run: async (argv) => ({ exitCode: 0, stderr: "", stdout: argv[0] === "gh" ? JSON.stringify({ number: 212, headRefName: "brian/the-1", author: { login: "brian" }, state: "OPEN" }) : "brian/the-1\n" }) }
  const f = await fixture({ ...base, identity: { login: "brian" }, execution: { ...base.execution, commands: () => runner } })
  Object.assign(f.tend, { requests: requestTestKit({ stations: ["workers", "fixers"] }).handle("workers") })
  await f.kit.sessions.rename(f.isolated.id, { expectedIdentityRevision: f.kit.get(f.isolated.id).identityRevision, displayName: "worker:iso · Fix the thing", refs: [{ kind: "ticket", id: "THE-1" }, NAMER] })
  expect(await f.invoke("to-prs", { pr: 212, summary: "Split the loop.", body: "## What\n\nThe loop." }, agentCaller(f.isolated.id))).toMatchObject({ pr: 212, status: "accepted" })
  expect(f.kit.get(f.isolated.id).refs).toEqual([{ kind: "ticket", id: "THE-1" }, NAMER, { kind: "pr", id: "#212", url: "https://github.com/acme/repo/pull/212", target: { station: "fixers", desk: "212" } }])
})

test("a Worker handing its PR back must say what changed and give the full description: a missing or blank one is refused by name and nothing moves; both ride the handoff to PRs", async () => {
  environment = { ...environment, PRS_REPOSITORY: "acme/repo" }
  const base = work()
  const runner: ManagedCommandRunner = { run: async (argv) => ({ exitCode: 0, stderr: "", stdout: argv[0] === "gh" ? JSON.stringify({ number: 212, headRefName: "brian/the-1", author: { login: "brian" }, state: "OPEN" }) : "brian/the-1\n" }) }
  const f = await fixture({ ...base, identity: { login: "brian" }, execution: { ...base.execution, commands: () => runner } })
  const requests = requestTestKit({ stations: ["workers", "fixers"] })
  Object.assign(f.tend, { requests: requests.handle("workers") })
  const handoffs = () => requests.props("fixers").requests.filter((request) => request.kind === "babysit")
  await expect(f.invoke("to-prs", { pr: 212, body: "## What" }, agentCaller(f.isolated.id))).rejects.toThrow("`summary` is required")
  await expect(f.invoke("to-prs", { pr: 212, summary: "Split the loop.", body: "  " }, agentCaller(f.isolated.id))).rejects.toThrow("`body` is required")
  expect(handoffs()).toEqual([])
  expect(f.kit.get(f.isolated.id).refs ?? []).toEqual([])
  expect(f.station.actions?.["to-prs"]?.description).toContain("Fixers posts `summary` on the PR and sets its description to `body` when it takes the PR")
  await f.invoke("to-prs", { pr: 212, summary: "Split the loop.", body: "## What\n\nThe loop." }, agentCaller(f.isolated.id))
  expect(handoffs().map((request) => request.input)).toEqual([expect.objectContaining({ pr: 212, sessionId: f.isolated.id, summary: "Split the loop.", body: "## What\n\nThe loop." })])
})

test("a person hands a Worker's PR over without a summary or body: the handoff carries neither", async () => {
  environment = { ...environment, PRS_REPOSITORY: "acme/repo" }
  const base = work()
  const runner: ManagedCommandRunner = { run: async (argv) => ({ exitCode: 0, stderr: "", stdout: argv[0] === "gh" ? JSON.stringify({ number: 212, headRefName: "brian/the-1", author: { login: "brian" }, state: "OPEN" }) : "brian/the-1\n" }) }
  const f = await fixture({ ...base, identity: { login: "brian" }, execution: { ...base.execution, commands: () => runner } })
  const requests = requestTestKit({ stations: ["workers", "fixers"] })
  Object.assign(f.tend, { requests: requests.handle("workers") })
  await f.invoke("to-prs", { pr: 212, sessionId: f.isolated.id })
  expect(requests.props("fixers").requests.filter((request) => request.kind === "babysit").map((request) => request.input)).toEqual([expect.objectContaining({ pr: 212, summary: null, body: null })])
})

test("a Worker that says done gives its database back without being asked", async () => {
  const base = work()
  const f = await fixture({ ...base, providers: { ...base.providers, pantry: true } })
  const requests = requestTestKit({ stations: ["workers", "pantry"] })
  f.tend.requests = requests.handle("workers")
  await f.invoke("done", { summary: "Pushed." }, agentCaller(f.isolated.id))
  expect(requests.props("pantry").requests.filter((request) => request.kind === PANTRY_RELEASE).map((request) => (request.input as { holder: string }).holder)).toEqual([f.isolated.id])
})

const branchRunner = (listed: unknown, branch = "brian/the-1", viewFails = false): ManagedCommandRunner => ({
  run: async (argv) => {
    if (argv[0] !== "gh") return { exitCode: 0, stderr: "", stdout: `${branch}\n` }
    if (argv[2] === "list") {
      if (listed instanceof Error) throw listed
      return { exitCode: 0, stderr: "", stdout: JSON.stringify(listed) }
    }
    if (viewFails) return { exitCode: 1, stderr: "gh view failed", stdout: "" }
    return { exitCode: 0, stderr: "", stdout: JSON.stringify({ number: Number(argv[3]), headRefName: branch, author: { login: "brian" }, state: "OPEN" }) }
  },
})
const mine = (number: number, owner = "acme") => ({ number, author: { login: "Brian" }, headRepositoryOwner: { login: owner } })
const doneFixture = async (runner: ManagedCommandRunner) => {
  environment = { ...environment, PRS_REPOSITORY: "acme/repo" }
  const base = work()
  const f = await fixture({ ...base, identity: { login: "brian" }, execution: { ...base.execution, commands: () => runner } })
  Object.assign(f.tend, { requests: requestTestKit({ stations: ["workers", "fixers"] }).handle("workers") })
  return f
}
const prRef = (pr: number) => ({ kind: "pr", id: `#${pr}`, url: `https://github.com/acme/repo/pull/${pr}`, target: { station: "fixers", desk: String(pr) } })
const logged = async (run: () => Promise<unknown>): Promise<string[]> => {
  const lines: string[] = []
  const original = console.error
  console.error = (...parts: unknown[]) => { lines.push(parts.join(" ")) }
  try { await run() } finally { console.error = original }
  return lines
}

test("a Worker that says done with its own open PR on its branch is handed to PRs, wearing the PR, without any to-prs call", async () => {
  const f = await doneFixture(branchRunner([mine(212)]))
  await f.invoke("done", { summary: "Pushed the fix; PR is up.", pr: 212 }, agentCaller(f.isolated.id))
  expect(f.kit.get(f.isolated.id).refs).toContainEqual(prRef(212))
})

test("the PR on the branch wins over a different pr in done", async () => {
  const f = await doneFixture(branchRunner([mine(212)]))
  await f.invoke("done", { summary: "Pushed the fix.", pr: 99 }, agentCaller(f.isolated.id))
  expect(f.kit.get(f.isolated.id).refs).toContainEqual(prRef(212))
  expect(f.kit.get(f.isolated.id).refs).not.toContainEqual(prRef(99))
})

test("done with no PR of its own on the branch, or only a fork's (deleted forks included) or someone else's, hands nothing over and is unchanged", async () => {
  for (const listed of [[], [{ number: 7, author: { login: "someone-else" }, headRepositoryOwner: { login: "acme" } }], [mine(8, "a-fork")], [{ number: 9, author: { login: "Brian" }, headRepositoryOwner: null }]]) {
    const f = await doneFixture(branchRunner(listed))
    await f.invoke("done", { summary: "Nothing to push.", pr: 7 }, agentCaller(f.isolated.id))
    expect(f.kit.get(f.isolated.id).refs ?? []).toEqual([])
    expect((await f.roster.entries()).find((entry) => entry.slot === "iso")!.done).toMatchObject({ summary: "Nothing to push.", pr: 7 })
  }
})

test("done on the repository's default branch hands nothing over, whatever PR GitHub lists", async () => {
  const f = await doneFixture(branchRunner([mine(212)], "main"))
  await f.invoke("done", { summary: "Merged directly." }, agentCaller(f.isolated.id))
  expect(f.kit.get(f.isolated.id).refs ?? []).toEqual([])
})

test("a failing gh read, and a failing hand-off, are logged and done still succeeds", async () => {
  const unreadable = await doneFixture(branchRunner(new Error("gh is down")))
  const readLines = await logged(() => unreadable.invoke("done", { summary: "Pushed." }, agentCaller(unreadable.isolated.id)))
  expect(readLines.join("\n")).toContain("could not read the branch's PR: gh is down")
  expect((await unreadable.roster.entries()).find((entry) => entry.slot === "iso")!.done).toMatchObject({ summary: "Pushed." })
  const refused = await doneFixture(branchRunner([mine(212)], "brian/the-1", true))
  const handLines = await logged(() => refused.invoke("done", { summary: "Pushed." }, agentCaller(refused.isolated.id)))
  expect(handLines.join("\n")).toContain("could not hand #212 to Fixers")
  expect((await refused.roster.entries()).find((entry) => entry.slot === "iso")!.done).toMatchObject({ summary: "Pushed." })
  expect(refused.kit.get(refused.isolated.id).refs ?? []).toEqual([])
})

const revisionFrom = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const requests = requestTestKit({ stations: ["fixers", "workers"] })
  Object.assign(f.tend, { requests: requests.handle("workers") })
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
  const hand = (id: string) => requests.handle("fixers").open({ to: "workers", kind: "revise", id, input: { pr: 212, head: "a".repeat(40), branch: "brian/the-1", movingSession: null, brief: "Self-review of PR #212 needs changes:\n- the parser needs its guard" } })
  const outcome = (id: string) => requests.props("fixers").asked.find((request) => request.id === id)!.outcome
  const run = (times = 1) => (async () => { for (let pass = 0; pass < times; pass += 1) await f.station.loop!.run(f.tend, ctx() as never) })()
  return { hand, outcome, run }
}

const wearPr = (f: Awaited<ReturnType<typeof fixture>>, id: string) =>
  f.kit.sessions.rename(id, { expectedIdentityRevision: f.kit.get(id).identityRevision, displayName: f.kit.get(id).displayName, refs: [...f.kit.get(id).refs ?? [], { kind: "pr", id: "#212", url: "https://github.com/acme/repo/pull/212", target: { station: "fixers", desk: "212" } }] })

const toSession = (f: Awaited<ReturnType<typeof fixture>>, id: string) => [...new Map(f.mail.filter((mail) => mail.id === id).map((mail) => [mail.requestId, String(mail.body)])).values()]

test("findings handed back by PRs reach the Worker that wears the PR and nobody else; its turn ending closes the request with its reply", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  await wearPr(f, f.isolated.id)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run()
  expect(toSession(f, f.isolated.id)).toHaveLength(1)
  expect(toSession(f, f.isolated.id)[0]).toContain("the parser needs its guard")
  expect(toSession(f, lead.id)).toEqual([])
  expect(revising.outcome("revise-1")).toMatchObject({ state: "pending" })
  await f.invoke("done", { summary: "I disagree: the guard is upstream.", pr: 212 }, agentCaller(f.isolated.id))
  f.kit.rest(f.isolated.id)
  await revising.run()
  expect(revising.outcome("revise-1")).toMatchObject({ state: "settled", result: { sessionId: f.isolated.id, reply: "I disagree: the guard is upstream." } })
})

test("with no Worker on the PR the Lead gets the request once, resolves it with a typed action, and the next round goes to the bound Worker without the Lead", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run(3)
  const toLead = toSession(f, lead.id)
  expect(toLead).toHaveLength(1)
  expect(toLead[0]).toContain("the parser needs its guard")
  expect(toLead[0]).toContain("actions.workers.resolveRevision")
  expect(toLead[0]).toContain("revise-1")
  expect(toLead[0]).not.toContain('"kind"')
  expect(toSession(f, f.shared.id)).toEqual([])
  await f.invoke("resolveRevision", { requestId: "revise-1", sessionId: f.shared.id }, lead.caller)
  expect(f.kit.get(f.shared.id).refs).toContainEqual(expect.objectContaining({ kind: "pr", id: "#212" }))
  await revising.run()
  expect(toSession(f, f.shared.id)).toHaveLength(1)
  await revising.hand("revise-2")
  await revising.run()
  expect(toSession(f, lead.id)).toHaveLength(1)
  expect(toSession(f, f.shared.id)).toHaveLength(2)
})

test("a request no Worker resolves is refused after a bounded number of passes, saying so", async () => {
  const f = await fixture()
  await leadOf(f)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run(LEAD_PASSES_AT_MOST + 2)
  expect(revising.outcome("revise-1")).toMatchObject({ state: "refused", refusal: "No Worker took the findings." })
})

test("a session that wears the PR's ref but is no Worker here is never the owner, and resolveRevision refuses it", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  await wearPr(f, f.unrostered.id)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run()
  expect(toSession(f, f.unrostered.id)).toEqual([])
  expect(toSession(f, lead.id)).toHaveLength(1)
  await expect(f.invoke("resolveRevision", { requestId: "revise-1", sessionId: f.unrostered.id }, lead.caller)).rejects.toThrow("not a Worker here")
  await expect(f.invoke("resolveRevision", { requestId: "revise-1", sessionId: lead.id }, lead.caller)).rejects.toThrow("not a Worker here")
})

test("resolving a request twice without a Worker starts one Worker, not two", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run()
  await f.invoke("resolveRevision", { requestId: "revise-1" }, lead.caller)
  await f.invoke("resolveRevision", { requestId: "revise-1" }, lead.caller)
  const entries = (await f.roster.entries()).filter((entry) => entry.goal.includes("self-review of PR #212"))
  expect(entries).toHaveLength(1)
})

test("resolveRevision refuses a PR a Worker already holds", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const revising = await revisionFrom(f)
  await revising.hand("revise-1")
  await revising.run()
  await f.invoke("resolveRevision", { requestId: "revise-1", sessionId: f.shared.id }, lead.caller)
  await expect(f.invoke("resolveRevision", { requestId: "revise-1", sessionId: f.isolated.id }, lead.caller)).rejects.toThrow("A Worker already holds this PR.")
  await expect(f.invoke("resolveRevision", { requestId: "revise-1" }, lead.caller)).rejects.toThrow("A Worker already holds this PR.")
})

const DAY_MS = 24 * 60 * 60_000
const LONG_AGO = new Date(START - 3 * DAY_MS).toISOString()
const leadBoard = (f: Awaited<ReturnType<typeof fixture>>) => {
  const boards = daemonBoards()
  Object.assign(f.tend, boards.tend)
  const unsaved = () => boards.patches.filter((patch) => patch.board === UNSAVED_BOARD)
  return {
    get patches() { return unsaved() },
    page: () => boards.pageOn(unsaved().at(-1)?.session ?? "", UNSAVED_BOARD, UNSAVED_PAGE)?.html ?? null,
  }
}
const retiringPass = async (f: Awaited<ReturnType<typeof fixture>>, lastActive: Readonly<Record<string, string>> = {}) => {
  const requests = requestTestKit({ stations: ["workers"] })
  const tend = { ...f.tend, draw: async () => {}, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const sessions = f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine, ...(lastActive[session.id] === undefined ? {} : { lastActiveAt: lastActive[session.id] }) }))
  await f.station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions, ...requests.props("workers"), fallback: null, signal: new AbortController().signal })
}
const onBoard = (f: Awaited<ReturnType<typeof fixture>>) => f.kit.props().map((session) => session.id)
const inClone = (cwd: string, ...argv: string[]) => {
  const ran = Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.com", "-c", "init.defaultBranch=main", ...argv], { cwd })
  if (ran.exitCode !== 0) throw new Error(`git ${argv.join(" ")}: ${ran.stderr.toString()}`)
}

test("a resting Worker whose clone was reclaimed leaves the board; a resting Worker with nothing settled stays", async () => {
  const f = await fixture()
  await f.roster.patch("iso", (entry) => ({ ...entry, archived: true }))
  f.kit.rest(f.isolated.id)
  f.kit.rest(f.shared.id)
  await retiringPass(f)
  expect(onBoard(f)).not.toContain(f.isolated.id)
  expect(onBoard(f)).toContain(f.shared.id)
})

test("a Worker whose start was refused, never having run a turn, leaves the board at once", async () => {
  const f = await fixture()
  f.kit.settle(f.shared.id, { status: "failed" })
  await retiringPass(f)
  expect(onBoard(f)).not.toContain(f.shared.id)
})

test("a Worker untouched for three days stays while its turn runs, and leaves once it rests", async () => {
  const f = await fixture()
  f.kit.settle(f.shared.id, { status: "running" })
  await retiringPass(f, { [f.shared.id]: LONG_AGO })
  expect(onBoard(f)).toContain(f.shared.id)
  f.kit.rest(f.shared.id)
  await retiringPass(f, { [f.shared.id]: LONG_AGO })
  expect(onBoard(f)).not.toContain(f.shared.id)
})

test("the Lead Worker is never archived: untouched as long as a Worker that leaves, it stays", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  f.kit.rest(lead.id)
  f.kit.rest(f.shared.id)
  await retiringPass(f, { [lead.id]: LONG_AGO, [f.shared.id]: LONG_AGO })
  expect(onBoard(f)).not.toContain(f.shared.id)
  expect(onBoard(f)).toContain(lead.id)
})

test("a Worker whose clone holds commits GitHub lacks stays, with one line on the lead's board, once; pushed, it leaves and so does the line", async () => {
  const f = await fixture()
  const lead = await leadOf(f)
  const board = leadBoard(f)
  const remote = temp("tend-remote-")
  inClone(remote, "init", "--bare", "-b", "main")
  const work = join(temp("tend-work-"), "checkout")
  inClone(dirname(work), "clone", remote, work)
  writeFileSync(join(work, "a.ts"), "one\n")
  inClone(work, "add", ".")
  inClone(work, "commit", "-m", "one")
  inClone(work, "push", "origin", "main")
  writeFileSync(join(work, "a.ts"), "two\n")
  inClone(work, "commit", "-am", "two")
  await f.roster.patch("iso", (entry) => ({ ...entry, workspace: { mode: "isolated", cwd: work, repository: "tend", branch: "main" } }))
  f.kit.rest(f.isolated.id)
  const idle = { [f.isolated.id]: LONG_AGO }
  await retiringPass(f, idle)
  expect(onBoard(f)).toContain(f.isolated.id)
  expect(board.page()).toContain(`called-${f.isolated.id}`)
  expect(board.page()).toContain("commits not on GitHub on main")
  expect(board.page()!.match(/<li>/g)).toHaveLength(1)
  expect(board.patches.map((patch) => patch.session)).toEqual([lead.id])
  await retiringPass(f, idle)
  expect(onBoard(f)).toContain(f.isolated.id)
  expect(board.patches).toHaveLength(1)
  inClone(work, "push", "origin", "main")
  await f.stationIo.clock.advance(UNSAVED_RECHECK_MS)
  await retiringPass(f, idle)
  expect(onBoard(f)).not.toContain(f.isolated.id)
  expect(board.page()).toBeNull()
})

test("a Worker still alive at rest between turns stays, even with its clone reclaimed; once its program rests it leaves", async () => {
  const f = await fixture()
  await f.roster.patch("iso", (entry) => ({ ...entry, archived: true }))
  f.kit.settle(f.isolated.id)
  await retiringPass(f)
  expect(onBoard(f)).toContain(f.isolated.id)
  f.kit.rest(f.isolated.id)
  await retiringPass(f)
  expect(onBoard(f)).not.toContain(f.isolated.id)
})

test("a resting Worker still waiting on Brian's answer stays, its work settled or not", async () => {
  const f = await fixture()
  await f.roster.patch("iso", (entry) => ({ ...entry, archived: true }))
  f.kit.rest(f.isolated.id)
  f.kit.get(f.isolated.id).glance.pendingRequests = 1
  await retiringPass(f, { [f.isolated.id]: LONG_AGO })
  expect(onBoard(f)).toContain(f.isolated.id)
})

test("a Worker standing in an open workflow stage stays however long it rests; once it leaves the stage it can go", async () => {
  const f = await fixture()
  const records = workflowRecords({ root: stateRoot(environment, "workflows") })
  const stage = (leftAt: string | null) => records.mutate(f.isolated.id, () => ({
    owner: f.isolated.id, board: "plan",
    nodes: [{ id: "review", title: "Review", prompt: "Review it.", stays: [{ session: f.shared.id, enteredAt: "2026-09-30T10:00:00.000Z", ...(leftAt === null ? {} : { leftAt }) }] }],
    edges: [{ from: "orchestrator", to: "review", kind: "spawn", taken: [] }], tasks: [], taskArrows: [], drawing: UNDRAWN, notes: [],
  }))
  await stage(null)
  f.kit.rest(f.shared.id)
  await retiringPass(f, { [f.shared.id]: LONG_AGO })
  expect(onBoard(f)).toContain(f.shared.id)
  await stage("2026-09-30T11:00:00.000Z")
  await retiringPass(f, { [f.shared.id]: LONG_AGO })
  expect(onBoard(f)).not.toContain(f.shared.id)
})

test("a Worker whose first turn failed after it began, its words in the transcript, is not a refused start and stays", async () => {
  const f = await fixture()
  f.heard.set(f.shared.id, "Fix the thing")
  f.kit.settle(f.shared.id, { status: "failed" })
  f.kit.get(f.shared.id).alive = false
  await retiringPass(f)
  expect(onBoard(f)).toContain(f.shared.id)
})

test("the view's Delete on a kept clone goes through the action that requires confirmed: true, and keptClones reads the kept clone", async () => {
  const f = await fixture()
  await f.roster.patch("iso", (entry) => ({ ...entry, archived: true, cloneRetention: { at: "2026-11-02T08:03:38.268Z", reason: "The checkout contains changed or untracked files.", fragment: "changed or untracked files" } }))
  const read = await f.invoke("keptClones", {}) as { clones: { slot: string; reason: string }[]; ignoredOnly: number }
  expect(read.clones.map((clone) => [clone.slot, clone.reason])).toEqual([["iso", "The checkout contains changed or untracked files."]])
  expect(read.ignoredOnly).toBe(0)
  await expect(f.invoke("delete", { workerId: "iso" })).rejects.toThrow("Confirm deleting the Worker's record and its clone")
  await expect(f.invoke("delete", { workerId: "iso", confirmed: false })).rejects.toThrow("Confirm deleting the Worker's record and its clone")
  expect(await f.invoke("delete", { workerId: "iso", confirmed: true })).toEqual({ slot: "iso", sessionId: f.isolated.id })
})

const stalledRunner = () => {
  const reads: { argv: readonly string[]; signal: AbortSignal | undefined }[] = []
  let heard: () => void = () => {}
  const read = new Promise<void>((resolve) => { heard = resolve })
  const runner: ManagedCommandRunner = {
    run: (argv, options) => {
      if (argv.includes("status")) {
        reads.push({ argv, signal: options?.signal })
        heard()
      }
      return new Promise((_, reject) => {
        const cancel = () => reject(new Error(`${argv[0]} was cancelled.`))
        if (options?.signal?.aborted === true) cancel()
        options?.signal?.addEventListener("abort", cancel, { once: true })
      })
    },
  }
  return { runner, reads, read }
}
const loopWorld = async (runner: ManagedCommandRunner) => {
  const base = work()
  const f = await fixture({ ...base, execution: { ...base.execution, commands: () => runner } })
  const requests = requestTestKit({ stations: ["workers", "fixers"] })
  Object.assign(f.tend, { requests: requests.handle("workers") })
  const pass = (signal: AbortSignal) => f.station.loop!.run(f.tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), ...requests.props("workers"), fallback: null, signal })
  return { f, pass }
}

test("an aborted Workers pass ends promptly though a resting Worker's checkout read never answers: the read sees the abort and the log names the step", async () => {
  const stalled = stalledRunner()
  const { f, pass } = await loopWorld(stalled.runner)
  f.kit.rest(f.isolated.id)
  const stop = new AbortController()
  const lines = await logged(async () => {
    const running = pass(stop.signal)
    await stalled.read
    stop.abort(new Error("the workers loop pass has run for 10 minutes"))
    await running
  })
  expect(stalled.reads).toHaveLength(1)
  expect(stalled.reads[0]!.argv).toContain(f.clone)
  expect(stalled.reads[0]!.signal?.aborted).toBe(true)
  expect(lines).toContain("[workers] the Workers pass was stopped after 0s in reconciling Workers and reading resting Workers' checkouts.")
})

test("a Workers pass that is not aborted runs every step through to its board and logs no stop", async () => {
  const answering: ManagedCommandRunner = { run: async () => ({ exitCode: 0, stdout: "", stderr: "" }) }
  const { f, pass } = await loopWorld(answering)
  f.kit.rest(f.isolated.id)
  const lines = await logged(async () => { await pass(new AbortController().signal) })
  expect(f.draws.length).toBeGreaterThan(0)
  expect(lines.filter((line) => line.includes("the Workers pass was in"))).toEqual([])
})

test("a pass whose reconcile throws still fires a due timer: its owner is mailed and the timer moves to its next due time", async () => {
  const f = await fixture()
  const atWorkers = f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine }))
  await f.invoke("wakeAt", { name: "beat", at: "2026-10-02T12:20:00.000Z", everyMinutes: 30, description: "check the front" }, agentCaller(f.isolated.id), atWorkers)
  writeFileSync(join(defaultRosterRoot(environment, work().state.namespace("workers")), "cleanup.json"), "{ not json")
  await f.stationIo.clock.advance(21 * 60_000)
  await expect(requestPass(f, requestTestKit({ stations: ["workers"] }))).rejects.toThrow()
  expect(f.mail.filter((sent) => sent.id === f.isolated.id).some((sent) => sent.body.startsWith("[monitor beat]"))).toBe(true)
  expect(await f.invoke("listMonitors", {}, agentCaller(f.isolated.id), atWorkers)).toMatchObject({ monitors: [{ name: "beat", timer: { dueAt: "2026-10-02T12:50:00.000Z" } }] })
})
