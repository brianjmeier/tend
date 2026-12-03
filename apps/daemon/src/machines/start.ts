import { machineFaultWords, type Answer, type MachineFault, type MachineReason } from "../../../../packages/protocol/src/index"
import type { LinkFault, Pipe } from "../../../../packages/pipe/src/index"
import { done, refused } from "../../../../packages/tend/src/answers"
import { shellWord, type Clock, type MachineId, type Timers } from "../../../../packages/world/src/index"
import type { Entry } from "../diagnostics/index"
import type { Link, LinkCredential, LinkState } from "../link/index"
import type { Report } from "../scope/task"
import type { Parking } from "./stop"

export type FarCommand = { readonly helper: readonly string[]; readonly daemon: readonly string[]; readonly log: string }

export const START_PATIENCE_MS = 60_000

export const DOWN_PATIENCE_MS = 10_000

export const MACHINE_FLAG = "--machine"

export const CREDENTIAL_FLAG = "--link-credential-on-input"

const WHAT = "the start"

export const startScript = (machine: MachineId, far: FarCommand, credential: LinkCredential): Uint8Array => {
  const job = [...far.helper, "start", "--log", far.log, "--", ...far.daemon, MACHINE_FLAG, machine, CREDENTIAL_FLAG].map(shellWord).join(" ")
  return new TextEncoder().encode(`exec ${job} <<'TEND'\n${credential.line()}\nTEND\n`)
}

const reasonOf = (fault: LinkFault): MachineReason => {
  if (fault.kind === "signed-out") return { kind: "signedOut" }
  if (fault.kind === "refused") return { kind: "refused", why: fault.why }
  return { kind: "deadline" }
}

export const startFar = async (pipe: Pipe, machine: MachineId, far: FarCommand, credential: LinkCredential, clock: Clock, signal: AbortSignal): Promise<Answer> => {
  const began = clock.now()
  const ran = await pipe.run(machine, startScript(machine, far, credential), signal).catch((error: unknown) => {
    if (signal.aborted) return null
    throw error
  })
  if (ran === null) return refused("invalid", `the start of ${machine} was stopped`)
  if (ran.kind !== "ran") {
    const fault: MachineFault = { id: machine, procedure: WHAT, reason: reasonOf(ran), waited: clock.now() - began }
    return refused({ kind: "machine", fault }, machineFaultWords(fault))
  }
  if (ran.output.exit.kind === "code" && ran.output.exit.code === 0) return done("started", machine)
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

export type Starts = { start(signal: AbortSignal): Promise<Answer>; starting(): boolean }

export const keepStarted = async (machine: MachineId, link: Watched, starts: Starts, parked: Parking, timers: Clock, _log: (entry: Entry) => void, report: Report, signal: AbortSignal): Promise<void> => {
  while (!signal.aborted) {
    if (parked.parked()) await parked.until(signal).catch(() => undefined)
    else {
      const answer = await starts.start(signal)
      if (answer.kind === "refused" && !signal.aborted) report(`the daemon on ${machine} did not start`, new Error(answer.refusal.why))
    }
    let waited = await until(link, timers, START_PATIENCE_MS, signal, connected)
    while (waited === "up") {
      const left = await until(link, timers, null, signal, notConnected)
      waited = left === "up" ? await until(link, timers, DOWN_PATIENCE_MS, signal, connected) : left
    }
  }
}
