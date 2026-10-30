import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, readSync, realpathSync, rmdirSync, unlinkSync, watch, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { tmpdir } from "node:os"
import type { Terminal } from "tend"
import { admitControlledLaunch, type ControlledProgram } from "./private-fixture-admission"
import { createFixtureLeaseOwner } from "./private-fixture-lease-owner"
import type { FixtureLeaseRequest, FixtureLeaseTiming } from "./private-fixture-lease"

type Owner = { version: 1; home: string; directory: string; socket: string; secret: string; pid: number }
export type ProcessTimers = { setTimeout(callback: () => void, delayMs: number): unknown; clearTimeout(handle: unknown): void }
export const hostProcessTimers: ProcessTimers = { setTimeout: (callback, ms) => setTimeout(callback, ms), clearTimeout: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) }
export const waitForPrivateSocket = (ports: {
  ready(): boolean
  observe(check: () => void): { close(): void }
  exited: Promise<number>
  timers: ProcessTimers
  failure(reason: string): Error
}): Promise<void> => new Promise((resolve, reject) => {
  let settled = false, next: unknown, observer: { close(): void } | null = null
  const deadline = ports.timers.setTimeout(() => finish(ports.failure("supervisor did not publish its socket")), 15_000)
  function finish(error?: Error) {
    if (settled) return
    settled = true
    ports.timers.clearTimeout(deadline)
    if (next !== undefined) ports.timers.clearTimeout(next)
    observer?.close()
    if (error) reject(error); else resolve()
  }
  function check() {
    if (settled) return
    if (next !== undefined) ports.timers.clearTimeout(next)
    try {
      if (ports.ready()) { finish(); return }
      next = ports.timers.setTimeout(check, 100)
    } catch (error) { finish(error instanceof Error ? error : ports.failure(String(error))) }
  }
  try {
    observer = ports.observe(check)
    if (settled) observer.close()
    else check()
    void ports.exited.then((code) => { if (!settled) finish(ports.failure(`supervisor exited before ready (${code})`)) },
      (error) => { if (!settled) finish(ports.failure(`supervisor exit observation failed: ${String(error)}`)) })
  } catch (error) { finish(error instanceof Error ? error : ports.failure(String(error))) }
})
type Launch = Parameters<Terminal["spawn"]>[0]
export type PrivateProcessMode = { kind: "ordinary" } | { kind: "controlled-fixture"; programs: readonly ControlledProgram[]; lease: FixtureLeaseTiming }
type Session = { id: string; receipt: string; pid: number; guardian: Bun.Subprocess<"pipe", "pipe", "pipe"> | null; lease: ReturnType<typeof createFixtureLeaseOwner> | null; guardianExited: boolean; targetExited: boolean; ready: boolean; stopped: boolean; failure: string | null; failureSignal: { promise: Promise<never>; reject(reason: unknown): void }; joined: Promise<void>; stopFlight: Promise<void> | null }
const OWNER = "process-owner.json"
const STARTER_CHECK_MS = 1_000
const STARTER_ADOPTION_GRACE_MS = 30_000
const ORDINARY_GUARDIAN_GRACE_MS = 5_000
export const processAlive = (pid: number): boolean => {
  try { process.kill(pid, 0); return true }
  catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" }
}
const refusal = (reason: string): Error => new Error(`Private terminal ${reason}.`)
const privateDirectory = (path: string): void => {
  const info = lstatSync(path)
  if (!info.isDirectory() || info.isSymbolicLink() || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o700 || realpathSync(path) !== path) throw refusal("directory is not private and owned")
}
const startupLogTail = (path: string, original: ReturnType<typeof fstatSync>): string => {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    const current = fstatSync(fd)
    if (!current.isFile() || current.dev !== original.dev || current.ino !== original.ino || current.uid !== process.getuid?.() || current.nlink !== 1 || (current.mode & 0o777) !== 0o600 || !Number.isSafeInteger(current.size)) throw refusal("startup log changed ownership")
    const count = Math.min(current.size, 4096)
    const bytes = Buffer.alloc(count)
    let length = 0
    while (length < count) {
      const read = readSync(fd, bytes, length, count - length, current.size - count + length)
      if (read === 0) break
      length += read
    }
    return bytes.toString("utf8", 0, length)
  } finally { closeSync(fd) }
}
const readOwner = (home: string): Owner => {
  privateDirectory(home)
  const path = join(home, OWNER)
  const info = lstatSync(path)
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.uid !== process.getuid?.() || (info.mode & 0o777) !== 0o600) throw refusal("authority record is not private and owned")
  const value: unknown = JSON.parse(readFileSync(path, "utf8"))
  if (typeof value !== "object" || value === null) throw refusal("authority record is malformed")
  const owner = value as Owner
  if (owner.version !== 1 || owner.home !== home || typeof owner.secret !== "string" || !/^[0-9a-f-]{36}$/.test(owner.secret) || !Number.isSafeInteger(owner.pid) || owner.pid <= 1 || owner.socket !== join(owner.directory, "control.sock")) throw refusal("authority record does not match this root")
  privateDirectory(owner.directory)
  let socket: ReturnType<typeof lstatSync>
  try { socket = lstatSync(owner.socket) }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") throw refusal("control socket is missing; ownership cannot be proven"); throw error }
  if (!socket.isSocket() || socket.isSymbolicLink() || socket.uid !== process.getuid?.()) throw refusal("control socket is not owned")
  return owner
}
const request = async (home: string, action: string, input: unknown, timers: ProcessTimers): Promise<any> => {
  const owner = readOwner(home)
  const controller = new AbortController()
  const deadline = timers.setTimeout(() => controller.abort(), action === "spawn" || action === "kill" || action === "shutdown" ? 75_000 : 12_000)
  try {
    const response = await fetch(`http://tend.local/${action}`, { unix: owner.socket, method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${owner.secret}` }, body: JSON.stringify(input), signal: controller.signal })
    const result = await response.json() as { error?: string }
    if (!response.ok) throw refusal(result.error ?? "control request was refused")
    return result
  } finally { timers.clearTimeout(deadline) }
}
export const privateProcesses = (home: string, timers: ProcessTimers) => ({
  spawn: (id: string, launch: Launch): Promise<{ pid: number; receipt: string }> => request(home, "spawn", { id, launch }, timers),
  alive: (id: string, receipt: string): Promise<boolean> => request(home, "alive", { id, receipt }, timers).then((result) => result.alive === true),
  kill: (id: string, receipt: string): Promise<void> => request(home, "kill", { id, receipt }, timers).then(() => undefined),
  shutdown: (): Promise<void> => request(home, "shutdown", {}, timers).then(() => undefined),
  adopt: (pid: number): Promise<void> => request(home, "adopt", { pid }, timers).then(() => undefined),
  leaseState: (id: string, receipt: string): Promise<{ admitted: boolean; released: boolean; guardianExited: boolean; stopped: boolean }> => request(home, "lease-state", { id, receipt }, timers),
  crashGuardian: (id: string, receipt: string): Promise<void> => request(home, "guardian-crash", { id, receipt }, timers).then(() => undefined),
})

export type PrivateProcessOwner = { pid: number; exited: Promise<number>; stop(): Promise<void>; abort(): Promise<void> }
export const startPrivateProcessOwner = async (home: string, bun: string, timers: ProcessTimers, mode: PrivateProcessMode): Promise<PrivateProcessOwner> => {
  privateDirectory(home)
  if (existsSync(join(home, OWNER))) throw refusal("authority already exists")
  mkdirSync(join(home, "guardian-exits"), { mode: 0o700 })
  const directory = mkdtempSync(join(realpathSync(tmpdir()), "tend-private-terminal-"))
  const socket = join(directory, "control.sock")
  const secret = crypto.randomUUID()
  const startupLog = join(home, "supervisor-startup.log")
  let output: number
  try { output = openSync(startupLog, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600) }
  catch (error) { rmdirSync(directory); throw error }
  const startupIdentity = fstatSync(output)
  let child: ReturnType<typeof Bun.spawn>
  try { child = Bun.spawn([bun, "run", import.meta.path, "serve"], { cwd: home, env: { PATH: `${dirname(bun)}:/usr/bin:/bin`, HOME: home, TEND_PRIVATE_TERMINAL_HOME: home, TEND_PRIVATE_TERMINAL_SOCKET: socket, TEND_PRIVATE_TERMINAL_SECRET: secret, TEND_PRIVATE_TERMINAL_MODE: JSON.stringify(mode), TEND_PRIVATE_TERMINAL_BUN: bun, TEND_PRIVATE_TERMINAL_STARTER: String(process.pid), TEND_PRIVATE_TERMINAL_GUARDIAN: join(import.meta.dir, "private-process-guardian.ts") }, detached: true, stdin: "ignore", stdout: output, stderr: output }) }
  catch (error) { rmdirSync(directory); throw error }
  finally { closeSync(output) }
  child.unref()
  const record: Owner = { version: 1, home, directory, socket, secret, pid: child.pid }
  const startupFailure = (reason: string): Error => {
    let detail: string
    try { detail = startupLogTail(startupLog, startupIdentity).replaceAll(secret, "[redacted]").trim() }
    catch (error) { detail = `startup log unreadable (${String(error)}); inspect ${startupLog}` }
    return refusal(`${reason}; child ${child.exitCode === null ? "still running" : `exited ${child.exitCode}`}; ${detail === "" ? `inspect empty ${startupLog}` : detail}`)
  }
  try {
    writeFileSync(join(home, OWNER), JSON.stringify(record), { mode: 0o600 })
    await waitForPrivateSocket({ ready: () => existsSync(socket), observe: (check) => watch(directory, check), exited: child.exited, timers,
      failure: startupFailure })
    await request(home, "health", {}, hostProcessTimers)
    const stop = async (): Promise<void> => {
      await privateProcesses(home, timers).shutdown()
      let deadline: unknown
      try {
        const exitCode = await Promise.race([child.exited, new Promise<never>((_, reject) => {
          deadline = timers.setTimeout(() => reject(refusal("supervisor did not exit after shutdown")), 10_000)
        })])
        if (exitCode !== 0) throw refusal(`supervisor exited with ${exitCode} during shutdown`)
        if (existsSync(socket) || existsSync(join(home, OWNER)) || existsSync(directory)) throw refusal("supervisor left private authority behind")
      } finally { if (deadline !== undefined) timers.clearTimeout(deadline) }
    }
    return { pid: child.pid, exited: child.exited, stop, abort: async () => { child.kill("SIGKILL"); await child.exited } }
  } catch (error) {
    if (child.exitCode === null) child.kill("SIGTERM")
    let deadline: unknown
    try {
      await Promise.race([child.exited, new Promise<never>((_, reject) => {
        deadline = timers.setTimeout(() => reject(refusal("supervisor startup rollback did not join; authority retained")), 10_000)
      })])
    } catch (cleanup) { throw new AggregateError([error, cleanup], "Supervisor startup and bounded rollback failed; private root retained.") }
    finally { if (deadline !== undefined) timers.clearTimeout(deadline) }
    if (existsSync(socket)) unlinkSync(socket)
    if (existsSync(join(home, OWNER))) unlinkSync(join(home, OWNER))
    rmdirSync(directory)
    throw error
  }
}
export const stopPrivateProcessOwner = async (home: string, timers: ProcessTimers): Promise<void> => {
  const owner = readOwner(home)
  await privateProcesses(home, timers).shutdown()
  await new Promise<void>((resolve, reject) => {
    let settled = false, next: unknown
    const deadline = timers.setTimeout(() => finish(refusal("supervisor did not release its authority")), 10_000)
    const watcher = watch(home, check)
    function finish(error?: Error) {
      if (settled) return
      settled = true
      timers.clearTimeout(deadline)
      if (next !== undefined) timers.clearTimeout(next)
      watcher.close()
      if (error) reject(error); else resolve()
    }
    function check() {
      if (settled) return
      if (next !== undefined) timers.clearTimeout(next)
      if (!existsSync(owner.socket) && !existsSync(join(home, OWNER)) && !existsSync(owner.directory)) { finish(); return }
      next = timers.setTimeout(check, 100)
    }
    check()
  })
}

const serve = (): void => {
  const home = process.env.TEND_PRIVATE_TERMINAL_HOME!
  const socket = process.env.TEND_PRIVATE_TERMINAL_SOCKET!
  const secret = process.env.TEND_PRIVATE_TERMINAL_SECRET!
  const guardianSource = process.env.TEND_PRIVATE_TERMINAL_GUARDIAN!
  const mode = JSON.parse(process.env.TEND_PRIVATE_TERMINAL_MODE!) as PrivateProcessMode
  let starter = Number(process.env.TEND_PRIVATE_TERMINAL_STARTER)
  if (!Number.isSafeInteger(starter) || starter <= 1) throw refusal("starter pid is invalid")
  if (mode.kind !== "ordinary" && mode.kind !== "controlled-fixture") throw refusal("process mode is invalid")
  const sessions = new Map<string, Session>()
  let accepting = true
  let finalizing = false
  const launches = new Set<Promise<unknown>>()
  let shutdownFlight: Promise<void> | null = null
  const bounded = async <T>(work: Promise<T>, milliseconds: number, reason: string): Promise<T> => {
    let deadline: ReturnType<typeof setTimeout> | undefined
    try { return await Promise.race([work, new Promise<never>((_, reject) => { deadline = setTimeout(() => reject(refusal(reason)), milliseconds) })]) }
    finally { if (deadline !== undefined) clearTimeout(deadline) }
  }
  const gone = (pid: number): boolean => { try { process.kill(-pid, 0); return false } catch (error) { if ((error as NodeJS.ErrnoException).code === "ESRCH") return true; throw error } }
  const releaseDirectory = join(home, "lease-releases")
  const releaseProofMs = mode.kind === "controlled-fixture" ? mode.lease.releaseProofMs : ORDINARY_GUARDIAN_GRACE_MS
  if (mode.kind === "controlled-fixture") {
    if (!existsSync(releaseDirectory)) mkdirSync(releaseDirectory, { mode: 0o700 })
    privateDirectory(releaseDirectory)
  }
  const readRelease = (file: string): unknown | null => {
    if (!file.startsWith(`${releaseDirectory}/`)) throw refusal("participant release escaped its owner")
    const info = lstatSync(file)
    if (!info.isFile() || info.isSymbolicLink() || info.uid !== process.getuid?.() || info.nlink !== 1 || (info.mode & 0o777) !== 0o600 || info.size > 1024) throw refusal("participant release file changed ownership or exceeded its bound")
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW)
    try {
      const current = fstatSync(fd)
      if (!current.isFile() || current.ino !== info.ino || current.dev !== info.dev || current.uid !== info.uid || current.nlink !== 1 || (current.mode & 0o777) !== 0o600 || current.size > 1024) throw refusal("participant release file changed during read")
      const value = readFileSync(fd, "utf8")
      return value === "" ? null : JSON.parse(value)
    } finally { closeSync(fd) }
  }
  const groupGone = (groupId: number, except: number | null = null): boolean => {
    const result = Bun.spawnSync(["/bin/ps", "-axo", "pid=,pgid=,stat="], { stdout: "pipe", stderr: "pipe" })
    if (result.exitCode !== 0) throw refusal("owned fixture group could not be observed")
    return !result.stdout.toString().split("\n").some((line) => {
      const [pid, group, stat] = line.trim().split(/\s+/)
      return Number(group) === groupId && Number(pid) !== except && stat !== undefined
    })
  }
  const joinFixture = (session: Session, groupId: number, except: number | null = null): Promise<void> => new Promise((resolve, reject) => {
    let settled = false, next: unknown
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      hostProcessTimers.clearTimeout(deadline)
      if (next !== undefined) hostProcessTimers.clearTimeout(next)
      observer.close()
      if (error) reject(error); else resolve()
    }
    const check = () => {
      if (settled) return
      if (next !== undefined) hostProcessTimers.clearTimeout(next)
      try {
        if (session.lease!.released() && (except === null || session.targetExited || session.guardianExited) && groupGone(groupId, except)) { finish(); return }
        next = hostProcessTimers.setTimeout(check, 100)
      } catch (error) { finish(error instanceof Error ? error : refusal(String(error))) }
    }
    const deadline = hostProcessTimers.setTimeout(() => finish(refusal(`fixture release or exact group exit was not proven within ${releaseProofMs}ms`)), releaseProofMs)
    const observer = watch(releaseDirectory, check)
    check()
  })
  const owned = (id: string, receipt: string): Session => {
    const session = sessions.get(id)
    if (session === undefined || session.receipt !== receipt) throw refusal("session receipt does not match its live supervisor")
    return session
  }
  const stop = (session: Session): Promise<void> => {
    session.lease?.revoke()
    return session.stopFlight ??= (async () => {
      if (session.stopped) return
      if (session.failure !== null && session.lease === null) throw refusal(session.failure)
      const guardian = session.guardian
      if (guardian === null) throw refusal("guardian has not acquired the pending fixture")
      if (!session.guardianExited) {
        try { guardian.stdin.write(`${JSON.stringify({ kind: "stop" })}\n`) }
        catch (error) { await bounded(session.joined, 10_000, "guardian did not join after control failure"); if (session.failure !== null || (session.lease === null ? !gone(guardian.pid) : !groupGone(guardian.pid))) throw refusal(`control send failed: ${String(error)}`) }
        if (session.lease !== null && !session.guardianExited) {
          await joinFixture(session, guardian.pid, guardian.pid)
          if (!session.guardianExited) guardian.stdin.write(`${JSON.stringify({ kind: "finish" })}\n`)
        }
      }
      await bounded(session.lease === null ? Promise.race([session.joined, session.failureSignal.promise]) : session.joined, 10_000, "guardian did not join after stop")
      if (session.failure !== null) throw refusal(session.failure)
      if (session.lease === null ? !gone(guardian.pid) : !groupGone(guardian.pid) || !session.lease.released()) throw refusal("owned process group or fixture release survived termination")
      session.ready = false
      session.stopped = true
    })()
  }
  const spawn = async (id: string, launch: Launch): Promise<{ pid: number; receipt: string }> => {
    if (!/^[a-zA-Z0-9-]{1,100}$/.test(id) || sessions.has(id)) throw refusal("session id is reused or invalid")
    if (typeof launch.executable !== "string" || launch.executable.length === 0 || (mode.kind === "controlled-fixture" && !launch.executable.startsWith("/")) || !Array.isArray(launch.args) || launch.args.some((arg) => typeof arg !== "string")) throw refusal("launch is invalid")
    const guardianReady = Promise.withResolvers<number>()
    void guardianReady.promise.catch(() => undefined)
    const failureSignal = Promise.withResolvers<never>()
    void failureSignal.promise.catch(() => undefined)
    const session: Session = { id, receipt: crypto.randomUUID(), pid: 0, guardian: null, lease: null, guardianExited: false, targetExited: false, ready: false, stopped: false, failure: null, failureSignal, joined: Promise.resolve(), stopFlight: null }
    sessions.set(id, session)
    let admitted: Launch = launch
    let participants: { participant: string; incarnation: string; releaseFile: string }[] = []
    try {
      if (mode.kind === "controlled-fixture") {
        const program = mode.programs.find((item) => item.executable === launch.executable)
        if (program === undefined) throw refusal("controlled program is not declared")
        const token = crypto.randomUUID()
        participants = program.participants.map((participant) => {
          const incarnation = crypto.randomUUID()
          const releaseFile = join(releaseDirectory, `${id}.${participant}.${incarnation}.json`)
          writeFileSync(releaseFile, "", { mode: 0o600, flag: "wx" })
          return { participant, incarnation, releaseFile }
        })
        session.lease = createFixtureLeaseOwner({ home, sessionId: id, receipt: session.receipt, token, participants }, mode.lease, { now: () => performance.now(), readRelease })
        admitted = admitControlledLaunch({ ...launch, args: launch.args ?? [], env: launch.env ?? {} }, home, mode.programs,
          { identity: { home, sessionId: id, receipt: session.receipt, token }, socket, shim: join(dirname(home), "program/lease-runtime"), participants, timing: mode.lease })
      }
    } catch (error) {
      sessions.delete(id)
      for (const participant of participants) unlinkSync(participant.releaseFile)
      throw error
    }
    const guardian = Bun.spawn([process.execPath, "run", guardianSource], { cwd: home, env: { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, TEND_PRIVATE_TERMINAL_COOPERATIVE: mode.kind === "controlled-fixture" ? "1" : "0", TEND_PRIVATE_TERMINAL_GRACE_MS: String(releaseProofMs) }, detached: true, stdin: "pipe", stdout: "pipe", stderr: "pipe" })
    session.guardian = guardian
    const output = async (): Promise<void> => {
      let buffered = ""
      const reader = guardian.stdout.getReader()
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffered += new TextDecoder().decode(value)
          let newline = buffered.indexOf("\n")
          while (newline !== -1) {
            const line = buffered.slice(0, newline)
            buffered = buffered.slice(newline + 1)
            const event = JSON.parse(line) as { event: string; pid?: number; reason?: string }
            if (event.event === "ready" && Number.isSafeInteger(event.pid) && event.pid! > 1) { session.pid = event.pid!; guardianReady.resolve(event.pid!) }
            if (event.event === "target-exited") { session.targetExited = true; session.ready = false }
            if (event.event === "cleanup-failed") { session.failure = event.reason ?? "guardian cleanup failed"; guardianReady.reject(refusal(session.failure)); session.failureSignal.reject(refusal(session.failure)) }
            newline = buffered.indexOf("\n")
          }
        }
      } finally { reader.releaseLock() }
    }
    const drainStderr = async (): Promise<void> => {
      const reader = guardian.stderr.getReader()
      try {
        for (;;) {
          const { done } = await reader.read()
          if (done) break
        }
      } finally { reader.releaseLock() }
    }
    const drains = Promise.allSettled([output(), drainStderr()])
    session.joined = guardian.exited.then(async (code) => {
      session.guardianExited = true
      session.lease?.revoke()
      const results = await drains
      const failed = results.find((result) => result.status === "rejected")
      if (failed?.status === "rejected") session.failure = String(failed.reason)
      if (session.lease !== null) {
        await joinFixture(session, guardian.pid)
        if (session.failure !== null) throw refusal(session.failure)
        session.ready = false
        session.stopped = true
        if (session.pid === 0) guardianReady.reject(refusal("guardian exited before fixture admission"))
        return
      }
      if (session.stopFlight === null && session.ready && session.failure === null) session.failure = "guardian exited without proving target cleanup"
      if (code !== 137 && !session.stopped && session.failure === null) session.failure = `guardian exited unexpectedly (${code})`
      if (!session.ready && session.pid === 0) guardianReady.reject(refusal(session.failure ?? "guardian exited before launch"))
    })
    void session.joined.catch((error) => { session.failure = String(error); guardianReady.reject(error) })
    guardian.stdin.write(`${JSON.stringify({ kind: "spawn", launch: admitted })}\n`)
    try {
      const pid = await bounded(Promise.all([guardianReady.promise, session.lease?.ready ?? Promise.resolve()]).then(([pid]) => pid), 60_000, "guardian and fixture participants did not admit their child")
      if (session.guardianExited || session.failure !== null || (session.lease !== null && !session.lease.admitted())) throw refusal("guardian or fixture lease was revoked before admission")
      session.ready = !session.targetExited
      return { pid, receipt: session.receipt }
    } catch (error) {
      session.lease?.revoke()
      if (session.lease !== null) {
        try { await bounded(stop(session), 10_000, "guardian did not join after failed fixture admission") }
        catch (cleanup) { throw new AggregateError([error, cleanup], "Controlled fixture admission and cleanup failed; root retained.") }
      } else {
        session.failure = String(error)
        if (!session.guardianExited) guardian.stdin.write(`${JSON.stringify({ kind: "stop" })}\n`)
        await bounded(session.joined, 10_000, "guardian did not join after failed admission")
      }
      session.failure = String(error)
      throw error
    }
  }
  const server = Bun.serve({ unix: socket, fetch: async (incoming) => {
    const action = new URL(incoming.url).pathname
    if (action === "/lease") {
      try {
        const body = await incoming.text()
        if (Buffer.byteLength(body, "utf8") > 2048) throw refusal("lease request exceeded its bound")
        const input = JSON.parse(body) as FixtureLeaseRequest
        const session = sessions.get(input.sessionId)
        if (!accepting || session?.lease === null || session?.lease === undefined || incoming.headers.get("authorization") !== `Bearer ${input.token}`) throw refusal("lease authority was refused")
        return Response.json(session.lease.acknowledge(input))
      } catch (error) { return Response.json({ error: String(error) }, { status: 403 }) }
    }
    if (incoming.headers.get("authorization") !== `Bearer ${secret}`) return Response.json({ error: "Control authority was refused." }, { status: 403 })
    try {
      const input = await incoming.json() as { id?: string; receipt?: string; launch?: Launch; pid?: unknown }
      if (action === "/health") return Response.json({ ready: accepting })
      if (action === "/lease-state") {
        const session = owned(input.id ?? "", input.receipt ?? "")
        if (session.lease === null) throw refusal("session is not a controlled fixture")
        return Response.json({ admitted: session.lease.admitted(), released: session.lease.released(), guardianExited: session.guardianExited, stopped: session.stopped })
      }
      if (action === "/guardian-crash") {
        const session = owned(input.id ?? "", input.receipt ?? "")
        if (session.lease === null || session.guardian === null || session.guardianExited) throw refusal("no live controlled guardian handle belongs to this receipt")
        session.guardian.kill("SIGKILL")
        return Response.json({ crashed: true })
      }
      if (action === "/spawn") {
        if (!accepting) throw refusal("supervisor has closed launch admission")
        const flight = spawn(input.id ?? "", input.launch!)
        launches.add(flight)
        try { return Response.json(await flight) }
        finally { launches.delete(flight) }
      }
      if (action === "/alive") { const session = owned(input.id ?? "", input.receipt ?? ""); if (session.failure !== null) throw refusal(session.failure); return Response.json({ alive: session.ready }) }
      if (action === "/kill") { await stop(owned(input.id ?? "", input.receipt ?? "")); return Response.json({ stopped: true }) }
      if (action === "/adopt") {
        const pid = input.pid
        if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 1 || !processAlive(pid)) throw refusal("adopting process is not alive")
        starter = pid
        return Response.json({ adopted: true })
      }
      if (action === "/shutdown") {
        await shutDown()
        return Response.json({ stopped: true })
      }
      return Response.json({ error: "Unknown process-control operation." }, { status: 404 })
    } catch (error) { return Response.json({ error: String(error) }, { status: 500 }) }
  } })
  const shutDown = async (): Promise<void> => {
    accepting = false
    for (const session of sessions.values()) session.lease?.revoke()
    shutdownFlight ??= (async () => {
      const admitted = await Promise.allSettled([...launches])
      const terminated = await Promise.allSettled([...sessions.values()].map(stop))
      const failure = [...admitted, ...terminated].find((result) => result.status === "rejected")
      if (failure?.status === "rejected") throw refusal(`shutdown retained unresolved custody: ${String(failure.reason)}`)
    })()
    await shutdownFlight
    if (finalizing) return
    finalizing = true
    setImmediate(() => {
      try {
        server.stop(true)
        if (existsSync(socket)) unlinkSync(socket)
        unlinkSync(join(home, OWNER))
        rmdirSync(dirname(socket))
        process.exit(0)
      } catch (error) { process.stderr.write(`Private terminal shutdown failed: ${String(error)}\n`); process.exitCode = 1 }
    })
  }
  let unownedChecks = 0
  const watchStarter = (): void => {
    unownedChecks = processAlive(starter) ? 0 : unownedChecks + 1
    if (unownedChecks * STARTER_CHECK_MS < STARTER_ADOPTION_GRACE_MS) { hostProcessTimers.setTimeout(watchStarter, STARTER_CHECK_MS); return }
    void shutDown().catch((error: unknown) => { process.stderr.write(`Private terminal could not stop after its starter left: ${String(error)}\n`); process.exit(1) })
  }
  watchStarter()
}
if (import.meta.main && process.argv[2] === "serve") serve()
