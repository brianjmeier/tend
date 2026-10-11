import { afterAll as removeTemporaryDirectoriesAfterAll } from "bun:test"
import { rm as removeTemporaryDirectory } from "node:fs/promises"

const createdTemporaryDirectories: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const directory = await createTemporaryDirectory(prefix)
  createdTemporaryDirectories.push(directory)
  return directory
}

import { afterEach, expect, test } from "bun:test"
import { chmod, mkdir, mkdtemp as createTemporaryDirectory, readdir, readFile, writeFile } from "node:fs/promises"
import { createConnection } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { createDaemonRuntime } from "../../../apps/daemon/src/runtime/daemon-runtime"
import { daemonLogPathFor } from "../../../apps/daemon/src/runtime/daemon-log"
import { stopByLadder } from "../../../apps/daemon/src/runtime/disposable-subprocess"
import { openStateWriter, STATE_DOCUMENT_FILENAME } from "../../../apps/daemon/src/state/state-writer"
import { emptyStateDocument, type SessionRecord } from "../../../apps/daemon/src/state/state-document"
import { STATE_DOCUMENT_SCHEMA_VERSION } from "../../../apps/daemon/src/state/state-document-version"
import { createLegacyHomeRelayLink, type HomeLink } from "../../../apps/daemon/src/phone/home-link"
import { openSealedLine, type SealSocket } from "../../../apps/daemon/src/phone/seal-client"
import { mintSealKey, sealFingerprint } from "../../../apps/daemon/src/phone/seal"
import { createRelayCore, RELAY_AUTH_GRACE_MS, RELAY_PIPE_HOME_AWAY, type HomeSocket } from "../../../apps/relay/relay-core"
import { startRelay, type Relay } from "../../../apps/relay/relay"
import { parseBuildVersion } from "../../../packages/protocol/src/build-version"
import { testClock } from "../../../packages/protocol/src/test-clock"
import { TEND_BUILD_ID } from "../../../packages/protocol/src/wire-vocabulary"

const nextBuildIdAfter = (buildId: string): string => {
  const version = parseBuildVersion(buildId)
  if (version === undefined) throw new Error(`Cannot derive a newer build id from ${buildId}.`)
  if (version.prerelease.length === 0) return `${version.major}.${version.minor}.${version.patch + 1}`
  const prerelease = [...version.prerelease]
  const last = prerelease.at(-1)
  if (typeof last === "number") prerelease[prerelease.length - 1] = last + 1
  else prerelease.push(0)
  return `${version.major}.${version.minor}.${version.patch}-${prerelease.join(".")}`
}

const NEWER_BUILD_ID = nextBuildIdAfter(TEND_BUILD_ID)

const runtimes: ReturnType<typeof createDaemonRuntime>[] = []
const running: Array<{ stop(): Promise<void> | void }> = []
afterEach(async () => {
  for (const item of running.splice(0)) await item.stop()
  for (const runtime of runtimes.splice(0)) await runtime.dispose()
})
const runtimeOf = () => { const runtime = createDaemonRuntime(); runtimes.push(runtime); return runtime }

const until = async (condition: () => boolean, _what: string): Promise<void> => {
  while (!condition()) await Bun.sleep(10)
}

const alive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true } catch { return false }
}


const privateStateDirectory = async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-fault-harness-state-"))
  await chmod(directory, 0o700)
  return directory
}

const recordingLog = () => {
  const lines: Array<{ level: "info" | "warn" | "error"; message: string; detail?: string }> = []
  const at = (level: "info" | "warn" | "error") => (message: string, detail?: unknown) => {
    lines.push({ level, message, ...(detail === undefined ? {} : { detail: detail instanceof Error ? detail.message : String(detail) }) })
  }
  return { lines, info: at("info"), warn: at("warn"), error: at("error") }
}

test("a corrupt state document is set aside, named in the log, and the daemon boots empty (CS-05)", async () => {
  const runtime = runtimeOf()
  const directory = await privateStateDirectory()
  const path = join(directory, STATE_DOCUMENT_FILENAME)
  await writeFile(path, "{ this is not json", { mode: 0o600 })
  const log = recordingLog()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log })
  expect(writer.current()).toMatchObject({ revision: 1, stations: [] })
  const rejected = (await readdir(directory)).filter((name) => name.startsWith(`${STATE_DOCUMENT_FILENAME}.rejected-`))
  expect(rejected).toHaveLength(1)
  expect(await readFile(join(directory, rejected[0]!), "utf8")).toBe("{ this is not json")
  expect(log.lines[0]).toMatchObject({
    level: "error",
    message: `The state document at ${path} was refused and set aside as ${join(directory, rejected[0]!)}.`,
    detail: `The state document at ${path} is not valid JSON.`,
  })
  await writer.write((document) => document)
  await writer.close()

  await writeFile(path, '{"revision": 3, "stations": [', { mode: 0o600 })
  const later = recordingLog()
  const reopened = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log: later })
  expect(reopened.current()).toMatchObject({ revision: 2, stations: [] })
  expect(later.lines.map((line) => line.level)).toEqual(["error", "warn"])
  expect(later.lines[0]?.detail).toBe(`The state document at ${path} is not valid JSON.`)
  expect(later.lines[1]?.message).toBe(
    `Booting from the kept state document ${path}.1 (revision 1); set aside: ${later.lines[0]?.message.match(/set aside as (.*)\.$/)?.[1]}.`,
  )
  await reopened.close()
})

test("a state document written by a newer build refuses to boot, names both builds, and is left in place", async () => {
  const runtime = runtimeOf()
  const directory = await privateStateDirectory()
  const path = join(directory, STATE_DOCUMENT_FILENAME)
  expect(TEND_BUILD_ID).not.toBe(NEWER_BUILD_ID)

  const newerSchema = JSON.stringify({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION + 1, buildId: NEWER_BUILD_ID, ...emptyStateDocument() })
  await writeFile(path, newerSchema, { mode: 0o600 })
  const log = recordingLog()
  const refusal = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log }).catch((error: unknown) => error)
  expect(refusal).toBeInstanceOf(Error)
  expect((refusal as Error).message).toBe(
    `The state document at ${path} was refused: The state document is schema version ${STATE_DOCUMENT_SCHEMA_VERSION + 1}, ` +
      `written by build ${NEWER_BUILD_ID}; this build (${TEND_BUILD_ID}) understands schema version ${STATE_DOCUMENT_SCHEMA_VERSION} at most. ` +
      "It was left in place: a newer build wrote it, it is not corrupt. " +
      `Run Tend ${NEWER_BUILD_ID} or newer, or restore state written by Tend ${TEND_BUILD_ID}.`,
  )
  expect(await readFile(path, "utf8")).toBe(newerSchema)
  expect(log.lines).toEqual([{ level: "error", message: `The state document at ${path} was refused; it stays in place.`, detail: expect.stringContaining("schema version") }])

  const newerBuild = JSON.stringify({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: NEWER_BUILD_ID, ...emptyStateDocument() })
  await writeFile(path, newerBuild, { mode: 0o600 })
  const buildRefusal = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory }).catch((error: unknown) => error)
  expect(buildRefusal).toBeInstanceOf(Error)
  expect((buildRefusal as Error).message).toBe(
    `The state document at ${path} was refused: The state document was last written by build ${NEWER_BUILD_ID}; ` +
      `this build (${TEND_BUILD_ID}) is older and refuses to write it. ` +
      "It was left in place: a newer build wrote it, it is not corrupt. " +
      `Run Tend ${NEWER_BUILD_ID} or newer, or restore state written by Tend ${TEND_BUILD_ID}.`,
  )
  expect(await readFile(path, "utf8")).toBe(newerBuild)
  expect((await readdir(directory)).filter((name) => name.includes(".rejected-"))).toEqual([])

  const unorderable = JSON.stringify({ schemaVersion: STATE_DOCUMENT_SCHEMA_VERSION, buildId: "dev.a1b2c3d", ...emptyStateDocument(), revision: 7 })
  await writeFile(path, unorderable, { mode: 0o600 })
  const read = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory, log: recordingLog() })
  expect(read.current()).toMatchObject({ revision: 7, stations: [] })
  expect((await readdir(directory)).filter((name) => name.includes(".rejected-"))).toEqual([])
  await read.close()
})

test("a conversation's draft survives the writer's restart: it is the document's, not the socket's", async () => {
  const directory = await privateStateDirectory()
  const session: SessionRecord = {
    id: "sess-a1",
    callsign: "called-sess-a1",
    identityRevision: 0,
    displayName: "PR #15",
    alive: false,
    machine: "local",
    terminal: "zellij",
    terminalSessionId: null,
    token: "a".repeat(32),
    launch: { executable: "pi" },
    card: { station: null, agent: null },
    run: {
      kind: "conversation", keepAlive: false,
      program: "pi",
      sessionFile: join(directory, "sess-a1.jsonl"),
      summary: { status: "idle", revision: 4, epoch: 1, pendingRequests: 0 },
      draft: "half a thought, unsent when the daemon went",
    },
  }
  {
    const runtime = runtimeOf()
    const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
    await writer.write((document) => ({
      ...document,
      stations: [{ id: "workers", title: "Workers", updatedRevision: 1, draw: null, view: null, conditions: [], sessions: [session] }],
    }))
    await writer.close()
    await runtime.dispose()
    runtimes.pop()
  }
  const runtime = runtimeOf()
  const writer = await openStateWriter({ now: testClock({ startsAt: 1_000_000_000_000 }).now, scope: runtime.scope("writer"), stateDirectory: directory })
  const restored = writer.current().stations[0]?.sessions[0]
  expect(restored?.run).toEqual(session.run)
  await writer.close()
})


const idleChild = async (trapTerm: boolean) => {
  const child = Bun.spawn(
    [process.execPath, "-e", `${trapTerm ? 'process.on("SIGTERM", () => {});' : ""} console.log("ready"); setInterval(() => {}, 1000)`],
    { stdin: "ignore", stdout: "pipe", stderr: "ignore" },
  )
  await readLine(child.stdout, "ready")
  return child
}

const readLine = async (stream: ReadableStream<Uint8Array>, expected: string): Promise<string> => {
  const reader = stream.getReader()
  let line = ""
  while (!line.includes("\n")) {
    const { value, done } = await reader.read()
    if (done) throw new Error(`the child ended before printing ${expected}`)
    line += new TextDecoder().decode(value)
  }
  reader.releaseLock()
  const first = line.slice(0, line.indexOf("\n")).trim()
  if (!first.startsWith(expected)) throw new Error(`the child printed ${JSON.stringify(first)}, not ${expected}`)
  return first
}

test("a child that ignores TERM is killed at the ladder's next rung, and its exit is observed", async () => {
  const child = await idleChild(true)
  const clock = testClock({ startsAt: 0 })
  const signals: string[] = []
  const stopping = stopByLadder(
    (signal) => { signals.push(signal); child.kill(signal) },
    child.exited,
    { ladder: [{ signal: "SIGTERM", graceMs: 300 }, { signal: "SIGKILL", graceMs: 2_000 }], sleep: clock.wait },
  )
  while (clock.armed() === 0) await new Promise(resolve => setImmediate(resolve))
  expect(signals).toEqual(["SIGTERM"])
  expect(clock.pending()).toEqual([300])
  await clock.advance(300)
  expect(await stopping).toBe(true)
  expect(signals).toEqual(["SIGTERM", "SIGKILL"])
  expect(child.signalCode).toBe("SIGKILL")
  expect(alive(child.pid)).toBe(false)
})

test("a polite child leaves on TERM and the ladder never climbs", async () => {
  const child = await idleChild(false)
  const signals: string[] = []
  expect(await stopByLadder((signal) => { signals.push(signal); child.kill(signal) }, child.exited, {
    ladder: [{ signal: "SIGTERM", graceMs: 2_000 }, { signal: "SIGKILL", graceMs: 500 }], sleep: testClock({ startsAt: 0 }).wait,
  })).toBe(true)
  expect(signals).toEqual(["SIGTERM"])
  expect(child.signalCode).toBe("SIGTERM")
})

const parentScript = join(import.meta.dir, "owned-child-parent.ts")

const ownedChildParent = async () => {
  const parent = Bun.spawn([process.execPath, parentScript], { stdin: "ignore", stdout: "pipe", stderr: "inherit" })
  const line = await readLine(parent.stdout, "child ")
  const childPid = Number(line.split(" ")[1])
  running.push({ stop: () => { for (const pid of [parent.pid, childPid]) { if (alive(pid)) process.kill(pid, "SIGKILL") } } })
  expect(alive(childPid)).toBe(true)
  return { parent, childPid }
}

test("a unit restart that TERMs only the daemon (KillMode=process) still takes its child down: the drain owns it", async () => {
  const { parent, childPid } = await ownedChildParent()
  parent.kill("SIGTERM")
  expect(await parent.exited).toBe(0)
  await until(() => !alive(childPid), "the owned child to be reaped by the drain")
})

test("a unit restart that KILLs the daemon orphans its child: nothing adopts it (CS-04's gap, pinned)", async () => {
  const { parent, childPid } = await ownedChildParent()
  parent.kill("SIGKILL")
  await parent.exited
  await Bun.sleep(200)
  expect(alive(childPid)).toBe(true)
  process.kill(childPid, "SIGKILL")
  await until(() => !alive(childPid), "the orphan to be gone")
})


const HOME_A = "abcdefghijklmnopqrstuvwxyz"
const HOME_B = "zyxwvutsrqponmlkjihgfedcba"
const relayOn = (options: Parameters<typeof startRelay>[0] = {}): Relay => {
  const relay = startRelay({ hostname: "127.0.0.1", port: 0, publicUrl: "https://relay.test", ...options })
  running.push(relay)
  return relay
}
const answerLikeTheArm = async (request: Request): Promise<Response> =>
  Response.json({ ok: true, path: new URL(request.url).pathname })

test("a home the relay refuses enters a terminal state, says why, and stops dialing", async () => {
  const relay = relayOn({ allowedHomes: [HOME_A] })
  let dials = 0
  const link: HomeLink = createLegacyHomeRelayLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: runtimeOf().scope("services"),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: { id: HOME_B, secret: "0".repeat(64) },
    answer: answerLikeTheArm,
    dial: (url) => { dials += 1; return new WebSocket(url) as unknown as ReturnType<NonNullable<Parameters<typeof createLegacyHomeRelayLink>[0]["dial"]>> },
  })
  running.push(link)
  link.connect()
  await until(() => link.status().connection?.kind === "exhausted", "the terminal refusal")
  const status = link.status()
  expect(status.state).toBe("failed")
  expect(status.detail).toContain("home not allowed")
  expect(relay.connectedHomes()).toEqual([])
  const seen = dials
  await Bun.sleep(300)
  expect(dials).toBe(seen)
  link.connect()
  await until(() => dials > seen, "a dial by hand")
})

test("a phone's line to a home that is away is closed home-away, before and during", async () => {
  const relay = relayOn()
  const key = await mintSealKey(crypto.subtle)
  const fingerprint = await sealFingerprint(crypto.subtle, key.publicJwk)

  const absent = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME_A}/pipe`) as unknown as SealSocket
  const refused = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket: absent, fingerprint, handshakeTimeoutMs: 3_000 }).catch((error: unknown) => error)
  expect(refused).toMatchObject({ code: RELAY_PIPE_HOME_AWAY })
  expect(String((refused as Error).message)).toContain("home-away")

  const link = createLegacyHomeRelayLink({ timers: testClock({ startsAt: 0 }).timers, now: testClock({ startsAt: 0 }).now,
    scope: runtimeOf().scope("services"),
    relayUrl: `ws://127.0.0.1:${relay.port}/hosts`,
    identity: { id: HOME_A, secret: "0".repeat(64) },
    answer: answerLikeTheArm,
    sealKey: key,
  })
  running.push(link)
  link.connect()
  await until(() => link.status().state === "connected", "the home to connect")
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/h/${HOME_A}/pipe`) as unknown as SealSocket
  const line = await openSealedLine({ timers: testClock({ startsAt: 0 }).timers, socket, fingerprint })
  expect((await line.fetch("/v1/health")).status).toBe(200)
  link.disconnect()
  expect(await line.closed).toEqual({ code: RELAY_PIPE_HOME_AWAY, reason: "home-away" })
  const late = await line.fetch("/v1/health").catch((error: unknown) => error)
  expect(late).toMatchObject({ code: RELAY_PIPE_HOME_AWAY })
})


const homeSocket = () => {
  const closes: Array<{ code?: number; reason?: string }> = []
  const sent: string[] = []
  const socket: HomeSocket = {
    send: (data) => { sent.push(typeof data === "string" ? data : "<bytes>") },
    close: (code, reason) => { closes.push({ code, reason }) },
  }
  return { socket, closes, sent }
}

test("the relay core expires an unauthenticated socket at the grace, so the Worker's door expires one like the Bun relay's", async () => {
  const clock = testClock({ startsAt: 0 })
  const core = createRelayCore({ now: clock.now, timers: clock.timers })
  const silent = homeSocket()
  const session = core.homeOpened(silent.socket)
  expect(clock.pending()).toEqual([RELAY_AUTH_GRACE_MS])
  await clock.advance(RELAY_AUTH_GRACE_MS - 1)
  expect(silent.closes).toEqual([])
  await clock.advance(1)
  expect(silent.closes).toEqual([{ code: 4401, reason: "auth first" }])
  expect(session.authenticated).toBe(false)
  expect(clock.armed()).toBe(0)

  const brief = homeSocket()
  core.homeOpened(brief.socket).closed()
  expect(clock.armed()).toBe(0)
  await clock.advance(RELAY_AUTH_GRACE_MS)
  expect(brief.closes).toEqual([])
  core.stop()
})

test("the Bun relay's hosts door closes a silent socket 4401 through the core's grace", async () => {
  const relay = relayOn({ authGraceMs: 50 })
  const socket = new WebSocket(`ws://127.0.0.1:${relay.port}/hosts`)
  const closed = new Promise<{ code: number; reason: string }>((resolve) => {
    socket.addEventListener("close", (event) => resolve({ code: event.code, reason: event.reason }))
  })
  await new Promise<void>((resolve) => socket.addEventListener("open", () => resolve()))
  expect(await closed).toEqual({ code: 4401, reason: "auth first" })
})

removeTemporaryDirectoriesAfterAll(async () => {
  await Promise.all(createdTemporaryDirectories.splice(0).map((directory) => removeTemporaryDirectory(directory, { recursive: true, force: true })))
})

const DAEMON_READY_BOUND_MS = 15_000

test("a daemon SIGTERMed while a committed update hold stands drains cleanly and stamps what it left running", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-fault-harness-hold-"))
  const stateDirectory = join(root, "state")
  const stationsDirectory = join(root, "stations")
  const socketPath = join(stateDirectory, "tend.sock")
  await mkdir(stationsDirectory)
  const daemon = Bun.spawn([
    process.execPath, new URL("../../../apps/daemon/src/bootstrap/daemon-sidecar.ts", import.meta.url).pathname,
    "--socket-path", socketPath,
    "--stations-directory", stationsDirectory,
    "--linux-runtime-path", join(root, "unused-linux-runtime.gz"),
    "--linux-daemon-bundle-path", join(root, "unused-linux-daemon.mjs"),
    "--linux-artifact-descriptor-path", join(root, "unused-linux-artifact.json"),
  ], { env: { ...process.env, CLOUDSDK_CONFIG: root }, stdout: "ignore", stderr: "pipe" })
  running.push({ stop: async () => { daemon.kill("SIGKILL"); await daemon.exited } })
  const stderr = new Response(daemon.stderr).text()
  const local = (path: string, init: RequestInit = {}) => fetch(`http://tend.local${path}`, { ...init, unix: socketPath } as RequestInit)
  const readyBy = performance.now() + DAEMON_READY_BOUND_MS
  for (;;) {
    if ((await local("/v1/health").catch(() => undefined))?.ok) break
    if (daemon.exitCode !== null) throw new Error(`The daemon exited ${daemon.exitCode} before it was ready: ${await stderr}`)
    if (performance.now() > readyBy) throw new Error(`The daemon was not ready within ${DAEMON_READY_BOUND_MS} ms.`)
    await Bun.sleep(20)
  }
  const hold = createConnection(socketPath)
  let heard = ""
  const ready = new Promise<string>((resolve, reject) => {
    hold.on("error", reject)
    hold.on("data", chunk => {
      heard += chunk.toString()
      const lease = /ready ([0-9a-f-]{36})\n/.exec(heard)?.[1]
      if (lease !== undefined) resolve(lease)
    })
  })
  hold.on("connect", () => hold.write("GET /v1/update/hold-when-idle HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n"))
  const lease = await ready
  const committed = await local("/v1/rpc/updates.commit", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lease }) })
  expect(committed.status).toBe(200)

  daemon.kill("SIGTERM")
  expect(await daemon.exited).toBe(0)
  hold.destroy()
  const stamps = (await readFile(daemonLogPathFor(stateDirectory), "utf8")).split("\n").filter(line => line.includes("draining"))
  expect(stamps.at(-1)).toEndWith("SIGTERM received; draining with conversations 0, remote operations 0, deploy none.")
})
