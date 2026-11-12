import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { gardenOf } from "../../../../packages/gardens/src/snapshot-boards"
import { STARTER_BOARDS } from "../../../../packages/protocol/src/garden-starter-boards"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import type { TendBoardSnapshot } from "../../../../packages/protocol/src/client"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import { projectSnapshot } from "../state/state-document"
import type { StateWriter } from "../state/state-writer"
import { bootTestHosting, serveTestDaemon } from "../test-support/test-daemon"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const stationSource = (id: string, starterBoard: string, childRoles: readonly string[]): string => `
import { defineStation, local, type Terminal } from "tend"

let spawned = 0
const terminal: Terminal = {
  id: "garden-fixture",
  spawn: () => ({ result: Promise.resolve("terminal-" + (spawned += 1)), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fixture"] }),
}

export default defineStation({
  id: ${JSON.stringify(id)},
  title: ${JSON.stringify(id)},
  starterBoard: ${JSON.stringify(starterBoard)},
  childRoles: ${JSON.stringify(childRoles)},
  machine: local({ terminal }),
  sources: { open: { shape: "list", params: ["repo"] } },
  sessionCapabilities: { forSession: () => [{ resources: ["@action"], operations: ["actions.${id}.sprout"] }] },
  actions: {
    sprout: {
      description: "Start a Tendy under the one that asks.",
      input: { displayName: "string" },
      run: async (tend, input: { displayName: string }, ctx) => {
        if (ctx.caller.kind !== "agent") throw new Error("Only a Tendy sprouts another.")
        return tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "fixture" }, parent: ctx.caller.sessionId })
      },
    },
    "sprout-under": {
      description: "Start a Tendy under the parent named.",
      input: { displayName: "string", parent: "string" },
      run: async (tend, input: { displayName: string; parent: string }) =>
        tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "fixture" }, parent: input.parent }),
    },
    adopt: {
      description: "Give a Tendy a new parent.",
      input: { id: "string", parent: "string" },
      run: async (tend, input: { id: string; parent: string }) => { await tend.sessions.adopt(input); return {} },
    },
    propose: {
      description: "Propose taking the asks off a Tendy's board.",
      input: { garden: "string" },
      run: async (tend, input: { garden: string }) => tend.gardens.board.propose({ garden: input.garden, edit: { kind: "remove", region: "asks" } }),
    },
  },
})
`

type World = {
  readonly writer: StateWriter
  rpc(name: string, input: object, token?: string): Promise<{ status: number; body: unknown }>
  expectOk(name: string, input: object, token?: string): Promise<unknown>
  sessionOf(id: string): { token: string; parentId?: string; stationId: string }
  tree(): (string | readonly string[])[][]
  stop(id: string): Promise<void>
  start(id: string): Promise<void>
}

const runtimes: DaemonRuntime[] = []
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const ROLES: Record<string, { starterBoard: string; childRoles: readonly string[] }> = {
  nursery: { starterBoard: "garden", childRoles: ["nursery", "elsewhere"] },
  elsewhere: { starterBoard: "blank", childRoles: [] },
}

const openWorld = async (): Promise<World> => {
  const root = await temporary.create("tend-gardens-hosting-")
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const stationsRoot = join(root, "stations")
  const plant = async (id: string) => {
    const role = ROLES[id]!
    await mkdir(join(stationsRoot, id), { recursive: true })
    await writeFile(join(stationsRoot, id, "tend.station.ts"), stationSource(id, role.starterBoard, role.childRoles))
  }
  for (const id of Object.keys(ROLES)) await plant(id)
  const socketPath = join(root, "tend.sock")
  const world = await bootTestHosting({ runtime, stationsRoot, stateDirectory: join(root, "state"), socketPath })
  await serveTestDaemon(runtime, world, socketPath)
  await world.host.tick()
  const rpc = async (name: string, input: object, token?: string) => {
    const response = await fetch(`http://tend.local/v1/rpc/${name}`, {
      unix: socketPath, method: "POST",
      headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) },
      body: JSON.stringify(input), signal: AbortSignal.timeout(5_000),
    })
    return { status: response.status, body: await response.json() as unknown }
  }
  const expectOk = async (name: string, input: object, token?: string) => {
    const answer = await rpc(name, input, token)
    if (answer.status !== 200) throw new Error(`${name} answered ${answer.status}: ${JSON.stringify(answer.body)}`)
    return answer.body
  }
  const sessionOf = (id: string) => {
    const station = world.writer.current().stations.find((candidate) => candidate.sessions.some((session) => session.id === id))
    const session = station?.sessions.find((candidate) => candidate.id === id)
    if (station === undefined || session === undefined) throw new Error(`No session "${id}" stands.`)
    return { token: session.token, stationId: station.id, ...(session.parentId === undefined ? {} : { parentId: session.parentId }) }
  }
  const tree = () => {
    const tendies = gardenOf(projectSnapshot(world.writer.current()) as TendBoardSnapshot)?.tendies
    if (tendies === undefined) throw new Error("The snapshot carries no gardens.")
    return tendies.map(({ session, parent, station }) => [session.id, parent, station.childRoles])
  }
  const stop = async (id: string) => {
    await rm(join(stationsRoot, id), { recursive: true })
    await world.host.tick()
  }
  const start = async (id: string) => {
    await plant(id)
    await world.host.tick()
  }
  return { writer: world.writer, rpc, expectOk, sessionOf, tree, stop, start }
}

const refusalOf = async (answer: Promise<{ status: number; body: unknown }>): Promise<string> => {
  const { status, body } = await answer
  expect(status).not.toBe(200)
  return (body as { error: { message: string } }).error.message
}

const spawn = async (world: World, input: object): Promise<string> =>
  ((await world.expectOk("sessions.spawn", { stationId: "nursery", displayName: "Tendy", launch: { executable: "fixture" }, ...input })) as { id: string }).id

const act = async (world: World, action: string, input: object, token?: string): Promise<unknown> =>
  world.expectOk(`actions.nursery.${action}`, { ...input, invocationId: `${action}-${JSON.stringify(input)}` }, token)

const sessionCount = (world: World) => world.writer.current().stations.flatMap((station) => station.sessions).length

describe("a Tendy's garden", () => {
  test("a Tendy started with no parent is in Home, with its role's starter board and the roles it offers", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const loose = await spawn(world, { stationId: "elsewhere" })
    expect(world.tree()).toEqual([[loose, "home", []], [lead, "home", ["nursery", "elsewhere"]]])
    expect(world.writer.current().stations.flatMap((station) => station.sessions).map(({ board }) => board.template))
      .toEqual(expect.arrayContaining([STARTER_BOARDS.garden, STARTER_BOARDS.blank]))
  })

  test("a Tendy grows under the parent the person names, in any role the parent's role offers", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const child = await spawn(world, { stationId: "elsewhere", parent: lead })
    expect(world.sessionOf(child)).toMatchObject({ parentId: lead, stationId: "elsewhere" })
    expect(world.tree()).toEqual([[lead, "home", ["nursery", "elsewhere"]], [child, lead, []]])
  })

  test("a spawn in a role the parent's role does not offer is refused, naming the roles it offers, and starts nothing", async () => {
    const world = await openWorld()
    const loose = await spawn(world, { stationId: "elsewhere" })
    expect(await refusalOf(world.rpc("sessions.spawn", { stationId: "nursery", displayName: "Stray", launch: { executable: "fixture" }, parent: loose })))
      .toBe('The role "elsewhere" does not offer the role "nursery". It offers no roles.')
    expect(sessionCount(world)).toBe(1)
  })

  test("while the parent's station is not running, its Tendies still offer the roles it saved", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const loose = await spawn(world, { stationId: "elsewhere" })
    await world.stop("elsewhere")
    expect(await refusalOf(world.rpc("sessions.spawn", { stationId: "nursery", displayName: "Stray", launch: { executable: "fixture" }, parent: loose })))
      .toBe('The role "elsewhere" does not offer the role "nursery". It offers no roles.')
    await world.start("elsewhere")
    await world.stop("nursery")
    expect(world.writer.current().stations.find((station) => station.id === "nursery")?.childRoles).toEqual(["nursery", "elsewhere"])
    const child = await spawn(world, { stationId: "elsewhere", parent: lead })
    expect(world.sessionOf(child)).toMatchObject({ parentId: lead, stationId: "elsewhere" })
  })

  test("a parent this machine does not hold is kept, and the Tendy shows in Home until its parent is seen", async () => {
    const world = await openWorld()
    const child = await spawn(world, { parent: "sess-on-another-machine" })
    expect(world.sessionOf(child).parentId).toBe("sess-on-another-machine")
    expect(world.tree()).toEqual([[child, "home", ["nursery", "elsewhere"]]])
  })

  test("a Tendy started under Home has no parent", async () => {
    const world = await openWorld()
    const child = await spawn(world, { parent: "home" })
    expect(world.sessionOf(child).parentId).toBeUndefined()
  })

  test("a Tendy is never started under an archived Tendy, and starts nothing", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    await world.expectOk("sessions.archive", { id: lead })
    expect(await refusalOf(world.rpc("sessions.spawn", { stationId: "nursery", displayName: "Stray", launch: { executable: "fixture" }, parent: lead })))
      .toBe(`The Tendy "${lead}" is archived. Restore it first, or start this one under another Tendy.`)
    expect(sessionCount(world)).toBe(0)
  })

  test("a Tendy is never moved under an archived Tendy, and stays where it was", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const stray = await spawn(world, {})
    await world.expectOk("sessions.archive", { id: lead })
    expect(await refusalOf(world.rpc("sessions.adopt", { id: stray, parent: lead })))
      .toBe(`The Tendy "${lead}" is archived. Restore it first, or move this one under another Tendy.`)
    expect(world.sessionOf(stray).parentId).toBeUndefined()
  })

  test("moving a Tendy to another role keeps its parent and its children", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const child = await spawn(world, { parent: lead })
    const grandchild = await spawn(world, { parent: child })
    await world.expectOk("sessions.move", { id: child, stationId: "elsewhere" })
    expect(world.sessionOf(child)).toMatchObject({ parentId: lead, stationId: "elsewhere" })
    expect(world.sessionOf(grandchild).parentId).toBe(child)
  })

  test("archiving a Tendy hands its children to its parent, and a Tendy at the top hands them to Home", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const child = await spawn(world, { parent: lead })
    const grandchild = await spawn(world, { parent: child })
    await world.expectOk("sessions.archive", { id: child })
    expect(world.sessionOf(grandchild).parentId).toBe(lead)
    await world.expectOk("sessions.archive", { id: lead })
    expect(world.sessionOf(grandchild).parentId).toBeUndefined()
  })

  test("a restored Tendy comes back under its parent with its board, and in Home when its parent was archived meanwhile", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const child = await spawn(world, { parent: lead })
    const boardOf = (id: string) => world.writer.current().stations.flatMap((station) => station.sessions).find((session) => session.id === id)?.board
    const board = boardOf(child)
    await world.expectOk("sessions.archive", { id: child })
    await world.expectOk("sessions.restore", { id: child })
    expect(world.sessionOf(child).parentId).toBe(lead)
    expect(boardOf(child)).toEqual(board!)
    expect(world.tree()).toContainEqual([child, lead, ["nursery", "elsewhere"]])
    await world.expectOk("sessions.archive", { id: child })
    await world.expectOk("sessions.archive", { id: lead })
    await world.expectOk("sessions.restore", { id: child })
    expect(world.tree()).toEqual([[child, "home", ["nursery", "elsewhere"]]])
  })
})

const EAGER_STATION = `
import { defineStation, local, type Terminal } from "tend"

let spawned = 0
const terminal: Terminal = {
  id: "garden-fixture",
  spawn: () => ({ result: Promise.resolve("terminal-" + (spawned += 1)), retire: async () => {} }),
  alive: async () => true,
  kill: async () => {},
  attach: () => ({ argv: ["fixture"] }),
}

export default defineStation({
  id: "eager",
  title: "eager",
  starterBoard: "garden",
  childRoles: ["nursery"],
  machine: local({ terminal }),
  loop: {
    every: "60m",
    run: async (tend) => {
      const first = await tend.sessions.spawn({ displayName: "First", launch: { executable: "fixture" } })
      const child = await tend.sessions.spawn({ displayName: "Child", launch: { executable: "fixture" }, parent: first.id })
        .then(() => "started", (error: Error) => error.message)
      await tend.sessions.spawn({ displayName: child, launch: { executable: "fixture" } })
    },
  },
})
`

const whenDocument = (writer: StateWriter, holds: (document: ReturnType<StateWriter["current"]>) => boolean): Promise<void> =>
  new Promise((resolve) => {
    if (holds(writer.current())) return resolve()
    const stop = writer.subscribe((document) => {
      if (!holds(document)) return
      stop()
      resolve()
    })
  })

describe("a role's board and offers at the moment its station first starts", () => {
  test("a Tendy its station starts on its first loop pass gets the role's starter board, and its parent rule uses the roles the role offers", async () => {
    const root = await temporary.create("tend-gardens-eager-")
    const runtime = createDaemonRuntime()
    runtimes.push(runtime)
    const stationsRoot = join(root, "stations")
    await mkdir(join(stationsRoot, "eager"), { recursive: true })
    await writeFile(join(stationsRoot, "eager", "tend.station.ts"), EAGER_STATION)
    const clock = testClock({ startsAt: 0 })
    const world = await bootTestHosting({ runtime, stationsRoot, stateDirectory: join(root, "state"), hosting: { timers: clock.timers } })
    await world.host.tick()
    await clock.advance(0)
    const sessions = () => world.writer.current().stations.flatMap((station) => station.sessions)
    await whenDocument(world.writer, (document) => document.stations.flatMap((station) => station.sessions).length === 2)
    expect(sessions().map(({ displayName, board }) => [displayName, board.template.id])).toEqual([
      ["First", "garden"],
      ['The role "eager" does not offer the role "eager". It offers: nursery.', "garden"],
    ])
  })
})

describe("role code places Tendies only under Tendies its station holds", () => {
  test("a station starts a Tendy under the Tendy that asks, and under any Tendy it holds", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const { id: sprout } = (await act(world, "sprout", { displayName: "Sprout" }, world.sessionOf(lead).token)) as { id: string }
    expect(world.sessionOf(sprout)).toMatchObject({ parentId: lead, stationId: "nursery" })
    const { id: under } = (await act(world, "sprout-under", { displayName: "Under", parent: sprout })) as { id: string }
    expect(world.sessionOf(under).parentId).toBe(sprout)
  })

  test("a station never starts a Tendy under another station's Tendy, nor one it cannot see, and starts nothing", async () => {
    const world = await openWorld()
    const theirs = await spawn(world, { stationId: "elsewhere" })
    expect(await refusalOf(world.rpc("actions.nursery.sprout-under", { displayName: "Stray", parent: theirs, invocationId: "stray-1" })))
      .toContain(`The role "nursery" places a Tendy only under a Tendy it holds; "${theirs}" is not one: it is held by "elsewhere".`)
    expect(await refusalOf(world.rpc("actions.nursery.sprout-under", { displayName: "Stray", parent: "sess-on-another-machine", invocationId: "stray-2" })))
      .toContain('"sess-on-another-machine" is not one: no role on this machine holds it.')
    expect(sessionCount(world)).toBe(1)
  })

  test("a station starting a Tendy under an archived Tendy is told it is archived before that it does not hold it", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    await world.expectOk("sessions.archive", { id: lead })
    expect(await refusalOf(world.rpc("actions.nursery.sprout-under", { displayName: "Stray", parent: lead, invocationId: "stray-archived" })))
      .toContain(`The Tendy "${lead}" is archived. Restore it first, or start this one under another Tendy.`)
    expect(sessionCount(world)).toBe(0)
  })

  test("a station adopts a Tendy it holds under another it holds or into Home, and nothing it does not hold", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const other = await spawn(world, {})
    const theirs = await spawn(world, { stationId: "elsewhere" })
    await act(world, "adopt", { id: other, parent: lead })
    expect(world.sessionOf(other).parentId).toBe(lead)
    await act(world, "adopt", { id: other, parent: "home" })
    expect(world.sessionOf(other).parentId).toBeUndefined()
    expect(await refusalOf(world.rpc("actions.nursery.adopt", { id: theirs, parent: lead, invocationId: "adopt-theirs" })))
      .toContain(`"${theirs}" is not one: it is held by "elsewhere".`)
    expect(await refusalOf(world.rpc("actions.nursery.adopt", { id: lead, parent: theirs, invocationId: "adopt-under-theirs" })))
      .toContain(`"${theirs}" is not one: it is held by "elsewhere".`)
    expect(world.sessionOf(theirs).parentId).toBeUndefined()
    expect(world.sessionOf(lead).parentId).toBeUndefined()
  })

  test("a station proposes to the boards of the Tendies it holds, and no others", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const theirs = await spawn(world, { stationId: "elsewhere" })
    await act(world, "propose", { garden: lead })
    const board = (await world.expectOk("gardens.board.read", { garden: lead })) as { proposals: { by: unknown }[] }
    expect(board.proposals.map((each) => each.by)).toEqual([{ kind: "role", role: "nursery" }])
    expect(await refusalOf(world.rpc("actions.nursery.propose", { garden: theirs, invocationId: "propose-theirs" })))
      .toContain("A role tends only the gardens of the Tendies it holds.")
  })
})

describe("adopting over the wire", () => {
  test("the person gives a Tendy a new parent and its children follow; Home takes it back", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const other = await spawn(world, {})
    const child = await spawn(world, { parent: other })
    await world.expectOk("sessions.adopt", { id: other, parent: lead })
    expect(world.tree().map(([id, parent]) => [id, parent])).toEqual([[lead, "home"], [other, lead], [child, other]])
    await world.expectOk("sessions.adopt", { id: other, parent: "home" })
    expect(world.sessionOf(other).parentId).toBeUndefined()
    expect(world.sessionOf(child).parentId).toBe(other)
  })

  test("a loop and a role the parent does not offer are refused, and nothing moves", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const child = await spawn(world, { parent: lead })
    const loose = await spawn(world, { stationId: "elsewhere" })
    expect(await refusalOf(world.rpc("sessions.adopt", { id: lead, parent: child })))
      .toBe(`"${child}" grows inside the garden of "${lead}"; a Tendy is never adopted from inside its own garden.`)
    expect(await refusalOf(world.rpc("sessions.adopt", { id: child, parent: loose })))
      .toBe('The role "elsewhere" does not offer the role "nursery". It offers no roles.')
    expect(world.sessionOf(lead).parentId).toBeUndefined()
    expect(world.sessionOf(child).parentId).toBe(lead)
  })
})

describe("Home", () => {
  test("Home's Tendy is the person's to set, and it may then tend Home's board", async () => {
    const world = await openWorld()
    const lead = await spawn(world, {})
    const token = world.sessionOf(lead).token
    expect(await refusalOf(world.rpc("gardens.home.set", { tendy: { kind: "tendy", id: lead } }, token))).toBe("The Tend session credential cannot reach that procedure.")
    await world.expectOk("gardens.home.set", { tendy: { kind: "tendy", id: lead } })
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "tendy", id: lead })
    await world.expectOk("sessions.archive", { id: lead })
    expect(world.writer.current().homeGarden.tendy).toEqual({ kind: "none" })
  })
})

describe("the sources a board binds", () => {
  const region = (name: string, params: Record<string, string>) =>
    ({ id: "pulls", title: "Open", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "bound-list", source: { name, params } })

  test("a station registers sources under its own id, and a board binds them beside the ones core owns", async () => {
    const world = await openWorld()
    const garden = await spawn(world, {})
    await world.expectOk("gardens.board.propose", { garden, edit: { kind: "add", region: region("nursery.open", { repo: "acme/billing" }) } })
    await world.expectOk("gardens.board.lock", { garden })
    expect(world.writer.current().stations.flatMap((station) => station.sessions)[0]!.board.template.regions.map((each) => each.source.name)).toContain("nursery.open")
    expect(await refusalOf(world.rpc("gardens.board.propose", { garden, edit: { kind: "add", region: { ...region("github.pulls", {}), id: "more" } } })))
      .toBe('The proposal does not apply: Region "more": "github.pulls" is not a source. The sources are: elsewhere.open, garden.asks, garden.canvas, garden.conversation, garden.drawing, garden.running, garden.tendies, garden.tendy, nursery.open.')
  })
})
