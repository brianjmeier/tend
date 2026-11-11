import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { GARDENS_FOLLOW_HOST_MESSAGE } from "../../apps/daemon/src/gardens/gardens"
import { isSplitStateDocument, joinStateDocument, STATE_PARTS_DIRECTORY } from "../../apps/daemon/src/state/state-document-parts"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"
import { startPeerDaemon, type Owned } from "./peer-daemon"
import { closeWorlds, expectOk, installTerminal, openWorld, rpc, sessionById, TEST_TIMEOUT_MS, until, type World, type WorldPeer } from "./world"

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

type WireSnapshot = {
  readonly gardens: readonly { id: string; name: string; parent: { kind: string; id?: string } }[]
  readonly stations: readonly { id: string; sessions: readonly { id: string; gardenId: string; parentId?: string }[] }[]
}

const firstSnapshot = async (socketPath: string): Promise<WireSnapshot> => {
  const response = await fetch("http://tend.local/v1/board/stream", { unix: socketPath })
  if (!response.ok || response.body === null) throw new Error(`board stream refused with ${response.status}`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffered = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error("The board stream ended before a snapshot.")
      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split("\n")
      buffered = lines.pop()!
      const snapshot = lines.map((line) => line.trim()).filter((line) => line.length > 0).map((line) => JSON.parse(line)).find((frame) => frame.type === "snapshot")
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
    const { id: garden } = await expectOk(world, "gardens.plant", { name: "Reviews", parent: "home" })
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
      const { id: garden } = await expectOk(world, "gardens.plant", { name: "Reviews", parent: "home" })
      const { id: other } = await expectOk(world, "gardens.plant", { name: "Triage", parent: "home" })
      expect((await peerRpc(peerSocket, "gardens.plant", { name: "Theirs", parent: "home" })).body.error.message).toBe(GARDENS_FOLLOW_HOST_MESSAGE)

      const launch = { executable: "/bin/sleep", args: ["60"] }
      const parent = await until("the nursery on the peer daemon to start a Tendy", async () => {
        await world.host.tick()
        const answer = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Tendy", garden, launch })
        return answer.status === 200 ? answer.body.id as string : undefined
      })
      const refused = await rpc(world, "sessions.spawn", { stationId: "nursery", displayName: "Lost", garden: "garden-nowhere", launch })
      expect(refused.body.error.message).toBe('There is no garden "garden-nowhere" to start a session in.')
      const { id: child } = (await peerRpc(peerSocket, "actions.nursery.sprout", { displayName: "Sprout" }, await peerToken(join(peerRoot, "state"), parent))).body
      const { id: stray } = (await peerRpc(peerSocket, "sessions.spawn", { stationId: "nursery", displayName: "Stray", garden: "garden-host-forgot", launch })).body
      await expectOk(world, "sessions.transplant", { id: parent, gardenId: other })

      const merged = await until("the host to show all three Tendies, the transplanted one in its new garden", async () => {
        const snapshot = await firstSnapshot(world.socketPath)
        const sessions = sessionsOf(snapshot)
        const arrived = [parent, child, stray].every((id) => sessions.some((session) => session.id === id))
        return arrived && sessions.find((session) => session.id === parent)?.gardenId === other ? snapshot : undefined
      })
      expect(merged.gardens.map((each) => each.id)).toEqual([garden, other])
      const sessions = sessionsOf(merged)
      expect(sessions.find((session) => session.id === parent)).toMatchObject({ gardenId: other })
      expect(sessions.find((session) => session.id === child)).toMatchObject({ gardenId: garden, parentId: parent })
      expect(sessions.find((session) => session.id === stray)).toMatchObject({ gardenId: "home" })
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
}
