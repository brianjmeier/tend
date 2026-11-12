import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { HOME_ELSEWHERE_MESSAGE } from "../../apps/daemon/src/gardens/gardens"
import { isSplitStateDocument, joinStateDocument, STATE_PARTS_DIRECTORY } from "../../apps/daemon/src/state/state-document-parts"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"
import { startPeerDaemon, type Owned } from "./peer-daemon"
import { closeWorlds, delegateWorker, expectOk, installStation, installTerminal, openWorld, rpc, sessionById, streamFrames, TEST_TIMEOUT_MS, until, type World, type WorldPeer } from "./world"

const PEER = { machineId: "brian@dev.internal", host: "dev-brian" } as const

const peerRpc = async (socket: string, name: string, input: Record<string, unknown>, token?: string): Promise<{ status: number; body: any }> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST",
    headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) }, body: JSON.stringify(input) })
  return { status: response.status, body: await response.json() }
}

const peerToken = (stateDirectory: string, sessionId: string): Promise<string> =>
  until("the peer daemon to persist the session credential", async () => {
    const raw: unknown = JSON.parse(await readFile(join(stateDirectory, STATE_DOCUMENT_FILENAME), "utf8").catch(() => "null"))
    if (!isSplitStateDocument(raw)) return undefined
    const document: any = await joinStateDocument(raw, (hash) => readFile(join(stateDirectory, STATE_PARTS_DIRECTORY, `${hash}.json`), "utf8"))
    const record = document.stations.flatMap((station: any) => station.sessions).find((each: any) => each.id === sessionId)
    return typeof record?.token === "string" ? record.token as string : undefined
  })

const ROLE_ACTIONS = (id: string) => `
  sprout: {
    description: "Start a Tendy under the one that asks.",
    input: { displayName: "string" },
    run: async (tend, input, ctx) => {
      if (ctx.caller.kind !== "agent") throw new Error("Only a Tendy sprouts another.")
      return tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "/bin/sleep", args: ["60"] }, parent: ctx.caller.sessionId })
    },
  },`

const writeRole = async (world: World, role: { id: string; machine: string; starterBoard: string; childRoles: readonly string[] }): Promise<void> => {
  const directory = join(world.stationsRoot, role.id)
  await mkdir(directory, { recursive: true })
  const terminal = await installTerminal(world, directory)
  await writeFile(join(directory, "tend.station.ts"), `${terminal.import}import { defineStation, local, ssh } from "tend"
const terminal = ${terminal.terminal}
export default defineStation({
  id: ${JSON.stringify(role.id)},
  title: ${JSON.stringify(role.id)},
  starterBoard: ${JSON.stringify(role.starterBoard)},
  childRoles: ${JSON.stringify(role.childRoles)},
  machine: ${role.machine},
  sessionCapabilities: { forSession: () => [{ resources: ["@action"], operations: ["actions.${role.id}.sprout"] }] },
  actions: { ${ROLE_ACTIONS(role.id)} },
})
`)
  await world.host.tick()
}

type WireBoard = { readonly template: { id: string; regions: readonly { id: string }[] }; readonly proposals: readonly { id: string }[] }

type WireSnapshot = {
  readonly homeGarden: { readonly board: WireBoard; readonly tendy: { kind: string; id?: string } }
  readonly gardens: readonly { id: string; name: string; parent: { kind: string; id?: string }; machine: string; board: WireBoard; roles: readonly string[] }[]
  readonly stations: readonly { id: string; sessions: readonly { id: string; parentId?: string }[] }[]
}

const firstSnapshot = async (socketPath: string): Promise<WireSnapshot> => {
  const response = await fetch("http://tend.local/v1/board/stream", { unix: socketPath })
  if (!response.ok || response.body === null) throw new Error(`board stream refused with ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const unpacked = streamFrames()
  let buffered = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error("The board stream ended before a snapshot.")
      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split("\n")
      buffered = lines.pop()!
      const snapshot = lines.map((line) => line.trim()).filter((line) => line.length > 0).map((line) => unpacked(JSON.parse(line))).find((frame) => frame.type === "snapshot")
      if (snapshot !== undefined) return snapshot.snapshot
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

const sessionsOf = (snapshot: WireSnapshot) =>
  snapshot.stations.flatMap((station) => station.sessions.map((session) => ({ ...session, stationId: station.id })))

const treeOf = (snapshot: WireSnapshot) => snapshot.gardens.map(({ id, parent }) => [id, parent.kind === "home" ? "home" : parent.id])

const LAUNCH = { executable: "/bin/sleep", args: ["60"] }

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("gardens acceptance: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("a Tendy in Home starts a child through its role, each with its role's board, and the tree survives a restart", async () => {
    const world = await openWorld()
    await writeRole(world, { id: "nursery", machine: "local({ terminal })", starterBoard: "garden", childRoles: ["nursery"] })
    const { id: parent } = await expectOk(world, "sessions.spawn", { stationId: "nursery", displayName: "Tendy", launch: LAUNCH })
    const { id: child } = await expectOk(world, "actions.nursery.sprout", { displayName: "Sprout" }, sessionById(world, parent).token)

    await world.restart()

    const snapshot = await until("the restarted daemon to show the roles its station offers", async () => {
      await world.host.tick()
      const read = await firstSnapshot(world.socketPath)
      return read.gardens.every((garden) => garden.roles.length > 0) ? read : undefined
    })
    expect(treeOf(snapshot)).toEqual([[parent, "home"], [child, parent]])
    expect(snapshot.gardens.map(({ roles, board }) => [roles, board.template.id])).toEqual([[["nursery"], "garden"], [["nursery"], "garden"]])
    expect(sessionsOf(snapshot).find((session) => session.id === child)).toMatchObject({ stationId: "nursery", parentId: parent })
  }, TEST_TIMEOUT_MS)

  test("two daemons grow one tree: a Tendy on the second nests under its parent on the first, starts its own child there and tends its own board; a Tendy whose parent no daemon shows is in Home", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-gardens-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket, PEER.machineId)
      const world = await openWorld({ peer })
      await writeRole(world, { id: "leads", machine: "local({ terminal })", starterBoard: "garden", childRoles: ["nursery"] })
      await writeRole(world, { id: "nursery", machine: `ssh({ host: ${JSON.stringify(PEER.host)}, terminal })`, starterBoard: "garden", childRoles: ["nursery"] })
      const { id: lead } = await expectOk(world, "sessions.spawn", { stationId: "leads", displayName: "Lead", launch: LAUNCH })
      const far = await until("the nursery on the peer daemon to start a Tendy under the lead", async () => {
        await world.host.tick()
        const answer = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Far", parent: lead, launch: LAUNCH })
        return answer.status === 200 ? answer.body.id as string : undefined
      })
      const farToken = await peerToken(join(peerRoot, "state"), far)
      const { id: farther } = (await peerRpc(peerSocket, "actions.nursery.sprout", { displayName: "Farther", invocationId: "sprout-farther" }, farToken)).body
      const { id: stray } = (await peerRpc(peerSocket, "sessions.spawn", { stationId: "nursery", displayName: "Stray", parent: "sess-no-daemon-shows", launch: LAUNCH })).body
      const proposed = await peerRpc(peerSocket, "gardens.board.propose", { garden: far, edit: { kind: "remove", region: "asks" } }, farToken)
      expect(proposed.status).toBe(200)
      expect((await peerRpc(peerSocket, "gardens.board.read", { garden: "home" })).body.error.message).toBe(HOME_ELSEWHERE_MESSAGE)

      const unoffered = await rpc(world, "sessions.spawn", { stationId: "leads", displayName: "Upside down", parent: far, launch: LAUNCH })
      expect(unoffered.body.error.message).toBe('The role "nursery" does not offer the role "leads". It offers: nursery.')

      const merged = await until("the first daemon to nest the second daemon's Tendies", async () => {
        const snapshot = await firstSnapshot(world.socketPath)
        return [far, farther, stray].every((id) => snapshot.gardens.some((garden) => garden.id === id)) ? snapshot : undefined
      })
      expect(treeOf(merged)).toEqual([[lead, "home"], [far, lead], [farther, far], [stray, "home"]])
      expect(merged.gardens.find((garden) => garden.id === far)).toMatchObject({ machine: PEER.machineId, board: { proposals: [{ id: proposed.body.id }] } })

      await expectOk(world, "sessions.adopt", { id: farther, parent: "home" })
      const adopted = await until("the adopted Tendy to show in Home", async () => {
        const snapshot = await firstSnapshot(world.socketPath)
        return snapshot.gardens.find((garden) => garden.id === farther)?.parent.kind === "home" ? snapshot : undefined
      })
      expect(treeOf(adopted)).toEqual([[lead, "home"], [far, lead], [farther, "home"], [stray, "home"]])
      const looped = await rpc(world, "sessions.adopt", { id: lead, parent: far })
      expect(looped.body.error.message).toBe(`"${far}" grows inside the garden of "${lead}"; a Tendy is never adopted from inside its own garden.`)
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)

  test("a Workers Tendy has the Workers tools and a Shells Tendy does not; Workers offers only Workers as children", async () => {
    const world = await openWorld()
    await installStation(world, "workers")
    await installStation(world, "shells")
    const toolsOf = async (id: string) =>
      ((await expectOk(world, "tools", {}, sessionById(world, id).token)).tools as Array<{ name: string }>).map((tool) => tool.name)

    const builder = await delegateWorker(world, { role: "frontline", goal: "Build in the garden", scenario: { kind: "idle", tag: "builder" } })
    const other = await delegateWorker(world, { role: "frontline", goal: "Take another role", scenario: { kind: "idle", tag: "other" } })
    await expectOk(world, "sessions.move", { id: other.sessionId, stationId: "shells" })

    expect(sessionById(world, builder.sessionId)).toMatchObject({ stationId: "workers" })
    expect(sessionById(world, other.sessionId)).toMatchObject({ stationId: "shells" })
    expect(await toolsOf(builder.sessionId)).toContain("actions.workers.delegate")
    expect(await toolsOf(other.sessionId)).not.toContain("actions.workers.delegate")
    expect((await rpc(world, "actions.workers.inspect", {}, sessionById(world, other.sessionId).token)).status).toBe(400)

    const refused = await rpc(world, "sessions.adopt", { id: other.sessionId, parent: builder.sessionId })
    expect(refused.body.error.message).toBe('The role "workers" does not offer the role "shells". It offers: workers.')
  }, TEST_TIMEOUT_MS)

  test("the person proposes a region on a Tendy's board and on Home's, locks them, and reads both back after a restart", async () => {
    const world = await openWorld()
    await writeRole(world, { id: "nursery", machine: "local({ terminal })", starterBoard: "garden", childRoles: [] })
    const { id: garden } = await expectOk(world, "sessions.spawn", { stationId: "nursery", displayName: "Billing", launch: LAUNCH })
    const sidebar = { id: "sidebar", title: "Tendies", area: { column: 1, row: 5, columns: 3, rows: 2 }, component: "tendies-started", source: { name: "garden.tendies", params: {} } }
    const { id: proposal } = await expectOk(world, "gardens.board.propose", { garden, edit: { kind: "add", region: sidebar } })
    await expectOk(world, "gardens.board.propose", { garden: "home", edit: { kind: "add", region: sidebar } })
    await expectOk(world, "gardens.home.set", { tendy: { kind: "tendy", id: garden } })

    const proposed = await firstSnapshot(world.socketPath)
    expect(proposed.gardens[0]!.board.proposals.map((each) => each.id)).toEqual([proposal])
    expect(proposed.homeGarden.board.proposals).toHaveLength(1)
    expect(proposed.homeGarden.tendy).toEqual({ kind: "tendy", id: garden })

    const unknown = await rpc(world, "gardens.board.propose", { garden, edit: { kind: "add", region: { ...sidebar, id: "pulls", component: "bound-list", source: { name: "github.pulls", params: {} } } } })
    expect(unknown.body.error.message).toContain('"github.pulls" is not a source. The sources are: garden.asks, garden.canvas, garden.conversation, garden.drawing, garden.running, garden.tendies, garden.tendy.')

    await expectOk(world, "gardens.board.lock", { garden })
    await expectOk(world, "gardens.board.lock", { garden: "home" })
    await world.restart()

    const read = await expectOk(world, "gardens.board.read", { garden })
    expect(read.proposals).toEqual([])
    expect(read.template.regions.find((region: { id: string }) => region.id === "sidebar")).toEqual(sidebar)
    const snapshot = await firstSnapshot(world.socketPath)
    expect(snapshot.homeGarden.board.template.regions.map((region) => region.id)).toContain("sidebar")
    expect(snapshot.homeGarden.tendy).toEqual({ kind: "tendy", id: garden })
    expect(snapshot.gardens[0]!.board).toEqual(read)
  }, TEST_TIMEOUT_MS)
}
