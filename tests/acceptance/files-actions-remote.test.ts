import { afterEach, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"
import { isVerifiedPlatform, UNVERIFIED_PLATFORM } from "../../examples/file-authoring/rooted-read"
import { closeWorlds, expectOk, installTerminal, openWorld, rpc, TEST_TIMEOUT_MS, until, type WorldPeer } from "./world"
import { startPeerDaemon, type Owned } from "./peer-daemon"

const EXAMPLES = resolve(import.meta.dir, "../../examples")
const PEER = { machineId: "brian@dev.internal", host: "dev-brian" } as const

type Answer = { status: number; body: any }
const peerRpc = async (socket: string, name: string, input: Record<string, unknown> = {}, token?: string): Promise<Answer> => {
  const response = await fetch(`http://tend.local/v1/rpc/${name}`, { unix: socket, method: "POST",
    headers: { "content-type": "application/json", ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) }, body: JSON.stringify(input) })
  const text = await response.text()
  return { status: response.status, body: text ? JSON.parse(text) : undefined }
}
const peerOk = async (socket: string, name: string, input: Record<string, unknown> = {}, token?: string): Promise<any> => {
  const answer = await peerRpc(socket, name, input, token)
  if (answer.status !== 200) throw new Error(`${name} refused with ${answer.status}: ${JSON.stringify(answer.body)}`)
  return answer.body
}
const board = async (socket: string): Promise<any> => {
  const response = await fetch("http://tend.local/v1/board/stream", { unix: socket })
  if (!response.ok || response.body === null) throw new Error(`board stream refused with ${response.status}`)
  const reader = response.body.getReader(), decoder = new TextDecoder()
  let buffered = ""
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) throw new Error("The board stream ended before a snapshot.")
      buffered += decoder.decode(value, { stream: true })
      const lines = buffered.split("\n"); buffered = lines.pop()!
      for (const line of lines) { const frame = JSON.parse(line); if (frame.type === "snapshot") return frame.snapshot }
    }
  } finally { await reader.cancel().catch(() => undefined) }
}

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("files-actions remote acceptance: set TEND_ACCEPTANCE=1", () => {})
} else if (!isVerifiedPlatform()) {
  test.skip(`the files backend refuses this platform: ${UNVERIFIED_PLATFORM}`, () => {})
} else {
  afterEach(closeWorlds)
  test("the shipped files station on a second daemon answers for that machine's files, honestly and only its own", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-files-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket, PEER.machineId)
      const world = await openWorld({ peer })
      const files = join(peerRoot, "sources"); await mkdir(files)
      const exact = "\uFEFFremote😀\r\n"; await writeFile(join(files, "a.ts"), exact)
      await writeFile(join(peerRoot, "outside.ts"), "not a configured root")

      const directory = join(world.stationsRoot, "files")
      await mkdir(join(directory, "source/stations/files"), { recursive: true })
      await mkdir(join(directory, "source/file-authoring"), { recursive: true })
      const terminal = await installTerminal(world, directory)
      await Promise.all([
        ...["tend.station.ts", "backend.ts", "types.ts"].map((file) => cp(join(EXAMPLES, "stations/files", file), join(directory, "source/stations/files", file))),
        ...["rooted-read.ts", "file-reference.ts", "typescript-completion.ts"].map((file) => cp(join(EXAMPLES, "file-authoring", file), join(directory, "source/file-authoring", file))),
      ])
      await writeFile(join(directory, "tend.station.ts"), `${terminal.import}import { defineStation, ssh } from "tend"
import { filesStation } from "./source/stations/files/tend.station"
const terminal = ${terminal.terminal}
const desk = filesStation({ now: () => 0, terminal, roots: ${JSON.stringify([{ name: "project", label: "Project", absolutePath: files }])} })
export default defineStation({ ...desk, machine: ssh({ host: ${JSON.stringify(PEER.host)}, terminal }),
  actions: { ...desk.actions, grantReveal: {
    description: "Grant this session its reveal cue.", access: "user", input: { sessionId: "string" },
    run: (tend, input) => tend.grants.mint({ sessionId: input.sessionId, for: "session", resources: ["@action"], operations: ["actions.files.filesReveal"], epoch: "files-reveal" }),
  } },
})
`)
      await world.host.tick()

      await until("the files station to activate on the peer daemon", async () => {
        await world.host.tick()
        return (await board(peerSocket)).stations.some((station: any) => station.id === "files") ? true : undefined
      })
      const session = await peerOk(peerSocket, "sessions.spawn", { stationId: "files", displayName: "Pair", launch: { executable: "/bin/sleep", args: ["60"] } })
      const token = await until("the peer to persist the session credential", async () => {
        const document = JSON.parse(await readFile(join(peerRoot, "state", STATE_DOCUMENT_FILENAME), "utf8").catch(() => "null"))
        return document?.stations?.find((station: any) => station.id === "files")?.sessions?.find((record: any) => record.id === session.id)?.token as string | undefined
      })
      const merged = await until("the reading daemon to merge the peer's session", async () =>
        (await board(world.socketPath)).stations.find((station: any) => station.id === "files")?.sessions.find((record: any) => record.id === session.id))
      expect(merged.machine).toBe(PEER.machineId)
      expect((await board(world.socketPath)).machinePins).toContainEqual({ stationId: "files", machineId: PEER.host, isThisMachine: false, pinned: PEER.host, declared: PEER.host })

      const file = { sessionId: session.id, machine: PEER.machineId, root: "project", path: "a.ts" }
      const listed = await peerOk(peerSocket, "actions.files.filesList", { sessionId: session.id, root: "project", path: "" })
      expect(listed.entries).toContainEqual({ name: "a.ts", kind: "file" })
      const source = await peerOk(peerSocket, "actions.files.filesRead", file)
      expect(source.text).toBe(exact)
      const save = { ...file, expectedRevision: source.revision, text: "saved on the peer\r\n" }
      expect((await peerOk(peerSocket, "actions.files.filesSave", save)).kind).toBe("saved")
      expect(await readFile(join(files, "a.ts"), "utf8")).toBe("saved on the peer\r\n")
      await writeFile(join(files, "a.ts"), "external")
      expect(await peerOk(peerSocket, "actions.files.filesSave", save)).toEqual({ kind: "conflict", saved: await peerOk(peerSocket, "actions.files.filesRead", file) })
      expect(await readFile(join(files, "a.ts"), "utf8")).toBe("external")

      for (const bad of [{ ...file, machine: "local" }, { ...file, root: "missing" }, { ...file, path: "../outside.ts" }, { ...file, sessionId: "forged" }]) {
        expect((await peerRpc(peerSocket, "actions.files.filesRead", bad)).status, JSON.stringify(bad)).toBe(400)
      }
      expect((await peerRpc(peerSocket, "actions.files.filesList", { sessionId: session.id, root: "missing", path: "" })).status).toBe(400)

      expect(await expectOk(world, "actions.files.filesRead", file)).toEqual({ ...(await peerOk(peerSocket, "actions.files.filesRead", file)), text: "external" })
      expect((await rpc(world, "actions.files.filesRead", { ...file, path: "../outside.ts" })).status).toBe(400)

      const cue = { root: "project", path: "a.ts", note: "Look here" }
      expect((await peerRpc(peerSocket, "actions.files.filesReveal", cue)).body.error.message).toBe("A reveal is the agent’s cue.")
      expect((await peerRpc(peerSocket, "actions.files.filesReveal", cue, token)).body.error.message).toBe("The Tend session credential has no current grant for that procedure.")
      await expectOk(world, "actions.files.grantReveal", { sessionId: session.id })
      const revealed = await peerOk(peerSocket, "actions.files.filesReveal", cue, token)
      expect(revealed.sessionId).toBe(session.id)
      const draw = await until("the reveal cue to reach the reading daemon's board", async () => {
        const station = (await board(world.socketPath)).stations.find((entry: any) => entry.id === "files")
        return station?.draw?.reveal?.[session.id] === undefined ? undefined : station.draw
      })
      expect(draw.reveal[session.id]).toMatchObject({ ...cue, by: "agent", at: revealed.at })
      expect(draw.roots).toEqual([{ name: "project", label: "Project" }])
      expect(draw.lsp.kind).toBe("off")
    } finally {
      await daemon?.stop()
      await rm(peerRoot, { recursive: true, force: true })
    }
  }, TEST_TIMEOUT_MS)
}
