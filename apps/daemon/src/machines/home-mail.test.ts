import { afterEach, beforeEach, expect, test } from "bun:test"
import { join } from "node:path"

import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { createDaemonChannelClient } from "../transport/daemon-channel-client"
import { startDaemonServer, type Procedure, type ProcedureExecutionContext } from "../transport/daemon-server"
import { openStateWriter } from "../state/state-writer"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { realTimers } from "../../../../packages/protocol/src/timers"
import { NO_ATTACHMENTS } from "../test-support/launch-environment"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import { createInstallationView } from "../../../../packages/protocol/src/installation-view"
import type { SnapshotSource } from "../../../../packages/protocol/src/snapshot-merge"
import type { ReferableSession } from "../state/session-reference"
import {
  createHomeMailOutbox,
  HOME_MAIL_NEXT,
  HOME_MAIL_PICKUP_MS,
  homeMailDelivery,
  rosterSender,
  routeMailHome,
  startHomeMailCourier,
} from "./home-mail"

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const temporary = temporaryDirectories()
const DEVBOX = "brian@dev.internal"
const TOKEN = "c".repeat(32)
const TIDY_GECKO = { sessionId: "sess-4325307d-3199", stationId: "prs", callsign: "tidy-gecko" }
const SEND = { body: "the reply", requestId: "r-1", delivery: "steer", when: "now" }

type Delivered = { readonly input: unknown; readonly caller: unknown }

const live = (id: string, callsign: string): ReferableSession => ({ id, callsign, archived: false })
const STEADY_WHALE = live("sess-5e1a0b2c-3d4e", "steady-whale")
const SAGE_YAK = live("sess-b05600b5-7d21", "sage-yak")
const HUMBLE_HERON = live("sess-9ec59e8b-7292", "humble-heron")
const CALM_OTTER = live("sess-c0ffee00-1111", "calm-otter")
const TIDY = live(TIDY_GECKO.sessionId, TIDY_GECKO.callsign)

const twoMachines = async (options: { readonly mac: readonly ReferableSession[]; readonly devbox: readonly ReferableSession[] }) => {
  const root = await temporary.create("tend-home-mail-")
  const socket = join(root, "devbox.sock")
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: join(root, "devbox") })
  const devboxLocal: { input: unknown }[] = []
  let collected = () => {}
  const linkedOnce = new Promise<void>((resolve) => { collected = resolve })
  const outbox = createHomeMailOutbox({ machine: DEVBOX, timers: realTimers, randomId: testIds(0) })
  const local: Procedure = async (input) => { devboxLocal.push({ input }); return { delivery: "steer" } }
  const server = await startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, randomId: testIds(1), clock: testClock({ startsAt: 0 }),
    scope: runtime.scope("services"), socketPath: socket, writer,
    procedures: {
      ...outbox.procedures,
      [HOME_MAIL_NEXT]: (input, execution) => {
        const collecting = outbox.procedures[HOME_MAIL_NEXT]!(input, execution)
        collected()
        return collecting
      },
      "sessions.send": routeMailHome({ local, sessions: () => options.devbox, admitAgentMail: (_call: unknown, forward: () => Promise<unknown>) => forward(), outbox }),
    },
    resolveAgent: (candidate) => candidate === TOKEN ? TIDY_GECKO : undefined })
  const client = createDaemonChannelClient({ now: Date.now, timers: realTimers, socketPath: socket, machineId: DEVBOX })
  const delivered: Delivered[] = []
  const send: Procedure = async (input, execution?: ProcedureExecutionContext) => {
    delivered.push({ input, caller: execution?.caller })
    return { delivery: "steer" }
  }
  const courier = runtime.scope("services").child()
  startHomeMailCourier({
    scope: courier,
    timers: realTimers,
    machines: { machineIds: () => [DEVBOX], clientForMachine: () => client },
    deliver: homeMailDelivery({ sessions: () => [...options.mac, ...options.devbox], senderOf: (sessionId, machineId) => machineId === DEVBOX && sessionId === TIDY_GECKO.sessionId ? TIDY_GECKO : undefined, send }),
    report: () => {},
  })
  const unixFetch = fetch as typeof fetch & { (url: string, init: RequestInit & { readonly unix: string }): Promise<Response> }
  const agentSends = async (id: string) => {
    await linkedOnce
    const response = await unixFetch(`http://tend.local/v1/rpc/sessions.send`, {
      unix: socket, method: "POST", headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" }, body: JSON.stringify({ id, ...SEND }) })
    return { status: response.status, body: await response.json() as unknown }
  }
  return { agentSends, delivered, devboxLocal, stop: async () => { await courier.close(); await server.stop() } }
}

test("an agent on the devbox mails a Mac session by callsign, and the Mac delivers it as that agent", async () => {
  const machines = await twoMachines({ mac: [STEADY_WHALE], devbox: [TIDY] })
  try {
    const sent = await machines.agentSends("steady-whale")

    expect(sent).toEqual({ status: 200, body: { delivery: "steer" } })
    expect(machines.delivered).toEqual([{
      input: { id: STEADY_WHALE.id, ...SEND },
      caller: { kind: "agent", forwarded: true, ...TIDY_GECKO },
    }])
    expect(machines.devboxLocal).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("mail to a session the devbox holds stays on the devbox", async () => {
  const machines = await twoMachines({ mac: [STEADY_WHALE], devbox: [TIDY, SAGE_YAK] })
  try {
    expect(await machines.agentSends("sage-yak")).toEqual({ status: 200, body: { delivery: "steer" } })
    expect(machines.devboxLocal).toEqual([{ input: { id: "sage-yak", ...SEND } }])
    expect(machines.delivered).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("mail to a name no machine knows is refused plainly, naming only the live peers the sender may mean", async () => {
  const machines = await twoMachines({ mac: [CALM_OTTER, STEADY_WHALE], devbox: [TIDY] })
  try {
    const sent = await machines.agentSends("steady-walrus")

    expect(sent.status).not.toBe(200)
    expect(sent.body).toEqual({ error: { message:
      `No session called "steady-walrus" on this Mac or ${DEVBOX}. Live peers: steady-whale.` } })
    expect(machines.delivered).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("an agent on the devbox mails a Mac session by the short id Tend showed it, and the Mac delivers it to that session", async () => {
  const machines = await twoMachines({ mac: [STEADY_WHALE, SAGE_YAK, HUMBLE_HERON], devbox: [TIDY] })
  try {
    expect(await machines.agentSends("sess-b05600b5")).toEqual({ status: 200, body: { delivery: "steer" } })
    expect(await machines.agentSends("sess-9ec59e8b-7292")).toEqual({ status: 200, body: { delivery: "steer" } })

    expect(machines.delivered.map(({ input }) => input)).toEqual([{ id: SAGE_YAK.id, ...SEND }, { id: HUMBLE_HERON.id, ...SEND }])
    expect(machines.devboxLocal).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("mail to an id prefix the devbox holds stays on the devbox", async () => {
  const machines = await twoMachines({ mac: [STEADY_WHALE], devbox: [TIDY, SAGE_YAK] })
  try {
    expect(await machines.agentSends("sess-b05600b5")).toEqual({ status: 200, body: { delivery: "steer" } })
    expect(machines.devboxLocal).toEqual([{ input: { id: "sess-b05600b5", ...SEND } }])
    expect(machines.delivered).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("an id prefix two sessions start is refused naming both, and delivered to neither", async () => {
  const twin = live("sess-b05600b5-ffff", "brisk-crane")
  const machines = await twoMachines({ mac: [SAGE_YAK, twin], devbox: [TIDY] })
  try {
    const sent = await machines.agentSends("sess-b05600b5")

    expect(sent.body).toEqual({ error: { message:
      `"sess-b05600b5" names 2 sessions: sage-yak (sess-b05600b5-7d21), brisk-crane (sess-b05600b5-ffff). Name one by its full id.` } })
    expect(machines.delivered).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("a missed id names the sessions whose ids share the longest prefix with it, not the first callsigns", async () => {
  const machines = await twoMachines({ mac: [CALM_OTTER, STEADY_WHALE, SAGE_YAK, HUMBLE_HERON], devbox: [TIDY] })
  try {
    const sent = await machines.agentSends("sess-b05600b6")

    expect(sent.body).toEqual({ error: { message:
      `No session's id starts with "sess-b05600b6" on this Mac or ${DEVBOX}. Closest: sage-yak (sess-b05600b5-7d21).` } })
    expect(machines.delivered).toEqual([])
  } finally {
    await machines.stop()
  }
})

test("with the Mac out of reach, the refusal says the Mac is unreachable instead of that the session does not exist", async () => {
  const outbox = createHomeMailOutbox({ machine: DEVBOX, timers: realTimers, randomId: testIds(0) })
  const send = routeMailHome({ local: async () => ({}), sessions: () => [], admitAgentMail: (_call: unknown, forward: () => Promise<unknown>) => forward(), outbox })

  const refused = send({ id: "steady-whale", ...SEND }, { caller: { kind: "agent", ...TIDY_GECKO, token: TOKEN } })

  await expect(refused).rejects.toThrow(
    `No session called "steady-whale" on ${DEVBOX}, and the Mac is out of reach, so its sessions cannot be checked. Tend cannot deliver this until the Mac reconnects; sending it again before then will not help.`,
  )
  await expect(refused).rejects.not.toThrow("does not exist")
})

test("mail handed up while the Mac was linked, but never collected, is refused as unreachable once the pickup bound passes", async () => {
  const clock = testClock({ startsAt: 0 })
  const outbox = createHomeMailOutbox({ machine: DEVBOX, timers: clock.timers, randomId: testIds(0) })
  const next = outbox.procedures[HOME_MAIL_NEXT]!
  const polled = next({ waitMs: 0 })
  await clock.advance(0)
  expect(await polled).toEqual({ letter: null })

  const handed = routeMailHome({ local: async () => ({}), sessions: () => [], admitAgentMail: (_call: unknown, forward: () => Promise<unknown>) => forward(), outbox })(
    { id: "steady-whale", ...SEND }, { caller: { kind: "agent", ...TIDY_GECKO, token: TOKEN } })
  const settled = handed.then(() => "delivered", (error: Error) => error.message)
  await clock.advance(HOME_MAIL_PICKUP_MS)

  expect(await settled).toContain("the Mac is out of reach")
})

test("only the Mac's own link collects mail handed up", async () => {
  const outbox = createHomeMailOutbox({ machine: DEVBOX, timers: realTimers, randomId: testIds(0) })

  await expect(outbox.procedures[HOME_MAIL_NEXT]!({ waitMs: 0 }, { caller: { kind: "agent", ...TIDY_GECKO, token: TOKEN } }))
    .rejects.toThrow("Only the Mac's link collects mail handed up from this machine.")
})

test("the Mac refuses a letter whose sender is not a session the handing machine holds", async () => {
  const delivered: unknown[] = []
  const deliver = homeMailDelivery({
    sessions: () => [live("sess-ca1f0000-0000", "calm-otter")],
    senderOf: (sessionId, machineId) => machineId === DEVBOX && sessionId === TIDY_GECKO.sessionId ? TIDY_GECKO : undefined,
    send: async (input, execution) => { delivered.push({ input, caller: execution?.caller }); return {} },
  })
  const forged = { ticket: "t-1", sender: { sessionId: "session-local", stationId: "upkeep", callsign: "steady-whale" }, input: { id: "calm-otter", ...SEND } }

  await expect(deliver(DEVBOX, forged)).rejects.toThrow(`${DEVBOX} handed up mail from "steady-whale", which is not one of its sessions.`)
  expect(delivered).toEqual([])

  await deliver(DEVBOX, { ...forged, sender: { ...TIDY_GECKO, stationId: "upkeep", callsign: "steady-whale" } })
  expect(delivered).toEqual([{ input: { ...forged.input, id: "sess-ca1f0000-0000" }, caller: { kind: "agent", forwarded: true, ...TIDY_GECKO } }])
})

const sessionOn = (id: string, callsign: string, machine: string) => ({
  id, callsign, identityRevision: 0, displayName: callsign, alive: true, machine, terminal: "zellij",
  mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, board: { template: { id: "garden", regions: [] }, proposals: [] },
})

test("a sender is the handing machine's only when the Mac's own view of that link owns it, not when its snapshot says so", () => {
  const mac: SnapshotSource = {
    current: () => ({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "upkeep", title: "Upkeep", updatedRevision: 1, draw: null, childRoles: [], view: null, frame: null,
      sessions: [sessionOn("session-local", "steady-whale", "local")] }] }),
    subscribe: () => () => {},
  }
  const view = createInstallationView({ local: mac })
  const devbox = view.machine(DEVBOX, "dev-brian")
  devbox.registerStation("prs", "PRs")
  devbox.beginStream("daemon", "stream").publish({ revision: 1, homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] }, tendy: { kind: "none" as const } }, gardens: [], stations: [{ id: "prs", title: "PRs", updatedRevision: 1, draw: null, childRoles: [], view: null, frame: null,
    sessions: [sessionOn(TIDY_GECKO.sessionId, "tidy-gecko", DEVBOX), sessionOn("session-local", "steady-whale", DEVBOX), sessionOn("sess-claims-other", "calm-otter", "local")] }] })
  try {
    expect(rosterSender(view, TIDY_GECKO.sessionId, DEVBOX)).toEqual(TIDY_GECKO)
    expect(rosterSender(view, "session-local", DEVBOX)).toBeUndefined()
    expect(rosterSender(view, "sess-claims-other", "local")).toBeUndefined()
    expect(rosterSender(view, "sess-claims-other", "elsewhere")).toBeUndefined()
  } finally {
    view.stop()
  }
})
