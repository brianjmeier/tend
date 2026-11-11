import { join } from "node:path"
import { ALLOW_EVERYTHING } from "../agent-fence"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../../sessions/session-files"
import { createSessionHost, type HostingPort } from "../../sessions/session-host"
import { openSessionGrantStore } from "../../sessions/grant-store"
import { buildProcedures } from "../../transport/procedures"
import { testClock } from "../../../../../packages/protocol/src/test-clock"
import { TEST_LAUNCH_ENVIRONMENT } from "../../test-support/launch-environment"
import type { AgentProgram, FallbackRules, SessionRef } from "../../../../../packages/tend/src/index"
import type { createConversationHost, ConversationPolicy } from "../conversation-host"
import type { StateWriter } from "../../state/state-writer"
import { manualTimers } from "./manual-timers"
import { TEST_IDS, world } from "./conversation-host-world"

export const DECLARED_STARTED = Date.parse("2026-10-30T11:00:00.000Z")
export const SPEC_REF = { kind: "spec-for", id: "THE-6534" }
export const BACKLOG_ACTIONS = ["actions.backlog.comment", "actions.backlog.read", "actions.backlog.report", "actions.backlog.search"]

const STAYING: FallbackRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }

type Scope = { resources: string[]; operations: string[] }
type Declare = (stationId: string, session: { refs?: SessionRef[] }) => Promise<readonly Scope[]>

const policyOf = (programs: readonly AgentProgram[]): ConversationPolicy => {
  const marks: { program: string; account: string; until: string | null; window: string }[] = []
  return {
    accounts: {
      markExhausted: async (program, account, exhaustion) => { marks.push({ program, account: account ?? "own", ...exhaustion }) },
      clearExhausted: async () => {},
      exhaustedAt: (at) => marks.filter(mark => mark.until === null || Date.parse(mark.until) > at.getTime()),
      availabilityOf: () => [],
      overlayOf: async (_program, account) => ({ TEND_TEST_ACCOUNT: account ?? "own" }),
      wornAccountOf: (_program, account) => account,
      has: () => true,
    },
    programOf: (_stationId, programId) => programs.find(program => program.id === programId),
    modelGate: () => undefined,
    fenceOf: () => ALLOW_EVERYTHING, seatLadderOf: () => null,
    strategies: () => [],
    signedOut: async () => {},
    catalogModelOf: async () => undefined,
  }
}

export const declaredBySpecRef: Declare = async (_stationId, session) =>
  (session.refs ?? []).some(ref => ref.kind === SPEC_REF.kind) ? [{ resources: ["@action"], operations: [...BACKLOG_ACTIONS] }] : []

/** A conversation host and a session host whose station declares
 *  `BACKLOG_ACTIONS` for a session wearing `SPEC_REF`; `listsAtStart` is the
 *  listing each new program makes before its first prompt. */
export const declaredActionsWorld = async (programs: readonly AgentProgram[]) => {
  let sessions: ReturnType<typeof createSessionHost> | undefined
  let actionsListedFor: (token: string) => Promise<string[]> = async () => []
  const listedAtStart: { token: string; actions: string[] }[] = []
  const startingAgentLifecycle: NonNullable<Parameters<typeof createConversationHost>[0]["startingAgentLifecycle"]> = {
    begin: (token, identity) => sessions!.conversationStartingAgentLifecycle.begin(token, identity),
    beginCommit: (token) => sessions!.conversationStartingAgentLifecycle.beginCommit(token),
    settle: (token) => sessions!.conversationStartingAgentLifecycle.settle(token),
  }
  const clock = manualTimers({ startsAt: 0, settle: () => {} })
  const opened = await world({
    policy: policyOf(programs),
    startingAgentLifecycle,
    hostTimers: clock.timers,
    hostClock: { now: () => DECLARED_STARTED + clock.now() },
    cleanupClock: clock,
    toolsListed: (child) => {
      const listed = sessions!.whenToolsListed(child, new AbortController().signal)
      void actionsListedFor(child.token).then(actions => { listedAtStart.push({ token: child.token, actions }) }, () => {})
      return listed
    },
  })
  const { writer, runtime, directory } = opened
  await writer.write(document => ({ ...document, agents: { ladders: { default: { rungs: programs.map(program => ({ program: program.id })), rules: STAYING, stations: ["workers"] } } } }))
  const grantStore = await openSessionGrantStore({ path: join(directory, "declared-grants.json"), id: TEST_IDS })
  const warnings: string[] = []
  const reports: string[] = []
  const sessionClock = testClock({ startsAt: 0 })
  const created = createSessionHost({
    launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS, clock: sessionClock, scope: runtime.scope("services"), writer,
    socketPath: join(directory, "daemon.sock"), grantStore,
    warn: (message) => { warnings.push(message) },
    report: (message) => { reports.push(message) },
  })
  sessions = created
  created.wireConversations(opened.host)
  const station = { declare: declaredBySpecRef, generation: "workers-generation", declarations: 0 }
  const hosting: HostingPort = {
    declaredFacts: () => ({ machine: "local", terminal: "conversation" }),
    sessionCapabilityGeneration: () => station.generation,
    runSessionCapabilities: async (stationId, session) => {
      station.declarations += 1
      return station.declare(stationId, session)
    },
    runSessionMailPolicy: async () => "base",
    agentProgram: () => undefined,
    agentPrograms: () => programs,
    runArrival: async () => {},
    runPrompted: async () => {},
    declaresSessionLifecycle: () => false,
    runSessionRemoval: async () => {},
    runSessionRestore: async () => {},
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  }
  created.wireHosting(hosting)
  const procedures = buildProcedures({
    sessions: created,
    sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(created, process.cwd()) }),
    agentToolInputs: created.toolSurfaceOf,
    drawStation: async () => {},
    actionTools: (audience) => (audience.kind === "agent" ? BACKLOG_ACTIONS : []).map(name => ({ name, description: `${name}.`, grantFor: "session" as const, input: { type: "object" as const, properties: {} } })),
    releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
    reloadStation: async () => ({ fingerprint: "unchanged", revision: 0 }),
  })
  actionsListedFor = async (token: string) => {
    const caller = created.resolveAgent(token) ?? { ...created.resolveStartingAgent(token)!, callsign: "starting" }
    const { tools } = await procedures.tools!({}, { caller: { kind: "agent", token, sessionId: caller.sessionId, stationId: caller.stationId, callsign: caller.callsign } }) as { tools: { name: string }[] }
    return tools.map(({ name }) => name).filter(name => name.startsWith("actions.")).sort()
  }
  return { ...opened, sessions: created, actionsListedFor, listedAtStart, station, sessionClock, warnings, reports }
}

export const stampSpec = async (writer: StateWriter, id: string): Promise<void> => {
  await writer.write(document => ({
    ...document,
    stations: document.stations.map(station => ({
      ...station,
      sessions: station.sessions.map(session => session.id === id ? { ...session, refs: [SPEC_REF] } : session),
    })),
  }))
}
