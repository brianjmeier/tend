import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { boardSnapshots, closeWorlds, expectOk, installTerminal, openWorld, TEST_TIMEOUT_MS, until, type WorldPeer } from "./world"
import { startPeerDaemon, type Owned } from "./peer-daemon"

const PEER = { machineId: "brian@dev.internal", host: "dev-brian" } as const
const WORKER_PEER = join(import.meta.dir, "../../examples/stations/delivery-workflow/tests/worker-peer.ts")


if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("prompted remote acceptance: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("the person's prompt to a session standing on the second daemon reaches the prompted section of the station holding it there", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-prompted-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket, PEER.machineId)
      const world = await openWorld({ peer })
      const directory = join(world.stationsRoot, "listener")
      await mkdir(directory, { recursive: true })
      const terminal = await installTerminal(world, directory)
      await writeFile(join(directory, "tend.station.ts"), `import { defineStation, ssh } from "tend"
import { piSessionFileOf, piTransport } from "tend/agents"
${terminal.import}
export default defineStation({ starterBoard: "blank", childRoles: [], id: "listener", title: "Listener",
  machine: ssh({ host: ${JSON.stringify(PEER.host)}, terminal: ${terminal.terminal}, agent: { id: "listener-peer", effort: { kind: "none" }, transport: piTransport(),
    command: ({ stateDir, resume }) => ({ executable: ${JSON.stringify(process.execPath)}, args: [${JSON.stringify(WORKER_PEER)}, "--session", piSessionFileOf(stateDir, resume)], env: { DELIVERY_TEST_HOME: ${JSON.stringify(world.home)} } }) } }),
  prompted: { async run(tend, { session, words }) { await tend.sessions.rename(session.id, { displayName: \`Heard: \${words}\` }) } },
})
`)
      await world.host.tick()
      const session = await until("the listener station to activate on the peer daemon", async () => {
        await world.host.tick()
        return (await expectOk(world, "sessions.spawn", { stationId: "listener", displayName: "Remote", conversation: { keepAlive: false } }).catch(() => undefined)) as { id: string } | undefined
      })
      await expectOk(world, "sessions.prompt", { id: session.id, message: "Fix the flaky test", delivery: "queue", recall: "Fix the flaky test" })
      const board = boardSnapshots(world)
      try {
        for (;;) {
          const seen = (await board.next()).sessions.find((each) => each.id === session.id) as { displayName?: string } | undefined
          if (seen?.displayName === "Heard: Fix the flaky test") break
        }
      } finally {
        await board.close()
      }
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
}
