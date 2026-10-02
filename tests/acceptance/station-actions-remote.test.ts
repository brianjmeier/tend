/**
 * DAY-07: `tend.stations.actions()` across two daemons over their real Unix
 * transport. A station on the reading daemon lists what a station declared
 * `ssh({ host })` — activated on the second daemon — offers another station's
 * agents, read from that daemon across the link and naming the host. The
 * second daemon answers only its own; a phone or an agent never reaches the
 * read. SSH transport remains unproven here, as in files-actions-remote.
 */
import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { closeWorlds, expectOk, installTerminal, openWorld, TEST_TIMEOUT_MS, until, type WorldPeer } from "./world"
import { startPeerDaemon, type Owned } from "./peer-daemon"

const PEER = { machineId: "brian@dev.internal", host: "dev-brian" } as const

const peerRpc = async (socket: string, name: string, input: Record<string, unknown> = {}): Promise<{ status: number; body: any }> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}

const stationSource = (prelude: string, terminal: string, id: string, machine: string, actions: string) => `${prelude}import { defineStation, local, ssh } from "tend"
const terminal = ${terminal}
export default defineStation({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(id.toUpperCase())}, machine: ${machine}, actions: { ${actions} } })
`

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("station-actions remote acceptance: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("a station lists the actions a station on the second daemon offers, read from that daemon and naming its host", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-actions-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket, PEER.machineId)
      const world = await openWorld({ peer })
      const write = async (id: string, machine: string, actions: string) => {
        const directory = join(world.stationsRoot, id)
        await mkdir(directory, { recursive: true })
        const terminal = await installTerminal(world, directory)
        await writeFile(join(directory, "tend.station.ts"), stationSource(terminal.import, terminal.terminal, id, machine, actions))
      }
      await write("lister", "local({ terminal })", `pick: { description: "List what may be picked.", input: {}, access: "user", run: (tend) => tend.stations.actions() }`)
      await write("fixer", `ssh({ host: ${JSON.stringify(PEER.host)}, terminal })`,
        `fix: { description: "Fix a thing.", title: "Fix", input: {}, access: "all", run() { return {} } }, mine: { description: "Not another's.", input: {}, run() { return {} } }`)
      await world.host.tick()

      const fixer = { station: "fixer", stationTitle: "FIXER", action: "fix", operation: "actions.fixer.fix", title: "Fix", description: "Fix a thing.", access: "all", delegable: false }
      await until("the fixer station to activate on the peer daemon", async () => {
        await world.host.tick()
        const answer = await peerRpc(peerSocket, "stations.actions")
        return answer.status === 200 && answer.body.actions.length > 0 ? true : undefined
      })
      /* The second daemon answers its own, where it stands. */
      expect((await peerRpc(peerSocket, "stations.actions")).body).toEqual({ actions: [{ ...fixer, runsOn: "here" }] })
      /* The reading daemon's station reads it across the link, naming the host. */
      expect(await expectOk(world, "actions.lister.pick")).toEqual([{ ...fixer, runsOn: { host: PEER.host } }])
      /* A phone, or anything other than the desktop's own hand, is not answered. */
      expect((await peerRpc(peerSocket, "stations.actions", { extra: true })).status).toBe(400)
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
}
