import { afterEach, expect, test } from "bun:test"
import { fakeAgent } from "../../../../packages/tend/src/testing"
import type { StateWriter } from "../state/state-writer"
import { cleanUpConversationWorlds, recordOf, spawnSettled } from "../conversations/test-support/conversation-host-world"
import { until } from "../conversations/test-support/waits"
import { BACKLOG_ACTIONS, declaredActionsWorld, declaredBySpecRef, stampSpec } from "../conversations/test-support/declared-actions-world"

afterEach(cleanUpConversationWorlds)

const program = { ...fakeAgent({ executable: process.execPath }), id: "claude-code" }
const STATION_VERSION = "10559481380866088915"

const versioned = (writer: StateWriter, fingerprint: string) =>
  writer.write(document => ({
    ...document,
    stations: document.stations.map(station => station.id === "workers" ? { ...station, view: { href: `/v1/views/workers/${fingerprint}`, fingerprint } } : station),
  }))

const specSession = async (opened: Awaited<ReturnType<typeof declaredActionsWorld>>, displayName: string) => {
  const { id } = await opened.host.spawnInto("workers", { by: "person", keepAlive: false, displayName, program })
  await stampSpec(opened.writer, id)
  return id
}

const relistsOf = (opened: Awaited<ReturnType<typeof declaredActionsWorld>>): string[] => {
  const asked: string[] = []
  opened.sessions.subscribeRelists((sessionId) => { asked.push(sessionId) })
  return asked
}

test("a declaration that grants none of its station's actions is not kept: the station is asked again and the actions appear once it grants them", async () => {
  const opened = await declaredActionsWorld([program])
  const { host, writer, station, actionsListedFor, sessionClock, warnings } = opened
  await versioned(writer, STATION_VERSION)
  station.declare = async () => []
  const id = await specSession(opened, "crisp-beaver")
  const asked = relistsOf(opened)
  try {
    const token = recordOf(writer, id)!.token
    expect(await actionsListedFor(token)).toEqual([])
    expect(warnings.filter(line => line.includes("lists none of its station's actions"))).toEqual([
      `[tend] the session "${id}" in "workers" lists none of its station's actions (4 declared, station version ${STATION_VERSION}): its declaration answered none; Tend asks it again.`,
    ])
    station.declare = declaredBySpecRef
    await sessionClock.whenPending(pending => pending.length > 0)
    await sessionClock.next()
    expect(asked).toContain(id)
    expect(await actionsListedFor(token)).toEqual(BACKLOG_ACTIONS)
  } finally {
    await host.rest(id, "person")
  }
})

test("a declaration that fails is pending, not none: the warning says so, Tend asks again, and the actions appear once it answers", async () => {
  const opened = await declaredActionsWorld([program])
  const { host, writer, station, actionsListedFor, sessionClock, reports } = opened
  await versioned(writer, STATION_VERSION)
  station.declare = async () => { throw new Error("the roster is still loading") }
  const id = await specSession(opened, "crisp-beaver")
  const asked = relistsOf(opened)
  try {
    const token = recordOf(writer, id)!.token
    await expect(actionsListedFor(token)).rejects.toThrow("the roster is still loading")
    expect(reports.filter(line => line.includes("is pending"))).toEqual([
      `[tend] the session "${id}" in "workers" lists none of its station's actions yet (station version ${STATION_VERSION}): its declaration is pending; Tend asks it again.`,
    ])
    station.declare = declaredBySpecRef
    await sessionClock.whenPending(pending => pending.length > 0)
    await sessionClock.next()
    expect(asked).toContain(id)
    expect(await actionsListedFor(token)).toEqual(BACKLOG_ACTIONS)
  } finally {
    await host.rest(id, "person")
  }
})

test("a station that keeps granting none is asked again on a bounded backoff, then left to its next change", async () => {
  const opened = await declaredActionsWorld([program])
  const { host, writer, station, actionsListedFor, sessionClock } = opened
  station.declare = async () => []
  const id = await specSession(opened, "crisp-beaver")
  opened.sessions.subscribeRelists((sessionId) => { if (sessionId === id) void actionsListedFor(recordOf(writer, id)!.token) })
  try {
    await actionsListedFor(recordOf(writer, id)!.token)
    const delays: number[] = []
    for (;;) {
      const pending = sessionClock.pending()
      if (pending.length === 0) break
      delays.push(pending[0]!)
      await sessionClock.next()
      await new Promise(resolve => setImmediate(resolve))
      await new Promise(resolve => setImmediate(resolve))
    }
    expect(delays).toEqual([2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000, 60_000])
  } finally {
    await host.rest(id, "person")
  }
})

test("a station reload asks every session it holds to list its tools again, and each declaration runs afresh", async () => {
  const opened = await declaredActionsWorld([program])
  const { host, writer, station, actionsListedFor } = opened
  const first = await specSession(opened, "crisp-beaver")
  const second = await specSession(opened, "tidy-gecko")
  const asked = relistsOf(opened)
  try {
    expect(await actionsListedFor(recordOf(writer, first)!.token)).toEqual(BACKLOG_ACTIONS)
    expect(await actionsListedFor(recordOf(writer, second)!.token)).toEqual(BACKLOG_ACTIONS)
    const declaredBefore = station.declarations
    station.generation = "workers-reloaded"
    await versioned(writer, "reloaded")
    expect(asked.filter(sessionId => sessionId === first || sessionId === second).sort()).toEqual([first, second].sort())
    expect(await actionsListedFor(recordOf(writer, first)!.token)).toEqual(BACKLOG_ACTIONS)
    expect(await actionsListedFor(recordOf(writer, second)!.token)).toEqual(BACKLOG_ACTIONS)
    expect(station.declarations - declaredBefore).toBe(2)
  } finally {
    await host.rest(first, "person")
    await host.rest(second, "person")
  }
})

test("a session listed before its station answered moves on to the actions within one retry, not on its next unrelated change", async () => {
  const opened = await declaredActionsWorld([program])
  const { host, writer, station, actionsListedFor, sessionClock } = opened
  let answers = false
  station.declare = async (stationId, session) => answers ? declaredBySpecRef(stationId, session) : []
  const { id } = await spawnSettled(host, writer, { keepAlive: false, displayName: "crisp-beaver", program }, "spec THE-6534")
  await stampSpec(writer, id)
  const listings: string[][] = []
  opened.sessions.subscribeRelists((sessionId) => { if (sessionId === id) void actionsListedFor(recordOf(writer, id)!.token).then(actions => { listings.push(actions) }) })
  try {
    expect(await actionsListedFor(recordOf(writer, id)!.token)).toEqual([])
    answers = true
    await sessionClock.next()
    await until(() => listings.at(-1)?.length === BACKLOG_ACTIONS.length ? true : undefined, "the relisted actions")
    expect(listings.at(-1)).toEqual(BACKLOG_ACTIONS)
    expect(sessionClock.pending()).toEqual([])
  } finally {
    await host.rest(id, "person")
  }
})

