import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-tree"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { SessionRecord, StationRecord } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import type { Caller } from "../transport/caller"
import {
  createGardens,
  GARDENS_FOLLOW_HOST_MESSAGE,
  GARDENS_SHUTDOWN_MESSAGE,
  gardenForSpawn,
  gardenTreeHoldingOf,
  type Gardens,
} from "./gardens"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const PERSON: Caller = { kind: "user" }
const WORKERS: Caller = { kind: "station", stationId: "workers" }
const agent = (sessionId: string): Caller => ({ kind: "agent", sessionId })

const session = (id: string, gardenId: string): SessionRecord => ({
  id,
  callsign: `called-${id}`,
  identityRevision: 0,
  displayName: id,
  alive: true,
  machine: "local",
  terminal: "fake",
  terminalSessionId: null,
  token: `tok-${id}`,
  launch: { executable: "pi" },
  card: { station: null, agent: null },
  asks: [],
  gardenId,
})

const station = (id: string, sessions: SessionRecord[]): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  sessions,
})

const CREATED = Date.UTC(2026, 10, 11, 10, 0)

type World = { directory: string; writer: StateWriter; gardens: Gardens }

const openWriter = (directory: string) =>
  openStateWriter({ now: testClock({ startsAt: CREATED }).now, scope: runtime.scope("writer"), stateDirectory: directory })

const gardensOver = (writer: StateWriter, scope = runtime.scope("services"), machineId = "local"): Gardens =>
  createGardens({ scope, writer, clock: testClock({ startsAt: CREATED }), mintId: testIds(0), machineId })

const openWorld = async (): Promise<World> => {
  const directory = await temporary.create("tend-gardens-")
  const writer = await openWriter(directory)
  return { directory, writer, gardens: gardensOver(writer) }
}

const placeSessions = (world: World, stations: StationRecord[]) =>
  world.writer.write((document) => ({ ...document, stations }))

const gardenIdsOf = (world: World) => world.writer.current().gardens.map(({ id, name, parent }) => ({ id, name, parent }))

const gardenOf = (world: World, sessionId: string) =>
  world.writer.current().stations.flatMap((each) => each.sessions).find((each) => each.id === sessionId)?.gardenId

describe("the garden tree", () => {
  test("a fresh state holds Home alone, and Home takes a garden", async () => {
    const world = await openWorld()
    expect(world.writer.current().gardens).toEqual([])
    const { id } = await world.gardens.plant({ name: "Reviews", parent: HOME_GARDEN_ID }, PERSON)
    expect(world.writer.current().gardens).toEqual([
      { id, name: "Reviews", parent: { kind: "home" }, machine: "local", createdAt: new Date(CREATED).toISOString() },
    ])
  })

  test("a garden grows inside a planted garden", async () => {
    const world = await openWorld()
    const reviews = await world.gardens.plant({ name: "Reviews", parent: HOME_GARDEN_ID }, PERSON)
    const nested = await world.gardens.plant({ name: "Hard ones", parent: reviews.id }, PERSON)
    expect(gardenIdsOf(world)).toEqual([
      { id: reviews.id, name: "Reviews", parent: { kind: "home" } },
      { id: nested.id, name: "Hard ones", parent: { kind: "garden", id: reviews.id } },
    ])
  })

  test.each([
    ["a parent the tree does not hold", { name: "Lost", parent: "g-nowhere" }, 'There is no garden "g-nowhere" to plant in.'],
    ["a name with space around it", { name: " Reviews", parent: HOME_GARDEN_ID }, "A garden's name is words with no space around them."],
    ["a name of two lines", { name: "One\ntwo", parent: HOME_GARDEN_ID }, "A garden's name is one line."],
  ])("planting is refused for %s", async (_, input, words) => {
    const world = await openWorld()
    await expect(world.gardens.plant(input, PERSON)).rejects.toThrow(words)
    expect(world.writer.current().gardens).toEqual([])
  })

  test("an agent plants inside its own garden and nowhere else", async () => {
    const world = await openWorld()
    const mine = await world.gardens.plant({ name: "Mine", parent: HOME_GARDEN_ID }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", mine.id)])])
    const planted = await world.gardens.plant({ name: "Scratch", parent: mine.id }, agent("sess-a"))
    expect(gardenIdsOf(world).at(-1)).toEqual({ id: planted.id, name: "Scratch", parent: { kind: "garden", id: mine.id } })
    await expect(world.gardens.plant({ name: "Elsewhere", parent: HOME_GARDEN_ID }, agent("sess-a")))
      .rejects.toThrow("An agent plants only inside its own garden.")
  })

  test("renaming keeps the garden where it grows; Home keeps its name", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant({ name: "Reviews", parent: HOME_GARDEN_ID }, PERSON)
    await world.gardens.rename({ id, name: "Hard reviews" }, PERSON)
    expect(gardenIdsOf(world)).toEqual([{ id, name: "Hard reviews", parent: { kind: "home" } }])
    await expect(world.gardens.rename({ id: HOME_GARDEN_ID, name: "Root" }, PERSON)).rejects.toThrow("Home keeps its name.")
    await expect(world.gardens.rename({ id: "g-nowhere", name: "X" }, PERSON)).rejects.toThrow('There is no garden "g-nowhere".')
    await expect(world.gardens.rename({ id, name: "" }, PERSON)).rejects.toThrow("A garden's name is words with no space around them.")
  })

  test("an agent renames its own garden and the gardens inside it, not a garden beside it", async () => {
    const world = await openWorld()
    const mine = await world.gardens.plant({ name: "Mine", parent: HOME_GARDEN_ID }, PERSON)
    const beside = await world.gardens.plant({ name: "Beside", parent: HOME_GARDEN_ID }, PERSON)
    const inside = await world.gardens.plant({ name: "Inside", parent: mine.id }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", mine.id)])])
    await world.gardens.rename({ id: inside.id, name: "Inner" }, agent("sess-a"))
    await world.gardens.rename({ id: mine.id, name: "Own" }, agent("sess-a"))
    await expect(world.gardens.rename({ id: beside.id, name: "Taken" }, agent("sess-a")))
      .rejects.toThrow("An agent tends only its own garden and the gardens inside it.")
    expect(gardenIdsOf(world).map(({ name }) => name)).toEqual(["Own", "Beside", "Inner"])
  })

  test("removing is refused for Home, for a garden holding a garden, and for a garden holding a session", async () => {
    const world = await openWorld()
    const outer = await world.gardens.plant({ name: "Outer", parent: HOME_GARDEN_ID }, PERSON)
    const inner = await world.gardens.plant({ name: "Inner", parent: outer.id }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", inner.id)])])
    await expect(world.gardens.remove({ id: HOME_GARDEN_ID }, PERSON)).rejects.toThrow("Home is the root garden; it is never removed.")
    await expect(world.gardens.remove({ id: outer.id }, PERSON)).rejects.toThrow('The garden "Outer" still holds gardens; remove them first.')
    await expect(world.gardens.remove({ id: inner.id }, PERSON)).rejects.toThrow('The garden "Inner" still holds sessions; transplant or archive them first.')
    expect(gardenIdsOf(world).map(({ name }) => name)).toEqual(["Outer", "Inner"])
  })

  test("removing an empty garden takes it from the tree, and a session archived in it is kept in Home", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant({ name: "Done", parent: HOME_GARDEN_ID }, PERSON)
    await world.writer.write((document) => ({ ...document, archived: [{ stationId: "workers", session: session("sess-old", id) }] }))
    await world.gardens.remove({ id }, PERSON)
    expect(world.writer.current().gardens).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.gardenId)).toEqual([HOME_GARDEN_ID])
  })

  test("transplanting moves a session to another garden and keeps its station", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant({ name: "Reviews", parent: HOME_GARDEN_ID }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", HOME_GARDEN_ID)])])
    await world.gardens.transplant({ id: "sess-a", gardenId: id }, PERSON)
    expect(gardenOf(world, "sess-a")).toBe(id)
    expect(world.writer.current().stations[0]!.sessions.map((each) => each.id)).toEqual(["sess-a"])
  })

  test("only the person transplants, only a session that stands, only into a garden the tree holds", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant({ name: "Reviews", parent: HOME_GARDEN_ID }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", HOME_GARDEN_ID)])])
    await expect(world.gardens.transplant({ id: "sess-a", gardenId: id }, agent("sess-a"))).rejects.toThrow("Only the person moves a session to another garden.")
    await expect(world.gardens.transplant({ id: "sess-a", gardenId: id }, WORKERS)).rejects.toThrow("Only the person moves a session to another garden.")
    await expect(world.gardens.transplant({ id: "sess-gone", gardenId: id }, PERSON)).rejects.toThrow('The session "sess-gone" is not on the board.')
    await expect(world.gardens.transplant({ id: "sess-a", gardenId: "g-nowhere" }, PERSON)).rejects.toThrow('There is no garden "g-nowhere".')
    expect(gardenOf(world, "sess-a")).toBe(HOME_GARDEN_ID)
  })

  test("a stopping daemon changes no garden", async () => {
    const world = await openWorld()
    const scope = runtime.scope("services")
    const stopping = gardensOver(world.writer, scope)
    await scope.close()
    await expect(stopping.plant({ name: "Late", parent: HOME_GARDEN_ID }, PERSON)).rejects.toThrow(GARDENS_SHUTDOWN_MESSAGE)
  })

  test("a restart keeps the tree and every session's garden", async () => {
    const world = await openWorld()
    const outer = await world.gardens.plant({ name: "Outer", parent: HOME_GARDEN_ID }, PERSON)
    const inner = await world.gardens.plant({ name: "Inner", parent: outer.id }, PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", inner.id), session("sess-b", HOME_GARDEN_ID)])])
    const before = world.writer.current()
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().gardens).toEqual(before.gardens)
    expect(reopened.current().stations[0]!.sessions.map(({ id, gardenId }) => [id, gardenId])).toEqual([["sess-a", inner.id], ["sess-b", HOME_GARDEN_ID]])
    await reopened.close()
  })
})

describe("a daemon on a remote machine", () => {
  const REMOTE = "brian@devbox"

  test("plants no garden: the tree lives on the machine Tend is read from", async () => {
    const world = await openWorld()
    const remote = gardensOver(world.writer, runtime.scope("services"), REMOTE)
    await expect(remote.plant({ name: "Here", parent: HOME_GARDEN_ID }, PERSON)).rejects.toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
    await expect(remote.rename({ id: "garden-1", name: "Here" }, PERSON)).rejects.toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
    await expect(remote.remove({ id: "garden-1" }, PERSON)).rejects.toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
    expect(gardenTreeHoldingOf(REMOTE)).toBe("follows-host")
    expect(gardenTreeHoldingOf("local")).toBe("owns")
  })

  test("transplants a session into the garden the host names, which only the host's tree holds", async () => {
    const world = await openWorld()
    const remote = gardensOver(world.writer, runtime.scope("services"), REMOTE)
    await placeSessions(world, [station("workers", [session("sess-a", HOME_GARDEN_ID)])])
    await remote.transplant({ id: "sess-a", gardenId: "garden-on-host" }, PERSON)
    expect(gardenOf(world, "sess-a")).toBe("garden-on-host")
  })

  test("starts a session in the garden the host names, and a restart keeps it", async () => {
    const world = await openWorld()
    await placeSessions(world, [station("workers", [session("sess-a", "garden-on-host")])])
    expect(gardenForSpawn("follows-host", world.writer.current(), { garden: "garden-on-host" })).toBe("garden-on-host")
    expect(gardenForSpawn("follows-host", world.writer.current(), { parent: "sess-a" })).toBe("garden-on-host")
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().stations[0]!.sessions[0]!.gardenId).toBe("garden-on-host")
    await reopened.close()
  })
})

describe("the garden a spawn lands in", () => {
  const document = (gardens: { id: string }[], sessions: SessionRecord[]) => ({
    gardens: gardens.map(({ id }) => ({ id, name: id, parent: { kind: "home" as const }, machine: "local", createdAt: new Date(CREATED).toISOString() })),
    stations: [station("workers", sessions)],
  })

  test("is Home when the spawn names none", () => {
    expect(gardenForSpawn("owns", document([], []), {})).toBe(HOME_GARDEN_ID)
  })

  test("is the garden the spawn names", () => {
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], []), { garden: "g-1" })).toBe("g-1")
  })

  test("is the parent's garden for a spawn with a parent", () => {
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p" })).toBe("g-1")
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p", garden: "g-1" })).toBe("g-1")
  })

  test("refuses a garden the tree does not hold, and a garden other than its parent's", () => {
    expect(() => gardenForSpawn("owns", document([], []), { garden: "g-nowhere" })).toThrow('There is no garden "g-nowhere" to start a session in.')
    expect(() => gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p", garden: HOME_GARDEN_ID }))
      .toThrow('A session started by "sess-p" lands in its garden "g-1", not "home".')
  })
})
