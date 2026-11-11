import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import type { Region } from "../../../../packages/gardens/src/template"
import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-tree"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type SessionRecord, type StationRecord } from "../state/state-document"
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
import { CORE_SOURCES } from "./garden-sources"
import { STARTER_BOARDS } from "./starter-boards"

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

const STATION_SOURCES = { "pulls.open": { shape: "list" as const, params: ["repo"] } }

const gardensOver = (writer: StateWriter, scope = runtime.scope("services"), machineId = "local"): Gardens =>
  createGardens({ scope, writer, clock: testClock({ startsAt: CREATED }), mintId: testIds(0), machineId, sources: () => ({ ...STATION_SOURCES, ...CORE_SOURCES }) })

const ROLES = ["workers", "reviewers"]

const plantInput = (name: string, parent: string, roles: readonly string[] = ROLES) => ({ name, parent, starter: "garden", roles })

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
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
    expect(world.writer.current().gardens).toEqual([
      {
        id, name: "Reviews", parent: { kind: "home" }, machine: "local", createdAt: new Date(CREATED).toISOString(),
        board: { template: STARTER_BOARDS.garden!, proposals: [] }, roles: ROLES,
      },
    ])
  })

  test("a garden grows inside a planted garden", async () => {
    const world = await openWorld()
    const reviews = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
    const nested = await world.gardens.plant(plantInput("Hard ones", reviews.id), PERSON)
    expect(gardenIdsOf(world)).toEqual([
      { id: reviews.id, name: "Reviews", parent: { kind: "home" } },
      { id: nested.id, name: "Hard ones", parent: { kind: "garden", id: reviews.id } },
    ])
  })

  test.each([
    ["a parent the tree does not hold", plantInput("Lost", "g-nowhere"), 'There is no garden "g-nowhere" to plant in.'],
    ["a name with space around it", plantInput(" Reviews", HOME_GARDEN_ID), "A garden's name is words with no space around them."],
    ["a name of two lines", plantInput("One\ntwo", HOME_GARDEN_ID), "A garden's name is one line."],
    ["a starter board Tend does not ship", { ...plantInput("Odd", HOME_GARDEN_ID), starter: "fancy" }, 'There is no starter board "fancy". The starters are: home, garden, blank.'],
    ["a role named twice", plantInput("Twice", HOME_GARDEN_ID, ["workers", "workers"]), 'The role "workers" is named twice.'],
  ])("planting is refused for %s", async (_, input, words) => {
    const world = await openWorld()
    await expect(world.gardens.plant(input, PERSON)).rejects.toThrow(words)
    expect(world.writer.current().gardens).toEqual([])
  })

  test("an agent plants inside its own garden and nowhere else", async () => {
    const world = await openWorld()
    const mine = await world.gardens.plant(plantInput("Mine", HOME_GARDEN_ID), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", mine.id)])])
    const planted = await world.gardens.plant(plantInput("Scratch", mine.id), agent("sess-a"))
    expect(gardenIdsOf(world).at(-1)).toEqual({ id: planted.id, name: "Scratch", parent: { kind: "garden", id: mine.id } })
    await expect(world.gardens.plant(plantInput("Elsewhere", HOME_GARDEN_ID), agent("sess-a")))
      .rejects.toThrow("An agent plants only inside its own garden.")
  })

  test("renaming keeps the garden where it grows; Home keeps its name", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
    await world.gardens.rename({ id, name: "Hard reviews" }, PERSON)
    expect(gardenIdsOf(world)).toEqual([{ id, name: "Hard reviews", parent: { kind: "home" } }])
    await expect(world.gardens.rename({ id: HOME_GARDEN_ID, name: "Root" }, PERSON)).rejects.toThrow("Home keeps its name.")
    await expect(world.gardens.rename({ id: "g-nowhere", name: "X" }, PERSON)).rejects.toThrow('There is no garden "g-nowhere".')
    await expect(world.gardens.rename({ id, name: "" }, PERSON)).rejects.toThrow("A garden's name is words with no space around them.")
  })

  test("an agent renames its own garden and the gardens inside it, not a garden beside it", async () => {
    const world = await openWorld()
    const mine = await world.gardens.plant(plantInput("Mine", HOME_GARDEN_ID), PERSON)
    const beside = await world.gardens.plant(plantInput("Beside", HOME_GARDEN_ID), PERSON)
    const inside = await world.gardens.plant(plantInput("Inside", mine.id), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", mine.id)])])
    await world.gardens.rename({ id: inside.id, name: "Inner" }, agent("sess-a"))
    await world.gardens.rename({ id: mine.id, name: "Own" }, agent("sess-a"))
    await expect(world.gardens.rename({ id: beside.id, name: "Taken" }, agent("sess-a")))
      .rejects.toThrow("An agent tends only its own garden and the gardens inside it.")
    expect(gardenIdsOf(world).map(({ name }) => name)).toEqual(["Own", "Beside", "Inner"])
  })

  test("removing is refused for Home, for a garden holding a garden, and for a garden holding a session", async () => {
    const world = await openWorld()
    const outer = await world.gardens.plant(plantInput("Outer", HOME_GARDEN_ID), PERSON)
    const inner = await world.gardens.plant(plantInput("Inner", outer.id), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", inner.id)])])
    await expect(world.gardens.remove({ id: HOME_GARDEN_ID }, PERSON)).rejects.toThrow("Home is the root garden; it is never removed.")
    await expect(world.gardens.remove({ id: outer.id }, PERSON)).rejects.toThrow('The garden "Outer" still holds gardens; remove them first.')
    await expect(world.gardens.remove({ id: inner.id }, PERSON)).rejects.toThrow('The garden "Inner" still holds sessions; transplant or archive them first.')
    expect(gardenIdsOf(world).map(({ name }) => name)).toEqual(["Outer", "Inner"])
  })

  test("removing an empty garden takes it from the tree, and a session archived in it is kept in Home", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Done", HOME_GARDEN_ID), PERSON)
    await world.writer.write((document) => ({ ...document, archived: [{ stationId: "workers", session: session("sess-old", id) }] }))
    await world.gardens.remove({ id }, PERSON)
    expect(world.writer.current().gardens).toEqual([])
    expect(world.writer.current().archived.map((entry) => entry.session.gardenId)).toEqual([HOME_GARDEN_ID])
  })

  test("transplanting moves a session to another garden and keeps its station", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", HOME_GARDEN_ID)])])
    await world.gardens.transplant({ id: "sess-a", gardenId: id }, PERSON)
    expect(gardenOf(world, "sess-a")).toBe(id)
    expect(world.writer.current().stations[0]!.sessions.map((each) => each.id)).toEqual(["sess-a"])
  })

  test("only the person transplants, only a session that stands, only into a garden the tree holds", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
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
    await expect(stopping.plant(plantInput("Late", HOME_GARDEN_ID), PERSON)).rejects.toThrow(GARDENS_SHUTDOWN_MESSAGE)
  })

  test("a restart keeps the tree and every session's garden", async () => {
    const world = await openWorld()
    const outer = await world.gardens.plant(plantInput("Outer", HOME_GARDEN_ID), PERSON)
    const inner = await world.gardens.plant(plantInput("Inner", outer.id), PERSON)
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
    await expect(remote.plant(plantInput("Here", HOME_GARDEN_ID), PERSON)).rejects.toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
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
    expect(gardenForSpawn("follows-host", world.writer.current(), { garden: "garden-on-host" }, "workers")).toBe("garden-on-host")
    expect(gardenForSpawn("follows-host", world.writer.current(), { parent: "sess-a" }, "workers")).toBe("garden-on-host")
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().stations[0]!.sessions[0]!.gardenId).toBe("garden-on-host")
    await reopened.close()
  })
})

describe("the garden a spawn lands in", () => {
  const document = (gardens: { id: string }[], sessions: SessionRecord[]) => ({
    gardens: gardens.map(({ id }) => ({
      id, name: id, parent: { kind: "home" as const }, machine: "local", createdAt: new Date(CREATED).toISOString(),
      board: { template: STARTER_BOARDS.blank!, proposals: [] }, roles: ["workers"],
    })),
    stations: [station("workers", sessions)],
  })

  test("is Home when the spawn names none", () => {
    expect(gardenForSpawn("owns", document([], []), {}, "workers")).toBe(HOME_GARDEN_ID)
  })

  test("is the garden the spawn names", () => {
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], []), { garden: "g-1" }, "workers")).toBe("g-1")
  })

  test("is the parent's garden for a spawn with a parent", () => {
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p" }, "workers")).toBe("g-1")
    expect(gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p", garden: "g-1" }, "workers")).toBe("g-1")
  })

  test("refuses a garden the tree does not hold, and a garden other than its parent's", () => {
    expect(() => gardenForSpawn("owns", document([], []), { garden: "g-nowhere" }, "workers")).toThrow('There is no garden "g-nowhere" to start a session in.')
    expect(() => gardenForSpawn("owns", document([{ id: "g-1" }], [session("sess-p", "g-1")]), { parent: "sess-p", garden: HOME_GARDEN_ID }, "workers"))
      .toThrow('A session started by "sess-p" lands in its garden "g-1", not "home".')
  })
})

describe("the roles a garden offers", () => {
  const document = (roles: string[]) => ({
    gardens: [{ id: "g-1", name: "Reviews", parent: { kind: "home" as const }, machine: "local", createdAt: new Date(CREATED).toISOString(), board: { template: STARTER_BOARDS.blank!, proposals: [] }, roles }],
    stations: [station("workers", [session("sess-p", "g-1")])],
  })

  test("a spawn in a role the garden offers lands; one in a role it does not is refused naming the roles it does", () => {
    expect(gardenForSpawn("owns", document(["workers", "reviewers"]), { garden: "g-1" }, "reviewers")).toBe("g-1")
    expect(() => gardenForSpawn("owns", document(["workers", "reviewers"]), { garden: "g-1" }, "planners"))
      .toThrow('The garden "Reviews" does not offer the role "planners". It offers: workers, reviewers.')
    expect(() => gardenForSpawn("owns", document([]), { garden: "g-1" }, "planners")).toThrow('The garden "Reviews" does not offer the role "planners". It offers no roles.')
  })

  test("Home offers every role", () => {
    expect(gardenForSpawn("owns", document([]), {}, "anything-at-all")).toBe(HOME_GARDEN_ID)
  })

  test("a child takes any role its parent's garden offers", () => {
    expect(gardenForSpawn("owns", document(["workers", "reviewers"]), { parent: "sess-p" }, "reviewers")).toBe("g-1")
    expect(() => gardenForSpawn("owns", document(["workers"]), { parent: "sess-p" }, "reviewers")).toThrow('The garden "Reviews" does not offer the role "reviewers".')
  })

  test("transplanting into a garden that does not offer the session's role is refused, and it stays", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID, ["reviewers"]), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", HOME_GARDEN_ID)])])
    await expect(world.gardens.transplant({ id: "sess-a", gardenId: id }, PERSON)).rejects.toThrow('The garden "Reviews" does not offer the role "workers". It offers: reviewers.')
    expect(gardenOf(world, "sess-a")).toBe(HOME_GARDEN_ID)
  })

  test("an agent plants a garden offering only roles its own garden offers", async () => {
    const world = await openWorld()
    const mine = await world.gardens.plant(plantInput("Mine", HOME_GARDEN_ID, ["workers"]), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", mine.id)])])
    await world.gardens.plant(plantInput("Small", mine.id, ["workers"]), agent("sess-a"))
    await expect(world.gardens.plant(plantInput("Wide", mine.id, ["workers", "reviewers"]), agent("sess-a")))
      .rejects.toThrow("An agent plants a garden offering only roles its own garden offers; not reviewers.")
  })

  test("only the person sets a garden's roles; Home's are every role; a role a Tendy there holds stays", async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID, ["workers"]), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", id)])])
    await world.gardens.setRoles({ id, roles: ["workers", "reviewers"] }, PERSON)
    expect(world.writer.current().gardens[0]!.roles).toEqual(["workers", "reviewers"])
    expect(projectSnapshot(world.writer.current()).gardens[0]!.roles).toEqual(["workers", "reviewers"])
    await expect(world.gardens.setRoles({ id, roles: [] }, agent("sess-a"))).rejects.toThrow("Only the person sets the roles a garden offers.")
    await expect(world.gardens.setRoles({ id: HOME_GARDEN_ID, roles: [] }, PERSON)).rejects.toThrow("Home offers every role.")
    await expect(world.gardens.setRoles({ id, roles: ["reviewers"] }, PERSON)).rejects.toThrow('The garden "Reviews" still holds Tendies in workers; move them first.')
  })
})

describe("a garden's board", () => {
  const widget: Region = { id: "widget", title: "Widget", area: { column: 1, row: 4, columns: 6, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
  const add = (region: Region) => ({ kind: "add", region })
  const tendy = (sessionId: string) => ({ kind: "tendy", sessionId })
  const AT = new Date(CREATED).toISOString()

  const plantedWorld = async () => {
    const world = await openWorld()
    const { id } = await world.gardens.plant(plantInput("Reviews", HOME_GARDEN_ID), PERSON)
    await placeSessions(world, [station("workers", [session("sess-a", id), session("sess-b", id), session("sess-home", HOME_GARDEN_ID)])])
    return { world, id }
  }

  test("Home's board is the one Tend ships, and a planted garden's is its starter, each with nothing proposed", async () => {
    const { world, id } = await plantedWorld()
    expect(world.gardens.boards.read({ garden: HOME_GARDEN_ID })).toEqual({ template: STARTER_BOARDS.home!, proposals: [] })
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [] })
    await expect(async () => world.gardens.boards.read({ garden: "g-nowhere" })).toThrow('There is no garden "g-nowhere".')
  })

  test("every starter board is valid against the sources core registers", async () => {
    const { parseTemplate } = await import("../../../../packages/gardens/src/template")
    for (const template of Object.values(STARTER_BOARDS)) expect(parseTemplate(template, CORE_SOURCES)).toEqual({ kind: "template", template })
  })

  test("a proposal shows in the read and in the snapshot, beside the template it would change", async () => {
    const { world, id } = await plantedWorld()
    const { id: proposal } = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    const expected = { template: STARTER_BOARDS.garden!, proposals: [{ id: proposal, edit: add(widget), by: { kind: "person" }, at: AT }] }
    expect(world.gardens.boards.read({ garden: id })).toEqual(expected as never)
    expect(projectSnapshot(world.writer.current()).gardens[0]!.board).toEqual(expected as never)
    await world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, PERSON)
    expect(projectSnapshot(world.writer.current()).homeGarden.board.proposals.map((each) => each.edit)).toEqual([{ kind: "remove", region: "running" }])
  })

  test("a Tendy proposes for its own garden and the gardens inside it, never for another; a station never proposes", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("sess-a"))
    expect(world.gardens.boards.read({ garden: id }).proposals.map((each) => each.by)).toEqual([tendy("sess-a")] as never)
    await expect(world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: add(widget) }, agent("sess-a"))).rejects.toThrow("An agent tends only its own garden and the gardens inside it.")
    await expect(world.gardens.boards.propose({ garden: id, edit: add(widget) }, WORKERS)).rejects.toThrow("A board change is proposed by the person or a Tendy.")
  })

  test("dropping takes one proposal away: the person drops any, a Tendy only its own", async () => {
    const { world, id } = await plantedWorld()
    const mine = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("sess-a"))
    const theirs = await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "gardens" } }, agent("sess-b"))
    await expect(world.gardens.boards.drop({ garden: id, proposal: theirs.id }, agent("sess-a"))).rejects.toThrow("A proposal is dropped by the person or the Tendy that made it.")
    await world.gardens.boards.drop({ garden: id, proposal: mine.id }, agent("sess-a"))
    expect(world.gardens.boards.read({ garden: id }).proposals.map((each) => each.id)).toEqual([theirs.id])
    await world.gardens.boards.drop({ garden: id, proposal: theirs.id }, PERSON)
    expect(world.gardens.boards.read({ garden: id }).proposals).toEqual([])
    await expect(world.gardens.boards.drop({ garden: id, proposal: "proposal-gone" }, PERSON)).rejects.toThrow('There is no proposal "proposal-gone". The board holds no proposals.')
  })

  test("discarding drops every proposal and leaves the template as it was", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "gardens" } }, agent("sess-a"))
    await world.gardens.boards.discard({ garden: id }, PERSON)
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [] })
  })

  test("locking applies the proposals in order, writes the template and clears them", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "move", region: "widget", area: { column: 7, row: 4, columns: 6, rows: 1 } } }, agent("sess-a"))
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "gardens" } }, PERSON)
    await world.gardens.boards.lock({ garden: id }, PERSON)
    const board = world.gardens.boards.read({ garden: id })
    expect(board.proposals).toEqual([])
    expect(board.template.regions.map((region) => [region.id, region.area.column])).toEqual([["tendy", 1], ["tendies", 5], ["asks", 1], ["widget", 7]])
  })

  test("only the person locks or discards: locking is a press", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("sess-a"))
    await expect(world.gardens.boards.lock({ garden: id }, agent("sess-a"))).rejects.toThrow("Only the person locks a board.")
    await expect(world.gardens.boards.discard({ garden: id }, agent("sess-a"))).rejects.toThrow("Only the person discards a board's proposals.")
    await expect(world.gardens.boards.lock({ garden: id }, WORKERS)).rejects.toThrow("Only the person locks a board.")
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(1)
  })

  test("a proposal that would not apply is refused, naming the regions: one that is gone, one it would overlap", async () => {
    const { world, id } = await plantedWorld()
    await expect(world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "sidebar" } }, PERSON))
      .rejects.toThrow('The proposal does not apply: There is no region "sidebar". The regions are: tendy, tendies, asks, gardens.')
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, area: { column: 1, row: 1, columns: 2, rows: 1 } }) }, PERSON))
      .rejects.toThrow('The proposal does not apply: Regions "tendy" and "widget" overlap.')
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "gardens" } }, PERSON)
    await expect(world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "gardens" } }, PERSON))
      .rejects.toThrow('The proposal does not apply: There is no region "gardens".')
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(1)
  })

  test("a proposal left stale by a dropped one is reported at lock, by name, and nothing is written", async () => {
    const { world, id } = await plantedWorld()
    const added = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    const moved = await world.gardens.boards.propose({ garden: id, edit: { kind: "move", region: "widget", area: { column: 7, row: 4, columns: 6, rows: 1 } } }, PERSON)
    await world.gardens.boards.drop({ garden: id, proposal: added.id }, PERSON)
    await expect(world.gardens.boards.lock({ garden: id }, PERSON))
      .rejects.toThrow(`The proposal "${moved.id}" no longer applies: There is no region "widget". The regions are: tendy, tendies, asks, gardens. Drop it, then lock.`)
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [expect.objectContaining({ id: moved.id })] } as never)
  })

  test("an unknown component or source is refused with the list of valid ones, stations' sources among them", async () => {
    const { world, id } = await plantedWorld()
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "sidebar" } as unknown as Region) }, PERSON))
      .rejects.toThrow('"sidebar" is not a component. The components are: always-running, bound-list, drawn, gardens, needs-you, tendies, tendies-started, tendy-header.')
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "bound-list", source: { name: "github.pulls", params: {} } }) }, PERSON))
      .rejects.toThrow('"github.pulls" is not a source. The sources are: garden.asks, garden.drawing, garden.gardens, garden.running, garden.tendies, garden.tendy, pulls.open.')
    await world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "bound-list", source: { name: "pulls.open", params: { repo: "acme/billing" } } }) }, PERSON)
  })

  test("a restart keeps the template and the proposals", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.lock({ garden: id }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "widget" } }, agent("sess-a"))
    await world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, PERSON)
    const before = world.writer.current()
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().gardens).toEqual(before.gardens)
    expect(reopened.current().homeGarden).toEqual(before.homeGarden)
    expect(reopened.current().gardens[0]!.board.template.regions.map((region) => region.id)).toContain("widget")
    await reopened.close()
  })

  test("a daemon on a remote machine holds no boards", async () => {
    const world = await openWorld()
    const remote = gardensOver(world.writer, runtime.scope("services"), "brian@devbox")
    await expect(remote.boards.propose({ garden: HOME_GARDEN_ID, edit: add(widget) }, PERSON)).rejects.toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
    expect(() => remote.boards.read({ garden: HOME_GARDEN_ID })).toThrow(GARDENS_FOLLOW_HOST_MESSAGE)
  })
})
