/**
 * DAY-07 across two daemons over their real Unix transport: the world's
 * reading daemon and a second sidecar process started as
 * `brian@dev.internal`. A station declared `ssh({ host })` activates on the
 * second daemon.
 *
 * - `tend.stations.actions()` on the reading daemon lists what that station
 *   offers another station's agents, read across the link and naming the host.
 * - An agent of a station on the reading daemon calls it under a grant its
 *   own station minted there (Brian, 2026-10-02): the reading daemon admits
 *   the call — grant, review, journal — and forwards it; the hosting daemon
 *   still judges access and confirmation itself.
 *
 * SSH transport remains unproven here, as in files-actions-remote.
 */
import { afterEach, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"
import { encodeForwardedAgent } from "../../apps/daemon/src/transport/daemon-forwarded-agent"
import { closeWorlds, expectOk, installTerminal, openWorld, rpc, TEST_TIMEOUT_MS, until, type World, type WorldPeer } from "./world"
import { startPeerDaemon, type Owned } from "./peer-daemon"

const PEER = { machineId: "brian@dev.internal", host: "dev-brian" } as const

const peerRpc = async (socket: string, name: string, input: Record<string, unknown> = {}, authorization?: string): Promise<{ status: number; body: any }> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST",
    headers: { "content-type": "application/json", ...(authorization === undefined ? {} : { authorization }) }, body: JSON.stringify(input) })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}

const stationSource = (prelude: string, terminal: string, id: string, machine: string, actions: string) => `${prelude}import { defineStation, local, ssh } from "tend"
const terminal = ${terminal}
export default defineStation({ id: ${JSON.stringify(id)}, title: ${JSON.stringify(id.toUpperCase())}, machine: ${machine}, actions: { ${actions} } })
`

const LISTER = `
  pick: { description: "List what may be picked.", input: {}, access: "user", run: (tend) => tend.stations.actions() },
  grant: { description: "Grant a session fix.", input: { sessionId: "string" }, access: "user",
    run: async (tend, input) => { await tend.grants.mint({ sessionId: input.sessionId, for: "session", resources: ["@action"], operations: ["actions.fixer.fix"], epoch: "fix-1" }); return {} } },`
const FIXER = `
  fix: { description: "Fix a thing.", title: "Fix", input: {}, access: "all", run(_tend, _input, ctx) { return { caller: ctx.caller } } },
  fixMore: { description: "Fix more.", input: {}, access: "all", run() { return {} } },
  close: { description: "Close it.", input: { confirmed: { type: "boolean", optional: true } }, access: "all", confirm: "confirmed", run() { return {} } },
  mine: { description: "Its own agents only.", input: {}, run() { return {} } },`

const sessionToken = async (world: World, stationId: string, sessionId: string): Promise<string> =>
  until("the reading daemon to persist the session credential", async () => {
    const document = JSON.parse(await readFile(join(world.stateDirectory, STATE_DOCUMENT_FILENAME), "utf8").catch(() => "null"))
    return document?.stations?.find((station: any) => station.id === stationId)?.sessions?.find((record: any) => record.id === sessionId)?.token as string | undefined
  })

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("station-actions remote acceptance: set TEND_ACCEPTANCE=1", () => {})
} else {
  afterEach(closeWorlds)
  test("a station lists, and its agent calls under its grant, the actions a station on the second daemon offers", async () => {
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
      await write("lister", "local({ terminal })", LISTER)
      await write("fixer", `ssh({ host: ${JSON.stringify(PEER.host)}, terminal })`, FIXER)
      await world.host.tick()
      await until("the fixer station to activate on the peer daemon", async () => {
        await world.host.tick()
        const answer = await peerRpc(peerSocket, "stations.actions")
        return answer.status === 200 && answer.body.actions.length > 0 ? true : undefined
      })

      /* The listing: the second daemon answers its own where it stands; the reading daemon's station reads it across the link, naming the host. */
      const listed = (action: string, extra: Record<string, unknown> = {}) =>
        ({ station: "fixer", stationTitle: "FIXER", action, operation: `actions.fixer.${action}`, description: extra.description, access: "all", delegable: false, ...extra })
      const fixer = [listed("fix", { title: "Fix", description: "Fix a thing." }), listed("fixMore", { description: "Fix more." }), listed("close", { description: "Close it.", confirm: "confirmed" })]
      expect((await peerRpc(peerSocket, "stations.actions")).body).toEqual({ actions: fixer.map((each) => ({ ...each, runsOn: "here" })) })
      expect(await expectOk(world, "actions.lister.pick")).toEqual(fixer.map((each) => ({ ...each, runsOn: { host: PEER.host } })))

      /* The call: granted, it crosses and the hosting daemon runs it for that agent. */
      const session = await expectOk(world, "sessions.spawn", { stationId: "lister", displayName: "Assistant", launch: { executable: "/bin/sleep", args: ["60"] } })
      const token = await sessionToken(world, "lister", session.id)
      expect((await rpc(world, "actions.fixer.fix", {}, token)).body).toMatchObject({ error: { message: "The Tend session credential has no current grant for that procedure." } })
      await expectOk(world, "actions.lister.grant", { sessionId: session.id })
      expect(await expectOk(world, "actions.fixer.fix", {}, token)).toEqual({ caller: { kind: "agent", sessionId: session.id } })
      /* Ungranted, or unlisted, it never crosses: the reading daemon refuses. */
      expect((await rpc(world, "actions.fixer.fixMore", {}, token)).body.error.message).toBe("The Tend session credential has no current grant for that procedure.")
      expect((await rpc(world, "actions.fixer.mine", {}, token)).body.error.message).toBe("The Tend session credential cannot reach that procedure.")

      /* The hosting daemon still judges access and confirmation on its own. */
      const forwarded = encodeForwardedAgent({ sessionId: session.id, stationId: "lister" })
      expect(await peerRpc(peerSocket, "actions.fixer.fix", {}, forwarded)).toEqual({ status: 200, body: { caller: { kind: "agent", sessionId: session.id } } })
      expect((await peerRpc(peerSocket, "actions.fixer.mine", {}, forwarded)).body.error.message).toBe("The Tend session credential cannot reach that procedure.")
      expect((await peerRpc(peerSocket, "actions.fixer.close", {}, forwarded)).body.error.message).toContain("asks for confirmation")
      /* A forwarded identity reaches action routes only, well-formed; a session credential the hosting daemon never issued reaches nothing. */
      expect((await peerRpc(peerSocket, "stations.actions", {}, forwarded)).status).toBe(400)
      expect((await peerRpc(peerSocket, "actions.fixer.fix", {}, "Tend-Forwarded not-json")).status).toBe(400)
      expect((await peerRpc(peerSocket, "actions.fixer.fix", {}, `Bearer ${token}`)).status).toBe(400)
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
}
