import { stationIoFixture } from "../../testing/station-io";

import { testClock } from "../../../../../packages/protocol/src/test-clock"
import { afterEach, beforeEach, expect, test } from "bun:test"
import { chmodSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { stateRoot } from "./lib/private-state"
import type { ActionProps, Tend } from "tend"
import { conversationTestKit, requestTestKit, type RequestTestKit } from "tend/testing"

import { nodeStationId, workflowRecords } from "./workflows/workflow-record"
import { createWorkersStation, FOREIGN_WORKSPACE, MESSAGE_GONE, type WorkerRegion } from "./station"
import { EXAMPLE_REPOSITORIES, EXAMPLE_WORKFLOW_SETTINGS } from "../../example-settings"
import type { WorkerCard } from "./controller"
import { NO_WORKSPACE } from "./lib/desk-backend"
import { isVerifiedPlatform } from "./lib/file-authoring/rooted-read"
import { createWorkerRoster, defaultRosterRoot, type RosterEntry } from "./lib/worker-roster"
import { BACKGROUND_DONE_REFUSAL } from "./lib/worker-retirement"
import { createWorkersProfile, type WorkflowProfile } from "./lib/workflow-profile"
import { workersSettingsOf } from "./settings"
import { dayWorkerFeedRoot, readDayWorkerFeed } from "./lib/day-worker-feed"
import { toJsonPaint } from "../../../../../apps/daemon/src/sessions/tend-handle"
import { publicModelChoices } from "../../../../../apps/daemon/src/conversations/program-palette"
import { configureClone, databaseWritesOf } from "./lib/database-writes"
import { monorepo } from "./lib/database-adapters/monorepo"

const nativeTest = isVerifiedPlatform() ? test : test.skip

const garbage: string[] = []
afterEach(() => {
  for (const path of garbage.splice(0)) rmSync(path, { recursive: true, force: true })
})
const temp = (prefix: string): string => {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)))
  garbage.push(path)
  return path
}
const START = Date.parse("2026-10-02T12:00:00.000Z")
let environment: Readonly<Record<string, string>> = {}
beforeEach(() => { environment = { XDG_STATE_HOME: temp("tend-state-") } })
const noFetch = (async () => { throw new Error("The Workers suite makes no HTTP call.") }) as unknown as typeof fetch
const io = () => ({ ...stationIoFixture().io, environment })

const work = (): WorkflowProfile => createWorkersProfile(EXAMPLE_WORKFLOW_SETTINGS, stationIoFixture().io)
const noAgentChoice: ActionProps["agentChoice"] = { kind: "not-requested" }
const agentChoiceFor = (program: string): ActionProps["agentChoice"] => ({ kind: "available", choice: { program }, preview: {
  program: { id: program, label: program }, model: { kind: "unknown" }, effort: { kind: "unknown" },
} })

const fixture = async (profile: WorkflowProfile = work(), machine = "brian@dev.internal", sessionMachine = "brian@dev.internal") => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const stationIo = io()
  const station = createWorkersStation(profile, stationIo)
  const kit = conversationTestKit()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES })
  const draws: WorkerRegion[] = []
  const cards = new Map<string, WorkerCard>()
  const mail: { id: string; body: string; delivery: "queue" | "steer"; requestId?: string }[] = []
  const transcriptReads: unknown[] = []
  const send = async (input: { id: string; body: string; delivery: "queue" | "steer"; requestId?: string }) => {
    mail.push(input)
    await kit.sessions.send(input)
  }
  const tend = { draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: () => ({ retire: async () => {} }), sessions: { ...kit.sessions, send,
    draw: async (id: string, card: WorkerCard) => { cards.set(id, card) },
    transcript: async (input: unknown) => { transcriptReads.push(input); return { items: [] } },
  } } as unknown as Tend<WorkerRegion, WorkerCard>
  const spawn = (name: string) => kit.sessions.spawn({ displayName: name, conversation: {} })
  const isolated = await spawn("worker:iso · Fix the thing")
  const shared = await spawn("worker:shr · Read the thing")
  const foreign = await spawn("Dragged in")
  const unrostered = await spawn("Nobody's")
  const clone = temp("tend-clone-")
  const checkout = temp("tend-shared-")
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
    const ctx: ActionProps = { machine, id: "workers", title: "Workers", sessions, requests: [], asked: [], fallback: null, caller, agentChoice, ...(start === undefined ? {} : { start }) }
    const action = station.actions?.[name]
    if (action === undefined) throw new Error(`No action ${name}`)
    return Promise.resolve().then(() => action.run(tend, input as never, ctx))
  }
  const file = (sessionId: string, root: string, path = "a.ts") => ({ sessionId, machine: sessionMachine, root, path })
  return { station, stationIo, kit, draws, cards, mail, transcriptReads, invoke, file, isolated, shared, foreign, unrostered, clone, checkout, tend, roster, machine, sessionMachine }
}

test("a new folder keeps the profile's identity after a station reload", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, execution: { ...base.execution, newId: () => "folder-owned-id" } }
  const f = await fixture(profile)
  expect(await f.invoke("newFolder", { label: "Fixes" })).toEqual({ id: "folder-owned-id", label: "Fixes" })
  const reloaded = createWorkersStation(profile, io())
  const ctx: ActionProps = { machine: f.machine, id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null, caller: { kind: "user" }, agentChoice: noAgentChoice }
  expect(await reloaded.actions!.folders!.run(f.tend, {} as never, ctx)).toMatchObject({ folders: [{ id: "folder-owned-id", label: "Fixes" }] })
})

test("a monitor's returned identity names the persisted monitor", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, execution: { ...base.execution, newId: () => "monitor-owned-id" } }
  const f = await fixture(profile)
  const added = await f.invoke("addMonitor", { name: "ready", source: 'return { status: "ok", summary: "Ready" }', timeoutSeconds: 5, notify: "change" }, { kind: "agent", sessionId: f.isolated.id })
  expect(added).toMatchObject({ monitorId: "monitor-owned-id", name: "ready", first: { status: "ok", summary: "Ready" } })
  expect(await f.invoke("listMonitors", {}, { kind: "agent", sessionId: f.isolated.id })).toMatchObject({ monitors: [{ id: "monitor-owned-id", name: "ready" }] })
  await tidyPass(f, requestTestKit({ stations: ["workers"] }))
  expect(await f.invoke("listMonitors", {}, { kind: "agent", sessionId: f.isolated.id })).toMatchObject({ monitors: [{ id: "monitor-owned-id", runs: 2, last: { status: "ok", summary: "Ready" } }] })
})

test("a monitor refuses an unspecified deadline or notification policy without persisting it", async () => {
  const f = await fixture()
  const caller = { kind: "agent" as const, sessionId: f.isolated.id }
  const source = 'return { status: "ok", summary: "Ready" }'
  await expect(f.invoke("addMonitor", { name: "no-deadline", source, notify: "never" }, caller)).rejects.toThrow("timeoutSeconds")
  await expect(f.invoke("addMonitor", { name: "no-notify", source, timeoutSeconds: 5 }, caller)).rejects.toThrow("notify")
  expect(await f.invoke("listMonitors", {}, caller)).toMatchObject({ monitors: [] })
})

test("the five actions stand beside every Workers action that was there, with the desk's authority: four for the user, the cue for a station's agent", async () => {
  const { station } = await fixture()
  const actions = station.actions ?? {}
  for (const name of ["delegate", "inspect", "models", "logs", "cancel", "wait", "retry", "archive", "clearSettled", "stopTree"]) {
    expect(actions[name]).toBeDefined()
  }
  expect(["filesList", "filesRead", "filesSave", "filesComplete"].map((name) => actions[name]?.access)).toEqual(["user", "user", "user", "user"])
  expect(actions.filesReveal?.access).toBe("station")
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
  const ctx: ActionProps = { id: "workers", title: "Workers", machine: "local", sessions: [], requests: [], asked: [], fallback: null, caller: { kind: "user" }, agentChoice: noAgentChoice }
  const result = await station.actions!.models!.run(tend, { program: "claude-code" } as never, ctx)
  expect(result).toMatchObject({ status: "ok", sourceProgram: "claude-code", models: [{ id: "sonnet", value: "sonnet" }] })
  expect(calls).toEqual([{ stationId: "workers", program: "claude-code" }])
})

test("Workers discovers only the selected program's routes and admits an OpenCode Go start beside a live Pi conversation", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-models-") }
  const profile = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["brianjmeier/tend"] }), stationIoFixture().io)
  const station = createWorkersStation(profile, io())
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog })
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
    requests: [], asked: [], fallback: null, caller: { kind: "user" }, agentChoice: (program ?? station.machine.agent?.id) === undefined ? noAgentChoice : agentChoiceFor((program ?? station.machine.agent!.id)),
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
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, "workers"), catalog: profile.repositories.catalog })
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
    requests: [], asked: [], fallback: null, caller, agentChoice: start === undefined ? agentChoiceFor(station.machine.agent!.id) : agentChoiceFor(start.program), ...(start === undefined ? {} : { start }),
  })
  const invoke = (program: string, model: string, ctx = props({ kind: "agent", sessionId: parentId })) =>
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
  } as never, props({ kind: "agent", sessionId: parentId }))).rejects.toThrow('Workers does not offer the program "unknown"')
  const claudeCatalog = { id: "sess-claude-catalog", displayName: "Claude catalog", alive: true,
    conversation: { program: "claude-code", status: "idle", revision: 1, epoch: 1, pendingRequests: 0 } }
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "opus",
  } as never, { ...props({ kind: "agent", sessionId: parentId }), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unknown or disallowed configured model")
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "sonnet", thinkingLevel: "",
  } as never, { ...props({ kind: "agent", sessionId: parentId }), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unsupported thinking level")
  const policyChoice: ActionProps["agentChoice"] = { kind: "available", choice: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "medium" }, preview: {
    program: { id: "claude-code", label: "Claude Code" }, model: { kind: "named", value: "claude-opus-5-5", name: "Opus 5.5" }, effort: { kind: "named", name: "medium" },
  } }
  await expect(station.actions!.delegate!.run(tend, {
    role: "background", goal: "Review findings", program: "claude-code", model: "claude-opus-5-5",
  } as never, { ...props({ kind: "agent", sessionId: parentId }), sessions: [parent, claudeCatalog] as never }))
    .rejects.toThrow("Unknown or disallowed configured model")
  const noAgent: WorkflowProfile = { ...profile, execution: { ...profile.execution, machine: () => profile.execution.machine(false) } }
  const unavailable = createWorkersStation(noAgent, io())
  await expect(unavailable.actions!.delegate!.run(tend, {
    role: "background", goal: "Unavailable program", program: "claude-code",
  } as never, props({ kind: "agent", sessionId: parentId }))).rejects.toThrow('Workers does not offer the program "claude-code"')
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
  } as never, { ...props({ kind: "agent", sessionId: parentId }), sessions: [parent, claudeCatalog] as never }) as { slot: string }
  expect((await waitForLaunch(handed.slot)).recipe).toMatchObject({ program: "claude-code", model: "sonnet" })
  expect(catalogReads).toBe(1)
  flipCatalogAfterFirstRead = false

  const sparseProfile: WorkflowProfile = { ...profile, execution: { ...profile.execution, machine: () => ({ ...profile.execution.machine(), agents: [] }) } }
  const guided = createWorkersStation(sparseProfile, io())
  expect(guided.machine.agents?.map((program) => program.id)).toContain("claude-code")
  const guidedChild = await guided.actions!.delegate!.run(tend, {
    role: "background", goal: "Use the guided program", program: "claude-code", model: "sonnet",
  } as never, props({ kind: "agent", sessionId: parentId })) as { slot: string }
  expect((await waitForLaunch(guidedChild.slot)).recipe).toMatchObject({ program: "claude-code", model: "sonnet" })

  const selected = await station.actions!.delegate!.run(tend, { role: "frontline", goal: "User start wins", program: "codex" } as never,
    props({ kind: "user" }, { program: "pi" })) as { slot: string }
  expect((await roster.entries()).find((entry) => entry.slot === selected.slot)?.launch?.program).toBe("pi")
  await waitForLaunch(selected.slot)
  while (managed.size > 0) await Promise.allSettled([...managed])
})

test("the person's providers are switches: the example settings carry the tunnel verbs and the gcloud extension, a Workers with neither carries neither", () => {
  const on = createWorkersStation(work(), io())
  expect(on.actions).toHaveProperty("requestTunnel")
  expect(on.actions).toHaveProperty("releaseTunnel")
  expect(Object.keys(on.machine.agent?.files ?? {})).toContain("worker-gcloud-auth.ts")
  const off = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io), io())
  expect(off.actions).not.toHaveProperty("requestTunnel")
  expect(off.actions).not.toHaveProperty("releaseTunnel")
  expect(Object.keys(off.machine.agent?.files ?? {})).not.toContain("worker-gcloud-auth.ts")
})

test("the Pantry switch carries the database verbs, published to every station's lanes like delegate; off, Workers has none", () => {
  const on = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [], pantry: true }), stationIoFixture().io), io())
  expect(on.actions?.database).toMatchObject({ access: "all" })
  expect(on.actions?.releaseDatabase).toMatchObject({ access: "all" })
  expect(Object.keys(on.machine.agent?.skills ?? {})).toContain("worker-databases")
  expect(createWorkersStation(work(), io()).actions).not.toHaveProperty("database")
})

test("a database request refuses an unspecified mode before reaching Pantry", async () => {
  const base = work()
  const f = await fixture({ ...base, providers: { ...base.providers, pantry: true } })
  await f.roster.patch("iso", entry => ({ ...entry, workspace: { mode: "isolated", cwd: f.clone, repository: "monorepo", branch: "main" } }))
  const requests = requestTestKit({ stations: ["workers", "pantry"] })
  const boundary = requests.handle("workers")
  f.tend.requests = { ...boundary, open: async input => {
    await boundary.open(input)
    throw new Error("A database request reached Pantry without a chosen mode.")
  } }
  await expect(f.invoke("database", {}, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow("Choose shared or isolated")
  expect(requests.props("pantry").requests).toEqual([])
})

test("an unreadable PRs roster on a fresh Workers activation preserves its active lease and env until authority recovers", async () => {
  const base = work()
  const profile: WorkflowProfile = { ...base, providers: { ...base.providers, pantry: true } }
  const f = await fixture(profile)
  const clone = temp("tend-prs-database-")
  const root = defaultRosterRoot(environment, profile.state.namespace("prs"))
  const prs = createWorkerRoster({ root, catalog: profile.repositories.catalog })
  await prs.mutate(() => ({ entries: [{
    slot: "review", sessionId: "reviewer", role: "background", origin: { kind: "user" }, supervisor: null, root: "review", goal: "Review it",
    workspace: { mode: "isolated", cwd: clone, repository: "monorepo", branch: "main" }, createdAt: new Date(START).toISOString(),
  }], result: undefined }))
  writeFileSync(join(clone, ".env"), "OTHER=1\n")
  const writes = databaseWritesOf(profile, environment)
  await configureClone(writes, "reviewer", clone, monorepo, "a", { apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, f.stationIo.clock.now, f.stationIo.newId)
  const leased = readFileSync(join(clone, ".env"), "utf8")
  const requests = requestTestKit({ stations: ["workers", "pantry"], now: () => new Date(START).toISOString() })
  chmodSync(join(root, "roster.json"), 0o000)
  try {
    await expect(createWorkerRoster({ root, catalog: profile.repositories.catalog }).entries()).rejects.toThrow("EACCES")
    await tidyPass(f, requests, createWorkersStation(profile, io()))
    expect(await writes.of(clone)).toMatchObject({ lease: "a", isLeased: true })
    expect(readFileSync(join(clone, ".env"), "utf8")).toBe(leased)
    expect(requests.props("pantry").requests).toEqual([])
  } finally {
    chmodSync(join(root, "roster.json"), 0o600)
  }
  await tidyPass(f, requests, createWorkersStation(profile, io()))
  expect(await writes.of(clone)).toMatchObject({ lease: "a", isLeased: true })
  expect(requests.props("pantry").requests).toContainEqual(expect.objectContaining({ kind: "renew", input: { holders: [f.isolated.id, f.shared.id, "reviewer"] } }))
  await prs.patch("review", (entry) => ({ ...entry, archived: true }))
  await tidyPass(f, requests, createWorkersStation(profile, io()))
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
  await configureClone(writes, f.isolated.id, f.clone, monorepo, "a", { apiUrl: "http://a", dbUrl: "postgresql://a", anonKey: "a", serviceRoleKey: "a" }, f.stationIo.clock.now, f.stationIo.newId)
  chmodSync(join(f.clone, ".env"), 0o400)
  f.tend.requests = requests.handle("workers")
  await f.invoke("releaseDatabase", {}, { kind: "agent", sessionId: f.isolated.id })
  await tidyPass(f, requests)
  await tidyPass(f, requests)
  const failed = (await writes.list())[0]!
  expect(failed).toMatchObject({ failures: 3, isLeased: false })
  const warning = `needs you: its clone's .env would not go back after Pantry (${failed.failure})`
  expect(f.cards.get(f.isolated.id)).toEqual({ title: "frontline worker", tone: "active", chips: ["tend", "main", warning] })
  await tidyPass(f, requests, createWorkersStation(profile, io()))
  expect(f.cards.get(f.isolated.id)?.chips).toContain(warning)
  chmodSync(join(f.clone, ".env"), 0o600)
  await tidyPass(f, requests, createWorkersStation(profile, io()))
  expect(await writes.list()).toEqual([])
  expect(f.cards.get(f.isolated.id)).toEqual({ title: "frontline worker", tone: "active", chips: ["tend", "main"] })
})

test("a fresh install's Workers draws: with the shipped settings (no login, no repository) its region omits both rather than carrying undefined, so the daemon paints it (LD-09)", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const fresh = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io), io())
  const kit = conversationTestKit()
  const draws: WorkerRegion[] = []
  const tend = { draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: () => Promise.resolve(), sessions: kit.sessions } as unknown as Tend<WorkerRegion, WorkerCard>
  await fresh.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null })
  const drawn = draws.at(-1)!
  expect(drawn).not.toHaveProperty("login")
  expect(drawn).not.toHaveProperty("defaultRepository")
  expect(drawn).toMatchObject({ workers: [], repositories: [], machine: "local" })
  expect(toJsonPaint(drawn, "draw")).toEqual(JSON.parse(JSON.stringify(drawn)))
  const configured = createWorkersStation(createWorkersProfile(workersSettingsOf({ machine: "local", repositories: ["brian/tend"], login: "brian" }), stationIoFixture().io), io())
  await configured.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], requests: [], asked: [], fallback: null })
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

test("a granted double can answer a visible select dialog but never a permission or secret", async () => {
  const f = await fixture()
  expect(f.station.actions?.answer).toMatchObject({ access: "user", delegable: true, grantResource: "sessionId" })
  const caller = { kind: "agent" as const, sessionId: "double-session" }
  const withAsk = (requestId: string, kind: "select" | "permission" | "secret") => f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine,
    ...(session.id === f.isolated.id ? { conversation: { ...session.conversation!, ask: { requestId, kind } } } : {}),
  }))
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: "safe-select", answer: { kind: "choice", value: "small" } }, caller, withAsk("safe-select", "select"))
  expect(f.kit.get(f.isolated.id).responses.at(-1)).toEqual({ requestId: "safe-select", answer: { kind: "choice", value: "small" } })
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "allow", answer: { kind: "choice", value: "Allow" } }, caller, withAsk("allow", "permission"))).rejects.toThrow("Only the person")
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: "code", answer: { kind: "text", text: "secret" } }, caller, withAsk("code", "secret"))).rejects.toThrow("Only the person")
  expect(f.kit.get(f.isolated.id).responses).toHaveLength(1)
})

test("a granted double reads only the named Worker's bounded transcript pages", async () => {
  const f = await fixture()
  const caller = { kind: "agent" as const, sessionId: "double-session" }
  expect(await f.invoke("readWorkerTranscript", { workerId: f.isolated.id }, caller)).toMatchObject({ items: [], ask: null })
  await f.invoke("readWorkerTranscript", { workerId: f.isolated.id, read: "older", cursor: "page-one" }, caller)
  expect(f.transcriptReads).toEqual([{ id: f.isolated.id }, { id: f.isolated.id, read: "older", cursor: "page-one" }])
  await expect(f.invoke("readWorkerTranscript", { workerId: f.isolated.id, read: "older" }, caller)).rejects.toThrow("needs its cursor")
  await expect(f.invoke("readWorkerTranscript", { workerId: "outside", read: "recent" }, caller)).rejects.toThrow("not on Workers' board")
  await expect(f.invoke("readWorkerTranscript", { workerId: f.unrostered.id }, caller)).rejects.toThrow("not on Workers' board")
  expect(f.transcriptReads).toHaveLength(2)
})

test("a granted double's reply reaches the Worker exactly as the person's own prompt, once per claim and words", async () => {
  const f = await fixture()
  const claimId = `double-claim-${"a".repeat(64)}`
  const input = { workerId: f.isolated.id, claimId, text: "Keep the existing name." }
  await f.invoke("replyToWorker", input, { kind: "agent", sessionId: "double-session" })
  expect(f.kit.get(f.isolated.id).prompts).toEqual([{ message: "Keep the existing name.", delivery: "queue", recall: null }])
  expect(f.mail).toEqual([])
  await f.invoke("replyToWorker", input, { kind: "agent", sessionId: "double-session" })
  expect(f.kit.get(f.isolated.id).prompts).toHaveLength(1)
  await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Keep the existing name." })
  expect(f.kit.get(f.isolated.id).prompts).toEqual([{ message: "Keep the existing name.", delivery: "queue", recall: null }, { message: "Keep the existing name.", delivery: "queue", recall: "Keep the existing name." }])
  await expect(f.invoke("replyToWorker", { ...input, claimId: `double-claim-${"b".repeat(64)}`, text: "Default.", expectedInputRevision: 7 }, { kind: "agent", sessionId: "double-session" })).rejects.toThrow("input revision changed")
})

test("a double's retry is recognised by the daemon, not by the Workers instance that sent it", async () => {
  const f = await fixture()
  const input = { workerId: f.isolated.id, claimId: `double-claim-${"a".repeat(64)}`, text: "Keep the existing name." }
  await f.invoke("replyToWorker", input, { kind: "agent", sessionId: "double-session" })
  const reloaded = createWorkersStation(work(), io())
  const ctx: ActionProps = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map(session => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, caller: { kind: "agent", sessionId: "double-session" }, agentChoice: noAgentChoice }
  await reloaded.actions!.replyToWorker!.run(f.tend, input as never, ctx)
  expect(f.kit.get(f.isolated.id).prompts).toEqual([{ message: "Keep the existing name.", delivery: "queue", recall: null }])
  await expect(f.invoke("replyToWorker", { ...input, text: "Rename it." }, { kind: "agent", sessionId: "double-session" })).rejects.toThrow("changed on retry")
})

test("a double's timed default reaches a Worker still at the revision it named, a resting one revived for it by the double alone", async () => {
  const f = await fixture()
  const double = { kind: "agent", sessionId: "double-session" } as const
  const revision = () => f.kit.props().find(session => session.id === f.isolated.id)!.inputRevision
  await f.invoke("replyToWorker", { workerId: f.isolated.id, claimId: `double-claim-${"a".repeat(64)}`, text: "Default.", expectedInputRevision: revision() }, double)
  f.kit.rest(f.isolated.id)
  await f.invoke("replyToWorker", { workerId: f.isolated.id, claimId: `double-claim-${"b".repeat(64)}`, text: "Default again.", expectedInputRevision: revision() }, double)
  expect(f.kit.get(f.isolated.id).revives).toBe(1)
  expect(f.kit.get(f.isolated.id).prompts).toEqual([{ message: "Default.", delivery: "queue", recall: null }, { message: "Default again.", delivery: "queue", recall: null }])
})

test("a double's timed default to a resting Worker whose input moved since the double read it is refused at the revive: the Worker is not woken and hears nothing", async () => {
  const f = await fixture()
  const double = { kind: "agent", sessionId: "double-session" } as const
  const revision = () => f.kit.props().find(session => session.id === f.isolated.id)!.inputRevision
  const read = revision()
  await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "I'll take it from here." })
  f.kit.rest(f.isolated.id)
  const revives = f.kit.get(f.isolated.id).revives
  await expect(f.invoke("replyToWorker", { workerId: f.isolated.id, claimId: `double-claim-${"c".repeat(64)}`, text: "Default.", expectedInputRevision: read }, double)).rejects.toThrow("input revision changed")
  expect(f.kit.get(f.isolated.id).revives).toBe(revives)
  expect(f.kit.get(f.isolated.id).prompts).toEqual([{ message: "I'll take it from here.", delivery: "queue", recall: "I'll take it from here." }])
})

test("the person and a granted double can each reply to one Worker", async () => {
  const f = await fixture()
  const claimId = `double-claim-${"a".repeat(64)}`
  const input = { workerId: f.isolated.id, claimId, text: "Keep the existing name." }
  await f.invoke("replyToWorker", input, { kind: "agent", sessionId: "double-session" })
  await expect(f.invoke("replyToWorker", { ...input, workerId: f.unrostered.id }, { kind: "agent", sessionId: "double-session" })).rejects.toThrow("not on Workers' board")
  await expect(f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Another option" }, { kind: "agent", sessionId: "double-session" })).rejects.toThrow("needs one claim")
  await f.invoke("replyToWorker", { workerId: f.isolated.id, text: "Let's discuss it." })
  expect(f.kit.get(f.isolated.id).prompts.at(-1)).toMatchObject({ message: "Let's discuss it." })
  expect(f.mail).toHaveLength(0)
  f.kit.rest(f.shared.id)
  await f.invoke("replyToWorker", { workerId: f.shared.id, text: "One more thing." }, { kind: "user" }, f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })))
  expect(f.kit.get(f.shared.id).revives).toBe(1)
  expect(f.kit.get(f.shared.id).prompts.at(-1)).toMatchObject({ message: "One more thing." })
})

test("a standing ask is visible to either audience and the double's permitted answer clears it for both", async () => {
  const f = await fixture()
  const elsewhere = (await f.invoke("ask", { to: { kind: "slack", channel: "#product", thread: "1.2" }, question: "Has the reviewer replied?" }, { kind: "agent", sessionId: f.isolated.id })) as { id: string }
  const asked = (await f.invoke("ask", { to: { kind: "you" }, question: "Which small fix next?", kind: "select", options: ["A", "B"] }, { kind: "agent", sessionId: f.isolated.id })) as { id: string }
  const read = (caller: ActionProps["caller"]) => f.invoke("readWorkerTranscript", { workerId: f.isolated.id }, caller)
  expect(await read({ kind: "user" })).toMatchObject({ ask: { id: asked.id, question: "Which small fix next?" } })
  expect(await read({ kind: "agent", sessionId: "double-session" })).toMatchObject({ ask: { id: asked.id, question: "Which small fix next?" } })
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: asked.id, answer: { kind: "choice", value: "A" } }, { kind: "agent", sessionId: "double-session" })
  expect(await read({ kind: "user" })).toMatchObject({ ask: { id: elsewhere.id, question: "Has the reviewer replied?" } })
  expect(f.mail.at(-1)?.body).toContain("Answer: A")
})

test("a Worker asks Brian (lib/asks): the ask stands on its row; the row's answer settles it, mails the Worker, and pi's dialog is untouched", async () => {
  const f = await fixture()
  expect(f.station.actions?.ask?.access).toBe("all")
  const asked = (await f.invoke("ask", { to: { kind: "you" }, question: "Split the migration into two PRs?", kind: "confirm" }, { kind: "agent", sessionId: f.isolated.id })) as { id: string; words: string }
  expect(asked.words).toContain("End your turn")
  const drawn = f.draws.at(-1)!
  expect(drawn.asks).toMatchObject([{ id: asked.id, from: { kind: "session", id: f.isolated.id }, to: { kind: "you" }, kind: "confirm", answer: null }])
  await f.invoke("answer", { sessionId: f.isolated.id, requestId: asked.id, answer: { kind: "choice", value: "Yes" } })
  expect(f.mail).toMatchObject([{ id: f.isolated.id, body: `Your ask ${asked.id} — "Split the migration into two PRs?"\nAnswer: Yes` }])
  expect(f.kit.get(f.isolated.id).responses).toEqual([])
  expect(f.draws.at(-1)!.asks).toEqual([])
  await expect(f.invoke("answer", { sessionId: f.isolated.id, requestId: asked.id, answer: { kind: "choice", value: "No" } })).rejects.toThrow("already answered: Yes")
  await expect(f.invoke("ask", { to: { kind: "ticket", id: "THE-1" }, question: "?" }, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow("Workers delivers no ask to a ticket")
})


nativeTest("rootFor answers from the roster: an isolated Worker's clone, a shared Worker's checkout; foreign and unrostered sessions are refused with their own words", async () => {
  const f = await fixture()
  const listed = (await f.invoke("filesList", { sessionId: f.isolated.id, root: "worker:iso", path: "" })) as { entries: { name: string }[] }
  expect(listed.entries.map((entry) => entry.name)).toEqual(["a.ts"])
  expect(((await f.invoke("filesRead", f.file(f.isolated.id, "worker:iso"))) as { text: string }).text).toBe("iso\n")
  expect(((await f.invoke("filesRead", f.file(f.shared.id, "worker:shr"))) as { text: string }).text).toBe("shr\n")
  await expect(f.invoke("filesRead", f.file(f.isolated.id, "worker:shr"))).rejects.toThrow("not this session’s")
  await expect(f.invoke("filesRead", f.file(f.foreign.id, "worker:frn"))).rejects.toThrow(FOREIGN_WORKSPACE)
  await expect(f.invoke("filesRead", f.file(f.unrostered.id, "worker:none"))).rejects.toThrow(NO_WORKSPACE)
  await expect(f.invoke("filesList", { sessionId: "sess-nowhere", root: "worker:iso", path: "" })).rejects.toThrow("not on this station’s board")
})

nativeTest("a save lands at the expected revision and conflicts at a stale one; completion is off with the reason where nothing serves it", async () => {
  const f = await fixture()
  const source = (await f.invoke("filesRead", f.file(f.isolated.id, "worker:iso"))) as { revision: string }
  expect(await f.invoke("filesSave", { ...f.file(f.isolated.id, "worker:iso"), expectedRevision: source.revision, text: "edited\n" })).toMatchObject({ kind: "saved" })
  expect(readFileSync(join(f.clone, "a.ts"), "utf8")).toBe("edited\n")
  const stale = await f.invoke("filesSave", { ...f.file(f.isolated.id, "worker:iso"), expectedRevision: source.revision, text: "again\n" })
  expect(stale).toMatchObject({ kind: "conflict", saved: { text: "edited\n" } })
  expect(readFileSync(join(f.clone, "a.ts"), "utf8")).toBe("edited\n")
  await expect(f.invoke("filesComplete", { ...f.file(f.isolated.id, "worker:iso"), editorId: "e", version: 1, text: "edited\n", line: 1, column: 0 })).rejects.toThrow("completion is off")
})

nativeTest("filesReveal is the Worker's own cue: the user is refused, an agent cues only itself, and the cue and the files entries ride the next draw", async () => {
  const f = await fixture()
  await expect(f.invoke("filesReveal", { path: "a.ts" })).rejects.toThrow("agent")
  const cue = (await f.invoke("filesReveal", { path: "a.ts", note: "start here", startLine: 1, startColumn: 0, endLine: 1, endColumn: 3 }, { kind: "agent", sessionId: f.isolated.id })) as { sessionId: string; at: string }
  expect(cue.sessionId).toBe(f.isolated.id)
  const drawn = f.draws.at(-1)!
  expect(drawn.reveal?.[f.isolated.id]).toMatchObject({ root: "worker:iso", path: "a.ts", by: "agent", note: "start here" })
  expect(drawn.reveal?.[f.shared.id]).toBeUndefined()
  expect(drawn.files?.[f.isolated.id]).toMatchObject({ root: "worker:iso", label: "tend · main", lsp: { kind: "off" } })
  expect(drawn.files?.[f.shared.id]).toMatchObject({ root: "worker:shr", label: `${f.checkout.slice(f.checkout.lastIndexOf("/") + 1)} · shared` })
  expect(drawn.files?.[f.foreign.id]).toBeUndefined()
  expect(drawn.files?.[f.unrostered.id]).toBeUndefined()
  expect(drawn.workers.map((worker) => worker.slot)).toEqual(["iso", "shr", "frn"])
  await expect(f.invoke("filesReveal", { path: "a.ts" }, { kind: "agent", sessionId: f.foreign.id })).rejects.toThrow(FOREIGN_WORKSPACE)
  await expect(f.invoke("filesReveal", { path: "a.ts" }, { kind: "agent", sessionId: f.unrostered.id })).rejects.toThrow(NO_WORKSPACE)
  await expect(f.invoke("filesReveal", { root: "worker:shr", path: "a.ts" }, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow("not this session’s")
})

nativeTest("the authority is the canonical hosting machine: an SSH alias accepts its resolved sessions and refuses historical local sessions", async () => {
  const f = await fixture(work(), "brian@dev.internal", "local")
  expect(f.station.machine.transport).toBe("ssh")
  await expect(f.invoke("filesRead", f.file(f.isolated.id, "worker:iso"))).rejects.toThrow("does not match this station’s machine (brian@dev.internal)")
  const resolved = await fixture(work(), "brian@dev.internal", "brian@dev.internal")
  expect(resolved.station.machine).toMatchObject({ transport: "ssh", host: "dev-example" })
  expect(await resolved.invoke("filesRead", resolved.file(resolved.isolated.id, "worker:iso"))).toMatchObject({ text: "iso\n" })
})


nativeTest("a Worker says it is done: only its own session may say so, the roster keeps the word and the PR, and the draw carries it on the Worker", async () => {
  const f = await fixture()
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES })
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up." })).rejects.toThrow("Worker")
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up.", pr: 0 }, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow("pull request")
  await expect(f.invoke("done", { summary: "Pushed the fix; PR is up." }, { kind: "agent", sessionId: f.unrostered.id })).rejects.toThrow("not a Worker")
  const said = (await f.invoke("done", { summary: "Pushed the fix; PR is up.", pr: 42 }, { kind: "agent", sessionId: f.isolated.id })) as { message: string }
  expect(said.message).toContain("End your turn")
  const entry = (await roster.entries()).find((candidate) => candidate.slot === "iso")!
  expect(entry.done).toMatchObject({ summary: "Pushed the fix; PR is up.", pr: 42 })
  const drawn = f.draws.at(-1)!
  expect(drawn.workers.find((worker) => worker.slot === "iso")?.done).toMatchObject({ summary: "Pushed the fix; PR is up.", pr: 42 })
  await f.invoke("done", { summary: "Nothing to push after all." }, { kind: "agent", sessionId: f.isolated.id })
  expect((await roster.entries()).find((candidate) => candidate.slot === "iso")!.done).toMatchObject({ summary: "Nothing to push after all.", pr: null })
  expect(f.draws.at(-1)!.workers.find((worker) => worker.slot === "iso")?.done).toMatchObject({ summary: "Nothing to push after all.", pr: null })
})

test("a background Worker is refused done: its word goes to its supervisor as mail", async () => {
  const f = await fixture()
  const lane = await f.kit.sessions.spawn({ displayName: "worker:lane · Fix it", conversation: {} })
  await f.roster.mutate((entries) => ({
    entries: [
      ...entries,
      { slot: "lane", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: "Fix it.", sessionId: lane.id, workspace: { mode: "isolated", cwd: "/nowhere/lane", repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" },
    ],
    result: undefined,
  }))
  await expect(f.invoke("done", { summary: "Fixed.", pr: 7 }, { kind: "agent", sessionId: lane.id })).rejects.toThrow(BACKGROUND_DONE_REFUSAL)
  expect((await f.roster.entries()).find((entry) => entry.slot === "lane")!.done).toBeUndefined()
})

test("a builder the Backlog asked for through Workers' requests is launched by the loop as this station's own — a frontline Worker of the Backlog's, wearing the ticket ref — and the request is answered with its slot", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["backlog", "workers"] })
  const ref = { kind: "ticket", id: "THE-1", url: "https://linear.app/the/issue/THE-1", target: { station: "backlog", desk: "THE-1" } }
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Build ticket THE-1: the thing.\nThe plan is the last spec comment.", refs: [ref], workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" } }, id: "start-the-1-a" })
  await requests.handle("backlog").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Nowhere", refs: [], workspace: { mode: "isolated", repository: "nowhere", branch: "brian/the-2" } }, id: "start-the-2-a" })
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null })
  await f.station.loop!.run(tend, ctx())
  const asked = (id: string) => requests.props("backlog").asked.find((request) => request.id === id)!
  const settled = asked("start-the-1-a")
  expect(settled.outcome.state).toBe("settled")
  const { slot } = (settled.outcome as { result: { slot: string } }).result
  expect(typeof slot).toBe("string")
  expect((settled.outcome as { result: unknown }).result).toEqual({ slot })
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES })
  expect((await roster.entries()).find((entry) => entry.slot === slot)).toMatchObject({
    role: "frontline", origin: { kind: "station", stationId: "backlog", goal: "Build ticket THE-1: the thing." }, supervisor: null,
    launch: { workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" }, refs: [ref] },
  })
  expect(asked("start-the-2-a").outcome).toMatchObject({ state: "refused", refusal: "The repository is not managed here: nowhere." })
  await f.station.loop!.run(tend, ctx())
  expect((await roster.entries()).filter((entry) => entry.origin.kind === "station")).toHaveLength(1)
})

test("a request naming a program Workers does not offer is refused instead of using its default", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "delegate", id: "night-routed", input: {
    role: "frontline", goal: "Spec THE-1", refs: [], workspace: { mode: "isolated", repository: "monorepo", branch: "brian/the-1" }, program: "nowhere", model: "fable", thinkingLevel: "medium",
  } })
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await f.station.loop!.run(tend, { machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null })
  expect(requests.props("day").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: expect.stringContaining('Workers does not offer the program "nowhere".') })
  expect((await f.roster.entries()).filter((entry) => entry.origin.kind === "station")).toHaveLength(0)
})

test("a Day request for a conversation-only Worker is admitted with no configured repository", async () => {
  environment = { ...environment, XDG_STATE_HOME: temp("tend-state-") }
  const profile = createWorkersProfile(workersSettingsOf({ machine: "local", repositories: [] }), stationIoFixture().io)
  const workers = createWorkersStation(profile, io())
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "delegate", id: "start-talk", input: {
    role: "frontline", goal: "Talk through the plan", refs: [], workspace: { mode: "conversation" },
  } })
  const kit = conversationTestKit()
  const tend = { draw: async () => {}, manage: () => Promise.resolve(), sessions: kit.sessions, requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await workers.loop!.run(tend, { machine: "local", id: "workers", title: "Workers", sessions: [], ...requests.props("workers"), fallback: null })
  const outcome = requests.props("day").asked[0]!.outcome
  expect(outcome.state).toBe("settled")
  const slot = (outcome as { result: { slot: string } }).result.slot
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, profile.state.namespace("workers")), catalog: profile.repositories.catalog })
  expect((await roster.entries()).find((entry) => entry.slot === slot)?.launch?.workspace).toEqual({ mode: "conversation" })
})

test("a delegate request Workers admitted but never answered — the process dropped before the answer reached the daemon — is answered on the next activation's loop with the slot it already started, never a second Worker (WC-13)", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "delegate", input: { role: "frontline", goal: "Work the block: Wire the cut.", refs: [], workspace: { mode: "isolated", repository: "monorepo", branch: "main" } }, id: "start-b-wire-a" })
  const tendWith = (verbs: ReturnType<RequestTestKit["handle"]>) => ({ draw: async () => {}, manage: () => Promise.resolve(), sessions: f.tend.sessions, requests: verbs }) as unknown as Tend<WorkerRegion, WorkerCard>
  const ctx = () => ({ machine: "brian@dev.internal", id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: "brian@dev.internal" })), ...requests.props("workers"), fallback: null })
  const dropped = { ...requests.handle("workers"), settle: async () => { throw new Error("The daemon is gone.") } }
  await f.station.loop!.run(tendWith(dropped), ctx())
  expect(requests.props("workers").requests.map((request) => request.id)).toEqual(["start-b-wire-a"])
  const roster = createWorkerRoster({ root: defaultRosterRoot(environment, work().state.namespace("workers")), catalog: EXAMPLE_REPOSITORIES })
  const admitted = (await roster.entries()).filter((entry) => entry.origin.kind === "station")
  expect(admitted.map((entry) => entry.requestId)).toEqual(["start-b-wire-a"])
  await createWorkersStation(work(), io()).loop!.run(tendWith(requests.handle("workers")), ctx())
  expect(requests.props("day").asked[0]!.outcome).toMatchObject({ state: "settled", result: { slot: admitted[0]!.slot } })
  expect((await roster.entries()).filter((entry) => entry.origin.kind === "station").map((entry) => [entry.slot, entry.requestId])).toEqual([[admitted[0]!.slot, "start-b-wire-a"]])
})

test("a Worker that hands its PR to babysitting wears the PR from then on: `#212` with its page and PRs' desk, beside what it already wore; the verb tells it the PR is a draft PRs marks ready, never itself (WC-05)", async () => {
  const f = await fixture()
  expect(f.station.actions?.babysit?.description).toContain("After opening your own PR as a draft")
  expect(f.station.actions?.babysit?.description).toContain("The PR stays a draft: PRs' self-review lane reviews it and marks it ready — never run `gh pr ready` or mark it ready yourself.")
  expect(f.station.actions?.done?.description).toContain("opened as a draft; PRs marks it ready after its self-review, never you")
  await f.kit.sessions.rename(f.isolated.id, { displayName: "worker:iso · Fix the thing", refs: [{ kind: "ticket", id: "THE-1" }] })
  await expect(f.invoke("babysit", { pr: 212 }, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow()
  expect(f.kit.get(f.isolated.id).refs ?? []).toEqual([{ kind: "ticket", id: "THE-1" }])
})

const standingInANode = async (f: Awaited<ReturnType<typeof fixture>>) => {
  const sub = await f.kit.sessions.spawn({ displayName: "worker:sub · Review it", conversation: {} })
  await f.roster.mutate((entries) => ({
    entries: [...entries, { slot: "sub", role: "background", origin: { kind: "session", sessionId: f.isolated.id }, supervisor: f.isolated.id, root: "iso", goal: "review it", sessionId: sub.id, workspace: { mode: "isolated", cwd: temp("tend-clone-"), repository: "tend", branch: "main" }, createdAt: "2026-09-09T00:00:00.000Z" }],
    result: undefined,
  }))
  await workflowRecords({ root: stateRoot(environment, "workflows") }).write({
    owner: f.isolated.id, board: "plan",
    nodes: [{ id: "review", title: "Review", shape: "b1", prompt: "Review it.", stays: [{ session: sub.id, enteredAt: "2026-09-30T10:00:00.000Z" }] }],
    edges: [],
  })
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
    const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null }
    await f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
    archived.push(id)
  }
  return { sub, held, archived }
}

test("archiving a Worker whose sub-Worker stands in one of its workflow's nodes: the sub-Worker comes home before its node is released, the hook's cascade takes it too, and the workflow record goes", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  const outcome = await f.invoke("archive", { by: "sessionId", id: f.isolated.id }) as { slot: string }
  expect(outcome.slot).toBe("iso")
  expect(held.get(sub.id)).toBe("workers")
  expect(archived.sort()).toEqual([sub.id, f.isolated.id].sort())
  expect((await f.roster.entries()).filter((entry) => entry.archived === true).map((entry) => entry.slot).sort()).toEqual(["iso", "sub"])
  expect(await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id)).toBeNull()
})

test("the removal hook brings the sub-Workers standing in a Worker's workflow home when the Worker is archived from outside Workers, so its cascade takes them too", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  await f.tend.sessions.archive(f.isolated.id)
  expect(held.get(sub.id)).toBe("workers")
  expect(archived.sort()).toEqual([sub.id, f.isolated.id].sort())
  expect(await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id)).toBeNull()
})

test("archiving a sub-Worker that stands in a workflow node archives it where it stands — Workers reaches the stations it hosts — and Workers' hook closes its stay", async () => {
  const f = await fixture()
  const { sub, held, archived } = await standingInANode(f)
  const outcome = await f.invoke("archive", { by: "sessionId", id: sub.id }) as { slot: string }
  expect(outcome.slot).toBe("sub")
  expect(held.get(sub.id)).toBe(nodeStationId(f.isolated.id, "review"))
  expect(archived).toEqual([sub.id])
  expect((await workflowRecords({ root: stateRoot(environment, "workflows") }).read(f.isolated.id))?.nodes[0]?.stays[0]).toMatchObject({ session: sub.id, outcome: "archived" })
})


test("message: the retired action refuses for one alpha, saying what replaced it, and sends nothing", async () => {
  const f = await fixture()
  expect(f.station.actions?.message?.access).toBe("station")
  expect(f.station.actions?.message?.description).toBe(MESSAGE_GONE)
  const sub = await f.kit.sessions.spawn({ displayName: "worker:sub · Review it", conversation: {} })
  for (const input of [{ to: sub.id, body: "Findings.", delivery: "queue" }, { to: sub.id, body: "Stop.", delivery: "steer" }, {}]) {
    await expect(f.invoke("message", input, { kind: "agent", sessionId: f.isolated.id })).rejects.toThrow(MESSAGE_GONE)
  }
  await expect(f.invoke("message", { to: sub.id, body: "From Brian.", delivery: "queue" })).rejects.toThrow(MESSAGE_GONE)
  expect(MESSAGE_GONE).toContain("sessions.send { id, body, delivery }")
  expect(f.mail).toEqual([])
  expect(f.kit.get(sub.id).prompts).toEqual([])
})

test("Workers declares mail relations: a background Worker's mail to its supervisor is a report, the supervisor's to it a delegation", async () => {
  const f = await fixture()
  const boss = await f.kit.sessions.spawn({ displayName: "worker:boss · Build it", conversation: {} })
  const reporter = await f.kit.sessions.spawn({ displayName: "worker:sub · Fix it", conversation: {} })
  const isolated = (cwd: string): RosterEntry["workspace"] => ({ mode: "isolated", cwd, repository: "tend", branch: "main" })
  await f.roster.mutate((entries) => ({
    entries: [
      ...entries,
      { slot: "boss", role: "frontline", origin: { kind: "user" }, supervisor: null, root: "boss", goal: "Build it.", sessionId: boss.id, workspace: isolated("/nowhere/boss"), createdAt: "2026-09-09T00:00:00.000Z" },
      { slot: "rep", role: "background", origin: { kind: "session", sessionId: boss.id }, supervisor: boss.id, root: "boss", goal: "Fix it.", sessionId: reporter.id, workspace: isolated("/nowhere/rep"), createdAt: "2026-09-09T00:00:00.000Z" },
    ],
    result: undefined,
  }))
  const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null }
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
  expect(lane.details).toMatchObject({ program: "codex", account: "own", model: { modelId: "gpt-policy" }, thinkingLevel: "high" })
  const recipe = (await f.roster.entries()).find(entry => entry.slot === slot)?.recipe
  expect(recipe).toMatchObject({ program: "codex", account: "own", model: "gpt-policy", thinkingLevel: "high" })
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
  expect(lane.displayName).toBe(`worker:${answer.slot} · New worker`)
  expect(lane.details.prompt).toBeUndefined()
  const drawn = f.draws.at(-1)!
  expect(drawn.workers.some((worker) => worker.slot === answer.slot)).toBe(false)
  expect(drawn.drafts).toEqual([{ slot: answer.slot, workspace: { mode: "conversation" }, launchPreview: {
    program: { id: "pi", label: "pi" }, model: { kind: "unknown" }, effort: { kind: "unknown" },
  } }])
  expect(await f.invoke("prestart", { requestId: "draft-1", workspace: { mode: "conversation" } })).toMatchObject({ slot: answer.slot })

  await f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the focus ring" })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.displayName).toBe(`worker:${answer.slot} · Fix the focus ring`)
  expect(lane.prompts).toEqual([{ message: "Fix the focus ring", delivery: "queue", recall: "Fix the focus ring" }])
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
  await expect(f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the flaky test" })).rejects.toThrow("The Worker could not receive the message.")
  expect(lane.unlisted).toBe(true)
  expect(lane.displayName).toBe(`worker:${slot} · New worker`)
  expect((await f.roster.entries()).find((entry) => entry.slot === slot)?.provisional).toBe(true)
  Object.assign(f.tend.sessions, { prompt })
  await f.invoke("replyToWorker", { workerId: lane.id, text: "Fix the flaky test" })
  expect(lane.unlisted).toBeUndefined()
  expect(lane.prompts).toEqual([{ message: "Fix the flaky test", delivery: "queue", recall: "Fix the flaky test" }])
})

test("a first-message refusal still lets the person discard the draft", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-discard-after-refusal", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  Object.assign(f.tend.sessions, { prompt: async () => { throw new Error("The Worker could not receive the message.") } })
  await expect(f.invoke("replyToWorker", { workerId: lane.id, text: "Try this" })).rejects.toThrow("The Worker could not receive the message.")
  await f.invoke("discardDraft", { slot })
  expect(f.kit.props().some((session) => session.id === lane.id)).toBe(false)
  expect((await f.roster.entries()).some((entry) => entry.slot === slot)).toBe(false)
})

test("an uncertain first-message answer can be retried without sending the Worker two copies", async () => {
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
  const input = { workerId: lane.id, text: "Fix the flaky test", requestId: "first-draft-uncertain" }
  await expect(f.invoke("replyToWorker", input)).rejects.toThrow("The delivery answer was lost.")
  expect(lane.unlisted).toBe(true)
  Object.assign(f.tend.sessions, { prompt })
  await f.invoke("replyToWorker", input)
  expect(lane.prompts).toEqual([{ message: "Fix the flaky test", delivery: "queue", recall: "Fix the flaky test" }])
  expect(lane.unlisted).toBeUndefined()
})

test("words typed during a first send stay in the same Worker's composer after that send lists it", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  await f.invoke("prestart", { requestId: "draft-more", workspace: { mode: "conversation" } })
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.invoke("replyToWorker", { workerId: lane.id, text: "First task", requestId: "first-draft-more" })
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

test("a Worker inspects itself to learn who it reports to; the person cannot inspect a self", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const answer = await f.invoke("inspect", { self: true }, { kind: "agent", sessionId: f.isolated.id }) as { workers: { slot: string; supervisor: string | null }[] }
  expect(answer.workers).toEqual([expect.objectContaining({ slot: "iso", supervisor: null })])
  await expect(f.invoke("inspect", { self: true })).rejects.toThrow("Only a Worker can inspect itself.")
})

test("inspect with {} or a root answers the roster or that tree in brief — a line per Worker not archived and a count of the archived — far under what an agent's tool carries", async () => {
  const f = await fixture()
  Object.assign(f.tend.sessions, { messages: async () => ({ messages: [], nextRevision: 0 }) })
  const brief = (n: number) =>
    `Worker ${n}: take THE-${4000 + n} end to end.\n${"Read the ticket, the linked ADR and the failing check; reproduce it in your clone, fix it at the owning module, add a behaviour test at the seam, run the gates, open the PR with evidence and report back. ".repeat(14)}`
  const report = `Opened the PR with evidence; gates green. ${"Changed the owning module, kept every caller, measured before and after. ".repeat(10)}`
  const lanes = await Promise.all(
    Array.from({ length: 39 }, (_, n) => f.kit.sessions.spawn({ displayName: `worker:lane${n} · Lane ${n}`, conversation: {} })),
  )
  const kid = await f.kit.sessions.spawn({ displayName: "worker:kid · Review the fix", conversation: {} })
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

  const answer = await f.invoke("inspect", {}) as {
    workers: { workerId: string; sessionId: string | null; title: string; state: string; supervisor: string | null; lastChangedAt: string | null }[]
    archived: number
    detail: string
    ungrouped: string[]
  }
  expect(Buffer.byteLength(JSON.stringify(answer))).toBeLessThan(16 * 1024)
  expect(answer.archived).toBe(358)
  expect(answer.detail).toBe("Inspect one Worker by workerId for its goal, workspace, result and mail; archived Workers answer the same way.")
  expect(answer.workers.map(({ workerId }) => workerId).sort()).toEqual(["frn", "iso", "kid", "shr", ...lanes.map((_, n) => `lane${n}`)].sort())
  expect(answer.workers.find(({ workerId }) => workerId === "iso")).toEqual({
    workerId: "iso", sessionId: f.isolated.id, title: "Fix the thing", state: "running", supervisor: null, lastChangedAt: "2026-09-09T00:00:00.000Z",
  })
  expect(answer.workers.find(({ workerId }) => workerId === "lane0")).toEqual({
    workerId: "lane0", sessionId: lanes[0]!.id, title: "Lane 0", state: "running", supervisor: null, lastChangedAt: "2026-09-21T00:00:00.000Z",
  })
  expect(answer.ungrouped).toEqual([f.unrostered.id])
  expect(JSON.stringify(answer)).not.toContain("end to end")

  const tree = await f.invoke("inspect", { root: "iso" }) as typeof answer
  expect(Buffer.byteLength(JSON.stringify(tree))).toBeLessThan(16 * 1024)
  expect(tree.workers).toEqual([
    { workerId: "iso", sessionId: f.isolated.id, title: "Fix the thing", state: "running", supervisor: null, lastChangedAt: "2026-09-09T00:00:00.000Z" },
    { workerId: "kid", sessionId: kid.id, title: "Review the fix", state: "running", supervisor: f.isolated.id, lastChangedAt: "2026-09-22T00:00:00.000Z" },
  ])
  expect(tree.archived).toBe(358)
  expect(tree.detail).toBe(answer.detail)
  expect(JSON.stringify(tree)).not.toContain("end to end")
  const lane = await f.invoke("inspect", { root: "lane3" }) as typeof answer
  expect(lane.workers).toEqual(answer.workers.filter(({ workerId }) => workerId === "lane3"))
  expect(lane.archived).toBe(0)

  const one = await f.invoke("inspect", { workerId: "gone7" }) as { workers: { workerId: string; goal: string; state: string; result: unknown }[] }
  expect(one.workers).toEqual([expect.objectContaining({ workerId: "gone7", goal: brief(7), state: "archived", result: expect.objectContaining({ summary: report }) })])
  const self = await f.invoke("inspect", { self: true }, { kind: "agent", sessionId: f.isolated.id }) as { workers: { slot: string; goal: string; mail: unknown }[] }
  expect(self.workers).toEqual([expect.objectContaining({ slot: "iso", goal: "iso", mail: expect.anything() })])
})

test("a draft stepped away from rests and stands again when its screen is back; New worker reopens it standing; prestart starts another", async () => {
  const f = await fixture()
  let launched: Promise<unknown> = Promise.resolve()
  Object.assign(f.tend, { manage: (make: () => { result: Promise<unknown> }) => { launched = make().result; return launched } })
  const { slot } = await f.invoke("prestart", { requestId: "draft-r", workspace: { mode: "conversation" } }) as { slot: string }
  await launched
  const lane = f.kit.conversations.at(-1)!
  await f.invoke("restDraft", { slot })
  expect(lane.alive).toBe(false)
  await f.invoke("reviveDraft", { slot })
  expect(lane.alive).toBe(true)
  await f.invoke("restDraft", { slot })
  expect(lane.alive).toBe(false)
  expect(await f.invoke("newWorker", { requestId: "draft-r2", workspace: { mode: "conversation" } })).toMatchObject({ slot, sessionId: lane.id })
  await Promise.resolve()
  expect(lane.alive).toBe(true)
  const fresh = await f.invoke("prestart", { requestId: "draft-r3", workspace: { mode: "conversation" } }) as { slot: string }
  expect(fresh.slot).not.toBe(slot)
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
  expect(reopened).toMatchObject({ slot: first.slot, sessionId: lane.id, agentChoice: { program: "claude-code", account: "own" }, launchPreview: original.preview })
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

test("the shelf's verbs keep the access they had before Day, with no granted twins; the tidy rows are the person's and delegable (everything the UI does, an agent can be granted)", async () => {
  const { station } = await fixture()
  const actions = station.actions ?? {}
  for (const name of ["grantedFolders", "grantedFileWorker", "grantedNewFolder"]) expect(actions[name]).toBeUndefined()
  for (const name of ["groupWorkers", "fileWorker", "newFolder", "renameFolder", "removeFolder", "sortFolder"]) {
    expect([name, actions[name]?.access, actions[name]?.delegable]).toEqual([name, "station", true])
  }
  expect([actions.orderFolders?.access, actions.orderFolders?.delegable]).toEqual(["station", undefined])
  expect(actions.confirmTidy).toMatchObject({ access: "user", delegable: true })
  expect(actions.dismissTidy).toMatchObject({ access: "user", delegable: true })
})

const tidyPass = async (f: Awaited<ReturnType<typeof fixture>>, requests: RequestTestKit, station = f.station) => {
  const draws: WorkerRegion[] = []
  const tend = { ...f.tend, draw: async (draw: WorkerRegion) => { draws.push(draw) }, manage: () => Promise.resolve(), requests: requests.handle("workers") } as unknown as Tend<WorkerRegion, WorkerCard>
  await station.loop!.run(tend, { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), ...requests.props("workers"), fallback: null })
  return { tend, draw: draws.at(-1)! }
}
const answerTo = (requests: RequestTestKit, id: string) => requests.props("day").asked.find((request) => request.id === id)!.outcome

test("Day's folder acts are applied the moment Workers reads them, in Day's order, and answered per proposal — a folder named by id or by name", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-a", input: { proposals: [
    { id: "t-1", kind: "newFolder", name: "Deep links", reason: "Two Workers build them." },
    { id: "t-2", kind: "file", workerId: "iso", folder: "deep LINKS", reason: "It builds one." },
    { id: "t-3", kind: "file", workerId: f.shared.id, folder: "Nowhere", reason: "It reads one." },
    { id: "t-4", kind: "file", workerId: "nobody", folder: "Deep links", reason: "Gone." },
  ] } })
  const first = await tidyPass(f, requests)
  const made = first.draw.folders!.folders[0]!
  expect(made.label).toBe("Deep links")
  expect(first.draw.folders!.filed.iso?.folder).toBe(made.id)
  expect(answerTo(requests, "tidy-a")).toMatchObject({ state: "settled", result: {
    results: [
      { id: "t-1", state: "applied" },
      { id: "t-2", state: "applied" },
      { id: "t-3", state: "refused", reason: "No folder is called “Nowhere”." },
      { id: "t-4", state: "refused", reason: "No Worker here answers to that id." },
    ],
    accepted: 0,
  } })
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-b", input: { proposals: [
    { id: "t-5", kind: "renameFolder", folder: made.id, name: "Links", reason: "Shorter." },
    { id: "t-6", kind: "file", workerId: f.shared.id, folder: "Links", reason: "It reads one." },
  ] } })
  const second = await tidyPass(f, requests)
  expect(second.draw.folders!.folders.map((folder) => folder.label)).toEqual(["Links"])
  expect(second.draw.folders!.filed.shr?.folder).toBe(made.id)
  expect(answerTo(requests, "tidy-b")).toMatchObject({ result: { results: [{ id: "t-5", state: "applied" }, { id: "t-6", state: "applied" }] } })
})

test("Day's confirmed proposals stand as rows on Workers' page, answered pending, or refused saying why; only Day may ask, and the rows survive a restart", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "backlog", "workers"] })
  const proposals = [
    { id: "t-1", kind: "archive", workerId: "shr", reason: "Its question was answered on Monday." },
    { id: "t-2", kind: "fresh", workerId: f.isolated.id, reason: "Its conversation ran long." },
    { id: "t-3", kind: "delete", workerId: "iso", reason: "Nothing kept here." },
    { id: "t-4", kind: "archive", workerId: "nobody", reason: "Gone." },
    { id: "t-5", kind: "fresh", workerId: "frn", reason: "Dragged in long ago." },
  ]
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-a", input: { proposals } })
  await requests.handle("backlog").open({ to: "workers", kind: "tidy", id: "tidy-b", input: { proposals: [proposals[0]] } })
  const { draw } = await tidyPass(f, requests)
  expect(answerTo(requests, "tidy-a")).toMatchObject({ state: "settled", result: {
    results: [
      { id: "t-1", state: "pending" },
      { id: "t-2", state: "pending" },
      { id: "t-3", state: "refused", reason: "iso is not an archived Worker to delete." },
      { id: "t-4", state: "refused", reason: "No Worker here answers to nobody." },
      { id: "t-5", state: "refused", reason: "frn is not a live frontline Worker in a workspace Tend keeps, so there is no session to start afresh." },
    ],
    accepted: 2,
  } })
  expect(requests.props("backlog").asked[0]!.outcome).toMatchObject({ state: "refused", refusal: "Only day proposes a tidy." })
  expect(draw.tidy).toEqual([
    { id: "t-1", kind: "archive", slot: "shr", reason: "Its question was answered on Monday." },
    { id: "t-2", kind: "fresh", slot: "iso", reason: "Its conversation ran long." },
  ])
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-c", input: { proposals: [proposals[0]] } })
  const again = await tidyPass(f, requests, createWorkersStation(work(), io()))
  expect(answerTo(requests, "tidy-c")).toMatchObject({ state: "settled", result: { results: [{ id: "t-1", state: "pending" }], accepted: 1 } })
  expect(again.draw.tidy?.map((row) => row.id)).toEqual(["t-1", "t-2"])
})

test("Brian's press on a row does its act and takes the row off; dismiss lets it go for good; Day reads either off its worker feed", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-a", input: { proposals: [
    { id: "t-1", kind: "archive", workerId: "shr", reason: "Answered." },
    { id: "t-2", kind: "fresh", workerId: "iso", reason: "Long." },
  ] } })
  const { tend } = await tidyPass(f, requests)
  const archived: string[] = []
  const sessions = f.tend.sessions as unknown as Record<string, unknown>
  sessions.archive = async (id: string) => { archived.push(id) }
  const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, caller: { kind: "user" as const }, agentChoice: noAgentChoice }
  await f.station.actions!.dismissTidy!.run(tend, { id: "t-2" } as never, ctx)
  await expect(f.station.actions!.dismissTidy!.run(tend, { id: "t-2" } as never, ctx)).rejects.toThrow("no longer on the page")
  await f.station.actions!.confirmTidy!.run(tend, { id: "t-1" } as never, ctx)
  expect(archived).toEqual([f.shared.id])
  const feed = await readDayWorkerFeed(dayWorkerFeedRoot(environment, work().state.namespace("workers")), START)
  const tidyOf = (slot: string) => feed.workers.find((worker) => worker.slot === slot)?.tidy
  expect(tidyOf("iso")).toEqual([{ id: "t-2", kind: "fresh", state: "dismissed" }])
  expect(tidyOf("shr")).toBeUndefined()
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-b", input: { proposals: [{ id: "t-2", kind: "fresh", workerId: "iso", reason: "Long." }] } })
  const { draw } = await tidyPass(f, requests)
  expect(answerTo(requests, "tidy-b")).toMatchObject({ state: "settled", result: { results: [{ id: "t-2", state: "refused", reason: "Brian dismissed this proposal." }], accepted: 0 } })
  expect(draw.tidy).toEqual([])
})

test("a confirmed fresh session is a new Worker on the same goal in the same checkout and folder, opening on a blank conversation with no brief; it takes the old one's clone over (one owner per clone), and the old one is archived owning none", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-a", input: { proposals: [
    { id: "t-0", kind: "newFolder", name: "Fixes", reason: "Fixes." },
    { id: "t-1", kind: "file", workerId: "iso", folder: "Fixes", reason: "A fix." },
    { id: "t-2", kind: "fresh", workerId: "iso", reason: "Its conversation ran long." },
  ] } })
  const { tend } = await tidyPass(f, requests)
  const archived: string[] = []
  const sessions = f.tend.sessions as unknown as Record<string, unknown>
  const ctx = { machine: f.machine, id: "workers", title: "Workers", sessions: f.kit.props().map((session) => ({ ...session, machine: f.sessionMachine })), requests: [], asked: [], fallback: null, caller: { kind: "user" as const }, agentChoice: noAgentChoice }
  sessions.archive = async (id: string) => {
    const lane = f.kit.get(id)
    await f.station.sessionLifecycle!.remove(f.tend, { reason: "archive", session: { id, displayName: lane.displayName, alive: lane.alive } }, ctx as never)
    archived.push(id)
  }
  const done = await f.station.actions!.confirmTidy!.run(tend, { id: "t-2" } as never, ctx) as { slot: string; sessionId: string; replaced: string }
  expect(done.replaced).toBe("iso")
  expect(archived).toEqual([f.isolated.id])
  const entries = await f.roster.entries()
  const old = entries.find((entry) => entry.slot === "iso")!
  const fresh = entries.find((entry) => entry.slot === done.slot)!
  expect(fresh).toMatchObject({ goal: "iso", role: "frontline", origin: { kind: "user" }, sessionId: done.sessionId, workspace: { mode: "inherited", cwd: f.clone, clone: { slot: "iso" } } })
  const opened = f.kit.conversations.find((conversation) => conversation.id === done.sessionId)!
  expect(opened.details).not.toHaveProperty("prompt")
  expect(opened.details).toMatchObject({ cwd: f.clone })
  expect(old.archived).toBe(true)
  expect(old.workspace).toEqual({ mode: "shared", cwd: f.clone })
  expect(old.cloneRetention).toBeUndefined()
  expect(existsSync(join(f.clone, "a.ts"))).toBe(true)
  const shelf = await f.invoke("folders", {}) as { folders: { label: string; workers: string[] }[] }
  expect(shelf.folders.find((folder) => folder.label === "Fixes")?.workers).toContain(done.slot)
})

test("a proposal goes when its Worker no longer stands for the act — from the page and from Day's feed", async () => {
  const f = await fixture()
  const requests = requestTestKit({ stations: ["day", "workers"] })
  await requests.handle("day").open({ to: "workers", kind: "tidy", id: "tidy-a", input: { proposals: [{ id: "t-1", kind: "archive", workerId: "shr", reason: "Answered." }] } })
  expect((await tidyPass(f, requests)).draw.tidy?.map((row) => row.id)).toEqual(["t-1"])
  await f.roster.mutate((entries) => ({ entries: entries.map((entry) => (entry.slot === "shr" ? { ...entry, archived: true } : entry)), result: undefined }))
  await f.kit.sessions.archive(f.shared.id)
  expect((await tidyPass(f, requests)).draw.tidy).toEqual([])
  const feed = await readDayWorkerFeed(dayWorkerFeedRoot(environment, work().state.namespace("workers")), START)
  expect(feed.workers.find((worker) => worker.slot === "shr")?.tidy).toBeUndefined()
})

test("Delete is Tend's delete as an action: a live Worker goes too, its record and its clone with it, once confirmed", async () => {
  const f = await fixture()
  await expect(f.invoke("delete", { workerId: "iso", confirmed: false })).rejects.toThrow("Confirm deleting the Worker's record and its clone")
  await expect(f.invoke("delete", { workerId: "nobody", confirmed: true })).rejects.toThrow("No Worker here answers to nobody.")
  expect(await f.invoke("delete", { workerId: "iso", confirmed: true })).toEqual({ slot: "iso", sessionId: f.isolated.id })
  expect(f.kit.props().some((session) => session.id === f.isolated.id)).toBe(false)
})
