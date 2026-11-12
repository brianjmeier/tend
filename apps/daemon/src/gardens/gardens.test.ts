import { afterEach, beforeEach, describe, expect, test } from "bun:test"

import { gardenOf } from "../../../../packages/gardens/src/snapshot-boards"
import { CORE_SOURCES, STARTER_BOARDS } from "../../../../packages/protocol/src/garden-starter-boards"
import type { Region } from "../../../../packages/protocol/src/garden-template"
import { lockedBoard } from "../../../../packages/protocol/src/garden-board"
import type { TendBoardSnapshot } from "../../../../packages/protocol/src/client"
import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-tree"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot, type SessionRecord, type StationRecord } from "../state/state-document"
import { openStateWriter, type StateWriter } from "../state/state-writer"
import { testIds } from "../test-support/ids"
import { temporaryDirectories } from "../test-support/temporary-directories"
import type { Caller } from "../transport/caller"
import { createGardens, GARDENS_SHUTDOWN_MESSAGE, HOME_ELSEWHERE_MESSAGE, type Gardens } from "./gardens"

const temporary = temporaryDirectories()

let runtime: DaemonRuntime
beforeEach(() => { runtime = createDaemonRuntime() })
afterEach(() => runtime.dispose())

const PERSON: Caller = { kind: "user" }
const WORKERS: Caller = { kind: "station", stationId: "workers" }
const agent = (sessionId: string): Caller => ({ kind: "agent", sessionId })

const CHILD_ROLES: Record<string, string[]> = { workers: ["workers", "reviewers"], reviewers: [] }

const session = (id: string, parentId?: string): SessionRecord => ({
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
  board: lockedBoard(structuredClone(STARTER_BOARDS.garden)),
  ...(parentId === undefined ? {} : { parentId }),
})

const station = (id: string, sessions: SessionRecord[]): StationRecord => ({
  id,
  title: id,
  updatedRevision: 0,
  draw: null,
  view: null,
  conditions: [],
  childRoles: CHILD_ROLES[id] ?? [],
  sessions,
})

const CREATED = Date.UTC(2026, 10, 11, 10, 0)

type World = { directory: string; writer: StateWriter; gardens: Gardens }

const openWriter = (directory: string) =>
  openStateWriter({ now: testClock({ startsAt: CREATED }).now, scope: runtime.scope("writer"), stateDirectory: directory })

const STATION_SOURCES = { "pulls.open": { shape: "list" as const, params: ["repo"] } }

const GARDEN_OPTIONS = (writer: StateWriter) => ({
  scope: runtime.scope("services"),
  writer,
  clock: testClock({ startsAt: CREATED }),
  mintId: testIds(0),
  machineId: "local",
  sources: () => ({ ...STATION_SOURCES, ...CORE_SOURCES }),
  elsewhere: () => false,
})

const gardensOver = (writer: StateWriter, scope = runtime.scope("services"), machineId = "local"): Gardens =>
  createGardens({ ...GARDEN_OPTIONS(writer), scope, machineId })

const openWorld = async (stations: StationRecord[]): Promise<World> => {
  const directory = await temporary.create("tend-gardens-")
  const writer = await openWriter(directory)
  await writer.write((document) => ({ ...document, stations }))
  return { directory, writer, gardens: gardensOver(writer) }
}

const parentOf = (world: World, id: string) =>
  world.writer.current().stations.flatMap((each) => each.sessions).find((each) => each.id === id)?.parentId

const tendiesIn = (world: World) => {
  const tendies = gardenOf(projectSnapshot(world.writer.current()) as TendBoardSnapshot)?.tendies
  if (tendies === undefined) throw new Error("The snapshot carries no gardens.")
  return tendies.map(({ session, parent }) => ({ id: session.id, parent, board: session.board }))
}

const treeOf = (world: World) => tendiesIn(world).map(({ id, parent }) => [id, parent])

const TREE = () => [
  station("workers", [session("lead"), session("child", "lead"), session("grandchild", "child"), session("other")]),
  station("reviewers", [session("reviewer", "lead"), session("loose")]),
]

describe("adopting a Tendy", () => {
  test("the person gives a Tendy a new parent and its whole garden follows; Home takes it back", async () => {
    const world = await openWorld(TREE())
    await world.gardens.adopt({ id: "child", parent: "other" }, PERSON)
    expect(parentOf(world, "child")).toBe("other")
    expect(parentOf(world, "grandchild")).toBe("child")
    expect(treeOf(world)).toEqual([["lead", "home"], ["reviewer", "lead"], ["other", "home"], ["child", "other"], ["grandchild", "child"], ["loose", "home"]])
    await world.gardens.adopt({ id: "child", parent: HOME_GARDEN_ID }, PERSON)
    expect(parentOf(world, "child")).toBeUndefined()
  })

  test("a Tendy is never its own parent, nor adopted from inside its own garden", async () => {
    const world = await openWorld(TREE())
    await expect(world.gardens.adopt({ id: "lead", parent: "lead" }, PERSON)).rejects.toThrow("A Tendy is never its own parent.")
    await expect(world.gardens.adopt({ id: "lead", parent: "grandchild" }, PERSON))
      .rejects.toThrow('"grandchild" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.')
    expect(parentOf(world, "lead")).toBeUndefined()
  })

  test("a parent whose role does not offer the Tendy's role is refused, naming the roles it offers", async () => {
    const world = await openWorld(TREE())
    await expect(world.gardens.adopt({ id: "other", parent: "reviewer" }, PERSON))
      .rejects.toThrow('The role "reviewers" does not offer the role "workers". It offers no roles.')
    await world.gardens.adopt({ id: "loose", parent: "lead" }, PERSON)
    expect(parentOf(world, "loose")).toBe("lead")
  })

  test("an unknown Tendy is refused", async () => {
    const world = await openWorld(TREE())
    await expect(world.gardens.adopt({ id: "gone", parent: "lead" }, PERSON)).rejects.toThrow('The session "gone" is not on the board.')
  })

  test("a role moves only Tendies it holds, under Tendies it holds, naming the role that holds the one it does not", async () => {
    const world = await openWorld(TREE())
    await world.gardens.adopt({ id: "child", parent: "other" }, WORKERS)
    expect(parentOf(world, "child")).toBe("other")
    await expect(world.gardens.adopt({ id: "other", parent: "reviewer" }, WORKERS))
      .rejects.toThrow('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    await expect(world.gardens.adopt({ id: "loose", parent: "lead" }, WORKERS))
      .rejects.toThrow('The role "workers" places a Tendy only under a Tendy it holds; "loose" is not one: it is held by "reviewers".')
    await expect(world.gardens.adopt({ id: "child", parent: "somewhere-else" }, WORKERS))
      .rejects.toThrow('"somewhere-else" is not one: no role on this machine holds it.')
    await world.gardens.adopt({ id: "child", parent: HOME_GARDEN_ID }, WORKERS)
    expect(parentOf(world, "child")).toBeUndefined()
  })

  test("when two refusals apply, an archived parent is named before the role's reach, the role's reach before a loop, and a loop before a role not offered", async () => {
    const world = await openWorld(TREE())
    await world.writer.write((document) => ({ ...document, archived: [{ stationId: "workers", session: session("gone") }] }))
    await expect(world.gardens.adopt({ id: "child", parent: "gone" }, WORKERS))
      .rejects.toThrow('The Tendy "gone" is archived. Restore it first, or move this one under another Tendy.')
    await expect(world.gardens.adopt({ id: "lead", parent: "reviewer" }, WORKERS))
      .rejects.toThrow('The role "workers" places a Tendy only under a Tendy it holds; "reviewer" is not one: it is held by "reviewers".')
    await expect(world.gardens.adopt({ id: "lead", parent: "reviewer" }, PERSON))
      .rejects.toThrow('"reviewer" grows inside the garden of "lead"; a Tendy is never adopted from inside its own garden.')
  })

  test("a stopping daemon adopts nothing", async () => {
    const world = await openWorld(TREE())
    const scope = runtime.scope("services")
    const stopping = gardensOver(world.writer, scope)
    await scope.close()
    await expect(stopping.adopt({ id: "child", parent: "other" }, PERSON)).rejects.toThrow(GARDENS_SHUTDOWN_MESSAGE)
  })

  test("a restart keeps every Tendy's parent and board", async () => {
    const world = await openWorld(TREE())
    await world.gardens.adopt({ id: "child", parent: "other" }, PERSON)
    const before = world.writer.current()
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().stations).toEqual(before.stations)
    await reopened.close()
  })
})

describe("Home's Tendy", () => {
  test("Home starts with none, and only the person sets it", async () => {
    const world = await openWorld(TREE())
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "none" })
    await expect(world.gardens.setHome({ tendy: { kind: "tendy", id: "lead" } }, agent("lead"))).rejects.toThrow("Only the person chooses Home's Tendy.")
    await expect(world.gardens.setHome({ tendy: { kind: "tendy", id: "lead" } }, WORKERS)).rejects.toThrow("Only the person chooses Home's Tendy.")
    await world.gardens.setHome({ tendy: { kind: "tendy", id: "lead" } }, PERSON)
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "tendy", id: "lead" })
    await world.gardens.setHome({ tendy: { kind: "none" } }, PERSON)
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "none" })
    await expect(world.gardens.setHome({ tendy: { kind: "someone" } as never }, PERSON)).rejects.toThrow("Home's Tendy is")
  })

  test("Home's Tendy is one of this machine's Tendies, or one another machine is seen holding", async () => {
    const world = await openWorld(TREE())
    await expect(world.gardens.setHome({ tendy: { kind: "tendy", id: "nobody" } }, PERSON)).rejects.toThrow('There is no Tendy "nobody".')
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "none" })
    const seeing = createGardens({ ...GARDEN_OPTIONS(world.writer), elsewhere: (id) => id === "far" })
    await expect(seeing.setHome({ tendy: { kind: "tendy", id: "nobody" } }, PERSON)).rejects.toThrow('There is no Tendy "nobody".')
    await seeing.setHome({ tendy: { kind: "tendy", id: "far" } }, PERSON)
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "tendy", id: "far" })
  })
})

describe("a garden's board", () => {
  const widget: Region = { id: "widget", title: "Widget", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "tendies", source: { name: "garden.tendies", params: {} } }
  const add = (region: Region) => ({ kind: "add", region })
  const tendy = (sessionId: string) => ({ kind: "tendy", sessionId })
  const AT = new Date(CREATED).toISOString()

  const plantedWorld = async () => ({ world: await openWorld(TREE()), id: "lead" })

  test("Home's board is the one Tend ships, and a Tendy's is its role's starter, each with nothing proposed", async () => {
    const { world, id } = await plantedWorld()
    expect(world.gardens.boards.read({ garden: HOME_GARDEN_ID })).toEqual({ template: STARTER_BOARDS.home!, proposals: [] })
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [] })
    await expect(async () => world.gardens.boards.read({ garden: "g-nowhere" })).toThrow('There is no Tendy "g-nowhere".')
  })

  test("every starter board is valid against the sources core registers", async () => {
    const { parseTemplate } = await import("../../../../packages/protocol/src/garden-template")
    for (const template of Object.values(STARTER_BOARDS)) expect(parseTemplate(template, CORE_SOURCES)).toEqual({ kind: "template", template })
  })

  test("a proposal shows in the read and in the snapshot, beside the template it would change", async () => {
    const { world, id } = await plantedWorld()
    const { id: proposal } = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    const expected = { template: STARTER_BOARDS.garden!, proposals: [{ id: proposal, edit: add(widget), by: { kind: "person" }, at: AT }] }
    expect(world.gardens.boards.read({ garden: id })).toEqual(expected as never)
    expect(tendiesIn(world)[0]!.board).toEqual(expected as never)
    await world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, PERSON)
    expect(projectSnapshot(world.writer.current()).homeGarden.board.proposals.map((each) => each.edit)).toEqual([{ kind: "remove", region: "running" }])
  })

  test("a Tendy proposes for its own garden and the gardens inside it, never for another; Home's Tendy proposes for Home", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("lead"))
    await world.gardens.boards.propose({ garden: "grandchild", edit: add(widget) }, agent("lead"))
    expect(world.gardens.boards.read({ garden: id }).proposals.map((each) => each.by)).toEqual([tendy("lead")] as never)
    await expect(world.gardens.boards.propose({ garden: "other", edit: add(widget) }, agent("lead"))).rejects.toThrow("A Tendy tends only its own garden and the gardens inside it.")
    await expect(world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, agent("lead"))).rejects.toThrow("A Tendy tends only its own garden and the gardens inside it.")
    await world.gardens.setHome({ tendy: { kind: "tendy", id: "lead" } }, PERSON)
    await world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, agent("lead"))
    expect(world.gardens.boards.read({ garden: HOME_GARDEN_ID }).proposals.map((each) => each.by)).toEqual([tendy("lead")] as never)
  })

  test("a role proposes for the gardens of the Tendies it holds and no others", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, WORKERS)
    expect(world.gardens.boards.read({ garden: id }).proposals.map((each) => each.by)).toEqual([{ kind: "role", role: "workers" }] as never)
    await expect(world.gardens.boards.propose({ garden: "reviewer", edit: add(widget) }, WORKERS)).rejects.toThrow("A role tends only the gardens of the Tendies it holds.")
    await expect(world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: add(widget) }, WORKERS)).rejects.toThrow("A role tends only the gardens of the Tendies it holds.")
  })

  test("dropping takes one proposal away: the person drops any, a Tendy or a role only its own", async () => {
    const { world, id } = await plantedWorld()
    const mine = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("lead"))
    const theirs = await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "conversation" } }, WORKERS)
    await expect(world.gardens.boards.drop({ garden: id, proposal: theirs.id }, agent("lead"))).rejects.toThrow("A proposal is dropped by the person or whoever made it.")
    await expect(world.gardens.boards.drop({ garden: id, proposal: mine.id }, WORKERS)).rejects.toThrow("A proposal is dropped by the person or whoever made it.")
    await world.gardens.boards.drop({ garden: id, proposal: mine.id }, agent("lead"))
    expect(world.gardens.boards.read({ garden: id }).proposals.map((each) => each.id)).toEqual([theirs.id])
    await world.gardens.boards.drop({ garden: id, proposal: theirs.id }, PERSON)
    expect(world.gardens.boards.read({ garden: id }).proposals).toEqual([])
    await expect(world.gardens.boards.drop({ garden: id, proposal: "proposal-gone" }, PERSON)).rejects.toThrow('There is no proposal "proposal-gone". The board holds no proposals.')
  })

  test("discarding drops every proposal and leaves the template as it was", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "conversation" } }, agent("lead"))
    await world.gardens.boards.discard({ garden: id }, PERSON)
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [] })
  })

  test("locking applies the proposals in order, writes the template and clears them", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "move", region: "widget", area: { column: 7, row: 5, columns: 6, rows: 1 } } }, agent("lead"))
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "conversation" } }, PERSON)
    await world.gardens.boards.lock({ garden: id }, PERSON)
    const board = world.gardens.boards.read({ garden: id })
    expect(board.proposals).toEqual([])
    expect(board.template.regions.map((region) => [region.id, region.area.column])).toEqual([["tendy", 1], ["asks", 1], ["tendies", 5], ["widget", 7]])
  })

  test("only the person locks or discards: locking is a press", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("lead"))
    await expect(world.gardens.boards.lock({ garden: id }, agent("lead"))).rejects.toThrow("Only the person locks a board.")
    await expect(world.gardens.boards.discard({ garden: id }, agent("lead"))).rejects.toThrow("Only the person discards a board's proposals.")
    await expect(world.gardens.boards.lock({ garden: id }, WORKERS)).rejects.toThrow("Only the person locks a board.")
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(1)
  })

  test("a proposal that would not apply is refused, naming the regions: one that is gone, one it would overlap", async () => {
    const { world, id } = await plantedWorld()
    await expect(world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "sidebar" } }, PERSON))
      .rejects.toThrow('The proposal does not apply: There is no region "sidebar". The regions are: tendy, asks, tendies, conversation.')
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, area: { column: 1, row: 1, columns: 2, rows: 1 } }) }, PERSON))
      .rejects.toThrow('The proposal does not apply: Regions "tendy" and "widget" overlap.')
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "conversation" } }, PERSON)
    await expect(world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "conversation" } }, PERSON))
      .rejects.toThrow('The proposal does not apply: There is no region "conversation".')
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(1)
  })

  test("a proposal left stale by a dropped one is reported at lock, by name, and nothing is written", async () => {
    const { world, id } = await plantedWorld()
    const added = await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    const moved = await world.gardens.boards.propose({ garden: id, edit: { kind: "move", region: "widget", area: { column: 7, row: 5, columns: 6, rows: 1 } } }, PERSON)
    await world.gardens.boards.drop({ garden: id, proposal: added.id }, PERSON)
    await expect(world.gardens.boards.lock({ garden: id }, PERSON))
      .rejects.toThrow(`The proposal "${moved.id}" no longer applies: There is no region "widget". The regions are: tendy, asks, tendies, conversation. Drop it, then lock.`)
    expect(world.gardens.boards.read({ garden: id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [expect.objectContaining({ id: moved.id })] } as never)
  })

  test("an unknown component or source is refused with the list of valid ones, stations' sources among them", async () => {
    const { world, id } = await plantedWorld()
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "sidebar" } as unknown as Region) }, PERSON))
      .rejects.toThrow('"sidebar" is not a component. The components are: always-running, bound-list, canvas, conversation, drawn, needs-you, tendies, tendies-started, tendy-header.')
    await expect(world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "bound-list", source: { name: "github.pulls", params: {} } }) }, PERSON))
      .rejects.toThrow('"github.pulls" is not a source. The sources are: garden.asks, garden.canvas, garden.conversation, garden.drawing, garden.running, garden.tendies, garden.tendy, pulls.open.')
    await world.gardens.boards.propose({ garden: id, edit: add({ ...widget, component: "bound-list", source: { name: "pulls.open", params: { repo: "acme/billing" } } }) }, PERSON)
  })

  const moveWidget = (column: number) => ({ kind: "move", region: "widget", area: { ...widget.area, column } })

  const fullBoard = async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, agent("lead"))
    for (const index of Array.from({ length: 23 }, (_, each) => each)) {
      await world.gardens.boards.propose({ garden: id, edit: moveWidget(index % 2 === 0 ? 7 : 1) }, agent("lead"))
    }
    return { world, id }
  }

  test("a board holds 24 waiting proposals, and the next is refused until some are dropped or locked", async () => {
    const { world, id } = await fullBoard()
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(24)
    await expect(world.gardens.boards.propose({ garden: id, edit: moveWidget(1) }, agent("lead")))
      .rejects.toThrow("The board already holds 24 waiting proposals, the most it takes. Drop or lock some first.")
    expect(world.gardens.boards.read({ garden: id }).proposals).toHaveLength(24)
  })

  test("a board at the proposal limit still drops, discards and locks", async () => {
    const { world, id } = await fullBoard()
    const last = world.gardens.boards.read({ garden: id }).proposals.at(-1)!
    await world.gardens.boards.drop({ garden: id, proposal: last.id }, agent("lead"))
    await world.gardens.boards.propose({ garden: id, edit: moveWidget(7) }, agent("lead"))
    await world.gardens.boards.lock({ garden: id }, PERSON)
    expect(world.gardens.boards.read({ garden: id }).template.regions.find((region) => region.id === "widget")!.area.column).toBe(7)
    const again = await fullBoard()
    await again.world.gardens.boards.discard({ garden: again.id }, PERSON)
    expect(again.world.gardens.boards.read({ garden: again.id })).toEqual({ template: STARTER_BOARDS.garden!, proposals: [] })
  })

  test("a locked region whose station's source is gone leaves the rest of the board editable", async () => {
    const { world, id } = await plantedWorld()
    const pulls: Region = { ...widget, id: "pulls", area: { ...widget.area, row: 6 }, component: "bound-list", source: { name: "pulls.open", params: { repo: "acme/billing" } } }
    await world.gardens.boards.propose({ garden: id, edit: add(pulls) }, PERSON)
    await world.gardens.boards.lock({ garden: id }, PERSON)
    const stopped = createGardens({ ...GARDEN_OPTIONS(world.writer), mintId: testIds(100), sources: () => CORE_SOURCES })
    await stopped.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await stopped.boards.propose({ garden: id, edit: moveWidget(7) }, PERSON)
    await stopped.boards.lock({ garden: id }, PERSON)
    expect(stopped.boards.read({ garden: id }).template.regions.map((region) => [region.id, region.area.column])).toEqual([["tendy", 1], ["asks", 1], ["tendies", 5], ["conversation", 1], ["pulls", 1], ["widget", 7]])
    await expect(stopped.boards.propose({ garden: id, edit: add({ ...pulls, id: "more", area: { ...widget.area, row: 7 } }) }, PERSON))
      .rejects.toThrow('The proposal does not apply: Region "more": "pulls.open" is not a source. The sources are: garden.asks, garden.canvas, garden.conversation, garden.drawing, garden.running, garden.tendies, garden.tendy.')
  })

  test("a restart keeps the template and the proposals", async () => {
    const { world, id } = await plantedWorld()
    await world.gardens.boards.propose({ garden: id, edit: add(widget) }, PERSON)
    await world.gardens.boards.lock({ garden: id }, PERSON)
    await world.gardens.boards.propose({ garden: id, edit: { kind: "remove", region: "widget" } }, agent("lead"))
    await world.gardens.boards.propose({ garden: HOME_GARDEN_ID, edit: { kind: "remove", region: "running" } }, PERSON)
    const before = world.writer.current()
    await world.writer.close()
    const reopened = await openWriter(world.directory)
    expect(reopened.current().stations).toEqual(before.stations)
    expect(reopened.current().homeGarden).toEqual(before.homeGarden)
    expect(reopened.current().stations[0]!.sessions[0]!.board.template.regions.map((region) => region.id)).toContain("widget")
    await reopened.close()
  })

  test("a daemon on a remote machine holds no Home board, and tends its own Tendies' boards", async () => {
    const world = await openWorld(TREE())
    const remote = gardensOver(world.writer, runtime.scope("services"), "brian@devbox")
    await expect(remote.boards.propose({ garden: HOME_GARDEN_ID, edit: add(widget) }, PERSON)).rejects.toThrow(HOME_ELSEWHERE_MESSAGE)
    expect(() => remote.boards.read({ garden: HOME_GARDEN_ID })).toThrow(HOME_ELSEWHERE_MESSAGE)
    await expect(remote.setHome({ tendy: { kind: "none" } }, PERSON)).rejects.toThrow(HOME_ELSEWHERE_MESSAGE)
    await remote.boards.propose({ garden: "lead", edit: add(widget) }, agent("lead"))
    expect(remote.boards.read({ garden: "lead" }).proposals).toHaveLength(1)
  })
})
