import { carryOwnerWithoutTrees } from "../test-support/carry-hosting"
import { isRecord } from "../../../../packages/protocol/src/wire-vocabulary"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { hostname as machineHostname } from "node:os"
import { join } from "node:path"

import {
  createDaemonChannelClient,
  type DaemonChannelClient,
} from "../transport/daemon-channel-client"
import {
  ProcedureInfrastructureFailure,
  startDaemonServer,
  type Procedure,
} from "../transport/daemon-server"
import {
  createRemoteStationCoordinator,
  type RemoteMachineGateway,
} from "./remote-stations"
import type { AdmitRemoteAgentAction } from "../stations/station-hosting"
import type { AdmitInstallationRead, AdmitRemoteAgentMail } from "../transport/procedures"
import { createRemoteProcedureRouter, REMOTE_DISCOVERY_DEADLINE_MS } from "./remote-routing"
import type { MachineUpdate } from "./remote-station-types"
import { createInstallationView } from "../../../../packages/protocol/src/installation-view"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import { projectAgentActionTools } from "../transport/procedures"
import { openStateWriter } from "../state/state-writer"
import { MachineUnavailable } from "./machine-failures"
import { machineUnreachableMessage } from "../runtime/product-copy"
import { StationBuilding } from "../stations/station-building"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { realClock, type Clock } from "../../../../packages/protocol/src/timers"
import { NO_ATTACHMENTS } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const localSource: SnapshotSource = {
  current: () => ({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "local",
        title: "Local",
        updatedRevision: 1,
        draw: null,
        childRoles: ["planner"],
        view: null,
        sessions: [
          {             id: "session-local",
            callsign: "called-session-local",
            identityRevision: 0,
            displayName: "Local",
            alive: true,
            machine: "local",
            terminal: "fake",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
          },
        ],
        frame: null,
      },
    ],
  }),
  subscribe: () => () => {},
}

const localPolicyHost = {
  machine: "local",
  local: true,
  default: { program: "claude-code", effort: "high" },
  ladders: { default: { rungs: [{ program: "codex" }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: [] } },
  handoff: "compact-on-target",
  stations: [],
  accounts: [{ program: "claude-code", name: "own", state: "own" }],
  proxied: [],
}

const openAskSession = (id: string, displayName: string, question: string) => ({
  id,
  displayName,
  stationId: "workers",
  stationTitle: "Workers",
  asks: [{
    id: `ask:${id}`,
    askedAt: "2026-10-26T09:00:00.000Z",
    raisedBy: { kind: "agent" },
    context: "Fixing the build",
    questions: [{ question, options: [{ label: "Yes", consequence: "Goes ahead" }], answer: { kind: "words" } }],
    wait: { waits: true },
    answer: null,
  }],
})

const world = (options?: {
  readonly localArchived?: unknown[]
  readonly localArchivedAnswer?: (input: unknown) => unknown
  readonly localTools?: unknown[]
  readonly remoteArchived?: unknown[]
  readonly additionalMachineIds?: string[]
  readonly remoteRpc?: (
    name: string,
    input: Record<string, unknown>,
    callOptions?: Parameters<DaemonChannelClient["rpc"]>[2],
  ) => Promise<unknown>
  readonly admitAgentAction?: AdmitRemoteAgentAction
  readonly admitAgentMail?: AdmitRemoteAgentMail
  readonly admitInstallationRead?: AdmitInstallationRead
  readonly clientless?: boolean
  readonly projectAgentActions?: NonNullable<Parameters<typeof createRemoteProcedureRouter>[0]["agentDiscovery"]>["project"]
  readonly clock?: Clock
  readonly report?: Parameters<typeof createRemoteProcedureRouter>[0]["report"]
  readonly stream?: boolean
  readonly remoteSessionId?: string
  readonly remoteSessionParent?: string
  readonly localStation?: { readonly childRoles: string[]; readonly sessionParent: string }
}) => {
  const localStation = options?.localStation
  const merger = createInstallationView({ local: localStation === undefined ? localSource : {
    ...localSource,
    current: () => {
      const snapshot = localSource.current()
      return { ...snapshot, stations: snapshot.stations.map((station) => ({
        ...station,
        childRoles: localStation.childRoles,
        sessions: station.sessions.map((session) => ({ ...session, parentId: localStation.sessionParent })),
      })) }
    },
  } })
  const remoteMachine = merger.machine("brian@dev.internal", "dev-brian")
  remoteMachine.registerStation("workers", "Workers")
  const remoteStream = remoteMachine.beginStream("daemon", "stream")
  const remoteSnapshot = {
    revision: 4,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 4,
        draw: null,
        childRoles: ["workers"],
        view: null,
        sessions: [
          {
            id: options?.remoteSessionId ?? "session-remote",
            callsign: "called-session-remote",
            identityRevision: 0,
            displayName: "Remote",
            alive: true,
            machine: "brian@dev.internal",
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
            ...(options?.remoteSessionParent === undefined ? {} : { parentId: options.remoteSessionParent }),
          },
        ],
        frame: null,
      },
    ],
  }
  remoteStream.publish(remoteSnapshot)
  let remoteReloads = 0
  const reloadRemote = (): void => {
    remoteReloads += 1
    remoteStream.publish({ ...remoteSnapshot, revision: remoteSnapshot.revision + remoteReloads,
      stations: remoteSnapshot.stations.map((station) => ({ ...station, actionsFingerprint: `workers-${String(remoteReloads)}` })) })
  }
  const remoteCalls: Array<{
    name: string
    input: Record<string, unknown>
    deadlineMs?: number
  }> = []
  const client: DaemonChannelClient = {
    openConversationStream: async (sessionId) => {
      if (options?.stream !== true) {
        throw new Error("no conversation stream in this fixture")
      }
      remoteCalls.push({ name: "conversation.stream", input: { sessionId } })
      return new ReadableStream<Uint8Array>({ start: controller => controller.close() })
    },
    rpc: async (name, input, callOptions) => {
      remoteCalls.push({
        name,
        input,
        ...(callOptions?.deadlineMs === undefined
          ? {}
          : { deadlineMs: callOptions.deadlineMs }),
      })
      if (options?.remoteRpc !== undefined) {
        return options.remoteRpc(name, input, callOptions)
      }
      if (name === "sessions.attach") {
        return {
          argv: ["zellij", "attach", "remote-1"],
          env: { ZELLIJ_SOCKET_DIR: "/tmp/zellij" },
        }
      }
      if (name === "sessions.archived") {
        return {
          sessions: options?.remoteArchived ?? [
            { stationId: "workers", id: "archived-remote", callsign: "called-archived-remote", displayName: "Old" },
          ],
        }
      }
      if (name === "sessions.deleteArchived") {
        return {
          deleted: 2,
          alreadyDeleting: 1,
          refused: [{ id: "sess-remote-busy", title: "Busy", reason: "clone busy" }],
        }
      }
      return { remote: name }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const localCalls: Array<{ name: string; input: unknown }> = []
  const local = Object.fromEntries(
    [
      "draw",
      "permissions.switch",
      "sessions.spawn",
      "sessions.revive",
      "sessions.move",
      "sessions.adopt",
      "gardens.home.set",
      "gardens.board.propose",
      "sessions.draw",
      "sessions.archive",
      "sessions.restore",
      "sessions.delete",
      "sessions.deleteArchived",
      "sessions.rename",
      "sessions.send",
      "sessions.messages",
      "sessions.await",
      "machines.upload.begin",
      "machines.upload.append",
      "machines.upload.complete",
      "machines.discard",
      "sessions.prompt",
      "sessions.fork",
      "sessions.abort",
      "sessions.recall",
      "sessions.respond",
      "sessions.configure",
      "sessions.transcript",
      "sessions.agentInfo",
      "sessions.programs",
      "sessions.archived",
      "sessions.attach",
      "tools",
      "host.reload",
      "stations.configureDefaults",
      "requests.list",
      "requests.settle",
      "stations.programs",
      "stations.start",
      "stations.models",
      "board.patch",
      "board.read",
      "boards.archived",
      "board.comments.list",
      "board.comments.draft",
      "board.comments.send",
      "board.comments.reply",
      "board.comments.resolve",
      "board.comments.clearResolved",
      "board.comments.delete",
      "boards.present",
      "boards.absent",
      "boards.capture.listen",
      "credentials.list",
      "credentials.enter",
      "agents.policy",
      "agents.configure",
      "accounts.list",
      "accounts.add",
      "accounts.signIn.begin",
      "stations.health",
      "sessions.openAsks",
      "reports.list",
      "logs.groups",
    ].map((name) => [
      name,
      async (input: unknown) => {
        localCalls.push({ name, input })
        if (name === "sessions.archived") {
          return options?.localArchivedAnswer?.(input) ?? { sessions: options?.localArchived ?? [] }
        }
        if (name === "sessions.deleteArchived") {
          return {
            deleted: 1,
            alreadyDeleting: 0,
            refused: [{ id: "sess-local-held", title: "Held", reason: "being restored" }],
          }
        }
        if (name === "tools") return { tools: options?.localTools ?? [] }
        if (name === "credentials.list") {
          return {
            hosts: [{ machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: true, stations: [{ id: "jev", writable: false }] }] }],
            unreachable: [],
          }
        }
        if (name === "agents.policy") return { hosts: [localPolicyHost], unreachable: [] }
        if (name === "agents.configure") return { hosts: [{ machine: "local", local: true }], unreachable: [] }
        if (name === "accounts.list") return { hosts: [{ machine: "local", local: true, accounts: localPolicyHost.accounts }], unreachable: [] }
        if (name === "stations.health") return { hosts: [{ machine: "local", local: true, stations: [{ stationId: "upkeep", title: "Upkeep", destinationName: "upkeep", activation: { fingerprint: "f-upkeep" }, conditions: [], stack: [] }] }], unreachable: [] }
        if (name === "sessions.openAsks") return { hosts: [{ machine: "local", local: true, sessions: [openAskSession("sess-fixer", "Fixer", "Which branch?")] }], unreachable: [] }
        if (name === "reports.list") return { hosts: [{ machine: "local", local: true, reports: [], ...(isRecord(input) && input.since !== undefined ? { newest: 4 } : {}) }], unreachable: [] }
        if (name === "logs.groups") return { hosts: [{ machine: "local", local: true, groups: [] }], unreachable: [] }
        return { local: name }
      },
    ]),
  ) as Record<string, Procedure>
  const remote = {
    activate: async (stationId: string, fingerprint: string) => ({
      fingerprint,
      revision: stationId === "workers" ? 9 : 0,
    }),
    clientForStation: (stationId: string) =>
      stationId === "workers" ? client : undefined,
    updatingTo: () => null, unreachableCause: () => undefined,
    clientForMachine: (machineId: string) =>
      machineId === "brian@dev.internal" && options?.clientless !== true ? client : undefined,
    terminalForStation: (stationId: string) =>
      stationId === "workers" ? "zellij" : undefined,
    machineIds: () => [
      "brian@dev.internal",
      ...(options?.additionalMachineIds ?? []),
    ],
    wrapAttach: (_machineId: string, command: { argv: string[]; env?: Record<string, string> }) => ({
      argv: ["ssh", "-S", "/tmp/master", "--", "dev-brian", ...command.argv],
    }),
  }
  const routed = createRemoteProcedureRouter({
    local,
    localAction: (name) =>
      name === "actions.local.run" ? local["draw"] : undefined,
    view: merger,
    remote,
    admitAgentAction: options?.admitAgentAction ?? ((_call, forward) => forward()),
    admitAgentMail: options?.admitAgentMail ?? ((_call, forward) => forward()),
    admitInstallationRead: options?.admitInstallationRead ?? ((_call, _forward, local) => local()),
    agentDiscovery: options?.projectAgentActions === undefined ? undefined : { project: options.projectAgentActions, clock: options.clock ?? realClock },
    report: options?.report,
    localFacts: (stationId) =>
      stationId === "local" ? { machine: "local", terminal: "fake" } : undefined,
  })
  return { localCalls, merger, reloadRemote, remote, remoteCalls, routed }
}

test("agent discovery narrows remote actions with the local daemon's exact current grants", async () => {
  const input = { type: "object" as const, additionalProperties: false, properties: {
    recordId: { type: "string" as const, enum: ["record-a", "record-b"] },
    confirmed: { type: "boolean" as const },
  }, required: ["recordId"] }
  const action = (station: string, name: string, access = "all", delegable = false) => ({
    station, stationTitle: station, action: name, operation: `actions.${station}.${name}`,
    description: name, access, delegable, grantResource: "recordId", confirm: "confirmed", runsOn: "here",
  })
  const actions = [action("workers", "granted"), action("workers", "ungranted"), action("workers", "delegated", "station", true), action("workers", "private", "user"), action("stray", "granted")]
  const tools = actions.map(value => ({ name: value.operation, description: value.description, input }))
  const projected: string[][] = []
  const { routed, remoteCalls, merger } = world({
    remoteRpc: async name => name === "tools" ? { tools } : { actions },
    projectAgentActions: async candidates => {
      projected.push(candidates.map(tool => tool.name))
      return projectAgentActionTools(candidates, [
        { for: "session", operations: ["actions.workers.granted", "actions.workers.delegated", "actions.workers.private", "actions.stray.granted"], resources: ["record-a", "not-in-schema"] },
        { for: "user", operations: ["actions.workers.delegated"], resources: ["record-b"] },
      ])
    },
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  const answer = await routed.procedures.tools!({}, caller)
  expect(answer).toEqual({ tools: [
    { name: "actions.workers.granted", description: "granted", input: { ...input, properties: { ...input.properties, recordId: { ...input.properties.recordId, enum: ["record-a"] } } } },
    { name: "actions.workers.delegated", description: "delegated", input: { ...input, properties: { ...input.properties, recordId: { ...input.properties.recordId, enum: ["record-b"] } } } },
  ] })
  expect(projected).toEqual([["actions.workers.granted", "actions.workers.ungranted", "actions.workers.delegated"]])
  expect(remoteCalls).toEqual([{ name: "tools", input: {} }, { name: "stations.actions", input: {} }])
  expect(input.properties.recordId.enum).toEqual(["record-a", "record-b"])
  merger.stop()
})

test("an unavailable remote catalogue leaves local discovery usable and reports the omission once until it reads again", async () => {
  const reports: unknown[] = []
  let reachable = false
  const localTools = [{ name: "sessions.archive", description: "Archive this session.", input: { type: "object", properties: {}, required: [] } }]
  const { routed, merger, reloadRemote } = world({
    localTools,
    remoteRpc: async name => {
      if (!reachable) throw new Error("remote unavailable")
      return name === "tools" ? { tools: [] } : { actions: [] }
    },
    projectAgentActions: async () => { throw new Error("no remote actions should be projected") },
    report: (message, detail) => reports.push([message, detail]),
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: localTools })
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: localTools })
  expect(reports).toHaveLength(1)
  expect(JSON.stringify(reports)).toContain("brian@dev.internal")
  reachable = true
  await routed.procedures.tools!({}, caller)
  reachable = false
  reloadRemote()
  await routed.procedures.tools!({}, caller)
  expect(reports).toHaveLength(2)
  merger.stop()
})

test("a remote catalogue read that hangs is omitted at the discovery deadline, so local tools still answer", async () => {
  const reports: unknown[] = []
  const clock = testClock({ startsAt: 0 })
  const remoteSignals: AbortSignal[] = []
  const localTools = [{ name: "sessions.archive", description: "Archive this session.", input: { type: "object", properties: {}, required: [] } }]
  const { routed, merger } = world({
    localTools,
    clock,
    remoteRpc: async (_name, _input, callOptions) => {
      const signal = callOptions!.signal!
      remoteSignals.push(signal)
      await new Promise<never>((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("The connection was closed")), { once: true }))
    },
    projectAgentActions: async () => { throw new Error("no remote actions should be projected") },
    report: (message, detail) => reports.push([message, detail]),
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  const reading = routed.procedures.tools!({}, caller)
  await clock.whenPending(pending => pending.includes(REMOTE_DISCOVERY_DEADLINE_MS))
  await clock.advance(REMOTE_DISCOVERY_DEADLINE_MS)
  await expect(reading).resolves.toEqual({ tools: localTools })
  expect(remoteSignals.map(signal => signal.aborted)).toEqual([true, true])
  expect(JSON.stringify(reports)).toContain("brian@dev.internal")
  expect(clock.armed()).toBe(0)
  merger.stop()
})

test("a disconnected remote without a client cannot remove local tools", async () => {
  const reports: unknown[] = []
  const localTools = [{ name: "sessions.archive", description: "Archive this session.", input: { type: "object", properties: {}, required: [] } }]
  const { routed, merger } = world({
    localTools,
    additionalMachineIds: ["offline-machine"],
    remoteRpc: async name => name === "tools" ? { tools: [] } : { actions: [] },
    projectAgentActions: async () => { throw new Error("no remote actions should be projected") },
    report: (message, detail) => reports.push([message, detail]),
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: localTools })
  expect(reports).toHaveLength(1)
  expect(JSON.stringify(reports)).toContain("offline-machine")
  merger.stop()
})

const rememberedWorld = (options?: { readonly additionalMachineIds?: string[] }) => {
  const clock = testClock({ startsAt: 0 })
  const reports: unknown[] = []
  let failure: Error | undefined
  let discoveryFailure: Error | undefined
  let offered = true
  const action = { station: "workers", stationTitle: "Workers", action: "run", operation: "actions.workers.run", description: "Run.", access: "all", delegable: false, runsOn: "here" }
  const tool = { name: action.operation, description: action.description, input: { type: "object" as const, properties: {}, required: [] } }
  const fixture = world({
    clock,
    ...(options?.additionalMachineIds === undefined ? {} : { additionalMachineIds: options.additionalMachineIds }),
    remoteRpc: async name => {
      if (failure !== undefined) throw failure
      if (discoveryFailure !== undefined && (name === "tools" || name === "stations.actions")) throw discoveryFailure
      if (name === "tools") return { tools: offered ? [tool] : [] }
      if (name === "stations.actions") return { actions: offered ? [action] : [] }
      return { remote: name }
    },
    projectAgentActions: async tools => [...tools],
    report: (message, detail) => reports.push([message, detail]),
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  return {
    ...fixture, clock, reports, tool,
    listed: () => fixture.routed.procedures.tools!({}, caller),
    call: () => fixture.routed.resolveProcedure("actions.workers.run")!({}, caller),
    fail: (error: Error) => { failure = error },
    failDiscovery: (error: Error | undefined) => { discoveryFailure = error },
    withdraw: () => { offered = false },
  }
}

test("agent listings against an unchanged machine read its catalogue once, and its next published reload reads it again", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  await expect(remembered.listed()).resolves.toEqual(good)
  await expect(remembered.listed()).resolves.toEqual(good)
  expect(remembered.remoteCalls.filter(({ name }) => name === "tools" || name === "stations.actions")).toHaveLength(2)
  remembered.withdraw()
  remembered.reloadRemote()
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  expect(remembered.remoteCalls.filter(({ name }) => name === "tools" || name === "stations.actions")).toHaveLength(4)
  remembered.merger.stop()
})

test("a catalogue read that times out long after the last good read keeps the station's actions", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  expect(good).toEqual({ tools: [{ ...remembered.tool, grantFor: "session" }] })
  remembered.fail(new Error("The operation timed out"))
  remembered.reloadRemote()
  await remembered.clock.advance(15 * 60_000)
  await expect(remembered.listed()).resolves.toEqual(good)
  await remembered.clock.advance(24 * 60 * 60_000)
  await expect(remembered.listed()).resolves.toEqual(good)
  expect(JSON.stringify(remembered.reports)).toContain("could not read a machine's catalogue")
  remembered.merger.stop()
})

test("a machine whose connection closed keeps its last-known actions until it answers again", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  const clientForMachine = remembered.remote.clientForMachine
  remembered.remote.clientForMachine = () => undefined
  await expect(remembered.listed()).resolves.toEqual(good)
  remembered.remote.clientForMachine = clientForMachine
  await expect(remembered.listed()).resolves.toEqual(good)
  remembered.merger.stop()
})

test("a discovery that recovers lists the same actions without a change", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  let changes = 0
  const unsubscribe = remembered.merger.subscribe(() => { changes += 1 })
  remembered.failDiscovery(new Error("The connection was closed"))
  await expect(remembered.listed()).resolves.toEqual(good)
  remembered.failDiscovery(undefined)
  await expect(remembered.listed()).resolves.toEqual(good)
  expect(changes).toBe(0)
  unsubscribe()
  remembered.merger.stop()
})

test("a station that unloads drops its actions and announces the change, even while discovery fails", async () => {
  const remembered = rememberedWorld()
  await remembered.listed()
  let changes = 0
  const unsubscribe = remembered.merger.subscribe(() => { changes += 1 })
  remembered.failDiscovery(new Error("The connection was closed"))
  remembered.merger.machine("brian@dev.internal", "dev-brian").suspendStation("workers")
  expect(changes).toBeGreaterThan(0)
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  unsubscribe()
  remembered.merger.stop()
})

test("a machine that answers without the action drops it", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  remembered.failDiscovery(new Error("The connection was closed"))
  await expect(remembered.listed()).resolves.toEqual(good)
  remembered.failDiscovery(undefined)
  remembered.withdraw()
  remembered.reloadRemote()
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  remembered.failDiscovery(new Error("The connection was closed"))
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  remembered.merger.stop()
})

test("calling a last-known action while discovery fails is routed to the station and returns its answer", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  remembered.failDiscovery(new Error("The operation timed out"))
  await expect(remembered.listed()).resolves.toEqual(good)
  await expect(remembered.call()).resolves.toEqual({ remote: "actions.workers.run" })
  remembered.merger.stop()
})

test("a removed machine forgets its remembered catalogue", async () => {
  const remembered = rememberedWorld()
  const { remote } = remembered
  const machineIds = remote.machineIds
  await remembered.listed()
  remembered.fail(new Error("The connection was closed"))
  remote.machineIds = () => []
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  remote.machineIds = machineIds
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  remembered.merger.stop()
})

test("a station that moved to another machine is not served from the old machine's remembered catalogue", async () => {
  const remembered = rememberedWorld({ additionalMachineIds: ["other-machine"] })
  await remembered.listed()
  remembered.fail(new Error("The connection was closed"))
  remembered.merger.machine("brian@dev.internal", "dev-brian").suspendStation("workers")
  remembered.merger.machine("other-machine", "other-host").registerStation("workers", "Workers")
  expect(remembered.merger.stationOwner("workers")).toEqual({ kind: "machine", machineId: "other-machine" })
  await expect(remembered.listed()).resolves.toEqual({ tools: [] })
  remembered.merger.stop()
})

test("calling a remembered action on an unreachable machine refuses naming the machine", async () => {
  const remembered = rememberedWorld()
  const good = await remembered.listed()
  remembered.fail(new MachineUnavailable({ machineId: "brian@dev.internal", reason: "deadline" }))
  await expect(remembered.listed()).resolves.toEqual(good)
  await expect(remembered.call()).rejects.toThrow(machineUnreachableMessage("brian@dev.internal"))
  remembered.merger.stop()
})

test("a recovered remote's merged snapshot change makes its granted actions discoverable again", async () => {
  let online = false
  const action = { station: "workers", stationTitle: "Workers", action: "run", operation: "actions.workers.run", description: "Run.", access: "all", delegable: false, runsOn: "here" }
  const tool = { name: action.operation, description: action.description, input: { type: "object" as const, properties: {}, required: [] } }
  const { routed, merger } = world({
    remoteRpc: async name => {
      if (!online) throw new Error("offline")
      return name === "tools" ? { tools: [tool] } : { actions: [action] }
    },
    projectAgentActions: async tools => projectAgentActionTools(tools, [{ for: "session", resources: ["@action"], operations: [action.operation] }]),
    report: () => {},
  })
  const machine = merger.machine("brian@dev.internal", "dev-brian")
  machine.setState({ kind: "reconnecting", attempt: 1 })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: [] })
  let changes = 0
  const unsubscribe = merger.subscribe(() => { changes += 1 })
  online = true
  machine.setState({ kind: "connected" })
  expect(changes).toBe(1)
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: [tool] })
  unsubscribe()
  merger.stop()
})

test("remote discovery joins both metadata reads on failure and carries only cancellation across the link", async () => {
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const controller = new AbortController()
  const calls: Array<{ input: unknown; options: unknown }> = []
  let answered = false
  const { routed, merger } = world({
    remoteRpc: async (name, input, options) => {
      calls.push({ input, options })
      if (name === "tools") throw new Error("unavailable")
      entered.resolve()
      await released.promise
      return { actions: [] }
    },
    projectAgentActions: async tools => [...tools],
    report: () => {},
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" }, signal: controller.signal }
  const reading = routed.procedures.tools!({}, caller).finally(() => { answered = true })
  try {
    await entered.promise
    await Bun.sleep(0)
    expect(answered).toBe(false)
    expect(calls).toEqual([{ input: {}, options: { signal: controller.signal } }, { input: {}, options: { signal: controller.signal } }])
  } finally {
    released.resolve()
  }
  await expect(reading).resolves.toEqual({ tools: [] })
  merger.stop()
})

test("cancelled remote discovery joins both reads and refuses instead of answering with local tools", async () => {
  const controller = new AbortController()
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  const failure = new Error("discovery cancelled")
  let answered = false
  const { routed, merger } = world({
    remoteRpc: async (name, _input, options) => {
      if (name === "tools") {
        await new Promise<void>((_resolve, reject) => options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason), { once: true }))
        return { tools: [] }
      }
      entered.resolve()
      await released.promise
      return { actions: [] }
    },
    projectAgentActions: async () => { throw new Error("cancelled discovery must not project scopes") },
    report: () => { throw new Error("cancellation is not a remote outage") },
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" }, signal: controller.signal }
  const reading = routed.procedures.tools!({}, caller).finally(() => { answered = true })
  const outcome = reading.then(() => undefined, error => error)
  try {
    await entered.promise
    controller.abort(failure)
    await Bun.sleep(0)
    expect(answered).toBe(false)
  } finally {
    released.resolve()
  }
  expect(await outcome).toBe(failure)
  merger.stop()
})

test("remote discovery omits ambiguous ownership and rechecks ownership after scope projection", async () => {
  const action = { station: "workers", stationTitle: "Workers", action: "run", operation: "actions.workers.run", description: "Run.", access: "all", delegable: false, runsOn: "here" }
  const tool = { name: action.operation, description: action.description, input: { type: "object" as const, properties: {}, required: [] } }
  let projected = 0
  const { routed, merger } = world({
    remoteRpc: async name => name === "tools" ? { tools: [tool] } : { actions: [action] },
    projectAgentActions: async tools => {
      projected += 1
      const collision = merger.machine("other-machine", "other-host")
      collision.registerStation("workers", "Conflicting workers")
      return [...tools]
    },
  })
  const caller = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "called-session-local", stationId: "local", token: "local-secret" } }
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: [] })
  expect(projected).toBe(1)
  await expect(routed.procedures.tools!({}, caller)).resolves.toEqual({ tools: [] })
  expect(projected).toBe(1)
  merger.stop()
})

test("an explicitly suspended remote owner keeps session routing while a local replacement owns new work", async () => {
  const local: SnapshotSource = {
    current: () => ({
      revision: 1,
      homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
      stations: [{ ...stationForRouting("workers", "Local workers", "local"), sessions: [] }],
    }),
    subscribe: () => () => {},
  }
  const view = createInstallationView({ local })
  const remoteMachine = view.machine("brian@dev.internal", "dev-brian")
  remoteMachine.registerStation("workers", "Remote workers")
  const stream = remoteMachine.beginStream("daemon", "stream")
  stream.publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        ...stationForRouting("workers", "Remote workers", "brian@dev.internal"),
        frame: {
          kind: "station-unavailable",
          detail: 'No directory declares "workers" anymore.',
        },
      },
    ],
  })
  remoteMachine.suspendStation("workers")

  const localCalls: string[] = []
  const remoteCalls: string[] = []
  const localProcedure = (name: string): Procedure => async () => {
    localCalls.push(name)
    return { local: name }
  }
  const remoteClient: DaemonChannelClient = {
    openConversationStream: async () => {
      throw new Error("no conversation stream in this fixture")
    },
    rpc: async (name) => {
      remoteCalls.push(name)
      return name === "sessions.archived" ? { sessions: [] } : { remote: name }
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.spawn": localProcedure("sessions.spawn"),
      "sessions.archive": localProcedure("sessions.archive"),
      "sessions.archived": async () => ({ sessions: [] }),
    },
    localAction: (name) => name === "actions.workers.run"
      ? localProcedure(name)
      : undefined,
    view,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (machineId) =>
        machineId === "brian@dev.internal" ? remoteClient : undefined,
      terminalForStation: () => undefined,
      machineIds: () => ["brian@dev.internal"],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: (stationId) =>
      stationId === "workers" ? { machine: "local", terminal: "fake" } : undefined,
  })

  expect(view.stationOwner("workers")).toEqual({ kind: "machine", machineId: "local" })
  expect(view.sessionOwner("workers-session")).toEqual({
    kind: "machine",
    machineId: "brian@dev.internal",
  })

  await routed.procedures["sessions.spawn"]!({
    stationId: "workers",
    displayName: "New local work",
    launch: { executable: "sh" },
  })
  await routed.resolveProcedure("actions.workers.run")!({})
  await routed.procedures["sessions.archive"]!({ id: "workers-session" })

  expect(localCalls).toEqual(["sessions.spawn", "actions.workers.run"])
  expect(remoteCalls).toEqual(["sessions.archived", "sessions.archive"])
})

const stationForRouting = (
  id: string,
  title: string,
  machine: string,
) => ({
  id,
  title,
  updatedRevision: 1,
  draw: null,
  childRoles: [],
  view: null,
  sessions: [
    {
      id: `${id}-session`,
      callsign: `called-${`${id}-session`}`,
      identityRevision: 0,
      displayName: title,
      alive: true,
      machine,
      terminal: "fake",
      mail: { revision: 0, count: 0 },
      card: { station: null, agent: null },
      board: { template: { id: "garden", regions: [] }, proposals: [] },
    },
  ],
  frame: null,
})

const expectLostResponseReplay = async (options: {
  readonly name: "sessions.spawn" | "sessions.archive" | "actions.workers.run"
  readonly input: Record<string, unknown>
  readonly invocationId: string
  readonly retainAnswer?: true
}): Promise<void> => {
  const root = await temporary.create("tend-remote-routing-replay-")
  const machineId = "brian@dev.internal"
  const hostingSocket = join(root, "hosting.sock")
  const readingSocket = join(root, "reading.sock")
  const hostingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "hosting"),
  })
  const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "reading"),
  })
  let runs = 0
  const mutate: Procedure = async () => ({ run: ++runs })
  const hostingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: hostingSocket,
    writer: hostingWriter,
    procedures: {
      "sessions.spawn": mutate,
      "sessions.archive": mutate,
    },
    resolveProcedure: (name) =>
      name === "actions.workers.run" ? mutate : undefined,
  })
  let loseNextResponse = true
  const unixFetch = fetch as typeof fetch & {
    (
      url: string | URL | Request,
      init: RequestInit & { readonly unix: string },
    ): Promise<Response>
  }
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: hostingSocket,
    machineId,
    fetch: async (url, init) => {
      const response = await unixFetch(url, init)
      if (loseNextResponse) {
        loseNextResponse = false
        await response.arrayBuffer()
        throw new Error("the committed response was lost")
      }
      return response
    },
  })
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 1,
        draw: null,
        childRoles: [],
        view: null,
        sessions: [
          {             id: "session-remote",
            callsign: "called-session-remote",
            identityRevision: 0,
            displayName: "Remote",
            alive: true,
            machine: machineId,
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
          },
        ],
        frame: null,
      },
    ],
  })
  const local: Record<string, Procedure> = {
    "sessions.spawn": async () => {
      throw new Error("local spawn must not run")
    },
    "sessions.archive": async () => {
      throw new Error("local archive must not run")
    },
  }
  const routed = createRemoteProcedureRouter({
    local,
    localAction: () => {
      throw new Error("local action must not run")
    },
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: (stationId) =>
        stationId === "workers" ? client : undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (candidate) =>
        candidate === machineId ? client : undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: readingSocket,
    writer: readingWriter,
    procedures: routed.procedures,
    resolveProcedure: routed.resolveProcedure,
  })
  const invoke = () =>
    unixFetch(`http://tend.local/v1/rpc/${options.name}`, {
      unix: readingSocket,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...options.input,
        invocationId: options.invocationId,
        ...(options.retainAnswer === true ? { retainAnswer: true } : {}),
      }),
    })

  try {
    expect((await invoke()).status).toBe(500)
    const replay = await invoke()
    expect(replay.status).toBe(200)
    expect(await replay.json()).toEqual({ run: 1 })
    expect(runs).toBe(1)
    const downstreamId = JSON.stringify(["user", options.invocationId])
    expect(
      Object.hasOwn(
        hostingWriter.current().invocations,
        JSON.stringify(["user", downstreamId]),
      ),
    ).toBe(true)
  } finally {
    await readingServer.stop()
    await hostingServer.stop()
    merger.stop()
    await readingWriter.close()
    await hostingWriter.close()
    await rm(root, { recursive: true, force: true })
  }
}

test("a spawn's link must be homed with the spawn's station; across machines it refuses before routing", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const spawn = (stationId: string, session: string) =>
    routed.procedures["sessions.spawn"]!(
      { stationId, displayName: "W", launch: { executable: "sh" }, link: { session, board: "plan", shape: "w" } },
      user,
    )
  await expect(spawn("workers", "session-local")).rejects.toThrow(/held on local and the station "workers" on brian@dev.internal/)
  await expect(spawn("planner", "session-remote")).rejects.toThrow(/held on brian@dev.internal and the station "planner" on local/)
  expect(remoteCalls.filter(({ name }) => name === "sessions.spawn")).toEqual([])
  expect(localCalls.filter(({ name }) => name === "sessions.spawn")).toEqual([])
  await spawn("workers", "session-remote")
  await spawn("planner", "session-local")
  expect(remoteCalls.filter(({ name }) => name === "sessions.spawn").map((call) => call.input)).toMatchObject([
    { stationId: "workers", link: { session: "session-remote", board: "plan", shape: "w" } },
  ])
  expect(localCalls.filter(({ name }) => name === "sessions.spawn").map((call) => call.input)).toMatchObject([
    { stationId: "planner", link: { session: "session-local" } },
  ])
})

test("a spawn routed to another machine under a parent whose role does not offer it is refused, naming the roles it offers; a parent no machine shows is passed on", async () => {
  const { remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const spawn = (parent: string) =>
    routed.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "W", launch: { executable: "sh" }, parent }, user)
  await expect(spawn("session-local")).rejects.toThrow('The role "local" does not offer the role "workers". It offers: planner.')
  expect(remoteCalls.filter(({ name }) => name === "sessions.spawn")).toEqual([])
  await spawn("session-remote")
  await spawn("sess-no-machine-shows")
  expect(remoteCalls.filter(({ name }) => name === "sessions.spawn").map(({ input }) => input.parent)).toEqual(["session-remote", "sess-no-machine-shows"])
})

test("an adopt goes to the machine holding the Tendy, once the host has refused a loop and a role the parent does not offer", async () => {
  const user = { caller: { kind: "user" as const } }
  const nested = world({ remoteSessionParent: "session-local" })
  await expect(nested.routed.procedures["sessions.adopt"]!({ id: "session-local", parent: "session-remote" }, user))
    .rejects.toThrow('"session-remote" grows inside the garden of "session-local"; a Tendy is never adopted from inside its own garden.')
  const { localCalls, remoteCalls, routed } = world()
  await expect(routed.procedures["sessions.adopt"]!({ id: "session-remote", parent: "session-local" }, user))
    .rejects.toThrow('The role "local" does not offer the role "workers". It offers: planner.')
  expect(remoteCalls.filter(({ name }) => name === "sessions.adopt")).toEqual([])
  await routed.procedures["sessions.adopt"]!({ id: "session-remote", parent: "home" }, user)
  expect(remoteCalls.filter(({ name }) => name === "sessions.adopt").map(({ input }) => input)).toEqual([{ id: "session-remote", parent: "home" }])
  expect(localCalls.filter(({ name }) => name === "sessions.adopt")).toEqual([])
})

test("a routed adopt walks the parents as they are saved: a Tendy no machine shows still closes a loop, and a saved loop is refused from either side", async () => {
  const user = { caller: { kind: "user" as const } }
  const unseen = world({ remoteSessionParent: "sess-no-machine-shows" })
  await expect(unseen.routed.procedures["sessions.adopt"]!({ id: "sess-no-machine-shows", parent: "session-remote" }, user))
    .rejects.toThrow('"session-remote" grows inside the garden of "sess-no-machine-shows"; a Tendy is never adopted from inside its own garden.')
  const looped = world({ remoteSessionParent: "session-local", localStation: { childRoles: ["workers"], sessionParent: "session-remote" } })
  await expect(looped.routed.procedures["sessions.adopt"]!({ id: "session-remote", parent: "session-local" }, user))
    .rejects.toThrow('"session-local" grows inside the garden of "session-remote"; a Tendy is never adopted from inside its own garden.')
  await expect(looped.routed.procedures["sessions.adopt"]!({ id: "session-local", parent: "session-remote" }, user))
    .rejects.toThrow('"session-remote" grows inside the garden of "session-local"; a Tendy is never adopted from inside its own garden.')
  expect([...unseen.remoteCalls, ...unseen.localCalls, ...looped.remoteCalls, ...looped.localCalls].filter(({ name }) => name === "sessions.adopt")).toEqual([])
  unseen.merger.stop()
  looped.merger.stop()
})

test("a board is tended on the machine holding its Tendy, Home's on the home machine, and Home's Tendy is chosen on the home machine", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const edit = { kind: "remove", region: "asks" }
  await routed.procedures["gardens.board.propose"]!({ garden: "session-remote", edit }, user)
  await routed.procedures["gardens.board.propose"]!({ garden: "home", edit }, user)
  await routed.procedures["gardens.board.propose"]!({ garden: "session-local", edit }, user)
  expect(remoteCalls.filter(({ name }) => name === "gardens.board.propose").map(({ input }) => input.garden)).toEqual(["session-remote"])
  expect(localCalls.filter(({ name }) => name === "gardens.board.propose").map(({ input }) => (input as { garden: string }).garden)).toEqual(["home", "session-local"])
  await routed.procedures["gardens.home.set"]!({ tendy: { kind: "tendy", id: "session-remote" } }, user)
  expect(localCalls.filter(({ name }) => name === "gardens.home.set").map(({ input }) => input)).toEqual([{ tendy: { kind: "tendy", id: "session-remote" } }])
})

test("a stop for a remote session it already knows goes to its machine at once, without waiting on the archive listings, with a stop's deadline", async () => {
  const stalled = Promise.withResolvers<unknown>()
  const { remoteCalls, routed } = world({ remoteRpc: async name => name === "sessions.archived" ? stalled.promise : { stopping: true, withdrawn: [] } })
  const answer = await routed.procedures["sessions.recall"]!({ id: "session-remote" }, { caller: { kind: "user" } })
  expect(answer).toEqual({ stopping: true, withdrawn: [] })
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "sessions.recall", input: { id: "session-remote" }, deadlineMs: 15_000 },
  ])
  stalled.resolve({ sessions: [] })
})

test("a session's agent info, polled while its surface is open, asks no machine for its archive when the session is live on one", async () => {
  const { remoteCalls, routed } = world({ remoteRpc: async name => name === "sessions.archived" ? { sessions: [] } : { remote: name } })
  for (let poll = 0; poll < 3; poll += 1) {
    expect(await routed.procedures["sessions.agentInfo"]!({ id: "session-remote" }, { caller: { kind: "user" } })).toEqual({ remote: "sessions.agentInfo" })
  }
  expect(remoteCalls.map(({ name }) => name)).toEqual(["sessions.agentInfo", "sessions.agentInfo", "sessions.agentInfo"])
})

test("board.patch follows the session it names; an agent's own is always local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const ops = [{ op: "clear" }]
  const user = { caller: { kind: "user" as const } }
  await routed.procedures["board.patch"]!({ session: "session-remote", board: "plan", ops }, user)
  await routed.procedures["board.patch"]!({ session: "session-local", board: "plan", ops }, user)
  await routed.procedures["board.patch"]!(
    { board: "plan", ops },
    { caller: { kind: "agent", sessionId: "session-remote", callsign: "called-session-remote", stationId: "workers", token: "t" } },
  )
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "board.patch", input: { session: "session-remote", board: "plan", ops } },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "board.patch", input: { session: "session-local", board: "plan", ops } },
    { name: "board.patch", input: { board: "plan", ops } },
  ])
})

test("an app's listen for page captures on a remote session's board is held past the unary deadline, for the whole listen", async () => {
  const { remoteCalls, routed } = world()
  await routed.procedures["boards.capture.listen"]!({ session: "session-remote", board: "plan" }, { caller: { kind: "user" } })
  expect(remoteCalls.filter(({ name }) => name === "boards.capture.listen")).toEqual([
    { name: "boards.capture.listen", input: { session: "session-remote", board: "plan" }, deadlineMs: 20_000 + 10_000 },
  ])
})

test("a board read as an image on a remote session is held for its page captures; a read as data keeps the unary deadline", async () => {
  const { remoteCalls, routed } = world()
  await routed.procedures["board.read"]!({ session: "session-remote", board: "plan", as: "image" }, { caller: { kind: "user" } })
  await routed.procedures["board.read"]!({ session: "session-remote", board: "plan" }, { caller: { kind: "user" } })
  expect(remoteCalls.filter(({ name }) => name === "board.read")).toEqual([
    { name: "board.read", input: { session: "session-remote", board: "plan", as: "image" }, deadlineMs: 4_000 + 10_000 },
    { name: "board.read", input: { session: "session-remote", board: "plan" } },
  ])
})

test("a board a station holds follows that station's machine, and so does a viewer's presence on it", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const ops = [{ op: "clear" }]
  await routed.procedures["board.patch"]!({ station: "workers", board: "plan", ops }, user)
  await routed.procedures["board.patch"]!({ station: "local", board: "plan", ops }, user)
  await routed.procedures["boards.present"]!({ station: "workers", board: "plan", viewer: "v-1" }, user)
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived").map(({ name, input }) => ({ name, station: input.station }))).toEqual([
    { name: "board.patch", station: "workers" },
    { name: "boards.present", station: "workers" },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "board.patch", input: { station: "local", board: "plan", ops } },
  ])
})

test("a board's comments follow the session that holds the board, like a patch; an agent's own are local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const names = [
    "board.comments.list",
    "board.comments.draft",
    "board.comments.send",
    "board.comments.reply",
    "board.comments.resolve",
    "board.comments.clearResolved",
    "board.comments.delete",
  ] as const
  for (const name of names) {
    await routed.procedures[name]!({ session: "session-remote", board: "plan" }, user)
    await routed.procedures[name]!({ session: "session-local", board: "plan" }, user)
  }
  await routed.procedures["board.comments.reply"]!(
    { board: "plan", comment: "bc-1", body: "done" },
    { caller: { kind: "agent", sessionId: "session-remote", callsign: "called-session-remote", stationId: "workers", token: "t" } },
  )
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual(
    names.map((name) => ({ name, input: { session: "session-remote", board: "plan" } })),
  )
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    ...names.map((name) => ({ name, input: { session: "session-local", board: "plan" } })),
    { name: "board.comments.reply", input: { board: "plan", comment: "bc-1", body: "done" } },
  ])
})

test("boards.present and boards.absent follow the session like a patch does", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  const viewer = { kind: "phone", name: "Brian's phone" }
  await routed.procedures["boards.present"]!({ session: "session-remote", board: "plan", viewer }, user)
  await routed.procedures["boards.absent"]!({ session: "session-local", board: "plan", viewer }, user)
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "boards.present", input: { session: "session-remote", board: "plan", viewer } },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "boards.absent", input: { session: "session-local", board: "plan", viewer } },
  ])
})

test("a forwarded hand carries the name the reading daemon settled on", async () => {
  const { remoteCalls, routed } = world()
  const nameless = { kind: "desktop", id: "stage" }
  await routed.procedures["boards.present"]!(
    { session: "session-remote", board: "plan", viewer: nameless },
    { caller: { kind: "user" as const } },
  )
  await routed.procedures["boards.present"]!(
    { session: "session-remote", board: "plan", viewer: { kind: "phone", id: "page" } },
    { caller: { kind: "device" as const, deviceId: "dev-1", name: "Brian's phone" } },
  )
  expect(
    remoteCalls.filter(({ name }) => name === "boards.present").map(({ input }) => input),
  ).toEqual([
    { session: "session-remote", board: "plan", viewer: { kind: "desktop", id: "stage", name: machineHostname() } },
    { session: "session-remote", board: "plan", viewer: { kind: "phone", id: "page", name: "Brian's phone" } },
  ])
})

test("a machine's checks switch follows its checker from the app, and a phone is refused before anything is forwarded", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const off = { stationId: "workers", checks: "off" }
  await expect(routed.procedures["permissions.switch"]!(off, { caller: { kind: "device" as const, deviceId: "dev-1", name: "Brian's phone" } })).rejects.toThrow("The switch for a machine's checks is the desktop's alone.")
  expect(remoteCalls.filter(({ name }) => name === "permissions.switch")).toEqual([])
  expect(localCalls.filter(({ name }) => name === "permissions.switch")).toEqual([])
  await routed.procedures["permissions.switch"]!(off, { caller: { kind: "user" as const } })
  expect(remoteCalls.filter(({ name }) => name === "permissions.switch").map(({ input }) => input)).toEqual([expect.objectContaining(off)])
})

test("stations.configureDefaults follows the station to the machine holding it", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const execution = { caller: { kind: "user" as const } }
  await routed.procedures["stations.configureDefaults"]!(
    { stationId: "workers", model: { provider: "litellm", modelId: "gpt-5.6" } },
    execution,
  )
  expect(localCalls).toEqual([])
  expect(remoteCalls.map((call) => call.name)).toEqual(["stations.configureDefaults"])
  expect(remoteCalls[0]?.input).toMatchObject({
    stationId: "workers",
    model: { provider: "litellm", modelId: "gpt-5.6" },
  })
  await routed.procedures["stations.configureDefaults"]!(
    { stationId: "planner", model: null },
    execution,
  )
  expect(localCalls.map((call) => call.name)).toEqual(["stations.configureDefaults"])
})

test("a remote station's requests are read where the station is held; the rest stay local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const execution = { caller: { kind: "user" as const } }
  await routed.procedures["requests.list"]!({ stationId: "workers" }, execution)
  expect(localCalls).toEqual([])
  expect(remoteCalls.map(({ name, input }) => [name, input])).toEqual([["requests.list", { stationId: "workers" }]])
  await routed.procedures["requests.list"]!({ stationId: "planner" }, execution)
  await routed.procedures["requests.list"]!({ id: "req-1" }, execution)
  await routed.procedures["requests.list"]!({}, { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "tok-s-1" } })
  expect(localCalls.map(({ input }) => input)).toEqual([{ stationId: "planner" }, { id: "req-1" }, {}])
  expect(remoteCalls).toHaveLength(1)
})

test("the person's Refuse on a remote station's row is answered where the station is held; a settle naming no station, or a local one, stays local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const execution = { caller: { kind: "user" as const } }
  await routed.procedures["requests.settle"]!({ id: "file-l-1", stationId: "workers", refusal: "Later." }, execution)
  expect(localCalls).toEqual([])
  expect(remoteCalls.map(({ name, input }) => [name, input])).toEqual([["requests.settle", { id: "file-l-1", stationId: "workers", refusal: "Later." }]])
  await routed.procedures["requests.settle"]!({ id: "file-l-2", stationId: "planner", refusal: "Later." }, execution)
  await routed.procedures["requests.settle"]!({ id: "file-l-3", refusal: "Later." }, execution)
  await routed.procedures["requests.settle"]!({ id: "file-l-4", stationId: "workers", result: {} }, { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "tok-s-1" } })
  expect(localCalls.map(({ name, input }) => [name, input])).toEqual([
    ["requests.settle", { id: "file-l-2", stationId: "planner", refusal: "Later." }],
    ["requests.settle", { id: "file-l-3", refusal: "Later." }],
    ["requests.settle", { id: "file-l-4", stationId: "workers", result: {} }],
  ])
  expect(remoteCalls).toHaveLength(1)
})

test("a session started through a station's action on a picked program, and the picker's read, follow the station to the machine holding it (AG-03)", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const execution = { caller: { kind: "user" as const } }
  await routed.procedures["stations.start"]!(
    { stationId: "workers", action: "delegate", input: { goal: "hi" }, program: "codex" },
    execution,
  )
  await routed.procedures["stations.programs"]!({ stationId: "workers" }, execution)
  await routed.procedures["stations.models"]!({ stationId: "workers", program: "claude-code" }, execution)
  expect(localCalls).toEqual([])
  expect(remoteCalls.map((call) => call.name)).toEqual(["stations.start", "stations.programs", "stations.models"])
  expect(remoteCalls[0]?.input).toMatchObject({ stationId: "workers", action: "delegate", program: "codex" })
  await routed.procedures["stations.start"]!({ stationId: "planner", action: "delegate", program: "pi" }, execution)
  await routed.procedures["stations.programs"]!({ stationId: "planner" }, execution)
  await routed.procedures["stations.models"]!({ stationId: "planner", program: "pi" }, execution)
  expect(localCalls.map((call) => call.name)).toEqual(["stations.start", "stations.programs", "stations.models"])
})

test("DAY-07: an agent's call to a remote station's action is admitted at this daemon before it crosses; the person's and a forwarded identity's are not admitted here", async () => {
  const admitted: unknown[] = []
  const { remoteCalls, routed } = world({ admitAgentAction: async (call, forward) => {
    admitted.push(call)
    return call.action === "refused" ? Promise.reject(new Error("The Tend session credential has no current grant for that procedure.")) : forward()
  } })
  const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "day", token: "t" } }
  await routed.resolveProcedure("actions.workers.run")!({ value: 1 }, agent)
  await expect(routed.resolveProcedure("actions.workers.refused")!({}, agent)).rejects.toThrow("no current grant")
  await routed.resolveProcedure("actions.workers.run")!({ value: 2 }, { caller: { kind: "user" as const } })
  await routed.resolveProcedure("actions.workers.run")!({ value: 3 }, { caller: { kind: "agent" as const, sessionId: "s-far", callsign: "called-s-far", stationId: "day", forwarded: true as const } })
  expect(admitted).toEqual([
    { sessionId: "s-1", stationId: "day", station: "workers", action: "run", input: { value: 1 } },
    { sessionId: "s-1", stationId: "day", station: "workers", action: "refused", input: {} },
  ])
  expect(remoteCalls.filter((call) => call.name.startsWith("actions.")).map((call) => call.input)).toEqual([{ value: 1 }, { value: 2 }, { value: 3 }])
})

test("remote verbs and actions cross the tunnel with the retained invocation id", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const execution = {
    retainedInvocationId: "invocation-1",
    caller: { kind: "user" as const },
  }

  await routed.procedures["sessions.spawn"]!(
    { stationId: "workers", displayName: "Ticket", launch: { executable: "pi" } },
    execution,
  )
  await routed.resolveProcedure("actions.workers.run")!({ value: 1 }, execution)

  expect(localCalls).toEqual([])
  expect(remoteCalls).toEqual([
    {
      name: "sessions.spawn",
      input: {
        stationId: "workers",
        displayName: "Ticket",
        launch: { executable: "pi" },
        invocationId: "invocation-1",
      },
      deadlineMs: 130_000,
    },
    {
      name: "actions.workers.run",
      input: { value: 1, invocationId: "invocation-1" },
      deadlineMs: 12 * 60_000 + 10_000,
    },
  ])
})

test("a forwarded remote action keeps the originating agent identity and callsign", async () => {
  const root = await temporary.create("tend-remote-action-caller-")
  const machineId = "brian@dev.internal"
  const hostingSocket = join(root, "hosting.sock")
  const readingSocket = join(root, "reading.sock")
  const hostingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "hosting"),
  })
  const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "reading"),
  })
  const hostingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: hostingSocket,
    writer: hostingWriter,
    procedures: {},
    resolveProcedure: (name) =>
      name === "actions.workers.run"
        ? async (_input, execution) => {
            const caller = execution?.caller
            return caller?.kind === "agent"
              ? {
                  caller: {
                    kind: "agent",
                    sessionId: caller.sessionId,
                    callsign: caller.callsign,
                    stationId: caller.stationId,
                  },
                }
              : { caller: { kind: "user" } }
          }
        : undefined,
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: hostingSocket,
    machineId,
  })
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 1,
        draw: null,
        childRoles: [],
        view: null,
        sessions: [],
        frame: null,
      },
    ],
  })
  const routed = createRemoteProcedureRouter({
    local: {},
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({
        fingerprint: fingerprint ?? "synced",
        revision: 1,
      }),
      clientForStation: (stationId) =>
        stationId === "workers" ? client : undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (candidate) =>
        candidate === machineId ? client : undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const token = "a".repeat(32)
  const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: readingSocket,
    writer: readingWriter,
    procedures: routed.procedures,
    resolveProcedure: routed.resolveProcedure,
    resolveAgent: (candidate) =>
      candidate === token
        ? { sessionId: "session-local", stationId: "local", callsign: "amber-otter" }
        : undefined,
  })
  const unixFetch = fetch as typeof fetch & {
    (
      url: string | URL | Request,
      init: RequestInit & { readonly unix: string },
    ): Promise<Response>
  }

  try {
    const response = await unixFetch(
      "http://tend.local/v1/rpc/actions.workers.run",
      {
        unix: readingSocket,
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ invocationId: "forwarded-agent-1" }),
      },
    )

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      caller: {
        kind: "agent",
        sessionId: "session-local",
        callsign: "amber-otter",
        stationId: "local",
      },
    })
    const remoteInvocationKeys = Object.keys(
      hostingWriter.current().invocations,
    )
    expect(remoteInvocationKeys).toHaveLength(1)
    expect(JSON.parse(remoteInvocationKeys[0]!)[0]).toBe("agent")
    expect(remoteInvocationKeys[0]).not.toContain(token)
  } finally {
    await readingServer.stop()
    await hostingServer.stop()
    merger.stop()
    await readingWriter.close()
    await hostingWriter.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("an agent's mail crosses to the daemon holding its recipient as a forwarded identity; a forged or misused identity is refused there", async () => {
  const root = await temporary.create("tend-remote-mail-caller-")
  const machineId = "brian@dev.internal"
  const hostingSocket = join(root, "hosting.sock")
  const readingSocket = join(root, "reading.sock")
  const hostingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "hosting") })
  const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "reading") })
  const answer: Procedure = async (input, execution) => ({ input, caller: execution?.caller })
  const hostingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"), socketPath: hostingSocket, writer: hostingWriter,
    procedures: { "sessions.send": answer, "sessions.archive": answer } })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers, socketPath: hostingSocket, machineId })
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("prs", "PRs")
  machine.beginStream("daemon", "stream").publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, stations: [{ id: "prs", title: "PRs", updatedRevision: 1, draw: null, childRoles: [], view: null, frame: null,
    sessions: [{ id: "sess-b05600b5-e434", callsign: "sage-yak", identityRevision: 0, displayName: "PRs lead", alive: true, machine: machineId, terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, board: { template: { id: "garden", regions: [] }, proposals: [] } }] }] })
  const routed = createRemoteProcedureRouter({
    local: { "sessions.send": async () => { throw new Error('The session "sage-yak" does not exist.') } },
    localAction: () => undefined,
    view: merger,
    remote: { activate: async () => ({ fingerprint: "synced", revision: 1 }), clientForStation: () => client, updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (candidate) => candidate === machineId ? client : undefined, terminalForStation: () => "zellij",
      machineIds: () => [machineId], wrapAttach: (_machineId, command) => command },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const token = "b".repeat(32)
  const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: TEST_IDS, clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"), socketPath: readingSocket, writer: readingWriter,
    procedures: routed.procedures, resolveProcedure: routed.resolveProcedure,
    resolveAgent: (candidate) => candidate === token ? { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" } : undefined })
  const unixFetch = fetch as typeof fetch & { (url: string | URL | Request, init: RequestInit & { readonly unix: string }): Promise<Response> }
  const post = (socket: string, name: string, authorization: string, body: unknown) => unixFetch(`http://tend.local/v1/rpc/${name}`, {
    unix: socket, method: "POST", headers: { authorization, "content-type": "application/json" }, body: JSON.stringify(body) })
  const forged = (name: string, payload: unknown) => post(hostingSocket, name, `Tend-Forwarded ${Buffer.from(JSON.stringify(payload)).toString("base64url")}`, { id: "sess-b05600b5-e434", body: "x" })

  try {
    const sent = await post(readingSocket, "sessions.send", `Bearer ${token}`, { id: "sage-yak", body: "correction", requestId: "r-1", delivery: "steer", when: "now" })
    expect(sent.status).toBe(200)
    expect(await sent.json()).toEqual({
      input: { id: "sess-b05600b5-e434", body: "correction", requestId: "r-1", delivery: "steer", when: "now" },
      caller: { kind: "agent", sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale", forwarded: true },
    })

    const identity = { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" }
    for (const refused of [await forged("sessions.send", { ...identity, machine: "mac" }), await forged("sessions.send", { ...identity, callsign: "not a callsign" }), await forged("sessions.archive", identity)]) {
      expect(refused.status).not.toBe(200)
      expect(await refused.json()).toEqual({ error: { message: "The Tend session credential is invalid." } })
    }
  } finally {
    await readingServer.stop()
    await hostingServer.stop()
    merger.stop()
    await readingWriter.close()
    await hostingWriter.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("a stamped call forwarded to a station the machine is still building stays retryable on both daemons and lands once the station is live", async () => {
  const root = await temporary.create("tend-remote-building-")
  const machineId = "brian@dev.internal"
  const hostingSocket = join(root, "hosting.sock")
  const readingSocket = join(root, "reading.sock")
  const hostingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "hosting"),
  })
  const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "reading"),
  })
  let live = false
  let calls = 0
  const hostingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: hostingSocket,
    writer: hostingWriter,
    procedures: {},
    resolveProcedure: (name) =>
      name === "actions.workers.run"
        ? async () => {
            calls += 1
            if (!live) throw new StationBuilding("workers")
            return { ran: calls }
          }
        : undefined,
  })
  const client = createDaemonChannelClient({ now: testClock({ startsAt: 0 }).now, timers: testClock({ startsAt: 0 }).timers,
    socketPath: hostingSocket,
    machineId,
  })
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [{ id: "workers", title: "Workers", updatedRevision: 1, draw: null, childRoles: [], view: null, sessions: [], frame: null }],
  })
  const routed = createRemoteProcedureRouter({
    local: {},
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: (stationId) => stationId === "workers" ? client : undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (candidate) => candidate === machineId ? client : undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: readingSocket,
    writer: readingWriter,
    procedures: routed.procedures,
    resolveProcedure: routed.resolveProcedure,
  })
  const unixFetch = fetch as typeof fetch & {
    (url: string | URL | Request, init: RequestInit & { readonly unix: string }): Promise<Response>
  }
  const call = (socket: string, body: Record<string, unknown>) => unixFetch("http://tend.local/v1/rpc/actions.workers.run", {
    unix: socket, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  })

  try {
    const plain = await call(hostingSocket, {})
    expect(plain.status).toBe(400)
    expect((await plain.json()).error.message).toBe('The station "workers" is still building; it takes calls once it is live.')

    const building = await call(readingSocket, { invocationId: "while-building" })
    expect(building.status).toBe(500)
    await building.body?.cancel()
    expect(hostingWriter.current().invocations).toEqual({})
    expect(readingWriter.current().invocations).toEqual({})

    live = true
    const retried = await call(readingSocket, { invocationId: "while-building" })
    expect(retried.status).toBe(200)
    expect(await retried.json()).toEqual({ ran: 3 })
  } finally {
    await readingServer.stop()
    await hostingServer.stop()
    merger.stop()
    await readingWriter.close()
    await hostingWriter.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("ordinary replay-capable remote calls carry their stable invocation identity", async () => {
  const { remoteCalls, routed } = world()
  const execution = {
    invocationId: '["user","ordinary-1"]',
    caller: { kind: "user" as const },
  }

  await routed.procedures["sessions.spawn"]!(
    { stationId: "workers", displayName: "Ticket", launch: { executable: "pi" } },
    execution,
  )
  await routed.resolveProcedure("actions.workers.run")!({ value: 1 }, execution)

  expect(remoteCalls.map(({ input }) => input.invocationId)).toEqual([
    '["user","ordinary-1"]',
    '["user","ordinary-1"]',
  ])
})

test("an ambiguous remote response stays an infrastructure failure for replay, carrying the machine sentence", async () => {
  const machineId = "brian@dev.internal"
  const { routed } = world({
    remoteRpc: async () => {
      throw new MachineUnavailable({ machineId })
    },
  })

  await expect(
    routed.procedures["sessions.spawn"]!(
      { stationId: "workers", displayName: "Ticket", launch: { executable: "pi" } },
      { invocationId: '["user","lost-1"]', caller: { kind: "user" } },
    ),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
})

test("a lost ordinary remote spawn response replays without spawning twice", async () => {
  await expectLostResponseReplay({
    name: "sessions.spawn",
    input: {
      stationId: "workers",
      displayName: "Ticket",
      launch: { executable: "pi" },
    },
    invocationId: "spawn-ordinary",
  })
})

test("a lost retained remote spawn response replays without spawning twice", async () => {
  await expectLostResponseReplay({
    name: "sessions.spawn",
    input: {
      stationId: "workers",
      displayName: "Ticket",
      launch: { executable: "pi" },
    },
    invocationId: "spawn-retained",
    retainAnswer: true,
  })
})

test("a lost ordinary remote session response replays without applying twice", async () => {
  await expectLostResponseReplay({
    name: "sessions.archive",
    input: { id: "session-remote" },
    invocationId: "archive-ordinary",
  })
})

test("a lost retained remote session response replays without applying twice", async () => {
  await expectLostResponseReplay({
    name: "sessions.archive",
    input: { id: "session-remote" },
    invocationId: "archive-retained",
    retainAnswer: true,
  })
})

test("a lost ordinary remote action response replays without running twice", async () => {
  await expectLostResponseReplay({
    name: "actions.workers.run",
    input: { value: 1 },
    invocationId: "action-ordinary",
  })
})

test("a lost retained remote action response replays without running twice", async () => {
  await expectLostResponseReplay({
    name: "actions.workers.run",
    input: { value: 1 },
    invocationId: "action-retained",
    retainAnswer: true,
  })
})

test("an unreachable declared remote station never falls through to local execution", async () => {
  const machineId = "brian@dev.internal"
  let localCalls = 0
  const view = createInstallationView({ local: localSource })
  view.machine(machineId, "dev-brian").registerStation("workers", "Workers")
  const unavailable = createRemoteProcedureRouter({
    local: {
      "sessions.spawn": async () => {
        localCalls += 1
        return { local: true }
      },
    },
    localAction: () => undefined,
    view,
    remote: {
      activate: async () => {
        throw new MachineUnavailable({ machineId })
      },
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(
    unavailable.procedures["sessions.spawn"]!({
      stationId: "workers",
      displayName: "Ticket",
      launch: { executable: "pi" },
    }),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  expect(localCalls).toBe(0)
})

test("an unreachable remote station answers with the cause its last connect failed on", async () => {
  const machineId = "brian@dev.internal"
  let localCalls = 0
  const view = createInstallationView({ local: localSource })
  view.machine(machineId, "dev-brian").registerStation("workers", "Workers")
  const unavailable = createRemoteProcedureRouter({
    local: {
      "sessions.spawn": async () => {
        localCalls += 1
        return { local: true }
      },
    },
    localAction: () => undefined,
    view,
    remote: {
      activate: async () => {
        throw new MachineUnavailable({ machineId })
      },
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => "its Tend service has settings this build doesn't recognise (50-CPUWeight.conf)",
      clientForMachine: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(
    unavailable.procedures["sessions.spawn"]!({
      stationId: "workers",
      displayName: "Ticket",
      launch: { executable: "pi" },
    }),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable: its Tend service has settings this build doesn't recognise (50-CPUWeight.conf).`)
  expect(localCalls).toBe(0)
})

test("an action on a frozen row of an updating machine is refused with the updating sentence", async () => {
  const machineId = "brian@dev.internal"
  const view = createInstallationView({ local: localSource })
  const machine = view.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  const remoteCalls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name) => { remoteCalls.push(name); return {} },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  let update: MachineUpdate | null = { label: "dev-brian", to: "0.0.1-alpha.86" }
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.spawn": async () => { throw new Error("a remote station must not spawn locally") },
    },
    localAction: () => undefined,
    view,
    remote: {
      activate: async () => { throw new MachineUnavailable({ machineId }) },
      clientForStation: () => client,
      clientForMachine: () => client,
      updatingTo: () => update, unreachableCause: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(routed.resolveProcedure("actions.workers.start")!({})).rejects.toThrow("dev-brian is updating to alpha.86")
  await expect(routed.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Ticket", launch: { executable: "pi" } }))
    .rejects.toThrow("dev-brian is updating to alpha.86")
  expect(remoteCalls).toEqual([])

  update = null
  await routed.resolveProcedure("actions.workers.start")!({})
  expect(remoteCalls).toEqual(["actions.workers.start"])
})

test("a read on an updating machine is still forwarded to its client", async () => {
  const machineId = "brian@dev.internal"
  const view = createInstallationView({ local: localSource })
  view.machine(machineId, "dev-brian").registerStation("workers", "Workers")
  const remoteCalls: string[] = []
  const client: DaemonChannelClient = {
    openConversationStream: async () => { throw new Error("no conversation stream in this fixture") },
    rpc: async (name) => { remoteCalls.push(name); return { requests: [] } },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async () => {},
  }
  const routed = createRemoteProcedureRouter({
    local: {
      "requests.list": async () => { throw new Error("a remote station must not list locally") },
      "requests.settle": async () => { throw new Error("a remote station must not settle locally") },
      "stations.models": async () => { throw new Error("a remote station must not list models locally") },
    },
    localAction: () => undefined,
    view,
    remote: {
      activate: async () => { throw new MachineUnavailable({ machineId }) },
      clientForStation: () => client,
      clientForMachine: () => client,
      updatingTo: () => ({ label: "dev-brian", to: "0.0.1-alpha.86" }), unreachableCause: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(routed.procedures["requests.list"]!({ stationId: "workers" })).resolves.toEqual({ requests: [] })
  await routed.procedures["stations.models"]!({ stationId: "workers" })
  await expect(routed.procedures["requests.settle"]!({ stationId: "workers", id: "r1" })).rejects.toThrow("dev-brian is updating to alpha.86")
  expect(remoteCalls).toEqual(["requests.list", "stations.models"])
})

test("an unreachable retained remote session never falls through to local execution", async () => {
  const machineId = "brian@dev.internal"
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 1,
        draw: null,
        childRoles: [],
        view: null,
        sessions: [
          {             id: "session-remote",
            callsign: "called-session-remote",
            identityRevision: 0,
            displayName: "Remote",
            alive: true,
            machine: machineId,
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
          },
        ],
        frame: null,
      },
    ],
  })
  let localCalls = 0
  const unavailable = createRemoteProcedureRouter({
    local: {
      "sessions.archive": async () => {
        localCalls += 1
      },
    },
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async () => {
        throw new MachineUnavailable({ machineId })
      },
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(
    unavailable.procedures["sessions.archive"]!({ id: "session-remote" }),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  expect(localCalls).toBe(0)
})

test("a live local session routes local while an archive-owning machine is unreachable", async () => {
  const machineId = "brian@unavailable.internal"
  const localCalls: string[] = []
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.archived": async () => ({ sessions: [] }),
      "sessions.archive": async () => {
        localCalls.push("sessions.archive")
      },
      "sessions.prompt": async () => {
        localCalls.push("sessions.prompt")
        return { accepted: true }
      },
      "board.read": async () => {
        localCalls.push("board.read")
        return { board: "plan" }
      },
    },
    localAction: () => undefined,
    view: createInstallationView({ local: localSource }),
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: () => undefined,
      terminalForStation: () => undefined,
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await routed.procedures["sessions.archive"]!({ id: "session-local" })
  await expect(
    routed.procedures["board.read"]!({ session: "session-local", board: "plan" }),
  ).resolves.toEqual({ board: "plan" })
  await expect(
    routed.procedures["sessions.prompt"]!({ id: "session-local", text: "hi" }),
  ).resolves.toEqual({ accepted: true })
  expect(localCalls).toEqual(["sessions.archive", "board.read", "sessions.prompt"])

  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [],
    unreachable: [{ machineId, detail: `The machine "${machineId}" is unreachable.` }],
  })
})

test("a machine whose archive read runs past its deadline is listed as unreachable, not a failed listing", async () => {
  const fixture = world({ remoteRpc: async (name) => {
    if (name === "sessions.archived") {
      throw new MachineUnavailable({ machineId: "brian@dev.internal", reason: "deadline", waited: { procedure: "sessions.archived", ms: 5_000 } })
    }
    return {}
  } })
  await expect(fixture.routed.procedures["sessions.archived"]!({})).resolves.toMatchObject({
    unreachable: [{ machineId: "brian@dev.internal" }],
  })
  fixture.merger.stop()
})

test("a known remote archive collision remains refused while that machine is offline and clears after successful refresh", async () => {
  let offline = false, duplicate = true
  const test = world({ remoteRpc: async name => {
    if (offline) throw new MachineUnavailable({ machineId: "brian@dev.internal" })
    return name === "sessions.archived" ? { sessions: duplicate ? [{ id: "session-local", stationId: "retired", displayName: "Duplicate" }] : [] } : {}
  } })
  await expect(test.routed.procedures["sessions.archive"]!({ id: "session-local" })).rejects.toThrow("More than one machine")
  offline = true
  await expect(test.routed.procedures["sessions.archive"]!({ id: "session-local" })).rejects.toThrow("More than one machine")
  await expect(test.routed.procedures["sessions.restore"]!({ id: "session-local" })).rejects.toThrow("More than one machine")
  expect(test.localCalls.filter(call => call.name === "sessions.archive" || call.name === "sessions.restore")).toEqual([])
  offline = false; duplicate = false
  await test.routed.procedures["sessions.archive"]!({ id: "session-local" })
  expect(test.localCalls.filter(call => call.name === "sessions.archive")).toHaveLength(1)
  test.merger.stop()
})

test("an older remote archive answer cannot erase a newer known collision", async () => {
  let answer: unknown = { sessions: [] }
  let offline = false
  const fixture = world({ remoteRpc: async name => { if (offline) throw new MachineUnavailable({ machineId: "brian@dev.internal" }); return name === "sessions.archived" ? answer : {} } })
  await fixture.routed.procedures["sessions.archived"]!({})
  const stale = Promise.withResolvers<unknown>()
  answer = stale.promise
  const older = fixture.routed.procedures["sessions.archived"]!({})
  await Promise.resolve()
  answer = { sessions: [{ id: "session-local", stationId: "retired", displayName: "Newly observed claim" }] }
  await fixture.routed.procedures["sessions.archived"]!({})
  await expect(fixture.routed.procedures["sessions.archive"]!({ id: "session-local" })).rejects.toThrow("More than one machine")
  stale.resolve({ sessions: [] })
  await older
  offline = true
  await expect(fixture.routed.procedures["sessions.archive"]!({ id: "session-local" })).rejects.toThrow("More than one machine")
  expect(fixture.localCalls.filter(call => call.name === "sessions.archive")).toEqual([])
  fixture.merger.stop()
})

test("a session live only on an unreachable machine still refuses, never falling through", async () => {
  const machineId = "brian@unavailable.internal"
  const merger = createInstallationView({ local: localSource })
  const machine = merger.machine(machineId, "dev-brian")
  machine.registerStation("workers", "Workers")
  machine.beginStream("daemon", "stream").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "workers",
        title: "Workers",
        updatedRevision: 1,
        draw: null,
        childRoles: [],
        view: null,
        sessions: [
          {             id: "session-remote",
            callsign: "called-session-remote",
            identityRevision: 0,
            displayName: "Remote",
            alive: true,
            machine: machineId,
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
          },
        ],
        frame: null,
      },
    ],
  })
  let localCalls = 0
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.archived": async () => ({ sessions: [] }),
      "board.read": async () => {
        localCalls += 1
      },
      "sessions.prompt": async () => {
        localCalls += 1
      },
    },
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async () => {
        throw new MachineUnavailable({ machineId })
      },
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: () => undefined,
      terminalForStation: () => "zellij",
      machineIds: () => [machineId],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(
    routed.procedures["board.read"]!({ session: "session-remote", board: "plan" }),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  await expect(
    routed.procedures["sessions.prompt"]!({ id: "session-remote", text: "hi" }),
  ).rejects.toThrow(`The machine "${machineId}" is unreachable.`)
  expect(localCalls).toBe(0)
})

test("a local station reload stays local through the installation view", async () => {
  const { localCalls, remoteCalls, routed } = world()

  await expect(
    routed.procedures["host.reload"]!({
      stationId: "local",
      expectedFingerprint: "fp-local",
    }),
  ).resolves.toEqual({ local: "host.reload" })
  expect(localCalls).toContainEqual({
    name: "host.reload",
    input: { stationId: "local", expectedFingerprint: "fp-local" },
  })
  expect(remoteCalls).toEqual([])
})

test("a retained remote reload replays its exact remote activation after a lost committed response", async () => {
  const root = await temporary.create("tend-remote-reload-")
  const socketPath = join(root, "reader.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "reader") })
  let activations = 0
  let activeFingerprint: string | null = "fp-0"
  const activationInputs: Record<string, unknown>[] = []
  let retainedActivation: Record<string, unknown> | undefined
  let retainedActivationId: string | undefined
  const merger = createInstallationView({ local: localSource })
  const machineId = "brian@dev.internal"
  const client: DaemonChannelClient = {
  openConversationStream: async () => {
    throw new Error("no conversation stream in this fixture")
  },
    rpc: async (name, input) => {
      if (name === "host.sync") {
        return {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          activeFingerprint,
        }
      }
      if (name === "host.activate") {
        if (input.invocationId === undefined) throw new Error("The host refused the activation.")
        activationInputs.push(input)
        if (input.acknowledgeAnswer === true) {
          if (
            input.invocationId !== retainedActivationId ||
            retainedActivation === undefined
          ) {
            throw new Error("unexpected retained activation acknowledgement")
          }
          const receipt = retainedActivation
          retainedActivation = undefined
          retainedActivationId = undefined
          return receipt
        }
        if (
          input.invocationId === retainedActivationId &&
          retainedActivation !== undefined
        ) {
          return retainedActivation
        }
        activations += 1
        activeFingerprint = input.fingerprint as string
        const receipt = {
          fingerprint: input.fingerprint,
          transferDigest: input.transferDigest,
          revision: 9,
        }
        if (input.retainAnswer === true) {
          retainedActivationId = input.invocationId as string
          retainedActivation = receipt
        }
        throw new MachineUnavailable({ machineId })
      }
      throw new Error(`unexpected ${name}`)
    },
    view: async () => "",
    ping: async () => true,
    readSnapshots: async ({ signal }) => {
      await new Promise<void>((resolve) =>
        signal?.addEventListener("abort", () => resolve(), { once: true }),
      )
    },
  }
  const gateway: RemoteMachineGateway = {
    resolve: async () => ({
      id: machineId,
      label: "dev-brian",
      deployDaemon: async () => client,
      wrapAttach: (command) => command,
    }),
    stop: async () => {},
  }
  const ownershipDirectory = join(root, "ownership")
  const remote = createRemoteStationCoordinator({ clock: testClock({ startsAt: 0 }), log: { info: () => {} }, randomId: testIds(0), runtime, carries: carryOwnerWithoutTrees(),
    gateway,
    merger,
    stateDirectory: ownershipDirectory,
    collectFiles: async () => [
      { path: "tend.station.ts", contents: "Ynl0ZXM=" },
    ],
  })
  const declaration = {
    directoryName: "workers",
    directory: "/stations/workers",
    stationId: "workers",
    title: "Workers",
    host: "dev-brian",
    terminalId: "fake", carries: [],
  }
  await remote.syncStation({ ...declaration, fingerprint: "fp-1" })
  await remote.syncStation({ ...declaration, fingerprint: "fp-2" })
  const routed = createRemoteProcedureRouter({
    local: {
      "host.reload": async () => {
        throw new Error("local reload must not run")
      },
    },
    localAction: () => undefined,
    view: merger,
    remote,
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath,
    writer,
    procedures: { "host.reload": routed.procedures["host.reload"]! },
  })
  const reload = () =>
    (fetch as typeof fetch & {
      (url: string, init: RequestInit & { unix: string }): Promise<Response>
    })("http://tend.local/v1/rpc/host.reload", {
      unix: socketPath,
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        stationId: "workers",
        expectedFingerprint: "fp-2",
        invocationId: "remote-reload-1",
        retainAnswer: true,
      }),
    })

  try {
    expect((await reload()).status).toBe(500)
    const ambiguousLedger = await Bun.file(
      join(ownershipDirectory, "remote-station-ownership-v1.json"),
    ).json()
    expect(ambiguousLedger.stations[0].confirmed).toBe(false)
    const retried = await reload()
    expect(retried.status).toBe(200)
    expect(await retried.json()).toEqual({ fingerprint: "fp-2", revision: 9 })
    expect(activations).toBe(1)
    expect(activationInputs).toHaveLength(3)
    expect(activationInputs.map(({ invocationId }) => invocationId)).toEqual([
      '["user","remote-reload-1"]',
      '["user","remote-reload-1"]',
      '["user","remote-reload-1"]',
    ])
    expect(activationInputs.slice(0, 2).map(({ retainAnswer }) => retainAnswer)).toEqual([
      true,
      true,
    ])
    expect(activationInputs[2]?.acknowledgeAnswer).toBe(true)
    expect(retainedActivation).toBeUndefined()
    const confirmedLedger = await Bun.file(
      join(ownershipDirectory, "remote-station-ownership-v1.json"),
    ).json()
    expect(confirmedLedger.stations[0].confirmed).toBe(true)
    expect(writer.current().retainedInvocations).toHaveLength(1)
  } finally {
    await server.stop()
    await remote.stop()
    merger.stop()
    await writer.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("ambiguous station and action routes execute on neither claimant", async () => {
  const { localCalls, merger, remoteCalls, routed } = world()
  merger.setStationCollision(
    "workers",
    'The station "workers" has duplicate declarations.',
  )

  await expect(
    routed.procedures["sessions.spawn"]!({
      stationId: "workers",
      displayName: "Ticket",
      launch: { executable: "pi" },
    }),
  ).rejects.toThrow('The station "workers" has duplicate declarations.')
  await expect(
    routed.resolveProcedure("actions.workers.run")!({}),
  ).rejects.toThrow('The station "workers" has duplicate declarations.')
  await expect(
    routed.procedures["sessions.archive"]!({ id: "session-remote" }),
  ).rejects.toThrow(
    'More than one machine claims the session "session-remote".',
  )
  expect(localCalls).toEqual([])
  expect(remoteCalls).toEqual([])
})

test("session-id verbs route by the owning machine while local sessions stay local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  await routed.procedures["sessions.archive"]!({ id: "session-remote" })
  await routed.procedures["sessions.archive"]!({ id: "session-local" })

  expect(
    remoteCalls.filter(({ name }) => name !== "sessions.archived"),
  ).toEqual([
    {
      name: "sessions.archive",
      input: { id: "session-remote" },
      deadlineMs: 70_000,
    },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual(
    [{ name: "sessions.archive", input: { id: "session-local" } }],
  )
})

test("a delete follows a live session to its machine and outlives the owner's lifecycle hook", async () => {
  const { remoteCalls, routed } = world()
  await routed.procedures["sessions.delete"]!({ id: "session-remote" })

  expect(
    remoteCalls.filter(({ name }) => name !== "sessions.archived"),
  ).toEqual([
    { name: "sessions.delete", input: { id: "session-remote" }, deadlineMs: 70_000 },
  ])
})

test("mail follows the session it addresses, and a parked wait names its own deadline", async () => {
  const { localCalls, remoteCalls, routed } = world()

  await routed.procedures["sessions.send"]!({
    id: "session-remote",
    body: "over the tunnel",
  })
  await routed.procedures["sessions.messages"]!({ id: "session-remote" })
  await routed.procedures["sessions.await"]!({
    session: { id: "session-remote", until: "gone" },
    timeoutMs: 60_000,
  })
  await routed.procedures["sessions.send"]!({
    id: "session-local",
    body: "stays home",
  })
  await routed.procedures["sessions.await"]!({ message: { afterRevision: 0 } })

  expect(
    remoteCalls.filter(({ name }) => name !== "sessions.archived"),
  ).toEqual([
    { name: "sessions.send", input: { id: "session-remote", body: "over the tunnel" } },
    { name: "sessions.messages", input: { id: "session-remote" } },
    {
      name: "sessions.await",
      input: {
        session: { id: "session-remote", until: "gone" },
        timeoutMs: 60_000,
      },
      deadlineMs: 70_000,
    },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "sessions.send", input: { id: "session-local", body: "stays home" } },
    { name: "sessions.await", input: { message: { afterRevision: 0 } } },
  ])
})

const MAC_KEEPER = { caller: { kind: "agent" as const, sessionId: "session-local", callsign: "steady-whale", stationId: "upkeep", token: "local-secret" } }

const mailWorld = (options?: Parameters<typeof world>[0]) => {
  const forwarded: unknown[] = []
  const admitted: unknown[] = []
  const built = world({
    ...options,
    admitAgentMail: async (call, forward) => {
      admitted.push(call)
      return forward()
    },
    remoteRpc: async (name, input, callOptions) => {
      forwarded.push({ name, input, forwardedAgent: callOptions?.forwardedAgent })
      return name === "sessions.archived" ? { sessions: [] } : { delivery: "queue" }
    },
  })
  return { ...built, forwarded, admitted }
}

test("an agent's mail to a session on another machine crosses with the sender's identity, after this daemon admits it", async () => {
  const { forwarded, admitted, localCalls, routed } = mailWorld()

  await routed.procedures["sessions.send"]!({ id: "session-remote", body: "correction" }, MAC_KEEPER)

  expect(admitted).toEqual([{ sessionId: "session-local", stationId: "upkeep", id: "session-remote", resolved: true, input: { id: "session-remote", body: "correction" } }])
  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.send")).toEqual([{
    name: "sessions.send",
    input: { id: "session-remote", body: "correction" },
    forwardedAgent: { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" },
  }])
  expect(localCalls.filter(({ name }) => name === "sessions.send")).toEqual([])
})

test("an agent's mail addressed by a remote session's callsign crosses to that session's machine", async () => {
  const { forwarded, localCalls, routed } = mailWorld()

  await routed.procedures["sessions.send"]!({ id: "called-session-remote", body: "correction" }, MAC_KEEPER)

  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.send")).toEqual([{
    name: "sessions.send",
    input: { id: "session-remote", body: "correction" },
    forwardedAgent: { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" },
  }])
  expect(localCalls.filter(({ name }) => name === "sessions.send")).toEqual([])
})

test("an agent's mail addressed by a remote session's id prefix crosses to that session's machine under its full id", async () => {
  const { forwarded, localCalls, routed } = mailWorld({ remoteSessionId: "sess-b05600b5-7d21" })

  await routed.procedures["sessions.send"]!({ id: "sess-b05600b5", body: "correction" }, MAC_KEEPER)

  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.send")).toEqual([{
    name: "sessions.send",
    input: { id: "sess-b05600b5-7d21", body: "correction" },
    forwardedAgent: { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" },
  }])
  expect(localCalls.filter(({ name }) => name === "sessions.send")).toEqual([])
})

test("an agent's mail to a session no machine holds, or to a local callsign, stays here", async () => {
  const { forwarded, admitted, localCalls, routed } = mailWorld()

  await routed.procedures["sessions.send"]!({ id: "sess-nowhere", body: "x" }, MAC_KEEPER)
  await routed.procedures["sessions.send"]!({ id: "called-session-local", body: "y" }, MAC_KEEPER)

  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.send")).toEqual([])
  expect(admitted).toEqual([])
  expect(localCalls.filter(({ name }) => name === "sessions.send").map(({ input }) => input)).toEqual([
    { id: "sess-nowhere", body: "x" },
    { id: "called-session-local", body: "y" },
  ])
})

test("an agent's mail to a session on a machine out of reach says the machine is unreachable", async () => {
  const { localCalls, routed } = mailWorld({ clientless: true })

  await expect(routed.procedures["sessions.send"]!({ id: "called-session-remote", body: "x" }, MAC_KEEPER))
    .rejects.toThrow(machineUnreachableMessage("brian@dev.internal"))
  expect(localCalls.filter(({ name }) => name === "sessions.send")).toEqual([])
})

test("an agent's other session verbs on a remote session stay on its own machine", async () => {
  const { forwarded, localCalls, routed } = mailWorld()

  await routed.procedures["sessions.archive"]!({ id: "session-remote" }, MAC_KEEPER)

  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.archive")).toEqual([])
  expect(localCalls.filter(({ name }) => name === "sessions.archive")).toEqual([{ name: "sessions.archive", input: { id: "session-remote" } }])
})

test("a forwarded wait without a stated bound still outlives the unary deadline", async () => {
  const { remoteCalls, routed } = world()

  await routed.procedures["sessions.await"]!({
    session: { id: "session-remote", until: "resting" },
  })
  await routed.procedures["sessions.await"]!({
    session: { id: "session-remote", until: "resting" },
    timeoutMs: 9 * 60 * 60 * 1000,
  })

  expect(
    remoteCalls
      .filter(({ name }) => name === "sessions.await")
      .map(({ deadlineMs }) => deadlineMs),
  ).toEqual([10 * 60 * 1000 + 10_000, 2 * 60 * 60 * 1000 + 10_000])
})

test("every session-addressed route refuses a remote live session colliding with a local archive", async () => {
  const { localCalls, remoteCalls, routed } = world({
    localArchived: [
      {
        stationId: "local",
        id: "session-remote",
        callsign: "called-session-remote",
        identityRevision: 0,
        displayName: "Archived duplicate",
      },
    ],
  })

  for (const name of [
    "sessions.revive",
    "sessions.draw",
    "sessions.archive",
    "sessions.rename",
    "sessions.move",
    "sessions.attach",
  ]) {
    await expect(
      routed.procedures[name]!({
        id: "session-remote",
        ...(name === "sessions.move" ? { stationId: "workers" } : {}),
      }),
    ).rejects.toThrow(
      'More than one machine claims the session "session-remote".',
    )
  }
  expect(localCalls).toEqual(
    Array.from({ length: 6 }, () => ({
      name: "sessions.archived",
      input: {},
    })),
  )
  expect(remoteCalls).toEqual(
    Array.from({ length: 6 }, () => ({
      name: "sessions.archived",
      input: {},
    })),
  )
})

test("a session id present on multiple machines executes nowhere", async () => {
  const { localCalls, merger, remoteCalls, routed } = world()
  const second = merger.machine("brian@two.internal", "dev-two")
  second.registerStation("reviewers", "Reviewers")
  second.beginStream("daemon-two", "stream-two").publish({
    revision: 1,
    homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } },
    stations: [
      {
        id: "reviewers",
        title: "Reviewers",
        updatedRevision: 1,
        draw: null,
        childRoles: [],
        view: null,
        sessions: [
          {             id: "session-remote",
            callsign: "called-session-remote",
            identityRevision: 0,
            displayName: "Duplicate session",
            alive: true,
            machine: "brian@two.internal",
            terminal: "zellij",
            mail: { revision: 0, count: 0 },
            card: { station: null, agent: null },
            board: { template: { id: "garden", regions: [] }, proposals: [] },
          },
        ],
        frame: null,
      },
    ],
  })

  await expect(
    routed.procedures["sessions.archive"]!({ id: "session-remote" }),
  ).rejects.toThrow(
    'More than one machine claims the session "session-remote".',
  )
  expect(localCalls).toEqual([])
  expect(remoteCalls).toEqual([])
})

test("sessions move within their machine and never cross the machine boundary", async () => {
  const { localCalls, remoteCalls, routed } = world()
  await routed.procedures["sessions.move"]!({
    id: "session-remote",
    stationId: "workers",
  })
  expect(remoteCalls.at(-1)).toEqual({
    name: "sessions.move",
    input: { id: "session-remote", stationId: "workers" },
  })

  await expect(
    routed.procedures["sessions.move"]!({
      id: "session-local",
      stationId: "workers",
    }),
  ).rejects.toThrow("a move is legal only between stations declaring the same machine and terminal")
  await expect(
    routed.procedures["sessions.move"]!({
      id: "session-remote",
      stationId: "local",
    }),
  ).rejects.toThrow("a move is legal only between stations declaring the same machine and terminal")
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual(
    [],
  )
})

test("take-over gets the remote attach argv and wraps it in the existing master", async () => {
  const { routed } = world()
  await expect(
    routed.procedures["sessions.attach"]!({ id: "session-remote" }),
  ).resolves.toEqual({
    argv: [
      "ssh",
      "-S",
      "/tmp/master",
      "--",
      "dev-brian",
      "zellij",
      "attach",
      "remote-1",
    ],
  })
})

test("remote archives merge into the global read and restore routes back to their daemon", async () => {
  const { remoteCalls, routed } = world()
  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [
      { stationId: "workers", id: "archived-remote", callsign: "called-archived-remote", displayName: "Old" },
    ],
    unreachable: [],
  })
  await routed.procedures["sessions.restore"]!({ id: "archived-remote" })
  expect(remoteCalls.at(-1)).toEqual({
    name: "sessions.restore",
    input: { id: "archived-remote" },
    deadlineMs: 70_000,
  })
})

const revisioned = (archive: { revision: string; sessions: unknown[] }) => (input: unknown): unknown =>
  isRecord(input) && input.revision === archive.revision
    ? { unchanged: true, revision: archive.revision }
    : { sessions: archive.sessions, revision: archive.revision }

test("the global archive read asks each machine with the revision it last gave, and answers unchanged while none moved", async () => {
  const localArchive = { revision: "local-1", sessions: [{ stationId: "workers", id: "archived-local", callsign: "called-archived-local", displayName: "Here" }] }
  const remoteArchive = { revision: "remote-1", sessions: [{ stationId: "workers", id: "archived-remote", callsign: "called-archived-remote", displayName: "Old" }] }
  const { localCalls, remoteCalls, routed } = world({
    localArchivedAnswer: revisioned(localArchive),
    remoteRpc: async (name, input) => name === "sessions.archived" ? revisioned(remoteArchive)(input) : {},
  })
  const read = routed.procedures["sessions.archived"]!

  const first = await read({}) as { revision: string; sessions: { id: string }[] }
  expect(first.sessions.map((session) => session.id)).toEqual(["archived-local", "archived-remote"])
  expect(typeof first.revision).toBe("string")
  expect(await read({ revision: first.revision })).toEqual({ unchanged: true, revision: first.revision })
  expect(localCalls.filter((call) => call.name === "sessions.archived").at(-1)?.input).toEqual({ revision: "local-1" })
  expect(remoteCalls.filter((call) => call.name === "sessions.archived").at(-1)?.input).toEqual({ revision: "remote-1" })

  remoteArchive.revision = "remote-2"
  remoteArchive.sessions = [...remoteArchive.sessions, { stationId: "workers", id: "archived-newer", callsign: "called-archived-newer", displayName: "Newer" }]
  const moved = await read({ revision: first.revision }) as { revision: string; sessions: { id: string }[] }
  expect(moved.revision).not.toBe(first.revision)
  expect(moved.sessions.map((session) => session.id)).toEqual(["archived-local", "archived-remote", "archived-newer"])
})

test("a machine whose archive answer carries no revision is asked plainly, and the global read gives no revision", async () => {
  const { remoteCalls, routed } = world({ localArchivedAnswer: revisioned({ revision: "local-1", sessions: [] }) })
  const read = routed.procedures["sessions.archived"]!
  expect(await read({})).not.toHaveProperty("revision")
  await read({})
  expect(remoteCalls.filter((call) => call.name === "sessions.archived").map((call) => call.input)).toEqual([{}, {}])
})

test("delete locates a remote archive and routes to its owning daemon", async () => {
  const { localCalls, remoteCalls, routed } = world()

  await routed.procedures["sessions.delete"]!({ id: "archived-remote" })

  expect(remoteCalls.map(({ name }) => name)).toEqual([
    "sessions.archived",
    "sessions.delete",
  ])
  expect(localCalls).toEqual([{ name: "sessions.archived", input: {} }])
})

test("delete refuses when another machine's archive cannot be read", async () => {
  const unreachableMachineId = "brian@offline.internal"
  const { localCalls, remoteCalls, routed } = world({
    additionalMachineIds: [unreachableMachineId],
  })

  await expect(
    routed.procedures["sessions.delete"]!({ id: "archived-remote" }),
  ).rejects.toThrow(
    `Tend cannot delete "archived-remote" while ${unreachableMachineId} is out of reach; its archive could not be read.`,
  )
  expect(localCalls.filter(({ name }) => name === "sessions.delete")).toEqual(
    [],
  )
  expect(remoteCalls.filter(({ name }) => name === "sessions.delete")).toEqual(
    [],
  )
})

test("deleteArchived fans out, sums counts, names every refusal, and reports an unreachable machine", async () => {
  const machineId = "brian@dev.internal"
  const reachable = world()
  await expect(
    reachable.routed.procedures["sessions.deleteArchived"]!({}),
  ).resolves.toEqual({
    deleted: 3,
    alreadyDeleting: 1,
    refused: [
      { id: "sess-local-held", title: "Held", reason: "being restored" },
      { id: "sess-remote-busy", title: "Busy", reason: "clone busy" },
    ],
    unreachable: [],
  })
  expect(
    reachable.remoteCalls.filter(({ name }) => name === "sessions.deleteArchived"),
  ).toEqual([{ name: "sessions.deleteArchived", input: {}, deadlineMs: 70_000 }])

  const unavailable = world({
    remoteRpc: async (name) => {
      if (name === "sessions.deleteArchived") {
        throw new MachineUnavailable({ machineId })
      }
      return { remote: name }
    },
  })
  await expect(
    unavailable.routed.procedures["sessions.deleteArchived"]!({}),
  ).resolves.toEqual({
    deleted: 1,
    alreadyDeleting: 0,
    refused: [{ id: "sess-local-held", title: "Held", reason: "being restored" }],
    unreachable: [
      { machineId, detail: `The machine "${machineId}" is unreachable.` },
    ],
  })
})

test("archive refresh starts every remote read together and collects in stable machine order", async () => {
  const entered: string[] = []
  let firstEntered!: () => void
  const firstRead = new Promise<void>((resolve) => {
    firstEntered = resolve
  })
  let releaseReads!: () => void
  const released = new Promise<void>((resolve) => {
    releaseReads = resolve
  })
  const clients = new Map<string, DaemonChannelClient>()
  for (const machineId of ["brian@one.internal", "brian@two.internal"]) {
    clients.set(machineId, {
      openConversationStream: async () => {
        throw new Error("no conversation stream in this fixture")
      },
      rpc: async (name) => {
        if (name !== "sessions.archived") return {}
        entered.push(machineId)
        firstEntered()
        await released
        return {
          sessions: [
            {
              stationId: machineId,
              id: `archive-${machineId}`,
              callsign: `called-${`archive-${machineId}`}`,
              identityRevision: 0,
              displayName: machineId,
            },
          ],
        }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async () => {},
    })
  }
  const merger = createInstallationView({ local: localSource })
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.archived": async () => ({ sessions: [] }),
    },
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (machineId) => clients.get(machineId),
      terminalForStation: () => undefined,
      machineIds: () => ["brian@two.internal", "brian@one.internal"],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  const reading = routed.procedures["sessions.archived"]!({})
  try {
    await firstRead
    expect(entered).toEqual([
      "brian@one.internal",
      "brian@two.internal",
    ])
  } finally {
    releaseReads()
  }
  await expect(reading).resolves.toEqual({
    sessions: [
      {
        stationId: "brian@one.internal",
        id: "archive-brian@one.internal",
        callsign: "called-archive-brian@one.internal",
        identityRevision: 0,
        displayName: "brian@one.internal",
      },
      {
        stationId: "brian@two.internal",
        id: "archive-brian@two.internal",
        callsign: "called-archive-brian@two.internal",
        identityRevision: 0,
        displayName: "brian@two.internal",
      },
    ],
    unreachable: [],
  })
  merger.stop()
})

test("tool discovery starts every remote read together and preserves machine order", async () => {
  const machineIds = ["brian@one.internal", "brian@two.internal"]
  const entered: string[] = []
  let firstEntered!: () => void
  const enteredAtLeastOne = new Promise<void>((resolve) => {
    firstEntered = resolve
  })
  let releaseReads!: () => void
  const released = new Promise<void>((resolve) => {
    releaseReads = resolve
  })
  const clients = new Map<string, DaemonChannelClient>()
  for (const machineId of machineIds) {
    clients.set(machineId, {
      openConversationStream: async () => {
        throw new Error("no conversation stream in this fixture")
      },
      rpc: async (name) => {
        if (name !== "tools") return {}
        entered.push(machineId)
        firstEntered()
        await released
        return { tools: [{ name: machineId }] }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async () => {},
    })
  }
  const merger = createInstallationView({ local: localSource })
  const routed = createRemoteProcedureRouter({
    local: {
      tools: async () => ({ tools: [{ name: "local" }] }),
    },
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (machineId) => clients.get(machineId),
      terminalForStation: () => undefined,
      machineIds: () => machineIds,
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  const reading = routed.procedures.tools!({})
  await enteredAtLeastOne
  await Bun.sleep(0)
  const enteredBeforeRelease = [...entered]
  releaseReads()

  await expect(reading).resolves.toEqual({
    tools: [
      { name: "local" },
      { name: "brian@one.internal" },
      { name: "brian@two.internal" },
    ],
  })
  expect(enteredBeforeRelease).toEqual(machineIds)
  merger.stop()
})

test("archive refresh drains every started machine read before reporting the first failure", async () => {
  const firstFailure = new Error("first archive read failed")
  let secondEntered!: () => void
  const entered = new Promise<void>((resolve) => {
    secondEntered = resolve
  })
  let releaseSecond!: () => void
  const released = new Promise<void>((resolve) => {
    releaseSecond = resolve
  })
  const clients = new Map<string, DaemonChannelClient>([
    [
      "brian@one.internal",
      {
        rpc: async () => {
          throw firstFailure
        },
        view: async () => "",
        ping: async () => true,
        readSnapshots: async () => {},
        openConversationStream: async () => {
          throw new Error("no conversation stream in this fixture")
        },
      },
    ],
    [
      "brian@two.internal",
      {
        rpc: async () => {
          secondEntered()
          await released
          throw new Error("second archive read failed")
        },
        view: async () => "",
        ping: async () => true,
        readSnapshots: async () => {},
        openConversationStream: async () => {
          throw new Error("no conversation stream in this fixture")
        },
      },
    ],
  ])
  const merger = createInstallationView({ local: localSource })
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.archived": async () => ({ sessions: [] }),
    },
    localAction: () => undefined,
    view: merger,
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (machineId) => clients.get(machineId),
      terminalForStation: () => undefined,
      machineIds: () => ["brian@two.internal", "brian@one.internal"],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  let settled = false
  const reading = routed.procedures["sessions.archived"]!({})
    .then(
      () => ({ error: undefined }),
      (error: unknown) => ({ error }),
    )
    .finally(() => {
      settled = true
    })
  try {
    await entered
    await Bun.sleep(0)
    expect(settled).toBe(false)

    releaseSecond()
    expect((await reading).error).toBe(firstFailure)
  } finally {
    releaseSecond()
    merger.stop()
  }
})

test("restore locates a remote archive even when the drawer was not read first", async () => {
  const { localCalls, remoteCalls, routed } = world()
  await routed.procedures["sessions.restore"]!({ id: "archived-remote" })

  expect(remoteCalls.map(({ name }) => name)).toEqual([
    "sessions.archived",
    "sessions.restore",
  ])
  expect(localCalls).toEqual([{ name: "sessions.archived", input: {} }])
})

test("distinct archive identities on one machine block every session-addressed route", async () => {
  const { localCalls, remoteCalls, routed } = world({
    remoteArchived: [
      {
        stationId: "alpha",
        id: "shared-archive",
        callsign: "called-shared-archive",
        identityRevision: 0,
        displayName: "Archived from alpha",
      },
      {
        stationId: "beta",
        id: "shared-archive",
        callsign: "called-shared-archive",
        identityRevision: 0,
        displayName: "Archived from beta",
      },
    ],
  })

  for (const name of [
    "sessions.revive",
    "sessions.draw",
    "sessions.archive",
    "sessions.rename",
    "sessions.move",
    "sessions.attach",
    "sessions.restore",
    "sessions.delete",
  ]) {
    await expect(
      routed.procedures[name]!({
        id: "shared-archive",
        ...(name === "sessions.move" ? { stationId: "workers" } : {}),
      }),
    ).rejects.toThrow(
      'More than one machine claims the session "shared-archive".',
    )
  }
  expect(
    remoteCalls.filter(({ name }) => name !== "sessions.archived"),
  ).toEqual([])
  expect(
    localCalls.filter(({ name }) => name !== "sessions.archived"),
  ).toEqual([])
})

test("duplicate rows of one archive identity keep a stable drawer representative and one owner", async () => {
  const remoteArchived = [
    {
      stationId: "workers",
      id: "duplicate-archive",
      callsign: "called-duplicate-archive",
      identityRevision: 0,
      displayName: "Same copy",
      subtitle: "Zulu detail",
    },
    {
      stationId: "workers",
      id: "duplicate-archive",
      callsign: "called-duplicate-archive",
      identityRevision: 0,
      displayName: "Same copy",
      subtitle: "Alpha detail",
    },
  ]
  const { remoteCalls, routed } = world({ remoteArchived })
  const representative = {
    stationId: "workers",
    id: "duplicate-archive",
    callsign: "called-duplicate-archive",
    identityRevision: 0,
    displayName: "Same copy",
    subtitle: "Alpha detail",
  }

  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [representative],
    unreachable: [],
  })
  remoteArchived.reverse()
  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [representative],
    unreachable: [],
  })
  await expect(
    routed.procedures["sessions.restore"]!({ id: "duplicate-archive" }),
  ).resolves.toEqual({ remote: "sessions.restore" })
  expect(
    remoteCalls.filter(({ name }) => name === "sessions.restore"),
  ).toEqual([
    {
      name: "sessions.restore",
      input: { id: "duplicate-archive" },
      deadlineMs: 70_000,
    },
  ])
})

for (const collision of [
  {
    label: "local-live/local-archive",
    sessionId: "session-local",
    localArchived: true,
  },
  {
    label: "local-live/remote-archive",
    sessionId: "session-local",
    localArchived: false,
  },
  {
    label: "remote-live/local-archive",
    sessionId: "session-remote",
    localArchived: true,
  },
  {
    label: "remote-live/remote-archive",
    sessionId: "session-remote",
    localArchived: false,
  },
] as const) {
  test(`archive verbs refuse a ${collision.label} collision`, async () => {
    const archived = {
      stationId: collision.localArchived ? "local" : "workers",
      id: collision.sessionId,
      callsign: `called-${collision.sessionId}`,
      displayName: "Archived duplicate",
    }
    const { localCalls, remoteCalls, routed } = world({
      localArchived: collision.localArchived ? [archived] : [],
      remoteArchived: collision.localArchived ? [] : [archived],
    })

    for (const name of ["sessions.restore", "sessions.delete"] as const) {
      await expect(
        routed.procedures[name]!({ id: collision.sessionId }),
      ).rejects.toThrow(
        `More than one machine claims the session "${collision.sessionId}".`,
      )
      expect(localCalls.filter(({ name: called }) => called === name)).toEqual(
        [],
      )
      expect(remoteCalls.filter(({ name: called }) => called === name)).toEqual(
        [],
      )
    }
  })
}

test("archived duplicate ids are deduped deterministically and restore nowhere", async () => {
  const calls: Array<{
    machineId: string
    name: string
    input: Record<string, unknown>
  }> = []
  const clients = new Map<string, DaemonChannelClient>()
  let remoteClaims = true
  for (const machineId of ["brian@one.internal", "brian@two.internal"]) {
    clients.set(machineId, {
      openConversationStream: async () => {
        throw new Error("no conversation stream in this fixture")
      },
      rpc: async (name, input) => {
        calls.push({ machineId, name, input })
        if (name === "sessions.archived") {
          return {
            sessions: remoteClaims
              ? [
                  {
                    stationId: `${machineId}-station`,
                    id: "duplicate-archive",
                    callsign: "called-duplicate-archive",
                    identityRevision: 0,
                    displayName: `Archived on ${machineId}`,
                  },
                ]
              : [],
          }
        }
        return { restored: true }
      },
      view: async () => "",
      ping: async () => true,
      readSnapshots: async () => {},
    })
  }
  let localRestores = 0
  const routed = createRemoteProcedureRouter({
    local: {
      "sessions.archived": async () => ({
        sessions: [
          {
            stationId: "local-station",
            id: "duplicate-archive",
            callsign: "called-duplicate-archive",
            identityRevision: 0,
            displayName: "Archived locally",
          },
        ],
      }),
      "sessions.restore": async () => {
        localRestores += 1
        return { restored: true }
      },
    },
    localAction: () => undefined,
    view: createInstallationView({ local: localSource }),
    remote: {
      activate: async (_stationId, fingerprint) => ({ fingerprint: fingerprint ?? "synced", revision: 1 }),
      clientForStation: () => undefined,
      updatingTo: () => null, unreachableCause: () => undefined,
      clientForMachine: (machineId) => clients.get(machineId),
      terminalForStation: () => undefined,
      machineIds: () => ["brian@two.internal", "brian@one.internal"],
      wrapAttach: (_machineId, command) => command,
    },
    admitAgentAction: (_call, forward) => forward(),
    admitAgentMail: (_call, forward) => forward(),
    admitInstallationRead: (_call, _forward, local) => local(),
    localFacts: () => undefined,
  })

  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [
      {
        stationId: "local-station",
        id: "duplicate-archive",
        callsign: "called-duplicate-archive",
        identityRevision: 0,
        displayName: "Archived locally",
      },
    ],
    unreachable: [],
  })
  await expect(
    routed.procedures["sessions.restore"]!(
      { id: "duplicate-archive" },
      { retainedInvocationId: "restore-duplicate" },
    ),
  ).rejects.toThrow(
    'More than one machine claims the session "duplicate-archive".',
  )
  expect(calls.filter(({ name }) => name === "sessions.restore")).toEqual([])
  expect(localRestores).toBe(0)
  expect(calls.map(({ machineId }) => machineId)).toEqual([
    "brian@one.internal",
    "brian@two.internal",
    "brian@one.internal",
    "brian@two.internal",
  ])
  expect(
    calls
      .filter(({ name }) => name === "sessions.archived")
      .map(({ input }) => input),
  ).toEqual([{}, {}, {}, {}])

  remoteClaims = false
  await routed.procedures["sessions.archived"]!({})
  await expect(
    routed.procedures["sessions.restore"]!({ id: "duplicate-archive" }),
  ).resolves.toEqual({ restored: true })
  expect(localRestores).toBe(1)
})

test("a forwarded archive or restore outlives the owner's bounded lifecycle hook", async () => {
  const { remoteCalls, routed } = world()

  await routed.procedures["sessions.archive"]!({ id: "session-remote" })
  await routed.procedures["sessions.restore"]!({ id: "session-remote" })
  await routed.procedures["sessions.rename"]!({
    id: "session-remote",
    displayName: "Renamed",
    subtitle: null,
  })
  expect(remoteCalls.find(({ name }) => name === "sessions.rename")?.input).toEqual({
    id: "session-remote",
    displayName: "Renamed",
    subtitle: null,
  })

  expect(
    remoteCalls
      .filter(({ name }) => name !== "sessions.archived")
      .map(({ name, deadlineMs }) => ({ name, deadlineMs })),
  ).toEqual([
    { name: "sessions.archive", deadlineMs: 70_000 },
    { name: "sessions.restore", deadlineMs: 70_000 },
    { name: "sessions.rename", deadlineMs: undefined },
  ])
})

test("a forwarded spawn or revive waits for the agent to stand, not five seconds (CS-14)", async () => {
  const { remoteCalls, routed } = world()

  await routed.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Stood remotely", conversation: { keepAlive: false } })
  await routed.procedures["sessions.revive"]!({ id: "session-remote", then: "continue" })

  expect(
    remoteCalls
      .filter(({ name }) => name === "sessions.spawn" || name === "sessions.revive")
      .map(({ name, deadlineMs }) => ({ name, deadlineMs })),
  ).toEqual([
    { name: "sessions.spawn", deadlineMs: 130_000 },
    { name: "sessions.revive", deadlineMs: 130_000 },
  ])
})

test("a forwarded compaction outlives the agent work it starts", async () => {
  const { remoteCalls, routed } = world()

  await routed.procedures["sessions.configure"]!({
    id: "session-remote",
    thinkingLevel: "low",
  })
  await routed.procedures["sessions.configure"]!({
    id: "session-remote",
    compact: true,
  })

  expect(
    remoteCalls
      .filter(({ name }) => name === "sessions.configure")
      .map(({ deadlineMs }) => deadlineMs),
  ).toEqual([undefined, 10 * 60_000 + 10_000])
})

test("a forwarded program switch outlives standing the new program up and compacting on it", async () => {
  const { remoteCalls, routed } = world()

  await routed.procedures["sessions.configure"]!({
    id: "session-remote",
    setting: "program",
    value: "claude-code",
  })

  expect(remoteCalls.find(({ name }) => name === "sessions.configure")?.deadlineMs).toBe(120_000 + 10 * 60_000 + 10_000)
})

test("a forwarded prompt can wait for an in-turn compaction acknowledgement", async () => {
  const { remoteCalls, routed } = world()
  await routed.procedures["sessions.prompt"]!({ id: "session-remote", message: "compact, then send" })
  expect(remoteCalls.find(({ name }) => name === "sessions.prompt")?.deadlineMs).toBe(10 * 60_000 + 10_000)
})

test("the Worker reply action's outer remote wait outlives revive and prompt", async () => {
  const { remoteCalls, routed } = world()
  await routed.resolveProcedure("actions.workers.replyToWorker")!({ workerId: "session-remote", text: "continue", invocationId: "reply-once" })
  expect(remoteCalls.find(({ name }) => name === "actions.workers.replyToWorker")).toMatchObject({
    input: { workerId: "session-remote", text: "continue", invocationId: "reply-once" },
    deadlineMs: 12 * 60_000 + 10_000,
  })
})

  test("machine file calls and conversations follow their owning machine", async () => {
  const { routed, remoteCalls, localCalls } = world()

  await routed.procedures["machines.upload.append"]!({
    machine: "brian@dev.internal",
    upload: "u-remote",
    offset: 0,
    data: "cG5n",
  })
  await routed.procedures["machines.discard"]!({
    type: "file",
    machine: "brian@dev.internal",
    id: "screen.png",
    name: "screen.png",
    mimeType: "image/png",
    sizeBytes: 3,
  })
  await routed.procedures["sessions.prompt"]!({
    id: "session-remote",
    message: "over the tunnel",
  })
  await routed.procedures["sessions.fork"]!({
    id: "session-remote",
    entryId: "entry-1",
  })
  await routed.procedures["sessions.abort"]!({ id: "session-remote" })
  await routed.procedures["sessions.respond"]!({
    id: "session-remote",
    requestId: "req-1",
    response: { confirmed: true },
  })
  await routed.procedures["sessions.configure"]!({
    id: "session-remote",
    thinkingLevel: "low",
  })
  await routed.procedures["sessions.transcript"]!({ id: "session-remote" })
  const remoteCatalog = await routed.procedures["sessions.agentInfo"]!({ id: "session-remote" })
  expect(remoteCatalog).toEqual({ remote: "sessions.agentInfo" })
  await routed.procedures["sessions.programs"]!({ id: "session-remote" })
  await routed.procedures["machines.upload.append"]!({
    machine: "local",
    upload: "u-local",
    offset: 0,
    data: "bG9jYWw=",
  })
  await routed.procedures["machines.discard"]!({
    type: "file",
    machine: "local",
    id: "local.txt",
    name: "local.txt",
    mimeType: "text/plain",
    sizeBytes: 5,
  })
  await routed.procedures["sessions.prompt"]!({
    id: "session-local",
    message: "stays home",
  })

  expect(
    remoteCalls
      .filter(({ name }) => name !== "sessions.archived")
      .map(({ name }) => name),
  ).toEqual([
    "machines.upload.append",
    "machines.discard",
    "sessions.prompt",
    "sessions.fork",
    "sessions.abort",
    "sessions.respond",
    "sessions.configure",
    "sessions.transcript",
    "sessions.agentInfo",
    "sessions.programs",
  ])
  expect(
    remoteCalls.find(({ name }) => name === "machines.upload.append")?.input,
  ).toEqual({
    machine: "brian@dev.internal",
    upload: "u-remote",
    offset: 0,
    data: "cG5n",
  })
  expect(
    localCalls
      .filter(({ name }) => name !== "sessions.archived")
      .map(({ name }) => name),
  ).toEqual(["machines.upload.append", "machines.discard", "sessions.prompt"])
  expect(
    localCalls.find(({ name }) => name === "machines.upload.append")?.input,
  ).toEqual({
    machine: "local",
    upload: "u-local",
    offset: 0,
    data: "bG9jYWw=",
  })
})

test("board.read follows the session it names, like the patch; an agent's own is local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  await routed.procedures["board.read"]!({ session: "session-remote" }, user)
  await routed.procedures["board.read"]!({ session: "session-local", board: "plan", since: 2 }, user)
  await routed.procedures["board.read"]!(
    {},
    { caller: { kind: "agent", sessionId: "session-remote", callsign: "called-session-remote", stationId: "workers", token: "t" } },
  )
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "board.read", input: { session: "session-remote" } },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "board.read", input: { session: "session-local", board: "plan", since: 2 } },
    { name: "board.read", input: {} },
  ])
})

test("boards.archived follows the conversation it reads; an agent's own is local", async () => {
  const { localCalls, remoteCalls, routed } = world()
  const user = { caller: { kind: "user" as const } }
  await routed.procedures["boards.archived"]!(
    { session: "session-remote" },
    user,
  )
  await routed.procedures["boards.archived"]!(
    { session: "session-local" },
    user,
  )
  await routed.procedures["boards.archived"]!(
    {},
    {
      caller: {
        kind: "agent",
        sessionId: "session-remote",
        callsign: "called-session-remote",
        stationId: "workers",
        token: "t",
      },
    },
  )
  expect(remoteCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "boards.archived", input: { session: "session-remote" } },
  ])
  expect(localCalls.filter(({ name }) => name !== "sessions.archived")).toEqual([
    { name: "boards.archived", input: { session: "session-local" } },
    { name: "boards.archived", input: {} },
  ])
})

test("the archive lists what it can reach and names the machine it cannot (h8)", async () => {
  const machineId = "brian@dev.internal"
  const { routed } = world({
    localArchived: [{ stationId: "local", id: "archived-local", callsign: "called-archived-local", displayName: "Kept" }],
    remoteRpc: async (name) => {
      if (name === "sessions.archived") throw new MachineUnavailable({ machineId })
      return { remote: name }
    },
  })

  await expect(routed.procedures["sessions.archived"]!({})).resolves.toEqual({
    sessions: [{ stationId: "local", id: "archived-local", callsign: "called-archived-local", displayName: "Kept" }],
    unreachable: [{ machineId, detail: `The machine "${machineId}" is unreachable.` }],
  })
})

test("an upload's piece forwards under the deadline of a whole piece", async () => {
  const { routed, remoteCalls } = world()
  await routed.procedures["machines.upload.append"]!({
    machine: "brian@dev.internal",
    upload: "u-remote",
    offset: 0,
    data: "cG5n",
  })
  expect(remoteCalls.find(({ name }) => name === "machines.upload.append")?.deadlineMs).toBe(60_000 + 8 * 2_000)
})

test("credentials.list names every host's credentials and whether each is entered; only names and a yes/no cross the link", async () => {
  const { routed, remoteCalls } = world({
    remoteRpc: async (name) => {
      if (name !== "credentials.list") return { remote: name }
      return {
        hosts: [{
          machine: "brian@dev.internal",
          local: true,
          value: "smuggled-host",
          credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: true, value: "ya29.secret", stations: [{ id: "day", writable: true, value: "x" }] }],
        }],
        unreachable: [],
      }
    },
  })

  const listed = await routed.procedures["credentials.list"]!({})

  expect(listed).toEqual({
    hosts: [
      { machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: true, stations: [{ id: "jev", writable: false }] }] },
      { machine: "brian@dev.internal", local: false, credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: true, stations: [{ id: "day", writable: true }] }] },
    ],
    unreachable: [],
  })
  expect(JSON.stringify(listed)).not.toContain("secret")
  expect(JSON.stringify(listed)).not.toContain("smuggled")
  expect(remoteCalls.map(({ name }) => name)).toEqual(["credentials.list"])
})

test("stations.health reads every machine's stations, so station code on the Mac sees a devbox station fail", async () => {
  const { routed, remoteCalls } = world({
    additionalMachineIds: ["brian@laptop.internal"],
    remoteRpc: async (name) => {
      if (name !== "stations.health") return { remote: name }
      return { hosts: [{ machine: "brian@dev.internal", local: true, stations: [{ stationId: "prs", title: "Pull requests", destinationName: "prs", activation: null, conditions: [{ kind: "loop-failing", detail: "It threw." }], stack: [] }] }], unreachable: [] }
    },
  })

  expect(await routed.procedures["stations.health"]!({})).toEqual({
    hosts: [
      { machine: "local", local: true, stations: [{ stationId: "upkeep", title: "Upkeep", destinationName: "upkeep", activation: { fingerprint: "f-upkeep" }, conditions: [], stack: [] }] },
      { machine: "brian@dev.internal", local: false, stations: [{ stationId: "prs", title: "Pull requests", destinationName: "prs", activation: null, conditions: [{ kind: "loop-failing", detail: "It threw." }], stack: [] }] },
    ],
    unreachable: [{ machineId: "brian@laptop.internal", detail: 'The machine "brian@laptop.internal" is unreachable.' }],
  })
  expect(remoteCalls.map(({ name }) => name)).toEqual(["stations.health"])
})

test("sessions.openAsks lists every machine's open questions in one answer, so the person answers them all in one place", async () => {
  const { routed, remoteCalls } = world({
    additionalMachineIds: ["brian@laptop.internal"],
    remoteRpc: async (name) => {
      if (name !== "sessions.openAsks") return { remote: name }
      return { hosts: [{ machine: "brian@dev.internal", local: true, sessions: [openAskSession("sess-reviewer", "Reviewer", "Merge now?")] }], unreachable: [] }
    },
  })

  expect(await routed.procedures["sessions.openAsks"]!({})).toEqual({
    hosts: [
      { machine: "local", local: true, sessions: [openAskSession("sess-fixer", "Fixer", "Which branch?")] },
      { machine: "brian@dev.internal", local: false, sessions: [openAskSession("sess-reviewer", "Reviewer", "Merge now?")] },
    ],
    unreachable: [{ machineId: "brian@laptop.internal", detail: 'The machine "brian@laptop.internal" is unreachable.' }],
  })
  expect(remoteCalls.map(({ name }) => name)).toEqual(["sessions.openAsks"])
})

test("credentials.enter never crosses the machine link: the value stays on the host that is asked", async () => {
  const { routed, remoteCalls, localCalls } = world()

  await routed.procedures["credentials.enter"]!({ name: "GOOGLE_REFRESH_TOKEN", value: "ya29.secret" })

  expect(remoteCalls).toEqual([])
  expect(localCalls).toEqual([{ name: "credentials.enter", input: { name: "GOOGLE_REFRESH_TOKEN", value: "ya29.secret" } }])
})

test("credentials.list names a host it cannot reach beside the hosts it can (h8)", async () => {
  const machineId = "brian@dev.internal"
  const { routed } = world({
    remoteRpc: async (name) => {
      if (name === "credentials.list") throw new MachineUnavailable({ machineId })
      return { remote: name }
    },
  })

  await expect(routed.procedures["credentials.list"]!({})).resolves.toEqual({
    hosts: [{ machine: "local", local: true, credentials: [{ name: "JEV_KEY", entered: true, stations: [{ id: "jev", writable: false }] }] }],
    unreachable: [{ machineId, detail: `The machine "${machineId}" is unreachable.` }],
  })
})

test("credentials.list from an agent stays local, where the user-only procedure refuses it", async () => {
  const { routed, remoteCalls } = world()
  const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }

  await routed.procedures["credentials.list"]!({}, agent)

  expect(remoteCalls).toEqual([])
})

test("agents.policy gathers every host's policy and names the machine it cannot reach", async () => {
  const unreachableMachineId = "brian@laptop.internal"
  const { routed, remoteCalls } = world({
    additionalMachineIds: [unreachableMachineId],
    remoteRpc: async (name) => {
      if (name !== "agents.policy") return { remote: name }
      return {
        hosts: [{
          machine: "brian@dev.internal",
          local: true,
          fallback: null,
          handoff: "compact-on-target",
          stations: [
            { stationId: "workers", title: "Workers", declared: "pi", programs: [], smuggled: "x" },
            { stationId: "prs", title: "PRs", declared: "codex", programs: [], pinnable: ["night"] },
          ],
          accounts: [{ program: "codex", name: "work", state: "signed-in", exhausted: { window: "seven_day", until: "2026-10-01T00:00:00.000Z" } }],
        }],
        unreachable: [],
      }
    },
  })

  const listed = await routed.procedures["agents.policy"]!({})

  expect(listed).toEqual({
    hosts: [
      localPolicyHost,
      {
        machine: "brian@dev.internal",
        local: false,
        ladders: {},
        handoff: "compact-on-target",
        stations: [
          { stationId: "workers", title: "Workers", declared: "pi", programs: [], pinnable: [] },
          { stationId: "prs", title: "PRs", declared: "codex", programs: [], pinnable: ["night"] },
        ],
        accounts: [{ program: "codex", name: "work", state: "signed-in", exhausted: { window: "seven_day", until: "2026-10-01T00:00:00.000Z" } }],
        proxied: [],
      },
    ],
    unreachable: [{ machineId: unreachableMachineId, detail: `The machine "${unreachableMachineId}" is unreachable.` }],
  })
  expect(remoteCalls.map(({ name }) => name)).toEqual(["agents.policy"])
})

test("agents.configure goes to the machine it names, and stays here for the local one", async () => {
  const { routed, remoteCalls, localCalls } = world({
    remoteRpc: async (name) => (name === "agents.configure" ? { hosts: [{ machine: "brian@dev.internal", local: true }], unreachable: [] } : { remote: name }),
  })
  const devbox = { machine: "brian@dev.internal", default: { program: "codex", effort: "high" } }
  const here = { machine: "local", default: { program: "pi" } }
  await routed.procedures["agents.configure"]!(devbox)
  await routed.procedures["agents.configure"]!(here)
  expect(remoteCalls.map(({ name, input }) => ({ name, input }))).toEqual([{ name: "agents.configure", input: devbox }])
  expect(localCalls).toEqual([{ name: "agents.configure", input: here }])
})

test("an account verb goes to the machine it names, and stays here for the local one", async () => {
  const { routed, remoteCalls, localCalls } = world({
    remoteRpc: async (name) => (name === "accounts.signIn.begin" ? { key: "k-1", url: "https://claude.ai/oauth" } : { remote: name }),
  })

  expect(await routed.procedures["accounts.signIn.begin"]!({ machine: "brian@dev.internal", program: "claude-code", name: "work" }))
    .toEqual({ key: "k-1", url: "https://claude.ai/oauth" })
  await routed.procedures["accounts.add"]!({ machine: "local", program: "codex", name: "spare" })

  expect(remoteCalls.map(({ name, input }) => ({ name, input }))).toEqual([
    { name: "accounts.signIn.begin", input: { machine: "brian@dev.internal", program: "claude-code", name: "work" } },
  ])
  expect(localCalls).toEqual([{ name: "accounts.add", input: { machine: "local", program: "codex", name: "spare" } }])
})

test("a peer's read, action, stream and upload cross the channel with no relay", async () => {
  const root = await temporary.create("tend-remote-routing-topology-")
  const readingSocket = join(root, "reading.sock")
  const readingWriter = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"),
    stateDirectory: join(root, "reading"),
  })
  const { localCalls, merger, remote, remoteCalls, routed } = world({ stream: true })
  const readingServer = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS,
    randomId: TEST_IDS,
    clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"),
    socketPath: readingSocket,
    writer: readingWriter,
    procedures: routed.procedures,
    conversationStreamProxy: async (sessionId, scope) => {
      const owner = merger.sessionOwner(sessionId)
      if (owner.kind !== "machine" || owner.machineId === "local") return undefined
      return remote.clientForMachine(owner.machineId)?.openConversationStream(sessionId, scope)
    },
  })
  const unixFetch = fetch as typeof fetch & {
    (
      url: string | URL | Request,
      init: RequestInit & { readonly unix: string },
    ): Promise<Response>
  }

  try {
    const execution = {
      retainedInvocationId: "invocation-1",
      caller: { kind: "user" as const },
    }
    await routed.procedures["requests.list"]!({ stationId: "workers" }, execution)
    await routed.resolveProcedure("actions.workers.run")!({ value: 1 }, execution)
    const stream = await unixFetch(
      "http://tend.local/v1/sessions/session-remote/conversation/stream",
      { unix: readingSocket },
    )
    expect(stream.status).toBe(200)
    await stream.body?.cancel()
    await routed.procedures["machines.upload.append"]!({
      machine: "brian@dev.internal",
      upload: "u-remote",
      offset: 0,
      data: "cG5n",
    }, execution)

    expect(remoteCalls.map(({ name }) => name)).toEqual([
      "requests.list",
      "actions.workers.run",
      "conversation.stream",
      "machines.upload.append",
    ])
    expect(localCalls).toEqual([])
  } finally {
    await readingServer.stop()
    merger.stop()
    await readingWriter.close()
    await rm(root, { recursive: true, force: true })
  }
})

test("a reports listing carries since to each machine, and an older machine that refuses since is asked again for its full listing", async () => {
  const since = { local: 4, "brian@dev.internal": 9 }
  const newer = world({ remoteRpc: async (name, input) => ({ hosts: [{ machine: "brian@dev.internal", local: true, reports: [], newest: 9 }], unreachable: [] }) })
  expect(await newer.routed.procedures["reports.list"]!({ since })).toEqual({
    hosts: [{ machine: "local", local: true, reports: [], newest: 4 }, { machine: "brian@dev.internal", local: false, reports: [], newest: 9 }], unreachable: [],
  })
  expect(newer.remoteCalls.map(({ name, input }) => [name, input])).toEqual([["reports.list", { since }]])
  newer.merger.stop()

  const older = world({ remoteRpc: async (name, input) => {
    if (isRecord(input) && input.since !== undefined) throw new Error("reports.list input has an unknown field since.")
    return { hosts: [{ machine: "brian@dev.internal", local: true, reports: [] }], unreachable: [] }
  } })
  expect(await older.routed.procedures["reports.list"]!({ since })).toEqual({
    hosts: [{ machine: "local", local: true, reports: [], newest: 4 }, { machine: "brian@dev.internal", local: false, reports: [] }], unreachable: [],
  })
  expect(older.remoteCalls.map(({ name, input }) => [name, input])).toEqual([["reports.list", { since }], ["reports.list", {}]])
  older.merger.stop()

  const away = world({ remoteRpc: async () => { throw new MachineUnavailable({ machineId: "brian@dev.internal", reason: "deadline" }) } })
  const answer = await away.routed.procedures["reports.list"]!({ since }) as { unreachable: readonly { machineId: string }[] }
  expect(answer.unreachable.map(({ machineId }) => machineId)).toEqual(["brian@dev.internal"])
  expect(away.remoteCalls).toHaveLength(1)
  away.merger.stop()
})

test("a granted agent reads a remote session's transcript by callsign: this daemon admits it, then the owning machine answers", async () => {
  const admitted: unknown[] = []
  const forwarded: unknown[] = []
  const { routed, localCalls } = world({
    admitInstallationRead: async (call, forward) => {
      admitted.push(call)
      return forward()
    },
    remoteRpc: async (name, input, callOptions) => {
      forwarded.push({ name, input, forwardedAgent: callOptions?.forwardedAgent })
      return name === "sessions.archived" ? { sessions: [] } : { revision: 7 }
    },
  })

  expect(await routed.procedures["sessions.transcript"]!({ id: "called-session-remote" }, MAC_KEEPER)).toEqual({ revision: 7 })

  expect(admitted).toEqual([{ sessionId: "session-local", stationId: "upkeep", operation: "sessions.transcript", input: { id: "session-remote" } }])
  expect(forwarded.filter((call) => (call as { name: string }).name === "sessions.transcript")).toEqual([
    { name: "sessions.transcript", input: { id: "session-remote" }, forwardedAgent: undefined },
  ])
  expect(localCalls.filter(({ name }) => name === "sessions.transcript")).toEqual([])
})

test("an agent without the grant reads a remote session's transcript only as this daemon's own refusal", async () => {
  const forwarded: string[] = []
  const { routed, localCalls } = world({
    remoteRpc: async (name) => {
      forwarded.push(name)
      return name === "sessions.archived" ? { sessions: [] } : { revision: 7 }
    },
  })

  expect(await routed.procedures["sessions.transcript"]!({ id: "called-session-remote" }, MAC_KEEPER)).toEqual({ local: "sessions.transcript" })
  expect(forwarded).not.toContain("sessions.transcript")
  expect(localCalls.filter(({ name }) => name === "sessions.transcript").map(({ input }) => input)).toEqual([{ id: "called-session-remote" }])
})

test("an agent this daemon admits to reports.list and logs.groups reads every machine's, as the person does", async () => {
  const forwarded: unknown[] = []
  const { routed } = world({
    remoteRpc: async (name, _input, callOptions) => {
      forwarded.push({ name, forwardedAgent: callOptions?.forwardedAgent })
      if (name === "reports.list") return { hosts: [{ machine: "brian@dev.internal", local: true, reports: [] }], unreachable: [] }
      return { hosts: [{ machine: "brian@dev.internal", local: true, groups: [] }], unreachable: [] }
    },
  })

  expect(await routed.procedures["reports.list"]!({}, MAC_KEEPER)).toEqual({
    hosts: [{ machine: "local", local: true, reports: [] }, { machine: "brian@dev.internal", local: false, reports: [] }],
    unreachable: [],
  })
  expect(await routed.procedures["logs.groups"]!({}, MAC_KEEPER)).toEqual({
    hosts: [{ machine: "local", local: true, groups: [] }, { machine: "brian@dev.internal", local: false, groups: [] }],
    unreachable: [],
  })
  expect(forwarded).toEqual([{ name: "reports.list", forwardedAgent: undefined }, { name: "logs.groups", forwardedAgent: undefined }])
})

test("an agent still reads only this machine's credentials, policy and health", async () => {
  const forwarded: string[] = []
  const { routed } = world({ remoteRpc: async (name) => { forwarded.push(name); return { hosts: [], unreachable: [] } } })

  for (const name of ["credentials.list", "agents.policy", "accounts.list", "stations.health"]) await routed.procedures[name]!({}, MAC_KEEPER)
  expect(forwarded).toEqual([])
})
