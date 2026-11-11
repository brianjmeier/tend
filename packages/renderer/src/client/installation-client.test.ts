import { expect, test } from "bun:test"
import { createFakeTendClient, type TendBoardSnapshot } from "../../../protocol/src/client"
import type { PageTendClient } from "./page-client"
import { createInstallationTendClient } from "./installation-client"
import { createRideOut } from "../../../protocol/src/ride-out"
import { testClock } from "../../../protocol/src/test-clock"
import { UNREACHABLE_AFTER_MS } from "../../../protocol/src/connection-state"

const immediate = createRideOut({ clock: testClock({ startsAt: 0 }), mintInvocationId: () => "inv" })
const ridingOut = () => {
  const clock = testClock({ startsAt: 0 })
  return { clock, rideOut: createRideOut({ clock, mintInvocationId: () => "inv" }) }
}

const settings = { appearance: "system" as const, stationsDirectory: "stations" }
const snapshot = (station: string, session = `${station}-session`): TendBoardSnapshot => ({ revision: 1, stations: [{
  id: station, title: station, updatedRevision: 1, draw: { opaque: station }, view: { href: `/v1/views/${station}/abc`, fingerprint: "abc" },
  frame: null, sessions: [{ id: session, callsign: `called-${session}`, identityRevision: 0, displayName: session, alive: true, machine: "local", terminal: "zellij", mail: { revision: 0, count: 0 }, card: { station: null, agent: null } }],
}] })
const source = (initial: TendBoardSnapshot) => {
  const calls: string[] = []
  const direct: string[] = []
  const framed: string[] = []
  let generation = 1
  let stops = 0
  const answers = new Map<string, unknown>([["sessions.archived", { sessions: [] }]])
  const fake = createFakeTendClient({ status: "ready", snapshot: initial, settings })
  const client: PageTendClient = {
    ...fake, rpc: async (name, body) => { calls.push(`${name}:${JSON.stringify(body)}`); const answer = answers.get(name); return typeof answer === "function" ? answer(body) : answer ?? {} },
    heartbeat: async () => { calls.push("heartbeat") }, streamGeneration: () => generation,
    stop: async () => { stops += 1 },
    isStopped: () => stops > 0,
    connected: () => fake.getState().status === "ready",
    fetchViewBundle: async href => { calls.push(href); direct.push(href); return "opaque source" },
    isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {}, sharesMachine: () => true, runsIsolated: () => true, fetchBundle: async href => { calls.push(href); framed.push(href); return "opaque source" } },
    chat: { ...fake.chat, subscribe: id => { calls.push(`chat:${id}`); return () => { calls.push(`closed:${id}`) } } },
  }
  return { client, calls, direct, framed, stops: () => stops, publish: fake.publish, restart: () => { generation += 1 }, answer: (name: string, value: unknown) => { answers.set(name, value) } }
}

test("home and peer stations coexist, and remote actions, reads, views and conversations address only their owner", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} } })
  await client.start()
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["workers", "tunnels"])
  await client.dispatchAction("workers", "run", { opaque: true })
  await client.chat.transcript("workers-session")
  await client.sessions.archive("workers-session")
  await client.isolatedViews!.fetchBundle("/v1/views/workers/abc")
  const unsubscribe = client.chat.subscribe("workers-session", { onLine: () => {}, onClosed: () => {} })
  expect(peer.calls.filter(call => call !== "sessions.archived:{}")).toEqual(["actions.workers.run:{\"opaque\":true,\"invocationId\":\"inv\"}", "sessions.transcript:{\"id\":\"workers-session\"}", "sessions.archive:{\"id\":\"workers-session\",\"invocationId\":\"inv\"}", "/v1/views/workers/abc", "chat:workers-session"])
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  await expect(client.fetchViewBundle("/v1/views/workers/abc")).rejects.toThrow("isolated")
  unsubscribe()
  await client.stop()
  expect(home.stops()).toBe(1)
  expect(peer.stops()).toBe(1)
})

test("a frame's stations share a machine only when one machine owns both", async () => {
  const twoStations: TendBoardSnapshot = { revision: 1, stations: [...snapshot("workers").stations, ...snapshot("prs").stations] }
  const home = source(snapshot("tunnels")), peer = source(twoStations)
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} } })
  await client.start()
  expect(client.isolatedViews!.sharesMachine("workers", "prs")).toBe(true)
  expect(client.isolatedViews!.sharesMachine("workers", "tunnels")).toBe(false)
  expect(client.isolatedViews!.sharesMachine("workers", "vanished")).toBe(false)
  await client.stop()
})

test("without a frame the page imports only its own machine's view, and another machine's view is refused", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  expect(await client.fetchViewBundle("/v1/views/tunnels/abc")).toBe("opaque source")
  expect(home.direct).toEqual(["/v1/views/tunnels/abc"])
  await expect(client.fetchViewBundle("/v1/views/workers/abc")).rejects.toThrow("A view from another machine runs only in an isolated frame.")
  expect(peer.direct).toEqual([])
  expect(peer.framed).toEqual([])
  await client.stop()
})

test("with a frame every machine's view is fetched through the frame, the page's own machine included", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} } })
  await client.start()
  expect(await client.isolatedViews!.fetchBundle("/v1/views/tunnels/abc")).toBe("opaque source")
  expect(await client.isolatedViews!.fetchBundle("/v1/views/workers/abc")).toBe("opaque source")
  expect(home.framed).toEqual(["/v1/views/tunnels/abc"])
  expect(peer.framed).toEqual(["/v1/views/workers/abc"])
  expect(home.direct).toEqual([])
  expect(peer.direct).toEqual([])
  await client.stop()
})

test("home loss and peer loss retain only that source's reconnect frame, while another owner stays usable", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers")), other = source(snapshot("other"))
  const { clock, rideOut } = ridingOut()
  const client = createInstallationTendClient({ rideOut, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }, { machineId: "other", client: other.client }], isolatedViews: null })
  await client.start()
  home.publish({ status: "unavailable", settings, snapshot: snapshot("tunnels"), issue: { code: "daemon-unavailable", message: "Mac is off" } })
  expect(client.getState().status).toBe("ready")
  expect(client.getState().snapshot?.stations.find(station => station.id === "workers")?.frame).toBeNull()
  await client.dispatchAction("workers", "run", {})
  peer.publish({ status: "unavailable", settings, snapshot: snapshot("workers"), issue: { code: "device-unpaired", message: "revoked" } })
  const away = client.dispatchAction("workers", "run", {})
  const gaveUp = away.then(() => null, (error: unknown) => error)
  await client.dispatchAction("other", "run", {})
  await clock.advance(UNREACHABLE_AFTER_MS)
  expect(await gaveUp).toMatchObject({ name: "SustainedAway", message: 'The machine "peer" is unavailable.' })
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  expect(peer.calls.filter(call => call !== "sessions.archived:{}")).toEqual(["actions.workers.run:{\"invocationId\":\"inv\"}"])
  expect(other.calls.filter(call => call !== "sessions.archived:{}")).toEqual(["actions.other.run:{\"invocationId\":\"inv\"}"])
  await client.stop()
})

test("a press to a peer whose link is down rides the outage out as on the desktop and lands once the peer is back", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const { clock, rideOut } = ridingOut()
  const client = createInstallationTendClient({ rideOut, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const pressed = () => peer.calls.filter(call => call !== "sessions.archived:{}")
  peer.publish({ status: "unavailable", settings, snapshot: snapshot("workers"), issue: { code: "daemon-unavailable", message: "restarting" } })
  const riding = client.dispatchAction("workers", "run", {})
  await clock.advance(1_000)
  expect(pressed()).toEqual([])
  peer.publish({ status: "ready", settings, snapshot: { ...snapshot("workers"), revision: 2 } })
  await clock.advance(2_000)
  await riding
  expect(pressed()).toEqual(["actions.workers.run:{\"invocationId\":\"inv\"}"])
  await client.stop()
})

test("an action naming a station no machine serves is refused before any client is called", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await expect(client.dispatchAction("vanished", "run", {})).rejects.toThrow("has no known owner")
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  expect(peer.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  await client.stop()
})

test("a peer HOME says is updating keeps its rows under HOME's words, and a press there rides the update out as on the desktop, never reaching the peer until it ends", async () => {
  const updating = { ...snapshot("tunnels"), machineUpdates: [{ machineId: "brian@peer", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "updating" as const }] }
  const home = source(updating), peer = source(snapshot("workers"))
  const clock = testClock({ startsAt: 0 })
  const client = createInstallationTendClient({ rideOut: createRideOut({ clock, mintInvocationId: () => "inv" }), machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const workers = () => client.getState().snapshot?.stations.find(station => station.id === "workers")
  const pressed = () => peer.calls.filter(call => call !== "sessions.archived:{}" && call !== "sessions.transcript:{\"id\":\"workers-session\"}")
  expect(workers()?.frame).toEqual({ kind: "provisioning", detail: "dev-brian · updating to alpha.86" })
  const away = client.dispatchAction("workers", "run", {})
  const gaveUp = away.then(() => null, (error: unknown) => error)
  await clock.advance(UNREACHABLE_AFTER_MS)
  expect(await gaveUp).toMatchObject({ name: "SustainedAway", message: "dev-brian is updating to alpha.86" })
  expect(pressed()).toEqual([])
  await client.chat.transcript("workers-session")
  peer.publish({ status: "unavailable", settings, snapshot: snapshot("workers"), issue: { code: "daemon-unavailable", message: "restarting" } })
  expect(workers()?.frame).toEqual({ kind: "provisioning", detail: "dev-brian · updating to alpha.86" })
  expect(workers()?.sessions.map(session => session.id)).toEqual(["workers-session"])
  const riding = client.dispatchAction("workers", "run", {})
  await clock.advance(1_000)
  expect(pressed()).toEqual([])
  peer.publish({ status: "ready", settings, snapshot: { ...snapshot("workers"), revision: 2 } })
  home.publish({ status: "ready", settings, snapshot: { ...snapshot("tunnels"), revision: 3 } })
  expect(workers()?.frame).toBeNull()
  await clock.advance(2_000)
  await riding
  expect(pressed()).toEqual(["actions.workers.run:{\"invocationId\":\"inv\"}"])
  await client.stop()
})

test("a peer HOME says is settling frames only its stations still building with the desktop's loading words, and a press reaches it", async () => {
  const building = { kind: "building" as const, detail: "Building this station; it goes live when its build finishes." }
  const settling = { ...snapshot("tunnels"), machineUpdates: [{ machineId: "brian@peer", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "settling" as const }] }
  const peerStations = (pantry: typeof building | null): TendBoardSnapshot => ({ revision: 2, stations: [...snapshot("workers").stations, { ...snapshot("pantry").stations[0]!, frame: pantry }] })
  const home = source(settling), peer = source(peerStations(building))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const frameOf = (id: string) => client.getState().snapshot?.stations.find(station => station.id === id)?.frame
  expect(frameOf("workers")).toBeNull()
  expect(frameOf("pantry")).toEqual({ kind: "provisioning", detail: "dev-brian · alpha.86 · loading 1 of 2 stations" })
  await client.dispatchAction("workers", "run", {})
  expect(peer.calls.filter(call => call !== "sessions.archived:{}")).toEqual(["actions.workers.run:{\"invocationId\":\"inv\"}"])
  peer.publish({ status: "ready", settings, snapshot: { ...peerStations(null), revision: 3 } })
  expect(frameOf("pantry")).toBeNull()
  await client.stop()
})

test("when HOME goes away its updating word lapses, so a peer back ready shows its rows and takes a press", async () => {
  const updating = { ...snapshot("tunnels"), machineUpdates: [{ machineId: "brian@peer", label: "dev-brian", from: "0.0.1-alpha.85", to: "0.0.1-alpha.86", phase: "updating" as const }] }
  const home = source(updating), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const workers = () => client.getState().snapshot?.stations.find(station => station.id === "workers")
  expect(workers()?.frame).toEqual({ kind: "provisioning", detail: "dev-brian · updating to alpha.86" })
  home.publish({ status: "unavailable", settings, snapshot: updating, issue: { code: "daemon-unavailable", message: "asleep" } })
  peer.publish({ status: "ready", settings, snapshot: { ...snapshot("workers"), revision: 2 } })
  expect(workers()?.frame).toBeNull()
  await client.dispatchAction("workers", "run", {})
  expect(peer.calls.filter(call => call !== "sessions.archived:{}")).toEqual(["actions.workers.run:{\"invocationId\":\"inv\"}"])
  home.publish({ status: "ready", settings, snapshot: updating })
  expect(workers()?.frame).toEqual({ kind: "provisioning", detail: "dev-brian · updating to alpha.86" })
  await client.stop()
})

test("archive reads merge source claims and restore addresses the peer owner while home is unavailable", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const archived = { id: "old", callsign: "called-old", stationId: "workers", displayName: "Old worker" }
  peer.answer("sessions.archived", { sessions: [archived] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  home.publish({ status: "unavailable", settings, issue: { code: "daemon-unavailable", message: "Mac is off" } })
  expect(await client.sessions.archived()).toEqual([archived])
  await client.sessions.restore("old")
  expect(peer.calls).toContain("sessions.restore:{\"id\":\"old\",\"invocationId\":\"inv\"}")
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  await expect(client.sessions.delete("old")).rejects.toThrow("archive could not be read")
  home.answer("sessions.archived", { sessions: [archived] })
  home.publish({ status: "ready", settings, snapshot: snapshot("tunnels") })
  await expect(client.sessions.restore("old")).rejects.toThrow("More than one machine")
  expect(peer.calls.filter(call => call.startsWith("sessions.restore:"))).toHaveLength(1)
  await client.stop()
})

const revisioned = (revision: string, sessions: unknown[]) => (body: unknown) =>
  typeof body === "object" && body !== null && "revision" in body && body.revision === revision
    ? { unchanged: true, revision }
    : { sessions, revision }

test("the archive read asks each machine with the revision it last gave, and answers unchanged while none moved", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const archived = { id: "old", callsign: "called-old", stationId: "workers", displayName: "Old worker" }
  home.answer("sessions.archived", revisioned("h1", []))
  peer.answer("sessions.archived", revisioned("p1", [archived]))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()

  const first = await client.sessions.archivedSince(undefined)
  expect("sessions" in first ? first.sessions : []).toEqual([archived])
  expect(await client.sessions.archivedSince(first.revision)).toEqual({ unchanged: true, revision: first.revision! })
  expect(peer.calls.at(-1)).toBe("sessions.archived:{\"revision\":\"p1\"}")

  peer.answer("sessions.archived", revisioned("p2", []))
  const moved = await client.sessions.archivedSince(first.revision)
  expect(moved).toEqual({ sessions: [], revision: expect.any(String) })
  await client.stop()
})

test.each(["local", "peer"])("the first session write refuses a live peer id claimed by an unseen %s archive", async archiveMachine => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  ;(archiveMachine === "local" ? home : peer).answer("sessions.archived", { sessions: [{ id: "workers-session", callsign: "called-workers-session", stationId: "retired", displayName: "Archived duplicate" }] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  await expect(client.chat.prompt("workers-session", { message: "work", delivery: "queue", recall: null })).rejects.toThrow("More than one machine")
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  expect(peer.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  await client.stop()
})

test("a known offline archive claim keeps writes refused until exact refresh clears it or the catalog retires its source", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  home.answer("sessions.archived", { sessions: [{ id: "workers-session", callsign: "called-workers-session", stationId: "retired", displayName: "Archived duplicate" }] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  home.publish({ status: "unavailable", settings, issue: { code: "daemon-unavailable", message: "Mac is off" } })
  await client.heartbeat()
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  await expect(client.sessions.restore("workers-session")).rejects.toThrow("More than one machine")
  expect(peer.calls.every(call => call === "sessions.archived:{}" || call === "heartbeat")).toBe(true)
  home.answer("sessions.archived", { sessions: [] })
  home.publish({ status: "ready", settings, snapshot: { ...snapshot("tunnels"), revision: 2 } })
  await client.sessions.archive("workers-session")
  expect(peer.calls).toContain("sessions.archive:{\"id\":\"workers-session\",\"invocationId\":\"inv\"}")
  home.answer("sessions.archived", { sessions: [{ id: "workers-session", callsign: "called-workers-session", stationId: "retired", displayName: "Archived duplicate" }] })
  await client.heartbeat()
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  await client.replaceMachines([{ machineId: "peer", client: peer.client }])
  await client.sessions.archive("workers-session")
  expect(peer.calls.filter(call => call.startsWith("sessions.archive:"))).toHaveLength(2)
  await client.stop()
})

test("an older complete archive reply cannot clear a newer observed owner claim", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await client.sessions.archived()
  const stale = Promise.withResolvers<unknown>()
  home.answer("sessions.archived", stale.promise)
  const older = client.sessions.archived()
  home.answer("sessions.archived", { sessions: [{ id: "workers-session", callsign: "called-workers-session", stationId: "retired", displayName: "Newly observed claim" }] })
  await client.sessions.archived()
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  stale.resolve({ sessions: [] })
  await older
  await expect(client.sessions.archive("workers-session")).rejects.toThrow("More than one machine")
  expect(peer.calls.filter(call => call.startsWith("sessions.archive:"))).toEqual([])
  home.answer("sessions.archived", { sessions: [] })
  await client.sessions.archived()
  await client.sessions.archive("workers-session")
  expect(peer.calls.filter(call => call.startsWith("sessions.archive:"))).toHaveLength(1)
  await client.stop()
})

test("only a pinned home refusal unpairs the installation and joins every other source", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  peer.publish({ status: "unavailable", settings, issue: { code: "device-unpaired", message: "peer grant missing" } })
  expect(client.getState().status).toBe("ready")
  expect(client.isStopped()).toBe(false)
  home.publish({ status: "unavailable", settings, issue: { code: "device-unpaired", message: "home revoked device" } })
  expect(client.getState().status).toBe("unavailable")
  expect(client.getState()).toMatchObject({ issue: { code: "device-unpaired" } })
  await client.stop()
  expect(home.stops()).toBe(1)
  expect(peer.stops()).toBe(1)
})

test("a home build skew reaches the installation with its sentence, while a peer skew leaves home usable", async () => {
  const home = source(snapshot("tunnels")), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  peer.publish({ status: "unavailable", settings, issue: { code: "daemon-build-skew", message: "peer skew" } })
  expect(client.getState().status).toBe("ready")
  home.publish({ status: "unavailable", settings, issue: { code: "daemon-build-skew", message: "This app runs Tend 1; the Tend it reached runs 2." } })
  expect(client.getState()).toMatchObject({ status: "unavailable", issue: { code: "daemon-build-skew", message: "This app runs Tend 1; the Tend it reached runs 2." } })
  await client.stop()
})

test("duplicate station or session ownership refuses writes and a removed peer never falls back to home", async () => {
  const home = source(snapshot("tunnels", "duplicate-session")), peer = source(snapshot("workers", "duplicate-session"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await expect(client.sessions.archive("duplicate-session")).rejects.toThrow("More than one machine")
  home.publish({ status: "ready", settings, snapshot: { ...snapshot("workers", "local-session"), revision: 2 } })
  await expect(client.dispatchAction("workers", "run", {})).rejects.toThrow("duplicate declarations")
  await client.replaceMachines([{ machineId: "local", client: home.client }])
  await expect(client.sessions.archive("missing-session")).rejects.toThrow("owner")
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  expect(peer.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  expect(peer.stops()).toBe(1)
  await client.stop()
})

test("a restarted owner may publish a lower source revision, and stop suppresses stale callbacks", async () => {
  const peer = source({ ...snapshot("workers"), revision: 100 })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const revision = client.getState().snapshot!.revision
  peer.restart()
  peer.publish({ status: "ready", settings, snapshot: { ...snapshot("new"), revision: 1 } })
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["new"])
  expect(client.getState().snapshot!.revision).toBeGreaterThan(revision)
  const standing = client.getState()
  await client.stop()
  peer.publish({ status: "ready", settings, snapshot: snapshot("late") })
  expect(client.getState()).toBe(standing)
})

test("retiring a source aborts its pending heartbeat catalog callback before it can restore old peers", async () => {
  const home = source(snapshot("old-home")), replacement = source(snapshot("new-home")), retired = source(snapshot("retired"))
  let entered!: () => void
  const arrived = new Promise<void>(resolve => { entered = resolve })
  let callbackSignal: AbortSignal | undefined
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }], isolatedViews: null,
    onHeartbeat: async (_id, installation, signal) => {
      callbackSignal = signal
      entered()
      await new Promise<void>(resolve => signal.addEventListener("abort", () => resolve(), { once: true }))
      if (!signal.aborted) await installation.replaceMachines([{ machineId: "local", client: home.client }, { machineId: "retired", client: retired.client }])
    },
  })
  await client.start()
  const beating = client.heartbeat()
  await arrived
  await client.replaceMachines([{ machineId: "local", client: replacement.client }])
  await beating
  expect(callbackSignal?.aborted).toBe(true)
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["new-home"])
  expect(retired.calls).toEqual([])
  await client.stop()
})

test("home plus two peers survive a cold reopen with home off and no peer falls back to home", async () => {
  const home = source(snapshot("tunnels")), p = source(snapshot("p-station")), q = source(snapshot("q-station"))
  home.publish({ status: "unavailable", settings, snapshot: snapshot("tunnels"), issue: { code: "daemon-unavailable", message: "Mac is off" } })
  const { clock, rideOut } = ridingOut()
  const client = createInstallationTendClient({ rideOut, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "peer-p", client: p.client }, { machineId: "peer-q", client: q.client }], isolatedViews: { frameUrl: "/isolated-view.html", postFrame: () => {} } })
  await client.start()
  expect(client.getState().status).toBe("ready")
  expect(client.getState().snapshot?.stations.map(station => station.id)).toEqual(["tunnels", "p-station", "q-station"])
  await client.dispatchAction("p-station", "run", { opaque: true })
  expect(p.calls.filter(call => call !== "sessions.archived:{}")).toEqual(['actions.p-station.run:{"opaque":true,"invocationId":"inv"}'])
  expect(q.calls.filter(call => call !== "sessions.archived:{}")).toEqual([])
  expect(home.calls.every(call => call === "sessions.archived:{}")).toBe(true)
  await client.isolatedViews!.fetchBundle("/v1/views/q-station/abc")
  expect(q.calls).toContain("/v1/views/q-station/abc")
  expect(p.calls.filter(call => call.includes("q-station"))).toEqual([])
  expect(home.calls.filter(call => call.includes("q-station"))).toEqual([])
  p.publish({ status: "unavailable", settings, snapshot: snapshot("p-station"), issue: { code: "device-unpaired", message: "revoked" } })
  expect(client.getState().snapshot?.stations.find(station => station.id === "p-station")?.frame?.kind).toBe("reconnecting")
  const away = client.dispatchAction("p-station", "run", {})
  const gaveUp = away.then(() => null, (error: unknown) => error)
  await clock.advance(UNREACHABLE_AFTER_MS)
  expect(await gaveUp).toMatchObject({ name: "SustainedAway", message: 'The machine "peer-p" is unavailable.' })
  expect(home.calls.filter(call => call.includes("p-station"))).toEqual([])
  expect(q.calls.filter(call => call.includes("p-station"))).toEqual([])
  await client.stop()
})

test("the machines HOME says are out of reach reach the installation's snapshot", async () => {
  const outOfReach = [{ machineId: "brian@peer", label: "dev-brian", since: "2026-11-13T21:56:00.000Z", cause: "the connection dropped", alerting: true }]
  const home = source({ ...snapshot("tunnels"), machinesOutOfReach: outOfReach }), peer = source(snapshot("workers"))
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  expect(client.getState().snapshot?.machinesOutOfReach).toEqual(outOfReach)
  home.publish({ status: "ready", settings, snapshot: { ...snapshot("tunnels"), revision: 2 } })
  expect(client.getState().snapshot?.machinesOutOfReach).toBeUndefined()
  await client.stop()
})

test("the gardens are home's tree, and a peer's session shows in the home garden it names or in Home", async () => {
  const reviews = { id: "garden-a", name: "Reviews", parent: { kind: "home" as const }, machine: "local", createdAt: "2026-11-11T10:00:00.000Z", board: { template: { id: "garden", regions: [] }, proposals: [] }, roles: [] }
  const placed = (station: string, sessions: readonly [string, string][]): TendBoardSnapshot => ({ ...snapshot(station), stations: snapshot(station).stations.map(each => ({
    ...each, sessions: sessions.map(([id, gardenId]) => ({ ...each.sessions[0]!, id, callsign: `called-${id}`, gardenId })),
  })) })
  const home = source({ ...placed("tunnels", [["tunnels-session", "garden-a"]]), gardens: [reviews] })
  const peer = source({ ...placed("workers", [["in-reviews", "garden-a"], ["in-gone", "garden-gone"]]), homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const merged = client.getState().snapshot!
  expect(merged.gardens).toEqual([reviews])
  expect(merged.stations.flatMap(station => station.sessions).map(({ id, gardenId }) => [id, gardenId]))
    .toEqual([["in-reviews", "garden-a"], ["in-gone", "home"], ["tunnels-session", "garden-a"]])
  await client.stop()
})

test("gardens are tended on home, and a peer's session is transplanted only into a garden home holds", async () => {
  const reviews = { id: "garden-a", name: "Reviews", parent: { kind: "home" as const }, machine: "local", createdAt: "2026-11-11T10:00:00.000Z", board: { template: { id: "garden", regions: [] }, proposals: [] }, roles: [] }
  const home = source({ ...snapshot("tunnels"), gardens: [reviews] })
  const peer = source({ ...snapshot("workers"), homeGarden: { board: { template: { id: "home", regions: [] }, proposals: [] } }, gardens: [] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  const peerSession = client.getState().snapshot!.stations.find(station => station.id === "workers")!.sessions[0]!.id
  await client.gardens.rename("garden-a", "Hard reviews")
  await client.gardens.transplant(peerSession, "garden-a")
  const refused = await client.gardens.transplant(peerSession, "garden-gone").then(() => null, (error: unknown) => error)
  expect(refused).toMatchObject({ message: 'There is no garden "garden-gone".' })
  expect(home.calls.filter(call => call.startsWith("gardens."))).toEqual(['gardens.rename:{"id":"garden-a","name":"Hard reviews","invocationId":"inv"}'])
  expect(peer.calls.filter(call => call.startsWith("sessions.transplant"))).toEqual([`sessions.transplant:{"id":"${peerSession}","gardenId":"garden-a","invocationId":"inv"}`])
  await client.stop()
})

test("a garden's board and roles are read and changed on home, whichever machine runs its Tendies", async () => {
  const board = { template: { id: "garden", regions: [] }, proposals: [] }
  const reviews = { id: "garden-a", name: "Reviews", parent: { kind: "home" as const }, machine: "local", createdAt: "2026-11-11T10:00:00.000Z", board, roles: ["workers"] }
  const home = source({ ...snapshot("tunnels"), gardens: [reviews] })
  const peer = source({ ...snapshot("workers"), gardens: [] })
  const client = createInstallationTendClient({ rideOut: immediate, machines: async () => [{ machineId: "local", client: home.client }, { machineId: "brian@peer", client: peer.client }], isolatedViews: null })
  await client.start()
  await client.gardens.plant("Triage", "home", "blank", ["workers"]).catch(() => undefined)
  await client.gardens.setRoles("garden-a", ["workers", "tunnels"])
  await client.gardens.board.propose("garden-a", { kind: "remove", region: "tendies" }).catch(() => undefined)
  await client.gardens.board.drop("garden-a", "proposal-1")
  await client.gardens.board.discard("garden-a")
  await client.gardens.board.lock("garden-a")
  expect(home.calls.filter(call => call.startsWith("gardens.")).map(call => call.split(":")[0])).toEqual([
    "gardens.plant", "gardens.roles.set", "gardens.board.propose", "gardens.board.drop", "gardens.board.discard", "gardens.board.lock",
  ])
  expect(peer.calls.filter(call => call.startsWith("gardens."))).toEqual([])
  await client.stop()
})
