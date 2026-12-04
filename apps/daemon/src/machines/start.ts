import { machineFaultWords, type Answer, type MachineFault, type MachineReason } from "../../../../packages/protocol/src/index"
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index"
import { IF_FREE, LEFT } from "../../../helper/src/start"
import { done, refused } from "../../../../packages/tend/src/answers"
import { shellWord, type Clock, type MachineId, type Timers } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import { PING_WAIT_MS, type Link, type LinkCredential, type LinkState } from "../link/index"
import type { Report } from "../scope/task"
import { stateOfDaemon, type Parking } from "./stop"

export type FarCommand = { readonly helper: readonly string[]; readonly daemon: readonly string[]; readonly log: string }

export const START_PATIENCE_MS = 60_000

export const MACHINE_FLAG = "--machine"

export const CREDENTIAL_FLAG = "--link-credential-on-input"

const WHAT = "the start"

export type Takes = "over" | "if-free"

export type Started = Answer | { readonly kind: "left" }

export const SILENT_MS = 5 * 60_000

export const startScript = (machine: MachineId, far: FarCommand, credential: LinkCredential, ifFreeOf: string | null): Uint8Array => {
  const free = ifFreeOf === null ? [] : [IF_FREE, ifFreeOf]
  const job = [...far.helper, "start", "--log", far.log, ...free, "--", ...far.daemon, MACHINE_FLAG, machine, CREDENTIAL_FLAG].map(shellWord).join(" ")
  return new TextEncoder().encode(`exec ${job} <<'TEND'\n${credential.line()}\nTEND\n`)
}

const reasonOf = (fault: LinkFault): MachineReason => {
  if (fault.kind === "signed-out") return { kind: "signedOut" }
  if (fault.kind === "refused") return { kind: "refused", why: fault.why }
  return { kind: "deadline" }
}

export const startFar = async (pipe: Pipe, machine: MachineId, far: FarCommand, credential: LinkCredential, takes: Takes, clock: Clock, signal: AbortSignal): Promise<Started> => {
  const state = stateOfDaemon(far.daemon)
  if (takes === "if-free" && state.kind === "refused") return refused("invalid", state.why)
  const ifFreeOf = takes === "if-free" && state.kind === "read" ? state.state : null
  const began = clock.now()
  const ran = await pipe.run(machine, startScript(machine, far, credential, ifFreeOf), signal).catch((error: unknown) => {
    if (signal.aborted) return null
    throw error
  })
  if (ran === null) return refused("invalid", `the start of ${machine} was stopped`)
  if (ran.kind !== "ran") {
    const fault: MachineFault = { id: machine, procedure: WHAT, reason: reasonOf(ran), waited: clock.now() - began }
    return refused({ kind: "machine", fault }, machineFaultWords(fault))
  }
  const ranWell = ran.output.exit.kind === "code" && ran.output.exit.code === 0
  if (ranWell && new TextDecoder().decode(ran.output.stdout).trim() === LEFT) return { kind: "left" }
  if (ranWell) return done("started", machine)
  return refused("invalid", `${machine} refused ${WHAT}: ${new TextDecoder().decode(ran.output.stderr).trim()}`)
}

type Waited = "up" | "late" | "stopped"

const connected = (state: LinkState): boolean => state.kind === "connected"

const notConnected = (state: LinkState): boolean => state.kind !== "connected"

type Watched = Pick<Link, "state" | "watch">

const until = (link: Watched, timers: Timers, waitMs: number | null, signal: AbortSignal, wanted: (state: LinkState) => boolean): Promise<Waited> =>
  new Promise((resolve) => {
    const watching = new AbortController()
    let timer: unknown = null
    const finish = (waited: Waited): void => {
      if (watching.signal.aborted) return
      watching.abort()
      if (timer !== null) timers.clearTimeout(timer)
      signal.removeEventListener("abort", stopped)
      resolve(waited)
    }
    const stopped = (): void => finish("stopped")
    if (signal.aborted) finish("stopped")
    else if (wanted(link.state())) finish("up")
    else {
      signal.addEventListener("abort", stopped, { once: true })
      link.watch((state) => { if (wanted(state)) finish("up") }, watching.signal)
      if (waitMs !== null) timer = timers.setTimeout(() => finish("late"), waitMs)
    }
  })

export type Starts = { start(takes: Takes, signal: AbortSignal): Promise<Started>; starting(): boolean }

type StartKind = "first start" | "again" | "look" | "replace"

const startKindOf = (first: boolean, ours: boolean): StartKind => {
  if (first) return "first start"
  if (!ours) return "again"
  return "look"
}

const LOOKS_APART_MS = 2 * START_PATIENCE_MS

type Alive = { readonly since: number; readonly last: number }

const aliveAt = (alive: Alive | null, now: number): Alive => (alive !== null && now - alive.last < LOOKS_APART_MS ? { since: alive.since, last: now } : { since: now, last: now })

const seconds = (ms: number): number => Math.round(ms / 1_000)

const startEntry = (machine: MachineId, kind: StartKind, downMs: number, aliveForMs: number, state: LinkState): Entry => {
  const why = "why" in state ? `; ${state.why}` : ""
  const entry = (words: string): Entry => ({ kind: "link", reason: kind, subject: machine, words })
  if (kind === "first start") return entry(`Home starts the daemon on ${machine}, as the machine you sit at links it`)
  if (kind === "again") return entry(`Home starts the daemon on ${machine} again, as its link has not been connected for ${seconds(downMs)} s${why}`)
  if (kind === "look") return entry(`Home starts the daemon on ${machine} if none runs there, as its link has not been connected for ${seconds(downMs)} s${why}`)
  return entry(`Home starts the daemon on ${machine} in place of the one there, as its looks have found it alive and not answering for ${seconds(aliveForMs)} s and its link has stayed down since${why}`)
}

const refusedWhat = (machine: MachineId, kind: StartKind): string => (kind === "look" ? `Home's look at whether a daemon runs on ${machine} did not come back, and no daemon that was running there was stopped` : `the daemon on ${machine} did not start`)

export const keepStarted = async (machine: MachineId, link: Watched, starts: Starts, parked: Parking, clock: Clock, log: (entry: Entry) => void, report: Report, signal: AbortSignal): Promise<void> => {
  let first = true
  let ours = false
  let downSince = clock.now()
  let alive: Alive | null = null
  const start = async (kind: StartKind, aliveForMs: number): Promise<Started> => {
    log(startEntry(machine, kind, clock.now() - downSince, aliveForMs, link.state()))
    const started = await starts.start(kind === "look" ? "if-free" : "over", signal)
    if (started.kind === "done") {
      ours = true
      downSince = clock.now()
      alive = null
    }
    if (started.kind === "refused" && !signal.aborted) report(refusedWhat(machine, kind), new Error(started.refusal.why))
    return started
  }
  while (!signal.aborted) {
    if (parked.parked()) await parked.until(signal).catch(() => undefined)
    else if (!starts.starting()) {
      const kind = startKindOf(first, ours)
      first = false
      const started = await start(kind, 0)
      if (started.kind === "left") {
        const seen = aliveAt(alive, clock.now())
        alive = seen
        log({ kind: "link", reason: "left running", subject: machine, words: `the daemon on ${machine} is alive and not answering, and was left running` })
        if (seen.last - seen.since >= SILENT_MS) await start("replace", seen.last - seen.since)
      }
    }
    let waited = await until(link, clock, START_PATIENCE_MS, signal, connected)
    while (waited === "up") {
      ours = true
      alive = null
      const left = await until(link, clock, null, signal, notConnected)
      downSince = clock.now()
      waited = left === "up" ? await until(link, clock, PING_WAIT_MS, signal, connected) : left
    }
  }
}
