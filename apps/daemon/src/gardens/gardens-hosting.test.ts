import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { HOME_GARDEN_ID } from "../../../../packages/protocol/src/garden-tree"
import { createDaemonRuntime, type DaemonRuntime } from "../runtime/daemon-runtime"
import type { StateWriter } from "../state/state-writer"
import { bootTestHosting, serveTestDaemon } from "../test-support/test-daemon"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const stationSource = (id: string): string => `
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
  machine: local({ terminal }),
  sources: { open: { shape: "list", params: ["repo"] } },
  sessionCapabilities: { forSession: () => [{ resources: ["@action"], operations: ["actions.${id}.sprout"] }] },
  actions: {
    sprout: {
      description: "Start a session beside the one that asks.",
      input: { displayName: "string" },
      run: async (tend, input: { displayName: string }, ctx) => {
        if (ctx.caller.kind !== "agent") throw new Error("Only a session sprouts another.")
        return tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "fixture" }, parent: ctx.caller.sessionId })
      },
    },
    "sprout-loose": {
      description: "Start a session that names no parent.",
      input: { displayName: "string" },
      run: async (tend, input: { displayName: string }) =>
        tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "fixture" } }),
    },
  },
})
`

type World = {
  readonly writer: StateWriter
  rpc(name: string, input: object, token?: string): Promise<{ status: number; body: unknown }>
  expectOk(name: string, input: object, token?: string): Promise<unknown>
  sessionOf(id: string): { gardenId: string; token: string; parentId?: string; stationId: string }
}

const runtimes: DaemonRuntime[] = []
afterEach(async () => {
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})

const openWorld = async (): Promise<World> => {
  const root = await temporary.create("tend-gardens-hosting-")
  const runtime = createDaemonRuntime()
  runtimes.push(runtime)
  const stationsRoot = join(root, "stations")
  for (const id of ["nursery", "elsewhere"]) {
    await mkdir(join(stationsRoot, id), { recursive: true })
    await writeFile(join(stationsRoot, id, "tend.station.ts"), stationSource(id))
  }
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
    return { gardenId: session.gardenId, token: session.token, stationId: station.id, ...(session.parentId === undefined ? {} : { parentId: session.parentId }) }
  }
  return { writer: world.writer, rpc, expectOk, sessionOf }
}

const BOTH = ["nursery", "elsewhere"]

const plant = async (world: World, name: string, parent: string = HOME_GARDEN_ID, roles: readonly string[] = BOTH): Promise<string> =>
  ((await world.expectOk("gardens.plant", { name, parent, starter: "garden", roles })) as { id: string }).id

const refusalOf = async (answer: Promise<{ status: number; body: unknown }>): Promise<string> => {
  const { status, body } = await answer
  expect(status).not.toBe(200)
  return (body as { error: { message: string } }).error.message
}

const spawn = async (world: World, input: object): Promise<string> =>
  ((await world.expectOk("sessions.spawn", { stationId: "nursery", displayName: "Tendy", launch: { executable: "fixture" }, ...input })) as { id: string }).id

describe("a session's garden", () => {
  test("a spawn that names no garden lands in Home", async () => {
    const world = await openWorld()
    expect(world.sessionOf(await spawn(world, {})).gardenId).toBe(HOME_GARDEN_ID)
  })

  test("a spawn lands in the garden it names, under the station that gives it its role", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    const id = await spawn(world, { garden })
    expect(world.sessionOf(id)).toMatchObject({ gardenId: garden, stationId: "nursery" })
  })

  test("a spawn into a garden the tree does not hold is refused and starts nothing", async () => {
    const world = await openWorld()
    const refused = await world.rpc("sessions.spawn", { stationId: "nursery", displayName: "Lost", launch: { executable: "fixture" }, garden: "garden-nowhere" })
    expect(refused.status).not.toBe(200)
    expect(JSON.stringify(refused.body)).toContain('There is no garden \\"garden-nowhere\\" to start a session in.')
    expect(world.writer.current().stations.flatMap((station) => station.sessions)).toEqual([])
  })

  test("a session a session starts through its station lands in its parent's garden", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    const parent = await spawn(world, { garden })
    const { id } = (await world.expectOk("actions.nursery.sprout", { displayName: "Child", invocationId: "sprout-1" }, world.sessionOf(parent).token)) as { id: string }
    expect(world.sessionOf(id)).toMatchObject({ gardenId: garden, parentId: parent, stationId: "nursery" })
  })

  test("station code that spawns with no parent and no garden starts the session in Home", async () => {
    const world = await openWorld()
    await plant(world, "Reviews")
    const { id } = (await world.expectOk("actions.nursery.sprout-loose", { displayName: "Loose", invocationId: "loose-1" })) as { id: string }
    expect(world.sessionOf(id).gardenId).toBe(HOME_GARDEN_ID)
  })

  test("moving a session to another station changes its role and keeps its garden", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    const id = await spawn(world, { garden })
    await world.expectOk("sessions.move", { id, stationId: "elsewhere" })
    expect(world.sessionOf(id)).toMatchObject({ gardenId: garden, stationId: "elsewhere" })
  })

  test("transplanting moves a session to another garden and keeps its role", async () => {
    const world = await openWorld()
    const from = await plant(world, "From")
    const to = await plant(world, "To")
    const id = await spawn(world, { garden: from })
    await world.expectOk("sessions.transplant", { id, gardenId: to })
    expect(world.sessionOf(id)).toMatchObject({ gardenId: to, stationId: "nursery" })
    const refused = await world.rpc("sessions.transplant", { id, gardenId: from }, world.sessionOf(id).token)
    expect(refused.status).not.toBe(200)
    expect(world.sessionOf(id).gardenId).toBe(to)
  })

  test("an agent plants a garden inside its own garden over the wire, and nowhere else", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    const token = world.sessionOf(await spawn(world, { garden })).token
    const { id } = (await world.expectOk("gardens.plant", { name: "Scratch", parent: garden, starter: "blank", roles: ["nursery"] }, token)) as { id: string }
    expect(world.writer.current().gardens.find((each) => each.id === id)?.parent).toEqual({ kind: "garden", id: garden })
    const refused = await world.rpc("gardens.plant", { name: "Elsewhere", parent: HOME_GARDEN_ID, starter: "blank", roles: [] }, token)
    expect(JSON.stringify(refused.body)).toContain("An agent plants only inside its own garden.")
    await world.expectOk("gardens.rename", { id, name: "Scratchpad" }, token)
    await world.expectOk("gardens.remove", { id }, token)
    expect(world.writer.current().gardens.map((each) => each.name)).toEqual(["Reviews"])
  })
})

describe("the roles a garden offers", () => {
  test("Home offers every role: a spawn into Home takes any station", async () => {
    const world = await openWorld()
    const id = await spawn(world, { stationId: "elsewhere" })
    expect(world.sessionOf(id)).toMatchObject({ gardenId: HOME_GARDEN_ID, stationId: "elsewhere" })
  })

  test("a spawn into a garden in a role it does not offer is refused, naming the roles it does, and starts nothing", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews", HOME_GARDEN_ID, ["nursery"])
    expect(await refusalOf(world.rpc("sessions.spawn", { stationId: "elsewhere", displayName: "Stray", launch: { executable: "fixture" }, garden })))
      .toBe('The garden "Reviews" does not offer the role "elsewhere". It offers: nursery.')
    expect(world.writer.current().stations.flatMap((station) => station.sessions)).toEqual([])
  })

  test("moving a session to a station its garden does not offer is refused the same way, and it stays", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews", HOME_GARDEN_ID, ["nursery"])
    const id = await spawn(world, { garden })
    expect(await refusalOf(world.rpc("sessions.move", { id, stationId: "elsewhere" })))
      .toBe('The garden "Reviews" does not offer the role "elsewhere". It offers: nursery.')
    expect(world.sessionOf(id)).toMatchObject({ gardenId: garden, stationId: "nursery" })
  })

  test("a child Tendy takes any role its garden offers, not only its parent's", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    const parent = await spawn(world, { garden })
    const child = await spawn(world, { stationId: "elsewhere", parent })
    expect(world.sessionOf(child)).toMatchObject({ gardenId: garden, stationId: "elsewhere", parentId: parent })
  })

  test("a garden's roles change by the person's hand alone, and never under a Tendy holding a role", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews", HOME_GARDEN_ID, ["nursery"])
    await world.expectOk("gardens.roles.set", { id: garden, roles: BOTH })
    expect(world.writer.current().gardens[0]!.roles).toEqual(BOTH)
    const token = world.sessionOf(await spawn(world, { garden, stationId: "elsewhere" })).token
    expect(await refusalOf(world.rpc("gardens.roles.set", { id: garden, roles: ["elsewhere"] }, token))).toBe("The Tend session credential cannot reach that procedure.")
    expect(await refusalOf(world.rpc("gardens.roles.set", { id: garden, roles: ["nursery"] })))
      .toBe('The garden "Reviews" still holds Tendies in elsewhere; move them first.')
  })
})

describe("the sources a board binds", () => {
  const region = (name: string, params: Record<string, string>) =>
    ({ id: "pulls", title: "Open", area: { column: 1, row: 5, columns: 6, rows: 1 }, component: "bound-list", source: { name, params } })

  test("a station registers sources under its own id, and a board binds them beside the ones core owns", async () => {
    const world = await openWorld()
    const garden = await plant(world, "Reviews")
    await world.expectOk("gardens.board.propose", { garden, edit: { kind: "add", region: region("nursery.open", { repo: "acme/billing" }) } })
    await world.expectOk("gardens.board.lock", { garden })
    expect(world.writer.current().gardens[0]!.board.template.regions.map((each) => each.source.name)).toContain("nursery.open")
    expect(await refusalOf(world.rpc("gardens.board.propose", { garden, edit: { kind: "add", region: { ...region("github.pulls", {}), id: "more" } } })))
      .toBe('The proposal does not apply: Region "more": "github.pulls" is not a source. The sources are: elsewhere.open, garden.asks, garden.drawing, garden.gardens, garden.running, garden.tendies, garden.tendy, nursery.open.')
  })
})
