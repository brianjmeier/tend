import { expect, test } from "bun:test"
import type { TendClientState } from "./client"
import { observeStations } from "./station-observation"

test("a disconnected view retains only its last observed station facts and connection state", () => {
  const state: TendClientState = {
    status: "unavailable",
    issue: { code: "daemon-unavailable", message: "private transport diagnostic" },
    snapshot: {
      revision: 7,
      stations: [{
        id: "delivery", title: "Delivery", updatedRevision: 6,
        draw: { privateDraw: "not observation" }, view: null,         frame: { kind: "station-unavailable", detail: "Source is unavailable" },
        actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
        sessions: [{
          id: "worker", callsign: "called-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "fixture",
          mail: { revision: 4, count: 2 }, card: { station: "opaque station", agent: "opaque agent" },
          conversation: { program: "peer", status: "idle", revision: 3, epoch: 1, pendingRequests: 0, asks: { waiting: 0, open: 0 },
            model: "fixture", statusLine: "private authored text" },
          parentId: "caller",
        }],
      }],
    },
  }
  expect(observeStations(state)).toEqual({
    connection: "unavailable", revision: 7,
    stations: [{
      id: "delivery", title: "Delivery", updatedRevision: 6,
      frame: { kind: "station-unavailable", detail: "Source is unavailable" },
      actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
      sessions: [{ id: "worker", callsign: "called-worker", displayName: "Worker", alive: true, machine: "local",
        conversation: { program: "peer", status: "idle", model: "fixture" }, parentId: "caller" }],
    }],
  })
})

test("one view cannot rewrite the shared observation another view receives", () => {
  const station = {
    id: "empty", title: "Empty", updatedRevision: 1, draw: null, view: null,
    frame: null, sessions: [],
    actions: [{ name: "inspect", title: "Inspect", takesInput: false }],
  }
  const observed = observeStations({ status: "connecting", snapshot: { revision: 1, stations: [station] } })!
  expect(() => { (observed.stations[0] as { title: string }).title = "Rewritten" }).toThrow()
  expect(() => { (observed.stations[0]!.actions![0] as { title: string }).title = "Rewritten" }).toThrow()
  expect(() => { (observed.stations as unknown[]).push({}) }).toThrow()
  expect(station.title).toBe("Empty")
  expect(observed.stations[0]!.title).toBe("Empty")
})

test("connection transitions stay visible even when the last snapshot revision is unchanged", () => {
  const snapshot = { revision: 12, stations: [] }
  const settings = { appearance: "dark" as const, stationsDirectory: "/private-station-path" }
  expect(observeStations({ status: "ready", snapshot, settings })).toEqual({ connection: "ready", revision: 12, stations: [] })
  expect(observeStations({ status: "connecting", snapshot })).toEqual({ connection: "connecting", revision: 12, stations: [] })
  expect(observeStations({ status: "unavailable", snapshot, issue: { code: "device-unpaired", message: "private detail" } }))
    .toEqual({ connection: "unavailable", revision: 12, stations: [] })
  expect(observeStations({ status: "connecting" })).toBeUndefined()
  expect(observeStations({ status: "unavailable", issue: { code: "daemon-unavailable", message: "not connected" } })).toBeUndefined()
})

test("a later snapshot moves the observed identity without changing an earlier observation", () => {
  const session = { id: "same-worker", callsign: "called-same-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "fixture",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, asks: [],
    createdAt: "2026-09-06T00:00:00Z", lastActiveAt: "2026-09-06T01:00:00Z" }
  const station = { id: "source", title: "Source", updatedRevision: 1, draw: null, view: null, frame: null, sessions: [session] }
  const initial = observeStations({ status: "connecting", snapshot: { revision: 1, stations: [station] } })!
  const next = observeStations({ status: "connecting", snapshot: { revision: 2, stations: [
    { ...station, sessions: [] }, { ...station, id: "destination", title: "Destination", updatedRevision: 2 },
  ] } })!
  expect(initial.stations[0]!.sessions.map(row => row.id)).toEqual(["same-worker"])
  expect(next.stations[0]!.sessions).toEqual([])
  expect(next.stations[1]!.sessions).toEqual([{ id: "same-worker", callsign: "called-same-worker", displayName: "Worker", alive: true,
    machine: "local", createdAt: session.createdAt, lastActiveAt: session.lastActiveAt }])
  expect(session.card).toEqual({ station: null, agent: null })
})

test("a session's prompt clock rides the observation when present and is absent when not", () => {
  const base = { callsign: "called-worker", identityRevision: 0, displayName: "Worker", alive: true, machine: "local", terminal: "fixture",
    mail: { revision: 0, count: 0 }, card: { station: null, agent: null }, asks: [] }
  const station = { id: "source", title: "Source", updatedRevision: 1, draw: null, view: null, frame: null, sessions: [
    { ...base, id: "stamped", lastPromptAt: "2026-09-06T02:00:00Z" },
    { ...base, id: "plain" },
  ] }
  const observed = observeStations({ status: "connecting", snapshot: { revision: 1, stations: [station] } })!
  expect(observed.stations[0]!.sessions[0]!.lastPromptAt).toBe("2026-09-06T02:00:00Z")
  expect(Object.hasOwn(observed.stations[0]!.sessions[1]!, "lastPromptAt")).toBe(false)
})
