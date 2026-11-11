import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { GARDENS_FOLLOW_HOST_MESSAGE } from "../../apps/daemon/src/gardens/gardens"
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

const NURSERY_ACTIONS = `
  sprout: {
    description: "Start a Tendy beside the one that asks.",
    input: { displayName: "string" },
    run: async (tend, input, ctx) => {
      if (ctx.caller.kind !== "agent") throw new Error("Only a Tendy sprouts another.")
      return tend.sessions.spawn({ displayName: input.displayName, launch: { executable: "/bin/sleep", args: ["60"] }, parent: ctx.caller.sessionId })
    },
  },`

const writeNursery = async (world: World, machine: string): Promise<void> => {
  const directory = join(world.stationsRoot, "nursery")
  await mkdir(directory, { recursive: true })
  const terminal = await installTerminal(world, directory)
  await writeFile(join(directory, "tend.station.ts"), `${terminal.import}import { defineStation, local, ssh } from "tend"
const terminal = ${terminal.terminal}
export default defineStation({
  id: "nursery",
  title: "Nursery",
  machine: ${machine},
  sessionCapabilities: { forSession: () => [{ resources: ["@action"], operations: ["actions.nursery.sprout"] }] },
  actions: { ${NURSERY_ACTIONS} },
})
`)
  await world.host.tick()
}

type WireBoard = { readonly template: { id: string; regions: readonly { id: string }[] }; readonly proposals: readonly { id: string }[] }

type WireSnapshot = {
  readonly homeGarden: { readonly board: WireBoard }
  readonly gardens: readonly { id: string; name: string; parent: { kind: string; id?: string }; board: WireBoard; roles: readonly string[] }[]
  readonly stations: readonly { id: string; sessions: readonly { id: string; gardenId: string; parentId?: string }[] }[]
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

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("gardens acceptance: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)

  test("a garden planted in Home holds a Tendy and the Tendy it starts through a station, across a restart", async () => {
    const world = await openWorld()
    await writeNursery(world, "local({ terminal })")
    const { id: garden } = await expectOk(world, "gardens.plant", { name: "Reviews", parent: "home", starter: "garden", roles: ["nursery"] })
    const { id: parent } = await expectOk(world, "sessions.spawn", {
      stationId: "nursery", displayName: "Tendy", garden, launch: { executable: "/bin/sleep", args: ["60"] },
    })
    const { id: child } = await expectOk(world, "actions.nursery.sprout", { displayName: "Sprout" }, sessionById(world, parent).token)

    await world.restart()

    const snapshot = await firstSnapshot(world.socketPath)
    expect(snapshot.gardens).toMatchObject([{ id: garden, name: "Reviews", parent: { kind: "home" } }])
    const sessions = sessionsOf(snapshot)
    expect(sessions.find((session) => session.id === parent)).toMatchObject({ stationId: "nursery", gardenId: garden })
    expect(sessions.find((session) => session.id === child)).toMatchObject({ stationId: "nursery", gardenId: garden, parentId: parent })
    expect(sessions).toHaveLength(2)
  }, TEST_TIMEOUT_MS)

  test("the host's tree holds the Tendies a second daemon runs; a Tendy there starts another in its garden, and a garden the host does not hold reads as Home", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-gardens-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket, PEER.machineId)
      const world = await openWorld({ peer })
      await writeNursery(world, `ssh({ host: ${JSON.stringify(PEER.host)}, terminal })`)
      const { id: garden } = await expectOk(world, "gardens.plant", { name: "Reviews", parent: "home", starter: "garden", roles: ["nursery"] })
      const { id: other } = await expectOk(world, "gardens.plant", { name: "Triage", parent: "home", starter: "garden", roles: ["nursery"] })
      const { id: closed } = await expectOk(world, "gardens.plant", { name: "Closed", parent: "home", starter: "blank", roles: [] })
      expect((await peerRpc(peerSocket, "gardens.plant", { name: "Theirs", parent: "home", starter: "blank", roles: [] })).body.error.message).toBe(GARDENS_FOLLOW_HOST_MESSAGE)

      const launch = { executable: "/bin/sleep", args: ["60"] }
      const parent = await until("the nursery on the peer daemon to start a Tendy", async () => {
        await world.host.tick()
        const answer = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Tendy", garden, launch })
        return answer.status === 200 ? answer.body.id as string : undefined
      })
      const refused = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Lost", garden: "garden-nowhere", launch })
      expect(refused.body.error.message).toBe('There is no garden "garden-nowhere" to start a session in.')
      const unoffered = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Closed out", garden: closed, launch })
      expect(unoffered.body.error.message).toBe('The garden "Closed" does not offer the role "nursery". It offers no roles.')
      const { id: child } = (await peerRpc(peerSocket, "actions.nursery.sprout", { displayName: "Sprout" }, await peerToken(join(peerRoot, "state"), parent))).body
      const { id: stray } = (await peerRpc(peerSocket, "sessions.spawn", { stationId: "nursery", displayName: "Stray", garden: "garden-host-forgot", launch })).body
      await expectOk(world, "sessions.transplant", { id: parent, gardenId: other })

      const merged = await until("the host to show all three Tendies, the transplanted one in its new garden", async () => {
        const snapshot = await firstSnapshot(world.socketPath)
        const sessions = sessionsOf(snapshot)
        const arrived = [parent, child, stray].every((id) => sessions.some((session) => session.id === id))
        return arrived && sessions.find((session) => session.id === parent)?.gardenId === other ? snapshot : undefined
      })
      expect(merged.gardens.map((each) => each.id)).toEqual([garden, other, closed])
      const sessions = sessionsOf(merged)
      expect(sessions.find((session) => session.id === parent)).toMatchObject({ gardenId: other })
      expect(sessions.find((session) => session.id === child)).toMatchObject({ gardenId: garden, parentId: parent })
      expect(sessions.find((session) => session.id === stray)).toMatchObject({ gardenId: "home" })
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)

  test("a Tendy in the Workers role in a garden gets the Workers tools, and one in another role the garden offers does not", async () => {
    const world = await openWorld()
    await installStation(world, "workers")
    await installStation(world, "shells")
    const { id: garden } = await expectOk(world, "gardens.plant", { name: "Billing", parent: "home", starter: "garden", roles: ["workers", "shells"] })
    const { id: shellsOnly } = await expectOk(world, "gardens.plant", { name: "Shells only", parent: "home", starter: "blank", roles: ["shells"] })
    const toolsOf = async (id: string) =>
      ((await expectOk(world, "tools", {}, sessionById(world, id).token)).tools as Array<{ name: string }>).map((tool) => tool.name)

    const builder = await delegateWorker(world, { role: "frontline", goal: "Build in the garden", scenario: { kind: "idle", tag: "builder" } })
    const other = await delegateWorker(world, { role: "frontline", goal: "Take another role", scenario: { kind: "idle", tag: "other" } })
    await expectOk(world, "sessions.transplant", { id: builder.sessionId, gardenId: garden })
    await expectOk(world, "sessions.transplant", { id: other.sessionId, gardenId: garden })
    await expectOk(world, "sessions.move", { id: other.sessionId, stationId: "shells" })

    expect(sessionById(world, builder.sessionId)).toMatchObject({ stationId: "workers", gardenId: garden })
    expect(sessionById(world, other.sessionId)).toMatchObject({ stationId: "shells", gardenId: garden })
    expect(await toolsOf(builder.sessionId)).toContain("actions.workers.delegate")
    expect(await toolsOf(other.sessionId)).not.toContain("actions.workers.delegate")
    expect((await rpc(world, "actions.workers.inspect", {}, sessionById(world, other.sessionId).token)).status).toBe(400)

    const refused = await rpc(world, "sessions.transplant", { id: builder.sessionId, gardenId: shellsOnly })
    expect(refused.body.error.message).toBe('The garden "Shells only" does not offer the role "workers". It offers: shells.')
  }, TEST_TIMEOUT_MS)

  test("the person proposes a region on a garden's board and on Home's, locks them, and reads both back after a restart", async () => {
    const world = await openWorld()
    const { id: garden } = await expectOk(world, "gardens.plant", { name: "Billing", parent: "home", starter: "garden", roles: [] })
    const sidebar = { id: "sidebar", title: "Gardens", area: { column: 1, row: 4, columns: 3, rows: 2 }, component: "gardens", source: { name: "garden.gardens", params: {} } }
    const { id: proposal } = await expectOk(world, "gardens.board.propose", { garden, edit: { kind: "add", region: sidebar } })
    await expectOk(world, "gardens.board.propose", { garden: "home", edit: { kind: "add", region: sidebar } })

    const proposed = await firstSnapshot(world.socketPath)
    expect(proposed.gardens[0]!.board.proposals.map((each) => each.id)).toEqual([proposal])
    expect(proposed.homeGarden.board.proposals).toHaveLength(1)

    const unknown = await rpc(world, "gardens.board.propose", { garden, edit: { kind: "add", region: { ...sidebar, id: "pulls", component: "bound-list", source: { name: "github.pulls", params: {} } } } })
    expect(unknown.body.error.message).toContain('"github.pulls" is not a source. The sources are: garden.asks, garden.drawing, garden.gardens, garden.running, garden.tendies, garden.tendy.')

    await expectOk(world, "gardens.board.lock", { garden })
    await expectOk(world, "gardens.board.lock", { garden: "home" })
    await world.restart()

    const read = await expectOk(world, "gardens.board.read", { garden })
    expect(read.proposals).toEqual([])
    expect(read.template.regions.find((region: { id: string }) => region.id === "sidebar")).toEqual(sidebar)
    const snapshot = await firstSnapshot(world.socketPath)
    expect(snapshot.homeGarden.board.template.regions.map((region) => region.id)).toContain("sidebar")
    expect(snapshot.gardens[0]!.board).toEqual(read)
  }, TEST_TIMEOUT_MS)
}
