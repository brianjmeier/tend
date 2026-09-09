/** Matched, isolated resource observations. See runtime-resources.md. */
import { createHash } from "node:crypto"
import { chmod, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises"
import { createConnection, createServer, type Server, type Socket } from "node:net"
import { dirname, join, relative, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import type { DaemonRuntime, DaemonScope } from "../../apps/daemon/src/runtime/daemon-runtime"
import type { StateDocument } from "../../apps/daemon/src/state/state-document"
import type { SshProcess, SshProcessRunner } from "../../apps/daemon/src/machines/machine-ssh"

type Manifest = {
  frozenSource: string
  head?: string
  files: Record<string, { sha256: string; mode?: number }>
}
type Workload = "ssh" | "streams" | "publication"
type Resources = {
  processes: number
  sockets: number
  timers: number
  subscriptions: number
  replies: number
  readers: number
}
const workloads: Workload[] = ["ssh", "streams", "publication"]
// Short Unix paths are part of OpenSSH's real endpoint contract, so every
// fixture endpoint lives under the platform's private temporary root: macOS
// resolves /tmp to /private/tmp, Linux keeps /tmp. Each worker owns one unique
// 0700 directory there; a transport child refuses any endpoint outside it.
const privateRoot = process.platform === "darwin" ? "/private/tmp" : "/tmp"
const fixturePrefix = `${privateRoot}/trr-`
const nativeLsof = ["/usr/sbin/lsof", "/usr/bin/lsof"].find(path => Bun.file(path).size > 0) ?? Bun.which("lsof")
const digest = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex")
const invariant: (condition: unknown, message: string) => asserts condition = (condition, message) => {
  if (!condition) throw new Error(message)
}
const bounded = async <T>(work: Promise<T>, description: string, ms = 10_000): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([work, new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${description} did not settle within ${ms}ms.`)), ms)
    })])
  } finally { clearTimeout(timer) }
}
const settle = async () => { await Bun.sleep(0); await Bun.sleep(0) }
const json = async (path: string, value: unknown) => {
  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`)
}
const serializeError = (error: unknown): unknown => error instanceof AggregateError
  ? { name: error.name, message: error.message, errors: error.errors.map(serializeError) }
  : error instanceof Error ? { name: error.name, message: error.message }
  : { rejectedValue: error === undefined ? "undefined" : error }

async function inspect(manifestPath: string) {
  const bytes = await readFile(manifestPath)
  const manifest = JSON.parse(bytes.toString()) as Manifest
  invariant(typeof manifest.frozenSource === "string" && !!manifest.files, "A complete source manifest is required.")
  const root = await realpath(manifest.frozenSource)
  for (const [path, expected] of Object.entries(manifest.files)) {
    const full = resolve(root, path)
    invariant(full.startsWith(`${root}/`), "Manifest paths must stay inside the frozen source.")
    invariant(digest(await readFile(full)) === expected.sha256, `Frozen source changed: ${path}`)
  }
  const effectPath = Bun.resolveSync("effect", root)
  invariant(effectPath.includes("/dist/esm/"), "The observer and source must use Effect's ESM runtime.")
  return {
    root,
    manifest,
    identity: {
      manifest: resolve(manifestPath), manifestSha256: digest(bytes), head: manifest.head,
      files: Object.keys(manifest.files).length,
      bun: { version: Bun.version, revision: Bun.revision, path: await realpath(process.execPath), sha256: digest(await readFile(process.execPath)) },
      effect: { entry: await realpath(effectPath), sha256: digest(await readFile(effectPath)) },
      dependencyRoot: await realpath(join(root, "node_modules")),
      lockSha256: manifest.files["bun.lock"]?.sha256,
      harnessSha256: digest(await readFile(import.meta.path)),
      platform: process.platform, architecture: process.arch,
    },
  }
}

function observer() {
  const live: Resources = { processes: 0, sockets: 0, timers: 0, subscriptions: 0, replies: 0, readers: 0 }
  const peak = { ...live }
  const totals: Record<string, number> = {}
  const streams = new Set<ReadableStream<Uint8Array>>()
  let retirements: Resources[] = []
  const add = (kind: keyof Resources, delta: number) => {
    live[kind] += delta
    invariant(live[kind] >= 0, `Observer double-released ${kind}.`)
    peak[kind] = Math.max(peak[kind], live[kind])
    if (delta > 0) totals[kind] = (totals[kind] ?? 0) + delta
  }
  const nativeTimers = new Set<ReturnType<typeof setTimeout>>()
  const timers = {
    setTimeout(callback: () => void, ms: number) {
      add("timers", 1)
      const timer = setTimeout(() => { nativeTimers.delete(timer); add("timers", -1); callback() }, ms)
      nativeTimers.add(timer)
      return timer
    },
    clearTimeout(handle: unknown) {
      const timer = handle as ReturnType<typeof setTimeout>
      if (nativeTimers.delete(timer)) add("timers", -1)
      clearTimeout(timer)
    },
  }
  const track = <T>(kind: "processes" | "replies", promise: Promise<T>) => {
    add(kind, 1)
    return promise.finally(() => add(kind, -1))
  }
  const sample = () => {
    live.readers = [...streams].filter(stream => stream.locked).length
    peak.readers = Math.max(peak.readers, live.readers)
    return { ...live }
  }
  const drained = () => {
    const value = sample()
    retirements.push(value)
    invariant(Object.entries(value).filter(([kind]) => kind !== "readers").every(([, count]) => count === 0), `Live resources remain: ${JSON.stringify(value)}`)
    // Record an EOF reader whose lock the owner failed to release, then drop
    // observer references for both sources. Retaining the streams here would
    // manufacture a heap leak in the measuring tool. The nonzero observation
    // still fails the source's retirement proof and its worker exit status.
    streams.clear()
  }
  return { live, peak, totals, add, track, timers, streams, get retirements() { return retirements }, resetRetirements: () => { retirements = [] }, sample, drained }
}
type Observer = ReturnType<typeof observer>
type Modules = Awaited<ReturnType<typeof loadModules>>
async function loadModules(root: string) {
  // All executable owner imports resolve from the manifest's source. The type
  // imports above erase; they do not load today's worktree into a baseline.
  const load = (path: string) => import(pathToFileURL(join(root, "apps/daemon/src", path)).href)
  const [runtime, ssh, frames, door, seal, client, writer, presence, inbox, projections, files] = await Promise.all([
    load("runtime/daemon-runtime.ts"), load("machines/machine-ssh.ts"), load("transport/answer-frames.ts"),
    load("phone/sealed-door.ts"), load("phone/seal.ts"), load("phone/seal-client.ts"),
    load("state/state-writer.ts"), load("sessions/board-presence.ts"), load("sessions/inbox.ts"),
    load("state/daemon-snapshot-projections.ts"), load("machines/machine-files.ts"),
  ])
  return { runtime, ssh, frames, door, seal, client, writer, presence, inbox, projections, files }
}

async function closeServer(server: Server) {
  await new Promise<void>((done, reject) => server.close(error => error ? reject(error) : done()))
}
async function transportChild(path: string) {
  invariant(path.startsWith(fixturePrefix), "Transport fixture endpoints must use its private temporary root.")
  const forwards: Server[] = []
  const forwardPaths: string[] = []
  const peers = new Set<Socket>()
  let closing: Promise<void> | undefined
  const close = () => closing ??= (async () => {
    for (const peer of peers) peer.destroy()
    await Promise.all(forwards.map(closeServer))
    await closeServer(server)
    // OpenSSH removes its control endpoint on exit. The local stand-in owns
    // that same endpoint and performs the same filesystem release explicitly.
    await Promise.all([path, ...forwardPaths].map(path => rm(path, { force: true })))
  })()
  const server = createServer(socket => {
    peers.add(socket); socket.once("close", () => peers.delete(socket))
    socket.once("data", bytes => {
      void (async () => {
        const request = JSON.parse(bytes.toString()) as { operation: "check" | "forward" | "exit"; path?: string }
        if (request.operation === "forward") {
          invariant(request.path, "Forward path is required.")
          const forward = createServer(peer => { peer.on("error", () => {}); peer.end() })
          await new Promise<void>((done, reject) => { forward.once("error", reject); forward.listen(request.path, done) })
          forwards.push(forward)
          forwardPaths.push(request.path)
        }
        socket.end("ok")
        if (request.operation === "exit") socket.once("close", () => { void close() })
      })().catch(error => { console.error(error); socket.destroy(); void close() })
    })
  })
  await new Promise<void>((done, reject) => { server.once("error", reject); server.listen(path, done) })
  process.on("SIGTERM", () => { void close() })
  process.stdin.resume()
  process.stdin.on("end", () => { void close() })
  server.on("close", () => { process.stdin.pause(); process.stdin.destroy() })
}

async function control(path: string, command: { operation: string; path?: string }, observe: Observer) {
  observe.add("sockets", 1)
  return await new Promise<string>((done, reject) => {
    const socket = createConnection(path)
    let answer = ""
    let failure: unknown
    socket.on("connect", () => socket.write(JSON.stringify(command)))
    socket.on("data", bytes => { answer += bytes.toString() })
    socket.on("error", error => { failure = error })
    socket.on("close", () => {
      observe.add("sockets", -1)
      if (failure !== undefined) reject(failure); else done(answer)
    })
  })
}

async function sshCycle(modules: Modules, directory: string, observe: Observer) {
  const runtime: DaemonRuntime = modules.runtime.createDaemonRuntime()
  const scope = runtime.scope("services")
  const childExits: Promise<number>[] = []
  const outputJoins: Promise<string>[] = []
  const commandRunner = modules.ssh.createBunSshProcessRunner({
    spawnCommand: (argv: string[], stdin?: Uint8Array | string) => {
      const child = Bun.spawn(argv, { stdin: stdin === undefined ? "ignore" : new Blob([typeof stdin === "string" ? stdin : Uint8Array.from(stdin)]), stdout: "pipe", stderr: "pipe" })
      observe.streams.add(child.stdout); observe.streams.add(child.stderr)
      const exited = observe.track("processes", child.exited)
      childExits.push(exited)
      return { stdout: child.stdout, stderr: child.stderr, exited, kill: (signal: "SIGTERM" | "SIGKILL") => child.kill(signal) }
    },
  })
  const runner: SshProcessRunner = {
    async run(argv, options) {
      if (argv.includes("-G")) return commandRunner.run(["/usr/bin/printf", "hostname fixture.invalid\nuser fixture\n"], options)
      const operation = argv[argv.indexOf("-O") + 1]
      if (argv.includes("-O")) {
        const path = argv[argv.indexOf("-S") + 1]!
        try {
          const answer = await control(path, { operation, ...(operation === "forward" ? { path: argv[argv.indexOf("-L") + 1]!.split(":")[0] } : {}) }, observe)
          return { exitCode: answer === "ok" ? 0 : 1, stdout: answer, stderr: "" }
        } catch (error) {
          if (operation !== "check") throw error
          return { exitCode: 1, stdout: "", stderr: "fixture master is not listening yet" }
        }
      }
      return commandRunner.run(["/bin/cat"], { ...options, stdin: options?.stdin ?? "resource-reply" })
    },
    spawn(argv) {
      const master = argv.includes("-M")
      const child = Bun.spawn(master
        ? [process.execPath, import.meta.path, "transport-child", argv[argv.indexOf("-S") + 1]!]
        : ["/bin/cat"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" })
      const exited = observe.track("processes", child.exited)
      childExits.push(exited)
      outputJoins.push(new Response(child.stdout).text(), new Response(child.stderr).text())
      return { exited, releaseStdin: () => { child.stdin.end() }, kill: (signal = "SIGTERM") => child.kill(signal) } satisfies SshProcess
    },
  }
  const pool = modules.ssh.createSshConnectionPool({ scope, runner, runtimeDirectory: directory, remoteCommandTimeoutMs: 5_000 })
  const started = performance.now()
  try {
    const connection = await pool.connection("fixture")
    await connection.ensureMaster()
    await connection.forward(join(directory, "forward.sock"), "/fixture/remote.sock")
    const request = await connection.runRemote(["fixture-echo"], { stdin: "resource-reply" })
    invariant(request.stdout === "resource-reply" && request.exitCode === 0, "SSH command lost bytes.")
    await connection.spawnRemote(["fixture-custody"])
    const readyMs = performance.now() - started
    const stopping = performance.now()
    await pool.stop()
    const stopMs = performance.now() - stopping
    await runtime.dispose()
    await Promise.all(childExits)
    invariant((await Promise.all(outputJoins)).every(value => value === ""), "Fixture transport emitted unexpected output.")
    invariant(scope.activeChildren === 0, "SSH scope retained children.")
    const remaining = await readdir(directory)
    invariant(remaining.length === 0, `SSH socket paths survived observed process exit: ${remaining.join(", ")}`)
    observe.drained()
    return { readyMs, stopMs }
  } finally { await pool.stop(); await runtime.dispose() }
}

async function streamCycle(modules: Modules, directory: string, observe: Observer, key: unknown) {
  const runtime: DaemonRuntime = modules.runtime.createDaemonRuntime()
  const scope = runtime.scope("services")
  const cancelled = Promise.withResolvers<void>()
  const carrierClosed = Promise.withResolvers<void>()
  const sourceStreams: ReadableStream<Uint8Array>[] = []
  let door: { receive(bytes: Uint8Array): void; close(): void | Promise<void> } | undefined
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0, idleTimeout: 0,
    fetch: (request, server) => server.upgrade(request) ? undefined : new Response("pipe", { status: 400 }),
    websocket: {
      open(socket) {
        observe.add("sockets", 1)
        door = modules.door.openSealedDoor({ scope, key, timers: observe.timers,
          answer: async (request: Request) => {
            const endless = new URL(request.url).pathname === "/abandon"
            let chunks = 0
            const body = new ReadableStream<Uint8Array>({
              pull(controller) {
                if (endless && chunks === 1) return
                if (!endless && chunks === 8) return controller.close()
                controller.enqueue(new Uint8Array(1024).fill(++chunks))
              },
              async cancel() { await Bun.sleep(0); cancelled.resolve() },
            })
            sourceStreams.push(body); observe.streams.add(body)
            return new Response(body)
          },
          send: (bytes: Uint8Array) => { if (socket.readyState !== 1) return false; socket.send(bytes); return true },
          buffered: () => socket.getBufferedAmount(),
          close: (code: number, reason: string) => socket.close(code, reason),
        })
      },
      message(_socket, message) { invariant(typeof message !== "string", "Sealed traffic must be binary."); door!.receive(new Uint8Array(message)) },
      close() { observe.add("sockets", -1); void door?.close(); carrierClosed.resolve() },
    },
  })
  let nativeStop: Promise<void> | undefined
  const stopTransport = () => nativeStop ??= server.stop(true)
  const socket = new WebSocket(`ws://127.0.0.1:${server.port}/pipe`)
  let line: { fetch(path: string): Promise<Response>; close(): void; closed: Promise<unknown> } | undefined
  let primary: { error: unknown } | undefined
  try {
    line = await modules.client.openSealedLine({ socket, fingerprint: await modules.seal.sealFingerprint(crypto.subtle, (key as { publicJwk: JsonWebKey }).publicJwk), timers: observe.timers })
    invariant(line !== undefined, "Sealed line did not open.")
    const response = await line.fetch("/normal")
    const body = new Uint8Array(await response.arrayBuffer())
    invariant(body.length === 8 * 1024 && body[0] === 1 && body[body.length - 1] === 8, "Sealed stream lost order or bytes.")
    const abandoned = await line.fetch("/abandon")
    const reader = abandoned.body!.getReader()
    invariant(!(await reader.read()).done, "Abandoned stream never started.")
    await reader.cancel(); reader.releaseLock()
    await bounded(cancelled.promise, "Remote source cancellation")
    invariant((await (await line.fetch("/after-cancel")).arrayBuffer()).byteLength === 8192, "Line did not survive cancellation.")
  } catch (error) { primary = { error } }
  const stopping = performance.now()
  line?.close()
  if (line === undefined) socket.close()
  const carrier = await Promise.allSettled([
    ...(line === undefined ? [] : [bounded(line.closed, "Client carrier close")]),
    bounded(carrierClosed.promise, "Server carrier close"),
  ])
  const owners = await Promise.allSettled([Promise.resolve(door?.close()), runtime.dispose()])
  // Match the existing gateway adapter's two 20ms native close-event windows.
  // Counters are observations; only server.stop's fulfillment certifies stop.
  await Bun.sleep(40)
  const native = await Promise.allSettled([bounded(stopTransport(), "Native clean-client-disconnected stop", 1_000)])
  const errors = [...new Set([
    ...(primary === undefined ? [] : [primary.error]),
    ...[...carrier, ...owners, ...native].flatMap(result => result.status === "rejected" ? [result.reason] : []),
  ])]
  if (errors.length === 1) throw errors[0]
  if (errors.length > 1) throw new AggregateError(errors, "Sealed workload and cleanup failed.")
  invariant(sourceStreams.every(stream => !stream.locked), "A sealed answer reader remained locked.")
  invariant(scope.activeChildren === 0, "Sealed scope retained children.")
  observe.drained()
  return { stopMs: performance.now() - stopping, nativeCloseEventAllowanceMs: 40 }
}

function contextRecord(cycle: number) {
  return {
    id: "resource-context", title: "Resource context", updatedRevision: 0, draw: null, view: null,
    pendingVersion: null, conditions: [],
    inboxItems: [{ id: "resource-item", kind: "needs", title: "Resource item", what: "Observe publication", at: "2026-09-06T00:00:00.000Z" }],
    sessions: [{ id: "resource-session", displayName: "Resource session", alive: true, machine: "local", terminal: "fixture", terminalSessionId: null,
      token: "fixture-only", launch: { executable: "fixture" }, card: { context: null, agent: null },
      run: { kind: "conversation", program: "fixture", sessionFile: `/fixture/${cycle}.jsonl`, summary: { status: "idle", revision: 0, epoch: 1, pendingRequests: 0 }, boards: { board: { revision: 1, shapes: [] } } },
    }],
  }
}

async function publicationCycle(modules: Modules, directory: string, observe: Observer, cycle: number) {
  const runtime: DaemonRuntime = modules.runtime.createDaemonRuntime()
  const writerScope = runtime.scope("writer")
  const presenceScope = runtime.scope("sessions")
  const inboxScope = runtime.scope("merger")
  const fileScope = runtime.scope("services")
  const writer = await modules.writer.openStateWriter({ scope: writerScope, stateDirectory: join(directory, "state") })
  let publications = 0
  const trackedWriter = {
    ...writer,
    write: (...args: unknown[]) => observe.track("replies", writer.write(...args)),
    writeIfChanged: (...args: unknown[]) => observe.track("replies", writer.writeIfChanged(...args)),
    subscribe(listener: (document: StateDocument) => void) {
      observe.add("subscriptions", 1)
      const stop = writer.subscribe((document: StateDocument) => { publications++; listener(document) })
      let stopped = false
      return () => { if (stopped) return; stopped = true; stop(); observe.add("subscriptions", -1) }
    },
  }
  const inbox = modules.inbox.createInboxHost({ scope: inboxScope, writer: trackedWriter, snapshots: modules.projections.createStateSnapshotSource(trackedWriter) })
  const presence = modules.presence.createBoardPresence({ scope: presenceScope, writer: trackedWriter, timers: observe.timers, hostname: "fixture" })
  const files = modules.files.createMachineFileStore({ scope: fileScope, machineId: "local", directory: join(directory, "files"), timers: observe.timers,
    availableBytes: async () => 2 ** 40, sessionIds: () => new Set(["resource-session"]) })
  try {
    await trackedWriter.write((document: StateDocument) => ({ ...document, contexts: [contextRecord(cycle)] }))
    await files.start()
    await presence.present({ session: "resource-session", board: "board", viewer: { kind: "phone", name: "Fixture" } }, { kind: "user" })
    await trackedWriter.writeIfChanged(() => undefined)
    invariant(inbox.list().items.length === 1, "Inbox failed to project the accepted authored item.")
    invariant((await inbox.readAll()).read === 1, "Inbox read-all lost its accepted item.")
    const bytes = Buffer.alloc(1024, cycle % 251)
    const file = await files.upload({ machine: "local", name: "fixture.bin", mimeType: "application/octet-stream", sizeBytes: bytes.length, data: bytes.toString("base64") })
    const filePath = await files.claim("resource-session", file)
    invariant((await readFile(filePath)).equals(bytes), "Machine-file bytes differ after claim.")
    await files.releaseSession("resource-session")
    await presence.absent({ session: "resource-session", board: "board", viewer: { kind: "phone", name: "Fixture" } }, { kind: "user" })
    const stopping = performance.now()
    await Promise.all([presence.stop(), files.stop()])
    await inbox.stop()
    await writer.close()
    await runtime.dispose()
    const stopMs = performance.now() - stopping
    invariant(publications > 0, "No actual committed publication was observed.")
    const saved = JSON.parse(await readFile(join(directory, "state/state-document.json"), "utf8"))
    invariant(saved.revision === writer.current().revision, "Writer acknowledged bytes that were not saved.")
    invariant((await readdir(join(directory, "files"))).length === 0, "Discarded machine-file artifacts remain.")
    invariant([writerScope, presenceScope, inboxScope, fileScope].every(scope => scope.activeChildren === 0), "Publication scope retained children.")
    observe.drained()
    return { stopMs, publications }
  } finally { await Promise.all([presence.stop(), files.stop()]); await inbox.stop(); await writer.close(); await runtime.dispose() }
}

async function sample(observe: Observer) {
  const memory = process.memoryUsage()
  // A missing lsof is an unavailable observation, never a zero descriptor count.
  const [descriptors, stderr, exit] = nativeLsof === null
    ? ["", "lsof is not installed; native descriptor counts are unavailable.", null]
    : await (async () => {
      const lsof = Bun.spawn([nativeLsof, "-a", "-p", String(process.pid), "-Ff"], { stdout: "pipe", stderr: "pipe" })
      return Promise.all([new Response(lsof.stdout).text(), new Response(lsof.stderr).text(), lsof.exited])
    })()
  return {
    memory, resources: observe.sample(), activeResourcesInfo: process.getActiveResourcesInfo(),
    nativeFileDescriptors: exit === 0 ? descriptors.split("\n").filter(line => /^f\d/.test(line)).length : null,
    nativeDescriptorObservationError: exit === 0 ? null : { exit, stderr },
  }
}

async function worker(manifestPath: string, workload: Workload, out: string, cycles: number, warmup: number, measured: boolean, memoryOnly = false) {
  invariant(workloads.includes(workload), "Unknown workload.")
  invariant(Number.isSafeInteger(cycles) && cycles > 0 && Number.isSafeInteger(warmup) && warmup >= 0, "Invalid cycle count.")
  const input = await inspect(manifestPath)
  const modules = await loadModules(input.root)
  const observe = observer()
  const key = workload === "streams" ? await modules.seal.mintSealKey(crypto.subtle) : undefined
  const scratch = await mkdtemp(fixturePrefix)
  invariant(scratch.startsWith(fixturePrefix) && Buffer.byteLength(scratch) <= 32, "The worker's private root must stay a short Unix path.")
  const runCycle = async (cycle: number) => {
    const directory = join(scratch, "cycle")
    await mkdir(directory, { mode: 0o700 }); await chmod(directory, 0o700)
    try {
      if (workload === "ssh") return await sshCycle(modules, directory, observe)
      if (workload === "streams") return await streamCycle(modules, directory, observe, key)
      return await publicationCycle(modules, directory, observe, cycle)
    } finally { await rm(directory, { recursive: true, force: true }) }
  }
  const result: Record<string, unknown> = { identity: input.identity, workload, cycles, warmup, measured, memoryOnly, startedAt: new Date().toISOString() }
  try {
    for (let i = 0; i < warmup; i++) await bounded(runCycle(i), `${workload} warmup ${i}`)
    const warmupRetirementPassed = observe.retirements.every(resources => Object.values(resources).every(count => count === 0))
    if (memoryOnly) {
      await json(`${out}.warmup-records.json`, { retirements: observe.retirements })
      observe.resetRetirements()
    }
    await settle(); Bun.gc(true); await settle(); Bun.gc(true)
    const before = await sample(observe)
    let timings = []
    let batches = []
    const cpu = process.cpuUsage()
    const began = performance.now()
    for (let i = 0; i < cycles; i++) {
      timings.push(await bounded(runCycle(i), `${workload} cycle ${i}`))
      if ((i + 1) % 50 === 0) batches.push({ completedCycles: i + 1, memory: process.memoryUsage(), resources: observe.sample() })
    }
    const active = { wallMs: performance.now() - began, cpu: process.cpuUsage(cpu) }
    const cycleRetirementPassed = observe.retirements.every(resources => Object.values(resources).every(count => count === 0))
    const retirementSummary = {
      observedCycles: observe.retirements.length,
      nonzeroByResource: Object.fromEntries(Object.keys(observe.live).map(kind => [kind,
        observe.retirements.filter(resources => resources[kind as keyof Resources] !== 0).length])),
    }
    if (memoryOnly) {
      await json(`${out}.cycle-records.json`, { timings, batches, retirements: observe.retirements })
      timings = []
      batches = []
      observe.resetRetirements()
    }
    await settle()
    const afterBeforeGc = await sample(observe)
    Bun.gc(true); await settle(); Bun.gc(true)
    const afterGc = await sample(observe)
    const idle = []
    if (measured) for (let window = 0; window < 3; window++) {
      const start = performance.now(); const startCpu = process.cpuUsage()
      await Bun.sleep(1000)
      idle.push({ wallMs: performance.now() - start, cpu: process.cpuUsage(startCpu) })
    }
    const retirementPassed = warmupRetirementPassed && cycleRetirementPassed
    Object.assign(result, { status: retirementPassed ? "passed" : "failed", retirementPassed, completedCycles: cycles,
      before, ...(memoryOnly ? { observationPolicy: "memory-only; raw cycle arrays flushed and cleared before final GC; no timing/CPU receipt",
        rawRecords: [`${out}.warmup-records.json`, `${out}.cycle-records.json`] } : { active, batches, idle, timings, retirements: observe.retirements }),
      retirementSummary, afterBeforeGc, afterGc, peak: observe.peak, totals: observe.totals })
    if (!retirementPassed) process.exitCode = 1
  } catch (error) {
    Object.assign(result, { status: "failed", failure: serializeError(error), resources: observe.sample(), peak: observe.peak, totals: observe.totals })
    process.exitCode = 1
  } finally {
    await json(out, result)
    await rm(scratch, { recursive: true, force: true })
  }
}

// Bind a frozen source tree: every regular file's hash and mode plus the
// recorded head. The frozen root shares only its installed dependencies.
async function writeManifest(frozenSource: string, out: string, head?: string) {
  const root = await realpath(frozenSource)
  const files: Manifest["files"] = {}
  const walk = async (directory: string): Promise<void> => {
    for (const entry of (await readdir(directory, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
      if (entry.name.startsWith(".") || ["node_modules", "dist", "gen", "target"].includes(entry.name)) continue
      const path = join(directory, entry.name)
      if (entry.isDirectory()) await walk(path)
      else if (entry.isFile()) files[relative(root, path)] = { sha256: digest(await readFile(path)), mode: (await stat(path)).mode & 0o777 }
    }
  }
  await walk(root)
  invariant(Object.keys(files).length > 0, "A frozen source must contain files.")
  await json(out, { frozenSource: root, ...(head === undefined ? {} : { head }), files } satisfies Manifest)
  console.log(JSON.stringify((await inspect(out)).identity, null, 2))
}

async function compare(baseline: string, current: string, out: string) {
  const before = await inspect(baseline)
  const after = await inspect(current)
  invariant(before.identity.dependencyRoot === after.identity.dependencyRoot, "Matched sources must use the same installed dependencies.")
  const { parseConfigFileTextToJson } = await import("typescript")
  const parseLock = async (root: string) => {
    const parsed = parseConfigFileTextToJson("bun.lock", await readFile(join(root, "bun.lock"), "utf8"))
    invariant(parsed.error === undefined, "Could not parse source lockfile.")
    return parsed.config as { packages: Record<string, unknown> }
  }
  const beforeLock = await parseLock(before.root)
  const afterLock = await parseLock(after.root)
  const changedPackages = Object.keys(beforeLock.packages).filter(name => JSON.stringify(beforeLock.packages[name]) !== JSON.stringify(afterLock.packages[name]))
  invariant(changedPackages.length === 0, `Baseline locked packages changed: ${changedPackages.join(", ")}`)
  const lockDelta = { addedPackages: Object.keys(afterLock.packages).filter(name => !(name in beforeLock.packages)), changedPackages }
  invariant(before.identity.effect.entry === after.identity.effect.entry, "Matched sources must resolve the same installed Effect ESM module.")
  const commands: { workload: Workload; source: string; pair: number; cycles: number; file: string; exit: number; retirementPassed: boolean; completedCycles: number }[] = []
  await mkdir(out, { recursive: true })
  await json(join(out, "comparison.json"), { status: "running", before: before.identity, after: after.identity, lockDelta, commands })
  for (const workload of workloads) for (let pair = 0; pair < 6; pair++) {
    const cycles = pair === 5 ? 3000 : 300
    const order = pair % 2 ? [["current", current], ["baseline", baseline]] : [["baseline", baseline], ["current", current]]
    for (const [source, manifest] of order) {
      const file = join(out, `${workload}-${pair}-${source}.json`)
      const child = Bun.spawn([process.execPath, import.meta.path, "worker", manifest!, workload, file, String(cycles), "30", "measured"], { stdout: "pipe", stderr: "pipe" })
      const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
      await writeFile(`${file}.log`, `${stdout}${stderr}`)
      const observation = JSON.parse(await readFile(file, "utf8")) as { retirementPassed?: boolean; completedCycles?: number }
      commands.push({ workload, source: source!, pair, cycles, file, exit, retirementPassed: observation.retirementPassed === true, completedCycles: observation.completedCycles ?? 0 })
      await json(join(out, "comparison.json"), { status: exit === 0 ? "running" : "failed", before: before.identity, after: after.identity, lockDelta, commands })
      invariant(observation.completedCycles === cycles, `Matched ${workload} ${source} pair ${pair} could not finish its workload; see ${file}.`)
    }
  }
  const passed = commands.every(command => command.retirementPassed && command.exit === 0)
  await json(join(out, "comparison.json"), { status: passed ? "passed" : "failed", before: before.identity, after: after.identity, lockDelta, commands })
  if (!passed) process.exitCode = 1
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2)
  if (command === "transport-child") await transportChild(args[0]!)
  else if (command === "inspect") console.log(JSON.stringify((await inspect(args[0]!)).identity, null, 2))
  else if (command === "manifest") await writeManifest(args[0]!, args[1]!, args[2])
  else if (command === "worker") await worker(args[0]!, args[1] as Workload, args[2]!, Number(args[3] ?? 1), Number(args[4] ?? 0), args[5] === "measured", args[5] === "memory-only")
  else if (command === "compare") await compare(args[0]!, args[1]!, args[2]!)
  else throw new Error("Use manifest <frozen-source> <manifest.json> [head], inspect <manifest>, worker <manifest> <ssh|streams|publication> <out> [cycles] [warmup] [measured], or compare <baseline-manifest> <current-manifest> <out>.")
}
