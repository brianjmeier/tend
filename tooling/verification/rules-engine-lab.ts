import { watch, existsSync, readFileSync, readlinkSync } from "node:fs"
import { appendFile, lstat, mkdir, mkdtemp, readFile, readdir, realpath, rename, rmdir, symlink, unlink, writeFile } from "node:fs/promises"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"
import { labLeaseTiming } from "../../tests/acceptance/private-fixture-lease"
import { startPrivateProcessOwner, stopPrivateProcessOwner } from "../../tests/acceptance/private-process"
import { artifactPaths, buildArtifacts } from "./rules-engine-lab/artifacts"
import { hostGroupSignals, startReadyProcess, type OwnedProcess } from "./rules-engine-lab/owned-process"
import { realTimers } from "../../packages/protocol/src/timers"
import { credentialForSession } from "./rules-engine-lab/agent"
import { prepareFixture } from "./rules-engine-lab/fixture"
import { materializeStations, repo, stations, verifyStationFactories, verifyStationTransfers } from "./rules-engine-lab/materialize"
import { openLabControl, requestLabControl } from "./rules-engine-lab/lifecycle-control"
import { rpc, snapshot, waitForSnapshot } from "./rules-engine-lab/wire"
import { labBunRuntime } from "./rules-engine-lab/runtime"
import { waitForOwnedReadiness } from "./rules-engine-lab/readiness"

const runtime = labBunRuntime()
const bun = runtime.executable
const cache = join(repo, ".cache/rules-engine-lab")
const usage = "Usage: bun run tooling/verification/rules-engine-lab.ts start|status|exercise|report|backlog-report|database|monitor-add|tidy-propose|retrospective-propose|board-patch|workflow-define|worker-delegate|agent-explain|fixture|restart|stop --root <absolute .cache/rules-engine-lab/name> [--port <loopback port>] [--station <id> --action <name> --input <JSON>] [--session <owned live session id> --input <JSON>] [--service github|linear --file <fixture JSON>] [--scripted-pi-response <fictional JSON object>]"
const args = Bun.argv.slice(2)
const command = args.shift()
const option = (name: string): string | undefined => { const index = args.indexOf(name); return index < 0 ? undefined : args[index + 1] }
const required = (name: string): string => { const value = option(name); if (!value) throw new Error(`${name} is required. ${usage}`); return value }
const root = resolve(required("--root"))
if (!isAbsolute(required("--root")) || root !== required("--root") || relative(cache, root).startsWith("..") || dirname(root) !== cache || root === cache) throw new Error("The lab root must be a direct, absolute child of this worktree's .cache/rules-engine-lab directory.")
const socket = join(root, "daemon/tend.sock")
const json = async (name: string, value: unknown): Promise<void> => writeFile(join(root, name), `${JSON.stringify(value, null, 2)}\n`, { mode: 0o600 })
const read = async (name: string): Promise<any> => JSON.parse(await readFile(join(root, name), "utf8"))
const live = (pid: number): boolean => { try { process.kill(pid, 0); return true } catch { return false } }
const owned = async (): Promise<any> => {
  const info = await lstat(root)
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700 || await realpath(root) !== root) throw new Error("Lab root is not a private owned directory.")
  const owner = await read("owner.json")
  if (owner.root !== root || owner.version !== 1) throw new Error("Lab ownership record does not match this root.")
  return owner
}
const environment = (port: number): Record<string, string> => ({
  PATH: runtime.path, HOME: join(root, "home"), TMPDIR: join(root, "tmp"),
  XDG_CONFIG_HOME: join(root, "config"), XDG_STATE_HOME: join(root, "state-home"), XDG_DATA_HOME: join(root, "data"), XDG_CACHE_HOME: join(root, "cache"),
  TEND_RULES_LAB_ROOT: root, TEND_RULES_LAB_PORT: String(port), TEND_FAKE_PI_RUNTIME: bun, TEND_LIVE_SOCKET: socket,
  TEND_GATEWAY_BIND: "127.0.0.1", TEND_RELAY_URL: "ws://127.0.0.1:1/hosts",
  GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1", GIT_TERMINAL_PROMPT: "0",
  PRS_REPOSITORY: "fixture-org/fixture-repo", PRS_WORKSPACE_REPO: "fixture-repo", PRS_DEV_LOGIN: "fixture-dev", PRS_REVIEW_BOT: "fixture-bot",
  BACKLOG_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_WORKSPACE_REPO: "fixture-repo", RETROSPECTIVE_REPO: "fixture-org/fixture-repo",
})
const waitForFile = (name: string, ms: number): Promise<void> => waitForOwnedReadiness({
  timers: realTimers, signal: new AbortController().signal, timeoutMs: ms,
  watch: (notify) => watch(root, notify),
  check: async () => {
    if (existsSync(join(root, "failure.json"))) throw new Error(`Lab failed: ${readFileSync(join(root, "failure.json"), "utf8")}`)
    return existsSync(join(root, name))
  },
  timeout: () => new Error(`${name} did not appear within ${ms}ms; read supervisor.log and daemon.log.`),
  cancelled: () => new Error(`Waiting for ${name} was cancelled.`),
})
const launch = async (name: string, argv: string[], env: Record<string, string>): Promise<Bun.Subprocess> => {
  const log = Bun.file(join(root, `${name}.log`))
  const child = Bun.spawn(argv, { cwd: repo, env, stdin: "ignore", stdout: log, stderr: log })
  await json(`${name}.pid.json`, { root, pid: child.pid, argv })
  return child
}
const launchVite = (port: number, env: Record<string, string>, signal: AbortSignal): Promise<OwnedProcess> => startReadyProcess({
  command: [bun, "run", "dev:mobile", "--host", "127.0.0.1", "--port", String(port), "--strictPort", "--no-open", "--config", join(repo, "tooling/verification/rules-engine-lab/vite.config.ts")],
  cwd: repo,
  environment: env,
  timers: realTimers,
  signals: hostGroupSignals,
  signal,
  timeoutMs: 60_000,
  readiness: /Local:\s+http:\/\/127\.0\.0\.1:\d+\//,
  recordPid: (pid) => json("vite.pid.json", { root, pid }),
  output: (text) => appendFile(join(root, "vite.log"), text),
})
const health = async (signal: AbortSignal): Promise<unknown> => {
  const response = await fetch("http://tend.local/v1/health", { unix: socket, signal })
  if (!response.ok) throw new Error(`Daemon health refused: ${response.status}`)
  return response.json()
}
const awaitSocket = (signal: AbortSignal): Promise<void> => waitForOwnedReadiness({
  timers: realTimers, signal, timeoutMs: 90_000,
  watch: (notify) => watch(dirname(socket), notify),
  check: async (requestSignal) => {
    if (!existsSync(socket)) return false
    try { await health(requestSignal); return true }
    catch (error) { if (requestSignal.aborted) throw error; return false }
  },
  timeout: () => new Error("Daemon socket was not published within 90 seconds."),
  cancelled: () => new Error("Daemon startup was cancelled."),
})
const awaitStations = (signal: AbortSignal): Promise<any> => waitForSnapshot(socket, (board) =>
  stations.every((station) => board.stations.some((entry: { id: string; draw: unknown; frame: unknown }) =>
    entry.id === station && entry.draw !== null && entry.frame === null)), 120_000, signal)
const serve = async (): Promise<void> => {
  await owned()
  const port = (await read("owner.json")).port as number
  const paths = artifactPaths(root)
  const env = environment(port)
  await json("daemon/gateway.json", { enabled: false, port: 0 })
  let daemon: Bun.Subprocess | undefined, vite: OwnedProcess | undefined
  let proxyDirectory: string | undefined
  let stopping = false, restarting = false
  const startup = new AbortController()
  let restartFlight: Promise<void> | undefined
  const joined = Promise.withResolvers<void>()
  let daemonGeneration = 0
  const spawnDaemon = async (): Promise<Bun.Subprocess> => launch(daemonGeneration++ === 0 ? "daemon" : `daemon-restart-${daemonGeneration - 1}`, [bun, "run", join(repo, "apps/daemon/src/bootstrap/sidecar-entry.ts"), "--socket-path", socket, "--stations-directory", join(root, "stations"), "--linux-runtime-path", paths.runtime, "--linux-daemon-bundle-path", paths.daemon, "--linux-artifact-descriptor-path", paths.descriptor, "--supervising-pid", String(process.pid)], env)
  const supervise = (child: Bun.Subprocess): void => { void child.exited.then((code) => { if (!stopping && !restarting) joined.reject(new Error(`Daemon exited (${code}).`)) }) }
  let stopFlight: Promise<void> | undefined
  let control: ReturnType<typeof openLabControl> | undefined
  const stop = (): Promise<void> => stopFlight ??= (async () => {
    stopping = true
    startup.abort()
    try {
      const previous = daemon
      if (previous && live(previous.pid)) previous.kill("SIGTERM")
      await restartFlight?.catch(() => undefined)
      if (daemon !== previous && daemon && live(daemon.pid)) daemon.kill("SIGTERM")
      const viteFailure = vite === undefined ? null : await vite.stop().then(() => null, (error: unknown) => error)
      const daemonExit = await daemon?.exited
      const ownerFailure = await stopPrivateProcessOwner(join(root, "children"), realTimers).then(() => null, (error: unknown) => error)
      if (proxyDirectory !== undefined) {
        const link = join(proxyDirectory, "tend.sock")
        const directoryInfo = await lstat(proxyDirectory)
        if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink() || directoryInfo.uid !== process.getuid?.() || (directoryInfo.mode & 0o777) !== 0o700) throw new Error("The lab proxy directory is not privately owned.")
        const linkInfo = await lstat(link).catch((error) => { if (error.code !== "ENOENT") throw error; return undefined })
        if (linkInfo !== undefined) {
          if (!linkInfo.isSymbolicLink() || readlinkSync(link) !== socket) throw new Error("The lab proxy socket alias changed ownership.")
          await unlink(link)
        }
        await rmdir(proxyDirectory)
      }
      await control?.close()
      await json("stopped.json", { root, daemonExited: daemonExit, viteExited: vite?.exitCode(), viteDrainFailure: viteFailure === null ? null : String(viteFailure), processOwnerFailure: ownerFailure === null ? null : String(ownerFailure), socketGone: !existsSync(socket), lockGone: !existsSync(`${socket}.lock`), proxyGone: proxyDirectory === undefined || !existsSync(proxyDirectory) })
      if (viteFailure !== null) throw viteFailure
      if (ownerFailure !== null) throw ownerFailure
      joined.resolve()
    } catch (error) { joined.reject(error); throw error }
  })()
  process.on("SIGTERM", () => { void stop().catch((error) => joined.reject(error)) })
  process.on("SIGINT", () => { void stop().catch((error) => joined.reject(error)) })
  const restartDaemon = (): void => {
    if (stopping || restarting) return
    restarting = true
    restartFlight = (async () => {
      const previous = daemon
      if (previous && live(previous.pid)) previous.kill("SIGTERM")
      await previous?.exited
      if (stopping) return
      if (existsSync(socket) || existsSync(`${socket}.lock`)) throw new Error("The previous daemon still owns its endpoint.")
      const replacement = await spawnDaemon()
      daemon = replacement
      if (stopping) { if (live(replacement.pid)) replacement.kill("SIGTERM"); await replacement.exited; return }
      await awaitSocket(startup.signal)
      const board = await awaitStations(startup.signal)
      if (stopping) return
      await json("ready.json", { root, socket, url: `http://127.0.0.1:${port}/?unpaired`, stations: board.stations.map((entry: { id: string }) => entry.id), daemonPid: daemon.pid, vitePid: vite!.pid })
      await json("restart.json", { root, daemonPid: daemon.pid, revision: board.revision, stations: board.stations.map((entry: { id: string }) => entry.id) })
      restarting = false
      supervise(daemon)
    })().catch((error) => { if (!stopping) joined.reject(error) }).finally(() => { restarting = false })
  }
  try {
    control = openLabControl(root, (action) => {
      if (action === "restart") restartDaemon()
      else setImmediate(() => { void stop().catch((error) => joined.reject(error)) })
    }, { newId: () => crypto.randomUUID() })
    proxyDirectory = await mkdtemp(join(process.platform === "darwin" ? "/private/tmp" : "/tmp", "tend-rules-lab-"))
    const proxySocket = join(proxyDirectory, "tend.sock")
    if (proxySocket.length >= 100) throw new Error("The private Vite proxy socket alias is too long.")
    await symlink(socket, proxySocket)
    await json("vite-proxy.json", { root, directory: proxyDirectory, socket: proxySocket, target: socket })
    daemon = await spawnDaemon()
    await awaitSocket(startup.signal)
    const initial = await awaitStations(startup.signal)
    vite = await launchVite(port, { ...env, TEND_LIVE_SOCKET: proxySocket }, startup.signal)
    if (stopping) throw new Error("Renderer startup was cancelled.")
    const url = `http://127.0.0.1:${port}/?unpaired`
    const response = await fetch(url, { signal: AbortSignal.timeout(60_000) })
    if (!response.ok || !(await response.text()).includes("/src/main.tsx")) throw new Error("The mobile DEV renderer did not serve its real entry.")
    const viaVite = await fetch(`http://127.0.0.1:${port}/v1/health`, { signal: AbortSignal.timeout(20_000) })
    const daemonHealth = await health(AbortSignal.any([startup.signal, AbortSignal.timeout(20_000)])) as { daemonInstanceId: string }
    if (!viaVite.ok || (await viaVite.json() as { daemonInstanceId?: string }).daemonInstanceId !== daemonHealth.daemonInstanceId) throw new Error("The private renderer did not reach this lab's daemon.")
    const viteClient = await fetch(`http://127.0.0.1:${port}/@vite/client`, { signal: AbortSignal.timeout(20_000) })
    if (!viteClient.ok || (await viteClient.text()).length === 0) throw new Error("The source-local Vite client did not load.")
    await json("ready.json", { root, socket, url, stations: initial.stations.map((entry: { id: string }) => entry.id), daemonPid: daemon.pid, vitePid: vite.pid })
    supervise(daemon)
    void vite.exited.then((code) => { if (!stopping) joined.reject(new Error(`Vite exited (${code}).`)) }, (error) => { if (!stopping) joined.reject(error) })
    await joined.promise
  } catch (error) {
    await json("failure.json", { message: String(error), daemon: daemon?.pid, vite: vite?.pid })
    await stop()
    throw error
  }
}
const start = async (): Promise<void> => {
  if (existsSync(root)) throw new Error("Lab root already exists. Stop the existing lab; choose a new name for a fresh run.")
  await mkdir(cache, { recursive: true })
  await mkdir(root, { mode: 0o700 })
  const port = Number(required("--port"))
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535) throw new Error("--port must be a non-privileged loopback port.")
  await json("owner.json", { version: 1, root, port })
  await Promise.all(["home", "tmp", "config", "state-home", "data", "cache", "daemon", "children", "evidence"].map((path) => mkdir(join(root, path), { mode: 0o700 })))
  const scriptedAnswer = option("--scripted-pi-response")
  if (scriptedAnswer !== undefined) {
    if (Buffer.byteLength(scriptedAnswer, "utf8") > 16_384) throw new Error("The fictional Pi response is too large.")
    const value: unknown = JSON.parse(scriptedAnswer)
    if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("The scripted Pi response must be a JSON object.")
    await mkdir(join(root, "program"), { mode: 0o700 })
    await writeFile(join(root, "program/scripted-pi-response.json"), `${JSON.stringify(value)}\n`, { mode: 0o600 })
  }
  await materializeStations(root)
  await json("source-preflight.json", { transfers: await verifyStationTransfers(root) })
  await prepareFixture(root)
  const preparation = await Promise.allSettled([
    verifyStationFactories(root, environment(port), bun).then((factories) => json("factory-preflight.json", factories)),
    buildArtifacts(root),
  ])
  for (const result of preparation) if (result.status === "rejected") throw result.reason
  await startPrivateProcessOwner(join(root, "children"), bun, realTimers, { kind: "controlled-fixture", programs: [
    { kind: "pi", executable: join(root, "program/fake-pi"), runtime: bun, participants: ["main"] },
    { kind: "pi", executable: join(root, "program/scripted-pi"), runtime: bun, participants: ["main"] },
    { kind: "bun-fixture", executable: bun, runtime: bun, args: [join(root, "program/lease-heartbeat.ts")], participants: ["main", "grandchild"] },
  ], lease: labLeaseTiming })
  let child: Bun.Subprocess
  try { child = Bun.spawn([bun, "run", import.meta.path, "serve", "--root", root], { cwd: repo, env: environment(port), detached: true, stdin: "ignore", stdout: Bun.file(join(root, "supervisor.log")), stderr: Bun.file(join(root, "supervisor.log")) }) }
  catch (error) { await stopPrivateProcessOwner(join(root, "children"), realTimers); throw error }
  child.unref()
  await json("supervisor.pid.json", { root, pid: child.pid })
  await waitForFile("ready.json", 180_000)
  console.log(JSON.stringify(await read("ready.json"), null, 2))
}
const status = async (): Promise<void> => {
  await owned()
  const ready = await read("ready.json")
  const board = await snapshot(socket)
  const healthStatus = await health(AbortSignal.timeout(10_000))
  const file = `evidence/${Date.now()}-status.json`
  await json(file, { health: healthStatus, board })
  console.log(JSON.stringify({ ...ready, health: healthStatus, revision: board.revision, snapshotFile: join(root, file), stations: board.stations.map((station: { id: string; frame: unknown; draw: unknown; sessions: { id: string; alive: boolean }[] }) => ({ id: station.id, frame: station.frame, drawPublished: station.draw !== null, sessions: station.sessions.map((session) => ({ id: session.id, alive: session.alive })) })) }, null, 2))
}
const evidenceOf = async (board: any): Promise<unknown> => ({
  board,
  requests: await rpc(socket, "requests.list", {}),
  mail: Object.fromEntries(await Promise.all(board.stations.flatMap((station: { sessions: { id: string }[] }) => station.sessions).map(async (session: { id: string }) =>
    [session.id, await rpc(socket, "sessions.messages", { id: session.id }).catch((error) => ({ error: String(error) }))] as const))),
})
const exercise = async (): Promise<void> => {
  await owned()
  const station = required("--station"), action = required("--action")
  if (!stations.includes(station as typeof stations[number]) || !/^[a-zA-Z][\w-]*$/.test(action)) throw new Error("Name a real Brian station and a public action.")
  const input = JSON.parse(required("--input")) as unknown
  const before = await snapshot(socket)
  const beforeEvidence = await evidenceOf(before)
  let outcome: unknown
  let refusal: unknown
  try { outcome = await rpc(socket, `actions.${station}.${action}`, input) }
  catch (error) { refusal = error; outcome = { refused: String(error) } }
  const after = refusal === undefined && option("--await-revision") === "yes"
    ? await waitForSnapshot(socket, (board) => board.revision > before.revision, 30_000)
    : await snapshot(socket)
  const file = `evidence/${Date.now()}-${station}-${action}.json`
  await json(file, { before: beforeEvidence, outcome, after: await evidenceOf(after) })
  console.log(JSON.stringify({ file: join(root, file), outcome, beforeRevision: before.revision, afterRevision: after.revision, stations: after.stations.map((entry: { id: string }) => entry.id) }, null, 2))
  if (refusal !== undefined) throw refusal
}
const diagnostics = { fixers: "explain", backlog: "explain", day: "explainTonight", pantry: "explainLease", retrospective: "explainRequest" } as const
const agentAction = async (operation: string): Promise<void> => {
  await owned()
  const sessionId = required("--session")
  const before = await snapshot(socket)
  const selected = before.stations.flatMap((station: { sessions: { id: string; alive: boolean }[] }) => station.sessions).filter((session: { id: string; alive: boolean }) => session.id === sessionId && session.alive)
  if (selected.length !== 1) throw new Error("The lab has no live session with that id.")
  const credential = await credentialForSession(root, sessionId)
  const input = JSON.parse(required("--input")) as unknown
  const beforeEvidence = await evidenceOf(before)
  let outcome: unknown
  let refusal: unknown
  try { outcome = await rpc(socket, operation, input, credential) }
  catch (error) { refusal = error; outcome = { refused: String(error) } }
  const after = await snapshot(socket)
  const file = `evidence/${Date.now()}-${operation.replaceAll(".", "-")}.json`
  await json(file, { session: sessionId, before: beforeEvidence, outcome, after: await evidenceOf(after) })
  console.log(JSON.stringify({ file: join(root, file), session: sessionId, outcome, beforeRevision: before.revision, afterRevision: after.revision }, null, 2))
  if (refusal !== undefined) throw refusal
}
const fixture = async (): Promise<void> => {
  await owned()
  const service = required("--service")
  if (service !== "github" && service !== "linear") throw new Error("Only fictional GitHub and Linear files can be replaced.")
  const path = await realpath(required("--file"))
  if (relative(root, path).startsWith("..") || isAbsolute(relative(root, path))) throw new Error("Fictional service input must come from this lab's owned root.")
  const data: unknown = JSON.parse(await readFile(path, "utf8"))
  if (typeof data !== "object" || data === null || !(service === "github" ? "pulls" in data : "tickets" in data)) throw new Error(`The external ${service} fixture has no data.`)
  if (service === "github") {
    const pulls = (data as { pulls: unknown }).pulls
    if (typeof pulls !== "object" || pulls === null || Array.isArray(pulls)) throw new Error("Fictional pull requests must be keyed by number.")
    for (const pull of Object.values(pulls) as { headRefOid?: string; baseRefOid?: string; baseRef?: { target?: { oid?: string } } }[]) {
      for (const sha of [pull.headRefOid, pull.baseRefOid, pull.baseRef?.target?.oid]) {
        if (typeof sha !== "string" || !/^[0-9a-f]{40}$/.test(sha)) throw new Error("Fictional PR heads and bases must name actual 40-character Git SHAs.")
        const result = Bun.spawnSync(["/usr/bin/git", "-C", join(root, "origins/fixture-repo.git"), "cat-file", "-e", `${sha}^{commit}`], { cwd: root, env: { PATH: "/usr/bin:/bin", HOME: join(root, "home"), GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" }, stdout: "ignore", stderr: "ignore" })
        if (result.exitCode !== 0) throw new Error(`Fictional PR SHA ${sha} is not a commit in the lab origin.`)
      }
    }
  }
  const staged = join(root, "external", `.${service}.next.json`)
  await writeFile(staged, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o600 })
  await rename(staged, join(root, "external", `${service}.json`))
  console.log(`Updated fictional ${service} input; invoke the station's ordinary refresh action to observe it.`)
}
const restart = async (): Promise<void> => {
  await owned()
  await unlink(join(root, "restart.json")).catch((error) => { if (error.code !== "ENOENT") throw error })
  await requestLabControl(root, "restart")
  await waitForFile("restart.json", 180_000)
  console.log(JSON.stringify(await read("restart.json"), null, 2))
}
const stop = async (): Promise<void> => {
  await owned()
  if (existsSync(socket)) {
    const board = await snapshot(socket)
    const archived = await rpc(socket, "sessions.archived", {}) as { sessions: { id: string }[] }
    const ids = new Set([...board.stations.flatMap((station: { sessions: { id: string }[] }) => station.sessions.map((session) => session.id)), ...archived.sessions.map((session) => session.id)])
    for (const id of ids) {
      const current = await snapshot(socket)
      if (current.stations.some((station: { sessions: { id: string }[] }) => station.sessions.some((session) => session.id === id))) await rpc(socket, "sessions.archive", { id })
      const retained = await rpc(socket, "sessions.archived", {}) as { sessions: { id: string }[] }
      if (retained.sessions.some((session) => session.id === id)) await rpc(socket, "sessions.delete", { id })
    }
  }
  await requestLabControl(root, "stop")
  await waitForFile("stopped.json", 90_000)
  const stopped = await read("stopped.json")
  if (!stopped.socketGone || !stopped.lockGone || !stopped.proxyGone) throw new Error("The daemon socket, lock or private proxy alias remains; inspect owned logs.")
  if (stopped.viteDrainFailure !== null) throw new Error(`The owned renderer log drain failed: ${stopped.viteDrainFailure}`)
  if (stopped.processOwnerFailure !== null) throw new Error(`The private terminal owner did not join: ${stopped.processOwnerFailure}`)
  const registrations = await readdir(join(root, "children/terminals")).catch((error) => { if (error.code !== "ENOENT") throw error; return [] as string[] })
  console.log(JSON.stringify({ ...stopped, joinedTerminalChildren: registrations.filter((name) => name.endsWith(".json")).length, evidence: join(root, "evidence") }, null, 2))
  if (stopped.daemonExited !== 0) throw new Error("The owned daemon exited with a shutdown failure; inspect its retained daemon log.")
}
try {
  switch (command) {
    case "start": await start(); break
    case "serve": await serve(); break
    case "status": await status(); break
    case "exercise": await exercise(); break
    case "report": await agentAction("actions.fixers.report"); break
    case "backlog-report": await agentAction("actions.backlog.report"); break
    case "database": await agentAction("actions.workers.database"); break
    case "monitor-add": await agentAction("actions.workers.addMonitor"); break
    case "tidy-propose": await agentAction("actions.day.proposeTidy"); break
    case "retrospective-propose": await agentAction("actions.day.proposeRetrospective"); break
    case "board-patch": await agentAction("board.patch"); break
    case "workflow-define": await agentAction("actions.workers.defineWorkflow"); break
    case "worker-delegate": await agentAction("actions.workers.delegate"); break
    case "agent-explain": {
      const station = required("--station")
      if (!Object.hasOwn(diagnostics, station)) throw new Error("The lab offers only the five authored explanation actions.")
      await agentAction(`actions.${station}.${diagnostics[station as keyof typeof diagnostics]}`)
      break
    }
    case "fixture": await fixture(); break
    case "restart": await restart(); break
    case "stop": await stop(); break
    default: throw new Error(usage)
  }
} catch (error) { console.error(error); process.exitCode = 1 }
