/**
 * Remote-daemon file custody, not SSH transport.
 *
 * Two owned daemons over their real Unix transport: the world's reading daemon
 * and a second sidecar process started as `brian@dev.internal`. The shipped
 * pairing context (examples/contexts/pairing, byte-identical sources) declares
 * `ssh({ host })`; the world resolves that alias to the sidecar's socket, so
 * the context activates on the SECOND daemon and its files verbs answer for
 * that daemon's configured root. There is no SSH host, tunnel or login here —
 * the peer is a local process reached through a socket. What this proves is
 * custody: the owning daemon reads, saves, refuses and cues its own files, its
 * sessions carry its machine id honestly, the reading daemon's action router
 * forwards the same verbs to it over the socket, and the local renderer sees
 * the cue in the region draw it reads. SSH transport remains unproven here.
 */
import { afterEach, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { STATE_DOCUMENT_FILENAME } from "../../apps/daemon/src/state/state-writer"
import { isVerifiedPlatform, UNVERIFIED_PLATFORM } from "../../examples/file-authoring/rooted-read"
import { closeWorlds, expectOk, installTerminal, openWorld, rpc, TEST_TIMEOUT_MS, until, type WorldPeer } from "./world"

const daemonSource = resolve(import.meta.dir, "../../apps/daemon/src")
const EXAMPLES = resolve(import.meta.dir, "../../examples")
/** The peer as the world knows it: a canonical id on the wire, an authored alias in the source. */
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
/** The first snapshot a renderer reading this socket's board stream would draw from. */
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

type Owned = { stop(): Promise<void> }
/** One owned sidecar daemon process, ready on its socket; stop asserts a clean exit. */
const startPeerDaemon = async (root: string, socket: string): Promise<Owned> => {
  const state = join(root, "state"), contexts = join(root, "contexts"), manifest = join(root, "artifact-manifest")
  for (const path of [state, contexts]) await mkdir(path, { mode: 0o700 })
  await writeFile(manifest, `runtime ${"a".repeat(64)}\ndaemon ${"b".repeat(64)}\n`, { mode: 0o600 })
  const child = Bun.spawn([process.execPath, join(daemonSource, "bootstrap/daemon-sidecar.ts"), "--socket-path", socket, "--state-directory", state,
    "--contexts-directory", contexts, "--machine-id", PEER.machineId, "--artifact-manifest-path", manifest], { stdout: "pipe", stderr: "pipe", stdin: "ignore" })
  const output = new Response(child.stdout).text(), errors = new Response(child.stderr).text()
  let stopped: Promise<void> | undefined
  const stop = () => stopped ??= (async () => {
    child.kill("SIGTERM")
    const exited = await Promise.race([child.exited, Bun.sleep(8000).then(() => undefined)])
    if (exited === undefined) { child.kill("SIGKILL"); await child.exited }
    await output
    expect(exited, await errors).toBe(0)
  })()
  for (let attempt = 0; attempt < 400; attempt++) {
    const response = await fetch("http://tend.local/v1/health", { unix: socket }).catch(() => undefined)
    await response?.arrayBuffer()
    if (response?.ok) return { stop }
    if (child.exitCode !== null) throw new Error(`The peer daemon exited ${child.exitCode}: ${await errors}`)
    await Bun.sleep(25)
  }
  await stop().catch(() => undefined)
  throw new Error("The peer daemon did not become ready.")
}

if (process.env.TEND_ACCEPTANCE !== "1") {
  test.skip("pairing remote acceptance: set TEND_ACCEPTANCE=1", () => {})
} else if (!isVerifiedPlatform()) {
  test.skip(`pairing file backend refuses this platform: ${UNVERIFIED_PLATFORM}`, () => {})
} else {
  afterEach(closeWorlds)
  test("the shipped pairing context on a second daemon answers for that machine's files, honestly and only its own", async () => {
    const peerRoot = await mkdtemp(join(await realpath(tmpdir()), "tend-pairing-peer-"))
    const peerSocket = join(peerRoot, "dev.sock"), peer: WorldPeer = { ...PEER, socketPath: peerSocket }
    let daemon: Owned | undefined
    try {
      daemon = await startPeerDaemon(peerRoot, peerSocket)
      const world = await openWorld({ peer })
      /* The files the peer owns: a root configured on the context, under the
         peer's tree, nowhere the world's daemon was told about. */
      const files = join(peerRoot, "sources"); await mkdir(files)
      const exact = "\uFEFFremote😀\r\n"; await writeFile(join(files, "a.ts"), exact)
      await writeFile(join(peerRoot, "outside.ts"), "not a configured root")

      /* The shipped desk, byte-identical; the wrapper says only where it stands. */
      const directory = join(world.contextsRoot, "pairing")
      await mkdir(join(directory, "source/contexts/pairing"), { recursive: true })
      await mkdir(join(directory, "source/file-authoring"), { recursive: true })
      const terminal = await installTerminal(world, directory)
      await Promise.all([
        ...["tend.context.ts", "backend.ts", "types.ts"].map((file) => cp(join(EXAMPLES, "contexts/pairing", file), join(directory, "source/contexts/pairing", file))),
        ...["rooted-read.ts", "file-reference.ts", "typescript-completion.ts"].map((file) => cp(join(EXAMPLES, "file-authoring", file), join(directory, "source/file-authoring", file))),
      ])
      await writeFile(join(directory, "tend.context.ts"), `${terminal.import}import { defineContext, ssh } from "tend"
import { pairingContext } from "./source/contexts/pairing/tend.context"
const terminal = ${terminal.terminal}
const desk = pairingContext({ terminal, roots: ${JSON.stringify([{ name: "project", label: "Project", absolutePath: files }])} })
export default defineContext({ ...desk, machine: ssh({ host: ${JSON.stringify(PEER.host)}, terminal }) })
`)
      await world.host.tick()

      /* Activation is the peer's word first, then the reading daemon's merge of it. */
      await until("the pairing context to activate on the peer daemon", async () => {
        await world.host.tick()
        return (await board(peerSocket)).contexts.some((context: any) => context.id === "pairing") ? true : undefined
      })
      const session = await peerOk(peerSocket, "sessions.spawn", { contextId: "pairing", displayName: "Pair", launch: { executable: "/bin/sleep", args: ["60"] } })
      const token = await until("the peer to persist the session credential", async () => {
        const document = JSON.parse(await readFile(join(peerRoot, "state", STATE_DOCUMENT_FILENAME), "utf8").catch(() => "null"))
        return document?.contexts?.find((context: any) => context.id === "pairing")?.sessions?.find((record: any) => record.id === session.id)?.token as string | undefined
      })
      const merged = await until("the reading daemon to merge the peer's session", async () =>
        (await board(world.socketPath)).contexts.find((context: any) => context.id === "pairing")?.sessions.find((record: any) => record.id === session.id))
      expect(merged.machine).toBe(PEER.machineId)
      expect((await board(world.socketPath)).machinePins).toContainEqual({ contextId: "pairing", pinned: PEER.host, declared: PEER.host })

      /* Custody: the owning daemon lists, reads, saves and reports the exact
         external conflict for its own root. */
      const file = { sessionId: session.id, machine: PEER.machineId, root: "project", path: "a.ts" }
      const listed = await peerOk(peerSocket, "actions.pairing.filesList", { sessionId: session.id, root: "project", path: "" })
      expect(listed.entries).toContainEqual({ name: "a.ts", kind: "file" })
      const source = await peerOk(peerSocket, "actions.pairing.filesRead", file)
      expect(source.text).toBe(exact)
      const save = { ...file, expectedRevision: source.revision, text: "saved on the peer\r\n" }
      expect((await peerOk(peerSocket, "actions.pairing.filesSave", save)).kind).toBe("saved")
      expect(await readFile(join(files, "a.ts"), "utf8")).toBe("saved on the peer\r\n")
      await writeFile(join(files, "a.ts"), "external")
      expect(await peerOk(peerSocket, "actions.pairing.filesSave", save)).toEqual({ kind: "conflict", saved: await peerOk(peerSocket, "actions.pairing.filesRead", file) })
      expect(await readFile(join(files, "a.ts"), "utf8")).toBe("external")

      /* Identity is carried honestly: the local literal is a mismatch on the
         peer, and an unconfigured root and a path outside the root are refused. */
      for (const bad of [{ ...file, machine: "local" }, { ...file, root: "missing" }, { ...file, path: "../outside.ts" }, { ...file, sessionId: "forged" }]) {
        expect((await peerRpc(peerSocket, "actions.pairing.filesRead", bad)).status, JSON.stringify(bad)).toBe(400)
      }
      expect((await peerRpc(peerSocket, "actions.pairing.filesList", { sessionId: session.id, root: "missing", path: "" })).status).toBe(400)

      /* The local renderer's real path: the reading daemon hosts nothing for
         this desk, so its action router forwards the call to the owning
         daemon, whose bytes — and whose refusal — come back on the local socket. */
      expect(await expectOk(world, "actions.pairing.filesRead", file)).toEqual({ ...(await peerOk(peerSocket, "actions.pairing.filesRead", file)), text: "external" })
      expect((await rpc(world, "actions.pairing.filesRead", { ...file, path: "../outside.ts" })).status).toBe(400)

      /* The agent's cue lands in the region draw the local renderer reads. */
      const cue = { root: "project", path: "a.ts", note: "Look here" }
      expect((await peerRpc(peerSocket, "actions.pairing.filesReveal", cue)).status).toBe(400)
      const revealed = await peerOk(peerSocket, "actions.pairing.filesReveal", cue, token)
      expect(revealed.sessionId).toBe(session.id)
      const draw = await until("the reveal cue to reach the reading daemon's board", async () => {
        const context = (await board(world.socketPath)).contexts.find((entry: any) => entry.id === "pairing")
        return context?.draw?.reveal?.[session.id] === undefined ? undefined : context.draw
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
