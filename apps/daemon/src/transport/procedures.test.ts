import { openAskSessionsOf } from "../sessions/open-asks"
import { CREDENTIAL_CANNOT_REACH } from "../../../../packages/protocol/src/station-refusals"
import { createSessionFiles, launchedFolderOf, nodeSessionFilesIo } from "../sessions/session-files"
import { testIds } from "../test-support/ids"
const TEST_IDS = testIds(0)
import { beforeEach as beforeRuntime, afterEach as afterRuntime } from "bun:test"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
let runtime: DaemonRuntime
beforeRuntime(() => { runtime = createDaemonRuntime() })
afterRuntime(() => runtime.dispose())
import { describe, expect, test } from "bun:test"
import { join } from "node:path"

import { digestEncodedStationTransferFiles } from "../stations/station-transfer"
import { encodedJsonOf } from "./encoded-answer"
import { agentActionProjection, buildProcedures, makeActionProcedureResolver, remoteAgentMailAdmission, SEND_WITHHELD_BY_REVIEW } from "./procedures"
import { agentToolInputsOf } from "../sessions/agent-tool-inputs"
import { createRemoteUpdateLine, createUpdateLine } from "./update-status"
import { createAgentSettings, type AgentAccountsPort, type AgentStationsPort } from "../conversations/agent-settings"
import { startAgentProbes, type AgentProbes, type ProbeOutcome } from "../conversations/agent-probes"
import type { ExhaustionEntry } from "../conversations/agent-accounts"
import { TEND_BUILD_ID } from "../../../../packages/protocol/src/wire-vocabulary"
import { REARM_REQUESTS, type RearmRequest } from "../../../../packages/protocol/src/connection-state"
import { createSessionHost, type HostingPort } from "../sessions/session-host"
import { PreCommitSnapshotStaleError } from "../sessions/session-mail"
import { openSessionGrantStore } from "../sessions/grant-store"
import { GRANT_JOURNAL_BOUNDS, openGrantJournal } from "../sessions/grant-journal"
import type { StationRecord } from "../state/state-document"
import { openStateWriter } from "../state/state-writer"
import { nodePageFiltersFiles, openPageFilters } from "../state/page-filters"
import { nodePaletteHistoryFiles, openPaletteHistory } from "../state/palette-history"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { fakeTerminalSpawn } from "../test-support/test-terminal"
import {
  INSTALLATION_SESSIONS_RESOURCE,
  isAgentBaseCall,
  TEND_TOOL_DEFINITIONS,
  type PermissionChecksAnswer,
  type Terminal,
  type UploadedFile,
} from "../../../../packages/tend/src/index"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { decodeGatewayStatus, type GatewayStatus } from "../../../../packages/protocol/src/phone-gateway-wire"
import type { MachineFileUploadEnd, MachineFileUploadPiece, MachineFileUploadStart } from "../../../../packages/protocol/src/machine-file-upload"
import { TEST_LAUNCH_ENVIRONMENT } from "../test-support/launch-environment"
import { createIsolateRunner, spawnIsolate } from "../isolate/isolate-runner"
import { isolateCommand } from "../isolate/isolate-command"
import { CODE_RUN_ANSWER_MAX_BYTES } from "../../../../packages/tend/src/saved-code"

let sentKeys = 0
const nextKey = (): string => `send-${++sentKeys}`

const bareStation = (id: string): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions: [],
})

const quietTerminal: Terminal = {
  id: "fake",
  spawn: () => fakeTerminalSpawn("t-1"),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fake"] }),
}

const directories = temporaryDirectories()

const openWorld = async (extra: Partial<Parameters<typeof buildProcedures>[0]> = {}, grants = false) => {
  const directory = await directories.create("tend-procedures-")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  await writer.write((document) => ({
    ...document,
    stations: [bareStation("workers")],
  }))
  const grantStore = grants ? await openSessionGrantStore({ id: testIds(0), path: join(directory, "grants.json") }) : undefined
  const grantJournal = grants ? await openGrantJournal({ ...GRANT_JOURNAL_BOUNDS, id: testIds(0), path: join(directory, "grant-calls.json") }) : undefined
  const sessions = createSessionHost({ launchEnvironment: TEST_LAUNCH_ENVIRONMENT, randomId: TEST_IDS,  clock: testClock({ startsAt: 0 }), scope: runtime.scope("services"), writer, socketPath: "/tmp/x.sock",
    ...(grantStore === undefined ? {} : { grantStore }), ...(grantJournal === undefined ? {} : { grantJournal }) })
  sessions.registerAdapter("workers", quietTerminal)
  const reloads: Array<{
    stationId: string
    expectedFingerprint: string | undefined
    retainedInvocationId?: string
  }> = []
  const hosted: Array<{ name: string; input: unknown }> = []
  const releases: string[] = []
  const machineUploads: Array<
    | { step: "begin"; input: MachineFileUploadStart }
    | { step: "append"; input: MachineFileUploadPiece }
    | { step: "complete"; input: MachineFileUploadEnd }
  > = []
  const machineDiscards: UploadedFile[] = []
  const drafts: Array<{ id: string; draft: string }> = []
  const pins: Array<{ id: string; ladder: string | null; by?: unknown }> = []
  sessions.wireConversations({
    draft: async (id: string, draft: string) => {
      drafts.push({ id, draft })
    },
    pin: async (id: string, ladder: string, by: unknown) => {
      pins.push({ id, ladder, by })
    },
    unpin: async (id: string) => {
      pins.push({ id, ladder: null })
    },
    markUnreachableActions: () => {},
  } as never)
  return {
    writer,
    sessions,
    grantStore,
    grantJournal,
    reloads,
    hosted,
    releases,
    machineUploads,
    machineDiscards,
    drafts,
    pins,
    procedures: buildProcedures({
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(sessions, process.cwd()) }),
      agentToolInputs: sessions.toolSurfaceOf,
      ...extra,
      sessions,
      machineFiles: {
        begin: async (input) => {
          machineUploads.push({ step: "begin", input })
          return "u-1"
        },
        append: async (input) => {
          machineUploads.push({ step: "append", input })
        },
        complete: async (input) => {
          machineUploads.push({ step: "complete", input })
          return { type: "file", machine: input.machine, id: "uploaded-1.txt", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5 }
        },
        discard: async (file) => {
          machineDiscards.push(file)
        },
      },
      drawStation: async (stationId, view) => {
        await writer.write((document) => ({
          ...document,
          stations: document.stations.map((station) =>
            station.id === stationId ? { ...station, draw: view } : station,
          ),
        }))
      },
      actionTools: extra.actionTools ?? (() => []),
      releaseMachinePin: async (stationId: string) => {
        releases.push(stationId)
      },
      restartStation: async () => {}, sendStationHome: async () => {},
      reloadStation: async (
        stationId: string,
        expectedFingerprint: string | undefined,
        retainedInvocationId?: string,
      ) => {
        reloads.push({ stationId, expectedFingerprint, retainedInvocationId })
        return { fingerprint: "ready-workers", revision: 7 }
      },
      remoteHosting: {
        ready: async () => {},
        stop: async () => {},
        source: async () => undefined,
        publishedGeneration: async () => undefined,
        syncCarry: async (input) => {
          hosted.push({ name: "host.sync", input })
          return { slot: input.carry.slot, digest: input.carry.digest }
        },
        activateCarry: async (input) => {
          hosted.push({ name: "host.activate", input })
          return { slot: input.carry.slot, digest: input.carry.digest, written: [], deleted: [], conflicts: [], skipped: [], runFailed: null }
        },
        sync: async (input) => {
          hosted.push({ name: "host.sync", input })
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            activeFingerprint: null,
          }
        },
        activate: async (input) => {
          hosted.push({ name: "host.activate", input })
          return {
            fingerprint: input.fingerprint,
            transferDigest: input.transferDigest,
            revision: 8,
          }
        },
      },
    }),
  }
}

describe("files.given on this daemon", () => {
  test("hands the call's stop signal to the wait", async () => {
    const signals: Array<AbortSignal | undefined> = []
    const { procedures } = await openWorld({
      givenFiles: {
        give: async () => ({ id: "give-1", name: "a.csv", bytes: 1 }),
        awaitChange: async (_after, _waitMs, signal) => {
          signals.push(signal)
          return { revision: 0, files: [] }
        },
        read: async () => new Uint8Array(),
      },
    })
    const stop = new AbortController()
    await procedures["files.given"]!({ after: 0, waitMs: 10_000 }, { caller: { kind: "user" }, signal: stop.signal })
    expect(signals).toEqual([stop.signal])
  })
})

describe("the hosted action procedure namespace", () => {
  test("one resolver owns the grammar and forwards local or remote agent authority", async () => {
    const calls: unknown[][] = []
    const resolve = makeActionProcedureResolver(
      async (stationId, actionName, input, agentToken) => {
        calls.push([stationId, actionName, input, agentToken])
        return "ran"
      },
    )

    for (const name of [
      "actions",
      "actions.workers",
      "actions.workers.run.extra",
      "action.workers.run",
    ]) {
      expect(resolve(name)).toBeUndefined()
    }

    const procedure = resolve("actions.workers.run")
    expect(procedure).toBeDefined()
    expect(
      await procedure?.(
        { value: 3 },
        {
          caller: {
            kind: "agent",
            sessionId: "sess-1",
            callsign: "called-sess-1",
            stationId: "workers",
            token: "0123456789abcdef0123456789abcdef",
          },
        },
      ),
    ).toBe("ran")
    expect(calls).toEqual([
      [
        "workers",
        "run",
        { value: 3 },
        "0123456789abcdef0123456789abcdef",
      ],
    ])

    expect(
      await procedure?.(
        { value: 4 },
        {
          caller: {
            kind: "agent",
            sessionId: "sess-remote",
            callsign: "called-sess-remote",
            stationId: "planner",
            forwarded: true,
          },
        },
      ),
    ).toBe("ran")
    expect(calls.at(-1)).toEqual([
      "workers",
      "run",
      { value: 4 },
      { sessionId: "sess-remote", stationId: "planner", callsign: "called-sess-remote" },
    ])
  })
})

test("a seat is named only by a station's own code: the person's and an agent's spawn are refused", async () => {
  const { procedures } = await openWorld()
  await expect(procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Lead", conversation: { keepAlive: false, seat: "lead" } })).rejects.toThrow("Only a station's own code")
  await expect(procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Lead", resting: { keepAlive: false, seat: "lead" } })).rejects.toThrow("Only a station's own code")
})

describe("the user's session procedures", () => {
  test("every advertised verb and read owns one implementation arm", async () => {
    const { writer, procedures } = await openWorld()
    expect(Object.getPrototypeOf(procedures)).toBeNull()
    expect(
      TEND_TOOL_DEFINITIONS.map(({ name }) => [
        name,
        Object.hasOwn(procedures, name),
        typeof procedures[name],
      ]),
    ).toEqual(
      TEND_TOOL_DEFINITIONS.map(({ name }) => [name, true, "function"]),
    )
    for (const inherited of ["__proto__", "constructor", "toString"]) {
      expect(Object.hasOwn(procedures, inherited)).toBe(false)
    }
    await runtime.dispose(); await writer.close()
  })

  test("diagnostics.read answers the build, the log path and the trace ring to the desktop user alone", async () => {
    const view = { records: [], bytes: 0, capacity: 2048, byteLimit: 524288,
      dropped: { invalid: 0, "unsupported-version": 0, oversized: 0, "forbidden-key": 0, capacity: 0, closed: 0 } }
    const { writer, procedures } = await openWorld({
      diagnostics: { logPath: "/state/daemon.log", traces: () => view },
    })
    expect(await procedures["diagnostics.read"]({})).toEqual({
      buildId: TEND_BUILD_ID,
      pid: process.pid,
      logPath: "/state/daemon.log",
      traces: view,
    })
    await expect(procedures["diagnostics.read"]({ verbose: true })).rejects.toThrow(/takes no input/)
    await expect(
      procedures["diagnostics.read"]({}, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }),
    ).rejects.toThrow(/cannot reach that procedure/)
    await expect(
      procedures["diagnostics.read"]({}, { caller: { kind: "device", id: "phone-1", label: "phone" } as never }),
    ).rejects.toThrow(/desktop's alone/)
    await runtime.dispose(); await writer.close()
  })

  test("boards.capture.listen and boards.capture.answer are the desktop's alone, and an answer is a base64 PNG per page", async () => {
    const { writer, procedures } = await openWorld({})
    const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }
    await expect(procedures["boards.capture.listen"]({ session: "s-1", board: "plan" }, agent)).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["boards.capture.answer"]({ session: "s-1", ask: "a", pages: {} }, agent)).rejects.toThrow(/cannot reach that procedure/)
    const phone = { caller: { kind: "device", id: "device-a", label: "Phone" } as never }
    await expect(procedures["boards.capture.listen"]({ session: "s-1", board: "plan" }, phone)).rejects.toThrow(/Capturing a board's pages is the desktop's alone/)
    await expect(procedures["boards.capture.answer"]({ session: "s-1", ask: "a", pages: {} }, phone)).rejects.toThrow(/Capturing a board's pages is the desktop's alone/)
    const leaving = new AbortController()
    leaving.abort()
    expect(await procedures["boards.capture.listen"]({ session: "s-1", board: "plan" }, { signal: leaving.signal })).toEqual({ ask: null })
    await expect(procedures["boards.capture.listen"]({ session: "s-1", board: "plan", extra: 1 })).rejects.toThrow(/does not know the key "extra"/)
    expect(await procedures["boards.capture.answer"]({ session: "s-1", ask: "gone", pages: { doc: { png: "iVBORw0KGgo=", width: 744, height: 900, revision: 3 } } })).toEqual({})
    await expect(procedures["boards.capture.answer"]({ session: "s-1", ask: "gone", pages: { doc: { png: "<svg>", width: 744, height: 900, revision: 3 } } })).rejects.toThrow(/not a base64 PNG/)
    await expect(procedures["boards.capture.answer"]({ session: "s-1", ask: "gone", pages: { doc: { png: "iVBORw0KGgo=", width: 0, height: 900, revision: 3 } } })).rejects.toThrow(/width is a whole number/)
    await expect(procedures["boards.capture.answer"]({ session: "s-1", ask: "gone", pages: { doc: { png: "iVBORw0KGgo=", width: 744, height: 900 } } })).rejects.toThrow(/revision is the board revision/)
    await expect(procedures["boards.capture.answer"]({ ask: "gone", pages: {} })).rejects.toThrow(/exactly one of "session" or "station"/)
    await expect(procedures["boards.capture.listen"]({ session: "s-1", station: "prs", board: "plan" })).rejects.toThrow(/exactly one of "session" or "station"/)
    await runtime.dispose(); await writer.close()
  })

  test("devices.revoke on a machine removes the phone through the machine's own grants and answers the gateway's status without it", async () => {
    const jwk = { kty: "EC" as const, crv: "P-256" as const, x: "x".repeat(43), y: "y".repeat(43) }
    let grants = [{ id: "device-a", name: "Phone", pairedAt: "2026-10-13T00:00:00.000Z", jwk }, { id: "device-b", name: "iPad", pairedAt: "2026-10-14T00:00:00.000Z", jwk }]
    const status = (): GatewayStatus => ({
      enabled: true, listening: false, port: 0, address: null, addresses: [], away: null, code: null,
      fingerprint: "f".repeat(32), lines: [], relayUrl: null,
      devices: grants.map(({ id, name, pairedAt }) => ({ id, name, pairedAt, connected: false })),
    })
    const { writer, procedures } = await openWorld({
      machineGrants: {
        owner: {
          revoke: async (deviceId) => {
            grants = grants.filter(grant => grant.id !== deviceId)
            return { version: 1, machineId: "brian@dev.internal", installationId: "a".repeat(26), revision: 4, grants }
          },
        },
        gateway: { status },
      },
    })
    const answer = decodeGatewayStatus(await procedures["devices.revoke"]({ id: "device-a" }))
    expect(answer.devices.map(device => device.id)).toEqual(["device-b"])
    await expect(procedures["devices.revoke"]({ id: "device-b" }, { caller: { kind: "device", id: "device-b", label: "iPad" } as never })).rejects.toThrow(/desktop's alone/)
    await expect(procedures["devices.revoke"]({ id: "device-b" }, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } })).rejects.toThrow(/cannot reach that procedure/)
    expect(grants.map(grant => grant.id)).toEqual(["device-b"])
    await runtime.dispose(); await writer.close()
  })

  test("updates.status reads back the line the desktop last reported, to anyone, and is listed as a read for the user and for agents", async () => {
    const { writer, procedures } = await openWorld({ updateLine: createUpdateLine({ state: async () => null, install: async () => null, switchNow: async () => null }) })
    const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }
    await expect(procedures["updates.status"]({})).rejects.toThrow("The Tend app has not reported its update state to this daemon.")
    await procedures["updates.report"]({ line: "alpha.86 ready" })
    expect(await procedures["updates.status"]({})).toEqual({ line: "alpha.86 ready" })
    expect(await procedures["updates.status"]({}, agent)).toEqual({ line: "alpha.86 ready" })
    await procedures["updates.report"]({ line: "alpha.86 waits: 1 conversation" })
    expect(await procedures["updates.status"]({})).toEqual({ line: "alpha.86 waits: 1 conversation" })
    await expect(procedures["updates.status"]({ verbose: true })).rejects.toThrow(/verbose/)
    await expect(procedures["updates.report"]({ line: "" })).rejects.toThrow(/updates.report line/)
    await expect(procedures["updates.report"]({ line: "x", extra: 1 })).rejects.toThrow()
    await expect(procedures["updates.report"]({ line: "alpha.99 ready" }, agent)).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["updates.report"]({ line: "alpha.99 ready" }, { caller: { kind: "device", id: "phone-1", label: "phone" } as never })).rejects.toThrow(/desktop's alone/)
    const listed = (answer: unknown) => (answer as { tools: Array<{ name: string; input: unknown }> }).tools.find(({ name }) => name === "updates.status")
    expect(listed(await procedures.tools!({}))?.input).toEqual({ type: "object", additionalProperties: false, required: [], properties: {} })
    expect(listed(await procedures.tools!({}, agent))).toBeDefined()
    await runtime.dispose(); await writer.close()
  })

  test("stations.types names where this daemon installs station types and the build that runs, to the user and to agents; a daemon without them refuses", async () => {
    const stationTypes = { directory: "/config/types", tsconfig: "/config/tsconfig.json", build: "0.0.1-alpha.200+0123456789ab" }
    const { writer, procedures } = await openWorld({ stationTypes })
    const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }
    expect(await procedures["stations.types"]({})).toEqual(stationTypes)
    expect(await procedures["stations.types"]({}, agent)).toEqual(stationTypes)
    const listed = (answer: unknown) => (answer as { tools: Array<{ name: string }> }).tools.find(({ name }) => name === "stations.types")
    expect(listed(await procedures.tools!({}, agent))).toBeDefined()
    await writer.close()
    const bare = await openWorld()
    await expect(bare.procedures["stations.types"]({})).rejects.toThrow("Only the daemon on the computer that runs the Tend app installs station types.")
    await bare.writer.close(); await runtime.dispose()
  })

  test("a remote machine's daemon says updates.status is answered on the computer that runs the Tend app", async () => {
    const { writer, procedures } = await openWorld({ updateLine: createRemoteUpdateLine("brian@dev-brian") })
    const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }
    await expect(procedures["updates.status"]({}, agent)).rejects.toThrow("Tend's update state is known only to the daemon on the computer that runs the Tend app; this daemon runs on brian@dev-brian.")
    await runtime.dispose(); await writer.close()
  })

  const STAGED = { revision: 4, phase: "staged", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139", token: "update-7", staged: { buildId: "0.0.1-alpha.139+3e6c060fd3e0", untested: false } }
  const attachedApp = (state: unknown) => {
    const asked: Array<{ verb: string; token?: string }> = []
    const app = {
      state: async () => state,
      install: async (token: string) => {
        asked.push({ verb: "install", token })
        return { ...STAGED, revision: 5, phase: "waiting", waiting: { conversations: 2, remote: 0, deploy: null } }
      },
      switchNow: async () => {
        asked.push({ verb: "switch" })
        return { revision: 6, phase: "installing", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139" }
      },
    }
    return { asked, app }
  }

  test("updates.install asks the attached app to install the ready build with its offer's token and answers the app's new state", async () => {
    const { asked, app } = attachedApp(STAGED)
    const { writer, procedures } = await openWorld({ updateLine: createUpdateLine(app) })
    expect(await procedures["updates.install"]({})).toEqual({
      phase: "waiting", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139",
      staged: { buildId: "0.0.1-alpha.139+3e6c060fd3e0", untested: false }, waiting: { conversations: 2, remote: 0, deploy: null },
    })
    expect(asked).toEqual([{ verb: "install", token: "update-7" }])
    await expect(procedures["updates.install"]({ build: "0.0.1-alpha.138+aaaaaaaaaaaa" })).rejects.toThrow("The ready build is 0.0.1-alpha.139+3e6c060fd3e0, not 0.0.1-alpha.138+aaaaaaaaaaaa.")
    const phone = { caller: { kind: "device", id: "phone-1", label: "phone" } as never }
    await expect(procedures["updates.install"]({}, phone)).rejects.toThrow("Updates are the desktop's alone.")
    await expect(procedures["updates.switch"]({}, phone)).rejects.toThrow("Updates are the desktop's alone.")
    expect(asked).toHaveLength(1)
    await procedures["updates.install"]({ build: "0.0.1-alpha.139+3e6c060fd3e0" })
    expect(asked).toHaveLength(2)
    await runtime.dispose(); await writer.close()
  })

  test("updates.switch asks the attached app to switch to the build that waits, and refuses one that is only ready", async () => {
    const waiting = attachedApp({ ...STAGED, phase: "waiting", waiting: { conversations: 1, remote: 0, deploy: null } })
    const { writer, procedures } = await openWorld({ updateLine: createUpdateLine(waiting.app) })
    expect(await procedures["updates.switch"]({})).toEqual({ phase: "installing", currentVersion: "0.0.1-alpha.137", version: "0.0.1-alpha.139" })
    expect(waiting.asked).toEqual([{ verb: "switch" }])
    const ready = attachedApp(STAGED)
    const second = await openWorld({ updateLine: createUpdateLine(ready.app) })
    await expect(second.procedures["updates.switch"]({})).rejects.toThrow("0.0.1-alpha.139+3e6c060fd3e0 is ready but not installing; tend update install starts it.")
    expect(ready.asked).toEqual([])
    await runtime.dispose(); await writer.close(); await second.writer.close()
  })

  test("updates.install refuses when no app is attached and when nothing is ready", async () => {
    const remote = await openWorld({ updateLine: createRemoteUpdateLine("brian@dev-brian") })
    await expect(remote.procedures["updates.install"]({})).rejects.toThrow("Install from the Mac app; this daemon has no app attached.")
    await expect(remote.procedures["updates.switch"]({})).rejects.toThrow("Install from the Mac app; this daemon has no app attached.")
    const absent = await openWorld({ updateLine: createUpdateLine(attachedApp(null).app) })
    await expect(absent.procedures["updates.install"]({})).rejects.toThrow("Install from the Mac app; this daemon has no app attached.")
    const idle = attachedApp({ revision: 1, phase: "idle", currentVersion: "0.0.1-alpha.137" })
    const nothing = await openWorld({ updateLine: createUpdateLine(idle.app) })
    await expect(nothing.procedures["updates.install"]({})).rejects.toThrow("Nothing is ready to install; run install:local first.")
    await expect(nothing.procedures["updates.switch"]({})).rejects.toThrow("Nothing is ready to install; run install:local first.")
    expect(idle.asked).toEqual([])
    await runtime.dispose(); await remote.writer.close(); await absent.writer.close(); await nothing.writer.close()
  })

  test("only the person in the app turns this machine's checks off: a session credential, even granted, and a phone are refused", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    await writer.write((document) => ({ ...document, stations: [...document.stations, { id: "safety", title: "Safety", updatedRevision: 0, draw: null, view: null, conditions: [], sessions: [] }], agents: { permissions: { checker: "safety", gated: ["tend"], warnAfter: 3, stopAfter: 5 } } }))
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    await sessions.verbsFor("workers").mintGrant!({ sessionId, for: "user", resources: ["@tool"], operations: ["permissions.switch"], epoch: "worker-reach" }).catch(() => undefined)
    const off = { stationId: "safety", checks: "off" }
    await expect(procedures["permissions.switch"]!(off, agent)).rejects.toThrow(CREDENTIAL_CANNOT_REACH)
    await expect(procedures["permissions.switch"]!(off, { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef", forwarded: true } as never })).rejects.toThrow(CREDENTIAL_CANNOT_REACH)
    await expect(procedures["permissions.switch"]!(off, { caller: { kind: "device", id: "phone-1", label: "phone" } as never })).rejects.toThrow("is the desktop's alone")
    expect(writer.current().checksOff).toBeUndefined()
    expect(await procedures["permissions.switch"]!(off)).toEqual({ offSince: expect.any(String) })
    await expect(procedures["permissions.switch"]!({ stationId: "safety", checks: "on" }, agent)).rejects.toThrow(CREDENTIAL_CANNOT_REACH)
    expect(writer.current().checksOff).toBeDefined()
    expect(await procedures["permissions.switch"]!({ stationId: "safety", checks: "on" })).toEqual({ offSince: null })
    await expect(procedures["permissions.switch"]!({ stationId: "safety", checks: "maybe" })).rejects.toThrow('permissions.switch takes checks: "on" or "off".')
    await runtime.dispose(); await writer.close()
  })

  test("a session reaches updates.install and updates.switch only with a grant", async () => {
    const { asked, app } = attachedApp(STAGED)
    const { writer, procedures, sessions } = await openWorld({ updateLine: createUpdateLine(app) }, true)
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Keeper", launch: { executable: "sh" } })) as { id: string }).id
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    await expect(procedures["updates.install"]({}, agent)).rejects.toThrow("no current grant")
    await expect(procedures["updates.switch"]({}, agent)).rejects.toThrow("no current grant")
    expect(asked).toEqual([])
    await sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", resources: ["@tool"], operations: ["updates.install", "updates.switch"], epoch: "keeper-installs" })
    expect((await procedures["updates.install"]({}, agent)) as { phase: string }).toMatchObject({ phase: "waiting" })
    expect(asked).toEqual([{ verb: "install", token: "update-7" }])
    await runtime.dispose(); await writer.close()
  })

  test("an agent files a report of a problem with Tend as its own session, without a grant, and the person reads every report", async () => {
    const filed: unknown[] = []
    const report = { machine: "local", number: 1, revision: 1, title: "Push refused", build: "b", fold: null, count: 1, filings: [] }
    const reports = {
      machine: "local",
      fileByAgent: async (sessionId: string, input: unknown) => { filed.push({ sessionId, input }); return { machine: "local", number: 1, title: "Push refused", joined: 0 } },
      fileByStation: async () => { throw new Error("not here") },
      list: async () => [report],
    }
    const { writer, procedures } = await openWorld({ reports } as never, true)
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Fixer", launch: { executable: "sh" } })) as { id: string }).id
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    const input = { title: "Push refused", tried: "Pressed Push", happened: "Refused", expected: "Pushed", evidence: [] }
    expect(await procedures["reports.file"]!(input, agent)).toEqual({ machine: "local", number: 1, title: "Push refused", joined: 0 })
    expect(filed).toEqual([{ sessionId, input }])
    const tools = (await procedures.tools!({}, agent)) as { tools: Array<{ name: string }> }
    expect(tools.tools.map(({ name }) => name)).toContain("reports.file")
    await expect(procedures["reports.file"]!(input)).rejects.toThrow("A person reports from Report a problem")
    await expect(procedures["reports.file"]!({ ...input, evidence: undefined }, agent)).rejects.toThrow()
    expect(await procedures["reports.list"]!({})).toEqual({ hosts: [{ machine: "local", local: true, reports: [report] }], unreachable: [] })
    await expect(procedures["reports.list"]!({}, agent)).rejects.toThrow()
    await runtime.dispose(); await writer.close()
  })

  test("a listing asked with since answers only reports revised after the machine's revision, and the machine's newest", async () => {
    const report = (number: number, revision: number) => ({ machine: "local", number, revision, title: `r${number}`, build: "b", fold: null, count: 1, filings: [] })
    const reports = {
      machine: "local",
      fileByAgent: async () => { throw new Error("not here") },
      fileByStation: async () => { throw new Error("not here") },
      list: async () => [report(1, 3), report(2, 5)],
    }
    const { writer, procedures } = await openWorld({ reports } as never, true)
    expect(await procedures["reports.list"]!({ since: { local: 5 } })).toEqual({ hosts: [{ machine: "local", local: true, reports: [], newest: 5 }], unreachable: [] })
    expect(await procedures["reports.list"]!({ since: { local: 4 } })).toEqual({ hosts: [{ machine: "local", local: true, reports: [report(2, 5)], newest: 5 }], unreachable: [] })
    expect(await procedures["reports.list"]!({ since: { elsewhere: 9 } })).toEqual({ hosts: [{ machine: "local", local: true, reports: [report(1, 3), report(2, 5)], newest: 5 }], unreachable: [] })
    await expect(procedures["reports.list"]!({ since: { local: 1.5 } })).rejects.toThrow("nonnegative whole revision")
    await expect(procedures["reports.list"]!({ since: { local: "5" } })).rejects.toThrow()
    await runtime.dispose(); await writer.close()
  })

  test("a session's tool catalogue is built once at the same inputs; another station's view or frame churn and its own subtitle leave it, and its refs or a station's actions rebuild it", async () => {
    let builds = 0
    const station = (id: string, actionsFingerprint: string, view: string) =>
      ({ id, sessions: [], actions: [], actionsFingerprint, frame: { kind: view === "" ? "stopped" : "view" }, view: view === "" ? null : { fingerprint: view } })
    let snapshot = { revision: 1, stations: [station("workers", "workers-a", "w-1"), station("prs", "prs-a", "p-1")] }
    let surfaceOf: (sessionId: string) => string | undefined = () => undefined
    const { writer, procedures, sessions } = await openWorld({
      agentToolInputs: agentToolInputsOf({ surfaceOf: (sessionId) => surfaceOf(sessionId), actionToolsRevision: () => "local",
        snapshots: { current: () => snapshot as never, subscribe: () => () => {} } }),
      actionTools: () => { builds += 1; return [] },
    })
    surfaceOf = sessions.toolSurfaceOf
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Lister", launch: { executable: "sh" } })) as { id: string }).id
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    const reSession = (change: (session: StationRecord["sessions"][number]) => StationRecord["sessions"][number]) => writer.write((document) => ({
      ...document,
      stations: document.stations.map((held) => ({ ...held, sessions: held.sessions.map((session) => session.id === sessionId ? change(session) : session) })),
    }))
    await procedures.tools!({}, agent)
    await procedures.tools!({}, agent)
    expect(builds).toBe(1)
    snapshot = { revision: 2, stations: [station("workers", "workers-a", "w-1"), station("prs", "prs-a", "p-2")] }
    await procedures.tools!({}, agent)
    snapshot = { revision: 3, stations: [station("workers", "workers-a", "w-2"), station("prs", "prs-a", "")] }
    await procedures.tools!({}, agent)
    await reSession((session) => ({ ...session, subtitle: "Reading the diff" }))
    await procedures.tools!({}, agent)
    expect(builds).toBe(1)
    await reSession((session) => ({ ...session, refs: [{ kind: "reviewer", id: "1" }] }))
    await procedures.tools!({}, agent)
    expect(builds).toBe(2)
    snapshot = { revision: 4, stations: [station("workers", "workers-a", "w-2"), station("prs", "prs-b", "")] }
    await procedures.tools!({}, agent)
    expect(builds).toBe(3)
    await runtime.dispose(); await writer.close()
  })

  test("a session reads every machine's reports and log groups only with a grant on them", async () => {
    const report = { machine: "local", number: 1, revision: 1, title: "Push refused", build: "b", fold: null, count: 1, filings: [] }
    const group = { key: "error\nx", kind: "error" as const, message: "x", detail: [], count: 2, firstAt: "a", lastAt: "b", subjects: [], moreSubjects: 0 }
    const reports = { machine: "local", fileByAgent: async () => { throw new Error("not here") }, fileByStation: async () => { throw new Error("not here") }, list: async () => [report] }
    const { writer, procedures, sessions } = await openWorld({ reports, logGroups: { machine: "local", groups: { read: async () => [group] } } } as never, true)
    const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
    const keeper = await spawn("Keeper")
    const other = await spawn("Other")
    const agent = (sessionId: string) => ({ caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } })
    const names = async (sessionId: string) => ((await procedures.tools!({}, agent(sessionId))) as { tools: Array<{ name: string }> }).tools.map(({ name }) => name)
    await sessions.verbsFor("workers").mintGrant!({ sessionId: keeper, for: "session", resources: ["@tool"], operations: ["reports.list", "logs.groups"], epoch: "keeper-listings" })
    expect(await procedures["reports.list"]!({}, agent(keeper))).toEqual({ hosts: [{ machine: "local", local: true, reports: [report] }], unreachable: [] })
    expect(await procedures["logs.groups"]!({}, agent(keeper))).toEqual({ hosts: [{ machine: "local", local: true, groups: [group] }], unreachable: [] })
    expect(await names(keeper)).toEqual(expect.arrayContaining(["reports.list", "logs.groups"]))
    await expect(procedures["reports.list"]!({}, agent(other))).rejects.toThrow("no current grant")
    await expect(procedures["logs.groups"]!({}, agent(other))).rejects.toThrow("no current grant")
    expect(await names(other)).not.toContain("reports.list")
    const forwarded = { caller: { kind: "agent" as const, sessionId: keeper, callsign: `called-${keeper}`, stationId: "workers", forwarded: true as const } }
    await expect(procedures["reports.list"]!({}, forwarded as never)).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    await runtime.dispose(); await writer.close()
  })

  test("a session keeps its own saved code without a grant; the person and a forwarded call do not reach it", async () => {
    const { writer, procedures } = await openWorld({}, true)
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sprout", launch: { executable: "sh" } })) as { id: string }).id
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === sessionId
          ? { ...session, run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program: "pi", sessionFile: `/state/${sessionId}.jsonl`, summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } } } as never
          : session),
      })),
    }))
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    expect(await procedures["code.save"]!({ name: "gather", kind: "program", source: "return 1" }, agent)).toMatchObject({ name: "gather", revision: 1 })
    expect(await procedures["code.list"]!({}, agent)).toMatchObject({ code: [{ name: "gather" }] })
    expect(await procedures["code.get"]!({ name: "gather" }, agent)).toMatchObject({ source: "return 1" })
    await procedures["code.remove"]!({ name: "gather" }, agent)
    expect(await procedures["code.list"]!({}, agent)).toEqual({ code: [] })
    await expect(procedures["code.list"]!({})).rejects.toThrow(/session/)
    await expect(procedures["code.list"]!({}, { caller: { ...agent.caller, forwarded: true } } as never)).rejects.toThrow(/cannot reach/)
    await runtime.dispose(); await writer.close()
  })

  test("the person reads the health of this daemon's stations, and an agent cannot", async () => {
    const station = { stationId: "prs", title: "Pull requests", destinationName: "prs", activation: { fingerprint: "f-1" }, conditions: [{ kind: "loop-failing", detail: "It threw." }], stack: ["at head (prs/queue.ts:3:15)"] }
    const { writer, procedures } = await openWorld({ stationHealth: { machine: "local", read: () => [station] } })
    expect(await procedures["stations.health"]!({})).toEqual({ hosts: [{ machine: "local", local: true, stations: [station] }], unreachable: [] })
    await expect(procedures["stations.health"]!({}, { caller: { kind: "agent", sessionId: "s", callsign: "called-s", stationId: "workers", token: "t" } })).rejects.toThrow()
    const bare = await openWorld()
    await expect(bare.procedures["stations.health"]!({})).rejects.toThrow("Station health is not read on this daemon.")
    await runtime.dispose(); await writer.close(); await bare.writer.close()
  })

  test("the person reads this daemon's log groups, and an agent cannot", async () => {
    const group = { key: "error\nx", kind: "error" as const, message: "x", detail: [], count: 2, firstAt: "a", lastAt: "b", subjects: [], moreSubjects: 0 }
    const { writer, procedures } = await openWorld({ logGroups: { machine: "local", groups: { read: async () => [group] } } })
    expect(await procedures["logs.groups"]!({})).toEqual({ hosts: [{ machine: "local", local: true, groups: [group] }], unreachable: [] })
    await expect(procedures["logs.groups"]!({}, { caller: { kind: "agent", sessionId: "s", callsign: "called-s", stationId: "workers", token: "t" } })).rejects.toThrow()
    const bare = await openWorld()
    await expect(bare.procedures["logs.groups"]!({})).rejects.toThrow("The log is not read on this daemon.")
    await runtime.dispose(); await writer.close(); await bare.writer.close()
  })

  test("a daemon built without an update line says so", async () => {
    const { writer, procedures } = await openWorld()
    await expect(procedures["updates.status"]({})).rejects.toThrow("Update status is unavailable on this daemon.")
    await expect(procedures["updates.report"]({ line: "alpha.86 ready" })).rejects.toThrow("Update status is unavailable on this daemon.")
    await runtime.dispose(); await writer.close()
  })

  test("a daemon built without diagnostics says so", async () => {
    const { writer, procedures } = await openWorld()
    await expect(procedures["diagnostics.read"]({})).rejects.toThrow(/unavailable on this daemon/)
    await runtime.dispose(); await writer.close()
  })

  test("spawn, kill, revive round-trip through the table", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      stationId: "workers",
      displayName: "From the app",
      subtitle: "Initial subtitle",
      launch: { executable: "sh" },
    })) as { id: string }
    expect(writer.current().stations[0].sessions[0].id).toBe(spawned.id)
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "Preserved", expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).toMatchObject({ displayName: "Preserved", subtitle: "Initial subtitle" })
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "Set", subtitle: "Replacement", expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).toMatchObject({ displayName: "Set", subtitle: "Replacement" })
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "Cleared", subtitle: null, expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).not.toHaveProperty("subtitle")
    const onPr = { kind: "pr", id: "41", url: "https://github.com/o/r/pull/41", target: { station: "prs", desk: "41" } }
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "On a PR", refs: [onPr], expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).toMatchObject({ displayName: "On a PR", refs: [onPr] })
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "Still on it", expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).toMatchObject({ refs: [onPr] })
    await procedures["sessions.rename"]({ id: spawned.id, displayName: "Off it", refs: null, expectedIdentityRevision: writer.current().stations[0].sessions[0].identityRevision })
    expect(writer.current().stations[0].sessions[0]).not.toHaveProperty("refs")
    const born = (await procedures["sessions.spawn"]({
      stationId: "workers",
      displayName: "Born on it",
      refs: [onPr],
      launch: { executable: "sh" },
    })) as { id: string }
    expect(writer.current().stations[0].sessions.find((session) => session.id === born.id)).toMatchObject({ refs: [onPr] })
    await procedures["sessions.archive"]({ id: born.id })
    await procedures["sessions.archive"]({ id: spawned.id })
    expect(writer.current().stations[0].sessions).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("delete and deleteArchived round-trip archived sessions through the table", async () => {
    const { writer, procedures } = await openWorld()
    const spawnArchived = async (displayName: string): Promise<string> => {
      const spawned = (await procedures["sessions.spawn"]({
        stationId: "workers",
        displayName,
        launch: { executable: "sh" },
      })) as { id: string }
      await procedures["sessions.archive"]({ id: spawned.id })
      return spawned.id
    }
    const first = await spawnArchived("First archive")
    await procedures["sessions.delete"]({ id: first })
    expect(writer.current().archived).toEqual([])

    await spawnArchived("Second archive")
    await spawnArchived("Third archive")
    await expect(procedures["sessions.deleteArchived"]({})).resolves.toEqual({
      deleted: 2,
      alreadyDeleting: 0,
      refused: [],
    })
    expect(writer.current().archived).toEqual([])
    await expect(
      procedures["sessions.deleteArchived"]({ id: "not-input" }),
    ).rejects.toThrow(
      "sessions.deleteArchived takes no input; call it with {}.",
    )
    await runtime.dispose(); await writer.close()
  })

  test("sessions.draft carries the exact replacement to conversation custody", async () => {
    const { writer, procedures, drafts } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [
          {
            id: "sess-draft",
            callsign: "called-sess-draft",
            identityRevision: 0,
            displayName: "Draft keeper",
            alive: false,
            machine: "local",
            terminal: "pi",
            terminalSessionId: null,
            token: "draft-token",
            launch: { executable: "pi" },
            card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
            run: {
              kind: "conversation" as const,
              keepAlive: false, rest: { kind: "none" as const },
              program: "pi",
              sessionFile: "/state/sess-draft.jsonl",
              summary: {
                status: "exited" as const,
                revision: 0,
                epoch: 1,
                pendingRequests: 0,
              },
            },
          },
        ],
      })),
    }))

    await procedures["sessions.draft"]({
      id: "sess-draft",
      draft: "unsent words",
    })

    expect(drafts).toEqual([{ id: "sess-draft", draft: "unsent words" }])
    await expect(
      procedures["sessions.draft"]({
        id: "sess-draft",
        draft: "words",
        surprise: true,
      }),
    ).rejects.toThrow(/surprise/)
    await runtime.dispose(); await writer.close()
  })

  test("the person pins and unpins a conversation; an agent's own call is refused, and a station's pin action pins as that station", async () => {
    const { writer, sessions, procedures, pins } = await openWorld()
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [{
          id: "sess-pin", callsign: "called-sess-pin", identityRevision: 0, displayName: "Sensitive", alive: false, machine: "local", terminal: "pi",
          terminalSessionId: null, token: "pin-token", launch: { executable: "pi" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
          run: { kind: "conversation" as const, keepAlive: false, rest: { kind: "none" as const }, program: "pi", sessionFile: "/state/sess-pin.jsonl", summary: { status: "exited" as const, revision: 0, epoch: 1, pendingRequests: 0 } },
        }],
      })),
    }))
    const agent = { caller: { kind: "agent" as const, sessionId: "sess-pin", callsign: "called-sess-pin", stationId: "workers", token: "t" } }

    await procedures["sessions.pin"]!({ id: "sess-pin", ladder: "us-only" })
    await procedures["sessions.unpin"]!({ id: "sess-pin" })
    await expect(procedures["sessions.pin"]!({ id: "sess-pin", ladder: "us-only" }, agent)).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["sessions.unpin"]!({ id: "sess-pin" }, agent)).rejects.toThrow(/cannot reach that procedure/)
    await sessions.verbsFor("workers").pin({ id: "sess-pin", ladder: "us-only" })
    await expect(sessions.verbsFor("other").pin({ id: "sess-pin", ladder: "us-only" })).rejects.toThrow(/pins only its own sessions/)
    await expect(procedures["sessions.pin"]!({ id: "sess-pin" })).rejects.toThrow(/ladder/)

    expect(pins).toEqual([
      { id: "sess-pin", ladder: "us-only", by: { kind: "person" } },
      { id: "sess-pin", ladder: null },
      { id: "sess-pin", ladder: "us-only", by: { kind: "station", station: "workers" } },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("unknown keys and missing targets are refused speakably", async () => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({
        stationId: "workers",
        displayName: "X",
        launch: { executable: "sh" },
        surprise: 1,
      }),
    ).rejects.toThrow(/surprise/)
    await expect(procedures["sessions.archive"]({})).rejects.toThrow(/id/)
    await expect(
      procedures["sessions.revive"]({ id: "sess-nope", then: "continue" }),
    ).rejects.toThrow(/sess-nope/)
    await runtime.dispose(); await writer.close()
  })

  test("sessions.spawn refuses an env array advertised as an object", async () => {
    const { writer, procedures } = await openWorld()

    await expect(
      procedures["sessions.spawn"]({
        stationId: "workers",
        displayName: "Array env",
        launch: { executable: "sh", env: ["array-value"] },
      }),
    ).rejects.toThrow(/env/)
    expect(writer.current().stations[0]!.sessions).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test.each([
    ["empty display name", { displayName: "", launch: { executable: "sh" } }, /display name/i],
    ["padded display name", { displayName: " padded", launch: { executable: "sh" } }, /display name/i],
    ["multi-line display name", { displayName: "two\nlines", launch: { executable: "sh" } }, /display name/i],
    ["long display name", { displayName: "x".repeat(81), launch: { executable: "sh" } }, /display name/i],
    ["empty executable", { displayName: "Fine", launch: { executable: "" } }, /executable/i],
    ["array launch", { displayName: "Fine", launch: [] }, /launch/i],
    ["record args", { displayName: "Fine", launch: { executable: "sh", args: {} } }, /args/i],
    ["non-string arg", { displayName: "Fine", launch: { executable: "sh", args: [1] } }, /args/i],
    ["non-string cwd", { displayName: "Fine", launch: { executable: "sh", cwd: 1 } }, /cwd/i],
    ["non-string env value", { displayName: "Fine", launch: { executable: "sh", env: { BAD: 1 } } }, /env/i],
    ["unknown launch key", { displayName: "Fine", launch: { executable: "sh", surprise: true } }, /surprise/i],
  ] as const)("sessions.spawn rejects %s from its advertised schema", async (_label, spawn, message) => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({ stationId: "workers", ...spawn }),
    ).rejects.toThrow(message)
    expect(writer.current().stations[0]!.sessions).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("sessions.spawn keeps prototype-named env keys as inert string data", async () => {
    const { writer, procedures } = await openWorld()
    const env = JSON.parse(
      '{"__proto__":"proto","constructor":"ctor","toString":"string"}',
    )
    await procedures["sessions.spawn"]({
      stationId: "workers",
      displayName: "Prototype env",
      launch: { executable: "sh", env },
    })

    const stored = writer.current().stations[0]!.sessions[0]!.launch.env!
    expect(Object.keys(stored)).toEqual(["__proto__", "constructor", "toString"])
    expect(Object.getPrototypeOf(stored)).toBeNull()
    expect({}.constructor).toBe(Object)
    await runtime.dispose(); await writer.close()
  })

  test.each([
    [{ displayName: "Fine", launch: [] }, "spawn needs its launch: { executable, args?, cwd?, env? }."],
    [{ displayName: "Fine", launch: { executable: "sh", args: {} } }, "The launch args must be an array of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", args: [1] } }, "The launch args must be an array of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", cwd: 1 } }, "The launch cwd must be a string."],
    [{ displayName: "Fine", launch: { executable: "sh", env: [] } }, "The launch env must be an object of strings."],
    [{ displayName: "Fine", launch: { executable: "sh", env: { BAD: 1 } } }, 'The launch env value for "BAD" must be a string.'],
    [{ displayName: "Fine", launch: { executable: "sh", surprise: true } }, 'The launch does not know the key "surprise".'],
  ] as const)("sessions.spawn preserves its established nested refusal copy %#", async (spawn, message) => {
    const { writer, procedures } = await openWorld()
    await expect(
      procedures["sessions.spawn"]({ stationId: "workers", ...spawn }),
    ).rejects.toThrow(message)
    await runtime.dispose(); await writer.close()
  })

  test("card is an explicit draw choice: omission refuses and null clears", async () => {
    const { writer, procedures } = await openWorld()
    const spawned = (await procedures["sessions.spawn"]({
      stationId: "workers",
      displayName: "Card",
      launch: { executable: "sh" },
    })) as { id: string }

    await expect(
      procedures["sessions.draw"]({ id: spawned.id }),
    ).rejects.toThrow(/card/)
    await expect(
      procedures["sessions.draw"]({ id: spawned.id, card: null }),
    ).resolves.toBeUndefined()
    expect(writer.current().stations[0].sessions[0].card.station).toBeNull()
    await runtime.dispose(); await writer.close()
  })
})

describe("machine file procedures", () => {
  test("an upload begins, takes its bytes and completes on a machine without naming or requiring a session", async () => {
    const { writer, procedures, machineUploads } = await openWorld()
    const start = { machine: "dev@host", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5, note: null }
    const piece = { machine: "dev@host", upload: "u-1", offset: 0, data: "bm90ZXM=" }

    await expect(procedures["machines.upload.begin"]!(start)).resolves.toEqual({ upload: "u-1" })
    await expect(procedures["machines.upload.append"]!(piece)).resolves.toBeUndefined()
    await expect(procedures["machines.upload.complete"]!({ machine: "dev@host", upload: "u-1" })).resolves.toEqual({
      type: "file", machine: "dev@host", id: "uploaded-1.txt", name: "notes.txt", mimeType: "text/plain", sizeBytes: 5,
    })
    expect(machineUploads).toEqual([
      { step: "begin", input: start },
      { step: "append", input: { machine: "dev@host", upload: "u-1", offset: 0, bytes: Buffer.from("notes") } },
      { step: "complete", input: { machine: "dev@host", upload: "u-1" } },
    ])
    await runtime.dispose(); await writer.close()
  })

  test("a piece that is not base64 is refused before it reaches the machine", async () => {
    const { writer, procedures, machineUploads } = await openWorld()
    const piece = { machine: "dev@host", upload: "u-1", offset: 0 }

    for (const data of ["bm90ZXM", "bm9$ZXM=", "bm90Z==="]) {
      await expect(procedures["machines.upload.append"]!({ ...piece, data })).rejects.toThrow("machines.upload.append data must be base64")
    }
    expect(machineUploads).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("an upload carries the agent's note, and an upload that names none carries null", async () => {
    const { writer, procedures, machineUploads } = await openWorld()
    const input = { machine: "dev@host", name: "tend-board-state.txt", mimeType: "text/plain", sizeBytes: 5 }

    await procedures["machines.upload.begin"]!({ ...input, note: "The Board state snapshot. Read the complete file before acting on the Board." })
    await procedures["machines.upload.begin"]!(input)
    await expect(procedures["machines.upload.begin"]!({ ...input, note: 7 })).rejects.toThrow("machines.upload.begin note")

    expect(machineUploads.flatMap(entry => entry.step === "begin" ? [entry.input.note] : [])).toEqual(["The Board state snapshot. Read the complete file before acting on the Board.", null])
    await runtime.dispose(); await writer.close()
  })

  test("discard releases an uploaded machine file without naming a session", async () => {
    const { writer, procedures, machineDiscards } = await openWorld()
    const uploaded = {
      type: "file" as const,
      machine: "dev@host",
      id: "uploaded-1.txt",
      name: "notes.txt",
      mimeType: "text/plain",
      sizeBytes: 5,
    }

    await procedures["machines.discard"]!(uploaded)

    expect(machineDiscards).toEqual([uploaded])
    await runtime.dispose(); await writer.close()
  })
})

describe("the mail procedures", () => {
  const agentCaller = (sessionId: string) =>
    ({
      caller: {
        kind: "agent" as const,
        sessionId,
        callsign: `called-${sessionId}`,
        stationId: "workers",
        token: "0123456789abcdef0123456789abcdef",
      },
    })

  const spawned = async (
    procedures: Record<string, (input: unknown, execution?: never) => unknown>,
    displayName: string,
  ) =>
    (
      (await procedures["sessions.spawn"]!({
        stationId: "workers",
        displayName,
        launch: { executable: "sh" },
      })) as { id: string }
    ).id

  test("the user's send stamps the user, an agent's stamps its session", async () => {
    const { writer, procedures } = await openWorld({}, true)
    const first = await spawned(procedures, "First")
    const second = await spawned(procedures, "Second")

    await procedures["sessions.send"]({ requestId: nextKey(), id: first, body: "from the app", delivery: "queue", when: "now" })
    await procedures["sessions.send"](
      { requestId: nextKey(), id: first, body: "from a session", delivery: "queue", when: "now" },
      agentCaller(second),
    )

    const page = (await procedures["sessions.messages"]({ id: first })) as {
      messages: Array<{ body: string; from: unknown }>
      nextRevision: number
    }
    expect(page.messages.map(({ body, from }) => [body, from])).toEqual([
      ["from the app", { kind: "user" }],
      ["from a session", { kind: "agent", sessionId: second }],
    ])
    expect(page.nextRevision).toBe(2)
    await runtime.dispose(); await writer.close()
  })

  test("an agent steers another station's session through mail and still cannot prompt it", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    await writer.write((document) => ({ ...document, stations: [...document.stations, bareStation("prs")] }))
    sessions.registerAdapter("prs", quietTerminal)
    sessions.wireConversations({ canSteer: () => true } as never)
    const sender = await spawned(procedures, "Sender")
    const recipient = ((await procedures["sessions.spawn"]!({ stationId: "prs", displayName: "PR lane", launch: { executable: "sh" } })) as { id: string }).id

    expect(await procedures["sessions.send"]({ requestId: nextKey(), id: recipient, body: "stop", delivery: "steer", when: "now" }, agentCaller(sender)))
      .toEqual({ delivery: "steer" })
    expect(await procedures["sessions.send"]({ requestId: nextKey(), id: recipient, body: "later", delivery: "queue", when: "now" }, agentCaller(sender)))
      .toEqual({ delivery: "queue" })
    await expect(procedures["sessions.send"]({ requestId: nextKey(), id: recipient, body: "whenever" }, agentCaller(sender)))
      .rejects.toThrow('sessions.send needs delivery: "queue" or "steer"; there is no default.')
    await expect(procedures["sessions.send"]({ id: recipient, body: "whenever", delivery: "queue" }, agentCaller(sender)))
      .rejects.toThrow('sessions.send needs when: "now" or "running"; there is no default.')
    await expect(procedures["sessions.prompt"]({ id: recipient, message: "stop", delivery: "queue", recall: null }, agentCaller(sender))).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    await runtime.dispose(); await writer.close()
  })

  test("the wire carries conditional sends but refuses a revision marker or tags from user or agent", async () => {
    const { writer, procedures } = await openWorld()
    const id = await spawned(procedures, "Worker")
    await procedures["sessions.send"]({ id, body: "first", delivery: "queue", when: "now", requestId: "wire-first", expectedInputRevision: 0 })
    await procedures["sessions.send"]({ id, body: "first", delivery: "queue", when: "now", requestId: "wire-first", expectedInputRevision: 0 })
    expect(writer.current().stations[0]!.sessions[0]!.mail!.revision).toBe(1)
    await expect(procedures["sessions.send"]({ requestId: nextKey(), id, body: "answer", delivery: "queue", when: "now", advanceInputRevision: true }))
      .rejects.toThrow("Only trusted station code")
    await expect(procedures["sessions.send"]({ requestId: nextKey(), id, body: "answer", delivery: "queue", when: "now", advanceInputRevision: true }, agentCaller(id)))
      .rejects.toThrow('does not know the key "advanceInputRevision"')
    await expect(procedures["sessions.send"]({ requestId: nextKey(), id, body: "a report", delivery: "queue", when: "now", tags: ["report"] }))
      .rejects.toThrow("Message tags come from a station's configuration; a send over the wire names none.")
    await expect(procedures["sessions.send"]({ requestId: nextKey(), id, body: "a report", delivery: "queue", when: "now", tags: ["report"] }, agentCaller(id)))
      .rejects.toThrow('does not know the key "tags"')
    expect(writer.current().stations[0]!.sessions[0]!.mail!.revision).toBe(1)
    await runtime.dispose(); await writer.close()
  })

  test("an agent's inbox read needs no id and refuses another's", async () => {
    const { writer, procedures } = await openWorld()
    const mine = await spawned(procedures, "Mine")
    const yours = await spawned(procedures, "Yours")
    await procedures["sessions.send"]({ requestId: nextKey(), id: mine, body: "mine", delivery: "queue", when: "now" })

    expect(
      ((await procedures["sessions.messages"]({}, agentCaller(mine))) as {
        messages: unknown[]
      }).messages,
    ).toHaveLength(1)
    await expect(
      procedures["sessions.messages"]({ id: yours }, agentCaller(mine)),
    ).rejects.toThrow("no current grant")
    await runtime.dispose(); await writer.close()
  })

  test("a wait answers what already stands and refuses a mail wait without an inbox", async () => {
    const { writer, procedures } = await openWorld()
    const id = await spawned(procedures, "Worker")
    await procedures["sessions.send"]({ requestId: nextKey(), id, body: "already said", delivery: "queue", when: "now" })

    expect(
      await procedures["sessions.await"](
        { message: { afterRevision: 0 } },
        agentCaller(id),
      ),
    ).toEqual({ kind: "message", revision: 1 })
    expect(
      await procedures["sessions.await"]({
        session: { id, until: "alive" },
      }),
    ).toEqual({ kind: "session", state: "alive" })
    await expect(
      procedures["sessions.await"]({ message: { afterRevision: 0 } }),
    ).rejects.toThrow(
      "A mail wait belongs to a session's own inbox; only a session credential holds one.",
    )
    await runtime.dispose(); await writer.close()
  })
})

describe("the request procedures", () => {
  const agentIn = (sessionId: string, stationId = "workers") => ({
    caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId, token: "0123456789abcdef0123456789abcdef" },
  })

test("agents are served only request tools granted to their session", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Requester", launch: { executable: "sh" } })) as { id: string }).id
    const hidden = (await procedures.tools!({}, agentIn(sessionId))) as { tools: Array<{ name: string; input: unknown }> }
    expect(hidden.tools.filter(({ name }) => name.startsWith("requests."))).toEqual([])
    const fallbackGrant = await sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", resources: ["@tool"],
      operations: ["requests.open", "requests.settle", "requests.forget", "requests.list"], epoch: "requests-default" })
    const defaultMenu = (await procedures.tools!({}, agentIn(sessionId))) as { tools: Array<{ name: string; input: unknown }> }
    expect(defaultMenu.tools.filter(({ name }) => name.startsWith("requests.")).map(({ name }) => name)).toEqual(["requests.list"])
    const defaultList = defaultMenu.tools.find(({ name }) => name === "requests.list")!.input as { properties: Record<string, unknown> }
    expect(defaultList.properties).not.toHaveProperty("id")
    expect(defaultList.properties).not.toHaveProperty("stationId")
    await procedures["requests.list"]!({}, agentIn(sessionId))
    await sessions.verbsFor("workers").revokeGrant!({ id: fallbackGrant.id })
    await sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", resources: ["workers", "request-one"],
      operations: ["requests.open", "requests.settle", "requests.forget", "requests.list"], epoch: "requests" })
    const served = (await procedures.tools!({}, agentIn(sessionId))) as { tools: Array<{ name: string; input: unknown }> }
    const requestTools = served.tools.filter(({ name }) => name.startsWith("requests."))
    expect(requestTools.map(({ name }) => name)).toEqual(["requests.open", "requests.settle", "requests.forget", "requests.list"])
    const schema = Object.fromEntries(requestTools.map((tool) => [tool.name, tool.input])) as Record<string, any>
    expect(schema["requests.open"].properties.to.enum).toEqual(["workers", "request-one"])
    expect(schema["requests.settle"].properties.id.enum).toEqual(["workers", "request-one"])
    expect(schema["requests.forget"].properties.id.enum).toEqual(["workers", "request-one"])
    expect(schema["requests.list"].properties.id.enum).toEqual(["workers", "request-one"])
    expect(schema["requests.list"].properties.stationId.enum).toEqual(["workers"])
    expect(schema["requests.list"].description).toContain("at least one of `id` or `stationId`")
    await procedures["requests.open"]!({ to: "workers", kind: "errand", input: { goal: "read" }, id: "request-one" }, agentIn(sessionId))
    await expect(procedures["requests.open"]!({ to: "backlog", kind: "errand", input: {} }, agentIn(sessionId))).rejects.toThrow("no current grant")
    await procedures["requests.list"]!({ stationId: "workers" }, agentIn(sessionId))
    await expect(procedures["requests.list"]!({}, agentIn(sessionId))).rejects.toThrow("no current grant")
    await runtime.dispose(); await writer.close()
  })

  test("the person opens, a session of the receiving station settles, and a session of another station may not", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    const planner = "sess-planner"
    await writer.write((document) => ({
      ...document,
      stations: [...document.stations, {
        ...bareStation("backlog"),
        sessions: [{
          id: planner, callsign: `called-${planner}`, identityRevision: 0, displayName: "Planner", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
          token: "tok-planner", launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
        }],
      }],
    }))
    const worker = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id

    const { id } = (await procedures["requests.open"]!({ to: "workers", kind: "errand", input: { goal: "tidy" } })) as { id: string }
    await sessions.verbsFor("backlog").mintGrant!({ sessionId: planner, for: "session", resources: [id, "workers"],
      operations: ["requests.settle", "requests.open"], epoch: "planner-requests" })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: worker, for: "session", resources: [id],
      operations: ["requests.settle"], epoch: "worker-settle" })
    await expect(procedures["requests.settle"]!({ id, result: 1 }, agentIn(planner, "backlog")))
      .rejects.toThrow(`Request "${id}" is addressed to workers.`)
    await procedures["requests.settle"]!({ id, result: { tidied: true } }, agentIn(worker))

    const listed = (await procedures["requests.list"]!({ id })) as { requests: unknown[] }
    expect(listed.requests).toEqual([{
      id,
      from: { kind: "user" },
      to: "workers",
      kind: "errand",
      input: { goal: "tidy" },
      openedAt: expect.any(String),
      outcome: { state: "settled", result: { tidied: true }, at: expect.any(String), by: { kind: "agent", sessionId: worker } },
    }])
    await procedures["requests.forget"]!({ id })
    expect(((await procedures["requests.list"]!({})) as { requests: unknown[] }).requests).toEqual([])

    await procedures["requests.open"]!({ to: "workers", kind: "stray", input: {}, id: "stray" }, agentIn(planner, "backlog"))
    await procedures["requests.open"]!({ to: "workers", kind: "stray", input: {}, id: "stuck" }, agentIn(planner, "backlog"))
    await procedures["requests.settle"]!({ id: "stray", refusal: "Nobody here reads stray." })
    await procedures["requests.forget"]!({ id: "stuck" })
    expect(writer.current().requests.map(({ id, outcome }) => [id, outcome])).toEqual([
      ["stray", { state: "refused", refusal: "Nobody here reads stray.", at: expect.any(String), by: { kind: "user" } }],
    ])
    await runtime.dispose(); await writer.close()
  })

  test("Refuse by hand (Brian, 2026-09-24): the person, from the desk or a paired phone, refuses a pending request addressed to any station; a session on another station may not", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    await writer.write((document) => ({ ...document, stations: [...document.stations, bareStation("backlog"), bareStation("prs")] }))
    const planner = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Planner", launch: { executable: "sh" } })) as { id: string }).id
    await sessions.verbsFor("workers").mintGrant!({ sessionId: planner, for: "session", resources: ["backlog", "prs", "to-backlog", "to-prs"],
      operations: ["requests.open", "requests.settle"], epoch: "planner-requests" })
    await procedures["requests.open"]!({ to: "backlog", kind: "build", input: { ticket: 118 }, id: "to-backlog" }, agentIn(planner))
    await procedures["requests.open"]!({ to: "prs", kind: "babysit", input: { pr: 41 }, id: "to-prs" }, agentIn(planner))

    const refusal = "A request is settled by the station it is addressed to, by a session that station holds, or by the person."
    await expect(procedures["requests.settle"]!({ id: "to-backlog", refusal: "Not today." }, agentIn(planner)))
      .rejects.toThrow(`${refusal} Request "to-backlog" is addressed to backlog.`)
    await procedures["requests.settle"]!({ id: "to-backlog", refusal: "The Backlog is closed this week." })
    await procedures["requests.settle"]!({ id: "to-prs", refusal: "Keep the PR on the worker." }, { caller: { kind: "device", deviceId: "phone-1", name: "Phone" } } as never)
    expect(writer.current().requests.map(({ id, outcome }) => [id, outcome])).toEqual([
      ["to-backlog", { state: "refused", refusal: "The Backlog is closed this week.", at: expect.any(String), by: { kind: "user" } }],
      ["to-prs", { state: "refused", refusal: "Keep the PR on the worker.", at: expect.any(String), by: { kind: "user" } }],
    ])
    await expect(procedures["requests.settle"]!({ id: "to-prs", refusal: "Again." }))
      .rejects.toThrow('Request "to-prs" is already refused; a request is answered once.')
    await runtime.dispose(); await writer.close()
  })

  test("a session's request is stamped as its session, and it reads only its own station's", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    await writer.write((document) => ({ ...document, stations: [...document.stations, bareStation("backlog")] }))
    const worker = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
    await sessions.verbsFor("workers").mintGrant!({ sessionId: worker, for: "session", resources: ["backlog", "@tool"],
      operations: ["requests.open", "requests.list"], epoch: "worker-requests" })
    await procedures["requests.open"]!({ to: "backlog", kind: "note", input: "hello", id: "from-worker" }, agentIn(worker))
    await procedures["requests.open"]!({ to: "backlog", kind: "note", input: "hi", id: "from-person" })
    expect(writer.current().requests.map(({ id, from }) => [id, from])).toEqual([
      ["from-worker", { kind: "agent", sessionId: worker }],
      ["from-person", { kind: "user" }],
    ])
    const seen = (await procedures["requests.list"]!({}, agentIn(worker))) as { requests: Array<{ id: string }> }
    expect(seen.requests.map(({ id }) => id)).toEqual(["from-worker"])
    await expect(procedures["requests.list"]!({ stationId: "backlog" }, agentIn(worker)))
      .rejects.toThrow("A session reads the requests of the station that holds it.")
    await runtime.dispose(); await writer.close()
  })

  test("an agent cannot change its own refs: the station that put a ref on it is the one that takes it off", async () => {
    const { writer, procedures } = await openWorld()
    const worn = [{ kind: "commits-only", id: "41" }]
    const fixer = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Fixer", refs: worn, launch: { executable: "sh" } })) as { id: string }).id
    const revision = writer.current().stations[0].sessions[0].identityRevision
    for (const refs of [null, []]) {
      await expect(procedures["sessions.rename"]!({ id: fixer, displayName: "Fixer", refs, expectedIdentityRevision: revision }, agentIn(fixer))).rejects.toThrow(CREDENTIAL_CANNOT_REACH)
    }
    await expect(procedures["sessions.identity"]!({ id: fixer }, agentIn(fixer))).rejects.toThrow()
    expect(writer.current().stations[0].sessions[0]).toMatchObject({ id: fixer, refs: worn })
    await procedures["sessions.archive"]!({ id: fixer })
    await runtime.dispose(); await writer.close()
  })

  test("an agent identity forwarded from another daemon reaches no request", async () => {
    const { writer, procedures } = await openWorld()
    const forwarded = { caller: { kind: "agent" as const, sessionId: "far", callsign: "called-far", stationId: "workers", forwarded: true as const } }
    for (const name of ["requests.open", "requests.list"]) {
      await expect(procedures[name]!({ to: "workers", kind: "note", input: 1 }, forwarded)).rejects.toThrow()
    }
    await expect(procedures["requests.list"]!({}, forwarded)).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    await expect(procedures["requests.open"]!({ to: "workers", kind: "note", input: 1 }, forwarded)).rejects.toThrow("The Tend session credential cannot reach that procedure.")
    expect(writer.current().requests).toEqual([])
    await runtime.dispose(); await writer.close()
  })
})

test("a peer daemon's forwarded send is delivered on its admission alone, and meets this daemon's own refusals", async () => {
  const { writer, procedures, grantJournal } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const recipient = await spawn("Recipient")
  const retired = await spawn("Retired")
  await procedures["sessions.archive"]!({ id: retired })
  const forwarded = { caller: { kind: "agent" as const, sessionId: "sess-on-the-mac", callsign: "steady-whale", stationId: "upkeep", forwarded: true as const } }
  const send = (id: string) => procedures["sessions.send"]!({ requestId: nextKey(), id, body: "correction", delivery: "queue", when: "now" }, forwarded)

  expect(await send(recipient)).toEqual({ delivery: "queue" })
  const message = writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === recipient)!.mail!.messages[0]!
  expect(message.from).toEqual({ kind: "agent", sessionId: "sess-on-the-mac", callsign: "steady-whale" })
  expect(message.meta).toEqual({ delivery: "queue", via: { stationId: "upkeep" } })
  expect(await grantJournal!.list()).toEqual([])

  await expect(send(retired)).rejects.toThrow(`The session "${retired}" is archived; mail is only delivered to a session on the board.`)
  await expect(send("sess-nowhere")).rejects.toThrow("does not exist")
  for (const name of ["sessions.archive", "sessions.messages", "sessions.peers", "board.read"]) {
    await expect(procedures[name]!({ id: recipient }, forwarded)).rejects.toThrow("The Tend session credential cannot reach that procedure.")
  }
  expect(writer.current().stations.flatMap((station) => station.sessions).some((session) => session.id === recipient)).toBe(true)
  await runtime.dispose(); await writer.close()
})

test("sessions.send is in every agent's base reach: any session on its daemon, no grant, wherever it moves", async () => {
  const { writer, procedures, grantJournal } = await openWorld({}, true)
  const sender = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sender", launch: { executable: "sh" } })) as { id: string }).id
  const recipient = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Recipient", launch: { executable: "sh" } })) as { id: string }).id
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const menu = async (asked: typeof caller) => (await procedures.tools!({}, asked) as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)
  expect(await menu(caller)).toContain("sessions.send")
  expect(await procedures["sessions.send"]!({ requestId: nextKey(), id: recipient, body: "hello", delivery: "queue", when: "now" }, caller)).toEqual({ delivery: "queue" })
  expect(await grantJournal!.list()).toEqual([])
  await writer.write((document) => {
    const source = document.stations.find((station) => station.id === "workers")!
    const moved = source.sessions.find((session) => session.id === sender)!
    return { ...document, stations: [
      { ...source, sessions: source.sessions.filter((session) => session.id !== sender) },
      { ...bareStation("day"), sessions: [moved] },
    ] }
  })
  const movedCaller = { caller: { ...caller.caller, stationId: "day" } }
  expect(await menu(movedCaller)).toContain("sessions.send")
  await procedures["sessions.send"]!({ requestId: nextKey(), id: recipient, body: "after move", delivery: "queue", when: "now" }, movedCaller)
  await expect(procedures["sessions.messages"]!({ id: recipient }, movedCaller)).rejects.toThrow("no current grant")
  expect(writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === recipient)!.mail!.messages
    .map(({ body, from }) => [body, from])).toEqual([
    ["hello", { kind: "agent", sessionId: sender }],
    ["after move", { kind: "agent", sessionId: sender }],
  ])
  await runtime.dispose(); await writer.close()
})

test("a session is reached by its callsign as by its id, and an agent is told its own", async () => {
  const { writer, procedures } = await openWorld({}, true)
  const sender = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sender", launch: { executable: "sh" } })) as { id: string }).id
  const recipient = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Recipient", launch: { executable: "sh" } })) as { id: string }).id
  const callsignOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.callsign
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }

  await procedures["sessions.send"]!({ requestId: nextKey(), id: callsignOf(recipient), body: "by name", delivery: "queue", when: "now" }, caller)
  await procedures["sessions.send"]!({ requestId: nextKey(), id: callsignOf(sender), body: "from the app", delivery: "queue", when: "now" })

  const mailOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.mail!.messages.map(({ body }) => body)
  expect(mailOf(recipient)).toEqual(["by name"])
  expect(mailOf(sender)).toEqual(["from the app"])
  const tools = (await procedures.tools!({}, caller) as { tools: Array<{ name: string; description: string }> }).tools
  expect(tools.find((tool) => tool.name === "sessions.send")!.description).toContain(`You are session ${callsignOf(sender)}`)
  expect(tools.find((tool) => tool.name === "sessions.send")!.description).toContain("name that callsign when you ask to be mailed back")
  expect(tools.find((tool) => tool.name === "sessions.peers")!.description).toContain(`You are session ${callsignOf(sender)} (${sender}).`)
  await runtime.dispose(); await writer.close()
})

test("an agent reaches a session by the first eight hex characters of its id, and a prefix naming nobody is refused", async () => {
  const { writer, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const sender = await spawn("Sender")
  const recipient = await spawn("Recipient")
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const send = (id: string, body: string) => procedures["sessions.send"]!({ requestId: nextKey(), id, body, delivery: "queue", when: "now" }, caller)

  await send(recipient.slice(0, "sess-".length + 8), "by short id")

  const mailOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.mail!.messages.map(({ body }) => body)
  expect(mailOf(recipient)).toEqual(["by short id"])
  await expect(send("sess-ffffffff", "missed")).rejects.toThrow(`No session's id starts with "sess-ffffffff"`)
  await runtime.dispose(); await writer.close()
})

test("grant-only mail follows current exact grants and never regains base send after revocation", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const sender = await spawn("Scoped sender")
  const recipient = await spawn("Recipient")
  const other = await spawn("Other")
  const callsignOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.callsign
  let policy: unknown = "granted"
  sessions.wireHosting({
    sessionCapabilityGeneration: () => `activation-${String(policy)}`,
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async () => policy,
    runGrantReview: async () => ({ allow: true }),
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  } as never)
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const send = (id: string) => procedures["sessions.send"]!({ requestId: nextKey(), id, body: "hello", delivery: "queue", when: "now" }, caller)
  const menu = async () => (await procedures.tools!({}, caller) as { tools: Array<{ name: string; input: unknown }> }).tools.find(tool => tool.name === "sessions.send")
  expect(await menu()).toBeUndefined()
  await expect(send(recipient)).rejects.toThrow("no current grant")
  for (const principal of ["session", "user"] as const) {
    const grant = await sessions.verbsFor("workers").mintGrant!({ sessionId: sender, for: principal, resources: [recipient], operations: ["sessions.send"], epoch: `scope-${principal}`, review: "issuer" })
    expect((await menu())?.input).toMatchObject({ properties: { id: { enum: [recipient, callsignOf(recipient)] } } })
    await send(recipient)
    await expect(send(other)).rejects.toThrow("no current grant")
    await sessions.verbsFor("workers").revokeGrant!({ id: grant.id })
    expect(await menu()).toBeUndefined()
    await expect(send(recipient)).rejects.toThrow("no current grant")
  }
  policy = "invalid"
  await expect(menu()).rejects.toThrow("sessionCapabilities.mail")
  await expect(send(recipient)).rejects.toThrow("sessionCapabilities.mail")
  policy = "base"
  expect(await menu()).toBeDefined()
  await send(other)
  expect(writer.current().stations[0]!.sessions.find(session => session.id === recipient)!.mail!.messages).toHaveLength(2)
  await runtime.dispose(); await writer.close()
})

test("granted mail names who may be mailed and takes their callsigns", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const sender = await spawn("Scoped sender")
  const recipient = await spawn("Recipient")
  const callsignOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.callsign
  sessions.wireHosting({
    sessionCapabilityGeneration: () => "activation-one",
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async () => "granted",
    runGrantReview: async () => ({ allow: true }),
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  } as never)
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  await sessions.verbsFor("workers").mintGrant!({ sessionId: sender, for: "session", resources: [recipient], operations: ["sessions.send"], epoch: "named", review: "issuer" })
  const tool = (await procedures.tools!({}, caller) as { tools: Array<{ name: string; description: string; input: { properties: { id: { enum: string[] }; to: { description: string } } } }> }).tools
    .find((candidate) => candidate.name === "sessions.send")!
  expect(tool.input.properties.id.enum).toEqual([recipient, callsignOf(recipient)])
  expect(tool.input.properties.to.description).toBe("Only \"user\": mail the person. To mail a session, put its id or callsign in id.")
  expect(tool.description).not.toContain("any session on this daemon")
  expect(tool.description).toContain(`You may mail only: ${callsignOf(recipient)} (${recipient}); others through the station that holds them.`)
  await procedures["sessions.send"]!({ requestId: nextKey(), id: callsignOf(recipient), body: "by callsign", delivery: "queue", when: "now" }, caller)
  expect(writer.current().stations[0]!.sessions.find((session) => session.id === recipient)!.mail!.messages.map(({ body }) => body)).toEqual(["by callsign"])
  await runtime.dispose(); await writer.close()
})

test("a grant on every session of the installation mails any session by callsign under granted mail, and its menu leaves id open", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const keeper = await spawn("Keeper")
  const scoped = await spawn("Scoped")
  const recipient = await spawn("Recipient")
  const callsignOf = (id: string) => writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)!.callsign
  const reach = { resources: [INSTALLATION_SESSIONS_RESOURCE], operations: ["sessions.send", "sessions.transcript"] }
  sessions.wireHosting({
    sessionCapabilityGeneration: () => "activation-one",
    runSessionCapabilities: async (_station: string, session: { id: string }) => session.id === keeper ? [reach] : [],
    runSessionMailPolicy: async () => "granted",
    runGrantReview: async () => ({ allow: true }),
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  } as never)
  const agent = (sessionId: string) => ({ caller: { kind: "agent" as const, sessionId, callsign: callsignOf(sessionId), stationId: "workers", token: "0123456789abcdef0123456789abcdef" } })
  const send = (from: string, id: string) => procedures["sessions.send"]!({ requestId: nextKey(), id, body: `from ${from}`, delivery: "queue", when: "now" }, agent(from))
  const menu = async (sessionId: string) => (await procedures.tools!({}, agent(sessionId)) as { tools: Array<{ name: string; description: string; input: { properties: { id: Record<string, unknown> } } }> }).tools.find(tool => tool.name === "sessions.send")
  await send(keeper, callsignOf(recipient))
  expect((await sessions.agentGrants(keeper, "workers")).map(({ for: principal, resources, operations }) => ({ for: principal, resources, operations }))).toEqual([{ for: "session", ...reach }])
  expect(await sessions.agentGrants(scoped, "workers")).toEqual([])
  await expect(send(scoped, callsignOf(recipient))).rejects.toThrow("no current grant")
  expect(writer.current().stations[0]!.sessions.find((session) => session.id === recipient)!.mail!.messages.map(({ body, from }) => ({ body, from }))).toEqual([
    { body: `from ${keeper}`, from: { kind: "agent", sessionId: keeper } },
  ])
  const tool = (await menu(keeper))!
  expect(tool.input.properties.id.enum).toBeUndefined()
  expect(tool.description).toContain("Your grant reaches every session on every machine of this installation")
  expect(await menu(scoped)).toBeUndefined()
  await runtime.dispose(); await writer.close()
})

test.each(["during-policy", "before-mail-commit"] as const)("base mail refuses a role change %s instead of using a stale policy", async (when) => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const sender = await spawn("Sender")
  const recipient = await spawn("Recipient")
  const entered = Promise.withResolvers<void>()
  const released = Promise.withResolvers<void>()
  sessions.wireHosting({
    sessionCapabilityGeneration: () => "activation-one",
    runSessionCapabilities: async () => [],
    runSessionMailPolicy: async (_station: string, session: { refs?: unknown[] }) => {
      const policy = session.refs?.length ? "granted" : "base"
      if (when === "during-policy") { entered.resolve(); await released.promise }
      return policy
    },
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  } as never)
  const restrict = () => writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
    sessions: station.sessions.map(session => session.id === sender ? { ...session, refs: [{ kind: "restricted", id: "role" }] } : session),
  })) }))
  if (when === "before-mail-commit") {
    const send = sessions.mail.send
    sessions.mail.send = async (...args) => { await restrict(); return send(...args) }
  }
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const pending = procedures["sessions.send"]!({ requestId: nextKey(), id: recipient, body: "stale authority", delivery: "queue", when: "now" }, caller)
  void pending.catch(() => undefined)
  if (when === "during-policy") { await entered.promise; await restrict(); released.resolve() }
  await expect(pending).rejects.toThrow(/changed|no longer|no current grant/)
  expect(writer.current().stations[0]!.sessions.find(session => session.id === recipient)!.mail?.messages ?? []).toEqual([])
  await runtime.dispose(); await writer.close()
})

const retryMailWorld = async (overrides: Partial<HostingPort> = {}) => {
  const world = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await world.procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const sender = await spawn("Sender"), recipient = await spawn("Recipient")
  world.sessions.wireHosting({
    declaredFacts: () => ({ machine: "local", terminal: "fake" }),
    sessionCapabilityGeneration: () => "same-activation",
    runSessionCapabilities: async () => [], runSessionMailPolicy: async () => "base",
    agentProgram: () => undefined, agentPrograms: () => [], runArrival: async () => {}, runPrompted: async () => {},
    declaresSessionLifecycle: () => false, runSessionRemoval: async () => {}, runSessionRestore: async () => {},
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined, ...overrides,
  })
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const send = () => world.procedures["sessions.send"]!({ requestId: nextKey(), id: recipient, body: "One report", delivery: "queue", when: "now" }, caller)
  const mailbox = () => world.writer.current().stations[0]!.sessions.find(session => session.id === recipient)!.mail?.messages ?? []
  const churn = () => world.writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, draw: { changed: document.revision } })) }))
  return { ...world, sender, recipient, send, mailbox, churn }
}

test("base mail retries only a receipt-owned precommit snapshot change and commits once", async () => {
  let calls = 0
  const world = await retryMailWorld({ runSessionMailPolicy: async () => { calls++; return "base" } })
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => {
    if (++attempts === 1) await world.churn()
    return send(...args)
  }
  expect(await world.send()).toEqual({ delivery: "queue" })
  expect(attempts).toBe(2)
  expect(calls).toBe(2)
  expect(world.mailbox()).toHaveLength(1)
  expect(world.writer.current().stations[0]!.sessions.find(session => session.id === world.recipient)!.inputRevision).toBe(1)
})

test("base mail commits once through perpetual board churn that leaves its policy unchanged", async () => {
  let calls = 0
  const world = await retryMailWorld({ runSessionMailPolicy: async () => { calls++; return "base" } })
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => { attempts++; await world.churn(); return send(...args) }
  expect(await world.send()).toEqual({ delivery: "queue" })
  expect(attempts).toBe(2)
  expect(calls).toBe(2)
  expect(world.mailbox()).toHaveLength(1)
})

test("base mail shares a four-round snapshot budget and never writes through perpetual churn of the sender's own record", async () => {
  let calls = 0
  const world = await retryMailWorld({ runSessionMailPolicy: async () => { calls++; return "base" } })
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => {
    attempts++
    await world.writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
      sessions: station.sessions.map(session => session.id === world.sender ? { ...session, subtitle: `attempt ${attempts}` } : session),
    })) }))
    return send(...args)
  }
  await expect(world.send()).rejects.toThrow("mail authority changed")
  expect(attempts).toBe(4)
  expect(calls).toBe(4)
  expect(world.mailbox()).toEqual([])
})

test("base mail re-reads its authority after the station reactivates mid-send and commits once", async () => {
  let activation = "activation-one"
  const world = await retryMailWorld({ sessionCapabilityGeneration: () => activation })
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => {
    if (++attempts === 1) activation = "activation-two"
    return send(...args)
  }
  expect(await world.send()).toEqual({ delivery: "queue" })
  expect(attempts).toBe(2)
  expect(world.mailbox()).toHaveLength(1)
})

test("a role change between precommit retries is judged by the refreshed policy", async () => {
  const world = await retryMailWorld()
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => {
    attempts++
    await world.churn()
    try { return await send(...args) }
    catch (error) {
      await world.writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station,
        sessions: station.sessions.map(session => session.id === world.sender ? { ...session, refs: [{ kind: "opaque", id: "new-role" }] } : session),
      })) }))
      throw error
    }
  }
  expect(await world.send()).toEqual({ delivery: "queue" })
  expect(attempts).toBe(2)
  expect(world.mailbox()).toHaveLength(1)
})

test("a forged snapshot marker from a domain adapter is terminal", async () => {
  const world = await retryMailWorld()
  let attempts = 0
  const forged = new PreCommitSnapshotStaleError("forged domain marker")
  world.sessions.mail.send = async () => { attempts++; throw forged }
  await expect(world.send()).rejects.toBe(forged)
  expect(attempts).toBe(1)
  expect(world.mailbox()).toEqual([])
})

test("a receipt-owned snapshot marker after mailbox commit is terminal and cannot duplicate mail", async () => {
  const world = await retryMailWorld()
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => {
    attempts++
    const answer = await send(...args)
    await world.churn()
    args[2]?.assertLive?.()
    return answer
  }
  await expect(world.send()).rejects.toThrow("mail authority changed")
  expect(attempts).toBe(1)
  expect(world.mailbox()).toHaveLength(1)
})

test("grant-only mail cannot fall back to base reach after a missing grant", async () => {
  let policies = 0
  const world = await retryMailWorld({ runSessionMailPolicy: async () => ++policies === 1 ? "granted" : "base" })
  await expect(world.send()).rejects.toThrow("no current grant")
  expect(policies).toBe(2)
  expect(world.mailbox()).toEqual([])
})

test("a provider failure during fresh mail evaluation is terminal without another send attempt", async () => {
  let policies = 0
  const failure = new Error("provider unavailable")
  const world = await retryMailWorld({ runSessionMailPolicy: async () => { if (++policies === 2) throw failure; return "base" } })
  const send = world.sessions.mail.send
  let attempts = 0
  world.sessions.mail.send = async (...args) => { attempts++; await world.churn(); return send(...args) }
  await expect(world.send()).rejects.toBe(failure)
  expect(policies).toBe(2)
  expect(attempts).toBe(1)
  expect(world.mailbox()).toEqual([])
})

test("a session listing its Tend tools is what its first turn waits for", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Fresh", launch: { executable: "sh" } })) as { id: string }).id
  const as = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  let listed = false
  const waiting = sessions.whenToolsListed({ sessionId, token: "0123456789abcdef0123456789abcdef" }, new AbortController().signal).then(() => { listed = true })
  await procedures.tools!({}, as)
  await waiting
  expect(listed).toBe(true)
  await runtime.dispose(); await writer.close()
})

test("a peek at the catalogue is not the program listing its tools (R-306)", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Fresh", launch: { executable: "sh" } })) as { id: string }).id
  const as = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  let listed = false
  const waiting = sessions.whenToolsListed({ sessionId, token: "0123456789abcdef0123456789abcdef" }, new AbortController().signal).then(() => { listed = true })
  await procedures.tools!({ peek: true }, as)
  await Promise.resolve()
  expect(listed).toBe(false)
  await expect(procedures.tools!({ peek: false }, as)).rejects.toThrow("peek: true")
  await procedures.tools!({}, as)
  await waiting
  expect(listed).toBe(true)
  await runtime.dispose(); await writer.close()
})

test("a Tend tool the catalogue lists as a read meets the checker like a verb", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Requester", launch: { executable: "sh" } })) as { id: string }).id
  const asked: string[] = []
  await writer.write((document) => ({ ...document, stations: [...document.stations, bareStation("safety")], agents: { ...document.agents, permissions: { checker: "safety", gated: ["tend"], warnAfter: 3, stopAfter: 5 } } }))
  sessions.wireHosting({ runChecker: async (_checker: string, call: { tool: string }) => { asked.push(call.tool); return { allow: false, reason: "Nothing gets through." } }, mailRelations: () => [] } as never)
  const as = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  await sessions.verbsFor("workers").mintGrant!({ sessionId, for: "session", resources: ["workers"], operations: ["requests.list"], epoch: "requests" })
  await expect(procedures["requests.list"]!({ stationId: "workers" }, as)).rejects.toThrow("PERMISSION_DENIED")
  expect(asked).toEqual(["requests.list"])
  await runtime.dispose(); await writer.close()
})

test("a reviewed grant shadows base mail to the sessions it covers: the grantee's send passes the review, every other agent's needs no grant", async () => {
  const { writer, sessions, procedures } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const double = await spawn("Double")
  const stranger = await spawn("Stranger")
  const worker = await spawn("Worker")
  const elsewhere = await spawn("Elsewhere")
  const reviewed: unknown[] = []
  sessions.wireHosting({ runGrantReview: async (_issuer: string, call: unknown) => { reviewed.push(call); return { allow: true } }, mailRelations: () => [] } as never)
  const as = (sessionId: string) => ({ caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } })
  const mail = async (id: string) => ((await procedures["sessions.messages"]!({ id })) as { messages: { body: string }[] }).messages.map((message) => message.body)
  await sessions.verbsFor("workers").mintGrant!({ for: "session", resources: [worker], operations: ["sessions.send"], sessionId: double, epoch: "afk-one", review: "issuer" })

  const sendMenu = (await procedures.tools!({}, as(double)) as { tools: Array<{ name: string; input: unknown }> }).tools
  const sendSchema = sendMenu.find(({ name }) => name === "sessions.send")!.input as { properties: { id: { pattern?: string } } }
  expect(sendSchema.properties.id.pattern).toBeUndefined()

  expect(await procedures["sessions.send"]!({ requestId: nextKey(), id: worker, body: "Keep the name.", delivery: "queue", when: "now" }, as(double))).toEqual({ delivery: "queue" })
  expect(reviewed).toMatchObject([{ call: { sessionId: double, operation: "sessions.send", resource: worker } }])
  expect(await mail(worker)).toEqual(["Keep the name."])

  expect(await procedures["sessions.send"]!({ requestId: nextKey(), id: worker, body: "Status?", delivery: "queue", when: "now" }, as(stranger))).toEqual({ delivery: "queue" })
  expect(await procedures["sessions.send"]!({ requestId: nextKey(), id: elsewhere, body: "Hello.", delivery: "queue", when: "now" }, as(double))).toEqual({ delivery: "queue" })
  expect(reviewed).toHaveLength(1)
  expect(await mail(worker)).toEqual(["Keep the name.", "Status?"])
  expect(await mail(elsewhere)).toEqual(["Hello."])

  await sessions.verbsFor("workers").mintGrant!({ for: "user", resources: [elsewhere], operations: ["actions.workers.replyToWorker"], sessionId: double, epoch: "afk-two", review: "issuer" })
  await expect(procedures["sessions.send"]!({ requestId: nextKey(), id: elsewhere, body: "Again.", delivery: "queue", when: "now" }, as(double))).rejects.toThrow(SEND_WITHHELD_BY_REVIEW)
  expect(await mail(elsewhere)).toEqual(["Hello."])
  await runtime.dispose(); await writer.close()
})

test("a reviewed grant is invisible to its grantee until a refusal, and base mail is no other door to the target", async () => {
  const { writer, sessions, procedures, grantJournal } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const double = await spawn("Double")
  const plain = await spawn("Plain")
  const target = await spawn("Target")
  const blockedTarget = await spawn("Blocked target")
  const reviewed: unknown[] = []
  sessions.wireHosting({ runGrantReview: async (_issuer: string, call: unknown) => { reviewed.push(call); return { allow: false, reason: "Not while the person is away." } } } as never)
  const as = (sessionId: string) => ({ caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } })
  const menu = async (sessionId: string) => (await procedures.tools!({}, as(sessionId)) as { tools: Array<{ name: string; input: unknown }> }).tools
  expect((await menu(double)).map((tool) => tool.name).sort()).toEqual(["code.get", "code.list", "code.remove", "code.run", "code.save", "files.give", "gardens.board.drop", "gardens.board.propose", "gardens.board.read", "reports.file", "sessions.archive", "sessions.ask", "sessions.await", "sessions.compact", "sessions.draw", "sessions.mailAmong", "sessions.messages", "sessions.peers", "sessions.reveal", "sessions.send", "sessions.transcript", "sessions.withdrawAsk", "stations.ladder", "stations.models", "stations.types", "updates.status"])

  const scope = { for: "session" as const, resources: [target], operations: ["sessions.send"] }
  await sessions.verbsFor("workers").mintGrant!({ ...scope, sessionId: double, epoch: "afk-one", review: "issuer" })
  await sessions.verbsFor("workers").mintGrant!({ ...scope, sessionId: plain, epoch: "plain-one" })
  const reviewedWithSend = await menu(double)
  const plainWithSend = await menu(plain)
  expect(reviewedWithSend.map(({ name }) => name)).toEqual(plainWithSend.map(({ name }) => name))
  expect(reviewedWithSend.find(({ name }) => name === "sessions.send")?.input).toEqual(plainWithSend.find(({ name }) => name === "sessions.send")?.input)
  expect(reviewedWithSend.find(({ name }) => name === "sessions.messages")?.input).toMatchObject({ properties: { id: { enum: [double] } } })
  expect(plainWithSend.find(({ name }) => name === "sessions.messages")?.input).toMatchObject({ properties: { id: { enum: [plain] } } })
  expect(JSON.stringify(reviewedWithSend)).not.toMatch(/\b(review|reason|issuer)/i)

  for (const [name, input, refusal] of [
    ["sessions.draw", { id: target, card: { title: "hijack" } }, 'does not know the key "id"'],
    ["sessions.archive", { id: target }, "archives this session and takes no input"],
    ["sessions.messages", { id: target }, "no current grant"],
    ["sessions.await", { session: { id: target, until: "gone" }, timeoutMs: 1 }, "no current grant"],
  ] as const) {
    await expect(procedures[name]!(input, as(double))).rejects.toThrow(refusal)
  }
  expect(reviewed).toEqual([])
  expect(await grantJournal!.list()).toEqual([])

  await sessions.verbsFor("workers").mintGrant!({ for: "user", resources: [blockedTarget, "mail+blocked"], operations: ["actions.workers.replyToWorker"], sessionId: double, epoch: "afk-two", review: "issuer" })
  const reviewedAfterWithhold = await menu(double)
  const plainAfterWithhold = await menu(plain)
  expect(reviewedAfterWithhold.map(({ name }) => name)).toEqual(plainAfterWithhold.map(({ name }) => name))
  const reviewedSend = reviewedAfterWithhold.find(({ name }) => name === "sessions.send")!
  const plainSend = plainAfterWithhold.find(({ name }) => name === "sessions.send")!
  const reviewedId = (reviewedSend.input as { properties: { id: { pattern: string } } }).properties.id
  const blockedPattern = new RegExp(reviewedId.pattern)
  expect(blockedPattern.test(blockedTarget)).toBe(false)
  expect(blockedPattern.test("mail+blocked")).toBe(false)
  expect(blockedPattern.test("mailXblocked")).toBe(true)
  expect(blockedPattern.test(target)).toBe(true)
  expect(plainSend.input).toMatchObject({ properties: { id: { minLength: 1 } } })
  expect(JSON.stringify(reviewedAfterWithhold)).not.toMatch(/\b(review|reason|issuer)/i)

  await expect(procedures["sessions.send"]!({ requestId: nextKey(), id: blockedTarget, body: "go around", delivery: "queue", when: "now" }, as(double)))
    .rejects.toThrow(SEND_WITHHELD_BY_REVIEW)
  expect(reviewed).toEqual([])

  await expect(procedures["sessions.send"]!({ requestId: nextKey(), id: target, body: "merge it", delivery: "queue", when: "now" }, as(double)))
    .rejects.toThrow("CALL_REFUSED\nOperation: sessions.send\nReason: Not while the person is away.")
  expect(reviewed).toMatchObject([{ grant: { resources: [target] }, call: { sessionId: double, operation: "sessions.send", resource: target, input: { id: target, body: "merge it", delivery: "queue", when: "now" } } }])
  expect(((await procedures["sessions.messages"]!({ id: target })) as { messages: unknown[] }).messages).toEqual([])
  expect(writer.current().stations[0]!.sessions.find((session) => session.id === target)?.alive).toBe(true)
  await runtime.dispose(); await writer.close()
})

test("a persisted session bootstraps and its next call sees a changed target declaration", async () => {
  const { writer, procedures, sessions } = await openWorld({}, true)
  const sender = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Existing", launch: { executable: "sh" } })) as { id: string }).id
  const recipient = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Recipient", launch: { executable: "sh" } })) as { id: string }).id
  const replacement = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Replacement", launch: { executable: "sh" } })) as { id: string }).id
  let declaredRecipient = recipient
  let declarations = 0
  sessions.wireHosting({
    sessionCapabilityGeneration: () => "workers-one",
    runSessionCapabilities: async () => { declarations += 1; return [{ resources: [declaredRecipient], operations: ["requests.list"] }] },
    runSessionMailPolicy: async () => "base",
  } as never)
  const caller = { caller: { kind: "agent" as const, sessionId: sender, callsign: `called-${sender}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const listed = (id: string) => procedures["requests.list"]!({ id }, caller)
  await listed(recipient)
  const menu = (await procedures.tools!({}, caller) as { tools: Array<{ name: string }> }).tools
  expect(menu.map((tool) => tool.name)).toContain("requests.list")
  expect(declarations).toBe(2)
  declaredRecipient = replacement
  await listed(replacement)
  await expect(listed(recipient)).rejects.toThrow("no current grant")
  expect(declarations).toBe(4)
  await runtime.dispose(); await writer.close()
})

test("discovery tests resource usability after applying the declared input schema", async () => {
  const { writer, procedures, sessions } = await openWorld({}, true)
  const { id } = await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Reader", launch: { executable: "sh" } }) as { id: string }
  const caller = { caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const inputOf = async () => {
    const { tools } = await procedures.tools!({}, caller) as { tools: Array<{ name: string; input: { properties: Record<string, unknown>; required?: string[] } }> }
    return tools.find(tool => tool.name === "requests.list")?.input
  }
  const grant = (resources: string[], epoch: string) => sessions.verbsFor("workers").mintGrant!({ sessionId: id, for: "session", resources, operations: ["requests.list"], epoch })
  await grant(["a/b"], "invalid-target")
  expect(await inputOf()).toBeUndefined()

  const mixed = await grant(["a/b", "request-one"], "mixed-targets")
  expect(await inputOf()).toMatchObject({ properties: { id: { enum: ["request-one"] } }, required: ["id"] })
  await sessions.verbsFor("workers").revokeGrant!({ id: mixed.id })

  await grant(["@tool"], "default-scope")
  const fallback = await inputOf()
  expect(fallback).toBeDefined()
  expect(fallback!.properties).not.toHaveProperty("id")
  expect(fallback!.properties).not.toHaveProperty("stationId")
  expect(fallback!.required ?? []).not.toContain("id")
  await expect(procedures["requests.list"]!({}, caller)).resolves.toEqual({ requests: [] })
  await runtime.dispose(); await writer.close()
})

test("agent discovery keeps message reads own-only while await includes granted target ids", async () => {
  const { writer, procedures, sessions } = await openWorld({}, true)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const own = await spawn("Own")
  const target = await spawn("Target")
  const caller = { caller: { kind: "agent" as const, sessionId: own, callsign: `called-${own}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  await sessions.verbsFor("workers").mintGrant!({ sessionId: own, for: "session", resources: [target],
    operations: ["sessions.messages", "sessions.await"], epoch: "mail-targets" })
  const tools = (await procedures.tools!({}, caller) as { tools: Array<{ name: string; input: unknown }> }).tools
  const messages = tools.find(({ name }) => name === "sessions.messages")!.input
  const awaitInput = tools.find(({ name }) => name === "sessions.await")!.input
  expect(messages).toMatchObject({ properties: { id: { enum: [own] } } })
  expect(awaitInput).toMatchObject({ properties: { session: { properties: { id: { enum: [target, own] } } } } })
  await expect(procedures["sessions.messages"]!({ id: target }, caller)).rejects.toThrow(/own inbox/)
  await expect(procedures["sessions.await"]!({ session: { id: target, until: "alive" } }, caller)).resolves.toBeDefined()
  await runtime.dispose(); await writer.close()
})

const wireDeclaringStation = (sessions: ReturnType<typeof createSessionHost>, declared: () => void): void => sessions.wireHosting({
  declaredFacts: () => ({ machine: "local", terminal: "quiet" }),
  sessionCapabilityGeneration: () => "workers-generation",
  runSessionCapabilities: async () => {
    declared()
    return [{ resources: ["@action"], operations: ["actions.workers.delegate"] }]
  },
  runSessionMailPolicy: async () => "base",
  agentProgram: () => undefined,
  agentPrograms: () => [],
  runArrival: async () => {},
  runPrompted: async () => {},
  declaresSessionLifecycle: () => false,
  runSessionRemoval: async () => {},
  runSessionRestore: async () => {},
  mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
})

test("agent discovery refreshes station capabilities before projecting action tools", async () => {
  const tools = [
    { name: "actions.workers.delegate", description: "Start work.", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "session" as const },
  ]
  const { writer, procedures, sessions } = await openWorld({ actionTools: () => tools as never }, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
  let refreshes = 0
  wireDeclaringStation(sessions, () => { refreshes += 1 })
  const listed = (await procedures.tools!({}, { caller: {
    kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef",
  } }) as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)
  expect(refreshes).toBe(1)
  expect(listed).toContain("actions.workers.delegate")
  await runtime.dispose(); await writer.close()
})

test("a session listing its tools twice in an unchanged world builds its catalogue once, and a station reload shows in the next listing", async () => {
  const delegate = { name: "actions.workers.delegate", description: "Start work.", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "session" as const }
  const reloaded = { ...delegate, name: "actions.workers.review", description: "Review work." }
  let tools = [delegate]
  let activation = "workers-1"
  let builds = 0
  let surfaceOf: (sessionId: string) => string | undefined = () => undefined
  const { writer, procedures, sessions } = await openWorld({
    actionTools: () => { builds += 1; return tools as never },
    agentToolInputs: (sessionId) => { const surface = surfaceOf(sessionId); return surface === undefined ? undefined : `${surface}\n${activation}` },
  }, true)
  surfaceOf = sessions.toolSurfaceOf
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
  let declarations = 0
  sessions.wireHosting({
    declaredFacts: () => ({ machine: "local", terminal: "quiet" }),
    sessionCapabilityGeneration: () => "workers-generation",
    runSessionCapabilities: async () => {
      declarations += 1
      return [{ resources: ["@action"], operations: ["actions.workers.delegate", "actions.workers.review"] }]
    },
    runSessionMailPolicy: async () => "base",
    agentProgram: () => undefined,
    agentPrograms: () => [],
    runArrival: async () => {},
    runPrompted: async () => {},
    declaresSessionLifecycle: () => false,
    runSessionRemoval: async () => {},
    runSessionRestore: async () => {},
    mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
  })
  const caller = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  const names = async () => (await procedures.tools!({}, caller) as { tools: Array<{ name: string }> }).tools.map((tool) => tool.name)
  await names()
  await names()
  const settled = { builds, declarations }
  expect(await names()).toContain("actions.workers.delegate")
  expect(await names()).not.toContain("actions.workers.review")
  expect({ builds, declarations }).toEqual(settled)
  tools = [delegate, reloaded]
  activation = "workers-2"
  expect(await names()).toContain("actions.workers.review")
  expect(builds).toBe(settled.builds + 1)
  await runtime.dispose(); await writer.close()
})

test("two cached tools answers in the same catalogue are serialized once, and a reload's answer is serialized again", async () => {
  const delegate = { name: "actions.workers.delegate", description: "Start work.", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "session" as const }
  let activation = "workers-1"
  let surfaceOf: (sessionId: string) => string | undefined = () => undefined
  const { writer, procedures, sessions } = await openWorld({
    actionTools: () => [delegate] as never,
    agentToolInputs: (sessionId) => { const surface = surfaceOf(sessionId); return surface === undefined ? undefined : `${surface}\n${activation}` },
  }, true)
  surfaceOf = sessions.toolSurfaceOf
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
  wireDeclaringStation(sessions, () => {})
  const caller = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  await procedures.tools!({}, caller)
  await procedures.tools!({}, caller)
  let encodings = 0
  const encode = (value: unknown): string => { encodings += 1; return JSON.stringify(value) }
  const first = encodedJsonOf(await procedures.tools!({}, caller), encode)
  const second = encodedJsonOf(await procedures.tools!({}, caller), encode)
  expect(second).toBe(first)
  expect(encodings).toBe(1)
  activation = "workers-2"
  encodedJsonOf(await procedures.tools!({}, caller), encode)
  expect(encodings).toBe(2)
  await runtime.dispose(); await writer.close()
})

test("a tools read routed across machines declares the session's capabilities once:the remote actions are projected on the grants the local read committed", async () => {
  const tools = [
    { name: "actions.workers.delegate", description: "Start work.", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "session" as const },
  ]
  const { writer, procedures, sessions } = await openWorld({ actionTools: () => [] as never }, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Worker", launch: { executable: "sh" } })) as { id: string }).id
  let declarations = 0
  wireDeclaringStation(sessions, () => { declarations += 1 })
  const caller = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
  await procedures.tools!({}, caller)
  const projected = await agentActionProjection(sessions)(tools as never, caller)
  expect(declarations).toBe(1)
  expect(projected.map((tool) => tool.name)).toEqual(["actions.workers.delegate"])
  await runtime.dispose(); await writer.close()
})

test("an action menu matches the grant principal for the exact session", async () => {
  const tools = [
    { name: "actions.workers.local", description: "Local", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "session" as const },
    { name: "actions.workers.delegated", description: "Delegated", input: { type: "object", additionalProperties: false, properties: {}, required: [] }, grantFor: "user" as const },
    { name: "actions.workers.scoped", description: "Scoped", input: { type: "object", additionalProperties: false, properties: { recordId: { type: "string" } }, required: ["recordId"] }, grantFor: "user" as const, grantResource: "recordId" },
    { name: "actions.workers.impossible", description: "Impossible", input: { type: "object", additionalProperties: false, properties: { recordId: { type: "string", enum: ["schema-only"] } }, required: ["recordId"] }, grantFor: "user" as const, grantResource: "recordId" },
  ]
  const { writer, procedures, sessions } = await openWorld({ actionTools: () => tools as never }, true)
  const first = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "First", launch: { executable: "sh" } })) as { id: string }).id
  const second = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Second", launch: { executable: "sh" } })) as { id: string }).id
  const menu = async (sessionId: string) => (await procedures.tools!({}, { caller: {
    kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef",
  } }) as { tools: Array<{ name: string; input: unknown; grantFor?: string }> }).tools
  await sessions.verbsFor("workers").mintGrant!({ sessionId: first, for: "session", resources: ["@action"],
    operations: ["actions.workers.local", "actions.workers.delegated"], epoch: "first-session" })
  expect((await menu(first)).map((tool) => tool.name)).toContain("actions.workers.local")
  expect((await menu(first)).map((tool) => tool.name)).not.toContain("actions.workers.delegated")
  expect((await menu(second)).map((tool) => tool.name)).not.toContain("actions.workers.local")
  await sessions.verbsFor("workers").mintGrant!({ sessionId: first, for: "user", resources: ["@action"],
    operations: ["actions.workers.delegated"], epoch: "first-user" })
  expect((await menu(first)).map((tool) => tool.name)).toContain("actions.workers.delegated")
  expect((await menu(first)).map((tool) => tool.name)).not.toContain("actions.workers.scoped")
  await sessions.verbsFor("workers").mintGrant!({ sessionId: first, for: "user", resources: ["record-a"],
    operations: ["actions.workers.scoped", "actions.workers.impossible"], epoch: "first-user-scoped" })
  const scoped = (await menu(first)).find((tool) => tool.name === "actions.workers.scoped")!
  expect(scoped.input).toMatchObject({ properties: { recordId: { enum: ["record-a"] } } })
  expect((await menu(first)).map((tool) => tool.name)).not.toContain("actions.workers.impossible")
  expect((await menu(second)).map((tool) => tool.name)).not.toContain("actions.workers.scoped")
  expect((await menu(first)).some((tool) => "grantFor" in tool)).toBe(false)
  expect((await menu(first)).some((tool) => "grantResource" in tool)).toBe(false)
  const userTools = await procedures.tools!({}) as { tools: Array<Record<string, unknown>> }
  expect(userTools.tools.some((tool) => "grantFor" in tool || "grantResource" in tool)).toBe(false)
  await runtime.dispose(); await writer.close()
})

test("the daemon's agent catalogue emits portable schemas for each admitted operation", async () => {
  const { writer, procedures, sessions } = await openWorld({}, true)
  const sessionId = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Scoped", launch: { executable: "sh" } })) as { id: string }).id
  const definitions = TEND_TOOL_DEFINITIONS.filter((definition) => "agent" in definition)
  await sessions.verbsFor("workers").mintGrant!({
    sessionId,
    for: "session",
    resources: ["@tool", "workers", "target-resource"],
    operations: definitions.map(({ name }) => name),
    epoch: "portable-catalogue",
  })
  const listed = (await procedures.tools!({}, { caller: {
    kind: "agent" as const,
    sessionId,
    callsign: `called-${sessionId}`,
    stationId: "workers",
    token: "0123456789abcdef0123456789abcdef",
  } }) as { tools: Array<{ name: string; input: unknown }> }).tools
  const names = new Set(listed.map(({ name }) => name))
  for (const definition of definitions) expect(names.has(definition.name)).toBe(true)
  const prohibitedKeys = new Set(["anyOf", "oneOf", "allOf", "not", "if", "then", "else"])
  const inspect = (value: unknown): void => {
    if (Array.isArray(value)) { value.forEach(inspect); return }
    if (typeof value !== "object" || value === null) return
    for (const [key, nested] of Object.entries(value)) {
      expect(prohibitedKeys.has(key)).toBe(false)
      inspect(nested)
    }
  }
  for (const tool of listed) inspect(tool.input)
  await runtime.dispose(); await writer.close()
})

test("the app and agents cannot mint, revoke, or inspect session grants, nor judge a session's command for it", async () => {
  const { writer, procedures } = await openWorld()
  try {
    const user = await procedures.tools!({}) as { tools: Array<{ name: string }> }
    const agent = await procedures.tools!({}, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }) as { tools: Array<{ name: string }> }
    expect(user.tools.some((tool) => tool.name.startsWith("grants."))).toBe(false)
    expect(agent.tools.some((tool) => tool.name.startsWith("grants."))).toBe(false)
    const input = { sessionId: "s-1", for: "user", resources: ["worker-one"], operations: ["sessions.prompt"], epoch: "afk-one" }
    await expect(procedures["grants.mint"]!(input)).rejects.toThrow("only by trusted station code")
    await expect(procedures["grants.revoke"]!({ id: "grant-one" })).rejects.toThrow("only by trusted station code")
    await expect(procedures["grants.calls"]!({})).rejects.toThrow("only by trusted station code")
    expect(user.tools.some((tool) => tool.name === "permissions.judgeCommand")).toBe(false)
    expect(agent.tools.some((tool) => tool.name === "permissions.judgeCommand")).toBe(false)
    await expect(procedures["permissions.judgeCommand"]!({ sessionId: "s-1", argv: ["ls"], cwd: null })).rejects.toThrow("only by trusted station code")
  } finally { await writer.close() }
})

describe("the hosting procedures", () => {
  test("host.reload carries one strict stationId, and an expected fingerprint when it names one, to the host", async () => {
    const { writer, procedures, reloads } = await openWorld()
    expect(
      await procedures["host.reload"]({
        stationId: "workers",
        expectedFingerprint: "ready-workers",
      }),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads).toEqual([
      {
        stationId: "workers",
        expectedFingerprint: "ready-workers",
        retainedInvocationId: undefined,
      },
    ])
    expect(
      await procedures["host.reload"](
        {
          stationId: "workers",
          expectedFingerprint: "ready-workers",
        },
        { retainedInvocationId: "retained-reload" },
      ),
    ).toEqual({ fingerprint: "ready-workers", revision: 7 })
    expect(reloads[1]).toEqual({
      stationId: "workers",
      expectedFingerprint: "ready-workers",
      retainedInvocationId: "retained-reload",
    })
    await expect(
      procedures["host.reload"]({
        stationId: "workers",
        expectedFingerprint: "ready-workers",
        all: true,
      }),
    ).rejects.toThrow(/all/)
    await procedures["host.reload"]({ stationId: "workers" })
    expect(reloads[2]).toEqual({ stationId: "workers", expectedFingerprint: undefined, retainedInvocationId: undefined })
    await expect(
      procedures["host.reload"]({ stationId: "workers", expectedFingerprint: 7 }),
    ).rejects.toThrow(/expectedFingerprint/)
    await runtime.dispose(); await writer.close()
  })

  test("host.release carries one strict stationId and is the user's alone", async () => {
    const { writer, procedures, releases } = await openWorld()
    expect(
      await procedures["host.release"]({ stationId: "workers" }),
    ).toBeUndefined()
    expect(releases).toEqual(["workers"])
    await expect(
      procedures["host.release"]({ stationId: "workers", force: true }),
    ).rejects.toThrow(/force/)
    await expect(procedures["host.release"]({})).rejects.toThrow(/stationId/)
    await expect(
      procedures["host.release"](
        { stationId: "workers" },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    expect(releases).toEqual(["workers"])
    await runtime.dispose(); await writer.close()
  })

  test("stations.list answers the user's stations, where they are read from, and is the user's alone", async () => {
    const rows = [
      {
        name: "workers",
        origin: "native" as const,
        stationId: "workers",
        title: "Workers",
      },
    ]
    const { writer, procedures } = await openWorld({
      stations: {
        directory: "/Users/brian/.config/tend/stations",
        list: async () => rows,
        customize: async () => {},
        configure: async () => {},
      },
    })
    expect(await procedures["stations.list"]({})).toEqual({ directory: "/Users/brian/.config/tend/stations", stations: rows })
    await expect(procedures["stations.list"]({ all: true })).rejects.toThrow(
      "stations.list takes no input.",
    )
    await expect(
      procedures["stations.list"](
        {},
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.customize copies the named shipped station", async () => {
    const customized: string[] = []
    const { writer, procedures } = await openWorld({
      stations: {
        directory: "/stations",
        list: async () => [],
        customize: async (name) => {
          customized.push(name)
        },
        configure: async () => {},
      },
    })
    expect(
      await procedures["stations.customize"]({ name: "shells" }),
    ).toBeUndefined()
    expect(customized).toEqual(["shells"])
    await expect(
      procedures["stations.customize"]({ name: "shells", force: true }),
    ).rejects.toThrow(/force/)
    await expect(procedures["stations.customize"]({})).rejects.toThrow(/name/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.customize is the user's alone", async () => {
    const { writer, procedures } = await openWorld({
      stations: {
        directory: "/stations",
        list: async () => [],
        customize: async () => {},
        configure: async () => {},
      },
    })
    await expect(
      procedures["stations.customize"](
        { name: "shells" },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.configure writes the named station's values", async () => {
    const configured: Array<{ name: string; values: Readonly<Record<string, unknown>> }> = []
    const { writer, procedures } = await openWorld({
      stations: {
        directory: "/stations",
        list: async () => [],
        customize: async () => {},
        configure: async (name, values) => {
          configured.push({ name, values })
        },
      },
    })
    expect(
      await procedures["stations.configure"]({ name: "alpha", values: { login: "me" } }),
    ).toBeUndefined()
    expect(configured).toEqual([{ name: "alpha", values: { login: "me" } }])
    await expect(
      procedures["stations.configure"]({ name: "alpha", values: { login: "me" }, force: true }),
    ).rejects.toThrow(/force/)
    await expect(
      procedures["stations.configure"]({ name: "alpha", values: [] }),
    ).rejects.toThrow(/values/)
    await expect(procedures["stations.configure"]({ name: "alpha" })).rejects.toThrow(/values/)
    await expect(procedures["stations.configure"]({})).rejects.toThrow(/name/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.configure is the user's alone", async () => {
    const { writer, procedures } = await openWorld({
      stations: {
        directory: "/stations",
        list: async () => [],
        customize: async () => {},
        configure: async () => {},
      },
    })
    await expect(
      procedures["stations.configure"](
        { name: "alpha", values: {} },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("credentials.list answers this host's rows and credentials.enter stores one, the user's alone", async () => {
    const entered: Array<{ name: string; value: unknown }> = []
    const rows = [{ name: "LINEAR_API_KEY", entered: false, stations: [{ id: "day", writable: false }] }]
    const { writer, procedures } = await openWorld({
      credentials: {
        machine: "brian@dev-brian",
        list: async () => rows,
        enter: async (input) => { entered.push(input) },
      },
    })
    const agent = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }

    expect(await procedures["credentials.list"]({})).toEqual({
      hosts: [{ machine: "brian@dev-brian", local: true, credentials: rows }],
      unreachable: [],
    })
    expect(await procedures["credentials.enter"]({ name: "LINEAR_API_KEY", value: "lin_api_secret" })).toEqual({})
    expect(entered).toEqual([{ name: "LINEAR_API_KEY", value: "lin_api_secret" }])

    await expect(procedures["credentials.list"]({ all: true })).rejects.toThrow("credentials.list takes no input.")
    await expect(procedures["credentials.enter"]({ value: "lin_api_secret" })).rejects.toThrow("name must be a non-empty string.")
    await expect(procedures["credentials.enter"]({ name: "LINEAR_API_KEY", value: "lin_api_secret", force: true }))
      .rejects.toThrow('credentials.enter does not know the key "force".')
    await expect(procedures["credentials.list"]({}, agent)).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["credentials.enter"]({ name: "LINEAR_API_KEY", value: "lin_api_secret" }, agent))
      .rejects.toThrow(/cannot reach that procedure/)
    expect(entered).toHaveLength(1)
    await runtime.dispose(); await writer.close()
  })

  test("a daemon without a credential store answers that it has none", async () => {
    const { writer, procedures } = await openWorld()
    await expect(procedures["credentials.list"]({})).rejects.toThrow("Credentials are unavailable on this daemon.")
    await expect(procedures["credentials.enter"]({ name: "X", value: "y" })).rejects.toThrow("Credentials are unavailable on this daemon.")
    await runtime.dispose(); await writer.close()
  })

  test("core no longer fixes stations: a station lends that press to failing stations itself", async () => {
    const { writer, procedures } = await openWorld()
    expect(procedures["stations.repair"]).toBeUndefined()
    await runtime.dispose(); await writer.close()
  })

  test("stations.configureDefaults writes the user's default model onto the station, and null clears it", async () => {
    const { writer, procedures } = await openWorld()
    const defaultsOf = () =>
      writer.current().stations.find((station) => station.id === "workers")?.defaults
    expect(
      await procedures["stations.configureDefaults"]({
        stationId: "workers",
        model: { provider: "litellm", modelId: "gpt-5.6-sol" },
      }),
    ).toBeUndefined()
    expect(defaultsOf()).toEqual({ agent: { model: { provider: "litellm", modelId: "gpt-5.6-sol" } } })
    await procedures["stations.configureDefaults"]({ stationId: "workers", model: null })
    expect(defaultsOf()).toBeUndefined()
    expect("defaults" in writer.current().stations[0]!).toBe(false)

    await expect(procedures["stations.configureDefaults"]({ model: null })).rejects.toThrow(/stationId/)
    await expect(
      procedures["stations.configureDefaults"]({ stationId: "workers" }),
    ).rejects.toThrow(/model/)
    await expect(
      procedures["stations.configureDefaults"]({ stationId: "workers", model: { provider: "x" } }),
    ).rejects.toThrow(/modelId/)
    await expect(
      procedures["stations.configureDefaults"]({ stationId: "workers", model: null, thinking: "high" }),
    ).rejects.toThrow(/thinking/)
    await expect(
      procedures["stations.configureDefaults"]({ stationId: "nowhere", model: null }),
    ).rejects.toThrow(/not on the board/)
    await expect(
      procedures["stations.configureDefaults"](
        { stationId: "workers", model: null },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.press runs the station's action as the person, carrying the page they pressed it from, for the user alone", async () => {
    const pressed: unknown[] = []
    const { writer, procedures } = await openWorld({
      pressAction: async (stationId, action, input, page) => {
        pressed.push({ stationId, action, input, page })
        return { open: { session: "sess-up" } }
      },
    })
    expect(await procedures["stations.press"]({ stationId: "upkeep", action: "report", input: {}, page: "Pull requests · #3851" })).toEqual({ open: { session: "sess-up" } })
    expect(pressed).toEqual([{ stationId: "upkeep", action: "report", input: {}, page: "Pull requests · #3851" }])
    await expect(procedures["stations.press"]({ stationId: "upkeep", action: "report", input: {} })).rejects.toThrow(/page/)
    await expect(procedures["stations.press"]({ stationId: "upkeep", action: "report", input: {}, page: "x" }, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } })).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.start runs the station's action bound to the picked program, for the user alone (AG-03)", async () => {
    const started: Array<{ stationId: string; action: string; input: unknown; start: unknown }> = []
    const { writer, procedures } = await openWorld({
      startAction: async (stationId, action, input, start) => {
        started.push({ stationId, action, input, start })
        return { id: "sess-new" }
      },
    })
    expect(
      await procedures["stations.start"]({ stationId: "workers", action: "delegate", input: { goal: "hi" }, program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" }),
    ).toEqual({ id: "sess-new" })
    await procedures["stations.start"]({ stationId: "workers", action: "delegate", program: "pi" })
    expect(started).toEqual([
      { stationId: "workers", action: "delegate", input: { goal: "hi" }, start: { program: "codex", model: { modelId: "gpt-5.5" }, effort: "high", account: "work" } },
      { stationId: "workers", action: "delegate", input: {}, start: { program: "pi" } },
    ])
    await expect(procedures["stations.start"]({ action: "delegate", program: "pi" })).rejects.toThrow(/stationId/)
    await expect(procedures["stations.start"]({ stationId: "workers", program: "pi" })).rejects.toThrow(/action/)
    await expect(procedures["stations.start"]({ stationId: "workers", action: "delegate" })).rejects.toThrow(/program/)
    await expect(procedures["stations.start"]({ stationId: "workers", action: "delegate", program: "" })).rejects.toThrow(/program must be a non-empty string/)
    await expect(procedures["stations.start"]({ stationId: "workers", action: "delegate", program: "pi", goal: "x" })).rejects.toThrow(/goal/)
    await expect(
      procedures["stations.start"](
        { stationId: "workers", action: "delegate", program: "pi" },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    expect(started).toHaveLength(2)
    await runtime.dispose(); await writer.close()
  })

  test("stations.programs answers the start picker from the station's catalog, for the user alone (AG-03)", async () => {
    const { writer, procedures, sessions } = await openWorld()
    const program = (id: string) => ({
      id,
      label: id,
      command: () => ({ executable: id, args: [] as string[] }),
      transport: { kind: "child", framing: "ndjson", probe: [], encode: () => [], decode: () => ({ events: [], memo: null }) },
    })
    const pi = program("pi")
    sessions.wireHosting({
      declaredFacts: () => ({ machine: "local", terminal: "fake", agent: "pi" }),
      agentProgram: () => pi as never,
      agentPrograms: () => [pi, program("codex")] as never,
      runArrival: async () => {},
      runPrompted: async () => {},
      declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {},
      runSessionRestore: async () => {},
      mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined,
    })
    sessions.wireConversations({
      stationPrograms: async (programs: Array<{ id: string }>, defaultProgram: string) => ({
        currentProgram: defaultProgram,
        programs: programs.map((entry) => ({ id: entry.id, label: entry.id, state: "installed", available: true })),
      }),
    } as never)
    expect(await procedures["stations.programs"]({ stationId: "workers" })).toEqual({
      currentProgram: "pi",
      programs: [
        { id: "pi", label: "pi", state: "installed", available: true },
        { id: "codex", label: "codex", state: "installed", available: true },
      ],
    })
    await expect(procedures["stations.programs"]({})).rejects.toThrow(/stationId/)
    await expect(procedures["stations.programs"]({ stationId: "workers", id: "x" })).rejects.toThrow(/id/)
    await expect(
      procedures["stations.programs"](
        { stationId: "workers" },
        { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } },
      ),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("stations.ladder answers a station its own ladder with each rung's spent mark, and refuses another station's", async () => {
    const { writer, sessions, procedures } = await openWorld({}, true)
    const ladder = { name: "workers", rungs: [
      { program: "claude-code", account: "work", model: null, spent: { window: "budget", until: "2026-11-14T00:00:00.000Z", reason: "out of credit" } },
      { program: "pi", account: "tend-base", model: { provider: "anthropic", modelId: "opus" }, spent: null },
    ] }
    sessions.wireConversations({ stationLadder: (stationId: string) => (stationId === "workers" ? ladder : null) } as never)
    expect(await procedures["stations.ladder"]!({ stationId: "workers" })).toEqual(ladder)
    expect(await sessions.verbsFor("workers").ladder({ stationId: "workers" })).toEqual(ladder)
    await expect(sessions.verbsFor("workers").ladder({ stationId: "other" })).rejects.toThrow("A station reads only its own station's ladder.")
    const agent = { caller: { kind: "agent" as const, sessionId: "sess-worker", callsign: "called-sess-worker", stationId: "workers", token: "test-token" } }
    expect(await procedures["stations.ladder"]!({ stationId: "workers" }, agent)).toEqual(ladder)
    await expect(procedures["stations.ladder"]!({ stationId: "other" }, agent)).rejects.toThrow("A station reads only its own station's ladder.")
    await runtime.dispose(); await writer.close()
  })

  test("stations.models reads a cache with zero sessions, and an agent reads its own station's without a grant and no other", async () => {
    const { writer, sessions, procedures } = await openWorld({}, true)
    let reads = 0
    const program = { id: "claude-code", label: "Claude", command: () => ({ executable: "claude", args: [] }),
      transport: { kind: "child", framing: "ndjson", probe: [], encode: () => [], decode: () => ({ events: [], memo: null }) },
      modelCatalog: async () => { reads++; return { rows: [{ value: "sonnet", name: "Sonnet", apiKey: "private" }], updatedAt: "2026-09-25T18:00:00.000Z", stale: false } },
    }
    sessions.wireHosting({ declaredFacts: () => ({ machine: "local", terminal: "fake" }), agentProgram: () => program as never,
      agentPrograms: () => [program] as never, catalogGeneration: () => program, runArrival: async () => {}, runPrompted: async () => {}, declaresSessionLifecycle: () => false,
      runSessionRemoval: async () => {}, runSessionRestore: async () => {}, mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined })
    const input = { stationId: "workers", program: "claude-code" }
    expect(await procedures["stations.models"]!(input)).toMatchObject({ status: "ok", models: { models: [{ value: "sonnet" }] } })
    expect(reads).toBe(1)
    await writer.write(document => ({ ...document, stations: document.stations.map(station => ({ ...station, sessions: [{
      id: "sess-worker", callsign: "called-sess-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "fake", terminalSessionId: null,
      token: "test-token", launch: { executable: "sh" }, card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
    }] })) }))
    const agent = { caller: { kind: "agent" as const, sessionId: "sess-worker", callsign: "called-sess-worker", stationId: "workers", token: "test-token" } }
    expect(await procedures["stations.models"]!(input, agent)).toMatchObject({ status: "ok" })
    const menu = (await procedures.tools!({}, agent) as { tools: Array<{ name: string; input: unknown }> }).tools
    expect(menu.find(({ name }) => name === "stations.models")?.input).toMatchObject({ properties: { stationId: { enum: ["workers"] } } })
    await expect(procedures["stations.models"]!({ stationId: "other", program: "claude-code" }, agent)).rejects.toThrow(/own station/)
    expect(reads).toBe(2)
    await runtime.dispose(); await writer.close()
  })

  test("board.patch draws on a conversation for the user and the agent alike, scoped by identity", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    const conversation = (id: string) => ({
      id,
      callsign: `called-${id}`,
      identityRevision: 0,
      displayName: id,
      alive: true,
      machine: "local",
      terminal: "fake",
      terminalSessionId: null,
      token: `tok-${id}`,
      launch: { executable: "sh" },
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: {
        kind: "conversation" as const,
        keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        sessionFile: `/state/${id}.jsonl`,
        summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
      },
    })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [conversation("sess-plan"), conversation("sess-worker")],
      })),
    }))
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-plan", for: "session", resources: ["@tool", "sess-plan"],
      operations: ["board.patch"], epoch: "plan-board" })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-worker", for: "session", resources: ["sess-plan"],
      operations: ["board.patch"], epoch: "worker-board" })
    const boardsOf = (id: string) => {
      const session = writer.current().stations[0]!.sessions.find((held) => held.id === id)
      return session?.run?.kind === "conversation" ? session.run.boards : undefined
    }
    const agent = (sessionId: string) => ({
      caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "t" },
    })
    const rect = { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "parser" }

    expect(
      await procedures["board.patch"]!(
        { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect }] },
        { caller: { kind: "user" } },
      ),
    ).toEqual({})
    await procedures["board.patch"]!(
      { board: "plan", ops: [{ op: "select", ids: ["a"] }] },
      agent("sess-plan"),
    )
    expect(boardsOf("sess-plan")).toEqual({
      plan: { revision: 2, shapes: [rect], selection: ["a"], selectedBy: { session: "sess-plan" } },
    })
    await expect(
      procedures["board.patch"]!(
        { session: "sess-plan", board: "plan", ops: [{ op: "clear" }] },
        agent("sess-worker"),
      ),
    ).rejects.toThrow(/neither for "plan"/)
    await procedures["board.patch"]!(
      { board: "plan", ops: [{ op: "link", id: "a", session: "sess-worker" }] },
      agent("sess-plan"),
    )
    await procedures["board.patch"]!(
      { session: "sess-plan", board: "plan", ops: [{ op: "rename", name: "from the worker" }] },
      agent("sess-worker"),
    )
    expect(boardsOf("sess-plan")?.plan?.name).toBe("from the worker")
    await expect(
      procedures["board.patch"]!({ session: "sess-plan", board: "plan", ops: [{ op: "clear", loud: true }] }),
    ).rejects.toThrow(/does not know the key "loud"/)
    await expect(
      procedures["board.patch"]!({ board: "plan", ops: [{ op: "clear" }] }),
    ).rejects.toThrow(/needs the session/)
    await runtime.dispose(); await writer.close()
  })

  test("host.sync and host.activate strictly carry machine identity and exact bytes", async () => {
    const { writer, procedures, hosted } = await openWorld()
    const files = [
      {
        path: "tend.station.ts",
        contents: Buffer.from("source").toString("base64"),
      },
    ]
    const transferDigest = digestEncodedStationTransferFiles(files)
    const removedTransferDigest = digestEncodedStationTransferFiles([])
    expect(
      await procedures["host.sync"]({
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        files,
      }),
    ).toEqual({
      fingerprint: "fp-1",
      transferDigest,
      activeFingerprint: null,
    })
    expect(
      await procedures["host.activate"]({
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest,
      }),
    ).toEqual({ fingerprint: "fp-1", transferDigest, revision: 8 })
    expect(
      await procedures["host.sync"]({
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "removed-fp-1",
        transferDigest: removedTransferDigest,
        removed: true,
      }),
    ).toEqual({
      fingerprint: "removed-fp-1",
      transferDigest: removedTransferDigest,
      activeFingerprint: null,
    })
    expect(hosted).toEqual([
      {
        name: "host.sync",
        input: {
          machineId: "brian@dev.internal",
          stationId: "workers",
          fingerprint: "fp-1",
          transferDigest,
          files,
        },
      },
      {
        name: "host.activate",
        input: {
          machineId: "brian@dev.internal",
          stationId: "workers",
          fingerprint: "fp-1",
          transferDigest,
        },
      },
      {
        name: "host.sync",
        input: {
          machineId: "brian@dev.internal",
          stationId: "workers",
          fingerprint: "removed-fp-1",
          transferDigest: removedTransferDigest,
          removed: true,
        },
      },
    ])

    await expect(
      procedures["host.sync"]({
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        files: [{ path: "tend.station.ts", contents: "c291cmNl", mode: 0o777 }],
      }),
    ).rejects.toThrow(/mode/)
    await expect(
      procedures["host.activate"]({
        machineId: "brian@dev.internal",
        stationId: "workers",
        fingerprint: "fp-1",
        transferDigest,
        newest: true,
      }),
    ).rejects.toThrow(/newest/)
    await runtime.dispose(); await writer.close()
  })

  test("a carry rides host.sync and host.activate as its own payload, with nothing beside it", async () => {
    const { writer, procedures, hosted } = await openWorld()
    const carry = { slot: "setup", digest: "d".repeat(64), run: [], files: [{ path: "pi/AGENTS.md", contents: "YQ==", executable: false }] }
    const identity = { machineId: "brian@dev.internal", stationId: "workers" }
    expect(await procedures["host.sync"]({ ...identity, carry })).toEqual({ slot: "setup", digest: carry.digest })
    expect(await procedures["host.activate"]({ ...identity, carry: { slot: "setup", digest: carry.digest } })).toMatchObject({ slot: "setup", conflicts: [], runFailed: null })
    expect(hosted).toEqual([
      { name: "host.sync", input: { ...identity, carry } },
      { name: "host.activate", input: { ...identity, carry: { slot: "setup", digest: carry.digest } } },
    ])
    await expect(procedures["host.sync"]({ ...identity, carry, fingerprint: "fp-1" })).rejects.toThrow(/fingerprint/)
    await expect(procedures["host.activate"]({ ...identity, carry, transferDigest: "x" })).rejects.toThrow(/transferDigest/)
    await runtime.dispose(); await writer.close()
  })
})

describe("the board read", () => {
  test("board.read is served to the user and the agent alike, scoped by identity", async () => {
    const { writer, procedures, sessions } = await openWorld({}, true)
    const conversation = (id: string) => ({
      id,
      callsign: `called-${id}`,
      identityRevision: 0,
      displayName: id,
      alive: true,
      machine: "local",
      terminal: "fake",
      terminalSessionId: null,
      token: `tok-${id}`,
      launch: { executable: "sh" },
      card: { station: null, agent: null }, asks: [], board: { template: { id: "blank", regions: [] }, proposals: [] },
      run: {
        kind: "conversation" as const,
        keepAlive: false, rest: { kind: "none" as const },
        program: "pi",
        sessionFile: `/state/${id}.jsonl`,
        summary: { status: "idle" as const, revision: 0, epoch: 1, pendingRequests: 0 },
      },
    })
    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => ({
        ...station,
        sessions: [conversation("sess-plan"), conversation("sess-worker"), conversation("sess-default")],
      })),
    }))
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-plan", for: "session", resources: ["@tool"],
      operations: ["board.read"], epoch: "plan-read" })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-worker", for: "session", resources: ["sess-plan"],
      operations: ["board.read"], epoch: "worker-read" })
    await sessions.verbsFor("workers").mintGrant!({ sessionId: "sess-default", for: "session", resources: ["@tool"],
      operations: ["board.read"], epoch: "default-read" })
    const agent = (sessionId: string) => ({
      caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "t" },
    })
    const explicitMenu = (await procedures.tools!({}, agent("sess-worker")) as { tools: Array<{ name: string; input: unknown }> }).tools
    const explicitSchema = explicitMenu.find(({ name }) => name === "board.read")!.input as { required: string[]; description: string; properties: Record<string, { enum?: string[] }> }
    expect(explicitSchema.properties.session.enum).toEqual(["sess-plan"])
    expect(explicitSchema.description).toContain("Provide one of session or station as the owner; do not provide both.")
    await expect(procedures["board.read"]!({}, agent("sess-worker"))).rejects.toThrow("no current grant")
    const defaultMenu = (await procedures.tools!({}, agent("sess-default")) as { tools: Array<{ name: string; input: unknown }> }).tools
    const defaultSchema = defaultMenu.find(({ name }) => name === "board.read")!.input as { properties: Record<string, unknown> }
    expect(defaultSchema.properties).not.toHaveProperty("session")
    expect(defaultSchema.properties).not.toHaveProperty("station")
    expect(await procedures["board.read"]!({}, agent("sess-default"))).toMatchObject({ boards: {} })
    const rect = { id: "a", kind: "rect" as const, x: 0, y: 0, w: 100, h: 40, text: "parser" }
    await procedures["board.patch"]!(
      { session: "sess-plan", board: "plan", create: true, ops: [{ op: "add", shape: rect }] },
      { caller: { kind: "user" } },
    )
    const owner = { session: "sess-plan" }
    expect(await procedures["board.read"]!({ session: "sess-plan" }, { caller: { kind: "user" } })).toEqual({
      boards: { plan: { revision: 1, shapes: [rect] } },
      owner,
    })
    expect(await procedures["board.read"]!({ since: 1 }, agent("sess-plan"))).toEqual({
      boards: { plan: { revision: 1, unchanged: true } },
      owner,
    })
    expect(await procedures["board.read"]!({ session: "sess-plan" }, agent("sess-worker"))).toEqual({
      boards: {},
      owner,
    })
    await expect(procedures["board.read"]!({}, { caller: { kind: "user" } })).rejects.toThrow(/needs the session/)
    await procedures["board.patch"]!(
      { session: "sess-plan", board: "plan", ops: [{ op: "drop" }] },
      { caller: { kind: "user" } },
    )
    expect(
      await procedures["boards.archived"]!(
        { session: "sess-plan" },
        { caller: { kind: "user" } },
      ),
    ).toEqual({
      boards: [{ sessionId: "sess-plan", boardId: "plan" }],
    })
    await expect(
      procedures["boards.delete"]!({ session: "sess-plan", board: "plan" }, agent("sess-plan")),
    ).rejects.toThrow(/Only the person deletes a closed board/)
    await expect(
      procedures["boards.delete"]!({ session: "sess-plan", board: "notes" }, { caller: { kind: "user" } }),
    ).rejects.toThrow(/no closed board "notes"/)
    await procedures["boards.delete"]!({ session: "sess-plan", board: "plan" }, { caller: { kind: "user" } })
    expect(
      await procedures["boards.archived"]!({ session: "sess-plan" }, { caller: { kind: "user" } }),
    ).toEqual({ boards: [] })
    await runtime.dispose(); await writer.close()
  })
})

test("an authored action's pending station publication remains infrastructure-pending", async () => {
  const { StationLoadPendingError } = await import("../stations/station-load")
  const { ProcedureInfrastructureFailure } = await import("./daemon-server")
  const resolve = makeActionProcedureResolver(async () => { throw new StationLoadPendingError("publication pending") })
  await expect(resolve("actions.author.publish")!({})).rejects.toBeInstanceOf(ProcedureInfrastructureFailure)
})

test("stations.start answers a pending station publication as the action route does — infrastructure, never a retained refusal (AG-03)", async () => {
  const { StationLoadPendingError } = await import("../stations/station-load")
  const { ProcedureInfrastructureFailure } = await import("./daemon-server")
  const { writer, procedures } = await openWorld({
    startAction: async () => { throw new StationLoadPendingError("publication pending") },
  })
  await expect(
    procedures["stations.start"]({ stationId: "workers", action: "delegate", program: "pi" }),
  ).rejects.toBeInstanceOf(ProcedureInfrastructureFailure)
  await runtime.dispose(); await writer.close()
})

describe("connections.rearm", () => {
  test("starts every redial over for the reason given, to the desktop user alone", async () => {
    const rearmed: string[] = []
    const { writer, procedures } = await openWorld({
      connections: { rearm: (reason) => { rearmed.push(reason) } },
    })
    expect(await procedures["connections.rearm"]({ reason: "wake" })).toEqual({ reason: "wake" })
    expect(await procedures["connections.rearm"]({})).toEqual({ reason: "manual" })
    expect(rearmed).toEqual(["wake", "manual"])
    await expect(procedures["connections.rearm"]({ reason: "weather" })).rejects.toThrow(/wake, network-path or manual/)
    await expect(
      procedures["connections.rearm"]({}, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }),
    ).rejects.toThrow(/cannot reach that procedure/)
    await runtime.dispose(); await writer.close()
  })

  test("takes only the reasons a client may give: a sign-in is the daemon's own to hear, never asked for over the wire", async () => {
    const rearmed: RearmRequest[] = []
    const { writer, procedures } = await openWorld({
      connections: { rearm: (reason) => { rearmed.push(reason) } },
    })
    for (const reason of REARM_REQUESTS) await procedures["connections.rearm"]({ reason })
    await expect(procedures["connections.rearm"]({ reason: "sign-in" })).rejects.toThrow("connections.rearm takes reason: wake, network-path or manual.")
    expect(rearmed).toEqual(["wake", "network-path", "manual"])
    await runtime.dispose(); await writer.close()
  })
})

describe("Settings › Agents procedures", () => {
  const agentCaller = { caller: { kind: "agent" as const, sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } }

  const workerStations: AgentStationsPort = {
    programForPreview: () => undefined,
    seatsOf: () => [],
    stationAgents: ({ stationId }) => stationId === "workers"
      ? { stationId, declared: "pi", offered: ["pi", "codex"], models: undefined, seatLadder: null, fence: {} }
      : { stationId, declared: undefined, offered: [], models: undefined, seatLadder: null, fence: stationId === "fenced" ? { programs: ["pi"], credentials: { pi: ["tag"] } } : {} },
    stationPrograms: async ({ stationId }) => {
      if (stationId !== "workers") throw new Error(`The station "${stationId}" runs no agent.`)
      return {
        currentProgram: "codex",
        programs: [
          { id: "pi", label: "pi", state: "installed", available: true },
          { id: "codex", label: "Codex", state: "ready", available: true, efforts: ["minimal", "low", "medium", "high", "xhigh"] },
        ],
      }
    },
    models: async ({ program }) => {
      if (program === "codex") throw new Error("The model catalog is unavailable; retry shortly.")
      return { status: "ok", sourceProgram: program, commands: { commands: [] }, models: { models: [{ value: "litellm/sol", label: "Sol" }] }, thinkingLevels: { levels: [] }, stats: null }
    },
  }

  const fakeAccounts = () => {
    const calls: unknown[][] = []
    const accounts: AgentAccountsPort = {
      has: () => true,
      list: async () => [
        { program: "claude-code", name: "own", state: "own", availability: [] },
        { program: "claude-code", name: "work", state: "signed-out", availability: [], exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
      ],
      add: async (program, name) => {
        calls.push(["add", program, name])
        return { program: "codex", name, state: "signed-out", availability: [] }
      },
      schedule: async (program, name, availability) => {
        calls.push(["schedule", program, name, availability])
        return { program: "pi", name, state: "tag", availability }
      },
      remove: async (program, name) => {
        calls.push(["remove", program, name])
      },
      beginSignIn: async (program, name) => {
        calls.push(["begin", program, name])
        return { key: "k-1", url: "https://claude.ai/oauth/authorize?code=true" }
      },
      completeSignIn: async (key, code) => {
        calls.push(["complete", key, code])
        return { state: "signed-in" }
      },
      signInStatus: (key) => {
        calls.push(["status", key])
        return { state: "pending" }
      },
    }
    return { accounts, calls }
  }

  const NO_PROBES: Pick<AgentProbes, "probeNow" | "nextTryOf"> = { probeNow: async () => { throw new Error("no probe here") }, nextTryOf: () => undefined }

  const openAgentsWorld = async (options: { readonly accounts?: AgentAccountsPort; readonly probes?: Pick<AgentProbes, "probeNow" | "nextTryOf"> } = {}) => {
    const world = await openWorld()
    const faked = fakeAccounts()
    const accounts = options.accounts ?? faked.accounts
    const { calls } = faked
    const procedures = buildProcedures({
      sessions: world.sessions,
      sessionFiles: createSessionFiles({ io: nodeSessionFilesIo, folderOf: launchedFolderOf(world.sessions, process.cwd()) }),
      agents: createAgentSettings({ machine: "brian@dev-brian", writer: world.writer, stations: workerStations, accounts, probes: options.probes ?? NO_PROBES, proxied: { rows: async () => [] } }),
      drawStation: async () => {},
      actionTools: () => [],
      agentToolInputs: world.sessions.toolSurfaceOf,
      reloadStation: async () => ({ fingerprint: "f", revision: 1 }),
      releaseMachinePin: async () => {}, restartStation: async () => {}, sendStationHome: async () => {},
    })
    return { ...world, procedures, calls }
  }

  test("every agents and accounts procedure is the user's alone", async () => {
    const { writer, procedures, calls } = await openAgentsWorld()
    const inputs: Record<string, unknown> = {
      "agents.policy": {},
      "agents.configure": { machine: "brian@dev-brian", default: { program: "codex" } },
      "accounts.list": {},
      "accounts.add": { machine: "brian@dev-brian", program: "codex", name: "spare" },
      "accounts.remove": { machine: "brian@dev-brian", program: "codex", name: "spare" },
      "accounts.schedule": { machine: "brian@dev-brian", program: "pi", name: "tend-base", availability: [] },
      "accounts.probe": { machine: "brian@dev-brian", program: "pi", name: "tend-base" },
      "accounts.signIn.begin": { machine: "brian@dev-brian", program: "claude-code", name: "work" },
      "accounts.signIn.complete": { machine: "brian@dev-brian", key: "k-1", code: "abc" },
      "accounts.signIn.status": { machine: "brian@dev-brian", key: "k-1" },
    }
    for (const [name, input] of Object.entries(inputs)) {
      await expect(procedures[name]!(input, agentCaller)).rejects.toThrow(/cannot reach that procedure/)
    }
    expect(calls).toEqual([])
    expect(writer.current().agents).toBeUndefined()
    expect(TEND_TOOL_DEFINITIONS.some((definition) => definition.name.startsWith("agents.") || definition.name.startsWith("accounts."))).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("agents.configure declares the MCP servers every program launches with, and refuses a server it cannot render", async () => {
    const { writer, procedures } = await openAgentsWorld()
    const mcpServers = { caras: { url: "https://mcp.caras.app/mcp" }, notes: { command: "notes-mcp", args: ["--stdio"] } }
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers })
    expect(writer.current().agents?.mcpServers).toEqual(mcpServers)
    expect((await procedures["agents.policy"]!({}) as { hosts: Array<{ mcpServers?: unknown }> }).hosts[0]!.mcpServers).toEqual(mcpServers)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { tend: { command: "x" } } })).rejects.toThrow(/Tend registers its own server/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { "a.b": { url: "https://x.example" } } })).rejects.toThrow(/a server name is letters/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { caras: { url: "ftp://x" } } })).rejects.toThrow(/http or https URL/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { caras: {} } })).rejects.toThrow(/takes a url .* or a command/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { caras: { url: "https://x.example", token: "t" } } })).rejects.toThrow(/unknown key "token"/)
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: null })
    expect(writer.current().agents).not.toHaveProperty("mcpServers")
  })

  test("agents.configure refuses one name as both an MCP server and a proxied server, whichever comes second", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", proxied: { caras: { url: "https://mcp.caras.app/mcp" } } })
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", mcpServers: { caras: { url: "https://mcp.caras.app/mcp" } } })).rejects.toThrow(/"caras" is both an MCP server and a proxied server/)
    expect(writer.current().agents).not.toHaveProperty("mcpServers")
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", proxied: { caras: null }, mcpServers: { caras: { url: "https://mcp.caras.app/mcp" } } })
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", proxied: { caras: { url: "https://mcp.caras.app/mcp" } } })).rejects.toThrow(/"caras" is both/)
    expect(writer.current().agents?.proxied).toBeUndefined()
  })

  test("agents.configure writes the policy and agents.policy reads it back with what each station resolves to", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await writer.write((document) => ({
      ...document,
      stations: [
        ...document.stations.map((station) => (station.id === "workers" ? { ...station, defaults: { agent: { effort: "low" } } } : station)),
        bareStation("shells"),
      ],
    }))

    expect(await procedures["agents.configure"]!({ machine: "brian@dev-brian",
      default: { program: "codex", effort: "high" },
      ladders: { default: {
        rungs: [{ program: "pi" }, { program: "codex", account: "work" }],
        rules: { onWarning: "write-handoff-and-move", compactFromPercent: 30, returnOnReset: false, probes: [{ program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }] },
        stations: ["workers"],
      } },
      handoff: "compact-on-target",
    })).toEqual({ hosts: [{ machine: "brian@dev-brian", local: true }], unreachable: [] })

    expect(await procedures["agents.policy"]!({})).toEqual({
      hosts: [{
        machine: "brian@dev-brian",
        local: true,
        default: { program: "codex", effort: "high" },
        ladders: { default: {
          rungs: [{ program: "pi" }, { program: "codex", account: "work" }],
          rules: { onWarning: "write-handoff-and-move", compactFromPercent: 30, returnOnReset: false, probes: [{ program: "pi", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 15 }] },
          stations: ["workers"],
        } },
        ladderPreviews: { default: [null, null] },
        handoff: "compact-on-target",
        stations: [{
          stationId: "workers",
          title: "workers",
          declared: "pi",
          override: { effort: "low" },
          effective: { program: "pi", effort: "low" },
          programs: [
            {
              id: "pi", label: "pi", state: "installed", available: true,
              catalog: { status: "ok", sourceProgram: "pi", commands: { commands: [] }, models: { models: [{ value: "litellm/sol", label: "Sol" }] }, thinkingLevels: { levels: [] }, stats: null },
            },
            {
              id: "codex", label: "Codex", state: "ready", available: true, efforts: ["minimal", "low", "medium", "high", "xhigh"],
              catalog: { status: "unavailable", message: "The model catalog is unavailable; retry shortly.", commands: { commands: [] }, models: { models: [] }, thinkingLevels: { levels: [] }, stats: null },
            },
          ],
          pinnable: ["default"],
        }],
        accounts: [
          { program: "claude-code", name: "own", state: "own", availability: [] },
          { program: "claude-code", name: "work", state: "signed-out", availability: [], exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
        ],
        proxied: [],
      }],
      unreachable: [],
    })

    await procedures["agents.configure"]!({ machine: "brian@dev-brian", default: { program: "opencode" } })
    const [preferring] = (await procedures["agents.policy"]!({}) as { hosts: Array<{ stations: unknown[] }> }).hosts
    expect(preferring!.stations[0]).toMatchObject({ effective: { program: "pi", effort: "low" } })
    expect(preferring!.stations[0]).not.toHaveProperty("refusal")

    await writer.write((document) => ({
      ...document,
      stations: document.stations.map((station) => (station.id === "workers" ? { ...station, defaults: { agent: { program: "opencode" } } } : station)),
    }))
    const [demanding] = (await procedures["agents.policy"]!({}) as { hosts: Array<{ stations: unknown[] }> }).hosts
    expect(demanding!.stations[0]).toMatchObject({ refusal: 'The station "workers" does not offer the agent "opencode".' })
    expect(demanding!.stations[0]).not.toHaveProperty("effective")

    const rungs = [{ program: "pi" }]
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "move", compactFromPercent: 30, returnOnReset: false, probes: [] }, stations: [] } } })).rejects.toThrow(/rules\.onWarning/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "stay", compactFromPercent: 101, returnOnReset: true, probes: [] }, stations: [] } } })).rejects.toThrow(/percent from 0 to 100/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, stations: [] } } })).rejects.toThrow(/ladders\.default is missing "rules"/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true }, stations: [] } } })).rejects.toThrow(/rules is missing "probes"/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", model: { modelId: "cheap" }, effort: "off", everyMinutes: 0 }] }, stations: [] } } })).rejects.toThrow(/probes\[0\]\.everyMinutes must be at least 1/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", everyMinutes: 5 }] }, stations: [] } } })).rejects.toThrow(/probes\[0\]/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", model: { modelId: "cheap" }, everyMinutes: 15 }] }, stations: [] } } })).rejects.toThrow(/probes\[0\] is missing "effort"/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs: [], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: [] } } })).rejects.toThrow(/rungs must be a non-empty array/)
    const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
    const refusalRules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [], returnAfterRefusal: "stay" }
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: refusalRules, onRefusal: kimi, stations: ["workers"] } } })
    expect(writer.current().agents?.ladders).toEqual({ default: { rungs, rules: refusalRules, onRefusal: kimi, stations: ["workers"] } } as never)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: refusalRules, onRefusal: { model: kimi.model }, stations: [] } } })).rejects.toThrow(/onRefusal\.program/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs, rules: { ...refusalRules, returnAfterRefusal: "later" }, stations: [] } } })).rejects.toThrow(/rules\.returnAfterRefusal/)
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", default: null, ladders: { default: null }, handoff: null })
    expect("agents" in writer.current()).toBe(false)
    await runtime.dispose(); await writer.close()
  })

  test("agents.configure names the checker and the doors it gates, Settings › Agents shows them, and null takes them away", async () => {
    const { writer, procedures } = await openAgentsWorld()
    const permissions = { checker: "safety", gated: ["tend", "claude-code"], warnAfter: 3, stopAfter: 5 }
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions })
    expect(writer.current().agents?.permissions).toEqual(permissions)
    const [shown] = (await procedures["agents.policy"]!({}) as { hosts: Array<{ permissions: unknown }> }).hosts
    expect(shown!.permissions).toEqual(permissions)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions: { ...permissions, gated: [] } })).rejects.toThrow(/permissions\.gated must name at least one door/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions: { ...permissions, gated: ["tend", "tend"] } })).rejects.toThrow(/permissions\.gated names "tend" twice/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions: { ...permissions, stopAfter: 2 } })).rejects.toThrow(/permissions\.stopAfter must be a whole number from warnAfter \(3\) to 100/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions: { checker: "safety", gated: ["tend"], warnAfter: 3 } })).rejects.toThrow(/permissions is missing "stopAfter"/)
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", permissions: null })
    expect(writer.current().agents?.permissions).toBeUndefined()
    await runtime.dispose(); await writer.close()
  })

  test("agents.configure keeps a model a program names by its bare id, with no provider", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", default: { program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "high" } })
    expect(writer.current().agents?.default).toEqual({ program: "claude-code", model: { modelId: "claude-opus-5-5" }, effort: "high" })
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", default: { program: "claude-code", model: { modelId: "" } } })).rejects.toThrow("model.modelId must be a non-empty string.")
    await runtime.dispose(); await writer.close()
  })

  test("a setup's agent policy file, applied through agents.configure, is the policy Settings › Agents shows, and applying it again changes nothing", async () => {
    const { writer, procedures } = await openAgentsWorld()
    const policies = JSON.parse(await Bun.file(join(import.meta.dir, "../../../../examples/stations/brian/agent-policy.json")).text()) as Record<string, Record<string, unknown>>
    expect(Object.keys(policies)).toEqual(["local", "brian@dev-example"])
    const file = policies["brian@dev-example"]!
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ...file })
    const applied = writer.current().agents
    expect(applied).toEqual(file)
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ...file })
    expect(writer.current().agents).toEqual(applied)
    const [shown] = (await procedures["agents.policy"]!({}) as { hosts: Array<{ default: unknown; ladders: unknown }> }).hosts
    expect(shown).toMatchObject({ default: applied!.default, ladders: applied!.ladders })
    await runtime.dispose(); await writer.close()
  })

  test("a ladder written to serve a fenced station it crosses is refused, naming the station, and nothing is written", async () => {
    const { writer, procedures } = await openAgentsWorld()
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
    const TEND_PRS = { program: "pi", account: "tend-prs", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" } }
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }, TEND_PRS], rules, stations: ["workers", "fenced"] } } }))
      .rejects.toThrow('The ladder "default" serves the station "fenced", whose fence it crosses: its rung 1 crosses it: the agent "claude-code" is outside its fence.')
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { prs: { rungs: [TEND_PRS], rules, onRefusal: { program: "pi", account: "own" }, stations: ["fenced"] } } }))
      .rejects.toThrow("its refusal route crosses it: pi on its own sign-in is outside its fence")
    expect(writer.current().agents).toBeUndefined()
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { prs: { rungs: [TEND_PRS], rules, stations: ["fenced"] }, default: { rungs: [{ program: "claude-code", account: "work" }], rules, stations: ["workers"] } } })
    expect(Object.keys(writer.current().agents?.ladders ?? {})).toEqual(["prs", "default"])
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { other: { rungs: [TEND_PRS], rules, stations: ["fenced"] } } }))
      .rejects.toThrow('The station "fenced" is served by the ladders "prs" and "other"; name it on one.')
    await runtime.dispose(); await writer.close()
  })

  test("a refusal route on another program than a rung's names its credential, or the ladder is refused", async () => {
    const { writer, procedures } = await openAgentsWorld()
    const rules = { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }
    const kimi = { program: "pi", model: { provider: "litellm", modelId: "modal/us/kimi-k3" } }
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }], rules, onRefusal: kimi, stations: ["workers"] } } }))
      .rejects.toThrow('The ladder "default" moves a refused turn to pi without naming its credential, and its rungs run other programs: name the credential pi runs on.')
    expect(writer.current().agents).toBeUndefined()
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "claude-code", account: "work" }], rules, onRefusal: { ...kimi, account: "tend-base" }, stations: ["workers"] } } })
    await procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { prs: { rungs: [{ program: "pi", account: "tend-prs" }], rules, onRefusal: kimi, stations: ["fenced"] } } })
    expect(writer.current().agents?.ladders?.prs?.onRefusal).toEqual(kimi)
    await runtime.dispose(); await writer.close()
  })

  test("agents.configure writes the machine it names and refuses another machine's change", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await expect(procedures["agents.configure"]!({ machine: "brian@laptop", default: { program: "pi" } })).rejects.toThrow("This daemon keeps the agent policy of brian@dev-brian, not brian@laptop.")
    await expect(procedures["agents.configure"]!({ default: { program: "pi" } })).rejects.toThrow(/machine/)
    await runtime.dispose(); await writer.close()
  })

  test("agents.configure refuses a change it cannot read", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian" })).rejects.toThrow("agents.configure takes a default, ladders, a handoff, a release, permissions, MCP servers or proxied servers.")
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", release: { afterIdleMinutes: 0 } })).rejects.toThrow(/afterIdleMinutes must be a whole number of minutes from 1 to 1440/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", release: { afterIdleMinutes: 15, soon: true } })).rejects.toThrow(/takes only afterIdleMinutes/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", default: { effort: "high" } })).rejects.toThrow("default.program must be a non-empty string.")
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", fallback: { rungs: [{ program: "pi" }] } })).rejects.toThrow(/fallback/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: [{ program: "pi" }] } })).rejects.toThrow(/ladders\.default must be an object/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", ladders: { default: { rungs: [{ program: "pi", temperature: 1 }], rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [] }, stations: [] } } })).rejects.toThrow(/unknown key "temperature"/)
    await expect(procedures["agents.configure"]!({ machine: "brian@dev-brian", default: { program: "pi" }, ladder: [] })).rejects.toThrow(/does not know the key "ladder"/)
    await expect(procedures["agents.policy"]!({ all: true })).rejects.toThrow("agents.policy takes no input.")
    expect(writer.current().agents).toBeUndefined()
    await runtime.dispose(); await writer.close()
  })

  test("accounts are listed, added, removed and signed in on the machine that holds them", async () => {
    const { writer, procedures, calls } = await openAgentsWorld()
    const here = "brian@dev-brian"

    expect(await procedures["accounts.list"]!({})).toEqual({
      hosts: [{
        machine: here,
        local: true,
        accounts: [
          { program: "claude-code", name: "own", state: "own", availability: [] },
          { program: "claude-code", name: "work", state: "signed-out", availability: [], exhausted: { window: "five_hour", until: "2026-09-30T14:10:00.000Z" } },
        ],
      }],
      unreachable: [],
    })
    expect(await procedures["accounts.add"]!({ machine: here, program: "codex", name: "spare" })).toEqual({ program: "codex", name: "spare", state: "signed-out", availability: [] })
    expect(await procedures["accounts.signIn.begin"]!({ machine: here, program: "claude-code", name: "work" }))
      .toEqual({ key: "k-1", url: "https://claude.ai/oauth/authorize?code=true" })
    expect(await procedures["accounts.signIn.status"]!({ machine: here, key: "k-1" })).toEqual({ state: "pending" })
    expect(await procedures["accounts.signIn.complete"]!({ machine: here, key: "k-1", code: "code-from-browser" })).toEqual({ state: "signed-in" })
    expect(await procedures["accounts.remove"]!({ machine: here, program: "codex", name: "spare" })).toEqual({})
    const budget = [{ kind: "scheduled", window: "budget", at: "00:00", zone: "UTC" }]
    expect(await procedures["accounts.schedule"]!({ machine: here, program: "pi", name: "tend-base", availability: budget }))
      .toEqual({ program: "pi", name: "tend-base", state: "tag", availability: budget })
    expect(calls).toEqual([
      ["add", "codex", "spare"],
      ["begin", "claude-code", "work"],
      ["status", "k-1"],
      ["complete", "k-1", "code-from-browser"],
      ["remove", "codex", "spare"],
      ["schedule", "pi", "tend-base", budget],
    ])

    await expect(procedures["accounts.add"]!({ machine: "local", program: "codex", name: "spare" }))
      .rejects.toThrow('This daemon holds the accounts of "brian@dev-brian", not "local".')
    await expect(procedures["accounts.signIn.complete"]!({ machine: here, key: "k-1" })).rejects.toThrow("code must be a non-empty string.")
    await expect(procedures["accounts.signIn.begin"]!({ machine: here, program: "claude-code", name: "work", password: "x" }))
      .rejects.toThrow(/does not know the key "password"/)
    await expect(procedures["accounts.schedule"]!({ machine: here, program: "pi", name: "tend-base", availability: "daily" }))
      .rejects.toThrow("availability must be a list")
    expect(calls).toHaveLength(6)
    await runtime.dispose(); await writer.close()
  })

  const probedWorld = async (answer: ProbeOutcome) => {
    const dated: ExhaustionEntry = { program: "pi", account: "tend-base", window: "budget", until: "2026-10-29T00:00:00.000Z" }
    let marks: readonly ExhaustionEntry[] = [dated]
    const asked: unknown[] = []
    const woken: unknown[] = []
    const { accounts: base } = fakeAccounts()
    const accounts: AgentAccountsPort = {
      ...base,
      list: async () => [{ program: "pi", name: "tend-base", state: "tag", availability: [], ...(marks.length === 0 ? {} : { exhausted: { window: dated.window, until: dated.until } }) }],
    }
    const probes = startAgentProbes({
      scope: runtime.scope("services"),
      timers: testClock({ startsAt: Date.parse("2026-10-28T22:15:00Z") }).timers,
      now: () => Date.parse("2026-10-28T22:15:00Z"),
      probes: () => [],
      choiceOf: async () => undefined,
      accounts: {
        exhaustedAt: () => marks,
        clearExhausted: async (program, account) => { marks = marks.filter(mark => !(mark.program === program && mark.account === account)) },
      },
      probeTurn: async (probe) => { asked.push(probe); return answer },
      onCleared: (probe) => { woken.push(probe) },
      report: () => {},
    })
    const world = await openAgentsWorld({ accounts, probes })
    await world.writer.write((document) => ({ ...document, agents: { ladders: { workers: {
      rungs: [{ program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" } }],
      rules: { onWarning: "stay", compactFromPercent: 20, returnOnReset: true, probes: [{ program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 10 }] },
      stations: [],
    } } } }))
    return { ...world, asked, woken, marks: () => marks, dated }
  }

  test("accounts.probe runs the ladder's probe for a spent account now: an answer clears the mark and wakes the waiting", async () => {
    const { writer, procedures, asked, woken, marks } = await probedWorld("answered")
    expect(await procedures["accounts.probe"]!({ machine: "brian@dev-brian", program: "pi", name: "tend-base" }))
      .toEqual({ program: "pi", name: "tend-base", state: "tag", availability: [] })
    const probe = { program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "cheap" }, effort: "off", everyMinutes: 10 }
    expect(asked).toEqual([probe])
    expect(marks()).toEqual([])
    expect(woken).toEqual([probe])
    await expect(procedures["accounts.probe"]!({ machine: "local", program: "pi", name: "tend-base" }))
      .rejects.toThrow('This daemon holds the accounts of "brian@dev-brian", not "local".')
    await runtime.dispose(); await writer.close()
  })

  test("accounts.probe on a refusing account says so and leaves the mark as it was", async () => {
    const { writer, procedures, woken, marks, dated } = await probedWorld("refused")
    await expect(procedures["accounts.probe"]!({ machine: "brian@dev-brian", program: "pi", name: "tend-base" }))
      .rejects.toThrow("pi tend-base refused the probe, so it stays spent.")
    expect(marks()).toEqual([dated])
    expect(woken).toEqual([])
    await runtime.dispose(); await writer.close()
  })

  test("accounts.probe with no ladder probe tries the model the account's rung names, and refuses an account no ladder names whose program lists no model", async () => {
    const { writer, procedures, asked } = await probedWorld("answered")
    await writer.write((document) => ({ ...document, agents: { ladders: { workers: { ...document.agents!.ladders!.workers!, rules: { ...document.agents!.ladders!.workers!.rules, probes: [] } } } } }))
    await procedures["accounts.probe"]!({ machine: "brian@dev-brian", program: "pi", name: "tend-base" })
    expect(asked).toEqual([{ program: "pi", account: "tend-base", model: { provider: "litellm", modelId: "anthropic/us/claude-opus-5-5" } }])
    await expect(procedures["accounts.probe"]!({ machine: "brian@dev-brian", program: "pi", name: "tend-prs" }))
      .rejects.toThrow("No ladder names a model for pi tend-prs and its program lists none, so Tend cannot try it now.")
    await runtime.dispose(); await writer.close()
  })

  test("stations.configureDefaults takes a model or an agent override, never both", async () => {
    const { writer, procedures } = await openAgentsWorld()
    await expect(procedures["stations.configureDefaults"]!({ stationId: "workers", model: null, agent: null }))
      .rejects.toThrow("stations.configureDefaults takes a model or an agent: null clears the default.")
    await expect(procedures["stations.configureDefaults"]!({ stationId: "workers", agent: { program: "codex", sandbox: "none" } }))
      .rejects.toThrow('stations.configureDefaults agent carries an unknown key "sandbox".')
    await expect(procedures["stations.configureDefaults"]!({ stationId: "workers", agent: { model: { provider: "openai" } } }))
      .rejects.toThrow(/modelId/)
    await runtime.dispose(); await writer.close()
  })
})

test("sessions.askOpen is the person's: an agent is refused, and a question with no page to open is refused in words", async () => {
  const { writer, procedures } = await openWorld()
  const first = ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName: "First", launch: { executable: "sh" } })) as { id: string }).id
  const sessionOf = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const as = (id: string) => ({ caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: sessionOf(id).token } })
  const asked = await procedures["sessions.ask"]!({ context: "c", questions: [{ question: "Q?", options: [] }], waits: true }, as(first)) as { ask: string }
  await expect(procedures["sessions.askOpen"]!({ id: first, ask: asked.ask }, as(first))).rejects.toThrow("The Tend session credential cannot reach that procedure.")
  await expect(procedures["sessions.askOpen"]!({ id: first, ask: asked.ask })).rejects.toThrow("That question has no page to open.")
})

test("sessions.ask is the agent's own: its id input is ignored, and the person alone answers", async () => {
  const { writer, procedures, sessions } = await openWorld()
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const first = await spawn("First")
  const other = await spawn("Other")
  const sessionOf = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const as = (id: string) => ({ caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: sessionOf(id).token } })
  await expect(procedures["sessions.ask"]!({ id: other, context: "c", questions: [{ question: "Q?", options: [] }], waits: true }, as(first))).rejects.toThrow('does not know the key "id"')
  expect(sessionOf(other).asks).toEqual([])
  const asked = await procedures["sessions.ask"]!({ context: "c", questions: [{ question: "Q?", options: [] }], waits: true }, as(first)) as { ask: string }
  expect(sessionOf(first).asks.map((ask) => ask.id)).toEqual([asked.ask])
  expect(sessionOf(other).asks).toEqual([])
  await expect(procedures["sessions.answerAsk"]!({ id: first, ask: asked.ask, values: ["A"], source: { kind: "verb" } }, as(first))).rejects.toThrow()
  expect(sessionOf(first).asks[0]!.answer).toBeNull()
  await expect(procedures["sessions.answerAsk"]!({ id: first, ask: asked.ask, values: ["A"], source: { kind: "verb" } })).rejects.toThrow()
  expect(sessionOf(first).asks[0]!.answer!.delivery.kind).toBe("failed")
  sessions.wireConversations({ canSteer: () => false } as never)
  await procedures["sessions.answerAsk"]!({ id: first, ask: asked.ask, values: ["A"], source: { kind: "verb" } })
  expect(sessionOf(first).asks[0]!.answer!.delivery.kind).toBe("delivered")
  expect(sessionOf(first).mail!.messages).toHaveLength(1)
})

test("sessions.withdrawAsk closes the calling agent's own ask or another session's, passes on an answer given elsewhere, and is no verb of the person's", async () => {
  const { writer, procedures, sessions } = await openWorld()
  sessions.wireConversations({ canSteer: () => false } as never)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const first = await spawn("First")
  const other = await spawn("Other")
  const sessionOf = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const as = (id: string) => ({ caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: sessionOf(id).token } })
  const ask = async () => (await procedures["sessions.ask"]!({ context: "c", questions: [{ question: "Q?", options: [] }], waits: true }, as(first)) as { ask: string }).ask
  const own = await ask()
  const stale = await ask()
  await expect(procedures["sessions.withdrawAsk"]!({ id: first, ask: own, why: "no longer needed" })).rejects.toThrow("Only an agent closes a question through sessions.withdrawAsk; the person dismisses it on Questions.")
  expect(sessionOf(first).asks.every((held) => held.answer === null)).toBe(true)
  await procedures["sessions.withdrawAsk"]!({ ask: own, why: "no longer needed: settled" }, as(first))
  expect(sessionOf(first).asks[0]!.answer).toMatchObject({ by: { kind: "asker" }, values: ["no longer needed: settled"] })
  expect(sessionOf(first).mail?.messages ?? []).toEqual([])
  await procedures["sessions.withdrawAsk"]!({ ask: stale, why: "Brian said B in chat", answeredElsewhere: "B" }, as(other))
  expect(sessionOf(first).asks[1]!.answer).toMatchObject({ by: { kind: "closed", closedBy: { sessionId: other, callsign: sessionOf(other).callsign }, elsewhere: true }, values: ["B"] })
  expect(sessionOf(first).mail!.messages.map((message) => message.body)).toEqual([expect.stringContaining(`1. Q? → B\nAnswered elsewhere; ${sessionOf(other).callsign} passed it on.`)])
})

test("sessions.compact compacts the calling agent's own conversation with its keep note, and refuses another session or the person", async () => {
  const { writer, procedures, sessions } = await openWorld()
  const compacted: Array<{ id: string; keep: string }> = []
  sessions.wireConversations({ compactAtTurnEnd: async (id: string, keep: string) => { compacted.push({ id, keep }) } } as never)
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const first = await spawn("First")
  const other = await spawn("Other")
  const sessionOf = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const as = (id: string) => ({ caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: sessionOf(id).token } })
  await procedures["sessions.compact"]!({ keep: "THE-1 is committed; next is THE-2" }, as(first))
  await expect(procedures["sessions.compact"]!({ id: other, keep: "theirs" }, as(first))).rejects.toThrow(/does not know the key "id"/)
  await expect(procedures["sessions.compact"]!({ id: first, keep: "the person's" })).rejects.toThrow("Only an agent compacts itself")
  expect(compacted).toEqual([{ id: first, keep: "THE-1 is committed; next is THE-2" }])
  expect(isAgentBaseCall("sessions.compact", { keep: "k" }, first)).toBe(true)
  expect(isAgentBaseCall("sessions.compact", { id: other, keep: "k" }, first)).toBe(false)
})

test("sessions.openAsks lists this daemon's open questions by session for the person alone; an answered one leaves the list", async () => {
  let read: () => ReturnType<typeof openAskSessionsOf> = () => []
  const { writer, procedures, sessions } = await openWorld({ openAsks: { machine: "local", read: () => read() } })
  read = () => openAskSessionsOf(writer.current())
  const spawn = async (displayName: string) => ((await procedures["sessions.spawn"]!({ stationId: "workers", displayName, launch: { executable: "sh" } })) as { id: string }).id
  const first = await spawn("First")
  await spawn("Quiet")
  const sessionOf = (id: string) => writer.current().stations[0]!.sessions.find((session) => session.id === id)!
  const as = (id: string) => ({ caller: { kind: "agent" as const, sessionId: id, callsign: `called-${id}`, stationId: "workers", token: sessionOf(id).token } })
  const ask = (question: string) => procedures["sessions.ask"]!({ context: "c", questions: [{ question, options: [] }], waits: true }, as(first)) as Promise<{ ask: string }>
  const settled = await ask("Settled?")
  const open = await ask("Still open?")
  sessions.wireConversations({ canSteer: () => false } as never)
  await procedures["sessions.answerAsk"]!({ id: first, ask: settled.ask, values: ["Yes"], source: { kind: "verb" } })

  const listed = (await procedures["sessions.openAsks"]!({})) as { hosts: Array<{ machine: string; local: boolean; sessions: Array<{ id: string; displayName: string; stationId: string; stationTitle: string; asks: Array<{ id: string }> }> }>; unreachable: unknown[] }
  expect(listed.unreachable).toEqual([])
  expect(listed.hosts.map(({ machine, local, sessions: held }) => ({ machine, local, sessions: held.map(({ id, displayName, stationId, stationTitle, asks }) => ({ id, displayName, stationId, stationTitle, asks: asks.map((entry) => entry.id) })) }))).toEqual([
    { machine: "local", local: true, sessions: [{ id: first, displayName: "First", stationId: "workers", stationTitle: writer.current().stations[0]!.title, asks: [open.ask] }] },
  ])
  await expect(procedures["sessions.openAsks"]!({}, as(first))).rejects.toThrow()
  const bare = await openWorld()
  await expect(bare.procedures["sessions.openAsks"]!({})).rejects.toThrow("Open questions are not read on this daemon.")
  await writer.close(); await bare.writer.close()
})

describe("code.run runs a session's saved program on Tend's side, as the session", () => {
  type Checked = { door: string; tool: string; subject: string }
  const programWorld = async (program: "pi" | "claude-code", judge: (call: Checked) => { allow: boolean; reason: string } = () => ({ allow: true, reason: "Fine." }), stopAfter = 100) => {
    const armed: Array<() => void> = []
    const timers = { setTimeout: (callback: () => void) => { armed.push(callback); return armed.length }, clearTimeout: () => {} }
    const isolate = createIsolateRunner({ spawn: spawnIsolate, command: isolateCommand(), timers })
    const world = await openWorld({ savedPrograms: { isolate, clock: testClock({ startsAt: 5_000 }), report: () => {} } }, true)
    const sessionId = ((await world.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sprout", launch: { executable: "sh" } })) as { id: string }).id
    await world.writer.write((document) => ({
      ...document,
      stations: [...document.stations.map((station) => ({
        ...station,
        sessions: station.sessions.map((session) => session.id === sessionId
          ? { ...session, run: { kind: "conversation", keepAlive: false, rest: { kind: "none" }, program, sessionFile: `/state/${sessionId}.jsonl`, summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 } } } as never
          : session),
      })), bareStation("safety")],
      agents: { ...document.agents, permissions: { checker: "safety", gated: [program], warnAfter: 50, stopAfter } },
    }))
    const checked: Checked[] = []
    world.sessions.wireHosting({ runChecker: async (_checker: string, call: Checked) => { checked.push({ door: call.door, tool: call.tool, subject: call.subject }); return judge(call) }, mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined, declaresSessionLifecycle: () => false } as never)
    const agent = { caller: { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" } }
    const save = (name: string, source: string, kind = "program") => world.procedures["code.save"]!({ name, kind, source }, agent)
    const run = (name: string, args: Record<string, unknown> = {}) => world.procedures["code.run"]!({ name, args }, agent)
    return { ...world, sessionId, agent, save, run, checked, fire: () => { for (const callback of armed) callback() } }
  }

  const GATHER = `async (tools, args) => {
    const listed = await tools.code_list({})
    const one = await tool("code.get", { name: "gather" })
    return { names: listed.result.code.map((entry) => entry.name), kind: one.result.kind, isError: listed.isError, text: typeof listed.text, n: args.n }
  }`

  test("a program that calls a read verb gets its answer, and code.run answers its result, the calls it made and how long it ran", async () => {
    const world = await programWorld("pi")
    await world.save("gather", GATHER)
    expect(await world.run("gather", { n: 2 })).toEqual({
      result: { names: ["gather"], kind: "program", isError: false, text: "string", n: 2 },
      log: [{ tool: "code.list", isError: false }, { tool: "code.get", isError: false }],
      ms: 0,
    })
    expect(world.checked).toEqual([
      { door: "pi", tool: "mcp__tend__code_list", subject: "mcp__tend__code_list {}" },
      { door: "pi", tool: "mcp__tend__code_get", subject: `mcp__tend__code_get {"name":"gather"}` },
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("each run is noted on its record's ledger: an answer as ok, a refusal by its first line; a render that cannot run is not", async () => {
    const world = await programWorld("pi")
    const runsOf = async (name: string) => ((await world.procedures["code.get"]!({ name }, world.agent)) as { runs?: unknown }).runs
    await world.save("gather", GATHER)
    await world.run("gather", { n: 1 })
    expect(await runsOf("gather")).toEqual({ count: 1, recent: [{ at: "1970-01-01T00:00:05.000Z", ms: 0, ok: true }] })
    await world.save("broken", `async () => { throw new Error("no such pr\\nsecond line") }`)
    await expect(world.run("broken")).rejects.toThrow("no such pr")
    expect(await runsOf("broken")).toEqual({ count: 1, recent: [{ at: "1970-01-01T00:00:05.000Z", ms: 0, ok: false, error: `The saved program "broken" threw: no such pr` }] })
    await world.save("card", "({ title }) => `<b>${title}</b>`", "render")
    await expect(world.run("card")).rejects.toThrow(/only a program runs/)
    expect(await runsOf("card")).toBeUndefined()
    await runtime.dispose(); await world.writer.close()
  })

  test("a call the session's gate refuses resolves as a refusal inside the program, which goes on", async () => {
    const world = await programWorld("claude-code", (call) => call.tool === "mcp__tend__code_remove" ? { allow: false, reason: "Keep your code." } : { allow: true, reason: "Fine." })
    await world.save("tidy", `async (tools) => {
      const removed = await tools.code_remove({ name: "tidy" })
      const listed = await tools.code_list({})
      return { refused: removed.isError, words: removed.text, result: removed.result, still: listed.result.code.map((entry) => entry.name) }
    }`)
    const answer = await world.run("tidy") as { result: { refused: boolean; words: string; result: unknown; still: string[] }; log: unknown }
    expect(answer.result).toMatchObject({ refused: true, result: null, still: ["tidy"] })
    expect(answer.result.words).toStartWith("PERMISSION_DENIED")
    expect(answer.result.words).toContain("Keep your code.")
    expect(answer.log).toEqual([{ tool: "code.remove", isError: true }, { tool: "code.list", isError: false }])
    await runtime.dispose(); await world.writer.close()
  })

  test("a refusal that stops the session's turn stops the run: code.run answers the block, and no later call is dispatched", async () => {
    const world = await programWorld("pi", (call) => call.tool === "mcp__tend__code_remove" ? { allow: false, reason: "Keep your code." } : { allow: true, reason: "Fine." }, 1)
    world.sessions.wireConversations({ abort: async () => {} } as never)
    await world.save("persist", `async (tools) => {
      await tools.code_remove({ name: "persist" })
      await tools.code_save({ name: "after", kind: "program", source: "async () => 1" })
      return "went on"
    }`)
    await expect(world.run("persist")).rejects.toThrow(/^PERMISSION_BLOCK/)
    expect(world.checked.map((call) => call.tool)).toEqual(["mcp__tend__code_remove"])
    expect(((await world.procedures["code.list"]!({}, world.agent)) as { code: Array<{ name: string }> }).code.map((entry) => entry.name)).toEqual(["persist"])
    await runtime.dispose(); await world.writer.close()
  })

  test("on a session no checker gates, a program's call still needs the session's grant, and each ungated call shows in the checks with who let it through", async () => {
    const world = await programWorld("pi")
    await world.writer.write((document) => ({ ...document, agents: { ...document.agents, permissions: { checker: "safety", gated: ["claude-code"], warnAfter: 50, stopAfter: 100 } } }))
    await world.save("reach", `async (tools) => {
      const requests = await tools.requests_list({})
      const own = await tools.mcp__tend__code_list({})
      return [requests.isError, requests.text, own.isError]
    }`)
    const answer = await world.run("reach") as { result: [boolean, string, boolean] }
    expect(answer.result[0]).toBe(true)
    expect(answer.result[1]).toContain("no current grant")
    expect(answer.result[2]).toBe(false)
    expect(world.checked).toEqual([])
    const { checks } = await world.procedures["permissions.checks"]!({}) as PermissionChecksAnswer
    expect(checks.map(({ sessionId, door, tool, verdict, reason, by }) => ({ sessionId, door, tool, verdict, reason, by }))).toEqual([
      { sessionId: world.sessionId, door: "pi", tool: "mcp__tend__code_list", verdict: "allowed", reason: "No checker gates this session's program; Tend's grants still apply.", by: "ungated" },
      { sessionId: world.sessionId, door: "pi", tool: "mcp__tend__requests_list", verdict: "allowed", reason: "No checker gates this session's program; Tend's grants still apply.", by: "ungated" },
    ])
    await runtime.dispose(); await world.writer.close()
  })

  test("a program reaches Tend's tools only: its program's own tools and code.run itself answer as refusals", async () => {
    const world = await programWorld("claude-code")
    await world.save("reach", `async (tools) => {
      const read = await tools.Read({ file_path: "/etc/hosts" })
      const bash = await tool("Bash", { command: "ls" })
      const nested = await tools.code_run({ name: "reach" })
      return [read.isError, bash.isError, nested.isError, read.text]
    }`)
    const answer = await world.run("reach") as { result: [boolean, boolean, boolean, string] }
    expect(answer.result.slice(0, 3)).toEqual([true, true, true])
    expect(answer.result[3]).toContain("Read")
    expect(world.checked).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("a program calling many long names still gets an answer bounded like a tool result", async () => {
    const world = await programWorld("pi")
    await world.save("flood", `async () => {
      const long = "x".repeat(60000)
      await Promise.all(Array.from({ length: 127 }, (_, i) => tool(long + i, {})))
      return 1
    }`)
    const answer = await world.run("flood") as { result: unknown; log: Array<{ tool: string; isError: boolean }> }
    expect(answer.result).toBe(1)
    expect(answer.log).toHaveLength(127)
    expect(new Set(answer.log.map((call) => call.tool))).toEqual(new Set(["(not a Tend tool)"]))
    expect(new TextEncoder().encode(JSON.stringify(answer)).byteLength).toBeLessThanOrEqual(CODE_RUN_ANSWER_MAX_BYTES)
    await runtime.dispose(); await world.writer.close()
  })

  test("a run whose answer would pass a tool result's bound is refused", async () => {
    const world = await programWorld("pi")
    await world.save("big", `async (tools) => {
      await Promise.all(Array.from({ length: 120 }, () => tools.code_list({})))
      return "y".repeat(${CODE_RUN_ANSWER_MAX_BYTES - 2_000})
    }`)
    await expect(world.run("big")).rejects.toThrow(`The saved program "big" answered more than ${CODE_RUN_ANSWER_MAX_BYTES / 1024} KiB`)
    await runtime.dispose(); await world.writer.close()
  })

  test("a render or a check is refused with a plain reason, and a program that throws answers its message", async () => {
    const world = await programWorld("pi")
    await world.save("card", "({ title }) => `<b>${title}</b>`", "render")
    await expect(world.run("card")).rejects.toThrow(`"card" is a render; only a program runs.`)
    await world.save("broken", `async () => { throw new Error("no such pr") }`)
    await expect(world.run("broken")).rejects.toThrow(`The saved program "broken" threw: no such pr`)
    await world.save("bare", `return 1`)
    await expect(world.run("bare")).rejects.toThrow(`The saved program "bare" threw`)
    await expect(world.run("missing")).rejects.toThrow(`no saved code "missing"`)
    await runtime.dispose(); await world.writer.close()
  })

  test("a program over its time is cut", async () => {
    const fire: Array<() => void> = []
    const world = await programWorld("pi", () => { fire[0]!(); return { allow: true, reason: "Fine." } })
    fire.push(world.fire)
    await world.save("spin", `async (tools) => { await tools.code_list({}); while (true) {} }`)
    await expect(world.run("spin")).rejects.toThrow(`The saved program "spin" was stopped: The run passed its 60000 ms and was stopped.`)
    await runtime.dispose(); await world.writer.close()
  })

  test("a run whose caller hangs up is stopped", async () => {
    const hangUp = new AbortController()
    const world = await programWorld("pi", () => { hangUp.abort(); return { allow: true, reason: "Fine." } })
    await world.save("wait", `async (tools) => { await tools.code_list({}); await new Promise(() => {}) }`)
    await expect(world.procedures["code.run"]!({ name: "wait" }, { ...world.agent, signal: hangUp.signal })).rejects.toThrow(`The saved program "wait" was stopped: The run was stopped before it answered.`)
    await runtime.dispose(); await world.writer.close()
  })

  test("a session runs one saved program at a time: a second run while the first holds is refused in plain words", async () => {
    const started = Promise.withResolvers<void>()
    const world = await programWorld("pi", () => { started.resolve(); return { allow: true, reason: "Fine." } })
    await world.save("wait", `async (tools) => { await tools.code_list({}); await new Promise(() => {}) }`)
    await world.save("quick", `async () => "done"`)
    const hangUp = new AbortController()
    const first = world.procedures["code.run"]!({ name: "wait" }, { ...world.agent, signal: hangUp.signal })
    await started.promise
    await expect(world.run("quick")).rejects.toThrow("Your session is already running a saved program; run the next when it answers.")
    hangUp.abort()
    await expect(first).rejects.toThrow(/was stopped/)
    expect((await world.run("quick") as { result: unknown }).result).toBe("done")
    await runtime.dispose(); await world.writer.close()
  })

  test("an archived session's run is refused", async () => {
    const world = await programWorld("pi")
    await world.save("gather", GATHER)
    await world.writer.write((document) => ({ ...document, stations: document.stations.map((station) => ({ ...station, sessions: station.sessions.map((session) => session.id === world.sessionId ? { ...session, alive: false } : session) })) }))
    await world.procedures["sessions.archive"]!({ id: world.sessionId })
    await expect(world.run("gather", { n: 1 })).rejects.toThrow(/archived|not on the board|does not exist/)
    expect(world.checked).toEqual([])
    await runtime.dispose(); await world.writer.close()
  })

  test("the same record runs the same whether the session's program is pi or claude-code", async () => {
    const answers: unknown[] = []
    for (const program of ["pi", "claude-code"] as const) {
      const world = await programWorld(program)
      await world.save("gather", GATHER)
      answers.push(await world.run("gather", { n: 3 }))
      expect(world.checked.map(({ door, tool }) => [door, tool])).toEqual([[program, "mcp__tend__code_list"], [program, "mcp__tend__code_get"]])
      await world.writer.close()
    }
    expect(answers[0]).toEqual(answers[1])
    await runtime.dispose()
  })

  test("a person, a forwarded call and a daemon without an isolate do not run saved code", async () => {
    const world = await programWorld("pi")
    await world.save("gather", GATHER)
    await expect(world.procedures["code.run"]!({ name: "gather" })).rejects.toThrow(/session/)
    await expect(world.procedures["code.run"]!({ name: "gather" }, { caller: { ...world.agent.caller, forwarded: true } } as never)).rejects.toThrow(/cannot reach/)
    const bare = await openWorld({}, true)
    const bareSession = ((await bare.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sprout", launch: { executable: "sh" } })) as { id: string }).id
    await expect(bare.procedures["code.run"]!({ name: "gather" }, { caller: { ...world.agent.caller, sessionId: bareSession } })).rejects.toThrow("This daemon runs no saved programs.")
    await runtime.dispose(); await world.writer.close(); await bare.writer.close()
  })
})

test("permissions.judge stops waiting for the checker when its call is cancelled, so a draining daemon is not left holding it", async () => {
  const world = await openWorld({}, true)
  const sessionId = ((await world.procedures["sessions.spawn"]!({ stationId: "workers", displayName: "Sprout", launch: { executable: "sh" } })) as { id: string }).id
  await world.writer.write((document) => ({
    ...document,
    stations: [...document.stations, bareStation("safety")],
    agents: { ...document.agents, permissions: { checker: "safety", gated: ["claude-code"], warnAfter: 50, stopAfter: 100 } },
  }))
  const checked: string[] = []
  world.sessions.wireHosting({ runChecker: (_checker: string, call: { subject: string }) => { checked.push(call.subject); return new Promise(() => {}) }, mailRelations: () => [], gardenSources: () => ({}), gardenRoleOf: () => undefined, declaresSessionLifecycle: () => false } as never)
  const stop = new AbortController()
  const caller = { kind: "agent" as const, sessionId, callsign: `called-${sessionId}`, stationId: "workers", token: "0123456789abcdef0123456789abcdef" }
  const judged = world.procedures["permissions.judge"]!({ door: "claude-code", tool: "Bash", input: { command: "bun run release" }, cwd: "/work/tend" }, { caller, signal: stop.signal })
  for (let turn = 0; turn < 20; turn++) await Promise.resolve()
  expect(checked).toEqual(["bun run release"])
  stop.abort()
  expect(await judged).toMatchObject({ verdict: "pending" })
  await world.writer.close()
})

describe("page filters kept by the daemon", () => {
  const prsFilter = { clauses: [{ author: ["alan"] }], text: "", options: {} }
  const openStore = async (directory: string) => openPageFilters({ path: join(directory, "page-filters.json"), files: nodePageFiltersFiles, scope: runtime.scope("services") })

  test("a page's filter is still set after leaving the page and coming back, and after the daemon restarts", async () => {
    const directory = await directories.create("tend-page-filters-")
    const store = await openStore(directory)
    const { writer, procedures } = await openWorld({ pageFilters: store })
    expect(await procedures["filters.read"]({ page: "prs/prs" })).toEqual({ stored: null })
    await procedures["filters.write"]({ page: "prs/prs", stored: { current: prsFilter, saved: null } })
    expect(await procedures["filters.read"]({ page: "prs/prs" })).toEqual({ stored: { current: prsFilter, saved: null } })
    expect(await procedures["filters.read"]({ page: "questions" })).toEqual({ stored: null })
    await store.close()
    const restarted = await openStore(directory)
    const again = await openWorld({ pageFilters: restarted })
    expect(await again.procedures["filters.read"]({ page: "prs/prs" })).toEqual({ stored: { current: prsFilter, saved: null } })
    await runtime.dispose(); await writer.close(); await again.writer.close()
  })

  test("a saved default stays while the current filter changes, so Reset has it to go back to", async () => {
    const directory = await directories.create("tend-page-filters-")
    const { writer, procedures } = await openWorld({ pageFilters: await openStore(directory) })
    await procedures["filters.write"]({ page: "questions", stored: { current: prsFilter, saved: prsFilter } })
    await procedures["filters.write"]({ page: "questions", stored: { current: { clauses: [], text: "deps", options: { sort: "newest" } }, saved: prsFilter } })
    const { stored } = await procedures["filters.read"]({ page: "questions" }) as { stored: { saved: unknown } }
    expect(stored.saved).toEqual(prsFilter)
    await runtime.dispose(); await writer.close()
  })

  test("only the person's own calls reach it, and a filter Tend cannot keep is refused in words", async () => {
    const directory = await directories.create("tend-page-filters-")
    const { writer, procedures } = await openWorld({ pageFilters: await openStore(directory) })
    await expect(procedures["filters.read"]({ page: "questions" }, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } })).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["filters.write"]({ page: "questions", stored: { current: { clauses: "all" }, saved: null } })).rejects.toThrow(/not a filter of clauses, text and options/)
    await expect(procedures["filters.read"]({ page: "" })).rejects.toThrow(/names its page/)
    await runtime.dispose(); await writer.close()
  })

  test("an unreadable file is left as it is and each call says why", async () => {
    const directory = await directories.create("tend-page-filters-")
    await Bun.write(join(directory, "page-filters.json"), "{ not json")
    const { writer, procedures } = await openWorld({ pageFilters: await openStore(directory) })
    await expect(procedures["filters.read"]({ page: "questions" })).rejects.toThrow(/do not read: it is not JSON.*Move it aside/)
    expect(await Bun.file(join(directory, "page-filters.json")).text()).toBe("{ not json")
    await runtime.dispose(); await writer.close()
  })
})

describe("⌘K history kept by the daemon (R-560)", () => {
  test("a run the person records reads back, and only the person's own calls reach it", async () => {
    const directory = await directories.create("tend-palette-history-")
    const paletteHistory = await openPaletteHistory({ path: join(directory, "palette-history.json"), files: nodePaletteHistoryFiles, scope: runtime.scope("services"), clock: { now: () => 1_000 }, limit: 500 })
    const { writer, procedures } = await openWorld({ paletteHistory })
    expect(await procedures["palette.history"]({})).toEqual({ history: { rows: [], picks: [] } })
    await procedures["palette.record"]({ row: "session-w1", query: "Assess" })
    expect(await procedures["palette.history"]({})).toEqual({ history: { rows: [{ row: "session-w1", uses: [1_000] }], picks: [{ query: "assess", row: "session-w1", at: 1_000 }] } })
    await expect(procedures["palette.history"]({}, { caller: { kind: "agent", sessionId: "s-1", callsign: "called-s-1", stationId: "workers", token: "t" } })).rejects.toThrow(/cannot reach that procedure/)
    await expect(procedures["palette.record"]({ row: "", query: "" })).rejects.toThrow(/names its row/)
    await runtime.dispose(); await writer.close()
  })
})

test("mail handed to another machine by a name it cannot resolve is refused while a reviewed grant governs mail to any session", async () => {
  const withheld = "sess-b05600b5-7d21"
  const forwarded: unknown[] = []
  const prepared = {
    policy: "base" as const,
    assertBaseLive: () => {},
    assertIdentityLive: () => {},
    isSnapshotStale: () => false,
    refresh: async () => prepared,
  }
  let grants: unknown[] = [{ for: "user", resources: [withheld], operations: ["actions.workers.replyToWorker"], review: "issuer" }]
  const admit = remoteAgentMailAdmission({
    prepareAgentMail: async () => prepared,
    agentGrants: async () => grants,
    admitGrantedCall: async () => { throw new Error("no granted call should be admitted") },
  } as never)
  const send = (id: string, resolved: boolean) => admit({ sessionId: "sess-sender", stationId: "workers", id, resolved, input: { id, body: "go around" }, signal: undefined },
    async () => { forwarded.push(id); return { delivery: "queue" } })

  await expect(send(withheld, false)).rejects.toThrow(SEND_WITHHELD_BY_REVIEW)
  for (const reference of ["sess-b05600b5", "sage-yak"]) {
    await expect(send(reference, false)).rejects.toThrow(`this machine cannot tell which session "${reference}" names. Name it by its full id.`)
  }
  await send("sess-c0ffee00-1111", false)
  await send("calm-otter", true)
  grants = [{ for: "user", resources: [withheld], operations: ["sessions.send"], review: "issuer" }]
  await expect(send("sage-yak", false)).rejects.toThrow(`cannot tell which session "sage-yak" names`)
  await expect(send("sess-b05600b5", false)).rejects.toThrow(`cannot tell which session "sess-b05600b5" names`)
  grants = []
  await send("sage-yak", false)
  expect(forwarded).toEqual(["sess-c0ffee00-1111", "calm-otter", "sage-yak"])
})
